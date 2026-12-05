import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TALLERES, tallerDe } from './index.ts'
import { TALLER_1 } from './taller1.ts'
import {
  limpiarCodigoSala,
  aplicarTemperatura,
  capitalizarNombre,
  soloLetrasNombre,
  claveNombre,
  registroSala,
  compararEvaluacion,
  contarVotos,
  inicioDeEscenas,
  interaccionDe,
  interaccionPublica,
  muestrear,
  preguntasDeRepaso,
  puntaje,
  reloj,
  tokenizarAprox,
  validarPregunta,
  MAX_PREGUNTA,
  votoValido,
} from './reglas.ts'
import { AREA_IDS, AREA_SALA_IDS } from '../academia/reglas.ts'
import { aHtml } from './formato.ts'
import { camposOpinion, validarOpinion, MAX_RESPUESTA_OPINION, TOTAL_CAPACITACIONES } from './opinion.ts'
import type { Taller } from './tipos.ts'

test('validarPregunta limpia espacios y rechaza vacías o muy largas', () => {
  assert.equal(validarPregunta('  ¿Y si el auto   está escaneado? '), '¿Y si el auto está escaneado?')
  assert.equal(validarPregunta('  '), null)
  assert.equal(validarPregunta(42), null)
  assert.equal(validarPregunta('a'.repeat(MAX_PREGUNTA + 1)), null)
})

for (const t of Object.values(TALLERES)) {
  test(`taller ${t.n}: el celular tiene idea en cada escena sin votación y ejemplo para todas las áreas`, () => {
    if (!t.celular) return
    for (const e of t.escenas) {
      if (e.interaccion || e.tipo === 'practica') continue
      assert.ok(t.celular[e.id]?.idea, `falta la idea de ${e.id}`)
    }
    for (const [escena, guia] of Object.entries(t.celular)) {
      assert.ok(t.escenas.some((e) => e.id === escena), `escena ${escena}`)
      assert.ok(!/[\u2013\u2014]/.test(guia.idea), `${escena}: guion largo`)
      if (!guia.areas) continue
      const porArea = guia.areas
      for (const a of AREA_IDS) {
        const ej = porArea[a]
        assert.ok(ej?.titulo && ej.texto, `${escena}: falta ${a}`)
        assert.ok(!/[\u2013\u2014]/.test(ej.titulo + ej.texto), `${escena}/${a}: guion largo`)
      }
      // Además de las de la academia, se admiten las áreas que solo existen en la sala (RPTV).
      assert.deepEqual(Object.keys(porArea).filter((a) => !AREA_SALA_IDS.includes(a)), [], `${escena}: áreas de más`)
    }
  })

  test(`taller ${t.n}: los minutos de bloques y escenas cuadran`, () => {
    const bloques = t.bloques.reduce((a, b) => a + b.minutos, 0)
    assert.equal(bloques, t.minutosTotales)
    for (const b of t.bloques) {
      const escenas = t.escenas.filter((e) => e.bloque === b.id).reduce((a, e) => a + e.minutos, 0)
      assert.equal(escenas, b.minutos, `bloque ${b.id}`)
    }
  })

  test(`taller ${t.n}: referencias válidas`, () => {
    const ids = new Set<string>()
    for (const e of t.escenas) {
      assert.ok(!ids.has(e.id), `escena repetida ${e.id}`)
      ids.add(e.id)
      assert.ok(t.bloques.some((b) => b.id === e.bloque), `bloque de ${e.id}`)
      assert.ok(e.notas.length > 0, `notas de ${e.id}`)
      if (e.pasos > 0) assert.equal(e.notas.length, e.pasos + 1, `una nota por paso más la de llegada en ${e.id}`)
      if (e.interaccion) assert.ok(interaccionDe(t, e.interaccion), `interacción de ${e.id}`)
      if (e.demo) assert.ok(t.demos.some((d) => d.id === e.demo), `demo de ${e.id}`)
    }
    if (t.evaluacion) {
      const pre = interaccionDe(t, t.evaluacion.pre)!
      const post = interaccionDe(t, t.evaluacion.post)!
      assert.equal(pre.preguntas.length, post.preguntas.length)
    }
  })

  test(`taller ${t.n}: preguntas con opciones y respuesta correcta válida`, () => {
    for (const i of t.interacciones) {
      for (const p of i.preguntas) {
        assert.ok(p.opciones.length >= 2, p.id)
        if (p.correcta) assert.ok(p.opciones.some((o) => o.id === p.correcta), `${i.id}:${p.id}`)
        if (i.tipo === 'evaluacion') assert.ok(p.correcta, `evaluación sin correcta ${p.id}`)
      }
    }
  })

  test(`taller ${t.n}: cada versión de cada demo tiene respaldo`, () => {
    for (const d of t.demos) {
      assert.ok(d.versiones.length > 0)
      for (const v of d.versiones) {
        assert.ok(v.respaldo.length > 40, v.id)
        assert.ok(v.instruccion.includes(v.agregado.split('\n')[0]!), `la instrucción incluye lo agregado (${v.id})`)
      }
    }
  })

  test(`taller ${t.n}: sin guion largo en los textos`, () => {
    assert.ok(!/[—–]/.test(JSON.stringify(t)))
  })
}

test('tallerDe', () => {
  assert.equal(tallerDe(1), TALLER_1)
  assert.equal(tallerDe('1'), TALLER_1)
  assert.equal(tallerDe(9), null)
  assert.equal(tallerDe('x'), null)
})

test('interacción pública sin respuestas', () => {
  const i = interaccionPublica(interaccionDe(TALLER_1, 'pre')!)
  assert.ok(!JSON.stringify(i).includes('correcta'))
  assert.ok(!JSON.stringify(i).includes('explicacion'))
})

test('votoValido solo con la interacción abierta y una opción conocida', () => {
  assert.ok(votoValido(TALLER_1, 'pre', 'pre', 'e1', 'b'))
  assert.ok(!votoValido(TALLER_1, 'post', 'pre', 'e1', 'b'))
  assert.ok(!votoValido(TALLER_1, 'pre', 'pre', 'e1', 'z'))
  assert.ok(!votoValido(TALLER_1, 'pre', 'pre', 'x9', 'b'))
  assert.ok(!votoValido(TALLER_1, '', '', 'e1', 'b'))
})

test('contar y puntuar', () => {
  const i = interaccionDe(TALLER_1, 'pre')!
  const filas = [
    { pregunta: 'e1', valor: 'b', usuario_id: 1 },
    { pregunta: 'e1', valor: 'a', usuario_id: 2 },
    { pregunta: 'e2', valor: 'c', usuario_id: 1 },
    { pregunta: 'zz', valor: 'a', usuario_id: 3 },
  ]
  const c = contarVotos(i, filas)
  assert.equal(c.personas, 2)
  // Nadie respondió las cinco preguntas de la evaluación: nadie terminó.
  assert.equal(c.completas, 0)
  const una = { ...i, preguntas: i.preguntas.slice(0, 2) }
  assert.equal(contarVotos(una, filas).completas, 1)
  assert.equal(c.preguntas.e1!.total, 2)
  assert.equal(c.preguntas.e1!.opciones.b, 1)
  const p = puntaje(i, filas)
  assert.equal(p.aciertos, 2 / 3)
  assert.equal(p.porPregunta[0]!.aciertos, 0.5)
  const post = interaccionDe(TALLER_1, 'post')!
  const comp = compararEvaluacion(i, post, filas, [{ pregunta: 'e1', valor: 'b', usuario_id: 1 }, { pregunta: 'e1', valor: 'b', usuario_id: 2 }])
  assert.equal(comp.preguntas[0]!.antes, 0.5)
  assert.equal(comp.preguntas[0]!.despues, 1)
})

test('repaso toma preguntas de la capacitación anterior', () => {
  const t2 = { ...TALLER_1, n: 2, repaso: { taller: 1, interaccion: 'pre', preguntas: ['e2', 'e4', 'nada'] } } as Taller
  assert.deepEqual(preguntasDeRepaso(t2, TALLER_1).map((p) => p.id), ['e2', 'e4'])
  assert.deepEqual(preguntasDeRepaso(TALLER_1, null), [])
})

test('tiempos', () => {
  assert.deepEqual(inicioDeEscenas(TALLER_1.escenas).slice(0, 4), [0, 2, 6, 10])
  assert.equal(reloj(0), '0:00')
  assert.equal(reloj(65), '1:05')
  assert.equal(reloj(3725), '1:02:05')
})

test('temperatura y muestreo', () => {
  const p = [0.6, 0.3, 0.1]
  const fria = aplicarTemperatura(p, 0.2)
  const caliente = aplicarTemperatura(p, 2)
  assert.ok(Math.abs(fria.reduce((a, b) => a + b) - 1) < 1e-9)
  assert.ok(fria[0]! > 0.95)
  assert.ok(caliente[0]! < 0.6 && caliente[2]! > 0.1)
  assert.equal(muestrear([0.5, 0.5], 0.2), 0)
  assert.equal(muestrear([0.5, 0.5], 0.7), 1)
  assert.equal(muestrear([0.5, 0.5], 0.9999999), 1)
})

test('tokenizador aproximado', () => {
  const t = tokenizarAprox('El auto de la Resolución 1407 de 2018.')
  assert.equal(t.join(''), 'El auto de la Resolución 1407 de 2018.')
  assert.ok(t.includes(' auto'))
  assert.ok(t.some((x) => x === ' Reso' || x === ' Res'), JSON.stringify(t))
  assert.ok(t.includes(' 140') && t.includes('7'))
  assert.ok(t.includes('.'))
})

test('aHtml escapa y reconoce tablas, listas y negrillas', () => {
  const h = aHtml('Hola <script>\n\n| A | B |\n|---|---|\n| **x** | y |\n\n1. uno\n2. dos')
  assert.ok(h.includes('&lt;script&gt;'))
  assert.ok(!h.includes('<script>'))
  assert.ok(h.includes('<table>') && h.includes('<th>A</th>') && h.includes('<strong>x</strong>'))
  assert.ok(h.includes('<ol><li>uno</li><li>dos</li></ol>'))
})

test('registro de la sala: nombres con mayúscula inicial y datos obligatorios', () => {
  assert.equal(capitalizarNombre('maría JOSÉ de la torre'), 'María José De La Torre')
  assert.equal(capitalizarNombre('ana-lucía o\'neil'), 'Ana-Lucía O\'Neil')
  assert.equal(capitalizarNombre('luis '), 'Luis ')
  assert.equal(soloLetrasNombre('Lu1s 2024 Peña!@ O\'Neil-Ruiz 😀'), 'Lus  Peña O\'Neil-Ruiz ')
  assert.deepEqual(registroSala({ nombre: '123', apellido: 'Gómez', correo: 'a@b.co', area: 'ventas' }, ['ventas']), { error: 'Escriba su nombre.' })
  assert.equal(claveNombre('  María   José Peña '), 'maria jose pena')
  const areas = ['operaciones', 'ventas']
  assert.deepEqual(registroSala({ nombre: ' laura  ', apellido: 'GÓMEZ ruiz', correo: ' Laura.Gomez@Ekosolv.com ', area: 'ventas' }, areas), {
    nombre: 'Laura',
    apellido: 'Gómez Ruiz',
    correo: 'laura.gomez@ekosolv.com',
    area: 'ventas',
  })
  assert.deepEqual(registroSala({ nombre: 'Laura', apellido: '', correo: 'l@e.co', area: 'ventas' }, areas), { error: 'Escriba su apellido.' })
  assert.deepEqual(registroSala({ nombre: 'Laura', apellido: 'Gómez', correo: 'laura@ekosolv', area: 'ventas' }, areas), { error: 'Escriba un correo válido.' })
  assert.deepEqual(registroSala({ nombre: 'Laura', apellido: 'Gómez', correo: 'l@e.co', area: 'otra' }, areas), { error: 'Elija su área.' })
})

const MAQUETAS = new Set(['objetivo', 'cuenta', 'extension', 'desktop', 'pedir', 'conector', 'oauth', 'permisos', 'navegador', 'prueba'])
for (const t of Object.values(TALLERES)) {
  test(`taller ${t.n}: las prácticas guiadas tienen un paso por clic y maquetas conocidas`, () => {
    for (const e of t.escenas.filter((x) => x.tipo === 'conectar')) {
      const pasos = e.datos?.pasos as { maqueta: string; hacer: string; queEs: string }[]
      assert.equal(pasos.length, e.pasos + 1, `${e.id}: un paso guiado por clic más la llegada`)
      for (const p of pasos) {
        assert.ok(MAQUETAS.has(p.maqueta), `${e.id}: maqueta ${p.maqueta}`)
        assert.ok(p.hacer && p.queEs, `${e.id}: paso incompleto`)
      }
    }
  })
}

test('formulario de cierre: cada área tiene sus campos con sugerencia y la pregunta de la siguiente capacitación', () => {
  for (const area of AREA_IDS) {
    const campos = camposOpinion(area, 1)
    assert.deepEqual(campos.map((c) => c.id), ['duda', 'usar', 'mejorar', 'siguiente'])
    for (const c of campos) assert.ok(c.sugerencia.endsWith('…'), `${area}/${c.id} sin sugerencia`)
    assert.match(campos.at(-1)!.pregunta, /siguiente capacitación/)
  }
  assert.notEqual(camposOpinion('finanzas', 1)[3]!.sugerencia, camposOpinion('operaciones', 1)[3]!.sugerencia)
  assert.doesNotMatch(camposOpinion('gerencia', TOTAL_CAPACITACIONES).at(-1)!.pregunta, /siguiente capacitación/)
})

test('validarOpinion guarda solo los campos del formulario y exige al menos una respuesta', () => {
  const r = validarOpinion({ duda: '  ¿Cómo   cito la norma? ', otro: 'x', siguiente: 'Zoho' }, 'operaciones', 1)
  assert.ok('respuestas' in r)
  assert.deepEqual(r.respuestas, { duda: '¿Cómo cito la norma?', usar: '', mejorar: '', siguiente: 'Zoho' })
  assert.ok('error' in validarOpinion({ duda: '   ' }, 'operaciones', 1))
  assert.ok('error' in validarOpinion(null, 'operaciones', 1))
  assert.ok('error' in validarOpinion({ duda: 'a'.repeat(MAX_RESPUESTA_OPINION + 1) }, 'operaciones', 1))
})

test('herramientas: las seis áreas tienen recomendaciones, ordenadas y sin guion largo', async () => {
  const { herramientasDe, herramientasPorEstado, ACLARACION_HERRAMIENTAS } = await import('./herramientas.ts')
  const orden = ['lista', 'verificar', 'crear']
  for (const area of AREA_IDS) {
    const hs = herramientasDe(area)
    assert.ok(hs.length >= 3, `${area} sin herramientas`)
    assert.ok(hs.some((h) => h.estado === 'lista'), `${area} sin nada disponible hoy`)
    const idx = hs.map((h) => orden.indexOf(h.estado))
    assert.deepEqual(idx, [...idx].sort((a, b) => a - b), `${area} desordenada`)
    assert.equal(herramientasPorEstado(area).reduce((s, g) => s + g.items.length, 0), hs.length)
    for (const h of hs) assert.ok(!/[—–]/.test(h.nombre + h.para), `${area}: guion largo en ${h.nombre}`)
  }
  assert.match(ACLARACION_HERRAMIENTAS, /las debemos crear/)
  assert.ok(TALLER_1.celular?.sigue?.herramientas, 'la escena "sigue" debe mostrar las herramientas')
})

test('código de la sala: solo cuatro números, acepta espacios y guiones al escribirlo', () => {
  assert.equal(limpiarCodigoSala('1483'), '1483')
  assert.equal(limpiarCodigoSala(' 14-83 '), '1483')
  assert.equal(limpiarCodigoSala('0042'), '0042')
  for (const malo of ['148', '14830', 'abcd', '', null, undefined, 1483]) assert.equal(limpiarCodigoSala(malo), malo === 1483 ? '1483' : null, String(malo))
})
