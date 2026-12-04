// Vista de Finanzas por secciones (pedido del 2026-12-04): en vez de 14 pestañas, 5 secciones
// por tarea y un Inicio que solo muestra lo que necesita atención. La ven todos los que entran
// al módulo (Mike lo corrigió el mismo día: una sola vista). Cada rol ve en el Inicio sus tareas:
// Finanzas lo que prepara y paga, Gerencia lo que aprueba. Admin y Gerencia tienen además la
// sección Configuración (ajustes, Siigo, Books y Siigo, terceros, resúmenes) y las tarjetas
// avanzadas (data-avanzado), que al rol finanzas no le aparecen.
//
// No reemplaza nada: las pestañas de siempre siguen en la página (ocultas) y finanzas.js las
// sigue manejando. Esta vista agrupa sus paneles, esconde lo avanzado (data-avanzado) y pinta
// el Inicio con el mismo estado. Las guías paso a paso tocan las pestañas viejas y aquí se
// traducen al grupo que corresponde.
import { $, $$, esc } from './comun.js'

const F = window.FIN
if (F) iniciar()

function iniciar() {
  const E = () => F.estado()
  const pesos = F.pesos

  const configura = !!E().puede?.configurar
  const GRUPOS = {
    inicio: ['inicio'],
    impuestos: ['calendario', 'pagos', 'documentos'],
    proveedores: ['ppagos', 'recibidas'],
    bancos: ['gastos', 'conciliacion', 'flujo', 'provisiones'],
    revisiones: ['dian', 'soportes'],
    ...(configura ? { config: ['ajustes', 'proveedores', 'bookssiigo', 'terceros', 'resumenes'] } : {}),
  }
  const TITULOS = {
    calendario: 'Calendario de impuestos',
    pagos: 'Pagos de impuestos',
    documentos: '¿Le llegó un documento de la DIAN o de Hacienda?',
    ppagos: 'Pagos a proveedores',
    recibidas: 'Facturas que llegaron',
    gastos: 'Gastos bancarios',
    provisiones: 'Caja y pagos a los trabajadores',
    conciliacion: 'Conciliación bancaria',
    flujo: 'Flujo de caja',
    dian: 'DIAN contra Siigo',
    soportes: 'Soportes del mes',
    ajustes: 'Ajustes',
    proveedores: 'Siigo',
    bookssiigo: 'Books y Siigo',
    terceros: 'Terceros de Books a Siigo',
    resumenes: 'Resúmenes y bitácora',
  }
  const grupoDe = (tab) => Object.keys(GRUPOS).find((g) => GRUPOS[g].includes(tab)) || null

  document.body.classList.add('fin-simple')
  if (!configura) document.body.classList.add('fin-basica')
  const nav = $('#fin-nav-simple')
  nav.hidden = false
  for (const [tab, t] of Object.entries(TITULOS)) {
    const p = $('#panel-' + tab)
    if (p && !p.querySelector(':scope > .fs-titulo')) p.insertAdjacentHTML('afterbegin', `<h3 class="fs-titulo">${esc(t)}</h3>`)
  }

  let actual = 'inicio'
  function mostrar(tab) {
    const g = grupoDe(tab)
    const ids = g ? GRUPOS[g] : [tab]
    actual = g || tab
    $$('.panel').forEach((p) => p.classList.toggle('en-grupo', ids.includes(p.id.replace('panel-', ''))))
    $$('[data-grupo]', nav).forEach((b) => {
      const on = b.dataset.grupo === g
      b.classList.toggle('is-active', on)
      if (on) b.setAttribute('aria-current', 'page')
      else b.removeAttribute('aria-current')
    })
    // En Inicio ninguna pestaña vieja queda activa: así la guía sabe que debe llevar a la suya.
    if (actual === 'inicio') { $$('.subtabs .subtab').forEach((x) => x.classList.remove('is-active')); pintarInicio() }
    else cuentas(tareas())
  }
  window.FIN_SIMPLE = mostrar
  nav.addEventListener('click', (e) => {
    const b = e.target.closest('[data-grupo]')
    if (!b) return
    const g = b.dataset.grupo
    if (g === 'inicio') mostrar('inicio')
    else F.irA(GRUPOS[g][0])
    window.scrollTo({ top: 0, behavior: 'smooth' })
  })

  /* ---------- Cuántas cosas hay por sección ---------- */
  function tareas() {
    const e = E()
    const t = []
    const prepara = !!e.puede?.preparar
    const aprueba = !!e.puede?.aprobar
    const ACCION = { pendiente: 'Preparar borrador', borrador_listo: 'Revisar borrador', revisado: 'Preparar pago', aprobado: 'Pagar', pagado: 'Subir el acuse', presentado: 'Ver' }
    for (const o of e.obligaciones) {
      if (o.nivel !== 'vencida' && o.nivel !== 'urgente') continue
      const valor = o.valor_borrador ? ` · ${pesos(o.valor_borrador)}` : ''
      t.push({
        grupo: 'impuestos', tono: 'rojo', prio: o.nivel === 'vencida' ? 0 : 1, icono: 'reloj',
        titulo: `${o.concepto}${o.periodo ? ' ' + o.periodo : ''}`,
        sub: `${o.nivel === 'vencida' ? 'Venció' : 'Vence'} el ${fechaLarga(o.vence)}${valor} · ${o.plazo}`,
        boton: ACCION[o.estado] || 'Abrir', ir: () => { F.irA('calendario'); F.abrirOb(o.id) },
      })
    }
    for (const p of e.pagos) {
      if (aprueba && p.estado === 'por_aprobar' && p.preparado_por !== e.sesion.usuario) t.push({ grupo: 'impuestos', tono: 'azul', prio: 2, icono: 'aprobar', titulo: `Pago por aprobar: ${p.obligacion?.concepto || 'impuesto'}`, sub: `${p.preparadoNombre || 'Finanzas'} lo preparó · ${pesos(p.valor)} · revise el control y apruébelo`, boton: 'Revisar', ir: () => { F.irA('pagos'); F.abrirPago(p.id) } })
      if (prepara && p.estado === 'aprobado') t.push({ grupo: 'impuestos', tono: 'azul', prio: 2, icono: 'banco', titulo: `Pago aprobado: ${p.obligacion?.concepto || 'impuesto'}`, sub: `Gerencia lo aprobó · ${pesos(p.valor)} · páguelo en el portal y regístrelo`, boton: 'Pagar', ir: () => { F.irA('pagos'); F.abrirPago(p.id) } })
      if (p.estado === 'rechazado' && p.preparado_por === e.sesion.usuario) t.push({ grupo: 'impuestos', tono: 'naranja', prio: 3, icono: 'atras', titulo: `Gerencia devolvió un pago: ${p.obligacion?.concepto || 'impuesto'}`, sub: 'Lea el motivo, corríjalo y vuelva a enviarlo', boton: 'Ver motivo', ir: () => { F.irA('pagos'); F.abrirPago(p.id) } })
    }
    for (const p of e.proveedoresPago?.pagos || []) {
      const prov = p.proveedor?.nombre || 'proveedor'
      if (aprueba && p.estado === 'por_aprobar') t.push({ grupo: 'proveedores', tono: 'azul', prio: 2, icono: 'aprobar', titulo: `Pago a ${prov} por aprobar`, sub: `${p.preparadoNombre || 'Finanzas'} lo preparó · ${pesos(p.valor)}`, boton: 'Revisar', ir: () => F.irA('ppagos') })
      if (prepara && p.estado === 'aprobado') t.push({ grupo: 'proveedores', tono: 'azul', prio: 2, icono: 'banco', titulo: `Pago a ${prov} listo`, sub: `Gerencia lo aprobó · ${pesos(p.valor)} · páguelo en el banco y regístrelo`, boton: 'Ver pago', ir: () => F.irA('ppagos') })
      if (p.estado === 'rechazado' && p.preparado_por === e.sesion.usuario) t.push({ grupo: 'proveedores', tono: 'naranja', prio: 3, icono: 'atras', titulo: `Gerencia devolvió el pago a ${prov}`, sub: `${pesos(p.valor)} · lea el motivo y corríjalo`, boton: 'Ver motivo', ir: () => F.irA('ppagos') })
    }
    const pp = e.proveedoresPago
    const porVerificar = pp?.puede?.verificar ? pp.proveedores.reduce((n, x) => n + (x.porVerificar || 0), 0) : 0
    if (porVerificar) t.push({ grupo: 'proveedores', tono: 'azul', prio: 2, icono: 'aprobar', titulo: `${porVerificar} cuenta${porVerificar === 1 ? '' : 's'} de proveedor por verificar`, sub: 'Compárela con el certificado bancario antes de que se le pueda pagar', boton: 'Verificar', ir: () => F.irA('ppagos') })
    const c = e.control
    const recibidas = c && prepara ? c.recibidas.filter((r) => r.estado === 'pendiente') : []
    if (recibidas.length) {
      const n = recibidas.length
      t.push({ grupo: 'proveedores', tono: 'naranja', prio: 4, icono: 'factura', titulo: `${n} factura${n === 1 ? '' : 's'} sin registrar en Siigo`, sub: 'Regístrelas en Books y en Siigo, y márquelas aquí', boton: 'Revisar', ir: () => F.irA('recibidas') })
    }
    const difs = c && prepara ? c.dian.diferencias.filter((d) => d.estado === 'abierta' || d.estado === 'en_revision') : []
    if (difs.length) {
      const n = difs.length
      t.push({ grupo: 'revisiones', tono: 'naranja', prio: 4, icono: 'lista', titulo: `${n} diferencia${n === 1 ? '' : 's'} entre la DIAN y Siigo`, sub: 'Resuélvalas antes de declarar', boton: 'Resolver', ir: () => F.irA('dian') })
    }
    const mes = e.hoy.slice(0, 7)
    const sinSoporte = e.soportesWd && prepara ? e.soportesWd.items.filter((i) => !i.enlace && i.fecha.slice(0, 7) === mes).length : 0
    if (sinSoporte) t.push({ grupo: 'revisiones', tono: 'naranja', prio: 5, icono: 'clip', titulo: `${sinSoporte} documento${sinSoporte === 1 ? '' : 's'} del mes sin soporte`, sub: 'Pegue el enlace del comprobante en WorkDrive', boton: 'Completar', ir: () => F.irA('soportes') })
    const conc = prepara ? e.caja?.conciliacion : null
    const sinPareja = conc ? (conc.movimientos || []).filter((m) => !m.conciliado).length : 0
    if (sinPareja) t.push({ grupo: 'bancos', tono: 'naranja', prio: 4, icono: 'banco', titulo: `${sinPareja} movimiento${sinPareja === 1 ? '' : 's'} del banco sin conciliar`, sub: 'Dígale al panel a qué pago o cobro corresponde cada uno', boton: 'Conciliar', ir: () => F.irA('conciliacion') })
    const sinBanco = conc ? (conc.registrosSinMov || []).length : 0
    if (sinBanco) t.push({ grupo: 'bancos', tono: 'naranja', prio: 4, icono: 'lista', titulo: `${sinBanco} pago${sinBanco === 1 ? '' : 's'} marcado${sinBanco === 1 ? '' : 's'} como pagado${sinBanco === 1 ? '' : 's'} que no aparece${sinBanco === 1 ? '' : 'n'} en el banco`, sub: 'Revise si salieron de verdad o si falta subir el extracto', boton: 'Revisar', ir: () => F.irA('conciliacion') })
    const caja = c?.provisiones?.caja
    if (caja && caja.alcanza === false) t.push({ grupo: 'bancos', tono: 'rojo', prio: 1, icono: 'caja', titulo: 'La caja no alcanza', sub: `Faltan ${pesos(-caja.diferencia)} para cubrir lo comprometido`, boton: 'Ver la caja', ir: () => F.irA('provisiones') })
    else if (prepara && caja && (caja.saldo == null || caja.saldoViejo)) t.push({ grupo: 'bancos', tono: 'naranja', prio: 5, icono: 'caja', titulo: caja.saldo == null ? 'Registre el saldo en bancos' : 'El saldo en bancos tiene más de una semana', sub: 'Con el saldo al día el panel le dice si alcanza la caja', boton: 'Registrar saldo', ir: () => F.irA('provisiones') })
    // Lo que falta configurar: solo lo ve quien puede arreglarlo.
    if (configura) {
      if (!e.obligaciones.length) t.push({ grupo: 'config', tono: 'naranja', prio: 3, icono: 'ajustes', titulo: 'Todavía no hay obligaciones en el calendario', sub: 'Cargue el calendario del año en Ajustes', boton: 'Cargar', ir: () => F.irA('ajustes') })
      if (!e.config?.confirmado) t.push({ grupo: 'config', tono: 'naranja', prio: 5, icono: 'ajustes', titulo: 'Las responsabilidades del RUT están por confirmar', sub: 'El calendario se armó con valores de arranque', boton: 'Revisar', ir: () => F.irA('ajustes') })
      if (!(e.cuentas || []).some((x) => x.activa)) t.push({ grupo: 'config', tono: 'naranja', prio: 5, icono: 'ajustes', titulo: 'No hay cuentas de origen autorizadas', sub: 'Sin ellas no se pueden preparar pagos de impuestos', boton: 'Autorizar', ir: () => F.irA('ajustes') })
    }
    if (e.sesion.rol === 'admin') {
      if (!e.entorno?.cron) t.push({ grupo: 'config', tono: 'naranja', prio: 6, icono: 'ajustes', titulo: 'Los avisos diarios no salen solos', sub: 'Falta la variable CRON_SECRET en Vercel', boton: 'Ver', ir: () => F.irA('resumenes') })
      if (!e.entorno?.correo) t.push({ grupo: 'config', tono: 'naranja', prio: 6, icono: 'ajustes', titulo: 'El correo no está configurado', sub: 'Falta RESEND_API_KEY: los avisos no se envían', boton: 'Ver', ir: () => F.irA('resumenes') })
    }
    return t.sort((a, b) => a.prio - b.prio)
  }

  function cuentas(ts) {
    for (const g of Object.keys(GRUPOS)) {
      const el = $(`[data-grupo="${g}"] .fs-cuenta`, nav)
      if (!el) continue
      const de = g === 'inicio' ? ts : ts.filter((x) => x.grupo === g)
      el.textContent = de.length
      el.hidden = !de.length
      el.classList.toggle('es-rojo', de.some((x) => x.tono === 'rojo'))
    }
  }

  /* ---------- Fechas ---------- */
  const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
  const aFecha = (iso) => { const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d) }
  const isoDe = (f) => `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`
  const fechaLarga = (iso) => { if (!/^\d{4}-\d{2}-\d{2}/.test(String(iso))) return 'sin fecha'; const f = aFecha(iso); return `${DIAS[f.getDay()]} ${f.getDate()} de ${MESES[f.getMonth()]}` }
  const millones = (n) => { const v = Math.abs(Number(n) || 0); return v >= 1e6 ? `$${(v / 1e6).toLocaleString('es-CO', { maximumFractionDigits: v >= 1e7 ? 1 : 2 })} M` : pesos(v) }

  /* ---------- Íconos ---------- */
  const IC = {
    reloj: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    banco: '<path d="M3 7h18v10H3zM3 11h18"/>',
    atras: '<path d="M9 14l-5-5 5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
    factura: '<path d="M7 3h7l5 5v13H7zM14 3v5h5"/>',
    lista: '<path d="M8 7h12M8 12h12M8 17h12M4 7h.01M4 12h.01M4 17h.01"/>',
    clip: '<path d="M21 11l-8.5 8.5a5 5 0 0 1-7-7L14 4a3.5 3.5 0 0 1 5 5l-8.5 8.5a2 2 0 0 1-3-3L15 7"/>',
    caja: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M7 15h3"/>',
    ok: '<path d="M5 12l5 5 9-10"/>',
    aprobar: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
    ajustes: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    subir: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  }
  const ico = (n, w = 20) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[n]}</svg>`

  /* ---------- Inicio ---------- */
  let acciones = []
  function pintarInicio() {
    const el = $('#panel-inicio')
    if (!el) return
    const e = E()
    const ts = tareas()
    cuentas(ts)
    acciones = ts.map((x) => x.ir)
    el.innerHTML = `
      ${heroHtml(ts)}
      <div class="fs-rejilla">
        ${calendarioHtml(e)}
        ${cajaHtml(e)}
        ${proveedoresHtml(e)}
        ${gastosHtml(e)}
      </div>`
  }
  $('#panel-inicio')?.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-accion]')
    if (b) { acciones[Number(b.dataset.accion)]?.(); return }
    const g = ev.target.closest('[data-ir-grupo]')
    if (g) F.irA(g.dataset.irGrupo)
  })

  function heroHtml(ts) {
    const n = ts.length
    const peor = ts.some((x) => x.tono === 'rojo') ? 'rojo' : ts.some((x) => x.tono === 'naranja') ? 'naranja' : n ? 'azul' : 'verde'
    const urgente = ts.find((x) => x.icono === 'reloj')
    const titulo = n === 0 ? 'Todo está al día' : n === 1 ? 'Hoy hay 1 cosa que necesita su atención' : `Hoy hay ${n} cosas que necesitan su atención`
    const sub = n === 0 ? 'No hay nada vencido ni por hacer. Los avisos le llegan al correo cuando algo se acerque.' : urgente ? `Lo más urgente: ${esc(urgente.titulo)}. ${esc(urgente.sub.split(' · ').pop())}.` : 'No hay impuestos vencidos ni por vencer esta semana.'
    const VISIBLES = 6
    const items = ts.slice(0, VISIBLES).map((x, i) => `
      <li class="fs-tarea t-${x.tono}">
        <span class="fs-tarea-ico">${ico(x.icono)}</span>
        <div class="fs-tarea-txt"><b>${esc(x.titulo)}</b><span>${esc(x.sub)}</span></div>
        <button type="button" class="${x.tono === 'rojo' ? 'fs-btn fs-btn-rojo' : 'fs-btn2'}" data-accion="${i}">${esc(x.boton)}</button>
      </li>`).join('')
    const resto = n > VISIBLES ? `<li class="fs-resto">Y ${n - VISIBLES} más en las secciones de arriba.</li>` : ''
    return `
      <section class="fs-card fs-hero">
        <div class="fs-hero-estado">
          <div class="fs-anillo a-${peor}">${n ? `<b>${n}</b><span>por hacer</span>` : ico('ok', 44)}</div>
          <h2>${esc(titulo)}</h2>
          <p>${sub}</p>
        </div>
        ${n ? `<ol class="fs-tareas">${items}${resto}</ol>` : ''}
      </section>`
  }

  function calendarioHtml(e) {
    const hoy = aFecha(e.hoy)
    const fin = new Date(hoy); fin.setDate(fin.getDate() + 29)
    const enRango = (iso) => /^\d{4}-\d{2}-\d{2}/.test(String(iso || '')) && iso >= e.hoy && iso <= isoDe(fin)
    const COLOR = { vencida: '#d8453a', urgente: '#d8453a', pronto: '#1f8a8a', al_dia: '#1f8a8a' }
    const eventos = []
    for (const o of e.obligaciones) if (o.nivel !== 'cerrada' && enRango(o.vence)) eventos.push({ fecha: o.vence, titulo: o.concepto, valor: o.valor_borrador, color: COLOR[o.nivel] || '#1f8a8a', plazo: o.plazo, rojo: o.nivel === 'urgente' })
    for (const x of e.control?.provisiones?.proximos || []) if (enRango(x.fecha)) eventos.push({ fecha: x.fecha, titulo: x.concepto, valor: x.valor, color: '#8b5cf6', plazo: '' })
    eventos.sort((a, b) => a.fecha.localeCompare(b.fecha))
    const LETRA = ['D', 'L', 'M', 'M', 'J', 'V', 'S']
    let dias = ''
    for (let i = 0; i < 30; i++) {
      const f = new Date(hoy); f.setDate(f.getDate() + i)
      const iso = isoDe(f)
      const ev = eventos.filter((x) => x.fecha === iso)
      const color = ev.find((x) => x.rojo)?.color || ev[0]?.color
      const finde = f.getDay() === 0 || f.getDay() === 6
      const titulo = ev.length ? ev.map((x) => x.titulo).join(', ') : ''
      dias += `<div class="fs-dia${i === 0 ? ' es-hoy' : finde ? ' es-finde' : ''}"${titulo ? ` title="${esc(titulo)}"` : ''}><span>${LETRA[f.getDay()]}</span><b>${f.getDate()}</b><i${color ? ` style="background:${color}"` : ''}></i></div>`
    }
    const lista = eventos.slice(0, 4).map((x) => `
      <li class="${x.rojo ? 'es-rojo' : x.color === '#8b5cf6' ? 'es-legal' : ''}">
        <span class="fs-ev-fecha">${esc(fechaLarga(x.fecha))}${x.plazo ? ' · ' + esc(x.plazo.toLowerCase()) : ''}</span>
        <b>${esc(x.titulo)}</b>
        <span class="fs-ev-valor">${x.valor ? esc(pesos(x.valor)) : 'Valor por definir'}</span>
      </li>`).join('')
    return `
      <section class="fs-card fs-ancha">
        <header class="fs-card-head"><h3>Lo que vence en los próximos 30 días</h3><button type="button" class="fs-btn2 fs-btn-sm" data-ir-grupo="calendario">Ver calendario</button></header>
        <div class="fs-dias-caja"><div class="fs-dias">${dias}</div></div>
        ${eventos.length ? `<ul class="fs-eventos">${lista}</ul>${eventos.length > 4 ? `<p class="fs-nota">Y ${eventos.length - 4} más en el calendario.</p>` : ''}` : '<p class="fs-nota">Nada vence en los próximos 30 días.</p>'}
      </section>`
  }

  function cajaHtml(e) {
    const pv = e.control?.provisiones
    const caja = pv?.caja
    if (!caja) return ''
    if (caja.saldo == null) {
      return `
        <section class="fs-card">
          <header class="fs-card-head"><h3>¿Alcanza la caja?</h3></header>
          <div class="fs-vacio">${ico('caja', 28)}<b>Falta el saldo en bancos</b><span>Escriba el saldo de hoy y el panel le dice si alcanza para lo comprometido.</span><button type="button" class="fs-btn" data-ir-grupo="provisiones">Registrar saldo</button></div>
        </section>`
    }
    const trabajadores = Number(pv.acumulado?.total) || 0
    const comprometido = (caja.compromisos || []).reduce((s, c) => s + (Number(c.valor) || 0), 0)
    const base = Math.max(caja.saldo, trabajadores + comprometido, 1)
    const pct = (v) => `${Math.max(0, (v / base) * 100).toFixed(1)}%`
    const libre = Math.max(0, caja.saldo - trabajadores - comprometido)
    const alcanza = caja.alcanza !== false
    return `
      <section class="fs-card">
        <header class="fs-card-head"><h3>¿Alcanza la caja?</h3></header>
        <div class="fs-respuesta ${alcanza ? 'si' : 'no'}"><span>${ico(alcanza ? 'ok' : 'reloj', 20)}</span><div><b>${alcanza ? 'Sí alcanza' : 'No alcanza'}</b><small>${alcanza ? `Le quedan ${esc(pesos(caja.diferencia))} libres` : `Faltan ${esc(pesos(-caja.diferencia))}`}</small></div></div>
        <div class="fs-barra" role="img" aria-label="Saldo en bancos repartido entre compromisos y lo libre">
          ${comprometido ? `<span style="width:${pct(comprometido)};background:#2f80c9"></span>` : ''}
          ${trabajadores ? `<span style="width:${pct(trabajadores)};background:#8b5cf6"></span>` : ''}
          ${libre ? `<span style="flex:1;background:#cfe8d5"></span>` : ''}
        </div>
        <ul class="fs-leyenda">
          <li><span><i style="background:#2f80c9"></i>Pagos comprometidos</span><b>${esc(pesos(comprometido))}</b></li>
          ${trabajadores ? `<li><span><i style="background:#8b5cf6"></i>Lo que se le debe al equipo</span><b>${esc(pesos(trabajadores))}</b></li>` : ''}
          <li class="fs-total"><span>Saldo en bancos${caja.fechaSaldo ? ' del ' + esc(fechaLarga(caja.fechaSaldo).replace(/^\S+ /, '')) : ''}</span><b>${esc(pesos(caja.saldo))}</b></li>
        </ul>
      </section>`
  }

  function proveedoresHtml(e) {
    const pagos = e.proveedoresPago?.pagos || []
    const mes = e.hoy.slice(0, 7)
    const suma = (xs) => xs.reduce((s, p) => s + (Number(p.valor) || 0), 0)
    const espera = pagos.filter((p) => p.estado === 'por_aprobar')
    const listos = pagos.filter((p) => p.estado === 'aprobado')
    const pagados = pagos.filter((p) => p.estado === 'pagado' && String(p.pagado_at || '').startsWith(mes))
    const devueltos = pagos.filter((p) => p.estado === 'rechazado' && String(p.updated_at || '').startsWith(mes))
    const etapa = (n, titulo, xs, cls, nota) => `<li class="fs-etapa ${cls}"><span>${n}. ${titulo}</span><b>${xs.length}</b><small>${xs.length ? esc(pesos(suma(xs))) : 'ninguno'}${nota && xs.length ? ' · ' + nota : ''}</small></li>`
    return `
      <section class="fs-card fs-ancha">
        <header class="fs-card-head"><h3>Pagos a proveedores de ${MESES[Number(mes.slice(5)) - 1]}</h3><button type="button" class="fs-btn2 fs-btn-sm" data-ir-grupo="ppagos">Ver pagos</button></header>
        <ol class="fs-etapas">
          ${etapa(1, 'Esperan a Gerencia', espera, '', '')}
          ${etapa(2, 'Listos para pagar', listos, listos.length ? 'es-suya' : '', 'le toca a usted')}
          ${etapa(3, 'Pagados', pagados, 'es-hecho', '')}
          ${devueltos.length ? etapa(4, 'Devueltos', devueltos, 'es-devuelto', 'revise el motivo') : ''}
        </ol>
      </section>`
  }

  function gastosHtml(e) {
    const b = e.control?.bancos
    if (!b) return ''
    const t = b.totales
    const mes = MESES[Number(e.hoy.slice(5, 7)) - 1]
    if (!t || !t.totalMes) {
      return `
        <section class="fs-card">
          <header class="fs-card-head"><h3>Gastos bancarios de ${mes}</h3></header>
          <div class="fs-vacio">${ico('subir', 28)}<b>Todavía no hay extractos de ${mes}</b><span>Suba el extracto de cada banco y aquí verá cuánto se fue en 4x1000, comisiones y cuota de manejo.</span><button type="button" class="fs-btn" data-ir-grupo="gastos">Subir extracto</button></div>
        </section>`
    }
    const COLOR = { gmf: '#1f8a8a', comision: '#e8920c', iva_comision: '#9aa5a1', cuota_manejo: '#8b5cf6', transaccion: '#2f80c9', otro: '#c2557a' }
    const NOMBRE = { gmf: '4x1000' }
    const partes = (b.tipos || []).map((x) => ({ id: x.id, nombre: NOMBRE[x.id] || x.nombre, valor: Number(t.mes[x.id]) || 0 })).filter((x) => x.valor > 0).sort((a, z) => z.valor - a.valor)
    const C = 2 * Math.PI * 42
    let off = 0
    const arcos = partes.map((x) => { const largo = (x.valor / t.totalMes) * C; const s = `<circle cx="60" cy="60" r="42" stroke="${COLOR[x.id] || '#9aa5a1'}" stroke-dasharray="${largo.toFixed(1)} ${C.toFixed(1)}" stroke-dashoffset="${(-off).toFixed(1)}"/>`; off += largo; return s }).join('')
    return `
      <section class="fs-card">
        <header class="fs-card-head"><h3>Gastos bancarios de ${mes}</h3><button type="button" class="fs-btn2 fs-btn-sm" data-ir-grupo="gastos">Ver</button></header>
        <div class="fs-dona-fila">
          <div class="fs-dona"><svg width="120" height="120" viewBox="0 0 120 120" role="img" aria-label="Reparto de los gastos bancarios del mes"><g transform="rotate(-90 60 60)" fill="none" stroke-width="16">${arcos}</g></svg><b>${esc(millones(t.totalMes))}</b></div>
          <ul class="fs-leyenda">${partes.map((x) => `<li><span><i style="background:${COLOR[x.id] || '#9aa5a1'}"></i>${esc(x.nombre)}</span><b>${esc(pesos(x.valor))}</b></li>`).join('')}</ul>
        </div>
      </section>`
  }

  /* ---------- Arranque ---------- */
  F.alRepintar(() => { if (actual === 'inicio') pintarInicio(); else cuentas(tareas()) })
  const q = new URLSearchParams(location.search)
  const pidioAlgo = ['tab', 'ob', 'pago', 'ppago', 'pcuenta', 'recibida', 'diferencia'].some((k) => q.get(k))
  const activa = $('.subtabs .subtab.is-active[data-tab]')?.dataset.tab
  mostrar(pidioAlgo && activa ? activa : 'inicio')
}
