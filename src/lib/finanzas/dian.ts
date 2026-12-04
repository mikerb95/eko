/**
 * DIAN contra Siigo. Módulo PURO.
 *
 * 1. `leerListadoDian`: el Excel que Finanzas descarga del portal de
 *    facturación de la DIAN (catalogo-vpfe.dian.gov.co, "Descargar listados")
 *    con los documentos emitidos y recibidos. El sistema nunca entra a la DIAN.
 *    Las columnas se buscan por nombre y con variantes, porque la DIAN las
 *    puede cambiar: si falta una obligatoria, se dice cuál.
 * 2. `cruzar`: compara esos documentos con las ventas, notas crédito y compras
 *    de Siigo y devuelve las diferencias, cada una con una clave estable para
 *    que la bitácora no la repita al volver a subir el listado.
 *
 * Qué se cruza: facturas emitidas con ventas de Siigo, notas crédito emitidas
 * con notas crédito de Siigo y facturas recibidas con compras de Siigo. Las
 * notas recibidas, los documentos soporte, la nómina electrónica y los eventos
 * se cuentan pero no se cruzan (la API pública de Siigo no los lista igual).
 *
 * Por validar con un archivo real y la cuenta de Siigo de Ekosolv: los nombres
 * exactos de las columnas del listado y los campos de Siigo que traen el CUFE
 * (`stamp.cufe`) y el número del proveedor (`provider_invoice`).
 */
import { aFecha, aPesos, plano, ubicarColumnas } from './tabla.ts'

export type Grupo = 'emitido' | 'recibido'
export type TipoDian = 'factura' | 'nota_credito' | 'nota_debito' | 'documento_soporte' | 'nomina' | 'evento' | 'otro'

export interface DocDian {
  grupo: Grupo
  tipo: TipoDian
  tipoTexto: string
  cufe: string
  prefijo: string
  folio: string
  fecha: string
  nitEmisor: string
  nombreEmisor: string
  nitReceptor: string
  nombreReceptor: string
  iva: number
  retenciones: number
  total: number
  estado: string
}

const COLUMNAS = {
  tipo: ['tipo de documento', 'tipo documento', 'tipo'],
  cufe: ['cufe cude', 'cufe', 'cude', 'cufe cude cuds'],
  folio: ['folio', 'numero', 'numero documento', 'consecutivo'],
  prefijo: ['prefijo'],
  fecha: ['fecha emision', 'fecha de emision', 'fecha'],
  nitEmisor: ['nit emisor', 'nit del emisor', 'nit emisor documento'],
  nombreEmisor: ['nombre emisor', 'razon social emisor', 'nombre del emisor'],
  nitReceptor: ['nit receptor', 'nit del receptor', 'nit adquiriente', 'nit adquirente'],
  nombreReceptor: ['nombre receptor', 'razon social receptor', 'nombre del receptor', 'nombre adquiriente'],
  iva: ['iva'],
  reteIva: ['rete iva', 'reteiva'],
  reteRenta: ['rete renta', 'reterenta', 'retefuente', 'rete fuente'],
  reteIca: ['rete ica', 'reteica'],
  total: ['total', 'valor total', 'total documento'],
  estado: ['estado'],
  grupo: ['grupo'],
} as const
type Campo = keyof typeof COLUMNAS
const OBLIGATORIAS: Campo[] = ['tipo', 'folio', 'fecha', 'nitEmisor', 'total']
const NOMBRE_CAMPO: Record<Campo, string> = {
  tipo: 'Tipo de documento',
  cufe: 'CUFE/CUDE',
  folio: 'Folio',
  prefijo: 'Prefijo',
  fecha: 'Fecha emisión',
  nitEmisor: 'NIT emisor',
  nombreEmisor: 'Nombre emisor',
  nitReceptor: 'NIT receptor',
  nombreReceptor: 'Nombre receptor',
  iva: 'IVA',
  reteIva: 'Rete IVA',
  reteRenta: 'Rete renta',
  reteIca: 'Rete ICA',
  total: 'Total',
  estado: 'Estado',
  grupo: 'Grupo',
}

export function tipoDian(texto: string): TipoDian {
  const t = plano(texto)
  if (t.includes('nota credito')) return 'nota_credito'
  if (t.includes('nota debito')) return 'nota_debito'
  if (t.includes('nomina')) return 'nomina'
  if (t.includes('documento soporte')) return 'documento_soporte'
  if (t.includes('application response') || t.includes('evento') || t.includes('acuse') || t.includes('recibo del bien') || t.includes('aceptacion')) return 'evento'
  if (t.includes('factura')) return 'factura'
  return 'otro'
}

const nit = (v: unknown) => String(v ?? '').replace(/\D/g, '').replace(/^0+/, '')

export interface ListadoDian {
  docs: DocDian[]
  /** Filas que no son de Ekosolv (ni emisor ni receptor) o sin datos mínimos. */
  omitidas: number
  rechazadas: number
  faltantes: string[]
  encabezados: string[]
  desde: string
  hasta: string
}

/** Documentos del listado de la DIAN. `nitEmpresa` sin dígito de verificación. */
export function leerListadoDian(filas: string[][], nitEmpresa: string): ListadoDian {
  const { fila, col, encabezados } = ubicarColumnas(filas, COLUMNAS)
  const faltantes = OBLIGATORIAS.filter((k) => col[k] == null).map((k) => NOMBRE_CAMPO[k])
  const vacio = { docs: [], omitidas: 0, rechazadas: 0, faltantes, encabezados, desde: '', hasta: '' }
  if (fila < 0 || faltantes.length) return vacio
  const v = (f: string[], k: Campo) => (col[k] == null ? '' : (f[col[k]!] ?? ''))
  const empresa = nit(nitEmpresa)
  const docs: DocDian[] = []
  let omitidas = 0
  let rechazadas = 0
  for (const f of filas.slice(fila + 1)) {
    if (!f.some((c) => c)) continue
    const nitEmisor = nit(v(f, 'nitEmisor'))
    const nitReceptor = nit(v(f, 'nitReceptor'))
    const fecha = aFecha(v(f, 'fecha'))
    const total = aPesos(v(f, 'total'))
    const folio = String(v(f, 'folio')).trim()
    if (!nitEmisor || !fecha || total == null || !folio) {
      omitidas++
      continue
    }
    const g = plano(v(f, 'grupo'))
    const grupo: Grupo | null = g.startsWith('emit') ? 'emitido' : g.startsWith('recib') ? 'recibido' : nitEmisor === empresa ? 'emitido' : nitReceptor === empresa ? 'recibido' : null
    if (!grupo) {
      omitidas++
      continue
    }
    const estado = String(v(f, 'estado')).trim()
    if (plano(estado).includes('rechaz')) {
      rechazadas++
      continue
    }
    const tipoTexto = String(v(f, 'tipo')).trim()
    docs.push({
      grupo,
      tipo: tipoDian(tipoTexto),
      tipoTexto,
      cufe: String(v(f, 'cufe')).trim().toLowerCase(),
      prefijo: String(v(f, 'prefijo')).trim().toUpperCase(),
      folio: folio.toUpperCase(),
      fecha,
      nitEmisor,
      nombreEmisor: String(v(f, 'nombreEmisor')).trim(),
      nitReceptor,
      nombreReceptor: String(v(f, 'nombreReceptor')).trim(),
      iva: aPesos(v(f, 'iva')) ?? 0,
      retenciones: Math.abs(aPesos(v(f, 'reteIva')) ?? 0) + Math.abs(aPesos(v(f, 'reteRenta')) ?? 0) + Math.abs(aPesos(v(f, 'reteIca')) ?? 0),
      total,
      estado,
    })
  }
  const fechas = docs.map((d) => d.fecha).sort()
  return { docs, omitidas, rechazadas, faltantes: [], encabezados, desde: fechas[0] ?? '', hasta: fechas[fechas.length - 1] ?? '' }
}

// ------------------------------------------------------------------ Siigo

export interface DocSiigo {
  origen: 'venta' | 'nota_venta' | 'compra'
  id: string
  /** Nombre en Siigo (FV-1-123, FC-1-45). */
  nombre: string
  /** Número del documento ante la DIAN: el de la venta, o el de la factura del proveedor en una compra. */
  documento: string
  cufe: string
  nit: string
  fecha: string
  total: number
}

const s = (v: unknown) => (v == null ? '' : String(v))
const juntar = (...p: unknown[]) => p.filter((x) => x != null && x !== '').join('')

/** Factura de venta de `GET /v1/invoices`. */
export function ventaDeSiigo(x: any): DocSiigo {
  return {
    origen: 'venta',
    id: s(x?.id),
    nombre: s(x?.name),
    documento: juntar(x?.prefix, x?.number),
    cufe: s(x?.stamp?.cufe ?? x?.cufe).toLowerCase(),
    nit: nit(x?.customer?.identification),
    fecha: s(x?.date).slice(0, 10),
    total: Number(x?.total) || 0,
  }
}

/** Nota crédito de venta de `GET /v1/credit-notes`. */
export function notaDeSiigo(x: any): DocSiigo {
  return { ...ventaDeSiigo(x), origen: 'nota_venta' }
}

/** Compra de `GET /v1/purchases` (el número de la DIAN es el de la factura del proveedor). */
export function compraDianDeSiigo(x: any): DocSiigo {
  const pi = x?.provider_invoice
  return {
    origen: 'compra',
    id: s(x?.id),
    nombre: s(x?.name),
    documento: pi?.number ? juntar(pi.prefix, pi.number) : '',
    cufe: s(x?.cufe ?? pi?.cufe).toLowerCase(),
    nit: nit(x?.supplier?.identification),
    fecha: s(x?.date).slice(0, 10),
    total: Number(x?.total) || 0,
  }
}

// ------------------------------------------------------------------ cruce

/** Diferencia de valor que se tolera (redondeos de impuestos). */
export const TOLERANCIA = 100

export type TipoDiferencia = 'falta_en_siigo' | 'falta_en_dian' | 'valor_distinto' | 'periodo_distinto' | 'compra_sin_dian' | 'otra'

export const TIPO_DIFERENCIA: Record<TipoDiferencia, string> = {
  falta_en_siigo: 'Está en la DIAN y no en Siigo',
  falta_en_dian: 'Está en Siigo y no en la DIAN',
  valor_distinto: 'Valor distinto',
  periodo_distinto: 'Mes distinto',
  compra_sin_dian: 'Compra en Siigo sin factura en la DIAN',
  otra: 'Otra diferencia',
}

export interface Diferencia {
  clave: string
  tipo: TipoDiferencia
  grupo: Grupo
  documento: string
  terceroNit: string
  terceroNombre: string
  fecha: string
  valorDian: number | null
  valorSiigo: number | null
  detalle: string
}

/** Número de documento comparable: sin guiones ni espacios, en mayúsculas y sin ceros a la izquierda del número. */
export function docKey(d: string): string {
  const t = String(d || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  const m = /^([A-Z]*)0*(\d+)$/.exec(t)
  return m ? `${m[1]}${m[2]}` : t
}
const docDian = (d: DocDian) => (d.prefijo && !d.folio.startsWith(d.prefijo) ? `${d.prefijo}${d.folio}` : d.folio)
const pesos = (n: number) => '$' + Math.round(n).toLocaleString('es-CO').replace(/,/g, '.')
const dias = (a: string, b: string) => Math.abs(Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86400000

export interface ResultadoCruce {
  diferencias: Diferencia[]
  cruzados: number
  /** Documentos del listado que no se cruzan automáticamente, por tipo. */
  sinCruce: Record<string, number>
}

export function cruzar(docs: readonly DocDian[], siigo: { ventas: readonly DocSiigo[]; notas: readonly DocSiigo[]; compras: readonly DocSiigo[] }, desde: string, hasta: string): ResultadoCruce {
  const diferencias: Diferencia[] = []
  const sinCruce: Record<string, number> = {}
  const usados = new Set<DocSiigo>()
  let cruzados = 0

  const buscarPar = (d: DocDian, lista: readonly DocSiigo[], tercero: string): DocSiigo | undefined => {
    const libres = lista.filter((x) => !usados.has(x))
    if (d.cufe) {
      const porCufe = libres.find((x) => x.cufe && x.cufe === d.cufe)
      if (porCufe) return porCufe
    }
    const k = docKey(docDian(d))
    const porNumero = libres.find((x) => x.nit === tercero && x.documento && (docKey(x.documento) === k || docKey(x.documento) === docKey(d.folio)))
    if (porNumero) return porNumero
    // Último recurso: mismo tercero, mismo valor y fecha cercana, y que sea el único así.
    const parecidos = libres.filter((x) => x.nit === tercero && Math.abs(x.total - d.total) <= TOLERANCIA && dias(x.fecha, d.fecha) <= 3)
    return parecidos.length === 1 ? parecidos[0] : undefined
  }

  for (const d of docs) {
    const lista = d.grupo === 'emitido' ? (d.tipo === 'factura' ? siigo.ventas : d.tipo === 'nota_credito' ? siigo.notas : null) : d.tipo === 'factura' ? siigo.compras : null
    if (!lista) {
      sinCruce[d.tipoTexto || d.tipo] = (sinCruce[d.tipoTexto || d.tipo] ?? 0) + 1
      continue
    }
    const tercero = d.grupo === 'emitido' ? d.nitReceptor : d.nitEmisor
    const terceroNombre = d.grupo === 'emitido' ? d.nombreReceptor : d.nombreEmisor
    const documento = docDian(d)
    const base = { grupo: d.grupo, documento, terceroNit: tercero, terceroNombre, fecha: d.fecha, valorDian: d.total }
    const par = buscarPar(d, lista, tercero)
    if (!par) {
      diferencias.push({
        ...base,
        clave: `falta_en_siigo:${d.grupo}:${tercero}:${docKey(documento)}`,
        tipo: 'falta_en_siigo',
        valorSiigo: null,
        detalle: `${d.tipoTexto || 'Documento'} ${documento} del ${d.fecha} por ${pesos(d.total)}: la DIAN lo tiene ${d.grupo === 'emitido' ? 'como emitido por' : 'como recibido por'} Ekosolv y no aparece en Siigo.`,
      })
      continue
    }
    usados.add(par)
    cruzados++
    const dif = par.total - d.total
    // Siigo puede guardar el total neto de retenciones; si la diferencia es justo eso, cuadra.
    const porRetenciones = d.retenciones > 0 && Math.abs(Math.abs(dif) - d.retenciones) <= TOLERANCIA
    if (Math.abs(dif) > TOLERANCIA && !porRetenciones) {
      diferencias.push({
        ...base,
        clave: `valor_distinto:${d.grupo}:${tercero}:${docKey(documento)}`,
        tipo: 'valor_distinto',
        valorSiigo: par.total,
        detalle: `${documento}: la DIAN dice ${pesos(d.total)} y Siigo (${par.nombre || par.documento}) ${pesos(par.total)}. Diferencia de ${pesos(Math.abs(dif))}.`,
      })
    }
    if (par.fecha && par.fecha.slice(0, 7) !== d.fecha.slice(0, 7)) {
      diferencias.push({
        ...base,
        clave: `periodo_distinto:${d.grupo}:${tercero}:${docKey(documento)}`,
        tipo: 'periodo_distinto',
        valorSiigo: par.total,
        detalle: `${documento}: la DIAN lo fecha el ${d.fecha} y Siigo (${par.nombre || par.documento}) el ${par.fecha}. Queda en otro mes y cambia lo que se declara.`,
      })
    }
  }

  // Lo de Siigo en el mismo rango de fechas que la DIAN no tiene.
  const enRango = (x: DocSiigo) => x.fecha >= desde && x.fecha <= hasta
  for (const x of [...siigo.ventas, ...siigo.notas].filter((x) => enRango(x) && !usados.has(x))) {
    diferencias.push({
      clave: `falta_en_dian:emitido:${x.nit}:${docKey(x.documento || x.nombre)}`,
      tipo: 'falta_en_dian',
      grupo: 'emitido',
      documento: x.documento || x.nombre,
      terceroNit: x.nit,
      terceroNombre: '',
      fecha: x.fecha,
      valorDian: null,
      valorSiigo: x.total,
      detalle: `${x.origen === 'venta' ? 'Factura de venta' : 'Nota crédito'} ${x.nombre || x.documento} del ${x.fecha} por ${pesos(x.total)}: está en Siigo y la DIAN no la tiene. Puede que no se haya enviado o que la DIAN la haya rechazado.`,
    })
  }
  for (const x of siigo.compras.filter((x) => enRango(x) && !usados.has(x))) {
    diferencias.push({
      clave: `compra_sin_dian:recibido:${x.nit}:${docKey(x.documento || x.nombre)}`,
      tipo: 'compra_sin_dian',
      grupo: 'recibido',
      documento: x.documento || x.nombre,
      terceroNit: x.nit,
      terceroNombre: '',
      fecha: x.fecha,
      valorDian: null,
      valorSiigo: x.total,
      detalle: `Compra ${x.nombre}${x.documento ? ` (factura ${x.documento})` : ''} del ${x.fecha} por ${pesos(x.total)}: está en Siigo y la DIAN no tiene una factura electrónica que coincida. Si es una cuenta de cobro o un documento soporte, descártela.`,
    })
  }
  return { diferencias, cruzados, sinCruce }
}

// ------------------------------------------------------------------ bitácora

export type EstadoDiferencia = 'abierta' | 'en_revision' | 'resuelta' | 'descartada'
export const ESTADO_DIFERENCIA: Record<EstadoDiferencia, string> = { abierta: 'Abierta', en_revision: 'En revisión', resuelta: 'Resuelta', descartada: 'Descartada' }
export const CERRADA = (e: string) => e === 'resuelta' || e === 'descartada'

/** ¿Se puede pasar de un estado a otro? Cerrar exige escribir cómo se resolvió o por qué se descarta. */
export function puedeCambiar(de: EstadoDiferencia, a: EstadoDiferencia, texto: string): { ok: true } | { ok: false; motivo: string } {
  if (de === a) return { ok: false, motivo: 'La diferencia ya está en ese estado.' }
  if (!(a in ESTADO_DIFERENCIA)) return { ok: false, motivo: 'Estado desconocido.' }
  if (a === 'resuelta' && texto.trim().length < 5) return { ok: false, motivo: 'Escriba cómo se resolvió (por ejemplo, "se registró en Siigo con el comprobante FC-1-80").' }
  if (a === 'descartada' && texto.trim().length < 5) return { ok: false, motivo: 'Escriba por qué se descarta.' }
  return { ok: true }
}
