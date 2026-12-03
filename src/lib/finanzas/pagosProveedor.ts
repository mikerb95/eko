/**
 * Pagos a proveedores: cuentas bancarias verificadas y control antes de pagar.
 * Módulo PURO (sin base ni red), como control.ts.
 *
 * Reglas que pidió Mike (2026-12-02):
 * - Cada cuenta de un proveedor la carga Finanzas con el certificado bancario
 *   y la verifica Gerencia. Quien la cargó no la verifica.
 * - Si el proveedor ya tenía una cuenta verificada, la nueva es un CAMBIO de
 *   cuenta (la estafa más común): además exige la confirmación por teléfono
 *   al número que ya estaba en la ficha, nunca al que venga en el correo que
 *   pide el cambio.
 * - Gerencia aprueba TODOS los pagos a proveedores. Por encima del tope que
 *   fija Gerencia, además se exige la factura adjunta y la verificación
 *   contra Siigo (o, sin Siigo conectado, la constancia de que se revisó a mano).
 *
 * El sistema no toca dinero ni entra al banco: prepara, verifica y avisa.
 */
import { ROL_APRUEBA } from './estados.ts'
import { pesos, type Cuenta } from './control.ts'

export const TIPOS_CUENTA = ['ahorros', 'corriente'] as const
export type TipoCuenta = (typeof TIPOS_CUENTA)[number]

export type EstadoCuenta = 'por_verificar' | 'verificada' | 'rechazada' | 'reemplazada' | 'inactiva'
export const CUENTA_TXT: Record<EstadoCuenta, string> = {
  por_verificar: 'Por verificar',
  verificada: 'Verificada',
  rechazada: 'Rechazada',
  reemplazada: 'Reemplazada',
  inactiva: 'Desactivada',
}

export interface Confirmacion {
  /** Número de la ficha al que se llamó. */
  telefono: string
  con_quien: string
  fecha: string
  por: string
}

export interface CuentaProveedor {
  id: number
  proveedor_id: number
  banco: string
  tipo: string
  numero: string
  titular: string
  titular_doc: string
  /** Por qué la cuenta está a nombre de otro (vacío si es del proveedor). */
  tercero_motivo: string
  tiene_certificado: boolean
  estado: EstadoCuenta
  /** true si cuando se cargó el proveedor ya tenía una cuenta verificada. */
  es_cambio: boolean
  confirmacion: Confirmacion | null
  cargada_por: string
  verificada_por: string
}

export interface Proveedor {
  id: number
  nit: string
  nombre: string
  telefono: string
  activo: boolean
}

export const normNit = (s: unknown) => String(s ?? '').replace(/\D/g, '').replace(/^0+/, '')
export const normFactura = (s: unknown) => String(s ?? '').replace(/[\s.\-_/]/g, '').toUpperCase()
const normTel = (s: unknown) => String(s ?? '').replace(/\D/g, '').replace(/^57(?=\d{10}$)/, '')

/** Número de cuenta con solo los últimos 4 a la vista, para listas y correos. */
export const enmascarar = (numero: string) => {
  const d = String(numero || '').replace(/\D/g, '')
  return d.length <= 4 ? d : `…${d.slice(-4)}`
}

// ------------------------------------------------------------------ datos de la cuenta

/** Valida y limpia lo que escribe Finanzas al cargar una cuenta. Lanza con un mensaje legible. */
export function limpiarCuenta(c: { banco?: unknown; tipo?: unknown; numero?: unknown; titular?: unknown; titular_doc?: unknown; tercero_motivo?: unknown }, proveedor: Proveedor) {
  const banco = String(c.banco ?? '').trim()
  const tipo = String(c.tipo ?? '').trim()
  const numero = String(c.numero ?? '').replace(/[\s.-]/g, '')
  const titular = String(c.titular ?? '').trim()
  const titular_doc = normNit(c.titular_doc)
  const tercero_motivo = String(c.tercero_motivo ?? '').trim().slice(0, 300)
  if (banco.length < 3) throw new Error('Escriba el banco de la cuenta.')
  if (!(TIPOS_CUENTA as readonly string[]).includes(tipo)) throw new Error('El tipo de cuenta es ahorros o corriente.')
  if (!/^\d{6,20}$/.test(numero)) throw new Error('El número de cuenta debe tener entre 6 y 20 dígitos, sin letras.')
  if (titular.length < 3) throw new Error('Escriba el titular de la cuenta tal como aparece en el certificado.')
  if (titular_doc.length < 5) throw new Error('Escriba el NIT o la cédula del titular, sin dígito de verificación.')
  const deOtro = titular_doc !== normNit(proveedor.nit)
  if (deOtro && tercero_motivo.length < 10) throw new Error('La cuenta está a nombre de otra persona: explique por qué el proveedor pide pagar ahí.')
  return { banco, tipo: tipo as TipoCuenta, numero, titular, titular_doc, tercero_motivo: deOtro ? tercero_motivo : '' }
}

/** ¿El proveedor tiene ya una cuenta verificada? Entonces la que se carga es un cambio. */
export const cuentaVigente = (cuentas: readonly CuentaProveedor[], proveedorId: number) =>
  cuentas.find((c) => c.proveedor_id === proveedorId && c.estado === 'verificada') ?? null

/** Valida la constancia de la llamada para un cambio de cuenta. */
export function limpiarConfirmacion(c: { telefono?: unknown; con_quien?: unknown; fecha?: unknown }, proveedor: Proveedor, por: string, hoy: string): Confirmacion {
  const telefono = normTel(c.telefono)
  const con_quien = String(c.con_quien ?? '').trim().slice(0, 120)
  const fecha = String(c.fecha ?? '')
  if (!normTel(proveedor.telefono)) throw new Error('El proveedor no tiene teléfono de confirmación en su ficha: Gerencia debe registrarlo antes de aceptar un cambio de cuenta.')
  if (telefono !== normTel(proveedor.telefono)) throw new Error('La llamada debe hacerse al teléfono que ya estaba en la ficha del proveedor, no a uno nuevo.')
  if (con_quien.length < 3) throw new Error('Escriba con quién habló en el proveedor.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || fecha > hoy) throw new Error('La fecha de la llamada no es válida.')
  return { telefono, con_quien, fecha, por }
}

export interface ChequeoCuenta {
  id: 'certificado' | 'titular' | 'confirmacion' | 'quien'
  titulo: string
  ok: boolean
  detalle: string
}

/** Lo que Gerencia mira antes de verificar una cuenta. */
export function chequearCuenta(c: CuentaProveedor, p: Proveedor, quien: string): ChequeoCuenta[] {
  const deOtro = normNit(c.titular_doc) !== normNit(p.nit)
  const out: ChequeoCuenta[] = [
    { id: 'certificado', titulo: 'Tiene el certificado bancario', ok: c.tiene_certificado, detalle: c.tiene_certificado ? 'Compare el banco, el número y el titular con el certificado.' : 'Falta subir el certificado bancario.' },
    {
      id: 'titular',
      titulo: 'La cuenta es del proveedor',
      ok: !deOtro || !!c.tercero_motivo,
      detalle: !deOtro ? `Titular ${c.titular}, documento ${c.titular_doc}, igual al del proveedor.` : c.tercero_motivo ? `A nombre de otro (${c.titular}, ${c.titular_doc}). Motivo: ${c.tercero_motivo}` : `A nombre de otro (${c.titular}, ${c.titular_doc}) sin motivo.`,
    },
  ]
  if (c.es_cambio) {
    out.push({
      id: 'confirmacion',
      titulo: 'Cambio de cuenta confirmado por teléfono',
      ok: !!c.confirmacion,
      detalle: c.confirmacion ? `Llamada al ${c.confirmacion.telefono} el ${c.confirmacion.fecha}, habló con ${c.confirmacion.con_quien}.` : 'El proveedor ya tenía una cuenta verificada: falta la llamada al teléfono de la ficha.',
    })
  }
  out.push({
    id: 'quien',
    titulo: 'Quien verifica no es quien cargó la cuenta',
    ok: quien !== c.cargada_por,
    detalle: quien !== c.cargada_por ? 'Personas distintas.' : 'Usted cargó esta cuenta: la verifica otra persona de Gerencia.',
  })
  return out
}

export function puedeVerificar(c: CuentaProveedor, p: Proveedor, quien: string, rol: string): { ok: true } | { ok: false; motivo: string } {
  if (rol !== ROL_APRUEBA) return { ok: false, motivo: 'Solo Gerencia verifica cuentas de proveedores.' }
  if (c.estado !== 'por_verificar') return { ok: false, motivo: 'La cuenta no está esperando verificación.' }
  const fallas = chequearCuenta(c, p, quien).filter((x) => !x.ok)
  if (fallas.length) return { ok: false, motivo: fallas.map((x) => x.detalle).join(' ') }
  return { ok: true }
}

// ------------------------------------------------------------------ pagos

export type EstadoPago = 'por_aprobar' | 'aprobado' | 'rechazado' | 'pagado' | 'anulado'
const VIGENTES: EstadoPago[] = ['por_aprobar', 'aprobado', 'pagado']

/** Resultado guardado de la verificación en Siigo, o la constancia manual si Siigo no está conectado. */
export type SiigoPago =
  | { modo: 'siigo'; ok: boolean; fecha: string; nit: string; factura: string; valor: number; detalle: string[] }
  | { modo: 'manual'; fecha: string; por: string; nota: string }

export interface PagoProveedor {
  id?: number
  proveedor_id: number
  cuenta_destino_id: number | null
  cuenta_origen_id: number | null
  valor: number
  factura: string
  estado?: EstadoPago
  preparado_por: string
  aprobado_por?: string
  aprobado_rol?: string
  tiene_factura: boolean
  siigo: SiigoPago | null
}

export interface PagoExistenteProv {
  id: number
  proveedor_id: number
  factura: string
  estado: string
}

export interface ChequeoPago {
  id: 'destino' | 'factura_unica' | 'valor' | 'origen' | 'tope_factura' | 'tope_siigo' | 'aprobacion'
  titulo: string
  ok: boolean | null
  detalle: string
}

export const sobreTope = (valor: number, tope: number) => tope > 0 && valor > tope

export function chequearPago(input: {
  pago: PagoProveedor
  proveedor: Proveedor | null
  cuentasProveedor: readonly CuentaProveedor[]
  cuentasOrigen: readonly Cuenta[]
  otrosPagos: readonly PagoExistenteProv[]
  tope: number
}): ChequeoPago[] {
  const { pago: p, proveedor, tope } = input
  const out: ChequeoPago[] = []

  const destino = input.cuentasProveedor.find((c) => c.id === p.cuenta_destino_id)
  out.push({
    id: 'destino',
    titulo: 'La cuenta del proveedor está verificada',
    ok: !!proveedor && proveedor.activo && !!destino && destino.proveedor_id === proveedor.id && destino.estado === 'verificada',
    detalle: !proveedor
      ? 'El proveedor no existe.'
      : !proveedor.activo
        ? `${proveedor.nombre} está desactivado.`
        : !destino || destino.proveedor_id !== proveedor.id
          ? 'Elija una cuenta de este proveedor.'
          : destino.estado !== 'verificada'
            ? `La cuenta ${destino.banco} ${enmascarar(destino.numero)} está ${CUENTA_TXT[destino.estado].toLowerCase()}.`
            : `${destino.banco} ${destino.tipo} ${enmascarar(destino.numero)}, a nombre de ${destino.titular}.`,
  })

  const fac = normFactura(p.factura)
  const repetido = fac ? input.otrosPagos.find((x) => x.id !== p.id && x.proveedor_id === p.proveedor_id && VIGENTES.includes(x.estado as EstadoPago) && normFactura(x.factura) === fac) : undefined
  out.push({
    id: 'factura_unica',
    titulo: 'Esta factura no se ha pagado ni está en otro pago',
    ok: !!fac && !repetido,
    detalle: !fac ? 'Escriba el número de la factura del proveedor.' : repetido ? `La factura ${p.factura} ya está en el pago #${repetido.id} (${repetido.estado.replace('_', ' ')}).` : `Factura ${p.factura}, sin otros pagos.`,
  })

  out.push({
    id: 'valor',
    titulo: 'El valor es válido',
    ok: Number.isInteger(p.valor) && p.valor > 0,
    detalle: p.valor > 0 ? pesos(p.valor) : 'El valor debe ser mayor que cero.',
  })

  const origen = input.cuentasOrigen.find((c) => c.id === p.cuenta_origen_id)
  out.push({
    id: 'origen',
    titulo: 'La cuenta de origen está autorizada',
    ok: !!origen && origen.activa,
    detalle: !origen ? 'Elija una cuenta de origen autorizada.' : !origen.activa ? `La cuenta ${origen.alias} está desactivada.` : `${origen.banco} ${origen.tipo} terminada en ${origen.ultimos}.`,
  })

  const grande = sobreTope(p.valor, tope)
  const topeTxt = tope > 0 ? pesos(tope) : 'sin tope'
  out.push({
    id: 'tope_factura',
    titulo: 'Factura adjunta (pagos sobre el tope)',
    ok: !grande || p.tiene_factura,
    detalle: !grande ? `Bajo el tope de ${topeTxt}: no se exige.` : p.tiene_factura ? 'Factura adjunta.' : `El pago supera el tope de ${topeTxt}: adjunte la factura.`,
  })

  const s = p.siigo
  const siigoCoincide = s?.modo === 'siigo' && s.ok && normNit(s.nit) === normNit(proveedor?.nit) && normFactura(s.factura) === fac && s.valor === p.valor
  out.push({
    id: 'tope_siigo',
    titulo: 'Confirmado contra Siigo (pagos sobre el tope)',
    ok: !grande || siigoCoincide || s?.modo === 'manual',
    detalle: !grande
      ? `Bajo el tope de ${topeTxt}: no se exige.`
      : siigoCoincide
        ? 'Siigo no mostró problemas con la factura, el saldo ni pagos repetidos.'
        : s?.modo === 'manual'
          ? `Siigo no estaba conectado: ${s.por} dejó constancia de que lo revisó a mano el ${s.fecha.slice(0, 10)}. ${s.nota}`.trim()
          : s?.modo === 'siigo' && !s.ok
            ? `Siigo encontró problemas: ${s.detalle.join(' ')}`
            : s?.modo === 'siigo'
              ? 'La verificación de Siigo fue con otro proveedor, factura o valor: verifique de nuevo.'
              : 'Falta verificar el pago en Siigo.',
  })

  const aprobador = p.aprobado_por || ''
  out.push({
    id: 'aprobacion',
    titulo: 'Gerencia dio el visto bueno (quien prepara no aprueba)',
    ok: !aprobador ? null : p.aprobado_rol === ROL_APRUEBA && aprobador !== p.preparado_por,
    detalle: !aprobador ? 'Pendiente del visto bueno de Gerencia.' : aprobador === p.preparado_por ? 'Quien aprobó es la misma persona que preparó el pago.' : p.aprobado_rol !== ROL_APRUEBA ? 'Quien aprobó no tiene el rol de Gerencia.' : `Aprobado por ${aprobador}.`,
  })
  return out
}

export const listoParaAprobar = (ch: readonly ChequeoPago[]) => ch.filter((c) => c.id !== 'aprobacion').every((c) => c.ok === true)
export const listoParaPagar = (ch: readonly ChequeoPago[]) => ch.every((c) => c.ok === true)

export function puedeAprobarPago(p: PagoProveedor, quien: string, rol: string): { ok: true } | { ok: false; motivo: string } {
  if (rol !== ROL_APRUEBA) return { ok: false, motivo: 'Solo Gerencia aprueba pagos.' }
  if (quien === p.preparado_por) return { ok: false, motivo: 'Quien preparó el pago no puede aprobarlo.' }
  if (p.estado && p.estado !== 'por_aprobar') return { ok: false, motivo: 'El pago no está esperando aprobación.' }
  return { ok: true }
}

export interface PasoBanco {
  id: string
  texto: string
}

/** Lo que Finanzas compara en la pantalla del banco antes de confirmar. Los `id` son estables. */
export function pasosBanco(p: PagoProveedor, destino: CuentaProveedor | null, origen: Cuenta | null): PasoBanco[] {
  return [
    { id: 'origen', texto: origen ? `Paga desde ${origen.banco} ${origen.tipo} terminada en ${origen.ultimos}.` : 'Paga desde la cuenta autorizada.' },
    { id: 'destino_numero', texto: destino ? `La cuenta destino es ${destino.banco} ${destino.tipo} número ${destino.numero}.` : 'La cuenta destino es la verificada.' },
    { id: 'destino_titular', texto: destino ? `El titular que muestra el banco es ${destino.titular} (${destino.titular_doc}).` : 'El titular es el del certificado.' },
    { id: 'valor', texto: `El valor es exactamente ${pesos(p.valor)}.` },
    { id: 'comprobante', texto: 'Descargó el comprobante del banco para subirlo.' },
  ]
}

export const pasosCompletos = (pasos: readonly PasoBanco[], marcados: readonly string[]) => pasos.every((x) => marcados.includes(x.id))
