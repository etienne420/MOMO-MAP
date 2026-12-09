import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { searchRooms } from '../../../utils/routing'
import './LocalSearchBar.css'

// Durée de l'animation de fermeture (doit correspondre au CSS)
const CLOSE_ANIMATION_MS = 220

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

// Champ de saisie d'un local avec suggestions pendant la frappe.
// Utilisé pour le départ, la destination et la recherche d'un local.
//  - Flèches haut/bas pour parcourir, Entrée pour choisir, Échap pour fermer.
//  - Sans suggestion surlignée, Entrée appelle `onSubmit` (comportement d'origine).
//  - Le panneau change de taille en douceur (« morphing ») quand la liste change.
export default function LocalSearchBar({
  value,
  onChange,
  onSelect = null,
  onSubmit = null,
  onFocus = null,
  placeholder = '',
  ariaLabel,
  roomOverrides = null,
  maxSuggestions = 6,
  className = '',
  inputClassName = '',
  children = null, // bouton(s) affiché(s) dans le champ (ex. choisir sur la carte)
}) {
  const listId = useId()
  const inputRef = useRef(null)
  const innerRef = useRef(null)
  const optionRefs = useRef([])
  const closeTimerRef = useRef(null)

  const [isFocused, setIsFocused] = useState(false)
  const [dismissed, setDismissed] = useState(false) // fermé par Échap ou après un choix
  const [activeIndex, setActiveIndex] = useState(-1)
  const [panelHeight, setPanelHeight] = useState(0)
  const [highlight, setHighlight] = useState(null) // { top, height } du surlignage animé

  const query = String(value ?? '')
  const suggestions = useMemo(
    () => (query.trim() ? searchRooms(query, roomOverrides, maxSuggestions) : []),
    [query, roomOverrides, maxSuggestions],
  )

  const wantsOpen = isFocused && !dismissed && query.trim().length > 0
  const hasResults = suggestions.length > 0

  // On garde le dernier contenu affiché pendant l'animation de fermeture
  const [rendered, setRendered] = useState(false)
  const [lastShown, setLastShown] = useState({ suggestions: [], empty: false })
  useEffect(() => {
    if (wantsOpen) {
      window.clearTimeout(closeTimerRef.current)
      setRendered(true)
      setLastShown({ suggestions, empty: !hasResults })
      return undefined
    }
    if (!rendered) return undefined
    closeTimerRef.current = window.setTimeout(() => setRendered(false), CLOSE_ANIMATION_MS)
    return () => window.clearTimeout(closeTimerRef.current)
  }, [wantsOpen, suggestions, hasResults, rendered])

  useEffect(() => () => window.clearTimeout(closeTimerRef.current), [])

  const shown = wantsOpen ? { suggestions, empty: !hasResults } : lastShown
  const isOpen = wantsOpen

  // Le panneau apparaît d'abord à hauteur 0, puis s'ouvre à l'image suivante :
  // c'est ce qui rend la transition de hauteur visible à l'ouverture.
  const [entered, setEntered] = useState(false)
  useEffect(() => {
    if (!rendered) {
      setEntered(false)
      return undefined
    }
    const raf = window.requestAnimationFrame
      ? window.requestAnimationFrame(() => setEntered(true))
      : window.setTimeout(() => setEntered(true), 16)
    return () => (window.cancelAnimationFrame ? window.cancelAnimationFrame(raf) : window.clearTimeout(raf))
  }, [rendered])

  // La liste change : rien n'est surligné tant que l'utilisateur n'utilise pas les flèches
  useEffect(() => {
    setActiveIndex(-1)
  }, [query])

  // Hauteur réelle du contenu -> hauteur animée du panneau (morphing)
  useIsoLayoutEffect(() => {
    if (!rendered) return undefined
    const el = innerRef.current
    if (!el) return undefined
    const measure = () => setPanelHeight(el.scrollHeight)
    measure()
    if (typeof ResizeObserver === 'undefined') return undefined
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [rendered, shown.suggestions, shown.empty])

  // Position du surlignage qui glisse d'une suggestion à l'autre
  useIsoLayoutEffect(() => {
    const el = activeIndex >= 0 ? optionRefs.current[activeIndex] : null
    setHighlight(el ? { top: el.offsetTop, height: el.offsetHeight } : null)
    el?.scrollIntoView?.({ block: 'nearest' })
  }, [activeIndex, shown.suggestions])

  const choose = (room) => {
    setDismissed(true)
    setActiveIndex(-1)
    onChange?.(room.label)
    onSelect?.(room)
  }

  const handleKeyDown = (e) => {
    const count = isOpen ? suggestions.length : 0
    if (e.key === 'ArrowDown') {
      if (!count) {
        if (query.trim()) setDismissed(false)
        return
      }
      e.preventDefault()
      setActiveIndex((i) => (i + 1) % count)
    } else if (e.key === 'ArrowUp') {
      if (!count) return
      e.preventDefault()
      setActiveIndex((i) => (i <= 0 ? count - 1 : i - 1))
    } else if (e.key === 'Enter') {
      if (count && activeIndex >= 0) {
        e.preventDefault()
        choose(suggestions[activeIndex])
        return
      }
      setDismissed(true)
      onSubmit?.(query)
    } else if (e.key === 'Escape') {
      if (isOpen) {
        e.preventDefault()
        setDismissed(true)
      }
    } else if (e.key === 'Tab') {
      setDismissed(true)
    }
  }

  const activeId = isOpen && activeIndex >= 0 ? `${listId}-opt-${activeIndex}` : undefined

  return (
    <div className={`local-search ${isOpen ? 'is-open' : ''} ${className}`}>
      <div className="local-search__field">
        <input
          ref={inputRef}
          type="text"
          className={`local-search__input ${inputClassName}`}
          placeholder={placeholder}
          value={query}
          role="combobox"
          aria-label={ariaLabel}
          aria-autocomplete="list"
          aria-expanded={isOpen && hasResults}
          aria-controls={listId}
          aria-activedescendant={activeId}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="characters"
          spellCheck={false}
          onFocus={(e) => {
            setIsFocused(true)
            setDismissed(false)
            onFocus?.(e)
          }}
          onBlur={() => {
            setIsFocused(false)
            setActiveIndex(-1)
          }}
          onChange={(e) => {
            setDismissed(false)
            onChange?.(e.target.value)
          }}
          onKeyDown={handleKeyDown}
        />
        {children}
      </div>

      {rendered && (
        <div
          className={`local-search__panel ${isOpen ? 'is-open' : 'is-closing'}`}
          style={{ height: isOpen && entered ? panelHeight : 0 }}
          aria-hidden={isOpen ? undefined : 'true'}
        >
          <div className="local-search__inner" ref={innerRef}>
            {shown.empty ? (
              <p className="local-search__empty" aria-live="polite">
                Aucun local ne correspond
              </p>
            ) : (
              <ul className="local-search__list" id={listId} role="listbox" aria-label="Suggestions de locaux">
                {highlight && (
                  <li
                    className="local-search__highlight"
                    aria-hidden="true"
                    role="presentation"
                    style={{ transform: `translateY(${highlight.top}px)`, height: highlight.height }}
                  />
                )}
                {shown.suggestions.map((room, i) => (
                  <li
                    key={room.id}
                    id={`${listId}-opt-${i}`}
                    ref={(el) => {
                      optionRefs.current[i] = el
                    }}
                    role="option"
                    aria-selected={i === activeIndex}
                    className={`local-search__option ${i === activeIndex ? 'is-active' : ''}`}
                    style={{ '--i': i }}
                    // mousedown : on choisit avant que le champ ne perde le focus
                    onMouseDown={(e) => {
                      e.preventDefault()
                      choose(room)
                    }}
                    onMouseEnter={() => setActiveIndex(i)}
                  >
                    <span className="local-search__option-label">{room.label}</span>
                    <span className="local-search__option-sub">{room.subtitle}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
