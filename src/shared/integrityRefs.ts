/**
 * V3.11 — Referencias de integridad SHA-256 de los artefactos oficiales.
 *
 * Procedencia: `MANIFEST_SHA256_4.0.0.txt` (raíz del repositorio) y
 * `DISTRIBUCION_4.0.0.md`. Ambos apuntan al build del 2026-12-26 (F7.4.1),
 * el único conjunto de artefactos presente en src-tauri/target/release.
 *
 * Las referencias antiguas (B86DBE75… NSIS, EC5CE464… MSI, del 2026-12-20)
 * corresponden a artefactos que ya no existen y no se reconocen.
 * shortcut: solo NSIS y MSI activos; actualizar esta lista en cada release.
 */

export interface IntegrityRef {
  /** Identificador corto del artefacto (clave de locale settings.integrity_artifact_<id>). */
  id: 'nsis' | 'msi'
  /** Nombre de archivo del artefacto oficial. */
  filename: string
  /** SHA-256 oficial en mayúsculas. */
  sha256: string
}

export const INTEGRITY_REFS_4_0_0: IntegrityRef[] = [
  {
    id: 'nsis',
    filename: 'Tekken 8 Combo Overlay_4.0.0_x64-setup.exe',
    sha256: 'D59E6C86AE7B3D5E284C776A6E4A1E21E2DCC3BF9B1FF97A969FBE846AB787CD',
  },
  {
    id: 'msi',
    filename: 'Tekken 8 Combo Overlay_4.0.0_x64_en-US.msi',
    sha256: '3A093772C7F2A60683732EA84FBE8F2EEA8481A63631D7EDBF6D16CF392E3E83',
  },
]

/**
 * Hash histórico del ejecutable interno. No coincide con el archivo en disco
 * a 2026-12-24 (el ejecutable fue recompilado después de redactar el
 * manifiesto). Se conserva como referencia documental; no se usa para
 * verificación activa.
 */
export const INTERNAL_EXE_HASH_HISTORICAL =
  '0987247676E962B4DA897C1FFF4FC698C3D5A1D66032E77D149625C358EE525F'

/** Normaliza un hash (recorta espacios y pasa a mayúsculas). */
export function normalizeHash(hash: string): string {
  return hash.trim().toUpperCase()
}

/**
 * Busca la referencia oficial cuyo SHA-256 coincide con el hash dado.
 * Devuelve undefined si no coincide con ningún artefacto conocido de 4.0.0.
 */
export function findByHash(hash: string): IntegrityRef | undefined {
  const normalized = normalizeHash(hash)
  return INTEGRITY_REFS_4_0_0.find((r) => r.sha256 === normalized)
}
