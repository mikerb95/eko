import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nombresCarpeta, ordenCompraDeBooks, ordenVentaDeBooks, resumenCierre, validarEnlace, type ItemSoporte } from './soportesWorkDrive.ts'

test('acepta enlaces de WorkDrive y rechaza los demás', () => {
  assert.equal(validarEnlace('https://workdrive.zoho.com/file/abc123').ok, true)
  assert.equal(validarEnlace(' https://workdrive.zohoexternal.com/external/xyz ').ok, true)
  assert.equal(validarEnlace('https://workdrive.zoho.eu/folder/1').ok, true)
  const casos: [string, RegExp][] = [
    ['', /Pegue/],
    ['carpeta de noviembre', /no es un enlace/],
    ['http://workdrive.zoho.com/file/1', /https/],
    ['https://drive.google.com/file/1', /no es de Zoho/],
    ['https://zoho.com.atacante.co/file/1', /no es de Zoho/],
  ]
  for (const [t, re] of casos) {
    const v = validarEnlace(t)
    assert.equal(v.ok, false, t)
    if (v.ok === false) assert.match(v.motivo, re)
  }
})

test('órdenes de Books: anuladas, canceladas y borradores no necesitan soporte', () => {
  assert.equal(ordenCompraDeBooks({ status: 'draft' }), null)
  assert.equal(ordenVentaDeBooks({ status: 'void' }), null)
  assert.equal(ordenCompraDeBooks({ status: 'cancelled' }), null)
  const oc = ordenCompraDeBooks({ purchaseorder_id: 9, purchaseorder_number: 'OC-9', vendor_name: ' Andinos ', date: '2026-11-04', total: '1500', status: 'billed' })
  assert.deepEqual(oc, { origen: 'orden_compra', ref: '9', numero: 'OC-9', tercero: 'Andinos', fecha: '2026-11-04', total: 1500, banco: '' })
  assert.equal(ordenVentaDeBooks({ salesorder_id: 3, salesorder_number: 'OV-3', status: 'open' })?.origen, 'orden_venta')
})

test('nombres de carpeta seguros para WorkDrive', () => {
  assert.deepEqual(nombresCarpeta('2026-11', ' Banco de  Bogotá '), { mes: '2026-11', banco: 'Banco de Bogotá' })
  assert.equal(nombresCarpeta('2026-11', 'A/B:C').banco, 'A B C')
  assert.equal(nombresCarpeta('2026-11', '').banco, 'Sin banco')
  assert.throws(() => nombresCarpeta('nov', 'X'))
})

test('el resumen de cierre cuenta solo el mes y lo que falta soportar', () => {
  const it = (o: Partial<ItemSoporte>): ItemSoporte => ({ origen: 'orden_compra', ref: 'x', numero: '', tercero: '', fecha: '2026-11-10', total: 100, banco: '', enlace: '', ...o })
  const r = resumenCierre([it({}), it({ enlace: 'https://workdrive.zoho.com/file/1' }), it({ origen: 'pago_proveedor', total: 50 }), it({ fecha: '2026-10-30' })], '2026-11')
  assert.deepEqual([r.total, r.conSoporte, r.sinSoporte, r.valorSin], [3, 1, 2, 150])
  assert.deepEqual(r.porOrigen.orden_compra, { total: 2, sin: 1 })
  assert.deepEqual(r.porOrigen.pago_proveedor, { total: 1, sin: 1 })
})
