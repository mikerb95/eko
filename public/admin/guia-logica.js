// Lógica pura de la guía paso a paso (sin DOM): la usa public/admin/guia.js en el navegador y la
// prueban los tests de src/lib/guias.test.ts. Los datos de las guías están en src/lib/guias.ts.
//
// Un "lugar" es dónde está la persona: { pagina, tab, panel }. pagina es la ruta, tab la pestaña
// abierta (o null) y panel el id del panel lateral abierto encima (o null).

/** ¿La persona está donde ocurre el paso? */
export function enLugar(paso, lugar) {
  if (!lugar || lugar.pagina !== paso.pagina) return false
  if (paso.tab && lugar.tab !== paso.tab) return false
  return (paso.panel || null) === (lugar.panel || null)
}

const clave = (p) => `${p.pagina}|${p.tab || ''}|${p.panel || ''}`

/** Por dónde empieza una guía: el primer paso del lugar donde ya está la persona. */
export function pasoInicial(guia, lugar) {
  const i = guia.pasos.findIndex((p) => enLugar(p, lugar))
  return i < 0 ? 0 : i
}

/**
 * El paso que corresponde mostrar. Si la persona ya llegó al lugar de un paso siguiente (tocó el
 * botón que se le pidió y se abrió el panel), la guía avanza sola. Puede saltarse los pasos que
 * quedaban en el mismo lugar de antes, pero nunca los de otro lugar. Si la persona sigue donde
 * estaba el paso anterior (tocó «Siguiente» sin abrir el panel), no avanza: espera a que llegue.
 */
export function resolverPaso(guia, i, lugar) {
  const actual = guia.pasos[i]
  if (!actual || enLugar(actual, lugar)) return i
  const anterior = i > 0 ? clave(guia.pasos[i - 1]) : null
  for (let k = i + 1; k < guia.pasos.length; k++) {
    if (enLugar(guia.pasos[k], lugar)) return clave(guia.pasos[k]) === anterior ? i : k
    if (clave(guia.pasos[k]) !== clave(actual)) break
  }
  return i
}

/**
 * Qué le falta a la persona para llegar al paso, en el orden en que «Llévame» lo resuelve:
 * 'pagina' (ir a otra página), 'cerrar' (hay un panel encima que no es el del paso), 'tab'
 * (cambiar de pestaña), 'abrir' (abrir el panel del paso) o null si ya está.
 */
export function queFalta(paso, lugar) {
  if (!lugar || lugar.pagina !== paso.pagina) return 'pagina'
  const panel = paso.panel || null
  if (lugar.panel && lugar.panel !== panel) return 'cerrar'
  if (paso.tab && lugar.tab !== paso.tab) return 'tab'
  if (panel && lugar.panel !== panel) return 'abrir'
  return null
}

/** Enlace para llegar a la página (y pestaña) del paso desde otra página. */
export function enlacePaso(paso) {
  return paso.tab ? `${paso.pagina}?tab=${encodeURIComponent(paso.tab)}` : paso.pagina
}

/** La guía que conviene hacer ahora: la primera sin hacer, en el orden del panel. */
export function sugerida(guias, hechas, activa) {
  if (activa) return null
  return guias.find((g) => !hechas.includes(g.id)) || null
}

/** Guías que pasan por el lugar desde donde se pidió ayuda (página y pestaña). */
export function guiasDeAqui(guias, lugar) {
  if (!lugar) return []
  return guias.filter((g) => g.pasos.some((p) => p.pagina === lugar.pagina && (!p.tab || !lugar.tab || p.tab === lugar.tab)))
}

/** El texto entre «» de la explicación: es el botón que hay que tocar. */
export function etiquetaBoton(texto) {
  const m = String(texto || '').match(/«([^»]{1,40})»/)
  return m ? m[1] : undefined
}

/** Estado guardado (localStorage) saneado: lo que no tenga forma válida se descarta. */
export function leerEstado(crudo) {
  const vacio = { activa: null, hechas: [], visto: false }
  if (!crudo) return vacio
  try {
    const v = JSON.parse(crudo)
    const a = v && v.activa
    return {
      activa: a && typeof a.id === 'string' && Number.isInteger(a.paso) ? { id: a.id, paso: Math.max(0, a.paso), dir: a.dir === -1 ? -1 : 1 } : null,
      hechas: Array.isArray(v && v.hechas) ? v.hechas.filter((d) => typeof d === 'string') : [],
      visto: !!(v && v.visto === true),
    }
  } catch {
    return vacio
  }
}

// ---------------------------------------------------------------- geometría del trazo

const GAP = 8
const INSET = 28
const r1 = (v) => Math.round(v * 10) / 10
const acotar = (v, min, max) => (max < min ? (min + max) / 2 : Math.max(min, Math.min(max, v)))

/**
 * Curva que sale del borde del globo que da hacia el elemento y llega a su borde más cercano.
 * null si se tocan o se montan: no habría nada que señalar.
 */
export function conector(hueco, globo) {
  const hDer = hueco.left + hueco.width
  const hAba = hueco.top + hueco.height
  const gDer = globo.left + globo.width
  const gAba = globo.top + globo.height
  const hcx = hueco.left + hueco.width / 2
  const hcy = hueco.top + hueco.height / 2
  let ax, ay, bx, by, d
  if (globo.top >= hAba + GAP || gAba <= hueco.top - GAP) {
    const debajo = globo.top >= hAba + GAP
    ax = acotar(hcx, globo.left + INSET, gDer - INSET)
    ay = debajo ? globo.top : gAba
    bx = hcx
    by = debajo ? hAba + 4 : hueco.top - 4
    const k = Math.max(16, Math.abs(ay - by) / 2) * (debajo ? 1 : -1)
    d = `M${r1(ax)} ${r1(ay)} C${r1(ax)} ${r1(ay - k)}, ${r1(bx)} ${r1(by + k)}, ${r1(bx)} ${r1(by)}`
  } else if (globo.left >= hDer + GAP || gDer <= hueco.left - GAP) {
    const der = globo.left >= hDer + GAP
    ax = der ? globo.left : gDer
    ay = acotar(hcy, globo.top + INSET, gAba - INSET)
    bx = der ? hDer + 4 : hueco.left - 4
    by = hcy
    const k = Math.max(16, Math.abs(ax - bx) / 2) * (der ? 1 : -1)
    d = `M${r1(ax)} ${r1(ay)} C${r1(ax - k)} ${r1(ay)}, ${r1(bx + k)} ${r1(by)}, ${r1(bx)} ${r1(by)}`
  } else {
    return null
  }
  if (Math.hypot(ax - bx, ay - by) < 10) return null
  return { d, ax: r1(ax), ay: r1(ay), bx: r1(bx), by: r1(by) }
}

/**
 * Dónde va el globo: debajo del elemento si cabe, si no encima, y si tampoco, abajo a la
 * derecha. En pantallas angostas es una hoja arriba o abajo según dónde quede el elemento.
 */
export function ubicarGlobo(hueco, alto, vw, vh, ancho = 360) {
  if (vw < 640) {
    const bajo = hueco && hueco.top + hueco.height / 2 > vh * 0.55
    return bajo ? { top: 12, left: 12, right: 12 } : { bottom: 12, left: 12, right: 12 }
  }
  const izq = hueco ? acotar(hueco.left, 16, vw - ancho - 16) : vw - ancho - 24
  if (hueco && hueco.top + hueco.height + 14 + alto < vh) return { top: hueco.top + hueco.height + 14, left: izq, width: ancho }
  if (hueco && hueco.top - 14 - alto > 0) return { bottom: vh - hueco.top + 14, left: izq, width: ancho }
  // No cabe ni arriba ni abajo (el elemento es alto): al lado que tenga espacio, sin taparlo.
  if (hueco) {
    const arriba = acotar(hueco.top, 16, vh - alto - 16)
    if (hueco.left - 14 - ancho >= 16) return { top: arriba, left: hueco.left - 14 - ancho, width: ancho }
    if (hueco.left + hueco.width + 14 + ancho <= vw - 16) return { top: arriba, left: hueco.left + hueco.width + 14, width: ancho }
  }
  return { bottom: 24, left: vw - ancho - 24, width: ancho }
}
