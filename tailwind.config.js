/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/**/*.{ts,tsx,html}'],
  theme: {
    extend: {
      colors: {
        overlay: {
          bg: 'rgba(10, 10, 15, 0.88)',
          surface: 'rgba(20, 20, 32, 0.92)',
          border: 'rgba(255, 255, 255, 0.08)',
          // Acento por triplet RGB: así los modificadores /NN de Tailwind
          // componen transparencias de verdad con el color del tema.
          accent: 'rgb(var(--accent-rgb, 232 160 32) / <alpha-value>)',
          muted: 'rgba(255, 255, 255, 0.45)',
        },
        // F4.20-B: identidad Tekken 8 (tokens centralizados, sin hex sueltos).
        t8: {
          carbon: '#101114',
          graphite: '#202127',
          elevated: '#292B32',
          red: '#D52B24',
          'red-bright': '#E53932',
          orange: '#F05A28',
          text: '#F3F1ED',
          'text-2': '#B8B8BE',
          border: '#2E3038',
          'border-hi': '#3A3D46',
          success: '#2FB86B',
          warning: '#E8A020',
          error: '#E5484D',
          info: '#4DA3FF',
          favorite: '#F2C14E',
        },
        tag: {
          heat: '#cc3300',
          wall: '#0066cc',
          rage: '#880099',
          ch: '#cc7700',
          default: 'rgba(255,255,255,0.15)',
        }
      },
      fontFamily: {
        hud: ['"Rajdhani"', '"Barlow Condensed"', 'ui-sans-serif', 'sans-serif'],
        mono: ['"JetBrains Mono"', '"Fira Mono"', 'ui-monospace', 'monospace'],
      },
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0', transform: 'translateY(-4px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        comboEnter: {
          '0%':   { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        starPop: {
          '0%':   { transform: 'scale(1)' },
          '40%':  { transform: 'scale(1.45)' },
          '70%':  { transform: 'scale(0.9)' },
          '100%': { transform: 'scale(1)' },
        },
        slideDown: {
          '0%':   { transform: 'translateY(-100%)', opacity: '0' },
          '100%': { transform: 'translateY(0)',     opacity: '1' },
        },
        tagPulse: {
          '0%':   { transform: 'scale(1)' },
          '50%':  { transform: 'scale(1.15)' },
          '100%': { transform: 'scale(1)' },
        },
      },
      animation: {
        fadeIn: 'fadeIn 0.15s ease-out',
        shimmer: 'shimmer 1.5s infinite linear',
        'combo-enter': 'comboEnter 200ms ease-out both',
        'star-pop':    'starPop 250ms cubic-bezier(0.34, 1.56, 0.64, 1)',
        'slide-down':  'slideDown 220ms cubic-bezier(0.22, 1, 0.36, 1)',
        'tag-pulse':   'tagPulse 150ms ease-out',
      },
      // F4.20-B: profundidad y materiales del sistema Tekken 8.
      boxShadow: {
        't8-panel': '0 8px 24px rgba(0, 0, 0, 0.45)',
        't8-card': '0 2px 10px rgba(0, 0, 0, 0.35)',
        't8-inset': 'inset 0 1px 0 rgba(255, 255, 255, 0.06)',
        't8-glow': '0 0 0 1px rgba(213, 43, 36, 0.45), 0 2px 12px rgba(213, 43, 36, 0.18)',
      },
      borderRadius: {
        't8': '6px',
        't8-lg': '10px',
      },
      transitionDuration: {
        120: '120ms',
        180: '180ms',
      }
    }
  },
  plugins: []
}