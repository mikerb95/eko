/**
 * Portal de documentos pendientes de Finanzas (pedido del 2026-12-04): la
 * encargada de Finanzas de Ekosolv sube aquí los archivos de muestra que el
 * desarrollo necesita (extractos, listado de la DIAN, RUT...). Módulo PURO:
 * instrucciones para una persona no técnica, reglas de archivos y la vista.
 *
 * Los documentos salen del checklist (pendientesFinanzas.ts, grupo
 * 'documentos'): un ítem nuevo allí aparece solo en el portal. Si no tiene
 * instrucciones aquí, se muestra con las genéricas.
 */
import { PENDIENTES, type MarcaPendiente, type Pendiente } from '../conectores/pendientesFinanzas.ts'

/** Límite de las funciones de Vercel para el cuerpo de una petición, con margen. */
export const TAMANO_MAXIMO = 4 * 1024 * 1024

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xls: 'application/vnd.ms-excel',
  csv: 'text/csv',
  txt: 'text/plain',
  xml: 'application/xml',
  zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}
export const EXTENSIONES = Object.keys(MIME)

export interface Instruccion {
  /** Qué es, en palabras de la encargada. */
  que: string
  /** Pasos para conseguirlo. */
  pasos: string[]
  /** Extensiones que sirven. */
  formatos: string[]
  /** Cuántos archivos se esperan para darlo por entregado. */
  esperados: number
  /** Aviso corto si el archivo trae datos sensibles. */
  aviso?: string
}

const EXCEL = ['xlsx', 'xls', 'csv', 'txt']

export const INSTRUCCIONES: Record<string, Instruccion> = {
  'doc-dian-listado': {
    que: 'El listado de facturas emitidas y recibidas de un mes, tal como lo da la DIAN.',
    pasos: [
      'Entre al portal de facturación electrónica de la DIAN con el usuario de Ekosolv.',
      'Busque la opción para descargar el listado de documentos.',
      'Elija un mes completo que ya haya cerrado, con emitidos y recibidos.',
      'Descargue el Excel y súbalo tal cual, sin cambiarle nada.',
    ],
    formatos: EXCEL,
    esperados: 1,
  },
  'doc-extracto-bancolombia': {
    que: 'Los movimientos de un mes de la cuenta de Bancolombia.',
    pasos: [
      'Entre a la Sucursal Virtual Empresas de Bancolombia.',
      'Abra los movimientos de la cuenta y elija un mes completo.',
      'Descárguelos en Excel o CSV. En PDF no sirve.',
      'No borre ni recorte filas: el panel necesita el mes completo para cuadrar con el banco.',
    ],
    formatos: EXCEL,
    esperados: 1,
  },
  'doc-extracto-bogota': {
    que: 'Los movimientos de un mes de la cuenta del Banco de Bogotá.',
    pasos: [
      'Entre al portal empresarial del Banco de Bogotá.',
      'Abra los movimientos de la cuenta y elija un mes completo.',
      'Descárguelos en Excel o CSV. En PDF no sirve.',
      'No borre ni recorte filas: el panel necesita el mes completo para cuadrar con el banco.',
    ],
    formatos: EXCEL,
    esperados: 1,
  },
  'doc-facturas-xml': {
    que: '5 facturas electrónicas que le llegaron a Ekosolv de proveedores.',
    pasos: [
      'En el correo, busque 5 facturas de proveedores distintos.',
      'Que una sea una nota crédito y otra un documento soporte.',
      'Descargue el ZIP que trae cada correo y súbalo como viene, sin abrirlo.',
    ],
    formatos: ['zip', 'xml', 'pdf'],
    esperados: 5,
  },
  'doc-cuentas-cobro': {
    que: '3 cuentas de cobro de personas naturales que le hayan cobrado a Ekosolv.',
    pasos: [
      'Busque 3 cuentas de cobro en PDF, de personas distintas.',
      'Si solo las tiene en papel, tómeles una foto clara y súbala.',
    ],
    formatos: ['pdf', 'png', 'jpg', 'jpeg'],
    esperados: 3,
  },
  'doc-nomina': {
    que: 'El reporte de la nómina liquidada de un mes.',
    pasos: [
      'Entre a Siigo Nómina.',
      'Abra el reporte de la nómina liquidada de un mes completo.',
      'Expórtelo a Excel y súbalo.',
    ],
    formatos: [...EXCEL, 'pdf'],
    esperados: 1,
    aviso: 'Trae salarios: solo lo ven Finanzas, Gerencia y el administrador.',
  },
  'doc-pab': {
    que: 'Un archivo de pagos masivos que ya hayan usado con Bancolombia, o la plantilla del Conversor PAB.',
    pasos: [
      'Si ya han hecho pagos masivos, busque uno de los archivos que subieron al banco.',
      'Si no, descargue la plantilla del Conversor PAB desde la Sucursal Virtual Empresas o pídasela al banco.',
    ],
    formatos: [...EXCEL, 'zip'],
    esperados: 1,
    aviso: 'Si es un archivo ya usado, puede traer cuentas de proveedores: solo lo ven Finanzas, Gerencia y el administrador.',
  },
  'doc-bogota-masivos': {
    que: 'El documento del Banco de Bogotá que explica cómo armar el archivo de pagos masivos a proveedores.',
    pasos: [
      'Pídaselo al ejecutivo de cuenta del Banco de Bogotá.',
      'Puede llamarse "estructura" o "especificación" del archivo de pagos masivos.',
      'Súbalo como se lo envíen.',
    ],
    formatos: ['pdf', 'docx', 'xlsx', 'xls', 'txt', 'zip'],
    esperados: 1,
  },
  'doc-rut': {
    que: 'El RUT actualizado de Ekosolv.',
    pasos: [
      'Descárguelo desde el portal de la DIAN con el usuario de Ekosolv.',
      'Que sea la versión más reciente.',
    ],
    formatos: ['pdf'],
    esperados: 1,
  },
}

const GENERICA: Instruccion = {
  que: '',
  pasos: ['Consiga el archivo y súbalo tal como se lo entregan. Si tiene dudas, pregúntele a Mike.'],
  formatos: EXTENSIONES,
  esperados: 1,
}

export const instruccionDe = (p: Pendiente): Instruccion => {
  const i = INSTRUCCIONES[p.id]
  return i ?? { ...GENERICA, que: p.titulo }
}

/** Los pendientes que se entregan como archivo. */
export const documentos = (): Pendiente[] => PENDIENTES.filter((p) => p.grupo === 'documentos')

const extension = (nombre: string) => (String(nombre).toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? '')

/** Revisa un archivo antes de guardarlo. Devuelve el tipo con el que se guarda. */
export function validarArchivo(pendienteId: string, nombre: string, tamano: number): { ok: true; mime: string } | { ok: false; motivo: string } {
  const p = documentos().find((x) => x.id === pendienteId)
  if (!p) return { ok: false, motivo: 'Ese documento no está en la lista.' }
  if (!tamano) return { ok: false, motivo: 'El archivo está vacío.' }
  if (tamano > TAMANO_MAXIMO) return { ok: false, motivo: 'El archivo pesa más de 4 MB. Si es un Excel, guárdelo solo con el mes pedido; si es un ZIP, súbalo por partes.' }
  const ext = extension(nombre)
  const formatos = instruccionDe(p).formatos
  if (!formatos.includes(ext)) return { ok: false, motivo: `Ese tipo de archivo no sirve aquí. Sirve: ${formatos.map((f) => f.toUpperCase()).join(', ')}.` }
  return { ok: true, mime: MIME[ext] }
}

export interface Entrega {
  id: number
  pendiente_id: string
  nombre: string
  mime: string
  tamano: number
  nota: string
  subido_por: string
  subido_nombre: string
  created_at: string
}

/** Lo que dice la nota del checklist cuando el portal lo marca. Sirve para saber si fue el portal. */
export const NOTA_PORTAL = 'Entregado en el portal de documentos'

/**
 * Qué estado debe tener el ítem del checklist después de subir o quitar un
 * archivo. Solo cambia lo que el portal mismo marcó: si Mike lo marcó a mano
 * (por ejemplo "No aplica"), el portal no lo toca.
 */
export function estadoTrasCambio(marca: MarcaPendiente | undefined, activos: number, esperados: number): { estado: 'listo' | 'pendiente'; nota: string } | null {
  const estado = marca?.estado ?? 'pendiente'
  const delPortal = (marca?.nota ?? '').startsWith(NOTA_PORTAL)
  if (activos >= esperados && (estado === 'pendiente' || estado === 'pedido')) return { estado: 'listo', nota: `${NOTA_PORTAL}: ${activos} archivo${activos === 1 ? '' : 's'}.` }
  if (activos < esperados && estado === 'listo' && delPortal) return { estado: 'pendiente', nota: activos ? `${activos} de ${esperados} archivos en el portal.` : '' }
  return null
}

/** Une los documentos con sus archivos y su estado en el checklist. */
export function vistaEntregas(entregas: readonly Entrega[], marcas: Record<string, MarcaPendiente>) {
  const items = documentos().map((p) => {
    const ins = instruccionDe(p)
    const archivos = entregas.filter((e) => e.pendiente_id === p.id)
    const estado = marcas[p.id]?.estado ?? 'pendiente'
    const entregado = estado === 'listo' || estado === 'no_aplica' || archivos.length >= ins.esperados
    return { id: p.id, titulo: p.titulo, quien: p.quien, ...ins, archivos, estado, entregado, noAplica: estado === 'no_aplica' }
  })
  const cuentan = items.filter((i) => !i.noAplica)
  return { items, total: cuentan.length, entregados: cuentan.filter((i) => i.entregado).length, tamanoMaximo: TAMANO_MAXIMO }
}
