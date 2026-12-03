import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  chequearCuenta,
  chequearPago,
  cuentaVigente,
  enmascarar,
  limpiarConfirmacion,
  limpiarCuenta,
  listoParaAprobar,
  listoParaPagar,
  pasosBanco,
  pasosCompletos,
  puedeAprobarPago,
  puedeVerificar,
  type CuentaProveedor,
  type PagoProveedor,
  type Proveedor,
} from './pagosProveedor.ts'
import type { Cuenta } from './control.ts'

const HOY = '2026-12-02'
const prov: Proveedor = { id: 1, nit: '900111222', nombre: 'Transportes Andinos SAS', telefono: '3001234567', activo: true }
const cuenta = (o: Partial<CuentaProveedor> = {}): CuentaProveedor => ({
  id: 10,
  proveedor_id: 1,
  banco: 'Bancolombia',
  tipo: 'ahorros',
  numero: '12345678901',
  titular: 'Transportes Andinos SAS',
  titular_doc: '900111222',
  tercero_motivo: '',
  tiene_certificado: true,
  estado: 'verificada',
  es_cambio: false,
  confirmacion: null,
  cargada_por: 'finanzas@ekosolv.com',
  verificada_por: 'gerente@ekosolv.com',
  ...o,
})
const origen: Cuenta = { id: 1, alias: 'Operativa', banco: 'Banco de Bogotá', tipo: 'corriente', ultimos: '4321', activa: true }
const pago = (o: Partial<PagoProveedor> = {}): PagoProveedor => ({
  proveedor_id: 1,
  cuenta_destino_id: 10,
  cuenta_origen_id: 1,
  valor: 1_500_000,
  factura: 'FE-55',
  preparado_por: 'finanzas@ekosolv.com',
  tiene_factura: false,
  siigo: null,
  ...o,
})
const chequear = (p: PagoProveedor, o: { cuentas?: CuentaProveedor[]; otros?: any[]; tope?: number; proveedor?: Proveedor | null } = {}) =>
  chequearPago({ pago: p, proveedor: o.proveedor === undefined ? prov : o.proveedor, cuentasProveedor: o.cuentas ?? [cuenta()], cuentasOrigen: [origen], otrosPagos: o.otros ?? [], tope: o.tope ?? 5_000_000 })
const falla = (ch: ReturnType<typeof chequear>) => ch.filter((c) => c.ok === false).map((c) => c.id)

test('enmascara la cuenta con los últimos 4', () => {
  assert.equal(enmascarar('12345678901'), '…8901')
  assert.equal(enmascarar('123'), '123')
})

test('limpia la cuenta y exige motivo si está a nombre de otro', () => {
  const c = limpiarCuenta({ banco: 'Bancolombia', tipo: 'ahorros', numero: '123-456 789', titular: 'Transportes Andinos', titular_doc: '900.111.222' }, prov)
  assert.equal(c.numero, '123456789')
  assert.equal(c.tercero_motivo, '')
  assert.throws(() => limpiarCuenta({ banco: 'Bancolombia', tipo: 'ahorros', numero: '123456789', titular: 'Pedro Pérez', titular_doc: '79111222' }, prov), /otra persona/)
  const tercero = limpiarCuenta({ banco: 'Bancolombia', tipo: 'ahorros', numero: '123456789', titular: 'Pedro Pérez', titular_doc: '79111222', tercero_motivo: 'Es el representante legal y el proveedor es persona natural' }, prov)
  assert.ok(tercero.tercero_motivo.length > 10)
  assert.throws(() => limpiarCuenta({ banco: 'Bancolombia', tipo: 'plazo', numero: '123456789', titular: 'X SAS', titular_doc: '900111222' }, prov), /ahorros o corriente/)
  assert.throws(() => limpiarCuenta({ banco: 'Bancolombia', tipo: 'ahorros', numero: '12AB', titular: 'X SAS', titular_doc: '900111222' }, prov), /dígitos/)
})

test('la llamada de un cambio de cuenta va al teléfono de la ficha', () => {
  const ok = limpiarConfirmacion({ telefono: '+57 300 123 4567', con_quien: 'Ana, tesorería', fecha: HOY }, prov, 'finanzas@ekosolv.com', HOY)
  assert.equal(ok.telefono, '3001234567')
  assert.throws(() => limpiarConfirmacion({ telefono: '3119998877', con_quien: 'Ana', fecha: HOY }, prov, 'f', HOY), /ya estaba en la ficha/)
  assert.throws(() => limpiarConfirmacion({ telefono: '3001234567', con_quien: 'Ana', fecha: '2026-12-09' }, prov, 'f', HOY), /fecha/)
  assert.throws(() => limpiarConfirmacion({ telefono: '3001234567', con_quien: 'Ana', fecha: HOY }, { ...prov, telefono: '' }, 'f', HOY), /teléfono de confirmación/)
})

test('cuenta vigente: solo la verificada del mismo proveedor', () => {
  assert.equal(cuentaVigente([cuenta({ estado: 'por_verificar' })], 1), null)
  assert.equal(cuentaVigente([cuenta(), cuenta({ id: 11, proveedor_id: 2 })], 2)?.id, 11)
})

test('verificar una cuenta: certificado, titular, llamada y otra persona', () => {
  const nueva = cuenta({ estado: 'por_verificar', verificada_por: '' })
  assert.deepEqual(puedeVerificar(nueva, prov, 'gerente@ekosolv.com', 'gerencia'), { ok: true })
  assert.equal(puedeVerificar(nueva, prov, 'gerente@ekosolv.com', 'finanzas').ok, false)
  assert.equal(puedeVerificar(nueva, prov, 'finanzas@ekosolv.com', 'gerencia').ok, false)
  assert.equal(puedeVerificar({ ...nueva, tiene_certificado: false }, prov, 'gerente@ekosolv.com', 'gerencia').ok, false)
  const cambio = { ...nueva, es_cambio: true }
  assert.ok(chequearCuenta(cambio, prov, 'gerente@ekosolv.com').some((c) => c.id === 'confirmacion' && !c.ok))
  assert.equal(puedeVerificar(cambio, prov, 'gerente@ekosolv.com', 'gerencia').ok, false)
  const confirmado = { ...cambio, confirmacion: { telefono: '3001234567', con_quien: 'Ana', fecha: HOY, por: 'finanzas@ekosolv.com' } }
  assert.deepEqual(puedeVerificar(confirmado, prov, 'gerente@ekosolv.com', 'gerencia'), { ok: true })
  assert.equal(puedeVerificar(cuenta(), prov, 'gerente@ekosolv.com', 'gerencia').ok, false, 'ya verificada')
})

test('pago bajo el tope: listo sin factura ni Siigo', () => {
  const ch = chequear(pago())
  assert.deepEqual(falla(ch), [])
  assert.equal(listoParaAprobar(ch), true)
  assert.equal(listoParaPagar(ch), false, 'falta Gerencia')
})

test('pago sobre el tope exige factura y Siigo con los mismos datos', () => {
  const grande = pago({ valor: 8_000_000 })
  assert.deepEqual(falla(chequear(grande)), ['tope_factura', 'tope_siigo'])
  const siigo = { modo: 'siigo' as const, ok: true, fecha: HOY, nit: '900111222', factura: 'fe 55', valor: 8_000_000, detalle: [] }
  assert.deepEqual(falla(chequear({ ...grande, tiene_factura: true, siigo })), [])
  assert.deepEqual(falla(chequear({ ...grande, tiene_factura: true, siigo: { ...siigo, valor: 7_000_000 } })), ['tope_siigo'], 'otro valor')
  assert.deepEqual(falla(chequear({ ...grande, tiene_factura: true, siigo: { ...siigo, ok: false, detalle: ['Factura sin saldo.'] } })), ['tope_siigo'])
  const manual = { modo: 'manual' as const, fecha: HOY, por: 'Laura', nota: '' }
  assert.deepEqual(falla(chequear({ ...grande, tiene_factura: true, siigo: manual })), [])
  assert.deepEqual(falla(chequear(grande, { tope: 0 })), [], 'tope 0 = sin tope')
  assert.deepEqual(falla(chequear(pago({ valor: 5_000_000 }))), [], 'igual al tope no lo supera')
})

test('la cuenta destino debe estar verificada y ser del proveedor', () => {
  assert.deepEqual(falla(chequear(pago(), { cuentas: [cuenta({ estado: 'por_verificar' })] })), ['destino'])
  assert.deepEqual(falla(chequear(pago(), { cuentas: [cuenta({ proveedor_id: 2 })] })), ['destino'])
  assert.deepEqual(falla(chequear(pago(), { cuentas: [cuenta({ estado: 'reemplazada' })] })), ['destino'])
  assert.deepEqual(falla(chequear(pago(), { proveedor: { ...prov, activo: false } })), ['destino'])
})

test('la misma factura no se paga dos veces; anulados y devueltos no cuentan', () => {
  assert.deepEqual(falla(chequear(pago(), { otros: [{ id: 3, proveedor_id: 1, factura: 'fe-55', estado: 'pagado' }] })), ['factura_unica'])
  assert.deepEqual(falla(chequear(pago(), { otros: [{ id: 3, proveedor_id: 1, factura: 'FE55', estado: 'anulado' }, { id: 4, proveedor_id: 1, factura: 'FE55', estado: 'rechazado' }] })), [])
  assert.deepEqual(falla(chequear(pago(), { otros: [{ id: 3, proveedor_id: 2, factura: 'FE55', estado: 'pagado' }] })), [], 'otro proveedor')
  assert.deepEqual(falla(chequear(pago({ id: 3 }), { otros: [{ id: 3, proveedor_id: 1, factura: 'FE55', estado: 'por_aprobar' }] })), [], 'el mismo pago')
  assert.deepEqual(falla(chequear(pago({ factura: ' ' }))), ['factura_unica'])
})

test('aprobación: solo Gerencia y nunca quien preparó', () => {
  const p = pago({ estado: 'por_aprobar' })
  assert.deepEqual(puedeAprobarPago(p, 'gerente@ekosolv.com', 'gerencia'), { ok: true })
  assert.equal(puedeAprobarPago(p, 'finanzas@ekosolv.com', 'gerencia').ok, false)
  assert.equal(puedeAprobarPago(p, 'admin', 'admin').ok, false)
  assert.equal(puedeAprobarPago({ ...p, estado: 'aprobado' }, 'gerente@ekosolv.com', 'gerencia').ok, false)
  const ch = chequear({ ...p, aprobado_por: 'gerente@ekosolv.com', aprobado_rol: 'gerencia' })
  assert.equal(listoParaPagar(ch), true)
})

test('pasos del banco con el número completo y el titular', () => {
  const pasos = pasosBanco(pago(), cuenta(), origen)
  assert.ok(pasos.some((x) => x.texto.includes('12345678901')))
  assert.ok(pasos.some((x) => x.texto.includes('$1.500.000')))
  assert.equal(pasosCompletos(pasos, pasos.map((x) => x.id)), true)
  assert.equal(pasosCompletos(pasos, ['origen']), false)
})
