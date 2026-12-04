// Portal de documentos pendientes de Finanzas (/admin/finanzas/entregas).
// Datos iniciales en window.__ENTREGAS__; cada subida o retiro va a
// /api/admin/finanzas/entregas, que valida y devuelve el estado completo.
import { $, esc } from './comun.js'

const API = '/api/admin/finanzas/entregas'
const raiz = $('#en-raiz')
const YO = window.__ENTREGAS_YO__ || {}
let E = window.__ENTREGAS__
const errores = {}
const subiendo = {}
let abierta = null

const fecha = (iso) => new Date(iso).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', timeZone: 'America/Bogota' })
const peso = (b) => (b >= 1048576 ? `${(b / 1048576).toLocaleString('es-CO', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(b / 1024))} KB`)
const puedeQuitar = (a) => YO.rol !== 'finanzas' || a.subido_por === YO.usuario

const IC = {
  ok: '<path d="M5 12l5 5 9-10"/>',
  subir: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  archivo: '<path d="M7 3h7l5 5v13H7zM14 3v5h5"/>',
  bajar: '<path d="M12 4v12M7 11l5 5 5-5M4 20h16"/>',
  aviso: '<path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17h.01"/>',
}
const ico = (n, w = 18) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[n]}</svg>`

function resumenHtml() {
  const { total, entregados } = E
  const faltan = total - entregados
  const C = 2 * Math.PI * 46
  const largo = total ? (entregados / total) * C : 0
  return `
    <section class="en-resumen">
      <div class="en-anillo" role="img" aria-label="${entregados} de ${total} documentos entregados">
        <svg width="112" height="112" viewBox="0 0 112 112" aria-hidden="true"><circle cx="56" cy="56" r="46" fill="none" stroke="#e6ece9" stroke-width="12"/><circle cx="56" cy="56" r="46" fill="none" stroke="${faltan ? '#1f8a8a' : '#46a85b'}" stroke-width="12" stroke-linecap="round" stroke-dasharray="${largo.toFixed(1)} ${C.toFixed(1)}" transform="rotate(-90 56 56)"/></svg>
        <div><b>${entregados}</b><span>de ${total}</span></div>
      </div>
      <div class="en-resumen-txt">
        <h3>${faltan ? `Faltan ${faltan} documento${faltan === 1 ? '' : 's'}` : 'Ya están todos los documentos'}</h3>
        <p>${faltan ? 'Toque una tarjeta para ver cómo conseguir el archivo y súbalo ahí mismo. Puede hacerlo de a uno, en el orden que quiera.' : 'Gracias. Mike los revisa y le avisa si alguno hay que cambiarlo.'}</p>
      </div>
    </section>`
}

function tarjetaHtml(i) {
  const n = i.archivos.length
  const estado = i.noAplica ? ['na', 'No hace falta'] : i.entregado ? ['ok', 'Entregado'] : n ? ['parcial', `${n} de ${i.esperados}`] : ['falta', 'Falta']
  const abiertaEsta = abierta === i.id
  const err = errores[i.id]
  const sub = subiendo[i.id]
  const archivos = n
    ? `<ul class="en-archivos">${i.archivos.map((a) => `
        <li>
          <span class="en-arch-ico">${ico('archivo', 16)}</span>
          <span class="en-arch-txt"><b>${esc(a.nombre)}</b><small>${esc(peso(a.tamano))} · ${esc(a.subido_nombre)} · ${esc(fecha(a.created_at))}${a.nota ? ` · ${esc(a.nota)}` : ''}</small></span>
          <a class="en-mini" href="${API}?archivo=${a.id}" aria-label="Descargar ${esc(a.nombre)}">${ico('bajar', 16)}</a>
          ${E.puedeSubir && puedeQuitar(a) ? `<button type="button" class="en-mini en-quitar" data-quitar="${a.id}" aria-label="Quitar ${esc(a.nombre)}">Quitar</button>` : ''}
        </li>`).join('')}</ul>`
    : ''
  const detalle = abiertaEsta ? `
      <div class="en-detalle">
        <h4>Cómo conseguirlo</h4>
        <ol class="en-pasos">${i.pasos.map((p) => `<li>${esc(p)}</li>`).join('')}</ol>
        ${i.aviso ? `<p class="en-aviso">${ico('aviso', 16)}<span>${esc(i.aviso)}</span></p>` : ''}
        ${archivos}
        ${E.puedeSubir && !i.noAplica ? `
        <label class="en-nota">Nota para Mike, si hace falta aclarar algo (opcional)<input type="text" maxlength="500" data-nota="${i.id}" placeholder="Por ejemplo: es el extracto de octubre" /></label>
        <label class="en-zona${sub ? ' is-subiendo' : ''}" data-zona="${i.id}">
          <input type="file" multiple accept="${i.formatos.map((f) => '.' + f).join(',')}" data-input="${i.id}" ${sub ? 'disabled' : ''} />
          <span class="en-zona-ico">${ico('subir', 26)}</span>
          <b>${sub ? esc(sub) : i.esperados > 1 ? `Arrastre aquí los ${i.esperados} archivos o toque para elegirlos` : 'Arrastre aquí el archivo o toque para elegirlo'}</b>
          <small>${i.formatos.map((f) => f.toUpperCase()).join(', ')} · hasta 4 MB cada uno</small>
        </label>` : ''}
        ${err ? `<p class="en-error" role="alert">${esc(err)}</p>` : ''}
      </div>` : ''
  return `
    <li class="en-tarjeta e-${estado[0]}${abiertaEsta ? ' is-abierta' : ''}">
      <button type="button" class="en-cabeza" data-abrir="${i.id}" aria-expanded="${abiertaEsta}">
        <span class="en-marca">${estado[0] === 'ok' || estado[0] === 'na' ? ico('ok', 18) : ''}</span>
        <span class="en-cabeza-txt"><b>${esc(i.que)}</b>${i.quien === 'Banco' ? '<small>Se lo pide al banco</small>' : ''}</span>
        <span class="en-estado">${esc(estado[1])}</span>
      </button>
      ${detalle}
    </li>`
}

function pintar() {
  const items = [...E.items].sort((a, b) => Number(a.entregado || a.noAplica) - Number(b.entregado || b.noAplica))
  if (abierta === null) abierta = items.find((i) => !i.entregado && !i.noAplica)?.id ?? ''
  raiz.innerHTML = `${resumenHtml()}<ul class="en-lista">${items.map(tarjetaHtml).join('')}</ul>`
}

async function subir(id, files) {
  const item = E.items.find((i) => i.id === id)
  if (!item || !files.length || subiendo[id]) return
  errores[id] = ''
  const nota = $(`[data-nota="${id}"]`)?.value || ''
  const fallas = []
  for (let k = 0; k < files.length; k++) {
    const f = files[k]
    subiendo[id] = files.length > 1 ? `Subiendo ${k + 1} de ${files.length}...` : 'Subiendo...'
    pintar()
    if (f.size > E.tamanoMaximo) { fallas.push(`${f.name}: pesa más de 4 MB.`); continue }
    const fd = new FormData()
    fd.append('pendiente_id', id)
    fd.append('archivo', f)
    fd.append('nota', nota)
    try {
      const res = await fetch(API, { method: 'POST', body: fd })
      const r = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(r.error || 'No se pudo subir')
      E = r.estado
    } catch (x) {
      fallas.push(`${f.name}: ${x.message}`)
    }
  }
  subiendo[id] = ''
  errores[id] = fallas.join(' ')
  pintar()
}

raiz.addEventListener('click', async (e) => {
  const a = e.target.closest('[data-abrir]')
  if (a) { abierta = abierta === a.dataset.abrir ? '' : a.dataset.abrir; return pintar() }
  const q = e.target.closest('[data-quitar]')
  if (q) {
    const tarjeta = q.closest('.en-tarjeta')
    q.disabled = true
    try {
      const res = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ accion: 'quitar', id: Number(q.dataset.quitar) }) })
      const r = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(r.error || 'No se pudo quitar')
      E = r.estado
      pintar()
    } catch (x) {
      if (abierta) errores[abierta] = x.message
      pintar()
    }
    return tarjeta
  }
})
raiz.addEventListener('change', (e) => {
  const inp = e.target.closest('[data-input]')
  if (inp) subir(inp.dataset.input, [...inp.files])
})
raiz.addEventListener('dragover', (e) => {
  const z = e.target.closest('[data-zona]')
  if (!z) return
  e.preventDefault()
  z.classList.add('is-encima')
})
raiz.addEventListener('dragleave', (e) => { e.target.closest('[data-zona]')?.classList.remove('is-encima') })
raiz.addEventListener('drop', (e) => {
  const z = e.target.closest('[data-zona]')
  if (!z) return
  e.preventDefault()
  subir(z.dataset.zona, [...(e.dataTransfer?.files || [])])
})

if (E) pintar()
