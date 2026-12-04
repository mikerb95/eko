/**
 * Portal de documentos pendientes de Finanzas: guarda y entrega los archivos
 * (tabla fin_entregas + Blob privado en finanzas/entregas/<pendiente>/) y
 * mantiene al día el checklist de /admin/conectores. Las reglas puras viven en
 * entregas.ts.
 */
import { UserError } from '../apiError.ts'
import { asegurarEsquema, cliente } from '../db.ts'
import { leerMarcas, marcarDesdePortal } from '../conectores/pendientesFinanzasDatos.ts'
import { documentos, estadoTrasCambio, instruccionDe, validarArchivo, vistaEntregas, type Entrega } from './entregas.ts'
import { guardar, leer } from './almacen.ts'

export const ROLES_ENTREGAS = ['admin', 'finanzas', 'gerencia']

export interface SesionEntregas {
  usuario: string
  nombre: string
  rol: string
}

const fila = (f: any): Entrega => ({
  id: Number(f.id),
  pendiente_id: String(f.pendiente_id),
  nombre: String(f.nombre),
  mime: String(f.mime),
  tamano: Number(f.tamano),
  nota: String(f.nota),
  subido_por: String(f.subido_por),
  subido_nombre: String(f.subido_nombre),
  created_at: String(f.created_at),
})

async function activas(): Promise<Entrega[]> {
  await asegurarEsquema()
  const r = await cliente().execute(`SELECT * FROM fin_entregas WHERE quitado = 0 ORDER BY id`)
  return r.rows.map(fila)
}

export async function estadoEntregas(s: SesionEntregas) {
  const [entregas, marcas] = await Promise.all([activas(), leerMarcas()])
  return { ...vistaEntregas(entregas, marcas), puedeSubir: ROLES_ENTREGAS.includes(s.rol) }
}

/** Después de subir o quitar, deja el checklist en el estado que corresponde. */
async function sincronizar(pendienteId: string, por: string) {
  const p = documentos().find((x) => x.id === pendienteId)
  if (!p) return
  const [entregas, marcas] = await Promise.all([activas(), leerMarcas()])
  const n = entregas.filter((e) => e.pendiente_id === pendienteId).length
  const cambio = estadoTrasCambio(marcas[pendienteId], n, instruccionDe(p).esperados)
  if (cambio) await marcarDesdePortal(pendienteId, cambio.estado, cambio.nota, por)
}

export async function subirEntrega(s: SesionEntregas, pendienteId: string, archivo: { nombre: string; datos: Uint8Array } | null, nota: string) {
  if (!ROLES_ENTREGAS.includes(s.rol)) throw new UserError('Su rol no puede subir documentos.')
  if (!archivo) throw new UserError('Elija un archivo.')
  const v = validarArchivo(pendienteId, archivo.nombre, archivo.datos.length)
  if (v.ok === false) throw new UserError(v.motivo)
  const ruta = await guardar(`entregas/${pendienteId}`, archivo.nombre, archivo.datos, v.mime)
  await cliente().execute({
    sql: `INSERT INTO fin_entregas (pendiente_id, nombre, mime, tamano, ruta, nota, subido_por, subido_nombre, created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
    args: [pendienteId, archivo.nombre.slice(0, 200), v.mime, archivo.datos.length, ruta, String(nota || '').trim().slice(0, 500), s.usuario, s.nombre || s.usuario, new Date().toISOString()],
  })
  await sincronizar(pendienteId, s.nombre || s.usuario)
  return estadoEntregas(s)
}

/** Quitar no borra el archivo del almacén: lo saca del portal y deja quién y cuándo. */
export async function quitarEntrega(s: SesionEntregas, id: number) {
  if (!ROLES_ENTREGAS.includes(s.rol)) throw new UserError('Su rol no puede quitar documentos.')
  await asegurarEsquema()
  const r = await cliente().execute({ sql: `SELECT * FROM fin_entregas WHERE id = ? AND quitado = 0`, args: [id] })
  const f = r.rows[0] as any
  if (!f) throw new UserError('Ese archivo ya no está.')
  // Finanzas solo quita lo que subió; Gerencia y el administrador, cualquiera.
  if (s.rol === 'finanzas' && String(f.subido_por) !== s.usuario) throw new UserError('Solo puede quitar los archivos que usted subió.')
  await cliente().execute({ sql: `UPDATE fin_entregas SET quitado = 1, quitado_por = ?, quitado_at = ? WHERE id = ?`, args: [s.nombre || s.usuario, new Date().toISOString(), id] })
  await sincronizar(String(f.pendiente_id), s.nombre || s.usuario)
  return estadoEntregas(s)
}

export async function descargarEntrega(id: number) {
  await asegurarEsquema()
  const r = await cliente().execute({ sql: `SELECT * FROM fin_entregas WHERE id = ? AND quitado = 0`, args: [id] })
  const f = r.rows[0] as any
  if (!f) return null
  const datos = await leer(String(f.ruta))
  return datos ? { nombre: String(f.nombre), mime: String(f.mime), datos } : null
}
