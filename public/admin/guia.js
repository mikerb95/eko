// Guía paso a paso del panel (pedido del 2026-12-03, a partir de la de antidoto). El botón "Guía del
// panel" del menú lateral, o el botón de ayuda (?) junto al título de una pantalla, abre la lista
// de recorridos. Al elegir uno, un globo acompaña a la persona pantalla por pantalla, ilumina lo
// que toca usar y avanza solo cuando ella hace lo que se le pidió. No bloquea nada: la página se
// sigue usando normal mientras la guía está abierta.
//
// Datos: src/lib/guias.ts (llegan en window.__GUIAS__ ya filtrados por rol). Lógica pura:
// guia-logica.js. El avance es de cada persona y vive en localStorage.
import { esc } from './comun.js'
import { enLugar, pasoInicial, resolverPaso, queFalta, enlacePaso, sugerida, guiasDeAqui, etiquetaBoton, leerEstado, conector, ubicarGlobo } from './guia-logica.js'
import { escena } from './guia-escenas.js'

const D = window.__GUIAS__
if (D && D.guias && D.guias.length) iniciar(D)

function iniciar({ guias, usuario }) {
  const CLAVE = 'eko-guia:' + usuario
  const LLEVAR = 'eko-guia-llevar'
  const movimientoReducido = () => matchMedia('(prefers-reduced-motion: reduce)').matches

  /* ---------------------------------------------------------- estado */
  let memoria = null
  const estado = () => {
    if (!memoria) { try { memoria = leerEstado(localStorage.getItem(CLAVE)) } catch { memoria = leerEstado(null) } }
    return memoria
  }
  function guardar(nuevo) {
    memoria = nuevo
    try { localStorage.setItem(CLAVE, JSON.stringify(nuevo)) } catch { /* sin almacenamiento: queda en memoria */ }
    pintarLanzador()
  }
  const empezarGuia = (id, paso) => guardar({ ...estado(), activa: { id, paso, dir: 1 }, visto: true })
  const irAPaso = (paso, dir) => { const s = estado(); if (s.activa && s.activa.paso !== paso) guardar({ ...s, activa: { ...s.activa, paso, dir } }) }
  function terminar(marcar) {
    const s = estado()
    const hechas = marcar && s.activa && !s.hechas.includes(s.activa.id) ? [...s.hechas, s.activa.id] : s.hechas
    guardar({ ...s, activa: null, hechas })
  }
  window.addEventListener('storage', (e) => { if (e.key === CLAVE) { memoria = null; pintarLanzador() } })

  /* ---------------------------------------------------------- dónde está la persona */
  const visible = (sel) => {
    if (!sel) return null
    let lista
    try { lista = document.querySelectorAll(sel) } catch { return null }
    for (const el of lista) { const r = el.getBoundingClientRect(); if (r.width > 0 && r.height > 0) return el }
    return null
  }
  const panelAbierto = () => { const d = [...document.querySelectorAll('.drawer')].filter((x) => !x.hidden); return d.length ? d[d.length - 1] : null }
  const lugar = () => ({
    pagina: location.pathname.replace(/\/+$/, '') || '/',
    tab: document.querySelector('.subtabs .subtab.is-active[data-tab]')?.dataset.tab ?? null,
    panel: panelAbierto()?.id ?? null,
  })

  /** Lleva a la persona al paso: página, panel encima, pestaña y panel del paso, en ese orden. */
  function llevar(paso, intentos = 4) {
    const falta = queFalta(paso, lugar())
    if (!falta || intentos <= 0) return
    if (falta === 'pagina') {
      try { sessionStorage.setItem(LLEVAR, '1') } catch { /* igual navega */ }
      location.href = enlacePaso(paso)
      return
    }
    if (falta === 'cerrar') panelAbierto()?.querySelector('[data-close].x, button[data-close]')?.click()
    else if (falta === 'tab') document.querySelector(`.subtab[data-tab="${paso.tab}"]`)?.click()
    else if (falta === 'abrir') { const b = visible(paso.abrir); if (!b) return; b.click() }
    requestAnimationFrame(() => setTimeout(() => llevar(paso, intentos - 1), 60))
  }

  /* ---------------------------------------------------------- botón del menú */
  const lanzador = document.getElementById('guia-lanzador')
  function anillo(hechas, total, r = 16, grosor = 2.6) {
    const len = 2 * Math.PI * r
    return `<svg class="guia-anillo" viewBox="0 0 36 36" aria-hidden="true">
      <circle cx="18" cy="18" r="${r}" fill="none" stroke="currentColor" stroke-opacity=".18" stroke-width="${grosor}"/>
      ${hechas ? `<circle cx="18" cy="18" r="${r}" fill="none" stroke="#1f8a8a" stroke-width="${grosor}" stroke-linecap="round" stroke-dasharray="${(len * hechas) / Math.max(1, total)} ${len}" transform="rotate(-90 18 18)"/>` : ''}
      <path d="M13.6 14.3a4.6 4.6 0 1 1 6.4 4.2c-1.2.6-2 1.5-2 2.9v.8" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="18" cy="26.6" r="1.8" fill="currentColor"/></svg>`
  }
  function pintarLanzador() {
    if (!lanzador) return
    const s = estado()
    const n = guias.filter((g) => s.hechas.includes(g.id)).length
    lanzador.hidden = false
    lanzador.setAttribute('aria-label', `Guía paso a paso: ${n} de ${guias.length} hechas`)
    lanzador.innerHTML = `${anillo(n, guias.length)}<span class="lbl">Guía del panel</span>${s.visto ? `<span class="guia-n">${n} de ${guias.length}</span>` : '<span class="guia-nuevo">Nuevo</span>'}`
  }
  pintarLanzador()
  lanzador?.addEventListener('click', () => abrirPanel(null))
  document.addEventListener('click', (e) => { if (e.target.closest('[data-guia-ayuda]')) abrirPanel(lugar()) })

  /* ---------------------------------------------------------- panel con la lista */
  let panel = null
  let quienAbrio = null
  function abrirPanel(desde) {
    cerrarPanel(false)
    quienAbrio = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (!estado().visto) guardar({ ...estado(), visto: true })
    const aqui = desde ? guiasDeAqui(guias, desde) : []
    let todas = aqui.length === 0
    panel = document.createElement('div')
    panel.className = 'guia-fondo'
    const pintar = () => {
      const s = estado()
      const hechas = guias.filter((g) => s.hechas.includes(g.id)).length
      const activa = s.activa?.id ?? null
      const sug = sugerida(guias, s.hechas, activa)
      const lista = todas ? guias : aqui
      panel.innerHTML = `
        <div class="guia-panel" role="dialog" aria-modal="true" aria-labelledby="guia-titulo">
          <div class="guia-panel-cab">
            <div><h2 id="guia-titulo">Guía paso a paso</h2>
              <p>${todas ? 'Elija qué quiere hacer. Lo llevamos a cada pantalla y le mostramos dónde tocar.' : aqui.length === 1 ? 'Esta es la guía que pasa por esta pantalla. Le mostramos dónde tocar, paso a paso.' : 'Estas son las guías que pasan por esta pantalla. Le mostramos dónde tocar, paso a paso.'}</p></div>
            <button type="button" class="guia-x" data-guia-cerrar aria-label="Cerrar la guía">×</button>
          </div>
          <div class="guia-avance">
            ${anilloGrande(hechas, guias.length)}
            <div><b>${hechas === guias.length ? 'Hizo todas las guías' : hechas ? `Va bien: ${hechas} de ${guias.length} guías` : `${guias.length} guías cortas`}</b>
              <small>${sug ? `Le sugerimos seguir con «${esc(sug.titulo)}».` : hechas === guias.length ? 'Puede repetir cualquiera cuando quiera.' : 'Retome la que tiene en curso.'}</small></div>
            <span class="guia-brillo" aria-hidden="true"></span>
          </div>
          <ol class="guia-lista">
            ${lista.map((g) => {
              const i = guias.indexOf(g)
              const hecha = s.hechas.includes(g.id)
              const enCurso = activa === g.id
              const esSug = sug?.id === g.id
              return `<li><button type="button" class="guia-item${esSug ? ' es-sug' : ''}" data-guia="${esc(g.id)}" style="animation-delay:${Math.min(i, 8) * 40}ms"${enCurso ? ' aria-current="step"' : ''}>
                <span class="guia-ico${hecha ? ' hecha' : ''}" aria-hidden="true">${hecha ? '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' : icono(g.icono)}</span>
                <span class="guia-item-txt"><b>${esc(g.titulo)}</b><span>${esc(g.resumen)}</span>
                  <small>${g.pasos.length} pasos${enCurso ? ' · en curso' : hecha ? ' · hecha' : esSug ? ' · sugerida' : ''}</small></span>
                <span class="guia-ir" aria-hidden="true">${enCurso ? 'Seguir' : hecha ? 'Repetir' : 'Empezar'}${esSug ? '<svg class="guia-empuje" viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' : ''}</span>
              </button></li>`
            }).join('')}
          </ol>
          ${todas ? '' : `<button type="button" class="guia-todas" data-guia-todas>Ver las ${guias.length} guías del panel</button>`}
        </div>`
    }
    pintar()
    panel.addEventListener('click', (e) => {
      if (e.target === panel || e.target.closest('[data-guia-cerrar]')) return cerrarPanel(true)
      if (e.target.closest('[data-guia-todas]')) { todas = true; pintar(); panel.querySelector('.guia-item')?.focus(); return }
      const b = e.target.closest('[data-guia]')
      if (b) { const g = guias.find((x) => x.id === b.dataset.guia); if (g) empezar(g) }
    })
    document.body.append(panel)
    const primero = panel.querySelector('.guia-item') || panel.querySelector('button')
    primero?.focus()
  }
  function cerrarPanel(devolverFoco) {
    if (!panel) return
    panel.remove()
    panel = null
    if (devolverFoco) (quienAbrio?.isConnected ? quienAbrio : lanzador)?.focus()
  }
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return
    if (sello) { e.stopImmediatePropagation(); cerrarSello() } else if (panel) { e.stopImmediatePropagation(); cerrarPanel(true) }
  }, true)

  function empezar(g) {
    const i = pasoInicial(g, lugar())
    empezarGuia(g.id, i)
    cerrarPanel(false)
    const falta = queFalta(g.pasos[i], lugar())
    if (falta && falta !== 'abrir') llevar(g.pasos[i])
    arrancarBucle()
  }

  function anilloGrande(hechas, total) {
    return `<svg class="guia-anillo-g" width="52" height="52" viewBox="0 0 52 52" aria-hidden="true">
      <circle cx="26" cy="26" r="21" fill="none" stroke="#33403b" stroke-width="5"/>
      ${hechas ? `<circle class="guia-arco" cx="26" cy="26" r="21" fill="none" stroke="#5fc7b8" stroke-width="5" stroke-linecap="round" pathLength="1" stroke-dasharray="${hechas / Math.max(1, total)} 1" transform="rotate(-90 26 26)"/>` : ''}
      <text x="26" y="31" text-anchor="middle" fill="#fff" font-size="14" font-weight="700">${hechas}/${total}</text></svg>`
  }

  /* ---------------------------------------------------------- globo de cada paso */
  let montado = null // { clave, guia, i, nodos..., esperaTimer, saltoTimer, desplazado }
  let bucle = 0
  const capa = document.createElement('div')
  capa.className = 'guia-capa'
  document.body.append(capa)

  function arrancarBucle() { if (!bucle) bucle = requestAnimationFrame(tick) }
  function desmontar() {
    if (!montado) return
    clearTimeout(montado.esperaTimer); clearTimeout(montado.saltoTimer)
    capa.innerHTML = ''
    montado = null
  }

  function montar(guia, i) {
    desmontar()
    const paso = guia.pasos[i]
    const total = guia.pasos.length
    const ultimo = i === total - 1
    const estrecho = innerWidth < 640
    capa.innerHTML = `
      <div class="guia-foco" hidden><span class="esq tl"></span><span class="esq tr"></span><span class="esq bl"></span><span class="esq br"></span></div>
      <svg class="guia-trazo" hidden aria-hidden="true"><path pathLength="1"/><circle r="5"/></svg>
      <span class="guia-corredor" hidden aria-hidden="true"></span>
      <span class="guia-toque" hidden aria-hidden="true"></span>
      <svg class="guia-fantasma" hidden width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 3l14 8-6 1.6L10 19z" fill="#1a1f1d" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>
      <section class="guia-globo" role="dialog" aria-modal="false" aria-labelledby="guia-paso" aria-live="polite">
        <div class="guia-globo-cab"><span>${esc(guia.titulo)} · Paso ${i + 1} de ${total}</span><button type="button" class="guia-x" data-salir aria-label="Salir de la guía">×</button></div>
        <div class="guia-tramos" aria-hidden="true">${guia.pasos.map((_, k) => `<span class="${k < i ? 'hecho' : ''}">${k === i ? '<i></i>' : ''}</span>`).join('')}</div>
        ${!estrecho || innerHeight >= 700 ? escena(paso.escena, { etiqueta: etiquetaBoton(paso.texto), ejemplo: paso.ejemplo }) : ''}
        <h3 id="guia-paso">${esc(paso.titulo)}</h3>
        <p class="guia-texto">${esc(paso.texto)}</p>
        <div class="guia-lejos" hidden></div>
        <p class="guia-pista" hidden></p>
        <div class="guia-pie"><button type="button" class="guia-atras" data-atras ${i === 0 ? 'disabled' : ''}>Atrás</button><button type="button" class="guia-sig" data-sig>${ultimo ? 'Terminar' : 'Siguiente'}</button></div>
      </section>`
    const q = (s) => capa.querySelector(s)
    montado = {
      clave: guia.id + ':' + i, guia, i, paso,
      foco: q('.guia-foco'), trazo: q('.guia-trazo'), corredor: q('.guia-corredor'), toque: q('.guia-toque'), fantasma: q('.guia-fantasma'),
      globo: q('.guia-globo'), lejos: q('.guia-lejos'), pista: q('.guia-pista'),
      faltaPintada: undefined, geo: '', desplazado: false, faltaDesde: 0, esperaTimer: 0, saltoTimer: 0,
    }
    const siguiente = () => (ultimo ? terminarGuia() : irAPaso(i + 1, 1))
    q('[data-sig]').addEventListener('click', siguiente)
    q('[data-atras]').addEventListener('click', () => irAPaso(i - 1, -1))
    q('[data-salir]').addEventListener('click', () => { terminar(false); desmontar() })
    montado.lejos.addEventListener('click', (e) => { if (e.target.closest('[data-llevar]')) llevar(paso) })
  }

  function terminarGuia() {
    const id = estado().activa?.id
    terminar(true)
    desmontar()
    if (id) mostrarSello(id)
  }

  function pintarLejos(m, falta) {
    if (m.faltaPintada === falta) return
    m.faltaPintada = falta
    const p = m.paso
    let html = ''
    if (falta === 'pagina') html = `<span>Este paso es en otra pantalla.</span><button type="button" class="guia-llevar" data-llevar>Llévame</button>`
    else if (falta === 'cerrar') html = `<span>Hay un panel abierto encima.</span><button type="button" class="guia-llevar" data-llevar>${p.tab && !p.panel ? 'Cerrarlo y seguir' : 'Llévame'}</button>`
    else if (falta === 'tab') html = `<span>Este paso es en otra pestaña.</span><button type="button" class="guia-llevar" data-llevar>Llévame</button>`
    else if (falta === 'abrir') html = visible(p.abrir) ? `<span>Este paso es en un panel lateral.</span><button type="button" class="guia-llevar" data-llevar>Ábralo</button>` : `<span>${esc(p.comoLlegar || 'Este paso es en un panel lateral.')}</span>`
    m.lejos.innerHTML = html
    m.lejos.hidden = !html
  }

  function tick() {
    bucle = 0
    const s = estado()
    if (!s.activa) { desmontar(); return }
    const guia = guias.find((g) => g.id === s.activa.id)
    if (!guia) { terminar(false); desmontar(); return }
    const l = lugar()
    const guardado = Math.min(s.activa.paso, guia.pasos.length - 1)
    const i = resolverPaso(guia, guardado, l)
    if (i !== s.activa.paso) irAPaso(i, 1)
    if (!montado || montado.clave !== guia.id + ':' + i) montar(guia, i)
    const m = montado
    const paso = m.paso
    const aqui = enLugar(paso, l)
    const falta = aqui ? null : queFalta(paso, l)
    pintarLejos(m, falta)

    const el = aqui && paso.objetivo ? visible(paso.objetivo) : null
    // Un elemento que no aparece: la pantalla puede estar cargando, o el paso no aplica.
    const sinEl = aqui && !!paso.objetivo && !el
    if (sinEl && !m.faltaDesde) {
      m.faltaDesde = Date.now()
      m.esperaTimer = setTimeout(() => {
        m.pista.hidden = false
        m.pista.textContent = paso.opcional ? 'Esto no aplica aquí: pasamos al siguiente.' : paso.comoLlegar || 'No lo vemos en esta pantalla todavía. Si la página sigue cargando, espere un momento.'
      }, 1500)
      if (paso.opcional) {
        m.saltoTimer = setTimeout(() => {
          const sig = m.i + (estado().activa?.dir || 1)
          if (sig >= m.guia.pasos.length) terminarGuia()
          else irAPaso(Math.max(0, sig), sig < 0 ? 1 : estado().activa?.dir || 1)
        }, 2700)
      }
    } else if (!sinEl && m.faltaDesde) {
      clearTimeout(m.esperaTimer); clearTimeout(m.saltoTimer)
      m.faltaDesde = 0
      m.pista.hidden = true
    }

    ubicar(m, el)
    bucle = requestAnimationFrame(tick)
  }

  function ubicar(m, el) {
    const vw = innerWidth, vh = innerHeight
    let caja = null
    if (el) {
      const r = el.getBoundingClientRect()
      if (!m.desplazado) {
        m.desplazado = true
        if (r.top < 90 || r.top + Math.min(r.height, 320) > vh - 90) el.scrollIntoView({ block: 'center', behavior: movimientoReducido() ? 'auto' : 'smooth' })
      }
      const P = 6
      caja = { top: r.top - P, left: r.left - P, width: r.width + P * 2, height: r.height + P * 2 }
    }
    const alto = m.globo.offsetHeight
    const geo = caja ? `${Math.round(caja.top)},${Math.round(caja.left)},${Math.round(caja.width)},${Math.round(caja.height)},${alto},${vw},${vh}` : `no,${alto},${vw},${vh}`
    if (geo === m.geo) return
    m.geo = geo
    const lugarG = ubicarGlobo(caja, alto, vw, vh)
    const g = m.globo.style
    for (const k of ['top', 'bottom', 'left', 'right', 'width']) g[k] = lugarG[k] == null ? '' : lugarG[k] + 'px'
    m.foco.hidden = !caja
    if (caja) Object.assign(m.foco.style, { top: caja.top + 'px', left: caja.left + 'px', width: caja.width + 'px', height: caja.height + 'px' })
    // Trazo del globo al elemento y cursor de muestra que va a tocarlo.
    const ancho = lugarG.width ?? vw - 24
    const rect = { left: lugarG.left, top: lugarG.top ?? vh - (lugarG.bottom ?? 0) - alto, width: ancho, height: alto }
    const t = caja ? conector(caja, rect) : null
    m.trazo.hidden = m.corredor.hidden = !t
    if (t) {
      m.trazo.setAttribute('viewBox', `0 0 ${vw} ${vh}`)
      m.trazo.setAttribute('width', vw); m.trazo.setAttribute('height', vh)
      m.trazo.querySelector('path').setAttribute('d', t.d)
      const c = m.trazo.querySelector('circle'); c.setAttribute('cx', t.bx); c.setAttribute('cy', t.by)
      m.corredor.style.offsetPath = `path('${t.d}')`
    }
    const toca = m.paso.tocar && caja && el
    m.fantasma.hidden = m.toque.hidden = !toca
    if (toca) {
      const r = el.getBoundingClientRect()
      const vars = { '--fx': `${t ? t.ax : rect.left + ancho / 2}px`, '--fy': `${t ? t.ay : rect.top}px`, '--tx': `${r.left + r.width / 2}px`, '--ty': `${r.top + r.height / 2}px` }
      for (const [k, v] of Object.entries(vars)) { m.fantasma.style.setProperty(k, v); m.toque.style.setProperty(k, v) }
    }
  }

  // Al cambiar el tamaño de la ventana se recalcula todo el globo (escena incluida).
  addEventListener('resize', () => { if (montado) { const { guia, i } = montado; montar(guia, i) } })

  /* ---------------------------------------------------------- sello al terminar */
  let sello = null
  function mostrarSello(id) {
    const g = guias.find((x) => x.id === id)
    if (!g) return
    const s = estado()
    const hechas = guias.filter((x) => s.hechas.includes(x.id)).length
    const prox = guias.find((x) => !s.hechas.includes(x.id)) || null
    const pct = (hechas / guias.length) * 100
    const antes = (Math.max(0, hechas - 1) / guias.length) * 100
    sello = document.createElement('div')
    sello.className = 'guia-sello-fondo'
    sello.innerHTML = `
      <div class="guia-sello" role="dialog" aria-modal="true" aria-labelledby="guia-hecha">
        <div class="guia-sello-top" aria-hidden="true">
          <svg class="guia-guilloche" viewBox="0 0 200 200" width="520" height="520"><g fill="none" stroke="#5fc7b8" stroke-width=".45">${Array.from({ length: 9 }, (_, k) => `<ellipse cx="100" cy="100" rx="92" ry="38" transform="rotate(${k * 20} 100 100)"/>`).join('')}</g></svg>
          <span class="guia-tinta"></span>
          <div class="guia-estampa"><svg width="34" height="34" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg><b>GUÍA HECHA</b><small>${g.pasos.length} DE ${g.pasos.length} PASOS</small></div>
        </div>
        <div class="guia-perf" aria-hidden="true"></div>
        <div class="guia-sello-cuerpo">
          <h2 id="guia-hecha">${esc(g.titulo)}: lista</h2>
          <p>${prox ? 'Ya sabe hacerlo. Cuando quiera, siga con la próxima guía.' : 'Terminó todas las guías del panel. Puede repetir cualquiera desde el botón de ayuda.'}</p>
          <div class="guia-sello-avance"><span class="guia-fichas" aria-hidden="true"><span>${hechas}</span><i>/</i><span class="quieta">${guias.length}</span></span>
            <span class="guia-barra" aria-hidden="true"><span style="width:${pct}%;--desde:${antes}%"></span></span><span>guías hechas</span></div>
          <div class="guia-sello-acciones">
            ${prox ? `<button type="button" class="btn-primary" data-prox="${esc(prox.id)}">Siguiente: ${esc(prox.titulo)}</button>` : ''}
            <button type="button" class="btn-ghost" data-volver>${prox ? 'Volver al panel' : 'Cerrar'}</button>
          </div>
        </div>
      </div>`
    sello.addEventListener('click', (e) => {
      if (e.target === sello || e.target.closest('[data-volver]')) return cerrarSello()
      const b = e.target.closest('[data-prox]')
      if (b) { const n = guias.find((x) => x.id === b.dataset.prox); cerrarSello(); if (n) empezar(n) }
    })
    document.body.append(sello)
    sello.querySelector('button')?.focus()
  }
  function cerrarSello() { sello?.remove(); sello = null; lanzador?.focus() }

  /* ---------------------------------------------------------- arranque */
  if (estado().activa) arrancarBucle()
  let llegando = false
  try { llegando = sessionStorage.getItem(LLEVAR) === '1'; sessionStorage.removeItem(LLEVAR) } catch { /* nada */ }
  if (llegando && estado().activa) {
    // Venía de otra página con «Llévame»: termina de llegar (pestaña y panel) cuando la página pintó.
    setTimeout(() => {
      const s = estado()
      const g = guias.find((x) => x.id === s.activa?.id)
      if (g) llevar(g.pasos[Math.min(s.activa.paso, g.pasos.length - 1)])
    }, 250)
  }
  // Por si otra parte del panel quiere abrirla (enlaces de ayuda futuros).
  window.EKO_GUIA = { abrir: () => abrirPanel(null) }
}

/* ---------------------------------------------------------- íconos de las guías */
function icono(id) {
  const t = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`
  const acento = 'stroke="#5fc7b8"'
  const I = {
    ajustes: `<circle cx="12" cy="12" r="3" ${acento}/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8"/>`,
    calendario: `<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/><path d="M8.5 14l2.2 2.2 4.8-4.4" ${acento}/>`,
    impuesto: `<path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10.5a.5.5 0 0 1-.5-.5V4a.5.5 0 0 1 .5-.5z"/><path d="M14 3.5V8h4"/><path d="M9.5 16.5l5-5M10 11.8h.01M14.2 16.2h.01" ${acento}/>`,
    pago: `<rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M3 10h18"/><path d="M7 14.5h4" ${acento}/>`,
    documento: `<path d="M7 3.5h7l4 4V20.5H6V3.5z"/><path d="M14 3.5V8h4"/><path d="M5 13.5h14" ${acento}/>`,
    proveedor: `<path d="M4 20V9l8-5 8 5v11"/><path d="M9.5 20v-6h5v6"/><path d="M4 20h16" ${acento}/>`,
    cuenta: `<path d="M7 7h11l-3-3M17 17H6l3 3"/><circle cx="12" cy="12" r="1.6" ${acento}/>`,
    escudo: `<path d="M12 3.5l7 2.8v5.3c0 4.3-3 7.6-7 8.9-4-1.3-7-4.6-7-8.9V6.3z"/><path d="M8.8 12.2l2.3 2.3 4.2-4.3" ${acento}/>`,
    tope: `<path d="M4 18h16"/><path d="M6 18v-5M10 18v-8M14 18V7" /><path d="M18 18V4" ${acento}/><path d="M3 9.5h18" ${acento} stroke-dasharray="2 2.5"/>`,
    siigo: `<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/><path d="M8.4 11.2l1.8 1.8 3.4-3.4" ${acento}/>`,
    correo: `<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3.5 7l8.5 6.2L20.5 7" ${acento}/>`,
    banco: `<path d="M3.5 9.5L12 4l8.5 5.5"/><path d="M5.5 10v7M10 10v7M14 10v7M18.5 10v7"/><path d="M3.5 20h17" ${acento}/>`,
  }
  return t(I[id] || I.documento)
}
