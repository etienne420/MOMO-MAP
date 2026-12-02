import React, { useMemo, useRef, useState } from 'react'
import momoRoomsData from '../../../assets/map/momo-main-rooms.json'
import './DevControlModal.css'

const DESKTOP_ROW_HEIGHT = 30
const MOBILE_ROW_HEIGHT = 38
const DESKTOP_VIEWPORT_HEIGHT = 250
const MOBILE_VIEWPORT_HEIGHT = 175
const MOBILE_EDIT_VIEWPORT_HEIGHT = 114
const OVERSCAN = 4

const FILTERS = [
  { id: 'all', label: 'Tous' },
  { id: 'stairs', label: 'Escaliers' },
  { id: 'bathrooms', label: 'Toilettes' },
  { id: 'rooms', label: 'Locaux' },
  { id: 'pins', label: 'Pins' },
]

function getRoomFilterGroup(type) {
  if (type === 'stairs') return 'stairs'
  if (type === 'wc-f' || type === 'wc-m') return 'bathrooms'
  return 'rooms'
}

function getCategoryTag(kind, type) {
  if (kind === 'pin') return 'Pin'
  if (type === 'stairs') return 'Escalier'
  if (type === 'wc-f') return 'WC ♀'
  if (type === 'wc-m') return 'WC ♂'
  return 'Local'
}

function normalizeHex(color) {
  if (typeof color === 'string' && /^#[0-9a-fA-F]{6}$/.test(color.trim())) {
    return color.trim()
  }
  if (typeof color === 'string' && color.trim().toLowerCase() === 'black') {
    return '#000000'
  }
  return '#303030'
}

const ALL_VECTOR_OBJECTS = [
  ...momoRoomsData.rooms
    .filter((room) => room.type !== 'wall' && room.id)
    .map((room) => ({
      key: `room:${room.id}`,
      kind: 'room',
      filterGroup: getRoomFilterGroup(room.type),
      id: room.id,
      defaultLabel: room.label || room.id,
      defaultColor: normalizeHex(room.color || '#303030'),
      categoryTag: getCategoryTag('room', room.type),
      cx: room.cx,
      cy: room.cy,
      rawType: room.type,
    })),
  ...(momoRoomsData.pins || []).map((pin) => ({
    key: `pin:${pin.id}`,
    kind: 'pin',
    filterGroup: 'pins',
    id: pin.id,
    roomId: pin.roomId || '',
    defaultLabel: pin.roomId ? `${pin.id} (${pin.roomId})` : pin.id,
    defaultColor: normalizeHex(pin.color || '#CBD5E1'),
    categoryTag: 'Pin',
    cx: pin.cx,
    cy: pin.cy,
    rawType: pin.category,
  })),
]

const VECTOR_BY_KEY = new Map(ALL_VECTOR_OBJECTS.map((item) => [item.key, item]))

function DevEditCard({
  items,
  roomOverrides,
  pinOverrides,
  onUpdate,
  onReset,
  onClose,
  saveState,
  onFlushSave,
}) {
  const isMulti = items.length > 1
  const singleItem = items.length === 1 ? items[0] : null
  const singleOverride = singleItem
    ? singleItem.kind === 'pin'
      ? pinOverrides?.[singleItem.id]
      : roomOverrides?.[singleItem.id]
    : null

  const firstItem = items[0]
  const firstOverride = firstItem
    ? firstItem.kind === 'pin'
      ? pinOverrides?.[firstItem.id]
      : roomOverrides?.[firstItem.id]
    : null

  const [nameInput, setNameInput] = useState(
    () => (singleItem ? singleOverride?.label ?? singleItem.defaultLabel : ''),
  )
  const [colorInput, setColorInput] = useState(() =>
    normalizeHex(firstOverride?.color ?? firstItem?.defaultColor),
  )

  const handleNameChange = (e) => {
    if (isMulti || !singleItem) return
    const val = e.target.value
    setNameInput(val)
    onUpdate(singleItem, { label: val, color: colorInput })
  }

  const handleColorPicker = (e) => {
    const hex = e.target.value
    setColorInput(hex)
    if (isMulti) {
      onUpdate(items, { color: hex })
    } else if (singleItem) {
      onUpdate(singleItem, { label: nameInput, color: hex })
    }
  }

  const handleColorText = (e) => {
    const val = e.target.value
    setColorInput(val)
    if (/^#[0-9a-fA-F]{6}$/.test(val.trim())) {
      const hex = val.trim()
      if (isMulti) {
        onUpdate(items, { color: hex })
      } else if (singleItem) {
        onUpdate(singleItem, { label: nameInput, color: hex })
      }
    }
  }

  const handleResetItems = () => {
    if (singleItem) {
      setNameInput(singleItem.defaultLabel)
      setColorInput(singleItem.defaultColor)
    } else if (firstItem) {
      setColorInput(firstItem.defaultColor)
    }
    onReset(items)
  }

  const handleSaveAndClose = async () => {
    await onFlushSave?.()
    onClose()
  }

  return (
    <div
      className="dev-modal-card dev-edit-card"
      role="dialog"
      aria-label={isMulti ? `Modifier ${items.length} objets` : `Modifier ${singleItem?.id}`}
    >
      <div className="dev-modal-card__header">
        <span className="dev-modal-card__title">
          {isMulti
            ? `${items.length} sélectionnés`
            : `${singleItem.id} · ${singleItem.categoryTag}`}
        </span>
        <button
          type="button"
          className="dev-modal-card__close"
          onClick={handleSaveAndClose}
          aria-label="Fermer l'édition"
        >
          ×
        </button>
      </div>

      <label className={`dev-edit-field ${isMulti ? 'is-disabled' : ''}`}>
        <span className="dev-edit-field__label">
          Nom {isMulti ? '(verrouillé en multi-sélection)' : ''}
        </span>
        <input
          type="text"
          className="dev-modal-search"
          value={isMulti ? '' : nameInput}
          placeholder={isMulti ? 'Impossible de renommer plusieurs locaux' : undefined}
          onChange={handleNameChange}
          disabled={isMulti}
        />
      </label>

      <label className="dev-edit-field">
        <span className="dev-edit-field__label">
          {isMulti ? `Couleur (${items.length} éléments)` : 'Couleur'}
        </span>
        <div className="dev-edit-color-row">
          <input
            type="color"
            className="dev-edit-color-picker"
            value={normalizeHex(colorInput)}
            onChange={handleColorPicker}
            aria-label="Sélecteur de couleur"
          />
          <input
            type="text"
            className="dev-modal-search dev-edit-color-hex"
            value={colorInput}
            onChange={handleColorText}
            maxLength={7}
          />
        </div>
      </label>

      {saveState?.status && saveState.status !== 'idle' && (
        <div className={`dev-edit-status is-${saveState.status}`} role="status">
          {saveState.status === 'saving'
            ? 'Enregistrement en BD...'
            : saveState.status === 'error'
              ? saveState.error || 'Erreur de sauvegarde'
              : 'Enregistré dans la BD'}
        </div>
      )}

      <div className="dev-edit-actions">
        <button
          type="button"
          className="dev-modal-filter-btn"
          onClick={handleResetItems}
        >
          Réinitialiser
        </button>
        <button
          type="button"
          className="dev-modal-filter-btn is-active"
          onClick={handleSaveAndClose}
        >
          Enregistrer
        </button>
      </div>
    </div>
  )
}

export default function DevControlModal({
  isOpen,
  onClose,
  roomOverrides = null,
  pinOverrides = null,
  onUpdateOverride = null,
  onResetOverride = null,
  onSelectVectors = null,
  saveState = null,
  onFlushSave = null,
  isMobile = false,
}) {
  const [searchQuery, setSearchQuery] = useState('')
  const [activeFilter, setActiveFilter] = useState('all')
  const [scrollTop, setScrollTop] = useState(0)
  const [selectedItemKeys, setSelectedItemKeys] = useState([])
  const [isMultiSelectMode, setIsMultiSelectMode] = useState(false)
  const listRef = useRef(null)

  const selectedKeySet = useMemo(() => new Set(selectedItemKeys), [selectedItemKeys])

  const enrichedObjects = useMemo(() => {
    return ALL_VECTOR_OBJECTS.map((item) => {
      const ov = item.kind === 'room' ? roomOverrides?.[item.id] : pinOverrides?.[item.id]
      return {
        ...item,
        displayLabel: ov?.label || item.defaultLabel,
        displayColor: ov?.color || item.defaultColor,
      }
    })
  }, [roomOverrides, pinOverrides])

  const filteredObjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return enrichedObjects.filter((item) => {
      if (activeFilter !== 'all' && item.filterGroup !== activeFilter) {
        return false
      }
      if (!q) return true
      return (
        item.id.toLowerCase().includes(q) ||
        item.displayLabel.toLowerCase().includes(q) ||
        (item.roomId && item.roomId.toLowerCase().includes(q))
      )
    })
  }, [enrichedObjects, activeFilter, searchQuery])

  const selectedItems = useMemo(() => {
    return selectedItemKeys.map((k) => VECTOR_BY_KEY.get(k)).filter(Boolean)
  }, [selectedItemKeys])

  if (!isOpen) return null

  const rowHeight = isMobile ? MOBILE_ROW_HEIGHT : DESKTOP_ROW_HEIGHT
  const viewportHeight = isMobile
    ? selectedItems.length > 0
      ? MOBILE_EDIT_VIEWPORT_HEIGHT
      : MOBILE_VIEWPORT_HEIGHT
    : DESKTOP_VIEWPORT_HEIGHT

  const totalHeight = filteredObjects.length * rowHeight
  const startIndex = Math.max(0, Math.floor(scrollTop / rowHeight) - OVERSCAN)
  const visibleCount = Math.ceil(viewportHeight / rowHeight) + OVERSCAN * 2
  const endIndex = Math.min(filteredObjects.length, startIndex + visibleCount)
  const visibleItems = filteredObjects.slice(startIndex, endIndex)

  const handleSearchChange = (e) => {
    setSearchQuery(e.target.value)
    setScrollTop(0)
    if (listRef.current) listRef.current.scrollTop = 0
  }

  const handleFilterChange = (filterId) => {
    setActiveFilter(filterId)
    setScrollTop(0)
    if (listRef.current) listRef.current.scrollTop = 0
  }

  const handleToggleItemInMulti = (item) => {
    const exists = selectedKeySet.has(item.key)
    const nextKeys = exists
      ? selectedItemKeys.filter((k) => k !== item.key)
      : [...selectedItemKeys, item.key]
    setSelectedItemKeys(nextKeys)
    const nextItems = nextKeys.map((k) => VECTOR_BY_KEY.get(k)).filter(Boolean)
    onSelectVectors?.(nextItems, exists ? nextItems[nextItems.length - 1] || null : item)
  }

  const handleRowClick = (e, item) => {
    if (isMultiSelectMode || e.ctrlKey || e.metaKey || e.shiftKey) {
      handleToggleItemInMulti(item)
      return
    }
    // Sélection simple : clique sur une ligne = modifie uniquement cet élément (garde le nom éditable)
    setSelectedItemKeys([item.key])
    onSelectVectors?.([item], item)
  }

  const handleCheckClick = (e, item) => {
    e.stopPropagation()
    handleToggleItemInMulti(item)
  }

  const handleClearSelection = () => {
    onFlushSave?.()
    setSelectedItemKeys([])
    setIsMultiSelectMode(false)
    onSelectVectors?.([], null)
  }

  const handleSelectFiltered = () => {
    if (filteredObjects.length === 0) return
    const nextKeys = Array.from(
      new Set([...selectedItemKeys, ...filteredObjects.map((item) => item.key)]),
    )
    setSelectedItemKeys(nextKeys)
    const nextItems = nextKeys.map((k) => VECTOR_BY_KEY.get(k)).filter(Boolean)
    onSelectVectors?.(nextItems, filteredObjects[0])
  }

  const editCardKey = selectedItems.length === 1 ? selectedItems[0].key : `multi:${selectedItems.length}`

  return (
    <div
      className={`dev-modal-dock ${isMobile ? 'is-mobile' : ''} ${selectedItems.length > 0 ? 'has-selection' : ''}`}
      role="dialog"
      aria-label="Panneau développeur"
    >
      <div className="dev-modal-card">
        <div className="dev-modal-card__header">
          <span className="dev-modal-card__title">Dev ({filteredObjects.length})</span>
          <div className="dev-modal-card__header-actions">
            <button
              type="button"
              className={`dev-modal-filter-btn ${isMultiSelectMode ? 'is-active' : ''}`}
              onClick={() => setIsMultiSelectMode((prev) => !prev)}
              aria-pressed={isMultiSelectMode}
              title="Activer/désactiver la sélection multiple"
            >
              Multi
            </button>
            {filteredObjects.length > 0 && filteredObjects.length <= 200 && (
              <button
                type="button"
                className="dev-modal-filter-btn"
                onClick={handleSelectFiltered}
                title="Tout sélectionner dans la liste filtrée"
              >
                Tout sél.
              </button>
            )}
            {selectedItems.length > 0 && (
              <button
                type="button"
                className="dev-modal-filter-btn dev-modal-clear-btn"
                onClick={handleClearSelection}
                title="Désélectionner tout"
              >
                {selectedItems.length} sél. ×
              </button>
            )}
            <button
              type="button"
              className="dev-modal-card__close"
              onClick={onClose}
              aria-label="Fermer"
            >
              ×
            </button>
          </div>
        </div>

        <input
          type="search"
          className="dev-modal-search"
          placeholder="Rechercher un objet..."
          value={searchQuery}
          onChange={handleSearchChange}
          aria-label="Rechercher un objet vectoriel"
        />

        <div className="dev-modal-filters" role="tablist" aria-label="Filtrer par catégorie">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={activeFilter === f.id}
              className={`dev-modal-filter-btn ${activeFilter === f.id ? 'is-active' : ''}`}
              onClick={() => handleFilterChange(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div
          ref={listRef}
          className="dev-modal-lazy-list"
          style={{ height: `${viewportHeight}px` }}
          onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        >
          {filteredObjects.length === 0 ? (
            <p className="dev-modal-empty">Aucun objet trouvé.</p>
          ) : (
            <div className="dev-modal-lazy-spacer" style={{ height: `${totalHeight}px` }}>
              <div
                className="dev-modal-lazy-window"
                style={{ transform: `translateY(${startIndex * rowHeight}px)` }}
              >
                {visibleItems.map((item) => {
                  const checked = selectedKeySet.has(item.key)
                  return (
                    <div
                      key={item.key}
                      role="button"
                      tabIndex={0}
                      className={`dev-modal-row ${checked ? 'is-selected' : ''}`}
                      style={{ height: `${rowHeight}px` }}
                      onClick={(e) => handleRowClick(e, item)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          handleRowClick(e, item)
                        }
                      }}
                      aria-pressed={checked}
                    >
                      <button
                        type="button"
                        className={`dev-modal-row__check ${checked ? 'is-checked' : ''}`}
                        onClick={(e) => handleCheckClick(e, item)}
                        aria-label={checked ? `Retirer ${item.displayLabel}` : `Ajouter ${item.displayLabel} à la sélection`}
                        aria-pressed={checked}
                      >
                        {checked ? '✓' : ''}
                      </button>
                      <span
                        className="dev-modal-row__swatch"
                        style={{ backgroundColor: item.displayColor }}
                        aria-hidden="true"
                      />
                      <span className="dev-modal-row__name">{item.displayLabel}</span>
                      <span className="dev-modal-row__tag">{item.categoryTag}</span>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {selectedItems.length > 0 && (
        <DevEditCard
          key={editCardKey}
          items={selectedItems}
          roomOverrides={roomOverrides}
          pinOverrides={pinOverrides}
          onUpdate={onUpdateOverride}
          onReset={onResetOverride}
          onClose={handleClearSelection}
          saveState={saveState}
          onFlushSave={onFlushSave}
        />
      )}
    </div>
  )
}
