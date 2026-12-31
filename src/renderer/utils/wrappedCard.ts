/**
 * Tarjeta resumen estilo "Wrapped" (PNG en canvas, sin dependencias) a partir de las
 * partidas del jugador en ewgf. Formato vertical 1080x1920. Solo usa datos que ya trae
 * el resumen local: no hay percentiles ni enlaces de ewgf.gg generados aquí.
 */
import type { WrappedStats } from './ewgf'
import { faceImage, fighterImage, logoImage } from './fighterData'
import { loadImg } from './shareCard'

export interface WrappedLabels {
  title: string
  main: string
  games: string
  winRate: string
  ofGames: string
  also: string
  brand: string
}

const W = 1080
const H = 1920
const GOLD = '#e8d9a0'
const RED = '#e0302a'
const TILE = '#16161e'

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function setSpacing(ctx: CanvasRenderingContext2D, px: number): void {
  // letterSpacing no existe en todos los motores: si no está, el texto sale sin espaciado.
  if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${px}px`
}

function statTile(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, value: string, label: string): void {
  roundRect(ctx, x, y, w, 150, 24)
  ctx.fillStyle = TILE
  ctx.fill()
  ctx.fillStyle = '#ffffff'
  ctx.font = '900 68px sans-serif'
  ctx.fillText(value, x + 32, y + 92)
  ctx.fillStyle = 'rgba(255,255,255,0.55)'
  ctx.font = '700 24px sans-serif'
  setSpacing(ctx, 2)
  ctx.fillText(label.toUpperCase(), x + 32, y + 130)
  setSpacing(ctx, 0)
}

/**
 * Copia de la imagen con los bordes desvanecidos (alfa), para que el fondo oscuro
 * de la ficha no se vea como un recuadro sobre la tarjeta.
 */
function fadeEdges(img: HTMLImageElement): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = img.width
  c.height = img.height
  const x = c.getContext('2d')
  if (!x) return c
  x.drawImage(img, 0, 0)
  x.globalCompositeOperation = 'destination-in'
  const horiz = x.createLinearGradient(0, 0, c.width, 0)
  horiz.addColorStop(0, 'rgba(0,0,0,0)')
  horiz.addColorStop(0.2, 'rgba(0,0,0,1)')
  horiz.addColorStop(0.8, 'rgba(0,0,0,1)')
  horiz.addColorStop(1, 'rgba(0,0,0,0)')
  x.fillStyle = horiz
  x.fillRect(0, 0, c.width, c.height)
  const vert = x.createLinearGradient(0, 0, 0, c.height)
  vert.addColorStop(0, 'rgba(0,0,0,0)')
  vert.addColorStop(0.12, 'rgba(0,0,0,1)')
  vert.addColorStop(0.8, 'rgba(0,0,0,1)')
  vert.addColorStop(1, 'rgba(0,0,0,0)')
  x.fillStyle = vert
  x.fillRect(0, 0, c.width, c.height)
  return c
}

/** Genera la tarjeta PNG. `playerName` y `code` solo se pintan; no se guardan ni se envían. */
export async function generateWrappedCard(
  stats: WrappedStats,
  playerName: string,
  code: string,
  labels: WrappedLabels,
): Promise<Blob | null> {
  const artUrl = fighterImage(stats.main)
  const logoUrl = logoImage(stats.main)
  const [artImg, logoImg] = await Promise.all([
    artUrl ? loadImg(artUrl) : Promise.resolve(null),
    logoUrl ? loadImg(logoUrl) : Promise.resolve(null),
  ])

  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  // Fondo: degradado oliva arriba que se funde en negro, con halo cálido tras el personaje.
  const bg = ctx.createLinearGradient(0, 0, 0, H * 0.72)
  bg.addColorStop(0, '#3d3c2c')
  bg.addColorStop(1, '#0b0b10')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)
  const glow = ctx.createRadialGradient(W / 2, 760, 40, W / 2, 760, 560)
  glow.addColorStop(0, 'rgba(232,217,160,0.22)')
  glow.addColorStop(1, 'rgba(232,217,160,0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, W, H)

  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  ctx.fillStyle = 'rgba(255,255,255,0.55)'
  ctx.font = '700 32px sans-serif'
  setSpacing(ctx, 6)
  ctx.fillText(`${labels.title} ${new Date().getFullYear()}`.toUpperCase(), 80, 150)
  setSpacing(ctx, 0)

  ctx.fillStyle = '#ffffff'
  ctx.font = '900 104px sans-serif'
  ctx.fillText((playerName || '—').slice(0, 20), 80, 268)

  ctx.fillStyle = GOLD
  ctx.font = '800 34px sans-serif'
  setSpacing(ctx, 6)
  ctx.fillText(labels.main.toUpperCase(), 80, 340)
  setSpacing(ctx, 0)

  // Personaje de cuerpo entero, centrado.
  if (artImg) {
    const h = 1000
    const w = (artImg.width * h) / artImg.height
    ctx.drawImage(fadeEdges(artImg), (W - w) / 2, 360, w, h)
  }

  // Nombre del personaje: logotipo oficial, o texto de respaldo.
  if (logoImg) {
    const maxW = 940
    const h = Math.min(230, (logoImg.height * maxW) / logoImg.width)
    const w = (logoImg.width * h) / logoImg.height
    ctx.drawImage(logoImg, (W - w) / 2, 1190, w, h)
  } else {
    ctx.fillStyle = RED
    ctx.font = '900 150px sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(stats.main.toUpperCase().slice(0, 12), W / 2, 1360)
    ctx.textAlign = 'left'
  }

  const tileW = (W - 160 - 48) / 3
  const tileY = 1480
  statTile(ctx, 80, tileY, tileW, `${stats.games}`, labels.games)
  statTile(ctx, 80 + tileW + 24, tileY, tileW, `${stats.winRate}%`, labels.winRate)
  statTile(ctx, 80 + (tileW + 24) * 2, tileY, tileW, `${stats.mainShare}%`, labels.ofGames)

  const iconUrls = stats.also.map((a) => faceImage(a.char) ?? fighterImage(a.char))
  const icons = await Promise.all(iconUrls.map((u) => (u ? loadImg(u) : Promise.resolve(null))))
  for (let i = 0; i < stats.also.length; i++) {
    const x = 80 + i * 200
    const y = 1720
    ctx.save()
    roundRect(ctx, x, y, 120, 120, 16)
    ctx.clip()
    ctx.fillStyle = TILE
    ctx.fillRect(x, y, 120, 120)
    const img = icons[i]
    if (img) {
      const side = Math.min(img.width, img.height)
      ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, x, y, 120, 120)
    }
    ctx.restore()
    ctx.fillStyle = '#ffffff'
    ctx.font = '900 34px sans-serif'
    ctx.fillText(`${stats.also[i].games}`, x + 134, y + 72)
  }

  ctx.fillStyle = 'rgba(255,255,255,0.5)'
  ctx.font = '600 26px monospace'
  ctx.fillText(code ? `ewgf.gg/player/${code}` : '', 80, H - 50)
  ctx.textAlign = 'right'
  ctx.fillStyle = '#ffffff'
  ctx.font = '900 40px sans-serif'
  ctx.fillText(labels.brand, W - 80, H - 50)
  ctx.textAlign = 'left'

  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'))
}
