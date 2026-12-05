import type { APIRoute } from 'astro'
import { fail, json } from '../../../../lib/apiError'
import { defer } from '../../../../lib/defer'
import { revisarAlertaCaja } from '../../../../lib/finanzas/accionesAlertaCaja'
import { archivoCC, ejecutarCC, estadoCC, eventosCuenta, marcarLeidas, notificacionesDe, pagarCC, pendientesDeRol, ROLES_CC, type SesionCC } from '../../../../lib/finanzas/datosCuentasCobro'

export const prerender = false

// Portal de cuentas de cobro, lado del panel (/admin/finanzas/cuentas-cobro).
// El middleware ya limita /api/admin/finanzas a finanzas, gerencia y admin;
// qué puede hacer cada rol lo decide src/lib/finanzas/cuentasCobro.ts.
function sesion(locals: App.Locals): SesionCC | null {
  const rol = String(locals.role || '')
  if (!(ROLES_CC as readonly string[]).includes(rol)) return null
  const usuario = String(locals.username || '')
  return { usuario, nombre: String(locals.user || usuario), rol }
}

/**
 * GET: estado completo; `?notificaciones=1` la campana del usuario y los
 * pendientes de su rol; `?historial=<id>` el historial completo de una cuenta;
 * `?archivo=<id>&cual=cuenta|anexo|comprobante` un archivo.
 */
export const GET: APIRoute = async ({ url, locals }) => {
  const s = sesion(locals)
  if (!s) return json({ error: 'Su rol no tiene acceso a las cuentas de cobro' }, 403)
  try {
    if (url.searchParams.get('notificaciones')) {
      const [n, pendientes] = await Promise.all([notificacionesDe(s.usuario), pendientesDeRol(s.rol)])
      return json({ ...n, pendientes })
    }
    const hist = Number(url.searchParams.get('historial'))
    if (hist) return json({ eventos: await eventosCuenta(hist) })
    const id = Number(url.searchParams.get('archivo'))
    if (!id) return json(await estadoCC(s))
    const a = await archivoCC(id, String(url.searchParams.get('cual') || 'cuenta'))
    if (!a) return json({ error: 'No se encontró el archivo' }, 404)
    const nombre = a.nombre.replace(/[^\w.\- ]+/g, '_')
    return new Response(a.datos as unknown as BodyInit, {
      headers: {
        'content-type': a.mime,
        'content-disposition': `${url.searchParams.get('ver') ? 'inline' : 'attachment'}; filename="${nombre}"`,
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
      },
    })
  } catch (e) {
    return fail('finanzas/cuentas-cobro', e)
  }
}

/**
 * JSON `{ accion, ...datos }`: acciones del portal y de la campana
 * (`leer_notificacion`, `leer_todas`). multipart con `id`, `fecha`,
 * `referencia` y `comprobante` opcional: registrar el pago.
 */
export const POST: APIRoute = async ({ request, locals }) => {
  const s = sesion(locals)
  if (!s) return json({ error: 'Su rol no tiene acceso a las cuentas de cobro' }, 403)
  try {
    if ((request.headers.get('content-type') || '').includes('multipart/form-data')) {
      const fd = await request.formData()
      const f = fd.get('comprobante')
      const comp = f instanceof File && f.size ? { nombre: f.name, datos: new Uint8Array(await f.arrayBuffer()) } : null
      await pagarCC(s, Number(fd.get('id')), { fecha: fd.get('fecha'), referencia: fd.get('referencia') }, comp)
      return json({ ok: true, estado: await estadoCC(s) })
    }
    const b = await request.json().catch(() => null)
    if (!b) return json({ error: 'JSON inválido' }, 400)
    const accion = String(b.accion || '')
    if (accion === 'leer_notificacion' || accion === 'leer_todas') {
      return json({ ok: true, ...(await marcarLeidas(s.usuario, accion === 'leer_notificacion' ? Number(b.id) : undefined)) })
    }
    const resultado = await ejecutarCC(s, accion, b)
    // Alerta de falta de caja: una orden nueva o reabierta es plata que va a salir.
    if (accion === 'crear_orden' || (accion === 'estado_orden' && b.estado === 'abierta')) {
      await defer('alerta-caja', revisarAlertaCaja(accion === 'crear_orden' ? `Se creó la orden de compra ${String(b.numero || '').trim()}` : 'Se reabrió una orden de compra'))
    }
    return json({ ok: true, resultado: resultado ?? null, estado: await estadoCC(s) })
  } catch (e) {
    return fail('finanzas/cuentas-cobro', e)
  }
}
