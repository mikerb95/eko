import { test } from 'node:test'
import assert from 'node:assert/strict'
import { documentos, estadoTrasCambio, INSTRUCCIONES, NOTA_PORTAL, TAMANO_MAXIMO, validarArchivo, vistaEntregas, type Entrega } from './entregas.ts'
import { SIN_MARCA } from '../conectores/pendientesFinanzas.ts'

test('cada documento del checklist tiene instrucciones propias', () => {
  for (const d of documentos()) assert.ok(INSTRUCCIONES[d.id], `falta la instrucción de ${d.id}`)
  for (const id of Object.keys(INSTRUCCIONES)) assert.ok(documentos().some((d) => d.id === id), `${id} ya no está en el checklist`)
})

test('las instrucciones no traen guiones largos ni medios', () => {
  const texto = JSON.stringify(INSTRUCCIONES)
  for (const codigo of [0x2014, 0x2013]) assert.ok(!texto.includes(String.fromCharCode(codigo)))
})

test('validarArchivo revisa documento, tamaño y tipo', () => {
  assert.deepEqual(validarArchivo('doc-rut', 'rut.pdf', 1000), { ok: true, mime: 'application/pdf' })
  assert.equal(validarArchivo('doc-rut', 'rut.xlsx', 1000).ok, false)
  assert.equal(validarArchivo('doc-rut', 'rut.pdf', 0).ok, false)
  assert.equal(validarArchivo('doc-rut', 'rut.pdf', TAMANO_MAXIMO + 1).ok, false)
  assert.equal(validarArchivo('no-existe', 'a.pdf', 10).ok, false)
  assert.equal(validarArchivo('acc-siigo', 'a.pdf', 10).ok, false, 'un acceso no se entrega como archivo')
  assert.equal(validarArchivo('doc-extracto-bancolombia', 'EXTRACTO.CSV', 10).ok, true, 'la extensión no distingue mayúsculas')
  assert.equal(validarArchivo('doc-facturas-xml', 'facturas.zip', 10).ok, true)
  assert.equal(validarArchivo('doc-facturas-xml', 'sin-extension', 10).ok, false)
})

test('estadoTrasCambio marca listo al completar y solo deshace lo que marcó el portal', () => {
  assert.equal(estadoTrasCambio(undefined, 0, 1), null)
  assert.equal(estadoTrasCambio(undefined, 1, 1)?.estado, 'listo')
  assert.equal(estadoTrasCambio(undefined, 2, 5), null, 'faltan archivos')
  assert.equal(estadoTrasCambio({ ...SIN_MARCA, estado: 'pedido' }, 5, 5)?.estado, 'listo')
  const delPortal = { ...SIN_MARCA, estado: 'listo' as const, nota: `${NOTA_PORTAL}: 1 archivo.` }
  assert.equal(estadoTrasCambio(delPortal, 0, 1)?.estado, 'pendiente')
  const aMano = { ...SIN_MARCA, estado: 'listo' as const, nota: 'Lo mandó por correo' }
  assert.equal(estadoTrasCambio(aMano, 0, 1), null, 'lo marcado a mano no se toca')
  assert.equal(estadoTrasCambio({ ...SIN_MARCA, estado: 'no_aplica' as const, nota: 'No usan ese banco' }, 1, 1), null)
})

test('vistaEntregas cuenta lo entregado sin contar lo que no aplica', () => {
  const e = (id: number, pendiente_id: string): Entrega => ({ id, pendiente_id, nombre: 'a.pdf', mime: 'application/pdf', tamano: 10, nota: '', subido_por: 'u', subido_nombre: 'U', created_at: '2026-12-04' })
  const v = vistaEntregas([e(1, 'doc-rut'), e(2, 'doc-facturas-xml')], { 'doc-bogota-masivos': { ...SIN_MARCA, estado: 'no_aplica', nota: 'No usan pagos masivos allí' } })
  assert.equal(v.total, documentos().length - 1)
  assert.equal(v.entregados, 1)
  const fact = v.items.find((i) => i.id === 'doc-facturas-xml')!
  assert.equal(fact.entregado, false, 'son 5 facturas, va 1')
  assert.equal(fact.archivos.length, 1)
})
