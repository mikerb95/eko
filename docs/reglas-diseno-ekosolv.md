# Reglas de diseño Ekosolv

Guía para construir cualquier pieza de Ekosolv (páginas web, presentaciones, piezas de Canva, correos, documentos) con la misma identidad del sitio. Para usarla con Claude, súbala al conocimiento de su proyecto de Ekosolv y escriba en las instrucciones del proyecto que todo siga este archivo. Si no usa proyectos, adjúntela al inicio de la conversación.

Para quien programa: la fuente de verdad técnica es `src/styles/global.css` del repo del sitio. Si algo de aquí no coincide con ese archivo, manda el CSS.

---

## 1. Principios

1. **Sobrio y técnico.** Ekosolv es una consultora ambiental que habla con gerentes y coordinadores. El diseño transmite orden y rigor, no entusiasmo publicitario.
2. **Papel y tinta.** Fondo claro cálido, texto casi negro azulado. El color de marca se usa para destacar, nunca para rellenar todo.
3. **Datos reales o nada.** Ninguna cifra, cliente, logo o testimonio inventado. Si falta un dato, se escribe `[dato por confirmar]`.
4. **Moderno sin adornos de moda.** Grotescas limpias, mucho aire, bordes redondeados suaves.

---

## 2. Color

### Neutros (la base de todo)

| Token | Hex | Uso |
|---|---|---|
| `--ink` | `#0E1C26` | Texto principal, fondos oscuros, botón principal |
| `--ink-2` | `#1A2B37` | Texto de párrafo secundario |
| `--mute` | `#6B7580` | Texto de apoyo, etiquetas, notas |
| `--paper` | `#EDEBEB` | Fondo general |
| `--paper-warm` | `#F5F2EE` | Fondo de tarjetas |
| `--paper-cool` | `#F1F0EE` | Fondo alterno de secciones |
| `--line` | `#D9D5CF` | Divisores y bordes finos |
| `--line-2` | `#C7C2BA` | Bordes de chips y controles |

### Marca

| Token | Hex | Uso |
|---|---|---|
| `--deep` | `#124E7D` | Azul institucional: botones secundarios, bloques destacados |
| `--deep-2` | `#0E3A5C` | Hover del azul |
| `--forest` | `#179C91` | Verde de énfasis: palabras destacadas en títulos, puntos de acento, foco |
| `--aqua` | `#00AA9F` | Énfasis sobre fondo oscuro, flecha del botón principal |
| `--clay` | `#D0B49A` | Arena: barras decorativas, tintes cálidos |
| `--clay-2` | `#B8926F` | Arena más fuerte para puntos y bordes |
| `--clay-ink` | `#7A5B38` | Arena legible para texto sobre papel |

### Reglas de color

- Proporción aproximada: **80 % neutros, 15 % azul/tinta, 5 % verde o arena**.
- Sobre fondo claro, el énfasis es `--forest`. Sobre fondo oscuro (`--ink` o `--deep`), el énfasis es `--aqua`.
- Nunca texto en `--clay` o `--clay-2` sobre papel (no tiene contraste). Para texto arena use `--clay-ink`.
- Tintes de fondo: mezclar el color de marca al 8-14 % con el papel o con blanco (en CSS, `color-mix(in oklab, var(--forest) 9%, #fff)`). En Canva, equivale a ese color con 8-14 % de opacidad sobre blanco.
- Sin degradados llamativos. La única excepción son las manchas difuminadas del fondo del sitio (verde, arena y azul a 28 % de opacidad con blur fuerte).

---

## 3. Tipografía

| Rol | Fuente | Peso | Notas |
|---|---|---|---|
| Títulos | **Bricolage Grotesque** | 600 | Interlineado apretado (0.95 a 1.1), tracking -0.02em a -0.03em |
| Texto | **Geist** | 400 / 500 | 17 px base, interlineado 1.5 |
| Etiquetas, cifras técnicas, códigos | **Geist Mono** | 400 | Mayúsculas, tracking 0.06em a 0.08em, 12-13 px |

Las tres están en Google Fonts y son gratuitas. En Canva, si no están disponibles, use una grotesca moderna equivalente (nunca una serif).

### Escala (web, de menor a mayor)

| Elemento | Tamaño |
|---|---|
| Etiqueta (eyebrow) | 13 px mono, mayúsculas |
| Texto | 17 px |
| Lede (párrafo de entrada) | 18-21 px, máximo 60 caracteres por línea |
| h3 de tarjeta | 24-40 px |
| h2 de sección | 32-56 px |
| Título de página (display) | 52-148 px |
| Cifra grande | 56-84 px, números tabulares |

### Reglas de tipografía

- **Nunca serif** en títulos ni en destacados.
- **Nunca cursiva** para destacar. Se destaca con **color** (`--forest` sobre claro, `--aqua` sobre oscuro) o con peso.
- Títulos cortos: 14 a 18 caracteres de ancho máximo por línea en tarjetas, para que partan bien.
- Un signo de puntuación **nunca abre renglón**: coma, punto, dos puntos o cierre de comillas siempre van pegados a la palabra anterior. Revise en varios anchos.

---

## 4. Forma, espacio y sombras

| Token | Valor | Uso |
|---|---|---|
| `--r-sm` | 6 px | Campos, elementos pequeños |
| `--r-md` | 12 px | Tarjetas de menú, cajas |
| `--r-lg` | 20 px | Bloques grandes, grillas de tarjetas, bandas |
| Píldora | 999 px | Botones y chips |
| `--container` | 1320 px | Ancho máximo del contenido |
| `--pad` | 20-48 px | Margen lateral, crece con la pantalla |
| Sección | 64-128 px | Espacio vertical entre secciones |

- Sombras muy suaves y teñidas del color de marca, solo al interactuar: `0 10px 22px -16px` con el color al 60 %.
- Bordes de 1 px en `--line`. Nada de bordes gruesos.
- Textura de grano sutil sobre el fondo (opcional en piezas impresas).

---

## 5. Componentes

### Etiqueta (eyebrow)
Texto mono en mayúsculas, color `--mute`, precedido por una línea horizontal de 22 px. Va encima de los títulos de sección.

### Título con énfasis
Título en Bricolage 600 color `--ink`, con una o dos palabras clave en `--forest`. Ejemplo: "Cumpla con la **ANLA** sin perseguir plazos".

### Coda del lede
Cuando una idea secundaria iría colgada al final de una frase, va en su propia línea: punto de 6 px en `--forest`, texto en Bricolage 500 al 88 % del tamaño y color `--mute`.

### Botón principal
Píldora en `--ink` con texto `--paper` y un círculo `--aqua` a la derecha con flecha en `--ink`. Al pasar el mouse: fondo `--deep` y la flecha gira -45°.

### Botón secundario
Píldora en `--deep` con texto blanco y flecha. Hover: `--deep-2` y la flecha se mueve 3 px a la derecha.

### Chip
Píldora con borde `--line-2`, texto mono 13 px. Activo: fondo `--ink`, texto `--paper`.

### Tarjeta
- Fondo `--paper-warm`, padding 24-36 px. Hover: fondo blanco.
- Arriba un número mono en `--mute` (01, 02...), luego título h3 y párrafo en `--ink-2`.
- Etiqueta inferior mono con una barra de 18 × 2 px en `--clay`.
- Variantes: tinte verde (8 %), tinte arena (14 %) o azul sólido `--deep` con énfasis `--aqua`.
- El acento de color de una tarjeta va en **un punto de 6 px junto al título** o en el **tinte de fondo**, nunca en una franja lateral.
- Las tarjetas que no llevan a ningún lado no simulan ser clicables (sin cursor de mano ni hover).

### Banda de cifras
Bloque `--ink` con radio grande, título en `--paper` con énfasis `--aqua`, cifras grandes en Bricolage y etiqueta mono debajo, separada por una línea blanca al 20 %.

---

## 6. Logo

Se descargan del sitio de Ekosolv en la carpeta `/brand/` (por ejemplo, `/brand/ekosolv-horizontal.png`). El logo oficial es el de las hojas verdes con el aro azul y la palabra EKOSOLV en dorado:

| Archivo | Uso |
|---|---|
| `ekosolv-horizontal.png` | Versión principal sobre fondo claro |
| `ekosolv-horizontal-white.png` | Sobre fondo oscuro (`--ink`, `--deep`, fotos) |
| `ekosolv-isotype.png` | Solo el símbolo: avatar, favicon, sellos |
| `ekosolv-logo-original.png` | Archivo original de referencia |

**No existe versión SVG del logo.** Los SVG que hubo (una hoja en forma de "V" con la palabra EKOSOLV en verde y naranja) eran un logo equivocado y se borraron el 2026-12-04: nunca se vuelven a crear, dibujar ni copiar de otro proyecto.

No deformar, no recolorear, no ponerle sombra ni contorno. Dejar alrededor un espacio libre de al menos la altura del símbolo.

---

## 7. Prohibido

- Franja de color en el borde izquierdo de tarjetas, cajas o citas.
- Tipografías serif y cursivas.
- Guion largo o guion medio como pausa dentro de un texto. Use punto, coma, dos puntos o paréntesis.
- Cifras, clientes, logos o testimonios inventados.
- Degradados de colores saturados, neones, sombras duras o efectos 3D.
- Emojis en títulos o en piezas institucionales.
- Frases vacías: "solución integral", "en el mundo actual", "hoy más que nunca", "líder indiscutible".

---

## 8. Voz

- Trato de **usted** en todos los canales.
- Experta y cercana: sabe de norma, la explica sin jerga.
- Concreta: un dato verificable vale más que tres adjetivos.
- Promete lo que Ekosolv hace ("le ayudamos a cumplir a tiempo"), nunca resultados legales ("le evitamos cualquier sanción").
- Todo contenido web se publica en español e inglés.

Para redacción detallada por canal, use la skill **tono-ekosolv** (se instala en la capacitación 2).

---

## 9. Antes de entregar

- [ ] Colores solo de la paleta, con el énfasis correcto según el fondo.
- [ ] Títulos en Bricolage (o grotesca equivalente), sin cursivas.
- [ ] Ninguna tarjeta con franja lateral.
- [ ] Ningún guion largo en los textos.
- [ ] Ningún signo de puntuación al inicio de renglón, revisado en celular y escritorio.
- [ ] Todas las cifras confirmadas.
- [ ] Logo en la versión correcta para el fondo.
- [ ] Contraste legible (texto claro sobre oscuro, nada de arena sobre papel).
