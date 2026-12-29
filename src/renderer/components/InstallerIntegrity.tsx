/**
 * V3.11 — Verificación local de integridad de instaladores.
 *
 * El usuario selecciona un archivo descargado; el hash SHA-256 se calcula
 * en el navegador (Web Crypto API, sin envío de datos) y se compara con los
 * hashes oficiales de los artefactos de la versión 4.0.0.
 *
 * Procedencia de los hashes: MANIFEST_SHA256_4.0.0.txt (raíz del repositorio).
 * No se afirma oficialidad del archivo; solo se indica si el hash coincide con
 * el publicado para esta versión.
 *
 * Limitación: solo cubre la versión 4.0.0. Las versiones futuras requerirán
 * publicar un manifiesto actualizado e incluirlo en esta lista.
 */
import { useRef, useState } from 'react'
import { useOverlayStore } from '../store/overlayStore'
import { sha256Hex } from '../../shared/sha256'
import { findByHash } from '../../shared/integrityRefs'

type IntegrityState = 'idle' | 'computing' | 'match' | 'mismatch' | 'error'

interface IntegrityResult {
  state: IntegrityState
  artifact?: string
  hash?: string
  errorMsg?: string
}

export default function InstallerIntegrity() {
  const t = useOverlayStore((s) => s.t)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [result, setResult] = useState<IntegrityResult>({ state: 'idle' })

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return

    setResult({ state: 'computing' })

    try {
      const buffer = await file.arrayBuffer()
      const hash = await sha256Hex(buffer)
      const ref = findByHash(hash)

      if (ref) {
        const artifactKey = `settings.integrity_artifact_${ref.id}` as const
        setResult({
          state: 'match',
          artifact: t(artifactKey),
          hash,
        })
      } else {
        setResult({ state: 'mismatch', hash })
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setResult({ state: 'error', errorMsg: msg })
    } finally {
      // Reset input so el mismo archivo puede seleccionarse de nuevo
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
    }
  }

  const isComputing = result.state === 'computing'

  return (
    <div className="mt-2 pt-2 border-t border-white/10">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] text-white/70">
          🔍 {t('settings.integrity_title')}
        </span>
        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={isComputing}
          className="rounded px-2 py-0.5 text-[10px] font-medium transition-colors bg-white/10 hover:bg-white/20 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
        >
          {isComputing
            ? t('settings.integrity_computing')
            : t('settings.integrity_pick')}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".exe,.msi"
          className="hidden"
          onChange={handleFile}
        />
      </div>

      {result.state === 'idle' && (
        <p className="mt-1 text-[9.5px] text-white/35 leading-relaxed">
          {t('settings.integrity_hint')}
        </p>
      )}

      {result.state === 'match' && (
        <div className="mt-1.5 text-[10px] leading-snug">
          <span className="text-green-400">
            {t('settings.integrity_match', { artifact: result.artifact ?? '' })}
          </span>
          {result.hash && (
            <p className="mt-0.5 text-[9px] text-white/30 font-mono break-all">
              {result.hash}
            </p>
          )}
        </div>
      )}

      {result.state === 'mismatch' && (
        <div className="mt-1.5 text-[10px] leading-snug">
          <span className="text-t8-red-bright">
            {t('settings.integrity_mismatch')}
          </span>
          {result.hash && (
            <p className="mt-0.5 text-[9px] text-white/30 font-mono break-all">
              {result.hash}
            </p>
          )}
          <p className="mt-0.5 text-[9px] text-white/35">
            {t('settings.integrity_no_ref')}
          </p>
        </div>
      )}

      {result.state === 'error' && (
        <span className="mt-1 block text-[10px] text-red-400/80">
          ✗ {result.errorMsg
            ? `${t('settings.integrity_error')}: ${result.errorMsg}`
            : t('settings.integrity_error')}
        </span>
      )}
    </div>
  )
}
