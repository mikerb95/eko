/**
 * Datos de la alerta de falta de caja: configuración (colchón y plazo de
 * pago), el último hueco avisado y las cuentas de cobro y órdenes de compra
 * del portal que todavía no se han pagado. Solo lectura de las tablas del
 * portal (fin_cuentas_cobro, fin_ordenes_compra); las reglas están en
 * alertaCaja.ts.
 */
import { asegurarEsquema, cliente } from '../db.ts'
import { CONFIG_ALERTA, SIN_AVISOS, type ConfigAlerta, type EstadoAvisos } from './alertaCaja.ts'
import { guardarConfigJson, leerConfigJson } from './datosCaja.ts'

export const leerConfigAlerta = () => leerConfigJson<ConfigAlerta>('alertaCaja', CONFIG_ALERTA)
export const guardarConfigAlerta = (c: ConfigAlerta) => guardarConfigJson('alertaCaja', c)
export const leerEstadoAvisos = () => leerConfigJson<EstadoAvisos>('alertaCajaAvisos', SIN_AVISOS)
export const guardarEstadoAvisos = (e: EstadoAvisos) => guardarConfigJson('alertaCajaAvisos', e)

/** Estados de una cuenta de cobro que todavía es plata por pagar. */
export const CC_POR_PAGAR = ['recibida', 'por_aprobar', 'aprobada', 'devuelta'] as const

export interface CuentaPendiente {
  id: number
  estado: string
  nombre: string
  documento: string
  numero: string
  fecha: string
  valor: number
  orden_id: number | null
  orden_numero: string
  created_at: string
}

export interface OrdenAbierta {
  id: number
  numero: string
  proveedor: string
  fecha: string
  fecha_pago: string
  valor: number
  /** Lo ya cobrado contra la orden: cuentas asociadas que no están rechazadas. */
  consumido: number
}

/**
 * Cuentas de cobro sin pagar y órdenes de compra abiertas del portal. Si las
 * tablas del portal todavía no existen en esta base, devuelve listas vacías.
 */
export async function pendientesPortal(): Promise<{ cuentas: CuentaPendiente[]; ordenes: OrdenAbierta[] }> {
  await asegurarEsquema()
  const db = cliente()
  try {
    const [cs, os, consumo] = await Promise.all([
      db.execute({ sql: `SELECT id, estado, nombre, documento, numero, fecha, valor, orden_id, orden_numero, created_at FROM fin_cuentas_cobro WHERE estado IN (${CC_POR_PAGAR.map(() => '?').join(',')})`, args: [...CC_POR_PAGAR] }),
      db.execute(`SELECT id, numero, proveedor, fecha, fecha_pago, valor FROM fin_ordenes_compra WHERE estado = 'abierta'`),
      db.execute(`SELECT orden_id, SUM(valor) AS total FROM fin_cuentas_cobro WHERE orden_id IS NOT NULL AND estado <> 'rechazada' GROUP BY orden_id`),
    ])
    const usado = new Map((consumo.rows as any[]).map((f) => [Number(f.orden_id), Number(f.total) || 0]))
    return {
      cuentas: (cs.rows as any[]).map((f) => ({
        id: Number(f.id),
        estado: String(f.estado),
        nombre: String(f.nombre),
        documento: String(f.documento),
        numero: String(f.numero),
        fecha: String(f.fecha),
        valor: Number(f.valor) || 0,
        orden_id: f.orden_id == null ? null : Number(f.orden_id),
        orden_numero: String(f.orden_numero),
        created_at: String(f.created_at),
      })),
      ordenes: (os.rows as any[]).map((f) => ({
        id: Number(f.id),
        numero: String(f.numero),
        proveedor: String(f.proveedor),
        fecha: String(f.fecha),
        fecha_pago: String(f.fecha_pago ?? ''),
        valor: Number(f.valor) || 0,
        consumido: usado.get(Number(f.id)) ?? 0,
      })),
    }
  } catch (e: any) {
    if (/no such (table|column)/i.test(String(e?.message))) return { cuentas: [], ordenes: [] }
    throw e
  }
}

/** Usuarios activos con rol de Finanzas o Gerencia, para la campana del panel. */
export async function usuariosAvisar(): Promise<string[]> {
  const r = await cliente().execute(`SELECT username FROM users WHERE active = 1 AND role IN ('finanzas', 'gerencia')`)
  return (r.rows as any[]).map((f) => String(f.username))
}

/** Notificación en la campana del panel (misma tabla del portal de cuentas de cobro). */
export async function notificarCampana(usuarios: readonly string[], titulo: string, detalle: string, enlace: string): Promise<void> {
  if (!usuarios.length) return
  const ts = new Date().toISOString()
  await cliente().batch(
    usuarios.map((u) => ({ sql: `INSERT INTO fin_notificaciones (usuario, titulo, detalle, enlace, leida, created_at) VALUES (?, ?, ?, ?, 0, ?)`, args: [u, titulo.slice(0, 200), detalle.slice(0, 500), enlace, ts] })),
    'write',
  )
}
