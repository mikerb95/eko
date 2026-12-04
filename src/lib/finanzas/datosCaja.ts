/**
 * Datos de la conciliación bancaria y del flujo de caja: tablas
 * fin_conciliaciones, fin_conc_rechazos, fin_conc_corridas y fin_flujo_fotos,
 * y la lectura (solo lectura) de Siigo y Books. Las reglas están en
 * conciliacion.ts y flujoCaja.ts.
 */
import { UserError } from '../apiError.ts'
import { asegurarEsquema, cliente } from '../db.ts'
import { siigoConfigurado, siigoTodas } from '../siigo.ts'
import { booksConfigured } from '../zoho.ts'
import { todasBooks } from './booksSiigoDatos.ts'
import type { Familia, OrigenRegistro, Pareja, Rechazo, Registro } from './conciliacion.ts'
import type { MovimientoFila } from './datosControl.ts'
import { PARAMETROS_FLUJO, type Categoria, type Foto, type ItemFlujo, type ParametrosFlujo } from './flujoCaja.ts'
import { cxpDeSiigo, egresoDeSiigo } from './proveedores.ts'

const db = () => cliente()
const ahora = () => new Date().toISOString()
const json = <T,>(s: unknown, d: T): T => {
  try {
    return JSON.parse(String(s)) as T
  } catch {
    return d
  }
}
export const sumarDias = (iso: string, d: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + d * 86400000).toISOString().slice(0, 10)
/** Fecha en Bogotá de una marca de tiempo UTC. */
export const diaBogota = (iso: string) => (iso ? new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' }) : '')

// ------------------------------------------------------------------ movimientos

export async function movimientosEntre(desde: string, hasta: string): Promise<MovimientoFila[]> {
  await asegurarEsquema()
  const r = await db().execute({ sql: `SELECT * FROM fin_movimientos WHERE fecha >= ? AND fecha <= ? ORDER BY fecha, id`, args: [desde, hasta] })
  return (r.rows as any[]).map((f) => ({
    id: Number(f.id),
    extracto_id: Number(f.extracto_id),
    banco: String(f.banco),
    cuenta: String(f.cuenta),
    fecha: String(f.fecha),
    descripcion: String(f.descripcion),
    referencia: String(f.referencia),
    valor: Number(f.valor),
    tipo_gasto: String(f.tipo_gasto),
    regla_id: f.regla_id == null ? null : Number(f.regla_id),
    manual: Boolean(f.manual),
  }))
}

export async function leerMov(id: number): Promise<MovimientoFila | null> {
  const xs = await db().execute({ sql: `SELECT fecha FROM fin_movimientos WHERE id = ?`, args: [id] })
  if (!xs.rows[0]) return null
  const f = String((xs.rows[0] as any).fecha)
  return (await movimientosEntre(f, f)).find((m) => m.id === id) ?? null
}

/** Primer y último día con movimientos cargados, por banco y cuenta. */
export async function cobertura(): Promise<{ banco: string; cuenta: string; desde: string; hasta: string; movimientos: number }[]> {
  await asegurarEsquema()
  const r = await db().execute(`SELECT banco, cuenta, MIN(fecha) AS desde, MAX(fecha) AS hasta, COUNT(*) AS n FROM fin_movimientos GROUP BY banco, cuenta ORDER BY banco, cuenta`)
  return (r.rows as any[]).map((f) => ({ banco: String(f.banco), cuenta: String(f.cuenta), desde: String(f.desde), hasta: String(f.hasta), movimientos: Number(f.n) }))
}

// ------------------------------------------------------------------ parejas

export interface ParejaFila extends Pareja {
  id: number
  categoria: string
  por: string
  created_at: string
}

const filaPareja = (f: any): ParejaFila => ({
  id: Number(f.id),
  mov_id: Number(f.mov_id),
  familia: String(f.familia) as Familia,
  origen: String(f.origen) as OrigenRegistro | 'manual',
  ref: String(f.ref),
  ref_texto: String(f.ref_texto),
  ref_fecha: String(f.ref_fecha),
  ref_valor: f.ref_valor == null ? null : Number(f.ref_valor),
  categoria: String(f.categoria),
  auto: Boolean(f.auto),
  nota: String(f.nota),
  por: String(f.por),
  created_at: String(f.created_at),
})

export async function parejasDe(movIds: readonly number[]): Promise<ParejaFila[]> {
  await asegurarEsquema()
  if (!movIds.length) return []
  const out: ParejaFila[] = []
  for (let i = 0; i < movIds.length; i += 400) {
    const lote = movIds.slice(i, i + 400)
    const r = await db().execute({ sql: `SELECT * FROM fin_conciliaciones WHERE mov_id IN (${lote.map(() => '?').join(',')}) ORDER BY id`, args: [...lote] })
    out.push(...(r.rows as any[]).map(filaPareja))
  }
  return out
}

/** Refs ya usados en cualquier pareja (de cualquier mes). */
export async function refsUsados(): Promise<Set<string>> {
  await asegurarEsquema()
  const r = await db().execute(`SELECT ref FROM fin_conciliaciones WHERE ref <> ''`)
  return new Set((r.rows as any[]).map((f) => String(f.ref)))
}

export async function leerPareja(id: number): Promise<ParejaFila | null> {
  const r = await db().execute({ sql: `SELECT * FROM fin_conciliaciones WHERE id = ?`, args: [id] })
  return r.rows[0] ? filaPareja(r.rows[0]) : null
}

export async function guardarPareja(p: Pareja & { categoria?: string }, por: string): Promise<boolean> {
  const r = await db().execute({
    sql: `INSERT OR IGNORE INTO fin_conciliaciones (mov_id, familia, origen, ref, ref_texto, ref_fecha, ref_valor, categoria, auto, nota, por, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [p.mov_id, p.familia, p.origen, p.ref, p.ref_texto.slice(0, 300), p.ref_fecha, p.ref_valor, p.categoria ?? '', p.auto ? 1 : 0, p.nota.slice(0, 500), por, ahora()],
  })
  return r.rowsAffected > 0
}

export async function borrarPareja(p: ParejaFila, por: string): Promise<void> {
  await db().batch(
    [
      { sql: `DELETE FROM fin_conciliaciones WHERE id = ?`, args: [p.id] },
      ...(p.auto && p.ref ? [{ sql: `INSERT OR IGNORE INTO fin_conc_rechazos (mov_id, ref, por, created_at) VALUES (?, ?, ?, ?)`, args: [p.mov_id, p.ref, por, ahora()] }] : []),
    ],
    'write',
  )
}

export async function rechazosDe(movIds: readonly number[]): Promise<Rechazo[]> {
  if (!movIds.length) return []
  const out: Rechazo[] = []
  for (let i = 0; i < movIds.length; i += 400) {
    const lote = movIds.slice(i, i + 400)
    const r = await db().execute({ sql: `SELECT mov_id, ref FROM fin_conc_rechazos WHERE mov_id IN (${lote.map(() => '?').join(',')})`, args: [...lote] })
    out.push(...(r.rows as any[]).map((f) => ({ mov_id: Number(f.mov_id), ref: String(f.ref) })))
  }
  return out
}

// ------------------------------------------------------------------ registros externos

/** Egresos de Siigo y cobros de Books entre dos fechas. Solo lectura. */
export async function registrosExternos(desde: string, hasta: string): Promise<{ registros: Registro[]; fuentes: string[]; truncado: boolean; errores: string[] }> {
  const registros: Registro[] = []
  const fuentes: string[] = []
  const errores: string[] = []
  let truncado = false
  if (siigoConfigurado()) {
    try {
      // Los egresos se filtran por fecha de creación: se mira un mes más por registros tardíos.
      const eg = await siigoTodas('/v1/payment-receipts', { created_start: desde, created_end: sumarDias(hasta, 31) })
      truncado ||= eg.truncado
      for (const e of eg.filas.map(egresoDeSiigo)) {
        if (!e.fecha || e.fecha < desde || e.fecha > hasta || !e.valor) continue
        registros.push({ origen: 'siigo_egreso', ref: `siigo:${e.id}`, fecha: e.fecha, valor: Math.round(e.valor), sentido: 'salida', texto: `${e.nombre}${e.aplicado.length ? ` (${e.aplicado.map((a) => a.documento).join(', ')})` : ''}`, tercero: e.proveedor ? `NIT ${e.proveedor}` : '' })
      }
      fuentes.push('Siigo')
    } catch (e: any) {
      errores.push(`Siigo: ${e?.message || 'no respondió'}`)
    }
  }
  if (booksConfigured()) {
    try {
      const cp = await todasBooks(`customerpayments?date_start=${desde}&date_end=${hasta}`, 'customerpayments')
      truncado ||= cp.truncado
      for (const x of cp.filas) {
        const valor = Math.round(Number(x?.amount) || 0)
        if (!valor) continue
        registros.push({ origen: 'books_cobro', ref: `books:${x.payment_id}`, fecha: String(x.date || '').slice(0, 10), valor, sentido: 'entrada', texto: `Cobro ${x.payment_number || ''}${x.reference_number ? ` ref. ${x.reference_number}` : ''}`.trim(), tercero: String(x.customer_name || '') })
      }
      fuentes.push('Books')
    } catch (e: any) {
      errores.push(`Books: ${e?.message || 'no respondió'}`)
    }
  }
  return { registros, fuentes, truncado, errores }
}

export interface Corrida {
  id: number
  desde: string
  hasta: string
  registros: Registro[]
  resumen: { nuevas: number; sinPareja: number; fuentes: string[]; errores: string[]; truncado: boolean; empates: number }
  por: string
  created_at: string
}

export async function guardarCorrida(c: Omit<Corrida, 'id' | 'created_at'>): Promise<number> {
  const r = await db().execute({ sql: `INSERT INTO fin_conc_corridas (desde, hasta, registros, resumen, por, created_at) VALUES (?, ?, ?, ?, ?, ?)`, args: [c.desde, c.hasta, JSON.stringify(c.registros), JSON.stringify(c.resumen), c.por, ahora()] })
  return Number(r.lastInsertRowid)
}

export async function listarCorridas(limite = 12): Promise<Corrida[]> {
  await asegurarEsquema()
  const r = await db().execute({ sql: `SELECT * FROM fin_conc_corridas ORDER BY id DESC LIMIT ?`, args: [limite] })
  return (r.rows as any[]).map((f) => ({ id: Number(f.id), desde: String(f.desde), hasta: String(f.hasta), registros: json(f.registros, []), resumen: json(f.resumen, {} as Corrida['resumen']), por: String(f.por), created_at: String(f.created_at) }))
}

// ------------------------------------------------------------------ flujo: parámetros, externos y fotos

export async function leerConfigJson<T>(clave: string, d: T): Promise<T> {
  await asegurarEsquema()
  const r = await db().execute({ sql: `SELECT valor FROM fin_config WHERE clave = ?`, args: [clave] })
  return r.rows[0] ? { ...d, ...json<Partial<T>>((r.rows[0] as any).valor, {}) } : d
}
export async function guardarConfigJson(clave: string, v: unknown): Promise<void> {
  await db().execute({
    sql: `INSERT INTO fin_config (clave, valor, updated_at) VALUES (?, ?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor, updated_at = excluded.updated_at`,
    args: [clave, JSON.stringify(v), ahora()],
  })
}
export const leerParametrosFlujo = () => leerConfigJson<ParametrosFlujo>('parametrosFlujo', PARAMETROS_FLUJO)
export const guardarParametrosFlujo = (p: ParametrosFlujo) => guardarConfigJson('parametrosFlujo', p)

/** Cuentas por cobrar y por pagar traídas de Books (o de Siigo si Books no está), guardadas para no consultarlas en cada visita. */
export interface Externos {
  at: string
  por: string
  cxc: { fecha: string; valor: number; concepto: string; numero: string }[]
  cxp: { fecha: string; valor: number; concepto: string; numero: string }[]
  /**
   * Órdenes de compra abiertas de Books (todavía sin factura). `fecha` es la
   * de la orden, `entrega` la de entrega y `plazo` los días de pago del
   * proveedor, si Books los trae. La fecha de pago la pone alertaCaja.fechaPago.
   */
  oc?: { numero: string; proveedor: string; fecha: string; entrega: string; plazo: number | null; valor: number }[]
  fuenteCxc: string
  fuenteCxp: string
  truncado: boolean
  errores: string[]
}
const SIN_EXTERNOS: Externos = { at: '', por: '', cxc: [], cxp: [], oc: [], fuenteCxc: '', fuenteCxp: '', truncado: false, errores: [] }
export const leerExternos = () => leerConfigJson<Externos>('flujoExternos', SIN_EXTERNOS)

export async function traerExternos(por: string): Promise<Externos> {
  const e: Externos = { ...SIN_EXTERNOS, at: ahora(), por, cxc: [], cxp: [], oc: [], errores: [] }
  if (booksConfigured()) {
    try {
      const inv = await todasBooks('invoices?filter_by=Status.Unpaid', 'invoices')
      e.cxc = inv.filas
        .filter((x) => Number(x?.balance) > 0)
        .map((x) => ({ fecha: String(x.due_date || x.date || '').slice(0, 10), valor: Math.round(Number(x.balance)), concepto: `Factura ${x.invoice_number} de ${x.customer_name}`, numero: String(x.invoice_number || '') }))
      e.fuenteCxc = 'Books'
      const bills = await todasBooks('bills?filter_by=Status.Unpaid', 'bills')
      e.cxp = bills.filas
        .filter((x) => Number(x?.balance) > 0)
        .map((x) => ({ fecha: String(x.due_date || x.date || '').slice(0, 10), valor: Math.round(Number(x.balance)), concepto: `Factura ${x.bill_number} de ${x.vendor_name}`, numero: String(x.bill_number || '') }))
      e.fuenteCxp = 'Books'
      e.truncado ||= inv.truncado || bills.truncado
      // Órdenes de compra abiertas (sin factura todavía): son pagos que vienen.
      // Si el permiso de Books no las deja leer, el resto del flujo sigue.
      try {
        const oc = await todasBooks('purchaseorders?filter_by=Status.Open', 'purchaseorders')
        e.oc = oc.filas
          .filter((x) => Number(x?.total) > 0 && String(x?.status || 'open') === 'open')
          .map((x) => ({
            numero: String(x.purchaseorder_number || ''),
            proveedor: String(x.vendor_name || '').trim(),
            fecha: String(x.date || '').slice(0, 10),
            entrega: String(x.delivery_date || '').slice(0, 10),
            plazo: Number.isInteger(Number(x.payment_terms)) && x.payment_terms !== '' && x.payment_terms != null ? Number(x.payment_terms) : null,
            valor: Math.round(Number(x.total)),
          }))
        e.truncado ||= oc.truncado
      } catch (x: any) {
        e.errores.push(`Books (órdenes de compra): ${x?.message || 'no respondió'}`)
      }
    } catch (x: any) {
      e.errores.push(`Books: ${x?.message || 'no respondió'}`)
    }
  }
  if (!e.fuenteCxp && siigoConfigurado()) {
    try {
      const cxp = await siigoTodas('/v1/accounts-payable')
      e.cxp = cxp.filas
        .map(cxpDeSiigo)
        .filter((c) => c.saldo > 0)
        .map((c) => ({ fecha: c.vence, valor: Math.round(c.saldo), concepto: `${c.documento} de ${c.proveedorNombre || `NIT ${c.proveedor}`}`, numero: c.documento }))
      e.fuenteCxp = 'Siigo'
      e.truncado ||= cxp.truncado
    } catch (x: any) {
      e.errores.push(`Siigo: ${x?.message || 'no respondió'}`)
    }
  }
  if (!booksConfigured() && !siigoConfigurado()) throw new UserError('Ni Books ni Siigo están conectados: el flujo proyectado solo puede usar lo que ya está en el panel.')
  await guardarConfigJson('flujoExternos', e)
  return e
}

export async function listarFotos(desde: string): Promise<Foto[]> {
  await asegurarEsquema()
  const r = await db().execute({ sql: `SELECT * FROM fin_flujo_fotos WHERE semana >= ? ORDER BY semana`, args: [desde] })
  return (r.rows as any[]).map((f) => ({ semana: String(f.semana), entradas: Number(f.entradas), salidas: Number(f.salidas), porCategoria: json(f.por_categoria, {}) }))
}

/** Guarda lo proyectado para una semana solo si todavía no hay foto de esa semana. */
export async function tomarFoto(semana: string, entradas: number, salidas: number, porCategoria: Partial<Record<Categoria, number>>, items: readonly ItemFlujo[]): Promise<void> {
  await db().execute({
    sql: `INSERT OR IGNORE INTO fin_flujo_fotos (semana, entradas, salidas, por_categoria, items, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    args: [semana, entradas, salidas, JSON.stringify(porCategoria), JSON.stringify(items.slice(0, 200)), ahora()],
  })
}
