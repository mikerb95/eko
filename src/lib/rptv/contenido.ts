/**
 * Capacitación de gestión administrativa para Rafael Poveda Televisión (RPTV)
 * (Mike, 2026-12-04). Una persona de RPTV que lleva la entrada y salida del
 * personal, la secretaría de la gerencia, el control de vehículos y las
 * comunicaciones internas.
 *
 * La skill de control de asistencia se crea EN VIVO en la sesión: ella le
 * muestra a Claude el Excel del software de huella y le explica cómo funciona.
 * Aquí solo va el proceso guiado y las instrucciones para copiar; nada de
 * datos del personal, porque /rptv es pública (destino del QR impreso).
 *
 * Lo usan la página /rptv (instrucciones para copiar desde el celular) y
 * /rptv/guia (la hoja impresa). Módulo PURO.
 */

/**
 * Logo de RPTV sin fondo (Mike lo entregó el 2026-12-04, original sobre
 * negro). logo-rptv.png es para fondos claros: la parte blanca ("rp") pasa a
 * tinta oscura para que no desaparezca en el papel. logo-rptv-oscuro.png
 * conserva los colores originales, para fondos oscuros.
 */
export const LOGO_RPTV = '/rptv/logo-rptv.png'

export const MARCA = { corto: 'RPTV', nombre: 'Rafael Poveda Televisión' }

/** Ruta pública de las instrucciones (destino del QR). */
export const RUTA_RPTV = '/rptv'

export interface Paso {
  titulo: string
  donde: string
  etiqueta: string
  texto: string
  listo: string
}

export interface Instruccion {
  titulo: string
  texto: string
}

/** Cómo usar la página desde el celular (forzar el uso en varios dispositivos). */
export const COMO_USAR: { verbo: string; texto: string }[] = [
  { verbo: 'Copie', texto: 'la instrucción con el botón.' },
  { verbo: 'Péguela', texto: 'en la app de Claude del celular, con la cuenta de la empresa.' },
  { verbo: 'Siga en el PC:', texto: 'abra Claude con la misma cuenta y el chat ya está ahí.' },
]

/** Proceso guiado para crear la skill de control de asistencia con su Excel. */
export const PASOS_SKILL: Paso[] = [
  {
    titulo: 'Configure su Claude',
    donde: 'Configuración > General > Preferencias personales. Pegue el texto y ajústelo con su cargo.',
    etiqueta: 'Pegue en Preferencias',
    texto: 'Trabajo en la gestión administrativa de Rafael Poveda Televisión (RPTV), en Bogotá. Llevo el control de entrada y salida del personal, la secretaría de la gerencia, el control de vehículos y las comunicaciones internas. Escríbeme en español de Colombia, con trato de usted, directo y en tablas cuando haya datos. Si un dato no aparece en lo que te doy, dilo; nunca lo inventes.',
    listo: 'Claude le responde en el tono que pidió sin que se lo repita.',
  },
  {
    titulo: 'Muéstrele el Excel',
    donde: 'Conversación nueva. Adjunte el informe que exporta el software de huella.',
    etiqueta: 'Pídale así',
    texto: 'Te adjunto el informe de entradas y salidas que exporta el software de huella. Antes de hacer cualquier cosa, explícame qué columnas ves, qué significa cada una y qué periodo cubre. Si algo no es claro, pregúntame, una pregunta a la vez.',
    listo: 'Claude describe bien cada columna y usted le aclaró lo que no entendió.',
  },
  {
    titulo: 'Dele las reglas de asistencia',
    donde: 'En la misma conversación. Cambie lo que va entre corchetes.',
    etiqueta: 'Pídale así',
    texto: 'Estas son las reglas de asistencia: entrada a las [hora], salida a las [hora], [minutos] minutos de tolerancia y [duración] de almuerzo. Con esas reglas, dime para el informe adjunto quién llegó tarde, quién no marcó entrada o salida y cuántas horas trabajó cada persona. Muéstramelo en una tabla y pregúntame si algo no cuadra.',
    listo: 'La tabla coincide con lo que usted sabe de esa semana.',
  },
  {
    titulo: 'Pida el tablero',
    donde: 'En la misma conversación.',
    etiqueta: 'Pídale así',
    texto: 'Con esos resultados, arma un tablero como artefacto: arriba los totales del periodo (asistencia, llegadas tarde, marcaciones incompletas y horas trabajadas), después una tabla por persona y una gráfica de llegadas tarde por día. Usa colores sobrios y no inventes datos que no estén en el Excel.',
    listo: 'El tablero se entiende de un vistazo y las cifras salen del Excel.',
  },
  {
    titulo: 'Conviértalo en skill',
    donde: 'En la misma conversación. Al final, suba el archivo en Personalizar > Skills y déjela encendida.',
    etiqueta: 'Pídale así',
    texto: 'Ayúdame a crear una skill llamada control-asistencia-rptv con todo lo que acabamos de hacer: cómo leer el Excel del software de huella, las reglas de asistencia y cómo armar el tablero. Hazme las preguntas que falten, una por una, y al final dame el archivo listo para subir.',
    listo: 'La skill quedó subida y encendida.',
  },
  {
    titulo: 'Úsela con el informe de la semana',
    donde: 'Conversación nueva. Adjunte un informe nuevo, sin explicarle nada.',
    etiqueta: 'Pídale así',
    texto: 'Arma el tablero de asistencia con este informe.',
    listo: 'Sale el tablero completo sin que usted le explique el Excel otra vez.',
  },
]

/** Otras tareas de su cargo, listas para copiar. */
export const OTRAS_TAREAS: Instruccion[] = [
  { titulo: 'Correos de la gerencia', texto: 'Te pego los correos y mensajes pendientes de la gerencia. Ordénalos por urgencia, dime cuáles necesitan respuesta hoy y redacta un borrador corto para cada uno. No inventes compromisos ni fechas.' },
  { titulo: 'Agenda de la semana', texto: 'Con esta lista de reuniones y pendientes de la semana, arma la agenda de la gerencia por día, marca los cruces de horario y dime qué falta confirmar.' },
  { titulo: 'Control de vehículos', texto: 'Te adjunto el control de vehículos con placa, conductor, SOAT, revisión técnico-mecánica y último mantenimiento. Dime qué vence en los próximos 30 días y arma la lista de pendientes por vehículo.' },
  { titulo: 'Circular interna', texto: 'Redacta una circular interna para todo el personal de RPTV sobre [tema]. Tono cordial y claro, máximo 12 líneas, con lo que deben hacer y desde cuándo.' },
]

/** Plantillas generales para crear otras skills y tareas programadas. */
export const PLANTILLAS: Instruccion[] = [
  { titulo: 'Crear otra skill', texto: 'Ayúdame a crear una skill para [tarea que repito cada semana]. Hazme las preguntas que necesites, una por una: cómo la hago, qué reviso, cómo debe quedar y qué nunca debe pasar. Al final dame el archivo listo para subir.' },
  { titulo: 'Tarea programada', texto: 'Cada [día y hora]: revisa [dónde: el correo, una carpeta, la web] [qué buscar]. Entrégame [tabla o lista con columnas X, Y, Z] y [borradores de correo]. No envíes ni cambies nada. Si no hay nada nuevo, dilo.' },
]

/** Aviso de datos personales: el informe de huella los tiene. */
export const DATOS_PERSONALES = 'El informe de huella tiene datos personales (Ley 1581): trabájelo solo en la cuenta de Claude de la empresa, nunca en una personal.'

// ─────────────────────────────── hoja impresa

export const MODELOS_EJEMPLO = 'Leer el informe del mes y armar el tablero de asistencia, Sonnet. Clasificar los correos del día o una circular corta, Haiku. Revisar un contrato o un documento largo, Opus.'

export const SKILL_HOJA = {
  nombre: 'Control de asistencia',
  texto: 'Se crea hoy con su Excel del software de huella: lee el informe y arma el tablero de entradas, salidas, llegadas tarde, marcaciones incompletas y horas por persona. Cada semana basta con adjuntar el informe nuevo.',
}

export const OTRAS_TAREAS_HOJA = ['Ordenar los correos de la gerencia y dejar borradores.', 'Armar la agenda semanal de la gerencia.', 'Vigilar los vencimientos de SOAT y técnico-mecánica.', 'Redactar circulares internas.']

export const SI_FALLA: { problema: string; solucion: string }[] = [
  { problema: 'Claude no usa la skill', solucion: 'Revise que esté encendida en Skills y adjunte el informe: la skill sabe el formato, pero necesita el Excel.' },
  { problema: 'No me aparece Skills', solucion: 'Copie el archivo SKILL.md al inicio de la conversación o déjelo como instrucciones de un proyecto.' },
  { problema: 'El Excel cambió', solucion: 'Si el software exporta columnas distintas, muéstreselo a Claude y pídale que actualice la skill.' },
  { problema: 'El tablero no cuadra', solucion: 'Pregúntele de dónde sale cada cifra, compárela con el Excel y corrija la regla en la skill.' },
]

export const ESTA_SEMANA: string[] = [
  'Arme el tablero con el informe de esta semana.',
  'Compare dos o tres datos contra el Excel original.',
  'Anote lo que no cuadró y ajuste la skill.',
  'Pruebe otra tarea: correos, vehículos o una circular.',
]
