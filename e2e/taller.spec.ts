import { expect, test, type Page } from '@playwright/test'
import { CELULAR_TALLER1 } from '../src/lib/talleres/ejemplos1'

// Capacitación en vivo de punta a punta: quien dicta mueve la presentación
// (proyector y vista de presentador sincronizados), una persona entra a la
// sala desde el celular con el código de la sala y su correo (la primera vez,
// nombre y área; sin contraseña ni enlace por correo), queda en la
// lista de registrados, responde la evaluación y su voto llega al proyector. La demo con IA cae en la respuesta guardada
// (modelo simulado), y fuera del ancho de proyector la página es un documento.

test.describe.configure({ mode: 'serial' })

const PARTICIPANTE = { username: 'luis.mora', password: 'clave-segura-2', name: 'Luis Mora' }
const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date())

async function entrar(page: Page, username: string, password: string) {
  const r = await page.request.post('/api/admin/login', { data: { username, password } })
  expect(r.ok()).toBeTruthy()
}

async function admin(page: Page, accion: string, datos: Record<string, unknown>) {
  const r = await page.request.post('/api/admin/academia', { data: { accion, ...datos } })
  expect(r.ok(), await r.text()).toBeTruthy()
}

test('presentación, sala, votos y asistencia', async ({ browser }) => {
  const ctxAdmin = await browser.newContext({ viewport: { width: 1600, height: 900 } })
  const proyector = await ctxAdmin.newPage()
  await entrar(proyector, 'admin', 'ekosolv2026*')
  await admin(proyector, 'guardar_inscripcion', { area: 'operaciones', crear: PARTICIPANTE })
  await admin(proyector, 'guardar_sesion', { titulo: 'Capacitación general', fecha: hoy, hora: '08:00', horas: 4, modulos: ['general'] })

  // Proyector: modo presentación, una escena a la vez.
  await proyector.goto('/academia/taller/1')
  await expect(proyector.locator('body')).toHaveClass(/tl-on/)
  await expect(proyector.locator('.tl-escena.activa')).toHaveAttribute('data-escena', 'portada')
  await proyector.keyboard.press('ArrowRight')
  await expect(proyector.locator('.tl-escena.activa')).toHaveAttribute('data-escena', 'sala')
  await expect(proyector).toHaveURL(/#2\.0$/)

  // Vista de presentador: se sincroniza al abrir y mueve el proyector.
  const presentador = await ctxAdmin.newPage()
  await presentador.goto('/academia/taller/1/presentador')
  await expect(presentador.locator('[data-titulo]')).toHaveText(/Saque el celular/)
  await presentador.getByRole('button', { name: 'Siguiente →' }).click()
  await expect(proyector.locator('.tl-escena.activa')).toHaveAttribute('data-escena', 'pre')
  await expect(presentador.locator('[data-notas] li').first()).toContainText('No es un examen')
  // Las flechas del teclado en el presentador también mueven el proyector.
  await presentador.keyboard.press('ArrowRight')
  await expect(proyector.locator('.tl-escena.activa')).toHaveAttribute('data-escena', 'diagnostico')
  await expect(presentador.locator('[data-titulo]')).toHaveText('Por qué estamos aquí')
  await presentador.keyboard.press('ArrowLeft')
  await expect(proyector.locator('.tl-escena.activa')).toHaveAttribute('data-escena', 'pre')
  await presentador.locator('summary').first().click()
  await presentador.keyboard.press('ArrowRight')
  await expect(proyector.locator('.tl-escena.activa')).toHaveAttribute('data-escena', 'diagnostico')
  await presentador.keyboard.press('ArrowLeft')
  await expect(proyector.locator('.tl-escena.activa')).toHaveAttribute('data-escena', 'pre')

  // Celular: se entra con el código de la sala (en el QR y en la pantalla),
  // sin usuario, contraseña ni enlace por correo. Aquí la persona escribe la
  // dirección a mano, así que el formulario le pide el código. Nombres y
  // apellidos quedan con mayúscula inicial mientras se escriben.
  const codigoSala = (await proyector.locator('[data-codigo-sala]').first().textContent())!
  expect(codigoSala).toMatch(/^\d{4}$/)
  const ctxCel = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const cel = await ctxCel.newPage()
  await cel.goto('/academia/sala')
  await expect(cel).toHaveURL(/\/academia\/sala$/)
  await expect(cel.getByRole('heading', { name: 'Antes de empezar, ¿quién es usted?' })).toBeVisible()
  await cel.getByRole('button', { name: 'Entrar' }).click()
  await expect(cel.locator('[data-sl-estado]')).toHaveText('Escriba los cuatro números del código que está en la pantalla.')
  // Un código equivocado lo rechaza el servidor y señala ese campo.
  const otroCodigo = String((Number(codigoSala) + 1) % 10000).padStart(4, '0')
  await cel.getByLabel('Código de la sala').fill(otroCodigo)
  await cel.getByLabel('Correo').fill('Luis.Mora@ekosolv.com')
  await cel.getByRole('button', { name: 'Entrar' }).click()
  await expect(cel.locator('[data-sl-estado]')).toHaveText('Ese no es el código de la sala. Mírelo en la pantalla.')
  await expect(cel.getByLabel('Código de la sala')).toHaveAttribute('aria-invalid', 'true')
  await cel.getByLabel('Código de la sala').fill(codigoSala)
  await cel.getByLabel('Correo').fill('luis.mora@ekosolv')
  await cel.getByRole('button', { name: 'Entrar' }).click()
  await expect(cel.locator('[data-sl-estado]')).toHaveText('Escriba un correo válido.')
  await cel.getByLabel('Correo').fill('Luis.Mora@ekosolv.com')
  // Correo nuevo: pide nombre, apellido y área una sola vez.
  await cel.getByRole('button', { name: 'Entrar' }).click()
  await expect(cel.getByLabel('Nombres')).toBeVisible()
  await cel.getByRole('button', { name: 'Entrar' }).click()
  await expect(cel.locator('[data-sl-estado]')).toHaveText('Escriba su nombre.')
  await cel.getByLabel('Nombres').pressSequentially('luis')
  await expect(cel.getByLabel('Nombres')).toHaveValue('Luis')
  await cel.getByLabel('Apellidos').pressSequentially('MORA')
  await expect(cel.getByLabel('Apellidos')).toHaveValue('Mora')
  await cel.getByLabel('Área').selectOption('operaciones')
  await cel.screenshot({ path: 'test-results/taller-registro-celular.png', fullPage: true })
  expect(await cel.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await cel.getByRole('button', { name: 'Entrar' }).click()
  await expect(cel).toHaveURL(/\/academia\/sala$/)

  await expect(cel.locator('[data-sl-kicker]')).toHaveText('Asistencia registrada · Luis Mora')
  await expect(cel.getByRole('heading', { name: 'Antes de empezar: cinco preguntas' })).toBeVisible()
  const op = cel.locator('[data-pregunta="e1"] [data-op="b"]')
  await op.click()
  await expect(op).toHaveAttribute('aria-pressed', 'true')
  await cel.screenshot({ path: 'test-results/taller-sala-celular.png', fullPage: true })

  // El voto y el registro llegan al proyector y al presentador. Como el
  // nombre coincide con una cuenta inscrita, también queda su asistencia.
  await proyector.bringToFront()
  await expect(proyector.locator('.activa [data-respondieron]')).toHaveText('1', { timeout: 8000 })
  const panel = await (await proyector.request.get('/api/academia/taller?que=panel&n=1')).json()
  expect(panel).toMatchObject({ sala: 1, asistentes: 1, lista: [{ nombre: 'Luis Mora', correo: 'luis.mora@ekosolv.com', area: 'Operaciones', cuenta: true }] })

  // Otro celular con el mismo correo entra con los datos de antes y no duplica:
  // su voto reemplaza, no suma.
  const otro = await browser.newContext()
  const r2 = await otro.request.post('/api/academia/sala', { data: { accion: 'registrar', codigo: codigoSala, correo: 'luis.mora@ekosolv.com' } })
  expect(r2.ok(), await r2.text()).toBeTruthy()
  expect((await (await proyector.request.get('/api/academia/taller?que=panel&n=1')).json()).asistentes).toBe(1)
  expect((await otro.request.post('/api/academia/sala', { data: { accion: 'votar', interaccion: 'pre', pregunta: 'e1', valor: 'b' } })).status()).toBe(200)
  await expect(proyector.locator('.activa [data-respondieron]')).toHaveText('1')

  // Celular recordado: sin el pase del día (como el sábado siguiente), el QR
  // basta para entrar, sin escribir nada.
  await otro.clearCookies({ name: 'eko_sala' })
  const qr = await otro.newPage()
  await qr.goto(`/sala/${codigoSala}`)
  await expect(qr).toHaveURL(/\/academia\/sala$/)
  await expect(qr.locator('[data-sl-kicker]')).toHaveText('Asistencia registrada · Luis Mora')
  // Un QR de otro día (código viejo) no deja entrar y lo dice.
  await otro.clearCookies({ name: 'eko_sala' })
  await qr.goto(`/sala/${otroCodigo}`)
  await expect(qr.getByRole('alert')).toContainText('Ese código es de otra sesión')
  await expect(qr.getByLabel('Código de la sala')).toBeVisible()
  await otro.close()

  // Sin registro no se vota; sin el código de la sala no se registra nadie.
  const anonimo = await browser.newContext()
  expect((await anonimo.request.post('/api/academia/sala', { data: { accion: 'votar', interaccion: 'pre', pregunta: 'e1', valor: 'b' } })).status()).toBe(401)
  expect((await anonimo.request.post('/api/academia/sala', { data: { accion: 'registrar', correo: 'luis.mora@ekosolv.com' } })).status()).toBe(400)
  // Un pase adulterado en la cookie no deja entrar: vuelve al formulario.
  await anonimo.addCookies([{ name: 'eko_sala', value: 'eyJrIjoic2FsYSJ9.xx', url: proyector.url() }])
  const falso = await anonimo.newPage()
  await falso.goto('/academia/sala')
  await expect(falso.getByRole('heading', { name: 'Antes de empezar, ¿quién es usted?' })).toBeVisible()
  await anonimo.close()

  // Alguien sin cuenta inscrita sale marcado en el presentador, y "Quitar"
  // (con un segundo toque) lo saca: su pase deja de servir y su voto no cuenta.
  const intruso = await browser.newContext()
  const ri = await intruso.request.post('/api/academia/sala', { data: { accion: 'registrar', codigo: codigoSala, nombre: 'Pedro', apellido: 'Gómez', correo: 'pedro.gomez@gmail.com', area: 'ventas' } })
  expect(ri.ok(), await ri.text()).toBeTruthy()
  expect((await intruso.request.post('/api/academia/sala', { data: { accion: 'votar', interaccion: 'pre', pregunta: 'e1', valor: 'a' } })).status()).toBe(200)
  await expect(proyector.locator('.activa [data-respondieron]')).toHaveText('2', { timeout: 8000 })
  await presentador.bringToFront()
  // La lista ya puede estar abierta (la abre un paso anterior): solo se asegura.
  await presentador.locator('.pr-lista').evaluate((d) => ((d as HTMLDetailsElement).open = true))
  const fila = presentador.locator('.pr-lista li', { hasText: 'Pedro Gómez' })
  await expect(fila).toHaveClass(/sin-cuenta/, { timeout: 8000 })
  await expect(fila).toContainText('Sin cuenta inscrita en la academia')
  await expect(presentador.locator('.pr-lista li', { hasText: 'Luis Mora' })).not.toHaveClass(/sin-cuenta/)
  await fila.getByRole('button', { name: 'Quitar' }).click()
  await fila.getByRole('button', { name: '¿Seguro? Quitar' }).click()
  await expect(fila).toHaveCount(0)
  expect((await intruso.request.post('/api/academia/sala', { data: { accion: 'votar', interaccion: 'pre', pregunta: 'e1', valor: 'a' } })).status()).toBe(401)
  await expect(proyector.locator('.activa [data-respondieron]')).toHaveText('1', { timeout: 8000 })
  expect((await (await proyector.request.get('/api/academia/taller?que=panel&n=1')).json()).asistentes).toBe(1)
  await intruso.close()
  const cerrada = await cel.request.post('/api/academia/sala', { data: { accion: 'votar', interaccion: 'post', pregunta: 'e1', valor: 'b' } })
  expect(cerrada.status()).toBe(409)
  expect((await cel.request.get('/api/academia/taller?que=resultados&n=1&i=pre')).status()).toBe(401)
  await cel.goto('/academia/taller/1')
  await expect(cel).toHaveURL(/\/admin\/login/)

  // Una cuenta de la academia tampoco ve la presentación mientras está en
  // curso (tiene las respuestas) ni puede moverla o usar la IA.
  const ctxPart = await browser.newContext()
  const part = await ctxPart.newPage()
  await entrar(part, PARTICIPANTE.username, PARTICIPANTE.password)
  await part.goto('/academia/taller/1')
  await expect(part.getByRole('heading', { name: 'La capacitación está en curso' })).toBeVisible()
  expect((await part.request.post('/api/academia/taller', { data: { accion: 'estado', taller: 1, escena: 'portada' } })).status()).toBe(403)
  expect((await part.request.post('/api/academia/taller', { data: { accion: 'ia', taller: 1, demo: 'auto', version: 'v1' } })).status()).toBe(403)
  await ctxPart.close()

  // Ningún QR de la presentación lleva a un login: se abren sin sesión.
  const urlsQr = await proyector.$$eval('.qr[aria-label]', (els) => [...new Set(els.map((e) => e.getAttribute('aria-label')!.replace('Código QR de ', '')))])
  expect(urlsQr.length).toBeGreaterThanOrEqual(2)
  const sinSesion = await browser.newContext()
  for (const u of urlsQr) {
    const pg = await sinSesion.newPage()
    await pg.goto(new URL(u).pathname)
    expect(pg.url(), u).not.toContain('/admin/login')
    await pg.close()
  }
  await sinSesion.close()

  // Ejemplo del área en el celular según la escena, y preguntas a quien dicta.
  await proyector.request.post('/api/academia/taller', { data: { accion: 'estado', taller: 1, escena: 'tokens' } })
  await cel.goto('/academia/sala')
  await expect(cel.locator('[data-sl-ej-area]')).toHaveText('Operaciones', { timeout: 8000 })
  await expect(cel.locator('[data-sl-ej-titulo]')).toHaveText(CELULAR_TALLER1.tokens!.areas!.operaciones!.titulo)
  await expect(cel.locator("[data-sl-titulo]")).toHaveText("La IA no lee letras ni palabras: lee tokens")
  await cel.getByLabel('¿Tiene una pregunta?').fill('¿Un auto escaneado también se parte en tokens?')
  await cel.getByRole('button', { name: 'Enviar pregunta' }).click()
  await expect(cel.locator('[data-sl-duda-estado]')).toHaveText('Enviada. Quien dicta la ve en su pantalla.')
  expect(await cel.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await cel.screenshot({ path: 'test-results/taller-ejemplo-celular.png', fullPage: true })
  await proyector.request.post('/api/academia/taller', { data: { accion: 'estado', taller: 1, escena: 'metodo' } })
  await expect(cel.locator('[data-sl-ej-titulo]')).toHaveText(CELULAR_TALLER1.metodo!.areas!.operaciones!.titulo, { timeout: 8000 })
  await expect(cel.locator('[data-sl-titulo]')).toHaveText('Una buena instrucción tiene cuatro partes')
  await presentador.bringToFront()
  const duda = presentador.locator('[data-dudas] li').first()
  await expect(duda).toContainText('¿Un auto escaneado también se parte en tokens?', { timeout: 8000 })
  await expect(duda).toContainText('Luis Mora · Operaciones · en "La IA no lee letras ni palabras: lee tokens"')
  await expect(presentador.locator('[data-n-dudas]')).toHaveText('1')
  // La IA le prepara la respuesta a quien dicta (modelo simulado) y queda guardada.
  await expect(duda.locator('.pr-duda-ia')).toContainText('Respuesta de prueba del modelo simulado', { timeout: 10000 })
  const guardada = (await (await proyector.request.get('/api/academia/taller?que=panel&n=1')).json()).preguntas[0]
  expect(guardada.respuesta).toContain('modelo simulado')
  await presentador.screenshot({ path: 'test-results/taller-dudas-presentador.png' })
  await duda.getByRole('button', { name: 'Respondida' }).click()
  await expect(presentador.locator('[data-dudas] li')).toHaveCount(0)
  await expect(presentador.locator('[data-n-dudas]')).toHaveText('0')
  expect((await (await proyector.request.get('/api/academia/taller?que=panel&n=1')).json()).preguntas).toEqual([])

  // Práctica guiada: en esa escena la sala del celular es el revisor.
  await proyector.request.post('/api/academia/taller', { data: { accion: 'estado', taller: 1, escena: 'practica' } })
  await cel.goto('/academia/sala')
  await expect(cel.getByRole('heading', { name: 'Revise su instrucción' })).toBeVisible({ timeout: 8000 })
  await cel.getByLabel('Su instrucción').fill('Soy analista de Ekosolv. Resume este certificado en una tabla con fecha y gestor.')
  await cel.getByRole('button', { name: 'Revisar mi instrucción' }).click()
  await expect(cel.locator('.ac-revision')).toContainText('Así quedó su instrucción')
  await cel.screenshot({ path: 'test-results/taller-practica-celular.png', fullPage: true })

  // Demo con IA: con el modelo simulado sale la respuesta guardada, marcada.
  const constructor = await proyector.$$eval('.tl-escena', (els) => els.findIndex((e) => (e as HTMLElement).dataset.escena === 'constructor') + 1)
  await proyector.goto(`/academia/taller/1#${constructor}.0`)
  await proyector.reload()
  await expect(proyector.locator('.tl-escena.activa')).toHaveAttribute('data-escena', 'constructor')
  await expect(proyector.locator('.activa [data-fuente]')).toHaveText('Sin respuesta todavía')
  await proyector.getByRole('button', { name: 'Preguntarle a Claude' }).click()
  await expect(proyector.locator('.activa [data-fuente]')).toHaveText('Respuesta guardada')
  await expect(proyector.locator('.activa [data-texto-ia]')).toContainText('Planta de Ejemplo')
  await proyector.keyboard.press('ArrowRight')
  await expect(proyector.locator('.activa [data-instr="1"]')).toBeVisible()
  await expect(proyector.locator('.activa [data-fuente]')).toHaveText('Sin respuesta todavía')
  await proyector.screenshot({ path: 'test-results/taller-constructor.png' })

  // La tarjeta resumen.
  await proyector.goto('/academia/taller/1/resumen')
  await expect(proyector.getByRole('heading', { name: 'Inteligencia artificial, por dentro' })).toBeVisible()

  await ctxCel.close()
  await ctxAdmin.close()
})

test('en pantalla angosta la presentación es un documento completo', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await ctx.newPage()
  await entrar(page, 'admin', 'ekosolv2026*')
  await page.goto('/academia/taller/1')
  await expect(page.locator('body')).not.toHaveClass(/tl-on/)
  await expect(page.locator('.pend')).toHaveCount(0)
  await expect(page.locator('#escena-semaforo')).toBeVisible()
  const ancho = await page.evaluate(() => document.documentElement.scrollWidth)
  expect(ancho).toBeLessThanOrEqual(390)
  await ctx.close()
})
