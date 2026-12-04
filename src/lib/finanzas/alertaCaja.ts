/**
 * Alerta de falta de caja (pedido del 2026-12-04). Módulo PURO: día a día,
 * huecos, simulación de una obligación nueva y cuándo avisar. Los datos los
 * arma datosAlertaCaja.ts con los mismos ítems del flujo de caja.
 *
 * Dos líneas, siempre las dos:
 * - "con cobros": saldo en bancos + lo que los clientes deben pagar hasta esa
 *   fecha − lo que hay que pagar hasta esa fecha.
 * - "sin cobros": saldo en bancos − lo que hay que pagar. No cuenta con plata
 *   que todavía no ha entrado; avisa antes.
 *
 * Hay hueco en una fecha cuando el saldo de esa línea queda por debajo del
 * colchón mínimo que fija Gerencia (0 = solo cuando queda en negativo).
 * Lo vencido (fecha anterior a hoy) cuenta como si fuera hoy: es plata que se
 * debe o que no ha entrado.
 */
import type { Categoria, ItemFlujo, Sentido } from './flujoCaja.ts'

export type Linea = 'con' | 'sin'
export const LINEAS: { id: Linea; nombre: string; corto: string }[] = [
  { id: 'con', nombre: 'Contando los cobros esperados', corto: 'con cobros' },
  { id: 'sin', nombre: 'Solo con lo que hay en el banco', corto: 'sin cobros' },
]

// ------------------------------------------------------------------ configuración

export interface ConfigAlerta {
  /** Saldo mínimo que debe quedar en caja. Por debajo, hay alerta. */
  colchon: number
  /** Días entre la fecha de una cuenta de cobro (u orden sin fecha de pago) y su pago. */
  plazoPago: number
}
export const CONFIG_ALERTA: ConfigAlerta = { colchon: 0, plazoPago: 0 }

/** Pesos escritos a mano: "3.000.000", "$ 3,000,000" o 3000000. */
const leerPesos = (v: unknown) => (typeof v === 'number' ? Math.round(v) : Number(String(v ?? '').replace(/[^\d]/g, '')))

export function limpiarConfigAlerta(b: Record<string, unknown>, actual: ConfigAlerta): ConfigAlerta {
  const colchon = b.colchon === undefined ? actual.colchon : leerPesos(b.colchon)
  if (!Number.isFinite(colchon) || colchon < 0 || colchon > 100_000_000_000) throw new Error('Escriba el colchón mínimo en pesos (0 si solo quiere el aviso cuando la caja quede en negativo).')
  const plazoPago = b.plazoPago === undefined ? actual.plazoPago : Number(b.plazoPago)
  if (!Number.isInteger(plazoPago) || plazoPago < 0 || plazoPago > 120) throw new Error('El plazo de pago debe estar entre 0 y 120 días.')
  return { colchon, plazoPago }
}

// ------------------------------------------------------------------ día a día

const DIA = 86400000
export const sumarDias = (iso: string, d: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + d * DIA).toISOString().slice(0, 10)

export interface DiaCaja {
  fecha: string
  entradas: number
  salidas: number
  /** Entradas y salidas desde hoy (lo vencido incluido) hasta este día. */
  entradasAcum: number
  salidasAcum: number
  saldoCon: number
  saldoSin: number
}

const fechaEfectiva = (it: Pick<ItemFlujo, 'fecha'>, hoy: string) => (!it.fecha || it.fecha < hoy ? hoy : it.fecha)

/**
 * Saldo de las dos líneas en cada día con movimiento, de hoy a `hasta`.
 * Hoy siempre está, aunque no tenga movimientos.
 */
export function diaADia(items: readonly ItemFlujo[], saldo: number, hoy: string, hasta: string): DiaCaja[] {
  const porDia = new Map<string, { entradas: number; salidas: number }>([[hoy, { entradas: 0, salidas: 0 }]])
  for (const it of items) {
    if (!(it.valor > 0)) continue
    const f = fechaEfectiva(it, hoy)
    if (f > hasta) continue
    const d = porDia.get(f) ?? { entradas: 0, salidas: 0 }
    if (it.sentido === 'entrada') d.entradas += it.valor
    else d.salidas += it.valor
    porDia.set(f, d)
  }
  let ea = 0
  let sa = 0
  return [...porDia.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([fecha, d]) => {
      ea += d.entradas
      sa += d.salidas
      return { fecha, entradas: Math.round(d.entradas), salidas: Math.round(d.salidas), entradasAcum: Math.round(ea), salidasAcum: Math.round(sa), saldoCon: Math.round(saldo + ea - sa), saldoSin: Math.round(saldo - sa) }
    })
}

const saldoDe = (d: DiaCaja, l: Linea) => (l === 'con' ? d.saldoCon : d.saldoSin)

// ------------------------------------------------------------------ huecos

export interface ObligacionHueco {
  fecha: string
  concepto: string
  valor: number
  origen: string
  categoria: Categoria
  vencida: boolean
}

export interface Hueco {
  linea: Linea
  /** Primer día en que el saldo queda por debajo del colchón. */
  fecha: string
  /** Lo que hay que pagar desde hoy hasta esa fecha (lo vencido incluido). */
  debe: number
  /** Con lo que se cuenta para pagarlo: el saldo, más los cobros esperados en la línea "con". */
  caja: number
  /** caja − debe: el saldo que queda ese día. Negativo = no alcanza. */
  queda: number
  colchon: number
  /** Lo que falta para no bajar del colchón ese día (colchón − queda). */
  falta: number
  /** El peor día del horizonte (el saldo más bajo) y lo que falta ese día. */
  peor: { fecha: string; queda: number; falta: number }
  /** Pagos de ese primer día, los más grandes primero. */
  delDia: ObligacionHueco[]
}

/** Primer hueco de cada línea; una línea sin hueco no aparece. */
export function huecos(dias: readonly DiaCaja[], items: readonly ItemFlujo[], saldo: number, colchon: number, hoy: string): Hueco[] {
  const out: Hueco[] = []
  for (const { id: l } of LINEAS) {
    const i = dias.findIndex((d) => saldoDe(d, l) < colchon)
    if (i < 0) continue
    const d = dias[i]!
    const peor = dias.slice(i).reduce((a, x) => (saldoDe(x, l) < saldoDe(a, l) ? x : a), d)
    const caja = l === 'con' ? saldo + d.entradasAcum : saldo
    const delDia = items
      .filter((it) => it.sentido === 'salida' && it.valor > 0 && fechaEfectiva(it, hoy) === d.fecha)
      .map((it) => ({ fecha: it.fecha || hoy, concepto: it.concepto, valor: Math.round(it.valor), origen: it.origen, categoria: it.categoria, vencida: !!it.fecha && it.fecha < hoy }))
      .sort((a, b) => b.valor - a.valor)
    out.push({
      linea: l,
      fecha: d.fecha,
      debe: d.salidasAcum,
      caja: Math.round(caja),
      queda: saldoDe(d, l),
      colchon,
      falta: Math.round(colchon - saldoDe(d, l)),
      peor: { fecha: peor.fecha, queda: saldoDe(peor, l), falta: Math.round(colchon - saldoDe(peor, l)) },
      delDia,
    })
  }
  return out
}

// ------------------------------------------------------------------ simulación

export interface Nueva {
  fecha: string
  valor: number
  concepto: string
  sentido?: Sentido
}

export interface EfectoLinea {
  linea: Linea
  /** Saldo el día del pago, antes y después de sumar la obligación. */
  antes: number
  despues: number
  /** El saldo más bajo desde el día del pago, con la obligación. */
  peor: { fecha: string; queda: number }
  /** Ya había hueco desde el día del pago antes de esta obligación. */
  yaHabia: boolean
  /** Queda por debajo del colchón en algún día desde el pago. */
  hueco: boolean
  /** Lo que falta para no bajar del colchón en el peor día. */
  falta: number
}

export interface Simulacion {
  fecha: string
  valor: number
  colchon: number
  lineas: EfectoLinea[]
  /** Hay hueco en alguna línea desde el día del pago. */
  alerta: boolean
}

/**
 * Qué le pasa a la caja si entra una obligación nueva (una orden de compra,
 * una cuenta de cobro). Mira desde el día del pago: antes de esa fecha el
 * pago no cambia nada.
 */
export function simular(items: readonly ItemFlujo[], saldo: number, hoy: string, hasta: string, nueva: Nueva, colchon: number): Simulacion {
  const fecha = !nueva.fecha || nueva.fecha < hoy ? hoy : nueva.fecha
  const extra: ItemFlujo = { fecha, concepto: nueva.concepto, valor: Math.round(nueva.valor), sentido: nueva.sentido ?? 'salida', categoria: 'proveedores', origen: 'Panel', estimado: false }
  const fin = fecha > hasta ? fecha : hasta
  const antes = diaADia(items, saldo, hoy, fin)
  const despues = diaADia([...items, extra], saldo, hoy, fin)
  const desde = (ds: DiaCaja[]) => ds.filter((d) => d.fecha >= fecha)
  // Saldo de un día cualquiera: el del último día con movimiento hasta esa fecha.
  const enFecha = (ds: DiaCaja[], l: Linea) => {
    let x: DiaCaja | undefined
    for (const d of ds) if (d.fecha <= fecha) x = d
    return x ? saldoDe(x, l) : saldo
  }
  const lineas = LINEAS.map(({ id: l }): EfectoLinea => {
    const a = desde(antes)
    const dd = desde(despues)
    const peor = dd.reduce((m, x) => (saldoDe(x, l) < saldoDe(m, l) ? x : m), dd[0]!)
    const minAntes = a.length ? Math.min(...a.map((x) => saldoDe(x, l))) : enFecha(antes, l)
    return {
      linea: l,
      antes: enFecha(antes, l),
      despues: enFecha(despues, l),
      peor: { fecha: peor.fecha, queda: saldoDe(peor, l) },
      yaHabia: minAntes < colchon,
      hueco: saldoDe(peor, l) < colchon,
      falta: Math.max(0, Math.round(colchon - saldoDe(peor, l))),
    }
  })
  return { fecha, valor: Math.round(nueva.valor), colchon, lineas, alerta: lineas.some((x) => x.hueco) }
}

// ------------------------------------------------------------------ cuándo avisar

/** Último hueco avisado por correo, por línea. `null` = esa línea estaba bien. */
export interface EstadoAvisos {
  con: { fecha: string; falta: number } | null
  sin: { fecha: string; falta: number } | null
}
export const SIN_AVISOS: EstadoAvisos = { con: null, sin: null }

/**
 * Un hueco se avisa una sola vez: cuando aparece en una línea que estaba bien,
 * o cuando llega antes que el que ya se avisó (otra fecha, otro problema).
 * Si el hueco se cierra, la línea vuelve a quedar libre para el próximo aviso.
 * Con lo vencido, la fecha del hueco es hoy y avanza cada día: eso no se
 * vuelve a avisar.
 */
export function avisosNuevos(prev: EstadoAvisos, hs: readonly Hueco[]): { nuevos: Hueco[]; estado: EstadoAvisos } {
  const estado: EstadoAvisos = { con: null, sin: null }
  const nuevos: Hueco[] = []
  for (const { id: l } of LINEAS) {
    const h = hs.find((x) => x.linea === l)
    const p = prev[l]
    if (!h) continue
    if (!p || h.fecha < p.fecha) {
      nuevos.push(h)
      estado[l] = { fecha: h.fecha, falta: h.falta }
    } else estado[l] = p
  }
  return { nuevos, estado }
}

// ------------------------------------------------------------------ fecha de pago

/**
 * Fecha de pago de una orden de compra o una cuenta de cobro: la escrita si la
 * hay; si no, la del documento más el plazo de pago configurado.
 */
export function fechaPago(escrita: string, documento: string, plazo: number, hoy: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(escrita)) return escrita
  if (/^\d{4}-\d{2}-\d{2}$/.test(documento)) return sumarDias(documento, plazo)
  return hoy
}

/** Saldo viejo: más de 7 días. Es el mismo criterio de la vista del flujo. */
export const saldoViejo = (fechaSaldo: string, hoy: string) => fechaSaldo < sumarDias(hoy, -7)
