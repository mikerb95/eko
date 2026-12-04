/**
 * Terceros de Books que faltan en Siigo (módulo 6): revisar, y crear en Siigo
 * con la aprobación de Finanzas. Reglas en terceros.ts.
 *
 * Es la ÚNICA escritura del panel en Siigo. Antes de crear:
 * - Finanzas revisa la tarjeta de antes (lo que hay en Siigo: nada) y después
 *   (exactamente lo que se va a crear) y la aprueba;
 * - el servidor vuelve a validar los datos y vuelve a preguntar a Siigo si ese
 *   número ya existe, por si alguien lo creó a mano o un intento anterior sí
 *   alcanzó a crearlo;
 * - el número queda reservado en fin_terceros_creados para que dos clics o dos
 *   personas no lo creen dos veces.
 *
 * Permisos: Finanzas y el admin técnico revisan y crean. Gerencia ve.
 * Necesita ZohoBooks.contacts.READ y un usuario de Siigo que pueda crear terceros.
 */
import { UserError } from '../apiError.ts'
import { asegurarEsquema, cliente } from '../db.ts'
import { SiigoError, siigoConfigurado, siigoFetch, siigoTodas } from '../siigo.ts'
import { booksConfigured } from '../zoho.ts'
import { todasBooks } from './booksSiigoDatos.ts'
import * as D from './datos.ts'
import { CIUDADES_DANE, cruzarTerceros, cuerpoSiigo, limpiarDatos, problemasTercero, propuestaDesdeBooks, resumenDatos, terceroDeBooks, terceroDeSiigo, TIPOS_ID, type CruceTerceros } from './terceros.ts'
import type { Sesion } from './acciones.ts'

const VEN = ['finanzas', 'gerencia', 'admin']
const PREPARAN = ['finanzas', 'admin']
const exigir = (s: Sesion, roles: string[], que: string) => {
  if (!roles.includes(s.rol)) throw new UserError(`Su rol no puede ${que}.`)
}
const ahora = () => new Date().toISOString()
const db = () => cliente()

interface Creado {
  identificacion: string
  nombre: string
  siigo_id: string
  estado: 'creando' | 'creado' | 'ya_existia' | 'fallido'
  error: string
  por: string
  updated_at: string
}

async function creados(): Promise<Creado[]> {
  const r = await db().execute(`SELECT identificacion, nombre, siigo_id, estado, error, por, updated_at FROM fin_terceros_creados ORDER BY updated_at DESC`)
  return (r.rows as any[]).map((f) => ({ identificacion: String(f.identificacion), nombre: String(f.nombre), siigo_id: String(f.siigo_id), estado: String(f.estado) as Creado['estado'], error: String(f.error), por: String(f.por), updated_at: String(f.updated_at) }))
}

async function ultimaConsulta(): Promise<{ resultado: CruceTerceros; truncado: boolean; por: string; at: string } | null> {
  const r = await db().execute(`SELECT * FROM fin_terceros_consultas ORDER BY id DESC LIMIT 1`)
  const f = r.rows[0] as any
  if (!f) return null
  try {
    return { resultado: JSON.parse(String(f.resultado)), truncado: !!Number(f.truncado), por: String(f.por), at: String(f.created_at) }
  } catch {
    return null
  }
}

export async function estadoTerceros(s: Sesion) {
  if (!VEN.includes(s.rol)) return null
  await asegurarEsquema()
  const [ult, hechos] = await Promise.all([ultimaConsulta(), creados()])
  const hecho = new Map(hechos.map((h) => [h.identificacion, h]))
  // Lo que ya se creó desde el panel sale de "faltan" aunque la revisión sea de antes.
  const faltan = (ult?.resultado.faltan ?? []).filter((t) => !['creado', 'ya_existia'].includes(hecho.get(t.identificacion)?.estado ?? ''))
  return {
    conexion: { books: booksConfigured(), siigo: siigoConfigurado() },
    ultima: ult ? { at: ult.at, por: ult.por, truncado: ult.truncado, conteo: ult.resultado.conteo } : null,
    faltan: faltan.map((t) => ({ ...t, propuesta: propuestaDesdeBooks(t), intento: hecho.get(t.identificacion) ?? null })),
    sinIdentificacion: (ult?.resultado.sinIdentificacion ?? []).map((t) => ({ contactId: t.contactId, nombre: t.nombre, tipo: t.tipo })),
    diferencias: ult?.resultado.diferencias ?? [],
    creados: hechos.filter((h) => h.estado !== 'creando').slice(0, 30),
    tiposId: TIPOS_ID,
    ciudades: CIUDADES_DANE,
    puede: { crear: PREPARAN.includes(s.rol) },
  }
}

/** ¿Siigo ya tiene ese número? Devuelve su id o ''. */
async function idEnSiigo(identificacion: string): Promise<string> {
  const r = await siigoFetch('/v1/customers', { query: { identification: identificacion, page_size: 25 } })
  const filas: any[] = Array.isArray(r?.results) ? r.results : []
  const t = filas.map(terceroDeSiigo).find((x) => x.identificacion === identificacion)
  return t?.id ?? ''
}

type Accion = (s: Sesion, b: any) => Promise<unknown>

export const ACCIONES_TERCEROS: Record<string, Accion> = {
  async tr_revisar(s) {
    exigir(s, PREPARAN, 'revisar los terceros')
    if (!booksConfigured()) throw new UserError('Zoho Books no está conectado: faltan las credenciales de Zoho o ZOHO_BOOKS_ORG_ID.')
    if (!siigoConfigurado()) throw new UserError('Siigo no está conectado: faltan SIIGO_USERNAME y SIIGO_ACCESS_KEY.')
    await asegurarEsquema()
    const contactos = await todasBooks('contacts?filter_by=Status.Active', 'contacts')
    const siigo = await siigoTodas('/v1/customers')
    const resultado = cruzarTerceros(contactos.filas.map(terceroDeBooks), siigo.filas.map(terceroDeSiigo))
    const truncado = contactos.truncado || siigo.truncado
    await db().execute({ sql: `INSERT INTO fin_terceros_consultas (resultado, truncado, por, created_at) VALUES (?, ?, ?, ?)`, args: [JSON.stringify(resultado), truncado ? 1 : 0, s.usuario, ahora()] })
    await db().execute(`DELETE FROM fin_terceros_consultas WHERE id NOT IN (SELECT id FROM fin_terceros_consultas ORDER BY id DESC LIMIT 5)`)
    return { conteo: resultado.conteo, faltan: resultado.faltan.length, diferencias: resultado.diferencias.length }
  },

  /** Lo que se crearía, en palabras, sin escribir nada. Es la tarjeta de "después". */
  async tr_vista(s, b) {
    exigir(s, PREPARAN, 'preparar terceros')
    const d = limpiarDatos(b.datos)
    return { problemas: problemasTercero(d), resumen: resumenDatos(d) }
  },

  /** Finanzas aprobó la tarjeta: se crea en Siigo. */
  async tr_crear(s, b) {
    exigir(s, PREPARAN, 'crear terceros en Siigo')
    if (!siigoConfigurado()) throw new UserError('Siigo no está conectado: faltan SIIGO_USERNAME y SIIGO_ACCESS_KEY.')
    if (b.aprobado !== true) throw new UserError('Revise la tarjeta y apruébela antes de crear.')
    await asegurarEsquema()
    const d = limpiarDatos(b.datos)
    const problemas = problemasTercero(d)
    if (problemas.length) throw new UserError(problemas.join(' '))
    const nombre = d.persona === 'company' ? d.razonSocial : `${d.nombres} ${d.apellidos}`
    const cuerpo = cuerpoSiigo(d)
    const ts = ahora()

    // Reservar el número. Si ya quedó creado, no se repite; si un intento anterior falló o se quedó a medias, se reintenta.
    const previo = (await db().execute({ sql: `SELECT estado, updated_at FROM fin_terceros_creados WHERE identificacion = ?`, args: [d.identificacion] })).rows[0] as any
    if (previo && ['creado', 'ya_existia'].includes(String(previo.estado))) throw new UserError(`Ese número ya quedó en Siigo (${String(previo.estado) === 'creado' ? 'creado desde el panel' : 'ya existía'}).`)
    if (previo && String(previo.estado) === 'creando' && Date.now() - Date.parse(String(previo.updated_at)) < 60_000) throw new UserError('Ya se está creando ese tercero. Espere un momento y vuelva a abrir la lista.')
    await db().execute({
      sql: `INSERT INTO fin_terceros_creados (identificacion, books_contact_id, nombre, estado, enviado, por, created_at, updated_at) VALUES (?, ?, ?, 'creando', ?, ?, ?, ?)
            ON CONFLICT(identificacion) DO UPDATE SET books_contact_id = excluded.books_contact_id, nombre = excluded.nombre, estado = 'creando', enviado = excluded.enviado, error = '', por = excluded.por, updated_at = excluded.updated_at`,
      args: [d.identificacion, String(b.contactId || ''), nombre, JSON.stringify(cuerpo), s.usuario, ts, ts],
    })
    const terminar = (estado: Creado['estado'], siigoId: string, error = '') =>
      db().execute({ sql: `UPDATE fin_terceros_creados SET estado = ?, siigo_id = ?, error = ?, updated_at = ? WHERE identificacion = ?`, args: [estado, siigoId, error.slice(0, 500), ahora(), d.identificacion] })

    try {
      const existente = await idEnSiigo(d.identificacion)
      if (existente) {
        await terminar('ya_existia', existente)
        await D.anotarEvento({ accion: 'tercero_ya_existia', detalle: `${nombre} (${d.identificacion}) ya estaba en Siigo: no se creó otra vez.`, usuario: s.usuario, rol: s.rol })
        return { estado: 'ya_existia', nombre }
      }
      const r = await siigoFetch('/v1/customers', { metodo: 'POST', cuerpo })
      const id = String(r?.id || '')
      await terminar('creado', id)
      await D.anotarEvento({ accion: 'tercero_creado', detalle: `Tercero creado en Siigo con aprobación de ${s.nombre}: ${nombre} (${TIPOS_ID[d.idType]} ${d.identificacion}).`, usuario: s.usuario, rol: s.rol })
      return { estado: 'creado', nombre, id }
    } catch (e: any) {
      if (e instanceof SiigoError && e.codigo === 'already_exists') {
        await terminar('ya_existia', '')
        return { estado: 'ya_existia', nombre }
      }
      const msg = e instanceof SiigoError ? e.message : 'No se pudo hablar con Siigo.'
      await terminar('fallido', '', msg)
      throw new UserError(`${msg} El tercero no se creó; corrija y vuelva a intentar.`)
    }
  },
}
