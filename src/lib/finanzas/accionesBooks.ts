/**
 * Pestaña "Books y Siigo" del panel de Finanzas (módulos 7 y 8): estado para
 * la pantalla y acciones. Las reglas están en booksSiigo.ts y los datos en
 * booksSiigoDatos.ts.
 *
 * Permisos: Finanzas, Gerencia y el admin técnico consultan y ponen el correo
 * de la contadora. Nada de esto escribe en Books ni en Siigo.
 *
 * Avisos: al terminar una consulta, lo que no cuadra, lo registrado distinto a
 * lo de siempre y lo que lleva DIAS_AVISO_FALTANTE días o más sin registrar en
 * Siigo se le envía a la contadora en un solo correo. Cada cosa se avisa una
 * vez (fin_bs_avisados); si el correo falla, se vuelve a intentar en la
 * próxima consulta.
 */
import { UserError } from '../apiError.ts'
import { hoyEnBogota } from '../agente/diasHabiles.ts'
import { LADO_TXT, TIPO_BS, TIPO_RARO } from './booksSiigo.ts'
import * as B from './booksSiigoDatos.ts'
import * as correo from './correo.ts'
import * as D from './datos.ts'
import type { Sesion } from './acciones.ts'

const ROLES = ['finanzas', 'gerencia', 'admin']
/** Días sin registrar en Siigo desde los que un faltante se le avisa a la contadora. */
export const DIAS_AVISO_FALTANTE = 5
/** Máximo de líneas en el correo: el detalle completo está en el panel. */
const MAX_LINEAS_CORREO = 25

const exigir = (s: Sesion) => {
  if (!ROLES.includes(s.rol)) throw new UserError('Su rol no puede usar el cruce de Books y Siigo.')
}

const masDias = (iso: string, d: number) => {
  const x = new Date(`${iso}T12:00:00Z`)
  x.setUTCDate(x.getUTCDate() + d)
  return x.toISOString().slice(0, 10)
}

export async function estadoBooks(s: Sesion, hoy = hoyEnBogota()) {
  if (!ROLES.includes(s.rol)) return null
  const [ultima, correoContadora] = await Promise.all([B.ultimaConsulta(), B.leerCorreoContadora()])
  return {
    ultima,
    correoContadora,
    diasAviso: DIAS_AVISO_FALTANTE,
    periodoSugerido: { desde: masDias(hoy, -60), hasta: hoy },
    tipos: TIPO_BS,
    tiposRaro: TIPO_RARO,
    lados: LADO_TXT,
  }
}

/** Errores de conexión de Books y de Siigo a un mensaje que la persona entienda. */
async function conConexion<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn()
  } catch (e: any) {
    if (e instanceof UserError) throw e
    console.error('[finanzas/booksSiigo]', e?.message || e)
    if (e?.name === 'SiigoError') throw new UserError(String(e.message))
    if (/OAuth falló/.test(String(e?.message))) throw new UserError('Zoho no aceptó las credenciales. Revise el permiso de Books (bills, contacts e invoices).')
    if (e?.name === 'TimeoutError') throw new UserError('Books o Siigo tardaron demasiado en responder. Intente de nuevo en un momento.')
    if (e instanceof TypeError) throw new UserError('No se pudo conectar con Books o con Siigo. Intente de nuevo en un momento.')
    throw e
  }
}

type Accion = (s: Sesion, b: any) => Promise<unknown>

export const ACCIONES_BOOKS: Record<string, Accion> = {
  async bs_consultar(s, b) {
    exigir(s)
    const hoy = hoyEnBogota()
    const { desde, hasta } = B.validarPeriodo(b.desde, b.hasta, hoy)
    const c = await conConexion(() => B.consultar(desde, hasta, hoy))
    await B.guardarConsulta(c, s.usuario)
    const r = c.resultado
    const faltan = r.diferencias.filter((d) => d.tipo === 'falta_en_siigo').length
    await D.anotarEvento({ accion: 'books_siigo', detalle: `Cruce del ${desde} al ${hasta}: ${faltan} sin registrar en Siigo, ${r.diferencias.length - faltan} que no cuadran, ${c.novedades.length} registradas distinto.`, usuario: s.usuario, rol: s.rol })

    // Aviso a la contadora, una vez por cosa.
    const para = await B.leerCorreoContadora()
    const lista = B.paraAvisar(r.diferencias, c.novedades, DIAS_AVISO_FALTANTE)
    if (!para || !lista.length) return { avisadas: 0, sinCorreo: !para }
    const nuevas = await B.reservarAvisos(lista.map((x) => x.clave))
    const enviar = lista.filter((x) => nuevas.has(x.clave))
    if (!enviar.length) return { avisadas: 0 }
    const filas: [string, string][] = enviar.slice(0, MAX_LINEAS_CORREO).map((x, i) => [String(i + 1), x.texto])
    if (enviar.length > MAX_LINEAS_CORREO) filas.push(['', `Y ${enviar.length - MAX_LINEAS_CORREO} más en el panel de Finanzas.`])
    const envio = await correo.avisoProveedores({
      to: [para],
      asunto: `Books y Siigo: ${enviar.length} ${enviar.length === 1 ? 'punto' : 'puntos'} por revisar`,
      titulo: 'Diferencias entre Zoho Books y Siigo',
      intro: `Cruce del ${desde} al ${hasta}. El panel no cambia nada en Siigo: estos puntos son para que usted los revise.`,
      filas,
      boton: '',
      query: '?tab=bookssiigo',
      alerta: true,
    })
    if (!envio.enviado) {
      await B.liberarAvisos(nuevas)
      return { avisadas: 0, errorCorreo: envio.motivo || 'no se pudo enviar' }
    }
    await D.anotarEvento({ accion: 'books_siigo_aviso', detalle: `${enviar.length} puntos avisados a ${para}.`, usuario: s.usuario, rol: s.rol })
    return { avisadas: enviar.length }
  },

  async bs_correo_contadora(s, b) {
    exigir(s)
    const c = await B.guardarCorreoContadora(String(b.correo || ''))
    await D.anotarEvento({ accion: 'books_siigo_correo', detalle: c ? `Avisos de Books y Siigo a ${c}.` : 'Sin correo para los avisos de Books y Siigo.', usuario: s.usuario, rol: s.rol })
    return { correo: c }
  },
}
