// Cifras y contenido de la propuesta de automatización financiera
// (/propuesta-ia-finanzas). Fuente única: si cambia un valor o un módulo,
// se cambia aquí. Plan interno y horas en oferta_finanzas_fase2_ekosolv.md.
//
// Valores (2026-12-04): la construcción salió de $60.000 por hora sobre el punto
// medio de las horas de cada bloque; Mike la bajó un 10% y se redondeó hacia
// abajo a cien mil (A 2,6 M, B 3,7 M, C 3,3 M; total 9,6 M).

export interface Modulo {
  titulo: string
  /** Qué hace, en una o dos frases. */
  hace: string
  /** Lo que cambia para Finanzas en el día a día. */
  detalle: string[]
  /** Ejemplo de aviso o resultado que ve la persona. */
  ejemplo: string
}

export interface Bloque {
  id: 'a' | 'b' | 'c'
  letra: string
  nombre: string
  lema: string
  color: string
  /** Pago único por construir el bloque. */
  construccion: number
  /** Operación mensual del bloque (servidor, lecturas de Zoho, Siigo, IA, correos). */
  operacion: number
  semanas: number
  resuelve: string
  modulos: Modulo[]
}

export const BLOQUES: Bloque[] = [
  {
    id: 'a',
    letra: 'A',
    nombre: 'Pagar sin errores',
    lema: 'Cada pago aprobado, a la cuenta correcta, avisado y con su soporte.',
    color: 'var(--deep)',
    construccion: 2_600_000,
    operacion: 50_000,
    semanas: 3,
    resuelve: 'Pagos repetidos, cuentas cambiadas por fraude, proveedores que llaman a preguntar si ya se les pagó y soportes que hay que buscar a mano en el cierre.',
    modulos: [
      {
        titulo: 'Cuentas de proveedores y aprobación de pagos',
        hace: 'Cada proveedor tiene su cuenta bancaria verificada con certificado. Ningún pago sale sin el visto bueno de Gerencia.',
        detalle: [
          'Finanzas carga la cuenta con el certificado bancario y Gerencia la verifica.',
          'Si un proveedor pide cambiar de cuenta, el sistema exige una llamada al teléfono que ya estaba registrado y una nueva aprobación. Los pagos pendientes a la cuenta anterior se bloquean.',
          'Sobre el tope que define Gerencia, el pago exige además la factura adjunta y su verificación en Siigo.',
          'Avisa si una factura ya se pagó, si el valor no coincide o si el pago se repite.',
        ],
        ejemplo: 'Transportes del Norte pidió cambiar su cuenta ayer. El pago de $3.200.000 queda bloqueado hasta confirmar por teléfono.',
      },
      {
        titulo: 'Archivo de pagos para el banco',
        hace: 'Con los pagos aprobados, el sistema arma el archivo de pagos masivos de Bancolombia o de Banco de Bogotá.',
        detalle: [
          'Se acaba la digitación de pagos uno por uno en el portal del banco.',
          'Finanzas sube el archivo al portal empresarial y lo autoriza con su token, como hoy.',
          'El archivo solo incluye pagos aprobados y a cuentas verificadas.',
          'Cada pago queda marcado como enviado al banco, con fecha y responsable.',
        ],
        ejemplo: 'Lote del viernes: 12 pagos aprobados por $41.800.000. Archivo de Bancolombia listo para subir.',
      },
      {
        titulo: 'Aviso de pago al proveedor',
        hace: 'Cuando el pago se registra como hecho, el proveedor recibe un correo con el valor, las facturas que cubre y el comprobante.',
        detalle: [
          'Sale al correo que el proveedor tiene en Zoho Books.',
          'Queda registro de cada envío, para responder cualquier reclamo.',
          'Menos llamadas y correos preguntando si ya se pagó.',
        ],
        ejemplo: 'Correo enviado a Insumos Andinos: pago de $1.450.000 que cubre las facturas FE-2210 y FE-2231, con comprobante adjunto.',
      },
      {
        titulo: 'Soportes en Zoho WorkDrive',
        hace: 'Cada orden de compra o de venta y cada pago queda enlazado a su soporte del banco en WorkDrive.',
        detalle: [
          'El sistema crea la carpeta del mes y del banco y guarda ahí el comprobante.',
          'Desde la orden en el panel se abre el soporte con un clic.',
          'Antes del cierre, lista las órdenes y los pagos que no tienen soporte.',
        ],
        ejemplo: 'Cierre de noviembre: 3 órdenes de compra sin soporte del banco. Responsable: Finanzas.',
      },
    ],
  },
  {
    id: 'b',
    letra: 'B',
    nombre: 'Un solo dato',
    lema: 'Lo que está en Books llega igual a Siigo, y lo que ve la DIAN cuadra con los dos.',
    color: '#1f8a8a',
    construccion: 3_700_000,
    operacion: 90_000,
    semanas: 4,
    resuelve: 'La doble digitación entre Books y Siigo, documentos que se quedan sin registrar, terceros con datos distintos en cada sistema y diferencias con la DIAN que nadie ve hasta que alguien las pregunta.',
    modulos: [
      {
        titulo: 'Facturas y cuentas de cobro recibidas',
        hace: 'Lee el buzón de Zoho Mail donde llegan las facturas electrónicas y las cuentas de cobro.',
        detalle: [
          'De la factura electrónica toma los datos del XML: proveedor, valor, impuestos y vencimiento.',
          'La cuenta de cobro llega en PDF: la IA la lee y propone los datos para que Finanzas los confirme.',
          'Detecta documentos repetidos y muestra cuáles todavía no tienen orden en Books.',
        ],
        ejemplo: 'Llegaron 4 facturas y 2 cuentas de cobro esta semana. 1 está repetida y 2 aún no tienen orden en Books.',
      },
      {
        titulo: 'Clientes y proveedores de Books a Siigo',
        hace: 'Un tercero nuevo se crea una sola vez, en Books, y el sistema lo crea igual en Siigo.',
        detalle: [
          'Antes de crearlo en Siigo, muestra los datos para que Finanzas los apruebe.',
          'Avisa si un tercero tiene datos distintos en Books y en Siigo (NIT, razón social, correo, responsabilidad fiscal).',
          'Se acaba completar a mano en un sistema lo que ya está en el otro.',
        ],
        ejemplo: 'Cliente nuevo en Books: Ingeniería Verde S.A.S. Listo para crear en Siigo. ¿Aprobar?',
      },
      {
        titulo: 'De Books a Siigo: lo que falta y lo que no cuadra',
        hace: 'Muestra las órdenes y facturas de Books que todavía no están registradas en Siigo, con los días de atraso.',
        detalle: [
          'Cuando el documento aparece en Siigo, lo compara con Books: tercero, valor, impuestos y centro de costo.',
          'La IA revisa cada registro contra el historial del proveedor (retenciones, cuenta contable) y avisa a la contadora si algo cambia. Solo avisa, no corrige.',
          'El registro en Siigo lo siguen haciendo Finanzas y la contadora.',
        ],
        ejemplo: 'Factura FE-1180 de Laboratorio Andes: en Siigo se registró sin retención en la fuente; las 6 anteriores la tenían.',
      },
      {
        titulo: 'Cuadre de Siigo contra Books',
        hace: 'Compara los dos sistemas cada mes y lista las diferencias.',
        detalle: [
          'Diferencias por tercero, por documento y por valor.',
          'Incluye lo que se registró a mano en uno solo de los dos.',
          'Sirve de punto de partida para el cierre: si los dos cuadran, el informe es confiable.',
        ],
        ejemplo: 'Noviembre: Books y Siigo cuadran en 47 de 50 documentos. 3 diferencias por $2.140.000.',
      },
      {
        titulo: 'DIAN contra Siigo, con bitácora de diferencias',
        hace: 'Cruza lo que la DIAN tiene registrado de Ekosolv con lo que hay en Siigo y en Books.',
        detalle: [
          'Finanzas descarga cada mes del portal de la DIAN el listado de facturas y notas emitidas y recibidas, y lo sube al panel. El sistema nunca entra a la DIAN.',
          'Encuentra facturas que la DIAN tiene y Siigo no, o al revés, y valores distintos.',
          'Cada diferencia queda en una bitácora: qué es, cuánto vale, quién la revisa, en qué estado está y cómo se resolvió.',
          'Las fechas del calendario tributario se muestran junto a las diferencias abiertas.',
        ],
        ejemplo: 'La DIAN registra una factura recibida de Ferretería Central por $890.000 que no está en Siigo. Asignada a Finanzas.',
      },
    ],
  },
  {
    id: 'c',
    letra: 'C',
    nombre: 'Caja real y cierre',
    lema: 'Saber cuánto dinero hay de verdad, en qué se va y cuánto ya está comprometido.',
    color: '#46a85b',
    construccion: 3_300_000,
    operacion: 40_000,
    semanas: 4,
    resuelve: 'Un flujo de caja que se arma con lo que dicen los registros y no con lo que pasó en el banco, gastos bancarios revueltos con todo lo demás y provisiones calculadas sin mirar la caja.',
    modulos: [
      {
        titulo: 'Conciliación bancaria',
        hace: 'Finanzas sube el extracto de cada banco y el sistema lo cruza con los pagos, los cobros y los egresos.',
        detalle: [
          'Cruza con los egresos registrados en Siigo, con los pagos del archivo del banco y con los cobros de Books.',
          'Lo que no tiene pareja queda marcado para revisar.',
          'Funciona con los extractos de Bancolombia y de Banco de Bogotá.',
        ],
        ejemplo: 'Extracto de Banco de Bogotá, noviembre: 96 movimientos conciliados, 4 sin pareja.',
      },
      {
        titulo: 'Gastos bancarios clasificados',
        hace: 'Del extracto separa el 4x1000, las comisiones, el IVA de las comisiones, la cuota de manejo y el costo de cada transacción.',
        detalle: [
          'Cada gasto queda con su tipo, banco y mes, listo para filtrar.',
          'Las reglas de clasificación se pueden ajustar sin programar.',
          'Total del mes para el cierre y acumulado del año.',
        ],
        ejemplo: 'Noviembre: 4x1000 $412.000 · comisiones $186.000 · IVA de comisiones $35.300 · cuota de manejo $48.000.',
      },
      {
        titulo: 'Flujo de caja',
        hace: 'Muestra el flujo real (lo que entró y salió de los bancos) junto al proyectado.',
        detalle: [
          'El proyectado toma las cuentas por pagar y por cobrar de Books, los impuestos del calendario, la nómina y las provisiones.',
          'Vista por semana para decidir pagos, y reporte mensual para el cierre.',
          'Las diferencias entre lo proyectado y lo real quedan a la vista.',
        ],
        ejemplo: 'Semana del 15 de diciembre: entran $38.000.000, salen $52.400.000 (incluye prima). Saldo proyectado: $21.300.000.',
      },
      {
        titulo: 'Nómina y provisiones',
        hace: 'Trae la nómina de Siigo Nómina para cotejarla con lo pagado y calcular las provisiones contra la caja real.',
        detalle: [
          'Finanzas sube el reporte que exporta Siigo Nómina. Siigo Nómina sigue siendo donde se liquida.',
          'Coteja salarios y aportes con lo que salió de los bancos.',
          'Calcula las provisiones del mes: prima, cesantías, intereses de cesantías, vacaciones y seguridad social.',
          'Avisa si la caja no alcanza para las provisiones más los compromisos ya aprobados.',
        ],
        ejemplo: 'Provisiones acumuladas a noviembre: $18.600.000. Con los pagos aprobados, la caja de enero queda $4.200.000 por debajo.',
      },
    ],
  },
]

export const TOTAL_CONSTRUCCION = BLOQUES.reduce((s, b) => s + b.construccion, 0)
export const TOTAL_OPERACION = BLOQUES.reduce((s, b) => s + b.operacion, 0)
export const TOTAL_SEMANAS = BLOQUES.reduce((s, b) => s + b.semanas, 0)
export const TOTAL_MODULOS = BLOQUES.reduce((s, b) => s + b.modulos.length, 0)
