/**
 * F7.4.1-D1: normaliza el guardado de notas entre backend Tauri y Electron.
 *
 * - Tauri ejecuta `save_custom_note` con contrato `Result<(), String>`: en
 *   éxito `invoke` resuelve `null`/`undefined` y en error rechaza la promesa.
 * - Electron heredado resuelve `{ ok: true }` (o `{ ok: false }` en fallo).
 *
 * Cualquier valor distinto de un fallo explícito o un rechazo se considera
 * éxito; nunca se convierte un error real en éxito falso.
 */
export type NoteSaveOutcome =
  | { ok: true; note: string }
  | { ok: false; error: unknown }

function isLegacyFailure(result: unknown): boolean {
  if (result === false) return true
  if (typeof result === 'object' && result !== null && 'ok' in result) {
    return (result as { ok?: unknown }).ok === false
  }
  return false
}

export async function saveComboNote(
  save: (comboId: string, note: string) => Promise<unknown>,
  comboId: string,
  note: string,
): Promise<NoteSaveOutcome> {
  try {
    const result = await save(comboId, note)
    if (isLegacyFailure(result)) {
      return { ok: false, error: new Error('note save failed') }
    }
    // Rust guarda `note.trim()` y elimina la entrada si queda vacía.
    return { ok: true, note: note.trim() }
  } catch (error) {
    return { ok: false, error }
  }
}

/** Refleja en la tarjeta la nota efectivamente guardada (misma regla que Rust). */
export function applySavedNote(combo: { customNote?: string }, note: string): string {
  combo.customNote = note
  return note
}
