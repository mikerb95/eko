import type { APIRoute } from 'astro'
import { fail, json } from '../../../lib/apiError'
import {
  cargarEstado,
  eliminarRegistro,
  eliminarTarea,
  guardarRegistro,
  guardarTarea,
  probarIntegracion,
  verificarRegistro,
} from '../../../lib/conectores/datos'

export const prerender = false

// Control de conectores (/admin/conectores): admin y gerencia, también en
// lectura. El middleware ya lo restringe; esto es la segunda capa.
const ROLES = ['admin', 'gerencia']
const puede = (role: unknown) => ROLES.includes(String(role))
const prohibido = () => json({ error: 'Solo administración y gerencia' }, 403)

export const GET: APIRoute = async ({ locals }) => {
  if (!puede(locals.role)) return prohibido()
  try {
    return json(await cargarEstado())
  } catch (e) {
    return fail('conectores', e)
  }
}

type Accion = (b: any, quien: string) => Promise<unknown>

const ACCIONES: Record<string, Accion> = {
  probar: (b, quien) => probarIntegracion(String(b.id || ''), quien),
  guardar_registro: (b, quien) => guardarRegistro(b, quien),
  verificar_registro: (b, quien) => verificarRegistro(b.id, quien),
  eliminar_registro: (b, quien) => eliminarRegistro(b.id, quien),
  guardar_tarea: (b, quien) => guardarTarea(b, quien),
  eliminar_tarea: (b, quien) => eliminarTarea(b.id, quien),
}

/** Escrituras con `{ accion, ...datos }`; devuelven el estado completo ya recalculado. */
export const POST: APIRoute = async ({ request, locals }) => {
  if (!puede(locals.role)) return prohibido()
  let b: any
  try {
    b = await request.json()
  } catch {
    return json({ error: 'JSON inválido' }, 400)
  }
  const accion = ACCIONES[String(b?.accion)]
  if (!accion) return json({ error: 'Acción desconocida' }, 400)
  const quien = String(locals.user || locals.username || 'admin')
  try {
    const resultado = await accion(b, quien)
    return json({ ok: true, resultado: resultado ?? null, estado: await cargarEstado() })
  } catch (e) {
    return fail('conectores', e)
  }
}
