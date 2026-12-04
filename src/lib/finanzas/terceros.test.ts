import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cruzarTerceros, cuerpoSiigo, digitoVerificacion, limpiarDatos, problemasTercero, propuestaDesdeBooks, resumenDatos, separarDv, terceroDeBooks, terceroDeSiigo } from './terceros.ts'

test('dígito de verificación y NIT con el dígito pegado', () => {
  assert.equal(digitoVerificacion('890903938'), 8)
  assert.equal(digitoVerificacion('899999068'), 1)
  assert.equal(digitoVerificacion('800197268'), 4)
  assert.equal(digitoVerificacion('860002964'), 4)
  assert.deepEqual(separarDv('890.903.938-8'), { numero: '890903938', dv: '8' })
  assert.deepEqual(separarDv('8909039388'), { numero: '890903938', dv: '8' })
  assert.deepEqual(separarDv('8909039381'), { numero: '8909039381', dv: '' })
  assert.deepEqual(separarDv('1.020.304.050'), { numero: '1020304050', dv: '' })
})

const booksAndinos = terceroDeBooks({ contact_id: '1', contact_name: 'Transportes Andinos', company_name: 'Transportes Andinos S.A.S.', contact_type: 'vendor', tax_reg_no: '900373395-9', email: 'Pagos@Andinos.co', phone: '601 555 1234', billing_address: { address: 'Cra 7 # 10-20', city: 'Bogotá' } })
const booksPersona = terceroDeBooks({ contact_id: '2', contact_name: 'Ana María Gómez Ruiz', contact_type: 'vendor', custom_fields: [{ label: 'NIT o cédula', value: '52.111.222' }] })
const booksSinNit = terceroDeBooks({ contact_id: '3', contact_name: 'Sin Documento', contact_type: 'customer' })
const booksNuevo = terceroDeBooks({ contact_id: '4', contact_name: 'Gestores del Norte', company_name: 'Gestores del Norte SAS', contact_type: 'customer', gst_no: '901222333' })

test('lee contactos de Books y terceros de Siigo', () => {
  assert.equal(booksAndinos.identificacion, '900373395')
  assert.equal(booksAndinos.dv, '9')
  assert.equal(booksAndinos.correo, 'pagos@andinos.co')
  assert.equal(booksPersona.identificacion, '52111222')
  const sg = terceroDeSiigo({ id: 'u1', identification: '900373395', name: ['TRANSPORTES ANDINOS SAS'], contacts: [{ email: 'cartera@andinos.co' }], phones: [{ number: '3105551234' }] })
  assert.deepEqual([sg.nombre, sg.correo, sg.telefono], ['TRANSPORTES ANDINOS SAS', 'cartera@andinos.co', '3105551234'])
})

test('cruza: falta, sin documento y diferencias que valen avisar', () => {
  const siigo = [
    terceroDeSiigo({ id: 'u1', identification: '900373395', name: ['TRANSPORTES ANDINOS LTDA'], contacts: [{ email: 'cartera@andinos.co' }] }),
    terceroDeSiigo({ id: 'u2', identification: '52111222', name: ['Ana María', 'Gómez Ruiz'] }),
  ]
  const r = cruzarTerceros([booksAndinos, booksPersona, booksSinNit, booksNuevo, booksAndinos], siigo)
  assert.deepEqual(r.faltan.map((t) => t.contactId), ['4'])
  assert.deepEqual(r.sinIdentificacion.map((t) => t.contactId), ['3'])
  assert.equal(r.diferencias.length, 1, 'el nombre con SAS o LTDA no cuenta; el correo distinto sí')
  assert.deepEqual(r.diferencias[0]!.campos.map((c) => c.campo), ['correo'])
  assert.deepEqual(r.conteo, { books: 5, siigo: 2, enLosDos: 2 })
})

test('propuesta, validación y cuerpo para Siigo', () => {
  const p = propuestaDesdeBooks(booksAndinos)
  assert.equal(p.persona, 'company')
  assert.equal(p.idType, '31')
  assert.equal(p.ciudad, '11001')
  assert.equal(p.razonSocial, 'Transportes Andinos S.A.S.')
  assert.deepEqual(problemasTercero(p), ['Escriba el nombre de la persona de contacto para el correo.'])
  const ok = limpiarDatos({ ...p, contacto: 'Laura Pérez' })
  assert.deepEqual(problemasTercero(ok), [])
  const c = cuerpoSiigo(ok) as any
  assert.equal(c.person_type, 'Company')
  assert.equal(c.id_type, '31')
  assert.deepEqual(c.name, ['Transportes Andinos S.A.S.'])
  assert.deepEqual(c.address.city, { country_code: 'Co', state_code: '11', city_code: '11001' })
  assert.deepEqual(c.contacts, [{ first_name: 'Laura', last_name: 'Pérez', email: 'pagos@andinos.co' }])
  assert.equal(c.check_digit, undefined)
  assert.match(resumenDatos(ok).find(([k]) => k === 'Documento')![1], /900373395-9/)

  const pp = propuestaDesdeBooks(booksPersona)
  assert.deepEqual([pp.persona, pp.idType, pp.nombres, pp.apellidos], ['person', '13', 'Ana María', 'Gómez Ruiz'])
  const malo = limpiarDatos({ ...pp, persona: 'company', idType: '13', ciudad: '110', direccion: '' })
  const prob = problemasTercero(malo).join(' ')
  for (const x of [/empresa se crea con NIT/, /razón social/, /dirección/, /código DANE/]) assert.match(prob, x)
})
