// Control de conectores (/admin/conectores). Pinta el estado que arma el
// servidor (src/lib/conectores/datos.ts) y hace las escrituras por
// /api/admin/conectores, que devuelve el estado completo ya recalculado.
import { $, $$, esc, fmtRel } from './comun.js'

const API = '/api/admin/conectores'
const { reglas } = window.__CONECTORES__
let E = window.__CONECTORES__.estado

const COLOR_TXT = { verde: 'Listo', amarillo: 'Por revisar', rojo: 'No opera', gris: 'Retirado' }
const ESTADO_TXT = { conectado: 'Conectado', falla: 'Con falla', retirado: 'Retirado' }
const ESCRITURA_TXT = { preguntar: 'Escribe preguntando', bloqueada: 'Escritura bloqueada', permitida: 'Escribe sin preguntar' }
const SEMAFORO = {
  verde: { titulo: 'Todo listo para operar', texto: 'Todas las automatizaciones tienen sus conexiones configuradas y verificadas.' },
  amarillo: { titulo: 'Hay conexiones por revisar', texto: 'Todo está configurado, pero hay pruebas o verificaciones vencidas o pendientes. Revíselas antes de que algo falle.' },
  rojo: { titulo: 'Hay automatizaciones que no pueden operar', texto: 'Falta configurar, reconectar o registrar al menos un conector. Abajo dice cuál.' },
}

const nombreConector = (id) => E.catalogo.find((c) => c.id === id)?.nombre ?? id
const fechaHora = (iso) => new Date(iso).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota' })
const pastilla = (color, txt = COLOR_TXT[color]) => `<span class="cx-estado is-${color}">${esc(txt)}</span>`
const punto = (color) => `<span class="cx-punto is-${color}" aria-hidden="true"></span>`

/* ---------- Semáforo general ---------- */
function renderSemaforo() {
  const s = E.semaforo
  const t = SEMAFORO[s.color]
  const luz = (c) => `<span class="cx-luz is-${c}${s.color === c ? ' is-on' : ''}" aria-hidden="true"></span>`
  $('#cx-semaforo').className = `cx-semaforo is-${s.color}`
  $('#cx-semaforo').innerHTML = `
    <div class="cx-luces" role="img" aria-label="Semáforo en ${esc(COLOR_TXT[s.color].toLowerCase())}">${luz('rojo')}${luz('amarillo')}${luz('verde')}</div>
    <div class="cx-sem-txt">
      <h3>${esc(t.titulo)}</h3>
      <p>${esc(t.texto)}</p>
    </div>
    <dl class="cx-sem-cifras">
      <div><dt>Listas</dt><dd>${s.verdes}<small>/${s.total}</small></dd></div>
      <div><dt>Por revisar</dt><dd>${s.amarillos}</dd></div>
      <div><dt>No operan</dt><dd>${s.rojos}</dd></div>
    </dl>`
}

/* ---------- Automatizaciones ---------- */
function renderAutos() {
  $('#cx-autos-panel').innerHTML = `<h4 class="cx-sub">Del panel</h4>` + E.automatizaciones.map((a) => `
    <div class="cx-fila">
      ${punto(a.color)}
      <div class="cx-fila-txt"><b>${esc(a.automatizacion.nombre)}</b><span>${esc(a.motivo)}</span></div>
      ${pastilla(a.color)}
    </div>`).join('')

  const tareas = E.tareas
  $('#cx-tareas').innerHTML = `<h4 class="cx-sub">Tareas de cada persona en su Claude</h4>` + (tareas.length
    ? tareas.map((t) => `
      <div class="cx-fila${t.activa ? '' : ' is-pausada'}">
        ${punto(t.activa ? t.eval.color : 'gris')}
        <div class="cx-fila-txt">
          <b>${esc(t.nombre)}</b>
          <span>${esc(t.persona)}${t.horario ? ` · ${esc(t.horario)}` : ''}</span>
          <span class="cx-chips">${t.eval.detalle.map((d) => `<span class="cx-chip is-${d.color}" title="${esc(d.motivo)}">${esc(nombreConector(d.conector))}</span>`).join('')}</span>
          ${t.activa && t.eval.color !== 'verde' ? `<span class="cx-motivo">${esc(t.eval.motivo)}</span>` : ''}
        </div>
        <div class="cx-fila-acc">
          ${t.activa ? pastilla(t.eval.color) : pastilla('gris', 'Pausada')}
          <button type="button" class="link-btn" data-editar-tarea="${t.id}">Editar</button>
        </div>
      </div>`).join('')
    : `<p class="cx-vacio">Todavía no hay tareas registradas. Registre las tareas programadas que cada persona deja en su Claude (por ejemplo, "Proyectos de la semana" de Operaciones) para saber si tienen sus conectores listos.</p>`)
}

/* ---------- Integraciones del panel ---------- */
function renderIntegraciones() {
  $('#cx-integraciones').innerHTML = E.integraciones.map((e) => {
    const i = e.integracion
    const p = e.prueba
    return `
    <article class="au-card cx-card is-${e.color}">
      <header class="au-card-head">
        <h4>${punto(e.color)}${esc(i.nombre)}</h4>
        ${pastilla(e.color)}
      </header>
      <p class="au-desc">${esc(i.para)}</p>
      <div class="cx-vars">${i.variables.map((v) => `<code class="${e.faltan.includes(v) ? 'is-falta' : ''}" title="${e.faltan.includes(v) ? 'Falta en Vercel' : 'Configurada'}">${esc(v)}</code>`).join('')}</div>
      <p class="cx-motivo">${esc(e.motivo)}</p>
      ${p ? `<p class="au-nota">Última prueba: ${p.ok ? 'correcta' : 'fallida'}, ${esc(fechaHora(p.probado_at))} por ${esc(p.probado_por)}.</p>` : ''}
      ${i.probable ? `<div class="cx-card-acc"><button type="button" class="btn-ghost btn-sm" data-probar="${esc(i.id)}"${e.configurada ? '' : ' disabled title="Primero configure las variables en Vercel"'}>Probar ahora</button><span class="form-error" data-probar-err="${esc(i.id)}"></span></div>` : ''}
    </article>`
  }).join('')
}

/* ---------- Conectores de cada persona ---------- */
function renderPersonas() {
  const porPersona = new Map()
  for (const r of E.registros) {
    if (!porPersona.has(r.persona)) porPersona.set(r.persona, [])
    porPersona.get(r.persona).push(r)
  }
  if (!porPersona.size) {
    $('#cx-personas').innerHTML = `<p class="cx-vacio">Todavía no hay conectores registrados. Cada vez que alguien conecte Zoho, Siigo, Canva u otro en su Claude, regístrelo aquí con "Registrar conector".</p>`
    return
  }
  $('#cx-personas').innerHTML = [...porPersona.entries()].map(([persona, regs]) => {
    const vivos = regs.filter((r) => r.estado !== 'retirado')
    const listos = vivos.filter((r) => r.eval.color === 'verde').length
    return `
    <article class="cx-persona">
      <header><h4>${esc(persona)}</h4><span class="cx-persona-n">${listos}/${vivos.length} listos</span></header>
      <ul>${regs.map((r) => `
        <li class="cx-reg${r.estado === 'retirado' ? ' is-retirado' : ''}">
          ${punto(r.eval.color)}
          <div class="cx-reg-txt">
            <b>${esc(nombreConector(r.conector))}</b>${r.cuenta ? `<span class="cx-cuenta">${esc(r.cuenta)}</span>` : ''}
            <span>${esc(ESTADO_TXT[r.estado])} · ${esc(ESCRITURA_TXT[r.escritura])} · ${r.verificado_at ? `verificado ${esc(fmtRel(r.verificado_at))} por ${esc(r.verificado_por)}` : 'sin verificar'}</span>
            ${r.eval.color !== 'verde' && r.estado !== 'retirado' ? `<span class="cx-motivo">${esc(r.eval.motivo)}</span>` : ''}
            ${r.nota ? `<span class="cx-nota">${esc(r.nota)}</span>` : ''}
          </div>
          <div class="cx-reg-acc">
            ${r.estado !== 'retirado' ? `<button type="button" class="btn-ghost btn-sm" data-verificar="${r.id}">Verificar</button>` : ''}
            <button type="button" class="link-btn" data-editar-registro="${r.id}">Editar</button>
          </div>
        </li>`).join('')}
      </ul>
    </article>`
  }).join('')
}

/* ---------- Historial ---------- */
function renderHistorial() {
  $('#cx-historial').innerHTML = E.historial.length
    ? E.historial.map((h) => `<li><time datetime="${esc(h.created_at)}">${esc(fechaHora(h.created_at))}</time><b>${esc(h.accion)}</b><span>${esc(h.detalle)}</span><small>${esc(h.quien)}</small></li>`).join('')
    : `<li class="cx-vacio">Sin movimientos todavía.</li>`
}

function render() {
  renderSemaforo()
  renderAutos()
  renderIntegraciones()
  renderPersonas()
  renderHistorial()
}

/* ---------- Envío ---------- */
async function enviar(accion, datos) {
  const r = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ accion, ...datos }) })
  const body = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(body.error || 'No se pudo guardar.')
  E = body.estado
  render()
  return body.resultado
}

async function conBoton(btn, errEl, f) {
  if (errEl) errEl.textContent = ''
  btn.disabled = true
  try {
    await f()
  } catch (e) {
    if (errEl) errEl.textContent = e.message
  } finally {
    btn.disabled = false
  }
}

/* ---------- Drawers ---------- */
const cerrar = (d) => { d.hidden = true }
$$('.drawer').forEach((d) => $$('[data-close]', d).forEach((x) => x.addEventListener('click', () => cerrar(d))))
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $$('.drawer').filter((d) => !d.hidden).forEach(cerrar) })

const opcionesPersona = (actual) => {
  const lista = [...E.personas]
  if (actual && !lista.includes(actual)) lista.unshift(actual)
  return `<option value="">Elija…</option>` + lista.map((p) => `<option${p === actual ? ' selected' : ''}>${esc(p)}</option>`).join('')
}

// Conector de Claude
const regDrawer = $('#cx-registro-drawer')
const regForm = $('#cx-registro-form')
const campoOtro = regForm.querySelector('[data-otro]')
function abrirRegistro(r = null) {
  regForm.reset()
  $('#cx-registro-err').textContent = ''
  $('#cx-registro-titulo').textContent = r ? 'Editar conector' : 'Registrar conector'
  regForm.id.value = r?.id ?? ''
  regForm.persona.innerHTML = opcionesPersona(r?.persona)
  const delCatalogo = !r || E.catalogo.some((c) => c.id === r.conector)
  regForm.conector.innerHTML = `<option value="">Elija…</option>` + E.catalogo.map((c) => `<option value="${esc(c.id)}">${esc(c.nombre)}</option>`).join('') + `<option value="__otro">Otro…</option>`
  regForm.conector.value = r ? (delCatalogo ? r.conector : '__otro') : ''
  regForm.conector_otro.value = r && !delCatalogo ? r.conector : ''
  campoOtro.hidden = regForm.conector.value !== '__otro'
  regForm.cuenta.value = r?.cuenta ?? ''
  regForm.estado.value = r?.estado ?? 'conectado'
  regForm.escritura.value = r?.escritura ?? 'preguntar'
  regForm.nota.value = r?.nota ?? ''
  regDrawer.hidden = false
  regForm.persona.focus()
}
regForm.conector.addEventListener('change', () => { campoOtro.hidden = regForm.conector.value !== '__otro' })
regForm.addEventListener('submit', (ev) => {
  ev.preventDefault()
  const f = regForm
  const conector = f.conector.value === '__otro' ? f.conector_otro.value.trim() : f.conector.value
  conBoton(f.querySelector('.btn-primary'), $('#cx-registro-err'), async () => {
    await enviar('guardar_registro', { id: f.id.value, persona: f.persona.value, conector, cuenta: f.cuenta.value, estado: f.estado.value, escritura: f.escritura.value, verificar: f.verificar.checked, nota: f.nota.value })
    cerrar(regDrawer)
  })
})
$('#cx-nuevo-registro').addEventListener('click', () => abrirRegistro())

// Tarea
const tarDrawer = $('#cx-tarea-drawer')
const tarForm = $('#cx-tarea-form')
function abrirTarea(t = null) {
  tarForm.reset()
  $('#cx-tarea-err').textContent = ''
  $('#cx-tarea-titulo').textContent = t ? 'Editar tarea' : 'Registrar tarea'
  tarForm.id.value = t?.id ?? ''
  tarForm.nombre.value = t?.nombre ?? ''
  tarForm.persona.innerHTML = opcionesPersona(t?.persona)
  tarForm.horario.value = t?.horario ?? ''
  const marcados = new Set(t?.conectores ?? [])
  const extra = [...marcados].filter((id) => !E.catalogo.some((c) => c.id === id)).map((id) => ({ id, nombre: id }))
  $('#cx-tarea-conectores').innerHTML = [...E.catalogo, ...extra].map((c) => `<label class="cx-check"><input type="checkbox" name="conectores" value="${esc(c.id)}"${marcados.has(c.id) ? ' checked' : ''} /> ${esc(c.nombre)}</label>`).join('')
  tarForm.activa.checked = t ? t.activa : true
  tarForm.nota.value = t?.nota ?? ''
  $('#cx-tarea-borrar')?.remove()
  if (t) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'btn-ghost cx-borrar'
    b.id = 'cx-tarea-borrar'
    b.textContent = 'Eliminar tarea'
    b.addEventListener('click', () => conBoton(b, $('#cx-tarea-err'), async () => { await enviar('eliminar_tarea', { id: t.id }); cerrar(tarDrawer) }))
    tarForm.querySelector('.drawer-actions [data-close]').after(b)
  }
  tarDrawer.hidden = false
  tarForm.nombre.focus()
}
tarForm.addEventListener('submit', (ev) => {
  ev.preventDefault()
  const f = tarForm
  const conectores = $$('input[name="conectores"]:checked', f).map((x) => x.value)
  conBoton(f.querySelector('.btn-primary'), $('#cx-tarea-err'), async () => {
    await enviar('guardar_tarea', { id: f.id.value, nombre: f.nombre.value, persona: f.persona.value, horario: f.horario.value, conectores, activa: f.activa.checked, nota: f.nota.value })
    cerrar(tarDrawer)
  })
})
$('#cx-nueva-tarea').addEventListener('click', () => abrirTarea())

// Botón de eliminar en el registro, solo al editar.
function botonBorrarRegistro(r) {
  $('#cx-registro-borrar')?.remove()
  if (!r) return
  const b = document.createElement('button')
  b.type = 'button'
  b.className = 'btn-ghost cx-borrar'
  b.id = 'cx-registro-borrar'
  b.textContent = 'Eliminar registro'
  b.title = 'Solo para registros hechos por error. Si ya no se usa, márquelo como retirado.'
  b.addEventListener('click', () => conBoton(b, $('#cx-registro-err'), async () => { await enviar('eliminar_registro', { id: r.id }); cerrar(regDrawer) }))
  regForm.querySelector('.drawer-actions [data-close]').after(b)
}

/* ---------- Clics en las listas ---------- */
document.addEventListener('click', (e) => {
  const probar = e.target.closest('[data-probar]')
  if (probar) {
    const id = probar.dataset.probar
    const err = $(`[data-probar-err="${id}"]`)
    probar.textContent = 'Probando…'
    conBoton(probar, err, async () => {
      const r = await enviar('probar', { id })
      if (r && !r.ok) $(`[data-probar-err="${id}"]`).textContent = 'Falló: revise el detalle arriba.'
    }).finally(() => { if (document.contains(probar)) probar.textContent = 'Probar ahora' })
    return
  }
  const verificar = e.target.closest('[data-verificar]')
  if (verificar) {
    conBoton(verificar, null, () => enviar('verificar_registro', { id: Number(verificar.dataset.verificar) }).catch((x) => alertaSuave(x.message)))
    return
  }
  const er = e.target.closest('[data-editar-registro]')
  if (er) {
    const r = E.registros.find((x) => x.id === Number(er.dataset.editarRegistro))
    abrirRegistro(r)
    botonBorrarRegistro(r)
    return
  }
  const et = e.target.closest('[data-editar-tarea]')
  if (et) abrirTarea(E.tareas.find((x) => x.id === Number(et.dataset.editarTarea)))
})
$('#cx-nuevo-registro').addEventListener('click', () => botonBorrarRegistro(null))

// Aviso no bloqueante (nada de alert()).
function alertaSuave(msg) {
  const d = document.createElement('div')
  d.className = 'cx-toast'
  d.textContent = msg
  document.body.append(d)
  setTimeout(() => d.remove(), 5000)
}

render()
