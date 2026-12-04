import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compraDeBooks, compraDeSiigoBS, cruzarBooksSiigo, distintoALoDeSiempre, nitDeContacto, ventaDeSiigoBS, type DocBooks, type DocSiigoBS } from './booksSiigo.ts'

const P = { desde: '2026-11-01', hasta: '2026-11-30', hoy: '2026-12-03' }
const bk = (o: Partial<DocBooks>): DocBooks => ({ lado: 'compra', id: o.numero ?? 'b', numero: 'FE-10', referencia: '', nit: '900111222', tercero: 'Transportes Andinos SAS', fecha: '2026-11-05', total: 1_000_000, estado: 'open', ...o })
const sg = (o: Partial<DocSiigoBS>): DocSiigoBS => ({ lado: 'compra', id: o.nombre ?? 's', nombre: 'FC-1-1', documento: 'FE10', nit: '900111222', fecha: '2026-11-06', total: 1_000_000, cuentas: ['513505'], retenciones: ['ReteFuente 4%'], centroCosto: 'Operaciones', creado: '2026-11-06', ...o })
const tipos = (r: ReturnType<typeof cruzarBooksSiigo>) => r.diferencias.map((d) => d.tipo)

test('el NIT del contacto de Books sale de los campos de impuesto o de un campo NIT', () => {
  assert.equal(nitDeContacto({ tax_reg_no: '900.111.222-3' }), '9001112223')
  assert.equal(nitDeContacto({ custom_fields: [{ label: 'NIT', value: '800.200.300' }] }), '800200300')
  assert.equal(nitDeContacto({ custom_fields: [{ label: 'Ciudad', value: 'Bogotá' }] }), '')
})

test('mapea Books y Siigo al formato del cruce', () => {
  const b = compraDeBooks({ bill_id: 7, bill_number: 'FE-10', vendor_id: 'v1', vendor_name: ' Andinos ', date: '2026-11-05', total: '1000', status: 'paid' }, new Map([['v1', '900111222']]))
  assert.deepEqual([b.id, b.nit, b.tercero, b.total], ['7', '900111222', 'Andinos', 1000])
  const c = compraDeSiigoBS({
    id: 'a',
    name: 'FC-1-3',
    date: '2026-11-06',
    total: 1000,
    supplier: { identification: '0900111222' },
    provider_invoice: { prefix: 'FE', number: 10 },
    cost_center: { name: 'Operaciones' },
    items: [{ code: '513505', taxes: [{ type: 'IVA', percentage: 19 }, { type: 'ReteICA', percentage: 0.966 }] }],
  })
  assert.deepEqual([c.documento, c.nit, c.cuentas, c.retenciones, c.centroCosto], ['FE10', '900111222', ['513505'], ['ReteICA 0.966%'], 'Operaciones'])
  assert.equal(ventaDeSiigoBS({ prefix: 'FV', number: 120, customer: { identification: '1' } }).documento, 'FV120')
})

test('empareja por número aunque cambie la forma de escribirlo', () => {
  const r = cruzarBooksSiigo([bk({ numero: 'fe 010' })], [sg({})], P)
  assert.equal(r.conteo.emparejados, 1)
  assert.deepEqual(tipos(r), [])
})

test('lo que no está en Siigo sale con sus días de atraso', () => {
  const r = cruzarBooksSiigo([bk({ numero: 'FE-99', fecha: '2026-11-20' })], [], P)
  assert.deepEqual(tipos(r), ['falta_en_siigo'])
  assert.equal(r.diferencias[0]!.diasAtraso, 13)
})

test('borradores y anuladas de Books no cuentan', () => {
  const r = cruzarBooksSiigo([bk({ estado: 'draft' }), bk({ id: 'x', estado: 'void' })], [], P)
  assert.deepEqual(tipos(r), [])
  assert.equal(r.conteo.books, 0)
})

test('sin número igual, empareja por tercero y valor en fechas cercanas', () => {
  const r = cruzarBooksSiigo([bk({ numero: 'OC-5' })], [sg({ documento: '', total: 1_000_050, fecha: '2026-11-12' })], P)
  assert.equal(r.conteo.porValor, 1)
  assert.deepEqual(tipos(r), [])
  const lejos = cruzarBooksSiigo([bk({ numero: 'OC-5' })], [sg({ documento: '', fecha: '2026-11-25' })], P)
  assert.deepEqual(tipos(lejos), ['falta_en_siigo', 'solo_en_siigo'])
})

test('valor, mes y tercero distintos se avisan', () => {
  const r = cruzarBooksSiigo([bk({ fecha: '2026-11-28', total: 1_200_000, nit: '800000001' })], [sg({ fecha: '2026-12-02', nit: '900111222' })], P)
  assert.deepEqual(tipos(r).sort(), ['mes_distinto', 'tercero_distinto', 'valor_distinto'])
})

test('una diferencia de redondeo no es diferencia', () => {
  const r = cruzarBooksSiigo([bk({ total: 1_000_080 })], [sg({})], P)
  assert.deepEqual(tipos(r), [])
})

test('lo de Siigo fuera del periodo no se reporta como hecho a mano', () => {
  const r = cruzarBooksSiigo([], [sg({ fecha: '2026-10-20' }), sg({ nombre: 'FC-1-2', id: 'z', documento: 'X1', fecha: '2026-11-15' })], P)
  assert.deepEqual(tipos(r), ['solo_en_siigo'])
  assert.equal(r.diferencias[0]!.siigo, 'FC-1-2')
})

test('con el mismo número en dos terceros prefiere el del mismo NIT', () => {
  const r = cruzarBooksSiigo([bk({ nit: '800000001' })], [sg({ id: 'a', nombre: 'FC-1-1' }), sg({ id: 'b', nombre: 'FC-1-2', nit: '800000001' })], P)
  assert.equal(r.emparejados[0]!.siigo.nombre, 'FC-1-2')
})

test('los totales por tercero muestran solo los que no cuadran', () => {
  const r = cruzarBooksSiigo([bk({}), bk({ id: 'y', numero: 'FE-11', nit: '700', tercero: 'Otro', total: 500_000 })], [sg({}), sg({ id: 'w', documento: 'FE11', nit: '700', total: 300_000 })], P)
  assert.equal(r.terceros.length, 1)
  assert.deepEqual([r.terceros[0]!.nit, r.terceros[0]!.nombre, r.terceros[0]!.diferencia], ['700', 'Otro', 200_000])
})

test('las claves son estables entre consultas', () => {
  const a = cruzarBooksSiigo([bk({ numero: 'FE-99' })], [], P)
  const b = cruzarBooksSiigo([bk({ numero: 'FE-99' })], [], { ...P, hoy: '2026-12-10' })
  assert.equal(a.diferencias[0]!.clave, b.diferencias[0]!.clave)
})

test('compra registrada distinto a lo de siempre', () => {
  const hist = [sg({ id: '1', fecha: '2026-09-01' }), sg({ id: '2', fecha: '2026-10-01' })]
  const nueva = sg({ id: '3', nombre: 'FC-1-9', fecha: '2026-11-10', cuentas: ['519595'], retenciones: [], centroCosto: 'Gerencia' })
  const r = distintoALoDeSiempre([nueva], [...hist, nueva])
  assert.deepEqual(r.map((x) => x.tipo), ['cuenta', 'retenciones', 'centro_costo'])
  assert.match(r[1]!.detalle, /sin retenciones/)
})

test('sin historial suficiente no se compara, y lo igual no avisa', () => {
  const uno = [sg({ id: '1', fecha: '2026-09-01' })]
  assert.deepEqual(distintoALoDeSiempre([sg({ id: '3', cuentas: ['999'] })], uno), [])
  const hist = [sg({ id: '1', fecha: '2026-09-01' }), sg({ id: '2', fecha: '2026-10-01' })]
  assert.deepEqual(distintoALoDeSiempre([sg({ id: '3' })], hist), [])
})
