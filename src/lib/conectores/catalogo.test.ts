import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AUTOMATIZACIONES_PORTAL,
  INTEGRACIONES,
  evaluarAutomatizacion,
  evaluarIntegracion,
  evaluarRegistro,
  evaluarTarea,
  semaforoGeneral,
  type Registro,
} from './catalogo.ts'

const AHORA = new Date('2026-12-04T15:00:00Z')
const haceDias = (n: number) => new Date(AHORA.getTime() - n * 86_400_000).toISOString()
const integ = (id: string) => INTEGRACIONES.find((i) => i.id === id)!
const prueba = (ok: boolean, dias: number) => ({ ok, detalle: ok ? 'Respondió' : 'invalid_client', probado_por: 'Mike', probado_at: haceDias(dias) })

test('integración: sin variables es rojo y dice cuáles faltan', () => {
  const e = evaluarIntegracion(integ('siigo'), ['SIIGO_ACCESS_KEY'], null, AHORA)
  assert.equal(e.color, 'rojo')
  assert.match(e.motivo, /SIIGO_ACCESS_KEY/)
})

test('integración probable: sin probar amarillo, prueba buena verde, vieja amarillo, fallida rojo', () => {
  const z = integ('zoho_crm')
  assert.equal(evaluarIntegracion(z, [], null, AHORA).color, 'amarillo')
  assert.equal(evaluarIntegracion(z, [], prueba(true, 2), AHORA).color, 'verde')
  assert.equal(evaluarIntegracion(z, [], prueba(true, 8), AHORA).color, 'amarillo')
  assert.equal(evaluarIntegracion(z, [], prueba(false, 0), AHORA).color, 'rojo')
})

test('integración no probable: configurada basta para verde', () => {
  assert.equal(evaluarIntegracion(integ('correo'), [], null, AHORA).color, 'verde')
})

test('registro: falla rojo, sin verificar amarillo, verificación vencida amarillo, reciente verde, retirado gris', () => {
  assert.equal(evaluarRegistro({ estado: 'falla', verificado_at: haceDias(1) }, AHORA).color, 'rojo')
  assert.equal(evaluarRegistro({ estado: 'conectado', verificado_at: '' }, AHORA).color, 'amarillo')
  assert.equal(evaluarRegistro({ estado: 'conectado', verificado_at: haceDias(31) }, AHORA).color, 'amarillo')
  assert.equal(evaluarRegistro({ estado: 'conectado', verificado_at: haceDias(3) }, AHORA).color, 'verde')
  assert.equal(evaluarRegistro({ estado: 'retirado', verificado_at: haceDias(3) }, AHORA).color, 'gris')
})

const reg = (p: Partial<Registro>): Registro => ({ id: 1, persona: 'Karen Monroy', conector: 'zoho_projects', cuenta: '', escritura: 'preguntar', estado: 'conectado', verificado_at: haceDias(2), verificado_por: 'Mike', nota: '', ...p })

test('tarea: verde solo si todos sus conectores están listos en el Claude de la misma persona', () => {
  const t = { persona: 'Karen Monroy', conectores: ['zoho_projects', 'zoho_crm'] }
  const soloProjects = evaluarTarea(t, [reg({})], AHORA)
  assert.equal(soloProjects.color, 'rojo')
  assert.match(soloProjects.motivo, /Zoho CRM/)
  assert.equal(evaluarTarea(t, [reg({}), reg({ id: 2, conector: 'zoho_crm' })], AHORA).color, 'verde')
  // El conector de otra persona no cuenta.
  assert.equal(evaluarTarea(t, [reg({}), reg({ id: 2, conector: 'zoho_crm', persona: 'Mario Castilla' })], AHORA).color, 'rojo')
  // Un registro retirado tampoco.
  assert.equal(evaluarTarea(t, [reg({}), reg({ id: 2, conector: 'zoho_crm', estado: 'retirado' })], AHORA).color, 'rojo')
})

test('tarea: con dos registros del mismo conector vale el mejor', () => {
  const t = { persona: 'Karen Monroy', conectores: ['zoho_projects'] }
  assert.equal(evaluarTarea(t, [reg({ estado: 'falla' }), reg({ id: 2 })], AHORA).color, 'verde')
})

test('tarea sin conectores asignados queda en amarillo', () => {
  assert.equal(evaluarTarea({ persona: 'Karen Monroy', conectores: [] }, [], AHORA).color, 'amarillo')
})

test('automatización del panel toma el peor color de sus integraciones', () => {
  const diario = AUTOMATIZACIONES_PORTAL.find((a) => a.id === 'finanzas-diario')!
  const estados = [evaluarIntegracion(integ('cron'), [], null, AHORA), evaluarIntegracion(integ('correo'), ['RESEND_API_KEY'], null, AHORA)]
  const e = evaluarAutomatizacion(diario, estados)
  assert.equal(e.color, 'rojo')
  assert.match(e.motivo, /Correo/)
})

test('cada automatización del panel pide integraciones que existen', () => {
  const ids = new Set(INTEGRACIONES.map((i) => i.id))
  for (const a of AUTOMATIZACIONES_PORTAL) for (const n of a.necesita) assert.ok(ids.has(n), `${a.id} pide ${n}`)
})

test('semáforo general: el peor color y los conteos', () => {
  assert.deepEqual(semaforoGeneral(['verde', 'amarillo', 'verde']), { color: 'amarillo', total: 3, verdes: 2, amarillos: 1, rojos: 0 })
  assert.equal(semaforoGeneral(['verde', 'rojo', 'amarillo']).color, 'rojo')
  assert.equal(semaforoGeneral([]).color, 'verde')
})
