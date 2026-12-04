/**
 * Provisiones de nómina y caja. Módulo PURO.
 *
 * Mientras no llegue el reporte de Siigo Nómina, los salarios salen de Talento
 * Humano (ficha de cada empleado) y los días de vacaciones pendientes, de su
 * saldo. Siigo Nómina sigue siendo donde se liquida: esto calcula para prever
 * la caja, no reemplaza la liquidación de la contadora.
 *
 * Reglas (Código Sustantivo del Trabajo y Ley 50 de 1990), en base 360:
 * - Cesantías: (salario + auxilio de transporte) × días / 360. Se consignan a
 *   más tardar el 14 de febrero del año siguiente.
 * - Intereses de cesantías: 12 % anual sobre las cesantías, proporcional a los
 *   días. Se pagan al trabajador a más tardar el 31 de enero.
 * - Prima: (salario + auxilio) × días del semestre / 360. Junio 30 y diciembre 20.
 * - Vacaciones: 15 días hábiles por año → salario × días / 720.
 * - Auxilio de transporte: solo si el salario no pasa de 2 salarios mínimos.
 * - Aportes del empleador sobre el salario: salud 8,5 %, pensión 12 %, ARL según
 *   el riesgo, caja de compensación 4 %, ICBF 3 % y SENA 2 %. Con la
 *   exoneración del artículo 114-1 del Estatuto Tributario (persona jurídica,
 *   trabajador que gana menos de 10 salarios mínimos) no se pagan salud, ICBF
 *   ni SENA.
 *
 * Solo los contratos laborales (indefinido, fijo, obra o labor). Aprendices y
 * prestación de servicios no se calculan aquí.
 */

export interface Parametros {
  anio: number
  smmlv: number
  auxilio: number
  /** Porcentaje de ARL (riesgo I = 0,522). */
  arl: number
  exonerada: boolean
  /** false mientras la contadora no confirme los valores. */
  confirmado: boolean
}

/**
 * 2026: Decreto 1469 de 2025 ($1.750.905) y Decreto 1470 de 2025 (auxilio
 * $249.095). El Consejo de Estado los suspendió provisionalmente y el Decreto
 * 0159 de 2026 mantuvo el valor de forma transitoria: por eso arrancan "por
 * confirmar".
 */
export const PARAMETROS_INICIALES: Parametros = { anio: 2026, smmlv: 1_750_905, auxilio: 249_095, arl: 0.522, exonerada: true, confirmado: false }

export const CONTRATOS_LABORALES = ['indefinido', 'fijo', 'obra']

export interface EmpleadoNomina {
  id: number
  nombre: string
  salario: number | null
  tipoContrato: string
  ingreso: string
  retiro: string
  /** Días de vacaciones pendientes según Talento Humano (null si no se sabe). */
  diasVacaciones: number | null
}

const esFecha = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s || '')
const partes = (s: string) => s.split('-').map(Number) as [number, number, number]

/** Días entre dos fechas, ambas incluidas, en base 360 (meses de 30 días). */
export function dias360(desde: string, hasta: string): number {
  if (!esFecha(desde) || !esFecha(hasta) || hasta < desde) return 0
  const [y1, m1, d1] = partes(desde)
  const [y2, m2, d2] = partes(hasta)
  // El último día de febrero cuenta como 30 si cierra el periodo.
  const finMes = (y: number, m: number, d: number) => d === new Date(Date.UTC(y, m, 0)).getUTCDate()
  const a = Math.min(d1, 30)
  const b = finMes(y2, m2, d2) ? 30 : Math.min(d2, 30)
  return (y2 - y1) * 360 + (m2 - m1) * 30 + (b - a) + 1
}

const r = (n: number) => Math.round(n)
const max = (a: string, b: string) => (a > b ? a : b)
const min = (a: string, b: string) => (a < b ? a : b)
const ultimoDia = (mes: string) => {
  const [y, m] = mes.split('-').map(Number) as [number, number]
  return `${mes}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`
}

export interface Calculo {
  aplica: boolean
  motivo: string
  avisos: string[]
}

function revisar(e: EmpleadoNomina, p: Parametros): Calculo {
  if (!CONTRATOS_LABORALES.includes(e.tipoContrato)) {
    const motivo = e.tipoContrato === 'aprendizaje' ? 'Aprendiz SENA: su apoyo de sostenimiento no causa prestaciones; revíselo con la contadora.' : e.tipoContrato === 'prestacion' ? 'Prestación de servicios: no es nómina.' : 'Sin tipo de contrato en Talento Humano.'
    return { aplica: false, motivo, avisos: [] }
  }
  if (!e.salario || e.salario <= 0) return { aplica: false, motivo: 'Falta el salario en la ficha de Talento Humano.', avisos: [] }
  if (!esFecha(e.ingreso)) return { aplica: false, motivo: 'Falta la fecha de ingreso en la ficha de Talento Humano.', avisos: [] }
  const avisos: string[] = []
  if (e.salario >= 13 * p.smmlv) avisos.push('Gana 13 salarios mínimos o más: si tiene salario integral, no lleva cesantías ni prima. Confírmelo con la contadora.')
  if (e.salario < p.smmlv) avisos.push('El salario de la ficha es menor que el mínimo: revíselo en Talento Humano.')
  return { aplica: true, motivo: '', avisos }
}

const conAuxilio = (salario: number, p: Parametros) => salario <= 2 * p.smmlv

export interface ProvisionMes extends Calculo {
  id: number
  nombre: string
  dias: number
  salario: number
  auxilio: number
  cesantias: number
  intereses: number
  prima: number
  vacaciones: number
  salud: number
  pension: number
  arl: number
  caja: number
  icbf: number
  sena: number
  prestaciones: number
  aportes: number
}

/** Provisión de un mes (AAAA-MM), proporcional si entró o salió en ese mes. */
export function provisionMes(e: EmpleadoNomina, p: Parametros, mes: string): ProvisionMes {
  const c = revisar(e, p)
  const cero = { dias: 0, salario: 0, auxilio: 0, cesantias: 0, intereses: 0, prima: 0, vacaciones: 0, salud: 0, pension: 0, arl: 0, caja: 0, icbf: 0, sena: 0, prestaciones: 0, aportes: 0 }
  if (!c.aplica) return { id: e.id, nombre: e.nombre, ...c, ...cero }
  const desde = max(`${mes}-01`, e.ingreso)
  const hasta = esFecha(e.retiro) ? min(ultimoDia(mes), e.retiro) : ultimoDia(mes)
  const dias = Math.min(30, dias360(desde, hasta))
  if (!dias) return { id: e.id, nombre: e.nombre, ...c, ...cero, motivo: 'No trabajó en ese mes.', aplica: false }
  const salario = e.salario! * (dias / 30)
  const auxilio = conAuxilio(e.salario!, p) ? p.auxilio * (dias / 30) : 0
  const basePrest = salario + auxilio
  const cesantias = (basePrest * 30) / 360
  const exento = p.exonerada && e.salario! < 10 * p.smmlv
  const v = {
    dias,
    salario: r(salario),
    auxilio: r(auxilio),
    cesantias: r(cesantias),
    intereses: r(cesantias * 0.12),
    prima: r((basePrest * 30) / 360),
    vacaciones: r((salario * 30) / 720),
    salud: exento ? 0 : r(salario * 0.085),
    pension: r(salario * 0.12),
    arl: r((salario * p.arl) / 100),
    caja: r(salario * 0.04),
    icbf: exento ? 0 : r(salario * 0.03),
    sena: exento ? 0 : r(salario * 0.02),
  }
  return { id: e.id, nombre: e.nombre, ...c, ...v, prestaciones: v.cesantias + v.intereses + v.prima + v.vacaciones, aportes: v.salud + v.pension + v.arl + v.caja + v.icbf + v.sena }
}

export interface Acumulado extends Calculo {
  id: number
  nombre: string
  cesantias: number
  intereses: number
  /** Cesantías e intereses del año anterior que aún no vencen (enero y hasta el 14 de febrero). */
  cesantiasAnterior: number
  interesesAnterior: number
  prima: number
  vacaciones: number
  /** true si las vacaciones se estimaron sin el saldo de Talento Humano. */
  vacacionesEstimadas: boolean
  total: number
}

/** Lo causado y sin pagar a `hoy`: lo que la empresa le debe a cada trabajador. */
export function acumulado(e: EmpleadoNomina, p: Parametros, hoy: string): Acumulado {
  const c = revisar(e, p)
  const cero = { cesantias: 0, intereses: 0, cesantiasAnterior: 0, interesesAnterior: 0, prima: 0, vacaciones: 0, vacacionesEstimadas: false, total: 0 }
  if (!c.aplica) return { id: e.id, nombre: e.nombre, ...c, ...cero }
  const corte = esFecha(e.retiro) && e.retiro < hoy ? e.retiro : hoy
  const anio = hoy.slice(0, 4)
  const basePrest = e.salario! + (conAuxilio(e.salario!, p) ? p.auxilio : 0)
  const diasAnio = dias360(max(`${anio}-01-01`, e.ingreso), corte)
  const cesantias = (basePrest * diasAnio) / 360
  const intereses = (cesantias * 0.12 * diasAnio) / 360
  // Del año anterior, mientras no venza su pago (con el salario de hoy: es una estimación).
  let cesantiasAnterior = 0
  let interesesAnterior = 0
  const prev = String(Number(anio) - 1)
  const diasPrev = dias360(max(`${prev}-01-01`, e.ingreso), min(`${prev}-12-31`, corte))
  if (hoy <= `${anio}-02-14` && diasPrev) cesantiasAnterior = (basePrest * diasPrev) / 360
  if (hoy <= `${anio}-01-31` && diasPrev) interesesAnterior = (cesantiasAnterior * 0.12 * diasPrev) / 360
  const semestre = hoy.slice(5, 7) <= '06' ? `${anio}-01-01` : `${anio}-07-01`
  // La prima de diciembre se paga el 20; después de esa fecha, lo de diciembre ya salió.
  const prima = hoy >= `${anio}-12-20` && semestre === `${anio}-07-01` ? 0 : (basePrest * dias360(max(semestre, e.ingreso), corte)) / 360
  const estimadas = e.diasVacaciones == null
  const vacaciones = estimadas ? (e.salario! * dias360(max(`${anio}-01-01`, e.ingreso), corte)) / 720 : (Math.max(0, e.diasVacaciones!) * e.salario!) / 30
  const v = { cesantias: r(cesantias), intereses: r(intereses), cesantiasAnterior: r(cesantiasAnterior), interesesAnterior: r(interesesAnterior), prima: r(prima), vacaciones: r(vacaciones) }
  const avisos = [...c.avisos]
  if (estimadas) avisos.push('Vacaciones estimadas desde el 1 de enero: no hay saldo en Talento Humano.')
  return { id: e.id, nombre: e.nombre, ...c, avisos, ...v, vacacionesEstimadas: estimadas, total: v.cesantias + v.intereses + v.cesantiasAnterior + v.interesesAnterior + v.prima + v.vacaciones }
}

export interface PagoLegal {
  fecha: string
  concepto: string
  valor: number
}

/** Pagos de prestaciones que vencen entre hoy y `dias` días después, con su valor estimado. */
export function proximosPagos(acums: readonly Acumulado[], hoy: string, dias = 75): PagoLegal[] {
  const anio = Number(hoy.slice(0, 4))
  const limite = new Date(Date.parse(`${hoy}T12:00:00Z`) + dias * 86400000).toISOString().slice(0, 10)
  const suma = (k: keyof Acumulado) => acums.reduce((a, x) => a + (Number(x[k]) || 0), 0)
  const out: PagoLegal[] = []
  for (const y of [anio, anio + 1]) {
    const esteAnio = y === anio
    out.push({ fecha: `${y}-01-31`, concepto: 'Intereses de cesantías', valor: esteAnio ? suma('interesesAnterior') : suma('intereses') })
    out.push({ fecha: `${y}-02-14`, concepto: 'Consignación de cesantías', valor: esteAnio ? suma('cesantiasAnterior') : suma('cesantias') })
    out.push({ fecha: `${y}-06-30`, concepto: 'Prima de servicios (primer semestre)', valor: suma('prima') })
    out.push({ fecha: `${y}-12-20`, concepto: 'Prima de servicios (segundo semestre)', valor: suma('prima') })
  }
  return out.filter((x) => x.fecha >= hoy && x.fecha <= limite && x.valor > 0).sort((a, b) => a.fecha.localeCompare(b.fecha))
}

// ------------------------------------------------------------------ caja

export interface Compromiso {
  concepto: string
  valor: number
  fecha?: string
}

export interface Caja {
  saldo: number | null
  fechaSaldo: string
  provisiones: number
  compromisos: Compromiso[]
  necesario: number
  diferencia: number | null
  alcanza: boolean | null
  /** Saldo de hace más de 7 días: el resultado puede no ser real. */
  saldoViejo: boolean
}

/** ¿Alcanza la caja para lo causado con los trabajadores más lo ya comprometido? */
export function resumenCaja(p: { saldo: number | null; fechaSaldo: string; provisiones: number; compromisos: readonly Compromiso[]; hoy: string }): Caja {
  const compromisos = p.compromisos.filter((c) => c.valor > 0)
  const necesario = p.provisiones + compromisos.reduce((a, c) => a + c.valor, 0)
  const diferencia = p.saldo == null ? null : p.saldo - necesario
  const saldoViejo = !!p.fechaSaldo && dias360(p.fechaSaldo, p.hoy) > 8
  return { saldo: p.saldo, fechaSaldo: p.fechaSaldo, provisiones: p.provisiones, compromisos, necesario, diferencia, alcanza: diferencia == null ? null : diferencia >= 0, saldoViejo }
}

export function limpiarParametros(b: Record<string, unknown>, actual: Parametros): Parametros {
  const n = (v: unknown, d: number) => {
    const x = Number(String(v ?? '').replace(/[^\d.,]/g, '').replace(',', '.'))
    return Number.isFinite(x) && x > 0 ? x : d
  }
  const anio = Math.round(n(b.anio, actual.anio))
  const smmlv = Math.round(n(b.smmlv, actual.smmlv))
  const auxilio = Math.round(n(b.auxilio, actual.auxilio))
  const arl = n(b.arl, actual.arl)
  if (anio < 2024 || anio > 2100) throw new Error('El año no es válido.')
  if (smmlv < 500_000 || smmlv > 20_000_000) throw new Error('El salario mínimo no es válido.')
  if (auxilio < 0 || auxilio > smmlv) throw new Error('El auxilio de transporte no es válido.')
  if (arl <= 0 || arl > 7) throw new Error('El porcentaje de ARL va entre 0,348 y 6,96.')
  const exonerada = b.exonerada === undefined ? actual.exonerada : b.exonerada === true || b.exonerada === 'true' || b.exonerada === '1'
  const confirmado = b.confirmado === true || b.confirmado === 'true' || b.confirmado === '1'
  return { anio, smmlv, auxilio, arl, exonerada, confirmado }
}
