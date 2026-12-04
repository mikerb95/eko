/**
 * Pagos a proveedores en el panel de Finanzas: estado para la pantalla y
 * acciones con sus permisos. Las reglas están en pagosProveedor.ts.
 *
 * Permisos:
 * - Finanzas (y el admin técnico): crea proveedores, carga cuentas con su
 *   certificado, prepara pagos, sube el comprobante y registra el pago.
 * - Gerencia: verifica o rechaza cuentas, aprueba o devuelve TODOS los pagos,
 *   cambia el teléfono de confirmación, desactiva cuentas y proveedores y fija
 *   el tope. Nunca verifica ni aprueba lo que cargó o preparó.
 * - El teléfono de confirmación lo pone Finanzas al crear el proveedor; después
 *   solo lo cambia Gerencia. Si Finanzas pudiera cambiarlo, la llamada de
 *   confirmación de un cambio de cuenta no protegería de nada.
 */
import { UserError } from '../apiError.ts'
import { hoyEnBogota } from '../agente/diasHabiles.ts'
import { guardar, leer as leerArchivo, TAMANO_MAXIMO, TIPOS_PERMITIDOS } from './almacen.ts'
import { contenidoAviso, destinoAviso, type EstadoAviso } from './avisoPago.ts'
import { pesos } from './control.ts'
import * as correo from './correo.ts'
import * as D from './datos.ts'
import * as P from './datosProveedores.ts'
import {
  CUENTA_TXT,
  chequearCuenta,
  chequearPago,
  cuentaVigente,
  enmascarar,
  limpiarConfirmacion,
  limpiarCuenta,
  listoParaAprobar,
  listoParaPagar,
  pasosBanco,
  pasosCompletos,
  puedeAprobarPago,
  puedeVerificar,
  sobreTope,
  type PagoProveedor,
  type SiigoPago,
} from './pagosProveedor.ts'
import * as Siigo from './siigo.ts'
import type { Sesion } from './acciones.ts'

const PREPARAN = ['finanzas', 'admin']
const AUTORIZAN = ['gerencia', 'admin']
const exigir = (s: Sesion, roles: string[], que: string) => {
  if (!roles.includes(s.rol)) throw new UserError(`Su rol no puede ${que}.`)
}
const entero = (v: unknown, que: string) => {
  const n = Number(v)
  if (!Number.isInteger(n) || n <= 0) throw new UserError(`${que} no es válido.`)
  return n
}
const ev = (s: Sesion, e: { proveedor_id?: number | null; prov_pago_id?: number | null; accion: string; detalle: string }) => D.anotarEvento({ ...e, usuario: s.usuario, rol: s.rol })

export interface Archivo {
  nombre: string
  mime: string
  datos: Uint8Array
}

function validarArchivo(a: Archivo | null, que: string): Archivo {
  if (!a || !a.datos.byteLength) throw new UserError(`Adjunte ${que}.`)
  if (!(TIPOS_PERMITIDOS as readonly string[]).includes(a.mime)) throw new UserError('Suba un PDF o una imagen (PNG o JPG).')
  if (a.datos.byteLength > TAMANO_MAXIMO) throw new UserError('El archivo pesa más de 4 MB.')
  return a
}

async function proveedorOError(id: unknown) {
  const p = await P.leerProveedor(entero(id, 'El proveedor'))
  if (!p) throw new UserError('El proveedor no existe.')
  return p
}
async function cuentaOError(id: unknown) {
  const c = await P.leerCuentaProveedor(entero(id, 'La cuenta'))
  if (!c) throw new UserError('La cuenta no existe.')
  const p = await P.leerProveedor(c.proveedor_id)
  if (!p) throw new UserError('El proveedor de la cuenta no existe.')
  return { c, p }
}
async function pagoOError(id: unknown) {
  const pg = await P.leerPagoProveedor(entero(id, 'El pago'))
  if (!pg) throw new UserError('El pago no existe.')
  return pg
}

const aControl = (pg: P.PagoProvFila, aprobadoPor?: string): PagoProveedor => ({
  id: pg.id,
  proveedor_id: pg.proveedor_id,
  cuenta_destino_id: pg.cuenta_destino_id,
  cuenta_origen_id: pg.cuenta_origen_id,
  valor: pg.valor,
  factura: pg.factura,
  estado: pg.estado,
  preparado_por: pg.preparado_por,
  aprobado_por: aprobadoPor ?? (pg.aprobado_por || undefined),
  // Solo se pudo aprobar con rol gerencia (puedeAprobarPago), así que se registra así.
  aprobado_rol: (aprobadoPor ?? pg.aprobado_por) ? 'gerencia' : undefined,
  tiene_factura: !!pg.factura_ruta,
  siigo: pg.siigo,
})

async function contexto() {
  const [proveedores, cuentas, origen, otros, tope] = await Promise.all([P.listarProveedores(), P.listarCuentasProveedor(), D.listarCuentas(), P.pagosProveedorExistentes(), P.leerTope()])
  return { proveedores, cuentas, origen, otros, tope }
}
type Ctx = Awaited<ReturnType<typeof contexto>>

function controlDe(pago: PagoProveedor, ctx: Ctx) {
  const proveedor = ctx.proveedores.find((x) => x.id === pago.proveedor_id) ?? null
  const chequeos = chequearPago({ pago, proveedor, cuentasProveedor: ctx.cuentas, cuentasOrigen: ctx.origen, otrosPagos: ctx.otros, tope: ctx.tope })
  const destino = ctx.cuentas.find((c) => c.id === pago.cuenta_destino_id) ?? null
  const origen = ctx.origen.find((c) => c.id === pago.cuenta_origen_id) ?? null
  return { chequeos, pasos: pasosBanco(pago, destino, origen), listoParaAprobar: listoParaAprobar(chequeos), listoParaPagar: listoParaPagar(chequeos) }
}

/** Lo que la pantalla necesita: proveedores con sus cuentas, pagos con su control y el tope. */
export async function estadoProveedores(s: Sesion) {
  const [ctx, pagos, personas] = await Promise.all([contexto(), P.listarPagosProveedor(), D.personas()])
  const nombre = (u: string) => personas.find((p) => p.username === u)?.nombre || u
  const cuentaVista = (c: P.CuentaFila) => {
    const p = ctx.proveedores.find((x) => x.id === c.proveedor_id)!
    const { certificado_ruta: _r, ...resto } = c
    return {
      ...resto,
      estadoTexto: CUENTA_TXT[c.estado],
      cargadaNombre: nombre(c.cargada_por),
      verificadaNombre: c.verificada_por ? nombre(c.verificada_por) : '',
      chequeos: c.estado === 'por_verificar' && p ? chequearCuenta(c, p, s.usuario) : [],
    }
  }
  return {
    tope: ctx.tope,
    proveedores: ctx.proveedores.map((p) => {
      const cuentas = ctx.cuentas.filter((c) => c.proveedor_id === p.id)
      return { ...p, cuentas: cuentas.map(cuentaVista), vigente: cuentas.find((c) => c.estado === 'verificada')?.id ?? null, porVerificar: cuentas.filter((c) => c.estado === 'por_verificar').length }
    }),
    pagos: pagos.map((pg) => {
      const prov = ctx.proveedores.find((x) => x.id === pg.proveedor_id)
      const destino = ctx.cuentas.find((c) => c.id === pg.cuenta_destino_id)
      // Lo cerrado muestra el control como quedó al aprobar o devolver: si la cuenta cambia después, el historial no se vuelve rojo.
      const abierto = pg.estado === 'por_aprobar' || pg.estado === 'aprobado'
      const control = abierto ? controlDe(aControl(pg), ctx) : { chequeos: pg.chequeos, pasos: [], listoParaAprobar: false, listoParaPagar: false }
      const { factura_ruta, comprobante_ruta, ...resto } = pg
      return {
        ...resto,
        tiene_factura: !!factura_ruta,
        tiene_comprobante: !!comprobante_ruta,
        proveedor: prov ? { id: prov.id, nombre: prov.nombre, nit: prov.nit } : null,
        destino: destino ? { banco: destino.banco, tipo: destino.tipo, numero: enmascarar(destino.numero), estado: destino.estado } : null,
        sobreTope: sobreTope(pg.valor, ctx.tope),
        preparadoNombre: nombre(pg.preparado_por),
        aprobadoNombre: pg.aprobado_por ? nombre(pg.aprobado_por) : '',
        control,
      }
    }),
    eventos: (await D.eventosRecientes()).filter((e) => e.proveedor_id || e.prov_pago_id).map((e) => ({ ...e, usuario: nombre(e.usuario) })),
    puede: {
      preparar: PREPARAN.includes(s.rol),
      verificar: s.rol === 'gerencia',
      aprobar: s.rol === 'gerencia',
      autorizar: AUTORIZAN.includes(s.rol),
    },
  }
}

// ------------------------------------------------------------------ correos

const destinosDe = async (grupo: 'finanzas' | 'gerencia') => D.correosDe(await D.destinos(), grupo)

async function avisarCuentaCargada(p: P.ProveedorFila, c: { id: number; banco: string; tipo: string; numero: string; titular: string; es_cambio: boolean; tercero_motivo: string }, por: string) {
  await correo.avisoProveedores({
    to: await destinosDe('gerencia'),
    asunto: c.es_cambio ? `Cambio de cuenta por verificar: ${p.nombre}` : `Cuenta de proveedor por verificar: ${p.nombre}`,
    titulo: c.es_cambio ? 'Un proveedor pide pagar en otra cuenta' : 'Hay una cuenta de proveedor por verificar',
    intro: c.es_cambio
      ? 'Los cambios de cuenta son la forma más común de fraude en pagos. Finanzas registró la llamada al teléfono de la ficha. Compare el certificado bancario con los datos antes de verificar.'
      : 'Compare el certificado bancario con los datos antes de verificar. Mientras no la verifique, no se pueden preparar pagos a esta cuenta.',
    filas: [
      ['Proveedor', `${p.nombre} (NIT ${p.nit})`],
      ['Cuenta', `${c.banco} ${c.tipo} ${enmascarar(c.numero)}`],
      ['Titular', c.titular],
      ['A nombre de otro', c.tercero_motivo],
      ['Cargada por', por],
    ],
    boton: 'Revisar la cuenta',
    query: `?pcuenta=${c.id}`,
    alerta: c.es_cambio || !!c.tercero_motivo,
  })
}

/**
 * Aviso de pago al proveedor, con el comprobante adjunto. Nunca lanza: si no se
 * puede enviar, queda registrado por qué y Finanzas lo reenvía desde el pago.
 */
async function enviarAvisoPago(s: Sesion, pagoId: number): Promise<{ estado: EstadoAviso; motivo: string }> {
  const pg = await P.leerPagoProveedor(pagoId)
  if (!pg) return { estado: 'fallido', motivo: 'El pago no existe.' }
  const p = await P.leerProveedor(pg.proveedor_id)
  const guardarResultado = async (estado: EstadoAviso, correoUsado: string, motivo: string) => {
    await P.actualizarPagoProveedor(pg.id, { aviso_estado: estado, aviso_correo: correoUsado, aviso_at: new Date().toISOString(), aviso_motivo: motivo.slice(0, 300) })
    await ev(s, { proveedor_id: pg.proveedor_id, prov_pago_id: pg.id, accion: 'prov_aviso', detalle: estado === 'enviado' ? `Aviso de pago enviado a ${correoUsado}` : `Aviso de pago sin enviar: ${motivo}` })
    return { estado, motivo }
  }
  try {
    const destino = destinoAviso(p?.correo ?? '')
    if (destino.ok === false) return await guardarResultado('sin_correo', '', destino.motivo)
    const cuenta = pg.cuenta_destino_id ? await P.leerCuentaProveedor(pg.cuenta_destino_id) : null
    const comprobante = pg.comprobante_ruta ? await leerArchivo(pg.comprobante_ruta) : null
    const fecha = new Date(pg.pagado_at || Date.now()).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })
    const c = contenidoAviso({
      empresa: 'Ekosolv',
      proveedor: p!.nombre,
      nit: p!.nit,
      valor: pg.valor,
      factura: pg.factura,
      concepto: pg.concepto,
      fecha,
      banco: cuenta?.banco ?? '',
      tipoCuenta: cuenta?.tipo ?? '',
      numeroCuenta: cuenta?.numero ?? '',
      conComprobante: !!comprobante,
    })
    const r = await correo.avisoPagoProveedor({
      to: destino.correo,
      replyTo: await destinosDe('finanzas'),
      ...c,
      adjunto: comprobante ? { nombre: pg.comprobante_nombre || 'comprobante.pdf', datos: comprobante } : null,
    })
    if (!r.enviado) return await guardarResultado('fallido', destino.correo, r.motivo === 'correo sin configurar' ? 'El correo del panel no está configurado (RESEND_API_KEY).' : `El servicio de correo no lo aceptó (${r.motivo}).`)
    return await guardarResultado('enviado', destino.correo, '')
  } catch (e: any) {
    console.error('[finanzas/proveedores] aviso de pago', e?.message || e)
    return { estado: 'fallido', motivo: 'No se pudo enviar el aviso.' }
  }
}

// ------------------------------------------------------------------ acciones con archivo

/** Finanzas carga una cuenta con su certificado. Si el proveedor ya tenía una verificada, es un cambio y exige la llamada. */
export async function cargarCuenta(s: Sesion, b: Record<string, unknown>, archivo: Archivo | null): Promise<{ id: number }> {
  exigir(s, PREPARAN, 'cargar cuentas de proveedores')
  const p = await proveedorOError(b.proveedor_id)
  if (!p.activo) throw new UserError('El proveedor está desactivado.')
  let datos: ReturnType<typeof limpiarCuenta>
  try {
    datos = limpiarCuenta(b, p)
  } catch (e: any) {
    throw new UserError(e.message)
  }
  const cuentas = await P.listarCuentasProveedor()
  if (cuentas.some((c) => c.proveedor_id === p.id && c.estado === 'por_verificar')) throw new UserError('Este proveedor ya tiene una cuenta esperando verificación: espere a que Gerencia la verifique o la rechace.')
  const vigente = cuentaVigente(cuentas, p.id)
  if (vigente && vigente.numero === datos.numero && vigente.banco.toLowerCase() === datos.banco.toLowerCase()) throw new UserError('Esa cuenta ya está verificada para este proveedor.')
  const es_cambio = !!vigente
  let confirmacion = null
  if (es_cambio) {
    try {
      confirmacion = limpiarConfirmacion({ telefono: b.conf_telefono, con_quien: b.conf_con_quien, fecha: b.conf_fecha }, p, s.usuario, hoyEnBogota())
    } catch (e: any) {
      throw new UserError(e.message)
    }
  }
  const a = validarArchivo(archivo, 'el certificado bancario')
  const ruta = await guardar(`proveedores/${p.id}/cuentas`, a.nombre, a.datos, a.mime)
  const id = await P.crearCuentaProveedor({ proveedor_id: p.id, ...datos, es_cambio, confirmacion, certificado: { ruta, nombre: a.nombre.slice(0, 200), mime: a.mime }, por: s.usuario })
  await ev(s, { proveedor_id: p.id, accion: es_cambio ? 'prov_cambio_cuenta' : 'prov_cuenta', detalle: `${es_cambio ? 'Cambio de cuenta' : 'Cuenta nueva'} de ${p.nombre}: ${datos.banco} ${datos.tipo} ${enmascarar(datos.numero)}, por verificar` })
  await avisarCuentaCargada(p, { id, ...datos, es_cambio }, s.nombre)
  return { id }
}

/** Revisa el pago en Siigo (sobre el tope). Sin Siigo conectado, acepta la constancia manual. */
async function verificacionSiigo(s: Sesion, b: Record<string, unknown>, p: P.ProveedorFila, factura: string, valor: number): Promise<SiigoPago | null> {
  if (Siigo.siigoConfigurado()) {
    try {
      const r = await Siigo.verificarPagoProveedor(hoyEnBogota(), { nit: p.nit, factura, valor })
      const detalle = r.chequeos.filter((c) => !c.ok).map((c) => c.detalle)
      if (r.incompleto) detalle.push('Siigo devolvió más documentos de los que se leen: la revisión puede estar incompleta.')
      return { modo: 'siigo', ok: r.ok, fecha: new Date().toISOString(), nit: p.nit, factura, valor, detalle }
    } catch (e: any) {
      console.error('[finanzas/proveedores] Siigo', e?.message || e)
      if (e?.name === 'SiigoError') throw new UserError(String(e.message))
      throw new UserError('No se pudo consultar Siigo. Intente de nuevo en un momento.')
    }
  }
  if (b.siigo_manual === true || b.siigo_manual === 'true' || b.siigo_manual === '1') {
    return { modo: 'manual', fecha: new Date().toISOString(), por: s.nombre, nota: String(b.siigo_nota ?? '').trim().slice(0, 300) }
  }
  return null
}

/** Finanzas prepara un pago. Si el control falla, devuelve los chequeos sin crear nada. */
export async function prepararPago(s: Sesion, b: Record<string, unknown>, archivo: Archivo | null) {
  exigir(s, PREPARAN, 'preparar pagos')
  const p = await proveedorOError(b.proveedor_id)
  const valor = Math.round(Number(String(b.valor ?? '').replace(/\D/g, '')))
  const factura = String(b.factura ?? '').trim().slice(0, 60)
  const concepto = String(b.concepto ?? '').trim()
  if (archivo && archivo.datos.byteLength) validarArchivo(archivo, 'la factura')
  const ctx = await contexto()
  const grande = sobreTope(valor, ctx.tope)
  const siigo = grande && factura && valor > 0 ? await verificacionSiigo(s, b, p, factura, valor) : null
  const pago: PagoProveedor = {
    proveedor_id: p.id,
    cuenta_destino_id: Number(b.cuenta_destino_id) || null,
    cuenta_origen_id: Number(b.cuenta_origen_id) || null,
    valor,
    factura,
    preparado_por: s.usuario,
    tiene_factura: !!archivo?.datos.byteLength,
    siigo,
  }
  const control = controlDe(pago, ctx)
  if (!control.listoParaAprobar) return { creado: false, chequeos: control.chequeos, sobreTope: grande, siigoConectado: Siigo.siigoConfigurado() }
  const archivoFactura = archivo?.datos.byteLength ? { ruta: await guardar(`proveedores/${p.id}/facturas`, archivo.nombre, archivo.datos, archivo.mime), nombre: archivo.nombre.slice(0, 200), mime: archivo.mime } : null
  const id = await P.crearPagoProveedor({ proveedor_id: p.id, cuenta_destino_id: pago.cuenta_destino_id!, cuenta_origen_id: pago.cuenta_origen_id!, valor, factura, concepto, preparado_por: s.usuario, chequeos: control.chequeos, siigo, archivoFactura })
  await ev(s, { proveedor_id: p.id, prov_pago_id: id, accion: 'prov_pago_preparado', detalle: `Pago a ${p.nombre}, factura ${factura}, ${pesos(valor)}${siigo?.modo === 'manual' ? ' (Siigo revisado a mano)' : ''}` })
  const destino = ctx.cuentas.find((c) => c.id === pago.cuenta_destino_id)
  await correo.avisoProveedores({
    to: await destinosDe('gerencia'),
    asunto: `Pago a proveedor por aprobar: ${p.nombre} (${pesos(valor)})`,
    titulo: 'Hay un pago a proveedor esperando su visto bueno',
    intro: 'El control ya revisó que la cuenta del proveedor esté verificada, que la factura no esté en otro pago y que la cuenta de origen esté autorizada' + (grande ? ', y por estar sobre el tope, la factura adjunta y Siigo.' : '.'),
    filas: [
      ['Proveedor', `${p.nombre} (NIT ${p.nit})`],
      ['Factura', factura],
      ['Valor', pesos(valor)],
      ['Cuenta destino', destino ? `${destino.banco} ${destino.tipo} ${enmascarar(destino.numero)}` : ''],
      ['Concepto', concepto],
      ['Preparado por', s.nombre],
    ],
    boton: 'Revisar y aprobar',
    query: `?ppago=${id}`,
  })
  return { creado: true, id, chequeos: control.chequeos }
}

export async function subirComprobante(s: Sesion, pagoId: unknown, archivo: Archivo | null): Promise<void> {
  exigir(s, PREPARAN, 'subir comprobantes')
  const pg = await pagoOError(pagoId)
  if (pg.estado !== 'aprobado') throw new UserError('El comprobante se sube cuando el pago está aprobado.')
  const a = validarArchivo(archivo, 'el comprobante del banco')
  const ruta = await guardar(`proveedores/${pg.proveedor_id}/comprobantes`, a.nombre, a.datos, a.mime)
  await P.actualizarPagoProveedor(pg.id, { comprobante_ruta: ruta, comprobante_nombre: a.nombre.slice(0, 200), comprobante_mime: a.mime })
  await ev(s, { proveedor_id: pg.proveedor_id, prov_pago_id: pg.id, accion: 'prov_comprobante', detalle: `Comprobante del pago #${pg.id}: ${a.nombre}` })
}

/** Descarga de certificado, factura o comprobante, solo por la API del panel. */
export async function descargar(tipo: string, id: number): Promise<{ datos: Uint8Array; mime: string; nombre: string } | null> {
  let ruta = ''
  let mime = ''
  let nombre = ''
  if (tipo === 'certificado') {
    const c = await P.leerCuentaProveedor(id)
    if (c) [ruta, mime, nombre] = [c.certificado_ruta, c.certificado_mime, c.certificado_nombre]
  } else if (tipo === 'factura' || tipo === 'comprobante') {
    const pg = await P.leerPagoProveedor(id)
    if (pg) [ruta, mime, nombre] = tipo === 'factura' ? [pg.factura_ruta, pg.factura_mime, pg.factura_nombre] : [pg.comprobante_ruta, pg.comprobante_mime, pg.comprobante_nombre]
  }
  if (!ruta) return null
  const datos = await leerArchivo(ruta)
  return datos ? { datos, mime, nombre } : null
}

// ------------------------------------------------------------------ acciones JSON

type Accion = (s: Sesion, b: any) => Promise<unknown>

export const ACCIONES_PROVEEDORES: Record<string, Accion> = {
  async prov_crear(s, b) {
    exigir(s, [...PREPARAN, 'gerencia'], 'crear proveedores')
    const id = await P.crearProveedor({ nit: b.nit, nombre: b.nombre, telefono: b.telefono, correo: b.correo, por: s.usuario })
    await ev(s, { proveedor_id: id, accion: 'prov_creado', detalle: `Proveedor ${String(b.nombre || '').trim()} (NIT ${String(b.nit || '').replace(/\D/g, '')})` })
    return { id }
  },

  async prov_editar(s, b) {
    exigir(s, [...PREPARAN, 'gerencia'], 'editar proveedores')
    const p = await proveedorOError(b.id)
    const cambios: Parameters<typeof P.editarProveedor>[1] = {}
    if (b.nombre !== undefined) cambios.nombre = b.nombre
    if (b.correo !== undefined) cambios.correo = b.correo
    const det: string[] = []
    if (b.telefono !== undefined && String(b.telefono).replace(/\D/g, '') !== p.telefono.replace(/\D/g, '')) {
      exigir(s, AUTORIZAN, 'cambiar el teléfono de confirmación (lo cambia Gerencia)')
      cambios.telefono = b.telefono
      det.push(`teléfono ${p.telefono} → ${String(b.telefono).trim()}`)
    }
    if (b.activo !== undefined && !!b.activo !== p.activo) {
      exigir(s, AUTORIZAN, 'activar o desactivar proveedores')
      cambios.activo = !!b.activo
      det.push(b.activo ? 'activado' : 'desactivado')
    }
    await P.editarProveedor(p.id, cambios)
    if (cambios.nombre !== undefined && String(cambios.nombre).trim() !== p.nombre) det.push('nombre')
    if (cambios.correo !== undefined && String(cambios.correo).trim().toLowerCase() !== p.correo) det.push('correo')
    if (det.length) await ev(s, { proveedor_id: p.id, accion: 'prov_editado', detalle: `${p.nombre}: ${det.join(', ')}` })
    return null
  },

  async prov_verificar_cuenta(s, b) {
    const { c, p } = await cuentaOError(b.id)
    const v = puedeVerificar(c, p, s.usuario, s.rol)
    if (v.ok === false) throw new UserError(v.motivo)
    if (b.confirmo !== true) throw new UserError('Marque que comparó el certificado bancario con los datos de la cuenta.')
    await P.verificarCuenta(c.id, p.id, s.usuario)
    await ev(s, { proveedor_id: p.id, accion: 'prov_cuenta_verificada', detalle: `Cuenta ${c.banco} ${enmascarar(c.numero)} de ${p.nombre} verificada${c.es_cambio ? ' (reemplaza la anterior)' : ''}` })
    await correo.avisoProveedores({
      to: await destinosDe('finanzas'),
      asunto: `Cuenta verificada: ${p.nombre}`,
      titulo: 'Gerencia verificó la cuenta del proveedor',
      intro: c.es_cambio ? 'Desde ahora los pagos van a la cuenta nueva. Los pagos sin hacer que iban a la anterior quedan bloqueados: anúlelos y prepárelos de nuevo.' : 'Ya se pueden preparar pagos a esta cuenta.',
      filas: [
        ['Proveedor', p.nombre],
        ['Cuenta', `${c.banco} ${c.tipo} ${enmascarar(c.numero)}`],
        ['Verificada por', s.nombre],
      ],
      boton: 'Abrir el proveedor',
      query: `?pcuenta=${c.id}`,
    })
    return null
  },

  async prov_rechazar_cuenta(s, b) {
    if (s.rol !== 'gerencia') throw new UserError('Solo Gerencia rechaza cuentas de proveedores.')
    const { c, p } = await cuentaOError(b.id)
    if (c.estado !== 'por_verificar') throw new UserError('La cuenta no está esperando verificación.')
    const motivo = String(b.motivo || '').trim()
    if (!motivo) throw new UserError('Escriba el motivo para que Finanzas sepa qué hacer.')
    await P.cambiarEstadoCuenta(c.id, 'rechazada', { motivo_rechazo: motivo.slice(0, 500), por: s.usuario })
    await ev(s, { proveedor_id: p.id, accion: 'prov_cuenta_rechazada', detalle: `Cuenta ${c.banco} ${enmascarar(c.numero)} de ${p.nombre} rechazada: ${motivo}` })
    await correo.avisoProveedores({
      to: await destinosDe('finanzas'),
      asunto: `Cuenta rechazada: ${p.nombre}`,
      titulo: 'Gerencia rechazó la cuenta del proveedor',
      intro: c.es_cambio ? 'Los pagos siguen yendo a la cuenta anterior, que sigue verificada. Si el pedido de cambio llegó por correo, puede ser un intento de fraude.' : 'No se pueden preparar pagos a esta cuenta.',
      filas: [
        ['Proveedor', p.nombre],
        ['Cuenta', `${c.banco} ${c.tipo} ${enmascarar(c.numero)}`],
        ['Motivo', motivo],
        ['Rechazada por', s.nombre],
      ],
      boton: 'Abrir el proveedor',
      query: `?pcuenta=${c.id}`,
      alerta: true,
    })
    return null
  },

  async prov_desactivar_cuenta(s, b) {
    exigir(s, AUTORIZAN, 'desactivar cuentas de proveedores')
    const { c, p } = await cuentaOError(b.id)
    if (c.estado !== 'verificada' && c.estado !== 'por_verificar') throw new UserError('La cuenta ya no está en uso.')
    const motivo = String(b.motivo || '').trim()
    if (!motivo) throw new UserError('Escriba por qué se desactiva.')
    await P.cambiarEstadoCuenta(c.id, 'inactiva', { motivo_rechazo: motivo.slice(0, 500) })
    await ev(s, { proveedor_id: p.id, accion: 'prov_cuenta_desactivada', detalle: `Cuenta ${c.banco} ${enmascarar(c.numero)} de ${p.nombre} desactivada: ${motivo}` })
    return null
  },

  async prov_guardar_tope(s, b) {
    exigir(s, AUTORIZAN, 'cambiar el tope')
    const antes = await P.leerTope()
    const v = await P.guardarTope(b.tope)
    if (v !== antes) await D.anotarEvento({ accion: 'prov_tope', detalle: `Tope de pagos a proveedores: ${pesos(antes)} → ${pesos(v)}`, usuario: s.usuario, rol: s.rol })
    return { tope: v }
  },

  async prov_aprobar_pago(s, b) {
    const pg = await pagoOError(b.id)
    const v = puedeAprobarPago(aControl(pg), s.usuario, s.rol)
    if (v.ok === false) throw new UserError(v.motivo)
    const control = controlDe(aControl(pg, s.usuario), await contexto())
    if (!control.listoParaPagar) throw new UserError(`El control antes de pagar no está en verde: ${control.chequeos.filter((c) => c.ok !== true).map((c) => c.detalle).join(' ')}`)
    await P.actualizarPagoProveedor(pg.id, { estado: 'aprobado', aprobado_por: s.usuario, aprobado_at: new Date().toISOString(), chequeos: control.chequeos })
    const p = await P.leerProveedor(pg.proveedor_id)
    await ev(s, { proveedor_id: pg.proveedor_id, prov_pago_id: pg.id, accion: 'prov_pago_aprobado', detalle: `Pago #${pg.id} a ${p?.nombre}: ${pesos(pg.valor)}` })
    await correo.avisoProveedores({
      to: await destinosDe('finanzas'),
      asunto: `Pago a proveedor aprobado: ${p?.nombre}`,
      titulo: 'Gerencia aprobó el pago',
      intro: 'Ya puede pagar en el banco. Antes de confirmar, compare la cuenta destino, el titular y el valor con la lista del panel.',
      filas: [
        ['Proveedor', p?.nombre || ''],
        ['Factura', pg.factura],
        ['Valor', pesos(pg.valor)],
        ['Aprobado por', s.nombre],
      ],
      boton: 'Ver la lista de verificación',
      query: `?ppago=${pg.id}`,
    })
    return null
  },

  async prov_rechazar_pago(s, b) {
    if (s.rol !== 'gerencia') throw new UserError('Solo Gerencia devuelve pagos.')
    const pg = await pagoOError(b.id)
    if (pg.estado !== 'por_aprobar') throw new UserError('El pago no está esperando aprobación.')
    const motivo = String(b.motivo || '').trim()
    if (!motivo) throw new UserError('Escriba el motivo para que Finanzas pueda corregir.')
    await P.actualizarPagoProveedor(pg.id, { estado: 'rechazado', motivo_rechazo: motivo.slice(0, 500), aprobado_por: '', aprobado_at: new Date().toISOString() })
    const p = await P.leerProveedor(pg.proveedor_id)
    await ev(s, { proveedor_id: pg.proveedor_id, prov_pago_id: pg.id, accion: 'prov_pago_devuelto', detalle: `Pago #${pg.id} a ${p?.nombre} devuelto: ${motivo}` })
    await correo.avisoProveedores({
      to: await destinosDe('finanzas'),
      asunto: `Pago a proveedor devuelto: ${p?.nombre}`,
      titulo: 'Gerencia devolvió el pago',
      intro: 'Revise el motivo, corrija y vuelva a preparar el pago.',
      filas: [
        ['Proveedor', p?.nombre || ''],
        ['Factura', pg.factura],
        ['Valor', pesos(pg.valor)],
        ['Motivo', motivo],
        ['Devuelto por', s.nombre],
      ],
      boton: 'Abrir el pago',
      query: `?ppago=${pg.id}`,
      alerta: true,
    })
    return null
  },

  /** Anula un pago sin hacer: por aprobar (para corregir) o aprobado que ya no se hará (por ejemplo, la cuenta cambió). */
  async prov_anular_pago(s, b) {
    exigir(s, PREPARAN, 'anular pagos')
    const pg = await pagoOError(b.id)
    if (pg.estado !== 'por_aprobar' && pg.estado !== 'aprobado') throw new UserError('Solo se anula un pago que no se ha hecho.')
    const motivo = String(b.motivo || '').trim()
    if (pg.estado === 'aprobado' && !motivo) throw new UserError('El pago ya estaba aprobado: escriba por qué se anula.')
    await P.actualizarPagoProveedor(pg.id, { estado: 'anulado', motivo_rechazo: motivo.slice(0, 500) })
    await ev(s, { proveedor_id: pg.proveedor_id, prov_pago_id: pg.id, accion: 'prov_pago_anulado', detalle: `Pago #${pg.id} anulado${motivo ? `: ${motivo}` : ''}` })
    return null
  },

  async prov_registrar_pago(s, b) {
    exigir(s, PREPARAN, 'registrar pagos')
    const pg = await pagoOError(b.id)
    if (pg.estado !== 'aprobado') throw new UserError('Solo se registra un pago aprobado por Gerencia.')
    const ctx = await contexto()
    const control = controlDe(aControl(pg), { ...ctx, otros: ctx.otros.filter((x) => x.id !== pg.id) })
    const marcados: string[] = Array.isArray(b.verificacion) ? b.verificacion.map(String) : []
    if (!pasosCompletos(control.pasos, marcados)) throw new UserError('Marque todos los pasos de la lista de verificación antes de registrar el pago.')
    if (!control.listoParaPagar) throw new UserError(`El control antes de pagar no está en verde: ${control.chequeos.filter((c) => c.ok !== true).map((c) => c.detalle).join(' ')}`)
    if (!pg.comprobante_ruta) throw new UserError('Suba el comprobante del banco de este pago.')
    await P.actualizarPagoProveedor(pg.id, { estado: 'pagado', pagado_at: new Date().toISOString(), verificacion: marcados })
    const p = await P.leerProveedor(pg.proveedor_id)
    await ev(s, { proveedor_id: pg.proveedor_id, prov_pago_id: pg.id, accion: 'prov_pago_registrado', detalle: `Pago #${pg.id} a ${p?.nombre}: ${pesos(pg.valor)}, factura ${pg.factura}` })
    const aviso = await enviarAvisoPago(s, pg.id)
    return { aviso }
  },

  /** Reenvía el aviso al proveedor (por ejemplo, después de corregir su correo en la ficha). */
  async prov_reenviar_aviso(s, b) {
    exigir(s, PREPARAN, 'enviar avisos de pago')
    const pg = await pagoOError(b.id)
    if (pg.estado !== 'pagado') throw new UserError('El aviso se envía cuando el pago ya está registrado como hecho.')
    const aviso = await enviarAvisoPago(s, pg.id)
    if (aviso.estado !== 'enviado') throw new UserError(aviso.motivo)
    return { aviso }
  },
}
