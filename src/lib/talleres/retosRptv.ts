/**
 * Retos de la capacitación 2 para el área de la sala "Gestión administrativa
 * · RPTV" (Mike, 2026-12-04). La persona de Rafael Poveda Televisión sigue la
 * capacitación 2 desde su celular, pero los retos de Ekosolv (Zoho, reglas de
 * diseño, skills de sus áreas) no le sirven: en su lugar ve los 6 pasos del
 * proceso guiado de /rptv para crear la skill de control de asistencia con
 * el Excel del software de huella.
 *
 * Se conservan los ids de los 6 retos de Ekosolv (posición por posición) para
 * que su avance se guarde y se cuente igual en el presentador. El contenido
 * sale de src/lib/rptv/contenido.ts, la misma fuente de /rptv, para que la
 * página y la sala no se contradigan. Módulo PURO.
 */
import { AREA_RPTV } from '../academia/reglas.ts'
import { DATOS_PERSONALES, PASOS_SKILL } from '../rptv/contenido.ts'
import type { Reto } from './tipos.ts'

/** Qué practica cada paso (va como etiqueta encima del título). */
const CONCEPTOS = ['Configuración', 'El Excel', 'Reglas', 'Tablero', 'Skill', 'Uso semanal']

export const esAreaRptv = (area: string) => area === AREA_RPTV.id

/** El reto como lo ve RPTV: mismo id, contenido del paso de /rptv en esa posición. */
export function retoRptv(reto: Reto, indice: number): Reto {
  const p = PASOS_SKILL[indice]
  if (!p) return reto
  const pasos = [p.donde, indice === 0 ? 'Copie el texto de abajo y péguelo ahí.' : 'Copie la instrucción de abajo y péguela en Claude.']
  if (indice === 1) pasos.push(DATOS_PERSONALES)
  return {
    id: reto.id,
    concepto: CONCEPTOS[indice] ?? reto.concepto,
    titulo: p.titulo,
    meta: `Listo cuando: ${p.listo}`,
    pasos,
    peticion: { [AREA_RPTV.id]: p.texto },
    planB: indice === 4 ? 'Si no le aparece Skills, guarde lo que Claude le dio como instrucciones de un proyecto de Claude: funciona parecido.' : '',
  }
}

/** Los retos de la capacitación para un área: los de RPTV o los de siempre. */
export function retosParaArea(retos: readonly Reto[], area: string): Reto[] {
  return esAreaRptv(area) ? retos.map((r, i) => retoRptv(r, i)) : [...retos]
}
