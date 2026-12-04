// Books y Siigo dentro de Finanzas (módulos 7 y 8): lo que falta registrar en
// Siigo, lo que no cuadra y lo registrado distinto a lo de siempre. Usa el
// estado y el envío de finanzas.js (window.FIN); el servidor vuelve a validar
// todo (src/lib/finanzas/accionesBooks.ts). Nada de esto escribe en Books ni en Siigo.
import { $, esc, fmtCorto, crearLista } from './comun.js'

const F = window.FIN
if (!F) throw new Error('Falta finanzas.js')
const E = () => F.estado()
const B = () => E().booksSiigo
const pesos = (n) => (n < 0 ? '-' + F.pesos(-n) : F.pesos(n))
const fechaHora = (iso) => new Date(iso).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota' })
const avisos = (lista) => lista.map(([t, txt]) => `<div class="fin-aviso ${t}"><span>${esc(txt)}</span></div>`).join('')
const difs = () => B()?.ultima?.resultado.diferencias ?? []
const dias = (n) => `${n} ${n === 1 ? 'día' : 'días'}`

const lista = crearLista({
  el: '#bs-list', buscador: '#bs-q', chipsEl: '#bs-chips',
  datos: difs,
  texto: (d) => [d.documento, d.tercero, d.nit, d.siigo, d.detalle].join(' '),
  vacio: ['Sin diferencias', 'Cruce un periodo con el formulario de arriba. Si ya lo hizo, Books y Siigo cuadran.'],
  chips: [
    { id: 'todas', lbl: 'Todas', f: () => true },
    { id: 'falta', lbl: 'Sin registrar en Siigo', f: (d) => d.tipo === 'falta_en_siigo' },
    { id: 'nocuadra', lbl: 'No cuadran', f: (d) => ['valor_distinto', 'mes_distinto', 'tercero_distinto'].includes(d.tipo), siHay: true },
    { id: 'solo', lbl: 'Solo en Siigo', f: (d) => d.tipo === 'solo_en_siigo', siHay: true },
  ],
  columnas: [
    { k: 'tipo', lbl: 'Qué pasa', html: (d) => `<div class="t1">${esc(B().tipos[d.tipo] || d.tipo)}</div><div class="t2">${esc(B().lados[d.lado] || d.lado)}</div>`, orden: (d) => d.tipo },
    { k: 'doc', lbl: 'Documento', html: (d) => `${esc(d.documento || '-')}${d.siigo ? `<div class="t2">Siigo ${esc(d.siigo)}</div>` : ''}` },
    { k: 'ter', lbl: 'Tercero', html: (d) => `${esc(d.tercero || (d.nit ? 'NIT ' + d.nit : 'Sin NIT'))}${d.tercero && d.nit ? `<div class="t2">NIT ${esc(d.nit)}</div>` : ''}`, orden: (d) => d.tercero || d.nit },
    { k: 'fecha', lbl: 'Fecha', cls: 'nw', html: (d) => `${esc(fmtCorto(d.fecha))}${d.diasAtraso != null ? `<div class="t2${d.diasAtraso >= B().diasAviso ? ' fin-mal' : ''}">${esc(dias(d.diasAtraso))} sin registrar</div>` : ''}`, orden: (d) => d.fecha },
    { k: 'books', lbl: 'Books', cls: 'num der', html: (d) => (d.valorBooks == null ? '<span class="muted">-</span>' : esc(pesos(d.valorBooks))), orden: (d) => d.valorBooks ?? -1 },
    { k: 'siigo', lbl: 'Siigo', cls: 'num der', html: (d) => (d.valorSiigo == null ? '<span class="muted">-</span>' : esc(pesos(d.valorSiigo))), orden: (d) => d.valorSiigo ?? -1 },
  ],
})

function pintarUltima(u) {
  if (!u) {
    $('#bs-ult').innerHTML = '<p class="muted">Todavía no se ha cruzado ningún periodo.</p>'
    return
  }
  const c = u.resultado.conteo
  const av = []
  if (u.truncado) av.push(['warn', 'Algún listado llegó al tope de páginas: puede faltar información. Consulte un periodo más corto.'])
  if (c.sinNit) av.push(['warn', `${c.sinNit} ${c.sinNit === 1 ? 'documento de Books no tiene' : 'documentos de Books no tienen'} el NIT del tercero: solo se pueden emparejar por número. Complete el NIT del contacto en Books.`])
  $('#bs-ult').innerHTML = `<p class="fin-bs-ult">Último cruce: del <b>${esc(fmtCorto(u.desde))}</b> al <b>${esc(fmtCorto(u.hasta))}</b>, hecho el ${esc(fechaHora(u.created_at))}: ${c.books} en Books, ${c.siigo} en Siigo, ${c.emparejados} emparejados${c.porValor ? ` (${c.porValor} por tercero y valor, sin el mismo número)` : ''}.</p>${avisos(av)}`
}

function pintarKpis(u) {
  const d = u?.resultado.diferencias ?? []
  const falta = d.filter((x) => x.tipo === 'falta_en_siigo')
  const atrasadas = falta.filter((x) => x.diasAtraso >= B().diasAviso).length
  const k = [
    ['Sin registrar en Siigo', falta.length, falta.length ? '#d8453a' : '#46a85b', atrasadas ? `${atrasadas} con ${B().diasAviso} días o más` : 'Al día', atrasadas > 0],
    ['No cuadran', d.filter((x) => ['valor_distinto', 'mes_distinto', 'tercero_distinto'].includes(x.tipo)).length, '#e08a1e', 'Valor, mes o tercero distinto'],
    ['Solo en Siigo', d.filter((x) => x.tipo === 'solo_en_siigo').length, '#2f80c9', 'Registros sin documento en Books'],
    ['Registradas distinto', u?.novedades.length ?? 0, '#8b5cf6', 'Cuenta, retención o centro de costo'],
  ]
  $('#bs-kpis').innerHTML = u ? k.map(([l, n, c, sub, alerta]) => `<div class="kpi${alerta ? ' is-alerta' : ''}" style="--c:${c}"><span class="kpi-lbl">${esc(l)}</span><span class="kpi-num">${esc(n)}</span><span class="kpi-sub">${esc(sub)}</span></div>`).join('') : ''
}

function pintarNovedades(u) {
  const n = u?.novedades ?? []
  if (!u) { $('#bs-novedades').innerHTML = ''; return }
  $('#bs-novedades').innerHTML = n.length
    ? `<ul class="fin-bs-lista">${n.map((x) => `<li><div><b>${esc(B().tiposRaro[x.tipo] || x.tipo)}</b> · ${esc(x.compra)} · ${esc(fmtCorto(x.fecha))} · ${esc(pesos(x.total))}</div><small>${esc(x.detalle)}</small></li>`).join('')}</ul>`
    : '<div class="vacio"><b>Nada fuera de lo normal</b>Las compras del periodo se registraron como siempre.</div>'
}

function pintarTerceros(u) {
  const t = u?.resultado.terceros ?? []
  if (!u) { $('#bs-terceros').innerHTML = ''; return }
  $('#bs-terceros').innerHTML = t.length
    ? `<div class="tabla-wrap"><table class="tabla"><thead><tr><th>Tercero</th><th class="num der">Books</th><th class="num der">Siigo</th><th class="num der">Diferencia</th></tr></thead><tbody>${t.map((x) => `<tr><td><div class="t1">${esc(x.nombre || (x.nit ? 'NIT ' + x.nit : 'Sin NIT'))}</div><div class="t2">${esc(B().lados[x.lado])}${x.nombre && x.nit ? ' · NIT ' + esc(x.nit) : ''}</div></td><td class="num der">${esc(pesos(x.books))}</td><td class="num der">${esc(pesos(x.siigo))}</td><td class="num der">${esc(pesos(x.diferencia))}</td></tr>`).join('')}</tbody></table></div>`
    : '<div class="vacio"><b>Todo cuadra por tercero</b>Los totales de cada tercero son iguales en Books y en Siigo.</div>'
}

function pintarCorreo() {
  const f = $('#bs-correo')
  if (document.activeElement !== f.correo) f.correo.value = B().correoContadora || ''
  $('#bs-correo-estado').textContent = B().correoContadora
    ? `Al terminar cada cruce se le avisa a ${B().correoContadora} lo que no cuadra, lo registrado distinto y lo que lleva ${B().diasAviso} días o más sin registrar. Cada cosa se avisa una sola vez.`
    : 'Sin correo: el cruce queda en el panel, pero no se le avisa a nadie.'
}

let periodoPuesto = false
function renderTodo() {
  if (!B()) return
  const f = $('#bs-form')
  if (!periodoPuesto) {
    const u = B().ultima
    f.desde.value = u?.desde || B().periodoSugerido.desde
    f.hasta.value = B().periodoSugerido.hasta
    f.hasta.max = E().hoy
    f.desde.max = E().hoy
    periodoPuesto = true
  }
  const u = B().ultima
  pintarUltima(u)
  pintarKpis(u)
  lista.pintar()
  pintarNovedades(u)
  pintarTerceros(u)
  pintarCorreo()
}

if (B()) {
  $('#bs-form').addEventListener('submit', (e) => {
    e.preventDefault()
    const f = e.currentTarget
    const btn = f.querySelector('[type=submit]')
    const txt = btn.textContent
    btn.textContent = 'Consultando Books y Siigo…'
    F.conBoton(btn, $('#bs-err'), async () => {
      const r = await F.enviar('bs_consultar', { desde: f.desde.value, hasta: f.hasta.value })
      const res = r.resultado || {}
      if (res.errorCorreo) F.avisoError(new Error(`El cruce quedó, pero el correo a la contadora no salió (${res.errorCorreo}). Se reintenta en el próximo cruce.`))
      else F.avisoOk(res.avisadas ? `Cruce listo. Se le avisaron ${res.avisadas} puntos a la contadora.` : 'Cruce listo.')
    }).finally(() => { btn.textContent = txt })
  })
  $('#bs-correo').addEventListener('submit', (e) => {
    e.preventDefault()
    const f = e.currentTarget
    F.conBoton(f.querySelector('[type=submit]'), $('#bs-correo-err'), async () => {
      await F.enviar('bs_correo_contadora', { correo: f.correo.value })
      F.avisoOk(f.correo.value ? 'Correo guardado.' : 'Avisos desactivados.')
    })
  })
  F.alRepintar(renderTodo)
  renderTodo()
}
