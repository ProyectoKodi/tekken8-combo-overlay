/**
 * Tarjeta de progreso compartible (PNG generada en canvas, sin dependencias):
 * porcentaje global, estadísticas, barras por personaje y retratos servidos por banner://
 * (privilegiado con corsEnabled, así el canvas no queda "tainted" y se puede
 * exportar con toBlob).
 */
import { getTranslation, Language } from '../locales'
import { bannerPortrait, artSlugForCharacter } from './bannerAssets'
import { fighterImage, faceImage } from './fighterData'
import { toSlugMap } from './bannerLookup'

// Arte oficial solo para esta tarjeta; el resto de personajes usa el arte de la app.
const shareFiles = import.meta.glob('../assets/share/*.webp', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
const SHARE_ART = toSlugMap(shareFiles)

function shareArtUrl(character: string): string | null {
  const slug = artSlugForCharacter(character)
  // Cuerpo entero (fichas de tekken.com) antes que el busto del banner.
  return (slug && SHARE_ART[slug]) || fighterImage(character) || bannerPortrait(character)
}

/**
 * Caja de la figura (píxeles con alfa), para que el recorte de la cabeza no caiga
 * en el margen transparente de la ficha. Si el canvas no puede leerse, usa la imagen entera.
 */
interface Progress { learned: number; total: number }
type ProgressMap = Record<string, Progress> | null | undefined

const W = 1000
const H = 560
const ACCENT = '#fbbf24'
const SUCCESS = '#34d399'

export function loadImg(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/** Tile de estadística: valor grande y rótulo pequeño. */
function tile(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, value: string, label: string): void {
  roundRect(ctx, x, y, w, 86, 12)
  ctx.fillStyle = '#15151d'
  ctx.fill()
  ctx.strokeStyle = 'rgba(255,255,255,0.10)'
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.fillStyle = '#ffffff'
  ctx.font = '900 34px sans-serif'
  ctx.fillText(value, x + 18, y + 48)
  ctx.fillStyle = 'rgba(255,255,255,0.45)'
  ctx.font = '600 13px sans-serif'
  ctx.fillText(label.toUpperCase(), x + 18, y + 70)
}

export async function generateProgressCard(language: Language, progress: ProgressMap): Promise<Blob | null> {
  const t = (path: string) => getTranslation(language, path)
  const entries = Object.entries(progress ?? {}).filter(([, p]) => p.total > 0)
  if (entries.length === 0) return null

  const totalLearned = entries.reduce((s, [, p]) => s + p.learned, 0)
  const totalCombos = entries.reduce((s, [, p]) => s + p.total, 0)
  const complete = entries.filter(([, p]) => p.learned >= p.total).length
  const overallPct = totalCombos > 0 ? Math.round((totalLearned / totalCombos) * 100) : 0
  const sorted = entries.sort((a, b) => b[1].learned / b[1].total - a[1].learned / a[1].total || b[1].learned - a[1].learned)
  const top = sorted.slice(0, 6)

  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  // Fondo con halo cálido arriba a la derecha
  const bg = ctx.createLinearGradient(0, 0, W, H)
  bg.addColorStop(0, '#141420')
  bg.addColorStop(1, '#0a0a10')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)
  const glow = ctx.createRadialGradient(W - 120, 40, 10, W - 120, 40, 420)
  glow.addColorStop(0, 'rgba(251,191,36,0.18)')
  glow.addColorStop(1, 'rgba(251,191,36,0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, W, H)
  // Arte del personaje con mejor progreso (el primero de la lista ordenada), como fondo.
  // Recorte de cuerpo entero (sin fondo), completo y alineado a la derecha.
  const bestUrl = shareArtUrl(top[0][0])
  const bestImg = bestUrl ? await loadImg(bestUrl) : null
  if (bestImg) {
    // Entre las tiles y el pie: de y=230 a y=548, a la derecha de las barras (x>690).
    const h = H - 230 - 12
    const w = (bestImg.width * h) / bestImg.height
    ctx.save()
    ctx.globalAlpha = 0.9
    ctx.drawImage(bestImg, W - w - 20, H - h - 12, w, h)
    ctx.restore()
    // Velo oscuro a la izquierda para que el texto siga legible
    const veil = ctx.createLinearGradient(0, 0, W, 0)
    veil.addColorStop(0, 'rgba(10,10,16,0.92)')
    veil.addColorStop(0.55, 'rgba(10,10,16,0.6)')
    veil.addColorStop(1, 'rgba(10,10,16,0.15)')
    ctx.fillStyle = veil
    ctx.fillRect(0, 0, W, H)
  }

  ctx.fillStyle = ACCENT
  ctx.fillRect(0, 0, W, 6)

  // Título
  ctx.textBaseline = 'alphabetic'
  ctx.fillStyle = ACCENT
  ctx.font = '900 40px sans-serif'
  ctx.fillText(t('share.title').toUpperCase(), 48, 84)

  // Porcentaje global grande + combos
  ctx.fillStyle = '#ffffff'
  ctx.font = '900 110px sans-serif'
  ctx.fillText(`${overallPct}%`, 44, 230)
  ctx.fillStyle = 'rgba(255,255,255,0.55)'
  ctx.font = '600 24px sans-serif'
  ctx.fillText(`${totalLearned} ${t('share.of')} ${totalCombos} ${t('share.learned')}`, 48, 268)

  // Tiles de estadísticas a la derecha
  const tileW = 150
  const tileX = W - 48 - tileW * 3 - 24 * 2
  tile(ctx, tileX, 130, tileW, `${entries.length}`, t('share.characters'))
  tile(ctx, tileX + tileW + 24, 130, tileW, `${complete}`, t('share.completed'))
  tile(ctx, tileX + (tileW + 24) * 2, 130, tileW, `${totalCombos - totalLearned}`, t('share.pending'))

  // Barras por personaje en dos columnas, con retrato
  // Columnas estrechas: la figura queda a la derecha, sin tocar las barras.
  const colW = 300
  const rowH = 58
  const startY = 316
  for (let i = 0; i < top.length; i++) {
    const [name, p] = top[i]
    const col = i % 2
    const row = Math.floor(i / 2)
    const x = 48 + col * (colW + 40)
    const y = startY + row * rowH
    const pct = Math.round((p.learned / p.total) * 100)

    // Cara oficial recortada a la cabeza y mostrada dentro de un círculo con aro.
    const faceUrl = faceImage(name) ?? shareArtUrl(name)
    const img = faceUrl ? await loadImg(faceUrl) : null
    ctx.save()
    ctx.beginPath()
    ctx.arc(x + 22, y + 22, 20, 0, Math.PI * 2)
    ctx.clip()
    ctx.fillStyle = '#15151d'
    ctx.fillRect(x + 2, y + 2, 40, 40)
    if (img) {
      // Cuadrado centrado en la cabeza (≈30 % de alto), sin el margen de la ficha.
      const side = img.width * 0.75
      const sx = (img.width - side) / 2
      const sy = Math.max(0, Math.min(img.height - side, img.height * 0.3 - side / 2))
      ctx.drawImage(img, sx, sy, side, side, x + 2, y + 2, 40, 40)
    }
    ctx.restore()
    ctx.strokeStyle = 'rgba(251,191,36,0.5)'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.arc(x + 22, y + 22, 20, 0, Math.PI * 2)
    ctx.stroke()

    const textX = x + 56
    const barW = colW - 56 - 60
    ctx.fillStyle = 'rgba(255,255,255,0.92)'
    ctx.font = '700 17px sans-serif'
    ctx.fillText(name, textX, y + 16)
    ctx.textAlign = 'right'
    ctx.fillStyle = pct === 100 ? SUCCESS : 'rgba(255,255,255,0.8)'
    ctx.font = '800 15px sans-serif'
    ctx.fillText(`${pct}%`, x + colW, y + 16)
    ctx.textAlign = 'left'

    roundRect(ctx, textX, y + 26, barW, 10, 5)
    ctx.fillStyle = 'rgba(255,255,255,0.08)'
    ctx.fill()
    roundRect(ctx, textX, y + 26, Math.max((barW * pct) / 100, 10), 10, 5)
    ctx.fillStyle = pct === 100 ? SUCCESS : ACCENT
    ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,0.4)'
    ctx.font = '500 12px sans-serif'
    ctx.fillText(`${p.learned}/${p.total}`, textX, y + 50)
  }

  // Pie: fecha + marca
  ctx.fillStyle = 'rgba(255,255,255,0.35)'
  ctx.font = '600 15px sans-serif'
  ctx.fillText(new Date().toLocaleDateString(), 48, H - 30)
  ctx.fillStyle = 'rgba(255,255,255,0.55)'
  ctx.font = '800 17px sans-serif'
  ctx.textAlign = 'right'
  ctx.fillText('⚡ Tekken 8 Combo Overlay', W - 48, H - 30)
  ctx.textAlign = 'left'

  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'))
}
