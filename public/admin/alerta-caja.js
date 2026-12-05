// Franja fija de la alerta de falta de caja, en todas las pantallas del panel
// para Finanzas, Gerencia y admin (src/layouts/AdminLayout.astro). Se muestra
// mientras el flujo de caja proyectado quede por debajo del colchón mínimo en
// alguna fecha. Las cifras salen de /api/admin/finanzas/alerta-caja (mismos
// datos del flujo de caja). No sondea con setInterval (tope de CPU de Vercel):
// consulta al cargar y al volver a la pestaña, como mucho cada 2 minutos.
const API = '/api/admin/finanzas/alerta-caja'
const raiz = document.getElementById('alerta-caja')
const CLAVE = 'alertaCaja:v2'
const CADA = 120000
let abierta = false
let datos = null

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
// Espacio duro: el signo nunca queda solo al final del renglón.
const pesos = (n) => `$\u00a0${Math.round(Math.abs(Number(n) || 0)).toLocaleString('es-CO')}`
const conSigno = (n) => `${n < 0 ? '−\u00a0' : ''}${pesos(n)}`
const MES = ['ene.', 'feb.', 'mar.', 'abr.', 'may.', 'jun.', 'jul.', 'ago.', 'sep.', 'oct.', 'nov.', 'dic.']
const dia = (iso, hoy) => {
  if (iso === hoy) return 'hoy'
  const [a, m, d] = iso.split('-').map(Number)
  return `el ${d} de ${MES[m - 1]}${a !== Number(hoy.slice(0, 4)) ? ` de ${a}` : ''}`
}
const NOMBRE = { con: 'Contando los cobros esperados', sin: 'Solo con lo que hay en el banco', igual: 'Con o sin los cobros esperados' }

function linea(h, hoy, igual = false) {
  const pagos = h.delDia.map((p) => `<li><span>${esc(p.concepto)}${p.vencida ? ' <em>vencido</em>' : ''}</span><b>${pesos(p.valor)}</b></li>`).join('')
  return `<div class="ac-linea">
    <p class="ac-linea-tit"><span class="ac-punto ${h.linea === 'con' ? 'es-grave' : 'es-aviso'}" aria-hidden="true"></span>${NOMBRE[igual ? 'igual' : h.linea]}: no alcanza ${esc(dia(h.fecha, hoy))}</p>
    <dl class="ac-cifras">
      <div><dt>Se debe hasta ese día</dt><dd>${pesos(h.debe)}</dd></div>
      <div><dt>Caja con la que se cuenta</dt><dd>${pesos(h.caja)}</dd></div>
      <div><dt>Queda</dt><dd class="${h.queda < 0 ? 'es-mal' : ''}">${conSigno(h.queda)}</dd></div>
      <div><dt>${h.colchon ? `Falta para el colchón de ${pesos(h.colchon)}` : 'Falta'}</dt><dd class="es-mal">${pesos(h.falta)}</dd></div>
    </dl>
    ${h.peor.fecha !== h.fecha ? `<p class="ac-nota">El peor día es ${esc(dia(h.peor.fecha, hoy))}: faltan ${pesos(h.peor.falta)}.</p>` : ''}
    ${pagos ? `<p class="ac-nota">Pagos de ese día:</p><ul class="ac-pagos">${pagos}${h.masDelDia ? `<li class="ac-mas">y ${h.masDelDia} más</li>` : ''}</ul>` : ''}
  </div>`
}

function pintar() {
  if (!raiz || !datos) return
  const d = datos
  const enFinanzas = location.pathname === '/admin/finanzas'
  const ir = enFinanzas ? '<button type="button" class="ac-ir" data-ir-tab="flujo">Ver el flujo de caja</button>' : '<a class="ac-ir" href="/admin/finanzas?tab=flujo&amp;desde=alerta">Ver el flujo de caja</a>'
  const irSaldo = !d.puedeSaldo ? '' : enFinanzas ? '<button type="button" class="ac-ir" data-ir-tab="provisiones">Registrar saldo</button>' : '<a class="ac-ir" href="/admin/finanzas?tab=provisiones&amp;desde=alerta">Registrar saldo</a>'
  if (!d.saldo) {
    raiz.innerHTML = `<div class="ac-franja es-info"><span class="ac-punto" aria-hidden="true"></span><p class="ac-txt">No hay saldo en bancos registrado: la alerta de caja no puede saber si alcanza la plata. ${d.puedeSaldo ? 'Se registra en Finanzas > Bancos y caja > Caja y pagos a los trabajadores.' : 'Lo registra Finanzas en Bancos y caja.'}</p><div class="ac-acciones">${irSaldo}</div></div>`
    raiz.hidden = false
    return
  }
  if (!d.huecos.length) {
    if (d.saldoViejo) {
      raiz.innerHTML = `<div class="ac-franja es-info"><span class="ac-punto" aria-hidden="true"></span><p class="ac-txt">La caja alcanza, pero el saldo en bancos es de hace más de 7 días. ${d.puedeSaldo ? 'Actualícelo en Finanzas > Bancos y caja > Caja y pagos a los trabajadores' : 'Finanzas debe actualizarlo en Bancos y caja'} para que la alerta sea confiable.</p><div class="ac-acciones">${irSaldo}</div></div>`
      raiz.hidden = false
    } else {
      raiz.innerHTML = ''
      raiz.hidden = true
    }
    return
  }
  const con = d.huecos.find((h) => h.linea === 'con')
  const sin = d.huecos.find((h) => h.linea === 'sin')
  const p = con || sin
  const grave = !!con
  const titulo = grave
    ? `La caja no alcanza ${dia(con.fecha, d.hoy)}: faltan ${pesos(con.falta)}`
    : `Si los clientes no pagan a tiempo, la caja no alcanza ${dia(sin.fecha, d.hoy)}: faltan ${pesos(sin.falta)}`
  const sub = `Se debe ${pesos(p.debe)} y la caja ${grave ? 'con los cobros esperados' : 'del banco'} es de ${pesos(p.caja)}.${grave && sin && sin.fecha < con.fecha ? ` Sin contar cobros, el hueco llega antes: ${dia(sin.fecha, d.hoy)}.` : ''}${d.saldoViejo ? ' Ojo: el saldo en bancos tiene más de 7 días.' : ''}`
  raiz.innerHTML = `<div class="ac-franja ${grave ? 'es-grave' : 'es-aviso'}">
    <span class="ac-punto" aria-hidden="true"></span>
    <div class="ac-txt"><b>${esc(titulo)}</b><span>${esc(sub)}</span></div>
    <div class="ac-acciones"><button type="button" class="ac-detalle" aria-expanded="${abierta}" aria-controls="ac-cuerpo">${abierta ? 'Ocultar detalle' : 'Ver detalle'}</button>${ir}</div>
    <div class="ac-cuerpo" id="ac-cuerpo" ${abierta ? '' : 'hidden'}>
      ${con && sin && con.fecha === sin.fecha && con.queda === sin.queda ? linea(con, d.hoy, true) : d.huecos.map((h) => linea(h, d.hoy)).join('')}
      <p class="ac-nota">Saldo de partida: ${pesos(d.saldo.valor)}, registrado ${esc(dia(d.saldo.fecha, d.hoy))}. Incluye cuentas de cobro y órdenes de compra sin pagar, facturas de Books o Siigo, impuestos del calendario y nómina estimada.</p>
    </div>
  </div>`
  raiz.hidden = false
}

async function cargar(forzar = false) {
  if (!raiz) return
  if (!forzar) {
    try {
      const c = JSON.parse(sessionStorage.getItem(CLAVE) || 'null')
      if (c && Date.now() - c.t < CADA) { datos = c.d; pintar(); return }
    } catch { /* caché dañada: se consulta */ }
  }
  try {
    const r = await fetch(API, { headers: { accept: 'application/json' } })
    if (!r.ok) return
    datos = await r.json()
    sessionStorage.setItem(CLAVE, JSON.stringify({ t: Date.now(), d: datos }))
    pintar()
  } catch {
    // Sin red: la franja se queda como estaba.
  }
}

raiz?.addEventListener('click', (e) => {
  if (e.target.closest('.ac-detalle')) { abierta = !abierta; pintar() }
  // Dentro de Finanzas se cambia de sección sin recargar (sirve en la vista por secciones y en la de pestañas).
  const b = e.target.closest('[data-ir-tab]')
  if (b) {
    if (window.FIN?.irA) { window.FIN.irA(b.dataset.irTab); enfocar(b.dataset.irTab) } else location.href = `/admin/finanzas?tab=${b.dataset.irTab}&desde=alerta`
  }
})
// La sección puede quedar abajo de otras del mismo grupo (el saldo va después de Gastos bancarios): se baja hasta ella.
function enfocar(tab) {
  // El formulario del saldo si está; si no, la sección. 'center' para que no lo tape la barra superior fija.
  setTimeout(() => (document.getElementById(tab === 'provisiones' ? 'pv2-saldo' : '') || document.getElementById(`panel-${tab}`))?.scrollIntoView({ behavior: 'smooth', block: tab === 'provisiones' ? 'center' : 'start' }), 150)
}
const q = new URLSearchParams(location.search)
if (location.pathname === '/admin/finanzas' && q.get('desde') === 'alerta' && q.get('tab')) setTimeout(() => enfocar(q.get('tab')), 400)
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') cargar() })
// Otras pantallas la refrescan después de guardar algo que mueve la caja.
window.alertaCaja = { refrescar: () => { sessionStorage.removeItem(CLAVE); return cargar(true) } }
cargar()
