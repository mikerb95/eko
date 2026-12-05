// Conciliación bancaria y flujo de caja dentro de Finanzas. Usa el estado y el
// envío de finanzas.js (window.FIN); el servidor vuelve a validar todo
// (src/lib/finanzas/accionesCaja.ts).
import { $, $$, esc, fmtDate, fmtCorto, estado as pastilla, crearLista } from './comun.js'

const F = window.FIN
if (!F) throw new Error('Falta finanzas.js')
const E = () => F.estado()
const K = () => E().caja
const pesos = F.pesos
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const nombreMes = (m) => `${MESES[Number(m.slice(5, 7)) - 1]} de ${m.slice(0, 4)}`
const BANCO = { bancolombia: 'Bancolombia', bogota: 'Banco de Bogotá' }
const nombreBanco = (b) => BANCO[b] || b
const avisos = (lista) => lista.map(([t, txt]) => `<div class="fin-aviso ${t}"><span>${esc(txt)}</span></div>`).join('')
const fechaHora = (iso) => new Date(iso).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota' })
const signo = (v) => `<span class="${v < 0 ? 'fc-sale' : 'fc-entra'}">${v < 0 ? '−' : '+'} ${esc(pesos(Math.abs(v)))}</span>`
const ultimoDia = (mes) => { const [a, m] = mes.split('-').map(Number); return `${mes}-${String(new Date(Date.UTC(a, m, 0)).getUTCDate()).padStart(2, '0')}` }

let abierto = null
$$('[data-close]', $('#fc-drawer')).forEach((x) => x.addEventListener('click', () => { $('#fc-drawer').hidden = true; abierto = null }))

/* =================================================================== CONCILIACIÓN */

const filtroMes = () => $('#fc-mes').value
const filtroCuenta = () => $('#fc-cuenta').value
const delFiltro = (m) => m.fecha.startsWith(filtroMes()) && (!filtroCuenta() || `${m.banco}|${m.cuenta}` === filtroCuenta())
const estadoMov = (m) => (m.tipo_gasto ? ['borrador', 'Gasto bancario'] : m.parejas.length ? ['aprobado', 'Conciliado'] : m.sugerencias.length ? ['revisado', 'Con sugerencias'] : ['solicitada', 'Sin pareja'])
const movDe = (id) => K().conciliacion.movimientos.find((m) => m.id === Number(id))

const lista = crearLista({
  el: '#fc-list', buscador: '#fc-q', chipsEl: '#fc-chips',
  datos: () => K().conciliacion.movimientos.filter(delFiltro),
  texto: (m) => [m.descripcion, m.referencia, ...m.parejas.map((p) => p.ref_texto)].join(' '),
  vacio: ['Sin movimientos', 'Cargue el extracto del mes en "Gastos bancarios" o elija otro mes o cuenta.'],
  chips: [
    { id: 'sin', lbl: 'Sin pareja', f: (m) => !m.conciliado },
    { id: 'con', lbl: 'Conciliados', f: (m) => m.conciliado && !m.tipo_gasto },
    { id: 'gasto', lbl: 'Gastos bancarios', f: (m) => !!m.tipo_gasto, siHay: true },
    { id: 'todos', lbl: 'Todos', f: () => true },
  ],
  columnas: [
    { k: 'fecha', lbl: 'Fecha', cls: 'nw', html: (m) => esc(fmtCorto(m.fecha)), orden: (m) => m.fecha },
    { k: 'desc', lbl: 'Descripción del banco', html: (m) => `<div class="t1">${esc(m.descripcion)}</div><div class="t2">${esc(nombreBanco(m.banco))} …${esc(m.cuenta)}${m.referencia ? ` · ref. ${esc(m.referencia)}` : ''}</div>` },
    { k: 'par', lbl: 'Pareja', html: (m) => (m.parejas.length ? m.parejas.map((p) => `<div class="t2">${esc(p.origenTexto)}: ${esc(p.ref_texto)}</div>`).join('') : m.sugerencias.length ? `<div class="t2">${m.sugerencias.length} posible${m.sugerencias.length === 1 ? '' : 's'}</div>` : '') },
    { k: 'valor', lbl: 'Valor', cls: 'num der nw', html: (m) => signo(m.valor), orden: (m) => m.valor },
    { k: 'estado', lbl: 'Estado', html: (m) => pastilla(...estadoMov(m)), orden: (m) => estadoMov(m)[1] },
  ],
  abrir: (id) => abrirMov(Number(id)),
})

function abrirMov(id) { abierto = id; renderMov(); $('#fc-drawer').hidden = false }
function renderMov() {
  if (abierto == null) return
  const m = movDe(abierto)
  if (!m) { $('#fc-drawer').hidden = true; abierto = null; return }
  const puede = K().puede.preparar
  const sentido = m.valor < 0 ? 'salida' : 'entrada'
  $('#fc-titulo').textContent = `${m.valor < 0 ? 'Salida' : 'Entrada'} de ${pesos(Math.abs(m.valor))}`
  $('#fc-sub').innerHTML = `${esc(fmtDate(m.fecha))} · ${esc(nombreBanco(m.banco))} …${esc(m.cuenta)} · ${pastilla(...estadoMov(m))}`
  const cats = K().flujo.categorias.filter((c) => c.sentido === sentido)
  const tieneManual = m.parejas.some((p) => p.familia === 'manual')
  $('#fc-cuerpo').innerHTML = `
    <dl class="fin-dl"><dt>Descripción</dt><dd>${esc(m.descripcion)}</dd>${m.referencia ? `<dt>Referencia</dt><dd>${esc(m.referencia)}</dd>` : ''}<dt>Categoría en el flujo</dt><dd>${esc(K().flujo.categorias.find((c) => c.id === m.categoria)?.nombre || m.categoria)}</dd></dl>
    ${m.tipo_gasto ? '<p class="fin-aviso ok"><span>Es un gasto bancario: queda conciliado con su clasificación. Se cambia en "Gastos bancarios".</span></p>' : ''}
    ${m.parejas.length ? `<fieldset class="grupo"><legend>Parejas</legend><ul class="fc-parejas">${m.parejas.map((p) => `<li><div><b>${esc(p.origenTexto)}</b> ${esc(p.ref_texto)}<small>${p.ref_valor != null ? `${esc(pesos(p.ref_valor))} · ` : ''}${p.ref_fecha ? esc(fmtCorto(p.ref_fecha)) : ''}${p.auto ? ' · automática' : ` · ${esc(p.por)}`}${p.nota && p.familia !== 'manual' ? ` · ${esc(p.nota)}` : ''}</small></div>${puede ? `<button type="button" class="link-btn" data-deshacer="${p.id}">Deshacer</button>` : ''}</li>`).join('')}</ul></fieldset>` : ''}
    ${!m.tipo_gasto && m.sugerencias.length && puede ? `<fieldset class="grupo"><legend>Posibles parejas</legend><ul class="fc-parejas">${m.sugerencias.map((r) => `<li><div><b>${esc(r.origenTexto)}</b> ${esc(r.texto)}<small>${esc(pesos(r.valor))} · ${esc(fmtCorto(r.fecha))}${r.tercero ? ` · ${esc(r.tercero)}` : ''}${Math.abs(r.valor - Math.abs(m.valor)) > 1 ? ` · <span class="fin-mal">diferencia de ${esc(pesos(Math.abs(r.valor - Math.abs(m.valor))))}</span>` : ''}</small></div><button type="button" class="btn-ghost btn-sm" data-emparejar="${esc(r.ref)}">Emparejar</button></li>`).join('')}</ul></fieldset>` : ''}
    ${!m.tipo_gasto && puede && !tieneManual ? `<form class="grupo" id="fc-explicar"><legend>Explicar sin registro</legend>
      <p class="muted fin-nota">Para lo que no tiene documento en el panel, Siigo o Books: un traslado entre cuentas, un préstamo, una nómina pagada por otro medio.</p>
      <div class="grid2"><label>Qué es<input name="nota" maxlength="300" required /></label><label>Categoría en el flujo<select name="categoria">${cats.map((c) => `<option value="${c.id}">${esc(c.nombre)}</option>`).join('')}</select></label></div>
      <div class="fin-accion"><button class="btn-primary btn-sm">Guardar explicación</button></div></form>` : ''}
    <p class="form-error" id="fc-err"></p>`
  $$('[data-deshacer]', $('#fc-cuerpo')).forEach((b) => b.addEventListener('click', () => F.conBoton(b, $('#fc-err'), async () => { await F.enviar('conc_deshacer', { id: Number(b.dataset.deshacer) }); F.avisoOk('Pareja deshecha') })))
  $$('[data-emparejar]', $('#fc-cuerpo')).forEach((b) => b.addEventListener('click', () => F.conBoton(b, $('#fc-err'), async () => { await F.enviar('conc_emparejar', { mov_id: m.id, ref: b.dataset.emparejar }); F.avisoOk('Movimiento conciliado') })))
  $('#fc-explicar')?.addEventListener('submit', (e) => {
    e.preventDefault()
    const f = e.currentTarget
    F.conBoton(f.querySelector('button'), $('#fc-err'), async () => { await F.enviar('conc_explicar', { mov_id: m.id, nota: f.nota.value, categoria: f.categoria.value }); F.avisoOk('Explicación guardada') })
  })
}

function renderResumen() {
  const c = K().conciliacion
  const xs = c.porMes.filter((r) => r.mes === filtroMes() && (!filtroCuenta() || `${r.banco}|${r.cuenta}` === filtroCuenta()))
  const t = xs.reduce((a, r) => ({ movimientos: a.movimientos + r.movimientos, conciliados: a.conciliados + r.conciliados, gastos: a.gastos + r.gastos, sinPareja: a.sinPareja + r.sinPareja, entradas: a.entradas + r.entradas, salidas: a.salidas + r.salidas }), { movimientos: 0, conciliados: 0, gastos: 0, sinPareja: 0, entradas: 0, salidas: 0 })
  const k = [
    ['Movimientos', t.movimientos, '#1f8a8a', `Entran ${pesos(t.entradas)} · salen ${pesos(t.salidas)}`],
    ['Conciliados', t.conciliados, '#46a85b', 'Con pago, egreso, cobro o explicación'],
    ['Gastos bancarios', t.gastos, '#2f80c9', 'Conciliados con su clasificación'],
    ['Sin pareja', t.sinPareja, '#d8453a', t.sinPareja ? 'Revíselos uno por uno' : 'Todo cuadra', t.sinPareja > 0],
  ]
  $('#fc-kpis').innerHTML = k.map(([l, n, col, sub, al]) => `<div class="kpi${al ? ' is-alerta' : ''}" style="--c:${col}"><span class="kpi-lbl">${esc(l)}</span><span class="kpi-num">${esc(n)}</span><span class="kpi-sub">${esc(sub)}</span></div>`).join('')
}

function renderSinMov() {
  const xs = K().conciliacion.registrosSinMov
  $('#fc-sinmov').innerHTML = xs.length
    ? `<p class="muted fin-nota">El panel o Siigo dicen que se pagó, pero en los extractos cargados no hay una salida igual (con 5 días de margen). Puede faltar el extracto, o el pago no salió o salió por otro valor.</p>
      <div class="tabla-wrap"><table class="tabla"><thead><tr><th>Fecha</th><th>Registro</th><th>Fuente</th><th class="der">Valor</th></tr></thead><tbody>
      ${xs.map((r) => `<tr><td class="nw">${esc(fmtCorto(r.fecha))}</td><td>${esc(r.texto)}</td><td>${esc(r.origenTexto)}${r.banco ? ` · ${esc(nombreBanco(r.banco))}` : ''}</td><td class="num der">${esc(pesos(r.valor))}</td></tr>`).join('')}
      </tbody></table></div>`
    : '<p class="fin-aviso ok"><span>Todo lo registrado como pagado aparece en los extractos cargados.</span></p>'
}

function renderCorridas() {
  const cs = K().conciliacion.corridas
  $('#fc-corridas').innerHTML = cs.length
    ? `<ul class="fin-cargas">${cs.map((c) => `<li><div><b>${esc(fmtCorto(c.desde))} a ${esc(fmtCorto(c.hasta))}</b><small>${esc(fechaHora(c.created_at))} · ${c.resumen.nuevas} parejas nuevas, ${c.resumen.sinPareja} sin pareja${c.resumen.empates ? `, ${c.resumen.empates} con dos opciones iguales` : ''} · fuentes: ${esc((c.resumen.fuentes || []).join(', '))}${c.resumen.errores?.length ? ` · <span class="fin-mal">${esc(c.resumen.errores.join(' '))}</span>` : ''}${c.resumen.truncado ? ' · Siigo o Books devolvieron más de lo que se lee: puede faltar algo' : ''}</small></div></li>`).join('')}</ul>`
    : '<p class="muted fin-nota">Todavía no se ha conciliado.</p>'
}

let concListo = false
function renderConciliacion() {
  const c = K().conciliacion
  const meses = [...new Set([E().hoy.slice(0, 7), ...c.movimientos.map((m) => m.fecha.slice(0, 7))])].sort().reverse()
  const cuentas = [...new Set(c.movimientos.map((m) => `${m.banco}|${m.cuenta}`))]
  if (!concListo) {
    const conMovs = meses.find((m) => c.movimientos.some((x) => x.fecha.startsWith(m)))
    $('#fc-mes').innerHTML = meses.map((m) => `<option value="${m}">${esc(nombreMes(m))}</option>`).join('')
    $('#fc-mes').value = conMovs || meses[0]
    for (const id of ['#fc-mes', '#fc-cuenta']) $(id).addEventListener('change', () => { renderResumen(); lista.pintar() })
    const f = $('#fc-form')
    f.desde.value = `${E().hoy.slice(0, 7)}-01`
    f.hasta.value = E().hoy
    concListo = true
  }
  const actual = $('#fc-cuenta').value
  $('#fc-cuenta').innerHTML = `<option value="">Todas las cuentas</option>${cuentas.map((k) => { const [b, cu] = k.split('|'); return `<option value="${esc(k)}"${k === actual ? ' selected' : ''}>${esc(nombreBanco(b))} …${esc(cu)}</option>` }).join('')}`
  $('#fc-form').closest('.dash-card').hidden = !K().puede.preparar
  const av = []
  if (!c.cobertura.length) av.push(['info', 'Todavía no hay extractos. Cárguelos en "Gastos bancarios": la conciliación usa esos mismos movimientos.'])
  if (!c.conectado.siigo && !c.conectado.books) av.push(['info', 'Siigo y Books no están conectados: por ahora se concilia solo contra los pagos registrados en el panel.'])
  else if (!c.conectado.siigo) av.push(['info', 'Siigo no está conectado: no se cruzan los egresos de la contabilidad.'])
  else if (!c.conectado.books) av.push(['info', 'Books no está conectado: los cobros a clientes no se cruzan.'])
  $('#fc-avisos').innerHTML = avisos(av)
  $('#fc-cobertura').innerHTML = c.cobertura.length ? `Extractos cargados: ${c.cobertura.map((x) => `${esc(nombreBanco(x.banco))} …${esc(x.cuenta)} del ${esc(fmtCorto(x.desde))} al ${esc(fmtCorto(x.hasta))}`).join(' · ')}.` : ''
  renderResumen()
  lista.pintar()
  renderMov()
  renderSinMov()
  renderCorridas()
}

$('#fc-form').addEventListener('submit', (e) => {
  e.preventDefault()
  const f = e.currentTarget
  F.conBoton(f.querySelector('[type=submit]'), $('#fc-form-err'), async () => {
    const r = (await F.enviar('conc_conciliar', { desde: f.desde.value, hasta: f.hasta.value })).resultado
    $('#fc-resultado').innerHTML = avisos([[r.sinPareja ? 'warn' : 'ok', `${r.nuevas} parejas nuevas. Quedan ${r.sinPareja} movimientos sin pareja${r.empates ? ` (${r.empates} tienen dos registros iguales y se deciden a mano)` : ''}.`], ...r.errores.map((x) => ['warn', x])])
  })
})
$('#fc-mes-rapido').addEventListener('click', () => { const f = $('#fc-form'); f.desde.value = `${filtroMes()}-01`; const u = ultimoDia(filtroMes()); f.hasta.value = u < E().hoy ? u : E().hoy })

/* =================================================================== FLUJO DE CAJA */

const catNombre = (id) => K().flujo.categorias.find((c) => c.id === id)?.nombre || id
let semanaAbierta = null

/* -------- ¿Alcanza la caja? (alerta de falta de caja, src/lib/finanzas/alertaCaja.ts) */

const LINEA = { con: ['Contando los cobros esperados', 'Saldo en bancos + lo que los clientes deben pagar − lo que hay que pagar.'], sin: ['Solo con lo que hay en el banco', 'Saldo en bancos − lo que hay que pagar. No cuenta con plata que no ha entrado.'] }
const conSigno = (n) => `${n < 0 ? '− ' : ''}${pesos(Math.abs(n))}`

function renderAlerta() {
  const a = K().flujo.alerta
  const P = K().puede
  if (!a) { $('#fl-alerta').innerHTML = ''; $('#fl-alerta-cfg').innerHTML = ''; return }
  let html
  if (!a.saldo) html = avisos([['warn', 'Sin saldo en bancos registrado no se puede saber si alcanza la plata. Regístrelo en "Bancos y caja > Caja y pagos a los trabajadores".']])
  else {
    html = `<div class="fc-alerta">${['con', 'sin'].map((l) => {
      const h = a.huecos.find((x) => x.linea === l)
      const [tit, ayuda] = LINEA[l]
      if (!h) return `<div class="fc-alerta-linea es-ok"><p class="fc-alerta-tit"><span class="fc-alerta-punto"></span>${esc(tit)}</p><p class="fc-alerta-res">Alcanza hasta el ${esc(fmtCorto(a.hasta))}${a.colchon ? ` sin bajar del colchón de ${esc(pesos(a.colchon))}` : ''}.</p><p class="t2">${esc(ayuda)}</p></div>`
      return `<div class="fc-alerta-linea ${l === 'con' ? 'es-grave' : 'es-aviso'}"><p class="fc-alerta-tit"><span class="fc-alerta-punto"></span>${esc(tit)}</p>
        <p class="fc-alerta-res">No alcanza el <b>${esc(fmtCorto(h.fecha))}</b>: faltan <b>${esc(pesos(h.falta))}</b>${h.colchon ? ` para el colchón de ${esc(pesos(h.colchon))}` : ''}.</p>
        <dl class="fin-dl"><dt>Se debe hasta ese día</dt><dd>${esc(pesos(h.debe))}</dd><dt>Caja con la que se cuenta</dt><dd>${esc(pesos(h.caja))}</dd><dt>Queda ese día</dt><dd class="${h.queda < 0 ? 'fin-mal' : ''}">${esc(conSigno(h.queda))}</dd>${h.peor.fecha !== h.fecha ? `<dt>Peor día</dt><dd>${esc(fmtCorto(h.peor.fecha))}: faltan ${esc(pesos(h.peor.falta))}</dd>` : ''}</dl>
        ${h.delDia.length ? `<ul class="fc-items">${h.delDia.slice(0, 6).map((it) => `<li class="${it.vencida ? 'is-vencido' : ''}"><span class="fc-it-f">${esc(fmtCorto(it.fecha))}${it.vencida ? ' · vencido' : ''}</span><span class="fc-it-c">${esc(it.concepto)}<small>${esc(catNombre(it.categoria))} · ${esc(it.origen)}</small></span><span class="fc-it-v fc-sale">− ${esc(pesos(it.valor))}</span></li>`).join('')}</ul>` : ''}
        <p class="t2">${esc(ayuda)}</p></div>`
    }).join('')}</div>`
    if (a.saldoViejo) html = avisos([['info', `El saldo de partida es del ${fmtCorto(a.saldo.fecha)}: actualícelo en "Bancos y caja > Caja y pagos a los trabajadores" para que la alerta sea confiable.`]]) + html
  }
  $('#fl-alerta').innerHTML = html
  const ed = P.colchon ? '' : 'disabled'
  $('#fl-alerta-cfg').innerHTML = `<div class="grid2">
      <label>Colchón mínimo en caja<input name="colchon" inputmode="numeric" value="${a.colchon ? Number(a.colchon).toLocaleString('es-CO') : '0'}" ${ed} /><small class="muted">Por debajo de este saldo hay alerta. 0 = solo cuando la caja queda en negativo.</small></label>
      <label>Días para pagar una cuenta de cobro<input name="plazoPago" type="number" min="0" max="120" value="${a.plazoPago}" ${ed} /><small class="muted">Se suman a la fecha de la cuenta (o de la orden, si no tiene fecha de pago) para saber cuándo sale la plata.</small></label>
    </div>${P.colchon ? '<div class="fin-accion"><button class="btn-primary btn-sm">Guardar</button><p class="form-error" id="fl-alerta-err"></p></div>' : '<p class="muted fin-nota">Solo Gerencia cambia el colchón y el plazo.</p>'}`
}
$('#fl-alerta-cfg').addEventListener('submit', (e) => {
  e.preventDefault()
  const f = e.currentTarget
  F.conBoton(f.querySelector('button'), $('#fl-alerta-err'), async () => {
    await F.enviar('alerta_caja_config', { colchon: f.colchon.value, plazoPago: Number(f.plazoPago.value) })
    window.alertaCaja?.refrescar()
    F.avisoOk('Alerta de caja guardada')
  })
})
$('#fl-alerta-cfg').addEventListener('input', (e) => {
  if (e.target.name !== 'colchon') return
  const d = e.target.value.replace(/\D/g, '').slice(0, 12)
  e.target.value = d ? Number(d).toLocaleString('es-CO') : ''
})

function renderFlujo() {
  const f = K().flujo
  const P = K().puede
  const av = []
  if (!f.saldo) av.push(['warn', 'No hay saldo en bancos registrado: la proyección muestra entradas y salidas, pero no el saldo. Regístrelo en "Bancos y caja > Caja y pagos a los trabajadores".'])
  else if (f.saldo.fecha < new Date(Date.parse(`${E().hoy}T12:00:00Z`) - 7 * 86400000).toISOString().slice(0, 10)) av.push(['info', `El saldo es del ${fmtCorto(f.saldo.fecha)}: actualícelo en "Bancos y caja > Caja y pagos a los trabajadores" para que la proyección arranque de lo real.`])
  if (!f.externos.at) av.push(['info', 'Todavía no se han traído las cuentas por cobrar y por pagar de Books o Siigo: use "Actualizar" para incluirlas.'])
  for (const e of f.externos.errores || []) av.push(['warn', e])
  if (f.externos.truncado) av.push(['warn', 'Books o Siigo devolvieron más documentos de los que se leen: la proyección puede estar incompleta.'])
  if (f.sinValor.length) av.push(['warn', `${f.sinValor.length} impuesto${f.sinValor.length === 1 ? '' : 's'} del calendario sin valor del borrador (no suman en la proyección): ${f.sinValor.slice(0, 4).map((x) => `${x.concepto}, vence ${fmtCorto(x.vence)}`).join('; ')}${f.sinValor.length > 4 ? '…' : ''}.`])
  if (!f.nomina.personas) av.push(['info', 'Sin empleados con salario en Talento Humano: la nómina no entra en la proyección.'])
  $('#fl-avisos').innerHTML = avisos(av)
  renderAlerta()

  const ss = f.semanas
  const entra = ss.reduce((a, s) => a + s.entradas, 0)
  const sale = ss.reduce((a, s) => a + s.salidas, 0)
  const conSaldo = ss.filter((s) => s.saldoFinal !== null)
  const peor = conSaldo.length ? conSaldo.reduce((a, s) => (s.saldoFinal < a.saldoFinal ? s : a)) : null
  const k = [
    ['Saldo en bancos', f.saldo ? pesos(f.saldo.valor) : 'Sin registrar', '#1f8a8a', f.saldo ? `Al ${fmtCorto(f.saldo.fecha)}` : 'Se registra en Caja y pagos a los trabajadores'],
    [`Entra en ${ss.length} semanas`, pesos(entra), '#46a85b', 'Facturas por cobrar'],
    [`Sale en ${ss.length} semanas`, pesos(sale), '#e8920c', 'Proveedores, impuestos, nómina'],
    ['Semana más apretada', peor ? pesos(peor.saldoFinal) : 'Sin saldo', peor && peor.saldoFinal < 0 ? '#d8453a' : '#8b5cf6', peor ? `Semana del ${fmtCorto(peor.inicio)}` : 'Registre el saldo', peor && peor.saldoFinal < 0],
  ]
  $('#fl-kpis').innerHTML = k.map(([l, n, col, sub, al]) => `<div class="kpi${al ? ' is-alerta' : ''}" style="--c:${col}"><span class="kpi-lbl">${esc(l)}</span><span class="kpi-num">${esc(n)}</span><span class="kpi-sub">${esc(sub)}</span></div>`).join('')

  $('#fl-semanas').innerHTML = `<div class="tabla-wrap"><table class="tabla fc-semanas"><thead><tr><th>Semana</th><th class="der fc-col">Entra</th><th class="der fc-col">Sale</th><th class="der">Saldo al final</th></tr></thead><tbody>
    ${ss.map((s, i) => `<tr class="fc-sem${semanaAbierta === s.inicio ? ' is-abierta' : ''}" data-semana="${s.inicio}" tabindex="0" aria-expanded="${semanaAbierta === s.inicio}"><td><b>${esc(fmtCorto(s.inicio))} al ${esc(fmtCorto(s.fin))}</b>${i === 0 ? '<div class="t2">Esta semana (incluye lo vencido)</div>' : ''}<div class="t2">${s.items.length} movimiento${s.items.length === 1 ? '' : 's'}</div><div class="t2 fc-solo-movil">Entra ${esc(pesos(s.entradas))} · sale ${esc(pesos(s.salidas))}</div></td><td class="num der fc-entra fc-col">${s.entradas ? esc(pesos(s.entradas)) : '<span class="muted">$0</span>'}</td><td class="num der fc-sale fc-col">${s.salidas ? esc(pesos(s.salidas)) : '<span class="muted">$0</span>'}</td><td class="num der${s.saldoFinal !== null && s.saldoFinal < 0 ? ' fin-mal' : ''}"><b>${s.saldoFinal === null ? 'Sin saldo' : esc(pesos(s.saldoFinal))}</b></td></tr>
      ${semanaAbierta === s.inicio ? `<tr class="fc-detalle"><td colspan="4" class="fc-colspan">${s.items.length ? `<ul class="fc-items">${s.items.map((it) => `<li class="${it.vencido ? 'is-vencido' : ''}"><span class="fc-it-f">${esc(fmtCorto(it.fecha))}${it.vencido ? ' · vencido' : ''}</span><span class="fc-it-c">${esc(it.concepto)}<small>${esc(catNombre(it.categoria))} · ${esc(it.origen)}</small></span><span class="fc-it-v ${it.sentido === 'entrada' ? 'fc-entra' : 'fc-sale'}">${it.sentido === 'entrada' ? '+' : '−'} ${esc(pesos(it.valor))}</span></li>`).join('')}</ul>` : '<p class="muted">Nada proyectado esta semana.</p>'}</td></tr>` : ''}`).join('')}
  </tbody></table></div>`

  $('#fl-fuentes').textContent = `${f.externos.at ? `Cuentas por cobrar de ${f.externos.fuenteCxc || 'ninguna fuente'} (${f.externos.cxc}) y por pagar de ${f.externos.fuenteCxp || 'ninguna fuente'} (${f.externos.cxp}), traídas el ${fechaHora(f.externos.at)}.` : 'Sin cuentas por cobrar ni por pagar de Books o Siigo todavía.'} Siempre incluye las cuentas de cobro sin pagar (${f.portal?.cuentas ?? 0}) y las órdenes de compra abiertas del panel (${f.portal?.ordenes ?? 0})${f.portal?.ocBooks ? ` y de Books (${f.portal.ocBooks})` : ''}, los pagos a proveedores aprobados en el panel, los impuestos del calendario con valor y la nómina estimada con Talento Humano.`
  $('#fl-actualizar').hidden = !P.preparar

  const cmp = f.comparacion
  $('#fl-comparar').innerHTML = `<div class="tabla-wrap"><table class="tabla"><thead><tr><th>Semana</th><th class="der">Entró / proyectado</th><th class="der">Salió / proyectado</th><th class="der">Salidas no previstas</th></tr></thead><tbody>
    ${cmp.map((c) => `<tr><td class="nw">${esc(fmtCorto(c.inicio))} al ${esc(fmtCorto(c.fin))}${!c.movimientos ? '<div class="t2">Sin extracto cargado</div>' : ''}</td><td class="num der">${esc(pesos(c.real.entradas))}<div class="t2">${c.proyectado ? esc(pesos(c.proyectado.entradas)) : 'sin proyección'}</div></td><td class="num der">${esc(pesos(c.real.salidas))}<div class="t2">${c.proyectado ? esc(pesos(c.proyectado.salidas)) : 'sin proyección'}</div></td><td class="num der${c.difSalidas > 0 ? ' fin-mal' : ''}">${c.difSalidas === null ? '<span class="muted">Sin proyección</span>' : `${c.difSalidas > 0 ? '+' : c.difSalidas < 0 ? '−' : ''} ${esc(pesos(Math.abs(c.difSalidas)))}`}</td></tr>`).join('')}
  </tbody></table></div><p class="muted fin-nota">Lo proyectado es lo que se veía al empezar cada semana; lo real sale de los extractos cargados. Un valor positivo en la última columna es plata que salió y no estaba prevista.</p>`

  const mesSel = $('#fl-mes').value || (f.reportes.find((r) => r.movimientos) || f.reportes[0])?.mes
  $('#fl-mes').innerHTML = f.reportes.map((r) => `<option value="${r.mes}"${r.mes === mesSel ? ' selected' : ''}>${esc(nombreMes(r.mes))}</option>`).join('')
  renderReporte()

  const p = f.parametros
  $('#fl-param').innerHTML = `<div class="grid3">
      <label>Nómina<select name="nomina" ${P.preparar ? '' : 'disabled'}><option value="mensual"${p.nomina === 'mensual' ? ' selected' : ''}>Mensual (último día del mes)</option><option value="quincenal"${p.nomina === 'quincenal' ? ' selected' : ''}>Quincenal (día 15 y último día)</option></select></label>
      <label>Día de pago de la planilla (PILA)<input name="diaPila" type="number" min="1" max="28" value="${p.diaPila}" ${P.preparar ? '' : 'disabled'} /></label>
      <label>Semanas a proyectar<input name="semanas" type="number" min="4" max="16" value="${p.semanas}" ${P.preparar ? '' : 'disabled'} /></label>
    </div>${P.preparar ? '<div class="fin-accion"><button class="btn-primary btn-sm">Guardar</button><p class="form-error" id="fl-param-err"></p></div>' : ''}`
}

function renderReporte() {
  const r = K().flujo.reportes.find((x) => x.mes === $('#fl-mes').value)
  if (!r) { $('#fl-reporte').innerHTML = ''; return }
  const filas = (s) => r.filas.filter((f) => f.sentido === s).map((f) => `<tr><td>${esc(f.nombre)}${f.movimientos ? ` <span class="muted">(${f.movimientos})</span>` : ''}</td><td class="der">${f.valor ? esc(pesos(f.valor)) : '<span class="muted">$0</span>'}</td></tr>`).join('')
  $('#fl-reporte').innerHTML = `
    ${!r.movimientos ? `<p class="fin-aviso info"><span>No hay movimientos de extractos en ${esc(nombreMes(r.mes))}.</span></p>` : ''}
    <div class="fc-reporte-tablas">
      <table class="fin-totales"><thead><tr><th>Entradas</th><th class="der">${esc(pesos(r.entradas))}</th></tr></thead><tbody>${filas('entrada')}</tbody></table>
      <table class="fin-totales"><thead><tr><th>Salidas</th><th class="der">${esc(pesos(r.salidas))}</th></tr></thead><tbody>${filas('salida')}</tbody></table>
    </div>
    <table class="fin-totales"><tfoot><tr><th>Neto del mes (entradas menos salidas)</th><th class="der${r.neto < 0 ? ' fin-mal' : ''}">${r.neto < 0 ? '− ' : ''}${esc(pesos(Math.abs(r.neto)))}</th></tr></tfoot></table>
    <p class="muted fin-nota">Las categorías salen de la conciliación: lo que no tiene pareja queda en "Otras entradas" u "Otras salidas".</p>`
}

$('#fl-mes').addEventListener('change', renderReporte)
$('#fl-csv').addEventListener('click', () => {
  const r = K().flujo.reportes.find((x) => x.mes === $('#fl-mes').value)
  if (!r) return
  const filas = [['Tipo', 'Categoría', 'Movimientos', 'Valor'], ...r.filas.map((f) => [f.sentido === 'entrada' ? 'Entrada' : 'Salida', f.nombre, f.movimientos, f.valor]), ['', 'Total entradas', '', r.entradas], ['', 'Total salidas', '', r.salidas], ['', 'Neto', '', r.neto]]
  const csv = '﻿' + filas.map((f) => f.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  a.download = `flujo-de-caja-${r.mes}.csv`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
})
$('#fl-semanas').addEventListener('click', (e) => { const tr = e.target.closest('[data-semana]'); if (tr) { semanaAbierta = semanaAbierta === tr.dataset.semana ? null : tr.dataset.semana; renderFlujo() } })
$('#fl-semanas').addEventListener('keydown', (e) => { const tr = e.target.closest('[data-semana]'); if (tr && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); tr.click() } })
$('#fl-actualizar').addEventListener('click', (e) => F.conBoton(e.currentTarget, null, async () => { const r = (await F.enviar('flujo_actualizar')).resultado; window.alertaCaja?.refrescar(); F.avisoOk(`Listo: ${r.cxc} por cobrar y ${r.cxp} por pagar`) }))
$('#fl-param').addEventListener('submit', (e) => {
  e.preventDefault()
  const f = e.currentTarget
  F.conBoton(f.querySelector('button'), $('#fl-param-err'), async () => { await F.enviar('flujo_parametros', { nomina: f.nomina.value, diaPila: Number(f.diaPila.value), semanas: Number(f.semanas.value) }); F.avisoOk('Parámetros guardados') })
})

/* =================================================================== */

function renderTodo() {
  if (!K()) return
  renderConciliacion()
  renderFlujo()
}
F.alRepintar(renderTodo)
renderTodo()
