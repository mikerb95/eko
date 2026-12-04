/**
 * Base de las facturas recibidas, la bitácora DIAN contra Siigo, los gastos
 * bancarios y el saldo de caja (tablas fin_recibidas, fin_dian_cargas,
 * fin_diferencias, fin_extractos, fin_movimientos, fin_reglas_gasto,
 * fin_saldos). Las reglas viven en los módulos puros (facturaXml, dian,
 * gastosBancarios, provisiones); aquí solo se guarda y se consulta.
 * Nada se borra: las diferencias se cierran con su resolución y las reglas se
 * desactivan.
 */
import { asegurarEsquema, cliente } from '../db.ts'
import type { Alerta, FacturaLeida } from './facturaXml.ts'
import type { Diferencia, EstadoDiferencia, ListadoDian } from './dian.ts'
import { clasificar, REGLAS_INICIALES, type Movimiento, type Regla } from './gastosBancarios.ts'
import { PARAMETROS_INICIALES, type Parametros } from './provisiones.ts'

const ahora = () => new Date().toISOString()
const db = () => cliente()
const json = <T>(s: unknown, d: T): T => {
  try {
    return s ? (JSON.parse(String(s)) as T) : d
  } catch {
    return d
  }
}
const numONull = (v: unknown) => (v == null || v === '' ? null : Number(v))

// ------------------------------------------------------------------ facturas recibidas

export type EstadoRecibida = 'pendiente' | 'registrada' | 'descartada'

export interface RecibidaFila {
  id: number
  clave: string
  cufe: string
  tipo: string
  numero: string
  prefijo: string
  emisor_nit: string
  emisor_nombre: string
  receptor_nit: string
  receptor_nombre: string
  fecha: string
  vence: string
  moneda: string
  subtotal: number
  impuestos: { codigo: string; nombre: string; valor: number }[]
  retenciones: { codigo: string; nombre: string; valor: number }[]
  total: number
  referencia: string
  validada_dian: string
  alertas: Alerta[]
  repetida_de: number | null
  estado: EstadoRecibida
  estado_nota: string
  estado_por: string
  estado_at: string
  xml_ruta: string
  xml_nombre: string
  pdf_ruta: string
  pdf_nombre: string
  origen: string
  subida_por: string
  created_at: string
}

const filaRecibida = (f: any): RecibidaFila => ({
  id: Number(f.id),
  clave: String(f.clave),
  cufe: String(f.cufe),
  tipo: String(f.tipo),
  numero: String(f.numero),
  prefijo: String(f.prefijo),
  emisor_nit: String(f.emisor_nit),
  emisor_nombre: String(f.emisor_nombre),
  receptor_nit: String(f.receptor_nit),
  receptor_nombre: String(f.receptor_nombre),
  fecha: String(f.fecha),
  vence: String(f.vence),
  moneda: String(f.moneda),
  subtotal: Number(f.subtotal),
  impuestos: json(f.impuestos, []),
  retenciones: json(f.retenciones, []),
  total: Number(f.total),
  referencia: String(f.referencia),
  validada_dian: String(f.validada_dian),
  alertas: json(f.alertas, []),
  repetida_de: numONull(f.repetida_de),
  estado: String(f.estado) as EstadoRecibida,
  estado_nota: String(f.estado_nota),
  estado_por: String(f.estado_por),
  estado_at: String(f.estado_at),
  xml_ruta: String(f.xml_ruta),
  xml_nombre: String(f.xml_nombre),
  pdf_ruta: String(f.pdf_ruta),
  pdf_nombre: String(f.pdf_nombre),
  origen: String(f.origen),
  subida_por: String(f.subida_por),
  created_at: String(f.created_at),
})

export async function listarRecibidas(): Promise<RecibidaFila[]> {
  await asegurarEsquema()
  const r = await db().execute(`SELECT * FROM fin_recibidas ORDER BY CASE estado WHEN 'pendiente' THEN 0 ELSE 1 END, vence = '', vence, id DESC`)
  return (r.rows as any[]).map(filaRecibida)
}

export async function leerRecibida(id: number): Promise<RecibidaFila | null> {
  const r = await db().execute({ sql: `SELECT * FROM fin_recibidas WHERE id = ?`, args: [id] })
  return r.rows[0] ? filaRecibida(r.rows[0]) : null
}

export async function clavesRecibidas(): Promise<{ id: number; clave: string; emisor_nit: string; numero: string }[]> {
  await asegurarEsquema()
  const r = await db().execute(`SELECT id, clave, emisor_nit, numero FROM fin_recibidas`)
  return (r.rows as any[]).map((f) => ({ id: Number(f.id), clave: String(f.clave), emisor_nit: String(f.emisor_nit), numero: String(f.numero) }))
}

export async function crearRecibida(p: {
  clave: string
  factura: FacturaLeida
  alertas: Alerta[]
  repetida_de: number | null
  xml: { ruta: string; nombre: string }
  pdf: { ruta: string; nombre: string } | null
  origen: string
  por: string
}): Promise<number> {
  const f = p.factura
  const ts = ahora()
  const r = await db().execute({
    sql: `INSERT INTO fin_recibidas (clave, cufe, tipo, numero, prefijo, emisor_nit, emisor_nombre, receptor_nit, receptor_nombre, fecha, vence, moneda, subtotal, impuestos, retenciones, total, referencia, validada_dian, alertas, repetida_de, estado, xml_ruta, xml_nombre, pdf_ruta, pdf_nombre, origen, subida_por, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pendiente', ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      p.clave,
      f.cufe,
      f.tipo,
      f.numero.slice(0, 60),
      f.prefijo.slice(0, 20),
      f.emisor.nit,
      f.emisor.nombre.slice(0, 200),
      f.receptor.nit,
      f.receptor.nombre.slice(0, 200),
      f.fecha,
      f.vence,
      f.moneda.slice(0, 5),
      f.subtotal,
      JSON.stringify(f.impuestos),
      JSON.stringify(f.retenciones),
      f.total,
      f.referencia.slice(0, 60),
      f.validadaDian == null ? '' : f.validadaDian ? 'si' : 'no',
      JSON.stringify(p.alertas),
      p.repetida_de,
      p.xml.ruta,
      p.xml.nombre.slice(0, 200),
      p.pdf?.ruta ?? '',
      p.pdf?.nombre.slice(0, 200) ?? '',
      p.origen,
      p.por,
      ts,
      ts,
    ],
  })
  return Number(r.lastInsertRowid)
}

export async function cambiarEstadoRecibida(id: number, estado: EstadoRecibida, nota: string, por: string): Promise<void> {
  await db().execute({ sql: `UPDATE fin_recibidas SET estado = ?, estado_nota = ?, estado_por = ?, estado_at = ?, updated_at = ? WHERE id = ?`, args: [estado, nota.slice(0, 300), por, ahora(), ahora(), id] })
}

// ------------------------------------------------------------------ DIAN

export interface CargaDian {
  id: number
  archivo: string
  desde: string
  hasta: string
  emitidos: number
  recibidos: number
  omitidas: number
  rechazadas: number
  cruce_at: string
  cruce: { cruzados: number; diferencias: number; nuevas: number; sinCruce: Record<string, number>; siigo: boolean; truncado?: boolean } | null
  subido_por: string
  created_at: string
}

const filaCarga = (f: any): CargaDian => ({
  id: Number(f.id),
  archivo: String(f.archivo),
  desde: String(f.desde),
  hasta: String(f.hasta),
  emitidos: Number(f.emitidos),
  recibidos: Number(f.recibidos),
  omitidas: Number(f.omitidas),
  rechazadas: Number(f.rechazadas),
  cruce_at: String(f.cruce_at),
  cruce: json(f.cruce, null),
  subido_por: String(f.subido_por),
  created_at: String(f.created_at),
})

export async function crearCargaDian(archivo: string, l: ListadoDian, por: string): Promise<number> {
  await asegurarEsquema()
  const r = await db().execute({
    sql: `INSERT INTO fin_dian_cargas (archivo, desde, hasta, docs, emitidos, recibidos, omitidas, rechazadas, subido_por, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [archivo.slice(0, 200), l.desde, l.hasta, JSON.stringify(l.docs), l.docs.filter((d) => d.grupo === 'emitido').length, l.docs.filter((d) => d.grupo === 'recibido').length, l.omitidas, l.rechazadas, por, ahora()],
  })
  return Number(r.lastInsertRowid)
}

export async function listarCargas(): Promise<CargaDian[]> {
  await asegurarEsquema()
  const r = await db().execute(`SELECT id, archivo, desde, hasta, emitidos, recibidos, omitidas, rechazadas, cruce_at, cruce, subido_por, created_at FROM fin_dian_cargas ORDER BY id DESC LIMIT 24`)
  return (r.rows as any[]).map(filaCarga)
}

export async function docsDeCarga(id: number): Promise<{ carga: CargaDian; docs: ListadoDian['docs'] } | null> {
  const r = await db().execute({ sql: `SELECT * FROM fin_dian_cargas WHERE id = ?`, args: [id] })
  const f = r.rows[0] as any
  return f ? { carga: filaCarga(f), docs: json(f.docs, []) } : null
}

export async function guardarCruce(id: number, cruce: NonNullable<CargaDian['cruce']>): Promise<void> {
  await db().execute({ sql: `UPDATE fin_dian_cargas SET cruce = ?, cruce_at = ? WHERE id = ?`, args: [JSON.stringify(cruce), ahora(), id] })
}

export interface EntradaHistorial {
  fecha: string
  por: string
  texto: string
}

export interface DiferenciaFila {
  id: number
  clave: string
  origen: string
  tipo: string
  grupo: string
  documento: string
  tercero_nit: string
  tercero_nombre: string
  fecha_doc: string
  valor_dian: number | null
  valor_siigo: number | null
  detalle: string
  estado: EstadoDiferencia
  responsable: string
  resolucion: string
  cerrada_por: string
  cerrada_at: string
  vigente: boolean
  carga_id: number | null
  ultimo_cruce: string
  historial: EntradaHistorial[]
  creado_por: string
  created_at: string
}

const filaDif = (f: any): DiferenciaFila => ({
  id: Number(f.id),
  clave: String(f.clave),
  origen: String(f.origen),
  tipo: String(f.tipo),
  grupo: String(f.grupo),
  documento: String(f.documento),
  tercero_nit: String(f.tercero_nit),
  tercero_nombre: String(f.tercero_nombre),
  fecha_doc: String(f.fecha_doc),
  valor_dian: numONull(f.valor_dian),
  valor_siigo: numONull(f.valor_siigo),
  detalle: String(f.detalle),
  estado: String(f.estado) as EstadoDiferencia,
  responsable: String(f.responsable),
  resolucion: String(f.resolucion),
  cerrada_por: String(f.cerrada_por),
  cerrada_at: String(f.cerrada_at),
  vigente: !!Number(f.vigente),
  carga_id: numONull(f.carga_id),
  ultimo_cruce: String(f.ultimo_cruce),
  historial: json(f.historial, []),
  creado_por: String(f.creado_por),
  created_at: String(f.created_at),
})

export async function listarDiferencias(): Promise<DiferenciaFila[]> {
  await asegurarEsquema()
  const r = await db().execute(`SELECT * FROM fin_diferencias ORDER BY CASE estado WHEN 'abierta' THEN 0 WHEN 'en_revision' THEN 1 ELSE 2 END, fecha_doc DESC, id DESC`)
  return (r.rows as any[]).map(filaDif)
}

export async function leerDiferencia(id: number): Promise<DiferenciaFila | null> {
  const r = await db().execute({ sql: `SELECT * FROM fin_diferencias WHERE id = ?`, args: [id] })
  return r.rows[0] ? filaDif(r.rows[0]) : null
}

/**
 * Guarda el resultado de un cruce: crea las diferencias nuevas, actualiza las
 * que ya estaban (sin tocar su estado ni su resolución) y marca como "ya no
 * aparece" las del mismo rango de fechas que esta vez no salieron. Cerrar sigue
 * siendo trabajo de una persona.
 */
export async function aplicarCruce(cargaId: number, desde: string, hasta: string, difs: readonly Diferencia[], por: string): Promise<{ nuevas: number }> {
  const ts = ahora()
  const existentes = new Map((await listarDiferencias()).map((d) => [d.clave, d]))
  const stmts: { sql: string; args: any[] }[] = []
  let nuevas = 0
  for (const d of difs) {
    const ya = existentes.get(d.clave)
    if (!ya) {
      nuevas++
      stmts.push({
        sql: `INSERT INTO fin_diferencias (clave, origen, tipo, grupo, documento, tercero_nit, tercero_nombre, fecha_doc, valor_dian, valor_siigo, detalle, estado, vigente, carga_id, ultimo_cruce, historial, creado_por, created_at, updated_at)
              VALUES (?, 'cruce', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'abierta', 1, ?, ?, ?, ?, ?, ?)`,
        args: [d.clave, d.tipo, d.grupo, d.documento.slice(0, 80), d.terceroNit, d.terceroNombre.slice(0, 200), d.fecha, d.valorDian, d.valorSiigo, d.detalle.slice(0, 600), cargaId, ts, JSON.stringify([{ fecha: ts, por, texto: 'Encontrada en el cruce con Siigo.' }]), por, ts, ts],
      })
    } else {
      const hist = ya.vigente ? ya.historial : [...ya.historial, { fecha: ts, por, texto: 'Volvió a aparecer en el cruce.' }]
      stmts.push({
        sql: `UPDATE fin_diferencias SET detalle = ?, valor_dian = ?, valor_siigo = ?, tercero_nombre = CASE WHEN ? <> '' THEN ? ELSE tercero_nombre END, vigente = 1, carga_id = ?, ultimo_cruce = ?, historial = ?, updated_at = ? WHERE id = ?`,
        args: [d.detalle.slice(0, 600), d.valorDian, d.valorSiigo, d.terceroNombre, d.terceroNombre.slice(0, 200), cargaId, ts, JSON.stringify(hist), ts, ya.id],
      })
    }
  }
  const claves = new Set(difs.map((d) => d.clave))
  for (const ya of existentes.values()) {
    if (ya.origen !== 'cruce' || !ya.vigente || claves.has(ya.clave) || ya.fecha_doc < desde || ya.fecha_doc > hasta) continue
    stmts.push({
      sql: `UPDATE fin_diferencias SET vigente = 0, ultimo_cruce = ?, historial = ?, updated_at = ? WHERE id = ?`,
      args: [ts, JSON.stringify([...ya.historial, { fecha: ts, por, texto: 'Ya no aparece en el último cruce: revise y ciérrela.' }]), ts, ya.id],
    })
  }
  if (stmts.length) await db().batch(stmts, 'write')
  return { nuevas }
}

export async function crearDiferenciaManual(p: { documento: string; tercero_nit: string; tercero_nombre: string; fecha_doc: string; valor_dian: number | null; valor_siigo: number | null; detalle: string; responsable: string; por: string }): Promise<number> {
  await asegurarEsquema()
  const ts = ahora()
  const r = await db().execute({
    sql: `INSERT INTO fin_diferencias (clave, origen, tipo, grupo, documento, tercero_nit, tercero_nombre, fecha_doc, valor_dian, valor_siigo, detalle, estado, responsable, vigente, historial, creado_por, created_at, updated_at)
          VALUES (?, 'manual', 'otra', '', ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
    args: [`manual:${ts}:${Math.random().toString(36).slice(2, 8)}`, p.documento.slice(0, 80), p.tercero_nit, p.tercero_nombre.slice(0, 200), p.fecha_doc, p.valor_dian, p.valor_siigo, p.detalle.slice(0, 600), p.responsable ? 'en_revision' : 'abierta', p.responsable.slice(0, 80), JSON.stringify([{ fecha: ts, por: p.por, texto: 'Registrada a mano.' }]), p.por, ts, ts],
  })
  return Number(r.lastInsertRowid)
}

export async function actualizarDiferencia(id: number, c: { estado?: EstadoDiferencia; responsable?: string; resolucion?: string; cerrada_por?: string; cerrada_at?: string }, entrada: EntradaHistorial): Promise<void> {
  const d = await leerDiferencia(id)
  if (!d) return
  const sets: string[] = []
  const args: any[] = []
  for (const k of ['estado', 'responsable', 'resolucion', 'cerrada_por', 'cerrada_at'] as const) {
    if (c[k] !== undefined) {
      sets.push(`${k} = ?`)
      args.push(String(c[k]).slice(0, 600))
    }
  }
  sets.push('historial = ?', 'updated_at = ?')
  args.push(JSON.stringify([...d.historial, entrada]), ahora(), id)
  await db().execute({ sql: `UPDATE fin_diferencias SET ${sets.join(', ')} WHERE id = ?`, args })
}

// ------------------------------------------------------------------ gastos bancarios

const filaRegla = (f: any): Regla => ({
  id: Number(f.id),
  nombre: String(f.nombre),
  palabras: json(f.palabras, []),
  tipo: String(f.tipo) as Regla['tipo'],
  banco: String(f.banco) as Regla['banco'],
  activa: !!Number(f.activa),
  orden: Number(f.orden),
})

/** Siembra las reglas de arranque una sola vez (si la tabla está vacía). */
export async function listarReglas(): Promise<Regla[]> {
  await asegurarEsquema()
  let r = await db().execute(`SELECT * FROM fin_reglas_gasto ORDER BY orden, id`)
  if (!r.rows.length) {
    const ts = ahora()
    await db().batch(
      REGLAS_INICIALES.map((x) => ({ sql: `INSERT INTO fin_reglas_gasto (nombre, palabras, tipo, banco, activa, orden, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)`, args: [x.nombre, JSON.stringify(x.palabras), x.tipo, x.banco, x.orden, ts, ts] })),
      'write',
    )
    r = await db().execute(`SELECT * FROM fin_reglas_gasto ORDER BY orden, id`)
  }
  return (r.rows as any[]).map(filaRegla)
}

export async function guardarRegla(id: number | null, x: Omit<Regla, 'id'>): Promise<number> {
  const ts = ahora()
  if (id) {
    await db().execute({ sql: `UPDATE fin_reglas_gasto SET nombre = ?, palabras = ?, tipo = ?, banco = ?, activa = ?, orden = ?, updated_at = ? WHERE id = ?`, args: [x.nombre, JSON.stringify(x.palabras), x.tipo, x.banco, x.activa ? 1 : 0, x.orden, ts, id] })
    return id
  }
  const r = await db().execute({ sql: `INSERT INTO fin_reglas_gasto (nombre, palabras, tipo, banco, activa, orden, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, args: [x.nombre, JSON.stringify(x.palabras), x.tipo, x.banco, x.activa ? 1 : 0, x.orden, ts, ts] })
  return Number(r.lastInsertRowid)
}

export interface ExtractoFila {
  id: number
  banco: string
  cuenta: string
  archivo: string
  desde: string
  hasta: string
  movimientos: number
  nuevos: number
  subido_por: string
  created_at: string
}

export async function listarExtractos(): Promise<ExtractoFila[]> {
  await asegurarEsquema()
  const r = await db().execute(`SELECT * FROM fin_extractos ORDER BY id DESC LIMIT 36`)
  return (r.rows as any[]).map((f) => ({ id: Number(f.id), banco: String(f.banco), cuenta: String(f.cuenta), archivo: String(f.archivo), desde: String(f.desde), hasta: String(f.hasta), movimientos: Number(f.movimientos), nuevos: Number(f.nuevos), subido_por: String(f.subido_por), created_at: String(f.created_at) }))
}

/** Guarda un extracto y sus movimientos ya clasificados. Los que ya estaban (misma clave) se ignoran. */
export async function crearExtracto(p: { banco: string; cuenta: string; archivo: string; movimientos: readonly Movimiento[]; claves: readonly string[]; reglas: readonly Regla[]; por: string }): Promise<{ id: number; nuevos: number }> {
  await asegurarEsquema()
  const ts = ahora()
  const fechas = p.movimientos.map((m) => m.fecha).sort()
  const r = await db().execute({
    sql: `INSERT INTO fin_extractos (banco, cuenta, archivo, desde, hasta, movimientos, nuevos, subido_por, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    args: [p.banco, p.cuenta, p.archivo.slice(0, 200), fechas[0] ?? '', fechas[fechas.length - 1] ?? '', p.movimientos.length, p.por, ts],
  })
  const id = Number(r.lastInsertRowid)
  const antes = Number((await db().execute(`SELECT COUNT(*) AS n FROM fin_movimientos`)).rows[0]?.n ?? 0)
  const stmts = p.movimientos.map((m, i) => {
    const regla = clasificar({ ...m, banco: p.banco }, p.reglas)
    return {
      sql: `INSERT OR IGNORE INTO fin_movimientos (extracto_id, banco, cuenta, fecha, descripcion, referencia, valor, tipo_gasto, regla_id, manual, clave, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      args: [id, p.banco, p.cuenta, m.fecha, m.descripcion, m.referencia, m.valor, regla?.tipo ?? '', regla?.id ?? null, p.claves[i]!, ts],
    }
  })
  for (let i = 0; i < stmts.length; i += 200) await db().batch(stmts.slice(i, i + 200), 'write')
  const despues = Number((await db().execute(`SELECT COUNT(*) AS n FROM fin_movimientos`)).rows[0]?.n ?? 0)
  const nuevos = despues - antes
  await db().execute({ sql: `UPDATE fin_extractos SET nuevos = ? WHERE id = ?`, args: [nuevos, id] })
  return { id, nuevos }
}

export interface MovimientoFila {
  id: number
  extracto_id: number
  banco: string
  cuenta: string
  fecha: string
  descripcion: string
  referencia: string
  valor: number
  tipo_gasto: string
  regla_id: number | null
  manual: boolean
}

const filaMov = (f: any): MovimientoFila => ({
  id: Number(f.id),
  extracto_id: Number(f.extracto_id),
  banco: String(f.banco),
  cuenta: String(f.cuenta),
  fecha: String(f.fecha),
  descripcion: String(f.descripcion),
  referencia: String(f.referencia),
  valor: Number(f.valor),
  tipo_gasto: String(f.tipo_gasto),
  regla_id: numONull(f.regla_id),
  manual: !!Number(f.manual),
})

/** Salidas de dinero desde una fecha (las que pueden ser gasto bancario). */
export async function salidasDesde(desde: string): Promise<MovimientoFila[]> {
  await asegurarEsquema()
  const r = await db().execute({ sql: `SELECT * FROM fin_movimientos WHERE valor < 0 AND fecha >= ? ORDER BY fecha DESC, id DESC`, args: [desde] })
  return (r.rows as any[]).map(filaMov)
}

export async function leerMovimiento(id: number): Promise<MovimientoFila | null> {
  const r = await db().execute({ sql: `SELECT * FROM fin_movimientos WHERE id = ?`, args: [id] })
  return r.rows[0] ? filaMov(r.rows[0]) : null
}

/** Vuelve a aplicar las reglas a todo lo que no se clasificó a mano. Devuelve cuántos cambiaron. */
export async function reclasificar(reglas: readonly Regla[]): Promise<number> {
  const r = await db().execute(`SELECT * FROM fin_movimientos WHERE manual = 0 AND valor < 0`)
  const stmts: { sql: string; args: any[] }[] = []
  for (const m of (r.rows as any[]).map(filaMov)) {
    const regla = clasificar(m, reglas)
    const tipo = regla?.tipo ?? ''
    const rid = regla?.id ?? null
    if (tipo !== m.tipo_gasto || rid !== m.regla_id) stmts.push({ sql: `UPDATE fin_movimientos SET tipo_gasto = ?, regla_id = ? WHERE id = ?`, args: [tipo, rid, m.id] })
  }
  for (let i = 0; i < stmts.length; i += 200) await db().batch(stmts.slice(i, i + 200), 'write')
  return stmts.length
}

/** Clasificación a mano: las reglas ya no la cambian. `tipo` vacío = no es gasto bancario. `null` = devolverla a las reglas. */
export async function clasificarMovimiento(id: number, tipo: string | null, reglas: readonly Regla[]): Promise<void> {
  if (tipo === null) {
    const m = await leerMovimiento(id)
    if (!m) return
    const regla = clasificar(m, reglas)
    await db().execute({ sql: `UPDATE fin_movimientos SET tipo_gasto = ?, regla_id = ?, manual = 0 WHERE id = ?`, args: [regla?.tipo ?? '', regla?.id ?? null, id] })
    return
  }
  await db().execute({ sql: `UPDATE fin_movimientos SET tipo_gasto = ?, regla_id = NULL, manual = 1 WHERE id = ?`, args: [tipo, id] })
}

// ------------------------------------------------------------------ caja y parámetros de nómina

export async function leerParametrosNomina(): Promise<Parametros> {
  await asegurarEsquema()
  const r = await db().execute(`SELECT valor FROM fin_config WHERE clave = 'parametrosNomina'`)
  return { ...PARAMETROS_INICIALES, ...json<Partial<Parametros>>(r.rows[0] ? (r.rows[0] as any).valor : '', {}) }
}

export async function guardarParametrosNomina(p: Parametros): Promise<void> {
  await db().execute({
    sql: `INSERT INTO fin_config (clave, valor, updated_at) VALUES ('parametrosNomina', ?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor, updated_at = excluded.updated_at`,
    args: [JSON.stringify(p), ahora()],
  })
}

export interface Saldo {
  id: number
  fecha: string
  valor: number
  nota: string
  por: string
  created_at: string
}

export async function listarSaldos(limite = 12): Promise<Saldo[]> {
  await asegurarEsquema()
  const r = await db().execute({ sql: `SELECT * FROM fin_saldos ORDER BY fecha DESC, id DESC LIMIT ?`, args: [limite] })
  return (r.rows as any[]).map((f) => ({ id: Number(f.id), fecha: String(f.fecha), valor: Number(f.valor), nota: String(f.nota), por: String(f.por), created_at: String(f.created_at) }))
}

export async function registrarSaldo(fecha: string, valor: number, nota: string, por: string): Promise<number> {
  await asegurarEsquema()
  const r = await db().execute({ sql: `INSERT INTO fin_saldos (fecha, valor, nota, por, created_at) VALUES (?, ?, ?, ?, ?)`, args: [fecha, valor, nota.slice(0, 200), por, ahora()] })
  return Number(r.lastInsertRowid)
}
