// Campana de notificaciones del panel (Finanzas, Gerencia y admin). Muestra
// los avisos del usuario (cuentas de cobro que llegan, que esperan a Gerencia
// o que Gerencia decidió) y pone en el menú cuántas cuentas esperan a su rol.
// No sondea con setInterval (tope de CPU de Vercel): consulta al cargar la
// página y al volver a la pestaña, como mucho una vez cada 2 minutos.
const API = '/api/admin/finanzas/cuentas-cobro'
const btn = document.getElementById('notif-btn')
const panel = document.getElementById('notif-panel')
const numero = document.getElementById('notif-n')
let datos = null
let ultima = 0

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const cuando = (iso) => {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (min < 1) return 'Ahora'
  if (min < 60) return `Hace ${min} min`
  if (min < 60 * 24) return `Hace ${Math.round(min / 60)} h`
  return new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', timeZone: 'America/Bogota' })
}

function pintarMenu(n) {
  const a = document.querySelector('.side-nav a[href="/admin/finanzas/cuentas-cobro"]')
  if (!a) return
  let c = a.querySelector('.count')
  if (!n) return c?.remove()
  if (!c) {
    c = document.createElement('span')
    c.className = 'count is-alert'
    c.title = 'Cuentas de cobro que esperan a su rol'
    a.append(c)
  }
  c.textContent = n
}

function pintar() {
  if (!datos) return
  numero.hidden = !datos.sinLeer
  numero.textContent = datos.sinLeer > 9 ? '9+' : datos.sinLeer
  btn.setAttribute('aria-label', datos.sinLeer ? `Notificaciones: ${datos.sinLeer} sin leer` : 'Notificaciones')
  pintarMenu(datos.pendientes)
  const items = datos.lista.length
    ? datos.lista.map((n) => `<li><a href="${esc(n.enlace)}" data-id="${n.id}" class="${n.leida ? '' : 'sin-leer'}">
        <span class="notif-punto" aria-hidden="true"></span>
        <span class="notif-txt"><b>${esc(n.titulo)}</b>${n.detalle ? `<span>${esc(n.detalle)}</span>` : ''}<small>${esc(cuando(n.created_at))}</small></span>
      </a></li>`).join('')
    : '<li class="notif-vacio">No tiene notificaciones.</li>'
  panel.innerHTML = `<div class="notif-cab"><b>Notificaciones</b>${datos.sinLeer ? '<button type="button" data-todas>Marcar todas como leídas</button>' : ''}</div><ul>${items}</ul>`
}

async function cargar(forzar = false) {
  if (!forzar && Date.now() - ultima < 120000) return
  ultima = Date.now()
  try {
    const r = await fetch(`${API}?notificaciones=1`, { headers: { accept: 'application/json' } })
    if (!r.ok) return
    datos = await r.json()
    pintar()
  } catch {
    // Sin red: la campana se queda como estaba.
  }
}

async function marcar(cuerpo) {
  try {
    const r = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) })
    const j = await r.json()
    if (r.ok && j.ok) {
      datos = { ...datos, sinLeer: j.sinLeer, lista: j.lista }
      pintar()
    }
  } catch {}
}

function abrir(si) {
  panel.hidden = !si
  btn.setAttribute('aria-expanded', String(si))
  if (si) cargar(true)
}

btn?.addEventListener('click', (ev) => {
  ev.stopPropagation()
  abrir(panel.hidden)
})
panel?.addEventListener('click', async (ev) => {
  const todas = ev.target.closest('[data-todas]')
  if (todas) {
    ev.stopPropagation()
    return marcar({ accion: 'leer_todas' })
  }
  const a = ev.target.closest('a[data-id]')
  if (a && a.classList.contains('sin-leer')) {
    ev.preventDefault()
    await marcar({ accion: 'leer_notificacion', id: Number(a.dataset.id) })
    location.href = a.getAttribute('href')
  }
})
document.addEventListener('click', (ev) => {
  if (!panel.hidden && !ev.target.closest('#notif')) abrir(false)
})
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && !panel.hidden) abrir(false)
})
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') cargar()
})

if (btn) cargar(true)
