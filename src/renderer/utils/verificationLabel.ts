/** Clave i18n para el estado de verificación de un movimiento o ficha (valor guardado en español). */
const KEYS: Record<string, string> = {
  Verificado: 'ui.status_verified',
  'Fuente comunitaria': 'ui.status_community',
  Pendiente: 'ui.status_pending',
  Personal: 'ui.status_personal',
}

export function verificationKey(status: string): string {
  return KEYS[status] ?? status
}
