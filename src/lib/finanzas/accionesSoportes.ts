/**
 * Pestaña "Soportes" del panel de Finanzas (módulo 4): el enlace de WorkDrive
 * del soporte de cada orden de Books y de cada pago a proveedor, y lo que
 * falta antes del cierre. Reglas en soportesWorkDrive.ts; carpetas en
 * workdrive.ts.
 *
 * Permisos: Finanzas y el admin técnico traen las órdenes, pegan enlaces y
 * abren la carpeta del mes. Gerencia ve todo. Nada se escribe en Books.
 *
 * Gasto de peticiones: traer un mes son 2 listados de Books (órdenes de compra
 * y de venta), con un botón. Abrir la carpeta del mes son, la primera vez,
 * hasta 4 peticiones a WorkDrive; después queda guardada.
 */
import { UserError } from '../apiError.ts'
import { hoyEnBogota } from '../agente/diasHabiles.ts'
import { asegurarEsquema, cliente } from '../db.ts'
import { booksConfigured, booksFetch } from '../zoho.ts'
import * as D from './datos.ts'
import { ORIGEN_TXT, ordenCompraDeBooks, ordenVentaDeBooks, validarEnlace, type DocSoporte, type ItemSoporte, type Origen } from './soportesWorkDrive.ts'
import { carpetaDelMes, workdriveConfigurado } from './workdrive.ts'
import type { Sesion } from './acciones.ts'

const VEN = ['finanzas', 'gerencia', 'admin']
const PREPARAN = ['finanzas', 'admin']
const exigir = (s: Sesion, roles: string[], que: string) => {
  if (!roles.includes(s.rol)) throw new UserError(`Su rol no puede ${que}.`)
}
const ahora = () => new Date().toISOString()
const db = () => cliente()
/** Meses hacia atrás que se muestran. */
const MESES_VISTA = 13
const MAX_PAGINAS = 10

const mesValido = (m: unknown) => {
  const v = String(m || '')
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(v)) throw new UserError('Elija el mes.')
  return v
}
const finDeMes = (mes: string) => {
  const [a, m] = mes.split('-').map(Number) as [number, number]
  return `${mes}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, '0')}`
}
const mesesAtras = (hoy: string, n: number) => {
  const d = new Date(`${hoy.slice(0, 7)}-01T12:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() - n)
  return d.toISOString().slice(0, 7)
}
/** Fecha en Bogotá de una marca ISO en UTC. */
const fechaBogota = (iso: string) => (iso ? new Date(Date.parse(iso) - 5 * 3600_000).toISOString().slice(0, 10) : '')

async function enlaces(): Promise<Map<string, { enlace: string; por: string; updated_at: string }>> {
  const r = await db().execute(`SELECT origen, ref, enlace, por, updated_at FROM fin_wd_soportes`)
  return new Map((r.rows as any[]).map((f) => [`${f.origen}|${f.ref}`, { enlace: String(f.enlace), por: String(f.por), updated_at: String(f.updated_at) }]))
}

/** Pagos a proveedores ya pagados, como documentos que necesitan soporte. */
async function pagosPagados(desde: string): Promise<DocSoporte[]> {
  const r = await db().execute(`SELECT p.id, p.valor, p.factura, p.pagado_at, v.nombre, v.nit, c.banco
    FROM fin_prov_pagos p LEFT JOIN fin_proveedores v ON v.id = p.proveedor_id LEFT JOIN fin_cuentas c ON c.id = p.cuenta_origen_id
    WHERE p.estado = 'pagado' AND p.pagado_at <> ''`)
  return (r.rows as any[])
    .map((f) => ({ origen: 'pago_proveedor' as const, ref: String(f.id), numero: f.factura ? `Factura ${f.factura}` : `Pago ${f.id}`, tercero: String(f.nombre || `NIT ${f.nit || ''}`).trim(), fecha: fechaBogota(String(f.pagado_at)), total: Number(f.valor) || 0, banco: String(f.banco || '') }))
    .filter((p) => p.fecha >= desde)
}

export async function estadoSoportes(s: Sesion, hoy = hoyEnBogota()) {
  if (!VEN.includes(s.rol)) return null
  await asegurarEsquema()
  const desde = `${mesesAtras(hoy, MESES_VISTA - 1)}-01`
  const [ordenes, pagos, mapa, cuentas, carpetas] = await Promise.all([
    db().execute({ sql: `SELECT * FROM fin_wd_soportes WHERE origen <> 'pago_proveedor' AND fecha >= ? ORDER BY fecha DESC`, args: [desde] }),
    pagosPagados(desde),
    enlaces(),
    D.listarCuentas(),
    db().execute(`SELECT clave, enlace FROM fin_wd_carpetas WHERE clave LIKE '%/%'`),
  ])
  const items: (ItemSoporte & { por: string; actualizado: string })[] = [
    ...(ordenes.rows as any[]).map((f) => ({ origen: String(f.origen) as Origen, ref: String(f.ref), numero: String(f.numero), tercero: String(f.tercero), fecha: String(f.fecha), total: Number(f.total), banco: String(f.banco), enlace: String(f.enlace), por: String(f.por), actualizado: String(f.updated_at) })),
    ...pagos.map((p) => {
      const e = mapa.get(`pago_proveedor|${p.ref}`)
      return { ...p, enlace: e?.enlace ?? '', por: e?.por ?? '', actualizado: e?.updated_at ?? '' }
    }),
  ].sort((a, b) => b.fecha.localeCompare(a.fecha))
  const bancos = [...new Set(cuentas.filter((c: any) => c.activa !== false && c.banco).map((c: any) => String(c.banco)))].sort()
  return {
    items,
    bancos,
    carpetas: Object.fromEntries((carpetas.rows as any[]).map((f) => [String(f.clave), String(f.enlace)])),
    puede: { preparar: PREPARAN.includes(s.rol) },
    conexion: { books: booksConfigured(), workdrive: workdriveConfigurado() },
    origenes: ORIGEN_TXT,
    mesActual: hoy.slice(0, 7),
  }
}

async function todasBooks(path: string, clave: string): Promise<any[]> {
  const out: any[] = []
  for (let page = 1; page <= MAX_PAGINAS; page++) {
    const r = await booksFetch(`${path}&per_page=200&page=${page}`)
    if (r.status !== 200 || r.body?.code !== 0) throw new UserError(`Zoho Books respondió ${r.status}: ${r.body?.message || 'sin detalle'}`)
    out.push(...(r.body?.[clave] ?? []))
    if (!r.body?.page_context?.has_more_page) return out
  }
  throw new UserError('Books devolvió demasiadas órdenes para un mes. Avísele a soporte técnico.')
}

type Accion = (s: Sesion, b: any) => Promise<unknown>

export const ACCIONES_SOPORTES: Record<string, Accion> = {
  async wd_traer_ordenes(s, b) {
    exigir(s, PREPARAN, 'traer las órdenes de Books')
    if (!booksConfigured()) throw new UserError('Zoho Books no está conectado: faltan las credenciales de Zoho o ZOHO_BOOKS_ORG_ID.')
    const mes = mesValido(b.mes)
    if (mes > hoyEnBogota().slice(0, 7)) throw new UserError('Ese mes todavía no empieza.')
    const desde = `${mes}-01`
    const hasta = finDeMes(mes)
    let docs: DocSoporte[]
    try {
      const oc = await todasBooks(`purchaseorders?date_start=${desde}&date_end=${hasta}`, 'purchaseorders')
      const ov = await todasBooks(`salesorders?date_start=${desde}&date_end=${hasta}`, 'salesorders')
      docs = [...oc.map(ordenCompraDeBooks), ...ov.map(ordenVentaDeBooks)].filter((d): d is DocSoporte => !!d && !!d.ref && d.fecha.slice(0, 7) === mes)
    } catch (e: any) {
      if (e instanceof UserError) throw e
      console.error('[finanzas/soportes] books', e?.message || e)
      throw new UserError('No se pudo leer Books. Intente de nuevo en un momento.')
    }
    await asegurarEsquema()
    const ts = ahora()
    for (const d of docs) {
      await db().execute({
        sql: `INSERT INTO fin_wd_soportes (origen, ref, numero, tercero, fecha, total, banco, enlace, por, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, '', '', '', ?, ?)
          ON CONFLICT(origen, ref) DO UPDATE SET numero = excluded.numero, tercero = excluded.tercero, fecha = excluded.fecha, total = excluded.total`,
        args: [d.origen, d.ref, d.numero, d.tercero, d.fecha, Math.round(d.total), ts, ts],
      })
    }
    // Las órdenes del mes que ya no están en Books (anuladas o borradas) y no tienen soporte se quitan.
    const vivas = new Set(docs.map((d) => `${d.origen}|${d.ref}`))
    const r = await db().execute({ sql: `SELECT origen, ref FROM fin_wd_soportes WHERE origen <> 'pago_proveedor' AND fecha BETWEEN ? AND ? AND enlace = ''`, args: [desde, hasta] })
    let quitadas = 0
    for (const f of r.rows as any[]) {
      if (vivas.has(`${f.origen}|${f.ref}`)) continue
      await db().execute({ sql: `DELETE FROM fin_wd_soportes WHERE origen = ? AND ref = ?`, args: [f.origen, f.ref] })
      quitadas++
    }
    await D.anotarEvento({ accion: 'soportes_ordenes', detalle: `Órdenes de Books de ${mes}: ${docs.length}${quitadas ? `, ${quitadas} quitadas porque ya no están en Books` : ''}.`, usuario: s.usuario, rol: s.rol })
    return { ordenes: docs.length, quitadas }
  },

  async wd_enlace(s, b) {
    exigir(s, PREPARAN, 'poner el soporte')
    const origen = String(b.origen || '') as Origen
    if (!(origen in ORIGEN_TXT)) throw new UserError('El documento no es válido.')
    const ref = String(b.ref || '')
    const texto = String(b.enlace || '').trim()
    let enlace = ''
    if (texto) {
      const v = validarEnlace(texto)
      if (v.ok === false) throw new UserError(v.motivo)
      enlace = v.enlace
    }
    await asegurarEsquema()
    const ts = ahora()
    let doc: { numero: string; tercero: string; fecha: string; total: number; banco: string } | null = null
    if (origen === 'pago_proveedor') {
      const p = (await pagosPagados('0000-00-00')).find((x) => x.ref === ref)
      if (!p) throw new UserError('El pago no existe o todavía no está pagado.')
      doc = p
    } else {
      const r = await db().execute({ sql: `SELECT numero, tercero, fecha, total, banco FROM fin_wd_soportes WHERE origen = ? AND ref = ?`, args: [origen, ref] })
      const f = r.rows[0] as any
      if (!f) throw new UserError('La orden no está en la lista. Traiga de nuevo las órdenes del mes.')
      doc = { numero: String(f.numero), tercero: String(f.tercero), fecha: String(f.fecha), total: Number(f.total), banco: String(f.banco) }
    }
    await db().execute({
      sql: `INSERT INTO fin_wd_soportes (origen, ref, numero, tercero, fecha, total, banco, enlace, por, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(origen, ref) DO UPDATE SET enlace = excluded.enlace, por = excluded.por, updated_at = excluded.updated_at`,
      args: [origen, ref, doc.numero, doc.tercero, doc.fecha, Math.round(doc.total), doc.banco, enlace, s.usuario, ts, ts],
    })
    await D.anotarEvento({ accion: 'soporte_enlace', detalle: `${ORIGEN_TXT[origen]} ${doc.numero} (${doc.tercero}): ${enlace ? 'soporte enlazado' : 'soporte quitado'}.`, usuario: s.usuario, rol: s.rol })
    return { enlace }
  },

  async wd_carpeta(s, b) {
    exigir(s, PREPARAN, 'abrir la carpeta de soportes')
    const mes = mesValido(b.mes)
    const banco = String(b.banco || '').trim()
    if (!banco) throw new UserError('Elija el banco.')
    try {
      return await carpetaDelMes(mes, banco)
    } catch (e: any) {
      if (e instanceof UserError) throw e
      console.error('[finanzas/workdrive]', e?.message || e)
      if (/OAuth falló/.test(String(e?.message))) throw new UserError('Zoho no aceptó las credenciales. Revise el permiso de WorkDrive (files.READ y files.CREATE).')
      throw new UserError('No se pudo conectar con WorkDrive. Intente de nuevo en un momento.')
    }
  },
}
