import type { APIRoute } from 'astro'
import { fail, json } from '../../../lib/apiError'
import { registrarEjecucion } from '../../../lib/automatizaciones'
import { correrDiario } from '../../../lib/finanzas/acciones'
import { revisarAlertaCaja } from '../../../lib/finanzas/accionesAlertaCaja'

export const prerender = false

// Tarea diaria de Finanzas (7:00 a. m. en Bogotá). La dispara una tarea
// programada en la nube de Claude, NO un cron de Vercel (decisión de Mike,
// 2026-11-25; ver src/lib/automatizaciones.ts y docs/tareas-nube-claude.md):
// avisos de vencimiento a 15, 7, 3 y 1 día hábil con escalamiento a Gerencia,
// resumen del lunes, resumen del día 1 y alerta de falta de caja. Una sola llamada al día: no hay
// sondeo, así que no gasta CPU del tope de Vercel Hobby.
// Igual que el de talento: sin sesión, se autentica con CRON_SECRET en el
// encabezado Authorization. Cada llamada queda en /admin/automatizaciones.
function env(key: string): string {
  return (import.meta.env as any)?.[key] || (globalThis as any)?.process?.env?.[key] || ''
}

export const GET: APIRoute = async ({ request }) => {
  const secreto = env('CRON_SECRET')
  if (!secreto || request.headers.get('authorization') !== `Bearer ${secreto}`) {
    return json({ error: 'No autorizado' }, 401)
  }
  try {
    const r = await correrDiario()
    // Alerta de falta de caja: si falla, los avisos de vencimiento ya salieron y no se pierden.
    const caja = await revisarAlertaCaja('Revisión diaria de la caja').catch((e) => ({ error: e instanceof Error ? e.message : 'Error sin detalle' }))
    const extras = [r.semanal && 'resumen semanal', r.mensual && 'resumen mensual'].filter(Boolean).join(' y ')
    const txtCaja = 'error' in caja ? ` Alerta de caja: falló (${caja.error}).` : caja.nuevos ? ` Alerta de caja: ${caja.nuevos} hueco${caja.nuevos === 1 ? '' : 's'} nuevo${caja.nuevos === 1 ? '' : 's'}${caja.enviado ? ', avisado por correo' : ', sin correo'}.` : caja.huecos ? ' Alerta de caja: el hueco sigue (ya avisado).' : ''
    await registrarEjecucion('finanzas', true, `${r.avisos} aviso${r.avisos === 1 ? '' : 's'} pendiente${r.avisos === 1 ? '' : 's'}, ${r.enviados} enviado${r.enviados === 1 ? '' : 's'}${extras ? `, más ${extras}` : ''}.${txtCaja}`)
    return json({ ok: true, ...r, caja })
  } catch (e) {
    await registrarEjecucion('finanzas', false, e instanceof Error ? e.message : 'Error sin detalle')
    return fail('cron/finanzas', e)
  }
}
