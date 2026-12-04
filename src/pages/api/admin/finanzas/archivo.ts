import type { APIRoute } from 'astro'
import { fail, json } from '../../../../lib/apiError'
import { cargarEstado, descargarDocumento, descargarSoporte, subirSoporte, type Sesion } from '../../../../lib/finanzas/acciones'
import { subirDocumento } from '../../../../lib/finanzas/documentos'
import { cargarCuenta, descargar as descargarProveedor, prepararPago, subirComprobante, type Archivo } from '../../../../lib/finanzas/accionesProveedores'
import { descargarRecibida, subirExtracto, subirListadoDian, subirRecibidas } from '../../../../lib/finanzas/accionesControl'

export const prerender = false

// Soportes del expediente y documentos para leer con IA. Los archivos viven
// en Vercel Blob privado: se suben por aquí (hasta 4 MB, el límite de las
// funciones) y se descargan por aquí, nunca con un enlace público.
const ROLES = ['admin', 'finanzas', 'gerencia']

function sesion(locals: App.Locals): Sesion | null {
  const rol = String(locals.role || '')
  if (!ROLES.includes(rol)) return null
  const usuario = String(locals.username || '')
  return { usuario, nombre: String(locals.user || usuario), rol }
}

export const GET: APIRoute = async ({ url, locals }) => {
  const s = sesion(locals)
  if (!s) return json({ error: 'Su rol no tiene acceso a Finanzas' }, 403)
  try {
    const soporte = Number(url.searchParams.get('soporte'))
    const documento = Number(url.searchParams.get('documento'))
    const prov = ['certificado', 'factura', 'comprobante'].find((k) => url.searchParams.get(k))
    const recibida = (['xml', 'pdf'] as const).find((k) => url.searchParams.get(`recibida_${k}`))
    const a = recibida
      ? await descargarRecibida(recibida, Number(url.searchParams.get(`recibida_${recibida}`)))
      : soporte
      ? await descargarSoporte(soporte)
      : documento
        ? await descargarDocumento(documento)
        : prov
          ? await descargarProveedor(prov, Number(url.searchParams.get(prov)))
          : null
    if (!a) return json({ error: 'No se encontró el archivo' }, 404)
    const nombre = a.nombre.replace(/[^\w.\- ]+/g, '_')
    return new Response(a.datos as unknown as BodyInit, {
      headers: {
        'content-type': a.mime,
        'content-disposition': `inline; filename="${nombre}"`,
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
      },
    })
  } catch (e) {
    return fail('finanzas/archivo', e)
  }
}

/**
 * multipart/form-data con `archivo` y `destino`:
 * - destino=soporte: además `obligacion_id` y `tipo` (borrador, formulario, recibo, comprobante, acuse, otro).
 * - destino=documento: opcional `obligacion_id`; se lee con IA.
 * - destino=prov_cuenta | prov_pago | prov_comprobante: pagos a proveedores
 *   (accionesProveedores.ts), con los campos del formulario.
 * - destino=recibida (XML o ZIP de factura), dian (listado en Excel o CSV) o
 *   extracto (con banco, cuenta y, si hace falta, mapeo de columnas): accionesControl.ts.
 */
export const POST: APIRoute = async ({ request, locals }) => {
  const s = sesion(locals)
  if (!s) return json({ error: 'Su rol no tiene acceso a Finanzas' }, 403)
  try {
    const fd = await request.formData()
    const archivo = fd.get('archivo')
    const destino = String(fd.get('destino') || '')
    // Facturas recibidas, listado de la DIAN y extractos (accionesControl.ts).
    if (destino === 'recibida' || destino === 'dian' || destino === 'extracto') {
      const a = archivo instanceof File && archivo.size ? { nombre: archivo.name, mime: archivo.type, datos: new Uint8Array(await archivo.arrayBuffer()) } : null
      const campos: Record<string, unknown> = {}
      for (const [k, v] of fd.entries()) if (typeof v === 'string') campos[k] = v
      const resultado = destino === 'recibida' ? await subirRecibidas(s, a) : destino === 'dian' ? await subirListadoDian(s, a) : await subirExtracto(s, a, campos)
      return json({ ok: true, resultado, estado: await cargarEstado(s) })
    }
    // Pagos a proveedores: el formulario completo viaja con su archivo.
    if (destino.startsWith('prov_')) {
      const a: Archivo | null = archivo instanceof File && archivo.size ? { nombre: archivo.name, mime: archivo.type, datos: new Uint8Array(await archivo.arrayBuffer()) } : null
      const campos: Record<string, unknown> = {}
      for (const [k, v] of fd.entries()) if (typeof v === 'string') campos[k] = v
      let resultado: unknown = null
      if (destino === 'prov_cuenta') resultado = await cargarCuenta(s, campos, a)
      else if (destino === 'prov_pago') resultado = await prepararPago(s, campos, a)
      else if (destino === 'prov_comprobante') await subirComprobante(s, campos.pago_id, a)
      else return json({ error: 'Destino desconocido' }, 400)
      return json({ ok: true, resultado, estado: await cargarEstado(s) })
    }
    if (!(archivo instanceof File)) return json({ error: 'Falta el archivo' }, 400)
    const datos = new Uint8Array(await archivo.arrayBuffer())
    const obligacion_id = Number(fd.get('obligacion_id')) || null
    let resultado: unknown
    if (destino === 'documento') {
      if (s.rol !== 'admin' && s.rol !== 'finanzas') return json({ error: 'Su rol no puede subir documentos' }, 403)
      resultado = await subirDocumento({ datos, mime: archivo.type, nombre: archivo.name, obligacion_id, usuario: s.usuario, rol: s.rol })
    } else {
      if (!obligacion_id) return json({ error: 'Falta la obligación' }, 400)
      resultado = { id: await subirSoporte(s, { obligacion_id, tipo: String(fd.get('tipo') || ''), nombre: archivo.name, mime: archivo.type, datos }) }
    }
    return json({ ok: true, resultado, estado: await cargarEstado(s) })
  } catch (e) {
    return fail('finanzas/archivo', e)
  }
}
