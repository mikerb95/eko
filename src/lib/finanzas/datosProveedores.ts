/**
 * Base de los pagos a proveedores (fin_proveedores, fin_prov_cuentas,
 * fin_prov_pagos). Las reglas viven en pagosProveedor.ts; aquí solo se
 * guarda y se consulta. Las cuentas nunca se borran: quedan reemplazadas,
 * rechazadas o desactivadas, con quién y cuándo.
 */
import { asegurarEsquema, cliente } from '../db.ts'
import { UserError } from '../apiError.ts'
import { normNit, type Confirmacion, type CuentaProveedor, type EstadoCuenta, type EstadoPago, type PagoExistenteProv, type Proveedor, type SiigoPago } from './pagosProveedor.ts'

const ahora = () => new Date().toISOString()
const db = () => cliente()
const json = <T>(s: unknown, d: T): T => {
  try {
    return s ? (JSON.parse(String(s)) as T) : d
  } catch {
    return d
  }
}

// ------------------------------------------------------------------ proveedores

export interface ProveedorFila extends Proveedor {
  correo: string
  creado_por: string
  created_at: string
}

const filaProveedor = (f: any): ProveedorFila => ({
  id: Number(f.id),
  nit: String(f.nit),
  nombre: String(f.nombre),
  telefono: String(f.telefono),
  correo: String(f.correo),
  activo: !!Number(f.activo),
  creado_por: String(f.creado_por),
  created_at: String(f.created_at),
})

export async function listarProveedores(): Promise<ProveedorFila[]> {
  await asegurarEsquema()
  const r = await db().execute(`SELECT * FROM fin_proveedores ORDER BY activo DESC, nombre`)
  return (r.rows as any[]).map(filaProveedor)
}

export async function leerProveedor(id: number): Promise<ProveedorFila | null> {
  const r = await db().execute({ sql: `SELECT * FROM fin_proveedores WHERE id = ?`, args: [id] })
  return r.rows[0] ? filaProveedor(r.rows[0]) : null
}

const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export async function crearProveedor(p: { nit: unknown; nombre: unknown; telefono: unknown; correo?: unknown; por: string }): Promise<number> {
  await asegurarEsquema()
  const nit = normNit(p.nit)
  const nombre = String(p.nombre ?? '').trim().slice(0, 160)
  const telefono = String(p.telefono ?? '').replace(/[^\d+]/g, '').slice(0, 20)
  const correo = String(p.correo ?? '').trim().toLowerCase()
  if (nit.length < 5 || nit.length > 12) throw new UserError('El NIT o la cédula debe tener entre 5 y 12 dígitos, sin dígito de verificación.')
  if (nombre.length < 3) throw new UserError('Escriba el nombre o la razón social del proveedor.')
  if (telefono.replace(/\D/g, '').length < 7) throw new UserError('Escriba un teléfono del proveedor para confirmar cambios de cuenta (el que ya conocen, no uno que llegue por correo).')
  if (correo && !CORREO.test(correo)) throw new UserError('El correo no es válido.')
  const ya = await db().execute({ sql: `SELECT id FROM fin_proveedores WHERE nit = ?`, args: [nit] })
  if (ya.rows[0]) throw new UserError('Ya hay un proveedor con ese NIT.')
  const ts = ahora()
  const r = await db().execute({
    sql: `INSERT INTO fin_proveedores (nit, nombre, telefono, correo, activo, creado_por, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)`,
    args: [nit, nombre, telefono, correo, p.por, ts, ts],
  })
  return Number(r.lastInsertRowid)
}

/** Cambia nombre, correo, teléfono o si está activo. Quién puede qué lo decide accionesProveedores.ts. */
export async function editarProveedor(id: number, c: { nombre?: unknown; correo?: unknown; telefono?: unknown; activo?: boolean }): Promise<void> {
  const sets: string[] = []
  const args: any[] = []
  if (c.nombre !== undefined) {
    const nombre = String(c.nombre).trim().slice(0, 160)
    if (nombre.length < 3) throw new UserError('Escriba el nombre o la razón social del proveedor.')
    sets.push('nombre = ?')
    args.push(nombre)
  }
  if (c.correo !== undefined) {
    const correo = String(c.correo).trim().toLowerCase()
    if (correo && !CORREO.test(correo)) throw new UserError('El correo no es válido.')
    sets.push('correo = ?')
    args.push(correo)
  }
  if (c.telefono !== undefined) {
    const telefono = String(c.telefono).replace(/[^\d+]/g, '').slice(0, 20)
    if (telefono.replace(/\D/g, '').length < 7) throw new UserError('El teléfono no es válido.')
    sets.push('telefono = ?')
    args.push(telefono)
  }
  if (c.activo !== undefined) {
    sets.push('activo = ?')
    args.push(c.activo ? 1 : 0)
  }
  if (!sets.length) return
  sets.push('updated_at = ?')
  args.push(ahora(), id)
  await db().execute({ sql: `UPDATE fin_proveedores SET ${sets.join(', ')} WHERE id = ?`, args })
}

// ------------------------------------------------------------------ cuentas

export interface CuentaFila extends CuentaProveedor {
  certificado_ruta: string
  certificado_nombre: string
  certificado_mime: string
  verificada_at: string
  motivo_rechazo: string
  created_at: string
}

const filaCuenta = (f: any): CuentaFila => ({
  id: Number(f.id),
  proveedor_id: Number(f.proveedor_id),
  banco: String(f.banco),
  tipo: String(f.tipo),
  numero: String(f.numero),
  titular: String(f.titular),
  titular_doc: String(f.titular_doc),
  tercero_motivo: String(f.tercero_motivo),
  tiene_certificado: !!String(f.certificado_ruta),
  certificado_ruta: String(f.certificado_ruta),
  certificado_nombre: String(f.certificado_nombre),
  certificado_mime: String(f.certificado_mime),
  estado: String(f.estado) as EstadoCuenta,
  es_cambio: !!Number(f.es_cambio),
  confirmacion: json<Confirmacion | null>(f.confirmacion, null),
  cargada_por: String(f.cargada_por),
  verificada_por: String(f.verificada_por),
  verificada_at: String(f.verificada_at),
  motivo_rechazo: String(f.motivo_rechazo),
  created_at: String(f.created_at),
})

export async function listarCuentasProveedor(): Promise<CuentaFila[]> {
  await asegurarEsquema()
  const r = await db().execute(`SELECT * FROM fin_prov_cuentas ORDER BY id DESC`)
  return (r.rows as any[]).map(filaCuenta)
}

export async function leerCuentaProveedor(id: number): Promise<CuentaFila | null> {
  const r = await db().execute({ sql: `SELECT * FROM fin_prov_cuentas WHERE id = ?`, args: [id] })
  return r.rows[0] ? filaCuenta(r.rows[0]) : null
}

export async function crearCuentaProveedor(c: {
  proveedor_id: number
  banco: string
  tipo: string
  numero: string
  titular: string
  titular_doc: string
  tercero_motivo: string
  es_cambio: boolean
  confirmacion: Confirmacion | null
  certificado: { ruta: string; nombre: string; mime: string }
  por: string
}): Promise<number> {
  const ts = ahora()
  const r = await db().execute({
    sql: `INSERT INTO fin_prov_cuentas (proveedor_id, banco, tipo, numero, titular, titular_doc, tercero_motivo, certificado_ruta, certificado_nombre, certificado_mime, estado, es_cambio, confirmacion, cargada_por, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'por_verificar', ?, ?, ?, ?, ?)`,
    args: [c.proveedor_id, c.banco, c.tipo, c.numero, c.titular, c.titular_doc, c.tercero_motivo, c.certificado.ruta, c.certificado.nombre, c.certificado.mime, c.es_cambio ? 1 : 0, c.confirmacion ? JSON.stringify(c.confirmacion) : '', c.por, ts, ts],
  })
  return Number(r.lastInsertRowid)
}

/**
 * Verifica la cuenta: la que estaba verificada del mismo proveedor queda
 * reemplazada, en una sola transacción (nunca hay dos verificadas).
 */
export async function verificarCuenta(id: number, proveedorId: number, por: string): Promise<void> {
  const ts = ahora()
  await db().batch(
    [
      { sql: `UPDATE fin_prov_cuentas SET estado = 'reemplazada', updated_at = ? WHERE proveedor_id = ? AND estado = 'verificada' AND id != ?`, args: [ts, proveedorId, id] },
      { sql: `UPDATE fin_prov_cuentas SET estado = 'verificada', verificada_por = ?, verificada_at = ?, updated_at = ? WHERE id = ? AND estado = 'por_verificar'`, args: [por, ts, ts, id] },
    ],
    'write',
  )
}

export async function cambiarEstadoCuenta(id: number, estado: EstadoCuenta, extra: { motivo_rechazo?: string; por?: string } = {}): Promise<void> {
  await db().execute({
    sql: `UPDATE fin_prov_cuentas SET estado = ?, motivo_rechazo = CASE WHEN ? != '' THEN ? ELSE motivo_rechazo END, verificada_por = CASE WHEN ? != '' THEN ? ELSE verificada_por END, updated_at = ? WHERE id = ?`,
    args: [estado, extra.motivo_rechazo ?? '', extra.motivo_rechazo ?? '', extra.por ?? '', extra.por ?? '', ahora(), id],
  })
}

// ------------------------------------------------------------------ pagos

export interface PagoProvFila {
  id: number
  proveedor_id: number
  cuenta_destino_id: number | null
  cuenta_origen_id: number | null
  valor: number
  factura: string
  concepto: string
  estado: EstadoPago
  preparado_por: string
  preparado_at: string
  aprobado_por: string
  aprobado_at: string
  motivo_rechazo: string
  chequeos: unknown[]
  siigo: SiigoPago | null
  factura_ruta: string
  factura_nombre: string
  factura_mime: string
  comprobante_ruta: string
  comprobante_nombre: string
  comprobante_mime: string
  verificacion: string[]
  pagado_at: string
  /** Aviso al proveedor (avisoPago.ts): '' si todavía no se intentó. */
  aviso_estado: string
  aviso_correo: string
  aviso_at: string
  aviso_motivo: string
  created_at: string
}

const num = (v: unknown) => (v == null || v === '' ? null : Number(v))
const filaPago = (f: any): PagoProvFila => ({
  id: Number(f.id),
  proveedor_id: Number(f.proveedor_id),
  cuenta_destino_id: num(f.cuenta_destino_id),
  cuenta_origen_id: num(f.cuenta_origen_id),
  valor: Number(f.valor),
  factura: String(f.factura),
  concepto: String(f.concepto),
  estado: String(f.estado) as EstadoPago,
  preparado_por: String(f.preparado_por),
  preparado_at: String(f.preparado_at),
  aprobado_por: String(f.aprobado_por),
  aprobado_at: String(f.aprobado_at),
  motivo_rechazo: String(f.motivo_rechazo),
  chequeos: json(f.chequeos, []),
  siigo: json<SiigoPago | null>(f.siigo, null),
  factura_ruta: String(f.factura_ruta),
  factura_nombre: String(f.factura_nombre),
  factura_mime: String(f.factura_mime),
  comprobante_ruta: String(f.comprobante_ruta),
  comprobante_nombre: String(f.comprobante_nombre),
  comprobante_mime: String(f.comprobante_mime),
  verificacion: json(f.verificacion, []),
  pagado_at: String(f.pagado_at),
  aviso_estado: String(f.aviso_estado ?? ''),
  aviso_correo: String(f.aviso_correo ?? ''),
  aviso_at: String(f.aviso_at ?? ''),
  aviso_motivo: String(f.aviso_motivo ?? ''),
  created_at: String(f.created_at),
})

export async function listarPagosProveedor(): Promise<PagoProvFila[]> {
  await asegurarEsquema()
  const r = await db().execute(`SELECT * FROM fin_prov_pagos ORDER BY id DESC`)
  return (r.rows as any[]).map(filaPago)
}

export async function leerPagoProveedor(id: number): Promise<PagoProvFila | null> {
  const r = await db().execute({ sql: `SELECT * FROM fin_prov_pagos WHERE id = ?`, args: [id] })
  return r.rows[0] ? filaPago(r.rows[0]) : null
}

export async function pagosProveedorExistentes(): Promise<PagoExistenteProv[]> {
  const r = await db().execute(`SELECT id, proveedor_id, factura, estado FROM fin_prov_pagos`)
  return (r.rows as any[]).map((f) => ({ id: Number(f.id), proveedor_id: Number(f.proveedor_id), factura: String(f.factura), estado: String(f.estado) }))
}

export async function crearPagoProveedor(p: {
  proveedor_id: number
  cuenta_destino_id: number
  cuenta_origen_id: number
  valor: number
  factura: string
  concepto: string
  preparado_por: string
  chequeos: unknown[]
  siigo: SiigoPago | null
  archivoFactura: { ruta: string; nombre: string; mime: string } | null
}): Promise<number> {
  const ts = ahora()
  const r = await db().execute({
    sql: `INSERT INTO fin_prov_pagos (proveedor_id, cuenta_destino_id, cuenta_origen_id, valor, factura, concepto, estado, preparado_por, preparado_at, chequeos, siigo, factura_ruta, factura_nombre, factura_mime, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, 'por_aprobar', ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      p.proveedor_id,
      p.cuenta_destino_id,
      p.cuenta_origen_id,
      p.valor,
      p.factura.trim(),
      p.concepto.trim().slice(0, 300),
      p.preparado_por,
      ts,
      JSON.stringify(p.chequeos),
      p.siigo ? JSON.stringify(p.siigo) : '',
      p.archivoFactura?.ruta ?? '',
      p.archivoFactura?.nombre ?? '',
      p.archivoFactura?.mime ?? '',
      ts,
      ts,
    ],
  })
  return Number(r.lastInsertRowid)
}

export async function actualizarPagoProveedor(
  id: number,
  c: Partial<Pick<PagoProvFila, 'estado' | 'aprobado_por' | 'aprobado_at' | 'motivo_rechazo' | 'pagado_at' | 'comprobante_ruta' | 'comprobante_nombre' | 'comprobante_mime' | 'aviso_estado' | 'aviso_correo' | 'aviso_at' | 'aviso_motivo'>> & { chequeos?: unknown[]; verificacion?: string[] },
): Promise<void> {
  const sets: string[] = []
  const args: any[] = []
  for (const k of ['estado', 'aprobado_por', 'aprobado_at', 'motivo_rechazo', 'pagado_at', 'comprobante_ruta', 'comprobante_nombre', 'comprobante_mime', 'aviso_estado', 'aviso_correo', 'aviso_at', 'aviso_motivo'] as const) {
    if (c[k] !== undefined) {
      sets.push(`${k} = ?`)
      args.push(c[k])
    }
  }
  if (c.chequeos) {
    sets.push('chequeos = ?')
    args.push(JSON.stringify(c.chequeos))
  }
  if (c.verificacion) {
    sets.push('verificacion = ?')
    args.push(JSON.stringify(c.verificacion))
  }
  sets.push('updated_at = ?')
  args.push(ahora(), id)
  await db().execute({ sql: `UPDATE fin_prov_pagos SET ${sets.join(', ')} WHERE id = ?`, args })
}

// ------------------------------------------------------------------ tope

/** Tope por defecto: sobre este valor el pago exige factura y verificación en Siigo. Lo cambia Gerencia. */
export const TOPE_INICIAL = 5_000_000

export async function leerTope(): Promise<number> {
  await asegurarEsquema()
  const r = await db().execute(`SELECT valor FROM fin_config WHERE clave = 'topeProveedores'`)
  const v = Number(json(r.rows[0] ? (r.rows[0] as any).valor : '', TOPE_INICIAL))
  return Number.isFinite(v) && v >= 0 ? v : TOPE_INICIAL
}

export async function guardarTope(valor: unknown): Promise<number> {
  const v = Math.round(Number(String(valor ?? '').replace(/\D/g, '')))
  if (!Number.isFinite(v) || v < 0 || v > 10_000_000_000) throw new UserError('El tope no es válido.')
  await db().execute({
    sql: `INSERT INTO fin_config (clave, valor, updated_at) VALUES ('topeProveedores', ?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor, updated_at = excluded.updated_at`,
    args: [JSON.stringify(v), ahora()],
  })
  return v
}
