import { useState } from 'react'
import { bannerPortrait } from '../utils/bannerAssets'
import { fighterImage } from '../utils/fighterData'

const CHAR_BASE = 'https://tekken8combo.kagewebsite.com/tpl/img/char'

/** Retrato local primero; el remoto solo cubre personajes descubiertos sin arte local. */
export default function CharacterPortrait({ name, slug, className, initialsClass, localArt = true }: { name: string; slug: string; className: string; initialsClass: string; localArt?: boolean }) {
  // Guarda la fuente que falló: al cambiar de personaje la instancia vuelve a intentar su imagen
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const initials = name.split(' ').map((w) => w[0]).join('').toUpperCase().slice(0, 2)
  const src = (localArt ? fighterImage(name) : null) ?? bannerPortrait(name) ?? `${CHAR_BASE}/${slug}.jpg`
  if (failedSrc === src) {
    return (
      <div className={`flex items-center justify-center bg-t8-carbon ${className}`}>
        <span className={`font-hud font-bold text-t8-text-2 ${initialsClass}`}>{initials}</span>
      </div>
    )
  }
  return (
    <img
      src={src}
      alt={name}
      draggable={false}
      className={className}
      onError={() => setFailedSrc(src)}
    />
  )
}
