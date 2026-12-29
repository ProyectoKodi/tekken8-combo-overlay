/**
 * Utilidades puras de SHA-256.
 *
 * Usa globalThis.crypto.subtle, disponible tanto en el navegador (WebView2)
 * como en Node 18+ sin flags. No requiere dependencias externas.
 *
 * Funciones exportadas:
 *   sha256Hex(data)       — devuelve el hex SHA-256 en mayúsculas
 *   compareHashes(a, b)   — comparación insensible a mayúsculas y espacios
 */

/**
 * Calcula el SHA-256 de un ArrayBuffer o Uint8Array y lo devuelve como
 * cadena hexadecimal en mayúsculas (64 caracteres).
 */
export async function sha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  let buffer: ArrayBuffer
  if (data instanceof Uint8Array) {
    // Usa slice para obtener exactamente los bytes del Uint8Array,
    // evitando pasar el buffer subyacente completo cuando byteOffset != 0
    // (habitual en Node.js con buffers pooled de TextEncoder.encode).
    buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer
  } else {
    buffer = data
  }
  const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer)
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()
}

/**
 * Compara dos hashes SHA-256 ignorando mayúsculas/minúsculas y espacios
 * al inicio y al final.
 */
export function compareHashes(expected: string, actual: string): boolean {
  return expected.trim().toUpperCase() === actual.trim().toUpperCase()
}
