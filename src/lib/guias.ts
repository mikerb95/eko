// Guías paso a paso del panel (pedido del 2026-12-03, a partir de la de antidoto). Cada guía es un
// recorrido: lleva a la persona a la pantalla correcta (página, pestaña y panel lateral), ilumina
// el botón o campo que toca usar y explica qué hacer. Arranca con Finanzas.
//
// Aquí solo van los datos. La lógica pura está en public/admin/guia-logica.js (la usa el navegador
// y la prueban los tests) y el asistente que las muestra en public/admin/guia.js.
//
// Reglas de los textos: trato de usted como el resto del panel, el botón que hay que tocar va entre
// «» (la escena del globo lo toma de ahí) y nada de guiones largos.

export type RolGuia = 'admin' | 'finanzas' | 'gerencia'

/** Animaciones cortas del globo. Viven en public/admin/guia-escenas.js. */
export const ESCENAS = ['tocar', 'escribir', 'elegir', 'subir', 'revisar', 'aprobar', 'llamar', 'tope', 'leer', 'avanzar', 'correo', 'filtrar'] as const
export type Escena = (typeof ESCENAS)[number]

/** Íconos de la lista de guías. Viven en public/admin/guia.js. */
export const ICONOS = ['ajustes', 'calendario', 'impuesto', 'pago', 'documento', 'proveedor', 'cuenta', 'escudo', 'tope', 'siigo', 'correo', 'banco'] as const
export type Icono = (typeof ICONOS)[number]

export interface PasoGuia {
  /** Ruta exacta de la página donde ocurre el paso. */
  pagina: string
  /** Pestaña de la página (data-tab de .subtab) que debe estar abierta. */
  tab?: string
  /** Id del panel lateral (.drawer) que debe estar abierto. Sin él, ninguno debe estarlo. */
  panel?: string
  /** Selector del botón o fila que abre ese panel: «Llévame» lo toca. */
  abrir?: string
  /** Qué decir cuando no hay cómo abrir el panel solo (no hay filas, falta un estado). */
  comoLlegar?: string
  /** Selector CSS del elemento que se ilumina. Sin él, el paso es solo una explicación. */
  objetivo?: string
  titulo: string
  texto: string
  escena: Escena
  /** Ejemplo que escribe la escena «escribir». */
  ejemplo?: string
  /** El paso pide tocar el elemento: un cursor de muestra va hasta él. */
  tocar?: boolean
  /** Si el elemento no está (no aplica a este caso), el paso se salta solo. */
  opcional?: boolean
  /** Solo para estos roles. */
  roles?: RolGuia[]
}

export interface Guia {
  id: string
  titulo: string
  resumen: string
  icono: Icono
  roles: RolGuia[]
  pasos: PasoGuia[]
}

const FIN = '/admin/finanzas'
const TODOS: RolGuia[] = ['admin', 'finanzas', 'gerencia']
const PREPARAN: RolGuia[] = ['admin', 'finanzas']
const AUTORIZAN: RolGuia[] = ['admin', 'gerencia']

// Paneles laterales de Finanzas y cómo se abren.
const OB = { pagina: FIN, tab: 'calendario', panel: 'ob-drawer', abrir: '#ob-list tbody tr', comoLlegar: 'Abra la obligación desde la lista del Calendario.' }
const PAGO = { pagina: FIN, tab: 'pagos', panel: 'pago-drawer', abrir: '#pago-list tbody tr', comoLlegar: 'Abra el pago desde la lista de Pagos.' }
const PROV = { pagina: FIN, tab: 'ppagos', panel: 'pv-drawer', abrir: '#pv-list tbody tr', comoLlegar: 'Abra el proveedor desde «Proveedores y cuentas».' }
const PPAGO = { pagina: FIN, tab: 'ppagos', panel: 'pp-drawer', abrir: '#pp-list tbody tr', comoLlegar: 'Abra el pago desde la lista de Pagos de esta pestaña.' }
const ARCHIVO = { pagina: FIN, tab: 'ppagos', panel: 'ab-drawer', abrir: '#ab-nuevo', comoLlegar: 'Toque «Armar archivo» en la tarjeta Archivo para el banco.' }
const TERCERO = { pagina: FIN, tab: 'terceros', panel: 'tr-drawer', abrir: '#tr-faltan [data-preparar]', comoLlegar: 'Toque «Preparar» en un tercero de la lista Faltan en Siigo.' }

export const GUIAS: readonly Guia[] = [
  // ---------------------------------------------------------------- arranque
  {
    id: 'ajustes-ekosolv',
    titulo: 'Datos de Ekosolv y avisos',
    resumen: 'NIT, responsabilidades del RUT y quién recibe los avisos. Con esto se arma el calendario.',
    icono: 'ajustes',
    roles: AUTORIZAN,
    pasos: [
      { pagina: FIN, tab: 'ajustes', objetivo: '#config-form label:has([name=nit])', titulo: 'El NIT', escena: 'escribir', ejemplo: '900123456', texto: 'Escriba el NIT sin el dígito de verificación y el dígito en su campo. Con el último dígito se calculan las fechas de la DIAN.' },
      { pagina: FIN, tab: 'ajustes', objetivo: '#config-form label:has([name=iva])', titulo: 'Las responsabilidades', escena: 'elegir', texto: 'Marque cómo declara Ekosolv el IVA, el ICA y lo demás, tal como dice el RUT. Si no está seguro, pregúntele al contador antes de guardar.' },
      { pagina: FIN, tab: 'ajustes', objetivo: '#config-form [type=submit]', titulo: 'Guarde', escena: 'tocar', tocar: true, texto: 'Toque «Guardar ajustes». El aviso de "RUT por confirmar" desaparece.' },
      { pagina: FIN, tab: 'ajustes', objetivo: '#destinos', titulo: 'Quién recibe los avisos', escena: 'correo', texto: 'Los avisos llegan al correo de cada usuario de Finanzas y de Gerencia. Aquí puede cambiar un correo, quitar a alguien o agregar otro, por ejemplo el del contador.' },
    ],
  },
  {
    id: 'cargar-calendario',
    titulo: 'Cargar el calendario del año',
    resumen: 'Las obligaciones de la DIAN y de Hacienda del año, con su responsable y la revisión del contador.',
    icono: 'calendario',
    roles: TODOS,
    pasos: [
      { pagina: FIN, tab: 'ajustes', objetivo: '#sembrar-form label:has([name=anio])', titulo: 'Elija el año', escena: 'elegir', texto: 'Las fechas que ya pasaron no se cargan y las obligaciones que ya existen no se tocan, así que puede cargarlo otra vez sin duplicar nada.' },
      { pagina: FIN, tab: 'ajustes', objetivo: '#sembrar-form label:has([name=responsable_id])', titulo: 'El responsable', escena: 'elegir', texto: 'La persona de Finanzas que recibe los avisos de cada obligación. Después se puede cambiar una por una.' },
      { pagina: FIN, tab: 'ajustes', objetivo: '#sembrar-form [type=submit]', titulo: 'Cargue', escena: 'tocar', tocar: true, texto: 'Toque «Cargar el año». Las obligaciones aparecen en el Calendario.' },
      { pagina: FIN, tab: 'ajustes', objetivo: '#revision-form', titulo: 'La revisión del contador', escena: 'revisar', roles: ['finanzas', 'gerencia'], texto: 'Cuando el contador compare las fechas con el calendario oficial, deje aquí la constancia: año, nombre del contador y la casilla. Hasta entonces las fechas salen "por confirmar".' },
      { pagina: FIN, tab: 'calendario', objetivo: '#ob-list', titulo: 'Listo: su calendario', escena: 'filtrar', texto: 'Aquí queda cada obligación con su fecha, su estado y cuántos días hábiles faltan. Los avisos salen solos a 15, 7, 3 y 1 día hábil.' },
    ],
  },
  {
    id: 'cuentas-origen',
    titulo: 'Autorizar cuentas y entidades',
    resumen: 'Desde qué cuentas de Ekosolv se paga y a qué entidades. El control no deja pagar fuera de esta lista.',
    icono: 'banco',
    roles: AUTORIZAN,
    pasos: [
      { pagina: FIN, tab: 'ajustes', objetivo: '#nueva-cuenta', titulo: 'Agregue una cuenta', escena: 'tocar', tocar: true, texto: 'Toque «+ Cuenta».' },
      { pagina: FIN, tab: 'ajustes', panel: 'aut-drawer', abrir: '#nueva-cuenta', objetivo: '#aut-form label:has([name=banco])', titulo: 'Banco y nombre corto', escena: 'escribir', ejemplo: 'Bancolombia', texto: 'El banco y un nombre que la reconozca todo el equipo, como "Corriente principal".' },
      { pagina: FIN, tab: 'ajustes', panel: 'aut-drawer', abrir: '#nueva-cuenta', objetivo: '#aut-form label:has([name=ultimos])', titulo: 'Solo los últimos 4 dígitos', escena: 'escribir', ejemplo: '4321', texto: 'El número completo no se guarda. Con los 4 últimos basta para que Finanzas compare en el banco.' },
      { pagina: FIN, tab: 'ajustes', panel: 'aut-drawer', abrir: '#nueva-cuenta', objetivo: '#aut-form [type=submit]', titulo: 'Guarde', escena: 'tocar', tocar: true, texto: 'Toque «Guardar». Desde ya se pueden preparar pagos desde esa cuenta.' },
      { pagina: FIN, tab: 'ajustes', objetivo: '#entidades', titulo: 'Las entidades', escena: 'revisar', texto: 'A quién se le pagan impuestos y con qué documento. Ya vienen la DIAN y Hacienda de Bogotá. Con «+ Entidad» agrega otra.' },
    ],
  },

  // ---------------------------------------------------------------- impuestos
  {
    id: 'llevar-obligacion',
    titulo: 'Llevar un impuesto hasta presentarlo',
    resumen: 'Abrir la obligación, subir cada soporte y pasarla de estado hasta el acuse de la entidad.',
    icono: 'impuesto',
    roles: PREPARAN,
    pasos: [
      { pagina: FIN, tab: 'calendario', objetivo: '#fin-kpis', titulo: 'Lo urgente primero', escena: 'filtrar', texto: 'Estas tarjetas cuentan lo vencido, lo que vence en 3 días hábiles y lo próximo. Al tocar una, la lista muestra solo esas obligaciones.' },
      { pagina: FIN, tab: 'calendario', objetivo: '#ob-list tbody tr', titulo: 'Abra una obligación', escena: 'tocar', tocar: true, texto: 'Toque la obligación que va a trabajar. Se abre su expediente a la derecha.' },
      { ...OB, objetivo: '#ob-cuerpo .fin-pasos', titulo: 'Los pasos y lo que exige cada uno', escena: 'avanzar', texto: 'Pendiente, borrador listo, revisado, aprobado, pagado y presentado. Cada paso pide un soporte: el panel no deja avanzar sin él.' },
      { ...OB, objetivo: '#ob-datos label:has([name=valor_borrador])', opcional: true, titulo: 'El valor del borrador', escena: 'escribir', ejemplo: '4.850.000', texto: 'Mientras está pendiente, escriba el valor que dio el borrador. El control antes de pagar compara el pago contra este valor.' },
      { ...OB, objetivo: '#sop-form', titulo: 'Suba el soporte', escena: 'subir', texto: 'Elija el tipo (ya viene el que sigue), el archivo, y toque «Subir soporte».' },
      { ...OB, objetivo: '#ob-cuerpo .fin-accion', titulo: 'Pase al siguiente estado', escena: 'tocar', tocar: true, texto: 'Con el soporte arriba, toque el botón «Pasar a...». Si algo falla, «Devolver un paso» pide el motivo y queda en el historial.' },
    ],
  },
  {
    id: 'preparar-pago-impuesto',
    titulo: 'Preparar el pago de un impuesto',
    resumen: 'Copiar los datos del recibo y enviarlos a Gerencia con el control antes de pagar.',
    icono: 'pago',
    roles: PREPARAN,
    pasos: [
      { pagina: FIN, tab: 'calendario', objetivo: '#ob-list tbody tr', titulo: 'Abra la obligación revisada', escena: 'tocar', tocar: true, texto: 'El pago se prepara desde una obligación en estado «Revisado». Tóquela para abrir su expediente.' },
      { ...OB, objetivo: '#ob-preparar', titulo: 'Preparar pago', escena: 'tocar', tocar: true, comoLlegar: 'Abra una obligación en estado «Revisado»: ahí aparece el botón.', texto: 'Toque «Preparar pago». Aparece el formulario debajo.' },
      { ...OB, objetivo: '#prep-form label:has([name=valor])', comoLlegar: 'Toque «Preparar pago» en una obligación revisada.', titulo: 'El valor', escena: 'escribir', ejemplo: '4.850.000', texto: 'Ya viene el del borrador. Si el recibo dice otra cosa, el control lo marca antes de que llegue a Gerencia.' },
      { ...OB, objetivo: '#prep-form label:has([name=referencia])', comoLlegar: 'Toque «Preparar pago» en una obligación revisada.', titulo: 'La referencia del recibo', escena: 'escribir', ejemplo: '4907012345678', texto: 'Copie el número del recibo 490 o del formulario que generó en el portal.' },
      { ...OB, objetivo: '#prep-form label:has([name=cuenta_id])', comoLlegar: 'Toque «Preparar pago» en una obligación revisada.', titulo: 'Desde qué cuenta', escena: 'elegir', texto: 'Solo aparecen las cuentas autorizadas por Gerencia en Ajustes.' },
      { ...OB, objetivo: '#prep-form [type=submit]', comoLlegar: 'Toque «Preparar pago» en una obligación revisada.', titulo: 'Envíe a Gerencia', escena: 'revisar', tocar: true, texto: 'Toque «Revisar y enviar a Gerencia». Si el control encuentra algo, se lo muestra y no envía nada.' },
    ],
  },
  {
    id: 'aprobar-pago-impuesto',
    titulo: 'Aprobar el pago de un impuesto',
    resumen: 'Revisar el control antes de pagar y dar el visto bueno, o devolverlo con el motivo.',
    icono: 'escudo',
    roles: ['gerencia'],
    pasos: [
      { pagina: FIN, tab: 'pagos', objetivo: '#pago-chips', titulo: 'Lo que espera su aprobación', escena: 'filtrar', texto: '«Por aprobar» muestra los pagos que preparó Finanzas. También le llega un correo con el enlace directo.' },
      { pagina: FIN, tab: 'pagos', objetivo: '#pago-list tbody tr', titulo: 'Abra el pago', escena: 'tocar', tocar: true, texto: 'Toque el pago para ver sus datos y el control.' },
      { ...PAGO, objetivo: '#pago-cuerpo .fin-chequeos', titulo: 'El control antes de pagar', escena: 'revisar', texto: 'Que no esté pagado ya, que el valor sea el del borrador, que la entidad, la referencia y la cuenta estén autorizadas. Un punto rojo dice qué falla.' },
      { ...PAGO, objetivo: '#pago-aprobar', comoLlegar: 'Abra un pago «Por aprobar» que haya preparado otra persona.', titulo: 'Apruebe o devuelva', escena: 'aprobar', tocar: true, texto: 'Con todo en verde, toque «Aprobar el pago» y Finanzas recibe el aviso para pagar. Si algo no cuadra, «Devolver a Finanzas» con el motivo.' },
    ],
  },
  {
    id: 'pagar-impuesto',
    titulo: 'Pagar un impuesto aprobado',
    resumen: 'Pagar en el portal comparando con la lista de verificación, subir el comprobante y registrar.',
    icono: 'banco',
    roles: PREPARAN,
    pasos: [
      { pagina: FIN, tab: 'pagos', objetivo: '#pago-chips [data-chip=aprobado]', titulo: 'Los aprobados', escena: 'filtrar', tocar: true, texto: 'Toque «Por pagar»: son los pagos con visto bueno de Gerencia.' },
      { pagina: FIN, tab: 'pagos', objetivo: '#pago-list tbody tr', titulo: 'Abra el pago', escena: 'tocar', tocar: true, texto: 'Toque el pago que va a hacer.' },
      { ...PAGO, objetivo: '#verif-form .fin-verif-grupo', comoLlegar: 'Abra un pago aprobado: ahí aparece la lista.', titulo: 'Pague comparando', escena: 'revisar', texto: 'Pague en el portal y en el banco como siempre. En cada pantalla compare con estos datos y marque. Si algo no coincide, no confirme.' },
      { ...PAGO, objetivo: '#comp-archivo', opcional: true, titulo: 'El comprobante', escena: 'subir', texto: 'Elija el comprobante que dio el banco y toque «Subir comprobante».' },
      { ...PAGO, objetivo: '#verif-form [type=submit]', comoLlegar: 'Abra un pago aprobado: ahí aparece la lista.', titulo: 'Registre el pago', escena: 'tocar', tocar: true, texto: 'Con todo marcado y el comprobante arriba, toque «Registrar el pago». Después suba el acuse en el expediente para cerrar la obligación.' },
    ],
  },
  {
    id: 'leer-documento',
    titulo: 'Leer un documento con IA',
    resumen: 'Subir una declaración, un recibo o un requerimiento y ver qué datos no coinciden.',
    icono: 'documento',
    roles: PREPARAN,
    pasos: [
      { pagina: FIN, tab: 'documentos', objetivo: '#doc-form label:has([name=archivo])', titulo: 'El archivo', escena: 'subir', texto: 'PDF, PNG o JPG de hasta 4 MB: una declaración, un recibo de pago, un comprobante o un requerimiento de la DIAN o de Hacienda.' },
      { pagina: FIN, tab: 'documentos', objetivo: '#doc-form label:has([name=obligacion_id])', titulo: 'La obligación', escena: 'elegir', texto: 'Si es de una obligación del calendario, elíjala: así compara los datos con lo esperado. Si es un requerimiento nuevo, deje "Ninguna".' },
      { pagina: FIN, tab: 'documentos', objetivo: '#doc-form [type=submit]', titulo: 'Léalo', escena: 'leer', tocar: true, texto: 'Toque «Leer documento». En unos segundos ve lo que extrajo y las diferencias marcadas. En un requerimiento calcula el plazo y crea la alerta.' },
      { pagina: FIN, tab: 'documentos', objetivo: '#doc-list', titulo: 'Revise siempre', escena: 'revisar', texto: 'La lectura es una ayuda: compare lo marcado con el documento original antes de actuar.' },
    ],
  },

  // ---------------------------------------------------------------- proveedores
  {
    id: 'crear-proveedor',
    titulo: 'Crear un proveedor y su cuenta',
    resumen: 'La ficha con el teléfono de confirmación y la cuenta bancaria con su certificado.',
    icono: 'proveedor',
    roles: TODOS,
    pasos: [
      { pagina: FIN, tab: 'ppagos', objetivo: '#pp-nuevo-prov', titulo: 'Nuevo proveedor', escena: 'tocar', tocar: true, texto: 'Toque «+ Proveedor».' },
      { pagina: FIN, tab: 'ppagos', panel: 'pn-drawer', abrir: '#pp-nuevo-prov', objetivo: '#pn-form label:has([name=nit])', titulo: 'NIT y nombre', escena: 'escribir', ejemplo: '901222333', texto: 'El NIT sin dígito de verificación y la razón social como sale en el RUT.' },
      { pagina: FIN, tab: 'ppagos', panel: 'pn-drawer', abrir: '#pp-nuevo-prov', objetivo: '#pn-form label:has([name=telefono])', titulo: 'El teléfono de confirmación', escena: 'llamar', texto: 'Un número que Ekosolv ya conozca (contrato, RUT o cámara de comercio). Es al que se llama si algún día piden cambiar la cuenta. Después solo lo cambia Gerencia.' },
      { pagina: FIN, tab: 'ppagos', panel: 'pn-drawer', abrir: '#pp-nuevo-prov', objetivo: '#pn-form [type=submit]', titulo: 'Cree el proveedor', escena: 'tocar', tocar: true, texto: 'Toque «Crear proveedor». Se abre su ficha.' },
      { ...PROV, objetivo: '#cta-form', roles: PREPARAN, comoLlegar: 'Abra el proveedor que acaba de crear.', titulo: 'Cargue la cuenta', escena: 'escribir', ejemplo: '01234567890', texto: 'Banco, tipo, número y titular, copiados del certificado bancario. Si el titular no es el proveedor, el panel pide explicar por qué.' },
      { ...PROV, objetivo: '#cta-form label:has([name=archivo])', roles: PREPARAN, comoLlegar: 'Abra el proveedor que acaba de crear.', titulo: 'El certificado bancario', escena: 'subir', texto: 'Es obligatorio: Gerencia lo compara con lo que usted escribió antes de verificar la cuenta.' },
      { ...PROV, objetivo: '#cta-form [type=submit]', roles: PREPARAN, comoLlegar: 'Abra el proveedor que acaba de crear.', titulo: 'Envíe a Gerencia', escena: 'correo', tocar: true, texto: 'Toque «Enviar a Gerencia para verificar». Hasta que la verifiquen, no se le puede pagar.' },
    ],
  },
  {
    id: 'cambiar-cuenta',
    titulo: 'Cambiar la cuenta de un proveedor',
    resumen: 'El cambio que más se usa para estafar: con llamada al teléfono de la ficha y nueva verificación.',
    icono: 'cuenta',
    roles: PREPARAN,
    pasos: [
      { pagina: FIN, tab: 'ppagos', objetivo: '#pv-list tbody tr', titulo: 'Abra el proveedor', escena: 'tocar', tocar: true, texto: 'Toque el proveedor en «Proveedores y cuentas».' },
      { ...PROV, objetivo: '#cta-form .fin-aviso', comoLlegar: 'Abra un proveedor que ya tenga una cuenta verificada.', titulo: 'Primero, llame', escena: 'llamar', texto: 'Si el cambio llegó por correo o mensaje, llame al teléfono de la ficha, nunca al que venga en el mensaje, y confirme que el proveedor de verdad lo pidió.' },
      { ...PROV, objetivo: '#cta-form fieldset', comoLlegar: 'Abra un proveedor que ya tenga una cuenta verificada.', titulo: 'Deje la constancia', escena: 'escribir', ejemplo: 'Ana Gómez, tesorería', texto: 'La fecha de la llamada y con quién habló. El teléfono ya viene de la ficha y no se puede cambiar aquí.' },
      { ...PROV, objetivo: '#cta-form label:has([name=archivo])', comoLlegar: 'Abra un proveedor que ya tenga una cuenta verificada.', titulo: 'Los datos y el certificado nuevos', escena: 'subir', texto: 'Llene la cuenta nueva y suba su certificado. Mientras Gerencia no la verifique, los pagos siguen yendo a la anterior.' },
      { ...PROV, objetivo: '#cta-form [type=submit]', comoLlegar: 'Abra un proveedor que ya tenga una cuenta verificada.', titulo: 'Envíe a Gerencia', escena: 'correo', tocar: true, texto: 'Toque «Enviar a Gerencia para verificar». Al verificarla, la anterior queda reemplazada y los pagos aprobados a ella se bloquean.' },
    ],
  },
  {
    id: 'verificar-cuenta',
    titulo: 'Verificar la cuenta de un proveedor',
    resumen: 'Comparar con el certificado bancario antes de que se le pueda pagar.',
    icono: 'escudo',
    roles: ['gerencia'],
    pasos: [
      { pagina: FIN, tab: 'ppagos', objetivo: '#pv-chips [data-chip=porverificar]', comoLlegar: 'Ahora no hay cuentas esperando su revisión.', tocar: true, titulo: 'Cuentas por verificar', escena: 'filtrar', texto: 'Toque «Cuenta por verificar»: quedan solo los proveedores que esperan su revisión. También le llega un correo con el enlace.' },
      { pagina: FIN, tab: 'ppagos', objetivo: '#pv-list tbody tr', titulo: 'Abra el proveedor', escena: 'tocar', tocar: true, texto: 'Toque el proveedor para ver la cuenta.' },
      { ...PROV, objetivo: '#pv-cuerpo .fin-pp-cuenta.por_verificar dl', comoLlegar: 'Abra un proveedor con una cuenta «Por verificar».', titulo: 'Abra el certificado', escena: 'leer', texto: 'Toque el certificado y compare el banco, el número y el titular con lo que cargó Finanzas. Si es un cambio, revise también la llamada.' },
      { ...PROV, objetivo: '#pv-cuerpo .fin-pp-cuenta.por_verificar .fin-chequeos', comoLlegar: 'Abra un proveedor con una cuenta «Por verificar».', titulo: 'Lo que ya revisó el panel', escena: 'revisar', texto: 'Que tenga certificado, que el titular sea el proveedor y que usted no sea quien la cargó.' },
      { ...PROV, objetivo: '#pv-cuerpo [data-verificar]', comoLlegar: 'Abra un proveedor con una cuenta «Por verificar».', titulo: 'Verifique o rechace', escena: 'aprobar', tocar: true, texto: 'Marque la casilla de que comparó el certificado y toque «Verificar la cuenta». Si algo no coincide, «Rechazar» con el motivo.' },
    ],
  },
  {
    id: 'preparar-pago-proveedor',
    titulo: 'Preparar un pago a proveedor',
    resumen: 'Factura, valor y cuenta de origen. Sobre el tope, además la factura adjunta y Siigo.',
    icono: 'pago',
    roles: PREPARAN,
    pasos: [
      { pagina: FIN, tab: 'ppagos', objetivo: '#pp-tope', titulo: 'El tope', escena: 'tope', texto: 'Gerencia aprueba todos los pagos. Por encima de este valor, el pago debe llevar además la factura adjunta y la verificación en Siigo.' },
      { pagina: FIN, tab: 'ppagos', objetivo: '#pp-nuevo-pago', titulo: 'Preparar pago', escena: 'tocar', tocar: true, texto: 'Toque «+ Preparar pago».' },
      { pagina: FIN, tab: 'ppagos', panel: 'pn-drawer', abrir: '#pp-nuevo-pago', objetivo: '#pn-form label:has([name=proveedor_id])', titulo: 'El proveedor', escena: 'elegir', texto: 'Solo aparecen los que tienen una cuenta verificada. Debajo ve a qué cuenta se le va a pagar.' },
      { pagina: FIN, tab: 'ppagos', panel: 'pn-drawer', abrir: '#pp-nuevo-pago', objetivo: '#pn-form label:has([name=factura])', titulo: 'Factura y valor', escena: 'escribir', ejemplo: 'FE-1234', texto: 'El número de la factura del proveedor y el valor. El panel no deja meter la misma factura en dos pagos.' },
      { pagina: FIN, tab: 'ppagos', panel: 'pn-drawer', abrir: '#pp-nuevo-pago', objetivo: '#pn-form label:has([name=cuenta_origen_id])', titulo: 'Desde qué cuenta', escena: 'elegir', texto: 'Una de las cuentas de origen autorizadas en Ajustes.' },
      { pagina: FIN, tab: 'ppagos', panel: 'pn-drawer', abrir: '#pp-nuevo-pago', objetivo: '#pn-form label:has([name=archivo])', titulo: 'La factura', escena: 'subir', texto: 'Opcional bajo el tope, obligatoria por encima. Si Siigo no está conectado, sobre el tope aparece una casilla para dejar constancia de que lo revisó a mano.' },
      { pagina: FIN, tab: 'ppagos', panel: 'pn-drawer', abrir: '#pp-nuevo-pago', objetivo: '#pn-form [type=submit]', titulo: 'Envíe a Gerencia', escena: 'revisar', tocar: true, texto: 'Toque «Revisar y enviar a Gerencia». Si el control encuentra algo, se lo muestra y no envía nada.' },
    ],
  },
  {
    id: 'aprobar-pago-proveedor',
    titulo: 'Aprobar un pago a proveedor',
    resumen: 'Revisar la cuenta destino, la factura y el control, y dar el visto bueno.',
    icono: 'escudo',
    roles: ['gerencia'],
    pasos: [
      { pagina: FIN, tab: 'ppagos', objetivo: '#pp-chips', titulo: 'Lo que espera su aprobación', escena: 'filtrar', texto: '«Por aprobar» muestra los pagos que preparó Finanzas.' },
      { pagina: FIN, tab: 'ppagos', objetivo: '#pp-list tbody tr', titulo: 'Abra el pago', escena: 'tocar', tocar: true, texto: 'Toque el pago para ver la cuenta destino, la factura y el control.' },
      { ...PPAGO, objetivo: '#pp-cuerpo .fin-chequeos', titulo: 'El control', escena: 'revisar', texto: 'Cuenta verificada del proveedor, factura no repetida, cuenta de origen autorizada y, sobre el tope, factura adjunta y Siigo. Un punto rojo dice qué falla.' },
      { ...PPAGO, objetivo: '#ppa-aprobar', comoLlegar: 'Abra un pago «Por aprobar».', titulo: 'Apruebe o devuelva', escena: 'aprobar', tocar: true, texto: 'Toque «Aprobar el pago» y Finanzas recibe el aviso. Si algo no cuadra, devuélvalo con el motivo.' },
    ],
  },
  {
    id: 'pagar-proveedor',
    titulo: 'Pagar a un proveedor',
    resumen: 'Pagar en el banco con la lista de verificación, subir el comprobante y registrar.',
    icono: 'banco',
    roles: PREPARAN,
    pasos: [
      { pagina: FIN, tab: 'ppagos', objetivo: '#pp-chips [data-chip=aprobado]', titulo: 'Los aprobados', escena: 'filtrar', tocar: true, texto: 'Toque «Por pagar»: son los pagos con visto bueno de Gerencia.' },
      { pagina: FIN, tab: 'ppagos', objetivo: '#pp-list tbody tr', titulo: 'Abra el pago', escena: 'tocar', tocar: true, texto: 'Toque el pago que va a hacer.' },
      { ...PPAGO, objetivo: '#ppv-form', comoLlegar: 'Abra un pago aprobado: ahí aparece la lista.', titulo: 'Pague comparando', escena: 'revisar', texto: 'Pague en el banco. Antes de confirmar, compare la cuenta de origen, el número completo de la cuenta destino, el titular y el valor, y marque cada uno.' },
      { ...PPAGO, objetivo: '#ppv-form .fin-subir-sop', opcional: true, titulo: 'El comprobante', escena: 'subir', texto: 'Suba el comprobante que dio el banco.' },
      { ...PPAGO, objetivo: '#ppv-form [type=submit]', comoLlegar: 'Abra un pago aprobado: ahí aparece la lista.', titulo: 'Registre el pago', escena: 'tocar', tocar: true, texto: 'Toque «Registrar el pago». Queda en el historial del proveedor con el comprobante, y el proveedor recibe un correo con el valor, la factura y el comprobante.' },
    ],
  },
  {
    id: 'archivo-banco',
    titulo: 'Armar el archivo de pagos para el banco',
    resumen: 'Con los pagos aprobados, el Excel para el Conversor PAB de Bancolombia, en vez de pagar uno por uno.',
    icono: 'banco',
    roles: PREPARAN,
    pasos: [
      { pagina: FIN, tab: 'ppagos', objetivo: '#ab-nuevo', titulo: 'Armar archivo', escena: 'tocar', tocar: true, texto: 'En la tarjeta Archivo para el banco, toque «Armar archivo». Solo entran pagos que Gerencia ya aprobó.' },
      { ...ARCHIVO, objetivo: '#ab-form label:has([name=cuenta_origen_id])', titulo: 'La cuenta de origen', escena: 'elegir', texto: 'Elija de qué cuenta sale la plata. Por ahora solo Bancolombia: el formato de Banco de Bogotá no es público.' },
      { ...ARCHIVO, objetivo: '#ab-form label:has([name=cuenta_completa])', titulo: 'El número completo', escena: 'escribir', ejemplo: '00123457788', texto: 'Escriba el número completo de esa cuenta. No se guarda, y debe terminar en los últimos 4 dígitos registrados.' },
      { ...ARCHIVO, objetivo: '#ab-pagos', comoLlegar: 'Elija una cuenta con pagos aprobados.', titulo: 'Los pagos', escena: 'revisar', texto: 'Desmarque los que no van. Los que no se pueden incluir dicen por qué, por ejemplo una cuenta destino que ya no está verificada.' },
      { ...ARCHIVO, objetivo: '#ab-form [type=submit]', titulo: 'Arme y descargue', escena: 'tocar', tocar: true, texto: 'Toque «Armar y descargar». Pase el Excel por el Conversor PAB de Bancolombia, súbalo a la Sucursal Virtual y autorícelo con su token.' },
      { pagina: FIN, tab: 'ppagos', objetivo: '#ab-list', titulo: 'Después de pagar', escena: 'leer', texto: 'El archivo queda aquí. Cuando el banco pague, registre cada pago con su comprobante, como siempre. Si algo cambió, anule el archivo y arme otro.' },
    ],
  },
  {
    id: 'tope-proveedores',
    titulo: 'Cambiar el tope de pagos a proveedores',
    resumen: 'Desde qué valor un pago exige factura adjunta y verificación en Siigo.',
    icono: 'tope',
    roles: AUTORIZAN,
    pasos: [
      { pagina: FIN, tab: 'ppagos', objetivo: '#pp-tope', titulo: 'El tope de hoy', escena: 'tope', texto: 'Gerencia aprueba todos los pagos. Por encima del tope, además, el pago debe llevar la factura y la verificación en Siigo.' },
      { pagina: FIN, tab: 'ppagos', objetivo: '#pp-tope-editar', titulo: 'Cámbielo', escena: 'tocar', tocar: true, texto: 'Toque «Cambiar».' },
      { pagina: FIN, tab: 'ppagos', objetivo: '#pp-tope-form label', comoLlegar: 'Toque «Cambiar» junto al tope.', titulo: 'El valor nuevo', escena: 'escribir', ejemplo: '10.000.000', texto: 'En pesos, sin puntos. Con 0 no hay tope: ningún pago exige factura ni Siigo.' },
      { pagina: FIN, tab: 'ppagos', objetivo: '#pp-tope-form .btn-primary', comoLlegar: 'Toque «Cambiar» junto al tope.', titulo: 'Guarde', escena: 'tocar', tocar: true, texto: 'Toque «Guardar». Aplica a los pagos que se preparen desde ahora y queda en la bitácora.' },
    ],
  },

  // ---------------------------------------------------------------- Siigo y resúmenes
  {
    id: 'verificar-siigo',
    titulo: 'Verificar un pago en Siigo',
    resumen: 'Antes de pagar, revisar en Siigo que la factura esté una sola vez y tenga saldo.',
    icono: 'siigo',
    roles: TODOS,
    pasos: [
      { pagina: FIN, tab: 'proveedores', objetivo: '#sg-estado', titulo: 'Siigo conectado', escena: 'leer', texto: 'Aquí ve si Siigo está conectado. Sin conexión, la verificación no aparece y la guía salta esos pasos. El panel solo lee: no registra ni paga nada en Siigo.' },
      { pagina: FIN, tab: 'proveedores', objetivo: '#sg-verificar', opcional: true, titulo: 'Proveedor, factura y valor', escena: 'escribir', ejemplo: 'FE-1234', texto: 'Escriba el NIT del proveedor, el número de la factura y el valor que va a pagar.' },
      { pagina: FIN, tab: 'proveedores', objetivo: '#sg-verificar [type=submit]', opcional: true, titulo: 'Verifique', escena: 'revisar', tocar: true, texto: 'Toque «Verificar en Siigo». Revisa que la factura esté registrada una vez, que tenga saldo, que el valor no lo supere y que no haya un pago igual reciente.' },
      { pagina: FIN, tab: 'proveedores', objetivo: '#sg-alertas', titulo: 'Las alertas', escena: 'filtrar', texto: 'Facturas registradas dos veces, pagos repetidos y lo vencido. Primero lo que puede ser un pago doble.' },
    ],
  },
  // ---------------------------------------------------------------- control y cierre
  {
    id: 'recibir-factura',
    titulo: 'Cargar una factura recibida',
    resumen: 'Subir el XML o el ZIP de la factura electrónica, revisar las alertas y marcarla cuando esté en Books y Siigo.',
    icono: 'documento',
    roles: PREPARAN,
    pasos: [
      { pagina: FIN, tab: 'recibidas', objetivo: '#rc-form label:has([name=archivo])', titulo: 'El archivo de la factura', escena: 'subir', texto: 'Elija el XML o el ZIP que llegó con la factura electrónica. Un ZIP puede traer varias. Se lee sin IA, directo del XML.' },
      { pagina: FIN, tab: 'recibidas', objetivo: '#rc-form [type=submit]', titulo: 'Cárguela', escena: 'tocar', tocar: true, texto: 'Toque «Cargar». El panel avisa si la factura está repetida, si no es para Ekosolv o si la DIAN no la validó.' },
      { pagina: FIN, tab: 'recibidas', objetivo: '#rc-list', titulo: 'Las pendientes', escena: 'filtrar', texto: 'Aquí quedan las facturas por registrar, con las que vencen pronto primero. Toque una para ver su detalle.' },
      { pagina: FIN, tab: 'recibidas', panel: 'rc-drawer', abrir: '#rc-list tbody tr', comoLlegar: 'Todavía no hay facturas cargadas: cargue una primero.', objetivo: '#rc-cuerpo', titulo: 'Revise y marque', escena: 'revisar', texto: 'Revise los datos y las alertas. Cuando la factura esté registrada en Books y en Siigo, márquela como registrada.' },
    ],
  },
  {
    id: 'cruzar-dian',
    titulo: 'Cruzar el listado de la DIAN con Siigo',
    resumen: 'Subir cada mes el listado de la DIAN y llevar cada diferencia en la bitácora hasta resolverla.',
    icono: 'impuesto',
    roles: TODOS,
    pasos: [
      { pagina: FIN, tab: 'dian', objetivo: '#dn-form label:has([name=archivo])', roles: PREPARAN, titulo: 'El listado de la DIAN', escena: 'subir', texto: 'Descargue del portal de facturación de la DIAN el Excel de documentos emitidos y recibidos del mes y elíjalo aquí. El panel nunca entra a la DIAN.' },
      { pagina: FIN, tab: 'dian', objetivo: '#dn-form [type=submit]', roles: PREPARAN, titulo: 'Súbalo', escena: 'tocar', tocar: true, texto: 'Toque «Subir y cruzar». Se cruza con las ventas, notas crédito y compras de Siigo.' },
      { pagina: FIN, tab: 'dian', objetivo: '#dn-antes', titulo: 'Antes de presentar', escena: 'leer', texto: 'Las obligaciones de los próximos 30 días junto a las diferencias abiertas de cada mes. Mejor resolverlas antes de declarar.' },
      { pagina: FIN, tab: 'dian', objetivo: '#df-list', titulo: 'La bitácora', escena: 'filtrar', texto: 'Cada diferencia queda con su responsable y su estado. Ninguna se cierra sin escribir cómo se resolvió.' },
      { pagina: FIN, tab: 'dian', panel: 'df-drawer', abrir: '#df-list tbody tr', comoLlegar: 'No hay diferencias en la bitácora: el último cruce cuadró.', objetivo: '#df-cuerpo', titulo: 'Una diferencia', escena: 'revisar', texto: 'Aquí se ve el detalle, se cambia el estado y se deja el comentario. Gerencia puede comentar; Finanzas la resuelve.' },
    ],
  },
  {
    id: 'gastos-bancarios',
    titulo: 'Gastos bancarios del mes',
    resumen: 'Subir el extracto y ver cuánto se fue en 4x1000, comisiones y cuota de manejo.',
    icono: 'banco',
    roles: TODOS,
    pasos: [
      { pagina: FIN, tab: 'gastos', objetivo: '#gx-form label:has([name=banco])', roles: PREPARAN, titulo: 'Banco y cuenta', escena: 'elegir', texto: 'Elija el banco y escriba los últimos 4 dígitos de la cuenta del extracto.' },
      { pagina: FIN, tab: 'gastos', objetivo: '#gx-form label:has([name=archivo])', roles: PREPARAN, titulo: 'El extracto', escena: 'subir', texto: 'El Excel o CSV que descarga del portal empresarial del banco.' },
      { pagina: FIN, tab: 'gastos', objetivo: '#gx-form [type=submit]', roles: PREPARAN, titulo: 'Revíselo', escena: 'tocar', tocar: true, texto: 'Toque «Revisar el extracto». Primero ve qué se leyó; nada se guarda hasta que lo confirme.' },
      { pagina: FIN, tab: 'gastos', objetivo: '#gs-totales', titulo: 'Los totales', escena: 'leer', texto: 'Lo que se fue en gastos bancarios en el mes, por tipo, y el acumulado del año.' },
      { pagina: FIN, tab: 'gastos', objetivo: '#gr-list', roles: AUTORIZAN, titulo: 'Las reglas', escena: 'revisar', texto: 'Así se reconoce cada gasto en la descripción del extracto. Si aparece una salida sin clasificar que es un gasto bancario, Finanzas puede crear una regla.' },
    ],
  },
  {
    id: 'provisiones',
    titulo: 'Provisiones y caja',
    resumen: 'Cuánto se le debe hoy al equipo en prima, cesantías y vacaciones, y si la caja alcanza.',
    icono: 'cuenta',
    roles: TODOS,
    pasos: [
      { pagina: FIN, tab: 'provisiones', objetivo: '#pv2-kpis', roles: AUTORIZAN, titulo: 'El resumen', escena: 'leer', texto: 'La provisión del mes, los aportes, lo causado sin pagar y la caja que queda después de los compromisos.' },
      { pagina: FIN, tab: 'provisiones', objetivo: '#pv2-caja', titulo: '¿Alcanza la caja?', escena: 'revisar', texto: 'El saldo en bancos contra lo causado con los trabajadores y los pagos ya comprometidos. Finanzas registra el saldo.' },
      { pagina: FIN, tab: 'provisiones', objetivo: '#pv2-proximos', titulo: 'Los próximos pagos', escena: 'leer', texto: 'Prima, intereses y cesantías de los próximos 75 días, con el valor causado a hoy.' },
      { pagina: FIN, tab: 'provisiones', objetivo: '#pv2-param', roles: AUTORIZAN, titulo: 'Los parámetros', escena: 'revisar', texto: 'Salario mínimo, auxilio de transporte y aportes. Confírmelos con la contadora cada año. La nómina se sigue liquidando en Siigo Nómina.' },
    ],
  },
  {
    id: 'books-siigo',
    titulo: 'Cruzar Books con Siigo',
    resumen: 'Ver lo que falta registrar en Siigo, lo que no cuadra y lo registrado distinto a lo de siempre.',
    icono: 'siigo',
    roles: TODOS,
    pasos: [
      { pagina: FIN, tab: 'bookssiigo', objetivo: '#bs-form label:has([name=desde])', titulo: 'El periodo', escena: 'elegir', texto: 'Elija desde y hasta qué fecha cruzar. Máximo seis meses de una vez.' },
      { pagina: FIN, tab: 'bookssiigo', objetivo: '#bs-form [type=submit]', titulo: 'Cruce', escena: 'tocar', tocar: true, texto: 'Toque «Cruzar Books y Siigo». Se consulta solo con este botón y no cambia nada en ninguno de los dos.' },
      { pagina: FIN, tab: 'bookssiigo', objetivo: '#bs-kpis', titulo: 'El resultado', escena: 'leer', texto: 'Cuántas facturas faltan en Siigo, cuántas no cuadran, cuáles están solo en Siigo y cuáles se registraron distinto.' },
      { pagina: FIN, tab: 'bookssiigo', objetivo: '#bs-list', titulo: 'Las diferencias', escena: 'filtrar', texto: 'Primero lo que falta registrar en Siigo, con los días que lleva. Use los filtros para ver solo un tipo.' },
      { pagina: FIN, tab: 'bookssiigo', objetivo: '#bs-novedades', titulo: 'Distinto a lo de siempre', escena: 'revisar', texto: 'Compras con otra cuenta, otras retenciones u otro centro de costo que las anteriores del mismo proveedor. Puede ser un error de registro.' },
      { pagina: FIN, tab: 'bookssiigo', objetivo: '#bs-correo label:has([name=correo])', titulo: 'La contadora', escena: 'correo', texto: 'Con su correo aquí, al terminar cada cruce le llega lo que debe revisar. Cada cosa se le avisa una sola vez.' },
    ],
  },
  {
    id: 'terceros-siigo',
    titulo: 'Crear en Siigo los terceros de Books',
    resumen: 'Ver quién falta en Siigo y crearlo después de revisar y aprobar la tarjeta.',
    icono: 'proveedor',
    roles: TODOS,
    pasos: [
      { pagina: FIN, tab: 'terceros', objetivo: '#tr-revisar', roles: PREPARAN, titulo: 'Revise', escena: 'tocar', tocar: true, texto: 'Toque «Revisar Books y Siigo». Compara los contactos de Books con los terceros de Siigo por NIT o cédula.' },
      { pagina: FIN, tab: 'terceros', objetivo: '#tr-kpis', titulo: 'El resultado', escena: 'leer', texto: 'Cuántos faltan en Siigo, cuántos tienen datos distintos y cuántos no tienen NIT en Books.' },
      { pagina: FIN, tab: 'terceros', objetivo: '#tr-faltan', titulo: 'Faltan en Siigo', escena: 'tocar', roles: PREPARAN, tocar: true, texto: 'Toque «Preparar» en el tercero que va a crear.' },
      { ...TERCERO, roles: PREPARAN, objetivo: '#tr-form label:has([name=ciudad])', titulo: 'Complete los datos', escena: 'escribir', ejemplo: '11001', texto: 'Revise lo que vino de Books. Siigo exige dirección y el código DANE de la ciudad: 11001 es Bogotá.' },
      { ...TERCERO, roles: PREPARAN, objetivo: '#tr-aprobar', titulo: 'Mire la tarjeta', escena: 'tocar', tocar: true, texto: 'Toque «Ver la tarjeta»: muestra lo que hay en Siigo y lo que quedaría. Si está bien, toque «Aprobar y crear en Siigo». Nada se envía antes.' },
      { pagina: FIN, tab: 'terceros', objetivo: '#tr-diferencias', titulo: 'Datos distintos', escena: 'revisar', texto: 'Terceros con otro nombre, correo o teléfono en Books y en Siigo. Solo se avisa: corríjalo donde corresponda.' },
    ],
  },
  {
    id: 'soportes-workdrive',
    titulo: 'Soportes en WorkDrive antes del cierre',
    resumen: 'Enlazar el soporte del banco de cada orden y cada pago, y ver qué falta antes de cerrar el mes.',
    icono: 'documento',
    roles: TODOS,
    pasos: [
      { pagina: FIN, tab: 'soportes', objetivo: '#wd-mes', titulo: 'El mes', escena: 'elegir', texto: 'Elija el mes que va a cerrar.' },
      { pagina: FIN, tab: 'soportes', objetivo: '#wd-traer', roles: PREPARAN, titulo: 'Las órdenes de Books', escena: 'tocar', tocar: true, texto: 'Toque «Traer órdenes de Books» para listar las órdenes de compra y de venta del mes. Los pagos a proveedores del panel aparecen solos.' },
      { pagina: FIN, tab: 'soportes', objetivo: '#wd-kpis', titulo: 'Lo que falta', escena: 'leer', texto: 'Cuántos documentos del mes tienen soporte, cuántos no y por cuánto valor.' },
      { pagina: FIN, tab: 'soportes', objetivo: '#wd-carpetas', roles: PREPARAN, titulo: 'La carpeta del mes', escena: 'tocar', texto: 'Un botón por banco abre la carpeta del mes en WorkDrive. Si no existe, el panel la crea.' },
      { pagina: FIN, tab: 'soportes', objetivo: '#wd-list', titulo: 'Enlace cada soporte', escena: 'escribir', ejemplo: 'https://workdrive.zoho.com/file/...', texto: 'En WorkDrive, clic derecho sobre el soporte y «Copiar enlace». Péguelo en su fila y guarde.' },
    ],
  },
  {
    id: 'resumenes',
    titulo: 'Resúmenes, avisos y bitácora',
    resumen: 'El resumen del lunes, el del mes, los avisos enviados y quién hizo qué.',
    icono: 'correo',
    roles: TODOS,
    pasos: [
      { pagina: FIN, tab: 'resumenes', objetivo: '#res-semanal', titulo: 'El resumen del lunes', escena: 'correo', texto: 'Cada lunes a las 7:00 a. m. llega a Finanzas y a Gerencia lo que vence en dos semanas y lo atrasado. Aquí ve el último.' },
      { pagina: FIN, tab: 'resumenes', objetivo: '[data-resumen=semanal]', titulo: 'Enviarlo ya', escena: 'tocar', tocar: true, texto: '«Enviar ahora» lo manda en este momento, por ejemplo después de cargar el calendario.' },
      { pagina: FIN, tab: 'resumenes', objetivo: '#res-avisos', titulo: 'Los avisos enviados', escena: 'correo', texto: 'Cada aviso de vencimiento a 15, 7, 3 y 1 día hábil. Los marcados con Gerencia son los escalados.' },
      { pagina: FIN, tab: 'resumenes', objetivo: '#res-bitacora', titulo: 'La bitácora', escena: 'revisar', texto: 'Quién hizo qué y cuándo: cada soporte, aprobación, pago y cambio de ajustes.' },
    ],
  },
]

/** Las guías y los pasos que le tocan a un rol. */
export function guiasPara(rol: string): Guia[] {
  return GUIAS.filter((g) => g.roles.includes(rol as RolGuia)).map((g) => ({
    ...g,
    pasos: g.pasos.filter((p) => !p.roles || p.roles.includes(rol as RolGuia)),
  }))
}
