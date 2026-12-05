/**
 * Portal de cuentas de cobro: base de datos, archivos, correos y
 * notificaciones. Las reglas puras (asociación a la orden, motivos para
 * Gerencia, permisos) viven en cuentasCobro.ts.
 *
 * Tablas: fin_ordenes_compra, fin_cuentas_cobro, fin_cc_eventos (trazabilidad)
 * y fin_notificaciones (campana del panel). Configuración en fin_config,
 * clave 'cuentasCobro'.
 */
import { createHash } from 'node:crypto'
import { UserError } from '../apiError.ts'
import { asegurarEsquema, cliente } from '../db.ts'
import { borrar, guardar, leer } from './almacen.ts'
import { acuseCuentaCobro, avisoCuentasCobro } from './correo.ts'
import { correosDe, destinos } from './datos.ts'
import { pesos } from './control.ts'
import { normNit } from './pagosProveedor.ts'
import {
  asociarOrden,
  CONFIG_DEFECTO,
  ESTADO_CC_TXT,
  leerConfig,
  limpiarEnvio,
  limpiarOrden,
  listaCorreos,
  motivosGerencia,
  normOrden,
  porRevisar,
  puede,
  radicado,
  ROLES_CC,
  saldoOrden,
  TAMANO_TOTAL_MAXIMO,
  tipoArchivo,
  type AccionCC,
  type ConfigCC,
  type CuentaCobro,
  type EstadoCC,
  type OrdenCompra,
  type ProveedoresConocidos,
} from './cuentasCobro.ts'

export { ROLES_CC }

export interface SesionCC {
  usuario: string
  nombre: string
  rol: string
}

const db = () => cliente()
const ahora = () => new Date().toISOString()
const hoyBogota = () => new Date(Date.now() - 5 * 3600_000).toISOString().slice(0, 10)
const quien = (s: SesionCC) => s.nombre || s.usuario
const CLAVE_CONFIG = 'cuentasCobro'

// ------------------------------------------------------------------ configuración

export async function leerConfigCC(): Promise<ConfigCC> {
  await asegurarEsquema()
  const r = await db().execute({ sql: `SELECT valor FROM fin_config WHERE clave = ?`, args: [CLAVE_CONFIG] })
  const f = r.rows[0] as any
  if (!f) return leerConfig(CONFIG_DEFECTO)
  try {
    return leerConfig(JSON.parse(String(f.valor)))
  } catch {
    return leerConfig(CONFIG_DEFECTO)
  }
}

/**
 * Los correos de Finanzas los escriben Finanzas, Gerencia y el administrador.
 * Los de Gerencia y las reglas (tope y cuándo va a Gerencia) solo Gerencia:
 * quien registra pagos (Finanzas y el administrador) no puede aflojarse sus
 * propios controles ni sacar a Gerencia de los avisos.
 */
async function guardarConfigCC(s: SesionCC, b: any): Promise<void> {
  const actual = await leerConfigCC()
  const nueva: ConfigCC = { ...actual, reglas: { ...actual.reglas } }
  try {
    if (b.correos_finanzas !== undefined) nueva.correos_finanzas = listaCorreos(b.correos_finanzas)
    if (b.correos_gerencia !== undefined) {
      const lista = listaCorreos(b.correos_gerencia)
      if (s.rol !== 'gerencia' && JSON.stringify(lista) !== JSON.stringify(actual.correos_gerencia)) throw new UserError('Los correos de Gerencia los cambia Gerencia.', 403)
      nueva.correos_gerencia = lista
    }
  } catch (e: any) {
    if (e instanceof UserError) throw e
    throw new UserError(e.message)
  }
  if (b.reglas !== undefined) {
    if (s.rol !== 'gerencia') throw new UserError('Las reglas de aprobación las cambia Gerencia.', 403)
    const r = b.reglas || {}
    const crudo = String(r.tope ?? '').replace(/\D/g, '')
    if (!crudo) throw new UserError('Escriba el tope. Si no quiere tope, escriba 0.')
    const tope = Number(crudo)
    if (!Number.isFinite(tope)) throw new UserError('El tope no es un valor válido.')
    nueva.reglas = { tope, sin_orden: !!r.sin_orden, supera_orden: !!r.supera_orden, proveedor_nuevo: !!r.proveedor_nuevo }
  }
  await db().execute({
    sql: `INSERT INTO fin_config (clave, valor, updated_at) VALUES (?, ?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor, updated_at = excluded.updated_at`,
    args: [CLAVE_CONFIG, JSON.stringify(nueva), ahora()],
  })
  const cambios: string[] = []
  if (JSON.stringify(actual.correos_finanzas) !== JSON.stringify(nueva.correos_finanzas)) cambios.push(`correos de Finanzas: ${nueva.correos_finanzas.join(', ') || 'ninguno'}`)
  if (JSON.stringify(actual.correos_gerencia) !== JSON.stringify(nueva.correos_gerencia)) cambios.push(`correos de Gerencia: ${nueva.correos_gerencia.join(', ') || 'ninguno'}`)
  if (JSON.stringify(actual.reglas) !== JSON.stringify(nueva.reglas)) cambios.push(`reglas: tope ${pesos(nueva.reglas.tope)}, sin orden ${nueva.reglas.sin_orden ? 'sí' : 'no'}, supera saldo ${nueva.reglas.supera_orden ? 'sí' : 'no'}, proveedor nuevo ${nueva.reglas.proveedor_nuevo ? 'sí' : 'no'}`)
  if (cambios.length) await evento(null, null, 'config', `Cambió ${cambios.join('; ')}.`, quien(s))
}

async function correosFinanzas(cfg: ConfigCC): Promise<string[]> {
  const extra = await destinos().then((d) => correosDe(d, 'finanzas')).catch(() => [] as string[])
  return [...new Set([...cfg.correos_finanzas, ...extra])]
}

/**
 * A dónde responde quien cobra: solo el correo del área (el que se escribe en
 * Ajustes), no los correos personales de los usuarios de Finanzas. Si el área
 * todavía no tiene correo, a los usuarios, para que la respuesta no se pierda.
 */
async function respuestaA(cfg: ConfigCC): Promise<string[]> {
  return cfg.correos_finanzas.length ? cfg.correos_finanzas : correosFinanzas(cfg)
}

async function correosGerencia(cfg: ConfigCC): Promise<string[]> {
  const extra = await destinos().then((d) => correosDe(d, 'gerencia')).catch(() => [] as string[])
  return [...new Set([...cfg.correos_gerencia, ...extra])]
}

// ------------------------------------------------------------------ lectura

const filaOrden = (f: any): OrdenCompra & { creada_por: string; created_at: string } => ({
  id: Number(f.id),
  numero: String(f.numero),
  nit: String(f.nit),
  proveedor: String(f.proveedor),
  concepto: String(f.concepto),
  valor: Number(f.valor),
  fecha: String(f.fecha),
  estado: String(f.estado) as OrdenCompra['estado'],
  creada_por: String(f.creada_por),
  creada_rol: String(f.creada_rol ?? ''),
  created_at: String(f.created_at),
})

const filaCuenta = (f: any) => ({
  id: Number(f.id),
  estado: String(f.estado) as EstadoCC,
  tipo_persona: String(f.tipo_persona) as CuentaCobro['tipo_persona'],
  nombre: String(f.nombre),
  documento: String(f.documento),
  correo: String(f.correo),
  telefono: String(f.telefono),
  numero: String(f.numero),
  fecha: String(f.fecha),
  concepto: String(f.concepto),
  valor: Number(f.valor),
  orden_numero: String(f.orden_numero),
  orden_id: f.orden_id == null ? null : Number(f.orden_id),
  asociacion: String(f.asociacion),
  asociacion_nota: String(f.asociacion_nota),
  archivo_nombre: String(f.archivo_nombre),
  archivo_hash: String(f.archivo_hash),
  anexo_nombre: String(f.anexo_nombre),
  motivos_envio: (() => {
    try {
      return JSON.parse(String(f.motivos || '[]')) as string[]
    } catch {
      return []
    }
  })(),
  acuse_estado: String(f.acuse_estado),
  enviada_por: String(f.enviada_por),
  decidida_por: String(f.decidida_por),
  decision_nota: String(f.decision_nota),
  pagada_por: String(f.pagada_por),
  pago_fecha: String(f.pago_fecha),
  pago_referencia: String(f.pago_referencia),
  comprobante_nombre: String(f.comprobante_nombre),
  rechazo_motivo: String(f.rechazo_motivo),
  created_at: String(f.created_at),
  updated_at: String(f.updated_at),
})
type FilaCuenta = ReturnType<typeof filaCuenta>

async function ordenes() {
  const r = await db().execute(`SELECT * FROM fin_ordenes_compra ORDER BY id DESC`)
  return r.rows.map(filaOrden)
}

async function cuentas(): Promise<FilaCuenta[]> {
  const r = await db().execute(`SELECT * FROM fin_cuentas_cobro ORDER BY id DESC`)
  return r.rows.map(filaCuenta)
}

async function cuenta(id: number): Promise<FilaCuenta> {
  const r = await db().execute({ sql: `SELECT * FROM fin_cuentas_cobro WHERE id = ?`, args: [id] })
  if (!r.rows[0]) throw new UserError('No se encontró la cuenta de cobro.', 404)
  return filaCuenta(r.rows[0])
}

const filaEvento = (f: any) => ({
  id: Number(f.id),
  cuenta_id: f.cuenta_id == null ? null : Number(f.cuenta_id),
  orden_id: f.orden_id == null ? null : Number(f.orden_id),
  accion: String(f.accion),
  detalle: String(f.detalle),
  por: String(f.por),
  created_at: String(f.created_at),
})

/**
 * Historial completo de una cuenta, en orden. Se pide aparte al abrirla: así
 * ninguna cuenta vieja pierde su historial por un límite de la carga general.
 */
export async function eventosCuenta(id: number) {
  await asegurarEsquema()
  const r = await db().execute({ sql: `SELECT * FROM fin_cc_eventos WHERE cuenta_id = ? ORDER BY id ASC`, args: [id] })
  return (r.rows as any[]).map(filaEvento)
}

async function evento(cuentaId: number | null, ordenId: number | null, accion: string, detalle: string, por: string) {
  await db().execute({
    sql: `INSERT INTO fin_cc_eventos (cuenta_id, orden_id, accion, detalle, por, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    args: [cuentaId, ordenId, accion, detalle.slice(0, 1000), por, ahora()],
  })
}

/** ¿El proveedor tiene una cuenta bancaria verificada en Pagos a proveedores? null = no está registrado. */
async function cuentasBancarias(): Promise<Map<string, boolean>> {
  const r = await db().execute(
    `SELECT p.nit, MAX(CASE WHEN c.estado = 'verificada' THEN 1 ELSE 0 END) AS ok FROM fin_proveedores p LEFT JOIN fin_prov_cuentas c ON c.proveedor_id = p.id GROUP BY p.nit`,
  )
  return new Map((r.rows as any[]).map((f) => [normNit(f.nit), !!Number(f.ok)]))
}

/** Lo que Pagos a proveedores sabe de cada NIT: si ya se le pagó y sus correos. */
async function proveedoresConocidos(): Promise<ProveedoresConocidos> {
  const [pag, cor] = await Promise.all([
    db().execute(`SELECT DISTINCT p.nit FROM fin_prov_pagos g JOIN fin_proveedores p ON p.id = g.proveedor_id WHERE g.estado = 'pagado'`),
    db().execute(`SELECT nit, correo FROM fin_proveedores WHERE correo <> ''`),
  ])
  const correos = new Map<string, Set<string>>()
  for (const f of cor.rows as any[]) {
    const nit = normNit(String(f.nit))
    for (const c of String(f.correo).toLowerCase().split(/[\s,;]+/).filter(Boolean)) {
      if (!correos.has(nit)) correos.set(nit, new Set())
      correos.get(nit)!.add(c)
    }
  }
  return { nitsPagados: new Set((pag.rows as any[]).map((f) => normNit(String(f.nit)))), correos }
}

export async function estadoCC(s: SesionCC) {
  await asegurarEsquema()
  const [cfg, os, cs, ev, bancos, conocidos] = await Promise.all([
    leerConfigCC(),
    ordenes(),
    cuentas(),
    // Solo lo que no es de una cuenta (órdenes y ajustes); el de cada cuenta lo trae eventosCuenta().
    db().execute(`SELECT * FROM fin_cc_eventos WHERE cuenta_id IS NULL ORDER BY id DESC`),
    cuentasBancarias(),
    proveedoresConocidos(),
  ])
  const eventos = (ev.rows as any[]).map(filaEvento)
  const vistaCuentas = cs.map((c) => {
    const motivos = motivosGerencia(c, cs, os, cfg.reglas, conocidos)
    const orden = c.orden_id ? os.find((o) => o.id === c.orden_id) : undefined
    const sug = !c.orden_id ? asociarOrden(c, os, cs) : null
    return {
      ...c,
      radicado: radicado(c.id, c.created_at),
      estado_txt: ESTADO_CC_TXT[c.estado] ?? c.estado,
      orden: orden ? { id: orden.id, numero: orden.numero, valor: orden.valor, estado: orden.estado, saldo: saldoOrden(orden, cs, c.id) } : null,
      candidatas: sug ? os.filter((o) => o.estado === 'abierta' && normNit(o.nit) === normNit(c.documento)).map((o) => ({ id: o.id, numero: o.numero, saldo: saldoOrden(o, cs, c.id) })) : [],
      motivos,
      cuenta_bancaria: bancos.has(normNit(c.documento)) ? bancos.get(normNit(c.documento))! : null,
      puede: Object.fromEntries((['asociar', 'enviar_gerencia', 'aprobar', 'devolver', 'pagar', 'rechazar'] as AccionCC[]).map((a) => [a, puede(a, s.rol, c, motivos).ok])),
    }
  })
  const vistaOrdenes = os.map((o) => {
    const suyas = cs.filter((c) => c.orden_id === o.id)
    const pagado = suyas.filter((c) => c.estado === 'pagada').reduce((a, c) => a + c.valor, 0)
    return {
      ...o,
      saldo: saldoOrden(o, cs),
      por_revisar: porRevisar(o.id, cs),
      pagado,
      cuentas: suyas.map((c) => ({ id: c.id, radicado: radicado(c.id, c.created_at), valor: c.valor, estado: c.estado, estado_txt: ESTADO_CC_TXT[c.estado] })),
      eventos: eventos.filter((e) => e.orden_id === o.id).reverse(),
    }
  })
  return {
    yo: { usuario: s.usuario, rol: s.rol },
    config: cfg,
    falta_correo: !cfg.correos_finanzas.length,
    puedeReglas: s.rol === 'gerencia',
    puedePreparar: s.rol === 'finanzas' || s.rol === 'admin',
    cuentas: vistaCuentas,
    ordenes: vistaOrdenes,
    bitacora: eventos.filter((e) => e.cuenta_id == null && e.orden_id == null).slice(0, 30),
  }
}

// ------------------------------------------------------------------ notificaciones del panel

async function notificar(rol: 'finanzas' | 'gerencia', titulo: string, detalle: string, enlace: string) {
  const r = await db().execute({ sql: `SELECT username FROM users WHERE active = 1 AND role = ?`, args: [rol] })
  const ts = ahora()
  for (const f of r.rows as any[]) {
    await db().execute({
      sql: `INSERT INTO fin_notificaciones (usuario, titulo, detalle, enlace, leida, created_at) VALUES (?, ?, ?, ?, 0, ?)`,
      args: [String(f.username), titulo.slice(0, 200), detalle.slice(0, 500), enlace, ts],
    })
  }
}

export async function notificacionesDe(usuario: string) {
  await asegurarEsquema()
  const [lista, n] = await Promise.all([
    db().execute({ sql: `SELECT * FROM fin_notificaciones WHERE usuario = ? ORDER BY id DESC LIMIT 30`, args: [usuario] }),
    db().execute({ sql: `SELECT COUNT(*) AS n FROM fin_notificaciones WHERE usuario = ? AND leida = 0`, args: [usuario] }),
  ])
  return {
    sinLeer: Number((n.rows[0] as any)?.n || 0),
    lista: (lista.rows as any[]).map((f) => ({ id: Number(f.id), titulo: String(f.titulo), detalle: String(f.detalle), enlace: String(f.enlace), leida: !!Number(f.leida), created_at: String(f.created_at) })),
  }
}

export async function marcarLeidas(usuario: string, id?: number) {
  await asegurarEsquema()
  if (id) await db().execute({ sql: `UPDATE fin_notificaciones SET leida = 1 WHERE usuario = ? AND id = ?`, args: [usuario, id] })
  else await db().execute({ sql: `UPDATE fin_notificaciones SET leida = 1 WHERE usuario = ? AND leida = 0`, args: [usuario] })
  return notificacionesDe(usuario)
}

/** Cuentas que esperan a este rol: Finanzas (por revisar, aprobadas, devueltas) o Gerencia (en aprobación). */
export async function pendientesDeRol(rol: string): Promise<number> {
  await asegurarEsquema()
  const estados = rol === 'gerencia' ? ['por_aprobar'] : ['recibida', 'aprobada', 'devuelta']
  const r = await db().execute({ sql: `SELECT COUNT(*) AS n FROM fin_cuentas_cobro WHERE estado IN (${estados.map(() => '?').join(',')})`, args: estados })
  return Number((r.rows[0] as any)?.n || 0)
}

// ------------------------------------------------------------------ recepción pública

/**
 * Límites del formulario público contados en la base, no en la memoria del
 * servidor: Vercel corre varias copias y cada una lleva su propia cuenta, así
 * que el límite en memoria solo frena a quien cae siempre en la misma. Cada
 * envío dispara una constancia al correo que se escriba: sin esto, un robot
 * podría usar el portal para mandar correos a terceros con el nombre de Ekosolv.
 */
export const LIMITES_PUBLICOS = { porIpHora: 6, porCorreoDia: 10, totalHora: 40 }

async function limitesPublicos(ip: string, correo: string) {
  const hace = (ms: number) => new Date(Date.now() - ms).toISOString()
  const hora = hace(3600_000)
  const r = await db().execute({
    sql: `SELECT
            SUM(CASE WHEN ip = ? AND created_at > ? THEN 1 ELSE 0 END) AS ip,
            SUM(CASE WHEN correo = ? THEN 1 ELSE 0 END) AS correo,
            SUM(CASE WHEN created_at > ? THEN 1 ELSE 0 END) AS total
          FROM fin_cuentas_cobro WHERE created_at > ?`,
    args: [ip.slice(0, 60), hora, correo, hora, hace(24 * 3600_000)],
  })
  const f = (r.rows[0] || {}) as any
  if (Number(f.ip || 0) >= LIMITES_PUBLICOS.porIpHora) throw new UserError('Ha enviado varias cuentas seguidas. Intente de nuevo en una hora.', 429)
  if (Number(f.correo || 0) >= LIMITES_PUBLICOS.porCorreoDia) throw new UserError('Este correo ya envió varias cuentas hoy. Si necesita enviar más, escríbale a Finanzas.', 429)
  if (Number(f.total || 0) >= LIMITES_PUBLICOS.totalHora) {
    console.error('[cuentas-cobro] tope global de envíos por hora alcanzado')
    throw new UserError('El portal está recibiendo muchas cuentas en este momento. Intente de nuevo en una hora.', 429)
  }
}

export interface ArchivoSubido {
  nombre: string
  datos: Uint8Array
}

/**
 * Recibe la cuenta de cobro desde la página pública: valida, guarda el PDF,
 * la ata a su orden y avisa a Finanzas en la campana. Devuelve el radicado y
 * `correos`: la promesa que manda el aviso a Finanzas y la constancia a quien
 * la envió. La API la deja correr después de responder (defer), para que
 * quien envía no espere a Resend.
 */
export async function recibirCuentaPublica(campos: Record<string, unknown>, archivo: ArchivoSubido | null, anexo: ArchivoSubido | null, ip: string) {
  await asegurarEsquema()
  let e
  try {
    e = limpiarEnvio(campos, hoyBogota())
  } catch (err: any) {
    throw new UserError(err.message)
  }
  if (!archivo || !archivo.datos.length) throw new UserError('Adjunte el PDF de la cuenta de cobro.')
  await limitesPublicos(ip, e.correo)
  const total = archivo.datos.length + (anexo?.datos.length || 0)
  if (total > TAMANO_TOTAL_MAXIMO) throw new UserError('Los archivos pesan más de 4 MB entre los dos. Reduzca el tamaño del PDF o envíe el anexo aparte.')
  const mime = tipoArchivo(archivo.datos)
  if (!mime) throw new UserError('La cuenta de cobro debe ser un PDF, JPG o PNG.')
  const mimeAnexo = anexo && anexo.datos.length ? tipoArchivo(anexo.datos) : null
  if (anexo && anexo.datos.length && !mimeAnexo) throw new UserError('El anexo debe ser un PDF, JPG o PNG.')

  const hash = createHash('sha256').update(archivo.datos).digest('hex')
  const carpeta = `cuentas-cobro/${e.documento}`
  const ruta = await guardar(carpeta, archivo.nombre, archivo.datos, mime)
  const rutaAnexo = anexo && mimeAnexo ? await guardar(carpeta, anexo.nombre, anexo.datos, mimeAnexo) : ''
  const ts = ahora()
  const ins = await db().execute({
    sql: `INSERT INTO fin_cuentas_cobro (estado, tipo_persona, nombre, documento, correo, telefono, numero, fecha, concepto, valor, orden_numero, archivo_ruta, archivo_nombre, archivo_mime, archivo_hash, anexo_ruta, anexo_nombre, anexo_mime, ip, created_at, updated_at)
          VALUES ('recibida', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      e.tipo_persona, e.nombre, e.documento, e.correo, e.telefono, e.numero, e.fecha, e.concepto, e.valor, e.orden_numero,
      ruta, archivo.nombre.slice(0, 200), mime, hash,
      rutaAnexo, rutaAnexo ? anexo!.nombre.slice(0, 200) : '', mimeAnexo || '',
      ip.slice(0, 60), ts, ts,
    ],
  })
  const id = Number(ins.lastInsertRowid)
  const rad = radicado(id, ts)
  await evento(id, null, 'recibida', `Llegó por el portal: ${e.nombre} (${e.documento}), cuenta ${e.numero} por ${pesos(e.valor)}.`, e.nombre)

  // Atarla a su orden de compra.
  const [os, cs] = await Promise.all([ordenes(), cuentas()])
  const yo = cs.find((c) => c.id === id)!
  const a = asociarOrden(yo, os, cs)
  if (a.orden_id) {
    await db().execute({ sql: `UPDATE fin_cuentas_cobro SET orden_id = ?, asociacion = ?, asociacion_nota = ? WHERE id = ?`, args: [a.orden_id, a.asociacion, a.nota, id] })
    await evento(id, a.orden_id, 'asociada', a.nota, 'Sistema')
  } else {
    await db().execute({ sql: `UPDATE fin_cuentas_cobro SET asociacion_nota = ? WHERE id = ?`, args: [a.nota, id] })
    await evento(id, null, 'sin_orden', a.nota, 'Sistema')
  }
  const orden = a.orden_id ? os.find((o) => o.id === a.orden_id) : null

  // Aviso a Finanzas en la campana (enseguida) y por correo (después de responder).
  const titulo = `Cuenta de cobro ${rad}: ${e.nombre}`
  const detalle = `${pesos(e.valor)}. ${orden ? `Orden ${orden.numero}.` : 'Sin orden de compra.'}`
  await notificar('finanzas', titulo, detalle, `/admin/finanzas/cuentas-cobro?cc=${id}`)
  return { radicado: rad, correos: correosRecepcion(id, rad, ts, e, orden?.numero ?? null, a.nota) }
}

async function correosRecepcion(id: number, rad: string, ts: string, e: ReturnType<typeof limpiarEnvio>, ordenNumero: string | null, nota: string) {
  const cfg = await leerConfigCC()
  const orden = ordenNumero ? { numero: ordenNumero } : null
  const a = { nota }
  const para = await correosFinanzas(cfg)
  const aviso = await avisoCuentasCobro({
    to: para,
    asunto: `Nueva cuenta de cobro ${rad}: ${e.nombre} (${pesos(e.valor)})`,
    titulo: 'Llegó una cuenta de cobro',
    intro: orden ? `El sistema la ató a la orden de compra ${orden.numero}.` : `No se pudo atar a una orden de compra. ${a.nota}`,
    filas: [
      ['Radicado', rad],
      ['Quién cobra', `${e.nombre} (${e.tipo_persona === 'juridica' ? 'NIT' : 'C.C.'} ${e.documento})`],
      ['Cuenta de cobro', e.numero],
      ['Fecha', e.fecha],
      ['Valor', pesos(e.valor)],
      ['Concepto', e.concepto],
      ['Orden de compra', orden ? orden.numero : 'Sin asociar'],
    ],
    boton: 'Revisar la cuenta',
    query: `?cc=${id}`,
    alerta: !orden,
  })
  await evento(id, null, 'aviso_finanzas', aviso.enviado ? `Correo a Finanzas: ${para.join(', ')}.` : `No salió el correo a Finanzas (${aviso.motivo}).`, 'Sistema')

  // Constancia a quien la envió.
  const acuse = await acuseCuentaCobro({
    to: e.correo,
    replyTo: await respuestaA(cfg),
    radicado: rad,
    filas: [
      ['Cuenta de cobro', e.numero],
      ['Fecha', e.fecha],
      ['Valor', pesos(e.valor)],
      ['Recibida', new Date(ts).toLocaleString('es-CO', { timeZone: 'America/Bogota', dateStyle: 'long', timeStyle: 'short' })],
    ],
  })
  await db().execute({ sql: `UPDATE fin_cuentas_cobro SET acuse_estado = ? WHERE id = ?`, args: [acuse.enviado ? 'enviado' : `fallido:${acuse.motivo || ''}`, id] })
  await evento(id, null, 'acuse', acuse.enviado ? `Constancia de recibo enviada a ${e.correo}.` : `No salió la constancia a ${e.correo} (${acuse.motivo}).`, 'Sistema')
  return { acuse: acuse.enviado }
}

// ------------------------------------------------------------------ acciones del panel

/** Cambia el estado solo si sigue en el esperado (dos personas a la vez no pisan la decisión de la otra). */
async function cambiarEstado(id: number, de: EstadoCC[], a: EstadoCC, sets: Record<string, unknown>) {
  const cols = Object.keys(sets)
  const r = await db().execute({
    sql: `UPDATE fin_cuentas_cobro SET estado = ?, ${cols.map((c) => `${c} = ?`).join(', ')}${cols.length ? ', ' : ''}updated_at = ? WHERE id = ? AND estado IN (${de.map(() => '?').join(',')})`,
    args: [a, ...cols.map((c) => sets[c] as any), ahora(), id, ...de],
  })
  if (!r.rowsAffected) throw new UserError('La cuenta cambió mientras la revisaba. Recargue la página.', 409)
}

async function contexto(id: number, s: SesionCC, accion: AccionCC) {
  const [cfg, os, cs, conocidos] = await Promise.all([leerConfigCC(), ordenes(), cuentas(), proveedoresConocidos()])
  const c = cs.find((x) => x.id === id)
  if (!c) throw new UserError('No se encontró la cuenta de cobro.', 404)
  const motivos = motivosGerencia(c, cs, os, cfg.reglas, conocidos)
  const v = puede(accion, s.rol, c, motivos)
  if (v.ok === false) throw new UserError(v.motivo, 403)
  return { cfg, os, cs, c, motivos, rad: radicado(c.id, c.created_at) }
}

/** Vuelve a intentar atar a sus órdenes las cuentas pendientes de un NIT (al crear o reabrir una orden). */
async function reasociarPendientes(nit: string) {
  const [os, cs] = await Promise.all([ordenes(), cuentas()])
  for (const c of cs.filter((x) => !x.orden_id && ['recibida', 'devuelta'].includes(x.estado) && normNit(x.documento) === normNit(nit))) {
    const a = asociarOrden(c, os, cs)
    if (!a.orden_id) continue
    await db().execute({ sql: `UPDATE fin_cuentas_cobro SET orden_id = ?, asociacion = ?, asociacion_nota = ?, updated_at = ? WHERE id = ? AND orden_id IS NULL`, args: [a.orden_id, a.asociacion, a.nota, ahora(), c.id] })
    await evento(c.id, a.orden_id, 'asociada', a.nota, 'Sistema')
    c.orden_id = a.orden_id
  }
}

export async function ejecutarCC(s: SesionCC, accion: string, b: any) {
  await asegurarEsquema()
  if (!(ROLES_CC as readonly string[]).includes(s.rol)) throw new UserError('Su rol no tiene acceso a las cuentas de cobro.', 403)
  const id = Number(b?.id)
  const nota = String(b?.nota ?? '').trim().slice(0, 600)

  switch (accion) {
    case 'guardar_config':
      return guardarConfigCC(s, b)

    case 'crear_orden': {
      if (!['finanzas', 'admin', 'gerencia'].includes(s.rol)) throw new UserError('Su rol no crea órdenes de compra.', 403)
      let o
      try {
        o = limpiarOrden(b, hoyBogota())
      } catch (e: any) {
        throw new UserError(e.message)
      }
      // Fecha de pago (alerta de falta de caja): opcional; vacía = fecha de la orden más el plazo configurado.
      const fechaPago = String(b?.fecha_pago ?? '').trim()
      if (fechaPago && (!/^\d{4}-\d{2}-\d{2}$/.test(fechaPago) || fechaPago < o.fecha)) throw new UserError('La fecha de pago no puede ser anterior a la fecha de la orden.')
      const ya = await db().execute({ sql: `SELECT id FROM fin_ordenes_compra WHERE numero_norm = ?`, args: [normOrden(o.numero)] })
      if (ya.rows[0]) throw new UserError(`Ya existe una orden con el número ${o.numero}.`)
      const ts = ahora()
      const r = await db().execute({
        sql: `INSERT INTO fin_ordenes_compra (numero, numero_norm, nit, proveedor, concepto, valor, fecha, fecha_pago, estado, creada_por, creada_rol, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'abierta', ?, ?, ?, ?)`,
        args: [o.numero, normOrden(o.numero), o.nit, o.proveedor, o.concepto, o.valor, o.fecha, fechaPago, quien(s), s.rol, ts, ts],
      })
      const oid = Number(r.lastInsertRowid)
      await evento(null, oid, 'orden_creada', `Orden ${o.numero} para ${o.proveedor} (${o.nit}) por ${pesos(o.valor)}${fechaPago ? `, se paga el ${fechaPago}` : ''}.`, quien(s))
      await reasociarPendientes(o.nit)
      return { id: oid }
    }

    case 'estado_orden': {
      if (!['finanzas', 'admin', 'gerencia'].includes(s.rol)) throw new UserError('Su rol no cambia órdenes de compra.', 403)
      const estado = String(b?.estado)
      if (!['abierta', 'cerrada', 'anulada'].includes(estado)) throw new UserError('Estado de orden no válido.')
      const r = await db().execute({ sql: `SELECT * FROM fin_ordenes_compra WHERE id = ?`, args: [id] })
      const o = r.rows[0] ? filaOrden(r.rows[0]) : null
      if (!o) throw new UserError('No se encontró la orden.', 404)
      if (o.estado === estado) return null
      if (estado === 'anulada') {
        const vivas = await db().execute({ sql: `SELECT COUNT(*) AS n FROM fin_cuentas_cobro WHERE orden_id = ? AND estado NOT IN ('rechazada')`, args: [id] })
        if (Number((vivas.rows[0] as any).n)) throw new UserError('La orden tiene cuentas de cobro asociadas: ciérrela en vez de anularla, o cambie primero esas cuentas de orden.')
        if (nota.length < 5) throw new UserError('Escriba por qué se anula la orden.')
      }
      await db().execute({ sql: `UPDATE fin_ordenes_compra SET estado = ?, updated_at = ? WHERE id = ?`, args: [estado, ahora(), id] })
      const verbo = { abierta: 'Reabrió', cerrada: 'Cerró', anulada: 'Anuló' }[estado as 'abierta']
      await evento(null, id, `orden_${estado}`, `${verbo} la orden ${o.numero}.${nota ? ` ${nota}` : ''}`, quien(s))
      if (estado === 'abierta') await reasociarPendientes(o.nit)
      return null
    }

    case 'asociar': {
      const { c, os, cs } = await contexto(id, s, 'asociar')
      const ordenId = b?.orden_id ? Number(b.orden_id) : null
      if (ordenId) {
        const o = os.find((x) => x.id === ordenId)
        if (!o || o.estado !== 'abierta') throw new UserError('Esa orden no está abierta.')
        if (normNit(o.nit) !== normNit(c.documento)) throw new UserError('La orden es de otro proveedor (otro NIT): no se puede atar a esta cuenta.')
        const saldo = saldoOrden(o, cs, c.id)
        const u = await db().execute({ sql: `UPDATE fin_cuentas_cobro SET orden_id = ?, asociacion = 'manual', asociacion_nota = ?, updated_at = ? WHERE id = ? AND estado IN ('recibida', 'devuelta')`, args: [o.id, `Atada a mano a la orden ${o.numero}.`, ahora(), c.id] })
        if (!u.rowsAffected) throw new UserError('La cuenta cambió mientras la revisaba. Recargue la página.', 409)
        await evento(c.id, o.id, 'asociada', `Atada a mano a la orden ${o.numero} (saldo ${pesos(saldo)}).${nota ? ` ${nota}` : ''}`, quien(s))
      } else {
        if (!c.orden_id) return null
        const antes = os.find((x) => x.id === c.orden_id)
        const u = await db().execute({ sql: `UPDATE fin_cuentas_cobro SET orden_id = NULL, asociacion = '', asociacion_nota = ?, updated_at = ? WHERE id = ? AND estado IN ('recibida', 'devuelta')`, args: ['Se quitó la orden a mano.', ahora(), c.id] })
        if (!u.rowsAffected) throw new UserError('La cuenta cambió mientras la revisaba. Recargue la página.', 409)
        await evento(c.id, c.orden_id, 'desasociada', `Se quitó la orden ${antes?.numero ?? ''}.${nota ? ` ${nota}` : ''}`, quien(s))
      }
      return null
    }

    case 'enviar_gerencia': {
      const { c, cfg, motivos, rad } = await contexto(id, s, 'enviar_gerencia')
      const textos = motivos.map((m) => m.texto)
      if (!textos.length && nota.length < 5) throw new UserError('Ninguna regla la manda a Gerencia: escriba por qué quiere su visto bueno.')
      await cambiarEstado(c.id, ['recibida', 'devuelta'], 'por_aprobar', { motivos: JSON.stringify(nota ? [...textos, `Nota de Finanzas: ${nota}`] : textos), enviada_por: quien(s), decidida_por: '', decision_nota: '' })
      await evento(c.id, c.orden_id, 'enviada_gerencia', `Enviada a Gerencia. ${textos.join(' ')}${nota ? ` Nota: ${nota}` : ''}`.trim(), quien(s))
      await notificar('gerencia', `Pago por aprobar: ${rad}`, `${c.nombre}, ${pesos(c.valor)}. ${textos[0] ?? nota}`, `/admin/finanzas/cuentas-cobro?cc=${c.id}`)
      const para = await correosGerencia(cfg)
      const r = await avisoCuentasCobro({
        to: para,
        asunto: `Pago por aprobar: cuenta de cobro ${rad} (${pesos(c.valor)})`,
        titulo: 'Una cuenta de cobro espera su visto bueno',
        intro: 'Finanzas la revisó y, por las reglas de pago, necesita su aprobación antes de pagarse.',
        filas: [
          ['Radicado', rad],
          ['Quién cobra', `${c.nombre} (${c.documento})`],
          ['Valor', pesos(c.valor)],
          ['Concepto', c.concepto],
          ['Por qué va a Gerencia', textos.join(' ')],
          ['Nota de Finanzas', nota],
          ['Enviada por', quien(s)],
        ],
        boton: 'Revisar y decidir',
        query: `?cc=${c.id}`,
      })
      await evento(c.id, null, 'aviso_gerencia', r.enviado ? `Correo a Gerencia: ${para.join(', ')}.` : `No salió el correo a Gerencia (${r.motivo}).`, 'Sistema')
      return null
    }

    case 'aprobar':
    case 'devolver': {
      const { c, cfg, rad } = await contexto(id, s, accion)
      const aprobado = accion === 'aprobar'
      if (!aprobado && nota.length < 5) throw new UserError('Escriba por qué la devuelve, para que Finanzas sepa qué corregir.')
      await cambiarEstado(c.id, ['por_aprobar'], aprobado ? 'aprobada' : 'devuelta', { decidida_por: quien(s), decision_nota: nota })
      await evento(c.id, c.orden_id, aprobado ? 'aprobada' : 'devuelta', `${aprobado ? 'Gerencia aprobó el pago' : 'Gerencia devolvió la cuenta'}.${nota ? ` ${nota}` : ''}`, quien(s))
      await notificar('finanzas', aprobado ? `Gerencia aprobó ${rad}` : `Gerencia devolvió ${rad}`, aprobado ? `Ya puede pagar ${pesos(c.valor)} a ${c.nombre}.` : nota, `/admin/finanzas/cuentas-cobro?cc=${c.id}`)
      const para = await correosFinanzas(cfg)
      const r = await avisoCuentasCobro({
        to: para,
        asunto: `${aprobado ? 'Pago aprobado' : 'Cuenta devuelta'}: ${rad} (${pesos(c.valor)})`,
        titulo: aprobado ? 'Gerencia aprobó el pago' : 'Gerencia devolvió la cuenta de cobro',
        intro: aprobado ? 'Ya puede pagarla en el banco y registrar el pago en el panel.' : 'Revise el motivo, corrija y vuelva a enviarla, o recházela.',
        filas: [
          ['Radicado', rad],
          ['Quién cobra', c.nombre],
          ['Valor', pesos(c.valor)],
          [aprobado ? 'Aprobada por' : 'Devuelta por', quien(s)],
          ['Nota', nota],
        ],
        boton: aprobado ? 'Registrar el pago' : 'Abrir la cuenta',
        query: `?cc=${c.id}`,
        alerta: !aprobado,
      })
      await evento(c.id, null, 'aviso_finanzas', r.enviado ? `Correo a Finanzas: ${para.join(', ')}.` : `No salió el correo a Finanzas (${r.motivo}).`, 'Sistema')
      return null
    }

    case 'rechazar': {
      const { c, cfg, rad } = await contexto(id, s, 'rechazar')
      if (nota.length < 5) throw new UserError('Escriba por qué se rechaza la cuenta de cobro.')
      await cambiarEstado(c.id, ['recibida', 'devuelta', 'aprobada'], 'rechazada', { rechazo_motivo: nota })
      await evento(c.id, c.orden_id, 'rechazada', `Rechazada: ${nota}`, quien(s))
      // Gerencia ya la había aprobado: que sepa que no se va a pagar.
      if (c.estado === 'aprobada') {
        await notificar('gerencia', `No se pagará ${rad}`, `Finanzas rechazó la cuenta que usted aprobó: ${nota}`, `/admin/finanzas/cuentas-cobro?cc=${c.id}`)
        const para = await correosGerencia(cfg)
        const r = await avisoCuentasCobro({
          to: para,
          asunto: `Cuenta rechazada después de aprobada: ${rad} (${pesos(c.valor)})`,
          titulo: 'Finanzas rechazó una cuenta que Gerencia había aprobado',
          intro: 'No se va a pagar. Este es el motivo que dejó Finanzas.',
          filas: [
            ['Radicado', rad],
            ['Quién cobra', `${c.nombre} (${c.documento})`],
            ['Valor', pesos(c.valor)],
            ['Aprobada por', c.decidida_por],
            ['Rechazada por', quien(s)],
            ['Motivo', nota],
          ],
          boton: 'Ver la cuenta',
          query: `?cc=${c.id}`,
          alerta: true,
        })
        await evento(c.id, null, 'aviso_gerencia', r.enviado ? `Correo a Gerencia: ${para.join(', ')}.` : `No salió el correo a Gerencia (${r.motivo}).`, 'Sistema')
      }
      // Lo que esta cuenta ocupaba en la orden queda libre: las pendientes del mismo NIT vuelven a intentar atarse.
      await reasociarPendientes(c.documento)
      return null
    }

    case 'reenviar_acuse': {
      if (!['finanzas', 'admin'].includes(s.rol)) throw new UserError('Solo Finanzas reenvía la constancia.', 403)
      const c = await cuenta(id)
      const rad = radicado(c.id, c.created_at)
      const r = await acuseCuentaCobro({ to: c.correo, replyTo: await respuestaA(await leerConfigCC()), radicado: rad, filas: [['Cuenta de cobro', c.numero], ['Fecha', c.fecha], ['Valor', pesos(c.valor)]] })
      await db().execute({ sql: `UPDATE fin_cuentas_cobro SET acuse_estado = ? WHERE id = ?`, args: [r.enviado ? 'enviado' : `fallido:${r.motivo || ''}`, id] })
      await evento(id, null, 'acuse', r.enviado ? `Constancia reenviada a ${c.correo}.` : `No salió la constancia a ${c.correo} (${r.motivo}).`, quien(s))
      if (!r.enviado) throw new UserError('No se pudo enviar el correo. Revise que el correo esté configurado e intente más tarde.')
      return null
    }

    default:
      throw new UserError('Acción desconocida.')
  }
}

/** Finanzas registra el pago hecho en el banco, con la referencia y el comprobante (opcional). */
export async function pagarCC(s: SesionCC, id: number, b: { fecha?: unknown; referencia?: unknown }, comprobante: ArchivoSubido | null) {
  await asegurarEsquema()
  const { c, rad } = await contexto(id, s, 'pagar')
  const fecha = String(b.fecha ?? '')
  const referencia = String(b.referencia ?? '').trim().slice(0, 120)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || fecha > hoyBogota()) throw new UserError('Escriba la fecha en que se hizo el pago (hoy o antes).')
  if (referencia.length < 3) throw new UserError('Escriba la referencia o el número de la transacción del banco.')
  let comp = { ruta: '', nombre: '', mime: '' }
  if (comprobante && comprobante.datos.length) {
    if (comprobante.datos.length > TAMANO_TOTAL_MAXIMO) throw new UserError('El comprobante pesa más de 4 MB.')
    const mime = tipoArchivo(comprobante.datos)
    if (!mime) throw new UserError('El comprobante debe ser un PDF, JPG o PNG.')
    comp = { ruta: await guardar(`cuentas-cobro/${c.documento}`, comprobante.nombre, comprobante.datos, mime), nombre: comprobante.nombre.slice(0, 200), mime }
  }
  try {
    await cambiarEstado(c.id, ['recibida', 'aprobada'], 'pagada', {
      pagada_por: quien(s),
      pago_fecha: fecha,
      pago_referencia: referencia,
      comprobante_ruta: comp.ruta,
      comprobante_nombre: comp.nombre,
      comprobante_mime: comp.mime,
    })
  } catch (err) {
    // El pago no quedó: el comprobante recién subido no puede quedar sin dueño.
    if (comp.ruta) await borrar(comp.ruta)
    throw err
  }
  await evento(c.id, c.orden_id, 'pagada', `Pago registrado: ${pesos(c.valor)} el ${fecha}, referencia ${referencia}${comp.nombre ? ', con comprobante' : ''}.`, quien(s))
  // Si con este pago la orden quedó sin saldo, se avisa en su historial (no se cierra sola).
  if (c.orden_id) {
    const [os, cs] = await Promise.all([ordenes(), cuentas()])
    const o = os.find((x) => x.id === c.orden_id)
    if (o && o.estado === 'abierta' && saldoOrden(o, cs) <= 0) await evento(null, o.id, 'orden_sin_saldo', `La orden ${o.numero} quedó sin saldo con el pago de ${rad}. Ciérrela si ya terminó.`, 'Sistema')
  }
  return null
}

/** Archivo de una cuenta: 'cuenta', 'anexo' o 'comprobante'. Solo por la API del panel. */
export async function archivoCC(id: number, cual: string) {
  await asegurarEsquema()
  const r = await db().execute({ sql: `SELECT * FROM fin_cuentas_cobro WHERE id = ?`, args: [id] })
  const f = r.rows[0] as any
  if (!f) return null
  const col = cual === 'anexo' ? 'anexo' : cual === 'comprobante' ? 'comprobante' : 'archivo'
  const ruta = String(f[`${col}_ruta`] || '')
  if (!ruta) return null
  const datos = await leer(ruta)
  return datos ? { nombre: String(f[`${col}_nombre`]), mime: String(f[`${col}_mime`]), datos } : null
}
