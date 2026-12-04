/**
 * Lectura de los archivos que sube Finanzas: ZIP (la factura electrónica llega
 * como ZIP con el XML y el PDF), Excel .xlsx (el listado de la DIAN, extractos)
 * y CSV o texto separado (extractos). Módulo PURO, sin dependencias: un .xlsx
 * es un ZIP con XML adentro, así que basta con descomprimir y leer las celdas.
 *
 * Límites contra archivos maliciosos (bombas de ZIP): máximo de entradas y de
 * bytes descomprimidos. El .xls viejo (binario) no se lee: se pide guardarlo
 * como .xlsx o .csv.
 */
import { inflateRawSync } from 'node:zlib'

export class ArchivoError extends Error {
  constructor(m: string) {
    super(m)
    this.name = 'ArchivoError'
  }
}

const MAX_ENTRADAS = 2000
const MAX_DESCOMPRIMIDO = 60 * 1024 * 1024

const u16 = (b: Uint8Array, o: number) => b[o]! | (b[o + 1]! << 8)
const u32 = (b: Uint8Array, o: number) => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16)) + b[o + 3]! * 0x1000000

export const esZip = (b: Uint8Array) => b.length > 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04

/** Entradas de un ZIP: nombre → contenido. Solo "store" y "deflate", que es lo que usan Excel y la DIAN. */
export function leerZip(b: Uint8Array): Map<string, Uint8Array> {
  let fin = -1
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
    if (u32(b, i) === 0x06054b50) {
      fin = i
      break
    }
  }
  if (fin < 0) throw new ArchivoError('El archivo no es un ZIP válido.')
  const total = u16(b, fin + 10)
  let p = u32(b, fin + 16)
  if (total > MAX_ENTRADAS) throw new ArchivoError('El ZIP tiene demasiados archivos.')
  const out = new Map<string, Uint8Array>()
  let acumulado = 0
  for (let k = 0; k < total; k++) {
    if (u32(b, p) !== 0x02014b50) throw new ArchivoError('El ZIP está dañado.')
    const metodo = u16(b, p + 10)
    const comp = u32(b, p + 20)
    const tam = u32(b, p + 24)
    const nl = u16(b, p + 28)
    const el = u16(b, p + 30)
    const cl = u16(b, p + 32)
    const local = u32(b, p + 42)
    const nombre = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nl))
    p += 46 + nl + el + cl
    if (nombre.endsWith('/')) continue
    if (u32(b, local) !== 0x04034b50) throw new ArchivoError('El ZIP está dañado.')
    const ini = local + 30 + u16(b, local + 26) + u16(b, local + 28)
    const crudo = b.subarray(ini, ini + comp)
    acumulado += tam
    if (acumulado > MAX_DESCOMPRIMIDO) throw new ArchivoError('El ZIP descomprimido es demasiado grande.')
    if (metodo === 0) out.set(nombre, crudo)
    else if (metodo === 8) out.set(nombre, new Uint8Array(inflateRawSync(crudo, { maxOutputLength: Math.max(tam, 1) + 1024 })))
    else throw new ArchivoError('El ZIP usa una compresión que no se puede leer.')
  }
  return out
}

// ------------------------------------------------------------------ XML de Excel

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
export const desescapar = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
    return ENT[e] ?? m
  })

const texto = (b: Uint8Array) => new TextDecoder('utf-8').decode(b)
const atributo = (tag: string, nombre: string) => {
  const m = new RegExp(`\\s${nombre}="([^"]*)"`).exec(tag)
  return m ? desescapar(m[1]!) : ''
}

/** Índice de columna (A → 0, AA → 26) de una referencia como "AB12". */
export function columna(ref: string): number {
  let n = 0
  for (const ch of ref.replace(/\d+$/, '').toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64)
  return n - 1
}

/** Filas de la primera hoja de un .xlsx, como texto. Las fechas de Excel quedan como número de serie. */
export function leerXlsx(b: Uint8Array): string[][] {
  const zip = leerZip(b)
  const get = (n: string) => zip.get(n) ?? zip.get(n.replace(/^xl\//, 'xl/'))
  let hoja = ''
  const libro = get('xl/workbook.xml')
  const rels = get('xl/_rels/workbook.xml.rels')
  if (libro && rels) {
    const primera = /<(?:\w+:)?sheet\b[^>]*>/.exec(texto(libro))?.[0] ?? ''
    const rid = atributo(primera, 'r:id')
    const rel = [...texto(rels).matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((r) => atributo(r, 'Id') === rid)
    const destino = rel ? atributo(rel, 'Target') : ''
    if (destino) hoja = destino.startsWith('/') ? destino.slice(1) : `xl/${destino.replace(/^\.\//, '')}`
  }
  if (!hoja || !zip.has(hoja)) hoja = [...zip.keys()].filter((k) => /^xl\/worksheets\/sheet\d*\.xml$/.test(k)).sort()[0] ?? ''
  if (!hoja) throw new ArchivoError('El Excel no tiene hojas.')
  const compartidas: string[] = []
  const ss = get('xl/sharedStrings.xml')
  if (ss) {
    for (const si of texto(ss).matchAll(/<(?:\w+:)?si>([\s\S]*?)<\/(?:\w+:)?si>/g)) {
      // Un texto con formato viene en varias corridas <r><t>…</t></r>; se unen. Se ignora la fonética (<rPh>).
      const sin = si[1]!.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '')
      compartidas.push([...sin.matchAll(/<(?:\w+:)?t\b[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((t) => desescapar(t[1]!)).join(''))
    }
  }
  const filas: string[][] = []
  for (const row of texto(zip.get(hoja)!).matchAll(/<(?:\w+:)?row\b[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g)) {
    const fila: string[] = []
    let auto = 0
    for (const c of row[1]!.matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const attrs = ` ${c[1]}`
      const ref = atributo(attrs, 'r')
      const i = ref ? columna(ref) : auto
      auto = i + 1
      const tipo = atributo(attrs, 't')
      const cuerpo = c[2] ?? ''
      const v = /<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/.exec(cuerpo)?.[1]
      let val = ''
      if (tipo === 's') val = compartidas[Number(v)] ?? ''
      else if (tipo === 'inlineStr') val = [...cuerpo.matchAll(/<(?:\w+:)?t\b[^>]*>([\s\S]*?)<\/(?:\w+:)?t>/g)].map((t) => desescapar(t[1]!)).join('')
      else if (v != null) val = desescapar(v)
      while (fila.length < i) fila.push('')
      fila[i] = val.trim()
    }
    filas.push(fila)
  }
  return filas
}

// ------------------------------------------------------------------ CSV

/** Texto de un archivo plano: UTF-8, o Latin-1 si no es UTF-8 válido (lo que exportan muchos bancos). */
export function decodificar(b: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b).replace(/^﻿/, '')
  } catch {
    return new TextDecoder('latin1').decode(b)
  }
}

/** CSV con separador detectado (; , tabulador o |) y comillas. */
export function leerCsv(t: string): string[][] {
  const lineas = t.split(/\r?\n/).filter((l) => l.trim())
  if (!lineas.length) return []
  const muestra = lineas.slice(0, 10)
  const sep = [';', ',', '\t', '|'].map((s) => [s, Math.min(...muestra.map((l) => l.split(s).length))] as const).sort((a, b) => b[1] - a[1])[0]![0]
  const filas: string[][] = []
  let fila: string[] = []
  let campo = ''
  let comillas = false
  const texto = lineas.join('\n') + '\n'
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i]!
    if (comillas) {
      if (ch === '"' && texto[i + 1] === '"') {
        campo += '"'
        i++
      } else if (ch === '"') comillas = false
      else campo += ch
    } else if (ch === '"' && !campo) comillas = true
    else if (ch === sep) {
      fila.push(campo.trim())
      campo = ''
    } else if (ch === '\n') {
      fila.push(campo.trim())
      filas.push(fila)
      fila = []
      campo = ''
    } else campo += ch
  }
  return filas
}

/** Filas de un archivo de tabla, según su contenido (no se confía en la extensión). */
export function leerTabla(nombre: string, b: Uint8Array): string[][] {
  if (/\.xls$/i.test(nombre) && !esZip(b)) throw new ArchivoError('Ese es un Excel antiguo (.xls). Ábralo y guárdelo como .xlsx o .csv.')
  if (esZip(b)) return leerXlsx(b)
  return leerCsv(decodificar(b))
}

// ------------------------------------------------------------------ valores

/** Texto sin tildes, en minúsculas y sin signos: para comparar encabezados y descripciones. */
export const plano = (s: unknown) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/**
 * Pesos de un texto: "1.234.567,89", "1,234,567.89", "-$ 1.234", "(1.234)" o
 * un número de Excel. Devuelve null si no hay número.
 */
export function aPesos(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  let s = String(v ?? '').trim()
  if (!s) return null
  const negativo = /^\(.*\)$/.test(s) || /^-|-$/.test(s.replace(/[\s$]/g, ''))
  s = s.replace(/[^\d.,]/g, '')
  if (!/\d/.test(s)) return null
  const ultPunto = s.lastIndexOf('.')
  const ultComa = s.lastIndexOf(',')
  if (ultPunto >= 0 && ultComa >= 0) {
    // El último separador es el decimal.
    const dec = ultPunto > ultComa ? '.' : ','
    s = s.replace(dec === '.' ? /,/g : /\./g, '').replace(dec, '.')
  } else if (ultComa >= 0) {
    // Solo comas: decimal si es una sola y le siguen 1 o 2 dígitos; si no, miles.
    s = s.split(',').length === 2 && /,\d{1,2}$/.test(s) ? s.replace(',', '.') : s.replace(/,/g, '')
  } else if (ultPunto >= 0) {
    // Solo puntos: miles si hay grupos de 3 (1.234 o 1.234.567); si no, decimal (1234.5).
    s = /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : s
  }
  const n = Number(s)
  if (!Number.isFinite(n)) return null
  return negativo ? -n : n
}

/** Fecha AAAA-MM-DD de "dd/mm/aaaa", "dd-mm-aaaa", "aaaa-mm-dd" (con o sin hora) o un número de serie de Excel. */
export function aFecha(v: unknown): string {
  const s = String(v ?? '').trim()
  if (!s) return ''
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s)
  if (m) return `${m[1]}-${m[2]!.padStart(2, '0')}-${m[3]!.padStart(2, '0')}`
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/.exec(s)
  if (m) return `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`
  m = /^(\d{4})(\d{2})(\d{2})$/.exec(s)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  if (/^\d+(\.\d+)?$/.test(s)) {
    const serie = Number(s)
    // Número de serie de Excel (1900): de 1955 a 2118, para no confundir con un valor.
    if (serie > 20000 && serie < 80000) return new Date(Date.UTC(1899, 11, 30) + Math.floor(serie) * 86400000).toISOString().slice(0, 10)
  }
  return ''
}

/**
 * Busca la fila de encabezados (en las primeras 20, porque muchos archivos traen
 * títulos arriba) y el índice de cada columna pedida. `campos` da, por campo,
 * los nombres posibles ya en `plano`. Gana la fila que más campos reconoce.
 */
export function ubicarColumnas<K extends string>(filas: string[][], campos: Record<K, readonly string[]>): { fila: number; col: Partial<Record<K, number>>; encabezados: string[] } {
  let mejor = { fila: -1, col: {} as Partial<Record<K, number>>, n: 0 }
  for (let f = 0; f < Math.min(filas.length, 20); f++) {
    const enc = filas[f]!.map(plano)
    const col: Partial<Record<K, number>> = {}
    for (const k of Object.keys(campos) as K[]) {
      const nombres = campos[k]
      // Primero el nombre exacto; después, el que empieza igual ("valor total" ⊃ "valor").
      let i = enc.findIndex((h, j) => nombres.includes(h) && !Object.values(col).includes(j))
      if (i < 0) i = enc.findIndex((h, j) => h && nombres.some((n) => h.startsWith(n + ' ')) && !Object.values(col).includes(j))
      if (i >= 0) col[k] = i
    }
    const n = Object.keys(col).length
    if (n > mejor.n) mejor = { fila: f, col, n }
  }
  return { fila: mejor.fila, col: mejor.col, encabezados: mejor.fila >= 0 ? filas[mejor.fila]! : [] }
}
