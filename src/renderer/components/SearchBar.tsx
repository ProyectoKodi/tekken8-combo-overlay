import { useState, useEffect, useRef } from 'react'
import { useOverlayStore } from '../store/overlayStore'
import { CHARACTER_NAMES } from '../types/combo'
import Icon from './ui/Icon'

export default function SearchBar() {
  const selectedCharacter = useOverlayStore((s) => s.selectedCharacter)
  const setCharacter = useOverlayStore((s) => s.setCharacter)
  const setFilter = useOverlayStore((s) => s.setFilter)
  const t = useOverlayStore((s) => s.t)
  const [value, setValue] = useState('')
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [showSuggestions, setShowSuggestions] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const debounceRef = useRef<ReturnType<typeof setTimeout>>()

  const isComboMode = !!selectedCharacter

  const placeholder = isComboMode
    ? t('search.combos_placeholder', { name: selectedCharacter })
    : t('search.character_placeholder')

  // Al cambiar de personaje (o volver a la selección) se descarta el texto
  // y, sobre todo, el debounce pendiente: si no, la búsqueda del personaje
  // anterior se aplicaría al nuevo al cabo de 250 ms.
  useEffect(() => {
    clearTimeout(debounceRef.current)
    setValue('')
    setSuggestions([])
    setShowSuggestions(false)
  }, [selectedCharacter])

  useEffect(() => () => clearTimeout(debounceRef.current), [])

  const handleChange = (v: string) => {
    setValue(v)
    if (!isComboMode) {
      if (v.trim()) {
        const matches = CHARACTER_NAMES.filter((name) =>
          name.toLowerCase().includes(v.toLowerCase())
        )
        setSuggestions(matches)
        setShowSuggestions(matches.length > 0)
      } else {
        setSuggestions([])
        setShowSuggestions(false)
      }
    } else {
      clearTimeout(debounceRef.current)
      debounceRef.current = setTimeout(() => setFilter({ searchQuery: v }), 250)
    }
  }

  const selectCharacter = (name: string) => {
    setValue(''); setSuggestions([]); setShowSuggestions(false); setCharacter(name)
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && suggestions.length === 1) selectCharacter(suggestions[0])
    if (e.key === 'Escape') {
      setShowSuggestions(false)
      if (isComboMode) { setValue(''); setFilter({ searchQuery: '' }) }
    }
  }

  return (
    <div className="relative">
      <div className="flex items-center gap-2 rounded-t8 border border-t8-border bg-t8-carbon/80 px-2.5 py-1.5 transition-colors hover:border-t8-border-hi focus-within:border-t8-red/60">
        <Icon name="search" size={12} className="flex-shrink-0 text-t8-text-2/60" />
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => handleChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => !isComboMode && suggestions.length > 0 && setShowSuggestions(true)}
          onBlur={() => setTimeout(() => setShowSuggestions(false), 150)}
          placeholder={placeholder}
          className="no-drag flex-1 bg-transparent font-hud text-[12px] text-t8-text outline-none placeholder:text-t8-text-2/40"
        />
        {value && (
          <button
            onClick={() => {
              setValue(''); setSuggestions([]); setShowSuggestions(false)
              if (isComboMode) setFilter({ searchQuery: '' })
            }}
            className="no-drag cursor-pointer text-t8-text-2/60 transition-colors hover:text-t8-text"
            aria-label={t('search.clear')}
          >
            <Icon name="close" size={11} />
          </button>
        )}
      </div>

      {showSuggestions && suggestions.length > 0 && (
        <div className="fade-in no-drag absolute left-0 right-0 top-full z-50 mt-1 overflow-hidden rounded-t8 border border-t8-border-hi bg-t8-graphite shadow-t8-panel">
          {suggestions.slice(0, 8).map((name) => (
            <button
              key={name}
              onMouseDown={() => selectCharacter(name)}
              className="w-full cursor-pointer px-3 py-1.5 text-left font-hud text-[12px] text-t8-text-2 transition-colors hover:bg-t8-red/20 hover:text-t8-text"
            >
              {name}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}