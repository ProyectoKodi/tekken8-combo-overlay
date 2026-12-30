/**
 * Tarjeta del perfil como PNG (canvas, sin dependencias). Reutiliza la carga de imágenes
 * de shareCard. La clave de ewgf nunca entra en la tarjeta.
 */
import { winRateOf, type RankData } from '../types/rank'
import { loadImg } from './shareCard'

const W = 800
const H = 420
const ACCENT = '#D52B24'

export async function generateProfileCard(profile: RankData, portraitUrl: string | null): Promise<Blob | null> {
  const portrait = portraitUrl ? await loadImg(portraitUrl) : null
  // Si el retrato impide exportar (canvas contaminado), se genera la tarjeta sin él.
  return (portrait && (await renderCard(profile, portrait))) || renderCard(profile, null)
}

async function renderCard(profile: RankData, portrait: HTMLImageElement | null): Promise<Blob | null> {
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  ctx.fillStyle = '#0b0b10'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = ACCENT
  ctx.fillRect(0, 0, 8, H)

  // Retrato a la derecha, recortado para cubrir el hueco.
  if (portrait) {
    const pw = 300
    const scale = Math.max(pw / portrait.width, H / portrait.height)
    const sw = pw / scale
    const sh = H / scale
    ctx.drawImage(portrait, (portrait.width - sw) / 2, (portrait.height - sh) / 2, sw, sh, W - pw, 0, pw, H)
  }

  const textW = W - 340
  ctx.fillStyle = '#ffffff'
  ctx.font = '900 48px sans-serif'
  ctx.fillText(truncate(ctx, profile.playerName || profile.mainChar || 'Player', textW), 48, 100)
  ctx.fillStyle = 'rgba(255,255,255,0.55)'
  ctx.font = '600 22px monospace'
  ctx.fillText(profile.tekkenIdCode || '', 48, 140)

  ctx.fillStyle = ACCENT
  ctx.font = '900 36px sans-serif'
  ctx.fillText(`${profile.rank || '—'}  ·  ${profile.points || '0'} LP`, 48, 220)

  ctx.fillStyle = '#ffffff'
  ctx.font = '700 26px sans-serif'
  ctx.fillText(`${profile.wins ?? 0}W / ${profile.losses ?? 0}L  ·  ${winRateOf(profile)}%`, 48, 280)
  ctx.fillStyle = 'rgba(255,255,255,0.45)'
  ctx.font = '600 20px sans-serif'
  ctx.fillText(`${profile.mainChar || ''}`, 48, 330)

  try {
    return await new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'))
  } catch {
    return null
  }
}

function truncate(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  let out = text
  while (out.length > 1 && ctx.measureText(out).width > maxWidth) out = out.slice(0, -1)
  return out
}
