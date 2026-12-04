/**
 * Archivo de pagos masivos para el banco (módulo 2). Módulo PURO.
 *
 * Con los pagos a proveedores que Gerencia ya aprobó, arma el Excel con las
 * columnas de la plantilla del Conversor de pagos PAB de Bancolombia. Finanzas
 * pasa ese Excel por el Conversor (que valida y genera el archivo plano), lo
 * sube a la Sucursal Virtual Empresas como "Formato 2003, pago a proveedores"
 * y lo autoriza con su token. El panel no toca el dinero ni entra al banco.
 *
 * POR VALIDAR CON BANCOLOMBIA antes de usarlo con dinero real: no se recibió
 * la estructura oficial del banco. Las columnas y códigos salen de fuentes
 * públicas (la plantilla del Conversor PAB que usan otros sistemas y la tabla
 * de códigos ACH):
 * - Fila 2, encabezado: A NIT pagador (sin dígito), B tipo de pago (220 =
 *   proveedores), C aplicación (I = inmediata), D secuencia del envío (A1, A2…),
 *   E cuenta a debitar, F tipo de esa cuenta (S ahorros, D corriente),
 *   G descripción (máximo 10).
 * - Desde la fila 4, un pago por fila: A tipo de documento (1 cédula, 2 cédula
 *   de extranjería, 3 NIT, 4 tarjeta de identidad, 5 pasaporte), B documento,
 *   C nombre (máximo 30, mayúsculas sin tildes), D tipo de transacción (37
 *   ahorros, 27 corriente), E código del banco destino, F cuenta, G correo,
 *   H documento autorizado, I referencia (máximo 21), J celular, K valor (2
 *   decimales), L fecha de aplicación (AAAAMMDD).
 *
 * Banco de Bogotá: su formato no es público. Hasta tener la estructura de su
 * ejecutivo, el panel no arma archivo para pagos desde Banco de Bogotá.
 */
import type { Celda } from './xlsxSimple.ts'

export const TIPO_PAGO_PROVEEDORES = 220

/** Códigos ACH de los bancos colombianos (los que usa la plantilla del Conversor). */
export const BANCOS_ACH: readonly { codigo: number; nombre: string; alias: string[] }[] = [
  { codigo: 1001, nombre: 'Banco de Bogotá', alias: ['BOGOTA'] },
  { codigo: 1002, nombre: 'Banco Popular', alias: ['POPULAR'] },
  { codigo: 1007, nombre: 'Bancolombia', alias: ['BANCOLOMBIA'] },
  { codigo: 1009, nombre: 'Citibank', alias: ['CITIBANK'] },
  { codigo: 1012, nombre: 'Banco GNB Sudameris', alias: ['GNB', 'SUDAMERIS'] },
  { codigo: 1013, nombre: 'BBVA Colombia', alias: ['BBVA'] },
  { codigo: 1019, nombre: 'Davibank (antes Scotiabank Colpatria)', alias: ['DAVIBANK', 'COLPATRIA', 'SCOTIABANK'] },
  { codigo: 1023, nombre: 'Banco de Occidente', alias: ['OCCIDENTE'] },
  { codigo: 1026, nombre: 'Tuya', alias: ['TUYA'] },
  { codigo: 1031, nombre: 'Bancóldex', alias: ['BANCOLDEX'] },
  { codigo: 1032, nombre: 'Banco Caja Social', alias: ['CAJA SOCIAL', 'BCSC'] },
  { codigo: 1040, nombre: 'Banco Agrario', alias: ['AGRARIO'] },
  { codigo: 1047, nombre: 'Banco Mundo Mujer', alias: ['MUNDO MUJER'] },
  { codigo: 1051, nombre: 'Davivienda', alias: ['DAVIVIENDA'] },
  { codigo: 1052, nombre: 'Banco AV Villas', alias: ['AV VILLAS', 'AVVILLAS'] },
  { codigo: 1053, nombre: 'Banco W', alias: ['BANCO W'] },
  { codigo: 1059, nombre: 'Bancamía', alias: ['BANCAMIA'] },
  { codigo: 1060, nombre: 'Banco Pichincha', alias: ['PICHINCHA'] },
  { codigo: 1061, nombre: 'Bancoomeva', alias: ['BANCOOMEVA', 'COOMEVA'] },
  { codigo: 1062, nombre: 'Banco Falabella', alias: ['FALABELLA'] },
  { codigo: 1063, nombre: 'Banco Finandina', alias: ['FINANDINA'] },
  { codigo: 1065, nombre: 'Banco Santander', alias: ['SANTANDER'] },
  { codigo: 1066, nombre: 'Banco Coopcentral', alias: ['COOPCENTRAL'] },
  { codigo: 1069, nombre: 'Banco Serfinanza', alias: ['SERFINANZA'] },
  { codigo: 1070, nombre: 'Lulo Bank', alias: ['LULO'] },
  { codigo: 1283, nombre: 'Cooperativa Financiera de Antioquia', alias: ['FINANCIERA DE ANTIOQUIA'] },
  { codigo: 1292, nombre: 'Confiar', alias: ['CONFIAR'] },
  { codigo: 1507, nombre: 'Nequi', alias: ['NEQUI'] },
  { codigo: 1551, nombre: 'Daviplata', alias: ['DAVIPLATA'] },
  { codigo: 1809, nombre: 'Nu', alias: ['NU BANK', 'NUBANK', 'NU COLOMBIA'] },
]

export const plano = (s: unknown) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/**
 * Código ACH del banco escrito en la cuenta. `null` si no se reconoce o si
 * coincide con más de un banco (Itaú tiene dos códigos; "Nequi Bancolombia"
 * son dos): adivinar mandaría la plata a otro banco.
 */
export function codigoBanco(nombre: string): number | null {
  const t = ` ${plano(nombre)} `
  if (t.includes(' ITAU ')) return null
  if (t === ' NU ') return 1809
  const hallados = BANCOS_ACH.filter((b) => b.alias.some((a) => t.includes(` ${a} `)))
  return hallados.length === 1 ? hallados[0]!.codigo : null
}

/** Tipo de documento del titular para la plantilla: NIT si son 9 dígitos que empiezan por 8 o 9; si no, cédula. */
export function tipoDocumento(doc: string): 1 | 3 {
  const d = String(doc || '').replace(/\D/g, '')
  return /^[89]\d{8}$/.test(d) ? 3 : 1
}

export const nombrePAB = (s: string) => plano(s).slice(0, 30).trim()
export const fechaPAB = (iso: string) => String(iso || '').replace(/-/g, '')
/** A1…A9, B1…B9… según cuántos archivos van ese día para esa cuenta. */
export const secuencia = (n: number) => `${String.fromCharCode(65 + Math.floor(n / 9))}${(n % 9) + 1}`

export interface PagoParaArchivo {
  id: number
  proveedor: string
  factura: string
  valor: number
  /** Cuenta destino verificada. */
  cuenta: { banco: string; tipo: string; numero: string; titular: string; titular_doc: string; estado: string } | null
  /** Lote vigente donde ya está, si lo hay. */
  enLote: number | null
}

export interface FilaPAB {
  pagoId: number
  tipoDocumento: number
  documento: string
  nombre: string
  tipoTransaccion: number
  codigoBanco: number
  cuenta: string
  referencia: string
  valor: number
  fecha: string
}

/** Qué impide meter un pago en el archivo. Vacío = se puede. */
export function bloqueos(p: PagoParaArchivo): string[] {
  const out: string[] = []
  if (p.enLote) out.push(`Ya está en el archivo #${p.enLote}.`)
  const c = p.cuenta
  if (!c) return [...out, 'Sin cuenta destino.']
  if (c.estado !== 'verificada') out.push('La cuenta destino ya no está verificada.')
  if (codigoBanco(c.banco) == null) out.push(`No se reconoce el banco «${c.banco}»: se necesita el código exacto para no enviar la plata a otro banco.`)
  if (!/^\d{6,17}$/.test(c.numero)) out.push('El número de la cuenta destino no sirve para el archivo (6 a 17 dígitos).')
  if (!['ahorros', 'corriente'].includes(c.tipo)) out.push('Falta el tipo de la cuenta destino.')
  if (!nombrePAB(c.titular)) out.push('Falta el titular de la cuenta.')
  if (!(p.valor > 0)) out.push('El valor debe ser mayor que cero.')
  return out
}

export function filaDe(p: PagoParaArchivo, fecha: string): FilaPAB {
  const c = p.cuenta!
  return {
    pagoId: p.id,
    tipoDocumento: tipoDocumento(c.titular_doc),
    documento: c.titular_doc.replace(/\D/g, ''),
    nombre: nombrePAB(c.titular),
    tipoTransaccion: c.tipo === 'ahorros' ? 37 : 27,
    codigoBanco: codigoBanco(c.banco)!,
    cuenta: c.numero,
    referencia: plano(p.factura ? `FAC ${p.factura}` : `PAGO ${p.id}`).replace(/ /g, '').slice(0, 21),
    valor: Math.round(p.valor * 100) / 100,
    fecha: fechaPAB(fecha),
  }
}

export interface Encabezado {
  nit: string
  secuencia: string
  cuentaDebitar: string
  tipoCuentaDebitar: 'S' | 'D'
  descripcion: string
}

/** Lo que se valida del encabezado antes de armar. */
export function problemasEncabezado(e: { nit: string; cuentaDebitar: string; ultimos: string; tipo: string; fecha: string; hoy: string }): string[] {
  const out: string[] = []
  if (!/^\d{6,15}$/.test(e.nit)) out.push('Falta el NIT de Ekosolv en Ajustes.')
  if (!/^\d{6,11}$/.test(e.cuentaDebitar)) out.push('Escriba el número completo de la cuenta a debitar (6 a 11 dígitos).')
  else if (e.ultimos && !e.cuentaDebitar.endsWith(e.ultimos)) out.push(`El número no termina en ${e.ultimos}, los últimos dígitos de la cuenta elegida.`)
  if (!['ahorros', 'corriente'].includes(e.tipo)) out.push('La cuenta de origen no tiene tipo (ahorros o corriente) en Ajustes.')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(e.fecha) || e.fecha < e.hoy) out.push('La fecha de aplicación no puede ser anterior a hoy.')
  return out
}

/** Filas del Excel con el orden de la plantilla del Conversor PAB. */
export function filasExcel(e: Encabezado, filas: readonly FilaPAB[]): Celda[][] {
  return [
    ['NIT PAGADOR', 'TIPO DE PAGO', 'APLICACIÓN', 'SECUENCIA DE ENVÍO', 'NRO CUENTA A DEBITAR', 'TIPO DE CUENTA A DEBITAR', 'DESCRIPCIÓN DEL PAGO'],
    [e.nit, TIPO_PAGO_PROVEEDORES, 'I', e.secuencia, e.cuentaDebitar, e.tipoCuentaDebitar, plano(e.descripcion).slice(0, 10)],
    ['Tipo Documento Beneficiario', 'Nit Beneficiario', 'Nombre Beneficiario', 'Tipo Transacción', 'Código Banco', 'No Cuenta Beneficiario', 'Email', 'Documento Autorizado', 'Referencia', 'Celular Beneficiario', 'Valor Transacción', 'Fecha de aplicación'],
    ...filas.map((f) => [f.tipoDocumento, f.documento, f.nombre, f.tipoTransaccion, f.codigoBanco, f.cuenta, '', '', f.referencia, '', f.valor, f.fecha]),
  ]
}

export const totalDe = (filas: readonly { valor: number }[]) => Math.round(filas.reduce((a, f) => a + f.valor, 0) * 100) / 100
