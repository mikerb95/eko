import type { APIRoute } from 'astro'
import { fail, json } from '../../../../lib/apiError'
import { cambiarPendiente, estadoPendientes, ROLES_PENDIENTES } from '../../../../lib/conectores/pendientesFinanzasDatos'

export const prerender = false

// Checklist de pendientes del desarrollo de Finanzas, que se ve en
// /admin/conectores. Solo admin y Gerencia (la página de conectores no la ve
// el rol finanzas). El middleware ya limita /api/admin/finanzas.
function sesion(locals: App.Locals) {
  const rol = String(locals.role || '')
  if (!ROLES_PENDIENTES.includes(rol)) return null
  const usuario = String(locals.username || '')
  return { usuario, nombre: String(locals.user || usuario), rol }
}

export const GET: APIRoute = async ({ locals }) => {
  const s = sesion(locals)
  if (!s) return json({ error: 'Su rol no tiene acceso a esta lista' }, 403)
  try {
    return json(await estadoPendientes(s.rol))
  } catch (e) {
    return fail('finanzas/pendientes', e)
  }
}

export const POST: APIRoute = async ({ request, locals }) => {
  const s = sesion(locals)
  if (!s) return json({ error: 'Su rol no tiene acceso a esta lista' }, 403)
  let b: any
  try {
    b = await request.json()
  } catch {
    return json({ error: 'JSON inválido' }, 400)
  }
  try {
    return json({ ok: true, estado: await cambiarPendiente(s, b ?? {}) })
  } catch (e) {
    return fail('finanzas/pendientes', e)
  }
}
