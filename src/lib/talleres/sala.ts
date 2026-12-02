/**
 * La sala del celular sin cuenta: quién es la persona según su pase firmado
 * (cookie eko_sala) y si ese pase sirve para la capacitación en curso. Solo
 * servidor; lo usan /academia/sala y /api/academia/sala.
 */
import type { AstroCookies } from 'astro'
import { SALA_COOKIE, SALA_TTL_SECONDS, SALA_YO_COOKIE, SALA_YO_TTL_SECONDS, crearPaseSala, crearYoSala, verificarPaseSala } from '../auth.ts'
import { hoyEnBogota } from '../agente/diasHabiles.ts'
import { anotar } from '../bitacora.ts'
import { tallerDe } from './index.ts'
import { asistenteDe, registrarAsistente, tallerEnCurso, type Asistente, type EstadoTaller } from './datos.ts'
import type { Taller } from './tipos.ts'
import type { RegistroSala } from './reglas.ts'

export interface SalaActual {
  /** La capacitación en curso, si hay. */
  estado: EstadoTaller | null
  t: Taller | null
  /** La persona registrada, solo si su pase es de esta capacitación y de hoy. */
  asistente: Asistente | null
}

export async function salaActual(token: string | undefined | null): Promise<SalaActual> {
  const estado = await tallerEnCurso()
  const t = estado ? (tallerDe(estado.taller) ?? null) : null
  if (!estado || !t) return { estado: null, t: null, asistente: null }
  const pase = await verificarPaseSala(token)
  if (!pase || pase.t !== t.n || pase.f !== hoyEnBogota()) return { estado, t, asistente: null }
  const asistente = await asistenteDe(pase.a)
  return { estado, t, asistente: asistente && asistente.taller === t.n ? asistente : null }
}

/**
 * Deja a la persona dentro de la sala: registra su asistencia de hoy y le
 * pone las dos cookies (el pase del día y la que recuerda su correo para los
 * sábados siguientes). Quien llama ya revisó el código de la sala.
 */
export async function entrarASala(t: Taller, r: RegistroSala, cookies: AstroCookies, ip: string, via: 'formulario' | 'recordado'): Promise<Asistente> {
  const hoy = hoyEnBogota()
  const { asistente: a, marcados } = await registrarAsistente(t, hoy, r)
  await anotar('sala_registro', {
    quien: `asistente:${a.id}`,
    taller: t.n,
    detalle: { nombre: r.nombre, apellido: r.apellido, correo: r.correo, area: r.area, cuenta: a.usuario_id, bloques: marcados, via },
    ip,
  })
  const seguro = import.meta.env.PROD
  cookies.set(SALA_COOKIE, await crearPaseSala({ a: a.id, t: t.n, f: hoy }), { path: '/', httpOnly: true, sameSite: 'lax', secure: seguro, maxAge: SALA_TTL_SECONDS })
  cookies.set(SALA_YO_COOKIE, await crearYoSala(r.correo), { path: '/', httpOnly: true, sameSite: 'lax', secure: seguro, maxAge: SALA_YO_TTL_SECONDS })
  return a
}
