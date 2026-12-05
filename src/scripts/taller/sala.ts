/**
 * La sala en el celular, en dos momentos:
 *
 * 1. Registro (sin cuenta): el código de la sala (si no vino en el QR) y el
 *    correo. Si ya se registró antes, ve su nombre y su área, los confirma
 *    con "Sí, entrar" (o los corrige) y entra. Si es nuevo, aparecen
 *    nombres y apellidos (con la primera letra de cada palabra en mayúscula
 *    mientras se escribe) y área, que se piden solo esa vez. Al registrarse
 *    queda la asistencia y la página recarga ya dentro de la sala.
 * 2. Sala: consulta cada 2 segundos qué pregunta está abierta y pinta sus
 *    opciones; al tocar una, la guarda (se puede cambiar mientras siga
 *    abierta). Avisa que sigue en la sala cada 30 segundos, que es lo que
 *    alimenta el contador del proyector.
 *
 * 3. Debajo de lo anterior: el ejemplo de la escena en curso para el área de
 *    la persona (tarjeta destacada, que destella al cambiar de tema) y, desde
 *    el slide 5, una caja para enviarle preguntas a quien dicta (las ve en la
 *    vista de presentador). En la escena "Lo que viene", una tarjeta con las
 *    herramientas recomendadas para su área (disponibles, por verificar y por
 *    crear). "Abrir en mi PC" va plegado en una barra fija
 *    abajo, con un botón para desplegarlo y volverlo a plegar.
 *
 * 4. Al llegar la presentación a su última escena, el celular pasa solo al
 *    formulario de cierre de su área (/academia/sala/opinion), si todavía no
 *    lo ha enviado.
 *
 * Mientras la página esté abierta, la pantalla del celular no se apaga.
 */
import { capitalizarNombre, correoValido, soloLetrasNombre } from '../../lib/talleres/reglas'
import { ESTADO_HERRAMIENTA, TIPO_HERRAMIENTA, type Herramienta } from '../../lib/talleres/herramientas'
import { pintarRevision } from '../academia/revision'
import { API_SALA, avisoLocal, consultar as consultarTaller, cuentaAviso, enviar as enviarTaller, huboActividad, mantenerDespierto, sondear, type Aviso, type AvisoRed } from './comun'

const consultar = <T>(p: Record<string, string | number>) => consultarTaller<T>(p, API_SALA)
const enviar = (c: Record<string, unknown>) => enviarTaller(c, 15_000, API_SALA)
// El revisor hace dos llamadas a la IA: necesita más margen.
const enviarLargo = (c: Record<string, unknown>) => enviarTaller(c, 60_000, API_SALA)

interface Estado {
  enCurso: boolean
  registrado?: boolean
  taller?: number
  titulo?: string
  escena?: string
  interaccion?: { id: string; tipo: string; titulo: string; preguntas: { id: string; enunciado: string; opciones: { id: string; texto: string }[] }[] } | null
  mias?: Record<string, string>
  kicker?: string
  /** Número del slide en curso, desde 1. */
  numero?: number
  idea?: string
  ejemplo?: { area: string; titulo: string; texto: string } | null
  /** Escena "Lo que viene": herramientas recomendadas del área. */
  herramientas?: { area: string; items: Herramienta[]; aclaracion: string } | null
  practica?: { consigna: string; maximo: number } | null
  guia?: Guia | null
  codigoPC?: string | null
  /** Última escena: 'pendiente' lleva al formulario de cierre del área. */
  opinion?: 'pendiente' | 'enviada' | null
  /** Aviso "Empezamos en 00:00" que puso quien dicta. */
  aviso?: AvisoRed | null
  /** Práctica con casos reales (capacitación 2): retos de su área, los hechos y su caso. */
  retos?: RetosSala | null
  /** Su lugar en la fila de acompañamiento. */
  turno?: { aviso: { titulo: string; texto: string; tono: string } | null } | null
}

interface RetosSala {
  items: { id: string; concepto: string; titulo: string; meta: string; pasos: string[]; peticion: string; planB: string; descarga: { url: string; nombre: string; para: string } | null }[]
  hechos: string[]
  caso: string
  skill: { id: string; nombre: string; para: string; url: string } | null
  /** Ejemplo del campo "¿Qué caso trajo?" (solo RPTV lo cambia). */
  ejemploCaso?: string
}

/** Paso de una práctica guiada (escena conectar), con su maqueta animada. */
interface Guia {
  paso: number
  total: number
  concepto: string
  titulo: string
  hacer: string
  queEs: string
  maqueta: string
}

/** Desde este slide (Idea 1 · Aprender de ejemplos) aparece la caja de preguntas. */
const DUDAS_DESDE = 5

const raiz = document.querySelector<HTMLElement>('[data-sala]')
if (raiz) montar(raiz)
const registro = document.querySelector<HTMLFormElement>('[data-sl-registro]')
if (registro) montarRegistro(registro)
// Celular o PC: la pantalla no se apaga mientras la sala esté abierta.
mantenerDespierto()

function montarRegistro(form: HTMLFormElement) {
  const estado = form.querySelector<HTMLElement>('[data-sl-estado]')!
  const boton = form.querySelector<HTMLButtonElement>('button[type="submit"]')!
  const decir = (t: string, clase = '') => {
    estado.textContent = t
    estado.className = `sl-estado ${clase}`
  }

  // Solo letras (se descartan números y signos) y mayúscula inicial en cada
  // palabra mientras se escribe. El cursor retrocede lo que se haya quitado
  // antes de él.
  for (const input of form.querySelectorAll<HTMLInputElement>('[data-capitalizar]')) {
    input.addEventListener('input', () => {
      const nuevo = capitalizarNombre(soloLetrasNombre(input.value))
      if (nuevo === input.value) return
      const [a, b] = [input.selectionStart, input.selectionEnd]
      const quitados = (n: number) => n - soloLetrasNombre(input.value.slice(0, n)).length
      const [qa, qb] = [a != null ? quitados(a) : 0, b != null ? quitados(b) : 0]
      input.value = nuevo
      if (a != null && b != null) input.setSelectionRange(a - qa, b - qb)
    })
  }
  const limpiarError = (ev: Event) => {
    ;(ev.target as HTMLElement).removeAttribute('aria-invalid')
    if (estado.classList.contains('error')) decir('')
  }
  form.addEventListener('input', limpiarError)
  form.addEventListener('change', limpiarError)

  // Paso 2 (correo nuevo): se muestran y habilitan nombre, apellido y área.
  const nuevo = form.querySelector<HTMLElement>('[data-sl-nuevo]')!
  const extras = [...nuevo.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input, select')]
  const correo = form.querySelector<HTMLInputElement>('input[name="correo"]')!
  // El código va oculto si vino en el QR; si no, es el primer campo.
  const codigo = form.querySelector<HTMLInputElement>('input[name="codigo"]')!
  const codigoVisible = codigo.type !== 'hidden'
  if (codigoVisible) {
    codigo.addEventListener('input', () => {
      codigo.value = codigo.value.replace(/\D/g, '').slice(0, 4)
    })
  }
  const nota = nuevo.querySelector<HTMLElement>('[data-sl-nuevo-nota]')!
  const notaNuevo = nota.textContent ?? ''
  const pedirDatos = (si: boolean, corrigiendo = false) => {
    nuevo.hidden = !si
    for (const c of extras) c.disabled = !si
    nota.textContent = corrigiendo ? 'Corrija lo que haga falta y toque Entrar.' : notaNuevo
  }
  // Correo conocido: su nombre y su área para confirmar antes de entrar.
  const confirma = form.querySelector<HTMLElement>('[data-sl-confirma]')!
  const textoBoton = boton.textContent ?? 'Entrar'
  let existe: { nombre: string; apellido: string; area: string; areaNombre: string } | null = null
  const mostrarConfirma = (e: typeof existe) => {
    existe = e
    confirma.hidden = !e
    boton.textContent = e ? 'Sí, entrar' : textoBoton
    if (e) {
      confirma.querySelector('[data-sl-confirma-nombre]')!.textContent = `${e.nombre} ${e.apellido}`
      confirma.querySelector('[data-sl-confirma-area]')!.textContent = `Área: ${e.areaNombre}`
    }
  }
  // "No, corregir mis datos": se abren nombre, apellido y área con lo que había.
  confirma.querySelector('[data-sl-corregir]')!.addEventListener('click', () => {
    const e = existe
    if (!e) return
    mostrarConfirma(null)
    pedirDatos(true, true)
    for (const c of extras) c.value = c.name === 'nombre' ? e.nombre : c.name === 'apellido' ? e.apellido : c.name === 'area' ? e.area : c.value
    decir('')
    extras[0].focus()
  })
  // Si cambia el correo, se vuelve a preguntar si ya existe.
  let correoRevisado = ''
  correo.addEventListener('input', () => {
    if (correoValido(correo.value) === correoRevisado) return
    if (!nuevo.hidden) pedirDatos(false)
    if (existe) mostrarConfirma(null)
  })
  const marcar = (c: HTMLElement, msg: string) => {
    c.setAttribute('aria-invalid', 'true')
    c.focus()
    decir(msg, 'error')
  }

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault()
    if (codigoVisible && !/^\d{4}$/.test(codigo.value)) return marcar(codigo, 'Escriba los cuatro números del código que está en la pantalla.')
    if (!correo.checkValidity() || !correo.value.trim()) return marcar(correo, 'Escriba un correo válido.')
    const campos = [codigo, correo, ...(nuevo.hidden ? [] : extras)]
    const vacio = campos.find((c) => !c.value.trim())
    if (vacio) {
      const nombre = vacio.closest('label')?.querySelector('span')?.textContent?.toLowerCase() ?? 'ese dato'
      return marcar(vacio, vacio.tagName === 'SELECT' ? 'Elija su área.' : `Escriba su ${nombre === 'nombres' ? 'nombre' : nombre === 'apellidos' ? 'apellido' : nombre}.`)
    }
    boton.disabled = true
    decir('Entrando…')
    try {
      const r = (await enviar({ accion: 'registrar', ...Object.fromEntries(campos.map((c) => [c.name, c.value])), ...(existe ? { confirmar: true } : {}) })) as {
        ok?: boolean
        nuevo?: boolean
        existe?: { nombre: string; apellido: string; area: string; areaNombre: string }
      }
      if (r.existe) {
        correoRevisado = correoValido(correo.value)
        mostrarConfirma(r.existe)
        boton.disabled = false
        decir('')
        boton.focus()
        return
      }
      if (r.nuevo) {
        correoRevisado = correoValido(correo.value)
        pedirDatos(true)
        boton.disabled = false
        decir('')
        extras[0].focus()
        return
      }
      // El pase quedó en la cookie: al recargar ya está dentro de la sala.
      location.replace('/academia/sala')
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo entrar. Intente de nuevo.'
      // Si el problema es el código, se señala ese campo.
      if (codigoVisible && /código/i.test(msg)) marcar(codigo, msg)
      else decir(msg, 'error')
      boton.disabled = false
    }
  })
}

/** Caja para enviarle una pregunta a quien dicta. */
function montarDuda(form: HTMLFormElement) {
  const txt = form.querySelector('textarea')!
  const boton = form.querySelector('button')!
  const estado = form.querySelector<HTMLElement>('[data-sl-duda-estado]')!
  const decir = (t: string, clase = '') => {
    estado.textContent = t
    estado.className = `sl-estado ${clase}`
  }
  txt.addEventListener('input', () => decir(''))
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault()
    if (!txt.value.trim()) {
      decir('Escriba su pregunta.', 'error')
      txt.focus()
      return
    }
    boton.disabled = true
    try {
      await enviar({ accion: 'preguntar', texto: txt.value })
      txt.value = ''
      decir('Enviada. Quien dicta la ve en su pantalla.', 'ok')
    } catch (err) {
      decir(err instanceof Error ? err.message : 'No se pudo enviar. Intente de nuevo.', 'error')
    } finally {
      boton.disabled = false
    }
  })
}

function montar(raiz: HTMLElement) {
  const $ = (s: string) => raiz.querySelector<HTMLElement>(s)!
    const titulo = $('[data-sl-titulo]')
  const kicker = $('[data-sl-escena]')
  const sub = $('[data-sl-sub]')
  const lista = $('[data-sl-preguntas]')
  const estado = $('[data-sl-estado]')
  // null: todavía no se ha pintado nada (una escena sin pregunta también es '').
  let abierta: string | null = null
  let ejemploVisto = ''
  const ejemplo = $('[data-sl-ejemplo]')
  const duda = raiz.querySelector<HTMLFormElement>('[data-sl-duda]')!
  montarDuda(duda)
  const zonaPC = $('[data-sl-pc-zona]')
  const pc = montarPC(raiz)
  const turno = montarTurno(raiz)
  const avisoInicio = montarEspera(raiz)

  const pintarEjemplo = (e: Estado['ejemplo']) => {
    const clave = e ? e.titulo + e.texto : ''
    if (clave === ejemploVisto) return
    ejemploVisto = clave
    ejemplo.hidden = !e
    if (!e) return
    $('[data-sl-ej-area]').textContent = e.area
    $('[data-sl-ej-titulo]').textContent = e.titulo
    $('[data-sl-ej-texto]').textContent = e.texto
    // Destello corto para que se note que llegó el ejemplo del tema nuevo.
    ejemplo.classList.remove('nuevo')
    void ejemplo.offsetWidth
    ejemplo.classList.add('nuevo')
  }
  const herr = $('[data-sl-herr]')
  let herrVisto = ''
  const pintarHerramientas = (h: Estado['herramientas']) => {
    const clave = h ? h.area + h.items.length : ''
    if (clave === herrVisto) return
    herrVisto = clave
    herr.hidden = !h
    if (!h) return
    $('[data-sl-herr-area]').textContent = h.area
    $('[data-sl-herr-nota]').textContent = h.aclaracion
    $('[data-sl-herr-lista]').replaceChildren(
      ...h.items.map((x) => {
        const li = document.createElement('li')
        li.style.setProperty('--ec', ESTADO_HERRAMIENTA[x.estado].color)
        const cab = document.createElement('p')
        cab.className = 'sl-herr-cab'
        const nombre = document.createElement('b')
        nombre.textContent = x.nombre
        const estado = document.createElement('span')
        estado.className = 'sl-herr-estado'
        estado.textContent = ESTADO_HERRAMIENTA[x.estado].etiqueta
        cab.append(nombre, estado)
        const tipo = document.createElement('small')
        tipo.textContent = TIPO_HERRAMIENTA[x.tipo]
        const para = document.createElement('p')
        para.textContent = x.para
        li.append(cab, tipo, para)
        return li
      }),
    )
    herr.classList.remove('nuevo')
    void herr.offsetWidth
    herr.classList.add('nuevo')
  }
  let taller = 0
  let ultimaEntrada = 0
  let enviando = false

  const decir = (t: string, clase = '') => {
    estado.textContent = t
    estado.className = `sl-estado ${clase}`
  }

  const entrar = async () => {
    if (!taller || Date.now() - ultimaEntrada < 30_000) return
    ultimaEntrada = Date.now()
    try {
      await enviar({ accion: 'entrar' })
    } catch {
      ultimaEntrada = 0
    }
  }

  const pintarPreguntas = (e: Estado) => {
    const i = e.interaccion!
    titulo.textContent = i.titulo
    sub.textContent = i.preguntas.length > 1 ? 'Responda todas. Puede cambiar su respuesta mientras la pregunta siga abierta.' : 'Puede cambiar su respuesta mientras la pregunta siga abierta.'
    lista.replaceChildren(
      ...i.preguntas.map((p, k) => {
        const caja = document.createElement('div')
        caja.className = 'sl-pregunta'
        caja.dataset.pregunta = p.id
        const n = document.createElement('span')
        n.className = 'n'
        n.textContent = i.preguntas.length > 1 ? `Pregunta ${k + 1} de ${i.preguntas.length}` : 'Pregunta'
        const h = document.createElement('h2')
        h.textContent = p.enunciado
        caja.append(n, h)
        for (const o of p.opciones) {
          const b = document.createElement('button')
          b.type = 'button'
          b.className = 'sl-op'
          b.dataset.op = o.id
          b.textContent = o.texto
          b.setAttribute('aria-pressed', String(e.mias?.[p.id] === o.id))
          b.addEventListener('click', () => votar(i.id, p.id, o.id, caja))
          caja.append(b)
        }
        return caja
      }),
    )
    contarHechas()
  }

  const contarHechas = () => {
    const total = lista.querySelectorAll('.sl-pregunta').length
    const hechas = lista.querySelectorAll('.sl-pregunta:has([aria-pressed="true"])').length
    if (total > 1) decir(hechas === total ? 'Listo: respondió todas. Mire la pantalla.' : `Lleva ${hechas} de ${total}.`, hechas === total ? 'ok' : '')
  }

  const votar = async (interaccion: string, pregunta: string, valor: string, caja: HTMLElement) => {
    if (enviando) return
    enviando = true
    const botones = [...caja.querySelectorAll<HTMLButtonElement>('.sl-op')]
    botones.forEach((b) => (b.disabled = true))
    try {
      await enviar({ accion: 'votar', taller, interaccion, pregunta, valor })
      botones.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.op === valor)))
      if (botones.length && lista.children.length === 1) decir('Respuesta enviada. Mire la pantalla.', 'ok')
      else contarHechas()
    } catch (err) {
      decir(err instanceof Error ? err.message : 'No se pudo enviar. Intente de nuevo.', 'error')
    } finally {
      botones.forEach((b) => (b.disabled = false))
      enviando = false
    }
  }

  // Práctica guiada: la sala se vuelve el revisor de instrucciones.
  const pintarPractica = (p: { consigna: string; maximo: number }) => {
    titulo.textContent = 'Revise su instrucción'
    sub.textContent = p.consigna
    const form = document.createElement('form')
    form.className = 'sl-form sl-practica'
    form.innerHTML = `
      <label><span>Su instrucción</span>
        <textarea name="instruccion" rows="7" placeholder="Contexto: soy… Tarea: … Formato: …"></textarea>
      </label>
      <p class="sl-nota">No escriba datos personales: los correos y números de documento o teléfono se ocultan antes de enviarla.</p>
      <button type="submit" class="ac-btn">Revisar mi instrucción</button>`
    const txt = form.querySelector('textarea')!
    txt.maxLength = p.maximo
    const boton = form.querySelector('button')!
    const res = document.createElement('div')
    res.className = 'ac-revision'
    res.hidden = true
    form.addEventListener('submit', async (ev) => {
      ev.preventDefault()
      boton.disabled = true
      boton.textContent = 'Revisando…'
      decir('')
      try {
        const r = await enviarLargo({ accion: 'practicar', instruccion: txt.value })
        res.hidden = false
        res.innerHTML = pintarRevision(r)
        res.scrollIntoView({ behavior: 'smooth', block: 'start' })
      } catch (err) {
        decir(err instanceof Error ? err.message : 'No se pudo revisar. Intente de nuevo.', 'error')
      } finally {
        boton.disabled = false
        boton.textContent = 'Revisar mi instrucción'
      }
    })
    res.addEventListener('click', async (ev) => {
      const el = ev.target as HTMLElement
      const mejorada = res.querySelector('.ac-mejorada pre')?.textContent ?? ''
      if (el.closest('[data-usar-mejorada]')) {
        txt.value = mejorada
        txt.focus()
        txt.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } else if (el.closest('[data-copiar]')) {
        const b = el.closest<HTMLButtonElement>('[data-copiar]')!
        try {
          await navigator.clipboard.writeText(mejorada)
          b.textContent = 'Copiada'
        } catch {
          b.textContent = 'Selecciónela y copie'
        }
        setTimeout(() => (b.textContent = 'Copiar'), 1800)
      }
    })
    lista.replaceChildren(form, res)
  }

  // Práctica guiada: el paso que va mostrando quien dicta, con su animación,
  // lo que hay que hacer en el PC y el concepto que aparece.
  const pintarGuia = (g: Guia) => {
    titulo.textContent = g.titulo
    kicker.textContent = g.paso === 0 ? 'Práctica final · antes de empezar' : `Paso ${g.paso} de ${g.total} · ${g.concepto}`
    sub.textContent = ''
    const caja = document.createElement('div')
    caja.className = 'sl-guia'
    const barra = document.createElement('div')
    barra.className = 'sl-guia-barra'
    for (let k = 1; k <= g.total; k++) {
      const i = document.createElement('i')
      if (k < g.paso) i.className = 'hecho'
      else if (k === g.paso) i.className = 'actual'
      barra.append(i)
    }
    caja.append(barra)
    const plantilla = raiz.querySelector<HTMLTemplateElement>(`template[data-mq-plantilla="${CSS.escape(g.maqueta)}"]`)
    if (plantilla) {
      caja.append(plantilla.content.cloneNode(true))
      const nota = document.createElement('p')
      nota.className = 'sl-nota-mq'
      nota.textContent = 'Ilustración: en su pantalla puede verse un poco distinto.'
      caja.append(nota)
    }
    const hacer = document.createElement('p')
    hacer.className = 'sl-guia-hacer'
    hacer.textContent = g.hacer
    const quees = document.createElement('p')
    quees.className = 'sl-guia-quees'
    const b = document.createElement('b')
    b.textContent = `Qué es · ${g.concepto}`
    quees.append(b, g.queEs)
    caja.append(hacer, quees)
    lista.replaceChildren(caja)
  }

  // Práctica con casos reales: su caso, la skill de su área y los retos.
  const pintarRetos = (r: RetosSala) => {
    titulo.textContent = 'Sus retos de hoy'
    sub.textContent = 'Trabaje con el caso que trajo, a su ritmo. Marque cada reto al terminarlo.'
    const hechos = new Set(r.hechos)
    const caja = document.createElement('div')
    caja.className = 'sl-retos'

    const caso = document.createElement('form')
    caso.className = 'sl-form sl-caso'
    caso.innerHTML = `<label><span>¿Qué caso trajo? (una línea)</span><input name="caso" maxlength="200" autocomplete="off" placeholder="${r.ejemploCaso || 'Ej.: auto de la CAR para la planta de Funza'}" /></label><button type="submit" class="ac-btn ac-btn-sec">Guardar</button><p class="sl-estado" role="status"></p>`
    const inCaso = caso.querySelector('input')!
    inCaso.value = r.caso
    const estCaso = caso.querySelector<HTMLElement>('.sl-estado')!
    caso.addEventListener('submit', async (ev) => {
      ev.preventDefault()
      try {
        await enviar({ accion: 'caso', texto: inCaso.value })
        estCaso.textContent = 'Guardado: quien dicta lo verá en su turno.'
        estCaso.className = 'sl-estado ok'
      } catch (err) {
        estCaso.textContent = err instanceof Error ? err.message : 'No se pudo guardar.'
        estCaso.className = 'sl-estado error'
      }
    })
    caja.append(caso)

    const progreso = document.createElement('p')
    progreso.className = 'sl-retos-prog'
    const contar = () => (progreso.textContent = `${hechos.size} de ${r.items.length} retos hechos`)
    contar()
    caja.append(progreso)

    r.items.forEach((x, k) => {
      const det = document.createElement('details')
      det.className = 'sl-reto'
      det.open = !hechos.has(x.id) && [...r.items].findIndex((y) => !hechos.has(y.id)) === k
      det.classList.toggle('hecho', hechos.has(x.id))
      const sum = document.createElement('summary')
      const n = document.createElement('span')
      n.className = 'sl-reto-n'
      n.textContent = String(k + 1).padStart(2, '0')
      const tt = document.createElement('span')
      tt.className = 'sl-reto-tit'
      const small = document.createElement('small')
      small.textContent = x.concepto
      const b = document.createElement('b')
      b.textContent = x.titulo
      tt.append(small, b)
      sum.append(n, tt)
      const meta = document.createElement('p')
      meta.className = 'sl-reto-meta'
      meta.textContent = x.meta
      const ol = document.createElement('ol')
      for (const p of x.pasos) {
        const li = document.createElement('li')
        li.textContent = p
        ol.append(li)
      }
      det.append(sum, meta, ol)
      if (x.id === 'usar-skill' && r.skill) {
        const sk = document.createElement('div')
        sk.className = 'sl-reto-skill'
        const a = document.createElement('a')
        a.className = 'ac-btn'
        a.href = r.skill.url
        a.setAttribute('download', '')
        a.textContent = `Descargar la skill: ${r.skill.nombre}`
        const pp = document.createElement('p')
        pp.className = 'sl-nota'
        pp.textContent = `${r.skill.para} En su PC: ${location.host}${r.skill.url}`
        sk.append(a, pp)
        det.append(sk)
      }
      if (x.descarga) {
        const sk = document.createElement('div')
        sk.className = 'sl-reto-skill'
        const a = document.createElement('a')
        a.className = 'ac-btn'
        a.href = x.descarga.url
        a.setAttribute('download', '')
        a.textContent = `Descargar: ${x.descarga.nombre}`
        const pp = document.createElement('p')
        pp.className = 'sl-nota'
        pp.textContent = `${x.descarga.para} En su PC: ${location.host}${x.descarga.url}`
        sk.append(a, pp)
        det.append(sk)
      }
      if (x.peticion) {
        const pet = document.createElement('div')
        pet.className = 'sl-reto-pet'
        const et = document.createElement('small')
        et.textContent = 'Ejemplo para su área (adáptelo a su caso)'
        const pre = document.createElement('pre')
        pre.textContent = x.peticion
        const cp = document.createElement('button')
        cp.type = 'button'
        cp.className = 'ac-btn ac-btn-sec'
        cp.textContent = 'Copiar'
        cp.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(x.peticion)
            cp.textContent = 'Copiada'
          } catch {
            cp.textContent = 'Selecciónela y copie'
          }
          setTimeout(() => (cp.textContent = 'Copiar'), 1800)
        })
        pet.append(et, pre, cp)
        det.append(pet)
      }
      if (x.planB) {
        const pb = document.createElement('p')
        pb.className = 'sl-reto-planb'
        const bb = document.createElement('b')
        bb.textContent = 'Si no le funciona: '
        pb.append(bb, x.planB)
        det.append(pb)
      }
      const marca = document.createElement('button')
      marca.type = 'button'
      marca.className = 'ac-btn sl-reto-marca'
      const pintarMarca = () => {
        const si = hechos.has(x.id)
        marca.textContent = si ? 'Hecho · tocar para desmarcar' : 'Marcar como hecho'
        marca.setAttribute('aria-pressed', String(si))
        det.classList.toggle('hecho', si)
      }
      pintarMarca()
      marca.addEventListener('click', async () => {
        const si = !hechos.has(x.id)
        marca.disabled = true
        try {
          const res = (await enviar({ accion: 'reto', reto: x.id, hecho: si })) as { hechos: string[] }
          hechos.clear()
          res.hechos.forEach((h) => hechos.add(h))
          pintarMarca()
          contar()
          if (si) {
            det.open = false
            const sig = det.nextElementSibling as HTMLDetailsElement | null
            if (sig?.matches('details') && !sig.classList.contains('hecho')) {
              sig.open = true
              sig.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }
          }
        } catch (err) {
          decir(err instanceof Error ? err.message : 'No se pudo guardar. Intente de nuevo.', 'error')
        } finally {
          marca.disabled = false
        }
      })
      det.append(marca)
      caja.append(det)
    })
    lista.replaceChildren(caja)
  }

  const espera = (texto: string) => {
    const p = document.createElement('p')
    p.className = 'sl-espera'
    p.textContent = texto
    lista.replaceChildren(p)
  }

  // Si quien dicta cambia de escena, la sala vuelve al ritmo normal de consulta.
  let escenaVista: string | undefined
  const refrescar = async () => {
    let e: Estado
    try {
      e = await consultar<Estado>({ que: 'sala' })
    } catch (err) {
      decir(err instanceof Error ? err.message : 'Sin conexión. Reintentando…', 'error')
      return
    }
    if (escenaVista !== undefined && (e.escena ?? '') !== escenaVista) huboActividad()
    escenaVista = e.escena ?? ''
    avisoInicio?.poner(e.enCurso ? e.aviso : null)
    if (!e.enCurso) {
      taller = 0
      abierta = null
      titulo.textContent = 'No hay una capacitación en curso'
      kicker.textContent = ''
      sub.textContent = 'Cuando empiece la sesión, esta página se actualiza sola.'
      lista.replaceChildren()
      pintarEjemplo(null)
      pintarHerramientas(null)
      turno?.poner(null)
      duda.hidden = true
      zonaPC.hidden = true
      decir('')
      return
    }
    // El pase es de una capacitación y un día: si ya no sirve, se vuelve al registro.
    if (!e.registrado) {
      location.reload()
      return
    }
    // Final de la presentación: al formulario de cierre de su área.
    if (e.opinion === 'pendiente') {
      location.assign('/academia/sala/opinion')
      return
    }
    taller = e.taller!
    entrar()
    pc?.vigente(e.codigoPC ?? null)
    zonaPC.hidden = false
    duda.hidden = (e.numero ?? 0) < DUDAS_DESDE
    pintarEjemplo(e.ejemplo ?? null)
    pintarHerramientas(e.herramientas ?? null)
    turno?.poner(e.turno?.aviso ?? null)
    const id = e.interaccion?.id ?? (e.practica ? 'practica' : e.guia ? `guia:${e.escena}:${e.guia.paso}` : e.retos ? 'retos' : `escena:${e.escena}`)
    if (id === abierta) return
    abierta = id
    kicker.textContent = e.kicker ?? ''
    decir('')
    if (e.interaccion) pintarPreguntas(e)
    else if (e.guia) pintarGuia(e.guia)
    else if (e.practica) pintarPractica(e.practica)
    else if (e.retos) pintarRetos(e.retos)
    else {
      // Sin nada que votar: la idea de la escena y, debajo, el ejemplo del área.
      titulo.textContent = e.escena || 'Mire la pantalla'
      sub.textContent = e.idea ?? ''
      if (e.idea) lista.replaceChildren()
      else espera('Mire la pantalla. Cuando haya una pregunta, aparece aquí.')
    }
    sub.classList.toggle('idea', !e.interaccion && !e.practica && !e.guia && !e.retos && !!e.idea)
  }

  refrescar()
  sondear(refrescar, 2000)
}

/**
 * Aviso "Empezamos en 00:00" arriba de la sala, con la misma cuenta que el
 * proyector (llega en cada consulta del estado; ver comun.ts).
 */
function montarEspera(raiz: HTMLElement): { poner(r: AvisoRed | null | undefined): void } | null {
  const caja = raiz.querySelector<HTMLElement>('[data-sl-espera]')
  if (!caja) return null
  const reloj = caja.querySelector<HTMLElement>('[data-sl-espera-reloj]')!
  const kicker = caja.querySelector<HTMLElement>('[data-sl-espera-kicker]')!
  const barra = caja.querySelector<HTMLElement>('[data-sl-espera-barra]')!
  let aviso: Aviso | null = null
  let tic: ReturnType<typeof setInterval> | null = null
  const pintar = () => {
    if (!aviso) return
    const c = cuentaAviso(aviso)
    reloj.textContent = c.texto
    kicker.textContent = c.resta ? 'Empezamos en' : 'Empezamos ya'
    caja.classList.toggle('cero', !c.resta)
    barra.style.setProperty('--p', String(c.queda))
  }
  return {
    poner(r) {
      const a = avisoLocal(r, aviso)
      if (a === aviso) return
      aviso = a
      if (tic) clearInterval(tic)
      tic = null
      caja.hidden = !a
      if (!a) return
      pintar()
      tic = setInterval(pintar, 250)
    },
  }
}

/**
 * "Abrir en mi PC": va plegado en una barra fija abajo; al desplegarla pide
 * el código de dos números y lo muestra grande, con la dirección corta que se
 * escribe en el PC (/pc) y cuánto le queda.
 */
function montarPC(raiz: HTMLElement): { vigente(actual: string | null): void } | null {
  const abrir = raiz.querySelector<HTMLButtonElement>('[data-sl-pc-abrir]')
  const caja = raiz.querySelector<HTMLElement>('[data-sl-pc]')
  const toggle = raiz.querySelector<HTMLButtonElement>('[data-sl-pc-toggle]')
  const cuerpo = raiz.querySelector<HTMLElement>('[data-sl-pc-cuerpo]')
  if (!abrir || !caja || !toggle || !cuerpo) return null
  const toggleSub = toggle.querySelector<HTMLElement>('[data-sl-pc-toggle-sub]')!
  const desplegar = (si: boolean) => {
    cuerpo.hidden = !si
    toggle.setAttribute('aria-expanded', String(si))
    toggleSub.textContent = si ? 'Toque para ocultar' : 'Toque para ver la dirección y el código'
  }
  toggle.addEventListener('click', () => desplegar(cuerpo.hidden))
  const codigo = caja.querySelector<HTMLElement>('[data-sl-pc-codigo]')!
  const vence = caja.querySelector<HTMLElement>('[data-sl-pc-vence]')!
  let reloj: ReturnType<typeof setInterval> | null = null

  const parar = () => {
    if (reloj) clearInterval(reloj)
    reloj = null
  }
  const cerrar = () => {
    parar()
    caja.hidden = true
    abrir.hidden = false
    desplegar(false)
  }
  const pedir = async () => {
    abrir.disabled = true
    try {
      const r = (await enviar({ accion: 'codigo_pc' })) as { codigo: string; vence: string }
      codigo.textContent = r.codigo
      codigo.style.opacity = ''
      abrir.hidden = true
      caja.hidden = false
      parar()
      const fin = Date.parse(r.vence)
      const contar = () => {
        const s = Math.max(0, Math.round((fin - Date.now()) / 1000))
        if (s > 0) {
          vence.textContent = `Sirve una vez, por ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} minutos.`
          return
        }
        parar()
        codigo.style.opacity = '.3'
        vence.textContent = 'Este código venció.'
        abrir.textContent = 'Pedir otro código'
        abrir.hidden = false
      }
      contar()
      reloj = setInterval(contar, 1000)
    } catch (err) {
      vence.textContent = ''
      abrir.textContent = err instanceof Error ? err.message : 'No se pudo. Toque para intentar de nuevo.'
    } finally {
      abrir.disabled = false
    }
  }
  abrir.addEventListener('click', () => void pedir())
  caja.querySelector<HTMLButtonElement>('[data-sl-pc-cerrar]')!.addEventListener('click', cerrar)
  return {
    /** La sala avisa cada 2 s qué código sigue vigente: si el mostrado ya no, es que el PC lo usó. */
    vigente(actual: string | null) {
      if (caja.hidden || !reloj || actual === codigo.textContent) return
      parar()
      codigo.style.opacity = '.3'
      vence.textContent = 'Listo: su PC ya quedó abierto con este código.'
      abrir.textContent = 'Abrir en otro PC'
      abrir.hidden = false
    },
  }
}

/**
 * Aviso del turno de acompañamiento arriba de la sala (capacitación 2). Cuando
 * cambia a "Le sigue a usted" o "Es su turno", destella y vibra el celular.
 */
function montarTurno(raiz: HTMLElement): { poner(a: { titulo: string; texto: string; tono: string } | null): void } | null {
  const caja = raiz.querySelector<HTMLElement>('[data-sl-turno]')
  if (!caja) return null
  const tit = caja.querySelector<HTMLElement>('[data-sl-turno-tit]')!
  const txt = caja.querySelector<HTMLElement>('[data-sl-turno-txt]')!
  let tono = ''
  return {
    poner(a) {
      caja.hidden = !a
      if (!a) {
        tono = ''
        return
      }
      tit.textContent = a.titulo
      txt.textContent = a.texto
      caja.dataset.tono = a.tono
      if (a.tono !== tono && (a.tono === 'sigue' || a.tono === 'ahora')) {
        caja.classList.remove('nuevo')
        void caja.offsetWidth
        caja.classList.add('nuevo')
        try {
          if ((navigator as any).userActivation?.hasBeenActive) navigator.vibrate?.([180, 80, 180])
        } catch {}
      }
      tono = a.tono
    },
  }
}
