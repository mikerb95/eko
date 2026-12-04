/**
 * Conciliación bancaria (C1) y flujo de caja (C3) en el panel de Finanzas:
 * estado para la pantalla y acciones con sus permisos. Las reglas están en
 * conciliacion.ts y flujoCaja.ts; los datos en datosCaja.ts.
 *
 * Permisos: Finanzas (y el admin técnico) concilia, empareja, explica,
 * deshace parejas, actualiza lo de Books y Siigo y ajusta los parámetros del
 * flujo. Gerencia ve todo.
 */
import { UserError } from '../apiError.ts'
import { hoyEnBogota } from '../agente/diasHabiles.ts'
import { cliente } from '../db.ts'
import { siigoConfigurado } from '../siigo.ts'
import { booksConfigured } from '../zoho.ts'
import { empleadosNomina } from './accionesControl.ts'
import type { Sesion } from './acciones.ts'
import { CATEGORIAS, comparar, inicioSemana, itemsNomina, limpiarParametrosFlujo, proyectar, realPorSemana, reporteMes, semanas, type Categoria, type ItemFlujo, type MovFlujo } from './flujoCaja.ts'
import { bancoId, conciliar, FAMILIA_DE, ORIGEN_TXT, resumen, sugerencias, type MovConc, type Registro } from './conciliacion.ts'
import { pesos } from './control.ts'
import * as D from './datos.ts'
import * as K from './datosCaja.ts'
import * as C from './datosControl.ts'
import * as P from './datosProveedores.ts'
import { acumulado, provisionMes, proximosPagos } from './provisiones.ts'
import { diaADia, fechaPago, huecos, limpiarConfigAlerta, saldoViejo, type Hueco } from './alertaCaja.ts'
import { normOrden, radicado } from './cuentasCobro.ts'
import * as AC from './datosAlertaCaja.ts'

const PREPARAN = ['finanzas', 'admin']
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
const plano = (s: string) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '')
/** Meses hacia atrás que se muestran en la conciliación. */
const MESES_ATRAS = 3

// ------------------------------------------------------------------ registros del panel

/** Pagos que el panel registró como hechos y lotes del archivo de pagos: deberían verse en el banco. */
async function registrosPanel(): Promise<Registro[]> {
  const db = cliente()
  const [cuentas, provs, pagosProv, pagosImp, obligaciones, lotes, lotePagos] = await Promise.all([
    D.listarCuentas(),
    P.listarProveedores(),
    P.listarPagosProveedor(),
    D.listarPagos(),
    D.listarObligaciones(),
    db.execute(`SELECT id, cuenta_origen_id, banco, fecha_aplicacion, cantidad, total FROM fin_lotes_banco WHERE estado = 'generado'`).catch(() => ({ rows: [] as any[] })),
    db.execute(`SELECT lote_id, pago_id FROM fin_lote_pagos WHERE vigente = 1`).catch(() => ({ rows: [] as any[] })),
  ])
  const cuenta = (id: number | null) => cuentas.find((c) => c.id === id)
  const out: Registro[] = []
  for (const p of pagosProv.filter((x) => x.estado === 'pagado' && x.pagado_at)) {
    const pr = provs.find((x) => x.id === p.proveedor_id)
    const c = cuenta(p.cuenta_origen_id)
    out.push({ origen: 'prov_pago', ref: `prov:${p.id}`, fecha: K.diaBogota(p.pagado_at), valor: Math.round(p.valor), sentido: 'salida', texto: `Pago a ${pr?.nombre || 'proveedor'} (factura ${p.factura})`, tercero: pr?.nombre || '', banco: c?.banco, cuenta: c?.ultimos })
  }
  for (const p of pagosImp.filter((x) => x.estado === 'pagado' && x.pagado_at)) {
    const o = obligaciones.find((x) => x.id === p.obligacion_id)
    const c = cuenta(p.cuenta_id)
    out.push({ origen: 'impuesto', ref: `imp:${p.id}`, fecha: K.diaBogota(p.pagado_at), valor: Math.round(p.valor), sentido: 'salida', texto: `${o?.concepto || 'Impuesto'}${o?.periodo ? ` (${o.periodo})` : ''}`, tercero: p.entidad || 'DIAN', banco: c?.banco, cuenta: c?.ultimos })
  }
  for (const l of lotes.rows as any[]) {
    const c = cuenta(Number(l.cuenta_origen_id))
    const incluye = (lotePagos.rows as any[]).filter((x) => Number(x.lote_id) === Number(l.id)).map((x) => `prov:${x.pago_id}`)
    out.push({ origen: 'lote', ref: `lote:${l.id}`, fecha: String(l.fecha_aplicacion), valor: Math.round(Number(l.total)), sentido: 'salida', texto: `Archivo de pagos #${l.id} (${l.cantidad} pagos)`, tercero: '', banco: c?.banco || String(l.banco), cuenta: c?.ultimos, incluye })
  }
  return out
}

/** Registros de Siigo y Books de las últimas corridas, sin repetir. */
async function registrosGuardados(desde: string): Promise<Registro[]> {
  const vistos = new Map<string, Registro>()
  for (const c of await K.listarCorridas(12)) {
    if (c.hasta < desde) continue
    for (const r of c.registros) if (!vistos.has(r.ref)) vistos.set(r.ref, r)
  }
  return [...vistos.values()]
}

const aMov = (m: { id: number; banco: string; cuenta: string; fecha: string; descripcion: string; referencia: string; valor: number; tipo_gasto: string }): MovConc => ({ id: m.id, banco: m.banco, cuenta: m.cuenta, fecha: m.fecha, descripcion: m.descripcion, referencia: m.referencia, valor: m.valor, tipo_gasto: m.tipo_gasto })

function categoriaDe(m: MovConc, parejas: readonly { origen: string; categoria: string }[]): Categoria {
  const manual = parejas.find((p) => p.categoria)
  if (manual) return manual.categoria as Categoria
  if (m.tipo_gasto) return 'gastos_bancarios'
  if (parejas.some((p) => p.origen === 'impuesto')) return 'impuestos'
  if (parejas.some((p) => p.origen === 'prov_pago' || p.origen === 'lote' || p.origen === 'siigo_egreso')) return 'proveedores'
  if (parejas.some((p) => p.origen === 'books_cobro')) return 'cobros'
  return m.valor > 0 ? 'otras_entradas' : 'otras_salidas'
}

// ------------------------------------------------------------------ estado

async function estadoConciliacion(hoy: string) {
  const desde = `${K.sumarDias(`${hoy.slice(0, 7)}-15`, -31 * MESES_ATRAS).slice(0, 7)}-01`
  const [movs, cobertura, corridas, panel, guardados, usados] = await Promise.all([K.movimientosEntre(desde, hoy), K.cobertura(), K.listarCorridas(6), registrosPanel(), registrosGuardados(desde), K.refsUsados()])
  const parejas = await K.parejasDe(movs.map((m) => m.id))
  const registros = [...panel, ...guardados]
  const conPareja = new Set(parejas.map((p) => p.mov_id))
  const ms = movs.map(aMov)
  // Lotes conciliados cubren sus pagos (y al revés) para no avisar de más.
  const cubiertos = new Set(usados)
  for (const r of registros) if (r.incluye && usados.has(r.ref)) r.incluye.forEach((x) => cubiertos.add(x))
  for (const r of registros) if (r.incluye?.some((x) => usados.has(x))) cubiertos.add(r.ref)
  const lista = ms.map((m) => {
    const ps = parejas.filter((p) => p.mov_id === m.id)
    return {
      ...m,
      parejas: ps.map((p) => ({ id: p.id, familia: p.familia, origen: p.origen, origenTexto: ORIGEN_TXT[p.origen], ref_texto: p.ref_texto, ref_fecha: p.ref_fecha, ref_valor: p.ref_valor, auto: p.auto, nota: p.nota, categoria: p.categoria, por: p.por })),
      conciliado: !!m.tipo_gasto || ps.length > 0,
      categoria: categoriaDe(m, ps),
      sugerencias: !m.tipo_gasto && !conPareja.has(m.id) ? sugerencias(m, registros, cubiertos, 5).map((r) => ({ ref: r.ref, origen: r.origen, origenTexto: ORIGEN_TXT[r.origen], texto: r.texto, tercero: r.tercero, fecha: r.fecha, valor: r.valor })) : [],
    }
  })
  // Registros que ya deberían verse: dentro de lo cubierto por los extractos de su banco y con 3 días de margen.
  const hastaDe = (banco?: string, cuenta?: string) => {
    const xs = cobertura.filter((c) => (!banco || c.banco === bancoId(banco)) && (!cuenta || c.cuenta.slice(-4) === cuenta.slice(-4)))
    return xs.length ? xs.map((c) => c.hasta).sort().at(-1)! : ''
  }
  const desdeDe = (banco?: string) => {
    const xs = cobertura.filter((c) => !banco || c.banco === bancoId(banco))
    return xs.length ? xs.map((c) => c.desde).sort()[0]! : ''
  }
  const registrosSinMov = registros
    .filter((r) => r.origen !== 'lote' && r.sentido === 'salida' && !cubiertos.has(r.ref) && r.fecha >= desde)
    .filter((r) => {
      const h = hastaDe(r.banco, r.cuenta)
      return h && r.fecha >= desdeDe(r.banco) && r.fecha <= K.sumarDias(h, -3)
    })
    .map((r) => ({ ref: r.ref, origen: r.origen, origenTexto: ORIGEN_TXT[r.origen], texto: r.texto, fecha: r.fecha, valor: r.valor, banco: r.banco ? bancoId(r.banco) : '' }))
  // Cifras por mes y cuenta.
  const meses = [...new Set(ms.map((m) => m.fecha.slice(0, 7)))].sort().reverse()
  const cuentasMov = [...new Set(ms.map((m) => `${m.banco}|${m.cuenta}`))]
  const porMes = meses.flatMap((mes) =>
    cuentasMov.map((k) => {
      const [banco, cuenta] = k.split('|') as [string, string]
      const xs = ms.filter((m) => m.fecha.startsWith(mes) && m.banco === banco && m.cuenta === cuenta)
      return xs.length ? { mes, banco, cuenta, ...resumen(xs, parejas.filter((p) => xs.some((m) => m.id === p.mov_id))) } : null
    }).filter(Boolean),
  )
  return {
    movimientos: lista,
    porMes,
    cobertura,
    corridas: corridas.map(({ registros: _r, ...c }) => c),
    registrosSinMov,
    desde,
    conectado: { siigo: siigoConfigurado(), books: booksConfigured() },
  }
}

/**
 * Todo lo que va a entrar y salir de hoy al final del horizonte: lo usan la
 * vista del flujo de caja y la alerta de falta de caja (accionesAlertaCaja.ts).
 */
export async function itemsDelFlujo(hoy: string) {
  const [param, externos, saldos, obligaciones, pagosProv, provs, empleados, parametrosNomina, cfgAlerta, portal] = await Promise.all([
    K.leerParametrosFlujo(),
    K.leerExternos(),
    C.listarSaldos(1),
    D.listarObligaciones(),
    P.listarPagosProveedor(),
    P.listarProveedores(),
    empleadosNomina(hoy),
    C.leerParametrosNomina(),
    AC.leerConfigAlerta(),
    AC.pendientesPortal(),
  ])
  const ss = semanas(hoy, param.semanas)
  const hasta = ss[ss.length - 1]!.fin
  const items: ItemFlujo[] = []
  // Pagos a proveedores del panel aprobados o por aprobar: salen esta semana.
  const enPanel = new Set<string>()
  for (const p of pagosProv.filter((x) => x.estado === 'aprobado' || x.estado === 'por_aprobar')) {
    const pr = provs.find((x) => x.id === p.proveedor_id)
    enPanel.add(plano(p.factura))
    items.push({ fecha: hoy, concepto: `Pago a ${pr?.nombre || 'proveedor'} (factura ${p.factura})${p.estado === 'por_aprobar' ? ', por aprobar' : ''}`, valor: Math.round(p.valor), sentido: 'salida', categoria: 'proveedores', origen: 'Panel', estimado: false })
  }
  // Cuentas de cobro del portal sin pagar. Si está atada a una orden con fecha
  // de pago, se paga ese día; si no, en la fecha de la cuenta más el plazo.
  const ordenPorId = new Map(portal.ordenes.map((o) => [o.id, o]))
  const ccPorOrdenBooks = new Map<string, number>()
  for (const c of portal.cuentas) {
    if (!(c.valor > 0)) continue
    enPanel.add(plano(c.numero))
    const o = c.orden_id ? ordenPorId.get(c.orden_id) : undefined
    if (!c.orden_id && c.orden_numero) ccPorOrdenBooks.set(normOrden(c.orden_numero), (ccPorOrdenBooks.get(normOrden(c.orden_numero)) ?? 0) + c.valor)
    const estado = { recibida: 'por revisar', por_aprobar: 'en Gerencia', aprobada: 'aprobada', devuelta: 'devuelta por Gerencia' }[c.estado] ?? c.estado
    items.push({ fecha: fechaPago(o?.fecha_pago ?? '', c.fecha, cfgAlerta.plazoPago, hoy), concepto: `Cuenta de cobro ${radicado(c.id, c.created_at)} de ${c.nombre}${c.numero ? ` (n.º ${c.numero})` : ''}, ${estado}`, valor: Math.round(c.valor), sentido: 'salida', categoria: 'proveedores', origen: 'Cuentas de cobro', estimado: false })
  }
  // Órdenes de compra abiertas: lo que falta por cobrar de cada una.
  const ordenesPanel = new Set<string>()
  for (const o of portal.ordenes) {
    ordenesPanel.add(normOrden(o.numero))
    const pendiente = Math.round(o.valor - o.consumido)
    if (pendiente <= 0) continue
    items.push({ fecha: fechaPago(o.fecha_pago, o.fecha, cfgAlerta.plazoPago, hoy), concepto: `Orden de compra ${o.numero} de ${o.proveedor}${o.consumido ? ` (saldo por cobrar)` : ''}`, valor: pendiente, sentido: 'salida', categoria: 'proveedores', origen: 'Órdenes de compra', estimado: false })
  }
  for (const o of externos.oc ?? []) {
    const n = normOrden(o.numero)
    if (ordenesPanel.has(n)) continue
    const pendiente = Math.round(o.valor - (ccPorOrdenBooks.get(n) ?? 0))
    if (pendiente <= 0) continue
    const escrita = o.entrega && o.plazo !== null ? K.sumarDias(o.entrega, o.plazo) : ''
    items.push({ fecha: fechaPago(escrita, o.entrega || o.fecha, cfgAlerta.plazoPago, hoy), concepto: `Orden de compra ${o.numero} de ${o.proveedor}`, valor: pendiente, sentido: 'salida', categoria: 'proveedores', origen: 'Books (orden de compra)', estimado: false })
  }
  for (const c of externos.cxp) {
    if (enPanel.has(plano(c.numero))) continue
    items.push({ fecha: c.fecha || hoy, concepto: c.concepto, valor: c.valor, sentido: 'salida', categoria: 'proveedores', origen: externos.fuenteCxp, estimado: false })
  }
  for (const c of externos.cxc) items.push({ fecha: c.fecha || hoy, concepto: c.concepto, valor: c.valor, sentido: 'entrada', categoria: 'cobros', origen: externos.fuenteCxc, estimado: false })
  // Impuestos del calendario con pago, sin pagar.
  const sinValor: { concepto: string; vence: string }[] = []
  for (const o of obligaciones.filter((x) => x.con_pago && !['pagado', 'presentado'].includes(x.estado) && x.vence <= hasta)) {
    if (o.valor_borrador) items.push({ fecha: o.vence, concepto: `${o.concepto} (${o.periodo})`, valor: Math.round(o.valor_borrador), sentido: 'salida', categoria: 'impuestos', origen: 'Calendario', estimado: false })
    else sinValor.push({ concepto: `${o.concepto} (${o.periodo})`, vence: o.vence })
  }
  // Nómina estimada y pagos legales con los salarios de Talento Humano.
  const delMes = empleados.map((e) => provisionMes(e, parametrosNomina, hoy.slice(0, 7))).filter((x) => x.aplica)
  const tot = { personas: delMes.length, salarios: delMes.reduce((a, x) => a + x.salario, 0), auxilio: delMes.reduce((a, x) => a + x.auxilio, 0), aportes: delMes.reduce((a, x) => a + x.aportes, 0) }
  items.push(...itemsNomina(tot, param, ss[0]!.inicio, hasta))
  const acums = empleados.map((e) => acumulado(e, parametrosNomina, hoy)).filter((a) => a.aplica)
  for (const x of proximosPagos(acums, hoy, param.semanas * 7 + 7)) if (x.fecha <= hasta) items.push({ fecha: x.fecha, concepto: x.concepto, valor: Math.round(x.valor), sentido: 'salida', categoria: 'prestaciones', origen: 'Talento Humano (estimado)', estimado: true })
  return { param, externos, saldo: saldos[0] ?? null, items, hasta, sinValor, nomina: tot, cfgAlerta, portal: { cuentas: portal.cuentas.length, ordenes: portal.ordenes.length, ocBooks: externos.oc?.length ?? 0 } }
}

/** Huecos de las dos líneas con los ítems del flujo. Sin saldo registrado no hay cálculo. */
export function calcularAlerta(f: Awaited<ReturnType<typeof itemsDelFlujo>>, hoy: string) {
  const colchon = f.cfgAlerta.colchon
  if (!f.saldo) return { colchon, plazoPago: f.cfgAlerta.plazoPago, saldo: null, saldoViejo: false, huecos: [] as Hueco[], hasta: f.hasta }
  const dias = diaADia(f.items, f.saldo.valor, hoy, f.hasta)
  return { colchon, plazoPago: f.cfgAlerta.plazoPago, saldo: { valor: f.saldo.valor, fecha: f.saldo.fecha }, saldoViejo: saldoViejo(f.saldo.fecha, hoy), huecos: huecos(dias, f.items, f.saldo.valor, colchon, hoy), hasta: f.hasta }
}

async function estadoFlujo(hoy: string, movsConc: Awaited<ReturnType<typeof estadoConciliacion>>['movimientos']) {
  const f = await itemsDelFlujo(hoy)
  const { param, externos, items, sinValor, nomina: tot } = f
  const saldo = f.saldo
  const proy = proyectar(items, saldo?.valor ?? null, hoy, param.semanas)
  if (items.length) await K.tomarFoto(proy[0]!.inicio, proy[0]!.entradas, proy[0]!.salidas, proy[0]!.porCategoria, proy[0]!.items)

  // Real: movimientos de los extractos con la categoría que les da la conciliación.
  const movsFlujo: MovFlujo[] = movsConc.map((m) => ({ fecha: m.fecha, valor: m.valor, categoria: m.categoria }))
  const pasadas = semanas(K.sumarDias(inicioSemana(hoy), -7 * 8), 8)
  const fotos = await K.listarFotos(pasadas[0]!.inicio)
  const mesActual = hoy.slice(0, 7)
  const meses = [...new Set([mesActual, ...movsFlujo.map((m) => m.fecha.slice(0, 7))])].sort().reverse().slice(0, MESES_ATRAS + 1)
  return {
    parametros: param,
    saldo,
    semanas: proy,
    sinValor,
    externos: { at: externos.at, fuenteCxc: externos.fuenteCxc, fuenteCxp: externos.fuenteCxp, cxc: externos.cxc.length, cxp: externos.cxp.length, truncado: externos.truncado, errores: externos.errores },
    nomina: tot,
    alerta: calcularAlerta(f, hoy),
    portal: f.portal,
    comparacion: comparar(fotos, realPorSemana(movsFlujo, pasadas)),
    reportes: meses.map((m) => reporteMes(movsFlujo, m)),
    categorias: CATEGORIAS,
  }
}

export async function estadoCaja(s: Sesion, hoy = hoyEnBogota()) {
  const conciliacion = await estadoConciliacion(hoy)
  const flujo = await estadoFlujo(hoy, conciliacion.movimientos)
  return { conciliacion, flujo, puede: { preparar: PREPARAN.includes(s.rol), colchon: ['gerencia', 'admin'].includes(s.rol) } }
}

// ------------------------------------------------------------------ acciones

type Accion = (s: Sesion, b: any) => Promise<unknown>

async function movOError(id: unknown) {
  const m = await K.leerMov(entero(id, 'El movimiento'))
  if (!m) throw new UserError('El movimiento no existe.')
  return m
}

export const ACCIONES_CAJA: Record<string, Accion> = {
  /** Corre la conciliación automática de un rango: lee Siigo y Books y propone parejas. */
  async conc_conciliar(s, b) {
    exigir(s, PREPARAN, 'conciliar')
    const hoy = hoyEnBogota()
    const desde = esFecha(b.desde) ? String(b.desde) : `${hoy.slice(0, 7)}-01`
    const hasta = esFecha(b.hasta) ? String(b.hasta) : hoy
    if (desde > hasta) throw new UserError('La fecha inicial es posterior a la final.')
    if (K.sumarDias(desde, 100) < hasta) throw new UserError('Concilie máximo tres meses a la vez.')
    const movs = (await K.movimientosEntre(desde, hasta)).map(aMov)
    if (!movs.length) throw new UserError('No hay movimientos de extractos en esas fechas. Cargue los extractos en "Gastos bancarios".')
    const ext = await K.registrosExternos(K.sumarDias(desde, -7), K.sumarDias(hasta, 7))
    const registros = [...(await registrosPanel()), ...ext.registros]
    const ids = movs.map((m) => m.id)
    const existentes = await K.parejasDe(ids)
    // Un registro ya emparejado con un movimiento de otro rango no se vuelve a usar.
    const usados = await K.refsUsados()
    const libres = registros.filter((r) => !usados.has(r.ref) || existentes.some((p) => p.ref === r.ref))
    const r = conciliar(movs, libres, existentes, await K.rechazosDe(ids))
    let nuevas = 0
    for (const p of r.nuevas) if (await K.guardarPareja(p, 'conciliación automática')) nuevas++
    const resumenCorrida = { nuevas, sinPareja: r.sinPareja.length, fuentes: ['Panel', ...ext.fuentes], errores: ext.errores, truncado: ext.truncado, empates: r.empates.length }
    await K.guardarCorrida({ desde, hasta, registros: ext.registros, resumen: resumenCorrida, por: s.usuario })
    await ev(s, 'conciliacion', `Conciliación del ${desde} al ${hasta}: ${nuevas} parejas nuevas, ${r.sinPareja.length} movimientos sin pareja (fuentes: ${resumenCorrida.fuentes.join(', ')})`)
    return resumenCorrida
  },

  /** Empareja a mano un movimiento con un registro de la lista de sugerencias. */
  async conc_emparejar(s, b) {
    exigir(s, PREPARAN, 'conciliar')
    const m = await movOError(b.mov_id)
    const ref = String(b.ref || '')
    const desde = K.sumarDias(m.fecha, -40)
    const reg = [...(await registrosPanel()), ...(await registrosGuardados(desde))].find((r) => r.ref === ref)
    if (!reg) throw new UserError('Ese registro ya no está disponible. Vuelva a conciliar el mes.')
    if ((await K.refsUsados()).has(ref)) throw new UserError('Ese registro ya está emparejado con otro movimiento.')
    if ((m.valor < 0 ? 'salida' : 'entrada') !== reg.sentido) throw new UserError('El registro y el movimiento van en sentido contrario (entrada contra salida).')
    const ok = await K.guardarPareja({ mov_id: m.id, familia: FAMILIA_DE[reg.origen], origen: reg.origen, ref: reg.ref, ref_texto: reg.texto, ref_fecha: reg.fecha, ref_valor: reg.valor, auto: false, nota: String(b.nota || '').trim() }, s.usuario)
    if (!ok) throw new UserError(`El movimiento ya tiene una pareja de ${FAMILIA_DE[reg.origen] === 'panel' ? 'el panel' : FAMILIA_DE[reg.origen] === 'siigo' ? 'Siigo' : 'Books'}. Deshágala primero.`)
    const dif = Math.abs(Math.abs(m.valor) - reg.valor)
    await ev(s, 'conciliacion_pareja', `Movimiento del ${m.fecha} por ${pesos(Math.abs(m.valor))} emparejado con ${reg.texto}${dif > 1 ? ` (diferencia de ${pesos(dif)})` : ''}`)
    return null
  },

  /** Explica un movimiento sin registro (traslado entre cuentas, préstamo, nómina pagada por otro medio). */
  async conc_explicar(s, b) {
    exigir(s, PREPARAN, 'conciliar')
    const m = await movOError(b.mov_id)
    const nota = String(b.nota || '').trim()
    if (nota.length < 5) throw new UserError('Explique qué es el movimiento (por ejemplo, "traslado a la cuenta de Bogotá").')
    const categoria = String(b.categoria || '')
    const cat = CATEGORIAS.find((c) => c.id === categoria)
    if (!cat) throw new UserError('Elija la categoría para el flujo de caja.')
    if (cat.sentido !== (m.valor < 0 ? 'salida' : 'entrada')) throw new UserError(`"${cat.nombre}" no sirve para ${m.valor < 0 ? 'una salida' : 'una entrada'}.`)
    const ok = await K.guardarPareja({ mov_id: m.id, familia: 'manual', origen: 'manual', ref: '', ref_texto: nota, ref_fecha: m.fecha, ref_valor: null, auto: false, nota, categoria }, s.usuario)
    if (!ok) throw new UserError('El movimiento ya tiene una explicación. Deshágala para cambiarla.')
    await ev(s, 'conciliacion_explicada', `Movimiento del ${m.fecha} por ${pesos(Math.abs(m.valor))}: ${nota}`)
    return null
  },

  /** Deshace una pareja. Si era automática, no se vuelve a proponer. */
  async conc_deshacer(s, b) {
    exigir(s, PREPARAN, 'conciliar')
    const p = await K.leerPareja(entero(b.id, 'La pareja'))
    if (!p) throw new UserError('La pareja ya no existe.')
    await K.borrarPareja(p, s.usuario)
    await ev(s, 'conciliacion_deshecha', `Pareja deshecha: ${p.ref_texto}${p.auto ? ' (automática, no se volverá a proponer)' : ''}`)
    return null
  },

  /** Trae de Books (o Siigo) las cuentas por cobrar y por pagar para la proyección. */
  async flujo_actualizar(s) {
    exigir(s, PREPARAN, 'actualizar el flujo de caja')
    const e = await K.traerExternos(s.usuario)
    await ev(s, 'flujo_actualizado', `Flujo de caja: ${e.cxc.length} facturas por cobrar (${e.fuenteCxc || 'sin fuente'}) y ${e.cxp.length} por pagar (${e.fuenteCxp || 'sin fuente'})`)
    return { cxc: e.cxc.length, cxp: e.cxp.length, errores: e.errores }
  },

  /** Colchón mínimo y plazo de pago de la alerta de falta de caja. Solo Gerencia y el admin técnico. */
  async alerta_caja_config(s, b) {
    exigir(s, ['gerencia', 'admin'], 'cambiar el colchón de la alerta de caja')
    let c: ReturnType<typeof limpiarConfigAlerta>
    try {
      c = limpiarConfigAlerta(b, await AC.leerConfigAlerta())
    } catch (e: any) {
      throw new UserError(e.message)
    }
    await AC.guardarConfigAlerta(c)
    await ev(s, 'alerta_caja_config', `Alerta de caja: colchón mínimo ${pesos(c.colchon)}, plazo de pago ${c.plazoPago} días`)
    return null
  },

  async flujo_parametros(s, b) {
    exigir(s, PREPARAN, 'cambiar los parámetros del flujo de caja')
    let p: ReturnType<typeof limpiarParametrosFlujo>
    try {
      p = limpiarParametrosFlujo(b, await K.leerParametrosFlujo())
    } catch (e: any) {
      throw new UserError(e.message)
    }
    await K.guardarParametrosFlujo(p)
    await ev(s, 'flujo_parametros', `Flujo de caja: nómina ${p.nomina}, planilla el día ${p.diaPila}, ${p.semanas} semanas`)
    return null
  },
}
