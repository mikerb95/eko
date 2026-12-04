/**
 * Lista de lo que le falta al desarrollo de Finanzas fase 2 para terminar de
 * afinarse: archivos de muestra, accesos, variables, decisiones y pruebas
 * reales. Módulo PURO: el catálogo y las reglas de estado. Lo que cada ítem
 * lleva marcado se guarda en fin_config (pendientesFinanzasDatos.ts) y se ve en
 * /admin/conectores.
 *
 * Para agregar un pendiente: sumar un objeto a PENDIENTES con un id nuevo. No
 * cambiar el id de uno que exista: el estado guardado se pierde.
 */

export type Grupo = 'documentos' | 'accesos' | 'variables' | 'decisiones' | 'pruebas'
export type Quien = 'Mike' | 'Finanzas de Ekosolv' | 'Contadora' | 'Gerencia' | 'Banco'
export type EstadoPendiente = 'pendiente' | 'pedido' | 'listo' | 'no_aplica'

export interface Pendiente {
  id: string
  grupo: Grupo
  titulo: string
  /** Para qué lo necesita el desarrollo. */
  para: string
  quien: Quien
  /** Módulos de la propuesta (A1 a C4) o "General". */
  modulos: string[]
  /** Variables de entorno que lo cubren: el panel avisa si ya existen en este ambiente. */
  variables?: string[]
}

export const GRUPOS: { id: Grupo; nombre: string; lema: string }[] = [
  { id: 'documentos', nombre: 'Documentos y archivos de muestra', lema: 'Archivos reales para validar formatos que hoy salen de fuentes públicas.' },
  { id: 'accesos', nombre: 'Accesos y permisos', lema: 'Credenciales y permisos en Siigo, Zoho y los bancos.' },
  { id: 'variables', nombre: 'Variables en Vercel', lema: 'Se cargan en el proyecto de Vercel, nunca en el código.' },
  { id: 'decisiones', nombre: 'Decisiones y confirmaciones', lema: 'Lo que Ekosolv, la contadora o Mike deben confirmar.' },
  { id: 'pruebas', nombre: 'Pruebas reales', lema: 'Con datos de verdad y montos bajos, antes de usarlo en el día a día.' },
]

export const ESTADOS: Record<EstadoPendiente, string> = {
  pendiente: 'Pendiente',
  pedido: 'Pedido, esperando respuesta',
  listo: 'Listo',
  no_aplica: 'No aplica',
}

export const QUIENES: Quien[] = ['Mike', 'Finanzas de Ekosolv', 'Contadora', 'Gerencia', 'Banco']

export const PENDIENTES: readonly Pendiente[] = [
  // ---------------------------------------------------------------- documentos
  { id: 'doc-dian-listado', grupo: 'documentos', titulo: 'Listado de la DIAN de un mes cerrado (emitidos y recibidos)', para: 'Validar los nombres de las columnas del Excel que descarga catalogo-vpfe y afinar el cruce con Siigo.', quien: 'Finanzas de Ekosolv', modulos: ['B5'] },
  { id: 'doc-extracto-bancolombia', grupo: 'documentos', titulo: 'Extracto de Bancolombia de un mes, en Excel o CSV', para: 'Confirmar columnas y textos de cobros (4x1000, comisiones, IVA) para las reglas de gastos bancarios.', quien: 'Finanzas de Ekosolv', modulos: ['C2'] },
  { id: 'doc-extracto-bogota', grupo: 'documentos', titulo: 'Extracto del Banco de Bogotá de un mes, en Excel o CSV', para: 'Lo mismo que el de Bancolombia: cada banco escribe distinto sus cobros.', quien: 'Finanzas de Ekosolv', modulos: ['C2'] },
  { id: 'doc-facturas-xml', grupo: 'documentos', titulo: '5 facturas electrónicas recibidas (ZIP con XML y PDF), con una nota crédito y un documento soporte', para: 'Probar la lectura del XML con proveedores reales, no solo con ejemplos armados.', quien: 'Finanzas de Ekosolv', modulos: ['B1'] },
  { id: 'doc-cuentas-cobro', grupo: 'documentos', titulo: '3 cuentas de cobro en PDF de personas naturales', para: 'Afinar la lectura con IA de los documentos que no son factura electrónica.', quien: 'Finanzas de Ekosolv', modulos: ['B1'] },
  { id: 'doc-nomina', grupo: 'documentos', titulo: 'Reporte de nómina de un mes exportado de Siigo Nómina', para: 'Cotejar las provisiones del panel con la nómina liquidada (Siigo Nómina no tiene API pública).', quien: 'Finanzas de Ekosolv', modulos: ['C4'] },
  { id: 'doc-pab', grupo: 'documentos', titulo: 'Un archivo PAB de Bancolombia ya usado, o la plantilla del Conversor PAB', para: 'Validar columnas y códigos del archivo de pagos masivos (hoy marcados "por validar con el banco").', quien: 'Finanzas de Ekosolv', modulos: ['A2'] },
  { id: 'doc-bogota-masivos', grupo: 'documentos', titulo: 'Estructura oficial del archivo de pagos masivos del Banco de Bogotá', para: 'No es pública: sin ella el panel no arma el archivo para esa cuenta. La entrega el ejecutivo del banco.', quien: 'Banco', modulos: ['A2'] },
  { id: 'doc-rut', grupo: 'documentos', titulo: 'RUT actualizado de Ekosolv', para: 'Confirmar las responsabilidades tributarias con las que se arma el calendario de obligaciones.', quien: 'Finanzas de Ekosolv', modulos: ['General'] },

  // ---------------------------------------------------------------- accesos
  { id: 'acc-siigo', grupo: 'accesos', titulo: 'Usuario de API de Siigo y su access key', para: 'Leer ventas, notas, compras y terceros para el cruce con la DIAN y con Books.', quien: 'Finanzas de Ekosolv', modulos: ['B3', 'B5', 'A1'], variables: ['SIIGO_USERNAME', 'SIIGO_ACCESS_KEY'] },
  { id: 'acc-siigo-terceros', grupo: 'accesos', titulo: 'Permiso del usuario de API de Siigo para crear terceros', para: 'Es la única escritura en Siigo de todo el panel (terceros de Books a Siigo).', quien: 'Finanzas de Ekosolv', modulos: ['B2'] },
  { id: 'acc-books-scopes', grupo: 'accesos', titulo: 'Permisos de Zoho Books: facturas, cuentas por pagar, contactos y órdenes de compra y venta', para: 'Leer de Books lo que se cruza con Siigo. Hay que regenerar el refresh token después de agregar los permisos.', quien: 'Mike', modulos: ['B3', 'B4'], variables: ['ZOHO_CLIENT_ID', 'ZOHO_CLIENT_SECRET', 'ZOHO_REFRESH_TOKEN', 'ZOHO_BOOKS_ORG_ID'] },
  { id: 'acc-workdrive', grupo: 'accesos', titulo: 'Permisos de Zoho WorkDrive (leer y crear archivos) y carpeta raíz de soportes', para: 'Crear la carpeta del mes y por banco, y guardar ahí los soportes.', quien: 'Mike', modulos: ['A4'], variables: ['WORKDRIVE_CARPETA_ID'] },
  { id: 'acc-zoho-mail', grupo: 'accesos', titulo: 'Acceso de lectura al buzón de Zoho Mail donde llegan las facturas', para: 'Que las facturas se lean solas del correo, sin subirlas a mano.', quien: 'Finanzas de Ekosolv', modulos: ['B1'] },
  { id: 'acc-banco-masivos', grupo: 'accesos', titulo: 'Pago masivo a proveedores habilitado en la Sucursal Virtual Empresas, y quién autoriza con token', para: 'Saber que el archivo de pagos se puede subir y quién lo aprueba en el banco.', quien: 'Finanzas de Ekosolv', modulos: ['A2'] },

  // ---------------------------------------------------------------- variables
  { id: 'var-resend', grupo: 'variables', titulo: 'Clave del servicio de correo y remitente', para: 'Enviar los avisos de pago a proveedores y las alertas a Finanzas y Gerencia.', quien: 'Mike', modulos: ['A3', 'General'], variables: ['RESEND_API_KEY', 'FIN_FROM'] },
  { id: 'var-blob', grupo: 'variables', titulo: 'Almacén privado de archivos', para: 'Guardar facturas, certificados, comprobantes y listados. Sin él no se pueden subir archivos en producción.', quien: 'Mike', modulos: ['General'], variables: ['BLOB_READ_WRITE_TOKEN'] },
  { id: 'var-cron', grupo: 'variables', titulo: 'Clave de las tareas con horario y las 2 tareas creadas en la nube de Claude', para: 'Que los avisos diarios de Finanzas salgan solos (sin crons de Vercel).', quien: 'Mike', modulos: ['General'], variables: ['CRON_SECRET'] },
  { id: 'var-nit', grupo: 'variables', titulo: 'NIT de Ekosolv y tipo de cada cuenta de origen en Ajustes de Finanzas', para: 'El NIT va en el cruce con la DIAN y en el encabezado del archivo de pagos. Se carga en el panel, no en el código.', quien: 'Mike', modulos: ['A2', 'B5'] },

  // ---------------------------------------------------------------- decisiones
  { id: 'dec-smmlv', grupo: 'decisiones', titulo: 'Salario mínimo y auxilio de transporte 2026 vigentes', para: 'El decreto del mínimo tuvo una suspensión provisional: las provisiones usan $1.750.905 y $249.095 marcados "por confirmar".', quien: 'Contadora', modulos: ['C4'] },
  { id: 'dec-arl', grupo: 'decisiones', titulo: 'Tarifa de ARL y si Ekosolv aplica la exoneración de salud, ICBF y SENA', para: 'Cambian los aportes del empleador en las provisiones.', quien: 'Contadora', modulos: ['C4'] },
  { id: 'dec-fichas', grupo: 'decisiones', titulo: 'Salario, tipo de contrato y fecha de ingreso de cada empleado en Talento Humano', para: 'Las provisiones salen de esas fichas; quien no las tiene completas queda sin calcular.', quien: 'Gerencia', modulos: ['C4'] },
  { id: 'dec-correos-proveedores', grupo: 'decisiones', titulo: 'Correo de cada proveedor en su ficha', para: 'Sin correo, el proveedor no recibe el aviso cuando se le paga.', quien: 'Finanzas de Ekosolv', modulos: ['A3'] },
  { id: 'dec-remitente', grupo: 'decisiones', titulo: 'Dominio desde el que salen los correos a proveedores', para: 'Hoy salen de codebymike.net. Si deben salir de un dominio de Ekosolv, hay que verificarlo en el servicio de correo.', quien: 'Mike', modulos: ['A3'] },
  { id: 'dec-provisiones-visibles', grupo: 'decisiones', titulo: 'Quién ve las provisiones por persona (con salarios)', para: 'Hoy solo el administrador y Gerencia; Finanzas ve los totales.', quien: 'Gerencia', modulos: ['C4'] },
  { id: 'dec-nit-books', grupo: 'decisiones', titulo: 'Campo de Zoho Books donde se guarda el NIT del tercero', para: 'Sin eso el cruce Books contra Siigo no empareja por tercero.', quien: 'Finanzas de Ekosolv', modulos: ['B3', 'B4'] },
  { id: 'dec-correo-contadora', grupo: 'decisiones', titulo: 'Correo de la contadora para los avisos de lo que falta causar en Siigo', para: 'Recibir el aviso de documentos de Books que todavía no están en Siigo.', quien: 'Contadora', modulos: ['B3'] },
  { id: 'dec-terceros', grupo: 'decisiones', titulo: 'Tipo de tercero y responsabilidad fiscal por defecto, y si basta la aprobación de Finanzas para crearlo en Siigo', para: 'Crear proveedores en Siigo con los datos correctos y con la aprobación que Ekosolv quiera.', quien: 'Contadora', modulos: ['B2'] },

  // ---------------------------------------------------------------- pruebas
  { id: 'pru-despliegue', grupo: 'pruebas', titulo: 'Desplegar Finanzas fase 2 en producción', para: 'Todo lo construido está probado en local; falta subirlo para las pruebas reales.', quien: 'Mike', modulos: ['General'] },
  { id: 'pru-aviso', grupo: 'pruebas', titulo: 'Un pago real registrado con aviso al proveedor', para: 'Confirmar que el correo llega, con el comprobante adjunto, y que la respuesta le llega a Finanzas.', quien: 'Finanzas de Ekosolv', modulos: ['A3'] },
  { id: 'pru-pab', grupo: 'pruebas', titulo: 'Primer archivo de pagos con 1 pago de valor bajo, pasado por el Conversor PAB y subido al banco', para: 'Validar el archivo antes de usarlo con plata de verdad.', quien: 'Finanzas de Ekosolv', modulos: ['A2'] },
  { id: 'pru-dian', grupo: 'pruebas', titulo: 'Cruce DIAN contra Siigo de un mes cerrado, revisado con la contadora', para: 'Afinar la tolerancia de valores y fechas y confirmar que las diferencias son reales.', quien: 'Contadora', modulos: ['B5'] },
  { id: 'pru-books-siigo', grupo: 'pruebas', titulo: 'Cruce Books contra Siigo de un mes cerrado, revisado con la contadora', para: 'Afinar la tolerancia (hoy $100 y 10 días).', quien: 'Contadora', modulos: ['B3', 'B4'] },
  { id: 'pru-extractos', grupo: 'pruebas', titulo: 'Extractos reales de los dos bancos cargados y gastos del mes revisados', para: 'Ajustar las reglas con los textos reales de cada banco.', quien: 'Finanzas de Ekosolv', modulos: ['C2'] },
  { id: 'pru-provisiones', grupo: 'pruebas', titulo: 'Provisiones de un mes comparadas con la nómina de Siigo Nómina', para: 'Confirmar que el cálculo del panel coincide con lo liquidado.', quien: 'Contadora', modulos: ['C4'] },
  { id: 'pru-workdrive', grupo: 'pruebas', titulo: 'Carpeta del mes creada en WorkDrive y enlace de un soporte abierto desde el panel', para: 'Confirmar que los soportes quedan en el lugar correcto.', quien: 'Finanzas de Ekosolv', modulos: ['A4'] },
  { id: 'pru-tercero', grupo: 'pruebas', titulo: 'Un tercero de prueba creado en Siigo desde el panel', para: 'Revisarlo con la contadora antes de crear proveedores reales.', quien: 'Contadora', modulos: ['B2'] },
  { id: 'pru-conciliacion', grupo: 'pruebas', titulo: 'Primera conciliación real: un mes completo de extractos de los 2 bancos, con Siigo y Books conectados', para: 'Ver qué tan bien empareja el panel con datos reales y ajustar los nombres de campos de los egresos de Siigo y los cobros de Books, que no se han probado contra las cuentas reales.', quien: 'Finanzas de Ekosolv', modulos: ['C1'] },
  { id: 'pru-flujo', grupo: 'pruebas', titulo: 'Revisar la proyección del flujo de caja contra lo que Finanzas ya sabe que viene', para: 'Confirmar que entran las facturas por cobrar y por pagar correctas y que la nómina y la planilla estimadas se parecen a las reales; si no, corregir los parámetros.', quien: 'Finanzas de Ekosolv', modulos: ['C3'] },
  { id: 'dec-correo-cuentas-cobro', grupo: 'decisiones', titulo: 'Correo del área de Finanzas para las cuentas de cobro', para: 'A ese correo llega el aviso de cada cuenta de cobro que entra por el portal, y las respuestas de los proveedores a la constancia de recibo. Se escribe en Finanzas > Cuentas de cobro > Ajustes.', quien: 'Finanzas de Ekosolv', modulos: ['General'] },
  { id: 'pru-cuentas-cobro', grupo: 'pruebas', titulo: 'Una cuenta de cobro de prueba enviada por el portal /cuentas-de-cobro, con su orden de compra', para: 'Confirmar que se ata sola a la orden, que llegan el correo y la campana a Finanzas y la constancia a quien la envía, y que el paso por Gerencia funciona.', quien: 'Finanzas de Ekosolv', modulos: ['General'] },
]

export interface MarcaPendiente {
  estado: EstadoPendiente
  nota: string
  por: string
  at: string
  historial: { fecha: string; por: string; texto: string }[]
}

export const SIN_MARCA: MarcaPendiente = { estado: 'pendiente', nota: '', por: '', at: '', historial: [] }

/** Valida un cambio. "No aplica" exige decir por qué. */
export function validarCambio(id: string, estado: string, nota: string): { ok: true } | { ok: false; motivo: string } {
  if (!PENDIENTES.some((p) => p.id === id)) return { ok: false, motivo: 'Ese pendiente no existe.' }
  if (!(estado in ESTADOS)) return { ok: false, motivo: 'Estado desconocido.' }
  if (estado === 'no_aplica' && nota.trim().length < 5) return { ok: false, motivo: 'Escriba por qué no aplica.' }
  if (nota.length > 500) return { ok: false, motivo: 'La nota es muy larga (máximo 500 caracteres).' }
  return { ok: true }
}

/** Aplica un cambio a la marca guardada y deja la entrada en el historial. */
export function aplicarCambio(antes: MarcaPendiente | undefined, estado: EstadoPendiente, nota: string, por: string, ahora: string): MarcaPendiente {
  const a = antes ?? SIN_MARCA
  const partes: string[] = []
  if (estado !== a.estado) partes.push(ESTADOS[estado])
  if (nota.trim() !== a.nota) partes.push(nota.trim() ? `Nota: ${nota.trim()}` : 'Nota borrada')
  return {
    estado,
    nota: nota.trim(),
    por,
    at: ahora,
    historial: partes.length ? [...a.historial, { fecha: ahora, por, texto: partes.join('. ') }].slice(-30) : a.historial,
  }
}

export interface VistaPendiente extends Pendiente, MarcaPendiente {
  /** Variables del ítem que ya existen en este ambiente (solo el nombre, nunca el valor). */
  variablesListas: string[]
}

/** Une el catálogo con lo marcado y con las variables presentes. */
export function vista(marcas: Record<string, MarcaPendiente>, hayVariable: (nombre: string) => boolean): { items: VistaPendiente[]; total: number; listos: number; porQuien: Record<string, number> } {
  const items = PENDIENTES.map((p) => ({ ...p, ...(marcas[p.id] ?? SIN_MARCA), variablesListas: (p.variables ?? []).filter(hayVariable) }))
  const abiertos = items.filter((i) => i.estado === 'pendiente' || i.estado === 'pedido')
  const porQuien: Record<string, number> = {}
  for (const i of abiertos) porQuien[i.quien] = (porQuien[i.quien] ?? 0) + 1
  const cuentan = items.filter((i) => i.estado !== 'no_aplica')
  return { items, total: cuentan.length, listos: cuentan.filter((i) => i.estado === 'listo').length, porQuien }
}
