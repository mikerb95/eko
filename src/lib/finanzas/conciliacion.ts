/**
 * Conciliación bancaria: cruza los movimientos de los extractos con lo que
 * dicen los registros. Módulo PURO: decide parejas y lo que queda sin pareja;
 * la lectura de Siigo, Books y la base está en datosCaja.ts.
 *
 * Tres familias de registros, y un movimiento puede tener una pareja de cada una:
 * - panel: pagos a proveedores e impuestos marcados como pagados, y lotes del
 *   archivo de pagos masivos (el banco puede debitar el total del lote de una vez);
 * - siigo: egresos registrados en Siigo (comprobantes de pago);
 * - books: cobros de clientes registrados en Books.
 * Un movimiento queda conciliado si tiene al menos una pareja, si es un gasto
 * bancario clasificado o si alguien lo explicó a mano.
 */

export type Familia = 'panel' | 'siigo' | 'books' | 'manual'
export type OrigenRegistro = 'prov_pago' | 'impuesto' | 'lote' | 'siigo_egreso' | 'books_cobro'

export const FAMILIA_DE: Record<OrigenRegistro, Familia> = { prov_pago: 'panel', impuesto: 'panel', lote: 'panel', siigo_egreso: 'siigo', books_cobro: 'books' }
export const ORIGEN_TXT: Record<OrigenRegistro | 'manual', string> = {
  prov_pago: 'Pago a proveedor del panel',
  impuesto: 'Pago de impuesto del panel',
  lote: 'Archivo de pagos masivos',
  siigo_egreso: 'Egreso en Siigo',
  books_cobro: 'Cobro en Books',
  manual: 'Explicado a mano',
}

/** Pesos de diferencia que se aceptan (redondeos del banco). */
export const TOLERANCIA_VALOR = 1
/** Días de diferencia entre el registro y el movimiento del banco. */
export const VENTANA_DIAS = 5

export interface MovConc {
  id: number
  banco: string
  cuenta: string
  fecha: string
  descripcion: string
  referencia: string
  /** Negativo = salida. */
  valor: number
  tipo_gasto: string
}

export interface Registro {
  origen: OrigenRegistro
  /** Único entre todos los registros: 'prov:12', 'siigo:abc', 'books:99', 'lote:3'. */
  ref: string
  fecha: string
  /** Siempre positivo. */
  valor: number
  sentido: 'salida' | 'entrada'
  texto: string
  tercero: string
  /** Cuenta de origen conocida (pagos del panel): si no coincide con la del movimiento, no hay pareja. */
  banco?: string
  cuenta?: string
  /** Lotes: refs de los pagos del panel que incluye. */
  incluye?: string[]
}

export interface Pareja {
  mov_id: number
  familia: Familia
  origen: OrigenRegistro | 'manual'
  ref: string
  ref_texto: string
  ref_fecha: string
  ref_valor: number | null
  auto: boolean
  nota: string
}

/** Pareja que una persona deshizo: la conciliación automática no la vuelve a proponer. */
export interface Rechazo {
  mov_id: number
  ref: string
}

const DIA = 86400000
const dias = (a: string, b: string) => Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / DIA)
const plano = (s: string) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Banco de un texto libre ("Bancolombia S.A.", "Banco de Bogotá") al id de los extractos. */
export function bancoId(texto: string): string {
  const t = plano(texto)
  if (t.includes('bancolombia')) return 'bancolombia'
  if (t.includes('bogota')) return 'bogota'
  return t.trim()
}

/** Cuánto se parece la descripción del banco al tercero: palabras de 4 o más letras en común. */
function parecido(descripcion: string, tercero: string): number {
  const d = plano(descripcion)
  return plano(tercero)
    .split(/[^a-z0-9]+/)
    .filter((p) => p.length >= 4 && !['sociedad', 'limitada', 'ltda'].includes(p))
    .filter((p) => d.includes(p)).length
}

/** Puntaje de una pareja posible (menor es mejor) o null si no puede ser. */
export function puntaje(m: MovConc, r: Registro): number | null {
  const sentido = m.valor < 0 ? 'salida' : 'entrada'
  if (r.sentido !== sentido) return null
  if (Math.abs(Math.abs(m.valor) - r.valor) > TOLERANCIA_VALOR) return null
  const d = Math.abs(dias(m.fecha, r.fecha))
  if (d > VENTANA_DIAS) return null
  if (r.banco && bancoId(r.banco) !== m.banco) return null
  if (r.cuenta && m.cuenta && r.cuenta.slice(-4) !== m.cuenta.slice(-4)) return null
  return d * 10 - Math.min(parecido(m.descripcion, r.tercero), 3) * 4 + (r.banco ? 0 : 2)
}

export interface ResultadoConc {
  /** Parejas automáticas nuevas para guardar. */
  nuevas: Pareja[]
  /** Movimientos sin pareja ni explicación (los gastos bancarios no cuentan). */
  sinPareja: number[]
  /** Registros que deberían verse en el banco y no aparecen. */
  registrosSinMov: Registro[]
  /** Parejas propuestas que quedaron en empate y no se tomaron: se revisan a mano. */
  empates: { mov_id: number; refs: string[] }[]
}

/**
 * Propone parejas para los movimientos. Respeta las que ya existen (manuales o
 * automáticas de una corrida anterior) y las rechazadas. Si dos registros
 * empatan para el mismo movimiento (mismo valor, misma distancia), no elige:
 * lo deja para que lo decida una persona.
 */
export function conciliar(movs: readonly MovConc[], registros: readonly Registro[], existentes: readonly Pareja[], rechazos: readonly Rechazo[]): ResultadoConc {
  const usadosRef = new Set(existentes.map((p) => p.ref))
  // Un lote conciliado cubre sus pagos; un pago conciliado suelto saca a su lote.
  for (const r of registros) if (r.incluye && usadosRef.has(r.ref)) r.incluye.forEach((x) => usadosRef.add(x))
  for (const r of registros) if (r.incluye?.some((x) => usadosRef.has(x))) usadosRef.add(r.ref)
  const ocupado = new Set(existentes.map((p) => `${p.mov_id}|${p.familia}`))
  const rechazado = new Set(rechazos.map((r) => `${r.mov_id}|${r.ref}`))
  const conPareja = new Set(existentes.map((p) => p.mov_id))

  const candidatos: { m: MovConc; r: Registro; p: number }[] = []
  for (const m of movs) {
    if (m.tipo_gasto) continue
    for (const r of registros) {
      if (usadosRef.has(r.ref) || ocupado.has(`${m.id}|${FAMILIA_DE[r.origen]}`) || rechazado.has(`${m.id}|${r.ref}`)) continue
      const p = puntaje(m, r)
      if (p !== null) candidatos.push({ m, r, p })
    }
  }
  candidatos.sort((a, b) => a.p - b.p || a.m.id - b.m.id || a.r.ref.localeCompare(b.r.ref))

  const nuevas: Pareja[] = []
  const empates: ResultadoConc['empates'] = []
  const vistoEmpate = new Set<string>()
  for (const c of candidatos) {
    const fam = FAMILIA_DE[c.r.origen]
    const k = `${c.m.id}|${fam}`
    if (ocupado.has(k) || usadosRef.has(c.r.ref)) continue
    if (c.r.incluye?.some((x) => usadosRef.has(x))) continue
    // ¿Otro registro libre de la misma familia con el mismo puntaje para este movimiento?
    const rivales = candidatos.filter((o) => o.m.id === c.m.id && FAMILIA_DE[o.r.origen] === fam && o.p === c.p && o.r.ref !== c.r.ref && !usadosRef.has(o.r.ref))
    // ¿O el mismo registro le sirve igual de bien a otro movimiento libre?
    const otrosMovs = candidatos.filter((o) => o.r.ref === c.r.ref && o.p === c.p && o.m.id !== c.m.id && !ocupado.has(`${o.m.id}|${fam}`))
    if (rivales.length || otrosMovs.length) {
      if (!vistoEmpate.has(k)) {
        vistoEmpate.add(k)
        empates.push({ mov_id: c.m.id, refs: [c.r.ref, ...rivales.map((o) => o.r.ref)] })
      }
      continue
    }
    nuevas.push({ mov_id: c.m.id, familia: fam, origen: c.r.origen, ref: c.r.ref, ref_texto: c.r.texto, ref_fecha: c.r.fecha, ref_valor: c.r.valor, auto: true, nota: '' })
    ocupado.add(k)
    usadosRef.add(c.r.ref)
    c.r.incluye?.forEach((x) => usadosRef.add(x))
    for (const r of registros) if (r.incluye?.includes(c.r.ref)) usadosRef.add(r.ref)
    conPareja.add(c.m.id)
  }
  const sinPareja = movs.filter((m) => !m.tipo_gasto && !conPareja.has(m.id)).map((m) => m.id)
  // Un lote generado sin débito por el total no es una alerta: el banco suele debitar pago por pago.
  const registrosSinMov = registros.filter((r) => !usadosRef.has(r.ref) && r.origen !== 'lote')
  return { nuevas, sinPareja, registrosSinMov, empates: empates.filter((e) => !conPareja.has(e.mov_id)) }
}

/** Candidatos para emparejar a mano un movimiento: mismo sentido y valor parecido, los más cercanos primero. */
export function sugerencias(m: MovConc, registros: readonly Registro[], usados: ReadonlySet<string>, max = 8): Registro[] {
  const sentido = m.valor < 0 ? 'salida' : 'entrada'
  const v = Math.abs(m.valor)
  return registros
    .filter((r) => r.sentido === sentido && !usados.has(r.ref) && Math.abs(r.valor - v) <= Math.max(TOLERANCIA_VALOR, v * 0.02) && Math.abs(dias(m.fecha, r.fecha)) <= 31)
    .sort((a, b) => Math.abs(a.valor - v) - Math.abs(b.valor - v) || Math.abs(dias(m.fecha, a.fecha)) - Math.abs(dias(m.fecha, b.fecha)))
    .slice(0, max)
}

export interface ResumenConc {
  movimientos: number
  conciliados: number
  gastos: number
  sinPareja: number
  entradas: number
  salidas: number
}

/** Cifras de un conjunto de movimientos con sus parejas. */
export function resumen(movs: readonly MovConc[], parejas: readonly Pareja[]): ResumenConc {
  const con = new Set(parejas.map((p) => p.mov_id))
  const gastos = movs.filter((m) => m.tipo_gasto).length
  const conciliados = movs.filter((m) => !m.tipo_gasto && con.has(m.id)).length
  return {
    movimientos: movs.length,
    conciliados,
    gastos,
    sinPareja: movs.length - gastos - conciliados,
    entradas: Math.round(movs.filter((m) => m.valor > 0).reduce((a, m) => a + m.valor, 0)),
    salidas: Math.round(movs.filter((m) => m.valor < 0).reduce((a, m) => a - m.valor, 0)),
  }
}
