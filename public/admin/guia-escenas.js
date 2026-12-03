// Escenas animadas del globo de la guía. Cada una muestra en 4 segundos lo que pide el paso: un
// cursor de muestra toca, se escribe, se sube un archivo, se aprueba. Todas comparten el cursor,
// la paleta y el ritmo (el cursor actúa al 38 % y el resultado se queda hasta el 90 %). El estilo
// base de cada pieza es su estado final: con movimiento reducido queda una imagen fija que igual
// explica el paso. Son decorativas (el texto ya lo dice), así que van ocultas a lectores de pantalla.
import { esc } from './comun.js'

const cursor = (x, y) => `<svg class="ge-cursor" style="--x:${x}px;--y:${y}px" viewBox="0 0 24 24"><path d="M5 3l14 8-6 1.6L10 19z" fill="#1a1f1d" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg>`
const onda = (x, y) => `<span class="ge-onda" style="left:${x}px;top:${y}px"></span>`
const ok = (cls = '', style = '') => `<svg class="ge-ok ${cls}"${style ? ` style="${style}"` : ''} viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#46a85b"/><path d="M7 12.5l3.2 3.2L17 9" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" pathLength="1"/></svg>`
const lineas = (n, cls = '') => Array.from({ length: n }, (_, i) => `<span class="ge-ln ${cls}" style="width:${[70, 92, 56, 80][i % 4]}%"></span>`).join('')
const corto = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

const DIBUJOS = {
  tocar: ({ etiqueta }) => `
    <span class="ge-btn ge-press" style="left:22px;top:48px">${esc(corto(etiqueta || 'Toque aquí', 22))}</span>
    ${onda(70, 65)}
    <div class="ge-hoja" style="left:200px;top:12px;width:112px;height:108px">${lineas(4)}</div>
    ${cursor(70, 65)}`,

  escribir: ({ ejemplo }) => {
    const t = corto(ejemplo || 'Escriba aquí', 20)
    return `
    <div class="ge-tarjeta" style="left:36px;top:26px;width:252px;height:80px">
      <span class="ge-lbl">Campo</span>
      <span class="ge-campo"><span class="ge-tecleo" style="--n:${t.length}">${esc(t)}</span><i class="ge-caret"></i></span>
    </div>
    ${ok('ge-ok-fin', 'left:262px;top:14px')}`
  },

  elegir: () => `
    <div class="ge-tarjeta" style="left:52px;top:14px;width:220px;height:36px"><span class="ge-sel">Opción elegida</span><span class="ge-flecha"></span></div>
    <div class="ge-menu" style="left:52px;top:56px;width:220px">
      <span>Primera opción</span><span class="ge-opc-on">Opción elegida</span><span>Otra opción</span>
    </div>
    ${cursor(150, 84)}`,

  subir: () => `
    <div class="ge-zona" style="left:150px;top:18px;width:150px;height:96px"><span class="ge-barra"><i></i></span>${ok('ge-ok-fin', 'left:62px;top:24px')}</div>
    <div class="ge-archivo" style="left:30px;top:30px"><b>PDF</b>${lineas(2)}</div>`,

  revisar: () => `
    <div class="ge-tarjeta ge-lista" style="left:52px;top:12px;width:220px;height:108px">
      ${[0, 1, 2, 3].map((i) => `<div class="ge-fila" style="--i:${i}">${ok('ge-ok-paso')}<span class="ge-ln" style="width:${[78, 62, 84, 54][i]}%"></span></div>`).join('')}
    </div>`,

  aprobar: () => `
    <div class="ge-tarjeta" style="left:40px;top:14px;width:200px;height:104px;padding:14px">
      <span class="ge-lbl">Pago</span><b class="ge-valor">$4.850.000</b>${lineas(2)}
    </div>
    <span class="ge-sello">Aprobado</span>`,

  llamar: () => `
    <div class="ge-tel" style="left:44px;top:36px"><svg viewBox="0 0 24 24"><path d="M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1z" fill="#fff"/></svg><i></i><i></i></div>
    <div class="ge-tarjeta" style="left:130px;top:26px;width:170px;height:80px;padding:12px 14px">
      <span class="ge-lbl">Teléfono de la ficha</span><b class="ge-num">300 123 4567</b><span class="ge-chip ge-chip-ok">${ok()}Coincide</span>
    </div>`,

  tope: () => `
    <div class="ge-tope" style="left:24px;top:30px;width:276px">
      <span class="ge-tope-marca"><b>Tope</b></span>
      <span class="ge-tope-barra"><i></i></span>
    </div>
    <span class="ge-chip ge-chip-ink" style="left:92px;top:84px">Factura</span>
    <span class="ge-chip ge-chip-ink ge-chip-2" style="left:166px;top:84px">Siigo</span>`,

  leer: () => `
    <div class="ge-doc" style="left:40px;top:10px;width:96px;height:112px">${lineas(7)}<span class="ge-scan"></span></div>
    ${['NIT', 'Valor', 'Periodo'].map((t, i) => `<span class="ge-dato" style="left:160px;top:${20 + i * 32}px;--i:${i}"><b>${t}</b><span class="ge-ln"></span></span>`).join('')}`,

  avanzar: () => `
    <div class="ge-pasos" style="left:30px;top:52px;width:264px">
      <span class="ge-riel"><i></i></span>
      ${[0, 1, 2, 3].map((i) => `<span class="ge-punto" style="left:${i * 33.3}%;--i:${i}"></span>`).join('')}
    </div>
    <span class="ge-chip ge-chip-ok" style="left:190px;top:88px">${ok()}Soporte</span>`,

  correo: () => `
    <div class="ge-sobre" style="left:50px;top:36px"><svg viewBox="0 0 48 34"><rect x="1" y="1" width="46" height="32" rx="5" fill="#fff" stroke="#1f8a8a" stroke-width="2"/><path d="M3 4l21 15L45 4" fill="none" stroke="#1f8a8a" stroke-width="2"/></svg></div>
    <span class="ge-estela" style="left:110px;top:56px"></span>
    <span class="ge-chip ge-chip-ok" style="left:206px;top:50px">${ok()}Enviado</span>`,

  filtrar: () => `
    <div class="ge-chips" style="left:30px;top:14px"><span>Todas</span><span class="ge-chip-on">Por aprobar</span><span>Pagadas</span></div>
    <div class="ge-tarjeta ge-filas" style="left:30px;top:50px;width:264px;height:72px">
      <span class="ge-ln"></span><span class="ge-ln ge-sale"></span><span class="ge-ln"></span><span class="ge-ln ge-sale"></span>
    </div>
    ${cursor(140, 25)}`,
}

export function escena(id, datos = {}) {
  const dibujo = DIBUJOS[id] || DIBUJOS.tocar
  return `<div class="ge-escenario ge-${esc(id)}" aria-hidden="true"><div class="ge-dentro">${dibujo(datos)}</div></div>`
}
