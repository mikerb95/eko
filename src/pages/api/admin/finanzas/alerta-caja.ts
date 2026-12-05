import type { APIRoute } from 'astro'
import { fail, json, UserError } from '../../../../lib/apiError'
import { efectoCuentaCobro, estadoAlertaCaja, simularCaja } from '../../../../lib/finanzas/accionesAlertaCaja'

export const prerender = false

// Alerta de falta de caja (src/lib/finanzas/accionesAlertaCaja.ts). La usan la
// franja fija de todo el panel (public/admin/alerta-caja.js), el aviso antes
// de guardar una orden de compra y el detalle de una cuenta de cobro. El
// middleware ya limita /api/admin/finanzas a finanzas, gerencia y admin.
const ROLES = ['admin', 'finanzas', 'gerencia']

/** GET: estado de la alerta; `?cc=<id>` cómo queda la caja el día que se paga esa cuenta de cobro. */
export const GET: APIRoute = async ({ url, locals }) => {
  if (!ROLES.includes(String(locals.role || ''))) return json({ error: 'Su rol no tiene acceso a Finanzas' }, 403)
  try {
    const cc = Number(url.searchParams.get('cc'))
    if (cc) return json({ efecto: await efectoCuentaCobro(cc) })
    // Solo Finanzas y admin registran el saldo en bancos (accionesControl.caja_saldo).
    return json({ ...(await estadoAlertaCaja()), puedeSaldo: ['finanzas', 'admin'].includes(String(locals.role || '')) })
  } catch (e) {
    return fail('finanzas/alerta-caja', e)
  }
}

/** POST `{ accion: 'simular', valor, fecha, concepto }`: qué le pasa a la caja con una obligación nueva. */
export const POST: APIRoute = async ({ request, locals }) => {
  if (!ROLES.includes(String(locals.role || ''))) return json({ error: 'Su rol no tiene acceso a Finanzas' }, 403)
  const b = await request.json().catch(() => null)
  if (!b) return json({ error: 'JSON inválido' }, 400)
  try {
    if (b.accion !== 'simular') throw new UserError('Acción no válida.')
    try {
      return json({ ok: true, simulacion: await simularCaja(b) })
    } catch (e: any) {
      if (e instanceof UserError) throw e
      if (/Escriba el valor/.test(String(e?.message))) throw new UserError(e.message)
      throw e
    }
  } catch (e) {
    return fail('finanzas/alerta-caja', e)
  }
}
