import type { APIRoute } from 'astro'
import { fail, json } from '../../../../lib/apiError'
import type { Sesion } from '../../../../lib/finanzas/acciones'
import { descargarLote, generarLote } from '../../../../lib/finanzas/accionesArchivoBanco'

export const prerender = false

// Archivo de pagos masivos para el banco (módulo 2). Va por POST y no por GET
// porque lleva el número completo de la cuenta a debitar, que no se guarda ni
// debe quedar en la dirección ni en los registros del servidor.
// `{ accion: 'generar', cuenta_origen_id, cuenta_completa, fecha, pagos, descripcion }`
// o `{ accion: 'descargar', lote_id, cuenta_completa }`. Devuelve el .xlsx.
const ROLES = ['admin', 'finanzas', 'gerencia']

function sesion(locals: App.Locals): Sesion | null {
  const rol = String(locals.role || '')
  if (!ROLES.includes(rol)) return null
  const usuario = String(locals.username || '')
  return { usuario, nombre: String(locals.user || usuario), rol }
}

export const POST: APIRoute = async ({ request, locals }) => {
  const s = sesion(locals)
  if (!s) return json({ error: 'Su rol no tiene acceso a Finanzas' }, 403)
  let b: any
  try {
    b = await request.json()
  } catch {
    return json({ error: 'JSON inválido' }, 400)
  }
  try {
    const d = b?.accion === 'descargar' ? await descargarLote(s, b) : b?.accion === 'generar' ? await generarLote(s, b) : null
    if (!d) return json({ error: 'Acción desconocida' }, 400)
    return new Response(d.datos as BodyInit, {
      headers: {
        'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'content-disposition': `attachment; filename="${d.nombre.replace(/[^\w.\-]+/g, '_')}"`,
        'cache-control': 'no-store',
        'x-lote': String(d.lote),
      },
    })
  } catch (e) {
    return fail('finanzas/archivo-banco', e)
  }
}
