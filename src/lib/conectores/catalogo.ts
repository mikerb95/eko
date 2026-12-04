/**
 * Control de conectores (/admin/conectores, Mike 2026-12-04): qué conexiones
 * necesita cada automatización y si están listas, con un semáforo.
 *
 * Dos clases de conexión, que se controlan distinto:
 *  - Integraciones del panel: credenciales del portal con Zoho, Siigo, la API
 *    de Claude, el correo y la llave de las tareas con horario. El panel las
 *    revisa solo (variables configuradas) y, donde se puede sin efectos, con
 *    una prueba real que alguien lanza desde la pantalla.
 *  - Conectores de Claude de cada persona (Zoho CRM, Zoho Projects, Siigo,
 *    Canva...): viven en la cuenta de Claude de cada quien y el portal no los
 *    puede leer, así que se registran a mano con quién los verificó y cuándo.
 *    Las tareas programadas de cada persona dicen qué conectores necesitan.
 *
 * Módulo PURO: catálogos y cálculo del semáforo, sin base ni red.
 */

export type Color = 'verde' | 'amarillo' | 'rojo'

/** Días que vale una verificación antes de pedir que se revise otra vez. */
export const DIAS_VIGENCIA_PRUEBA = 7
export const DIAS_VIGENCIA_VERIFICACION = 30

// ─────────────────────────────────────────────── integraciones del panel

export type IdIntegracion = 'anthropic' | 'zoho_crm' | 'zoho_books' | 'siigo' | 'correo' | 'cron'

export interface Integracion {
  id: IdIntegracion
  nombre: string
  para: string
  /** Variables de entorno que la configuran (solo nombres, nunca valores). */
  variables: string[]
  /** Se puede probar en vivo sin escribir ni enviar nada. */
  probable: boolean
}

export const INTEGRACIONES: readonly Integracion[] = [
  { id: 'anthropic', nombre: 'API de Claude', para: 'Todo lo que el panel hace con IA: asistente, agente de cumplimiento, lectura de documentos, asesor del sitio y talleres.', variables: ['ANTHROPIC_API_KEY'], probable: true },
  { id: 'zoho_crm', nombre: 'Zoho CRM', para: 'Envío de los contactos y pedidos del sitio a Zoho CRM como prospectos.', variables: ['ZOHO_CLIENT_ID', 'ZOHO_CLIENT_SECRET', 'ZOHO_REFRESH_TOKEN'], probable: true },
  { id: 'zoho_books', nombre: 'Zoho Books', para: 'Cifras del mes y cruces de Finanzas con Books.', variables: ['ZOHO_CLIENT_ID', 'ZOHO_CLIENT_SECRET', 'ZOHO_REFRESH_TOKEN', 'ZOHO_BOOKS_ORG_ID'], probable: true },
  { id: 'siigo', nombre: 'Siigo', para: 'Compras, proveedores y verificación de pagos en Finanzas.', variables: ['SIIGO_USERNAME', 'SIIGO_ACCESS_KEY'], probable: true },
  { id: 'correo', nombre: 'Correo (Resend)', para: 'Avisos de Finanzas, resumen de Talento y notificaciones del sitio.', variables: ['RESEND_API_KEY', 'NOTIFY_FROM', 'NOTIFY_EMAIL'], probable: false },
  { id: 'cron', nombre: 'Llave de las tareas con horario', para: 'Permite que la tarea en la nube de Claude despierte los procesos diarios y semanales del panel.', variables: ['CRON_SECRET'], probable: false },
]

export interface AutomatizacionPortal {
  id: string
  nombre: string
  necesita: IdIntegracion[]
}

/** Automatizaciones del panel y las integraciones sin las que no operan. */
export const AUTOMATIZACIONES_PORTAL: readonly AutomatizacionPortal[] = [
  { id: 'asistente', nombre: 'Asistente del panel', necesita: ['anthropic'] },
  { id: 'cumplimiento', nombre: 'Agente de cumplimiento', necesita: ['anthropic'] },
  { id: 'finanzas-docs', nombre: 'Lectura de documentos de Finanzas', necesita: ['anthropic'] },
  { id: 'asesor', nombre: 'Asesor del sitio público', necesita: ['anthropic'] },
  { id: 'talleres', nombre: 'Demos en vivo y revisor de la academia', necesita: ['anthropic'] },
  { id: 'finanzas-diario', nombre: 'Avisos diarios de Finanzas', necesita: ['cron', 'correo'] },
  { id: 'talento-semanal', nombre: 'Resumen semanal de Talento humano', necesita: ['cron', 'correo'] },
  { id: 'finanzas-cruces', nombre: 'Cruces de Finanzas con Siigo y Books', necesita: ['siigo', 'zoho_books'] },
  { id: 'zoho-prospectos', nombre: 'Prospectos del sitio a Zoho CRM', necesita: ['zoho_crm'] },
]

export interface Prueba {
  ok: boolean
  detalle: string
  probado_por: string
  probado_at: string
}

export interface EstadoIntegracion {
  integracion: Integracion
  configurada: boolean
  faltan: string[]
  prueba: Prueba | null
  color: Color
  motivo: string
}

const diasEntre = (desdeIso: string, ahora: Date) => (ahora.getTime() - new Date(desdeIso).getTime()) / 86_400_000

export function evaluarIntegracion(i: Integracion, faltan: string[], prueba: Prueba | null, ahora: Date): EstadoIntegracion {
  const base = { integracion: i, configurada: faltan.length === 0, faltan, prueba }
  if (faltan.length) return { ...base, color: 'rojo', motivo: `Falta configurar ${faltan.join(', ')}.` }
  if (!i.probable) return { ...base, color: 'verde', motivo: 'Configurada. Esta no se puede probar sin enviar algo real.' }
  if (!prueba) return { ...base, color: 'amarillo', motivo: 'Configurada, pero nunca se ha probado.' }
  if (!prueba.ok) return { ...base, color: 'rojo', motivo: `La última prueba falló: ${prueba.detalle}` }
  if (diasEntre(prueba.probado_at, ahora) > DIAS_VIGENCIA_PRUEBA) return { ...base, color: 'amarillo', motivo: `La última prueba buena tiene más de ${DIAS_VIGENCIA_PRUEBA} días.` }
  return { ...base, color: 'verde', motivo: 'Configurada y probada.' }
}

// ─────────────────────────────────────────────── conectores de Claude

export interface ConectorClaude {
  id: string
  nombre: string
}

/** Conectores que el equipo usa en su Claude. 'otro' permite escribir el nombre. */
export const CONECTORES_CLAUDE: readonly ConectorClaude[] = [
  { id: 'zoho_crm', nombre: 'Zoho CRM' },
  { id: 'zoho_projects', nombre: 'Zoho Projects' },
  { id: 'zoho_books', nombre: 'Zoho Books' },
  { id: 'zoho_mail', nombre: 'Zoho Mail' },
  { id: 'gmail', nombre: 'Gmail' },
  { id: 'google_drive', nombre: 'Google Drive' },
  { id: 'siigo', nombre: 'Siigo' },
  { id: 'canva', nombre: 'Canva' },
  { id: 'chrome', nombre: 'Claude in Chrome' },
]

export const nombreConector = (id: string) => CONECTORES_CLAUDE.find((c) => c.id === id)?.nombre ?? id

export type EstadoRegistro = 'conectado' | 'falla' | 'retirado'
export const ESTADOS_REGISTRO: readonly EstadoRegistro[] = ['conectado', 'falla', 'retirado']

export type Escritura = 'preguntar' | 'bloqueada' | 'permitida'
export const ESCRITURAS: readonly Escritura[] = ['preguntar', 'bloqueada', 'permitida']

export interface Registro {
  id: number
  persona: string
  conector: string
  cuenta: string
  escritura: Escritura
  estado: EstadoRegistro
  verificado_at: string
  verificado_por: string
  nota: string
}

export interface EvalRegistro {
  color: Color | 'gris'
  motivo: string
}

export function evaluarRegistro(r: Pick<Registro, 'estado' | 'verificado_at'>, ahora: Date): EvalRegistro {
  if (r.estado === 'retirado') return { color: 'gris', motivo: 'Retirado: ya no se usa.' }
  if (r.estado === 'falla') return { color: 'rojo', motivo: 'Marcado con falla: hay que reconectarlo.' }
  if (!r.verificado_at) return { color: 'amarillo', motivo: 'Conectado, pero nadie lo ha verificado.' }
  if (diasEntre(r.verificado_at, ahora) > DIAS_VIGENCIA_VERIFICACION) return { color: 'amarillo', motivo: `Verificado hace más de ${DIAS_VIGENCIA_VERIFICACION} días: revise que siga conectado.` }
  return { color: 'verde', motivo: 'Conectado y verificado.' }
}

export interface Tarea {
  id: number
  nombre: string
  persona: string
  horario: string
  conectores: string[]
  activa: boolean
  nota: string
}

export interface FaltaTarea {
  conector: string
  color: Color
  motivo: string
}

export interface EvalTarea {
  color: Color
  motivo: string
  detalle: FaltaTarea[]
}

/** Una tarea opera si cada conector que necesita está conectado y verificado en el Claude de su persona. */
export function evaluarTarea(t: Pick<Tarea, 'persona' | 'conectores'>, registros: readonly Registro[], ahora: Date): EvalTarea {
  const detalle: FaltaTarea[] = t.conectores.map((c) => {
    const delConector = registros.filter((r) => r.persona === t.persona && r.conector === c && r.estado !== 'retirado')
    if (!delConector.length) return { conector: c, color: 'rojo', motivo: `${t.persona} no tiene ${nombreConector(c)} registrado.` }
    // Si hay más de un registro (dos cuentas), basta con que uno esté bien.
    const evals = delConector.map((r) => evaluarRegistro(r, ahora) as { color: Color; motivo: string })
    return { conector: c, ...evals.sort((a, b) => peso(a.color) - peso(b.color))[0]! }
  })
  if (!t.conectores.length) return { color: 'amarillo', motivo: 'No tiene conectores asignados: indique cuáles necesita.', detalle }
  const color = peor(detalle.map((d) => d.color))
  const malos = detalle.filter((d) => d.color !== 'verde')
  const motivo = color === 'verde' ? 'Todos sus conectores están listos.' : malos.map((d) => `${nombreConector(d.conector)}: ${d.motivo}`).join(' ')
  return { color, motivo, detalle }
}

// ─────────────────────────────────────────────── semáforo general

const PESO: Record<Color, number> = { verde: 0, amarillo: 1, rojo: 2 }
const peso = (c: Color) => PESO[c]

export function peor(colores: readonly Color[]): Color {
  return colores.reduce<Color>((a, c) => (peso(c) > peso(a) ? c : a), 'verde')
}

export interface EvalAutomatizacion {
  automatizacion: AutomatizacionPortal
  color: Color
  motivo: string
}

export function evaluarAutomatizacion(a: AutomatizacionPortal, integraciones: readonly EstadoIntegracion[]): EvalAutomatizacion {
  const suyas = a.necesita.map((id) => integraciones.find((e) => e.integracion.id === id)!).filter(Boolean)
  const color = peor(suyas.map((e) => e.color))
  const malas = suyas.filter((e) => e.color !== 'verde')
  return { automatizacion: a, color, motivo: color === 'verde' ? 'Todas sus integraciones están listas.' : malas.map((e) => `${e.integracion.nombre}: ${e.motivo}`).join(' ') }
}

export interface Semaforo {
  color: Color
  total: number
  verdes: number
  amarillos: number
  rojos: number
}

/** Semáforo general: el peor color entre automatizaciones del panel y tareas activas. */
export function semaforoGeneral(colores: readonly Color[]): Semaforo {
  return {
    color: peor(colores),
    total: colores.length,
    verdes: colores.filter((c) => c === 'verde').length,
    amarillos: colores.filter((c) => c === 'amarillo').length,
    rojos: colores.filter((c) => c === 'rojo').length,
  }
}
