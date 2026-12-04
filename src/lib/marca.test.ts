import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

// Logo de Ekosolv: el oficial es el PNG de /brand (hojas verdes, aro azul,
// EKOSOLV en dorado). Los SVG que hubo eran un logo EQUIVOCADO (hoja en "V",
// letras verde y naranja) y Mike pidió borrarlos para siempre (2026-12-04,
// segunda vez que reaparecían). Esta prueba falla si alguien los vuelve a
// crear, enlazar o pegar dentro de una página.

const RAIZ = process.cwd()
const CARPETAS = ['src', 'public', 'scripts', 'docs', 'e2e']
const EXT = /\.(astro|ts|tsx|js|mjs|css|html|md|svg|json)$/
// Trazo del aro del logo equivocado, por si lo pegan como SVG en línea.
const FIRMA_SVG = 'M 140,92 A 60,60'

function archivos(dir: string, out: string[] = []): string[] {
  let xs: string[] = []
  try {
    xs = readdirSync(dir)
  } catch {
    return out
  }
  for (const x of xs) {
    if (x === 'node_modules' || x.startsWith('.')) continue
    const p = join(dir, x)
    if (statSync(p).isDirectory()) archivos(p, out)
    else if (EXT.test(x)) out.push(p)
  }
  return out
}

test('no hay archivos SVG del logo de Ekosolv en /brand', () => {
  const svgs = readdirSync(join(RAIZ, 'public/brand')).filter((f) => /^ekosolv.*\.svg$/i.test(f))
  assert.deepEqual(svgs, [], 'El logo de Ekosolv solo existe en PNG: use /brand/ekosolv-horizontal.png')
})

test('ningún archivo enlaza ni pega el logo SVG equivocado', () => {
  const malos: string[] = []
  for (const c of CARPETAS) {
    for (const p of archivos(join(RAIZ, c))) {
      if (p.endsWith('marca.test.ts')) continue
      const s = readFileSync(p, 'utf8')
      if (/ekosolv[\w-]*\.svg/i.test(s) || s.includes(FIRMA_SVG)) malos.push(p.slice(RAIZ.length + 1))
    }
  }
  assert.deepEqual(malos, [], 'Use /brand/ekosolv-horizontal.png (o -white.png sobre fondo oscuro)')
})
