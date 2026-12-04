// Terceros de Books que faltan en Siigo (módulo 6), pestaña "Terceros". Usa
// el estado y el envío de finanzas.js (window.FIN). Crear en Siigo va en dos
// pasos: "Ver la tarjeta" (el servidor valida y dice lo que se crearía) y
// "Aprobar y crear en Siigo". Cualquier cambio en el formulario esconde la
// tarjeta otra vez. El servidor vuelve a validar todo
// (src/lib/finanzas/accionesTerceros.ts).
import { $, esc, fmtCorto } from './comun.js'

const F = window.FIN
if (!F) throw new Error('Falta finanzas.js')
const T = () => F.estado().terceros
const fechaHora = (iso) => new Date(iso).toLocaleString('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota' })
const TIPO_TXT = { vendor: 'Proveedor', customer: 'Cliente' }
const CAMPO_TXT = { nombre: 'Nombre', correo: 'Correo', telefono: 'Teléfono' }
const ESTADO_TXT = { creado: 'Creado en Siigo', ya_existia: 'Ya estaba en Siigo', fallido: 'Falló' }
const vacio = (t, x) => `<div class="vacio"><b>${esc(t)}</b>${esc(x)}</div>`

let actual = null // contacto de Books que se está preparando
let tarjetaVista = false

function pintar() {
  const t = T()
  const av = []
  if (!t.conexion.books) av.push('Zoho Books no está conectado: faltan las credenciales de Zoho o ZOHO_BOOKS_ORG_ID.')
  if (!t.conexion.siigo) av.push('Siigo no está conectado: faltan SIIGO_USERNAME y SIIGO_ACCESS_KEY.')
  if (t.ultima?.truncado) av.push('La última revisión no alcanzó a traer todos los contactos o terceros: puede faltar alguno.')
  $('#tr-avisos').innerHTML = av.map((x) => `<div class="fin-aviso warn"><span>${esc(x)}</span></div>`).join('')
  $('#tr-revisar').hidden = !t.puede.crear
  $('#tr-ult').textContent = t.ultima ? `Última revisión: ${fechaHora(t.ultima.at)}, por ${t.ultima.por}.` : 'Se consulta con este botón, nunca al abrir el panel.'

  const c = t.ultima?.conteo
  $('#tr-kpis').innerHTML = c
    ? [
        ['Faltan en Siigo', t.faltan.length, t.faltan.length ? '#d8453a' : '#46a85b', 'Con NIT o cédula en Books'],
        ['No coinciden', t.diferencias.length, '#e08a1e', 'Nombre, correo o teléfono'],
        ['Sin NIT en Books', t.sinIdentificacion.length, '#8b5cf6', 'No se pueden cruzar'],
        ['En los dos', c.enLosDos, '#2f80c9', `${c.books} en Books · ${c.siigo} en Siigo`],
      ].map(([l, n, col, sub]) => `<div class="kpi" style="--c:${col}"><span class="kpi-lbl">${esc(l)}</span><span class="kpi-num">${esc(n)}</span><span class="kpi-sub">${esc(sub)}</span></div>`).join('')
    : ''

  if (!t.ultima) {
    for (const id of ['#tr-faltan', '#tr-diferencias', '#tr-sinid']) $(id).innerHTML = vacio('Todavía no se ha revisado', 'Toque «Revisar Books y Siigo».')
  } else {
    $('#tr-faltan').innerHTML = t.faltan.length
      ? `<ul class="fin-tr-lista">${t.faltan.map((x) => `<li><div><b>${esc(x.empresa || x.nombre)}</b> · ${esc(TIPO_TXT[x.tipo] || 'Contacto')}<small>${esc(x.dv ? `NIT ${x.identificacion}-${x.dv}` : `Documento ${x.identificacion}`)}${x.ciudad ? ` · ${esc(x.ciudad)}` : ''}${x.intento?.estado === 'fallido' ? ` · <span class="fin-mal">Último intento falló: ${esc(x.intento.error)}</span>` : ''}</small></div>${t.puede.crear ? `<button type="button" class="btn-ghost btn-sm" data-preparar="${esc(x.contactId)}">Preparar</button>` : ''}</li>`).join('')}</ul>`
      : vacio('No falta nadie', 'Todos los contactos de Books con documento están en Siigo.')
    $('#tr-diferencias').innerHTML = t.diferencias.length
      ? `<ul class="fin-tr-lista">${t.diferencias.map((d) => `<li><div><b>${esc(d.nombre)}</b> · ${esc(d.identificacion)}${d.campos.map((c) => `<small>${esc(CAMPO_TXT[c.campo])}: en Books «${esc(c.books)}», en Siigo «${esc(c.siigo)}»</small>`).join('')}</div></li>`).join('')}</ul>`
      : vacio('Todo coincide', 'Los terceros que están en los dos tienen el mismo nombre, correo y teléfono.')
    $('#tr-sinid').innerHTML = t.sinIdentificacion.length
      ? `<ul class="fin-tr-lista">${t.sinIdentificacion.map((x) => `<li><div><b>${esc(x.nombre)}</b> · ${esc(TIPO_TXT[x.tipo] || 'Contacto')}</div></li>`).join('')}</ul>`
      : vacio('Todos tienen NIT', 'Ningún contacto de Books está sin documento.')
  }
  $('#tr-creados').innerHTML = t.creados.length
    ? `<ul class="fin-tr-lista">${t.creados.map((h) => `<li><div><b>${esc(h.nombre)}</b> · ${esc(h.identificacion)}<small>${esc(ESTADO_TXT[h.estado] || h.estado)} · ${esc(fechaHora(h.updated_at))} · aprobó ${esc(h.por)}${h.estado === 'fallido' ? ` · ${esc(h.error)}` : ''}</small></div></li>`).join('')}</ul>`
    : vacio('Ninguno todavía', 'Aquí quedan los terceros que se creen desde el panel.')
}

const form = () => $('#tr-form')
function datos() {
  const f = form()
  return Object.fromEntries(['persona', 'tipo', 'idType', 'identificacion', 'razonSocial', 'nombres', 'apellidos', 'direccion', 'ciudad', 'correo', 'telefono', 'contacto'].map((k) => [k, f[k].value]))
}
function verPersona() {
  const p = form().persona.value
  form().querySelectorAll('[data-si]').forEach((el) => { el.hidden = el.dataset.si !== p })
}
function esconderTarjeta() {
  tarjetaVista = false
  $('#tr-tarjeta').innerHTML = ''
  $('#tr-aprobar').textContent = 'Ver la tarjeta'
}

function abrir(contactId) {
  const t = T()
  actual = t.faltan.find((x) => x.contactId === contactId)
  if (!actual) return
  const f = form()
  f.reset()
  f.idType.innerHTML = Object.entries(t.tiposId).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('')
  $('#tr-ciudades').innerHTML = t.ciudades.map(([c, n]) => `<option value="${esc(c)}">${esc(n)}</option>`).join('')
  for (const [k, v] of Object.entries(actual.propuesta)) if (f[k]) f[k].value = v
  $('#tr-titulo').textContent = actual.empresa || actual.nombre
  $('#tr-form-err').textContent = ''
  verPersona()
  esconderTarjeta()
  $('#tr-drawer').hidden = false
}

if (T()) {
  F.alRepintar(pintar)
  pintar()
  $('#tr-revisar').addEventListener('click', (e) =>
    F.conBoton(e.currentTarget, $('#tr-err'), async () => {
      const r = await F.enviar('tr_revisar')
      const x = r.resultado
      F.avisoOk(x ? `Revisión lista: ${x.faltan} por crear en Siigo, ${x.diferencias} con datos distintos.` : 'Revisión lista.')
    }),
  )
  $('#tr-faltan').addEventListener('click', (e) => {
    const b = e.target.closest('[data-preparar]')
    if (b) abrir(b.dataset.preparar)
  })
  form().addEventListener('input', () => { if (tarjetaVista) esconderTarjeta() })
  form().addEventListener('change', (e) => {
    if (e.target.name === 'persona') {
      form().idType.value = e.target.value === 'company' ? '31' : '13'
      verPersona()
    }
    if (tarjetaVista) esconderTarjeta()
  })
  form().addEventListener('submit', (e) => {
    e.preventDefault()
    const boton = $('#tr-aprobar')
    F.conBoton(boton, $('#tr-form-err'), async () => {
      if (!tarjetaVista) {
        const r = await F.enviar('tr_vista', { datos: datos() })
        const v = r.resultado
        if (v.problemas.length) throw new Error(v.problemas.join(' '))
        $('#tr-tarjeta').innerHTML = `<div class="fin-tr-antes"><span class="fin-tr-etq">Antes, en Siigo</span><p>No hay ningún tercero con el número ${esc(form().identificacion.value)}.</p></div>
          <div class="fin-tr-despues"><span class="fin-tr-etq">Después, en Siigo</span><dl>${v.resumen.map(([k, x]) => `<dt>${esc(k)}</dt><dd>${esc(x)}</dd>`).join('')}</dl></div>`
        tarjetaVista = true
        boton.textContent = 'Aprobar y crear en Siigo'
        $('#tr-tarjeta').scrollIntoView({ block: 'nearest', behavior: 'smooth' })
        return
      }
      const r = await F.enviar('tr_crear', { aprobado: true, contactId: actual?.contactId, datos: datos() })
      $('#tr-drawer').hidden = true
      F.avisoOk(r.resultado?.estado === 'ya_existia' ? `${r.resultado.nombre} ya estaba en Siigo: no se creó otra vez.` : `${r.resultado?.nombre} quedó creado en Siigo.`)
    })
  })
}
