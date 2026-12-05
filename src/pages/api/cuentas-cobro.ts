import type { APIRoute } from 'astro'
import { fail, json } from '../../lib/apiError'
import { checkRateLimit, clientIp } from '../../lib/rateLimit'
import { recibirCuentaPublica } from '../../lib/finanzas/datosCuentasCobro'
import { defer } from '../../lib/defer'
import { revisarAlertaCaja } from '../../lib/finanzas/accionesAlertaCaja'

export const prerender = false

// Recepción pública de cuentas de cobro (/cuentas-de-cobro). Sin sesión: la
// usa quien le cobra a Ekosolv. Defensas: límite por IP y por correo, campo
// trampa para robots, tipo real de archivo y tope de 4 MB (límite de Vercel).
// La respuesta nunca dice nada de órdenes de compra ni de otros cobros.
const CAMPOS = ['tipo_persona', 'nombre', 'documento', 'correo', 'telefono', 'numero', 'fecha', 'concepto', 'valor', 'orden_numero']

export const POST: APIRoute = async (context) => {
  const { request } = context
  let fallback = 'desconocida'
  try {
    fallback = context.clientAddress || fallback
  } catch {
    // clientAddress no disponible: queda el encabezado.
  }
  const ip = clientIp(request, fallback)
  const porIp = checkRateLimit(`cuentas-cobro:${ip}`, 6, 60 * 60 * 1000)
  if (!porIp.allowed) return json({ error: `Ha enviado varias cuentas seguidas. Intente de nuevo en ${Math.ceil(porIp.retryAfterSeconds / 60)} minutos.` }, 429, { 'retry-after': String(porIp.retryAfterSeconds) })
  try {
    if (!(request.headers.get('content-type') || '').includes('multipart/form-data')) return json({ error: 'Envíe el formulario con el archivo adjunto.' }, 400)
    const largo = Number(request.headers.get('content-length') || 0)
    if (largo > 4.4 * 1024 * 1024) return json({ error: 'Los archivos pesan más de 4 MB entre los dos. Reduzca el tamaño del PDF.' }, 413)
    const fd = await request.formData()
    // Campo trampa: invisible para las personas; si viene lleno, es un robot. Se responde como si nada.
    if (String(fd.get('sitio_web') || '').trim()) return json({ ok: true, radicado: 'CC-0000-0000' })
    if (String(fd.get('acepta') || '') !== '1') return json({ error: 'Para recibir su cuenta de cobro necesitamos su autorización de tratamiento de datos.' }, 400)
    const campos: Record<string, unknown> = {}
    for (const k of CAMPOS) campos[k] = String(fd.get(k) ?? '')
    const porCorreo = checkRateLimit(`cuentas-cobro-correo:${String(campos.correo).trim().toLowerCase()}`, 10, 24 * 60 * 60 * 1000)
    if (!porCorreo.allowed) return json({ error: 'Este correo ya envió varias cuentas hoy. Si necesita enviar más, escríbale a Finanzas.' }, 429)
    const archivo = (f: FormDataEntryValue | null) => (f instanceof File && f.size ? f : null)
    const a = archivo(fd.get('archivo'))
    const x = archivo(fd.get('anexo'))
    const r = await recibirCuentaPublica(
      campos,
      a ? { nombre: a.name, datos: new Uint8Array(await a.arrayBuffer()) } : null,
      x ? { nombre: x.name, datos: new Uint8Array(await x.arrayBuffer()) } : null,
      ip,
    )
    // Después de responder, para no demorar a quien envía: el aviso a Finanzas y
    // la constancia por correo, y la alerta de falta de caja. Si un correo falla,
    // queda en el historial de la cuenta y Finanzas puede reenviar la constancia.
    await defer('cuentas-cobro-correos', r.correos)
    await defer('alerta-caja', revisarAlertaCaja(`Llegó la cuenta de cobro ${r.radicado}`))
    return json({ ok: true, radicado: r.radicado })
  } catch (e) {
    return fail('cuentas-cobro', e, 'No pudimos recibir su cuenta de cobro. Intente de nuevo en unos minutos.')
  }
}
