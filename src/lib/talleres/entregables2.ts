/**
 * Material de la capacitación 2 por área (Mike, 2026-12-04).
 *
 * - Guía rápida impresa (una hoja carta por área, la única que se imprime):
 *   qué modelo usar, las cuatro piezas, la skill del área, qué hacer cuando
 *   algo falla, lo del próximo sábado y un QR a las instrucciones.
 * - Instrucciones para copiar (página pública, destino del QR):
 *   /academia/recursos/<área>/capacitacion-2, con los seis retos (dónde se
 *   hace, la petición del área y cuándo queda listo) y las plantillas. Se
 *   copian desde el celular a la app de Claude; el chat se sincroniza y
 *   aparece en el PC, para forzar el uso en varios dispositivos.
 *
 * Las peticiones salen de retos2.ts y los ejemplos de ejemplos2.ts y
 * taller2.ts, para que lo impreso diga lo mismo que el celular y el
 * proyector. Módulo PURO: sin base ni red.
 */
import { CELULAR_TALLER2 } from './ejemplos2.ts'
import { ENTREGABLES_TALLER1 } from './entregables1.ts'
import { RETOS_TALLER2, SKILL_AREA } from './retos2.ts'
import { TALLER_2 } from './taller2.ts'

/** Qué dice cada reto en la página, además de la petición del área. */
const EN_PAPEL: Record<string, { donde: (area: string) => string; etiqueta: string; listo: string }> = {
  configurar: {
    donde: () => 'Configuración > General > Preferencias personales. Después, Proyectos > Crear proyecto, con el archivo de reglas de diseño.',
    etiqueta: 'Pegue en Preferencias y ajústelo',
    listo: 'Una pieza de prueba dentro del proyecto sale con las reglas de Ekosolv.',
  },
  modelo: {
    donde: () => 'La misma petición con Haiku y con Sonnet, cada una en una conversación nueva.',
    etiqueta: 'Petición para comparar',
    listo: 'Sabe qué modelo usaría para esta tarea y por qué.',
  },
  'usar-skill': {
    donde: (area) => `Suba el .zip de la skill "${SKILL_AREA[area]?.nombre ?? 'de su área'}" en Personalizar > Skills y déjela encendida.`,
    etiqueta: 'Pídale así, sin explicar el formato',
    listo: 'Claude entrega el formato de la skill sin que usted se lo explique.',
  },
  'crear-skill': {
    donde: () => 'Cambie lo que va entre corchetes. Claude le hace preguntas y al final le da el archivo para subir.',
    etiqueta: 'Pídale así',
    listo: 'Su skill quedó subida y funcionó con su caso.',
  },
  conector: {
    donde: () => 'Cuando Claude pida permiso para leer en Zoho, lea qué va a consultar y apruebe con "Allow once".',
    etiqueta: 'Pídale así',
    listo: 'Los datos de la respuesta coinciden con lo que ve en Zoho.',
  },
  tarea: {
    donde: () => 'Cowork > Programadas (o escriba /schedule). Elija día y hora, y ejecútela una vez para probarla.',
    etiqueta: 'Instrucción de la tarea',
    listo: 'La ejecutó una vez y el resultado le sirve.',
  },
}

/** Página pública de instrucciones de un área (destino del QR impreso). */
export const rutaInstrucciones2 = (area: string) => `/academia/recursos/${area}/capacitacion-2`

export interface RetoImpreso {
  n: number
  concepto: string
  titulo: string
  donde: string
  etiqueta: string
  peticion: string
  listo: string
}

export interface Entregable2Area {
  id: string
  nombre: string
  retos: RetoImpreso[]
  skill: { nombre: string; para: string } | null
  /** Ejemplo del área para elegir modelo. */
  modeloEjemplo: { titulo: string; texto: string } | null
  /** Lo que el área va a sacar en la capacitación 3. */
  proxima: string
}

/** Si algo no le aparece durante la práctica (sale en la página de instrucciones). */
export const SI_NO_APARECE = 'Si algo no le aparece, siga con el reto siguiente y dígaselo a quien dicta en su turno de 15 minutos.'

const escenaModelos = TALLER_2.escenas.find((e) => e.id === 'modelos')
/** Opus, Sonnet y Haiku: para qué sirve cada uno (de la escena de modelos). */
export const MODELOS: { nombre: string; apodo: string; para: string }[] = ((escenaModelos?.datos as any)?.modelos ?? []).map((m: any) => ({
  nombre: String(m.nombre),
  apodo: String(m.apodo),
  para: String(m.para),
}))

/** Las cuatro piezas, tal como quedan en la tarjeta resumen. */
export const PIEZAS = TALLER_2.resumen.ideas.slice(1, 5)

/** Plantillas para crear una skill y una tarea programada. */
export const PLANTILLAS = TALLER_2.resumen.instrucciones

/** Errores que se ven en la práctica y cómo salir de cada uno (notas del presentador). */
export const SI_FALLA: { problema: string; solucion: string }[] = [
  { problema: 'Claude no usa la skill', solucion: 'Revise que esté encendida en Skills y adjunte el documento: la skill sabe el formato, pero necesita su caso.' },
  { problema: 'No me aparece Skills', solucion: 'Copie el SKILL.md al inicio de la conversación o déjelo como instrucciones de un proyecto.' },
  { problema: 'Zoho no responde', solucion: 'La sesión del conector se vence: en Conectores, desconéctelo y vuelva a conectarlo con su usuario.' },
  { problema: 'La tarea no corrió', solucion: 'Que esté activa, que diga dónde buscar (por ejemplo, "en Zoho CRM") y ejecútela una vez a mano para ver el error.' },
]

/** Para el próximo sábado (cierre de la capacitación 2). */
export const TAREA_SEMANA: string[] = [
  'Use la skill de su área en por lo menos tres casos reales.',
  'Revise lo que entregó su tarea programada cuando corra.',
  'Anote los casos en que la skill se equivocó y tráigalos.',
  'Traiga un documento real de su trabajo, sin datos sensibles.',
]

export const ENTREGABLES_TALLER2: Entregable2Area[] = ENTREGABLES_TALLER1.map(({ id, nombre }) => ({
  id,
  nombre,
  retos: RETOS_TALLER2.map((r, i) => {
    const p = EN_PAPEL[r.id]
    if (!p) throw new Error(`Falta el texto impreso del reto ${r.id}`)
    return { n: i + 1, concepto: r.concepto, titulo: r.titulo, donde: p.donde(id), etiqueta: p.etiqueta, peticion: r.peticion[id] ?? '', listo: p.listo }
  }),
  skill: SKILL_AREA[id] ? { nombre: SKILL_AREA[id]!.nombre, para: SKILL_AREA[id]!.para } : null,
  modeloEjemplo: CELULAR_TALLER2.modelos?.areas?.[id] ?? null,
  proxima: CELULAR_TALLER2.proxima?.areas?.[id]?.texto ?? '',
}))
