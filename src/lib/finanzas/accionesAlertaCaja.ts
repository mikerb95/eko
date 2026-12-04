/**
 * Alerta de falta de caja (pedido del 2026-12-04): estado para la franja fija
 * del panel, simulación antes de guardar una obligación, efecto de una cuenta
 * de cobro y aviso por correo y campana cuando aparece un hueco nuevo.
 *
 * Se revisa (revisarAlertaCaja):
 * - en la tarea diaria de Finanzas (api/cron/finanzas.ts);
 * - cuando llega una cuenta de cobro por la página pública;
 * - cuando se crea o se reabre una orden de compra en el panel.
 * El aviso por correo sale una sola vez por hueco (alertaCaja.avisosNuevos).
 *
 * Las reglas están en alertaCaja.ts; los ítems salen de itemsDelFlujo, los
 * mismos del flujo de caja, para que la alerta y la vista nunca se contradigan.
 */
import { hoyEnBogota } from '../agente/diasHabiles.ts'
import { avisosNuevos, fechaPago, LINEAS, simular, type Hueco, type Simulacion } from './alertaCaja.ts'
import { calcularAlerta, itemsDelFlujo } from './accionesCaja.ts'
import { fechaLarga } from './avisoPago.ts'
import { pesos } from './control.ts'
import * as correo from './correo.ts'
import { radicado } from './cuentasCobro.ts'
import * as D from './datos.ts'
import * as AC from './datosAlertaCaja.ts'
import { leerConfigCC } from './datosCuentasCobro.ts'

const ENLACE = '/admin/finanzas?tab=flujo'
const corto = (h: Hueco) => LINEAS.find((l) => l.id === h.linea)!.corto

/** Lo que pinta la franja del panel. Los pagos del día se recortan a 5. */
export async function estadoAlertaCaja(hoy = hoyEnBogota()) {
  const a = calcularAlerta(await itemsDelFlujo(hoy), hoy)
  return { ...a, hoy, huecos: a.huecos.map((h) => ({ ...h, delDia: h.delDia.slice(0, 5), masDelDia: Math.max(0, h.delDia.length - 5) })) }
}

const leerPesos = (v: unknown) => (typeof v === 'number' ? Math.round(v) : Number(String(v ?? '').replace(/[^\d]/g, '')))

/**
 * Qué le pasa a la caja con una obligación nueva, antes de guardarla. `null`
 * si no hay saldo en bancos registrado (no hay contra qué comparar).
 */
export async function simularCaja(b: { valor?: unknown; fecha?: unknown; fecha_doc?: unknown; concepto?: unknown }, hoy = hoyEnBogota()): Promise<Simulacion | null> {
  const valor = leerPesos(b.valor)
  if (!Number.isFinite(valor) || valor <= 0) throw new Error('Escriba el valor para revisar la caja.')
  const f = await itemsDelFlujo(hoy)
  if (!f.saldo) return null
  // Sin fecha de pago escrita: la del documento más el plazo de pago configurado (igual que en el flujo).
  const fecha = fechaPago(String(b.fecha || ''), String(b.fecha_doc || ''), f.cfgAlerta.plazoPago, hoy)
  return simular(f.items, f.saldo.valor, hoy, f.hasta, { fecha, valor, concepto: String(b.concepto || 'Obligación nueva') }, f.cfgAlerta.colchon)
}

/**
 * Efecto de una cuenta de cobro que ya está en el flujo: se quita y se vuelve
 * a poner para ver cómo queda la caja el día que se paga.
 */
export async function efectoCuentaCobro(id: number, hoy = hoyEnBogota()): Promise<(Simulacion & { radicado: string }) | null> {
  const f = await itemsDelFlujo(hoy)
  if (!f.saldo) return null
  const cs = await AC.pendientesPortal()
  const c = cs.cuentas.find((x) => x.id === id)
  if (!c) return null
  const rad = radicado(c.id, c.created_at)
  const prefijo = `Cuenta de cobro ${rad} `
  const propia = f.items.find((it) => it.concepto.startsWith(prefijo))
  if (!propia) return null
  const otros = f.items.filter((it) => it !== propia)
  return { ...simular(otros, f.saldo.valor, hoy, f.hasta, { fecha: propia.fecha, valor: propia.valor, concepto: propia.concepto }, f.cfgAlerta.colchon), radicado: rad }
}

function filasHueco(h: Hueco): [string, string][] {
  const pagos = h.delDia.slice(0, 3).map((p) => `${p.concepto}: ${pesos(p.valor)}${p.vencida ? ' (vencido)' : ''}`).join('; ')
  return [
    ['Fecha', fechaLarga(h.fecha)],
    ['Lo que se debe hasta ese día', pesos(h.debe)],
    [h.linea === 'con' ? 'Caja con los cobros esperados' : 'Caja (solo lo del banco)', pesos(h.caja)],
    ['Queda ese día', `${h.queda < 0 ? '− ' : ''}${pesos(Math.abs(h.queda))}`],
    ...(h.colchon ? ([['Colchón mínimo', pesos(h.colchon)]] as [string, string][]) : []),
    ['Falta', pesos(h.falta)],
    ...(h.peor.fecha !== h.fecha ? ([['Peor día', `${fechaLarga(h.peor.fecha)}: faltan ${pesos(h.peor.falta)}`]] as [string, string][]) : []),
    ['Pagos de ese día', pagos + (h.delDia.length > 3 ? ` y ${h.delDia.length - 3} más` : '')],
  ]
}

/**
 * Revisa la caja y avisa si aparece un hueco nuevo (correo a Finanzas y
 * Gerencia, y campana del panel). `motivo` dice qué la disparó, para el correo.
 */
export async function revisarAlertaCaja(motivo: string, hoy = hoyEnBogota()): Promise<{ huecos: number; nuevos: number; enviado: boolean | null }> {
  const f = await itemsDelFlujo(hoy)
  // Sin saldo no hay cálculo: no se toca el estado de los avisos.
  if (!f.saldo) return { huecos: 0, nuevos: 0, enviado: null }
  const a = calcularAlerta(f, hoy)
  const { nuevos, estado } = avisosNuevos(await AC.leerEstadoAvisos(), a.huecos)
  await AC.guardarEstadoAvisos(estado)
  if (!nuevos.length) return { huecos: a.huecos.length, nuevos: 0, enviado: null }

  // El más urgente manda en el asunto: el que llega primero; a igual fecha, el de "con cobros" (es el más grave).
  const principal = [...nuevos].sort((x, y) => x.fecha.localeCompare(y.fecha) || (x.linea === 'con' ? -1 : 1))[0]!
  const asunto = `Alerta de caja: el ${fechaLarga(principal.fecha)} faltan ${pesos(principal.falta)}`
  const otra = a.huecos.find((h) => !nuevos.includes(h))
  const filas: [string, string][] = []
  for (const h of nuevos) {
    filas.push([`Hueco ${corto(h)}`, h.linea === 'con' ? 'contando lo que los clientes deben pagar' : 'solo con la plata que ya está en el banco'])
    filas.push(...filasHueco(h))
  }
  if (otra) filas.push([`Ya avisado (${corto(otra)})`, `${fechaLarga(otra.fecha)}, faltan ${pesos(otra.falta)}`])
  else if (nuevos.length === 1) filas.push([`Línea ${principal.linea === 'con' ? 'sin cobros' : 'con cobros'}`, 'alcanza'])
  filas.push(['Saldo en bancos de partida', `${pesos(f.saldo.valor)}, registrado el ${fechaLarga(f.saldo.fecha)}${a.saldoViejo ? ' (tiene más de 7 días: actualícelo)' : ''}`])
  filas.push(['Lo detectó', motivo])

  // Destinatarios de Finanzas y Gerencia del panel, más los correos del portal de cuentas de cobro.
  const [ds, cfgCC] = await Promise.all([D.destinos().catch(() => []), leerConfigCC().catch(() => null)])
  const to = [...new Set([...D.correosDe(ds, 'finanzas'), ...D.correosDe(ds, 'gerencia'), ...(cfgCC?.correos_finanzas ?? []), ...(cfgCC?.correos_gerencia ?? [])])]
  await AC.notificarCampana(await AC.usuariosAvisar(), asunto, `Debe ${pesos(principal.debe)} y la caja ${corto(principal)} es de ${pesos(principal.caja)}.`, ENLACE).catch((e) => console.error('[alerta-caja] campana', e?.message || e))
  if (!to.length) return { huecos: a.huecos.length, nuevos: nuevos.length, enviado: false }
  const r = await correo.avisoProveedores({
    to,
    asunto,
    titulo: 'La caja no alcanza para lo que viene',
    intro: `El flujo de caja proyectado queda por debajo ${principal.colchon ? `del colchón mínimo de ${pesos(principal.colchon)}` : 'de cero'}. Hay tiempo de mover un pago, adelantar un cobro o conseguir la plata antes de la fecha.`,
    filas,
    boton: 'Ver el flujo de caja',
    query: '?tab=flujo',
    alerta: true,
  })
  return { huecos: a.huecos.length, nuevos: nuevos.length, enviado: r.enviado }
}
