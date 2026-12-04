import { test } from 'node:test'
import assert from 'node:assert/strict'
import { avisosNuevos, diaADia, fechaPago, huecos, limpiarConfigAlerta, CONFIG_ALERTA, saldoViejo, simular, SIN_AVISOS } from './alertaCaja.ts'
import type { ItemFlujo } from './flujoCaja.ts'

const sale = (fecha: string, valor: number, concepto = 'pago'): ItemFlujo => ({ fecha, valor, concepto, sentido: 'salida', categoria: 'proveedores', origen: 'Panel', estimado: false })
const entra = (fecha: string, valor: number): ItemFlujo => ({ fecha, valor, concepto: 'cobro', sentido: 'entrada', categoria: 'cobros', origen: 'Books', estimado: false })
const HOY = '2026-12-04'
const HASTA = '2027-01-31'

test('el ejemplo del pedido: 7 millones, cuenta de 5 hoy y de 2 mañana', () => {
  const items = [sale(HOY, 5_000_000, 'Cuenta de cobro A'), sale('2026-12-05', 2_000_000, 'Cuenta de cobro B')]
  const dias = diaADia(items, 7_000_000, HOY, HASTA)
  assert.deepEqual(dias.map((d) => [d.fecha, d.saldoSin]), [[HOY, 2_000_000], ['2026-12-05', 0]])
  // Sin colchón, quedar en 0 no es hueco: alcanza justo.
  assert.equal(huecos(dias, items, 7_000_000, 0, HOY).length, 0)
  // Con colchón de 1 millón, mañana hay hueco: falta 1 millón.
  const [h] = huecos(dias, items, 7_000_000, 1_000_000, HOY)
  assert.equal(h!.fecha, '2026-12-05')
  assert.equal(h!.debe, 7_000_000)
  assert.equal(h!.caja, 7_000_000)
  assert.equal(h!.queda, 0)
  assert.equal(h!.falta, 1_000_000)
  assert.equal(h!.delDia[0]!.concepto, 'Cuenta de cobro B')
})

test('una orden de compra para mañana que no alcanza dispara la alerta con la diferencia', () => {
  const items = [sale(HOY, 5_000_000), sale('2026-12-05', 2_000_000)]
  const s = simular(items, 7_000_000, HOY, HASTA, { fecha: '2026-12-05', valor: 1_500_000, concepto: 'OC-45' }, 0)
  assert.equal(s.alerta, true)
  const sin = s.lineas.find((l) => l.linea === 'sin')!
  assert.equal(sin.antes, 0)
  assert.equal(sin.despues, -1_500_000)
  assert.equal(sin.falta, 1_500_000)
  assert.equal(sin.yaHabia, false)
})

test('las dos líneas: un cobro esperado salva la línea "con" pero no la "sin"', () => {
  const items = [entra('2026-12-10', 4_000_000), sale('2026-12-12', 6_000_000)]
  const hs = huecos(diaADia(items, 3_000_000, HOY, HASTA), items, 3_000_000, 0, HOY)
  assert.deepEqual(hs.map((h) => h.linea), ['sin'])
  assert.equal(hs[0]!.queda, -3_000_000)
  assert.equal(hs[0]!.caja, 3_000_000)
})

test('lo vencido cuenta hoy y lo que pasa del horizonte no cuenta', () => {
  const items = [sale('2026-11-20', 1_000_000), sale('2027-03-01', 9_000_000)]
  const dias = diaADia(items, 500_000, HOY, HASTA)
  assert.deepEqual(dias.map((d) => d.fecha), [HOY])
  const [h] = huecos(dias, items, 500_000, 0, HOY)
  assert.equal(h!.fecha, HOY)
  assert.equal(h!.delDia[0]!.vencida, true)
})

test('el peor día queda después del primer hueco', () => {
  const items = [sale('2026-12-06', 2_000_000), sale('2026-12-20', 3_000_000), entra('2026-12-15', 500_000)]
  const [h] = huecos(diaADia(items, 1_000_000, HOY, HASTA), items, 1_000_000, 0, HOY).filter((x) => x.linea === 'con')
  assert.equal(h!.fecha, '2026-12-06')
  assert.equal(h!.peor.fecha, '2026-12-20')
  assert.equal(h!.peor.falta, 3_500_000)
})

test('simular una entrada o un pago antes de un hueco que ya existía', () => {
  const items = [sale('2026-12-20', 5_000_000)]
  const s = simular(items, 2_000_000, HOY, HASTA, { fecha: '2026-12-10', valor: 100_000, concepto: 'x' }, 0)
  const sin = s.lineas.find((l) => l.linea === 'sin')!
  assert.equal(sin.yaHabia, true)
  assert.equal(sin.peor.fecha, '2026-12-20')
  assert.equal(sin.peor.queda, -3_100_000)
})

test('una obligación vencida se simula como de hoy', () => {
  const s = simular([], 1_000_000, HOY, HASTA, { fecha: '2026-10-01', valor: 400_000, concepto: 'x' }, 800_000)
  assert.equal(s.fecha, HOY)
  assert.equal(s.lineas[0]!.despues, 600_000)
  assert.equal(s.alerta, true)
  assert.equal(s.lineas[0]!.falta, 200_000)
})

test('avisar una sola vez por hueco', () => {
  const h = (linea: 'con' | 'sin', fecha: string, falta = 100) => ({ linea, fecha, falta, debe: 0, caja: 0, queda: -falta, colchon: 0, peor: { fecha, queda: -falta, falta }, delDia: [] })
  const a = avisosNuevos(SIN_AVISOS, [h('sin', '2026-12-10')])
  assert.equal(a.nuevos.length, 1)
  // Mismo hueco al día siguiente: nada. Peor pero misma fecha: nada.
  assert.equal(avisosNuevos(a.estado, [h('sin', '2026-12-10', 900)]).nuevos.length, 0)
  // Vencido: la fecha avanza con hoy, no se repite.
  assert.equal(avisosNuevos(a.estado, [h('sin', '2026-12-11')]).nuevos.length, 0)
  // Llega antes: se avisa.
  assert.equal(avisosNuevos(a.estado, [h('sin', '2026-12-08')]).nuevos.length, 1)
  // Se cierra y vuelve: se avisa otra vez.
  const cerrado = avisosNuevos(a.estado, [])
  assert.deepEqual(cerrado.estado, SIN_AVISOS)
  assert.equal(avisosNuevos(cerrado.estado, [h('sin', '2026-12-10')]).nuevos.length, 1)
  // Aparece en la otra línea: se avisa esa.
  assert.deepEqual(avisosNuevos(a.estado, [h('sin', '2026-12-10'), h('con', '2026-12-15')]).nuevos.map((x) => x.linea), ['con'])
})

test('configuración: colchón en pesos y plazo de pago', () => {
  assert.deepEqual(limpiarConfigAlerta({ colchon: '$ 3.000.000', plazoPago: '15' }, CONFIG_ALERTA), { colchon: 3_000_000, plazoPago: 15 })
  assert.deepEqual(limpiarConfigAlerta({}, { colchon: 5, plazoPago: 2 }), { colchon: 5, plazoPago: 2 })
  assert.throws(() => limpiarConfigAlerta({ plazoPago: 500 }, CONFIG_ALERTA))
  assert.throws(() => limpiarConfigAlerta({ plazoPago: 1.5 }, CONFIG_ALERTA))
})

test('fecha de pago y saldo viejo', () => {
  assert.equal(fechaPago('2026-12-20', '2026-12-01', 30, HOY), '2026-12-20')
  assert.equal(fechaPago('', '2026-12-01', 30, HOY), '2026-12-31')
  assert.equal(fechaPago('', '', 30, HOY), HOY)
  assert.equal(saldoViejo('2026-11-27', HOY), false)
  assert.equal(saldoViejo('2026-11-26', HOY), true)
})
