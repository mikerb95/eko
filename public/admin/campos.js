// Campos con estilo propio para Finanzas (pedido del 2026-12-04): las listas, los meses,
// las fechas y los archivos del navegador salían con su aspecto de sistema y en inglés
// ("Choose File", "Clear", "This month"). Aquí se les pone encima un control del panel.
//
// El campo original sigue en el formulario (invisible, del mismo tamaño): el formulario lo
// envía igual, la validación de "obligatorio" sigue funcionando y el resto de scripts lo
// siguen leyendo y cambiando como siempre. Cuando un script cambia su valor o sus opciones,
// el control de encima se repinta solo. Un campo con data-nativo se deja como está.

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const DIAS = ['L', 'M', 'M', 'J', 'V', 'S', 'D']
const SVG = {
  abajo: '<path d="M6 9l6 6 6-6"/>',
  izq: '<path d="M15 6l-6 6 6 6"/>',
  der: '<path d="M9 6l6 6-6 6"/>',
  cal: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  archivo: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  ok: '<path d="M5 12l5 5 9-10"/>',
}
const ico = (n, w = 16) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SVG[n]}</svg>`
const FALTA = { 'select-one': 'Elija una opción de la lista.', month: 'Elija el mes.', date: 'Elija la fecha.', file: 'Elija el archivo.', otro: 'Complete este campo.' }
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const dos = (n) => String(n).padStart(2, '0')
const hoyIso = () => { const d = new Date(); return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}` }
const avisar = (el) => { el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })) }

/* ---------- Ventana flotante compartida ---------- */
const pop = document.createElement('div')
pop.className = 'cp-pop'
pop.hidden = true
document.body.append(pop)
let abierto = null

function cerrar(devolverFoco = false) {
  if (!abierto) return
  const { boton } = abierto
  abierto = null
  pop.hidden = true
  pop.innerHTML = ''
  pop.removeAttribute('role')
  boton.setAttribute('aria-expanded', 'false')
  if (devolverFoco) boton.focus()
}

function ubicar() {
  if (!abierto) return
  const r = abierto.boton.getBoundingClientRect()
  const ancho = Math.min(Math.max(r.width, abierto.minimo || 0), window.innerWidth - 16)
  pop.style.width = abierto.minimo ? `${ancho}px` : ''
  pop.style.minWidth = abierto.minimo ? '' : `${Math.min(r.width, window.innerWidth - 16)}px`
  const alto = pop.offsetHeight
  const abajo = window.innerHeight - r.bottom
  const arriba = abajo < alto + 12 && r.top > abajo
  pop.style.top = `${arriba ? Math.max(8, r.top - alto - 6) : r.bottom + 6}px`
  const izq = Math.min(Math.max(8, r.left), window.innerWidth - pop.offsetWidth - 8)
  pop.style.left = `${izq}px`
}

function abrir(boton, opciones) {
  cerrar()
  abierto = { boton, ...opciones }
  boton.setAttribute('aria-expanded', 'true')
  pop.hidden = false
  opciones.pintar()
  ubicar()
}

document.addEventListener('pointerdown', (e) => {
  if (abierto && !pop.contains(e.target) && !abierto.boton.contains(e.target)) cerrar()
}, true)
window.addEventListener('resize', () => cerrar())
window.addEventListener('scroll', (e) => { if (abierto && !pop.contains(e.target)) cerrar() }, true)
document.addEventListener('keydown', (e) => {
  if (!abierto) return
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); cerrar(true) }
  else if (e.key === 'Tab') cerrar()
  else abierto.teclas?.(e)
}, true)

/* ---------- Envoltura común ---------- */
function envolver(campo, tipo) {
  const caja = document.createElement('span')
  caja.className = `cp-campo cp-${tipo}`
  campo.before(caja)
  caja.append(campo)
  campo.classList.add('cp-oculto')
  campo.tabIndex = -1
  campo.dataset.cp = '1'
  return caja
}

/** Repinta cuando un script cambia el valor sin avisar (campo.value = ..., form.reset()). */
function vigilarValor(campo, proto, props, pintar) {
  for (const p of props) {
    const d = Object.getOwnPropertyDescriptor(proto, p)
    if (!d?.set) continue
    Object.defineProperty(campo, p, { configurable: true, get() { return d.get.call(this) }, set(v) { d.set.call(this, v); this.setCustomValidity(''); pintar() } })
  }
  campo.addEventListener('change', pintar)
  campo.addEventListener('input', pintar)
  campo.form?.addEventListener('reset', () => setTimeout(pintar))
  // El aviso de "obligatorio" sale en el idioma del navegador: se escribe en español.
  campo.addEventListener('invalid', () => { if (campo.validity.valueMissing) campo.setCustomValidity(FALTA[campo.type] || FALTA.otro) })
  campo.addEventListener('change', () => campo.setCustomValidity(''))
  campo.addEventListener('input', () => campo.setCustomValidity(''))
  new MutationObserver(pintar).observe(campo, { attributes: true, attributeFilter: ['disabled', 'hidden', 'required', 'min', 'max'], childList: true, subtree: true, characterData: true })
}

function reflejarEstado(campo, caja, boton) {
  boton.disabled = campo.disabled
  caja.hidden = campo.hidden
  caja.classList.toggle('is-vacio', !campo.value)
}

/* ---------- Listas ---------- */
function mejorarLista(sel) {
  const caja = envolver(sel, 'lista')
  const boton = document.createElement('button')
  boton.type = 'button'
  boton.className = 'cp-boton'
  boton.setAttribute('aria-haspopup', 'listbox')
  boton.setAttribute('aria-expanded', 'false')
  const etiqueta = sel.getAttribute('aria-label') || sel.closest('label')?.firstChild?.textContent?.trim()
  if (etiqueta) boton.setAttribute('aria-label', etiqueta)
  boton.innerHTML = `<span class="cp-texto"></span><span class="cp-ico">${ico('abajo')}</span>`
  caja.append(boton)
  const texto = boton.firstElementChild

  const pintar = () => {
    const o = sel.options[sel.selectedIndex]
    texto.textContent = o ? o.textContent : 'Elija'
    reflejarEstado(sel, caja, boton)
    caja.classList.toggle('is-vacio', !o || !o.value)
    if (abierto?.boton === boton) abierto.pintar()
  }

  let activa = -1
  const opciones = () => [...sel.options]
  const elegir = (i) => {
    const o = sel.options[i]
    if (!o || o.disabled) return
    const cambia = sel.selectedIndex !== i
    sel.selectedIndex = i
    cerrar(true)
    if (cambia) avisar(sel)
  }
  const pintarLista = () => {
    pop.setAttribute('role', 'listbox')
    let grupo = null
    pop.innerHTML = opciones().map((o, i) => {
      const g = o.parentElement?.tagName === 'OPTGROUP' ? o.parentElement.label : null
      const titulo = g && g !== grupo ? `<div class="cp-grupo">${esc(g)}</div>` : ''
      grupo = g
      const sel_ = i === sel.selectedIndex
      return `${titulo}<div class="cp-op${sel_ ? ' is-sel' : ''}${i === activa ? ' is-activa' : ''}${o.disabled ? ' is-off' : ''}" role="option" aria-selected="${sel_}" data-i="${i}"><span>${esc(o.textContent)}</span>${sel_ ? ico('ok', 15) : ''}</div>`
    }).join('') || '<div class="cp-op is-off">Sin opciones</div>'
    pop.querySelector('.is-activa')?.scrollIntoView({ block: 'nearest' })
  }
  const mover = (d) => {
    const ops = opciones()
    let i = activa
    for (let k = 0; k < ops.length; k++) {
      i = (i + d + ops.length) % ops.length
      if (!ops[i].disabled) break
    }
    activa = i
    pintarLista()
  }
  const abrirLista = () => {
    activa = sel.selectedIndex
    abrir(boton, {
      pintar: pintarLista,
      teclas: (e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); mover(1) }
        else if (e.key === 'ArrowUp') { e.preventDefault(); mover(-1) }
        else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); elegir(activa) }
        else if (e.key.length === 1) {
          const ops = opciones()
          const i = ops.findIndex((o, k) => k > activa && o.textContent.trim().toLowerCase().startsWith(e.key.toLowerCase()))
          const j = i >= 0 ? i : ops.findIndex((o) => o.textContent.trim().toLowerCase().startsWith(e.key.toLowerCase()))
          if (j >= 0) { activa = j; pintarLista() }
        }
      },
    })
  }
  boton.addEventListener('click', () => (abierto?.boton === boton ? cerrar() : abrirLista()))
  boton.addEventListener('keydown', (e) => {
    if (!abierto && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); abrirLista() }
  })
  pop.addEventListener('click', (e) => {
    if (abierto?.boton !== boton) return
    const op = e.target.closest('[data-i]')
    if (op) elegir(Number(op.dataset.i))
  })
  vigilarValor(sel, HTMLSelectElement.prototype, ['value', 'selectedIndex'], pintar)
  pintar()
}

/* ---------- Mes y fecha ---------- */
const textoMes = (v) => { const [a, m] = v.split('-').map(Number); return a && m ? `${MESES[m - 1]} de ${a}` : '' }
const textoFecha = (v) => { const [a, m, d] = v.split('-').map(Number); return a && m && d ? `${d} de ${MESES[m - 1]} de ${a}` : '' }

function mejorarFechaOMes(inp, esMes) {
  const caja = envolver(inp, esMes ? 'mes' : 'fecha')
  const boton = document.createElement('button')
  boton.type = 'button'
  boton.className = 'cp-boton'
  boton.setAttribute('aria-haspopup', 'dialog')
  boton.setAttribute('aria-expanded', 'false')
  const etiqueta = inp.getAttribute('aria-label') || inp.closest('label')?.firstChild?.textContent?.trim()
  if (etiqueta) boton.setAttribute('aria-label', etiqueta)
  boton.innerHTML = `<span class="cp-texto"></span><span class="cp-ico">${ico('cal')}</span>`
  caja.append(boton)
  const texto = boton.firstElementChild
  let vista = null // { a, m } que se está mirando en la ventana

  const pintar = () => {
    texto.textContent = inp.value ? (esMes ? textoMes(inp.value) : textoFecha(inp.value)) : (esMes ? 'Elija el mes' : 'Elija la fecha')
    reflejarEstado(inp, caja, boton)
    if (abierto?.boton === boton) abierto.pintar()
  }
  const fuera = (v) => (inp.min && v < inp.min.slice(0, v.length)) || (inp.max && v > inp.max.slice(0, v.length))
  const poner = (v) => {
    const cambia = inp.value !== v
    inp.value = v
    cerrar(true)
    if (cambia) avisar(inp)
  }

  const pieHtml = () => {
    const hoy = esMes ? hoyIso().slice(0, 7) : hoyIso()
    return `<div class="cp-pie">${inp.required ? '<span></span>' : '<button type="button" class="cp-link" data-quitar>Quitar</button>'}${fuera(hoy) ? '' : `<button type="button" class="cp-link" data-v="${hoy}">${esMes ? 'Este mes' : 'Hoy'}</button>`}</div>`
  }
  const pintarMeses = () => {
    const actual = inp.value.slice(0, 7)
    const esteMes = hoyIso().slice(0, 7)
    pop.innerHTML = `
      <div class="cp-cab"><button type="button" class="cp-flecha" data-paso="-1" aria-label="Año anterior">${ico('izq')}</button><b>${vista.a}</b><button type="button" class="cp-flecha" data-paso="1" aria-label="Año siguiente">${ico('der')}</button></div>
      <div class="cp-meses">${MESES.map((n, i) => {
        const v = `${vista.a}-${dos(i + 1)}`
        return `<button type="button" class="cp-celda${v === actual ? ' is-sel' : ''}${v === esteMes ? ' is-hoy' : ''}" data-v="${v}" ${fuera(v) ? 'disabled' : ''}>${n.slice(0, 3)}</button>`
      }).join('')}</div>${pieHtml()}`
  }
  const pintarDias = () => {
    const { a, m } = vista
    const primero = (new Date(a, m - 1, 1).getDay() + 6) % 7
    const total = new Date(a, m, 0).getDate()
    const hoy = hoyIso()
    let celdas = '<span></span>'.repeat(primero)
    for (let d = 1; d <= total; d++) {
      const v = `${a}-${dos(m)}-${dos(d)}`
      celdas += `<button type="button" class="cp-celda${v === inp.value ? ' is-sel' : ''}${v === hoy ? ' is-hoy' : ''}" data-v="${v}" ${fuera(v) ? 'disabled' : ''}>${d}</button>`
    }
    pop.innerHTML = `
      <div class="cp-cab"><button type="button" class="cp-flecha" data-paso="-1" aria-label="Mes anterior">${ico('izq')}</button><b>${MESES[m - 1]} ${a}</b><button type="button" class="cp-flecha" data-paso="1" aria-label="Mes siguiente">${ico('der')}</button></div>
      <div class="cp-dias">${DIAS.map((d) => `<span class="cp-sem">${d}</span>`).join('')}${celdas}</div>${pieHtml()}`
  }
  const abrirVentana = () => {
    const base = (inp.value || hoyIso()).split('-').map(Number)
    vista = { a: base[0], m: base[1] }
    pop.setAttribute('role', 'dialog')
    abrir(boton, { pintar: esMes ? pintarMeses : pintarDias, minimo: esMes ? 264 : 288 })
    pop.querySelector('.is-sel, .is-hoy, .cp-celda:not([disabled])')?.focus()
  }
  boton.addEventListener('click', () => (abierto?.boton === boton ? cerrar() : abrirVentana()))
  pop.addEventListener('click', (e) => {
    if (abierto?.boton !== boton) return
    const paso = e.target.closest('[data-paso]')
    if (paso) {
      const d = Number(paso.dataset.paso)
      if (esMes) vista.a += d
      else { vista.m += d; if (vista.m < 1) { vista.m = 12; vista.a-- } if (vista.m > 12) { vista.m = 1; vista.a++ } }
      abierto.pintar()
      return
    }
    if (e.target.closest('[data-quitar]')) return poner('')
    const c = e.target.closest('[data-v]')
    if (c && !c.disabled) poner(c.dataset.v)
  })
  vigilarValor(inp, HTMLInputElement.prototype, ['value', 'valueAsDate', 'valueAsNumber'], pintar)
  pintar()
}

/* ---------- Archivos ---------- */
function mejorarArchivo(inp) {
  const caja = document.createElement('span')
  caja.className = 'cp-campo cp-archivo'
  inp.before(caja)
  caja.append(inp)
  inp.classList.add('cp-encima')
  inp.dataset.cp = '1'
  caja.insertAdjacentHTML('beforeend', `<span class="cp-arch-boton">${ico('archivo', 15)}Elegir archivo</span><span class="cp-texto"></span>`)
  const texto = caja.lastElementChild
  const pintar = () => {
    const fs = [...(inp.files || [])]
    texto.textContent = fs.length ? (fs.length === 1 ? fs[0].name : `${fs.length} archivos`) : 'Sin archivo'
    caja.classList.toggle('is-vacio', !fs.length)
    caja.classList.toggle('is-off', inp.disabled)
    caja.hidden = inp.hidden
  }
  inp.addEventListener('dragenter', () => caja.classList.add('is-encima'))
  inp.addEventListener('dragleave', () => caja.classList.remove('is-encima'))
  inp.addEventListener('drop', () => caja.classList.remove('is-encima'))
  vigilarValor(inp, HTMLInputElement.prototype, ['value', 'files'], pintar)
  pintar()
}

/* ---------- Arranque y campos que aparecen después ---------- */
const SELECTOR = 'select, input[type="month"], input[type="date"], input[type="file"]'
function mejorar(el) {
  if (el.dataset.cp || el.dataset.nativo != null || el.closest('.cp-pop, .dropzone, [data-nativo]')) return
  if (el.tagName === 'SELECT') { if (!el.multiple && !(el.size > 1)) mejorarLista(el) }
  else if (el.type === 'month') mejorarFechaOMes(el, true)
  else if (el.type === 'date') mejorarFechaOMes(el, false)
  else if (el.type === 'file' && !el.hidden) mejorarArchivo(el)
}
function recorrer(raiz) {
  if (raiz.nodeType !== 1) return
  if (raiz.matches(SELECTOR)) mejorar(raiz)
  raiz.querySelectorAll(SELECTOR).forEach(mejorar)
}
const zona = document.body
recorrer(zona)
new MutationObserver((cambios) => {
  for (const c of cambios) for (const n of c.addedNodes) if (n !== pop) recorrer(n)
}).observe(zona, { childList: true, subtree: true })
