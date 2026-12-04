/**
 * Aviso de pago al proveedor: cuando Finanzas registra un pago como hecho, el
 * proveedor recibe un correo con el valor, la factura que cubre y el
 * comprobante del banco. Módulo PURO: decide a quién y qué se dice; el envío
 * está en correo.ts y el registro en accionesProveedores.ts.
 *
 * El correo es hacia afuera de Ekosolv: no lleva enlaces al panel, solo enseña
 * los últimos 4 dígitos de la cuenta y deja responder a Finanzas.
 */
import { enmascarar } from './pagosProveedor.ts'

export type EstadoAviso = 'enviado' | 'fallido' | 'sin_correo'
export const AVISO_TXT: Record<EstadoAviso, string> = { enviado: 'Enviado', fallido: 'No se pudo enviar', sin_correo: 'Sin correo del proveedor' }

const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Correo del proveedor si sirve para enviar. */
export function destinoAviso(correo: string): { ok: true; correo: string } | { ok: false; motivo: string } {
  const c = String(correo || '').trim().toLowerCase()
  if (!c) return { ok: false, motivo: 'El proveedor no tiene correo en su ficha. Agréguelo y reenvíe el aviso.' }
  if (!CORREO.test(c)) return { ok: false, motivo: `El correo de la ficha (${c}) no es válido. Corríjalo y reenvíe el aviso.` }
  return { ok: true, correo: c }
}

const meses = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
export function fechaLarga(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || '')
  return m ? `${Number(m[3])} de ${meses[Number(m[2]) - 1]} de ${m[1]}` : iso
}
const pesos = (n: number) => '$' + Math.round(n).toLocaleString('es-CO').replace(/,/g, '.')

export interface DatosAviso {
  empresa: string
  proveedor: string
  nit: string
  valor: number
  factura: string
  concepto: string
  /** Fecha del pago (AAAA-MM-DD, hora de Bogotá). */
  fecha: string
  banco: string
  tipoCuenta: string
  numeroCuenta: string
  conComprobante: boolean
}

export function contenidoAviso(d: DatosAviso): { asunto: string; titulo: string; intro: string; filas: [string, string][]; nota: string } {
  return {
    asunto: `Pago de ${d.empresa}: ${pesos(d.valor)}, factura ${d.factura}`,
    titulo: `${d.empresa} le realizó un pago`,
    intro: `Le informamos que ${d.empresa} realizó el siguiente pago a ${d.proveedor}.${d.conComprobante ? ' Adjuntamos el comprobante del banco.' : ''}`,
    filas: [
      ['Proveedor', `${d.proveedor} (NIT ${d.nit})`],
      ['Valor pagado', pesos(d.valor)],
      ['Factura', d.factura],
      ['Concepto', d.concepto],
      ['Fecha del pago', fechaLarga(d.fecha)],
      ['Cuenta de destino', `${d.banco} ${d.tipoCuenta} ${enmascarar(d.numeroCuenta)}`.trim()],
    ],
    nota: `Este es un aviso automático del área financiera de ${d.empresa}. El dinero puede tardar en verse según los horarios de su banco. Si tiene alguna duda, responda a este correo.`,
  }
}
