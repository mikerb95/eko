/**
 * Terceros de Zoho Books que faltan en Siigo (módulo 6). Módulo PURO.
 *
 * Cruza los contactos de Books con los terceros de Siigo por número de
 * identificación y dice: quién falta en Siigo, quién no tiene NIT en Books (no
 * se puede cruzar) y en qué datos no coinciden los que están en los dos.
 *
 * Crear en Siigo es la única escritura del módulo, y siempre con una persona
 * que revisa la tarjeta de antes y después y la aprueba. Las diferencias de
 * datos solo se avisan: el panel no corrige a nadie.
 *
 * Campos de Siigo según la documentación pública de "Crear cliente"
 * (POST /v1/customers): person_type, id_type, identification, name,
 * address.city (country_code, state_code, city_code DANE) son obligatorios.
 */

export type Persona = 'company' | 'person'
export type TipoTercero = 'Supplier' | 'Customer' | 'Other'

/** Tipos de documento de Siigo que se ofrecen. */
export const TIPOS_ID: Record<string, string> = { '31': 'NIT', '13': 'Cédula de ciudadanía', '22': 'Cédula de extranjería', '41': 'Pasaporte' }
export const TIPO_TERCERO_TXT: Record<TipoTercero, string> = { Supplier: 'Proveedor', Customer: 'Cliente', Other: 'Otro' }

/** Ciudades frecuentes con su código DANE (sugerencias; se puede escribir cualquier código de 5 dígitos). */
export const CIUDADES_DANE: readonly [string, string][] = [
  ['11001', 'Bogotá'], ['05001', 'Medellín'], ['76001', 'Cali'], ['08001', 'Barranquilla'], ['13001', 'Cartagena'],
  ['68001', 'Bucaramanga'], ['54001', 'Cúcuta'], ['66001', 'Pereira'], ['17001', 'Manizales'], ['63001', 'Armenia'],
  ['73001', 'Ibagué'], ['50001', 'Villavicencio'], ['41001', 'Neiva'], ['52001', 'Pasto'], ['47001', 'Santa Marta'],
  ['23001', 'Montería'], ['20001', 'Valledupar'], ['70001', 'Sincelejo'], ['19001', 'Popayán'], ['15001', 'Tunja'],
  ['85001', 'Yopal'], ['44001', 'Riohacha'], ['27001', 'Quibdó'], ['18001', 'Florencia'],
  ['25754', 'Soacha'], ['25175', 'Chía'], ['25473', 'Mosquera'], ['25286', 'Funza'], ['25899', 'Zipaquirá'],
  ['05088', 'Bello'], ['05266', 'Envigado'], ['05360', 'Itagüí'], ['05631', 'Sabaneta'], ['05615', 'Rionegro'],
  ['08758', 'Soledad'], ['68276', 'Floridablanca'], ['68307', 'Girón'], ['76520', 'Palmira'], ['76892', 'Yumbo'],
]

const s = (v: unknown) => (v == null ? '' : String(v)).trim()
const plano = (v: unknown) =>
  s(v)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/\b(S\.?\s?A\.?\s?S|SAS|S\.?\s?A|LTDA|E\.?\s?U|S\.?\s?EN\s?C)\b\.?/g, ' ')
    .replace(/[^A-Z0-9]/g, '')
const digitos = (v: unknown) => s(v).replace(/\D/g, '')

const PESOS_DV = [3, 7, 13, 17, 19, 23, 29, 37, 41, 43, 47, 53, 59, 67, 71]

/** Dígito de verificación de la DIAN para un NIT (sin el dígito). */
export function digitoVerificacion(nit: string): number {
  const d = digitos(nit).split('').reverse()
  const suma = d.reduce((a, c, i) => a + Number(c) * PESOS_DV[i]!, 0)
  const r = suma % 11
  return r > 1 ? 11 - r : r
}

/**
 * Separa el dígito de verificación si viene pegado. "900123456-7", "900.123.456-7"
 * y "9001234567" (cuando el último dígito cuadra con el cálculo) dan
 * { numero: '900123456', dv: '7' }. Una cédula queda igual.
 */
export function separarDv(texto: string): { numero: string; dv: string } {
  const t = s(texto)
  const guion = t.match(/^([\d.\s]+)-\s*(\d)$/)
  if (guion) return { numero: digitos(guion[1]).replace(/^0+(?=\d)/, ''), dv: guion[2]! }
  const d = digitos(t).replace(/^0+(?=\d)/, '')
  if (/^[89]\d{9}$/.test(d) && digitoVerificacion(d.slice(0, 9)) === Number(d[9])) return { numero: d.slice(0, 9), dv: d[9]! }
  return { numero: d, dv: '' }
}

export interface TerceroBooks {
  contactId: string
  nombre: string
  empresa: string
  tipo: 'vendor' | 'customer' | string
  identificacion: string
  dv: string
  correo: string
  telefono: string
  direccion: string
  ciudad: string
}

export interface TerceroSiigo {
  id: string
  identificacion: string
  nombre: string
  correo: string
  telefono: string
  ciudad: string
  activo: boolean
}

/** Identificación de un contacto de Books: campos de impuesto o un campo propio que diga NIT o identificación. */
function identificacionBooks(c: any): string {
  for (const k of ['tax_reg_no', 'vat_reg_no', 'tax_id', 'gst_no', 'trn']) if (digitos(c?.[k]).length >= 5) return s(c[k])
  const cf: any[] = Array.isArray(c?.custom_fields) ? c.custom_fields : []
  const campo = cf.find((f) => /\bnit\b|identificaci/i.test(s(f?.label ?? f?.api_name)))
  return digitos(campo?.value).length >= 5 ? s(campo.value) : ''
}

/** Contacto de `GET /contacts` de Books. */
export function terceroDeBooks(c: any): TerceroBooks {
  const { numero, dv } = separarDv(identificacionBooks(c))
  const dir = c?.billing_address ?? {}
  return {
    contactId: s(c?.contact_id),
    nombre: s(c?.contact_name) || s(c?.company_name),
    empresa: s(c?.company_name),
    tipo: s(c?.contact_type),
    identificacion: numero,
    dv,
    correo: s(c?.email).toLowerCase(),
    telefono: digitos(c?.mobile) || digitos(c?.phone),
    direccion: [s(dir.address), s(dir.street2)].filter(Boolean).join(' '),
    ciudad: s(dir.city),
  }
}

/** Tercero de `GET /v1/customers` de Siigo. */
export function terceroDeSiigo(x: any): TerceroSiigo {
  const nombre = Array.isArray(x?.name) ? x.name.map(s).filter(Boolean).join(' ') : s(x?.name)
  const contacto = Array.isArray(x?.contacts) ? x.contacts.find((c: any) => s(c?.email)) : null
  const tel = Array.isArray(x?.phones) ? x.phones.find((p: any) => digitos(p?.number)) : null
  return {
    id: s(x?.id),
    identificacion: digitos(x?.identification).replace(/^0+(?=\d)/, ''),
    nombre: nombre || s(x?.commercial_name),
    correo: s(contacto?.email).toLowerCase(),
    telefono: digitos(tel?.number),
    ciudad: s(x?.address?.city?.city_name),
    activo: x?.active !== false,
  }
}

export interface DiferenciaTercero {
  identificacion: string
  nombre: string
  campos: { campo: 'nombre' | 'correo' | 'telefono'; books: string; siigo: string }[]
}

export interface CruceTerceros {
  faltan: TerceroBooks[]
  sinIdentificacion: TerceroBooks[]
  diferencias: DiferenciaTercero[]
  conteo: { books: number; siigo: number; enLosDos: number }
}

const CAMPO_TXT = { nombre: 'Nombre', correo: 'Correo', telefono: 'Teléfono' } as const
export const campoTxt = (c: keyof typeof CAMPO_TXT) => CAMPO_TXT[c]

/**
 * Cruza por identificación. El nombre se compara sin tildes, mayúsculas,
 * puntuación ni "SAS/LTDA"; el correo y el teléfono solo si los dos lo tienen
 * (que uno no lo tenga no es una diferencia que valga avisar).
 */
export function cruzarTerceros(books: readonly TerceroBooks[], siigo: readonly TerceroSiigo[]): CruceTerceros {
  const porId = new Map<string, TerceroSiigo>()
  for (const t of siigo) if (t.identificacion && !porId.has(t.identificacion)) porId.set(t.identificacion, t)
  const faltan: TerceroBooks[] = []
  const sinIdentificacion: TerceroBooks[] = []
  const diferencias: DiferenciaTercero[] = []
  const vistos = new Set<string>()
  let enLosDos = 0
  for (const b of books) {
    if (!b.identificacion) { sinIdentificacion.push(b); continue }
    if (vistos.has(b.identificacion)) continue
    vistos.add(b.identificacion)
    const x = porId.get(b.identificacion)
    if (!x) { faltan.push(b); continue }
    enLosDos++
    const campos: DiferenciaTercero['campos'] = []
    const nb = b.empresa || b.nombre
    if (plano(nb) && plano(x.nombre) && plano(nb) !== plano(x.nombre) && plano(b.nombre) !== plano(x.nombre)) campos.push({ campo: 'nombre', books: nb, siigo: x.nombre })
    if (b.correo && x.correo && b.correo !== x.correo) campos.push({ campo: 'correo', books: b.correo, siigo: x.correo })
    if (b.telefono && x.telefono && b.telefono.slice(-7) !== x.telefono.slice(-7)) campos.push({ campo: 'telefono', books: b.telefono, siigo: x.telefono })
    if (campos.length) diferencias.push({ identificacion: b.identificacion, nombre: nb, campos })
  }
  const orden = (a: TerceroBooks, b: TerceroBooks) => a.nombre.localeCompare(b.nombre, 'es')
  return { faltan: faltan.sort(orden), sinIdentificacion: sinIdentificacion.sort(orden), diferencias, conteo: { books: books.length, siigo: siigo.length, enLosDos } }
}

/** Lo que Finanzas revisa y aprueba antes de crear el tercero en Siigo. */
export interface DatosTercero {
  persona: Persona
  idType: string
  identificacion: string
  razonSocial: string
  nombres: string
  apellidos: string
  tipo: TipoTercero
  direccion: string
  ciudad: string
  correo: string
  telefono: string
  contacto: string
}

/** Propuesta inicial a partir del contacto de Books. Finanzas la ajusta antes de aprobar. */
export function propuestaDesdeBooks(b: TerceroBooks): DatosTercero {
  const empresa = b.dv !== '' || /^[89]\d{8}$/.test(b.identificacion)
  const partes = b.nombre.split(/\s+/).filter(Boolean)
  const mitad = Math.ceil(partes.length / 2)
  const ciudad = CIUDADES_DANE.find(([, n]) => plano(n) === plano(b.ciudad))?.[0] ?? ''
  return {
    persona: empresa ? 'company' : 'person',
    idType: empresa ? '31' : '13',
    identificacion: b.identificacion,
    razonSocial: empresa ? b.empresa || b.nombre : '',
    nombres: empresa ? '' : partes.slice(0, mitad).join(' '),
    apellidos: empresa ? '' : partes.slice(mitad).join(' '),
    tipo: b.tipo === 'customer' ? 'Customer' : 'Supplier',
    direccion: b.direccion,
    ciudad,
    correo: b.correo,
    telefono: b.telefono,
    contacto: '',
  }
}

/** Limpia lo que llega del formulario. */
export function limpiarDatos(d: any): DatosTercero {
  const persona: Persona = d?.persona === 'person' ? 'person' : 'company'
  return {
    persona,
    idType: s(d?.idType),
    identificacion: digitos(d?.identificacion).replace(/^0+(?=\d)/, ''),
    razonSocial: s(d?.razonSocial).replace(/\s+/g, ' '),
    nombres: s(d?.nombres).replace(/\s+/g, ' '),
    apellidos: s(d?.apellidos).replace(/\s+/g, ' '),
    tipo: (['Supplier', 'Customer', 'Other'].includes(d?.tipo) ? d.tipo : 'Supplier') as TipoTercero,
    direccion: s(d?.direccion).replace(/\s+/g, ' '),
    ciudad: digitos(d?.ciudad),
    correo: s(d?.correo).toLowerCase(),
    telefono: digitos(d?.telefono),
    contacto: s(d?.contacto).replace(/\s+/g, ' '),
  }
}

/** Qué falta o está mal. Vacío = se puede crear. */
export function problemasTercero(d: DatosTercero): string[] {
  const out: string[] = []
  if (!TIPOS_ID[d.idType]) out.push('Elija el tipo de documento.')
  if (d.persona === 'company' && d.idType !== '31') out.push('Una empresa se crea con NIT.')
  if (!/^\d{5,15}$/.test(d.identificacion)) out.push('El número de identificación debe tener entre 5 y 15 dígitos, sin dígito de verificación.')
  if (d.persona === 'company' && !d.razonSocial) out.push('Falta la razón social.')
  if (d.persona === 'person' && (!d.nombres || !d.apellidos)) out.push('Faltan nombres y apellidos.')
  if ([d.razonSocial, d.nombres, d.apellidos].some((x) => x.length > 100)) out.push('El nombre no puede pasar de 100 caracteres.')
  if (!d.direccion) out.push('Falta la dirección.')
  else if (d.direccion.length > 256) out.push('La dirección no puede pasar de 256 caracteres.')
  if (!/^\d{5}$/.test(d.ciudad)) out.push('Escriba el código DANE de la ciudad (5 dígitos, por ejemplo 11001 para Bogotá).')
  if (d.correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.correo)) out.push('El correo no es válido.')
  if (d.telefono && !/^\d{7,10}$/.test(d.telefono)) out.push('El teléfono debe tener entre 7 y 10 dígitos.')
  if (d.correo && !d.contacto && d.persona === 'company') out.push('Escriba el nombre de la persona de contacto para el correo.')
  return out
}

/** Cuerpo para POST /v1/customers. Siigo calcula el dígito de verificación. */
export function cuerpoSiigo(d: DatosTercero): Record<string, unknown> {
  const cuerpo: Record<string, unknown> = {
    type: d.tipo,
    person_type: d.persona === 'company' ? 'Company' : 'Person',
    id_type: d.idType,
    identification: d.identificacion,
    name: d.persona === 'company' ? [d.razonSocial] : [d.nombres, d.apellidos],
    branch_office: 0,
    active: true,
    address: { address: d.direccion, city: { country_code: 'Co', state_code: d.ciudad.slice(0, 2), city_code: d.ciudad } },
  }
  if (d.telefono) cuerpo.phones = [{ number: d.telefono }]
  if (d.correo) {
    const [nombre, ...resto] = (d.persona === 'company' ? d.contacto : `${d.nombres} ${d.apellidos}`).split(/\s+/)
    cuerpo.contacts = [{ first_name: (nombre || 'Contacto').slice(0, 50), last_name: resto.join(' ').slice(0, 50), email: d.correo }]
  }
  return cuerpo
}

/** Lo que se muestra en la tarjeta de "después", en palabras. */
export function resumenDatos(d: DatosTercero): [string, string][] {
  const ciudad = CIUDADES_DANE.find(([c]) => c === d.ciudad)?.[1]
  return [
    ['Tipo de tercero', TIPO_TERCERO_TXT[d.tipo]],
    ['Persona', d.persona === 'company' ? 'Jurídica (empresa)' : 'Natural'],
    ['Documento', `${TIPOS_ID[d.idType] ?? '?'} ${d.identificacion}${d.idType === '31' ? `-${digitoVerificacion(d.identificacion)}` : ''}`],
    ['Nombre', d.persona === 'company' ? d.razonSocial : `${d.nombres} ${d.apellidos}`.trim()],
    ['Dirección', d.direccion],
    ['Ciudad', ciudad ? `${ciudad} (${d.ciudad})` : `Código DANE ${d.ciudad}`],
    ['Correo', d.correo || 'Sin correo'],
    ['Teléfono', d.telefono || 'Sin teléfono'],
    ...(d.correo && d.persona === 'company' ? [['Contacto', d.contacto] as [string, string]] : []),
  ]
}
