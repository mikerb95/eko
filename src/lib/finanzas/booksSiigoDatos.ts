/**
 * Books contra Siigo: trae los documentos de los dos lados, guarda cada
 * consulta y lleva la cuenta de lo que ya se le avisó a la contadora. Las
 * reglas del cruce están en booksSiigo.ts (puro).
 *
 * Solo lectura en Books y en Siigo. Gasto de peticiones por consulta:
 * - Books: contactos (para el NIT), facturas de proveedor y de venta del
 *   periodo, de a 200 por página.
 * - Siigo: compras de un año hacia atrás (para saber cómo se registra cada
 *   proveedor) y ventas del periodo, de a 100 por página. Con unas 50
 *   facturas al mes son unas 10 peticiones, lejos del tope de 100 por minuto.
 * Se pide con un botón, nunca al abrir el panel.
 *
 * Permisos de Zoho que hacen falta además de los del resumen:
 * ZohoBooks.bills.READ y ZohoBooks.contacts.READ.
 */
import { asegurarEsquema, cliente } from '../db.ts'
import { UserError } from '../apiError.ts'
import { booksConfigured, booksFetch } from '../zoho.ts'
import { siigoConfigurado, siigoTodas } from '../siigo.ts'
import { comprasEntre } from './siigo.ts'
import { compraDeBooks, compraDeSiigoBS, cruzarBooksSiigo, distintoALoDeSiempre, nitDeContacto, ventaDeBooks, ventaDeSiigoBS, type DiferenciaBS, type Novedad, type ResultadoBS } from './booksSiigo.ts'

const ahora = () => new Date().toISOString()
const db = () => cliente()

/** Días de más que se piden a Siigo alrededor del periodo (registros con otra fecha). */
export const MARGEN_SIIGO = 15
/** Días hacia atrás de compras de Siigo para el historial de cada proveedor. */
export const DIAS_HISTORIAL = 365
/** Periodo más largo que se deja consultar de una vez. */
export const MAX_DIAS = 184
const MAX_PAGINAS_BOOKS = 10

const masDias = (iso: string, d: number) => {
  const x = new Date(`${iso}T12:00:00Z`)
  x.setUTCDate(x.getUTCDate() + d)
  return x.toISOString().slice(0, 10)
}

export async function todasBooks(path: string, clave: string): Promise<{ filas: any[]; truncado: boolean }> {
  const filas: any[] = []
  for (let page = 1; page <= MAX_PAGINAS_BOOKS; page++) {
    const sep = path.includes('?') ? '&' : '?'
    const r = await booksFetch(`${path}${sep}per_page=200&page=${page}`)
    if (r.status !== 200 || r.body?.code !== 0) throw new UserError(`Zoho Books respondió ${r.status}: ${r.body?.message || 'sin detalle'}`)
    filas.push(...(r.body?.[clave] ?? []))
    if (!r.body?.page_context?.has_more_page) return { filas, truncado: false }
  }
  return { filas, truncado: true }
}

export interface ConsultaBS {
  desde: string
  hasta: string
  resultado: Omit<ResultadoBS, 'emparejados'>
  novedades: Novedad[]
  truncado: boolean
}

/** Consulta Books y Siigo y cruza. No guarda nada: eso lo hace guardarConsulta. */
export async function consultar(desde: string, hasta: string, hoy: string): Promise<ConsultaBS> {
  if (!booksConfigured()) throw new UserError('Zoho Books no está conectado: faltan las credenciales de Zoho o ZOHO_BOOKS_ORG_ID.')
  if (!siigoConfigurado()) throw new UserError('Siigo no está conectado: faltan SIIGO_USERNAME y SIIGO_ACCESS_KEY.')
  // Books en serie: contactos primero, porque de ahí sale el NIT de cada documento.
  const contactos = await todasBooks('contacts', 'contacts')
  const nits = new Map<string, string>()
  for (const c of contactos.filas) {
    const nit = nitDeContacto(c)
    if (nit) nits.set(String(c.contact_id), nit)
  }
  const bills = await todasBooks(`bills?date_start=${desde}&date_end=${hasta}`, 'bills')
  const facturas = await todasBooks(`invoices?date_start=${desde}&date_end=${hasta}`, 'invoices')
  const books = [...bills.filas.map((x) => compraDeBooks(x, nits)), ...facturas.filas.map((x) => ventaDeBooks(x, nits))]

  // Siigo: compras de un año (historial) y ventas del periodo con margen.
  const hastaSiigo = masDias(hasta, MARGEN_SIIGO) > hoy ? hoy : masDias(hasta, MARGEN_SIIGO)
  const compras = await comprasEntre(masDias(desde, -DIAS_HISTORIAL), hastaSiigo)
  const ventas = await siigoTodas('/v1/invoices', { date_start: masDias(desde, -MARGEN_SIIGO), date_end: hastaSiigo })
  const historial = compras.filas.map(compraDeSiigoBS)
  const cerca = historial.filter((c) => c.fecha >= masDias(desde, -MARGEN_SIIGO))
  const siigo = [...cerca, ...ventas.filas.filter((v) => !v?.annulled).map(ventaDeSiigoBS)]

  const { emparejados: _e, ...resultado } = cruzarBooksSiigo(books, siigo, { desde, hasta, hoy })
  const delPeriodo = historial.filter((c) => c.fecha >= desde && c.fecha <= hasta)
  return {
    desde,
    hasta,
    resultado,
    novedades: distintoALoDeSiempre(delPeriodo, historial),
    truncado: contactos.truncado || bills.truncado || facturas.truncado || compras.truncado || ventas.truncado,
  }
}

export function validarPeriodo(desde: unknown, hasta: unknown, hoy: string): { desde: string; hasta: string } {
  const re = /^\d{4}-\d{2}-\d{2}$/
  const d = String(desde || '')
  const h = String(hasta || '') || hoy
  if (!re.test(d) || !re.test(h)) throw new UserError('Elija las fechas del periodo.')
  if (d > h) throw new UserError('La fecha inicial va antes de la final.')
  if (h > hoy) throw new UserError('El periodo no puede terminar después de hoy.')
  const dias = (Date.parse(`${h}T12:00:00Z`) - Date.parse(`${d}T12:00:00Z`)) / 86_400_000
  if (dias > MAX_DIAS) throw new UserError('Consulte máximo seis meses de una vez.')
  return { desde: d, hasta: h }
}

// ------------------------------------------------------------------ base

export interface ConsultaGuardada extends ConsultaBS {
  id: number
  por: string
  created_at: string
}

export async function guardarConsulta(c: ConsultaBS, por: string): Promise<number> {
  await asegurarEsquema()
  const r = await db().execute({
    sql: `INSERT INTO fin_bs_consultas (desde, hasta, resultado, truncado, por, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
    args: [c.desde, c.hasta, JSON.stringify({ resultado: c.resultado, novedades: c.novedades }), c.truncado ? 1 : 0, por, ahora()],
  })
  // Solo se conservan las últimas 20: la historia está en los eventos.
  await db().execute(`DELETE FROM fin_bs_consultas WHERE id NOT IN (SELECT id FROM fin_bs_consultas ORDER BY id DESC LIMIT 20)`)
  return Number(r.lastInsertRowid)
}

export async function ultimaConsulta(): Promise<ConsultaGuardada | null> {
  await asegurarEsquema()
  const r = await db().execute(`SELECT * FROM fin_bs_consultas ORDER BY id DESC LIMIT 1`)
  const f = r.rows[0] as any
  if (!f) return null
  let datos: { resultado: ConsultaBS['resultado']; novedades: Novedad[] }
  try {
    datos = JSON.parse(String(f.resultado))
  } catch {
    return null
  }
  return { id: Number(f.id), desde: String(f.desde), hasta: String(f.hasta), resultado: datos.resultado, novedades: datos.novedades ?? [], truncado: !!Number(f.truncado), por: String(f.por), created_at: String(f.created_at) }
}

/** De estas claves, las que todavía no se avisaron. Las deja marcadas como avisadas. */
export async function reservarAvisos(claves: readonly string[]): Promise<Set<string>> {
  await asegurarEsquema()
  const nuevas = new Set<string>()
  const ts = ahora()
  for (const clave of claves) {
    const r = await db().execute({ sql: `INSERT OR IGNORE INTO fin_bs_avisados (clave, created_at) VALUES (?, ?)`, args: [clave, ts] })
    if (r.rowsAffected) nuevas.add(clave)
  }
  return nuevas
}

/** Si el correo falló, se liberan para avisarlas en la próxima consulta. */
export async function liberarAvisos(claves: Iterable<string>): Promise<void> {
  for (const clave of claves) await db().execute({ sql: `DELETE FROM fin_bs_avisados WHERE clave = ?`, args: [clave] })
}

const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export async function leerCorreoContadora(): Promise<string> {
  await asegurarEsquema()
  const r = await db().execute(`SELECT valor FROM fin_config WHERE clave = 'correoContadora'`)
  try {
    return r.rows[0] ? String(JSON.parse(String((r.rows[0] as any).valor)) || '') : ''
  } catch {
    return ''
  }
}

export async function guardarCorreoContadora(correo: string): Promise<string> {
  const c = String(correo || '').trim().toLowerCase()
  if (c && !CORREO.test(c)) throw new UserError('El correo no es válido.')
  await asegurarEsquema()
  await db().execute({
    sql: `INSERT INTO fin_config (clave, valor, updated_at) VALUES ('correoContadora', ?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor, updated_at = excluded.updated_at`,
    args: [JSON.stringify(c), ahora()],
  })
  return c
}

/** Lo que se le avisa a la contadora: faltantes con atraso, lo que no cuadra y lo registrado distinto. */
export function paraAvisar(d: readonly DiferenciaBS[], n: readonly Novedad[], diasAtraso: number): { clave: string; texto: string }[] {
  const dif = d.filter((x) => x.tipo !== 'falta_en_siigo' || (x.diasAtraso ?? 0) >= diasAtraso)
  return [...dif.map((x) => ({ clave: x.clave, texto: x.detalle })), ...n.map((x) => ({ clave: x.clave, texto: x.detalle }))]
}
