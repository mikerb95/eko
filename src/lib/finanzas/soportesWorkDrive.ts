/**
 * Soportes en Zoho WorkDrive (módulo 4). Módulo PURO.
 *
 * En Ekosolv cada orden de compra o de venta de Books, y cada pago, se
 * soporta con el documento del banco guardado en WorkDrive. El panel no
 * guarda esos archivos: guarda el enlace de WorkDrive de cada uno y, antes
 * del cierre, muestra lo que todavía no tiene soporte.
 *
 * Carpetas: una por mes ("2026-11") y, adentro, una por banco
 * ("Bancolombia"). Las crea el sistema en WorkDrive si no existen (workdrive.ts).
 */

export type Origen = 'orden_compra' | 'orden_venta' | 'pago_proveedor'
export const ORIGEN_TXT: Record<Origen, string> = { orden_compra: 'Orden de compra', orden_venta: 'Orden de venta', pago_proveedor: 'Pago a proveedor' }

export interface DocSoporte {
  origen: Origen
  /** Id en Books, o id del pago en el panel. */
  ref: string
  numero: string
  tercero: string
  fecha: string
  total: number
  /** Banco del pago, si se sabe (solo pagos del panel). */
  banco: string
}

const s = (v: unknown) => (v == null ? '' : String(v))
/** Estados de Books que no necesitan soporte: borrador, anulada o cancelada. */
const SIN_SOPORTE = new Set(['draft', 'void', 'cancelled'])

/** Orden de compra de `GET /purchaseorders`. `null` si no cuenta. */
export function ordenCompraDeBooks(x: any): DocSoporte | null {
  if (SIN_SOPORTE.has(s(x?.status))) return null
  return { origen: 'orden_compra', ref: s(x?.purchaseorder_id), numero: s(x?.purchaseorder_number), tercero: s(x?.vendor_name).trim(), fecha: s(x?.date).slice(0, 10), total: Number(x?.total) || 0, banco: '' }
}

/** Orden de venta de `GET /salesorders`. `null` si no cuenta. */
export function ordenVentaDeBooks(x: any): DocSoporte | null {
  if (SIN_SOPORTE.has(s(x?.status))) return null
  return { origen: 'orden_venta', ref: s(x?.salesorder_id), numero: s(x?.salesorder_number), tercero: s(x?.customer_name).trim(), fecha: s(x?.date).slice(0, 10), total: Number(x?.total) || 0, banco: '' }
}

/**
 * ¿Es un enlace de Zoho WorkDrive? Se aceptan los de la app
 * (workdrive.zoho.com/...), los permalinks y los enlaces externos de Zoho
 * (zohoexternal.com, zohopublic.com). Devuelve el enlace limpio o un error.
 */
export function validarEnlace(texto: string): { ok: true; enlace: string } | { ok: false; motivo: string } {
  const t = s(texto).trim()
  if (!t) return { ok: false, motivo: 'Pegue el enlace de WorkDrive del soporte.' }
  let u: URL
  try {
    u = new URL(t)
  } catch {
    return { ok: false, motivo: 'Eso no es un enlace. Cópielo desde WorkDrive con «Copiar enlace».' }
  }
  if (u.protocol !== 'https:') return { ok: false, motivo: 'El enlace debe empezar por https://.' }
  const h = u.hostname.toLowerCase()
  const zoho = /(^|\.)(zoho\.(com|eu|in|com\.au|jp|com\.cn|sa|ca)|zohoexternal\.com|zohopublic\.com)$/.test(h)
  if (!zoho) return { ok: false, motivo: 'El enlace no es de Zoho WorkDrive.' }
  if (t.length > 600) return { ok: false, motivo: 'El enlace es demasiado largo.' }
  return { ok: true, enlace: u.toString() }
}

/** Nombre de la carpeta del mes y de la del banco. */
export function nombresCarpeta(mes: string, banco: string): { mes: string; banco: string } {
  if (!/^\d{4}-\d{2}$/.test(mes)) throw new Error('mes inválido')
  const b = s(banco).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)
  return { mes, banco: b || 'Sin banco' }
}

export interface ItemSoporte extends DocSoporte {
  enlace: string
}

export interface Cierre {
  mes: string
  total: number
  conSoporte: number
  sinSoporte: number
  /** Valor sumado de lo que falta soportar. */
  valorSin: number
  porOrigen: Record<Origen, { total: number; sin: number }>
}

/** Cuánto falta soportar en un mes (`AAAA-MM`). */
export function resumenCierre(items: readonly ItemSoporte[], mes: string): Cierre {
  const del = items.filter((i) => i.fecha.slice(0, 7) === mes)
  const porOrigen = { orden_compra: { total: 0, sin: 0 }, orden_venta: { total: 0, sin: 0 }, pago_proveedor: { total: 0, sin: 0 } } as Cierre['porOrigen']
  for (const i of del) {
    porOrigen[i.origen].total++
    if (!i.enlace) porOrigen[i.origen].sin++
  }
  const sin = del.filter((i) => !i.enlace)
  return { mes, total: del.length, conSoporte: del.length - sin.length, sinSoporte: sin.length, valorSin: Math.round(sin.reduce((a, i) => a + i.total, 0)), porOrigen }
}
