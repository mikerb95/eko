// Checklist de pendientes del desarrollo de Finanzas dentro de /admin/conectores.
// Datos iniciales en window.__PEND_FIN__; los cambios van a
// /api/admin/finanzas/pendientes, que valida y devuelve el estado completo.
import { $, esc } from './comun.js'

const API = '/api/admin/finanzas/pendientes'
const raiz = $('#cf-pendientes')
let E = window.__PEND_FIN__
const GRUPOS = [
  ['documentos', 'Documentos y archivos de muestra', 'Archivos reales para validar formatos que hoy salen de fuentes públicas.'],
  ['accesos', 'Accesos y permisos', 'Credenciales y permisos en Siigo, Zoho y los bancos.'],
  ['variables', 'Variables en Vercel', 'Se cargan en el proyecto de Vercel, nunca en el código.'],
  ['decisiones', 'Decisiones y confirmaciones', 'Lo que Ekosolv, la contadora o Mike deben confirmar.'],
  ['pruebas', 'Pruebas reales', 'Con datos de verdad y montos bajos, antes de usarlo en el día a día.'],
]
const ESTADOS = { pendiente: 'Pendiente', pedido: 'Pedido', listo: 'Listo', no_aplica: 'No aplica' }
const fecha = (iso) => new Date(iso).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota' })
let filtro = 'abiertos'
let quien = ''
let abierto = null

function itemHtml(i) {
  const vars = i.variables?.length
    ? `<p class="cf-vars">${i.variables.map((v) => `<code class="${i.variablesListas.includes(v) ? 'ok' : ''}" title="${i.variablesListas.includes(v) ? 'Existe en este ambiente' : 'No existe en este ambiente'}">${esc(v)}</code>`).join(' ')}</p>`
    : ''
  // Archivos que la encargada subió en el portal de documentos (/admin/finanzas/entregas).
  const subidos = E.entregas?.[i.id] || []
  const archivos = subidos.length
    ? `<p class="cf-archivos">${subidos.map((a) => `<a href="/api/admin/finanzas/entregas?archivo=${a.id}" title="Subido por ${esc(a.por)}">${esc(a.nombre)}</a>`).join(' ')}</p>`
    : ''
  const detalle = abierto === i.id
    ? `<form class="cf-form" data-form="${i.id}">
        <div class="cf-estados">${Object.entries(ESTADOS).map(([k, t]) => `<label class="cf-op"><input type="radio" name="estado" value="${k}" ${i.estado === k ? 'checked' : ''} ${E.puedeEditar ? '' : 'disabled'} /><span>${t}</span></label>`).join('')}</div>
        <label>Nota<textarea name="nota" rows="2" maxlength="500" placeholder="A quién se le pidió, cuándo, dónde quedó el archivo" ${E.puedeEditar ? '' : 'disabled'}>${esc(i.nota)}</textarea></label>
        ${E.puedeEditar ? '<div class="cf-acc"><button class="btn-primary btn-sm">Guardar</button><button type="button" class="btn-ghost btn-sm" data-cerrar>Cerrar</button><p class="form-error"></p></div>' : ''}
        ${i.historial.length ? `<ul class="cf-hist">${[...i.historial].reverse().map((h) => `<li><b>${esc(h.por)}</b> ${esc(h.texto)}<small>${esc(fecha(h.fecha))}</small></li>`).join('')}</ul>` : ''}
      </form>`
    : ''
  return `<li class="cf-item is-${i.estado}${abierto === i.id ? ' is-abierto' : ''}">
    <button type="button" class="cf-fila" data-abrir="${i.id}" aria-expanded="${abierto === i.id}">
      <span class="cf-marca" aria-hidden="true">${i.estado === 'listo' ? '✓' : i.estado === 'no_aplica' ? '×' : ''}</span>
      <span class="cf-txt"><b>${esc(i.titulo)}</b><small>${esc(i.para)}</small>${vars}${i.nota && abierto !== i.id ? `<small class="cf-nota">${esc(i.nota)}</small>` : ''}</span>
      <span class="cf-meta"><span class="cf-quien">${esc(i.quien)}</span><span class="cf-mods">${i.modulos.map(esc).join(' · ')}</span><span class="cf-est">${ESTADOS[i.estado]}</span></span>
    </button>${archivos}${detalle}</li>`
}

function pintar() {
  const visibles = E.items.filter((i) => (filtro === 'abiertos' ? i.estado === 'pendiente' || i.estado === 'pedido' : filtro === 'cerrados' ? i.estado === 'listo' || i.estado === 'no_aplica' : true) && (!quien || i.quien === quien))
  const pct = E.total ? Math.round((E.listos / E.total) * 100) : 0
  const quienes = Object.entries(E.porQuien).sort((a, b) => b[1] - a[1])
  raiz.innerHTML = `
    <div class="cf-resumen">
      <div class="cf-avance"><b>${E.listos} de ${E.total}</b><span>listos</span><span class="cf-barra"><i style="width:${pct}%"></i></span></div>
      <div class="cf-chips">
        ${[['abiertos', 'Por resolver'], ['cerrados', 'Resueltos'], ['todos', 'Todos']].map(([k, t]) => `<button type="button" class="cf-chip${filtro === k ? ' is-on' : ''}" data-filtro="${k}">${t}</button>`).join('')}
        <span class="cf-sep"></span>
        <button type="button" class="cf-chip${!quien ? ' is-on' : ''}" data-quien="">Cualquiera</button>
        ${quienes.map(([q, n]) => `<button type="button" class="cf-chip${quien === q ? ' is-on' : ''}" data-quien="${esc(q)}">${esc(q)} <span>${n}</span></button>`).join('')}
      </div>
    </div>
    ${GRUPOS.map(([g, nombre, lema]) => {
      const xs = visibles.filter((i) => i.grupo === g)
      if (!xs.length) return ''
      const todos = E.items.filter((i) => i.grupo === g && i.estado !== 'no_aplica')
      return `<section class="cf-grupo"><header><h4>${nombre}</h4><span>${todos.filter((i) => i.estado === 'listo').length}/${todos.length}</span><p>${lema}</p></header><ul class="cf-lista">${xs.map(itemHtml).join('')}</ul></section>`
    }).join('') || '<p class="cf-vacio">No hay pendientes con este filtro.</p>'}`
}

raiz.addEventListener('click', (e) => {
  const f = e.target.closest('[data-filtro]')
  if (f) { filtro = f.dataset.filtro; return pintar() }
  const q = e.target.closest('[data-quien]')
  if (q) { quien = q.dataset.quien; return pintar() }
  const a = e.target.closest('[data-abrir]')
  if (a) { abierto = abierto === a.dataset.abrir ? null : a.dataset.abrir; return pintar() }
  if (e.target.closest('[data-cerrar]')) { abierto = null; pintar() }
})
raiz.addEventListener('submit', async (e) => {
  const form = e.target.closest('[data-form]')
  if (!form) return
  e.preventDefault()
  const btn = form.querySelector('button')
  const err = form.querySelector('.form-error')
  btn.disabled = true
  err.textContent = ''
  try {
    const res = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: form.dataset.form, estado: form.estado.value, nota: form.nota.value }) })
    const r = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(r.error || 'No se pudo guardar')
    E = r.estado
    abierto = null
    pintar()
  } catch (x) {
    err.textContent = x.message
    btn.disabled = false
  }
})
pintar()
