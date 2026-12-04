/**
 * Factura electrónica de la DIAN (UBL 2.1) a datos. Módulo PURO y sin IA: el
 * XML trae todo estructurado, así que leerlo es determinista.
 *
 * Lo que llega por correo es un ZIP con un PDF y un XML. Ese XML casi siempre
 * es un AttachedDocument (el "contenedor" que exige la DIAN) que lleva adentro,
 * como texto, la factura (Invoice), la nota crédito (CreditNote) o la nota
 * débito (DebitNote), y también la respuesta de validación de la DIAN
 * (ApplicationResponse, código 02 = validado). También se acepta el XML de la
 * factura sola.
 *
 * Códigos de la DIAN (Anexo técnico 1.9): impuestos 01 IVA, 03 ICA, 04 INC;
 * retenciones 05 ReteIVA, 06 ReteRenta, 07 ReteICA. Tipo de factura 05 =
 * documento soporte de adquisiciones a no obligados.
 */
import { desescapar, esZip, leerZip } from './tabla.ts'

// ------------------------------------------------------------------ XML mínimo

export interface Nodo {
  /** Nombre sin prefijo de espacio de nombres (cbc:ID → ID). */
  n: string
  a: Record<string, string>
  h: Nodo[]
  t: string
}

/** Árbol de un XML. Ignora comentarios, declaraciones e instrucciones; respeta CDATA. */
export function parsearXml(xml: string): Nodo {
  const raiz: Nodo = { n: '#raiz', a: {}, h: [], t: '' }
  const pila: Nodo[] = [raiz]
  let i = 0
  while (i < xml.length) {
    const lt = xml.indexOf('<', i)
    if (lt < 0) break
    if (lt > i) pila[pila.length - 1]!.t += desescapar(xml.slice(i, lt))
    if (xml.startsWith('<![CDATA[', lt)) {
      const fin = xml.indexOf(']]>', lt)
      if (fin < 0) throw new Error('XML incompleto')
      pila[pila.length - 1]!.t += xml.slice(lt + 9, fin)
      i = fin + 3
    } else if (xml.startsWith('<!--', lt)) {
      const fin = xml.indexOf('-->', lt)
      i = fin < 0 ? xml.length : fin + 3
    } else if (xml[lt + 1] === '?' || xml[lt + 1] === '!') {
      const fin = xml.indexOf('>', lt)
      i = fin < 0 ? xml.length : fin + 1
    } else if (xml[lt + 1] === '/') {
      const fin = xml.indexOf('>', lt)
      if (pila.length > 1) pila.pop()
      i = fin < 0 ? xml.length : fin + 1
    } else {
      // Fin de la etiqueta, sin confundirse con ">" dentro de un atributo.
      let j = lt + 1
      let q = ''
      for (; j < xml.length; j++) {
        const ch = xml[j]
        if (q) {
          if (ch === q) q = ''
        } else if (ch === '"' || ch === "'") q = ch
        else if (ch === '>') break
      }
      const cuerpo = xml.slice(lt + 1, j)
      const sola = cuerpo.endsWith('/')
      const limpio = sola ? cuerpo.slice(0, -1) : cuerpo
      const nombre = /^[^\s/>]+/.exec(limpio)?.[0] ?? ''
      const a: Record<string, string> = {}
      for (const m of limpio.slice(nombre.length).matchAll(/([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g)) a[m[1]!.replace(/^.*:/, '')] = desescapar(m[3] ?? m[4] ?? '')
      const nodo: Nodo = { n: nombre.replace(/^.*:/, ''), a, h: [], t: '' }
      pila[pila.length - 1]!.h.push(nodo)
      if (!sola) pila.push(nodo)
      i = j + 1
    }
  }
  const doc = raiz.h[0]
  if (!doc) throw new Error('XML vacío')
  return doc
}

/** Primer descendiente por ruta de nombres ("Party/PartyTaxScheme/CompanyID"), solo hijos directos en cada paso. */
export function en(n: Nodo | undefined, ruta: string): Nodo | undefined {
  let x = n
  for (const p of ruta.split('/')) {
    x = x?.h.find((h) => h.n === p)
    if (!x) return undefined
  }
  return x
}
const txt = (n: Nodo | undefined, ruta: string) => (en(n, ruta)?.t ?? '').trim()
const hijos = (n: Nodo | undefined, nombre: string) => (n?.h ?? []).filter((h) => h.n === nombre)
/** Busca en todo el árbol (para extensiones con profundidad variable). */
function buscar(n: Nodo, nombre: string): Nodo | undefined {
  for (const h of n.h) {
    if (h.n === nombre) return h
    const r = buscar(h, nombre)
    if (r) return r
  }
  return undefined
}

// ------------------------------------------------------------------ factura

export type TipoDocumento = 'factura' | 'nota_credito' | 'nota_debito' | 'documento_soporte'

export interface Valor {
  codigo: string
  nombre: string
  valor: number
}

export interface FacturaLeida {
  tipo: TipoDocumento
  /** InvoiceTypeCode (01 venta, 02 exportación, 03 contingencia, 05 documento soporte…). */
  tipoCodigo: string
  numero: string
  prefijo: string
  cufe: string
  fecha: string
  vence: string
  moneda: string
  emisor: { nit: string; dv: string; nombre: string }
  receptor: { nit: string; dv: string; nombre: string }
  subtotal: number
  base: number
  impuestos: Valor[]
  retenciones: Valor[]
  total: number
  /** Factura que corrige una nota crédito o débito. */
  referencia: string
  /** true si el contenedor trae la validación de la DIAN; null si el XML no la trae. */
  validadaDian: boolean | null
}

const NOMBRE_TRIBUTO: Record<string, string> = { '01': 'IVA', '02': 'IC', '03': 'ICA', '04': 'INC', '05': 'ReteIVA', '06': 'ReteRenta', '07': 'ReteICA' }
const numero = (s: string) => {
  const n = Number(String(s).trim())
  return Number.isFinite(n) ? n : 0
}
const soloDigitos = (s: string) => String(s || '').replace(/\D/g, '')

function tercero(parte: Nodo | undefined) {
  const p = en(parte, 'Party')
  const tax = en(p, 'PartyTaxScheme')
  const legal = en(p, 'PartyLegalEntity')
  const id = en(tax, 'CompanyID') ?? en(legal, 'CompanyID')
  const nombre = txt(tax, 'RegistrationName') || txt(legal, 'RegistrationName') || txt(p, 'PartyName/Name')
  return { nit: soloDigitos(id?.t ?? ''), dv: soloDigitos(id?.a.schemeID ?? ''), nombre }
}

function totales(doc: Nodo, nodo: string): Valor[] {
  const out = new Map<string, Valor>()
  for (const t of hijos(doc, nodo)) {
    for (const sub of hijos(t, 'TaxSubtotal')) {
      const codigo = txt(sub, 'TaxCategory/TaxScheme/ID')
      const nombre = NOMBRE_TRIBUTO[codigo] || txt(sub, 'TaxCategory/TaxScheme/Name') || codigo
      const valor = numero(txt(sub, 'TaxAmount'))
      const prev = out.get(codigo)
      out.set(codigo, { codigo, nombre, valor: (prev?.valor ?? 0) + valor })
    }
    // Sin subtotales: el total del bloque con el esquema del primero que haya.
    if (!hijos(t, 'TaxSubtotal').length) {
      const valor = numero(txt(t, 'TaxAmount'))
      out.set('?', { codigo: '?', nombre: 'Impuesto', valor: (out.get('?')?.valor ?? 0) + valor })
    }
  }
  return [...out.values()].filter((v) => v.valor)
}

/** Documento (Invoice, CreditNote o DebitNote) dentro del árbol, y la validación si viene en un contenedor. */
function documento(raiz: Nodo): { doc: Nodo; validada: boolean | null } {
  if (['Invoice', 'CreditNote', 'DebitNote'].includes(raiz.n)) return { doc: raiz, validada: null }
  if (raiz.n !== 'AttachedDocument') throw new Error('El XML no es una factura electrónica de la DIAN.')
  const interno = txt(raiz, 'Attachment/ExternalReference/Description')
  if (!interno) throw new Error('El contenedor de la DIAN no trae la factura adentro.')
  const doc = parsearXml(interno)
  if (!['Invoice', 'CreditNote', 'DebitNote'].includes(doc.n)) throw new Error('El contenedor de la DIAN no trae una factura ni una nota.')
  let validada: boolean | null = null
  const resp = txt(raiz, 'ParentDocumentLineReference/DocumentReference/Attachment/ExternalReference/Description')
  if (resp) {
    try {
      const ar = parsearXml(resp)
      const codigo = txt(ar, 'DocumentResponse/Response/ResponseCode')
      validada = codigo ? codigo === '02' : null
    } catch {
      validada = null
    }
  }
  return { doc, validada }
}

/** Lee un XML de factura electrónica (o de su contenedor). Lanza Error con un mensaje para la persona si no lo es. */
export function leerFacturaXml(xml: string): FacturaLeida {
  let raiz: Nodo
  try {
    raiz = parsearXml(xml)
  } catch {
    throw new Error('El archivo no es un XML válido.')
  }
  const { doc, validada } = documento(raiz)
  const tipoCodigo = txt(doc, 'InvoiceTypeCode')
  const tipo: TipoDocumento = doc.n === 'CreditNote' ? 'nota_credito' : doc.n === 'DebitNote' ? 'nota_debito' : tipoCodigo === '05' ? 'documento_soporte' : 'factura'
  const numeroDoc = txt(doc, 'ID')
  const prefijo = (buscar(doc, 'Prefix')?.t ?? '').trim()
  const monto = en(doc, doc.n === 'DebitNote' ? 'RequestedMonetaryTotal' : 'LegalMonetaryTotal')
  const vence = txt(doc, 'DueDate') || txt(doc, 'PaymentMeans/PaymentDueDate')
  const ref = txt(doc, 'BillingReference/InvoiceDocumentReference/ID') || txt(doc, 'DiscrepancyResponse/ReferenceID')
  const f: FacturaLeida = {
    tipo,
    tipoCodigo,
    numero: numeroDoc,
    prefijo,
    cufe: txt(doc, 'UUID').toLowerCase(),
    fecha: txt(doc, 'IssueDate').slice(0, 10),
    vence: vence.slice(0, 10),
    moneda: txt(doc, 'DocumentCurrencyCode') || 'COP',
    emisor: tercero(en(doc, 'AccountingSupplierParty')),
    receptor: tercero(en(doc, 'AccountingCustomerParty')),
    subtotal: numero(txt(monto, 'LineExtensionAmount')),
    base: numero(txt(monto, 'TaxExclusiveAmount')),
    impuestos: totales(doc, 'TaxTotal'),
    retenciones: totales(doc, 'WithholdingTaxTotal'),
    total: numero(txt(monto, 'PayableAmount')),
    referencia: ref,
    validadaDian: validada,
  }
  if (!f.numero || !f.emisor.nit) throw new Error('El XML no trae el número o el NIT del emisor.')
  return f
}

export interface ArchivoFactura {
  nombre: string
  datos: Uint8Array
}

/**
 * Del archivo subido (XML o ZIP) saca las facturas y, si viene, el PDF de cada
 * una. En el ZIP de la DIAN suele haber un XML y un PDF con el mismo nombre.
 */
export function facturasDeArchivo(a: ArchivoFactura): { leidas: { factura: FacturaLeida; xml: ArchivoFactura; pdf: ArchivoFactura | null }[]; errores: string[] } {
  const leidas: { factura: FacturaLeida; xml: ArchivoFactura; pdf: ArchivoFactura | null }[] = []
  const errores: string[] = []
  let entradas: ArchivoFactura[]
  if (esZip(a.datos)) {
    entradas = [...leerZip(a.datos).entries()].filter(([n]) => !n.startsWith('__MACOSX/')).map(([nombre, datos]) => ({ nombre: nombre.split('/').pop() || nombre, datos }))
  } else entradas = [a]
  const xmls = entradas.filter((e) => /\.xml$/i.test(e.nombre) || (entradas.length === 1 && !/\.pdf$/i.test(e.nombre)))
  const pdfs = entradas.filter((e) => /\.pdf$/i.test(e.nombre))
  if (!xmls.length) errores.push('No se encontró el XML de la factura. Suba el XML o el ZIP que llegó con la factura.')
  for (const x of xmls) {
    try {
      const factura = leerFacturaXml(new TextDecoder('utf-8').decode(x.datos))
      const base = x.nombre.replace(/\.xml$/i, '').toLowerCase()
      const pdf = pdfs.find((p) => p.nombre.replace(/\.pdf$/i, '').toLowerCase() === base) ?? (xmls.length === 1 && pdfs.length === 1 ? pdfs[0]! : null)
      leidas.push({ factura, xml: x, pdf })
    } catch (e: any) {
      errores.push(`${x.nombre}: ${e?.message || 'no se pudo leer'}`)
    }
  }
  return { leidas, errores }
}

// ------------------------------------------------------------------ revisión

/** Clave única de un documento recibido: el CUFE, o emisor y número si no lo trae. */
export const claveFactura = (f: Pick<FacturaLeida, 'cufe' | 'emisor' | 'numero'>) => f.cufe || `${f.emisor.nit}:${f.numero.toUpperCase()}`

export interface Alerta {
  id: string
  nivel: 'mal' | 'aviso' | 'info'
  texto: string
}

/**
 * Lo que hay que mirar de una factura recibida antes de causarla o pagarla.
 * `otras` son las ya cargadas (para detectar el mismo número con otro CUFE).
 */
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const fechaCorta = (iso: string) => `${Number(iso.slice(8, 10))} ${MESES_CORTOS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`

export function revisarRecibida(
  f: Pick<FacturaLeida, 'tipo' | 'cufe' | 'numero' | 'emisor' | 'receptor' | 'vence' | 'validadaDian' | 'total' | 'referencia'>,
  ctx: { nitEmpresa: string; hoy: string; otras: readonly { id: number; clave: string; emisor_nit: string; numero: string }[] },
): { alertas: Alerta[]; repetidaDe: number | null; yaCargada: number | null } {
  const alertas: Alerta[] = []
  const clave = claveFactura(f)
  const ya = ctx.otras.find((o) => o.clave === clave)
  const mismoNumero = ctx.otras.find((o) => o.clave !== clave && o.emisor_nit === f.emisor.nit && o.numero.toUpperCase() === f.numero.toUpperCase())
  if (ctx.nitEmpresa && f.receptor.nit && f.receptor.nit !== ctx.nitEmpresa) alertas.push({ id: 'receptor', nivel: 'mal', texto: `La factura está a nombre del NIT ${f.receptor.nit}${f.receptor.nombre ? ` (${f.receptor.nombre})` : ''}, no de Ekosolv.` })
  if (mismoNumero) alertas.push({ id: 'repetida', nivel: 'mal', texto: `Ya se cargó una factura ${f.numero} de este proveedor con otro CUFE. Puede ser la misma factura enviada dos veces: no la pague dos veces.` })
  if (f.validadaDian === false) alertas.push({ id: 'dian', nivel: 'mal', texto: 'La respuesta de la DIAN que trae el XML no es de validación. Confirme en el portal de la DIAN que la factura es válida.' })
  if (f.tipo === 'nota_credito') alertas.push({ id: 'nota', nivel: 'info', texto: `Nota crédito${f.referencia ? ` sobre la factura ${f.referencia}` : ''}: descuenta del valor por pagar.` })
  if (f.tipo === 'documento_soporte') alertas.push({ id: 'soporte', nivel: 'info', texto: 'Documento soporte de adquisición a un no obligado a facturar.' })
  if (f.vence && f.vence < ctx.hoy) alertas.push({ id: 'vencida', nivel: 'aviso', texto: `Venció el ${fechaCorta(f.vence)}.` })
  if (!(f.total > 0) && f.tipo === 'factura') alertas.push({ id: 'total', nivel: 'aviso', texto: 'La factura no trae un total por pagar mayor que cero.' })
  return { alertas, repetidaDe: mismoNumero?.id ?? null, yaCargada: ya?.id ?? null }
}
