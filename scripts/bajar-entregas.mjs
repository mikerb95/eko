/**
 * Baja al proyecto los documentos que la encargada de Finanzas subió en el
 * portal (/admin/finanzas/entregas), para usarlos al afinar el desarrollo.
 *
 *   npm run entregas:bajar
 *
 * Lee la tabla fin_entregas de la base de .env.local (producción) y descarga
 * cada archivo del Blob privado a data/finanzas/entregas/<documento>/. Esa
 * carpeta está en .gitignore: son extractos, nómina y RUT reales, nunca se
 * suben al repositorio. Lo que ya está en disco no se vuelve a bajar.
 */
import { createClient } from '@libsql/client'
import { get } from '@vercel/blob'
import { mkdir, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const url = process.env.DATABASE_URL || process.env.TURSO_DATABASE_URL
const authToken = process.env.DATABASE_AUTH_TOKEN || process.env.TURSO_AUTH_TOKEN
const token = process.env.BLOB_READ_WRITE_TOKEN
if (!url) { console.error('No hay base configurada (DATABASE_URL / TURSO_DATABASE_URL).'); process.exit(1) }
if (!token) { console.error('Falta BLOB_READ_WRITE_TOKEN en .env.local.'); process.exit(1) }

const CARPETA = resolve('data/finanzas/entregas')
const seguro = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').slice(-90)
const existe = (p) => stat(p).then(() => true, () => false)

const db = createClient({ url, authToken })
let filas
try {
  filas = (await db.execute(`SELECT id, pendiente_id, nombre, ruta, subido_nombre, created_at FROM fin_entregas WHERE quitado = 0 ORDER BY pendiente_id, id`)).rows
} catch (e) {
  if (String(e?.message).includes('no such table')) { console.log('Todavía no hay documentos: la tabla fin_entregas no existe en esta base.'); process.exit(0) }
  throw e
}
if (!filas.length) { console.log('Todavía no hay documentos subidos en el portal.'); process.exit(0) }

let nuevos = 0
for (const f of filas) {
  const dir = join(CARPETA, seguro(f.pendiente_id))
  const destino = join(dir, `${f.id}-${seguro(f.nombre)}`)
  if (await existe(destino)) { console.log(`  ya estaba  ${f.pendiente_id}/${f.nombre}`); continue }
  const r = await get(String(f.ruta), { access: 'private', token })
  if (r?.statusCode !== 200 || !r.stream) { console.error(`  no se pudo ${f.pendiente_id}/${f.nombre}`); continue }
  await mkdir(dir, { recursive: true })
  await writeFile(destino, new Uint8Array(await new Response(r.stream).arrayBuffer()))
  nuevos++
  console.log(`  bajado     ${f.pendiente_id}/${f.nombre}  (${f.subido_nombre}, ${String(f.created_at).slice(0, 10)})`)
}
console.log(`\n${nuevos} archivo${nuevos === 1 ? '' : 's'} nuevo${nuevos === 1 ? '' : 's'} en data/finanzas/entregas/ (${filas.length} en total).`)
