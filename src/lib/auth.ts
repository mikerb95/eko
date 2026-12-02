// Lightweight session auth: HMAC-signed cookie, no external deps.
// El secreto viene de AUTH_SECRET; las credenciales viven en la tabla users (src/lib/users.ts).

export const SESSION_COOKIE = 'eko_admin'
export const SESSION_TTL_SECONDS = 60 * 60 * 8 // 8h
// Una capacitación dura 4 horas y nadie puede quedar por fuera en medio: si a
// la sesión le quedan menos de 4 h y la persona la está usando, el middleware
// la renueva por otras 8 h. Tope absoluto de 16 h desde el login, para que un
// usuario borrado o con otro rol no conserve el acceso indefinidamente.
const SESSION_RENEW_BELOW_SECONDS = 60 * 60 * 4
const SESSION_MAX_SECONDS = 60 * 60 * 16

function env(key: string, fallback = ''): string {
  return (import.meta.env as any)[key] || (process.env as any)[key] || fallback
}

function requireEnv(key: string, devFallback: string): string {
  const value = env(key)
  if (value) return value
  if (import.meta.env.PROD) {
    throw new Error(`Missing required environment variable: ${key}`)
  }
  return devFallback
}

function getSecret(): string {
  return requireEnv('AUTH_SECRET', 'dev-insecure-secret-change-me')
}

// ---- base64url helpers ----
function b64url(bytes: Uint8Array): string {
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
function b64urlToBytes(s: string): Uint8Array {
  s = s.replace(/-/g, '+').replace(/_/g, '/')
  while (s.length % 4) s += '='
  const bin = atob(s)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}
const enc = new TextEncoder()

async function hmac(data: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', enc.encode(getSecret()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(data))
  return new Uint8Array(sig)
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export interface Session {
  u: string // username
  n: string // display name
  r: string // role
  exp: number // vence (segundos epoch)
  ini: number // login original (segundos epoch)
}

export async function createSession(user: { username: string; name: string; role: string }, ini?: number): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  const inicio = ini ?? now
  const payload = b64url(enc.encode(JSON.stringify({
    u: user.username,
    n: user.name,
    r: user.role,
    ini: inicio,
    exp: Math.min(now + SESSION_TTL_SECONDS, inicio + SESSION_MAX_SECONDS),
  })))
  const sig = b64url(await hmac(payload))
  return `${payload}.${sig}`
}

export async function verifySession(token: string | undefined | null): Promise<Session | null> {
  if (!token || !token.includes('.')) return null
  const [payload, sig] = token.split('.')
  const expected = b64url(await hmac(payload))
  if (!timingSafeEqual(sig, expected)) return null
  try {
    const data = JSON.parse(new TextDecoder().decode(b64urlToBytes(payload)))
    if (typeof data.exp !== 'number' || data.exp < Math.floor(Date.now() / 1000)) return null
    if (typeof data.u !== 'string' || typeof data.r !== 'string') return null // sesiones antiguas sin rol: re-login
    const ini = typeof data.ini === 'number' ? data.ini : data.exp - SESSION_TTL_SECONDS
    return { u: data.u, n: String(data.n || data.u), r: data.r, exp: data.exp, ini }
  } catch {
    return null
  }
}

/** Token renovado si a la sesión le quedan menos de 4 h y no pasa el tope; si no, null. */
export async function renovarSession(s: Session): Promise<string | null> {
  const now = Math.floor(Date.now() / 1000)
  if (s.exp - now >= SESSION_RENEW_BELOW_SECONDS) return null
  if (s.ini + SESSION_MAX_SECONDS <= s.exp) return null
  return createSession({ username: s.u, name: s.n, role: s.r }, s.ini)
}

export function sessionCookie(token: string, secure: boolean): string {
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ]
  if (secure) parts.push('Secure')
  return parts.join('; ')
}

export function clearCookie(secure: boolean): string {
  const parts = [`${SESSION_COOKIE}=`, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0']
  if (secure) parts.push('Secure')
  return parts.join('; ')
}

// ---- Pase de la sala de capacitación ----
// Quien entra por el QR del proyector no tiene cuenta: escribe su nombre,
// correo y área y le llega este pase firmado dentro del enlace del correo,
// válido solo para esa capacitación y ese día. No abre nada más del sitio (verifySession lo rechaza porque no
// trae usuario ni rol).

export const SALA_COOKIE = 'eko_sala'
// El PC vinculado con el código de dos números (/pc) recibe el mismo pase en
// otra cookie: con ella solo se ve la presentación siguiendo la escena; no
// vota ni pregunta (la API de la sala solo lee eko_sala).
export const PC_COOKIE = 'eko_pc'
export const SALA_TTL_SECONDS = 60 * 60 * 14

export interface PaseSala {
  a: number // id en ac_taller_asistentes
  t: number // capacitación
  f: string // día (AAAA-MM-DD, Bogotá)
}

export async function crearPaseSala(p: PaseSala): Promise<string> {
  const payload = b64url(enc.encode(JSON.stringify({ k: 'sala', ...p, exp: Math.floor(Date.now() / 1000) + SALA_TTL_SECONDS })))
  return `${payload}.${b64url(await hmac(payload))}`
}

/**
 * Código de cuatro números de la sala (Mike, 2026-12-02: reemplaza el enlace
 * por correo). Sale firmado de la capacitación y el día, así que cambia cada
 * sábado sin guardar nada; la API además exige que la sesión esté en curso.
 * Va en el QR (/sala/<código>) y se muestra en pantalla para escribirlo a mano.
 */
export async function codigoSala(taller: number, fecha: string): Promise<string> {
  const h = await hmac(`sala-codigo:${taller}:${fecha}`)
  const n = ((h[0]! << 24) | (h[1]! << 16) | (h[2]! << 8) | h[3]!) >>> 0
  return String(n % 10000).padStart(4, '0')
}

/**
 * El celular recuerda quién es la persona entre sábados (cookie eko_sala_yo
 * con su correo, firmada). Con ella y el QR del día entra sin escribir nada.
 * No da acceso por sí sola: sin el código de la sala no registra a nadie.
 */
export const SALA_YO_COOKIE = 'eko_sala_yo'
export const SALA_YO_TTL_SECONDS = 60 * 60 * 24 * 120

export async function crearYoSala(correo: string): Promise<string> {
  const payload = b64url(enc.encode(JSON.stringify({ k: 'sala-yo', c: correo, exp: Math.floor(Date.now() / 1000) + SALA_YO_TTL_SECONDS })))
  return `${payload}.${b64url(await hmac(payload))}`
}

export async function verificarYoSala(token: string | undefined | null): Promise<string | null> {
  if (!token || !token.includes('.')) return null
  const [payload, sig] = token.split('.')
  if (!timingSafeEqual(sig, b64url(await hmac(payload)))) return null
  try {
    const d = JSON.parse(new TextDecoder().decode(b64urlToBytes(payload)))
    if (d.k !== 'sala-yo' || typeof d.exp !== 'number' || d.exp < Math.floor(Date.now() / 1000) || typeof d.c !== 'string') return null
    return d.c
  } catch {
    return null
  }
}

export async function verificarPaseSala(token: string | undefined | null): Promise<PaseSala | null> {
  if (!token || !token.includes('.')) return null
  const [payload, sig] = token.split('.')
  if (!timingSafeEqual(sig, b64url(await hmac(payload)))) return null
  try {
    const d = JSON.parse(new TextDecoder().decode(b64urlToBytes(payload)))
    if (d.k !== 'sala' || typeof d.exp !== 'number' || d.exp < Math.floor(Date.now() / 1000)) return null
    if (!Number.isInteger(d.a) || !Number.isInteger(d.t) || typeof d.f !== 'string') return null
    return { a: d.a, t: d.t, f: d.f }
  } catch {
    return null
  }
}
