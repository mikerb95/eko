import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aplicarCambio, GRUPOS, PENDIENTES, QUIENES, validarCambio, vista } from './pendientesFinanzas.ts'

test('catálogo: ids únicos, grupos y responsables conocidos', () => {
  const ids = PENDIENTES.map((p) => p.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const p of PENDIENTES) {
    assert.ok(GRUPOS.some((g) => g.id === p.grupo), p.id)
    assert.ok(QUIENES.includes(p.quien), p.id)
    assert.ok(p.modulos.every((m) => m === 'General' || /^[ABC][1-5]$/.test(m)), p.id)
    assert.ok(!/[\u2013\u2014]/.test(p.titulo + p.para), `sin rayas largas: ${p.id}`)
  }
})

test('cambios: no aplica exige motivo, historial y reapertura', () => {
  assert.equal(validarCambio('nada', 'listo', '').ok, false)
  assert.equal(validarCambio('doc-rut', 'otro', '').ok, false)
  assert.equal(validarCambio('doc-rut', 'no_aplica', 'no').ok, false)
  assert.equal(validarCambio('doc-rut', 'no_aplica', 'Ya está en Ajustes').ok, true)
  const a = aplicarCambio(undefined, 'pedido', 'Se le pidió a Finanzas el lunes', 'Mike', '2026-12-04T10:00:00Z')
  const b = aplicarCambio(a, 'listo', 'Se le pidió a Finanzas el lunes', 'Mike', '2026-12-05T10:00:00Z')
  const c = aplicarCambio(b, 'pendiente', 'Llegó incompleto', 'Gerente', '2026-12-06T10:00:00Z')
  assert.deepEqual(c.historial.map((h) => h.texto), ['Pedido, esperando respuesta. Nota: Se le pidió a Finanzas el lunes', 'Listo', 'Pendiente. Nota: Llegó incompleto'])
  assert.equal(aplicarCambio(c, 'pendiente', 'Llegó incompleto', 'x', 'y').historial.length, 3, 'sin cambios no ensucia el historial')
})

test('vista: avance sin contar lo que no aplica, abiertos por responsable y variables', () => {
  const marcas = {
    'doc-rut': aplicarCambio(undefined, 'listo', '', 'Mike', 't'),
    'doc-nomina': aplicarCambio(undefined, 'no_aplica', 'Nómina no se coteja', 'Mike', 't'),
  }
  const v = vista(marcas, (n) => n === 'SIIGO_USERNAME')
  assert.equal(v.total, PENDIENTES.length - 1)
  assert.equal(v.listos, 1)
  assert.equal(Object.values(v.porQuien).reduce((a, b) => a + b, 0), PENDIENTES.length - 2)
  assert.deepEqual(v.items.find((i) => i.id === 'acc-siigo')!.variablesListas, ['SIIGO_USERNAME'])
})
