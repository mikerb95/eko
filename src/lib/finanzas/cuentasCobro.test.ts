import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  asociarOrden,
  leerConfig,
  leerPesos,
  limpiarEnvio,
  limpiarOrden,
  listaCorreos,
  motivosGerencia,
  normOrden,
  porRevisar,
  puede,
  radicado,
  REGLAS_DEFECTO,
  saldoOrden,
  tipoArchivo,
  type CuentaCobro,
  type OrdenCompra,
} from './cuentasCobro.ts'

const HOY = '2026-12-04'
const oc = (id: number, numero: string, nit: string, valor: number, estado: OrdenCompra['estado'] = 'abierta'): OrdenCompra => ({ id, numero, nit, proveedor: 'P', concepto: '', valor, fecha: '2026-11-01', estado })
const cc = (id: number, x: Partial<CuentaCobro> = {}): CuentaCobro => ({
  id,
  estado: 'recibida',
  tipo_persona: 'natural',
  nombre: 'Ana',
  documento: '1020304050',
  correo: 'ana@x.co',
  numero: `CC-${id}`,
  fecha: '2026-12-01',
  concepto: 'Servicio',
  valor: 1_000_000,
  orden_numero: '',
  orden_id: null,
  asociacion: '',
  archivo_hash: `h${id}`,
  created_at: '2026-12-04T10:00:00Z',
  ...x,
})

const envio = (x: Record<string, unknown> = {}) => ({
  tipo_persona: 'natural',
  nombre: 'Ana Pérez',
  documento: '1.020.304.050',
  correo: 'Ana@Correo.co',
  telefono: '300 123 4567',
  numero: '15',
  fecha: '2026-12-01',
  concepto: 'Monitoreo de ruido',
  valor: '$ 1.250.000',
  orden_numero: 'OC-0045',
  ...x,
})

test('limpiarEnvio normaliza documento, correo y valor', () => {
  const e = limpiarEnvio(envio(), HOY)
  assert.equal(e.documento, '1020304050')
  assert.equal(e.correo, 'ana@correo.co')
  assert.equal(e.valor, 1_250_000)
  assert.equal(e.telefono, '3001234567')
})

test('limpiarEnvio quita el dígito de verificación del NIT', () => {
  assert.equal(limpiarEnvio(envio({ tipo_persona: 'juridica', documento: '900.659.506-9' }), HOY).documento, '900659506')
})

test('limpiarEnvio rechaza datos incompletos o raros', () => {
  assert.throws(() => limpiarEnvio(envio({ correo: 'no' }), HOY), /correo/)
  assert.throws(() => limpiarEnvio(envio({ fecha: '2026-12-05' }), HOY), /futura/)
  assert.throws(() => limpiarEnvio(envio({ valor: '500' }), HOY), /valor/)
  assert.throws(() => limpiarEnvio(envio({ tipo_persona: 'x' }), HOY), /persona natural/)
  assert.throws(() => limpiarEnvio(envio({ numero: '' }), HOY), /número/)
})

test('leerPesos entiende los formatos colombianos y descarta centavos', () => {
  assert.equal(leerPesos('1.250.000'), 1_250_000)
  assert.equal(leerPesos('1,250,000'), 1_250_000)
  assert.equal(leerPesos('1.250.000,50'), 1_250_000)
  assert.equal(leerPesos('$ 980000'), 980_000)
  assert.ok(Number.isNaN(leerPesos('')))
})

test('normOrden casa variantes del mismo número', () => {
  assert.equal(normOrden('OC-0045'), 'OC45')
  assert.equal(normOrden('oc 45'), 'OC45')
  assert.equal(normOrden('0045'), '45')
})

test('tipoArchivo mira los bytes, no el nombre', () => {
  assert.equal(tipoArchivo(new TextEncoder().encode('%PDF-1.7 ...')), 'application/pdf')
  assert.equal(tipoArchivo(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0])), 'image/jpeg')
  assert.equal(tipoArchivo(new TextEncoder().encode('<html>')), null)
})

test('radicado con año y cuatro cifras', () => {
  assert.equal(radicado(7, '2026-12-04T10:00:00Z'), 'CC-2026-0007')
})

test('asocia por el número de orden que escribió quien cobra', () => {
  const r = asociarOrden({ id: 1, documento: '1020304050', valor: 1_000_000, orden_numero: 'oc-45' }, [oc(1, 'OC-0045', '1020304050', 5_000_000), oc(2, 'OC-50', '1020304050', 1_000_000)], [])
  assert.equal(r.orden_id, 1)
  assert.equal(r.asociacion, 'numero')
})

test('el número solo (45) también encuentra OC-0045', () => {
  const r = asociarOrden({ id: 1, documento: '1020304050', valor: 1_000_000, orden_numero: '45' }, [oc(1, 'OC-0045', '1020304050', 5_000_000)], [])
  assert.equal(r.orden_id, 1)
})

test('nunca ata a la orden de otro NIT aunque el número coincida', () => {
  const r = asociarOrden({ id: 1, documento: '1020304050', valor: 1_000_000, orden_numero: 'OC-45' }, [oc(1, 'OC-45', '999888777', 5_000_000)], [])
  assert.equal(r.orden_id, null)
  assert.match(r.nota, /otro proveedor/)
})

test('sin número: la única orden del NIT con saldo', () => {
  const ordenes = [oc(1, 'OC-1', '1020304050', 800_000), oc(2, 'OC-2', '1020304050', 3_000_000)]
  const r = asociarOrden({ id: 9, documento: '1020304050', valor: 1_000_000, orden_numero: '' }, ordenes, [])
  assert.equal(r.orden_id, 2)
  assert.equal(r.asociacion, 'proveedor')
})

test('sin número y varias con saldo: gana la de saldo exacto, si no queda sin atar', () => {
  const ordenes = [oc(1, 'OC-1', '1020304050', 2_000_000), oc(2, 'OC-2', '1020304050', 1_000_000)]
  assert.equal(asociarOrden({ id: 9, documento: '1020304050', valor: 1_000_000, orden_numero: '' }, ordenes, []).orden_id, 2)
  const dos = [oc(1, 'OC-1', '1020304050', 2_000_000), oc(2, 'OC-2', '1020304050', 3_000_000)]
  const r = asociarOrden({ id: 9, documento: '1020304050', valor: 1_000_000, orden_numero: '' }, dos, [])
  assert.equal(r.orden_id, null)
  assert.deepEqual(r.candidatas, [1, 2])
})

test('el saldo descuenta las cuentas ya revisadas; ni las rechazadas ni las por revisar', () => {
  const o = oc(1, 'OC-1', '1020304050', 3_000_000)
  const cuentas = [
    cc(1, { orden_id: 1, valor: 1_000_000, estado: 'por_aprobar' }),
    cc(2, { orden_id: 1, valor: 1_500_000, estado: 'rechazada' }),
    cc(3, { orden_id: 1, valor: 500_000, estado: 'pagada' }),
    cc(5, { orden_id: 1, valor: 900_000, estado: 'recibida' }),
  ]
  assert.equal(saldoOrden(o, cuentas), 1_500_000)
  assert.equal(saldoOrden(o, cuentas, 1), 2_500_000)
  assert.equal(porRevisar(1, cuentas), 900_000)
  const r = asociarOrden({ id: 4, documento: '1020304050', valor: 2_000_000, orden_numero: '' }, [o], cuentas)
  assert.equal(r.orden_id, null)
  assert.match(r.nota, /Ninguna orden abierta/)
})

test('cuentas falsas por revisar no le quitan el saldo de la orden a la legítima', () => {
  const o = oc(1, 'OC-1', '1020304050', 2_000_000)
  const falsas = [1, 2, 3].map((i) => cc(i, { orden_id: 1, valor: 2_000_000, estado: 'recibida' }))
  assert.equal(asociarOrden({ id: 9, documento: '1020304050', valor: 2_000_000, orden_numero: '' }, [o], falsas).orden_id, 1)
  // Si Finanzas paga una de las que se atan a la misma orden, la siguiente ya supera el saldo.
  const pagada = cc(1, { orden_id: 1, valor: 2_000_000, estado: 'pagada' })
  const otra = cc(2, { orden_id: 1, valor: 2_000_000, documento: '1020304050' })
  assert.ok(motivosGerencia(otra, [pagada, otra], [o], REGLAS_DEFECTO).some((m) => m.id === 'supera_orden'))
})

test('una orden registrada después de la cuenta la manda a Gerencia, salvo que la registre Gerencia', () => {
  const c = cc(2, { orden_id: 1, valor: 100_000, created_at: '2026-12-04T10:00:00Z' })
  const pagada = cc(1, { estado: 'pagada', valor: 1, created_at: '2026-11-01T10:00:00Z' })
  const reglas = { ...REGLAS_DEFECTO, proveedor_nuevo: false }
  const tarde = { ...oc(1, 'OC-1', '1020304050', 2_000_000), created_at: '2026-12-04T11:00:00Z', creada_rol: 'finanzas' }
  assert.deepEqual(motivosGerencia(c, [pagada, c], [tarde], reglas).map((m) => m.id), ['orden_posterior'])
  assert.deepEqual(motivosGerencia(c, [pagada, c], [{ ...tarde, creada_rol: 'gerencia' }], reglas), [])
  assert.deepEqual(motivosGerencia(c, [pagada, c], [{ ...tarde, created_at: '2026-12-01T09:00:00Z' }], reglas), [])
  assert.deepEqual(motivosGerencia(c, [pagada, c], [tarde], { ...reglas, sin_orden: false }), [])
})

test('proveedor nuevo mira Pagos a proveedores; correo distinto de un NIT conocido va a Gerencia', () => {
  const reglas = { ...REGLAS_DEFECTO, sin_orden: false }
  const c = cc(2, { valor: 100_000, correo: 'ana@x.co' })
  assert.deepEqual(motivosGerencia(c, [c], [], reglas).map((m) => m.id), ['proveedor_nuevo'])
  assert.deepEqual(motivosGerencia(c, [c], [], reglas, { nitsPagados: new Set(['1020304050']) }), [])
  const pagada = cc(1, { estado: 'pagada', correo: 'ana@x.co' })
  assert.deepEqual(motivosGerencia(c, [pagada, c], [], reglas), [])
  const otro = cc(3, { valor: 100_000, correo: 'falso@y.co' })
  assert.deepEqual(motivosGerencia(otro, [pagada, otro], [], reglas).map((m) => m.id), ['correo_nuevo'])
  const conocidos = { nitsPagados: new Set(['1020304050']), correos: new Map([['1020304050', new Set(['pagos@ana.co'])]]) }
  assert.deepEqual(motivosGerencia(otro, [otro], [], reglas, conocidos).map((m) => m.id), ['correo_nuevo'])
  assert.deepEqual(motivosGerencia(otro, [otro], [], { ...reglas, proveedor_nuevo: false }, conocidos), [])
})

test('el número de la cuenta no admite enlaces ni símbolos raros', () => {
  assert.equal(limpiarEnvio(envio({ numero: 'CC-015/2026 #3' }), HOY).numero, 'CC-015/2026 #3')
  assert.equal(limpiarEnvio(envio({ numero: 'https://spam.io' }), HOY).numero, 'https//spamio')
})

test('las órdenes cerradas o anuladas no se usan', () => {
  const r = asociarOrden({ id: 1, documento: '1020304050', valor: 1_000_000, orden_numero: 'OC-1' }, [oc(1, 'OC-1', '1020304050', 5_000_000, 'cerrada')], [])
  assert.equal(r.orden_id, null)
  assert.match(r.nota, /cerrada/)
})

test('motivos de Gerencia: tope, sin orden, supera saldo, nuevo y repetida', () => {
  const o = oc(1, 'OC-1', '1020304050', 2_000_000)
  const pagada = cc(1, { estado: 'pagada', orden_id: 1, valor: 1_500_000 })
  const c = cc(2, { orden_id: 1, valor: 6_000_000 })
  const ids = motivosGerencia(c, [pagada, c], [o], REGLAS_DEFECTO).map((m) => m.id)
  assert.deepEqual(ids, ['tope', 'supera_orden'])

  const nueva = cc(3, { documento: '555444333', valor: 100_000 })
  assert.deepEqual(motivosGerencia(nueva, [nueva], [], REGLAS_DEFECTO).map((m) => m.id), ['sin_orden', 'proveedor_nuevo'])

  const rep = cc(4, { numero: 'CC-1', estado: 'recibida' })
  const ids2 = motivosGerencia(rep, [pagada, rep], [o], { ...REGLAS_DEFECTO, sin_orden: false }).map((m) => m.id)
  assert.ok(ids2.includes('repetida'))
})

test('con las reglas apagadas y bajo el tope, no hace falta Gerencia', () => {
  const c = cc(2, { valor: 100_000 })
  assert.deepEqual(motivosGerencia(c, [c], [], { tope: 0, sin_orden: false, supera_orden: false, proveedor_nuevo: false }), [])
})

test('permisos: Finanzas paga sin motivos, Gerencia aprueba, el admin no aprueba', () => {
  const c = cc(1)
  assert.equal(puede('pagar', 'finanzas', c, []).ok, true)
  assert.equal(puede('pagar', 'finanzas', c, [{ id: 'tope', texto: 'x' }]).ok, false)
  assert.equal(puede('pagar', 'gerencia', c, []).ok, false)
  assert.equal(puede('aprobar', 'admin', { estado: 'por_aprobar' }, []).ok, false)
  assert.equal(puede('aprobar', 'gerencia', { estado: 'por_aprobar' }, []).ok, true)
  assert.equal(puede('pagar', 'finanzas', { estado: 'aprobada' }, [{ id: 'tope', texto: 'x' }]).ok, true)
  assert.equal(puede('pagar', 'finanzas', { estado: 'devuelta' }, []).ok, false)
  assert.equal(puede('enviar_gerencia', 'finanzas', { estado: 'devuelta' }, []).ok, true)
  assert.equal(puede('rechazar', 'finanzas', { estado: 'pagada' }, []).ok, false)
})

test('leerConfig completa lo que falta con los valores por defecto', () => {
  const c = leerConfig({ correos_finanzas: ['a@b.co', 'malo'], reglas: { tope: 2000000, proveedor_nuevo: false } })
  assert.deepEqual(c.correos_finanzas, ['a@b.co'])
  assert.equal(c.reglas.tope, 2_000_000)
  assert.equal(c.reglas.proveedor_nuevo, false)
  assert.equal(c.reglas.sin_orden, true)
})

test('listaCorreos separa y valida', () => {
  assert.deepEqual(listaCorreos('a@b.co; C@d.co, a@b.co'), ['a@b.co', 'c@d.co'])
  assert.throws(() => listaCorreos('a@b.co, nada'), /nada/)
})

test('limpiarOrden exige número, NIT, proveedor y valor', () => {
  const o = limpiarOrden({ numero: 'OC-7', nit: '900.111.222-3', proveedor: 'Lab SAS', valor: '3.000.000' }, HOY)
  assert.equal(o.nit, '900111222')
  assert.equal(o.fecha, HOY)
  assert.throws(() => limpiarOrden({ numero: '', nit: '900111222', proveedor: 'X SAS', valor: '1000000' }, HOY), /número/)
})

test('los textos del módulo no traen guiones largos ni medios', async () => {
  const { readFile } = await import('node:fs/promises')
  const texto = await readFile(new URL('./cuentasCobro.ts', import.meta.url), 'utf8')
  for (const codigo of [0x2014, 0x2013]) assert.ok(!texto.includes(String.fromCharCode(codigo)))
})
