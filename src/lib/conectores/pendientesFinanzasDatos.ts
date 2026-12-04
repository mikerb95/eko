/**
 * Estado del checklist de pendientes de Finanzas (pendientesFinanzas.ts):
 * lo marcado por ítem se guarda como JSON en fin_config, clave
 * 'pendientesFinanzas'. Las variables de entorno solo se revisan por nombre;
 * su valor nunca sale del servidor.
 */
import { UserError } from '../apiError.ts'
import { asegurarEsquema, cliente } from '../db.ts'
import { aplicarCambio, validarCambio, vista, type EstadoPendiente, type MarcaPendiente } from './pendientesFinanzas.ts'

const CLAVE = 'pendientesFinanzas'
export const ROLES_PENDIENTES = ['admin', 'gerencia']

function hayVariable(nombre: string): boolean {
  return Boolean((import.meta.env as any)?.[nombre] || process.env[nombre])
}

export async function leerMarcas(): Promise<Record<string, MarcaPendiente>> {
  await asegurarEsquema()
  const r = await cliente().execute({ sql: `SELECT valor FROM fin_config WHERE clave = ?`, args: [CLAVE] })
  try {
    return JSON.parse(String((r.rows[0] as any)?.valor || '{}'))
  } catch {
    return {}
  }
}

export async function estadoPendientes(rol: string) {
  const marcas = await leerMarcas()
  // Archivos subidos en el portal de documentos (/admin/finanzas/entregas), por ítem.
  const r = await cliente().execute(`SELECT id, pendiente_id, nombre, subido_nombre, created_at FROM fin_entregas WHERE quitado = 0 ORDER BY id`)
  const entregas: Record<string, { id: number; nombre: string; por: string; at: string }[]> = {}
  for (const f of r.rows as any[]) (entregas[String(f.pendiente_id)] ??= []).push({ id: Number(f.id), nombre: String(f.nombre), por: String(f.subido_nombre), at: String(f.created_at) })
  return { ...vista(marcas, hayVariable), entregas, puedeEditar: ROLES_PENDIENTES.includes(rol) }
}

async function guardarMarcas(marcas: Record<string, MarcaPendiente>) {
  await cliente().execute({
    sql: `INSERT INTO fin_config (clave, valor, updated_at) VALUES (?, ?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor, updated_at = excluded.updated_at`,
    args: [CLAVE, JSON.stringify(marcas), new Date().toISOString()],
  })
}

/** Cambio que hace el portal de documentos al subir o quitar un archivo (sin revisar rol: lo revisa el portal). */
export async function marcarDesdePortal(id: string, estado: EstadoPendiente, nota: string, por: string) {
  const marcas = await leerMarcas()
  marcas[id] = aplicarCambio(marcas[id], estado, nota, por, new Date().toISOString())
  await guardarMarcas(marcas)
}

export async function cambiarPendiente(sesion: { usuario: string; nombre: string; rol: string }, b: Record<string, unknown>) {
  if (!ROLES_PENDIENTES.includes(sesion.rol)) throw new UserError('Su rol no puede cambiar los pendientes.')
  const id = String(b.id || '')
  const estado = String(b.estado || '')
  const nota = String(b.nota ?? '')
  const v = validarCambio(id, estado, nota)
  if (v.ok === false) throw new UserError(v.motivo)
  const marcas = await leerMarcas()
  marcas[id] = aplicarCambio(marcas[id], estado as EstadoPendiente, nota, sesion.nombre || sesion.usuario, new Date().toISOString())
  await guardarMarcas(marcas)
  return estadoPendientes(sesion.rol)
}
