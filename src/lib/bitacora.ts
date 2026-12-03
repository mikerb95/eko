/**
 * Bitácora de lo que pasa en el sitio (tabla `bitacora` de esquema.ts). Solo
 * agrega filas: es el respaldo de lo que otras tablas reemplazan y el único
 * registro de los inicios de sesión. Solo servidor.
 *
 * Anotar nunca rompe la acción principal: si la base falla aquí, se deja en el
 * log y la persona sigue (perder una línea de bitácora es menos grave que
 * perder el voto o el inicio de sesión que la generó).
 */
import { asegurarEsquema, cliente } from './db.ts'

export type TipoBitacora =
  | 'login' // entró al panel o a la academia con usuario y contraseña
  | 'login_fallido'
  | 'logout'
  | 'sala_registro' // entró a la sala con el código (correo y, la primera vez, nombre y área; via: formulario o recordado)
  | 'sala_entrada' // abrió el enlace del correo en el celular (hasta 2026-12-02; ya no se anota)
  | 'sala_quitar' // quien dicta sacó a alguien de la sala desde el presentador
  | 'pc_vinculado' // abrió la presentación en su PC con el código
  | 'voto' // cada respuesta, también las que luego cambió
  | 'opinion' // envió (o corrigió) el formulario de cierre de su área
  | 'escena' // quien dicta movió la presentación
  | 'aviso_inicio' // quien dicta puso o quitó el aviso "Empezamos en"
  | 'turno' // quien dicta empezó, terminó o movió un turno de acompañamiento
  | 'reto' // un participante marcó o desmarcó un reto de la práctica

export async function anotar(
  tipo: TipoBitacora,
  datos: { quien?: string; taller?: number; detalle?: unknown; ip?: string } = {},
): Promise<void> {
  try {
    await asegurarEsquema()
    const detalle = datos.detalle == null ? '' : typeof datos.detalle === 'string' ? datos.detalle : JSON.stringify(datos.detalle)
    await cliente().execute({
      sql: 'INSERT INTO bitacora (tipo, quien, taller, detalle, ip, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      args: [tipo, String(datos.quien ?? '').slice(0, 200), datos.taller ?? 0, detalle.slice(0, 4000), String(datos.ip ?? '').slice(0, 100), new Date().toISOString()],
    })
  } catch (e: any) {
    console.error(`[bitacora] no se pudo anotar ${tipo}:`, e?.message || e)
  }
}
