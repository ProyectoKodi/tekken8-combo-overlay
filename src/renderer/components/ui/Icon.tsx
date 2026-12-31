import type { ReactNode } from 'react'

/**
 * F4.20-B: set de iconos lineales propio (SVG en línea, sin dependencias).
 * Trazo único de 1.5 px sobre viewBox 24, hereda `currentColor` y tamaño.
 */
export type IconName =
  | 'user'
  | 'search'
  | 'help'
  | 'eye'
  | 'trophy'
  | 'lock'
  | 'unlock'
  | 'ruler'
  | 'maximize'
  | 'save'
  | 'bolt'
  | 'star'
  | 'star-filled'
  | 'play'
  | 'check'
  | 'copy'
  | 'note'
  | 'pencil'
  | 'target'
  | 'hand'
  | 'shield'
  | 'layout'
  | 'mic'
  | 'chat'
  | 'video'
  | 'close'
  | 'minimize'
  | 'settings'
  | 'share'
  | 'upload'
  | 'download'
  | 'back'
  | 'chevron-down'

const PATHS: Record<IconName, ReactNode> = {
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M16 16l4.5 4.5" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.6 9.3a2.5 2.5 0 1 1 3.4 2.3c-.7.3-1 .8-1 1.6v.5" />
      <path d="M12 16.8v.2" />
    </>
  ),
  eye: (
    <>
      <path d="M3 12s3.2-5.5 9-5.5S21 12 21 12s-3.2 5.5-9 5.5S3 12 3 12z" />
      <circle cx="12" cy="12" r="2.6" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" />
    </>
  ),
  trophy: (
    <>
      <path d="M8 4h8v5a4 4 0 0 1-8 0V4z" />
      <path d="M8 5H5v1.5A3.5 3.5 0 0 0 8.5 10" />
      <path d="M16 5h3v1.5A3.5 3.5 0 0 1 15.5 10" />
      <path d="M12 13v4M8.5 20h7M10 17h4" />
    </>
  ),
  lock: (
    <>
      <rect x="5.5" y="10.5" width="13" height="9" rx="1.5" />
      <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
    </>
  ),
  unlock: (
    <>
      <rect x="5.5" y="10.5" width="13" height="9" rx="1.5" />
      <path d="M8.5 10.5V8a3.5 3.5 0 0 1 6.8-1.2" />
    </>
  ),
  maximize: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="M9 4v16M4 9h16" />
    </>
  ),
  save: (
    <>
      <path d="M5 4h11l3 3v13H5z" />
      <path d="M8 4v5h7V4M8 20v-6h8v6" />
    </>
  ),
  ruler: (
    <>
      <path d="M4 15L15 4l5 5L9 20z" />
      <path d="M7.5 11.5l1.5 1.5M10 9l1.5 1.5M12.5 6.5l1.5 1.5" />
    </>
  ),
  bolt: <path d="M13 2L5 13h5.5L11 22l8-11h-5.5L13 2z" />,
  star: <path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.8L12 3.5z" />,
  'star-filled': (
    <path
      d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.8L12 3.5z"
      fill="currentColor"
    />
  ),
  play: <path d="M8 5.5v13l11-6.5-11-6.5z" />,
  check: <path d="M4.5 12.5l5 5L19.5 7" />,
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="1.5" />
      <path d="M15 9V5.5A1.5 1.5 0 0 0 13.5 4h-8A1.5 1.5 0 0 0 4 5.5v8A1.5 1.5 0 0 0 5.5 15H9" />
    </>
  ),
  note: (
    <>
      <path d="M5 4h9l5 5v11H5z" />
      <path d="M14 4v5h5M8.5 13h7M8.5 16.5h5" />
    </>
  ),
  pencil: (
    <>
      <path d="M14.5 5.5l4 4L8 20H4v-4L14.5 5.5z" />
      <path d="M12.5 7.5l4 4" />
    </>
  ),
  target: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="1" fill="currentColor" />
    </>
  ),
  hand: (
    <>
      <path d="M8 12V6.5a1.5 1.5 0 0 1 3 0V11" />
      <path d="M11 10.5V5a1.5 1.5 0 0 1 3 0v5.5" />
      <path d="M14 10.5V6a1.5 1.5 0 0 1 3 0v7.5c0 4-2.5 7-6 7-2.6 0-4.2-1.4-5.4-3.6L4 13.5a1.6 1.6 0 0 1 2.7-1.7L8 13" />
    </>
  ),
  shield: <path d="M12 3.5l7 2.5v5c0 4.5-3 7.6-7 9.5-4-1.9-7-5-7-9.5V6l7-2.5z" />,
  layout: (
    <>
      <rect x="4" y="4" width="7" height="7" rx="1" />
      <rect x="13" y="4" width="7" height="7" rx="1" />
      <rect x="4" y="13" width="7" height="7" rx="1" />
      <rect x="13" y="13" width="7" height="7" rx="1" />
    </>
  ),
  mic: (
    <>
      <rect x="9" y="3.5" width="6" height="11" rx="3" />
      <path d="M6 11.5a6 6 0 0 0 12 0M12 17.5V21M9 21h6" />
    </>
  ),
  chat: (
    <>
      <path d="M4 5.5h16v11H9l-4.5 3.5v-3.5H4z" />
      <path d="M8 9.5h8M8 12.5h5" />
    </>
  ),
  video: (
    <>
      <rect x="3.5" y="6" width="12.5" height="12" rx="1.5" />
      <path d="M16 10.5l4.5-2.5v8l-4.5-2.5" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6L6 18" />,
  minimize: <path d="M5 12h14" />,
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4L18 18M18 6l-1.6 1.6M7.6 16.4L6 18" />
    </>
  ),
  share: (
    <>
      <circle cx="6" cy="12" r="2.5" />
      <circle cx="18" cy="6" r="2.5" />
      <circle cx="18" cy="18" r="2.5" />
      <path d="M8.3 10.8l7.4-3.6M8.3 13.2l7.4 3.6" />
    </>
  ),
  upload: (
    <>
      <path d="M12 16V5M7.5 9.5L12 5l4.5 4.5" />
      <path d="M5 19.5h14" />
    </>
  ),
  download: (
    <>
      <path d="M12 5v11M7.5 11.5L12 16l4.5-4.5" />
      <path d="M5 19.5h14" />
    </>
  ),
  back: <path d="M14.5 5.5L8 12l6.5 6.5" />,
  'chevron-down': <path d="M6 9.5l6 6 6-6" />,
}

interface Props {
  name: IconName
  size?: number
  className?: string
  strokeWidth?: number
}

export default function Icon({ name, size = 14, className = '', strokeWidth = 1.5 }: Props) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  )
}
