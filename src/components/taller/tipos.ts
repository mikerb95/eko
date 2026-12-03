// Contexto que la página de la presentación pasa a cada escena. PURO.
export interface Diagnostico {
  total: number
  horasMes: number
  sinUsoIA: number
  tareas: { etiqueta: string; n: number }[]
}

export interface Contexto {
  admin: boolean
  /** QR de la sala con el código del día ya puesto (/sala/<código>). */
  qrSala: string
  /** Código de cuatro números de la sala, para escribirlo a mano. */
  codigoSala: string
  qrResumen: string
  urlSala: string
  urlResumen: string
  diag: Diagnostico | null
}

/** Color de bloque para el punto del kicker. */
export const COLOR_BLOQUE: Record<string, string> = {
  apertura: '#00AA9F',
  dentro: '#124E7D',
  alcances: '#B8926F',
  descanso: '#6B7580',
  pedir: '#179C91',
  practica: '#179C91',
  seguridad: '#B4442F',
  conectar: '#124E7D',
  cierre: '#00AA9F',
  modelos: '#124E7D',
  piezas: '#179C91',
  automatizar: '#B8926F',
  // Refuerzo de la capacitación 1.
  funciona: '#124E7D',
  verificar: '#B8926F',
}

export const TIPOS_OSCUROS = new Set(['portada', 'descanso', 'cierre'])
