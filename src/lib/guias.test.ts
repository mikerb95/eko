import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { GUIAS, ESCENAS, ICONOS, guiasPara, type Guia } from './guias.ts'
import * as L from '../../public/admin/guia-logica.js'

const raiz = new URL('../../', import.meta.url)
const leer = (p: string) => readFileSync(new URL(p, raiz), 'utf8')
const FUENTES: Record<string, string[]> = {
  '/admin/finanzas': ['src/pages/admin/finanzas.astro', 'public/admin/finanzas.js', 'public/admin/finanzas-proveedores.js', 'public/admin/finanzas-control.js', 'public/admin/finanzas-books.js', 'public/admin/finanzas-soportes.js', 'public/admin/finanzas-archivo.js', 'public/admin/finanzas-terceros.js'],
}
// Guion largo y semilargo, armados por código para no escribirlos en el archivo.
const GUIONES = new RegExp('[' + String.fromCharCode(0x2014, 0x2013) + ']')

// ---------------------------------------------------------------- datos

test('las guías tienen id único, escena e ícono válidos y al menos dos pasos', () => {
  const ids = new Set<string>()
  for (const g of GUIAS) {
    assert.ok(!ids.has(g.id), `id repetido: ${g.id}`)
    ids.add(g.id)
    assert.ok(ICONOS.includes(g.icono), `${g.id}: ícono ${g.icono}`)
    assert.ok(g.pasos.length >= 2, `${g.id}: muy pocos pasos`)
    for (const p of g.pasos) {
      assert.ok(ESCENAS.includes(p.escena), `${g.id}: escena ${p.escena}`)
      if (p.panel) assert.ok(p.abrir || p.comoLlegar, `${g.id} "${p.titulo}": panel sin cómo abrirlo`)
      if (p.roles) for (const r of p.roles) assert.ok(g.roles.includes(r), `${g.id}: paso para un rol que no ve la guía`)
    }
  }
})

test('los textos no usan guiones largos y el botón va entre «»', () => {
  for (const g of GUIAS) {
    for (const t of [g.titulo, g.resumen, ...g.pasos.flatMap((p) => [p.titulo, p.texto, p.comoLlegar ?? ''])]) {
      assert.ok(!GUIONES.test(t), `guion largo en "${t}"`)
    }
    for (const p of g.pasos) if (p.tocar && p.escena === 'tocar' && !p.objetivo?.includes(' tr')) assert.ok(L.etiquetaBoton(p.texto), `${g.id} "${p.titulo}": falta el botón entre «»`)
  }
})

test('cada pestaña, panel e id que nombran las guías existe en el código de su página', () => {
  for (const g of GUIAS) {
    for (const p of g.pasos) {
      const archivos = FUENTES[p.pagina]
      assert.ok(archivos, `${g.id}: página sin fuentes registradas (${p.pagina})`)
      const codigo = archivos.map(leer).join('\n')
      if (p.tab) assert.ok(codigo.includes(`data-tab="${p.tab}"`), `${g.id}: pestaña ${p.tab}`)
      if (p.panel) assert.ok(codigo.includes(`id="${p.panel}"`), `${g.id}: panel ${p.panel}`)
      for (const sel of [p.objetivo, p.abrir]) {
        if (!sel) continue
        for (const [, id] of sel.matchAll(/#([\w-]+)/g)) assert.ok(codigo.includes(`id="${id}"`), `${g.id}: no existe #${id} (${sel})`)
        for (const [, attr] of sel.matchAll(/\[([\w-]+)[=\]]/g)) {
          if (attr === 'name' || attr === 'type') continue
          assert.ok(codigo.includes(attr), `${g.id}: no existe el atributo ${attr} (${sel})`)
        }
        for (const [, n] of sel.matchAll(/\[name=([\w-]+)\]/g)) assert.ok(codigo.includes(`name="${n}"`), `${g.id}: no existe el campo ${n} (${sel})`)
      }
    }
  }
})

test('cada rol ve solo lo suyo', () => {
  const ids = (r: string) => guiasPara(r).map((g) => g.id)
  assert.ok(ids('gerencia').includes('aprobar-pago-proveedor'))
  assert.ok(!ids('finanzas').includes('aprobar-pago-proveedor'))
  assert.ok(!ids('admin').includes('verificar-cuenta'), 'el admin no verifica cuentas')
  assert.deepEqual(guiasPara('operaciones'), [])
  // Gerencia no carga cuentas: la guía de crear proveedor se le corta antes.
  const crear = guiasPara('gerencia').find((g) => g.id === 'crear-proveedor')!
  assert.ok(crear.pasos.every((p) => p.panel !== 'pv-drawer'))
  assert.ok(guiasPara('finanzas').find((g) => g.id === 'crear-proveedor')!.pasos.some((p) => p.panel === 'pv-drawer'))
})

// ---------------------------------------------------------------- lógica

const G: Guia = {
  id: 'x', titulo: 'X', resumen: '', icono: 'pago', roles: ['finanzas'],
  pasos: [
    { pagina: '/a', tab: 't1', titulo: '1', texto: '', escena: 'tocar' },
    { pagina: '/a', tab: 't1', titulo: '2', texto: '', escena: 'tocar' },
    { pagina: '/a', tab: 't1', panel: 'd', abrir: '#b', titulo: '3', texto: '', escena: 'tocar' },
    { pagina: '/a', tab: 't1', panel: 'd', titulo: '4', texto: '', escena: 'tocar' },
    { pagina: '/a', tab: 't2', titulo: '5', texto: '', escena: 'tocar' },
  ],
}
const en = (tab: string | null, panel: string | null = null, pagina = '/a') => ({ pagina, tab, panel })

test('enLugar exige página, pestaña y el panel exacto', () => {
  assert.equal(L.enLugar(G.pasos[0], en('t1')), true)
  assert.equal(L.enLugar(G.pasos[0], en('t1', 'd')), false, 'con un panel encima no está en la pestaña')
  assert.equal(L.enLugar(G.pasos[2], en('t1', 'd')), true)
  assert.equal(L.enLugar(G.pasos[0], en('t1', null, '/b')), false)
})

test('pasoInicial empieza donde ya está la persona', () => {
  assert.equal(L.pasoInicial(G, en('t2')), 4)
  assert.equal(L.pasoInicial(G, en('t1', 'd')), 2)
  assert.equal(L.pasoInicial(G, en(null, null, '/otra')), 0)
})

test('resolverPaso avanza solo al abrir el panel, pero no se salta otro lugar', () => {
  // Tocó el botón en el paso 1 y se abrió el panel: salta al 3 (el 2 era del mismo lugar).
  assert.equal(L.resolverPaso(G, 0, en('t1', 'd')), 2)
  // Sigue en su lugar: no se mueve.
  assert.equal(L.resolverPaso(G, 1, en('t1')), 1)
  // Desde el panel llegó a la pestaña del paso 5: se salta el 4, que era del mismo panel.
  assert.equal(L.resolverPaso(G, 2, en('t2')), 4)
  // Tocó «Siguiente» en el 2 sin abrir el panel: sigue en la pestaña del paso 2, no salta al 5.
  const H = { ...G, pasos: [G.pasos[0], G.pasos[2], G.pasos[3], G.pasos[0]] }
  assert.equal(L.resolverPaso(H, 1, en('t1')), 1)
  // Desde el paso 1 saltó a la pestaña del 5: en medio hay pasos de otro lugar (el panel), no salta.
  assert.equal(L.resolverPaso(G, 0, en('t2')), 0)
})

test('queFalta resuelve en orden: página, cerrar, pestaña, abrir', () => {
  assert.equal(L.queFalta(G.pasos[0], en('t1', null, '/b')), 'pagina')
  assert.equal(L.queFalta(G.pasos[0], en('t1', 'otro')), 'cerrar')
  assert.equal(L.queFalta(G.pasos[2], en('t1', 'otro')), 'cerrar')
  assert.equal(L.queFalta(G.pasos[4], en('t1')), 'tab')
  assert.equal(L.queFalta(G.pasos[2], en('t1')), 'abrir')
  assert.equal(L.queFalta(G.pasos[2], en('t1', 'd')), null)
  assert.equal(L.enlacePaso(G.pasos[4]), '/a?tab=t2')
})

test('sugerida, guías de aquí y estado guardado', () => {
  const gs = [G, { ...G, id: 'y' }, { ...G, id: 'z', pasos: [{ ...G.pasos[0], pagina: '/c', tab: undefined }] }]
  assert.equal(L.sugerida(gs, ['x'], null).id, 'y')
  assert.equal(L.sugerida(gs, [], 'x'), null, 'con una en curso no sugiere')
  assert.deepEqual(L.guiasDeAqui(gs, en('t2')).map((g: Guia) => g.id), ['x', 'y'])
  assert.deepEqual(L.leerEstado('{"activa":{"id":"x","paso":-3,"dir":7},"hechas":["a",3],"visto":true}'), { activa: { id: 'x', paso: 0, dir: 1 }, hechas: ['a'], visto: true })
  assert.deepEqual(L.leerEstado('no es json'), { activa: null, hechas: [], visto: false })
})

test('conector y ubicación del globo', () => {
  const hueco = { top: 100, left: 100, width: 120, height: 40 }
  const abajo = L.conector(hueco, { top: 160, left: 100, width: 360, height: 300 })
  assert.ok(abajo && abajo.by === 144 && abajo.ay === 160)
  assert.equal(L.conector(hueco, { top: 110, left: 110, width: 50, height: 20 }), null, 'montados: sin trazo')
  assert.deepEqual(L.ubicarGlobo(hueco, 300, 1360, 900), { top: 154, left: 100, width: 360 })
  // Elemento alto que no deja espacio arriba ni abajo: el globo va al lado.
  const alto = L.ubicarGlobo({ top: 40, left: 700, width: 600, height: 800 }, 400, 1360, 900)
  assert.equal(alto.left, 700 - 14 - 360)
  assert.ok('bottom' in L.ubicarGlobo(hueco, 300, 390, 800), 'en celular es una hoja')
})
