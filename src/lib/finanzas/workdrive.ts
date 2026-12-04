/**
 * Carpetas de soportes en Zoho WorkDrive: una por mes y, adentro, una por
 * banco, bajo la carpeta que indique WORKDRIVE_CARPETA_ID (el id que sale en
 * la dirección de la carpeta de soportes en WorkDrive). Si ya existen, se
 * usan; si no, se crean. El id y el enlace se guardan en fin_wd_carpetas para
 * no volver a buscarlas.
 *
 * Nada se borra ni se mueve en WorkDrive. Por validar con la cuenta real:
 * el nombre exacto del campo del enlace (`permalink`) en la respuesta.
 */
import { asegurarEsquema, cliente } from '../db.ts'
import { UserError } from '../apiError.ts'
import { workdriveFetch, zohoConfigured } from '../zoho.ts'
import { nombresCarpeta } from './soportesWorkDrive.ts'

function env(key: string): string {
  return (import.meta.env as any)?.[key] || (globalThis as any)?.process?.env?.[key] || ''
}

export function workdriveConfigurado(): boolean {
  return zohoConfigured() && !!env('WORKDRIVE_CARPETA_ID')
}

export interface Carpeta {
  id: string
  enlace: string
}

const enlaceDe = (d: any, id: string) => String(d?.attributes?.permalink || `https://workdrive.zoho.com/folder/${id}`)

function revisar(r: { status: number; body: any }, que: string) {
  if (r.status >= 200 && r.status < 300) return
  const e = Array.isArray(r.body?.errors) ? r.body.errors[0] : null
  throw new UserError(`WorkDrive no dejó ${que} (${r.status}${e?.title ? `: ${e.title}` : ''}).`)
}

/** Subcarpeta con ese nombre dentro de `padre`; la crea si no está. */
async function subcarpeta(padre: string, nombre: string): Promise<Carpeta> {
  const lista = await workdriveFetch(`files/${encodeURIComponent(padre)}/files?filter%5Btype%5D=folder&page%5Blimit%5D=200`)
  revisar(lista, 'leer la carpeta de soportes')
  const ya = (Array.isArray(lista.body?.data) ? lista.body.data : []).find((d: any) => String(d?.attributes?.name || '').trim().toLowerCase() === nombre.toLowerCase())
  if (ya) return { id: String(ya.id), enlace: enlaceDe(ya, String(ya.id)) }
  const nueva = await workdriveFetch('files', { method: 'POST', body: JSON.stringify({ data: { attributes: { name: nombre, parent_id: padre }, type: 'files' } }) })
  revisar(nueva, `crear la carpeta ${nombre}`)
  const d = nueva.body?.data
  if (!d?.id) throw new UserError('WorkDrive no devolvió la carpeta creada.')
  return { id: String(d.id), enlace: enlaceDe(d, String(d.id)) }
}

async function guardada(clave: string): Promise<Carpeta | null> {
  const r = await cliente().execute({ sql: `SELECT carpeta_id, enlace FROM fin_wd_carpetas WHERE clave = ?`, args: [clave] })
  const f = r.rows[0] as any
  return f ? { id: String(f.carpeta_id), enlace: String(f.enlace) } : null
}

async function guardar(clave: string, c: Carpeta) {
  await cliente().execute({
    sql: `INSERT INTO fin_wd_carpetas (clave, carpeta_id, enlace, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(clave) DO UPDATE SET carpeta_id = excluded.carpeta_id, enlace = excluded.enlace`,
    args: [clave, c.id, c.enlace, new Date().toISOString()],
  })
}

/** Carpeta del mes y banco, creándola si hace falta. */
export async function carpetaDelMes(mes: string, banco: string): Promise<Carpeta> {
  if (!workdriveConfigurado()) throw new UserError('WorkDrive no está conectado: faltan las credenciales de Zoho o WORKDRIVE_CARPETA_ID.')
  await asegurarEsquema()
  const n = nombresCarpeta(mes, banco)
  const claveBanco = `${n.mes}/${n.banco.toLowerCase()}`
  const ya = await guardada(claveBanco)
  if (ya) return ya
  let delMes = await guardada(n.mes)
  if (!delMes) {
    delMes = await subcarpeta(env('WORKDRIVE_CARPETA_ID'), n.mes)
    await guardar(n.mes, delMes)
  }
  const c = await subcarpeta(delMes.id, n.banco)
  await guardar(claveBanco, c)
  return c
}
