import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bancoId, conciliar, puntaje, resumen, sugerencias, type MovConc, type Pareja, type Registro } from './conciliacion.ts'
import { comparar, inicioSemana, itemsNomina, limpiarParametrosFlujo, PARAMETROS_FLUJO, proyectar, realPorSemana, reporteMes, semanas, type ItemFlujo } from './flujoCaja.ts'

const mov = (o: Partial<MovConc> & { id: number; valor: number; fecha: string }): MovConc => ({ banco: 'bancolombia', cuenta: '1234', descripcion: '', referencia: '', tipo_gasto: '', ...o })
const reg = (o: Partial<Registro> & { ref: string; valor: number; fecha: string }): Registro => ({ origen: 'prov_pago', sentido: 'salida', texto: o.ref, tercero: '', ...o })

test('banco de un texto libre', () => {
  assert.equal(bancoId('Bancolombia S.A.'), 'bancolombia')
  assert.equal(bancoId('Banco de Bogotá'), 'bogota')
})

test('puntaje: valor, sentido, ventana de días y cuenta de origen', () => {
  const m = mov({ id: 1, valor: -500000, fecha: '2026-11-10', descripcion: 'PAGO A LABORATORIO ANDES' })
  assert.equal(puntaje(m, reg({ ref: 'a', valor: 500000, fecha: '2026-11-10', banco: 'Bancolombia', cuenta: '1234' })), 0)
  assert.equal(puntaje(m, reg({ ref: 'a', valor: 500001, fecha: '2026-11-10' })) !== null, true, 'un peso de redondeo')
  assert.equal(puntaje(m, reg({ ref: 'a', valor: 500005, fecha: '2026-11-10' })), null)
  assert.equal(puntaje(m, reg({ ref: 'a', valor: 500000, fecha: '2026-11-20' })), null)
  assert.equal(puntaje(m, reg({ ref: 'a', valor: 500000, fecha: '2026-11-10', sentido: 'entrada' })), null)
  assert.equal(puntaje(m, reg({ ref: 'a', valor: 500000, fecha: '2026-11-10', banco: 'Banco de Bogotá' })), null)
  assert.equal(puntaje(m, reg({ ref: 'a', valor: 500000, fecha: '2026-11-10', banco: 'Bancolombia', cuenta: '9999' })), null)
  const conNombre = puntaje(m, reg({ ref: 'a', valor: 500000, fecha: '2026-11-11', tercero: 'Laboratorio Andes SAS' }))!
  const sinNombre = puntaje(m, reg({ ref: 'b', valor: 500000, fecha: '2026-11-11', tercero: 'Otro proveedor' }))!
  assert.ok(conNombre < sinNombre, 'el nombre en la descripción desempata')
})

test('conciliar: una pareja por familia, gastos fuera, empates sin decidir y registros sin movimiento', () => {
  const movs = [
    mov({ id: 1, valor: -500000, fecha: '2026-11-10' }),
    mov({ id: 2, valor: -4000, fecha: '2026-11-10', tipo_gasto: 'gmf' }),
    mov({ id: 3, valor: 2000000, fecha: '2026-11-12' }),
    mov({ id: 4, valor: -300000, fecha: '2026-11-15' }),
    mov({ id: 5, valor: -777, fecha: '2026-11-16' }),
  ]
  const registros = [
    reg({ ref: 'prov:1', valor: 500000, fecha: '2026-11-10' }),
    reg({ ref: 'siigo:x', origen: 'siigo_egreso', valor: 500000, fecha: '2026-11-11' }),
    reg({ ref: 'books:1', origen: 'books_cobro', sentido: 'entrada', valor: 2000000, fecha: '2026-11-11' }),
    reg({ ref: 'prov:2', valor: 300000, fecha: '2026-11-14' }),
    reg({ ref: 'prov:3', valor: 300000, fecha: '2026-11-16' }),
    reg({ ref: 'prov:9', valor: 999999, fecha: '2026-11-13' }),
  ]
  const r = conciliar(movs, registros, [], [])
  assert.deepEqual(r.nuevas.map((p) => `${p.mov_id}:${p.ref}`).sort(), ['1:prov:1', '1:siigo:x', '3:books:1'])
  assert.deepEqual(r.empates, [{ mov_id: 4, refs: ['prov:2', 'prov:3'] }])
  assert.deepEqual(r.sinPareja.sort(), [4, 5])
  assert.deepEqual(r.registrosSinMov.map((x) => x.ref).sort(), ['prov:2', 'prov:3', 'prov:9'])
})

test('conciliar respeta lo existente y lo rechazado', () => {
  const movs = [mov({ id: 1, valor: -500000, fecha: '2026-11-10' }), mov({ id: 2, valor: -500000, fecha: '2026-11-20' })]
  const registros = [reg({ ref: 'prov:1', valor: 500000, fecha: '2026-11-10' }), reg({ ref: 'prov:2', valor: 500000, fecha: '2026-11-20' })]
  const manual: Pareja = { mov_id: 1, familia: 'panel', origen: 'prov_pago', ref: 'prov:2', ref_texto: '', ref_fecha: '', ref_valor: 500000, auto: false, nota: '' }
  const r = conciliar(movs, registros, [manual], [{ mov_id: 2, ref: 'prov:1' }])
  assert.deepEqual(r.nuevas, [], 'prov:2 ya está usado y prov:1 fue rechazado para el 2')
  assert.deepEqual(r.sinPareja, [2])
})

test('lote: un débito por el total cubre sus pagos', () => {
  const movs = [mov({ id: 1, valor: -1500000, fecha: '2026-11-10' })]
  const registros = [
    reg({ ref: 'lote:1', origen: 'lote', valor: 1500000, fecha: '2026-11-10', incluye: ['prov:1', 'prov:2'] }),
    reg({ ref: 'prov:1', valor: 1000000, fecha: '2026-11-10' }),
    reg({ ref: 'prov:2', valor: 500000, fecha: '2026-11-10' }),
  ]
  const r = conciliar(movs, registros, [], [])
  assert.deepEqual(r.nuevas.map((p) => p.ref), ['lote:1'])
  assert.deepEqual(r.registrosSinMov, [], 'los pagos del lote quedan cubiertos')
  const suelto = conciliar([mov({ id: 2, valor: -1000000, fecha: '2026-11-10' })], registros, [], [])
  assert.deepEqual(suelto.nuevas.map((p) => p.ref), ['prov:1'])
  assert.deepEqual(suelto.registrosSinMov.map((x) => x.ref), ['prov:2'], 'el lote no se reporta; el pago suelto que falta sí')
})

test('sugerencias y resumen', () => {
  const m = mov({ id: 1, valor: -100000, fecha: '2026-11-10' })
  const s = sugerencias(m, [reg({ ref: 'a', valor: 101000, fecha: '2026-11-01' }), reg({ ref: 'b', valor: 100000, fecha: '2026-11-30' }), reg({ ref: 'c', valor: 150000, fecha: '2026-11-10' })], new Set())
  assert.deepEqual(s.map((x) => x.ref), ['b', 'a'])
  const movs = [mov({ id: 1, valor: -100, fecha: '2026-11-01' }), mov({ id: 2, valor: -5, fecha: '2026-11-01', tipo_gasto: 'gmf' }), mov({ id: 3, valor: 300, fecha: '2026-11-02' })]
  assert.deepEqual(resumen(movs, [{ mov_id: 1 } as Pareja]), { movimientos: 3, conciliados: 1, gastos: 1, sinPareja: 1, entradas: 300, salidas: 105 })
})

// ------------------------------------------------------------------ flujo

test('semanas desde el lunes', () => {
  assert.equal(inicioSemana('2026-12-04'), '2026-11-30')
  assert.equal(inicioSemana('2026-11-30'), '2026-11-30')
  assert.equal(inicioSemana('2026-12-06'), '2026-11-30')
  assert.deepEqual(semanas('2026-12-04', 2), [{ inicio: '2026-11-30', fin: '2026-12-06' }, { inicio: '2026-12-07', fin: '2026-12-13' }])
})

test('nómina estimada: neto al final del mes o por quincenas y planilla', () => {
  const t = { salarios: 10_000_000, auxilio: 498_190, aportes: 2_000_000, personas: 3 }
  const m = itemsNomina(t, PARAMETROS_FLUJO, '2026-12-01', '2027-01-31')
  assert.deepEqual(m.map((x) => `${x.fecha} ${x.valor}`), ['2026-12-31 9698190', '2026-12-10 2800000', '2027-01-31 9698190', '2027-01-10 2800000'])
  const q = itemsNomina(t, { ...PARAMETROS_FLUJO, nomina: 'quincenal' }, '2026-12-01', '2026-12-31')
  assert.deepEqual(q.filter((x) => x.concepto.startsWith('Nómina')).map((x) => x.valor), [4849095, 4849095])
  assert.deepEqual(itemsNomina({ ...t, personas: 0 }, PARAMETROS_FLUJO, '2026-12-01', '2026-12-31'), [])
  assert.throws(() => limpiarParametrosFlujo({ diaPila: 31 }, PARAMETROS_FLUJO), /entre 1 y 28/)
})

test('proyección: vencido a la semana actual, saldo corrido y sin saldo', () => {
  const it = (fecha: string, valor: number, sentido: 'entrada' | 'salida'): ItemFlujo => ({ fecha, valor, sentido, concepto: fecha, categoria: sentido === 'entrada' ? 'cobros' : 'proveedores', origen: 'Books', estimado: false })
  const items = [it('2026-11-20', 1_000_000, 'entrada'), it('2026-12-02', 300_000, 'salida'), it('2026-12-09', 2_000_000, 'salida'), it('2027-03-01', 9, 'salida')]
  const p = proyectar(items, 5_000_000, '2026-12-04', 3)
  assert.deepEqual(p.map((s) => [s.inicio, s.entradas, s.salidas, s.saldoFinal]), [['2026-11-30', 1_000_000, 300_000, 5_700_000], ['2026-12-07', 0, 2_000_000, 3_700_000], ['2026-12-14', 0, 0, 3_700_000]])
  assert.equal(p[0]!.items[0]!.vencido, true)
  assert.equal(proyectar(items, null, '2026-12-04', 2)[1]!.saldoFinal, null)
})

test('real por semana, comparación con la foto y reporte del mes', () => {
  const movs = [
    { fecha: '2026-11-24', valor: 2_000_000, categoria: 'cobros' as const },
    { fecha: '2026-11-25', valor: -500_000, categoria: 'proveedores' as const },
    { fecha: '2026-11-26', valor: -4_000, categoria: 'gastos_bancarios' as const },
    { fecha: '2026-12-01', valor: -100_000, categoria: 'otras_salidas' as const },
  ]
  const ss = semanas('2026-11-24', 2)
  const real = realPorSemana(movs, ss)
  assert.deepEqual(real.map((r) => [r.entradas, r.salidas, r.movimientos]), [[2_000_000, 504_000, 3], [0, 100_000, 1]])
  const c = comparar([{ semana: '2026-11-16', entradas: 0, salidas: 0, porCategoria: {} }, { semana: '2026-11-30', entradas: 500_000, salidas: 50_000, porCategoria: { proveedores: 50_000 } }], real)
  assert.equal(c[0]!.proyectado, null, 'sin foto para esa semana')
  assert.equal(c[1]!.difEntradas, -500_000)
  assert.equal(c[1]!.difSalidas, 50_000)
  const r = reporteMes(movs, '2026-11')
  assert.equal(r.entradas, 2_000_000)
  assert.equal(r.salidas, 504_000)
  assert.equal(r.neto, 1_496_000)
  assert.equal(r.filas.find((f) => f.id === 'gastos_bancarios')!.valor, 4_000)
})
