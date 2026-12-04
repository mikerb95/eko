/**
 * Books contra Siigo. Módulo PURO (los datos los trae booksSiigoDatos.ts).
 *
 * En Ekosolv el documento nace en Zoho Books y después se registra en Siigo,
 * que es la contabilidad legal. Esto responde tres preguntas:
 *
 * 1. Lo que falta (módulo 7): facturas de proveedor y de venta de Books que
 *    todavía no aparecen en Siigo, con los días de atraso.
 * 2. Lo que no cuadra (módulo 8): documentos que están en los dos pero con
 *    otro valor, otro mes u otro tercero, los que solo están en Siigo
 *    (registros hechos a mano) y el total por tercero en cada lado.
 * 3. Lo que se registró distinto a lo de siempre (módulo 7): una compra nueva
 *    en Siigo con una cuenta, unas retenciones o un centro de costo que el
 *    proveedor no había tenido. Lo compara el código, no la IA: es una regla
 *    fija y así no se inventa nada.
 *
 * Solo avisa: nunca escribe en Books ni en Siigo.
 *
 * Cómo se empareja un documento de Books con uno de Siigo, en este orden:
 * - por número: el número de la factura en Books (o su referencia) es el
 *   mismo que el de Siigo (en compras, el número de la factura del proveedor);
 * - si no, por tercero y valor: mismo NIT, valor con diferencia de hasta
 *   TOLERANCIA y fechas a no más de DIAS_EMPAREJE días.
 *
 * Por validar con las cuentas reales: dónde guarda Books el NIT del contacto
 * (se busca en los campos de impuesto y en un campo personalizado "NIT") y si
 * las facturas de venta de Books llevan el número de Siigo en la referencia.
 */
import { docKey } from './dian.ts'
import { normNit } from './proveedores.ts'

export type Lado = 'compra' | 'venta'
export const LADO_TXT: Record<Lado, string> = { compra: 'Compra', venta: 'Venta' }

export interface DocBooks {
  lado: Lado
  id: string
  /** Número de la factura en Books (en compras, el número que puso el proveedor). */
  numero: string
  referencia: string
  nit: string
  tercero: string
  fecha: string
  total: number
  estado: string
}

export interface DocSiigoBS {
  lado: Lado
  id: string
  /** Nombre del comprobante en Siigo (FC-1-73, FV-1-120). */
  nombre: string
  /** Número ante la DIAN: el de la venta, o el de la factura del proveedor en una compra. */
  documento: string
  nit: string
  fecha: string
  total: number
  /** Códigos de las cuentas o productos de las líneas. */
  cuentas: string[]
  /** Retenciones aplicadas, como texto comparable ("ReteICA 0.966%"). */
  retenciones: string[]
  centroCosto: string
  /** Cuándo se creó en Siigo (para saber qué es nuevo desde la última consulta). */
  creado: string
}

/** Diferencia de valor que se tolera (redondeos de impuestos). */
export const TOLERANCIA = 100
/** Días entre fechas para emparejar por tercero y valor. */
export const DIAS_EMPAREJE = 10
/** Mínimo de compras anteriores del proveedor para decir "lo de siempre". */
export const MIN_HISTORIAL = 2

const s = (v: unknown) => (v == null ? '' : String(v))
const n = (v: unknown) => Number(v) || 0
const dia = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86_400_000
export const diasEntre = (a: string, b: string) => Math.round(dia(b) - dia(a))
const pesos = (x: number) => '$' + Math.round(x).toLocaleString('es-CO').replace(/,/g, '.')
/** Los estados de Books que no cuentan: borrador y anulada. */
const NO_CUENTA = new Set(['draft', 'void'])

// ------------------------------------------------------------------ desde Books

/** NIT de un contacto de Books. `null` si no se encuentra en ningún campo conocido. */
export function nitDeContacto(c: any): string {
  for (const k of ['tax_reg_no', 'vat_reg_no', 'tax_id', 'gst_no', 'trn']) {
    const v = normNit(s(c?.[k]))
    if (v.length >= 5) return v
  }
  const cf: any[] = Array.isArray(c?.custom_fields) ? c.custom_fields : []
  const campo = cf.find((f) => /\bnit\b|identificaci/i.test(s(f?.label ?? f?.api_name)))
  const v = normNit(s(campo?.value))
  return v.length >= 5 ? v : ''
}

/** Factura de proveedor de `GET /bills`. `nits` lleva contact_id → NIT. */
export function compraDeBooks(x: any, nits: ReadonlyMap<string, string>): DocBooks {
  return {
    lado: 'compra',
    id: s(x?.bill_id),
    numero: s(x?.bill_number),
    referencia: s(x?.reference_number),
    nit: nits.get(s(x?.vendor_id)) ?? '',
    tercero: s(x?.vendor_name).trim(),
    fecha: s(x?.date).slice(0, 10),
    total: n(x?.total),
    estado: s(x?.status),
  }
}

/** Factura de venta de `GET /invoices`. */
export function ventaDeBooks(x: any, nits: ReadonlyMap<string, string>): DocBooks {
  return {
    lado: 'venta',
    id: s(x?.invoice_id),
    numero: s(x?.invoice_number),
    referencia: s(x?.reference_number),
    nit: nits.get(s(x?.customer_id)) ?? '',
    tercero: s(x?.customer_name).trim(),
    fecha: s(x?.date).slice(0, 10),
    total: n(x?.total),
    estado: s(x?.status),
  }
}

// ------------------------------------------------------------------ desde Siigo

function lineas(x: any) {
  const items: any[] = Array.isArray(x?.items) ? x.items : []
  const cuentas = [...new Set(items.map((i) => s(i?.code).trim()).filter(Boolean))].sort()
  const ret = new Set<string>()
  for (const i of items) {
    for (const t of Array.isArray(i?.taxes) ? i.taxes : []) {
      const tipo = s(t?.type || t?.name)
      if (/rete|retenc/i.test(tipo)) ret.add(`${s(t?.type || t?.name).trim()} ${n(t?.percentage)}%`)
    }
  }
  for (const r of Array.isArray(x?.retentions) ? x.retentions : []) ret.add(`${s(r?.type || r?.name).trim()} ${n(r?.percentage)}%`)
  return { cuentas, retenciones: [...ret].sort() }
}
const centro = (x: any) => s(x?.cost_center?.name ?? x?.cost_center?.code ?? x?.cost_center)
const creado = (x: any) => s(x?.metadata?.created ?? x?.created).slice(0, 10)

/** Compra de `GET /v1/purchases`. */
export function compraDeSiigoBS(x: any): DocSiigoBS {
  const pi = x?.provider_invoice
  return {
    lado: 'compra',
    id: s(x?.id),
    nombre: s(x?.name),
    documento: pi?.number ? [pi.prefix, pi.number].filter((p: unknown) => p != null && p !== '').join('') : '',
    nit: normNit(s(x?.supplier?.identification)),
    fecha: s(x?.date).slice(0, 10),
    total: n(x?.total),
    ...lineas(x),
    centroCosto: centro(x),
    creado: creado(x),
  }
}

/** Factura de venta de `GET /v1/invoices` (las anuladas no se usan). */
export function ventaDeSiigoBS(x: any): DocSiigoBS {
  return {
    lado: 'venta',
    id: s(x?.id),
    nombre: s(x?.name),
    documento: [x?.prefix, x?.number].filter((p: unknown) => p != null && p !== '').join(''),
    nit: normNit(s(x?.customer?.identification)),
    fecha: s(x?.date).slice(0, 10),
    total: n(x?.total),
    ...lineas(x),
    centroCosto: centro(x),
    creado: creado(x),
  }
}

// ------------------------------------------------------------------ cruce

export type TipoBS = 'falta_en_siigo' | 'solo_en_siigo' | 'valor_distinto' | 'mes_distinto' | 'tercero_distinto'
export const TIPO_BS: Record<TipoBS, string> = {
  falta_en_siigo: 'Falta registrarla en Siigo',
  solo_en_siigo: 'Está en Siigo y no en Books',
  valor_distinto: 'Valor distinto',
  mes_distinto: 'Mes distinto',
  tercero_distinto: 'Tercero distinto',
}

export interface DiferenciaBS {
  /** Estable entre consultas: sirve para no avisar dos veces lo mismo. */
  clave: string
  tipo: TipoBS
  lado: Lado
  documento: string
  tercero: string
  nit: string
  fecha: string
  valorBooks: number | null
  valorSiigo: number | null
  /** Solo en falta_en_siigo: días desde la fecha del documento en Books. */
  diasAtraso: number | null
  siigo: string
  detalle: string
}

export interface TerceroBS {
  nit: string
  nombre: string
  lado: Lado
  books: number
  siigo: number
  diferencia: number
}

export interface Emparejado {
  books: DocBooks
  siigo: DocSiigoBS
  por: 'numero' | 'valor'
}

export interface ResultadoBS {
  diferencias: DiferenciaBS[]
  emparejados: Emparejado[]
  terceros: TerceroBS[]
  conteo: { books: number; siigo: number; emparejados: number; porValor: number; sinNit: number }
}

const mes = (f: string) => f.slice(0, 7)
const numeros = (d: DocBooks) => [d.numero, d.referencia].map(docKey).filter((k) => k.length >= 2)

/**
 * Cruza los documentos de Books y de Siigo de un periodo. Los de Siigo pueden
 * venir con más días alrededor (para no marcar como faltante lo que se
 * registró con otra fecha); solo se reporta "solo en Siigo" lo que cae dentro
 * de `desde`..`hasta`.
 */
export function cruzarBooksSiigo(books: readonly DocBooks[], siigo: readonly DocSiigoBS[], p: { desde: string; hasta: string; hoy: string }): ResultadoBS {
  const validos = books.filter((b) => !NO_CUENTA.has(b.estado) && b.fecha >= p.desde && b.fecha <= p.hasta)
  const libres = new Set(siigo.map((_, i) => i))
  const emparejados: Emparejado[] = []
  const diferencias: DiferenciaBS[] = []

  // Índice de Siigo por lado y número.
  const porNumero = new Map<string, number[]>()
  siigo.forEach((d, i) => {
    const k = docKey(d.documento)
    if (k.length < 2) return
    const llave = `${d.lado}|${k}`
    porNumero.set(llave, [...(porNumero.get(llave) ?? []), i])
  })

  const pendientes: DocBooks[] = []
  for (const b of validos) {
    let elegido = -1
    for (const k of numeros(b)) {
      const cand = (porNumero.get(`${b.lado}|${k}`) ?? []).filter((i) => libres.has(i))
      // Con NIT en los dos lados se prefiere el mismo tercero; si no, uno solo sin ambigüedad.
      elegido = cand.find((i) => b.nit && siigo[i]!.nit === b.nit) ?? (cand.length === 1 ? cand[0]! : -1)
      if (elegido >= 0) break
    }
    if (elegido < 0) {
      pendientes.push(b)
      continue
    }
    libres.delete(elegido)
    emparejados.push({ books: b, siigo: siigo[elegido]!, por: 'numero' })
  }

  // Segundo paso: por tercero y valor, el más cercano en fecha.
  for (const b of pendientes) {
    let mejor = -1
    let mejorDias = Infinity
    if (b.nit) {
      for (const i of libres) {
        const d = siigo[i]!
        if (d.lado !== b.lado || d.nit !== b.nit || Math.abs(d.total - b.total) > TOLERANCIA) continue
        const dd = Math.abs(diasEntre(b.fecha, d.fecha))
        if (dd <= DIAS_EMPAREJE && dd < mejorDias) {
          mejor = i
          mejorDias = dd
        }
      }
    }
    if (mejor >= 0) {
      libres.delete(mejor)
      emparejados.push({ books: b, siigo: siigo[mejor]!, por: 'valor' })
      continue
    }
    const atraso = Math.max(0, diasEntre(b.fecha, p.hoy))
    diferencias.push({
      clave: `falta|${b.lado}|${b.id}`,
      tipo: 'falta_en_siigo',
      lado: b.lado,
      documento: b.numero || b.referencia,
      tercero: b.tercero,
      nit: b.nit,
      fecha: b.fecha,
      valorBooks: b.total,
      valorSiigo: null,
      diasAtraso: atraso,
      siigo: '',
      detalle: `${LADO_TXT[b.lado]} de Books del ${b.fecha} por ${pesos(b.total)} sin registrar en Siigo (${atraso} ${atraso === 1 ? 'día' : 'días'}).`,
    })
  }

  // Lo emparejado que no cuadra.
  for (const { books: b, siigo: d, por } of emparejados) {
    const base = { lado: b.lado, documento: b.numero || d.documento, tercero: b.tercero, nit: b.nit || d.nit, fecha: b.fecha, valorBooks: b.total, valorSiigo: d.total, diasAtraso: null, siigo: d.nombre }
    if (Math.abs(b.total - d.total) > TOLERANCIA) {
      diferencias.push({ ...base, clave: `valor|${b.lado}|${b.id}|${d.id}|${Math.round(b.total)}|${Math.round(d.total)}`, tipo: 'valor_distinto', detalle: `Books dice ${pesos(b.total)} y Siigo (${d.nombre}) ${pesos(d.total)}: ${pesos(Math.abs(b.total - d.total))} de diferencia.` })
    }
    if (mes(b.fecha) !== mes(d.fecha)) {
      diferencias.push({ ...base, clave: `mes|${b.lado}|${b.id}|${d.id}|${mes(d.fecha)}`, tipo: 'mes_distinto', detalle: `En Books es del ${b.fecha} y en Siigo (${d.nombre}) del ${d.fecha}: queda en otro mes.` })
    }
    if (por === 'numero' && b.nit && d.nit && b.nit !== d.nit) {
      diferencias.push({ ...base, clave: `tercero|${b.lado}|${b.id}|${d.id}|${d.nit}`, tipo: 'tercero_distinto', detalle: `Mismo número, pero en Books el tercero es NIT ${b.nit} y en Siigo (${d.nombre}) NIT ${d.nit}.` })
    }
  }

  // Lo que solo está en Siigo, dentro del periodo.
  for (const i of libres) {
    const d = siigo[i]!
    if (d.fecha < p.desde || d.fecha > p.hasta) continue
    diferencias.push({
      clave: `solo|${d.lado}|${d.id}`,
      tipo: 'solo_en_siigo',
      lado: d.lado,
      documento: d.documento || d.nombre,
      tercero: '',
      nit: d.nit,
      fecha: d.fecha,
      valorBooks: null,
      valorSiigo: d.total,
      diasAtraso: null,
      siigo: d.nombre,
      detalle: `${d.nombre} del ${d.fecha} por ${pesos(d.total)} no tiene documento en Books.`,
    })
  }

  // Totales por tercero (solo lo que cae en el periodo, en cada lado).
  const nombres = new Map<string, string>()
  for (const b of validos) if (b.nit && b.tercero) nombres.set(b.nit, b.tercero)
  const tot = new Map<string, TerceroBS>()
  const sumar = (nit: string, lado: Lado, campo: 'books' | 'siigo', v: number) => {
    const k = `${lado}|${nit || 'sin_nit'}`
    const t = tot.get(k) ?? { nit, nombre: nombres.get(nit) ?? '', lado, books: 0, siigo: 0, diferencia: 0 }
    t[campo] += v
    tot.set(k, t)
  }
  for (const b of validos) sumar(b.nit, b.lado, 'books', b.total)
  for (const d of siigo) if (d.fecha >= p.desde && d.fecha <= p.hasta) sumar(d.nit, d.lado, 'siigo', d.total)
  const terceros = [...tot.values()]
    .map((t) => ({ ...t, books: Math.round(t.books), siigo: Math.round(t.siigo), diferencia: Math.round(t.books - t.siigo) }))
    .filter((t) => Math.abs(t.diferencia) > TOLERANCIA)
    .sort((a, b) => Math.abs(b.diferencia) - Math.abs(a.diferencia))

  const orden: Record<TipoBS, number> = { falta_en_siigo: 0, valor_distinto: 1, tercero_distinto: 2, mes_distinto: 3, solo_en_siigo: 4 }
  diferencias.sort((a, b) => orden[a.tipo] - orden[b.tipo] || (b.diasAtraso ?? 0) - (a.diasAtraso ?? 0) || a.fecha.localeCompare(b.fecha))

  return {
    diferencias,
    emparejados,
    terceros,
    conteo: {
      books: validos.length,
      siigo: siigo.filter((d) => d.fecha >= p.desde && d.fecha <= p.hasta).length,
      emparejados: emparejados.length,
      porValor: emparejados.filter((e) => e.por === 'valor').length,
      sinNit: validos.filter((b) => !b.nit).length,
    },
  }
}

// ------------------------------------------------------------------ distinto a lo de siempre

export type TipoRaro = 'cuenta' | 'retenciones' | 'centro_costo'
export const TIPO_RARO: Record<TipoRaro, string> = { cuenta: 'Cuenta distinta', retenciones: 'Retenciones distintas', centro_costo: 'Centro de costo distinto' }

export interface Novedad {
  clave: string
  tipo: TipoRaro
  compra: string
  nit: string
  fecha: string
  total: number
  antes: string
  ahora: string
  detalle: string
}

/** El valor que más se repite (empate: el más reciente, que va al final). */
function masComun(xs: string[]): string {
  const c = new Map<string, number>()
  for (const x of xs) c.set(x, (c.get(x) ?? 0) + 1)
  let mejor = ''
  let max = 0
  for (const x of xs) if ((c.get(x) ?? 0) >= max) [mejor, max] = [x, c.get(x)!]
  return mejor
}

/**
 * Compras de Siigo que se registraron distinto a como se registraba antes ese
 * proveedor. `nuevas` son las que se revisan (las creadas desde la última
 * consulta); `historial`, todas las compras de Siigo que se tengan. Solo se
 * compara si el proveedor tiene al menos MIN_HISTORIAL compras anteriores.
 */
export function distintoALoDeSiempre(nuevas: readonly DocSiigoBS[], historial: readonly DocSiigoBS[]): Novedad[] {
  const out: Novedad[] = []
  for (const c of nuevas) {
    if (c.lado !== 'compra' || !c.nit) continue
    const antes = historial.filter((h) => h.lado === 'compra' && h.nit === c.nit && h.id !== c.id && (h.fecha < c.fecha || (h.fecha === c.fecha && h.id < c.id)))
    if (antes.length < MIN_HISTORIAL) continue
    const base = { compra: c.nombre, nit: c.nit, fecha: c.fecha, total: c.total }
    const conocidas = new Set(antes.flatMap((h) => h.cuentas))
    const nuevasCuentas = c.cuentas.filter((k) => !conocidas.has(k))
    if (conocidas.size && nuevasCuentas.length) {
      const antesTxt = [...conocidas].sort().join(', ')
      out.push({ ...base, clave: `cuenta|${c.id}|${nuevasCuentas.join(',')}`, tipo: 'cuenta', antes: antesTxt, ahora: nuevasCuentas.join(', '), detalle: `${c.nombre} usa ${nuevasCuentas.join(', ')}; este proveedor siempre se ha registrado en ${antesTxt}.` })
    }
    const habitual = masComun(antes.map((h) => h.retenciones.join(' + ')))
    const ahora = c.retenciones.join(' + ')
    if (ahora !== habitual) {
      out.push({ ...base, clave: `ret|${c.id}|${ahora}`, tipo: 'retenciones', antes: habitual || 'sin retenciones', ahora: ahora || 'sin retenciones', detalle: `${c.nombre} quedó ${ahora ? 'con ' + ahora : 'sin retenciones'}; lo habitual con este proveedor es ${habitual || 'sin retenciones'}.` })
    }
    const cc = masComun(antes.map((h) => h.centroCosto).filter(Boolean))
    if (cc && c.centroCosto && c.centroCosto !== cc) {
      out.push({ ...base, clave: `cc|${c.id}|${c.centroCosto}`, tipo: 'centro_costo', antes: cc, ahora: c.centroCosto, detalle: `${c.nombre} va al centro de costo ${c.centroCosto}; lo habitual con este proveedor es ${cc}.` })
    }
  }
  return out
}
