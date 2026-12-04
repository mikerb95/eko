/**
 * Gastos bancarios: del extracto separa el 4x1000, las comisiones, el IVA de
 * las comisiones, la cuota de manejo y el costo de cada transacción. Módulo PURO.
 *
 * El extracto lo sube Finanzas (Excel o CSV del portal empresarial). Los
 * formatos oficiales de Bancolombia y Banco de Bogotá no se han recibido: las
 * columnas se buscan por nombre con variantes y, si no se encuentran, la
 * persona dice cuál es cuál (`mapeo`).
 *
 * Reglas: texto que contiene alguna de las palabras de la regla (sin tildes ni
 * mayúsculas), opcionalmente solo para un banco. Gana la primera regla activa
 * en orden, por eso "IVA comisión" va antes que "comisión". Solo se clasifican
 * salidas de dinero (valores negativos). Una clasificación hecha a mano no la
 * cambian las reglas.
 */
import { aFecha, aPesos, plano, ubicarColumnas } from './tabla.ts'

export const BANCOS = [
  { id: 'bancolombia', nombre: 'Bancolombia' },
  { id: 'bogota', nombre: 'Banco de Bogotá' },
] as const
export type Banco = (typeof BANCOS)[number]['id']
export const nombreBanco = (id: string) => BANCOS.find((b) => b.id === id)?.nombre ?? id

export const TIPOS_GASTO = [
  { id: 'gmf', nombre: '4x1000 (GMF)' },
  { id: 'comision', nombre: 'Comisiones' },
  { id: 'iva_comision', nombre: 'IVA de comisiones' },
  { id: 'cuota_manejo', nombre: 'Cuota de manejo' },
  { id: 'transaccion', nombre: 'Costo por transacción' },
  { id: 'otro', nombre: 'Otro gasto bancario' },
] as const
export type TipoGasto = (typeof TIPOS_GASTO)[number]['id']
export const nombreTipo = (id: string) => TIPOS_GASTO.find((t) => t.id === id)?.nombre ?? id
export const esTipo = (v: unknown): v is TipoGasto => TIPOS_GASTO.some((t) => t.id === v)

export interface Regla {
  id: number
  nombre: string
  /** Palabras o frases; basta con que la descripción contenga una. */
  palabras: string[]
  tipo: TipoGasto
  banco: Banco | ''
  activa: boolean
  orden: number
}

/** Reglas de arranque. Se ajustan en el panel cuando lleguen extractos reales. */
export const REGLAS_INICIALES: Omit<Regla, 'id'>[] = [
  { nombre: '4x1000', palabras: ['4x1000', '4 x 1000', 'gmf', 'gravamen', 'movimientos financieros', 'impuesto 4'], tipo: 'gmf', banco: '', activa: true, orden: 10 },
  { nombre: 'IVA de comisiones', palabras: ['iva comision', 'iva sobre comision', 'iva cobro', 'iva cuota', 'iva servicio'], tipo: 'iva_comision', banco: '', activa: true, orden: 20 },
  { nombre: 'Cuota de manejo', palabras: ['cuota de manejo', 'cuota manejo', 'cuota tarjeta', 'cuota administracion'], tipo: 'cuota_manejo', banco: '', activa: true, orden: 30 },
  { nombre: 'Costo de transferencias', palabras: ['costo transferencia', 'cobro transferencia', 'comision transferencia', 'costo transaccion', 'cobro ach', 'comision ach', 'costo pse', 'comision pse', 'cargo por transaccion'], tipo: 'transaccion', banco: '', activa: true, orden: 40 },
  { nombre: 'Comisiones', palabras: ['comision', 'cobro servicio', 'cobro portal', 'cobro token', 'chequera', 'cobro sucursal virtual'], tipo: 'comision', banco: '', activa: true, orden: 50 },
]

export function limpiarRegla(b: Record<string, unknown>): Omit<Regla, 'id'> {
  const nombre = String(b.nombre ?? '').trim().slice(0, 80)
  const palabras = (Array.isArray(b.palabras) ? b.palabras : String(b.palabras ?? '').split(/[,\n]/))
    .map((p) => plano(p))
    .filter((p) => p.length >= 2)
    .slice(0, 30)
  if (!nombre) throw new Error('Póngale un nombre a la regla.')
  if (!palabras.length) throw new Error('Escriba al menos una palabra o frase (separadas por coma).')
  if (!esTipo(b.tipo)) throw new Error('Elija el tipo de gasto.')
  const banco = b.banco === 'bancolombia' || b.banco === 'bogota' ? b.banco : ''
  const orden = Math.max(0, Math.min(9999, Math.round(Number(b.orden) || 100)))
  return { nombre, palabras, tipo: b.tipo, banco, activa: b.activa !== false && b.activa !== 'false', orden }
}

/** Primera regla activa que aplica a una salida de dinero, o null. */
export function clasificar(m: { descripcion: string; valor: number; banco: string }, reglas: readonly Regla[]): Regla | null {
  if (!(m.valor < 0)) return null
  const d = ` ${plano(m.descripcion)} `
  for (const r of [...reglas].filter((r) => r.activa).sort((a, b) => a.orden - b.orden || a.id - b.id)) {
    if (r.banco && r.banco !== m.banco) continue
    // La palabra debe empezar donde empieza una palabra de la descripción: "comision" encuentra "COMISIONES", no "subcomision".
    if (r.palabras.some((p) => d.includes(` ${p}`))) return r
  }
  return null
}

// ------------------------------------------------------------------ extracto

const COLUMNAS = {
  fecha: ['fecha', 'fecha movimiento', 'fecha transaccion', 'fecha de la transaccion', 'fecha operacion'],
  descripcion: ['descripcion', 'concepto', 'detalle', 'transaccion', 'descripcion movimiento', 'descripcion de la transaccion'],
  referencia: ['referencia', 'documento', 'referencia 1', 'numero documento'],
  valor: ['valor', 'monto', 'importe', 'valor movimiento'],
  debito: ['debito', 'debitos', 'cargo', 'cargos', 'retiros', 'salidas', 'valor debito'],
  credito: ['credito', 'creditos', 'abono', 'abonos', 'consignaciones', 'entradas', 'valor credito'],
} as const
export type CampoExtracto = keyof typeof COLUMNAS
export const NOMBRE_CAMPO: Record<CampoExtracto, string> = { fecha: 'Fecha', descripcion: 'Descripción', referencia: 'Referencia', valor: 'Valor (con signo)', debito: 'Débito (salidas)', credito: 'Crédito (entradas)' }

export interface Movimiento {
  fecha: string
  descripcion: string
  referencia: string
  /** Negativo = salió dinero. */
  valor: number
}

export interface Lectura {
  encabezados: string[]
  fila: number
  mapeo: Partial<Record<CampoExtracto, number>>
  faltan: string[]
  movimientos: Movimiento[]
  omitidas: number
  muestra: string[][]
}

/** Lo mínimo: fecha, descripción y un valor (con signo, o débito y crédito). */
export function faltantes(m: Partial<Record<CampoExtracto, number>>): string[] {
  const f: string[] = []
  if (m.fecha == null) f.push(NOMBRE_CAMPO.fecha)
  if (m.descripcion == null) f.push(NOMBRE_CAMPO.descripcion)
  if (m.valor == null && m.debito == null) f.push('Valor o Débito')
  return f
}

/**
 * Movimientos del extracto. Con `mapeo` (índices de columna que eligió la
 * persona) se usa ese; si no, se buscan los encabezados.
 */
export function leerExtracto(filas: string[][], mapeo?: { fila: number; col: Partial<Record<CampoExtracto, number>> }): Lectura {
  const auto = mapeo ? { ...mapeo, encabezados: filas[mapeo.fila] ?? [] } : ubicarColumnas(filas, COLUMNAS)
  // Si la misma columna salió como "valor" y como "débito", se queda como valor.
  const col = { ...auto.col }
  const faltan = faltantes(col)
  const base = { encabezados: auto.encabezados, fila: auto.fila, mapeo: col, faltan, omitidas: 0, muestra: filas.slice(Math.max(0, auto.fila), Math.max(0, auto.fila) + 6) }
  if (auto.fila < 0 || faltan.length) return { ...base, movimientos: [], muestra: filas.slice(0, 6) }
  const movimientos: Movimiento[] = []
  let omitidas = 0
  for (const f of filas.slice(auto.fila + 1)) {
    if (!f.some((c) => c)) continue
    const fecha = aFecha(f[col.fecha!])
    const descripcion = String(f[col.descripcion!] ?? '').trim()
    let valor: number | null = null
    if (col.valor != null) valor = aPesos(f[col.valor])
    if (valor == null && col.debito != null) {
      const deb = aPesos(f[col.debito])
      const cre = col.credito != null ? aPesos(f[col.credito]) : null
      if (deb) valor = -Math.abs(deb)
      else if (cre) valor = Math.abs(cre)
      else if (deb === 0 || cre === 0) valor = 0
    }
    if (!fecha || !descripcion || valor == null || valor === 0) {
      omitidas++
      continue
    }
    movimientos.push({ fecha, descripcion: descripcion.slice(0, 300), referencia: col.referencia != null ? String(f[col.referencia] ?? '').trim().slice(0, 80) : '', valor: Math.round(valor * 100) / 100 })
  }
  return { ...base, movimientos, omitidas }
}

/**
 * Clave de un movimiento para no cargarlo dos veces si se sube un extracto que
 * se cruza con otro. Dos movimientos iguales el mismo día (dos 4x1000 del mismo
 * valor) se distinguen por su orden de aparición en el día.
 */
export function clavesMovimientos(banco: string, cuenta: string, movs: readonly Movimiento[]): string[] {
  const vistos = new Map<string, number>()
  return movs.map((m) => {
    const base = `${banco}|${cuenta}|${m.fecha}|${plano(m.descripcion)}|${m.referencia}|${m.valor}`
    const n = (vistos.get(base) ?? 0) + 1
    vistos.set(base, n)
    return `${base}|${n}`
  })
}

// ------------------------------------------------------------------ resumen

export interface MovimientoClasificado {
  fecha: string
  banco: string
  valor: number
  tipo_gasto: string
}

/** Totales por tipo del mes (AAAA-MM) y acumulado del año, en pesos positivos. */
export function totales(movs: readonly MovimientoClasificado[], mes: string, banco = '') {
  const anio = mes.slice(0, 4)
  const suma = (f: (m: MovimientoClasificado) => boolean) => {
    const out: Record<string, number> = {}
    for (const m of movs) if (m.tipo_gasto && (!banco || m.banco === banco) && f(m)) out[m.tipo_gasto] = (out[m.tipo_gasto] ?? 0) + Math.abs(m.valor)
    return out
  }
  const delMes = suma((m) => m.fecha.startsWith(mes))
  const delAnio = suma((m) => m.fecha.startsWith(anio) && m.fecha.slice(0, 7) <= mes)
  const total = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0)
  return { mes: delMes, anio: delAnio, totalMes: total(delMes), totalAnio: total(delAnio) }
}
