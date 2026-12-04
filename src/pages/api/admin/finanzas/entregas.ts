import type { APIRoute } from 'astro'
import { fail, json } from '../../../../lib/apiError'
import { descargarEntrega, estadoEntregas, quitarEntrega, ROLES_ENTREGAS, subirEntrega, type SesionEntregas } from '../../../../lib/finanzas/datosEntregas'

export const prerender = false

// Portal de documentos pendientes de Finanzas (/admin/finanzas/entregas).
// Finanzas, Gerencia y admin; el middleware ya limita /api/admin/finanzas.
// Los archivos se descargan solo por aquí, nunca con un enlace público.
function sesion(locals: App.Locals): SesionEntregas | null {
  const rol = String(locals.role || '')
  if (!ROLES_ENTREGAS.includes(rol)) return null
  const usuario = String(locals.username || '')
  return { usuario, nombre: String(locals.user || usuario), rol }
}

export const GET: APIRoute = async ({ url, locals }) => {
  const s = sesion(locals)
  if (!s) return json({ error: 'Su rol no tiene acceso a estos documentos' }, 403)
  try {
    const id = Number(url.searchParams.get('archivo'))
    if (!id) return json(await estadoEntregas(s))
    const a = await descargarEntrega(id)
    if (!a) return json({ error: 'No se encontró el archivo' }, 404)
    const nombre = a.nombre.replace(/[^\w.\- ]+/g, '_')
    return new Response(a.datos as unknown as BodyInit, {
      headers: {
        'content-type': a.mime,
        'content-disposition': `attachment; filename="${nombre}"`,
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
      },
    })
  } catch (e) {
    return fail('finanzas/entregas', e)
  }
}

/**
 * multipart/form-data con `pendiente_id`, `archivo` y `nota` opcional: sube un archivo.
 * JSON { accion: 'quitar', id }: lo saca del portal.
 */
export const POST: APIRoute = async ({ request, locals }) => {
  const s = sesion(locals)
  if (!s) return json({ error: 'Su rol no tiene acceso a estos documentos' }, 403)
  try {
    if ((request.headers.get('content-type') || '').includes('application/json')) {
      const b = await request.json().catch(() => ({}))
      if (b?.accion !== 'quitar') return json({ error: 'Acción desconocida' }, 400)
      return json({ ok: true, estado: await quitarEntrega(s, Number(b.id)) })
    }
    const fd = await request.formData()
    const f = fd.get('archivo')
    const archivo = f instanceof File && f.size ? { nombre: f.name, datos: new Uint8Array(await f.arrayBuffer()) } : null
    return json({ ok: true, estado: await subirEntrega(s, String(fd.get('pendiente_id') || ''), archivo, String(fd.get('nota') || '')) })
  } catch (e) {
    return fail('finanzas/entregas', e)
  }
}
