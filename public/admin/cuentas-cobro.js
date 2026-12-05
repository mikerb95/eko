// Cuentas de cobro (/admin/finanzas/cuentas-cobro). Datos iniciales en
// window.__CC__; cada acción va a /api/admin/finanzas/cuentas-cobro, que
// valida y devuelve el estado completo. ?cc=<id> abre una cuenta.
import { $, $$, esc, plano } from './comun.js'

const API = '/api/admin/finanzas/cuentas-cobro'
const raiz = $('#cc-raiz')
let E = window.__CC__
let vista = 'cuentas'
let filtro = 'activas'
let buscar = ''
let abierta = Number(new URLSearchParams(location.search).get('cc')) || null
let formOrden = false
let ocAbierta = null
let anulando = null
let ocupado = false

const pesos = (n) => `$ ${Math.round(Number(n) || 0).toLocaleString('es-CO')}`
const fecha = (iso) => {
  if (!iso) return ''
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00`) : new Date(iso)
  return d.toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/Bogota' })
}
const fechaHora = (iso) => new Date(iso).toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'America/Bogota' })
const hoy = () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10)

const IC = {
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  archivo: '<path d="M7 3h7l5 5v13H7zM14 3v5h5"/>',
  ojo: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  bajar: '<path d="M12 4v12M7 11l5 5 5-5M4 20h16"/>',
  aviso: '<path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17h.01"/>',
  enlace: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  mas: '<path d="M12 5v14M5 12h14"/>',
  buscar: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
}
const ico = (n, w = 18) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[n]}</svg>`

const FILTROS = [
  ['activas', 'Pendientes', (c) => !['pagada', 'rechazada'].includes(c.estado)],
  ['recibida', 'Por revisar', (c) => c.estado === 'recibida'],
  ['por_aprobar', 'En Gerencia', (c) => c.estado === 'por_aprobar'],
  ['aprobada', 'Por pagar', (c) => c.estado === 'aprobada'],
  ['devuelta', 'Devueltas', (c) => c.estado === 'devuelta'],
  ['pagada', 'Pagadas', (c) => c.estado === 'pagada'],
  ['rechazada', 'Rechazadas', (c) => c.estado === 'rechazada'],
  ['todas', 'Todas', () => true],
]

async function enviar(cuerpo, multipart = false) {
  if (ocupado) return null
  ocupado = true
  try {
    const r = await fetch(API, multipart ? { method: 'POST', body: cuerpo } : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok || !j.ok) throw new Error(j.error || 'No se pudo guardar.')
    if (j.estado) E = j.estado
    return j
  } finally {
    ocupado = false
  }
}

function avisar(msg, error = false) {
  let t = $('.cc-toast')
  if (!t) {
    t = document.createElement('div')
    t.className = 'cc-toast'
    t.setAttribute('role', 'status')
    document.body.append(t)
  }
  t.textContent = msg
  t.classList.toggle('es-error', error)
  t.classList.add('visible')
  clearTimeout(avisar.t)
  avisar.t = setTimeout(() => t.classList.remove('visible'), error ? 6000 : 3200)
}

// ------------------------------------------------------------------ resumen

function resumenHtml() {
  const cs = E.cuentas
  const n = (est) => cs.filter((c) => c.estado === est).length
  const mes = hoy().slice(0, 7)
  const pagadoMes = cs.filter((c) => c.estado === 'pagada' && c.pago_fecha.startsWith(mes)).reduce((a, c) => a + c.valor, 0)
  const sinOrden = cs.filter((c) => !c.orden && !['pagada', 'rechazada'].includes(c.estado)).length
  const caja = (clave, num, txt, sub, tono) => `
    <button type="button" class="cc-stat t-${tono}${filtro === clave && vista === 'cuentas' ? ' is-on' : ''}" data-filtro="${clave}">
      <b>${num}</b><span>${txt}</span>${sub ? `<small>${sub}</small>` : ''}
    </button>`
  const yoGerencia = E.yo.rol === 'gerencia'
  return `<div class="cc-stats">
    ${caja('recibida', n('recibida'), 'Por revisar', sinOrden ? `${sinOrden} sin orden de compra` : '', yoGerencia ? 'neutro' : 'clay')}
    ${caja('por_aprobar', n('por_aprobar'), 'En Gerencia', yoGerencia && n('por_aprobar') ? 'Esperan su decisión' : '', yoGerencia ? 'clay' : 'azul')}
    ${caja('aprobada', n('aprobada'), 'Aprobadas por pagar', '', 'deep')}
    ${caja('pagada', pesos(pagadoMes), 'Pagado este mes', '', 'forest')}
  </div>`
}

function bannerCorreo() {
  if (!E.falta_correo) return ''
  return `<section class="cc-banner">
    <span class="cc-banner-ico">${ico('aviso', 20)}</span>
    <div class="cc-banner-txt">
      <b>Falta el correo del área de Finanzas</b>
      <span>Sin él, las cuentas que llegan solo se ven aquí y nadie recibe el aviso por correo. Escríbalo una vez:</span>
      <form class="cc-banner-form" data-form="correo-rapido">
        <input type="email" name="correo" placeholder="finanzas@ekosolv.com" required />
        <button type="submit" class="btn-primary btn-sm">Guardar</button>
      </form>
    </div>
  </section>`
}

function pestanas() {
  const t = (id, txt, n) => `<button type="button" class="cc-tab${vista === id ? ' is-on' : ''}" data-vista="${id}">${txt}${n !== undefined ? ` <span>${n}</span>` : ''}</button>`
  return `<nav class="cc-tabs" aria-label="Secciones">
    ${t('cuentas', 'Cuentas de cobro', E.cuentas.filter((c) => !['pagada', 'rechazada'].includes(c.estado)).length)}
    ${t('ordenes', 'Órdenes de compra', E.ordenes.filter((o) => o.estado === 'abierta').length)}
    ${t('ajustes', 'Ajustes')}
  </nav>`
}

// ------------------------------------------------------------------ lista de cuentas

function chipOrden(c) {
  if (c.orden) return `<span class="cc-chip">${esc(c.orden.numero)}</span>`
  return `<span class="cc-chip es-falta">Sin orden</span>`
}

function filaCuenta(c) {
  const gerencia = c.motivos.length && ['recibida', 'devuelta'].includes(c.estado)
  return `<li>
    <button type="button" class="cc-fila e-${c.estado}${abierta === c.id ? ' is-on' : ''}" data-abrir="${c.id}">
      <span class="cc-punto" aria-hidden="true"></span>
      <span class="cc-fila-main">
        <b>${esc(c.nombre)}</b>
        <small>${esc(c.radicado)} · cuenta ${esc(c.numero)} · ${esc(fecha(c.created_at))}</small>
      </span>
      <span class="cc-fila-orden">${chipOrden(c)}${gerencia ? `<span class="cc-chip es-gerencia" title="${esc(c.motivos.map((m) => m.texto).join(' '))}">Requiere Gerencia</span>` : ''}</span>
      <span class="cc-fila-valor">${pesos(c.valor)}</span>
      <span class="cc-estado">${esc(c.estado_txt)}</span>
    </button>
  </li>`
}

function listaCuentas() {
  const f = FILTROS.find((x) => x[0] === filtro) || FILTROS[0]
  const q = plano(buscar)
  const lista = E.cuentas.filter(f[2]).filter((c) => !q || plano(`${c.nombre} ${c.documento} ${c.radicado} ${c.numero} ${c.orden?.numero || ''} ${c.concepto}`).includes(q))
  const chips = FILTROS.map(([id, txt, fn]) => `<button type="button" class="cc-filtro${filtro === id ? ' is-on' : ''}" data-filtro="${id}">${txt} <span>${E.cuentas.filter(fn).length}</span></button>`).join('')
  const vacio = E.cuentas.length
    ? '<p class="cc-vacio">No hay cuentas con este filtro.</p>'
    : `<div class="cc-vacio grande">
        <b>Todavía no ha llegado ninguna cuenta de cobro</b>
        <span>Comparta el enlace del portal con sus proveedores y contratistas. Lo que envíen aparece aquí y le llega un aviso.</span>
        <button type="button" class="btn-primary btn-sm" data-copiar>${ico('enlace', 16)} Copiar enlace del portal</button>
      </div>`
  return `<div class="cc-barra">
      <div class="cc-filtros">${chips}</div>
      <label class="cc-buscar">${ico('buscar', 16)}<input type="search" placeholder="Buscar nombre, NIT, radicado u orden" value="${esc(buscar)}" data-buscar /></label>
    </div>
    ${lista.length ? `<ul class="cc-lista">${lista.map(filaCuenta).join('')}</ul>` : vacio}`
}

// ------------------------------------------------------------------ detalle de una cuenta

const ACCION_TXT = {
  recibida: 'Llegó',
  asociada: 'Orden asociada',
  desasociada: 'Orden quitada',
  sin_orden: 'Sin orden',
  aviso_finanzas: 'Aviso a Finanzas',
  aviso_gerencia: 'Aviso a Gerencia',
  acuse: 'Constancia',
  enviada_gerencia: 'A Gerencia',
  aprobada: 'Aprobada',
  devuelta: 'Devuelta',
  pagada: 'Pagada',
  rechazada: 'Rechazada',
}

function archivos(c) {
  const enlace = (cual, nombre) => `
    <li><span class="cc-arch-ico">${ico('archivo', 16)}</span><span class="cc-arch-nom">${esc(nombre)}</span>
      <a class="cc-mini" href="${API}?archivo=${c.id}&cual=${cual}&ver=1" target="_blank" rel="noopener" aria-label="Ver ${esc(nombre)}">${ico('ojo', 16)}</a>
      <a class="cc-mini" href="${API}?archivo=${c.id}&cual=${cual}" aria-label="Descargar ${esc(nombre)}">${ico('bajar', 16)}</a></li>`
  return `<ul class="cc-archivos">
    ${enlace('cuenta', c.archivo_nombre || 'Cuenta de cobro')}
    ${c.anexo_nombre ? enlace('anexo', c.anexo_nombre) : ''}
    ${c.comprobante_nombre ? enlace('comprobante', c.comprobante_nombre) : ''}
  </ul>`
}

function bloqueOrden(c) {
  const cambiar = c.puede.asociar
  const opciones = c.candidatas.length
    ? `<select name="orden_id">${c.candidatas.map((o) => `<option value="${o.id}">${esc(o.numero)} · saldo ${pesos(o.saldo)}</option>`).join('')}</select>`
    : ''
  if (c.orden) {
    const pasa = c.valor > c.orden.saldo
    return `<div class="cc-orden">
      <div class="cc-orden-cab"><b>Orden ${esc(c.orden.numero)}</b><span class="cc-tag">${c.asociacion === 'manual' ? 'Atada a mano' : 'Atada por el sistema'}</span></div>
      <div class="cc-orden-cifras">
        <span>Valor de la orden<b>${pesos(c.orden.valor)}</b></span>
        <span>Saldo antes de esta<b class="${pasa ? 'es-mal' : ''}">${pesos(c.orden.saldo)}</b></span>
      </div>
      ${c.asociacion_nota ? `<p class="cc-gris">${esc(c.asociacion_nota)}</p>` : ''}
      ${cambiar ? `<button type="button" class="cc-link" data-accion="desasociar" data-id="${c.id}">Quitar esta orden</button>` : ''}
    </div>`
  }
  return `<div class="cc-orden es-falta">
    <div class="cc-orden-cab"><b>Sin orden de compra</b></div>
    <p class="cc-gris">${esc(c.asociacion_nota || 'No se pudo atar a una orden.')}${c.orden_numero ? ` Quien cobra escribió la orden <b>${esc(c.orden_numero)}</b>.` : ''}</p>
    ${cambiar && opciones ? `<form class="cc-inline" data-form="asociar" data-id="${c.id}">${opciones}<button type="submit" class="btn-primary btn-sm">Atar</button></form>` : ''}
    ${cambiar && !opciones ? `<button type="button" class="cc-link" data-nueva-orden="${c.id}">Crear la orden de compra de este proveedor</button>` : ''}
  </div>`
}

function bloqueAcciones(c) {
  const p = c.puede
  const partes = []
  if (c.estado === 'por_aprobar') {
    partes.push(`<div class="cc-caja t-azul"><b>En Gerencia desde ${esc(fechaHora(c.updated_at))}</b><span>La envió ${esc(c.enviada_por)}. ${esc(c.motivos_envio.join(' '))}</span></div>`)
  }
  if (c.estado === 'devuelta') partes.push(`<div class="cc-caja t-clay"><b>Gerencia la devolvió</b><span>${esc(c.decidida_por)}: ${esc(c.decision_nota)}</span></div>`)
  if (c.estado === 'aprobada') partes.push(`<div class="cc-caja t-forest"><b>Aprobada por ${esc(c.decidida_por)}</b><span>${esc(c.decision_nota || 'Ya se puede pagar.')}</span></div>`)
  if (c.estado === 'pagada') partes.push(`<div class="cc-caja t-forest"><b>Pagada el ${esc(fecha(c.pago_fecha))}</b><span>Referencia ${esc(c.pago_referencia)} · registró ${esc(c.pagada_por)}</span></div>`)
  if (c.estado === 'rechazada') partes.push(`<div class="cc-caja t-danger"><b>Rechazada</b><span>${esc(c.rechazo_motivo)}</span></div>`)

  if (['recibida', 'devuelta'].includes(c.estado) && c.motivos.length) {
    partes.push(`<div class="cc-motivos"><b>Necesita el visto bueno de Gerencia</b><ul>${c.motivos.map((m) => `<li>${esc(m.texto)}</li>`).join('')}</ul></div>`)
  } else if (c.estado === 'recibida') {
    partes.push(`<div class="cc-motivos es-ok"><b>Ninguna regla pide a Gerencia</b><span>Puede pagarla directamente si todo está en orden.</span></div>`)
  }

  const botones = []
  if (p.pagar) botones.push(`<button type="button" class="btn-primary" data-panel="pagar">Registrar pago</button>`)
  if (p.enviar_gerencia) botones.push(`<button type="button" class="${p.pagar ? 'btn-ghost' : 'btn-primary'}" data-panel="gerencia">Enviar a Gerencia</button>`)
  if (p.aprobar) botones.push(`<button type="button" class="btn-primary" data-panel="aprobar">Aprobar pago</button>`)
  if (p.devolver) botones.push(`<button type="button" class="btn-ghost" data-panel="devolver">Devolver a Finanzas</button>`)
  if (p.rechazar) botones.push(`<button type="button" class="btn-ghost es-peligro" data-panel="rechazar">Rechazar</button>`)
  if (!botones.length && ['recibida', 'devuelta'].includes(c.estado) && E.yo.rol === 'gerencia') partes.push('<div class="cc-caja t-neutro"><b>La está revisando Finanzas</b><span>Si necesita su visto bueno, le llega un aviso.</span></div>')
  if (!botones.length && c.estado === 'aprobada' && E.yo.rol === 'gerencia') partes.push('<div class="cc-caja t-neutro"><b>Finanzas debe registrar el pago</b><span>Lo verá aquí cuando quede pagada.</span></div>')
  if (botones.length) partes.push(`<div class="cc-botones">${botones.join('')}</div><div class="cc-subpanel" id="cc-subpanel"></div>`)
  return partes.join('')
}

function subpanel(tipo, c) {
  const nota = (ph, req) => `<label class="cc-campo"><span>${req ? 'Motivo' : 'Nota (opcional)'}</span><textarea name="nota" rows="2" ${req ? 'required' : ''} placeholder="${esc(ph)}"></textarea></label>`
  switch (tipo) {
    case 'pagar':
      return `<form data-form="pagar" data-id="${c.id}" class="cc-form">
        ${c.orden && c.orden.estado !== 'abierta' ? `<div class="cc-caja t-clay"><b>La orden ${esc(c.orden.numero)} está ${c.orden.estado === 'anulada' ? 'anulada' : 'cerrada'}</b><span>Confirme que este cobro corresponde a trabajo de esa orden antes de pagarlo.</span></div>` : ''}
        <p class="cc-gris">Haga el pago en el banco y deje aquí la constancia. El panel no mueve dinero.${c.cuenta_bancaria === true ? ' Este proveedor tiene una cuenta bancaria verificada en Pagos a proveedores.' : c.cuenta_bancaria === false ? ' Ojo: este proveedor no tiene una cuenta bancaria verificada en Pagos a proveedores.' : ' Este proveedor no está registrado en Pagos a proveedores: confirme la cuenta antes de pagar.'}</p>
        <div class="cc-dos">
          <label class="cc-campo"><span>Fecha del pago</span><input type="date" name="fecha" value="${hoy()}" max="${hoy()}" required /></label>
          <label class="cc-campo"><span>Referencia del banco</span><input name="referencia" required maxlength="120" placeholder="Número de la transacción" /></label>
        </div>
        <label class="cc-campo"><span>Comprobante (opcional)</span><input type="file" name="comprobante" accept="application/pdf,image/png,image/jpeg" /></label>
        <div class="cc-botones"><button type="submit" class="btn-primary">Confirmar pago de ${pesos(c.valor)}</button><button type="button" class="btn-ghost" data-panel="">Cancelar</button></div>
      </form>`
    case 'gerencia':
      return `<form data-form="accion" data-accion="enviar_gerencia" data-id="${c.id}" class="cc-form">
        ${nota(c.motivos.length ? 'Algo que Gerencia deba saber' : 'Por qué quiere el visto bueno de Gerencia', !c.motivos.length)}
        <div class="cc-botones"><button type="submit" class="btn-primary">Enviar a Gerencia</button><button type="button" class="btn-ghost" data-panel="">Cancelar</button></div>
      </form>`
    case 'aprobar':
      return `<form data-form="accion" data-accion="aprobar" data-id="${c.id}" class="cc-form">
        ${nota('Instrucciones para Finanzas, si las hay', false)}
        <div class="cc-botones"><button type="submit" class="btn-primary">Aprobar el pago de ${pesos(c.valor)}</button><button type="button" class="btn-ghost" data-panel="">Cancelar</button></div>
      </form>`
    case 'devolver':
      return `<form data-form="accion" data-accion="devolver" data-id="${c.id}" class="cc-form">
        ${nota('Qué debe corregir o confirmar Finanzas', true)}
        <div class="cc-botones"><button type="submit" class="btn-primary">Devolver</button><button type="button" class="btn-ghost" data-panel="">Cancelar</button></div>
      </form>`
    case 'rechazar':
      return `<form data-form="accion" data-accion="rechazar" data-id="${c.id}" class="cc-form">
        <p class="cc-gris">La cuenta queda rechazada y deja de contar en el saldo de su orden. A quien cobra no le llega ningún aviso automático: avísele usted.${c.estado === 'aprobada' ? ' Gerencia ya la había aprobado: le llega un aviso con su motivo.' : ''}</p>
        ${nota('Ej. está repetida, el valor no corresponde, falta la planilla', true)}
        <div class="cc-botones"><button type="submit" class="btn-primary es-peligro">Rechazar la cuenta</button><button type="button" class="btn-ghost" data-panel="">Cancelar</button></div>
      </form>`
  }
  return ''
}

// Historial completo de cada cuenta: se pide al abrirla (no viene en la carga general).
const historiales = new Map()

function historialHtml(id) {
  const h = historiales.get(id)
  if (h === undefined) {
    historiales.set(id, 'cargando')
    fetch(`${API}?historial=${id}`, { headers: { accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { historiales.set(id, j?.eventos ?? null) })
      .catch(() => { historiales.set(id, null) })
      .finally(() => { const el = document.getElementById('cc-historial'); if (el && abierta === id) el.innerHTML = historialHtml(id) })
    return '<p class="cc-gris">Cargando el historial…</p>'
  }
  if (h === 'cargando') return '<p class="cc-gris">Cargando el historial…</p>'
  if (!h) return '<p class="cc-gris">No se pudo cargar el historial. Cierre y vuelva a abrir la cuenta.</p>'
  return `<ol class="cc-linea">${h.map((e) => `
    <li class="ev-${esc(e.accion)}"><span class="cc-ev-punto"></span><div>
      <b>${esc(ACCION_TXT[e.accion] || e.accion)}</b><span>${esc(e.detalle)}</span>
      <small>${esc(fechaHora(e.created_at))} · ${esc(e.por)}</small>
    </div></li>`).join('')}</ol>`
}

function detalle() {
  const c = E.cuentas.find((x) => x.id === abierta)
  if (!c) return ''
  const acuseMal = c.acuse_estado.startsWith('fallido')
  return `<div class="cc-velo" data-cerrar></div>
  <aside class="cc-cajon" role="dialog" aria-modal="true" aria-label="Cuenta de cobro ${esc(c.radicado)}">
    <header class="cc-cajon-cab e-${c.estado}">
      <div>
        <span class="cc-estado">${esc(c.estado_txt)}</span>
        <h3>${esc(c.nombre)}</h3>
        <p>${esc(c.radicado)} · ${c.tipo_persona === 'juridica' ? 'NIT' : 'C.C.'} ${esc(c.documento)}</p>
      </div>
      <button type="button" class="cc-cerrar" data-cerrar aria-label="Cerrar">${ico('x', 20)}</button>
    </header>
    <div class="cc-cajon-cuerpo">
      <div class="cc-valor"><span>Valor a pagar</span><b>${pesos(c.valor)}</b></div>
      <dl class="cc-datos">
        <div><dt>Cuenta de cobro</dt><dd>${esc(c.numero)}</dd></div>
        <div><dt>Fecha de la cuenta</dt><dd>${esc(fecha(c.fecha))}</dd></div>
        <div class="ancho"><dt>Concepto</dt><dd>${esc(c.concepto)}</dd></div>
        <div><dt>Correo</dt><dd><a href="mailto:${esc(c.correo)}">${esc(c.correo)}</a></dd></div>
        <div><dt>Teléfono</dt><dd>${esc(c.telefono)}</dd></div>
      </dl>
      ${acuseMal ? `<div class="cc-caja t-clay"><b>No salió la constancia de recibo</b><span>${E.puedePreparar ? `<button type="button" class="cc-link" data-accion="reenviar_acuse" data-id="${c.id}">Reenviarla</button>` : ''}</span></div>` : ''}
      ${archivos(c)}
      <h4>Orden de compra</h4>
      ${bloqueOrden(c)}
      ${['pagada', 'rechazada'].includes(c.estado) ? '' : `<h4>¿Alcanza la caja?</h4><div id="cc-caja-efecto">${efectoHtml(c.id)}</div>`}
      <h4>Qué sigue</h4>
      ${bloqueAcciones(c)}
      <h4>Historial</h4>
      <div id="cc-historial">${historialHtml(c.id)}</div>
    </div>
  </aside>`
}

// ------------------------------------------------------------------ alerta de falta de caja

const API_CAJA = '/api/admin/finanzas/alerta-caja'
const LINEA_TXT = { con: 'Contando los cobros esperados', sin: 'Solo con lo que hay en el banco', igual: 'Con o sin los cobros esperados' }
// Espacio duro: el signo nunca queda solo al final del renglón.
const pesosNb = (n) => pesos(n).replace(' ', '\u00a0')
const conSigno = (n) => `${n < 0 ? '−\u00a0' : ''}${pesosNb(Math.abs(n))}`
const efectos = new Map()

/** Qué le pasa a la caja con una obligación nueva. Si falla, no frena el guardado. */
async function simularCaja(b) {
  try {
    const r = await fetch(API_CAJA, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ accion: 'simular', ...b }) })
    const j = await r.json().catch(() => ({}))
    return r.ok ? j.simulacion : null
  } catch {
    return null
  }
}

function simHtml(sim, quien, cierre) {
  let malas = sim.lineas.filter((l) => l.hueco)
  // Sin cobros esperados las dos líneas dan lo mismo: un solo renglón.
  const igual = malas.length === 2 && malas[0].peor.fecha === malas[1].peor.fecha && malas[0].peor.queda === malas[1].peor.queda
  if (igual) malas = [{ ...malas[0], linea: 'igual' }]
  if (!malas.length) {
    const con = sim.lineas.find((l) => l.linea === 'con')
    const sin = sim.lineas.find((l) => l.linea === 'sin')
    return `<div class="ac-sim es-ok"><b>Alcanza la caja</b><p>El ${esc(fecha(sim.fecha))} queda en ${esc(conSigno(con.despues))} con los cobros esperados y en ${esc(conSigno(sin.despues))} solo con lo del banco${sim.colchon ? `, sin bajar del colchón de ${esc(pesosNb(sim.colchon))}` : ''}.</p></div>`
  }
  const grave = malas.some((l) => l.linea !== 'sin')
  return `<div class="ac-sim ${grave ? '' : 'es-aviso'}"><b>${esc(quien)} la caja no alcanza${grave ? '' : ' si los clientes no pagan a tiempo'}</b>
    <ul>${malas.map((l) => `<li>${esc(LINEA_TXT[l.linea])}: el ${esc(fecha(l.peor.fecha))} queda en <b>${esc(conSigno(l.peor.queda))}</b>, faltan <b>${esc(pesosNb(l.falta))}</b>${sim.colchon ? ` para el colchón de ${esc(pesosNb(sim.colchon))}` : ''}.${l.yaHabia ? ' Ya había un hueco antes de esto: lo empeora.' : ''}</li>`).join('')}</ul>
    <p>${cierre || `El pago sería el ${esc(fecha(sim.fecha))} por ${esc(pesosNb(sim.valor))}. Si la guarda, Finanzas y Gerencia ven la alerta en el panel y les llega un correo si es un hueco nuevo.`}</p></div>`
}

/** Cómo queda la caja el día que se paga una cuenta de cobro. Se carga una vez por cuenta. */
function efectoHtml(id) {
  const e = efectos.get(id)
  if (e === undefined) {
    efectos.set(id, 'cargando')
    fetch(`${API_CAJA}?cc=${id}`, { headers: { accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { efectos.set(id, j?.efecto ?? null) })
      .catch(() => { efectos.set(id, null) })
      .finally(() => { const el = document.getElementById('cc-caja-efecto'); if (el && abierta === id) el.innerHTML = efectoHtml(id) })
    return '<p class="cc-gris">Revisando la caja…</p>'
  }
  if (e === 'cargando') return '<p class="cc-gris">Revisando la caja…</p>'
  if (!e) return '<p class="cc-gris">No se pudo calcular: falta el saldo en bancos en Finanzas, o la cuenta ya no está pendiente.</p>'
  return simHtml(e, 'Al pagar esta cuenta', `Se pagaría el ${esc(fecha(e.fecha))}: es la fecha de la cuenta más el plazo de pago que fijó Gerencia, o la fecha de pago de su orden de compra. Ya cuenta en el flujo de caja y en la alerta del panel.`)
}

// ------------------------------------------------------------------ órdenes de compra

function formNuevaOrden(prellenar) {
  return `<form class="cc-form cc-nueva" data-form="orden">
    <h4>Nueva orden de compra</h4>
    <div class="cc-dos">
      <label class="cc-campo"><span>Número</span><input name="numero" required maxlength="40" placeholder="OC-0045" /></label>
      <label class="cc-campo"><span>Fecha</span><input type="date" name="fecha" value="${hoy()}" max="${hoy()}" required /></label>
    </div>
    <div class="cc-dos">
      <label class="cc-campo"><span>Proveedor</span><input name="proveedor" required maxlength="160" value="${esc(prellenar?.nombre || '')}" /></label>
      <label class="cc-campo"><span>NIT o cédula</span><input name="nit" required inputmode="numeric" maxlength="20" value="${esc(prellenar?.documento || '')}" placeholder="Sin dígito de verificación" /></label>
    </div>
    <div class="cc-dos">
      <label class="cc-campo"><span>Valor total</span><input name="valor" required inputmode="numeric" data-pesos placeholder="0" /></label>
      <label class="cc-campo"><span>Fecha de pago al proveedor</span><input type="date" name="fecha_pago" min="${hoy()}" /></label>
    </div>
    <label class="cc-campo"><span>Concepto (opcional)</span><input name="concepto" maxlength="600" /></label>
    <p class="cc-gris">Al guardarla, el sistema ata solo las cuentas de este proveedor que estaban esperando orden. Con la fecha de pago, el panel revisa antes de guardar si la caja alcanza ese día; sin ella, usa la fecha de la orden más el plazo de pago que fijó Gerencia.</p>
    <div data-sim></div>
    <div class="cc-botones"><button type="submit" class="btn-primary">Guardar orden</button><button type="button" class="btn-ghost" data-cancelar-orden>Cancelar</button></div>
  </form>`
}

function listaOrdenes() {
  const filas = E.ordenes.map((o) => {
    const usado = Math.max(0, o.valor - o.saldo)
    const pct = o.valor ? Math.min(100, (usado / o.valor) * 100) : 0
    const pagPct = o.valor ? Math.min(100, (o.pagado / o.valor) * 100) : 0
    const abiertaEsta = ocAbierta === o.id
    const cuentas = o.cuentas.length
      ? `<ul class="cc-oc-cuentas">${o.cuentas.map((c) => `<li><button type="button" class="cc-link" data-ir-cuenta="${c.id}">${esc(c.radicado)}</button><span>${pesos(c.valor)}</span><span class="cc-mini-estado e-${c.estado}">${esc(c.estado_txt)}</span></li>`).join('')}</ul>`
      : '<p class="cc-gris">Todavía no tiene cuentas de cobro.</p>'
    const hist = o.eventos.length ? `<ol class="cc-linea corta">${o.eventos.map((e) => `<li><span class="cc-ev-punto"></span><div><span>${esc(e.detalle)}</span><small>${esc(fechaHora(e.created_at))} · ${esc(e.por)}</small></div></li>`).join('')}</ol>` : ''
    const acciones = []
    if (o.estado === 'abierta') acciones.push(`<button type="button" class="btn-ghost btn-sm" data-oc-estado="cerrada" data-id="${o.id}">Cerrar</button>`, `<button type="button" class="btn-ghost btn-sm es-peligro" data-oc-estado="anulada" data-id="${o.id}">Anular</button>`)
    else if (o.estado === 'cerrada') acciones.push(`<button type="button" class="btn-ghost btn-sm" data-oc-estado="abierta" data-id="${o.id}">Reabrir</button>`)
    return `<li class="cc-oc o-${o.estado}${abiertaEsta ? ' is-on' : ''}">
      <button type="button" class="cc-oc-cab" data-oc="${o.id}" aria-expanded="${abiertaEsta}">
        <span class="cc-oc-main"><b>${esc(o.numero)}</b><small>${esc(o.proveedor)} · ${esc(o.nit)} · ${esc(fecha(o.fecha))}</small></span>
        <span class="cc-oc-barra" title="Pagado ${pesos(o.pagado)} · comprometido ${pesos(usado)} de ${pesos(o.valor)}">
          <span class="usado" style="width:${pct.toFixed(1)}%"></span><span class="pagado" style="width:${pagPct.toFixed(1)}%"></span>
        </span>
        <span class="cc-oc-saldo"><b>${pesos(o.saldo)}</b><small>saldo de ${pesos(o.valor)}</small>${o.por_revisar ? `<small>${pesos(o.por_revisar)} por revisar</small>` : ''}</span>
        <span class="cc-mini-estado o-${o.estado}">${{ abierta: 'Abierta', cerrada: 'Cerrada', anulada: 'Anulada' }[o.estado]}</span>
      </button>
      ${abiertaEsta ? `<div class="cc-oc-det">
        ${o.concepto ? `<p>${esc(o.concepto)}</p>` : ''}
        <h4>Cuentas de cobro</h4>${cuentas}
        ${hist ? `<h4>Historial</h4>${hist}` : ''}
        ${anulando === o.id ? `<form class="cc-form" data-form="anular" data-id="${o.id}"><label class="cc-campo"><span>¿Por qué se anula?</span><input name="nota" required minlength="5" maxlength="300" /></label><div class="cc-botones"><button type="submit" class="btn-primary es-peligro">Anular la orden</button><button type="button" class="btn-ghost" data-cancelar-anular>Cancelar</button></div></form>` : acciones.length ? `<div class="cc-botones">${acciones.join('')}</div>` : ''}
      </div>` : ''}
    </li>`
  })
  return `<div class="cc-barra">
      <p class="cc-gris">Las cuentas de cobro se atan solas a estas órdenes: por el número que escribe quien cobra o por su NIT y el saldo. El saldo descuenta las cuentas ya revisadas; las que están por revisar se muestran aparte. Una orden registrada después de que llegó su cuenta hace que esa cuenta pase por Gerencia, salvo que la registre Gerencia.</p>
      ${!formOrden ? `<button type="button" class="btn-primary btn-sm" data-nueva-orden>${ico('mas', 16)} Nueva orden</button>` : ''}
    </div>
    ${formOrden ? formNuevaOrden(typeof formOrden === 'object' ? formOrden : null) : ''}
    ${E.ordenes.length ? `<ul class="cc-ocs">${filas.join('')}</ul>` : formOrden ? '' : '<div class="cc-vacio grande"><b>No hay órdenes de compra</b><span>Registre aquí las órdenes que emite Ekosolv. Las cuentas de cobro que lleguen se atarán solas a la que corresponda.</span></div>'}`
}

// ------------------------------------------------------------------ ajustes

function ajustes() {
  const c = E.config
  const r = c.reglas
  const bloqueo = E.puedeReglas ? '' : 'disabled'
  const sw = (k, txt, sub) => `<label class="cc-switch"><input type="checkbox" name="${k}" ${r[k] ? 'checked' : ''} ${bloqueo} /><span class="cc-switch-ui" aria-hidden="true"></span><span><b>${txt}</b><small>${sub}</small></span></label>`
  return `<div class="cc-ajustes">
    <form class="cc-tarjeta" data-form="correos">
      <h4>Correos que reciben los avisos</h4>
      <label class="cc-campo"><span>Área de Finanzas</span><input name="correos_finanzas" value="${esc(c.correos_finanzas.join(', '))}" placeholder="finanzas@ekosolv.com" /><small>Cada cuenta de cobro nueva y cada decisión de Gerencia. Puede escribir varios, separados por coma.</small></label>
      <label class="cc-campo"><span>Gerencia</span><input name="correos_gerencia" value="${esc(c.correos_gerencia.join(', '))}" placeholder="gerencia@ekosolv.com" ${E.puedeReglas ? '' : 'disabled'} /><small>Las cuentas que necesitan aprobación.${E.puedeReglas ? '' : ' Estos correos los cambia Gerencia.'}</small></label>
      <p class="cc-gris">También reciben los avisos los usuarios del panel con rol Finanzas o Gerencia que tengan correo (los de Ajustes de Finanzas). Dentro del panel, la campana de arriba les muestra cada aviso.</p>
      <div class="cc-botones"><button type="submit" class="btn-primary">Guardar correos</button></div>
    </form>
    <form class="cc-tarjeta" data-form="reglas">
      <h4>Cuándo una cuenta va a Gerencia</h4>
      ${E.puedeReglas ? '' : '<p class="cc-gris">Estas reglas las cambia Gerencia.</p>'}
      <label class="cc-campo"><span>Tope sin aprobación</span><input name="tope" inputmode="numeric" data-pesos value="${r.tope ? Number(r.tope).toLocaleString('es-CO') : '0'}" ${bloqueo} /><small>Por encima de este valor, siempre va a Gerencia. 0 = sin tope.</small></label>
      ${sw('sin_orden', 'Si no tiene orden de compra', 'Pagar sin orden es una excepción que aprueba Gerencia.')}
      ${sw('supera_orden', 'Si supera el saldo de su orden', 'Cobra más de lo que queda en la orden.')}
      ${sw('proveedor_nuevo', 'Si es un proveedor nuevo o escribe desde otro correo', 'Nunca se le ha pagado a ese NIT (aquí o en Pagos a proveedores), o la cuenta llega desde un correo que ese NIT no había usado.')}
      <p class="cc-gris">Las cuentas que parecen repetidas (mismo NIT y número, o el mismo archivo) siempre van a Gerencia.</p>
      ${E.puedeReglas ? '<div class="cc-botones"><button type="submit" class="btn-primary">Guardar reglas</button></div>' : ''}
    </form>
    <div class="cc-tarjeta">
      <h4>Enlace del portal</h4>
      <p class="cc-gris">Compártalo con proveedores y contratistas. No pide usuario ni contraseña.</p>
      <div class="cc-enlace"><code>${esc(window.__CC_PORTAL__)}</code><button type="button" class="btn-ghost btn-sm" data-copiar>Copiar</button></div>
    </div>
  </div>`
}

// ------------------------------------------------------------------ pintar

function pintar() {
  const cuerpo = vista === 'cuentas' ? listaCuentas() : vista === 'ordenes' ? listaOrdenes() : ajustes()
  raiz.innerHTML = `${bannerCorreo()}${resumenHtml()}${pestanas()}<section class="cc-vista">${cuerpo}</section>${detalle()}`
  document.body.classList.toggle('cc-con-cajon', !!E.cuentas.find((x) => x.id === abierta))
}

function irA(id) {
  abierta = id
  const u = new URL(location.href)
  if (id) u.searchParams.set('cc', id)
  else u.searchParams.delete('cc')
  history.replaceState(null, '', u)
  pintar()
}

async function copiar() {
  try {
    await navigator.clipboard.writeText(window.__CC_PORTAL__)
    avisar('Enlace copiado. Péguelo en el correo o el WhatsApp del proveedor.')
  } catch {
    avisar(window.__CC_PORTAL__)
  }
}

$('#cc-copiar')?.addEventListener('click', copiar)

raiz.addEventListener('click', async (ev) => {
  const t = ev.target.closest('button, [data-cerrar]')
  if (!t) return
  if (t.matches('[data-cerrar]')) return irA(null)
  if (t.dataset.abrir) return irA(Number(t.dataset.abrir))
  if (t.dataset.irCuenta) {
    vista = 'cuentas'
    filtro = 'todas'
    return irA(Number(t.dataset.irCuenta))
  }
  if (t.dataset.vista) {
    vista = t.dataset.vista
    return pintar()
  }
  if (t.dataset.filtro) {
    vista = 'cuentas'
    filtro = t.dataset.filtro
    return pintar()
  }
  if (t.matches('[data-copiar]')) return copiar()
  if (t.dataset.oc) {
    ocAbierta = ocAbierta === Number(t.dataset.oc) ? null : Number(t.dataset.oc)
    return pintar()
  }
  if (t.matches('[data-nueva-orden]')) {
    const c = t.dataset.nuevaOrden ? E.cuentas.find((x) => x.id === Number(t.dataset.nuevaOrden)) : null
    formOrden = c ? { nombre: c.nombre, documento: c.documento } : true
    vista = 'ordenes'
    abierta = null
    pintar()
    return $('.cc-nueva input[name="numero"]')?.focus()
  }
  if (t.matches('[data-cancelar-anular]')) {
    anulando = null
    return pintar()
  }
  if (t.matches('[data-cancelar-orden]')) {
    formOrden = false
    return pintar()
  }
  if (t.dataset.panel !== undefined) {
    const c = E.cuentas.find((x) => x.id === abierta)
    const sp = $('#cc-subpanel')
    if (!c || !sp) return
    sp.innerHTML = subpanel(t.dataset.panel, c)
    $$('.cc-botones > [data-panel]', raiz).forEach((b) => b.classList.toggle('is-on', b === t))
    sp.querySelector('textarea, input:not([type=date])')?.focus()
    return
  }
  historiales.clear()
  try {
    if (t.dataset.ocEstado) {
      const estado = t.dataset.ocEstado
      if (estado === 'anulada') {
        anulando = Number(t.dataset.id)
        pintar()
        return $('form[data-form="anular"] input')?.focus()
      }
      await enviar({ accion: 'estado_orden', id: Number(t.dataset.id), estado })
      avisar(estado === 'abierta' ? 'Orden reabierta.' : estado === 'cerrada' ? 'Orden cerrada.' : 'Orden anulada.')
      return pintar()
    }
    if (t.dataset.accion === 'desasociar') {
      await enviar({ accion: 'asociar', id: Number(t.dataset.id), orden_id: null })
      avisar('Se quitó la orden.')
      return pintar()
    }
    if (t.dataset.accion === 'reenviar_acuse') {
      await enviar({ accion: 'reenviar_acuse', id: Number(t.dataset.id) })
      avisar('Constancia reenviada.')
      return pintar()
    }
  } catch (e) {
    avisar(e.message, true)
  }
})

raiz.addEventListener('input', (ev) => {
  const t = ev.target
  const fo = t.closest('form[data-form="orden"]')
  if (fo?.dataset.confirmado && ['valor', 'fecha', 'fecha_pago'].includes(t.name)) {
    delete fo.dataset.confirmado
    fo.querySelector('[data-sim]').innerHTML = ''
    fo.querySelector('button[type=submit]').textContent = 'Guardar orden'
  }
  if (t.matches('[data-buscar]')) {
    buscar = t.value
    const pos = t.selectionStart
    pintar()
    const n = $('[data-buscar]')
    n.focus()
    n.setSelectionRange(pos, pos)
  }
  if (t.matches('[data-pesos]')) {
    const d = t.value.replace(/\D/g, '').slice(0, 12)
    t.value = d ? Number(d).toLocaleString('es-CO') : ''
  }
})

raiz.addEventListener('submit', async (ev) => {
  const f = ev.target.closest('form[data-form]')
  if (!f) return
  ev.preventDefault()
  const fd = new FormData(f)
  const boton = f.querySelector('button[type=submit]')
  if (boton) boton.disabled = true
  try {
    switch (f.dataset.form) {
      case 'correo-rapido':
        await enviar({ accion: 'guardar_config', correos_finanzas: [...E.config.correos_finanzas, fd.get('correo')].join(', ') })
        avisar('Correo guardado. Desde ahora le llegan los avisos.')
        break
      case 'correos':
        await enviar({ accion: 'guardar_config', correos_finanzas: fd.get('correos_finanzas'), ...(E.puedeReglas ? { correos_gerencia: fd.get('correos_gerencia') } : {}) })
        avisar('Correos guardados.')
        break
      case 'reglas':
        await enviar({ accion: 'guardar_config', reglas: { tope: fd.get('tope'), sin_orden: fd.has('sin_orden'), supera_orden: fd.has('supera_orden'), proveedor_nuevo: fd.has('proveedor_nuevo') } })
        avisar('Reglas guardadas.')
        break
      case 'orden': {
        const b = Object.fromEntries(fd)
        // Alerta de falta de caja: antes de guardar, revisa si la caja alcanza el día del pago.
        if (!f.dataset.confirmado) {
          const sim = await simularCaja({ valor: b.valor, fecha: b.fecha_pago, fecha_doc: b.fecha, concepto: `Orden de compra ${b.numero}` })
          if (sim?.alerta) {
            f.querySelector('[data-sim]').innerHTML = simHtml(sim, 'Con esta orden')
            f.dataset.confirmado = '1'
            boton.textContent = 'Guardar de todos modos'
            boton.disabled = false
            f.querySelector('[data-sim]').scrollIntoView({ behavior: 'smooth', block: 'nearest' })
            return
          }
        }
        await enviar({ accion: 'crear_orden', ...b })
        formOrden = false
        avisar('Orden guardada.')
        break
      }
      case 'anular':
        await enviar({ accion: 'estado_orden', id: Number(f.dataset.id), estado: 'anulada', nota: fd.get('nota') })
        anulando = null
        avisar('Orden anulada.')
        break
      case 'asociar':
        await enviar({ accion: 'asociar', id: Number(f.dataset.id), orden_id: Number(fd.get('orden_id')) })
        avisar('Cuenta atada a la orden.')
        break
      case 'accion': {
        const accion = f.dataset.accion
        await enviar({ accion, id: Number(f.dataset.id), nota: fd.get('nota') || '' })
        avisar({ enviar_gerencia: 'Enviada a Gerencia. Le llega el aviso.', aprobar: 'Pago aprobado. Finanzas recibe el aviso.', devolver: 'Devuelta a Finanzas.', rechazar: 'Cuenta rechazada.' }[accion] || 'Listo.')
        break
      }
      case 'pagar': {
        fd.set('id', f.dataset.id)
        await enviar(fd, true)
        avisar('Pago registrado.')
        break
      }
    }
    efectos.clear()
    historiales.clear()
    pintar()
    window.alertaCaja?.refrescar()
  } catch (e) {
    avisar(e.message, true)
    if (boton) boton.disabled = false
  }
})

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && abierta) irA(null)
})

if (E) pintar()
