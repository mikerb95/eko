/**
 * Portal de cuentas de cobro (pedido del 2026-12-04). Módulo PURO: sin base
 * ni red, para poder probarlo entero.
 *
 * Cómo funciona:
 * - Quien cobra (persona natural o empresa) envía su cuenta de cobro desde la
 *   página pública /cuentas-de-cobro, sin cuenta del panel. Recibe un número de
 *   radicado por correo.
 * - El sistema la ata sola a una orden de compra (asociarOrden): primero por el
 *   número de orden que escribió quien cobra, después por el NIT y el saldo.
 * - Finanzas la revisa en /admin/finanzas/cuentas-cobro. Si ninguna regla lo
 *   pide, registra el pago; si una regla lo pide (tope, sin orden, supera el
 *   saldo, proveedor nuevo, posible repetida), la envía a Gerencia.
 * - Todo lo que pasa queda en la línea de tiempo de la cuenta (trazabilidad).
 *
 * El sistema no mueve dinero: Finanzas paga en el banco y aquí deja la constancia.
 */
import { normNit } from './pagosProveedor.ts'
import { pesos } from './control.ts'

// ------------------------------------------------------------------ estados

export const ESTADOS_CC = ['recibida', 'por_aprobar', 'aprobada', 'devuelta', 'pagada', 'rechazada'] as const
export type EstadoCC = (typeof ESTADOS_CC)[number]

export const ESTADO_CC_TXT: Record<EstadoCC, string> = {
  recibida: 'Por revisar',
  por_aprobar: 'En Gerencia',
  aprobada: 'Aprobada, por pagar',
  devuelta: 'Devuelta por Gerencia',
  pagada: 'Pagada',
  rechazada: 'Rechazada',
}

export const cerradaCC = (estado: string) => estado === 'pagada' || estado === 'rechazada'

export const ESTADOS_OC = ['abierta', 'cerrada', 'anulada'] as const
export type EstadoOC = (typeof ESTADOS_OC)[number]

/** Número de radicado que se le da a quien cobra: CC-2026-0007. */
export const radicado = (id: number, creadaIso: string) => `CC-${String(creadaIso).slice(0, 4)}-${String(id).padStart(4, '0')}`

/** Número de orden comparable: sin espacios, guiones ni ceros a la izquierda en la parte numérica. */
export function normOrden(s: unknown): string {
  const t = String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  return t.replace(/^([A-Z]*)0+(?=\d)/, '$1')
}

/** Solo los dígitos de la parte numérica, para casar "OC-0045" con "45". */
const soloNumero = (s: string) => s.replace(/^[A-Z]+/, '')

const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export const esCorreo = (s: unknown) => CORREO.test(String(s ?? '').trim())

/** Lista de correos separados por coma, punto y coma o espacio. Lanza si alguno no es válido. */
export function listaCorreos(s: unknown): string[] {
  const xs = String(s ?? '').split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean)
  for (const x of xs) if (!CORREO.test(x)) throw new Error(`"${x}" no es un correo válido.`)
  return [...new Set(xs)].slice(0, 10)
}

// ------------------------------------------------------------------ envío público

export const TIPOS_PERSONA = ['natural', 'juridica'] as const
export type TipoPersona = (typeof TIPOS_PERSONA)[number]

export interface EnvioCC {
  tipo_persona: TipoPersona
  nombre: string
  documento: string
  correo: string
  telefono: string
  numero: string
  fecha: string
  concepto: string
  valor: number
  orden_numero: string
}

/** Pesos escritos por una persona: "1.250.000", "$ 1,250,000" o "1250000". Sin centavos. */
export function leerPesos(s: unknown): number {
  if (typeof s === 'number') return Math.round(s)
  const t = String(s ?? '').trim()
  // Centavos al final (",50" o ".50" con dos cifras) se descartan.
  const sinCentavos = t.replace(/[.,]\d{1,2}$/, '')
  const d = sinCentavos.replace(/\D/g, '')
  return d ? Number(d) : NaN
}

/** Valida lo que escribe quien cobra en el formulario público. Lanza con un mensaje para esa persona. */
export function limpiarEnvio(b: Record<string, unknown>, hoy: string): EnvioCC {
  const tipo = String(b.tipo_persona ?? '')
  const nombre = String(b.nombre ?? '').trim().replace(/\s+/g, ' ').slice(0, 160)
  const documento = normNit(String(b.documento ?? '').replace(/-\d$/, ''))
  const correo = String(b.correo ?? '').trim().toLowerCase().slice(0, 160)
  const telefono = String(b.telefono ?? '').replace(/[^\d+]/g, '').slice(0, 20)
  // Solo letras, números y separadores: este texto viaja en la constancia que
  // se envía al correo que escriba cualquiera, y no debe servir para mandar enlaces.
  const numero = String(b.numero ?? '').replace(/[^\p{L}\p{N} \-_/#]/gu, '').trim().slice(0, 40)
  const fecha = String(b.fecha ?? '')
  const concepto = String(b.concepto ?? '').trim().replace(/\s+/g, ' ').slice(0, 600)
  const valor = leerPesos(b.valor)
  const orden_numero = String(b.orden_numero ?? '').trim().slice(0, 40)

  if (!(TIPOS_PERSONA as readonly string[]).includes(tipo)) throw new Error('Indique si cobra como persona natural o como empresa.')
  if (nombre.length < 3) throw new Error('Escriba su nombre completo o la razón social.')
  if (documento.length < 5 || documento.length > 12) throw new Error('Escriba su cédula o NIT, solo números y sin dígito de verificación.')
  if (!CORREO.test(correo)) throw new Error('Escriba un correo válido: allí le llega la constancia de recibo.')
  if (telefono.replace(/\D/g, '').length < 7) throw new Error('Escriba un teléfono de contacto.')
  if (!numero) throw new Error('Escriba el número de su cuenta de cobro.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new Error('Escriba la fecha de la cuenta de cobro.')
  if (fecha > hoy) throw new Error('La fecha de la cuenta de cobro no puede ser futura.')
  if (fecha < '2000-01-01') throw new Error('La fecha de la cuenta de cobro no es válida.')
  if (concepto.length < 5) throw new Error('Describa qué está cobrando.')
  if (!Number.isFinite(valor) || valor < 1000) throw new Error('Escriba el valor total a cobrar en pesos.')
  if (valor > 10_000_000_000) throw new Error('El valor no parece correcto: revíselo.')
  return { tipo_persona: tipo as TipoPersona, nombre, documento, correo, telefono, numero, fecha, concepto, valor, orden_numero }
}

// ------------------------------------------------------------------ archivos

export const TAMANO_TOTAL_MAXIMO = 4 * 1024 * 1024

/** Tipo real del archivo por sus primeros bytes (no por la extensión que dice el navegador). */
export function tipoArchivo(datos: Uint8Array): 'application/pdf' | 'image/png' | 'image/jpeg' | null {
  const b = datos
  if (b.length > 4 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) return 'application/pdf'
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png'
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  return null
}

// ------------------------------------------------------------------ órdenes de compra

export interface OrdenCompra {
  id: number
  numero: string
  nit: string
  proveedor: string
  concepto: string
  valor: number
  fecha: string
  estado: EstadoOC
  /** Cuándo se registró en el panel (no la fecha de la orden, que se escribe a mano). */
  created_at?: string
  /** Rol de quien la registró. */
  creada_rol?: string
}

export interface CuentaCobro {
  id: number
  estado: EstadoCC
  tipo_persona: TipoPersona
  nombre: string
  documento: string
  correo: string
  numero: string
  fecha: string
  concepto: string
  valor: number
  orden_numero: string
  orden_id: number | null
  /** Cómo se asoció: 'numero', 'proveedor', 'manual' o '' si no tiene orden. */
  asociacion: string
  archivo_hash: string
  created_at: string
}

/**
 * Estados que comprometen el saldo de una orden: los que Finanzas ya revisó.
 * Una cuenta recién llegada (por revisar) no lo descuenta: si no, cualquiera
 * con el NIT de un proveedor podría llenarle la orden con cuentas falsas y
 * dejar por fuera las legítimas. Dos cuentas por revisar que juntas pasan el
 * saldo no se pagan las dos sin Gerencia: al pagar la primera, la segunda ya
 * supera el saldo y la regla la manda a Gerencia (puede() se evalúa al pagar).
 */
const COMPROMETEN: readonly string[] = ['por_aprobar', 'aprobada', 'devuelta', 'pagada']

/** Lo que ya comprometió una orden: cuentas asociadas que Finanzas ya revisó (ver COMPROMETEN). */
export function consumido(ordenId: number, cuentas: readonly Pick<CuentaCobro, 'id' | 'orden_id' | 'estado' | 'valor'>[], salvoCuentaId?: number): number {
  return cuentas.filter((c) => c.orden_id === ordenId && COMPROMETEN.includes(c.estado) && c.id !== salvoCuentaId).reduce((a, c) => a + c.valor, 0)
}

/** Lo que suman las cuentas por revisar atadas a una orden (aún no comprometen saldo). */
export function porRevisar(ordenId: number, cuentas: readonly Pick<CuentaCobro, 'id' | 'orden_id' | 'estado' | 'valor'>[]): number {
  return cuentas.filter((c) => c.orden_id === ordenId && c.estado === 'recibida').reduce((a, c) => a + c.valor, 0)
}

export const saldoOrden = (o: OrdenCompra, cuentas: readonly Pick<CuentaCobro, 'id' | 'orden_id' | 'estado' | 'valor'>[], salvoCuentaId?: number) =>
  o.valor - consumido(o.id, cuentas, salvoCuentaId)

export interface ResultadoAsociacion {
  orden_id: number | null
  asociacion: '' | 'numero' | 'proveedor'
  /** Explicación para Finanzas de por qué quedó o no quedó atada. */
  nota: string
  /** Órdenes abiertas del mismo proveedor, para elegir a mano si no se pudo sola. */
  candidatas: number[]
}

/**
 * Ata una cuenta de cobro a su orden de compra, sin intervención de nadie:
 * 1. Si quien cobra escribió un número de orden y existe una abierta con ese
 *    número y su mismo NIT, esa es (aunque el valor la supere: la regla
 *    "supera el saldo" la manda a Gerencia).
 * 2. Si no, entre las órdenes abiertas de su NIT: la única cuyo saldo alcanza;
 *    si varias alcanzan, la que tenga saldo exacto; si sigue habiendo varias,
 *    queda sin atar y Finanzas elige.
 * Nunca ata a la orden de otro NIT.
 */
export function asociarOrden(
  c: Pick<CuentaCobro, 'id' | 'documento' | 'valor' | 'orden_numero'>,
  ordenes: readonly OrdenCompra[],
  cuentas: readonly Pick<CuentaCobro, 'id' | 'orden_id' | 'estado' | 'valor'>[],
): ResultadoAsociacion {
  const nit = normNit(c.documento)
  const abiertas = ordenes.filter((o) => o.estado === 'abierta')
  const delProveedor = abiertas.filter((o) => normNit(o.nit) === nit)
  const candidatas = delProveedor.map((o) => o.id)
  const notas: string[] = []

  const escrita = normOrden(c.orden_numero)
  if (escrita) {
    const mismas = ordenes.filter((o) => normOrden(o.numero) === escrita || (soloNumero(escrita) && soloNumero(normOrden(o.numero)) === soloNumero(escrita) && /^\d+$/.test(soloNumero(escrita))))
    const suya = mismas.find((o) => normNit(o.nit) === nit && o.estado === 'abierta')
    if (suya) return { orden_id: suya.id, asociacion: 'numero', nota: `Atada a la orden ${suya.numero} por el número que escribió quien cobra.`, candidatas }
    const deOtro = mismas.find((o) => normNit(o.nit) !== nit)
    const noAbierta = mismas.find((o) => normNit(o.nit) === nit && o.estado !== 'abierta')
    if (noAbierta) notas.push(`La orden ${noAbierta.numero} que escribió está ${noAbierta.estado}.`)
    else if (deOtro) notas.push(`La orden ${c.orden_numero} que escribió es de otro proveedor; no se ató.`)
    else notas.push(`No hay una orden con el número ${c.orden_numero}.`)
  }

  if (!delProveedor.length) {
    notas.push('No hay órdenes de compra abiertas para este NIT.')
    return { orden_id: null, asociacion: '', nota: notas.join(' '), candidatas }
  }
  const alcanzan = delProveedor.filter((o) => saldoOrden(o, cuentas, c.id) >= c.valor)
  let elegida: OrdenCompra | null = null
  if (alcanzan.length === 1) elegida = alcanzan[0]!
  else if (alcanzan.length > 1) {
    const exactas = alcanzan.filter((o) => saldoOrden(o, cuentas, c.id) === c.valor)
    if (exactas.length === 1) elegida = exactas[0]!
  }
  if (elegida) {
    notas.push(`Atada a la orden ${elegida.numero}: es ${alcanzan.length === 1 ? 'la única' : 'la de saldo exacto'} de este proveedor con saldo para ${pesos(c.valor)}.`)
    return { orden_id: elegida.id, asociacion: 'proveedor', nota: notas.join(' '), candidatas }
  }
  notas.push(alcanzan.length ? `Hay ${alcanzan.length} órdenes de este proveedor con saldo suficiente: elija la que corresponde.` : `Ninguna orden abierta de este proveedor tiene saldo para ${pesos(c.valor)}.`)
  return { orden_id: null, asociacion: '', nota: notas.join(' '), candidatas }
}

// ------------------------------------------------------------------ reglas de Gerencia

export interface ReglasCC {
  /** Por encima de este valor va a Gerencia. 0 = sin tope. */
  tope: number
  sin_orden: boolean
  supera_orden: boolean
  proveedor_nuevo: boolean
}

export const REGLAS_DEFECTO: ReglasCC = { tope: 5_000_000, sin_orden: true, supera_orden: true, proveedor_nuevo: true }

export interface ConfigCC {
  /** Correos del área de Finanzas que reciben cada cuenta nueva. */
  correos_finanzas: string[]
  /** Correos de Gerencia para las aprobaciones (además de los usuarios con rol gerencia). */
  correos_gerencia: string[]
  reglas: ReglasCC
}

export const CONFIG_DEFECTO: ConfigCC = { correos_finanzas: [], correos_gerencia: [], reglas: { ...REGLAS_DEFECTO } }

export function leerConfig(v: unknown): ConfigCC {
  const o = (v && typeof v === 'object' ? v : {}) as any
  const r = (o.reglas && typeof o.reglas === 'object' ? o.reglas : {}) as any
  const correos = (x: unknown) => (Array.isArray(x) ? x.map((s) => String(s).toLowerCase()).filter(esCorreo) : [])
  return {
    correos_finanzas: correos(o.correos_finanzas),
    correos_gerencia: correos(o.correos_gerencia),
    reglas: {
      tope: Number.isFinite(Number(r.tope)) && Number(r.tope) >= 0 ? Math.round(Number(r.tope)) : REGLAS_DEFECTO.tope,
      sin_orden: r.sin_orden === undefined ? REGLAS_DEFECTO.sin_orden : !!r.sin_orden,
      supera_orden: r.supera_orden === undefined ? REGLAS_DEFECTO.supera_orden : !!r.supera_orden,
      proveedor_nuevo: r.proveedor_nuevo === undefined ? REGLAS_DEFECTO.proveedor_nuevo : !!r.proveedor_nuevo,
    },
  }
}

export interface MotivoGerencia {
  id: 'tope' | 'sin_orden' | 'orden_posterior' | 'supera_orden' | 'proveedor_nuevo' | 'correo_nuevo' | 'repetida'
  texto: string
}

/**
 * Por qué esta cuenta necesita el visto bueno de Gerencia antes de pagarse.
 * Vacío = Finanzas puede pagar sin enviarla. "Posible repetida" siempre cuenta,
 * no se apaga.
 */
/** Lo que se sabe del proveedor fuera de este módulo (Pagos a proveedores). */
export interface ProveedoresConocidos {
  /** NIT a los que ya se les registró un pago hecho en Pagos a proveedores. */
  nitsPagados?: ReadonlySet<string>
  /** Correos registrados de cada NIT en Pagos a proveedores. */
  correos?: ReadonlyMap<string, ReadonlySet<string>>
}

export function motivosGerencia(
  c: CuentaCobro,
  todas: readonly CuentaCobro[],
  ordenes: readonly OrdenCompra[],
  reglas: ReglasCC,
  conocidos: ProveedoresConocidos = {},
): MotivoGerencia[] {
  const out: MotivoGerencia[] = []
  if (reglas.tope > 0 && c.valor > reglas.tope) out.push({ id: 'tope', texto: `Supera el tope de ${pesos(reglas.tope)}.` })
  const orden = c.orden_id ? ordenes.find((o) => o.id === c.orden_id) : undefined
  if (!orden && reglas.sin_orden) out.push({ id: 'sin_orden', texto: 'No tiene orden de compra.' })
  // Una orden registrada después de que llegó la cuenta la "crea a la medida":
  // quien paga no puede fabricarse la orden que justifica su propio pago. Si la
  // registró Gerencia, esa ya es su visto bueno. Va con la regla "sin orden":
  // si Gerencia la apagó, pagar con una orden tardía no es peor que sin orden.
  if (orden && reglas.sin_orden && orden.created_at && c.created_at && orden.created_at > c.created_at && orden.creada_rol !== 'gerencia') {
    out.push({ id: 'orden_posterior', texto: `La orden ${orden.numero} se registró después de que llegó la cuenta.` })
  }
  if (orden && reglas.supera_orden) {
    const saldo = saldoOrden(orden, todas, c.id)
    if (c.valor > saldo) out.push({ id: 'supera_orden', texto: `Supera el saldo de la orden ${orden.numero} (${pesos(Math.max(0, saldo))}).` })
  }
  if (reglas.proveedor_nuevo) {
    const nit = normNit(c.documento)
    const pagadas = todas.filter((x) => x.id !== c.id && x.estado === 'pagada' && normNit(x.documento) === nit)
    if (!pagadas.length && !conocidos.nitsPagados?.has(nit)) out.push({ id: 'proveedor_nuevo', texto: 'Nunca se le ha pagado a este NIT (ni aquí ni en Pagos a proveedores).' })
    else {
      // Proveedor conocido que escribe desde un correo que nunca usó: cualquiera
      // puede enviar una cuenta con el NIT de otro, y esta es la señal.
      const correos = new Set([...pagadas.map((x) => x.correo.toLowerCase()), ...(conocidos.correos?.get(nit) ?? [])])
      if (correos.size && !correos.has(c.correo.toLowerCase())) {
        out.push({ id: 'correo_nuevo', texto: `Llegó desde ${c.correo}, un correo que este NIT no había usado (antes: ${[...correos].slice(0, 3).join(', ')}).` })
      }
    }
  }
  const rep = repetidas(c, todas)
  if (rep.length) out.push({ id: 'repetida', texto: `Puede estar repetida: se parece a ${rep.map((x) => radicado(x.id, x.created_at)).join(', ')}.` })
  return out
}

/** Otras cuentas no rechazadas del mismo NIT con el mismo número, o con el mismo archivo. */
export function repetidas(c: CuentaCobro, todas: readonly CuentaCobro[]): CuentaCobro[] {
  const nit = normNit(c.documento)
  const num = normOrden(c.numero)
  return todas.filter(
    (x) =>
      x.id !== c.id &&
      x.estado !== 'rechazada' &&
      ((normNit(x.documento) === nit && num && normOrden(x.numero) === num) || (c.archivo_hash && x.archivo_hash === c.archivo_hash)),
  )
}

// ------------------------------------------------------------------ permisos y transiciones

export type AccionCC = 'enviar_gerencia' | 'aprobar' | 'devolver' | 'pagar' | 'rechazar' | 'asociar'

/** Quién hace qué. Finanzas y el administrador preparan y pagan; Gerencia aprueba (el admin no aprueba). */
export const ROLES_CC = ['admin', 'finanzas', 'gerencia'] as const
const PREPARAN = ['admin', 'finanzas']

export type Veredicto = { ok: true } | { ok: false; motivo: string }

export function puede(accion: AccionCC, rol: string, c: Pick<CuentaCobro, 'estado'>, motivos: readonly MotivoGerencia[]): Veredicto {
  const no = (motivo: string): Veredicto => ({ ok: false, motivo })
  switch (accion) {
    case 'asociar':
      if (!PREPARAN.includes(rol)) return no('Solo Finanzas cambia la orden de compra.')
      if (!['recibida', 'devuelta'].includes(c.estado)) return no('La orden solo se cambia mientras la cuenta está por revisar o devuelta.')
      return { ok: true }
    case 'enviar_gerencia':
      if (!PREPARAN.includes(rol)) return no('Solo Finanzas envía cuentas a Gerencia.')
      if (!['recibida', 'devuelta'].includes(c.estado)) return no('Esta cuenta ya no se puede enviar a Gerencia.')
      return { ok: true }
    case 'aprobar':
    case 'devolver':
      if (rol !== 'gerencia') return no('Solo Gerencia aprueba o devuelve pagos.')
      if (c.estado !== 'por_aprobar') return no('Esta cuenta no está esperando a Gerencia.')
      return { ok: true }
    case 'pagar':
      if (!PREPARAN.includes(rol)) return no('Solo Finanzas registra pagos.')
      if (c.estado === 'aprobada') return { ok: true }
      if (c.estado !== 'recibida') return no('Esta cuenta no se puede pagar en su estado actual.')
      if (motivos.length) return no(`Necesita el visto bueno de Gerencia: ${motivos.map((m) => m.texto).join(' ')}`)
      return { ok: true }
    case 'rechazar':
      if (!PREPARAN.includes(rol)) return no('Solo Finanzas rechaza cuentas de cobro.')
      if (!['recibida', 'devuelta', 'aprobada'].includes(c.estado)) return no('Esta cuenta ya no se puede rechazar.')
      return { ok: true }
  }
}

// ------------------------------------------------------------------ órdenes escritas a mano

export function limpiarOrden(b: Record<string, unknown>, hoy: string): Omit<OrdenCompra, 'id' | 'estado'> {
  const numero = String(b.numero ?? '').trim().slice(0, 40)
  const nit = normNit(String(b.nit ?? '').replace(/-\d$/, ''))
  const proveedor = String(b.proveedor ?? '').trim().replace(/\s+/g, ' ').slice(0, 160)
  const concepto = String(b.concepto ?? '').trim().slice(0, 600)
  const valor = leerPesos(b.valor)
  const fecha = String(b.fecha || hoy)
  if (!normOrden(numero)) throw new Error('Escriba el número de la orden de compra.')
  if (nit.length < 5 || nit.length > 12) throw new Error('Escriba el NIT o la cédula del proveedor, sin dígito de verificación.')
  if (proveedor.length < 3) throw new Error('Escriba el nombre del proveedor.')
  if (!Number.isFinite(valor) || valor < 1000) throw new Error('Escriba el valor total de la orden.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || fecha > hoy) throw new Error('La fecha de la orden no es válida.')
  return { numero, nit, proveedor, concepto, valor, fecha }
}
