// Facturas recibidas, DIAN contra Siigo, gastos bancarios y provisiones dentro
// de Finanzas. Usa el estado y el envío de finanzas.js (window.FIN); el
// servidor vuelve a validar todo (src/lib/finanzas/accionesControl.ts).
import { $, $$, esc, fmtDate, fmtCorto, estado as pastilla, crearLista } from './comun.js'

const F = window.FIN
if (!F) throw new Error('Falta finanzas.js')
const API_ARCHIVO = '/api/admin/finanzas/archivo'
const E = () => F.estado()
const C = () => E().control
const pesos = F.pesos
const fechaHora = (iso) => new Date(iso).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota' })
const diaBogota = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' })
const masDias = (iso, d) => new Date(Date.parse(`${iso}T12:00:00Z`) + d * 86400000).toISOString().slice(0, 10)
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const nombreMes = (m) => `${MESES[Number(m.slice(5, 7)) - 1]} de ${m.slice(0, 4)}`
const avisos = (lista) => lista.map(([t, txt]) => `<div class="fin-aviso ${t}"><span>${esc(txt)}</span></div>`).join('')
const ck = (nivel) => (nivel === 'mal' ? 'mal' : nivel === 'aviso' ? 'pend' : 'ok')

// Cierre de los paneles laterales propios (finanzas.js ya cierra los suyos con data-close).
const abiertos = { rc: null, df: null }
for (const id of ['rc-drawer', 'df-drawer', 'cx-drawer']) {
  const d = $('#' + id)
  $$('[data-close]', d).forEach((x) => x.addEventListener('click', () => { d.hidden = true; if (id === 'rc-drawer') abiertos.rc = null; if (id === 'df-drawer') abiertos.df = null }))
}

async function subirForm(form, destino, extra = {}) {
  const fd = new FormData(form)
  fd.set('destino', destino)
  for (const [k, v] of Object.entries(extra)) fd.set(k, v)
  return F.subir(fd)
}

/* =================================================================== FACTURAS RECIBIDAS */

const REC_TXT = { pendiente: 'Pendiente', registrada: 'Registrada', descartada: 'Descartada' }
const REC_PUNTO = { pendiente: 'pendiente', registrada: 'aprobado', descartada: 'cancelada' }
const TIPO_DOC = { factura: 'Factura', nota_credito: 'Nota crédito', nota_debito: 'Nota débito', documento_soporte: 'Documento soporte' }
const graves = (r) => r.alertas.filter((a) => a.nivel === 'mal').length
const rec = (id) => C().recibidas.find((r) => r.id === Number(id))

const listaRec = crearLista({
  el: '#rc-list', buscador: '#rc-q', chipsEl: '#rc-chips',
  datos: () => C().recibidas,
  texto: (r) => [r.emisor_nombre, r.emisor_nit, r.numero, r.cufe].join(' '),
  vacio: ['Sin facturas recibidas', 'Cargue el XML o el ZIP de una factura con el formulario de arriba.'],
  chips: [
    { id: 'pendiente', lbl: 'Pendientes', f: (r) => r.estado === 'pendiente' },
    { id: 'pronto', lbl: 'Vencen en 7 días', f: (r) => r.estado === 'pendiente' && r.vence && r.vence <= masDias(E().hoy, 7), siHay: true },
    { id: 'alertas', lbl: 'Con alertas', f: (r) => r.estado === 'pendiente' && graves(r) > 0, siHay: true },
    { id: 'registrada', lbl: 'Registradas', f: (r) => r.estado === 'registrada' },
    { id: 'descartada', lbl: 'Descartadas', f: (r) => r.estado === 'descartada', siHay: true },
    { id: 'todas', lbl: 'Todas', f: () => true },
  ],
  columnas: [
    { k: 'prov', lbl: 'Proveedor', html: (r) => `<div class="t1">${esc(r.emisor_nombre || 'Sin nombre')}</div><div class="t2">NIT ${esc(r.emisor_nit)}</div>`, orden: (r) => r.emisor_nombre },
    { k: 'num', lbl: 'Documento', html: (r) => `${esc(r.numero)}<div class="t2">${esc(TIPO_DOC[r.tipo] || r.tipo)}</div>` },
    { k: 'vence', lbl: 'Vence', cls: 'nw', html: (r) => (r.vence ? `${esc(fmtCorto(r.vence))}${r.estado === 'pendiente' && r.vence < E().hoy ? '<div class="t2 fin-mal">Vencida</div>' : ''}` : '<span class="muted">Sin fecha</span>'), orden: (r) => r.vence || '9999' },
    { k: 'total', lbl: 'Total', cls: 'num der', html: (r) => esc(pesos(r.total)), orden: (r) => r.total },
    { k: 'al', lbl: 'Alertas', html: (r) => (graves(r) ? `<span class="fin-control mal">${graves(r)}</span>` : r.alertas.length ? `<span class="fin-control">${r.alertas.length}</span>` : '') },
    { k: 'estado', lbl: 'Estado', html: (r) => pastilla(REC_PUNTO[r.estado], REC_TXT[r.estado]), orden: (r) => r.estado },
  ],
  abrir: (id) => abrirRec(Number(id)),
})

function abrirRec(id) { abiertos.rc = id; renderRec(); $('#rc-drawer').hidden = false }
function renderRec() {
  if (abiertos.rc == null) return
  const r = rec(abiertos.rc)
  if (!r) { $('#rc-drawer').hidden = true; abiertos.rc = null; return }
  const puede = C().puede.preparar
  $('#rc-titulo').textContent = `${TIPO_DOC[r.tipo] || 'Factura'} ${r.numero}`
  $('#rc-sub').innerHTML = `${esc(r.emisor_nombre)} · ${pastilla(REC_PUNTO[r.estado], REC_TXT[r.estado])}`
  const valores = (xs) => xs.map((x) => `${esc(x.nombre)} ${esc(pesos(x.valor))}`).join(' · ')
  const repetida = r.repetida_de ? rec(r.repetida_de) : null
  let acciones = ''
  if (puede && r.estado === 'pendiente') {
    acciones = `<form class="grupo" id="rc-estado"><legend>¿Qué pasó con esta factura?</legend>
      <label>Nota (obligatoria para descartar)<input name="nota" maxlength="300" placeholder="Orden OC-112 en Books, FC-1-90 en Siigo" /></label>
      <div class="fin-accion"><button type="button" class="btn-primary" data-rc="registrada">Ya está registrada en Books y Siigo</button><button type="button" class="btn-ghost" data-rc="descartada">Descartar</button></div>
      <p class="form-error" id="rc-estado-err"></p></form>`
  } else if (puede) {
    acciones = `<div class="fin-accion"><button type="button" class="btn-ghost btn-sm" data-rc="pendiente">Volver a pendiente</button><p class="form-error" id="rc-estado-err"></p></div>`
  }
  $('#rc-cuerpo').innerHTML = `
    ${r.alertas.length ? `<ul class="fin-chequeos">${r.alertas.map((a) => `<li class="${a.nivel === 'mal' ? 'mal' : ''}"><span class="fin-ck ${ck(a.nivel)}">${a.nivel === 'mal' ? '!' : 'i'}</span><div><b>${esc(a.texto)}</b></div></li>`).join('')}</ul>` : '<p class="fin-aviso ok"><span>Sin alertas: el receptor es Ekosolv y no hay otra factura con ese número.</span></p>'}
    ${repetida ? `<p class="fin-aviso warn"><span>Posible repetida de la factura ${esc(repetida.numero)} cargada el ${esc(fmtCorto(diaBogota(repetida.created_at)))}. <button type="button" class="link-btn" data-ver-rec="${repetida.id}">Abrirla</button></span></p>` : ''}
    <dl class="fin-dl">
      <dt>Proveedor</dt><dd>${esc(r.emisor_nombre)} · NIT ${esc(r.emisor_nit)}</dd>
      <dt>A nombre de</dt><dd>${esc(r.receptor_nombre)} · NIT ${esc(r.receptor_nit)}</dd>
      <dt>Fecha</dt><dd>${esc(fmtDate(r.fecha))}</dd>
      <dt>Vence</dt><dd>${r.vence ? esc(fmtDate(r.vence)) : 'Sin fecha de vencimiento'}</dd>
      ${r.referencia ? `<dt>Corrige</dt><dd>Factura ${esc(r.referencia)}</dd>` : ''}
      <dt>Subtotal</dt><dd>${esc(pesos(r.subtotal))}</dd>
      ${r.impuestos.length ? `<dt>Impuestos</dt><dd>${valores(r.impuestos)}</dd>` : ''}
      ${r.retenciones.length ? `<dt>Retenciones</dt><dd>${valores(r.retenciones)}</dd>` : ''}
      <dt>Total</dt><dd><b>${esc(pesos(r.total))}</b>${r.moneda !== 'COP' ? ` ${esc(r.moneda)}` : ''}</dd>
      <dt>Validación DIAN</dt><dd>${r.validada_dian === 'si' ? 'Validada (según el XML)' : r.validada_dian === 'no' ? '<span class="fin-mal">No validada</span>' : 'El XML no la trae'}</dd>
      <dt>CUFE</dt><dd class="mono">${esc(r.cufe || 'Sin CUFE')}</dd>
      <dt>Archivos</dt><dd>${r.tiene_xml ? `<a href="${API_ARCHIVO}?recibida_xml=${r.id}" target="_blank" rel="noopener">XML</a>` : ''}${r.tiene_pdf ? ` · <a href="${API_ARCHIVO}?recibida_pdf=${r.id}" target="_blank" rel="noopener">PDF</a>` : ' · sin PDF'}</dd>
      <dt>Cargó</dt><dd>${esc(r.subidaNombre)} · ${esc(fmtCorto(diaBogota(r.created_at)))}</dd>
      ${r.estado !== 'pendiente' ? `<dt>${r.estado === 'registrada' ? 'Registró' : 'Descartó'}</dt><dd>${esc(r.estadoNombre)}${r.estado_at ? ` · ${esc(fmtCorto(diaBogota(r.estado_at)))}` : ''}${r.estado_nota ? ` · ${esc(r.estado_nota)}` : ''}</dd>` : ''}
    </dl>
    ${acciones}`
  $$('[data-rc]', $('#rc-cuerpo')).forEach((b) => b.addEventListener('click', () => {
    const nota = $('#rc-estado')?.nota.value || ''
    F.conBoton(b, $('#rc-estado-err'), async () => { await F.enviar('rec_estado', { id: r.id, estado: b.dataset.rc, nota }); F.avisoOk(b.dataset.rc === 'registrada' ? 'Factura marcada como registrada' : b.dataset.rc === 'descartada' ? 'Factura descartada' : 'Factura pendiente otra vez') })
  }))
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-ver-rec]'); if (b) abrirRec(Number(b.dataset.verRec)) })

$('#rc-form').addEventListener('submit', (ev) => {
  ev.preventDefault()
  const form = ev.currentTarget
  F.conBoton(form.querySelector('button'), $('#rc-err'), async () => {
    const r = (await subirForm(form, 'recibida')).resultado
    form.reset()
    const partes = []
    if (r.cargadas.length) partes.push(['ok', `${r.cargadas.length} documento${r.cargadas.length === 1 ? '' : 's'} cargado${r.cargadas.length === 1 ? '' : 's'}: ${r.cargadas.map((c) => `${c.numero} de ${c.emisor || 'sin nombre'}${c.alertas ? ` (${c.alertas} alerta${c.alertas === 1 ? '' : 's'})` : ''}`).join(', ')}.`])
    if (r.yaEstaban.length) partes.push(['info', `Ya estaban cargadas: ${r.yaEstaban.join(', ')}.`])
    for (const e of r.errores) partes.push(['warn', e])
    $('#rc-resultado').innerHTML = avisos(partes)
    if (r.cargadas.length === 1) abrirRec(r.cargadas[0].id)
  })
})

function renderRecibidas() {
  $('#rc-subir-card').hidden = !C().puede.preparar
  listaRec.pintar()
  renderRec()
  const el = $('[data-cuenta="recibidas"]')
  if (el) el.textContent = C().recibidas.filter((r) => r.estado === 'pendiente').length
}

/* =================================================================== DIAN */

const DIF_PUNTO = { abierta: 'solicitada', en_revision: 'revisado', resuelta: 'aprobado', descartada: 'borrador' }
const cerrada = (d) => d.estado === 'resuelta' || d.estado === 'descartada'
const dif = (id) => C().dian.diferencias.find((d) => d.id === Number(id))

const listaDif = crearLista({
  el: '#df-list', buscador: '#df-q', chipsEl: '#df-chips',
  datos: () => C().dian.diferencias,
  texto: (d) => [d.documento, d.tercero_nit, d.tercero_nombre, d.detalle, d.responsable, d.resolucion].join(' '),
  vacio: ['Sin diferencias', 'Suba el listado de la DIAN: si todo cuadra con Siigo, aquí no aparece nada.'],
  chips: [
    { id: 'abiertas', lbl: 'Abiertas', f: (d) => !cerrada(d) },
    { id: 'noaparece', lbl: 'Ya no aparecen', f: (d) => !cerrada(d) && !d.vigente, siHay: true },
    { id: 'resuelta', lbl: 'Resueltas', f: (d) => d.estado === 'resuelta', siHay: true },
    { id: 'descartada', lbl: 'Descartadas', f: (d) => d.estado === 'descartada', siHay: true },
    { id: 'todas', lbl: 'Todas', f: () => true },
  ],
  columnas: [
    { k: 'doc', lbl: 'Documento', html: (d) => `<div class="t1">${esc(d.documento || 'Sin número')}</div><div class="t2">${esc(d.tipoTexto)}${d.grupo ? ` · ${d.grupo === 'emitido' ? 'emitido' : 'recibido'}` : ''}</div>`, orden: (d) => d.documento },
    { k: 'ter', lbl: 'Tercero', html: (d) => `${esc(d.tercero_nombre || (d.tercero_nit ? `NIT ${d.tercero_nit}` : ''))}${d.tercero_nombre && d.tercero_nit ? `<div class="t2">NIT ${esc(d.tercero_nit)}</div>` : ''}` },
    { k: 'fecha', lbl: 'Fecha', cls: 'nw', html: (d) => esc(d.fecha_doc ? fmtCorto(d.fecha_doc) : ''), orden: (d) => d.fecha_doc },
    { k: 'val', lbl: 'DIAN / Siigo', cls: 'num der', html: (d) => `${d.valor_dian != null ? esc(pesos(d.valor_dian)) : 'no está'}<div class="t2">${d.valor_siigo != null ? esc(pesos(d.valor_siigo)) : 'no está'}</div>` },
    { k: 'resp', lbl: 'Responsable', html: (d) => esc(d.responsable || '') },
    { k: 'estado', lbl: 'Estado', html: (d) => `${pastilla(DIF_PUNTO[d.estado], d.estadoTexto)}${!cerrada(d) && !d.vigente ? '<div class="t2">Ya no aparece</div>' : ''}`, orden: (d) => d.estado },
  ],
  abrir: (id) => abrirDif(Number(id)),
})

function opcionesResp(actual) {
  const lista = [...C().responsables.map((p) => p.nombre), 'Contadora externa']
  if (actual && !lista.includes(actual)) lista.push(actual)
  return `<option value="">Sin responsable</option>${lista.map((n) => `<option${n === actual ? ' selected' : ''}>${esc(n)}</option>`).join('')}`
}

function abrirDif(id) { abiertos.df = id; renderDif(); $('#df-drawer').hidden = false }
function renderDif() {
  if (abiertos.df == null) return
  const d = dif(abiertos.df)
  if (!d) { $('#df-drawer').hidden = true; abiertos.df = null; return }
  const P = C().puede
  $('#df-titulo').textContent = `${d.tipoTexto}${d.documento ? `: ${d.documento}` : ''}`
  $('#df-sub').innerHTML = `${pastilla(DIF_PUNTO[d.estado], d.estadoTexto)}${!cerrada(d) && !d.vigente ? ' · ya no aparece en el último cruce' : ''}`
  let gestion = ''
  if (P.preparar) {
    gestion = cerrada(d)
      ? `<form class="grupo" id="df-form"><legend>Reabrir</legend><label>Por qué se reabre<input name="texto" maxlength="500" /></label><div class="fin-accion"><button type="button" class="btn-ghost" data-df="abierta">Reabrir</button></div><p class="form-error" id="df-err"></p></form>`
      : `<form class="grupo" id="df-form"><legend>Gestionar</legend>
          <label>Responsable<select name="responsable">${opcionesResp(d.responsable)}</select></label>
          <label>Cómo se resolvió, por qué se descarta o qué se hizo<textarea name="texto" rows="3" maxlength="500"></textarea></label>
          <div class="fin-accion"><button type="button" class="btn-primary" data-df="resuelta">Resuelta</button><button type="button" class="btn-ghost" data-df="descartada">Descartar</button><button type="button" class="btn-ghost" data-df="guardar">Guardar responsable o nota</button></div>
          <p class="form-error" id="df-err"></p></form>`
  } else if (P.comentar) {
    gestion = `<form class="grupo" id="df-form"><legend>Comentar</legend><label>Comentario<textarea name="texto" rows="2" maxlength="500"></textarea></label><div class="fin-accion"><button type="button" class="btn-ghost" data-df="comentar">Agregar comentario</button></div><p class="form-error" id="df-err"></p></form>`
  }
  $('#df-cuerpo').innerHTML = `
    <p class="fin-detalle">${esc(d.detalle)}</p>
    <dl class="fin-dl">
      ${d.tercero_nit || d.tercero_nombre ? `<dt>Tercero</dt><dd>${esc(d.tercero_nombre)}${d.tercero_nit ? ` NIT ${esc(d.tercero_nit)}` : ''}</dd>` : ''}
      ${d.fecha_doc ? `<dt>Fecha del documento</dt><dd>${esc(fmtDate(d.fecha_doc))}</dd>` : ''}
      <dt>Valor en la DIAN</dt><dd>${d.valor_dian != null ? esc(pesos(d.valor_dian)) : 'No está'}</dd>
      <dt>Valor en Siigo</dt><dd>${d.valor_siigo != null ? esc(pesos(d.valor_siigo)) : 'No está'}</dd>
      <dt>Responsable</dt><dd>${esc(d.responsable || 'Sin responsable')}</dd>
      ${d.resolucion ? `<dt>${d.estado === 'descartada' ? 'Por qué se descartó' : 'Resolución'}</dt><dd>${esc(d.resolucion)}</dd>` : ''}
      <dt>Origen</dt><dd>${d.origen === 'manual' ? 'Registrada a mano' : `Cruce con Siigo${d.ultimo_cruce ? ` · último ${esc(fmtCorto(diaBogota(d.ultimo_cruce)))}` : ''}`}</dd>
    </dl>
    ${gestion}
    <fieldset class="grupo"><legend>Historial</legend><ul class="fin-hist">${[...d.historial].reverse().map((h) => `<li><b>${esc(h.por)}</b> ${esc(h.texto)}<small>${esc(fechaHora(h.fecha))}</small></li>`).join('')}</ul></fieldset>`
  const form = $('#df-form')
  $$('[data-df]', $('#df-cuerpo')).forEach((b) => b.addEventListener('click', () => {
    const a = b.dataset.df
    const texto = form?.texto.value.trim() || ''
    F.conBoton(b, $('#df-err'), async () => {
      if (a === 'comentar') await F.enviar('dif_comentar', { id: d.id, texto })
      else if (a === 'guardar') await F.enviar('dif_actualizar', { id: d.id, responsable: form.responsable.value, texto })
      else await F.enviar('dif_actualizar', { id: d.id, estado: a, texto, ...(form?.responsable ? { responsable: form.responsable.value } : {}) })
      F.avisoOk(a === 'resuelta' ? 'Diferencia resuelta' : a === 'descartada' ? 'Diferencia descartada' : a === 'abierta' ? 'Diferencia reabierta' : 'Guardado')
    })
  }))
}

function renderCargas() {
  const cargas = C().dian.cargas
  const P = C().puede
  if (!cargas.length) { $('#dn-cargas').innerHTML = '<p class="muted fin-nota">Todavía no se ha subido ningún listado.</p>'; return }
  $('#dn-cargas').innerHTML = `<h4 class="fin-h4">Listados subidos</h4><ul class="fin-cargas">${cargas.slice(0, 6).map((c) => {
    const cr = c.cruce
    const sin = cr ? Object.entries(cr.sinCruce || {}).map(([t, n]) => `${n} ${t.toLowerCase()}`).join(', ') : ''
    return `<li><div><b>${esc(fmtCorto(c.desde))} a ${esc(fmtCorto(c.hasta))}</b><small>${esc(c.archivo)} · ${c.emitidos} emitidos, ${c.recibidos} recibidos${c.rechazadas ? ` · ${c.rechazadas} rechazados por la DIAN (no se cruzan)` : ''} · ${esc(c.subido_por)}</small>
      ${cr ? `<small>Cruce del ${esc(fmtCorto(diaBogota(c.cruce_at)))}: ${cr.cruzados} cuadran, ${cr.diferencias} diferencias (${cr.nuevas} nuevas)${sin ? `. Sin cruzar: ${esc(sin)}` : ''}${cr.truncado ? '. Siigo devolvió más documentos de los que se leen: puede estar incompleto' : ''}.</small>` : '<small>Sin cruzar con Siigo.</small>'}</div>
      ${P.preparar ? `<button type="button" class="btn-ghost btn-sm" data-cruzar="${c.id}">${cr ? 'Cruzar de nuevo' : 'Cruzar con Siigo'}</button>` : ''}</li>`
  }).join('')}</ul>`
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-cruzar]')
  if (!b) return
  F.conBoton(b, null, async () => { const r = (await F.enviar('dian_cruzar', { carga_id: Number(b.dataset.cruzar) })).resultado; F.avisoOk(`Cruce listo: ${r.cruzados} cuadran, ${r.diferencias} diferencias`) })
})

function renderAntes() {
  const hoy = E().hoy
  const limite = masDias(hoy, 30)
  const obs = E().obligaciones.filter((o) => o.nivel !== 'cerrada' && o.vence >= hoy && o.vence <= limite).sort((a, b) => a.vence.localeCompare(b.vence))
  const abiertas = C().dian.diferencias.filter((d) => !cerrada(d))
  const porMes = {}
  for (const d of abiertas) { const m = (d.fecha_doc || 'sin fecha').slice(0, 7); porMes[m] = (porMes[m] || 0) + 1 }
  const meses = Object.entries(porMes).sort((a, b) => b[0].localeCompare(a[0]))
  $('#dn-antes').innerHTML = `
    ${abiertas.length ? `<p class="fin-aviso warn"><span>${abiertas.length} diferencia${abiertas.length === 1 ? '' : 's'} abierta${abiertas.length === 1 ? '' : 's'} con la DIAN: ${meses.map(([m, n]) => `${n} de ${m === 'sin fecha' ? 'sin fecha' : nombreMes(m)}`).join(', ')}. Revíselas antes de presentar.</span></p>` : '<p class="fin-aviso ok"><span>Sin diferencias abiertas con la DIAN.</span></p>'}
    ${obs.length ? `<ul class="fin-lista-simple">${obs.map((o) => `<li><b>${esc(o.concepto)}</b> <span class="muted">${esc(o.periodo)}</span><span>${esc(fmtCorto(o.vence))} · ${esc(o.plazo)}</span></li>`).join('')}</ul>` : '<p class="muted">No hay obligaciones en los próximos 30 días.</p>'}`
}

$('#dn-form').addEventListener('submit', (ev) => {
  ev.preventDefault()
  const form = ev.currentTarget
  F.conBoton(form.querySelector('button'), $('#dn-err'), async () => {
    const r = (await subirForm(form, 'dian')).resultado
    form.reset()
    const partes = [['ok', `${r.documentos} documentos de Ekosolv del ${fmtCorto(r.desde)} al ${fmtCorto(r.hasta)}.${r.rechazadas ? ` ${r.rechazadas} rechazados por la DIAN no se cruzan.` : ''}${r.omitidas ? ` ${r.omitidas} filas sin datos completos o de otro NIT se omitieron.` : ''}`]]
    if (r.cruce) partes.push([r.cruce.diferencias ? 'warn' : 'ok', `Cruce con Siigo: ${r.cruce.cruzados} cuadran y ${r.cruce.diferencias} diferencias (${r.cruce.nuevas} nuevas en la bitácora).`])
    if (r.aviso) partes.push(['info', r.aviso])
    $('#dn-resultado').innerHTML = avisos(partes)
  })
})

$('#dn-nueva').addEventListener('click', () => {
  $('#cx-kicker').textContent = 'Bitácora DIAN'
  $('#cx-titulo').textContent = 'Registrar una diferencia'
  $('#cx-form').innerHTML = `
    <p class="muted">Para lo que no sale del cruce: una observación de la contadora, un documento que falta, un valor que no cuadra en otro informe.</p>
    <label>Qué no cuadra<textarea name="detalle" rows="3" maxlength="600" required></textarea></label>
    <div class="grid2"><label>Documento<input name="documento" maxlength="80" /></label><label>Fecha del documento<input name="fecha_doc" type="date" /></label></div>
    <div class="grid2"><label>NIT del tercero<input name="tercero_nit" inputmode="numeric" /></label><label>Nombre del tercero<input name="tercero_nombre" /></label></div>
    <div class="grid2"><label>Valor en la DIAN<input name="valor_dian" inputmode="numeric" /></label><label>Valor en Siigo<input name="valor_siigo" inputmode="numeric" /></label></div>
    <label>Responsable<select name="responsable">${opcionesResp('')}</select></label>
    <div class="drawer-actions"><p class="form-error" id="cx-err"></p><button type="submit" class="btn-primary">Registrar</button></div>`
  $('#cx-form').onsubmit = (ev) => {
    ev.preventDefault()
    const f = ev.currentTarget
    const datos = Object.fromEntries(new FormData(f).entries())
    F.conBoton(f.querySelector('[type=submit]'), $('#cx-err'), async () => { const r = await F.enviar('dif_crear', datos); $('#cx-drawer').hidden = true; F.avisoOk('Diferencia registrada'); abrirDif(r.resultado.id) })
  }
  $('#cx-drawer').hidden = false
})

function renderDian() {
  const P = C().puede
  $('#dn-form').closest('.dash-card').querySelector('form').hidden = !P.preparar
  $('#dn-nueva').hidden = !P.preparar
  const av = []
  if (!E().entorno.siigo) av.push(['info', 'Siigo no está conectado: los listados quedan guardados y se cruzan cuando se conecte. Mientras tanto, puede registrar diferencias a mano.'])
  const viejas = C().dian.diferencias.filter((d) => !cerrada(d) && !d.vigente).length
  if (viejas) av.push(['warn', `${viejas} diferencia${viejas === 1 ? '' : 's'} ya no aparece${viejas === 1 ? '' : 'n'} en el último cruce: probablemente ya se corrigieron. Revíselas y ciérrelas.`])
  $('#dn-avisos').innerHTML = avisos(av)
  renderCargas()
  renderAntes()
  listaDif.pintar()
  renderDif()
  const el = $('[data-cuenta="dian"]')
  if (el) el.textContent = C().dian.diferencias.filter((d) => !cerrada(d)).length
}

/* =================================================================== GASTOS BANCARIOS */

const nombreTipo = (id) => C().bancos.tipos.find((t) => t.id === id)?.nombre || id
const nombreBanco = (id) => C().bancos.bancos.find((b) => b.id === id)?.nombre || id
const opcionesTipo = (actual, conNo = true) => `${conNo ? `<option value="no_es"${!actual ? ' selected' : ''}>No es gasto bancario</option>` : ''}${C().bancos.tipos.map((t) => `<option value="${t.id}"${t.id === actual ? ' selected' : ''}>${esc(t.nombre)}</option>`).join('')}<option value="auto">Que lo decidan las reglas</option>`
const mesGastos = () => $('#gs-mes').value || E().hoy.slice(0, 7)
const bancoGastos = () => $('#gs-banco').value

const listaGastos = crearLista({
  el: '#gs-list', buscador: '#gs-q', chipsEl: '#gs-chips',
  datos: () => C().bancos.gastos.filter((m) => m.fecha.startsWith(mesGastos()) && (!bancoGastos() || m.banco === bancoGastos())),
  texto: (m) => [m.descripcion, m.referencia, nombreTipo(m.tipo_gasto)].join(' '),
  vacio: ['Sin gastos bancarios en este mes', 'Cargue el extracto del mes o elija otro mes.'],
  chips: [{ id: 'todos', lbl: 'Todos', f: () => true }, ...['gmf', 'comision', 'iva_comision', 'cuota_manejo', 'transaccion', 'otro'].map((t) => ({ id: t, lbl: t === 'gmf' ? '4x1000' : t === 'comision' ? 'Comisiones' : t === 'iva_comision' ? 'IVA' : t === 'cuota_manejo' ? 'Cuota de manejo' : t === 'transaccion' ? 'Transacciones' : 'Otros', f: (m) => m.tipo_gasto === t, siHay: true }))],
  columnas: [
    { k: 'fecha', lbl: 'Fecha', cls: 'nw', html: (m) => esc(fmtCorto(m.fecha)), orden: (m) => m.fecha },
    { k: 'banco', lbl: 'Banco', html: (m) => `${esc(nombreBanco(m.banco))}<div class="t2">…${esc(m.cuenta)}</div>` },
    { k: 'desc', lbl: 'Descripción', html: (m) => `${esc(m.descripcion)}${m.manual ? '<div class="t2">Clasificado a mano</div>' : ''}` },
    { k: 'tipo', lbl: 'Tipo', html: (m) => (C().puede.preparar ? `<select class="fin-sel-mini" data-clasificar="${m.id}" aria-label="Tipo de gasto">${opcionesTipo(m.tipo_gasto)}</select>` : esc(nombreTipo(m.tipo_gasto))) },
    { k: 'valor', lbl: 'Valor', cls: 'num der', html: (m) => esc(pesos(Math.abs(m.valor))), orden: (m) => Math.abs(m.valor) },
  ],
})

document.addEventListener('change', (e) => {
  const s = e.target.closest('[data-clasificar]')
  if (!s) return
  F.conBoton(s, null, async () => { await F.enviar('gasto_clasificar', { id: Number(s.dataset.clasificar), tipo: s.value }); F.avisoOk('Clasificación guardada') })
})

function renderTotales() {
  const mes = mesGastos()
  const banco = bancoGastos()
  const anio = mes.slice(0, 4)
  const suma = (f) => { const o = {}; for (const m of C().bancos.gastos) if ((!banco || m.banco === banco) && f(m)) o[m.tipo_gasto] = (o[m.tipo_gasto] || 0) + Math.abs(m.valor); return o }
  const delMes = suma((m) => m.fecha.startsWith(mes))
  const delAnio = suma((m) => m.fecha.startsWith(anio) && m.fecha.slice(0, 7) <= mes)
  const tot = (o) => Object.values(o).reduce((a, b) => a + b, 0)
  const extractosMes = C().bancos.extractos.filter((x) => x.desde.slice(0, 7) <= mes && x.hasta.slice(0, 7) >= mes && (!banco || x.banco === banco))
  $('#gs-totales').innerHTML = `
    ${!extractosMes.length ? `<p class="fin-aviso info"><span>No hay extractos cargados que cubran ${esc(nombreMes(mes))}${banco ? ` de ${esc(nombreBanco(banco))}` : ''}.</span></p>` : ''}
    <table class="fin-totales"><thead><tr><th>Tipo</th><th class="der">${esc(nombreMes(mes))}</th><th class="der">Año a la fecha</th></tr></thead><tbody>
      ${C().bancos.tipos.map((t) => `<tr><td>${esc(t.nombre)}</td><td class="der">${delMes[t.id] ? esc(pesos(delMes[t.id])) : '<span class="muted">$0</span>'}</td><td class="der">${delAnio[t.id] ? esc(pesos(delAnio[t.id])) : '<span class="muted">$0</span>'}</td></tr>`).join('')}
    </tbody><tfoot><tr><th>Total</th><th class="der">${esc(pesos(tot(delMes)))}</th><th class="der">${esc(pesos(tot(delAnio)))}</th></tr></tfoot></table>`
}

function renderSinClasificar() {
  const xs = C().bancos.sinClasificar.filter((m) => !bancoGastos() || m.banco === bancoGastos())
  if (!xs.length) { $('#gs-sin').innerHTML = '<p class="muted">No hay salidas sin clasificar.</p>'; return }
  $('#gs-sin').innerHTML = `<div class="tabla-wrap"><table class="tabla"><thead><tr><th>Fecha</th><th>Banco</th><th>Descripción</th><th class="der">Valor</th><th>Tipo</th></tr></thead><tbody>
    ${xs.slice(0, 80).map((m) => `<tr><td class="nw">${esc(fmtCorto(m.fecha))}</td><td>${esc(nombreBanco(m.banco))}</td><td>${esc(m.descripcion)}${m.manual ? '<div class="t2">Marcado: no es gasto bancario</div>' : ''}</td><td class="num der">${esc(pesos(Math.abs(m.valor)))}</td><td>${C().puede.preparar ? `<select class="fin-sel-mini" data-clasificar="${m.id}" aria-label="Tipo de gasto">${opcionesTipo('')}</select>` : ''}</td></tr>`).join('')}
  </tbody></table><div class="tabla-pie"><span>${xs.length > 80 ? `Mostrando 80 de ${xs.length}` : `${xs.length} en total`}</span></div></div>`
}

function renderReglas() {
  const P = C().puede
  $('#gr-nueva').hidden = !P.preparar
  $('#gr-list').innerHTML = `<ul class="fin-reglas">${C().bancos.reglas.map((r) => `<li class="${r.activa ? '' : 'inactiva'}"><div><b>${esc(r.nombre)}</b> <span class="muted">→ ${esc(nombreTipo(r.tipo))}${r.banco ? ` · solo ${esc(nombreBanco(r.banco))}` : ''}${r.activa ? '' : ' · inactiva'}</span><small>${r.palabras.map((p) => `“${esc(p)}”`).join(', ')}</small></div>${P.preparar ? `<button type="button" class="link-btn" data-regla="${r.id}">Editar</button>` : ''}</li>`).join('')}</ul>`
}

function formRegla(r) {
  $('#cx-kicker').textContent = 'Gastos bancarios'
  $('#cx-titulo').textContent = r ? 'Editar regla' : 'Nueva regla'
  $('#cx-form').innerHTML = `
    <label>Nombre<input name="nombre" maxlength="80" value="${esc(r?.nombre || '')}" required /></label>
    <label>Palabras o frases que busca en la descripción, separadas por coma<textarea name="palabras" rows="3" required>${esc((r?.palabras || []).join(', '))}</textarea><small>Sin importar tildes ni mayúsculas. "comision" encuentra "COMISIONES".</small></label>
    <div class="grid2"><label>Tipo de gasto<select name="tipo">${C().bancos.tipos.map((t) => `<option value="${t.id}"${t.id === r?.tipo ? ' selected' : ''}>${esc(t.nombre)}</option>`).join('')}</select></label>
      <label>Banco<select name="banco"><option value="">Todos</option>${C().bancos.bancos.map((b) => `<option value="${b.id}"${b.id === r?.banco ? ' selected' : ''}>${esc(b.nombre)}</option>`).join('')}</select></label></div>
    <div class="grid2"><label>Orden (menor va primero)<input name="orden" type="number" min="0" max="9999" value="${r?.orden ?? 100}" /></label>
      <label class="fin-check"><input type="checkbox" name="activa" ${r?.activa === false ? '' : 'checked'} /><span>Activa</span></label></div>
    <div class="drawer-actions"><p class="form-error" id="cx-err"></p><button type="submit" class="btn-primary">Guardar y reclasificar</button></div>`
  $('#cx-form').onsubmit = (ev) => {
    ev.preventDefault()
    const f = ev.currentTarget
    const datos = { id: r?.id || null, nombre: f.nombre.value, palabras: f.palabras.value, tipo: f.tipo.value, banco: f.banco.value, orden: f.orden.value, activa: f.activa.checked }
    F.conBoton(f.querySelector('[type=submit]'), $('#cx-err'), async () => { const x = (await F.enviar('gasto_regla_guardar', datos)).resultado; $('#cx-drawer').hidden = true; F.avisoOk(`Regla guardada. ${x.cambiados} movimiento${x.cambiados === 1 ? '' : 's'} reclasificado${x.cambiados === 1 ? '' : 's'}.`) })
  }
  $('#cx-drawer').hidden = false
}
$('#gr-nueva').addEventListener('click', () => formRegla(null))
document.addEventListener('click', (e) => { const b = e.target.closest('[data-regla]'); if (b) formRegla(C().bancos.reglas.find((r) => r.id === Number(b.dataset.regla))) })

function renderExtractos() {
  const xs = C().bancos.extractos
  $('#gx-list').innerHTML = xs.length
    ? `<ul class="fin-cargas">${xs.slice(0, 12).map((x) => `<li><div><b>${esc(nombreBanco(x.banco))} …${esc(x.cuenta)}</b><small>${esc(fmtCorto(x.desde))} a ${esc(fmtCorto(x.hasta))} · ${x.movimientos} movimientos, ${x.nuevos} nuevos · ${esc(x.archivo)} · ${esc(x.subido_por)}</small></div></li>`).join('')}</ul>`
    : '<p class="muted">Todavía no hay extractos.</p>'
}

// Carga en dos pasos: revisar lo que se leyó (y elegir columnas si hace falta) y confirmar.
let archivoExtracto = null
function previaHtml(p, banco, cuenta) {
  const enc = p.encabezados.length ? p.encabezados : (p.muestra[0] || []).map((_, i) => `Columna ${i + 1}`)
  const sel = (k) => `<label>${esc(p.campos[k])}<select data-col="${k}"><option value="">Ninguna</option>${enc.map((h, i) => `<option value="${i}"${p.mapeo[k] === i ? ' selected' : ''}>${esc(h || `Columna ${i + 1}`)}</option>`).join('')}</select></label>`
  return `<div class="grupo fin-previa">
    ${p.faltan.length ? `<p class="fin-aviso warn"><span>No se reconocieron las columnas ${esc(p.faltan.join(', '))}. Diga cuál es cuál y vuelva a revisar.</span></p>` : `<p class="fin-aviso ok"><span>Se leyeron ${p.movimientos} movimientos${p.omitidas ? ` (${p.omitidas} filas sin fecha, descripción o valor se omiten)` : ''}. Revise los primeros y confirme.</span></p>`}
    <details ${p.faltan.length ? 'open' : ''}><summary>Columnas</summary>
      <label>Fila de los encabezados<select data-fila>${(p.muestra.length ? p.muestra : [[]]).map((_, i) => `<option value="${Math.max(0, p.fila) + i}"${i === 0 ? ' selected' : ''}>Fila ${Math.max(0, p.fila) + i + 1}</option>`).join('')}</select></label>
      <div class="grid3">${['fecha', 'descripcion', 'referencia', 'valor', 'debito', 'credito'].map(sel).join('')}</div>
      <small class="muted">Use "Valor" si el extracto trae una sola columna con signo, o "Débito" y "Crédito" si las trae separadas.</small>
    </details>
    ${p.ejemplo.length ? `<div class="tabla-wrap"><table class="tabla"><thead><tr><th>Fecha</th><th>Descripción</th><th class="der">Valor</th></tr></thead><tbody>${p.ejemplo.map((m) => `<tr><td class="nw">${esc(fmtCorto(m.fecha))}</td><td>${esc(m.descripcion)}</td><td class="num der${m.valor < 0 ? ' fin-mal' : ''}">${esc(pesos(m.valor))}</td></tr>`).join('')}</tbody></table></div>` : ''}
    <div class="fin-accion"><button type="button" class="btn-ghost" id="gx-revisar">Revisar de nuevo</button>${!p.faltan.length && p.movimientos ? `<button type="button" class="btn-primary" id="gx-confirmar">Cargar ${p.movimientos} movimientos de ${esc(nombreBanco(banco))} …${esc(cuenta)}</button>` : ''}</div>
  </div>`
}
function mapeoElegido() {
  const col = {}
  $$('[data-col]', $('#gx-previa')).forEach((s) => { if (s.value !== '') col[s.dataset.col] = Number(s.value) })
  return JSON.stringify({ fila: Number($('[data-fila]', $('#gx-previa'))?.value || 0), col })
}
async function enviarExtracto(previsualizar, conMapeo) {
  const form = $('#gx-form')
  const fd = new FormData()
  fd.set('destino', 'extracto')
  fd.set('banco', form.banco.value)
  fd.set('cuenta', form.cuenta.value)
  fd.set('archivo', archivoExtracto)
  fd.set('previsualizar', previsualizar ? 'true' : 'false')
  if (conMapeo) fd.set('mapeo', mapeoElegido())
  return (await F.subir(fd)).resultado
}
function mostrarPrevia(r) {
  const form = $('#gx-form')
  if (r.guardado) {
    $('#gx-previa').innerHTML = avisos([['ok', `Extracto cargado: ${r.movimientos} movimientos, ${r.nuevos} nuevos${r.movimientos - r.nuevos ? ` (${r.movimientos - r.nuevos} ya estaban)` : ''}.`]])
    form.reset()
    archivoExtracto = null
    return
  }
  $('#gx-previa').innerHTML = previaHtml(r.previa, form.banco.value, form.cuenta.value)
  const conMapeo = () => r.previa.faltan.length > 0 || $$('[data-col]', $('#gx-previa')).some((s) => s.dataset.cambiado)
  $$('[data-col], [data-fila]', $('#gx-previa')).forEach((s) => s.addEventListener('change', () => { s.dataset.cambiado = '1' }))
  $('#gx-revisar').addEventListener('click', (e) => F.conBoton(e.currentTarget, $('#gx-err'), async () => mostrarPrevia(await enviarExtracto(true, true))))
  $('#gx-confirmar')?.addEventListener('click', (e) => F.conBoton(e.currentTarget, $('#gx-err'), async () => mostrarPrevia(await enviarExtracto(false, conMapeo()))))
}
$('#gx-form').addEventListener('submit', (ev) => {
  ev.preventDefault()
  const form = ev.currentTarget
  archivoExtracto = form.archivo.files[0] || null
  F.conBoton(form.querySelector('[type=submit]'), $('#gx-err'), async () => mostrarPrevia(await enviarExtracto(true, false)))
})

let gastosListo = false
function renderGastos() {
  const P = C().puede
  if (!gastosListo) {
    $('#gs-mes').value = E().hoy.slice(0, 7)
    $('#gs-banco').innerHTML = `<option value="">Todos los bancos</option>${C().bancos.bancos.map((b) => `<option value="${b.id}">${esc(b.nombre)}</option>`).join('')}`
    $('#gx-form').banco.innerHTML = `<option value="">Elija</option>${C().bancos.bancos.map((b) => `<option value="${b.id}">${esc(b.nombre)}</option>`).join('')}`
    for (const id of ['#gs-mes', '#gs-banco']) $(id).addEventListener('change', () => { renderTotales(); listaGastos.pintar(); renderSinClasificar() })
    gastosListo = true
  }
  $('#gx-form').closest('.dash-card').hidden = !P.preparar
  renderTotales()
  listaGastos.pintar()
  renderSinClasificar()
  renderReglas()
  renderExtractos()
}

/* =================================================================== PROVISIONES */

function renderProvisiones() {
  const pv = C().provisiones
  const P = C().puede
  const p = pv.parametros
  const av = []
  if (!p.confirmado) av.push(['warn', `Los parámetros de ${p.anio} están por confirmar (salario mínimo ${pesos(p.smmlv)}, auxilio ${pesos(p.auxilio)}). El decreto del mínimo de 2026 tuvo una suspensión provisional: confírmelos con la contadora.`])
  if (Number(E().hoy.slice(0, 4)) > p.anio) av.push(['warn', `Los parámetros son de ${p.anio}: actualice el salario mínimo y el auxilio del año.`])
  if (pv.sinCalcular.length) av.push(['info', `${pv.sinCalcular.length} persona${pv.sinCalcular.length === 1 ? '' : 's'} de Talento Humano sin calcular: ${[...new Set(pv.sinCalcular.map((x) => x.motivo))].join(' ')}`])
  if (pv.acumulado.vacacionesEstimadas) av.push(['info', `Vacaciones estimadas para ${pv.acumulado.vacacionesEstimadas} persona${pv.acumulado.vacacionesEstimadas === 1 ? '' : 's'} sin saldo en Talento Humano.`])
  if (!pv.totalesMes.personas && !pv.sinCalcular.length) av.push(['info', 'No hay empleados en Talento Humano. Las provisiones salen de las fichas de cada empleado (salario, contrato e ingreso).'])
  $('#pv2-avisos').innerHTML = avisos(av)

  const caja = pv.caja
  const k = [
    ['Provisión del mes', pesos(pv.totalesMes.prestaciones), '#1f8a8a', `Prestaciones de ${pv.totalesMes.personas} persona${pv.totalesMes.personas === 1 ? '' : 's'}`],
    ['Aportes del mes', pesos(pv.totalesMes.aportes), '#2f80c9', 'Seguridad social y parafiscales'],
    ['Causado sin pagar', pesos(pv.acumulado.total), '#8b5cf6', 'Lo que se le debe hoy al equipo'],
    ['Caja después de compromisos', caja.diferencia == null ? 'Sin saldo' : pesos(caja.diferencia), caja.alcanza === false ? '#d8453a' : '#46a85b', caja.saldo == null ? 'Registre el saldo en bancos' : `Saldo del ${fmtCorto(caja.fechaSaldo)}`, caja.alcanza === false],
  ]
  $('#pv2-kpis').innerHTML = k.map(([l, n, c, sub, alerta]) => `<div class="kpi${alerta ? ' is-alerta' : ''}" style="--c:${c}"><span class="kpi-lbl">${esc(l)}</span><span class="kpi-num">${esc(n)}</span><span class="kpi-sub">${esc(sub)}</span></div>`).join('')

  const filas = [
    ['Cesantías causadas', pv.acumulado.cesantias],
    ['Intereses de cesantías', pv.acumulado.intereses],
    ['Prima del semestre', pv.acumulado.prima],
    ['Vacaciones pendientes', pv.acumulado.vacaciones],
    ...caja.compromisos.map((c) => [c.concepto + (c.fecha ? ` · vence ${fmtCorto(c.fecha)}` : ''), c.valor]),
  ]
  $('#pv2-caja').innerHTML = `
    ${caja.alcanza === false ? `<p class="fin-aviso warn"><span>La caja no alcanza: faltan ${esc(pesos(-caja.diferencia))} para cubrir lo causado con los trabajadores y lo ya comprometido.</span></p>` : caja.alcanza ? `<p class="fin-aviso ok"><span>Alcanza: después de provisiones y compromisos quedan ${esc(pesos(caja.diferencia))}.</span></p>` : ''}
    ${caja.saldoViejo ? '<p class="fin-aviso info"><span>El saldo tiene más de una semana: actualícelo para que el cálculo sea real.</span></p>' : ''}
    <table class="fin-totales"><tbody>
      <tr><td>Saldo en bancos${caja.fechaSaldo ? ` (${esc(fmtCorto(caja.fechaSaldo))})` : ''}</td><td class="der"><b>${caja.saldo == null ? 'Sin registrar' : esc(pesos(caja.saldo))}</b></td></tr>
      ${filas.map(([t, v]) => `<tr><td>${esc(t)}</td><td class="der">− ${esc(pesos(v))}</td></tr>`).join('')}
    </tbody><tfoot><tr><th>${caja.diferencia == null ? 'Necesario' : 'Queda'}</th><th class="der${caja.alcanza === false ? ' fin-mal' : ''}">${esc(pesos(caja.diferencia == null ? caja.necesario : caja.diferencia))}</th></tr></tfoot></table>
    <p class="muted fin-nota">Compromisos: pagos a proveedores aprobados sin pagar e impuestos con valor del borrador que vencen en 30 días.</p>
    ${P.preparar ? `<form class="fin-inline fin-subir-linea" id="pv2-saldo"><label>Fecha<input type="date" name="fecha" value="${E().hoy}" max="${E().hoy}" /></label><label>Saldo total en bancos<input name="valor" inputmode="numeric" required /></label><label>Nota<input name="nota" maxlength="200" placeholder="Bancolombia + Bogotá" /></label><button class="btn-primary btn-sm">Registrar saldo</button></form><p class="form-error" id="pv2-saldo-err"></p>` : ''}
    ${pv.saldos.length > 1 ? `<details><summary>Saldos anteriores</summary><ul class="fin-lista-simple">${pv.saldos.slice(1).map((s) => `<li><b>${esc(pesos(s.valor))}</b><span>${esc(fmtCorto(s.fecha))}${s.nota ? ` · ${esc(s.nota)}` : ''}</span></li>`).join('')}</ul></details>` : ''}`
  $('#pv2-saldo')?.addEventListener('submit', (ev) => {
    ev.preventDefault()
    const f = ev.currentTarget
    F.conBoton(f.querySelector('button'), $('#pv2-saldo-err'), async () => { await F.enviar('caja_saldo', { fecha: f.fecha.value, valor: f.valor.value.replace(/[^\d-]/g, ''), nota: f.nota.value }); F.avisoOk('Saldo registrado') })
  })

  $('#pv2-proximos').innerHTML = pv.proximos.length
    ? `<ul class="fin-lista-simple">${pv.proximos.map((x) => `<li><b>${esc(x.concepto)}</b><span>${esc(fmtDate(x.fecha))} · ${esc(pesos(x.valor))}</span></li>`).join('')}</ul><p class="muted fin-nota">Valor causado a hoy; al llegar la fecha será mayor.</p>`
    : '<p class="muted">No hay pagos legales en los próximos 75 días.</p>'

  $('#pv2-mes-titulo').textContent = `Provisión de ${nombreMes(pv.mes)}`
  $('#pv2-mes-sub').textContent = pv.verDetalle ? 'Por persona, con los salarios de Talento Humano.' : 'Totales. El detalle por persona lo ven Gerencia y el administrador.'
  const t = pv.totalesMes
  const totalesHtml = `<table class="fin-totales"><tbody>
    <tr><td>Salarios</td><td class="der">${esc(pesos(t.salarios))}</td></tr><tr><td>Auxilio de transporte</td><td class="der">${esc(pesos(t.auxilio))}</td></tr>
    <tr><td>Cesantías</td><td class="der">${esc(pesos(t.cesantias))}</td></tr><tr><td>Intereses de cesantías</td><td class="der">${esc(pesos(t.intereses))}</td></tr>
    <tr><td>Prima</td><td class="der">${esc(pesos(t.prima))}</td></tr><tr><td>Vacaciones</td><td class="der">${esc(pesos(t.vacaciones))}</td></tr>
    <tr><td>Aportes del empleador</td><td class="der">${esc(pesos(t.aportes))}</td></tr>
  </tbody><tfoot><tr><th>Costo del mes (salarios, auxilio, provisiones y aportes)</th><th class="der">${esc(pesos(t.salarios + t.auxilio + t.prestaciones + t.aportes))}</th></tr></tfoot></table>`
  const detalle = pv.detalle && pv.detalle.some((x) => x.aplica)
    ? `<div class="tabla-wrap"><table class="tabla"><thead><tr><th>Persona</th><th class="der">Salario</th><th class="der">Cesantías e intereses</th><th class="der">Prima</th><th class="der">Vacaciones</th><th class="der">Aportes</th><th class="der">Causado sin pagar</th></tr></thead><tbody>
        ${pv.detalle.filter((x) => x.aplica).map((x) => `<tr><td><div class="t1">${esc(x.nombre)}</div>${x.dias < 30 ? `<div class="t2">${x.dias} días del mes</div>` : ''}${x.avisos.map((a) => `<div class="t2 fin-mal">${esc(a)}</div>`).join('')}</td><td class="num der">${esc(pesos(x.salario))}</td><td class="num der">${esc(pesos(x.cesantias + x.intereses))}</td><td class="num der">${esc(pesos(x.prima))}</td><td class="num der">${esc(pesos(x.vacaciones))}</td><td class="num der">${esc(pesos(x.aportes))}</td><td class="num der">${esc(pesos(x.acumulado))}</td></tr>`).join('')}
      </tbody></table></div>
      ${pv.sinCalcular.length ? `<ul class="fin-lista-simple">${pv.sinCalcular.map((x) => `<li><b>${esc(x.nombre)}</b><span>${esc(x.motivo)}</span></li>`).join('')}</ul>` : ''}`
    : pv.detalle && pv.sinCalcular.length ? `<ul class="fin-lista-simple">${pv.sinCalcular.map((x) => `<li><b>${esc(x.nombre)}</b><span>${esc(x.motivo)}</span></li>`).join('')}</ul>` : ''
  $('#pv2-detalle').innerHTML = totalesHtml + detalle

  $('#pv2-param').innerHTML = `
    <div class="grid3">
      <label>Año<input name="anio" type="number" min="2024" max="2100" value="${p.anio}" ${P.parametros ? '' : 'disabled'} /></label>
      <label>Salario mínimo<input name="smmlv" inputmode="numeric" value="${p.smmlv}" ${P.parametros ? '' : 'disabled'} /></label>
      <label>Auxilio de transporte<input name="auxilio" inputmode="numeric" value="${p.auxilio}" ${P.parametros ? '' : 'disabled'} /></label>
    </div>
    <div class="grid3">
      <label>ARL (%)<input name="arl" inputmode="decimal" value="${String(p.arl).replace('.', ',')}" ${P.parametros ? '' : 'disabled'} /><small>Riesgo I: 0,522</small></label>
      <label class="fin-check"><input type="checkbox" name="exonerada" ${p.exonerada ? 'checked' : ''} ${P.parametros ? '' : 'disabled'} /><span>Exonerada de salud, ICBF y SENA (art. 114-1 E.T.) para quienes ganan menos de 10 mínimos</span></label>
      <label class="fin-check"><input type="checkbox" name="confirmado" ${p.confirmado ? 'checked' : ''} ${P.parametros ? '' : 'disabled'} /><span>La contadora confirmó estos valores</span></label>
    </div>
    ${P.parametros ? '<div class="fin-accion"><button class="btn-primary">Guardar parámetros</button><p class="form-error" id="pv2-param-err"></p></div>' : ''}`
  $('#pv2-param').onsubmit = (ev) => {
    ev.preventDefault()
    const f = ev.currentTarget
    F.conBoton(f.querySelector('button'), $('#pv2-param-err'), async () => {
      await F.enviar('nom_parametros', { anio: f.anio.value, smmlv: f.smmlv.value.replace(/\D/g, ''), auxilio: f.auxilio.value.replace(/\D/g, ''), arl: f.arl.value, exonerada: f.exonerada.checked, confirmado: f.confirmado.checked })
      F.avisoOk('Parámetros guardados')
    })
  }
}

/* =================================================================== */

function renderTodo() {
  renderRecibidas()
  renderDian()
  renderGastos()
  renderProvisiones()
}
F.alRepintar(renderTodo)
renderTodo()
const q = new URLSearchParams(location.search)
if (q.get('recibida')) { F.irA('recibidas'); abrirRec(Number(q.get('recibida'))) }
if (q.get('diferencia')) { F.irA('dian'); abrirDif(Number(q.get('diferencia'))) }
