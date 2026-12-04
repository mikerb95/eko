// Autorización por rol de las escrituras del panel. GET (lectura) lo permite
// cualquier sesión; las escrituras se restringen por área.
//
// Vive aparte del middleware para que el asistente del panel
// (src/lib/asistente/permisos.ts) lea la misma tabla: si un rol pierde el
// permiso de escribir en un área, también pierde el de proponer cambios en
// ella desde el chat. Módulo PURO.

export const WRITE_RULES: ReadonlyArray<{ prefix: string; roles: readonly string[] }> = [
  { prefix: '/api/admin/users', roles: ['admin'] },
  { prefix: '/api/admin/recolecciones', roles: ['admin', 'operaciones', 'logistica'] },
  { prefix: '/api/admin/contactos', roles: ['admin', 'operaciones', 'consultor'] },
  { prefix: '/api/admin/posts', roles: ['admin', 'consultor'] },
  { prefix: '/api/admin/normativas', roles: ['admin', 'consultor'] },
  // Agente de cumplimiento: expedientes, actos, alertas y reglas. Los
  // consultores son quienes atienden las alertas.
  { prefix: '/api/admin/cumplimiento', roles: ['admin', 'consultor'] },
  // Diagnóstico de IA para la capacitación: abrir o cerrar la encuesta y
  // borrar respuestas. Las lecturas también se restringen dentro del endpoint.
  { prefix: '/api/admin/diagnostico', roles: ['admin'] },
  // Propuesta comercial en línea (/propuesta): publicar o retirar y borrar
  // preguntas. Las lecturas también se restringen dentro del endpoint.
  { prefix: '/api/admin/propuesta', roles: ['admin'] },
  // Talento humano: datos laborales y salariales. Las lecturas también se
  // restringen a admin (middleware y endpoint).
  { prefix: '/api/admin/talento', roles: ['admin'] },
  // Academia de IA: lecciones, sábados, entregas y certificados. Las lecturas
  // también se restringen a admin (middleware y endpoint).
  { prefix: '/api/admin/academia', roles: ['admin'] },
  // Finanzas: calendario tributario, soportes y control antes de pagar. Qué
  // puede hacer cada uno de estos roles (preparar, aprobar, configurar) lo
  // decide src/lib/finanzas/permisos.ts; las lecturas también se restringen.
  { prefix: '/api/admin/finanzas', roles: ['admin', 'finanzas', 'gerencia'] },
  // Control de conectores: registro de conectores de Claude por persona,
  // tareas y pruebas de integraciones. Las lecturas también se restringen.
  { prefix: '/api/admin/conectores', roles: ['admin', 'gerencia'] },
  // La sincronización con Zoho escribe en un sistema externo: solo admin.
  { prefix: '/api/admin/zoho', roles: ['admin'] },
  // El asistente: cualquier sesión puede preguntar y decidir sus propuestas.
  // Qué puede proponer cada rol lo decide src/lib/asistente/permisos.ts, y la
  // gestión de topes y el reporte de consumo se vuelven a restringir a admin
  // dentro de sus endpoints.
  { prefix: '/api/admin/asistente', roles: ['admin', 'operaciones', 'logistica', 'consultor', 'finanzas', 'lectura'] },
]

export function canWrite(pathname: string, role: string): boolean {
  const rule = WRITE_RULES.find((r) => pathname.startsWith(r.prefix))
  if (!rule) return role === 'admin'
  return rule.roles.includes(role)
}

/** Roles que pueden escribir bajo un prefijo, para quien necesite la lista. */
export function rolesQueEscriben(prefix: string): readonly string[] {
  return WRITE_RULES.find((r) => r.prefix === prefix)?.roles ?? ['admin']
}
