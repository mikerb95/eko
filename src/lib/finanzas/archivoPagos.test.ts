import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bloqueos, codigoBanco, filaDe, filasExcel, nombrePAB, problemasEncabezado, secuencia, tipoDocumento, totalDe, type PagoParaArchivo } from './archivoPagos.ts'
import { crc32, xlsxDeFilas } from './xlsxSimple.ts'
import { leerTabla } from './tabla.ts'

const cuenta = { banco: 'Bancolombia S.A.', tipo: 'ahorros', numero: '00123456789', titular: 'Transportes Andinos S.A.S.', titular_doc: '900111222', estado: 'verificada' }
const pago = (o: Partial<PagoParaArchivo> = {}): PagoParaArchivo => ({ id: 7, proveedor: 'Andinos', factura: 'FE-55', valor: 1_500_000, cuenta, enLote: null, ...o })

test('reconoce el banco solo cuando no hay duda', () => {
  assert.equal(codigoBanco('BANCOLOMBIA'), 1007)
  assert.equal(codigoBanco('Banco de Bogotá'), 1001)
  assert.equal(codigoBanco('banco davivienda s.a.'), 1051)
  assert.equal(codigoBanco('Daviplata'), 1551)
  assert.equal(codigoBanco('Scotiabank Colpatria'), 1019)
  assert.equal(codigoBanco('Nu'), 1809)
  assert.equal(codigoBanco('Banco AV Villas'), 1052)
  assert.equal(codigoBanco('Itaú'), null)
  assert.equal(codigoBanco('Nequi Bancolombia'), null)
  assert.equal(codigoBanco('Banco Inventado'), null)
})

test('tipo de documento, nombre y secuencia', () => {
  assert.equal(tipoDocumento('900.111.222'), 3)
  assert.equal(tipoDocumento('1020304050'), 1)
  assert.equal(tipoDocumento('79123456'), 1)
  assert.equal(nombrePAB('Ñandú Logística & Cía. Ltda. con un nombre muy largo'), 'NANDU LOGISTICA CIA LTDA CON U')
  assert.deepEqual([0, 8, 9, 10].map(secuencia), ['A1', 'A9', 'B1', 'B2'])
})

test('bloquea lo que no se puede pagar por archivo', () => {
  assert.deepEqual(bloqueos(pago()), [])
  assert.match(bloqueos(pago({ enLote: 3 }))[0]!, /archivo #3/)
  assert.match(bloqueos(pago({ cuenta: { ...cuenta, estado: 'reemplazada' } })).join(' '), /verificada/)
  assert.match(bloqueos(pago({ cuenta: { ...cuenta, banco: 'Itaú' } })).join(' '), /No se reconoce/)
  assert.match(bloqueos(pago({ cuenta: null })).join(' '), /Sin cuenta/)
  assert.match(bloqueos(pago({ valor: 0 })).join(' '), /mayor que cero/)
})

test('la fila sale con los códigos de la plantilla', () => {
  const f = filaDe(pago(), '2026-12-05')
  assert.deepEqual(f, { pagoId: 7, tipoDocumento: 3, documento: '900111222', nombre: 'TRANSPORTES ANDINOS S A S', tipoTransaccion: 37, codigoBanco: 1007, cuenta: '00123456789', referencia: 'FACFE55', valor: 1500000, fecha: '20261205' })
  assert.equal(filaDe(pago({ cuenta: { ...cuenta, tipo: 'corriente' } }), '2026-12-05').tipoTransaccion, 27)
})

test('el encabezado exige la cuenta completa que termine en los últimos dígitos', () => {
  const base = { nit: '900123456', cuentaDebitar: '12345674321', ultimos: '4321', tipo: 'corriente', fecha: '2026-12-05', hoy: '2026-12-04' }
  assert.deepEqual(problemasEncabezado(base), [])
  assert.match(problemasEncabezado({ ...base, cuentaDebitar: '12345670000' }).join(' '), /no termina en 4321/)
  assert.match(problemasEncabezado({ ...base, cuentaDebitar: '12' }).join(' '), /número completo/)
  assert.match(problemasEncabezado({ ...base, fecha: '2026-12-01' }).join(' '), /anterior a hoy/)
  assert.match(problemasEncabezado({ ...base, nit: '' }).join(' '), /NIT/)
})

test('el Excel se puede volver a leer con las mismas celdas', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926)
  const filas = filasExcel({ nit: '900123456', secuencia: 'A1', cuentaDebitar: '00012344321', tipoCuentaDebitar: 'D', descripcion: 'Proveedores diciembre' }, [filaDe(pago(), '2026-12-05')])
  const leidas = leerTabla('pagos.xlsx', xlsxDeFilas(filas))
  assert.equal(leidas[1]![4], '00012344321')
  assert.equal(leidas[1]![6], 'PROVEEDORE')
  assert.equal(leidas[3]![5], '00123456789')
  assert.equal(Number(leidas[3]![10]), 1500000)
  assert.equal(totalDe([{ valor: 10.5 }, { valor: 0.25 }]), 10.75)
})
