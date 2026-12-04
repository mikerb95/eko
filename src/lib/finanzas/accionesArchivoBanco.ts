/**
 * Archivo de pagos masivos para el banco (módulo 2): estado para la pantalla,
 * generar el Excel, volver a descargarlo y anularlo. Reglas en archivoPagos.ts.
 *
 * Permisos: Finanzas y el admin técnico arman, descargan y anulan. Gerencia ve
 * los archivos generados (ya aprobó cada pago antes).
 *
 * El número completo de la cuenta de origen NO se guarda: el panel solo tiene
 * sus últimos 4 dígitos. Finanzas lo escribe al generar y al volver a
 * descargar, y debe terminar en esos 4 dígitos.
 *
 * El archivo no cambia el estado de los pagos: después de pagar en el banco,
 * Finanzas sigue registrando cada pago con su lista de verificación y su
 * comprobante, como antes. Mientras un pago esté en un archivo vigente no
 * entra en otro; anular el archivo lo libera.
 */
import { UserError } from '../apiError.ts'
import { hoyEnBogota } from '../agente/diasHabiles.ts'
import { asegurarEsquema, cliente } from '../db.ts'
import { bloqueos, codigoBanco, filaDe, filasExcel, problemasEncabezado, secuencia, totalDe, type FilaPAB, type PagoParaArchivo } from './archivoPagos.ts'
import * as D from './datos.ts'
import * as P from './datosProveedores.ts'
import { xlsxDeFilas } from './xlsxSimple.ts'
import type { Sesion } from './acciones.ts'

const VEN = ['finanzas', 'gerencia', 'admin']
const PREPARAN = ['finanzas', 'admin']
const BANCOLOMBIA = 1007
const exigir = (s: Sesion, roles: string[], que: string) => {
  if (!roles.includes(s.rol)) throw new UserError(`Su rol no puede ${que}.`)
}
const ahora = () => new Date().toISOString()
const db = () => cliente()

export interface Lote {
  id: number
  cuenta_origen_id: number
  banco: string
  fecha_aplicacion: string
  secuencia: string
  descripcion: string
  filas: FilaPAB[]
  cantidad: number
  total: number
  estado: 'generado' | 'anulado'
  motivo_anulacion: string
  por: string
  anulado_por: string
  created_at: string
}

const filaLote = (f: any): Lote => {
  let filas: FilaPAB[] = []
  try {
    filas = JSON.parse(String(f.filas))
  } catch {
    /* vacío */
  }
  return { id: Number(f.id), cuenta_origen_id: Number(f.cuenta_origen_id), banco: String(f.banco), fecha_aplicacion: String(f.fecha_aplicacion), secuencia: String(f.secuencia), descripcion: String(f.descripcion), filas, cantidad: Number(f.cantidad), total: Number(f.total), estado: String(f.estado) as Lote['estado'], motivo_anulacion: String(f.motivo_anulacion), por: String(f.por), anulado_por: String(f.anulado_por), created_at: String(f.created_at) }
}

async function listarLotes(): Promise<Lote[]> {
  const r = await db().execute(`SELECT * FROM fin_lotes_banco ORDER BY id DESC LIMIT 60`)
  return (r.rows as any[]).map(filaLote)
}

/** Pagos aprobados con su cuenta destino y el archivo vigente en que estén. */
async function pagosAprobados(): Promise<(PagoParaArchivo & { cuenta_origen_id: number | null })[]> {
  const [pagos, cuentas, proveedores, enLote] = await Promise.all([
    P.listarPagosProveedor(),
    P.listarCuentasProveedor(),
    P.listarProveedores(),
    db().execute(`SELECT pago_id, lote_id FROM fin_lote_pagos WHERE vigente = 1`),
  ])
  const lote = new Map((enLote.rows as any[]).map((f) => [Number(f.pago_id), Number(f.lote_id)]))
  return pagos
    .filter((p) => p.estado === 'aprobado')
    .map((p) => {
      const c = cuentas.find((x) => x.id === p.cuenta_destino_id)
      return {
        id: p.id,
        proveedor: proveedores.find((x) => x.id === p.proveedor_id)?.nombre || '',
        factura: p.factura,
        valor: p.valor,
        cuenta: c ? { banco: c.banco, tipo: c.tipo, numero: c.numero, titular: c.titular, titular_doc: c.titular_doc, estado: c.estado } : null,
        enLote: lote.get(p.id) ?? null,
        cuenta_origen_id: p.cuenta_origen_id,
      }
    })
}

export async function estadoArchivoBanco(s: Sesion) {
  if (!VEN.includes(s.rol)) return null
  await asegurarEsquema()
  const [cuentas, pagos, lotes] = await Promise.all([D.listarCuentas(), pagosAprobados(), listarLotes()])
  return {
    cuentas: cuentas.filter((c) => c.activa).map((c) => ({ id: c.id, alias: c.alias, banco: c.banco, tipo: c.tipo, ultimos: c.ultimos, formato: codigoBanco(c.banco) === BANCOLOMBIA })),
    pagos: pagos.map((p) => ({ id: p.id, proveedor: p.proveedor, factura: p.factura, valor: p.valor, cuenta_origen_id: p.cuenta_origen_id, banco: p.cuenta?.banco ?? '', ultimos: p.cuenta ? p.cuenta.numero.slice(-4) : '', bloqueos: bloqueos(p) })),
    lotes: lotes.map(({ filas, ...l }) => ({ ...l, pagos: filas.map((f) => f.pagoId) })),
    puede: { armar: PREPARAN.includes(s.rol) },
  }
}

function encabezadoDe(cuenta: { tipo: string; ultimos: string }, nit: string, b: { cuenta_completa?: unknown }, fecha: string, hoy: string) {
  const cuentaDebitar = String(b.cuenta_completa || '').replace(/\D/g, '')
  const problemas = problemasEncabezado({ nit, cuentaDebitar, ultimos: cuenta.ultimos, tipo: cuenta.tipo, fecha, hoy })
  if (problemas.length) throw new UserError(problemas.join(' '))
  return { cuentaDebitar, tipoCuentaDebitar: (cuenta.tipo === 'ahorros' ? 'S' : 'D') as 'S' | 'D' }
}

const nombreArchivo = (l: { id: number; fecha_aplicacion: string; secuencia: string }) => `PAB_proveedores_${l.fecha_aplicacion.replace(/-/g, '')}_${l.secuencia}_archivo${l.id}.xlsx`

export interface Descarga {
  nombre: string
  datos: Uint8Array
  lote: number
}

/** Arma el archivo con los pagos elegidos y lo deja registrado. */
export async function generarLote(s: Sesion, b: any): Promise<Descarga> {
  exigir(s, PREPARAN, 'armar el archivo para el banco')
  await asegurarEsquema()
  const hoy = hoyEnBogota()
  const cuenta = (await D.listarCuentas()).find((c) => c.id === Number(b.cuenta_origen_id) && c.activa)
  if (!cuenta) throw new UserError('Elija la cuenta de origen.')
  if (codigoBanco(cuenta.banco) !== BANCOLOMBIA) throw new UserError(`El formato de ${cuenta.banco} no está disponible: pida la estructura del archivo a su ejecutivo del banco.`)
  const fecha = String(b.fecha || '')
  const config = await D.leerConfig()
  const enc = encabezadoDe(cuenta, String(config.nit || ''), b, fecha, hoy)
  const ids = [...new Set((Array.isArray(b.pagos) ? b.pagos : []).map(Number).filter((n: number) => Number.isInteger(n) && n > 0))] as number[]
  if (!ids.length) throw new UserError('Elija al menos un pago.')
  const aprobados = await pagosAprobados()
  const elegidos = ids.map((id) => aprobados.find((p) => p.id === id))
  if (elegidos.some((p) => !p)) throw new UserError('Uno de los pagos ya no está aprobado. Vuelva a abrir la lista.')
  for (const p of elegidos) {
    if (p!.cuenta_origen_id !== cuenta.id) throw new UserError(`El pago ${p!.id} se aprobó para salir de otra cuenta.`)
    const bl = bloqueos(p!)
    if (bl.length) throw new UserError(`El pago ${p!.id} (${p!.proveedor}): ${bl.join(' ')}`)
  }
  const filas = elegidos.map((p) => filaDe(p!, fecha))
  const previos = await db().execute({ sql: `SELECT COUNT(*) AS n FROM fin_lotes_banco WHERE cuenta_origen_id = ? AND substr(created_at, 1, 10) = ?`, args: [cuenta.id, new Date().toISOString().slice(0, 10)] })
  const sec = secuencia(Number((previos.rows[0] as any)?.n) || 0)
  const descripcion = String(b.descripcion || '').trim().slice(0, 10) || `PROV ${fecha.slice(5, 7)}${fecha.slice(2, 4)}`
  const total = totalDe(filas)
  const ts = ahora()

  // El lote y sus pagos en una sola transacción: el índice único impide que un pago quede en dos archivos vigentes.
  const tx = await db().transaction('write')
  let id: number
  try {
    const r = await tx.execute({
      sql: `INSERT INTO fin_lotes_banco (cuenta_origen_id, banco, fecha_aplicacion, secuencia, descripcion, filas, cantidad, total, estado, por, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'generado', ?, ?, ?)`,
      args: [cuenta.id, cuenta.banco, fecha, sec, descripcion, JSON.stringify(filas), filas.length, total, s.usuario, ts, ts],
    })
    id = Number(r.lastInsertRowid)
    for (const f of filas) await tx.execute({ sql: `INSERT INTO fin_lote_pagos (lote_id, pago_id, vigente) VALUES (?, ?, 1)`, args: [id, f.pagoId] })
    await tx.commit()
  } catch (e: any) {
    await tx.rollback().catch(() => {})
    if (/UNIQUE/i.test(String(e?.message))) throw new UserError('Otro archivo vigente ya tiene uno de estos pagos. Vuelva a abrir la lista.')
    throw e
  } finally {
    tx.close()
  }
  await D.anotarEvento({ accion: 'archivo_banco', detalle: `Archivo #${id} para ${cuenta.banco} …${cuenta.ultimos}: ${filas.length} pagos por ${Math.round(total).toLocaleString('es-CO')} con fecha ${fecha}.`, usuario: s.usuario, rol: s.rol })
  const datos = xlsxDeFilas(filasExcel({ nit: String(config.nit), secuencia: sec, cuentaDebitar: enc.cuentaDebitar, tipoCuentaDebitar: enc.tipoCuentaDebitar, descripcion }, filas), 'PAB')
  return { nombre: nombreArchivo({ id, fecha_aplicacion: fecha, secuencia: sec }), datos, lote: id }
}

/** El mismo archivo otra vez (pide de nuevo la cuenta completa). */
export async function descargarLote(s: Sesion, b: any): Promise<Descarga> {
  exigir(s, PREPARAN, 'descargar el archivo para el banco')
  await asegurarEsquema()
  const r = await db().execute({ sql: `SELECT * FROM fin_lotes_banco WHERE id = ?`, args: [Number(b.lote_id) || 0] })
  if (!r.rows[0]) throw new UserError('El archivo no existe.')
  const l = filaLote(r.rows[0])
  if (l.estado !== 'generado') throw new UserError('Ese archivo está anulado: no se puede descargar.')
  const cuenta = (await D.listarCuentas()).find((c) => c.id === l.cuenta_origen_id)
  if (!cuenta) throw new UserError('La cuenta de origen del archivo ya no existe.')
  // Si desde que se armó un pago dejó de estar aprobado o su cuenta destino cambió, el
  // archivo viejo pagaría mal: no se entrega.
  const aprobados = await pagosAprobados()
  for (const f of l.filas) {
    const p = aprobados.find((x) => x.id === f.pagoId)
    if (!p) throw new UserError(`El pago ${f.pagoId} ya no está aprobado (se pagó, se devolvió o se anuló). Anule este archivo y arme otro.`)
    if (!p.cuenta || p.cuenta.estado !== 'verificada' || p.cuenta.numero !== f.cuenta) throw new UserError(`La cuenta destino del pago ${f.pagoId} cambió desde que se armó el archivo. Anule este archivo y arme otro.`)
  }
  const config = await D.leerConfig()
  // La fecha ya quedó fijada: aquí solo se revisa la cuenta.
  const enc = encabezadoDe(cuenta, String(config.nit || ''), b, l.fecha_aplicacion, l.fecha_aplicacion)
  await D.anotarEvento({ accion: 'archivo_banco_descarga', detalle: `Archivo #${l.id} descargado otra vez.`, usuario: s.usuario, rol: s.rol })
  const datos = xlsxDeFilas(filasExcel({ nit: String(config.nit), secuencia: l.secuencia, cuentaDebitar: enc.cuentaDebitar, tipoCuentaDebitar: enc.tipoCuentaDebitar, descripcion: l.descripcion }, l.filas), 'PAB')
  return { nombre: nombreArchivo(l), datos, lote: l.id }
}

type Accion = (s: Sesion, b: any) => Promise<unknown>

export const ACCIONES_ARCHIVO: Record<string, Accion> = {
  async ab_anular(s, b) {
    exigir(s, PREPARAN, 'anular el archivo para el banco')
    const motivo = String(b.motivo || '').trim()
    if (motivo.length < 5) throw new UserError('Escriba por qué se anula el archivo.')
    await asegurarEsquema()
    const id = Number(b.lote_id) || 0
    const r = await db().execute({ sql: `UPDATE fin_lotes_banco SET estado = 'anulado', motivo_anulacion = ?, anulado_por = ?, updated_at = ? WHERE id = ? AND estado = 'generado'`, args: [motivo.slice(0, 300), s.usuario, ahora(), id] })
    if (!r.rowsAffected) throw new UserError('El archivo no existe o ya estaba anulado.')
    await db().execute({ sql: `UPDATE fin_lote_pagos SET vigente = 0 WHERE lote_id = ?`, args: [id] })
    await D.anotarEvento({ accion: 'archivo_banco_anulado', detalle: `Archivo #${id} anulado: ${motivo}`, usuario: s.usuario, rol: s.rol })
    return { anulado: id }
  },
}
