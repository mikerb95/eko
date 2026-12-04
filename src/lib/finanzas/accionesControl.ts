/**
 * Facturas recibidas, DIAN contra Siigo, gastos bancarios y provisiones dentro
 * del panel de Finanzas: estado para la pantalla y acciones con sus permisos.
 * Las reglas están en los módulos puros (facturaXml, dian, gastosBancarios,
 * provisiones).
 *
 * Permisos:
 * - Finanzas (y el admin técnico): sube facturas, listados de la DIAN y
 *   extractos; maneja la bitácora de diferencias; ajusta las reglas de gastos;
 *   registra el saldo en bancos.
 * - Gerencia: ve todo, comenta las diferencias y ajusta los parámetros de
 *   nómina. No sube archivos ni cierra diferencias: eso es de quien hace el trabajo.
 * - El detalle de provisiones por persona (con salarios) lo ven el admin y
 *   Gerencia; Finanzas ve los totales. Talento Humano es solo del admin.
 */
import { UserError } from '../apiError.ts'
import { hoyEnBogota } from '../agente/diasHabiles.ts'
import { cliente } from '../db.ts'
import { leerEstado as estadoTalento } from '../talento/datos.ts'
import { guardar, leer as leerArchivo, TAMANO_MAXIMO } from './almacen.ts'
import { pesos } from './control.ts'
import * as D from './datos.ts'
import * as C from './datosControl.ts'
import * as P from './datosProveedores.ts'
import { CERRADA, cruzar, ESTADO_DIFERENCIA, leerListadoDian, puedeCambiar, TIPO_DIFERENCIA, type EstadoDiferencia } from './dian.ts'
import { claveFactura, facturasDeArchivo, revisarRecibida } from './facturaXml.ts'
import { BANCOS, clavesMovimientos, esTipo, leerExtracto, limpiarRegla, NOMBRE_CAMPO, TIPOS_GASTO, totales, type CampoExtracto } from './gastosBancarios.ts'
import { acumulado, limpiarParametros, provisionMes, proximosPagos, resumenCaja, type EmpleadoNomina } from './provisiones.ts'
import * as Siigo from './siigo.ts'
import { ArchivoError, leerTabla } from './tabla.ts'
import type { Sesion } from './acciones.ts'

const PREPARAN = ['finanzas', 'admin']
const VEN_SALARIOS = ['admin', 'gerencia']
const exigir = (s: Sesion, roles: string[], que: string) => {
  if (!roles.includes(s.rol)) throw new UserError(`Su rol no puede ${que}.`)
}
const entero = (v: unknown, que: string) => {
  const n = Number(v)
  if (!Number.isInteger(n) || n <= 0) throw new UserError(`${que} no es válido.`)
  return n
}
const esFecha = (s: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))
const ev = (s: Sesion, accion: string, detalle: string) => D.anotarEvento({ accion, detalle, usuario: s.usuario, rol: s.rol })
const masDias = (iso: string, d: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + d * 86400000).toISOString().slice(0, 10)

export interface Archivo {
  nombre: string
  mime: string
  datos: Uint8Array
}

function validarTamano(a: Archivo | null, que: string): Archivo {
  if (!a || !a.datos.byteLength) throw new UserError(`Adjunte ${que}.`)
  if (a.datos.byteLength > TAMANO_MAXIMO) throw new UserError('El archivo pesa más de 4 MB.')
  return a
}

function tabla(a: Archivo): string[][] {
  try {
    return leerTabla(a.nombre, a.datos)
  } catch (e) {
    if (e instanceof ArchivoError) throw new UserError(e.message)
    throw new UserError('No se pudo leer el archivo. Súbalo como Excel (.xlsx) o CSV.')
  }
}

// ------------------------------------------------------------------ estado

async function empleadosNomina(hoy: string): Promise<EmpleadoNomina[]> {
  const t = await estadoTalento(cliente(), hoy)
  const inicioAnio = `${hoy.slice(0, 4)}-01-01`
  return t.personas
    .filter((p) => p.ficha && !(p.ficha.fecha_retiro && p.ficha.fecha_retiro < inicioAnio))
    .map((p) => {
      const saldo = t.saldos[p.usuario_id]
      return {
        id: p.usuario_id,
        nombre: p.nombre,
        salario: p.ficha!.salario,
        tipoContrato: p.ficha!.tipo_contrato,
        ingreso: p.ficha!.fecha_ingreso,
        retiro: p.ficha!.fecha_retiro,
        diasVacaciones: saldo?.aplica && !saldo.sinIngreso ? saldo.saldo : null,
      }
    })
}

async function estadoProvisiones(s: Sesion, hoy: string) {
  const [parametros, saldos, empleados, pagosProv, obligaciones] = await Promise.all([C.leerParametrosNomina(), C.listarSaldos(), empleadosNomina(hoy), P.listarPagosProveedor(), D.listarObligaciones()])
  const mes = hoy.slice(0, 7)
  const delMes = empleados.map((e) => provisionMes(e, parametros, mes))
  const acums = empleados.map((e) => acumulado(e, parametros, hoy))
  const suma = <T,>(xs: readonly T[], k: keyof T) => xs.reduce((a, x) => a + (Number(x[k]) || 0), 0)
  const calculados = delMes.filter((x) => x.aplica)
  const totalesMes = {
    personas: calculados.length,
    salarios: suma(calculados, 'salario'),
    auxilio: suma(calculados, 'auxilio'),
    cesantias: suma(calculados, 'cesantias'),
    intereses: suma(calculados, 'intereses'),
    prima: suma(calculados, 'prima'),
    vacaciones: suma(calculados, 'vacaciones'),
    prestaciones: suma(calculados, 'prestaciones'),
    aportes: suma(calculados, 'aportes'),
  }
  const totalAcumulado = suma(acums, 'total')
  const limite = masDias(hoy, 30)
  const compromisos = [
    ...pagosProv.filter((p) => p.estado === 'aprobado').map((p) => ({ concepto: `Pago aprobado a proveedor #${p.id} (factura ${p.factura})`, valor: p.valor })),
    ...obligaciones
      .filter((o) => o.con_pago && o.valor_borrador && o.vence >= hoy && o.vence <= limite && !['pagado', 'presentado'].includes(o.estado))
      .map((o) => ({ concepto: `${o.concepto} (${o.periodo})`, valor: Number(o.valor_borrador), fecha: o.vence })),
  ]
  const ultimo = saldos[0] ?? null
  const caja = resumenCaja({ saldo: ultimo?.valor ?? null, fechaSaldo: ultimo?.fecha ?? '', provisiones: totalAcumulado, compromisos, hoy })
  const verDetalle = VEN_SALARIOS.includes(s.rol)
  const sinCalcular = delMes.filter((x) => !x.aplica && x.motivo !== 'No trabajó en ese mes.')
  return {
    mes,
    parametros,
    totalesMes,
    acumulado: {
      total: totalAcumulado,
      cesantias: suma(acums, 'cesantias') + suma(acums, 'cesantiasAnterior'),
      intereses: suma(acums, 'intereses') + suma(acums, 'interesesAnterior'),
      prima: suma(acums, 'prima'),
      vacaciones: suma(acums, 'vacaciones'),
      vacacionesEstimadas: acums.filter((a) => a.aplica && a.vacacionesEstimadas).length,
    },
    proximos: proximosPagos(acums.filter((a) => a.aplica), hoy),
    caja,
    saldos,
    detalle: verDetalle ? delMes.map((x, i) => ({ ...x, acumulado: acums[i]!.total, avisos: [...new Set([...x.avisos, ...acums[i]!.avisos])] })) : null,
    sinCalcular: sinCalcular.map((x) => ({ nombre: verDetalle ? x.nombre : '', motivo: x.motivo })),
    avisos: [...new Set(calculados.flatMap((x) => x.avisos))].length,
    verDetalle,
  }
}

/** Lo que la pantalla necesita de los cuatro módulos. */
export async function estadoControl(s: Sesion, hoy = hoyEnBogota()) {
  const desdeGastos = `${Number(hoy.slice(0, 4)) - 1}-01-01`
  const [recibidas, cargas, diferencias, extractos, reglas, salidas, personas, config, provisiones] = await Promise.all([
    C.listarRecibidas(),
    C.listarCargas(),
    C.listarDiferencias(),
    C.listarExtractos(),
    C.listarReglas(),
    C.salidasDesde(desdeGastos),
    D.personas(),
    D.leerConfig(),
    estadoProvisiones(s, hoy),
  ])
  const nombre = (u: string) => personas.find((p) => p.username === u)?.nombre || u
  const gastos = salidas.filter((m) => m.tipo_gasto)
  return {
    recibidas: recibidas.map(({ xml_ruta, pdf_ruta, ...r }) => ({ ...r, tiene_xml: !!xml_ruta, tiene_pdf: !!pdf_ruta, subidaNombre: nombre(r.subida_por), estadoNombre: r.estado_por ? nombre(r.estado_por) : '' })),
    nitEmpresa: config.nit,
    dian: {
      cargas: cargas.map((c) => ({ ...c, subido_por: nombre(c.subido_por) })),
      diferencias: diferencias.map((d) => ({ ...d, tipoTexto: TIPO_DIFERENCIA[d.tipo as keyof typeof TIPO_DIFERENCIA] ?? d.tipo, estadoTexto: ESTADO_DIFERENCIA[d.estado] ?? d.estado, historial: d.historial.map((h) => ({ ...h, por: nombre(h.por) })) })),
    },
    bancos: {
      extractos: extractos.map((e) => ({ ...e, subido_por: nombre(e.subido_por) })),
      reglas,
      gastos,
      sinClasificar: salidas.filter((m) => !m.tipo_gasto && m.fecha >= masDias(hoy, -120)).slice(0, 300),
      totales: totales(gastos, hoy.slice(0, 7)),
      tipos: TIPOS_GASTO,
      bancos: BANCOS,
    },
    provisiones,
    responsables: personas.filter((p) => p.activo !== false).map((p) => ({ usuario: p.username, nombre: p.nombre })),
    puede: { preparar: PREPARAN.includes(s.rol), comentar: [...PREPARAN, 'gerencia'].includes(s.rol), parametros: [...PREPARAN, 'gerencia'].includes(s.rol) },
  }
}

// ------------------------------------------------------------------ archivos

/** Factura electrónica (XML o el ZIP que llegó por correo). Puede traer varias. */
export async function subirRecibidas(s: Sesion, archivo: Archivo | null) {
  exigir(s, PREPARAN, 'cargar facturas recibidas')
  const a = validarTamano(archivo, 'el XML o el ZIP de la factura')
  let r: ReturnType<typeof facturasDeArchivo>
  try {
    r = facturasDeArchivo({ nombre: a.nombre, datos: a.datos })
  } catch (e: any) {
    throw new UserError(e instanceof ArchivoError ? e.message : 'No se pudo abrir el archivo.')
  }
  if (!r.leidas.length) throw new UserError(r.errores.join(' ') || 'No se encontró ninguna factura en el archivo.')
  const config = await D.leerConfig()
  const hoy = hoyEnBogota()
  const cargadas: { id: number; numero: string; emisor: string; alertas: number }[] = []
  const yaEstaban: string[] = []
  for (const { factura, xml, pdf } of r.leidas) {
    const otras = await C.clavesRecibidas()
    const rev = revisarRecibida(factura, { nitEmpresa: config.nit, hoy, otras })
    if (rev.yaCargada) {
      yaEstaban.push(`${factura.numero} de ${factura.emisor.nombre || factura.emisor.nit}`)
      continue
    }
    const carpeta = `recibidas/${factura.emisor.nit}`
    const xmlRuta = await guardar(carpeta, xml.nombre, xml.datos, 'application/xml')
    const pdfGuardado = pdf ? { ruta: await guardar(carpeta, pdf.nombre, pdf.datos, 'application/pdf'), nombre: pdf.nombre } : null
    const id = await C.crearRecibida({ clave: claveFactura(factura), factura, alertas: rev.alertas, repetida_de: rev.repetidaDe, xml: { ruta: xmlRuta, nombre: xml.nombre }, pdf: pdfGuardado, origen: 'archivo', por: s.usuario })
    await ev(s, 'recibida_cargada', `Factura ${factura.numero} de ${factura.emisor.nombre || factura.emisor.nit} por ${pesos(factura.total)}${rev.alertas.some((x) => x.nivel === 'mal') ? ' (con alertas)' : ''}`)
    cargadas.push({ id, numero: factura.numero, emisor: factura.emisor.nombre, alertas: rev.alertas.length })
  }
  return { cargadas, yaEstaban, errores: r.errores }
}

/** Cruza una carga de la DIAN con Siigo y guarda las diferencias en la bitácora. */
async function cruzarCarga(s: Sesion, cargaId: number) {
  const c = await C.docsDeCarga(cargaId)
  if (!c) throw new UserError('El listado no existe.')
  if (!c.docs.length) throw new UserError('El listado no tiene documentos de Ekosolv.')
  if (!Siigo.siigoConfigurado()) throw new UserError('Siigo no está conectado: el listado queda guardado y se cruza cuando se conecte.')
  let siigo: Awaited<ReturnType<typeof Siigo.traerParaDian>>
  try {
    siigo = await Siigo.traerParaDian(c.carga.desde, c.carga.hasta)
  } catch (e: any) {
    console.error('[finanzas/dian] Siigo', e?.message || e)
    throw new UserError(e?.name === 'SiigoError' ? String(e.message) : 'No se pudo consultar Siigo. Intente de nuevo en un momento.')
  }
  const r = cruzar(c.docs, siigo, c.carga.desde, c.carga.hasta)
  const { nuevas } = await C.aplicarCruce(cargaId, c.carga.desde, c.carga.hasta, r.diferencias, s.usuario)
  const resumen = { cruzados: r.cruzados, diferencias: r.diferencias.length, nuevas, sinCruce: r.sinCruce, siigo: true, truncado: siigo.truncado }
  await C.guardarCruce(cargaId, resumen)
  await ev(s, 'dian_cruce', `Cruce DIAN contra Siigo (${c.carga.desde} a ${c.carga.hasta}): ${r.cruzados} documentos cuadran, ${r.diferencias.length} diferencias (${nuevas} nuevas)`)
  return resumen
}

/** Listado de la DIAN en Excel o CSV. Si Siigo está conectado, se cruza enseguida. */
export async function subirListadoDian(s: Sesion, archivo: Archivo | null) {
  exigir(s, PREPARAN, 'cargar listados de la DIAN')
  const a = validarTamano(archivo, 'el listado de la DIAN')
  const config = await D.leerConfig()
  const l = leerListadoDian(tabla(a), config.nit)
  if (l.faltantes.length) {
    const vistos = l.encabezados.filter(Boolean).slice(0, 25).join(', ')
    throw new UserError(`No se encontraron las columnas ${l.faltantes.join(', ')}. ${vistos ? `Columnas del archivo: ${vistos}.` : 'El archivo no parece el listado de la DIAN.'}`)
  }
  if (!l.docs.length) throw new UserError(`El listado no tiene documentos de Ekosolv (NIT ${config.nit}). Revise que sea el de la empresa.`)
  const id = await C.crearCargaDian(a.nombre, l, s.usuario)
  await ev(s, 'dian_listado', `Listado de la DIAN ${a.nombre}: ${l.docs.length} documentos del ${l.desde} al ${l.hasta}`)
  let cruce: Awaited<ReturnType<typeof cruzarCarga>> | null = null
  let aviso = ''
  if (Siigo.siigoConfigurado()) {
    try {
      cruce = await cruzarCarga(s, id)
    } catch (e: any) {
      aviso = e?.message || 'No se pudo cruzar con Siigo.'
    }
  } else aviso = 'Siigo no está conectado: el listado queda guardado y se cruza cuando se conecte.'
  return { id, documentos: l.docs.length, omitidas: l.omitidas, rechazadas: l.rechazadas, desde: l.desde, hasta: l.hasta, cruce, aviso }
}

/**
 * Extracto bancario. Con `previsualizar` (o si no se reconocen las columnas)
 * devuelve lo leído sin guardar, para que la persona confirme o diga qué
 * columna es cuál.
 */
export async function subirExtracto(s: Sesion, archivo: Archivo | null, b: Record<string, unknown>) {
  exigir(s, PREPARAN, 'cargar extractos')
  const a = validarTamano(archivo, 'el extracto')
  const banco = String(b.banco || '')
  if (!BANCOS.some((x) => x.id === banco)) throw new UserError('Elija el banco del extracto.')
  const cuenta = String(b.cuenta || '').replace(/\D/g, '').slice(-4)
  if (cuenta.length !== 4) throw new UserError('Escriba los últimos 4 dígitos de la cuenta.')
  let mapeo: { fila: number; col: Partial<Record<CampoExtracto, number>> } | undefined
  if (b.mapeo) {
    try {
      const m = JSON.parse(String(b.mapeo))
      const col: Partial<Record<CampoExtracto, number>> = {}
      for (const k of Object.keys(NOMBRE_CAMPO) as CampoExtracto[]) if (Number.isInteger(m.col?.[k]) && m.col[k] >= 0) col[k] = m.col[k]
      mapeo = { fila: Math.max(0, Number(m.fila) || 0), col }
    } catch {
      throw new UserError('Las columnas elegidas no son válidas.')
    }
  }
  const lectura = leerExtracto(tabla(a), mapeo)
  const previa = { encabezados: lectura.encabezados, fila: lectura.fila, mapeo: lectura.mapeo, faltan: lectura.faltan, muestra: lectura.muestra, movimientos: lectura.movimientos.length, omitidas: lectura.omitidas, campos: NOMBRE_CAMPO, ejemplo: lectura.movimientos.slice(0, 8) }
  if (b.previsualizar === 'true' || b.previsualizar === true || lectura.faltan.length || !lectura.movimientos.length) return { guardado: false, previa }
  const reglas = await C.listarReglas()
  const r = await C.crearExtracto({ banco, cuenta, archivo: a.nombre, movimientos: lectura.movimientos, claves: clavesMovimientos(banco, cuenta, lectura.movimientos), reglas, por: s.usuario })
  await ev(s, 'extracto', `Extracto de ${BANCOS.find((x) => x.id === banco)!.nombre} …${cuenta}: ${lectura.movimientos.length} movimientos, ${r.nuevos} nuevos`)
  return { guardado: true, id: r.id, movimientos: lectura.movimientos.length, nuevos: r.nuevos, omitidas: lectura.omitidas }
}

/** Descarga del XML o el PDF de una factura recibida, solo por la API del panel. */
export async function descargarRecibida(tipo: 'xml' | 'pdf', id: number): Promise<{ datos: Uint8Array; mime: string; nombre: string } | null> {
  const r = await C.leerRecibida(id)
  if (!r) return null
  const [ruta, nombre, mime] = tipo === 'xml' ? [r.xml_ruta, r.xml_nombre, 'application/xml'] : [r.pdf_ruta, r.pdf_nombre, 'application/pdf']
  if (!ruta) return null
  const datos = await leerArchivo(ruta)
  return datos ? { datos, mime, nombre: nombre || `${r.numero}.${tipo}` } : null
}

// ------------------------------------------------------------------ acciones JSON

type Accion = (s: Sesion, b: any) => Promise<unknown>

async function diferenciaOError(id: unknown) {
  const d = await C.leerDiferencia(entero(id, 'La diferencia'))
  if (!d) throw new UserError('La diferencia no existe.')
  return d
}

export const ACCIONES_CONTROL: Record<string, Accion> = {
  async rec_estado(s, b) {
    exigir(s, PREPARAN, 'cambiar el estado de las facturas recibidas')
    const r = await C.leerRecibida(entero(b.id, 'La factura'))
    if (!r) throw new UserError('La factura no existe.')
    const estado = String(b.estado)
    if (!['pendiente', 'registrada', 'descartada'].includes(estado)) throw new UserError('Estado desconocido.')
    if (estado === r.estado) throw new UserError('La factura ya está en ese estado.')
    const nota = String(b.nota || '').trim()
    if (estado === 'descartada' && nota.length < 5) throw new UserError('Escriba por qué se descarta (por ejemplo, "repetida de la FE-120" o "no es para Ekosolv").')
    await C.cambiarEstadoRecibida(r.id, estado as C.EstadoRecibida, nota, s.usuario)
    const txt = { pendiente: 'vuelve a pendiente', registrada: 'registrada en Books y Siigo', descartada: 'descartada' }[estado]
    await ev(s, 'recibida_estado', `Factura ${r.numero} de ${r.emisor_nombre || r.emisor_nit}: ${txt}${nota ? ` (${nota})` : ''}`)
    return null
  },

  async dian_cruzar(s, b) {
    exigir(s, PREPARAN, 'cruzar el listado de la DIAN')
    return cruzarCarga(s, entero(b.carga_id, 'El listado'))
  },

  async dif_crear(s, b) {
    exigir(s, PREPARAN, 'registrar diferencias')
    const detalle = String(b.detalle || '').trim()
    if (detalle.length < 5) throw new UserError('Describa la diferencia.')
    const valor = (v: unknown) => {
      const t = String(v ?? '').replace(/\D/g, '')
      return t ? Number(t) : null
    }
    const id = await C.crearDiferenciaManual({
      documento: String(b.documento || '').trim(),
      tercero_nit: String(b.tercero_nit || '').replace(/\D/g, ''),
      tercero_nombre: String(b.tercero_nombre || '').trim(),
      fecha_doc: esFecha(b.fecha_doc) ? String(b.fecha_doc) : '',
      valor_dian: valor(b.valor_dian),
      valor_siigo: valor(b.valor_siigo),
      detalle,
      responsable: String(b.responsable || '').trim(),
      por: s.usuario,
    })
    await ev(s, 'dif_creada', `Diferencia registrada a mano: ${detalle.slice(0, 120)}`)
    return { id }
  },

  /** Cambia estado y responsable. Resolver o descartar exige escribir por qué. */
  async dif_actualizar(s, b) {
    exigir(s, PREPARAN, 'gestionar las diferencias')
    const d = await diferenciaOError(b.id)
    const texto = String(b.texto || '').trim()
    const cambios: Parameters<typeof C.actualizarDiferencia>[1] = {}
    const partes: string[] = []
    if (b.responsable !== undefined && String(b.responsable).trim() !== d.responsable) {
      cambios.responsable = String(b.responsable).trim()
      partes.push(cambios.responsable ? `Responsable: ${cambios.responsable}.` : 'Sin responsable.')
      if (cambios.responsable && d.estado === 'abierta' && !b.estado) cambios.estado = 'en_revision'
    }
    if (b.estado) {
      const a = String(b.estado) as EstadoDiferencia
      const v = puedeCambiar(d.estado, a, texto)
      if (v.ok === false) throw new UserError(v.motivo)
      cambios.estado = a
      if (CERRADA(a)) {
        cambios.resolucion = texto
        cambios.cerrada_por = s.usuario
        cambios.cerrada_at = new Date().toISOString()
      } else if (CERRADA(d.estado)) {
        cambios.resolucion = ''
        cambios.cerrada_por = ''
        cambios.cerrada_at = ''
      }
      partes.unshift(`${ESTADO_DIFERENCIA[a]}${texto ? `: ${texto}` : '.'}`)
    } else if (texto) partes.push(texto)
    if (!partes.length) throw new UserError('No hay cambios.')
    await C.actualizarDiferencia(d.id, cambios, { fecha: new Date().toISOString(), por: s.usuario, texto: partes.join(' ') })
    if (cambios.estado) await ev(s, 'dif_estado', `Diferencia ${d.documento || '#' + d.id}: ${partes.join(' ')}`)
    return null
  },

  async dif_comentar(s, b) {
    exigir(s, [...PREPARAN, 'gerencia'], 'comentar las diferencias')
    const d = await diferenciaOError(b.id)
    const texto = String(b.texto || '').trim()
    if (texto.length < 2) throw new UserError('Escriba el comentario.')
    await C.actualizarDiferencia(d.id, {}, { fecha: new Date().toISOString(), por: s.usuario, texto: texto.slice(0, 500) })
    return null
  },

  async gasto_regla_guardar(s, b) {
    exigir(s, PREPARAN, 'cambiar las reglas de gastos bancarios')
    let datos: ReturnType<typeof limpiarRegla>
    try {
      datos = limpiarRegla(b)
    } catch (e: any) {
      throw new UserError(e.message)
    }
    const id = b.id ? entero(b.id, 'La regla') : null
    const nuevaId = await C.guardarRegla(id, datos)
    const cambiados = await C.reclasificar(await C.listarReglas())
    await ev(s, 'gasto_regla', `Regla de gastos bancarios "${datos.nombre}" ${id ? 'actualizada' : 'creada'}${datos.activa ? '' : ' (inactiva)'}; ${cambiados} movimientos reclasificados`)
    return { id: nuevaId, cambiados }
  },

  /** `tipo`: un tipo de gasto, 'no_es' (no es gasto bancario) o 'auto' (que decidan las reglas). */
  async gasto_clasificar(s, b) {
    exigir(s, PREPARAN, 'clasificar movimientos')
    const m = await C.leerMovimiento(entero(b.id, 'El movimiento'))
    if (!m) throw new UserError('El movimiento no existe.')
    const tipo = String(b.tipo || '')
    if (tipo !== 'auto' && tipo !== 'no_es' && !esTipo(tipo)) throw new UserError('Tipo de gasto desconocido.')
    await C.clasificarMovimiento(m.id, tipo === 'auto' ? null : tipo === 'no_es' ? '' : tipo, await C.listarReglas())
    return null
  },

  async nom_parametros(s, b) {
    exigir(s, [...PREPARAN, 'gerencia'], 'cambiar los parámetros de nómina')
    const antes = await C.leerParametrosNomina()
    let p: ReturnType<typeof limpiarParametros>
    try {
      p = limpiarParametros(b, antes)
    } catch (e: any) {
      throw new UserError(e.message)
    }
    await C.guardarParametrosNomina(p)
    await ev(s, 'nom_parametros', `Parámetros de nómina ${p.anio}: mínimo ${pesos(p.smmlv)}, auxilio ${pesos(p.auxilio)}, ARL ${p.arl} %${p.exonerada ? ', con exoneración' : ''}${p.confirmado ? ', confirmados' : ', por confirmar'}`)
    return null
  },

  async caja_saldo(s, b) {
    exigir(s, PREPARAN, 'registrar el saldo en bancos')
    const fecha = esFecha(b.fecha) ? String(b.fecha) : hoyEnBogota()
    if (fecha > hoyEnBogota()) throw new UserError('La fecha del saldo no puede ser futura.')
    const t = String(b.valor ?? '').trim()
    const valor = Number(t.replace(/[^\d-]/g, ''))
    if (!t || !Number.isFinite(valor) || Math.abs(valor) > 1e13) throw new UserError('Escriba el saldo total en bancos, en pesos.')
    await C.registrarSaldo(fecha, valor, String(b.nota || '').trim(), s.usuario)
    await ev(s, 'caja_saldo', `Saldo en bancos al ${fecha}: ${pesos(valor)}`)
    return null
  },
}
