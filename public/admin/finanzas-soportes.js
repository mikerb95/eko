// Soportes en WorkDrive dentro de Finanzas (módulo 4): el enlace del soporte
// de cada orden de Books y de cada pago a proveedor, y lo que falta antes del
// cierre. Usa el estado y el envío de finanzas.js (window.FIN); el servidor
// vuelve a validar todo (src/lib/finanzas/accionesSoportes.ts).
import { $, esc, fmtCorto, crearLista } from './comun.js'

const F = window.FIN
if (!F) throw new Error('Falta finanzas.js')
const E = () => F.estado()
const W = () => E().soportesWd
const pesos = F.pesos
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const nombreMes = (m) => `${MESES[Number(m.slice(5, 7)) - 1]} de ${m.slice(0, 4)}`
const avisos = (lista) => lista.map(([t, txt]) => `<div class="fin-aviso ${t}"><span>${esc(txt)}</span></div>`).join('')
let mes = ''
const delMes = () => (W()?.items ?? []).filter((i) => i.fecha.slice(0, 7) === mes)

function celdaSoporte(i) {
  const puede = W().puede.preparar
  if (i.enlace) {
    return `<div class="fin-wd-ok"><a class="link-btn" href="${esc(i.enlace)}" target="_blank" rel="noopener">Ver soporte</a>${puede ? ` <button type="button" class="link-btn" data-wd-cambiar="${esc(i.origen)}|${esc(i.ref)}">Cambiar</button>` : ''}</div>`
  }
  if (!puede) return '<span class="muted">Sin soporte</span>'
  return formEnlace(i)
}
const formEnlace = (i, valor = '') => `<form class="fin-wd-form" data-origen="${esc(i.origen)}" data-ref="${esc(i.ref)}"><input type="url" name="enlace" value="${esc(valor)}" placeholder="Enlace de WorkDrive" aria-label="Enlace de WorkDrive de ${esc(i.numero)}" required /><button type="submit" class="btn-ghost btn-sm">Guardar</button></form>`

const lista = crearLista({
  el: '#wd-list', buscador: '#wd-q', chipsEl: '#wd-chips',
  datos: delMes,
  texto: (i) => [i.numero, i.tercero, i.banco, W().origenes[i.origen]].join(' '),
  vacio: ['Nada que soportar este mes', 'Traiga las órdenes de Books del mes. Los pagos a proveedores que se registren en el panel aparecen solos.'],
  chips: [
    { id: 'sin', lbl: 'Sin soporte', f: (i) => !i.enlace },
    { id: 'con', lbl: 'Con soporte', f: (i) => !!i.enlace },
    { id: 'todas', lbl: 'Todas', f: () => true },
  ],
  columnas: [
    { k: 'doc', lbl: 'Documento', html: (i) => `<div class="t1">${esc(i.numero || '-')}</div><div class="t2">${esc(W().origenes[i.origen] || i.origen)}${i.banco ? ' · ' + esc(i.banco) : ''}</div>`, orden: (i) => i.numero },
    { k: 'ter', lbl: 'Tercero', html: (i) => esc(i.tercero || '-'), orden: (i) => i.tercero },
    { k: 'fecha', lbl: 'Fecha', cls: 'nw', html: (i) => esc(fmtCorto(i.fecha)), orden: (i) => i.fecha },
    { k: 'total', lbl: 'Valor', cls: 'num der', html: (i) => esc(pesos(i.total)), orden: (i) => i.total },
    { k: 'sop', lbl: 'Soporte en WorkDrive', html: celdaSoporte },
  ],
})

function pintarCierre() {
  const items = delMes()
  const sin = items.filter((i) => !i.enlace)
  const valorSin = sin.reduce((a, i) => a + i.total, 0)
  const k = [
    ['Con soporte', items.length - sin.length, '#46a85b', `de ${items.length} del mes`],
    ['Sin soporte', sin.length, sin.length ? '#d8453a' : '#46a85b', sin.length ? 'Falta antes del cierre' : 'Listo para el cierre', sin.length > 0],
    ['Valor sin soporte', pesos(valorSin), '#e08a1e', 'Suma de lo que falta'],
  ]
  $('#wd-kpis').innerHTML = k.map(([l, n, c, sub, alerta]) => `<div class="kpi${alerta ? ' is-alerta' : ''}" style="--c:${c}"><span class="kpi-lbl">${esc(l)}</span><span class="kpi-num">${esc(n)}</span><span class="kpi-sub">${esc(sub)}</span></div>`).join('')
  $('#wd-titulo').textContent = `Soportes de ${nombreMes(mes)}`
}

function pintarCarpetas() {
  const w = W()
  const el = $('#wd-carpetas')
  if (!w.puede.preparar) { el.closest('article').hidden = true; return }
  if (!w.bancos.length) { el.innerHTML = '<p class="muted">Registre las cuentas de origen en Ajustes para tener una carpeta por banco.</p>'; return }
  el.innerHTML = `<div class="fin-wd-carpetas">${w.bancos.map((b) => {
    const ya = w.carpetas[`${mes}/${b.toLowerCase()}`]
    return ya
      ? `<a class="btn-ghost btn-sm" href="${esc(ya)}" target="_blank" rel="noopener">${esc(b)} · ${esc(mes)}</a>`
      : `<button type="button" class="btn-ghost btn-sm" data-wd-carpeta="${esc(b)}"${w.conexion.workdrive ? '' : ' disabled'}>${esc(b)} · ${esc(mes)}</button>`
  }).join('')}</div>${w.conexion.workdrive ? '' : '<p class="muted fin-wd-nota">WorkDrive no está conectado: cuando se conecte, el botón crea la carpeta si no existe.</p>'}`
}

function renderTodo() {
  const w = W()
  if (!w) return
  if (!mes) { mes = w.mesActual; $('#wd-mes').value = mes; $('#wd-mes').max = w.mesActual }
  const av = []
  if (!w.conexion.books) av.push(['warn', 'Zoho Books no está conectado: por ahora solo aparecen los pagos a proveedores del panel.'])
  $('#wd-avisos').innerHTML = avisos(av)
  $('#wd-traer').hidden = !w.puede.preparar
  $('#wd-traer').disabled = !w.conexion.books
  pintarCierre()
  pintarCarpetas()
  lista.pintar()
  const cuenta = $('[data-cuenta="soportes"]')
  if (cuenta) cuenta.textContent = w.items.filter((i) => !i.enlace && i.fecha.slice(0, 7) === w.mesActual).length
}

if (W()) {
  $('#wd-mes').addEventListener('change', (e) => { if (e.target.value) { mes = e.target.value; renderTodo() } })
  $('#wd-traer').addEventListener('click', (e) => {
    const btn = e.currentTarget
    F.conBoton(btn, $('#wd-err'), async () => {
      const r = await F.enviar('wd_traer_ordenes', { mes })
      const x = r.resultado || {}
      F.avisoOk(`${x.ordenes} ${x.ordenes === 1 ? 'orden' : 'órdenes'} de ${nombreMes(mes)}${x.quitadas ? `; ${x.quitadas} quitadas porque ya no están en Books` : ''}.`)
    })
  })
  $('#wd-list').addEventListener('submit', (e) => {
    const f = e.target.closest('.fin-wd-form')
    if (!f) return
    e.preventDefault()
    F.conBoton(f.querySelector('button'), null, async () => {
      await F.enviar('wd_enlace', { origen: f.dataset.origen, ref: f.dataset.ref, enlace: f.enlace.value })
      F.avisoOk('Soporte enlazado.')
    })
  })
  $('#wd-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-wd-cambiar]')
    if (!b) return
    const [origen, ref] = b.dataset.wdCambiar.split('|')
    const i = W().items.find((x) => x.origen === origen && x.ref === ref)
    if (!i) return
    const td = b.closest('td')
    td.innerHTML = `${formEnlace(i, i.enlace)}<button type="button" class="link-btn fin-wd-quitar" data-wd-quitar>Quitar el soporte</button>`
    td.querySelector('input').focus()
    td.querySelector('[data-wd-quitar]').addEventListener('click', (ev) => {
      F.confirmar(ev.currentTarget, () => F.conBoton(null, null, async () => {
        await F.enviar('wd_enlace', { origen, ref, enlace: '' })
        F.avisoOk('Soporte quitado.')
      }))
    })
  })
  $('#wd-carpetas').addEventListener('click', (e) => {
    const b = e.target.closest('[data-wd-carpeta]')
    if (!b) return
    F.conBoton(b, $('#wd-err-carpeta'), async () => {
      const r = await F.enviar('wd_carpeta', { mes, banco: b.dataset.wdCarpeta })
      if (r.resultado?.enlace) window.open(r.resultado.enlace, '_blank', 'noopener')
    })
  })
  F.alRepintar(renderTodo)
  renderTodo()
}
