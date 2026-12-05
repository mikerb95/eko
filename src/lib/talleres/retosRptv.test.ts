import { test } from 'node:test'
import assert from 'node:assert/strict'
import { AREA_IDS, AREA_SALA_IDS, AREAS_ACADEMIA, nombreModulo } from '../academia/reglas.ts'
import { PASOS_SKILL } from '../rptv/contenido.ts'
import { CELULAR_TALLER2 } from './ejemplos2.ts'
import { herramientasDe } from './herramientas.ts'
import { registroSala } from './reglas.ts'
import { RETOS_TALLER2 } from './retos2.ts'
import { retosParaArea } from './retosRptv.ts'

test('RPTV se puede elegir en la sala, pero no entra al programa de la academia', () => {
  assert.ok(AREA_SALA_IDS.includes('rptv'))
  assert.ok(!AREA_IDS.includes('rptv'))
  assert.ok(!AREAS_ACADEMIA.some((a) => a.id === 'rptv'))
  assert.equal(nombreModulo('rptv'), 'Gestión administrativa · RPTV')
  const r = registroSala({ nombre: 'ana', apellido: 'pérez', correo: 'ana@ejemplo.com', area: 'rptv' }, AREA_SALA_IDS)
  assert.ok(!('error' in r))
})

test('RPTV ve los 6 pasos de /rptv con los mismos ids de los retos', () => {
  const retos = retosParaArea(RETOS_TALLER2, 'rptv')
  assert.deepEqual(retos.map((r) => r.id), RETOS_TALLER2.map((r) => r.id))
  retos.forEach((r, i) => {
    assert.equal(r.titulo, PASOS_SKILL[i]!.titulo)
    assert.equal(r.peticion.rptv, PASOS_SKILL[i]!.texto)
    assert.equal(r.descarga, undefined)
    assert.ok(!/zoho|ekosolv/i.test(JSON.stringify(r)), `el reto ${r.id} habla de Zoho o Ekosolv`)
  })
})

test('las demás áreas siguen viendo los retos de siempre', () => {
  assert.deepEqual(retosParaArea(RETOS_TALLER2, 'finanzas'), RETOS_TALLER2)
})

test('RPTV tiene ejemplo en las escenas con ejemplos por área y herramientas propias', () => {
  for (const [id, g] of Object.entries(CELULAR_TALLER2)) {
    if (g.areas) assert.ok(g.areas.rptv, `falta el ejemplo de RPTV en la escena ${id}`)
  }
  assert.ok(herramientasDe('rptv').length > 0)
})
