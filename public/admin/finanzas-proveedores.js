// Pagos a proveedores dentro de Finanzas: proveedores con su cuenta
// verificada, cambios de cuenta con llamada de confirmación y pagos que
// aprueba Gerencia (sobre el tope, con factura y Siigo). Usa el estado y el
// envío de finanzas.js (window.FIN); el servidor vuelve a validar todo.
import { $, $$, esc, fmtDate, fmtCorto, estado as pastilla, crearLista } from './comun.js'

const F = window.FIN
if (!F) throw new Error('Falta finanzas.js')
const API_ARCHIVO = '/api/admin/finanzas/archivo'
const E = () => F.estado()
const PP = () => E().proveedoresPago
const pesos = F.pesos
const soloDigitos = F.soloDigitos
const fechaHora = (iso) => new Date(iso).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota' })
const PAGO_TXT = { por_aprobar: 'Por aprobar', aprobado: 'Aprobado, por pagar', pagado: 'Pagado', rechazado: 'Devuelto', anulado: 'Anulado' }
const CUENTA_PUNTO = { por_verificar: 'solicitada', verificada: 'activa', rechazada: 'cancelada', reemplazada: 'borrador', inactiva: 'borrador' }
const prov = (id) => PP().proveedores.find((p) => p.id === Number(id))
const pagoP = (id) => PP().pagos.find((p) => p.id === Number(id))
const cuentaDe = (id) => { for (const p of PP().proveedores) { const c = p.cuentas.find((x) => x.id === Number(id)); if (c) return { c, p } } return null }
const vigente = (p) => p.cuentas.find((c) => c.estado === 'verificada') || null
const enm = (n) => { const d = String(n || ''); return d.length <= 4 ? d : '…' + d.slice(-4) }

// finanzas.js aplica el estado nuevo que devuelve la subida.
const enviarArchivo = (fd) => F.subir(fd)

/* ---------- Avisos y tope ---------- */
function renderBarra() {
  const pp = PP()
  const P = pp.puede
  $('#pp-nuevo-prov').hidden = !(P.preparar || P.autorizar)
  $('#pp-nuevo-pago').hidden = !P.preparar
  $('#pp-tope').innerHTML = `<span class="fin-pp-tope"><span>Tope: <b>${esc(pp.tope ? pesos(pp.tope) : 'sin tope')}</b></span><small>Sobre este valor el pago exige factura y Siigo</small></span>${P.autorizar ? '<button type="button" class="link-btn" id="pp-tope-editar">Cambiar</button>' : ''}`
  const av = []
  const porVerificar = pp.proveedores.filter((p) => p.porVerificar)
  if (porVerificar.length) av.push(['warn', `${porVerificar.length} cuenta${porVerificar.length === 1 ? '' : 's'} de proveedor esperando a Gerencia: ${porVerificar.map((p) => p.nombre).join(', ')}.`])
  const bloqueados = pp.pagos.filter((p) => p.estado === 'aprobado' && p.control.chequeos.some((c) => c.id === 'destino' && c.ok === false))
  if (bloqueados.length) av.push(['warn', `${bloqueados.length} pago${bloqueados.length === 1 ? '' : 's'} aprobado${bloqueados.length === 1 ? '' : 's'} ya no se puede${bloqueados.length === 1 ? '' : 'n'} hacer porque la cuenta del proveedor cambió o se desactivó: anúlelo${bloqueados.length === 1 ? '' : 's'} y prepárelo${bloqueados.length === 1 ? '' : 's'} de nuevo.`])
  if (!E().cuentas.some((c) => c.activa)) av.push(['warn', 'No hay cuentas de origen autorizadas (Ajustes): sin ellas no se pueden preparar pagos.'])
  const sinAviso = pp.pagos.filter((p) => p.estado === 'pagado' && (p.aviso_estado === 'fallido' || p.aviso_estado === 'sin_correo'))
  if (P.preparar && sinAviso.length) av.push(['warn', `${sinAviso.length} pago${sinAviso.length === 1 ? '' : 's'} hecho${sinAviso.length === 1 ? '' : 's'} sin aviso al proveedor (correo faltante o error de envío). Ábralo${sinAviso.length === 1 ? '' : 's'} desde "Pagados" y reenvíe el aviso.`])
  if (P.preparar && !E().entorno.siigo) av.push(['info', 'Siigo no está conectado: para pagos sobre el tope, Finanzas deja constancia de que lo revisó a mano.'])
  $('#pp-avisos').innerHTML = av.map(([t, txt]) => `<div class="fin-aviso ${t}"><span>${esc(txt)}</span></div>`).join('')
  const n = pp.pagos.filter((p) => p.estado === 'por_aprobar').length + pp.proveedores.reduce((a, p) => a + p.porVerificar, 0)
  const el = $('[data-cuenta="ppagos"]')
  if (el) el.textContent = n
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('#pp-tope-editar')) return
  const pp = PP()
  $('#pp-tope').innerHTML = `<form class="fin-inline" id="pp-tope-form"><label>Tope en pesos<input name="tope" inputmode="numeric" value="${pp.tope}" /></label><button class="btn-primary btn-sm">Guardar</button><button type="button" class="btn-ghost btn-sm" id="pp-tope-cancelar">Cancelar</button><p class="form-error" id="pp-tope-err"></p></form>`
  $('#pp-tope-cancelar').addEventListener('click', renderBarra)
  $('#pp-tope-form').addEventListener('submit', (ev) => {
    ev.preventDefault()
    F.conBoton(ev.currentTarget.querySelector('button'), $('#pp-tope-err'), async () => { await F.enviar('prov_guardar_tope', { tope: soloDigitos(ev.currentTarget.tope.value) }); F.avisoOk('Tope guardado') })
  })
})

/* ---------- Listas ---------- */
const listaPagos = crearLista({
  el: '#pp-list', chipsEl: '#pp-chips',
  datos: () => PP().pagos,
  texto: (p) => [p.proveedor?.nombre, p.proveedor?.nit, p.factura, p.concepto, p.preparadoNombre].join(' '),
  vacio: ['Sin pagos a proveedores', 'Prepare el primero con el botón de arriba. Antes, el proveedor necesita una cuenta verificada.'],
  chips: [
    { id: 'por_aprobar', lbl: 'Por aprobar', f: (p) => p.estado === 'por_aprobar' },
    { id: 'aprobado', lbl: 'Por pagar', f: (p) => p.estado === 'aprobado' },
    { id: 'pagado', lbl: 'Pagados', f: (p) => p.estado === 'pagado' },
    { id: 'otros', lbl: 'Devueltos y anulados', f: (p) => p.estado === 'rechazado' || p.estado === 'anulado', siHay: true },
    { id: 'todos', lbl: 'Todos', f: () => true },
  ],
  columnas: [
    { k: 'prov', lbl: 'Proveedor', html: (p) => `<div class="t1">${esc(p.proveedor?.nombre || 'Proveedor')}</div><div class="t2">Factura ${esc(p.factura)}</div>`, orden: (p) => p.proveedor?.nombre || '' },
    { k: 'valor', lbl: 'Valor', cls: 'num der', html: (p) => `${esc(pesos(p.valor))}${p.sobreTope ? '<div class="t2">Sobre el tope</div>' : ''}`, orden: (p) => p.valor },
    { k: 'destino', lbl: 'Cuenta destino', html: (p) => esc(p.destino ? `${p.destino.banco} ${p.destino.numero}` : 'Sin cuenta') },
    { k: 'prep', lbl: 'Preparó', html: (p) => `${esc(p.preparadoNombre)}<div class="t2">${esc(fmtCorto(p.preparado_at.slice(0, 10)))}</div>`, orden: (p) => p.preparado_at },
    { k: 'control', lbl: 'Control', html: (p) => { const ch = p.control?.chequeos || []; const ok = ch.filter((c) => c.ok === true).length; return `<span class="fin-control ${ch.some((c) => c.ok === false) ? 'mal' : ''}">${ok} de ${ch.length}</span>` } },
    { k: 'estado', lbl: 'Estado', html: (p) => pastilla(p.estado, PAGO_TXT[p.estado]), orden: (p) => p.estado },
  ],
  abrir: (id) => abrirPago(Number(id)),
})

const listaProv = crearLista({
  el: '#pv-list', buscador: '#pv-q', chipsEl: '#pv-chips',
  datos: () => PP().proveedores,
  texto: (p) => [p.nombre, p.nit, p.correo].join(' '),
  vacio: ['Sin proveedores', 'Cree el proveedor con su teléfono de confirmación y cargue su cuenta con el certificado bancario.'],
  chips: [
    { id: 'activos', lbl: 'Activos', f: (p) => p.activo },
    { id: 'porverificar', lbl: 'Cuenta por verificar', f: (p) => p.porVerificar > 0, siHay: true },
    { id: 'sincuenta', lbl: 'Sin cuenta verificada', f: (p) => p.activo && !vigente(p), siHay: true },
    { id: 'todos', lbl: 'Todos', f: () => true },
  ],
  columnas: [
    { k: 'nombre', lbl: 'Proveedor', html: (p) => `<div class="t1">${esc(p.nombre)}</div><div class="t2">NIT ${esc(p.nit)}</div>`, orden: (p) => p.nombre },
    { k: 'cuenta', lbl: 'Cuenta verificada', html: (p) => { const c = vigente(p); return c ? `${esc(c.banco)} ${esc(c.tipo)} ${esc(enm(c.numero))}<div class="t2">${esc(c.titular)}</div>` : '<span class="muted">Ninguna</span>' } },
    { k: 'pend', lbl: 'Pendiente', html: (p) => (p.porVerificar ? pastilla('solicitada', 'Cuenta por verificar') : p.activo ? '' : pastilla('borrador', 'Desactivado')) },
    { k: 'tel', lbl: 'Teléfono de confirmación', cls: 'nw', html: (p) => esc(p.telefono) },
  ],
  abrir: (id) => abrirProv(Number(id)),
})

/* ---------- Ficha del proveedor ---------- */
const pvDrawer = $('#pv-drawer')
let pvAbierto = null
function abrirProv(id) { pvAbierto = id; renderProv(); pvDrawer.hidden = false }

function cuentaHtml(c, p, P) {
  const conf = c.confirmacion ? `<dt>Llamada</dt><dd>Al ${esc(c.confirmacion.telefono)} el ${esc(fmtDate(c.confirmacion.fecha))}, con ${esc(c.confirmacion.con_quien)}</dd>` : ''
  let acciones = ''
  if (c.estado === 'por_verificar' && P.verificar) {
    const listo = c.chequeos.every((x) => x.ok)
    acciones = `<ul class="fin-chequeos">${c.chequeos.map((x) => `<li class="${x.ok ? '' : 'mal'}"><span class="fin-ck ${x.ok ? 'ok' : 'mal'}">${x.ok ? '✓' : '✕'}</span><div><b>${esc(x.titulo)}</b><small>${esc(x.detalle)}</small></div></li>`).join('')}</ul>
      ${listo ? `<label class="fin-check"><input type="checkbox" data-confirmo="${c.id}" /><span>Comparé el certificado bancario con el banco, el número y el titular de esta cuenta.</span></label>` : ''}
      <div class="fin-accion"><button type="button" class="btn-primary" data-verificar="${c.id}" ${listo ? '' : 'disabled'}>Verificar la cuenta</button><button type="button" class="btn-ghost" data-rechazar-cuenta="${c.id}">Rechazar</button><p class="form-error" id="cta-err-${c.id}"></p></div><div id="cta-extra-${c.id}"></div>`
  } else if (c.estado === 'por_verificar') {
    acciones = '<p class="muted">Esperando a que Gerencia la verifique.</p>'
  } else if (c.estado === 'verificada' && P.autorizar) {
    acciones = `<div class="fin-accion"><button type="button" class="btn-ghost btn-sm" data-desactivar-cuenta="${c.id}">Desactivar esta cuenta</button><p class="form-error" id="cta-err-${c.id}"></p></div><div id="cta-extra-${c.id}"></div>`
  }
  return `<article class="fin-pp-cuenta ${c.estado}">
    <header>${pastilla(CUENTA_PUNTO[c.estado], c.estadoTexto)}${c.es_cambio ? pastilla('solicitada', 'Cambio de cuenta') : ''}<b>${esc(c.banco)} ${esc(c.tipo)}</b></header>
    <dl class="fin-dl">
      <dt>Número</dt><dd class="mono">${esc(c.numero)}</dd>
      <dt>Titular</dt><dd>${esc(c.titular)} · ${esc(c.titular_doc)}</dd>
      ${c.tercero_motivo ? `<dt>A nombre de otro</dt><dd class="fin-mal">${esc(c.tercero_motivo)}</dd>` : ''}
      <dt>Certificado</dt><dd>${c.tiene_certificado ? `<a href="${API_ARCHIVO}?certificado=${c.id}" target="_blank" rel="noopener">${esc(c.certificado_nombre || 'Ver certificado')}</a>` : 'Sin certificado'}</dd>
      ${conf}
      <dt>Cargó</dt><dd>${esc(c.cargadaNombre)} · ${esc(fmtCorto(c.created_at.slice(0, 10)))}</dd>
      ${c.verificadaNombre ? `<dt>${c.estado === 'rechazada' ? 'Rechazó' : 'Verificó'}</dt><dd>${esc(c.verificadaNombre)}${c.verificada_at ? ` · ${esc(fmtCorto(c.verificada_at.slice(0, 10)))}` : ''}</dd>` : ''}
      ${c.motivo_rechazo ? `<dt>Motivo</dt><dd>${esc(c.motivo_rechazo)}</dd>` : ''}
    </dl>
    ${acciones}
  </article>`
}

function formCuentaHtml(p) {
  const v = vigente(p)
  return `<form class="grupo" id="cta-form">
    <legend>${v ? 'Cambiar la cuenta del proveedor' : 'Cargar la cuenta del proveedor'}</legend>
    ${v ? `<div class="fin-aviso warn"><span>Este proveedor ya tiene una cuenta verificada. Si pidió el cambio por correo o por mensaje, <b>llame al teléfono de la ficha (${esc(p.telefono)})</b>, nunca al que venga en el mensaje, y confirme el cambio antes de cargarlo.</span></div>` : ''}
    <div class="grid2">
      <label>Banco<input name="banco" list="pp-bancos" required /></label>
      <label>Tipo<select name="tipo"><option value="ahorros">Ahorros</option><option value="corriente">Corriente</option></select></label>
      <label>Número de cuenta<input name="numero" inputmode="numeric" required /></label>
      <label>Titular (como en el certificado)<input name="titular" value="${esc(p.nombre)}" required /></label>
      <label>NIT o cédula del titular<input name="titular_doc" inputmode="numeric" value="${esc(p.nit)}" required /></label>
    </div>
    <label id="cta-tercero" hidden>¿Por qué la cuenta está a nombre de otra persona?<textarea name="tercero_motivo" rows="2"></textarea></label>
    ${v ? `<fieldset class="grupo fin-mini"><legend>Llamada de confirmación</legend>
      <div class="grid2">
        <label>Teléfono al que llamó<input name="conf_telefono" value="${esc(p.telefono)}" readonly /></label>
        <label>Fecha de la llamada<input type="date" name="conf_fecha" value="${esc(E().hoy)}" max="${esc(E().hoy)}" required /></label>
      </div>
      <label>Con quién habló<input name="conf_con_quien" placeholder="Nombre y cargo" required /></label>
    </fieldset>` : ''}
    <label>Certificado bancario (PDF o imagen, hasta 4 MB)<input type="file" name="archivo" accept="application/pdf,image/png,image/jpeg" required /></label>
    <div class="drawer-actions"><p class="form-error" id="cta-err"></p><button type="submit" class="btn-primary">Enviar a Gerencia para verificar</button></div>
  </form>
  <datalist id="pp-bancos"><option value="Bancolombia"><option value="Banco de Bogotá"><option value="Davivienda"><option value="BBVA"><option value="Banco de Occidente"><option value="Banco Popular"><option value="Banco AV Villas"><option value="Scotiabank Colpatria"><option value="Banco Caja Social"><option value="Itaú"><option value="Banco Agrario"><option value="Nequi"><option value="Daviplata"></datalist>`
}

function renderProv() {
  if (pvDrawer.hidden && pvAbierto == null) return
  const p = prov(pvAbierto)
  if (!p) { pvDrawer.hidden = true; pvAbierto = null; return }
  const P = PP().puede
  const editar = P.preparar || P.autorizar
  $('#pv-titulo').textContent = p.nombre
  $('#pv-sub').innerHTML = `NIT ${esc(p.nit)} · ${p.activo ? 'Activo' : pastilla('borrador', 'Desactivado')}`
  const pendiente = p.cuentas.some((c) => c.estado === 'por_verificar')
  const eventos = PP().eventos.filter((e) => e.proveedor_id === p.id)
  const enUso = p.cuentas.filter((c) => c.estado === 'verificada' || c.estado === 'por_verificar')
  const historicas = p.cuentas.filter((c) => !enUso.includes(c))
  $('#pv-cuerpo').innerHTML = `
    <fieldset class="grupo"><legend>Cuentas</legend>
      ${enUso.length ? enUso.map((c) => cuentaHtml(c, p, P)).join('') : '<p class="muted">Sin cuenta verificada: no se le puede pagar todavía.</p>'}
      ${historicas.length ? `<details class="fin-pp-hist"><summary>Cuentas anteriores (${historicas.length})</summary>${historicas.map((c) => cuentaHtml(c, p, P)).join('')}</details>` : ''}
    </fieldset>
    ${P.preparar && p.activo && !pendiente ? formCuentaHtml(p) : ''}
    <form class="grupo" id="pv-datos">
      <legend>Datos</legend>
      <div class="grid2">
        <label>Nombre o razón social<input name="nombre" value="${esc(p.nombre)}" ${editar ? '' : 'disabled'} /></label>
        <label>Correo para avisos de pago<input name="correo" type="email" value="${esc(p.correo)}" ${editar ? '' : 'disabled'} />${p.correo ? '' : '<small class="muted">Sin correo, el proveedor no recibe el aviso de pago.</small>'}</label>
        <label>Teléfono de confirmación<input name="telefono" value="${esc(p.telefono)}" ${P.autorizar ? '' : 'disabled'} /><small class="muted">${P.autorizar ? 'Se usa para confirmar cambios de cuenta. Cámbielo solo con un número que Ekosolv ya conozca.' : 'Lo cambia Gerencia.'}</small></label>
        ${P.autorizar ? `<label class="fin-check"><input type="checkbox" name="activo" ${p.activo ? 'checked' : ''} /><span>Proveedor activo</span></label>` : ''}
      </div>
      ${editar ? '<div class="drawer-actions"><p class="form-error" id="pv-err"></p><button type="submit" class="btn-primary">Guardar datos</button></div>' : ''}
    </form>
    ${eventos.length ? `<fieldset class="grupo"><legend>Historial</legend><ul class="fin-hist">${eventos.map((e) => `<li><b>${esc(e.usuario)}</b> ${esc(e.detalle || e.accion)}<small>${esc(fechaHora(e.created_at))}</small></li>`).join('')}</ul></fieldset>` : ''}
  `
  const f = $('#cta-form')
  if (f) {
    const ter = () => { $('#cta-tercero').hidden = soloDigitos(f.titular_doc.value).replace(/^0+/, '') === p.nit.replace(/^0+/, '') }
    f.titular_doc.addEventListener('input', ter)
    ter()
    f.addEventListener('submit', (e) => {
      e.preventDefault()
      const fd = new FormData(f)
      fd.set('destino', 'prov_cuenta')
      fd.set('proveedor_id', String(p.id))
      F.conBoton(f.querySelector('[type=submit]'), $('#cta-err'), async () => { await enviarArchivo(fd); F.avisoOk('Cuenta enviada a Gerencia') })
    })
  }
  $('#pv-datos').addEventListener('submit', (e) => {
    e.preventDefault()
    const d = e.currentTarget
    const datos = { id: p.id, nombre: d.nombre.value, correo: d.correo.value }
    if (P.autorizar) { datos.telefono = d.telefono.value; datos.activo = d.activo.checked }
    F.conBoton(d.querySelector('[type=submit]'), $('#pv-err'), async () => { await F.enviar('prov_editar', datos); F.avisoOk('Datos guardados') })
  })
  $$('[data-verificar]', pvDrawer).forEach((b) => b.addEventListener('click', () => {
    const id = Number(b.dataset.verificar)
    const marcado = $(`[data-confirmo="${id}"]`, pvDrawer)?.checked === true
    F.conBoton(b, $(`#cta-err-${id}`), async () => { await F.enviar('prov_verificar_cuenta', { id, confirmo: marcado }); F.avisoOk('Cuenta verificada') })
  }))
  const formMotivo = (id, titulo, boton, accion, ok) => {
    $(`#cta-extra-${id}`).innerHTML = `<form class="grupo fin-mini" data-motivo="${id}"><legend>${esc(titulo)}</legend><label>Motivo<textarea name="motivo" rows="2" required></textarea></label><div class="drawer-actions"><p class="form-error" id="mot-err-${id}"></p><button type="submit" class="btn-primary">${esc(boton)}</button></div></form>`
    $(`[data-motivo="${id}"]`).addEventListener('submit', (e) => { e.preventDefault(); F.conBoton(e.currentTarget.querySelector('button'), $(`#mot-err-${id}`), async () => { await F.enviar(accion, { id, motivo: e.currentTarget.motivo.value }); F.avisoOk(ok) }) })
  }
  $$('[data-rechazar-cuenta]', pvDrawer).forEach((b) => b.addEventListener('click', () => formMotivo(Number(b.dataset.rechazarCuenta), 'Rechazar la cuenta', 'Rechazar', 'prov_rechazar_cuenta', 'Cuenta rechazada')))
  $$('[data-desactivar-cuenta]', pvDrawer).forEach((b) => b.addEventListener('click', () => formMotivo(Number(b.dataset.desactivarCuenta), 'Desactivar la cuenta', 'Desactivar', 'prov_desactivar_cuenta', 'Cuenta desactivada')))
}

/* ---------- Pago ---------- */
const ppDrawer = $('#pp-drawer')
let ppAbierto = null
function abrirPago(id) { ppAbierto = id; renderPagoP(); ppDrawer.hidden = false }

function renderPagoP() {
  if (ppAbierto == null) return
  const p = pagoP(ppAbierto)
  if (!p) { ppDrawer.hidden = true; ppAbierto = null; return }
  const P = PP().puede
  const yo = E().sesion.usuario
  const ch = p.control?.chequeos || []
  $('#pp-titulo').textContent = `${pesos(p.valor)} · ${p.proveedor?.nombre || ''}`
  $('#pp-sub').innerHTML = `Factura ${esc(p.factura)} · ${pastilla(p.estado, PAGO_TXT[p.estado])}`
  let acciones = ''
  if (p.estado === 'por_aprobar') {
    if (P.aprobar && p.preparado_por !== yo) {
      acciones = `<div class="fin-accion"><button type="button" class="btn-primary" id="ppa-aprobar" ${p.control?.listoParaAprobar ? '' : 'disabled'}>Aprobar el pago</button><button type="button" class="btn-ghost" id="ppa-rechazar">Devolver a Finanzas</button><p class="form-error" id="ppa-err"></p></div><div id="ppa-extra"></div>`
    } else if (P.aprobar) {
      acciones = '<p class="fin-aviso warn">Usted preparó este pago: lo debe aprobar otra persona de Gerencia.</p>'
    } else {
      acciones = `<p class="muted">Esperando el visto bueno de Gerencia.</p>${P.preparar ? '<div class="fin-accion"><button type="button" class="btn-ghost" id="ppa-anular">Anular para corregir</button><p class="form-error" id="ppa-err"></p></div><div id="ppa-extra"></div>' : ''}`
    }
  } else if (p.estado === 'aprobado') {
    const pasos = p.control?.pasos || []
    const bloqueado = ch.some((c) => c.ok === false)
    acciones = P.preparar ? `
      ${bloqueado ? '<p class="fin-aviso warn">El control ya no está en verde (por ejemplo, la cuenta del proveedor cambió). No pague: anule y prepare de nuevo.</p>' : ''}
      <form class="grupo" id="ppv-form">
        <legend>Lista de verificación antes de confirmar en el banco</legend>
        <p class="muted">Pague en el portal del banco como siempre. Compare cada dato con la pantalla y marque. Si algo no coincide, no confirme.</p>
        ${pasos.map((x) => `<label class="fin-check"><input type="checkbox" name="v" value="${esc(x.id)}" /><span>${esc(x.texto)}</span></label>`).join('')}
        <div class="fin-verif-grupo"><h4>Comprobante del banco</h4>
          ${p.tiene_comprobante ? `<p class="fin-bien">Comprobante subido: <a href="${API_ARCHIVO}?comprobante=${p.id}" target="_blank" rel="noopener">${esc(p.comprobante_nombre)}</a></p>` : '<div class="fin-subir-sop"><input type="file" id="ppc-archivo" accept="application/pdf,image/png,image/jpeg" /><button type="button" class="btn-ghost btn-sm" id="ppc-subir">Subir comprobante</button></div>'}
        </div>
        <div class="drawer-actions"><p class="form-error" id="ppv-err"></p><button type="button" class="btn-ghost danger-txt" id="ppa-anular">Anular</button><button type="submit" class="btn-primary">Registrar el pago</button></div>
      </form><div id="ppa-extra"></div>` : '<p class="muted">Aprobado: Finanzas paga en el banco con la lista de verificación.</p>'
  } else if (p.estado === 'rechazado') {
    acciones = `<p class="fin-aviso warn">Devuelto por Gerencia: ${esc(p.motivo_rechazo)}</p>${P.preparar ? '<button type="button" class="btn-primary" id="ppa-rehacer">Preparar de nuevo</button>' : ''}`
  } else if (p.estado === 'anulado') {
    acciones = `<p class="muted">Anulado${p.motivo_rechazo ? `: ${esc(p.motivo_rechazo)}` : ''}.</p>`
  } else if (p.estado === 'pagado') {
    const AV = { enviado: 'ok', fallido: 'warn', sin_correo: 'warn' }
    const aviso = p.aviso_estado === 'enviado'
      ? `Aviso enviado al proveedor (${esc(p.aviso_correo)}) el ${esc(fechaHora(p.aviso_at))}.`
      : p.aviso_estado ? `El aviso al proveedor no salió: ${esc(p.aviso_motivo)}` : 'Este pago se registró antes de que existiera el aviso al proveedor.'
    acciones = `<p class="fin-aviso ok">Pagado y registrado el ${esc(fmtDate(p.pagado_at.slice(0, 10)))}.</p>
      <p class="fin-aviso ${AV[p.aviso_estado] || 'info'}"><span>${aviso}</span></p>
      ${P.preparar ? `<div class="fin-accion"><button type="button" class="btn-ghost btn-sm" id="ppa-reavisar">${p.aviso_estado === 'enviado' ? 'Reenviar el aviso' : 'Enviar el aviso'}</button><p class="form-error" id="ppa-err"></p></div>` : ''}`
  }
  const siigo = p.siigo ? (p.siigo.modo === 'manual' ? `Revisado a mano por ${p.siigo.por}${p.siigo.nota ? `: ${p.siigo.nota}` : ''}` : p.siigo.ok ? 'Sin problemas en Siigo' : 'Siigo encontró problemas') : ''
  const eventos = PP().eventos.filter((e) => e.prov_pago_id === p.id)
  $('#pp-cuerpo').innerHTML = `
    <dl class="fin-dl">
      <dt>Proveedor</dt><dd>${p.proveedor ? `<button type="button" class="link-btn" data-ver-prov="${p.proveedor.id}">${esc(p.proveedor.nombre)}</button> · NIT ${esc(p.proveedor.nit)}` : ''}</dd>
      <dt>Factura</dt><dd>${esc(p.factura)}${p.tiene_factura ? ` · <a href="${API_ARCHIVO}?factura=${p.id}" target="_blank" rel="noopener">ver archivo</a>` : ''}</dd>
      <dt>Valor</dt><dd>${esc(pesos(p.valor))}${p.sobreTope ? ' · sobre el tope' : ''}</dd>
      ${p.concepto ? `<dt>Concepto</dt><dd>${esc(p.concepto)}</dd>` : ''}
      <dt>Cuenta destino</dt><dd>${esc(p.destino ? `${p.destino.banco} ${p.destino.tipo} ${p.destino.numero}` : 'Sin cuenta')}</dd>
      ${siigo ? `<dt>Siigo</dt><dd>${esc(siigo)}</dd>` : ''}
      <dt>Preparó</dt><dd>${esc(p.preparadoNombre)} · ${esc(fmtCorto(p.preparado_at.slice(0, 10)))}</dd>
      ${p.aprobadoNombre ? `<dt>Aprobó</dt><dd>${esc(p.aprobadoNombre)} · ${esc(fmtCorto(p.aprobado_at.slice(0, 10)))}</dd>` : ''}
    </dl>
    <fieldset class="grupo"><legend>Control antes de pagar</legend>${F.chequeosHtml(ch)}</fieldset>
    ${acciones}
    ${eventos.length ? `<fieldset class="grupo"><legend>Historial</legend><ul class="fin-hist">${eventos.map((e) => `<li><b>${esc(e.usuario)}</b> ${esc(e.detalle || e.accion)}<small>${esc(fechaHora(e.created_at))}</small></li>`).join('')}</ul></fieldset>` : ''}
  `
  const err = () => $('#ppa-err') || $('#ppv-err')
  $('#ppa-aprobar')?.addEventListener('click', (e) => F.conBoton(e.currentTarget, err(), async () => { await F.enviar('prov_aprobar_pago', { id: p.id }); F.avisoOk('Pago aprobado. Finanzas ya puede pagar.') }))
  const motivo = (titulo, boton, accion, requerido, ok) => {
    $('#ppa-extra').innerHTML = `<form class="grupo fin-mini" id="ppa-mot"><legend>${esc(titulo)}</legend><label>Motivo<textarea name="motivo" rows="2" ${requerido ? 'required' : ''}></textarea></label><div class="drawer-actions"><p class="form-error" id="ppa-mot-err"></p><button type="submit" class="btn-primary">${esc(boton)}</button></div></form>`
    $('#ppa-mot').addEventListener('submit', (e) => { e.preventDefault(); F.conBoton(e.currentTarget.querySelector('button'), $('#ppa-mot-err'), async () => { await F.enviar(accion, { id: p.id, motivo: e.currentTarget.motivo.value }); F.avisoOk(ok) }) })
  }
  $('#ppa-rechazar')?.addEventListener('click', () => motivo('Devolver a Finanzas', 'Devolver', 'prov_rechazar_pago', true, 'Pago devuelto'))
  $('#ppa-anular')?.addEventListener('click', () => motivo('Anular el pago', 'Anular', 'prov_anular_pago', p.estado === 'aprobado', 'Pago anulado'))
  $('#ppa-reavisar')?.addEventListener('click', (e) => F.conBoton(e.currentTarget, $('#ppa-err'), async () => { await F.enviar('prov_reenviar_aviso', { id: p.id }); F.avisoOk('Aviso enviado al proveedor') }))
  $('#ppa-rehacer')?.addEventListener('click', () => { ppDrawer.hidden = true; ppAbierto = null; formPago({ proveedor_id: p.proveedor_id, factura: p.factura, valor: p.valor, concepto: p.concepto }) })
  $('#ppc-subir')?.addEventListener('click', (e) => {
    const file = $('#ppc-archivo').files[0]
    if (!file) { $('#ppv-err').textContent = 'Elija el archivo del comprobante.'; return }
    const marcados = $$('#ppv-form input[name=v]:checked').map((x) => x.value)
    const fd = new FormData()
    fd.set('archivo', file); fd.set('pago_id', String(p.id)); fd.set('destino', 'prov_comprobante')
    F.conBoton(e.currentTarget, $('#ppv-err'), async () => {
      await enviarArchivo(fd)
      marcados.forEach((v) => { const i = $(`#ppv-form input[value="${v}"]`); if (i) i.checked = true })
    })
  })
  $('#ppv-form')?.addEventListener('submit', (e) => {
    e.preventDefault()
    const marcados = $$('#ppv-form input[name=v]:checked').map((x) => x.value)
    F.conBoton(e.currentTarget.querySelector('[type=submit]'), $('#ppv-err'), async () => { const r = await F.enviar('prov_registrar_pago', { id: p.id, verificacion: marcados }); const a = r.resultado?.aviso; if (a && a.estado !== 'enviado') F.avisoError(`Pago registrado, pero el aviso al proveedor no salió: ${a.motivo}`); else F.avisoOk('Pago registrado y aviso enviado al proveedor') })
  })
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-ver-prov]'); if (b) { ppDrawer.hidden = true; ppAbierto = null; abrirProv(Number(b.dataset.verProv)) } })

/* ---------- Nuevo proveedor y preparar pago ---------- */
const pnDrawer = $('#pn-drawer')
const pnForm = $('#pn-form')

function formProveedor() {
  $('#pn-titulo').textContent = 'Nuevo proveedor'
  pnForm.innerHTML = `
    <label>NIT o cédula (sin dígito de verificación)<input name="nit" inputmode="numeric" required /></label>
    <label>Nombre o razón social<input name="nombre" required /></label>
    <label>Teléfono de confirmación<input name="telefono" inputmode="tel" required /><small class="muted">Un número que Ekosolv ya conozca (contrato, RUT, cámara de comercio). Se usa para confirmar cualquier cambio de cuenta.</small></label>
    <label>Correo para avisos de pago<input name="correo" type="email" /><small class="muted">Opcional, pero sin correo el proveedor no recibe el aviso cuando se le paga.</small></label>
    <div class="drawer-actions"><p class="form-error" id="pn-err"></p><button type="submit" class="btn-primary">Crear proveedor</button></div>`
  pnForm.onsubmit = (e) => {
    e.preventDefault()
    const f = e.currentTarget
    F.conBoton(f.querySelector('[type=submit]'), $('#pn-err'), async () => {
      const r = await F.enviar('prov_crear', { nit: soloDigitos(f.nit.value), nombre: f.nombre.value, telefono: f.telefono.value, correo: f.correo.value })
      pnDrawer.hidden = true
      F.avisoOk('Proveedor creado. Ahora cargue su cuenta con el certificado.')
      abrirProv(r.resultado.id)
    })
  }
  pnDrawer.hidden = false
}

function formPago(previo = {}) {
  const pp = PP()
  const conCuenta = pp.proveedores.filter((p) => p.activo && vigente(p))
  const sinCuenta = pp.proveedores.filter((p) => p.activo && !vigente(p)).length
  const origen = E().cuentas.filter((c) => c.activa)
  $('#pn-titulo').textContent = 'Preparar pago a proveedor'
  pnForm.innerHTML = `
    ${!conCuenta.length ? '<p class="fin-aviso warn">Ningún proveedor activo tiene una cuenta verificada. Cree el proveedor, cargue su cuenta y espere a que Gerencia la verifique.</p>' : ''}
    ${sinCuenta ? `<p class="muted">${sinCuenta} proveedor${sinCuenta === 1 ? '' : 'es'} no aparece${sinCuenta === 1 ? '' : 'n'} porque no tiene${sinCuenta === 1 ? '' : 'n'} cuenta verificada.</p>` : ''}
    <label>Proveedor<select name="proveedor_id" required>${F.opciones(conCuenta.map((p) => [p.id, `${p.nombre} (NIT ${p.nit})`]), previo.proveedor_id ?? '', 'Elija el proveedor')}</select></label>
    <p class="muted" id="pn-destino"></p>
    <div class="grid2">
      <label>Número de la factura del proveedor<input name="factura" value="${esc(previo.factura ?? '')}" placeholder="FE-1234" required /></label>
      <label>Valor a pagar<input name="valor" inputmode="numeric" value="${esc(previo.valor ?? '')}" required /><small class="muted" id="pn-valor"></small></label>
    </div>
    <label>Cuenta de origen<select name="cuenta_origen_id" required>${F.opciones(origen.map((c) => [c.id, `${c.alias} (${c.banco} …${c.ultimos})`]), '', 'Elija la cuenta')}</select></label>
    <label>Concepto (opcional)<input name="concepto" value="${esc(previo.concepto ?? '')}" /></label>
    <label><span id="pn-fac-lbl">Factura (PDF o imagen, opcional bajo el tope)</span><input type="file" name="archivo" accept="application/pdf,image/png,image/jpeg" /></label>
    <div id="pn-siigo" hidden>
      <label class="fin-check"><input type="checkbox" name="siigo_manual" value="true" /><span>Siigo no está conectado: revisé en Siigo que la factura está registrada una sola vez, que tiene saldo y que no tiene un pago igual reciente.</span></label>
      <label>Nota (opcional)<input name="siigo_nota" /></label>
    </div>
    <div id="pn-chequeos"></div>
    <div class="drawer-actions"><p class="form-error" id="pn-err"></p><button type="submit" class="btn-primary">Revisar y enviar a Gerencia</button></div>`
  const f = pnForm
  const pinta = () => {
    const v = Number(soloDigitos(f.valor.value)) || 0
    const grande = pp.tope > 0 && v > pp.tope
    $('#pn-valor').textContent = v ? pesos(v) + (grande ? ' · sobre el tope' : '') : ''
    $('#pn-fac-lbl').textContent = grande ? 'Factura (obligatoria: el pago supera el tope)' : 'Factura (PDF o imagen, opcional bajo el tope)'
    $('#pn-siigo').hidden = !(grande && !E().entorno.siigo)
    const pr = prov(f.proveedor_id.value)
    const c = pr && vigente(pr)
    $('#pn-destino').textContent = c ? `Se paga a la cuenta verificada: ${c.banco} ${c.tipo} ${enm(c.numero)}, a nombre de ${c.titular}.` : ''
  }
  f.valor.addEventListener('input', pinta)
  f.proveedor_id.addEventListener('change', pinta)
  pinta()
  f.onsubmit = (e) => {
    e.preventDefault()
    const pr = prov(f.proveedor_id.value)
    const c = pr && vigente(pr)
    const fd = new FormData(f)
    fd.set('destino', 'prov_pago')
    fd.set('valor', soloDigitos(f.valor.value))
    fd.set('cuenta_destino_id', c ? String(c.id) : '')
    if (!f.siigo_manual.checked) fd.delete('siigo_manual')
    F.conBoton(f.querySelector('[type=submit]'), $('#pn-err'), async () => {
      const r = await enviarArchivo(fd)
      if (!r.resultado?.creado) {
        $('#pn-chequeos').innerHTML = `<p class="fin-mal">El control encontró problemas. Corrija antes de enviar:</p>${F.chequeosHtml((r.resultado?.chequeos || []).filter((x) => x.id !== 'aprobacion' && x.ok === false))}`
        return
      }
      pnDrawer.hidden = true
      F.avisoOk('Pago enviado a Gerencia para su visto bueno')
      F.irA('ppagos')
      abrirPago(r.resultado.id)
    })
  }
  pnDrawer.hidden = false
}
$('#pp-nuevo-prov').addEventListener('click', formProveedor)
$('#pp-nuevo-pago').addEventListener('click', () => formPago())

/* ---------- Repintado ---------- */
function render() {
  renderBarra()
  listaPagos.pintar()
  listaProv.pintar()
  if (!pvDrawer.hidden) renderProv(); else pvAbierto = null
  if (!ppDrawer.hidden) renderPagoP(); else ppAbierto = null
}
F.alRepintar(render)
render()

// Enlaces de los correos: ?ppago=3 abre el pago; ?pcuenta=5 abre el proveedor de esa cuenta.
const q = new URLSearchParams(location.search)
if (q.get('ppago')) { F.irA('ppagos'); abrirPago(Number(q.get('ppago'))) }
if (q.get('pcuenta')) { const x = cuentaDe(q.get('pcuenta')); if (x) { F.irA('ppagos'); abrirProv(x.p.id) } }
// Gerencia con algo esperando entra directo a esta pestaña.
if (E().sesion.rol === 'gerencia' && !q.get('pago') && !q.get('ob') && !q.get('tab') && (PP().pagos.some((p) => p.estado === 'por_aprobar') || PP().proveedores.some((p) => p.porVerificar))) F.irA('ppagos')
