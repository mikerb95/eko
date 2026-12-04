import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deflateRawSync } from 'node:zlib'
import { aFecha, aPesos, leerCsv, leerTabla, leerZip, leerXlsx } from './tabla.ts'
import { claveFactura, facturasDeArchivo, leerFacturaXml, revisarRecibida } from './facturaXml.ts'
import { cruzar, docKey, leerListadoDian, puedeCambiar, tipoDian, type DocSiigo } from './dian.ts'
import { clasificar, clavesMovimientos, leerExtracto, limpiarRegla, REGLAS_INICIALES, totales, type Regla } from './gastosBancarios.ts'
import { acumulado, dias360, limpiarParametros, PARAMETROS_INICIALES, provisionMes, proximosPagos, resumenCaja, type EmpleadoNomina } from './provisiones.ts'
import { contenidoAviso, destinoAviso } from './avisoPago.ts'

// ------------------------------------------------------------------ ZIP y Excel de prueba

function zip(archivos: Record<string, string | Uint8Array>): Uint8Array {
  const enc = new TextEncoder()
  const locales: Uint8Array[] = []
  const centrales: Uint8Array[] = []
  let off = 0
  for (const [nombre, cont] of Object.entries(archivos)) {
    const datos = typeof cont === 'string' ? enc.encode(cont) : cont
    const comp = new Uint8Array(deflateRawSync(datos))
    const n = enc.encode(nombre)
    const l = new Uint8Array(30 + n.length)
    const dv = new DataView(l.buffer)
    dv.setUint32(0, 0x04034b50, true)
    dv.setUint16(8, 8, true)
    dv.setUint32(18, comp.length, true)
    dv.setUint32(22, datos.length, true)
    dv.setUint16(26, n.length, true)
    l.set(n, 30)
    const c = new Uint8Array(46 + n.length)
    const dc = new DataView(c.buffer)
    dc.setUint32(0, 0x02014b50, true)
    dc.setUint16(10, 8, true)
    dc.setUint32(20, comp.length, true)
    dc.setUint32(24, datos.length, true)
    dc.setUint16(28, n.length, true)
    dc.setUint32(42, off, true)
    c.set(n, 46)
    locales.push(l, comp)
    centrales.push(c)
    off += l.length + comp.length
  }
  const tamC = centrales.reduce((a, c) => a + c.length, 0)
  const fin = new Uint8Array(22)
  const df = new DataView(fin.buffer)
  df.setUint32(0, 0x06054b50, true)
  df.setUint16(8, centrales.length, true)
  df.setUint16(10, centrales.length, true)
  df.setUint32(12, tamC, true)
  df.setUint32(16, off, true)
  const partes = [...locales, ...centrales, fin]
  const out = new Uint8Array(partes.reduce((a, p) => a + p.length, 0))
  let i = 0
  for (const p of partes) {
    out.set(p, i)
    i += p.length
  }
  return out
}

function xlsx(filas: (string | number)[][]): Uint8Array {
  const compartidas: string[] = []
  const celdas = filas
    .map((f, r) => `<row r="${r + 1}">${f.map((v, c) => {
      const ref = String.fromCharCode(65 + c) + (r + 1)
      if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`
      compartidas.push(v)
      return `<c r="${ref}" t="s"><v>${compartidas.length - 1}</v></c>`
    }).join('')}</row>`)
    .join('')
  return zip({
    'xl/workbook.xml': '<workbook xmlns:r="x"><sheets><sheet name="Hoja1" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    'xl/sharedStrings.xml': `<sst>${compartidas.map((s) => `<si><t>${s.replace(/&/g, '&amp;')}</t></si>`).join('')}</sst>`,
    'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${celdas}</sheetData></worksheet>`,
  })
}

test('zip y xlsx: se leen sin dependencias', () => {
  const z = leerZip(zip({ 'a.txt': 'hola', 'b/c.xml': '<x/>' }))
  assert.equal(new TextDecoder().decode(z.get('a.txt')!), 'hola')
  assert.equal(z.size, 2)
  const filas = leerXlsx(xlsx([['Fecha', 'Valor'], ['2026-11-03', 1500.5], ['Tildes & más', 46000]]))
  assert.deepEqual(filas[0], ['Fecha', 'Valor'])
  assert.equal(filas[1]![1], '1500.5')
  assert.equal(filas[2]![0], 'Tildes & más')
})

test('csv con punto y coma y comillas', () => {
  assert.deepEqual(leerCsv('FECHA;DESCRIPCION;VALOR\n01/11/2026;"COBRO; IVA";-3.000\n'), [['FECHA', 'DESCRIPCION', 'VALOR'], ['01/11/2026', 'COBRO; IVA', '-3.000']])
  assert.throws(() => leerTabla('viejo.xls', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0])), /antiguo/)
})

test('pesos y fechas en los formatos de bancos y DIAN', () => {
  assert.equal(aPesos('1.234.567,89'), 1234567.89)
  assert.equal(aPesos('1,234,567.89'), 1234567.89)
  assert.equal(aPesos('-$ 4.000'), -4000)
  assert.equal(aPesos('(12.000)'), -12000)
  assert.equal(aPesos('1234.5'), 1234.5)
  assert.equal(aPesos('12,5'), 12.5)
  assert.equal(aPesos('1,234'), 1234)
  assert.equal(aPesos(''), null)
  assert.equal(aFecha('03/11/2026'), '2026-11-03')
  assert.equal(aFecha('2026-11-03 10:22:00'), '2026-11-03')
  assert.equal(aFecha('46329'), '2026-11-03')
  assert.equal(aFecha('20261103'), '2026-11-03')
  assert.equal(aFecha('125000'), '')
})

// ------------------------------------------------------------------ factura XML

const invoice = (o: { id?: string; cufe?: string; receptor?: string; vence?: string; total?: string } = {}) => `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cbc="cbc" xmlns:cac="cac" xmlns:ext="ext" xmlns:sts="sts">
  <ext:UBLExtensions><ext:UBLExtension><ext:ExtensionContent><sts:DianExtensions><sts:InvoiceControl><sts:AuthorizedInvoices><sts:Prefix>FE</sts:Prefix></sts:AuthorizedInvoices></sts:InvoiceControl></sts:DianExtensions></ext:ExtensionContent></ext:UBLExtension></ext:UBLExtensions>
  <cbc:ID>${o.id ?? 'FE1180'}</cbc:ID>
  <cbc:UUID schemeName="CUFE-SHA384">${o.cufe ?? 'ABC123'}</cbc:UUID>
  <cbc:IssueDate>2026-11-20</cbc:IssueDate>
  <cbc:DueDate>${o.vence ?? '2026-12-20'}</cbc:DueDate>
  <cbc:InvoiceTypeCode>01</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>COP</cbc:DocumentCurrencyCode>
  <cac:AccountingSupplierParty><cac:Party><cac:PartyTaxScheme><cbc:RegistrationName>Laboratorio Andes S.A.S.</cbc:RegistrationName><cbc:CompanyID schemeID="7" schemeName="31">900123456</cbc:CompanyID></cac:PartyTaxScheme></cac:Party></cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty><cac:Party><cac:PartyTaxScheme><cbc:RegistrationName>Ekosolv S.A.S.</cbc:RegistrationName><cbc:CompanyID schemeID="1">${o.receptor ?? '900659506'}</cbc:CompanyID></cac:PartyTaxScheme></cac:Party></cac:AccountingCustomerParty>
  <cac:TaxTotal><cbc:TaxAmount currencyID="COP">190000.00</cbc:TaxAmount><cac:TaxSubtotal><cbc:TaxAmount currencyID="COP">190000.00</cbc:TaxAmount><cac:TaxCategory><cac:TaxScheme><cbc:ID>01</cbc:ID><cbc:Name>IVA</cbc:Name></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal></cac:TaxTotal>
  <cac:WithholdingTaxTotal><cbc:TaxAmount>40000</cbc:TaxAmount><cac:TaxSubtotal><cbc:TaxAmount>40000</cbc:TaxAmount><cac:TaxCategory><cac:TaxScheme><cbc:ID>06</cbc:ID></cac:TaxScheme></cac:TaxCategory></cac:TaxSubtotal></cac:WithholdingTaxTotal>
  <cac:LegalMonetaryTotal><cbc:LineExtensionAmount>1000000.00</cbc:LineExtensionAmount><cbc:TaxExclusiveAmount>1000000.00</cbc:TaxExclusiveAmount><cbc:PayableAmount>${o.total ?? '1190000.00'}</cbc:PayableAmount></cac:LegalMonetaryTotal>
  <cac:InvoiceLine><cac:TaxTotal><cbc:TaxAmount>999</cbc:TaxAmount></cac:TaxTotal></cac:InvoiceLine>
</Invoice>`

const contenedor = (doc: string, codigo = '02') => `<?xml version="1.0"?>
<AttachedDocument xmlns="urn:oasis:names:specification:ubl:schema:xsd:AttachedDocument-2" xmlns:cac="cac" xmlns:cbc="cbc">
  <cac:Attachment><cac:ExternalReference><cbc:MimeCode>text/xml</cbc:MimeCode><cbc:Description><![CDATA[${doc}]]></cbc:Description></cac:ExternalReference></cac:Attachment>
  <cac:ParentDocumentLineReference><cac:DocumentReference><cac:Attachment><cac:ExternalReference><cbc:Description><![CDATA[<ApplicationResponse xmlns:cac="cac" xmlns:cbc="cbc"><cac:DocumentResponse><cac:Response><cbc:ResponseCode>${codigo}</cbc:ResponseCode></cac:Response></cac:DocumentResponse></ApplicationResponse>]]></cbc:Description></cac:ExternalReference></cac:Attachment></cac:DocumentReference></cac:ParentDocumentLineReference>
</AttachedDocument>`

test('factura electrónica: datos del XML, solo impuestos del encabezado', () => {
  const f = leerFacturaXml(invoice())
  assert.equal(f.tipo, 'factura')
  assert.equal(f.numero, 'FE1180')
  assert.equal(f.prefijo, 'FE')
  assert.equal(f.cufe, 'abc123')
  assert.deepEqual(f.emisor, { nit: '900123456', dv: '7', nombre: 'Laboratorio Andes S.A.S.' })
  assert.equal(f.receptor.nit, '900659506')
  assert.equal(f.total, 1190000)
  assert.deepEqual(f.impuestos, [{ codigo: '01', nombre: 'IVA', valor: 190000 }])
  assert.deepEqual(f.retenciones, [{ codigo: '06', nombre: 'ReteRenta', valor: 40000 }])
  assert.equal(f.validadaDian, null)
})

test('contenedor de la DIAN: saca la factura y la validación', () => {
  assert.equal(leerFacturaXml(contenedor(invoice())).validadaDian, true)
  assert.equal(leerFacturaXml(contenedor(invoice(), '04')).validadaDian, false)
  assert.throws(() => leerFacturaXml('<Otra/>'), /no es una factura/)
  assert.throws(() => leerFacturaXml('no es xml'), /no es una factura|no es un XML/)
  const nota = leerFacturaXml(invoice().replace(/<Invoice /, '<CreditNote ').replace('</Invoice>', '<cac:BillingReference><cac:InvoiceDocumentReference><cbc:ID>FE1100</cbc:ID></cac:InvoiceDocumentReference></cac:BillingReference></CreditNote>'))
  assert.equal(nota.tipo, 'nota_credito')
  assert.equal(nota.referencia, 'FE1100')
})

test('ZIP de la factura: XML y PDF juntos', () => {
  const r = facturasDeArchivo({ nombre: 'fe.zip', datos: zip({ 'ad0900123456.xml': contenedor(invoice()), 'ad0900123456.pdf': '%PDF-1.4' }) })
  assert.equal(r.leidas.length, 1)
  assert.equal(r.leidas[0]!.pdf?.nombre, 'ad0900123456.pdf')
  const sinXml = facturasDeArchivo({ nombre: 'fe.zip', datos: zip({ 'x.pdf': '%PDF' }) })
  assert.equal(sinXml.leidas.length, 0)
  assert.match(sinXml.errores[0]!, /No se encontró el XML/)
})

test('revisión de una recibida: otro receptor, repetida, ya cargada, vencida', () => {
  const f = leerFacturaXml(invoice({ receptor: '800111222', vence: '2026-11-01' }))
  const otras = [{ id: 7, clave: 'otro-cufe', emisor_nit: '900123456', numero: 'fe1180' }]
  const r = revisarRecibida(f, { nitEmpresa: '900659506', hoy: '2026-12-03', otras })
  assert.deepEqual(r.alertas.map((a) => a.id).sort(), ['receptor', 'repetida', 'vencida'])
  assert.equal(r.repetidaDe, 7)
  const ya = revisarRecibida(f, { nitEmpresa: '900659506', hoy: '2026-12-03', otras: [{ id: 9, clave: claveFactura(f), emisor_nit: '900123456', numero: 'FE1180' }] })
  assert.equal(ya.yaCargada, 9)
  assert.equal(ya.repetidaDe, null)
})

// ------------------------------------------------------------------ DIAN

const EKO = '900659506'
const listado = [
  ['Listado de documentos'],
  [],
  ['Tipo de documento', 'CUFE/CUDE', 'Folio', 'Prefijo', 'Fecha Emisión', 'NIT Emisor', 'Nombre Emisor', 'NIT Receptor', 'Nombre Receptor', 'IVA', 'Rete Renta', 'Total', 'Estado', 'Grupo'],
  ['Factura electrónica', 'CUFE-V1', '101', 'FEV', '03-11-2026', EKO, 'Ekosolv', '800100100', 'Cliente Uno', '190.000', '0', '1.190.000', 'Aprobado', 'Emitido'],
  ['Factura electrónica', '', '55', 'LA', '10-11-2026', '900123456', 'Lab Andes', EKO, 'Ekosolv', '0', '40.000', '1.000.000', 'Aprobado', 'Recibido'],
  ['Factura electrónica', '', '56', 'LA', '28-11-2026', '900123456', 'Lab Andes', EKO, 'Ekosolv', '0', '0', '500.000', 'Aprobado', 'Recibido'],
  ['Nota crédito electrónica', 'CUDE-1', '9', 'NC', '15-11-2026', '700700700', 'Otro', EKO, 'Ekosolv', '0', '0', '50.000', 'Aprobado', 'Recibido'],
  ['Factura electrónica', 'CUFE-R', '102', 'FEV', '04-11-2026', EKO, 'Ekosolv', '800100100', 'Cliente Uno', '0', '0', '10.000', 'Rechazado', 'Emitido'],
  ['Factura electrónica', 'X', '1', '', '04-11-2026', '111', 'Ajeno', '222', 'Ajeno', '0', '0', '10.000', 'Aprobado', ''],
]

test('listado de la DIAN: columnas con variantes, grupos, rechazadas y ajenas', () => {
  const l = leerListadoDian(listado, EKO)
  assert.equal(l.docs.length, 4)
  assert.equal(l.rechazadas, 1)
  assert.equal(l.omitidas, 1)
  assert.equal(l.desde, '2026-11-03')
  assert.equal(l.hasta, '2026-11-28')
  assert.equal(l.docs[1]!.retenciones, 40000)
  assert.deepEqual(leerListadoDian([['Hola', 'Mundo'], ['a', 'b']], EKO).faltantes.length > 0, true)
  assert.equal(tipoDian('Nota Crédito electrónica'), 'nota_credito')
  assert.equal(tipoDian('Nómina Individual'), 'nomina')
  assert.equal(docKey('FE-00123'), 'FE123')
})

test('cruce DIAN contra Siigo: cuadra, falta, valor, mes, retenciones y lo que sobra en Siigo', () => {
  const l = leerListadoDian(listado, EKO)
  const ventas: DocSiigo[] = [
    { origen: 'venta', id: 'v1', nombre: 'FV-1-20', documento: 'FEV101', cufe: 'cufe-v1', nit: '800100100', fecha: '2026-11-03', total: 1190000 },
    { origen: 'venta', id: 'v2', nombre: 'FV-1-21', documento: 'FEV103', cufe: 'otro', nit: '800100100', fecha: '2026-11-20', total: 300000 },
  ]
  // La compra 55 está neta de retención (1.000.000 − 40.000) y en diciembre: cuadra el valor, no el mes.
  const compras: DocSiigo[] = [
    { origen: 'compra', id: 'c1', nombre: 'FC-1-80', documento: 'LA-55', cufe: '', nit: '900123456', fecha: '2026-12-01', total: 960000 },
    { origen: 'compra', id: 'c2', nombre: 'FC-1-81', documento: 'CC-9', cufe: '', nit: '555', fecha: '2026-11-15', total: 80000 },
  ]
  const r = cruzar(l.docs, { ventas, notas: [], compras }, l.desde, l.hasta)
  const tipos = r.diferencias.map((d) => `${d.tipo}:${d.documento}`).sort()
  assert.deepEqual(tipos, ['compra_sin_dian:CC-9', 'falta_en_dian:FEV103', 'falta_en_siigo:LA56', 'periodo_distinto:LA55'])
  assert.equal(r.cruzados, 2)
  assert.equal(r.sinCruce['Nota crédito electrónica'], 1)
  // La clave no cambia al repetir el cruce.
  assert.deepEqual(cruzar(l.docs, { ventas, notas: [], compras }, l.desde, l.hasta).diferencias.map((d) => d.clave), r.diferencias.map((d) => d.clave))
  const conValor = cruzar(l.docs, { ventas: [{ ...ventas[0]!, total: 1100000 }], notas: [], compras }, l.desde, l.hasta)
  assert.ok(conValor.diferencias.some((d) => d.tipo === 'valor_distinto' && d.valorSiigo === 1100000))
})

test('bitácora: cerrar exige escribir por qué', () => {
  assert.equal(puedeCambiar('abierta', 'resuelta', '').ok, false)
  assert.equal(puedeCambiar('abierta', 'resuelta', 'Se registró en Siigo FC-1-90').ok, true)
  assert.equal(puedeCambiar('abierta', 'descartada', 'no').ok, false)
  assert.equal(puedeCambiar('resuelta', 'abierta', '').ok, true)
  assert.equal(puedeCambiar('abierta', 'abierta', 'x').ok, false)
})

// ------------------------------------------------------------------ gastos bancarios

const reglas: Regla[] = REGLAS_INICIALES.map((r, i) => ({ ...r, id: i + 1 }))

test('reglas de gastos: orden, solo salidas, por banco e inactivas', () => {
  const c = (descripcion: string, valor = -1000, banco = 'bancolombia', rs = reglas) => clasificar({ descripcion, valor, banco }, rs)?.tipo ?? ''
  assert.equal(c('GRAVAMEN MOVIMIENTOS FINANCIEROS'), 'gmf')
  assert.equal(c('IMPTO GOBIERNO 4X1000'), 'gmf')
  assert.equal(c('IVA COMISION TRANSFERENCIA'), 'iva_comision')
  assert.equal(c('COMISIÓN TRANSFERENCIA OTROS BANCOS'), 'transaccion')
  assert.equal(c('COMISIONES SUCURSAL'), 'comision')
  assert.equal(c('CUOTA DE MANEJO TARJETA'), 'cuota_manejo')
  assert.equal(c('PAGO A PROVEEDOR LAB ANDES'), '')
  assert.equal(c('COMISION', 5000), '', 'una entrada nunca es gasto')
  const soloBogota = [{ ...reglas[4]!, banco: 'bogota' as const }]
  assert.equal(c('COMISION', -1, 'bancolombia', soloBogota), '')
  assert.equal(c('COMISION', -1, 'bogota', soloBogota), 'comision')
  assert.equal(c('COMISION', -1, 'bogota', [{ ...reglas[4]!, activa: false }]), '')
  assert.throws(() => limpiarRegla({ nombre: 'x', palabras: '', tipo: 'gmf' }), /al menos una/)
  assert.deepEqual(limpiarRegla({ nombre: 'Token', palabras: 'Cobro Token, cobró  clave', tipo: 'comision' }).palabras, ['cobro token', 'cobro clave'])
})

test('extracto: débito y crédito, encabezado con títulos arriba, columnas faltantes y claves', () => {
  const filas = [['BANCO X'], ['Cuenta 1234'], ['Fecha', 'Descripción', 'Referencia', 'Débito', 'Crédito'], ['01/11/2026', 'GMF 4X1000', '', '4.000', ''], ['01/11/2026', 'GMF 4X1000', '', '4.000', ''], ['02/11/2026', 'ABONO CLIENTE', 'R1', '', '1.000.000'], ['', '', '', '', '']]
  const l = leerExtracto(filas)
  assert.deepEqual(l.faltan, [])
  assert.equal(l.movimientos.length, 3)
  assert.equal(l.movimientos[0]!.valor, -4000)
  assert.equal(l.movimientos[2]!.valor, 1000000)
  const claves = clavesMovimientos('bancolombia', '1234', l.movimientos)
  assert.notEqual(claves[0], claves[1], 'dos 4x1000 iguales el mismo día son dos movimientos')
  assert.deepEqual(leerExtracto([['a', 'b'], ['1', '2']]).faltan.length, 3)
  const manual = leerExtracto([['x', 'y', 'z'], ['2026-11-05', 'COMISION', '-2500']], { fila: 0, col: { fecha: 0, descripcion: 1, valor: 2 } })
  assert.equal(manual.movimientos[0]!.valor, -2500)
})

test('totales de gastos por mes y año', () => {
  const t = totales([
    { fecha: '2026-11-02', banco: 'bancolombia', valor: -4000, tipo_gasto: 'gmf' },
    { fecha: '2026-10-02', banco: 'bogota', valor: -1000, tipo_gasto: 'gmf' },
    { fecha: '2026-11-03', banco: 'bogota', valor: -500, tipo_gasto: 'comision' },
    { fecha: '2026-12-01', banco: 'bogota', valor: -900, tipo_gasto: 'comision' },
    { fecha: '2025-12-01', banco: 'bogota', valor: -900, tipo_gasto: 'comision' },
  ], '2026-11')
  assert.deepEqual(t.mes, { gmf: 4000, comision: 500 })
  assert.deepEqual(t.anio, { gmf: 5000, comision: 500 })
  assert.equal(t.totalMes, 4500)
})

// ------------------------------------------------------------------ provisiones

const P = { ...PARAMETROS_INICIALES }
const emp = (o: Partial<EmpleadoNomina> = {}): EmpleadoNomina => ({ id: 1, nombre: 'Ana', salario: 2_000_000, tipoContrato: 'indefinido', ingreso: '2025-03-01', retiro: '', diasVacaciones: 10, ...o })

test('días 360', () => {
  assert.equal(dias360('2026-01-01', '2026-12-31'), 360)
  assert.equal(dias360('2026-02-01', '2026-02-28'), 30)
  assert.equal(dias360('2026-07-01', '2026-07-31'), 30)
  assert.equal(dias360('2026-07-16', '2026-07-31'), 15)
  assert.equal(dias360('2026-08-01', '2026-07-31'), 0)
})

test('provisión del mes: con auxilio, proporcional y exoneración', () => {
  const m = provisionMes(emp(), P, '2026-11')
  // Base de prestaciones = 2.000.000 + 249.095 de auxilio (gana menos de 2 mínimos).
  assert.equal(m.auxilio, 249095)
  assert.equal(m.cesantias, Math.round(2249095 / 12))
  assert.equal(m.intereses, Math.round((2249095 / 12) * 0.12))
  assert.equal(m.prima, Math.round(2249095 / 12))
  assert.equal(m.vacaciones, Math.round(2000000 / 24))
  assert.equal(m.salud, 0, 'exonerada: gana menos de 10 mínimos')
  assert.equal(m.pension, 240000)
  assert.equal(m.caja, 80000)
  const alto = provisionMes(emp({ salario: 20_000_000 }), P, '2026-11')
  assert.equal(alto.auxilio, 0)
  assert.equal(alto.salud, 1700000)
  assert.equal(alto.sena, 400000)
  const media = provisionMes(emp({ ingreso: '2026-11-16' }), P, '2026-11')
  assert.equal(media.dias, 15)
  assert.equal(media.salario, 1000000)
  assert.equal(provisionMes(emp({ tipoContrato: 'prestacion' }), P, '2026-11').aplica, false)
  assert.equal(provisionMes(emp({ salario: null }), P, '2026-11').aplica, false)
  assert.equal(provisionMes(emp({ retiro: '2026-10-15' }), P, '2026-11').aplica, false)
})

test('acumulado: año, semestre, año anterior en enero y vacaciones', () => {
  const a = acumulado(emp(), P, '2026-11-30')
  const base = 2249095
  assert.equal(a.cesantias, Math.round((base * 330) / 360))
  assert.equal(a.prima, Math.round((base * 150) / 360))
  assert.equal(a.vacaciones, Math.round((10 * 2000000) / 30))
  assert.equal(a.cesantiasAnterior, 0)
  const enero = acumulado(emp(), P, '2026-01-20')
  assert.ok(enero.cesantiasAnterior > 0 && enero.interesesAnterior > 0)
  const febrero = acumulado(emp(), P, '2026-02-10')
  assert.ok(febrero.cesantiasAnterior > 0 && febrero.interesesAnterior === 0)
  assert.equal(acumulado(emp(), P, '2026-12-21').prima, 0, 'la prima de diciembre ya se pagó')
  assert.equal(acumulado(emp({ diasVacaciones: null }), P, '2026-11-30').vacacionesEstimadas, true)
})

test('próximos pagos y caja', () => {
  const acums = [acumulado(emp(), P, '2026-12-03')]
  const prox = proximosPagos(acums, '2026-12-03')
  assert.deepEqual(prox.map((x) => x.concepto), ['Prima de servicios (segundo semestre)', 'Intereses de cesantías', 'Consignación de cesantías'])
  const c = resumenCaja({ saldo: 5_000_000, fechaSaldo: '2026-12-01', provisiones: 4_000_000, compromisos: [{ concepto: 'Pago', valor: 2_000_000 }, { concepto: 'cero', valor: 0 }], hoy: '2026-12-03' })
  assert.equal(c.necesario, 6_000_000)
  assert.equal(c.diferencia, -1_000_000)
  assert.equal(c.alcanza, false)
  assert.equal(c.compromisos.length, 1)
  assert.equal(c.saldoViejo, false)
  assert.equal(resumenCaja({ saldo: null, fechaSaldo: '', provisiones: 1, compromisos: [], hoy: '2026-12-03' }).alcanza, null)
  assert.throws(() => limpiarParametros({ smmlv: '100' }, P), /mínimo/)
  assert.equal(limpiarParametros({ arl: '1,044', confirmado: 'true' }, P).arl, 1.044)
})

// ------------------------------------------------------------------ aviso de pago

test('aviso de pago: correo de la ficha y contenido sin datos completos de la cuenta', () => {
  assert.equal(destinoAviso('').ok, false)
  assert.equal(destinoAviso('mal@').ok, false)
  assert.deepEqual(destinoAviso(' Pagos@Lab.co '), { ok: true, correo: 'pagos@lab.co' })
  const c = contenidoAviso({ empresa: 'Ekosolv', proveedor: 'Lab Andes', nit: '900123456', valor: 1450000, factura: 'FE-2210', concepto: '', fecha: '2026-12-03', banco: 'Bancolombia', tipoCuenta: 'ahorros', numeroCuenta: '12345678901', conComprobante: true })
  assert.equal(c.asunto, 'Pago de Ekosolv: $1.450.000, factura FE-2210')
  const cuenta = c.filas.find(([k]) => k === 'Cuenta de destino')![1]
  assert.ok(!cuenta.includes('12345678901') && cuenta.endsWith('8901'))
  assert.ok(c.filas.some(([k, v]) => k === 'Fecha del pago' && v === '3 de diciembre de 2026'))
  assert.match(c.intro, /Adjuntamos el comprobante/)
})
