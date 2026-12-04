// Archivo de pagos masivos para el banco (módulo 2), dentro de "Pagos a
// proveedores". Usa el estado y el envío de finanzas.js (window.FIN); el Excel
// sale de /api/admin/finanzas/archivo-banco por POST, porque lleva el número
// completo de la cuenta a debitar, que no se guarda. El servidor vuelve a
// validar todo (src/lib/finanzas/accionesArchivoBanco.ts).
import { $, esc, fmtCorto } from './comun.js'

const F = window.FIN
if (!F) throw new Error('Falta finanzas.js')
const API = '/api/admin/finanzas/archivo-banco'
const A = () => F.estado().archivoBanco
const pesos = F.pesos
const fechaHora = (iso) => new Date(iso).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota' })
const soloDigitos = (v) => String(v || '').replace(/\D/g, '')

/** Pide el Excel y lo descarga. Devuelve el número del archivo. */
async function bajar(datos) {
  const res = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(datos) })
  if (!res.ok) {
    const r = await res.json().catch(() => ({}))
    throw new Error(r.error || 'No se pudo armar el archivo')
  }
  const blob = await res.blob()
  const nombre = (res.headers.get('content-disposition') || '').match(/filename="([^"]+)"/)?.[1] || 'pagos.xlsx'
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
  return Number(res.headers.get('x-lote')) || 0
}

function pintarLista() {
  const a = A()
  $('#ab-nuevo').hidden = !a.puede.armar
  const conFormato = a.cuentas.some((c) => c.formato)
  const av = []
  if (!a.cuentas.length) av.push(['warn', 'No hay cuentas de origen: regístrelas en Ajustes.'])
  else if (!conFormato) av.push(['warn', 'Por ahora el archivo solo se arma para cuentas de Bancolombia. El formato de Banco de Bogotá no es público: pida la estructura a su ejecutivo.'])
  $('#ab-avisos').innerHTML = av.map(([t, x]) => `<div class="fin-aviso ${t}"><span>${esc(x)}</span></div>`).join('')
  if (!a.lotes.length) { $('#ab-list').innerHTML = '<div class="vacio"><b>Todavía no se ha armado ningún archivo</b>Cuando Gerencia apruebe pagos, ármelo con el botón de arriba.</div>'; return }
  const cuenta = (id) => a.cuentas.find((c) => c.id === id)
  $('#ab-list').innerHTML = `<ul class="fin-ab-lotes">${a.lotes.map((l) => {
    const c = cuenta(l.cuenta_origen_id)
    const acciones = a.puede.armar && l.estado === 'generado'
      ? `<div class="fin-ab-acc"><button type="button" class="link-btn" data-ab-bajar="${l.id}">Descargar otra vez</button><button type="button" class="link-btn" data-ab-anular="${l.id}">Anular</button></div>`
      : ''
    return `<li class="${l.estado}" data-lote="${l.id}"><div><b>Archivo #${l.id}</b> · ${esc(l.banco)}${c ? ` …${esc(c.ultimos)}` : ''} · aplica el ${esc(fmtCorto(l.fecha_aplicacion))} · ${l.cantidad} ${l.cantidad === 1 ? 'pago' : 'pagos'} · ${esc(pesos(l.total))}
      <small>${l.estado === 'anulado' ? `Anulado: ${esc(l.motivo_anulacion)}` : `Armado el ${esc(fechaHora(l.created_at))} por ${esc(l.por)} · envío ${esc(l.secuencia)}`}</small></div>${acciones}<div class="fin-ab-extra"></div></li>`
  }).join('')}</ul>`
}

function pintarPagos() {
  const f = $('#ab-form')
  const id = Number(f.cuenta_origen_id.value)
  const pagos = A().pagos.filter((p) => p.cuenta_origen_id === id)
  if (!pagos.length) { $('#ab-pagos').innerHTML = '<div class="vacio"><b>No hay pagos aprobados para esta cuenta</b>Solo entran los pagos que Gerencia aprobó para salir de la cuenta elegida.</div>'; return }
  $('#ab-pagos').innerHTML = `<fieldset class="grupo"><legend>Pagos aprobados</legend><ul class="fin-ab-pagos">${pagos.map((p) => {
    const bloq = p.bloqueos.length
    return `<li class="${bloq ? 'bloqueado' : ''}"><label><input type="checkbox" name="pago" value="${p.id}" ${bloq ? 'disabled' : 'checked'} /><span><b>${esc(p.proveedor)}</b> · ${esc(p.factura || 'sin factura')} · ${esc(pesos(p.valor))}<small>${esc(p.banco)} …${esc(p.ultimos)}${bloq ? ` · <span class="fin-mal">${esc(p.bloqueos.join(' '))}</span>` : ''}</small></span></label></li>`
  }).join('')}</ul><p class="fin-ab-total" id="ab-total"></p></fieldset>`
  total()
}

function total() {
  const ids = [...document.querySelectorAll('#ab-pagos [name=pago]:checked')].map((x) => Number(x.value))
  const suma = A().pagos.filter((p) => ids.includes(p.id)).reduce((s, p) => s + p.valor, 0)
  const t = $('#ab-total')
  if (t) t.textContent = `${ids.length} ${ids.length === 1 ? 'pago' : 'pagos'} por ${pesos(suma)}`
}

function abrir() {
  const a = A()
  const f = $('#ab-form')
  f.reset()
  f.cuenta_origen_id.innerHTML = a.cuentas.map((c) => `<option value="${c.id}" ${c.formato ? '' : 'disabled'}>${esc(c.alias || c.banco)} …${esc(c.ultimos)}${c.formato ? '' : ' (formato pendiente)'}</option>`).join('')
  const primera = a.cuentas.find((c) => c.formato)
  if (primera) f.cuenta_origen_id.value = String(primera.id)
  f.fecha.value = F.estado().hoy
  f.fecha.min = F.estado().hoy
  $('#ab-err').textContent = ''
  pintarPagos()
  $('#ab-drawer').hidden = false
  f.cuenta_completa.focus()
}

if (A()) {
  F.alRepintar(pintarLista)
  pintarLista()
  $('#ab-nuevo').addEventListener('click', abrir)
  $('#ab-form').addEventListener('change', (e) => {
    if (e.target.name === 'cuenta_origen_id') pintarPagos()
    if (e.target.name === 'pago') total()
  })
  $('#ab-form').addEventListener('submit', (e) => {
    e.preventDefault()
    const f = e.currentTarget
    const pagos = [...f.querySelectorAll('[name=pago]:checked')].map((x) => Number(x.value))
    F.conBoton(f.querySelector('[type=submit]'), $('#ab-err'), async () => {
      if (!pagos.length) throw new Error('Elija al menos un pago.')
      const lote = await bajar({ accion: 'generar', cuenta_origen_id: Number(f.cuenta_origen_id.value), cuenta_completa: soloDigitos(f.cuenta_completa.value), fecha: f.fecha.value, descripcion: f.descripcion.value, pagos })
      f.cuenta_completa.value = ''
      $('#ab-drawer').hidden = true
      await F.recargar()
      F.avisoOk(`Archivo #${lote} descargado. Páselo por el Conversor PAB de Bancolombia antes de subirlo.`)
    })
  })
  $('#ab-list').addEventListener('click', (e) => {
    const bajarBtn = e.target.closest('[data-ab-bajar]')
    const anularBtn = e.target.closest('[data-ab-anular]')
    if (!bajarBtn && !anularBtn) return
    const li = e.target.closest('li')
    const id = Number((bajarBtn || anularBtn).dataset.abBajar || (bajarBtn || anularBtn).dataset.abAnular)
    const extra = li.querySelector('.fin-ab-extra')
    extra.innerHTML = bajarBtn
      ? `<form class="fin-inline fin-ab-mini" data-modo="bajar"><input name="cuenta_completa" inputmode="numeric" autocomplete="off" placeholder="Número completo de la cuenta a debitar" aria-label="Número completo de la cuenta a debitar" required /><button type="submit" class="btn-ghost btn-sm">Descargar</button></form><p class="form-error"></p>`
      : `<form class="fin-inline fin-ab-mini" data-modo="anular"><input name="motivo" placeholder="¿Por qué se anula?" aria-label="Motivo de la anulación" required /><button type="submit" class="btn-ghost btn-sm">Anular</button></form><p class="form-error"></p>`
    const form = extra.querySelector('form')
    form.querySelector('input').focus()
    form.addEventListener('submit', (ev) => {
      ev.preventDefault()
      const err = extra.querySelector('.form-error')
      F.conBoton(form.querySelector('button'), err, async () => {
        if (form.dataset.modo === 'bajar') {
          await bajar({ accion: 'descargar', lote_id: id, cuenta_completa: soloDigitos(form.cuenta_completa.value) })
          extra.innerHTML = ''
          F.avisoOk(`Archivo #${id} descargado otra vez.`)
        } else {
          await F.enviar('ab_anular', { lote_id: id, motivo: form.motivo.value })
          F.avisoOk(`Archivo #${id} anulado. Sus pagos se pueden poner en otro archivo.`)
        }
      })
    })
  })
}
