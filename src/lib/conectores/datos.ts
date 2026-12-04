/**
 * Datos del control de conectores (/admin/conectores). Lee y escribe las
 * tablas con_* y prueba en vivo las integraciones del panel. Toda escritura
 * deja su huella en con_historial para la trazabilidad.
 *
 * Las pruebas en vivo solo LEEN: un listado de un elemento en Zoho, Books y
 * Siigo, y la lista de modelos en la API de Claude (no gasta tokens). El
 * correo y la llave de las tareas no se prueban: la única forma sería enviar
 * algo real.
 *
 * Solo servidor.
 */
import type { Client } from '@libsql/client'
import { asegurarEsquema, cliente } from '../db.ts'
import { UserError } from '../apiError.ts'
import { booksFetch, crmFetch } from '../zoho.ts'
import { siigoFetch } from '../siigo.ts'
import {
  AUTOMATIZACIONES_PORTAL,
  CONECTORES_CLAUDE,
  ESCRITURAS,
  ESTADOS_REGISTRO,
  INTEGRACIONES,
  evaluarAutomatizacion,
  evaluarIntegracion,
  evaluarRegistro,
  evaluarTarea,
  nombreConector,
  semaforoGeneral,
  type EstadoRegistro,
  type Escritura,
  type IdIntegracion,
  type Prueba,
  type Registro,
  type Tarea,
} from './catalogo.ts'

function env(key: string): string {
  return (import.meta.env as any)?.[key] || (globalThis as any)?.process?.env?.[key] || ''
}

const str = (v: unknown) => (v == null ? '' : String(v))
const num = (v: unknown) => Number(v ?? 0) || 0
const texto = (v: unknown, max: number) => str(v).trim().slice(0, max)

async function db(): Promise<Client> {
  await asegurarEsquema()
  return cliente()
}

async function anotar(c: Client, tipo: 'registro' | 'tarea' | 'prueba', ref: string | number, accion: string, detalle: string, quien: string) {
  await c.execute({
    sql: 'INSERT INTO con_historial (tipo, ref, accion, detalle, quien, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    args: [tipo, String(ref), accion, detalle.slice(0, 500), quien, new Date().toISOString()],
  })
}

// ─────────────────────────────────────────────── lectura

const aRegistro = (r: any): Registro => ({
  id: num(r.id),
  persona: str(r.persona),
  conector: str(r.conector),
  cuenta: str(r.cuenta),
  escritura: (ESCRITURAS as readonly string[]).includes(str(r.escritura)) ? (str(r.escritura) as Escritura) : 'preguntar',
  estado: (ESTADOS_REGISTRO as readonly string[]).includes(str(r.estado)) ? (str(r.estado) as EstadoRegistro) : 'conectado',
  verificado_at: str(r.verificado_at),
  verificado_por: str(r.verificado_por),
  nota: str(r.nota),
})

const listaIds = (v: unknown): string[] => {
  try {
    const a = JSON.parse(str(v) || '[]')
    return Array.isArray(a) ? a.map(String) : []
  } catch {
    return []
  }
}

const aTarea = (r: any): Tarea => ({
  id: num(r.id),
  nombre: str(r.nombre),
  persona: str(r.persona),
  horario: str(r.horario),
  conectores: listaIds(r.conectores),
  activa: num(r.activa) === 1,
  nota: str(r.nota),
})

/** Personas del panel: cuentas activas (menos participantes de la academia) y empleados sin cuenta. */
async function personas(c: Client): Promise<string[]> {
  const [u, e] = await Promise.all([
    c.execute("SELECT name, username FROM users WHERE active = 1 AND role != 'participante'"),
    c.execute("SELECT nombre FROM th_empleados WHERE usuario_id < 0 AND nombre != ''"),
  ])
  const nombres = [...u.rows.map((r: any) => str(r.name) || str(r.username)), ...e.rows.map((r: any) => str(r.nombre))]
  return [...new Set(nombres.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }))
}

export async function cargarEstado(ahora = new Date()) {
  const c = await db()
  const [pruebasR, registrosR, tareasR, historialR, gente] = await Promise.all([
    c.execute('SELECT * FROM con_pruebas'),
    c.execute('SELECT * FROM con_registros ORDER BY persona, conector'),
    c.execute('SELECT * FROM con_tareas ORDER BY persona, nombre'),
    c.execute('SELECT * FROM con_historial ORDER BY created_at DESC, id DESC LIMIT 80'),
    personas(c),
  ])
  const pruebas = new Map<string, Prueba>(
    pruebasR.rows.map((r: any) => [str(r.integracion), { ok: num(r.ok) === 1, detalle: str(r.detalle), probado_por: str(r.probado_por), probado_at: str(r.probado_at) }]),
  )
  const integraciones = INTEGRACIONES.map((i) => evaluarIntegracion(i, i.variables.filter((v) => !env(v)), pruebas.get(i.id) ?? null, ahora))
  const automatizaciones = AUTOMATIZACIONES_PORTAL.map((a) => evaluarAutomatizacion(a, integraciones))
  const registros = registrosR.rows.map(aRegistro).map((r) => ({ ...r, eval: evaluarRegistro(r, ahora) }))
  const tareas = tareasR.rows.map(aTarea).map((t) => ({ ...t, eval: evaluarTarea(t, registros, ahora) }))
  const semaforo = semaforoGeneral([...automatizaciones.map((a) => a.color), ...tareas.filter((t) => t.activa).map((t) => t.eval.color)])
  return {
    semaforo,
    integraciones,
    automatizaciones,
    registros,
    tareas,
    historial: historialR.rows.map((r: any) => ({ id: num(r.id), tipo: str(r.tipo), ref: str(r.ref), accion: str(r.accion), detalle: str(r.detalle), quien: str(r.quien), created_at: str(r.created_at) })),
    personas: gente,
    catalogo: CONECTORES_CLAUDE,
  }
}

export type EstadoConectores = Awaited<ReturnType<typeof cargarEstado>>

// ─────────────────────────────────────────────── pruebas en vivo

const TIMEOUT_MS = 10_000

async function probarAnthropic(): Promise<string> {
  const r = await fetch('https://api.anthropic.com/v1/models?limit=1', {
    headers: { 'x-api-key': env('ANTHROPIC_API_KEY'), 'anthropic-version': '2023-06-01' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (r.status === 401) throw new Error('la clave no es válida (401)')
  if (!r.ok) throw new Error(`respondió ${r.status}`)
  return 'La API de Claude aceptó la clave.'
}

async function probarZoho(f: typeof crmFetch, ruta: string, nombre: string): Promise<string> {
  const { status, body } = await f(ruta)
  if (status >= 400) throw new Error(`${nombre} respondió ${status}: ${str(body?.message || body?.code || 'sin detalle')}`)
  return `${nombre} respondió con permisos de lectura.`
}

async function probarSiigo(): Promise<string> {
  await siigoFetch('/v1/purchases', { query: { page: 1, page_size: 1 } })
  return 'Siigo aceptó las credenciales y respondió.'
}

const PROBAR: Partial<Record<IdIntegracion, () => Promise<string>>> = {
  anthropic: probarAnthropic,
  zoho_crm: () => probarZoho(crmFetch, 'Leads?per_page=1&fields=Last_Name', 'Zoho CRM'),
  zoho_books: () => probarZoho(booksFetch, 'invoices?per_page=1', 'Zoho Books'),
  siigo: probarSiigo,
}

export async function probarIntegracion(id: string, quien: string) {
  const integ = INTEGRACIONES.find((i) => i.id === id)
  const probar = PROBAR[id as IdIntegracion]
  if (!integ || !probar) throw new UserError('Esa integración no se puede probar desde aquí.')
  const faltan = integ.variables.filter((v) => !env(v))
  if (faltan.length) throw new UserError(`Primero hay que configurar en Vercel: ${faltan.join(', ')}.`)
  let ok = true
  let detalle = ''
  try {
    detalle = await probar()
  } catch (e) {
    ok = false
    // Solo el mensaje: nunca encabezados ni valores de las variables.
    detalle = (e instanceof Error ? e.message : 'Error sin detalle').slice(0, 300)
  }
  const c = await db()
  const at = new Date().toISOString()
  await c.execute({
    sql: `INSERT INTO con_pruebas (integracion, ok, detalle, probado_por, probado_at) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(integracion) DO UPDATE SET ok = excluded.ok, detalle = excluded.detalle, probado_por = excluded.probado_por, probado_at = excluded.probado_at`,
    args: [id, ok ? 1 : 0, detalle, quien, at],
  })
  await anotar(c, 'prueba', id, ok ? 'Prueba correcta' : 'Prueba fallida', `${integ.nombre}: ${detalle}`, quien)
  return { ok, detalle }
}

// ─────────────────────────────────────────────── conectores de cada persona

function validarConector(v: unknown): string {
  const c = texto(v, 60)
  if (!c) throw new UserError('Elija el conector.')
  return c
}

export async function guardarRegistro(b: any, quien: string) {
  const c = await db()
  const persona = texto(b.persona, 120)
  if (!persona) throw new UserError('Elija la persona.')
  const conector = validarConector(b.conector)
  const escritura: Escritura = (ESCRITURAS as readonly string[]).includes(b.escritura) ? b.escritura : 'preguntar'
  const estado: EstadoRegistro = (ESTADOS_REGISTRO as readonly string[]).includes(b.estado) ? b.estado : 'conectado'
  const cuenta = texto(b.cuenta, 160)
  const nota = texto(b.nota, 600)
  const ahora = new Date().toISOString()
  const verificarYa = b.verificar === true || b.verificar === 'on'
  const id = num(b.id)

  if (!id) {
    const r = await c.execute({
      sql: `INSERT INTO con_registros (persona, conector, cuenta, escritura, estado, verificado_at, verificado_por, nota, creado_por, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [persona, conector, cuenta, escritura, estado, verificarYa ? ahora : '', verificarYa ? quien : '', nota, quien, ahora, ahora],
    })
    const nuevo = Number(r.lastInsertRowid)
    await anotar(c, 'registro', nuevo, 'Conector registrado', `${nombreConector(conector)} de ${persona}${verificarYa ? ', verificado' : ''}.`, quien)
    return { id: nuevo }
  }

  const antes = await c.execute({ sql: 'SELECT * FROM con_registros WHERE id = ?', args: [id] })
  if (!antes.rows.length) throw new UserError('Ese registro ya no existe.', 404)
  const a = aRegistro(antes.rows[0])
  const cambios: string[] = []
  if (a.persona !== persona) cambios.push(`persona ${a.persona} → ${persona}`)
  if (a.conector !== conector) cambios.push(`conector ${nombreConector(a.conector)} → ${nombreConector(conector)}`)
  if (a.cuenta !== cuenta) cambios.push('cuenta')
  if (a.escritura !== escritura) cambios.push(`escritura ${a.escritura} → ${escritura}`)
  if (a.estado !== estado) cambios.push(`estado ${a.estado} → ${estado}`)
  if (a.nota !== nota) cambios.push('nota')
  await c.execute({
    sql: `UPDATE con_registros SET persona = ?, conector = ?, cuenta = ?, escritura = ?, estado = ?, nota = ?,
          verificado_at = CASE WHEN ? THEN ? ELSE verificado_at END, verificado_por = CASE WHEN ? THEN ? ELSE verificado_por END, updated_at = ?
          WHERE id = ?`,
    args: [persona, conector, cuenta, escritura, estado, nota, verificarYa ? 1 : 0, ahora, verificarYa ? 1 : 0, quien, ahora, id],
  })
  if (verificarYa) cambios.push('verificado')
  if (cambios.length) await anotar(c, 'registro', id, 'Conector actualizado', `${nombreConector(conector)} de ${persona}: ${cambios.join(', ')}.`, quien)
  return { id }
}

/** Verificar = alguien comprobó en el Claude de la persona que el conector responde. */
export async function verificarRegistro(id: number, quien: string) {
  const c = await db()
  const r = await c.execute({ sql: 'SELECT * FROM con_registros WHERE id = ?', args: [num(id)] })
  if (!r.rows.length) throw new UserError('Ese registro ya no existe.', 404)
  const a = aRegistro(r.rows[0])
  if (a.estado === 'retirado') throw new UserError('Está retirado: cámbielo a conectado antes de verificarlo.')
  const ahora = new Date().toISOString()
  await c.execute({ sql: "UPDATE con_registros SET estado = 'conectado', verificado_at = ?, verificado_por = ?, updated_at = ? WHERE id = ?", args: [ahora, quien, ahora, a.id] })
  await anotar(c, 'registro', a.id, 'Conector verificado', `${nombreConector(a.conector)} de ${a.persona}${a.estado === 'falla' ? ' (estaba con falla)' : ''}.`, quien)
}

export async function eliminarRegistro(id: number, quien: string) {
  const c = await db()
  const r = await c.execute({ sql: 'SELECT * FROM con_registros WHERE id = ?', args: [num(id)] })
  if (!r.rows.length) return
  const a = aRegistro(r.rows[0])
  await c.execute({ sql: 'DELETE FROM con_registros WHERE id = ?', args: [a.id] })
  await anotar(c, 'registro', a.id, 'Registro eliminado', `${nombreConector(a.conector)} de ${a.persona}.`, quien)
}

// ─────────────────────────────────────────────── tareas de cada persona

export async function guardarTarea(b: any, quien: string) {
  const c = await db()
  const nombre = texto(b.nombre, 160)
  if (!nombre) throw new UserError('Escriba el nombre de la tarea.')
  const persona = texto(b.persona, 120)
  if (!persona) throw new UserError('Elija la persona dueña de la tarea.')
  const conectores = [...new Set((Array.isArray(b.conectores) ? b.conectores : []).map((x: unknown) => texto(x, 60)).filter(Boolean))].slice(0, 12) as string[]
  if (!conectores.length) throw new UserError('Marque al menos un conector que la tarea necesite.')
  const horario = texto(b.horario, 120)
  const nota = texto(b.nota, 600)
  const activa = b.activa === false || b.activa === 'false' ? 0 : 1
  const ahora = new Date().toISOString()
  const id = num(b.id)
  const lista = conectores.map(nombreConector).join(', ')

  if (!id) {
    const r = await c.execute({
      sql: 'INSERT INTO con_tareas (nombre, persona, horario, conectores, activa, nota, creado_por, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      args: [nombre, persona, horario, JSON.stringify(conectores), activa, nota, quien, ahora, ahora],
    })
    const nuevo = Number(r.lastInsertRowid)
    await anotar(c, 'tarea', nuevo, 'Tarea registrada', `"${nombre}" de ${persona}, necesita ${lista}.`, quien)
    return { id: nuevo }
  }
  const antes = await c.execute({ sql: 'SELECT * FROM con_tareas WHERE id = ?', args: [id] })
  if (!antes.rows.length) throw new UserError('Esa tarea ya no existe.', 404)
  const a = aTarea(antes.rows[0])
  const cambios: string[] = []
  if (a.nombre !== nombre) cambios.push('nombre')
  if (a.persona !== persona) cambios.push(`persona ${a.persona} → ${persona}`)
  if (a.horario !== horario) cambios.push('horario')
  if (a.conectores.join() !== conectores.join()) cambios.push(`conectores: ${lista}`)
  if (a.activa !== (activa === 1)) cambios.push(activa ? 'reactivada' : 'pausada')
  if (a.nota !== nota) cambios.push('nota')
  await c.execute({
    sql: 'UPDATE con_tareas SET nombre = ?, persona = ?, horario = ?, conectores = ?, activa = ?, nota = ?, updated_at = ? WHERE id = ?',
    args: [nombre, persona, horario, JSON.stringify(conectores), activa, nota, ahora, id],
  })
  if (cambios.length) await anotar(c, 'tarea', id, 'Tarea actualizada', `"${nombre}": ${cambios.join(', ')}.`, quien)
  return { id }
}

export async function eliminarTarea(id: number, quien: string) {
  const c = await db()
  const r = await c.execute({ sql: 'SELECT * FROM con_tareas WHERE id = ?', args: [num(id)] })
  if (!r.rows.length) return
  const a = aTarea(r.rows[0])
  await c.execute({ sql: 'DELETE FROM con_tareas WHERE id = ?', args: [a.id] })
  await anotar(c, 'tarea', a.id, 'Tarea eliminada', `"${a.nombre}" de ${a.persona}.`, quien)
}
