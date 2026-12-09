import React, { useState, useEffect } from 'react'
import { findRoute, findRouteFromPoint, resolveRoom } from '../../../utils/routing'
import { getClearInputsOnRouteEraseSetting } from '../../../utils/displaySettings'
import { SVG_UNITS_PER_METER } from '../../../utils/geoCalibration'
import LocalSearchBar from '../LocalSearchBar/LocalSearchBar'

function formatRouteEta(lengthSvg) {
  if (!Number.isFinite(lengthSvg) || lengthSvg <= 0) return ''
  const meters = lengthSvg / SVG_UNITS_PER_METER
  const minutes = Math.max(1, Math.round(meters / 75))
  return `~${minutes} min`
}
import './RoutePanel.css'

function CursorPickIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m4 4 7.07 17 2.51-7.39L21 11.07z" />
    </svg>
  )
}

export default function RoutePanel({
  onSelectRoom = null,
  onRouteChange = null,
  onSearchStart = null,
  pickingField = null,
  onTogglePick = null,
  pickedRoom = null,
  userLocation = null,
  roomOverrides = null,
}) {
  const [depart, setDepart] = useState('')
  const [destination, setDestination] = useState('')
  const [status, setStatus] = useState(null) // { type: 'ok' | 'error', text }
  const [hasRoute, setHasRoute] = useState(false)
  const [swapCount, setSwapCount] = useState(0)

  // Calcule et affiche le trajet si les deux champs sont remplis
  const computeRoute = (from, to) => {
    const result = findRoute(from, to, roomOverrides)
    if (result.error) {
      setStatus({ type: 'error', text: result.error })
      setHasRoute(false)
      onRouteChange?.(null)
      return
    }
    setStatus({
      type: 'ok',
      text: `Trajet : ${result.fromLabel || result.fromId} → ${result.toLabel || result.toId}`,
      eta: formatRouteEta(result.length),
    })
    setHasRoute(true)
    onRouteChange?.(result)
  }

  // Calcule un trajet depuis la position en direct de l'utilisateur vers un local
  const computeRouteFromLocation = (to) => {
    const result = findRouteFromPoint(userLocation, to, roomOverrides)
    if (result.error) {
      setStatus({ type: 'error', text: result.error })
      setHasRoute(false)
      onRouteChange?.(null)
      return
    }
    setStatus({
      type: 'ok',
      text: `Trajet : ${result.fromLabel || result.fromId} → ${result.toLabel || result.toId}`,
      eta: formatRouteEta(result.length),
    })
    setHasRoute(true)
    onRouteChange?.(result)
  }

  const clearRoute = () => {
    setStatus(null)
    setHasRoute(false)
    if (getClearInputsOnRouteEraseSetting()) {
      setDepart('')
      setDestination('')
    }
    onRouteChange?.(null)
  }

  const handleSwap = () => {
    setSwapCount((c) => c + 1)
    setDepart(destination)
    setDestination(depart)
    if (hasRoute && depart.trim() && destination.trim()) {
      computeRoute(destination, depart)
    }
  }

  // Entrée dans un champ, ou choix d'une suggestion : trajet si possible, sinon recherche du local
  const runSearch = (field, nextDepart, nextDest) => {
    onSearchStart?.()
    const val = field === 'depart' ? nextDepart : nextDest
    if (nextDepart.trim() && nextDest.trim()) {
      computeRoute(nextDepart, nextDest)
    } else if (field === 'destination' && !nextDepart.trim() && nextDest.trim() && userLocation) {
      computeRouteFromLocation(nextDest)
    } else if (val.trim() && onSelectRoom) {
      // Un seul champ rempli : on résout aussi les noms personnalisés et on centre la carte
      const resolved = resolveRoom(val.trim(), roomOverrides)
      onSelectRoom(resolved ? resolved.id : val.trim())
    }
  }

  const handleSuggestion = (field) => (room) => {
    if (field === 'depart') {
      setDepart(room.label)
      runSearch('depart', room.label, destination)
    } else {
      setDestination(room.label)
      runSearch('destination', depart, room.label)
    }
  }

  const handleChange = (setter) => (value) => {
    setter(value)
    if (status?.type === 'error') setStatus(null)
  }

  useEffect(() => {
    if (!pickedRoom?.roomId || !pickedRoom?.field) return
    const nextDepart = pickedRoom.field === 'depart' ? pickedRoom.roomId : depart
    const nextDest = pickedRoom.field === 'destination' ? pickedRoom.roomId : destination
    if (pickedRoom.field === 'depart') {
      setDepart(pickedRoom.roomId)
    } else {
      setDestination(pickedRoom.roomId)
    }
    if (nextDepart.trim() && nextDest.trim()) {
      computeRoute(nextDepart, nextDest)
    } else if (status?.type === 'error') {
      setStatus(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickedRoom])

  return (
    <div className="route-card" role="region" aria-label="Recherche d'itinéraire">
      <div className="route-card__inputs">
        <LocalSearchBar
          className="route-card__input-wrap"
          inputClassName="route-card__input"
          placeholder="Départ (A-3133)"
          value={depart}
          onFocus={() => onSearchStart?.()}
          onChange={handleChange(setDepart)}
          onSubmit={() => runSearch('depart', depart, destination)}
          onSelect={handleSuggestion('depart')}
          ariaLabel="Point de départ"
          roomOverrides={roomOverrides}
        >
          {onTogglePick && (
            <button
              type="button"
              className={`route-card__pick-btn ${pickingField === 'depart' ? 'is-active' : ''}`}
              onClick={() => onTogglePick('depart')}
              aria-pressed={pickingField === 'depart'}
              aria-label="Choisir le départ sur la carte"
              title="Choisir sur la carte"
            >
              <CursorPickIcon />
            </button>
          )}
        </LocalSearchBar>
        <LocalSearchBar
          className="route-card__input-wrap"
          inputClassName="route-card__input"
          placeholder="Destination (B-3300)"
          value={destination}
          onFocus={() => onSearchStart?.()}
          onChange={handleChange(setDestination)}
          onSubmit={() => runSearch('destination', depart, destination)}
          onSelect={handleSuggestion('destination')}
          ariaLabel="Destination"
          roomOverrides={roomOverrides}
        >
          {onTogglePick && (
            <button
              type="button"
              className={`route-card__pick-btn ${pickingField === 'destination' ? 'is-active' : ''}`}
              onClick={() => onTogglePick('destination')}
              aria-pressed={pickingField === 'destination'}
              aria-label="Choisir la destination sur la carte"
              title="Choisir sur la carte"
            >
              <CursorPickIcon />
            </button>
          )}
        </LocalSearchBar>
      </div>

      <button
        type="button"
        className="route-card__swap-btn"
        onClick={handleSwap}
        aria-label="Inverser départ et destination"
        title="Inverser départ et destination"
      >
        <svg
          className="route-card__swap-icon"
          style={{ transform: `rotate(${swapCount * 180}deg)` }}
          width="20"
          height="28"
          viewBox="0 0 20 28"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          {/* Left arrow pointing UP */}
          <path d="M5 23V5M2 8.5L5 5L8 8.5" />
          {/* Right arrow pointing DOWN */}
          <path d="M15 5V23M12 19.5L15 23L18 19.5" />
        </svg>
      </button>

      {status && (
        <div
          className={`route-card__status route-card__status--${status.type}`}
          role={status.type === 'error' ? 'alert' : 'status'}
        >
          <div className="route-card__status-text">
            {status.eta && <span className="route-card__eta">{status.eta}</span>}
            <span>{status.text}</span>
          </div>
          {hasRoute && (
            <button type="button" className="route-card__clear-btn" onClick={clearRoute}>
              Effacer
            </button>
          )}
        </div>
      )}
    </div>
  )
}
