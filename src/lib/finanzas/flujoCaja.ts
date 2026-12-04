/**
 * Flujo de caja: lo real (movimientos de los extractos) junto a lo proyectado
 * (cuentas por cobrar y por pagar, impuestos del calendario, nómina, pagos
 * legales). Módulo PURO: semanas, sumas y comparación; los datos los arma
 * datosCaja.ts. Es una previsión para decidir pagos, no la contabilidad.
 */

export type Sentido = 'entrada' | 'salida'
export type Categoria = 'cobros' | 'otras_entradas' | 'proveedores' | 'impuestos' | 'nomina' | 'prestaciones' | 'gastos_bancarios' | 'otras_salidas'

export const CATEGORIAS: { id: Categoria; nombre: string; sentido: Sentido }[] = [
  { id: 'cobros', nombre: 'Cobros a clientes', sentido: 'entrada' },
  { id: 'otras_entradas', nombre: 'Otras entradas', sentido: 'entrada' },
  { id: 'proveedores', nombre: 'Proveedores', sentido: 'salida' },
  { id: 'impuestos', nombre: 'Impuestos', sentido: 'salida' },
  { id: 'nomina', nombre: 'Nómina y seguridad social', sentido: 'salida' },
  { id: 'prestaciones', nombre: 'Prima, cesantías e intereses', sentido: 'salida' },
  { id: 'gastos_bancarios', nombre: 'Gastos bancarios', sentido: 'salida' },
  { id: 'otras_salidas', nombre: 'Otras salidas', sentido: 'salida' },
]

export interface ItemFlujo {
  fecha: string
  concepto: string
  valor: number
  sentido: Sentido
  categoria: Categoria
  /** De dónde sale: 'Books', 'Siigo', 'Calendario', 'Panel', 'Nómina (estimado)'. */
  origen: string
  /** Cifra calculada por el panel, no un documento. */
  estimado: boolean
}

export interface ParametrosFlujo {
  /** Cómo se paga la nómina. */
  nomina: 'mensual' | 'quincenal'
  /** Día del mes en que se paga la planilla de seguridad social (PILA) del mes anterior. */
  diaPila: number
  /** Semanas que se proyectan. */
  semanas: number
}
export const PARAMETROS_FLUJO: ParametrosFlujo = { nomina: 'mensual', diaPila: 10, semanas: 8 }

export function limpiarParametrosFlujo(b: Record<string, unknown>, actual: ParametrosFlujo): ParametrosFlujo {
  const nomina = b.nomina === undefined ? actual.nomina : String(b.nomina)
  if (nomina !== 'mensual' && nomina !== 'quincenal') throw new Error('Elija si la nómina es mensual o quincenal.')
  const diaPila = b.diaPila === undefined ? actual.diaPila : Number(b.diaPila)
  if (!Number.isInteger(diaPila) || diaPila < 1 || diaPila > 28) throw new Error('El día de pago de la planilla debe estar entre 1 y 28.')
  const semanas = b.semanas === undefined ? actual.semanas : Number(b.semanas)
  if (!Number.isInteger(semanas) || semanas < 4 || semanas > 16) throw new Error('Se proyectan entre 4 y 16 semanas.')
  return { nomina, diaPila, semanas }
}

const DIA = 86400000
export const sumarDias = (iso: string, d: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + d * DIA).toISOString().slice(0, 10)
const ultimoDia = (mes: string) => {
  const [a, m] = mes.split('-').map(Number) as [number, number]
  return `${mes}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, '0')}`
}
const mesSiguiente = (mes: string) => sumarDias(`${mes}-28`, 5).slice(0, 7)

/** Lunes de la semana de una fecha. */
export function inicioSemana(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`).getUTCDay()
  return sumarDias(iso, -((d + 6) % 7))
}

export interface Semana {
  inicio: string
  fin: string
}
export function semanas(desde: string, n: number): Semana[] {
  const l = inicioSemana(desde)
  return Array.from({ length: n }, (_, i) => ({ inicio: sumarDias(l, i * 7), fin: sumarDias(l, i * 7 + 6) }))
}

/**
 * Nómina estimada entre dos fechas con los totales del mes (provisiones.ts):
 * neto a los trabajadores (salario menos 4 % de salud y 4 % de pensión, más
 * auxilio) al final del mes o por quincenas, y la planilla de seguridad social
 * del mes anterior el día indicado.
 */
export function itemsNomina(t: { salarios: number; auxilio: number; aportes: number; personas: number }, p: ParametrosFlujo, desde: string, hasta: string): ItemFlujo[] {
  if (!t.personas || !t.salarios) return []
  const out: ItemFlujo[] = []
  const neto = Math.round(t.salarios * 0.92 + t.auxilio)
  const pila = Math.round(t.salarios * 0.08 + t.aportes)
  for (let mes = desde.slice(0, 7); mes <= hasta.slice(0, 7); mes = mesSiguiente(mes)) {
    const pagos = p.nomina === 'quincenal' ? [[`${mes}-15`, Math.round(neto / 2), 'primera quincena'], [ultimoDia(mes), neto - Math.round(neto / 2), 'segunda quincena']] : [[ultimoDia(mes), neto, 'mes']]
    for (const [fecha, valor, txt] of pagos as [string, number, string][]) out.push({ fecha, concepto: `Nómina (${txt})`, valor, sentido: 'salida', categoria: 'nomina', origen: 'Talento Humano (estimado)', estimado: true })
    out.push({ fecha: `${mes}-${String(p.diaPila).padStart(2, '0')}`, concepto: 'Planilla de seguridad social (PILA) del mes anterior', valor: pila, sentido: 'salida', categoria: 'nomina', origen: 'Talento Humano (estimado)', estimado: true })
  }
  return out.filter((i) => i.fecha >= desde && i.fecha <= hasta)
}

export interface SemanaProyectada extends Semana {
  entradas: number
  salidas: number
  saldoInicial: number | null
  saldoFinal: number | null
  items: (ItemFlujo & { vencido: boolean })[]
  porCategoria: Partial<Record<Categoria, number>>
}

/**
 * Reparte los ítems en semanas desde la actual. Lo vencido (fecha anterior a
 * esta semana) cae en la semana actual marcado como vencido: es plata que se
 * debe o que no ha entrado. El saldo arranca en el último saldo registrado.
 */
export function proyectar(items: readonly ItemFlujo[], saldo: number | null, hoy: string, n: number): SemanaProyectada[] {
  const ss = semanas(hoy, n)
  const fin = ss[ss.length - 1]!.fin
  let corrido = saldo
  return ss.map((s, i) => {
    const xs = items
      .filter((it) => it.valor > 0 && (i === 0 ? it.fecha <= s.fin : it.fecha >= s.inicio && it.fecha <= s.fin) && it.fecha <= fin)
      .map((it) => ({ ...it, vencido: it.fecha < s.inicio }))
      .sort((a, b) => a.fecha.localeCompare(b.fecha) || b.valor - a.valor)
    const entradas = xs.filter((x) => x.sentido === 'entrada').reduce((a, x) => a + x.valor, 0)
    const salidas = xs.filter((x) => x.sentido === 'salida').reduce((a, x) => a + x.valor, 0)
    const porCategoria: Partial<Record<Categoria, number>> = {}
    for (const x of xs) porCategoria[x.categoria] = (porCategoria[x.categoria] ?? 0) + x.valor
    const saldoInicial = corrido
    corrido = corrido === null ? null : corrido + entradas - salidas
    return { ...s, entradas: Math.round(entradas), salidas: Math.round(salidas), saldoInicial, saldoFinal: corrido === null ? null : Math.round(corrido), items: xs, porCategoria }
  })
}

export interface MovFlujo {
  fecha: string
  valor: number
  categoria: Categoria
}

export interface SemanaReal extends Semana {
  entradas: number
  salidas: number
  porCategoria: Partial<Record<Categoria, number>>
  movimientos: number
}

/** Lo que de verdad entró y salió, por semana. */
export function realPorSemana(movs: readonly MovFlujo[], ss: readonly Semana[]): SemanaReal[] {
  return ss.map((s) => {
    const xs = movs.filter((m) => m.fecha >= s.inicio && m.fecha <= s.fin)
    const porCategoria: Partial<Record<Categoria, number>> = {}
    for (const m of xs) porCategoria[m.categoria] = Math.round((porCategoria[m.categoria] ?? 0) + Math.abs(m.valor))
    return {
      ...s,
      entradas: Math.round(xs.filter((m) => m.valor > 0).reduce((a, m) => a + m.valor, 0)),
      salidas: Math.round(xs.filter((m) => m.valor < 0).reduce((a, m) => a - m.valor, 0)),
      porCategoria,
      movimientos: xs.length,
    }
  })
}

export interface Foto {
  semana: string
  entradas: number
  salidas: number
  porCategoria: Partial<Record<Categoria, number>>
}

/** Proyectado (la foto tomada al empezar la semana) contra lo real. */
export function comparar(fotos: readonly Foto[], reales: readonly SemanaReal[]) {
  return reales.map((r) => {
    const f = fotos.find((x) => x.semana === r.inicio) ?? null
    return {
      inicio: r.inicio,
      fin: r.fin,
      proyectado: f ? { entradas: f.entradas, salidas: f.salidas } : null,
      real: { entradas: r.entradas, salidas: r.salidas },
      difEntradas: f ? r.entradas - f.entradas : null,
      difSalidas: f ? r.salidas - f.salidas : null,
      movimientos: r.movimientos,
      categorias: CATEGORIAS.map((c) => ({ id: c.id, proyectado: f?.porCategoria[c.id] ?? 0, real: r.porCategoria[c.id] ?? 0 })).filter((c) => c.proyectado || c.real),
    }
  })
}

/** Reporte de un mes para el cierre: entradas y salidas reales por categoría. */
export function reporteMes(movs: readonly MovFlujo[], mes: string) {
  const xs = movs.filter((m) => m.fecha.startsWith(mes))
  const filas = CATEGORIAS.map((c) => ({ ...c, valor: Math.round(xs.filter((m) => m.categoria === c.id).reduce((a, m) => a + Math.abs(m.valor), 0)), movimientos: xs.filter((m) => m.categoria === c.id).length }))
  const entradas = filas.filter((f) => f.sentido === 'entrada').reduce((a, f) => a + f.valor, 0)
  const salidas = filas.filter((f) => f.sentido === 'salida').reduce((a, f) => a + f.valor, 0)
  return { mes, filas, entradas, salidas, neto: entradas - salidas, movimientos: xs.length }
}
