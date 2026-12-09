import React, { useState, useEffect, useCallback, useRef, useLayoutEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import AuthHeader from '../../components/auth/AuthHeader/AuthHeader'
import RoutePanel from '../../components/map/RoutePanel/RoutePanel'
import AmenitiesPanel from '../../components/map/AmenitiesPanel/AmenitiesPanel'
import MapCanvas from '../../components/map/MapCanvas/MapCanvas'
import DevControlModal from '../../components/map/DevControlModal/DevControlModal'
import MobileToolbar, {
  GearIcon,
  ShopIcon,
  UserIcon,
} from '../../components/map/MobileToolbar/MobileToolbar'
import {
  getCurrentUserId,
  fetchCurrentUser,
  getSessionRole,
  getDevModeSetting,
  setDevModeSetting,
  getDevViewSettings,
  setDevViewSettings,
  fetchMapOverrides,
  saveMapOverride,
  saveMapOverridesBulk,
  deleteMapOverride,
  deleteMapOverridesBulk,
} from '../../services/auth'
import {
  loadVectorOverrides,
  saveVectorOverrides,
} from '../../utils/vectorOverrides'
import useMediaQuery, { MOBILE_QUERY } from '../../hooks/useMediaQuery'
import usePageZoomLock from '../../hooks/usePageZoomLock'
import useUserLocationAndGyro from '../../hooks/useUserLocationAndGyro'
import { applyUiTheme, getCachedTheme } from '../../utils/theme'
import './MapPage.css'

export default function MapPage() {
  const [activeAmenityId, setActiveAmenityId] = useState(null)
  const [selectedRoomId, setSelectedRoomId] = useState(null)
  const [devSelectedRoomIds, setDevSelectedRoomIds] = useState([])
  const [selectedPinId, setSelectedPinId] = useState(null)
  const [pickingField, setPickingField] = useState(null)
  const [pickedRoom, setPickedRoom] = useState(null)
  const [route, setRoute] = useState(null)
  const [theme, setTheme] = useState(() => getCachedTheme())
  const [reducedMotion, setReducedMotion] = useState(false)
  const [isDevMode, setIsDevMode] = useState(
    () => getSessionRole() === 'admin' && getDevModeSetting(),
  )
  const initialDevView = getDevViewSettings()
  const [devViewPath, setDevViewPath] = useState(() => initialDevView.devViewPath)
  const [devViewDoors, setDevViewDoors] = useState(() => initialDevView.devViewDoors)
  const [devViewNames, setDevViewNames] = useState(() => initialDevView.devViewNames)
  const [isDevModalOpen, setIsDevModalOpen] = useState(false)
  const [vectorOverrides, setVectorOverrides] = useState(() => loadVectorOverrides())
  const vectorOverridesRef = useRef(vectorOverrides)
  const [overrideSaveState, setOverrideSaveState] = useState({ status: 'idle', error: null })
  const [isLoggedIn, setIsLoggedIn] = useState(() => Boolean(getCurrentUserId()))
  const overrideSaveTimersRef = useRef(new Map())
  const pendingOverridesRef = useRef(new Map())
  const navigate = useNavigate()

  // Sur mobile : carte plein écran, itinéraire en haut, barre d'outils et commodités en bas
  const isMobile = useMediaQuery(MOBILE_QUERY)
  const [isSheetOpen, setIsSheetOpen] = useState(true)
  const [isMapReady, setIsMapReady] = useState(false)
  const [showLoader, setShowLoader] = useState(true)

  // Transition d'entrée/sortie fluide pendant le premier rendu du SVG
  useEffect(() => {
    const MIN_TRANSITION_MS = 950
    const EXIT_DURATION_MS = 540
    const startAt = performance.now()
    let raf1 = 0
    let raf2 = 0
    let readyTimer = 0
    let unmountTimer = 0
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        const elapsed = performance.now() - startAt
        const remaining = Math.max(0, MIN_TRANSITION_MS - elapsed)
        readyTimer = window.setTimeout(() => {
          setIsMapReady(true)
          unmountTimer = window.setTimeout(() => setShowLoader(false), EXIT_DURATION_MS)
        }, remaining)
      })
    })
    return () => {
      window.cancelAnimationFrame(raf1)
      window.cancelAnimationFrame(raf2)
      window.clearTimeout(readyTimer)
      window.clearTimeout(unmountTimer)
    }
  }, [])

  // Position GPS + gyroscope activés uniquement lorsque l'utilisateur clique sur le bouton de localisation (mobile uniquement)
  const [locationRequested, setLocationRequested] = useState(false)
  const [offCampusDismissed, setOffCampusDismissed] = useState(false)
  const userLoc = useUserLocationAndGyro({ enabled: isLoggedIn && locationRequested })
  // Bouton « Ma position » à 3 états, comme Google Maps : 'off' -> 'follow' -> 'compass'
  const [followMode, setFollowMode] = useState('off')

  // La carte a son propre zoom : on empêche le navigateur de zoomer toute la page
  usePageZoomLock()
  const [avatarUrl, setAvatarUrl] = useState(null)
  const [viewportInsets, setViewportInsets] = useState({ top: 0, bottom: 0 })
  const mapControlsRef = useRef(null)
  const mobileTopRef = useRef(null)
  const mobileBottomRef = useRef(null)
  const sheetTouchStartRef = useRef(null)

  // Mesure l'espace couvert par l'interface mobile pour que la caméra centre la carte dans la zone libre
  useLayoutEffect(() => {
    if (!isMobile) {
      setViewportInsets({ top: 0, bottom: 0 })
      return undefined
    }
    const measure = () => {
      const topRect = mobileTopRef.current?.getBoundingClientRect()
      const bottomRect = mobileBottomRef.current?.getBoundingClientRect()
      setViewportInsets({
        top: topRect ? Math.round(topRect.bottom) : 0,
        bottom: bottomRect ? Math.round(window.innerHeight - bottomRect.top) : 0,
      })
    }
    measure()
    const settleTimer = window.setTimeout(measure, 480)
    window.addEventListener('resize', measure)
    return () => {
      window.clearTimeout(settleTimer)
      window.removeEventListener('resize', measure)
    }
  }, [isMobile, isSheetOpen])

  // Glisser la poignée du panneau vers le bas le replie, vers le haut le déplie
  const handleSheetTouchStart = (e) => {
    sheetTouchStartRef.current = e.touches[0]?.clientY ?? null
  }
  const handleSheetTouchEnd = (e) => {
    const startY = sheetTouchStartRef.current
    sheetTouchStartRef.current = null
    const endY = e.changedTouches[0]?.clientY
    if (startY == null || endY == null) return
    const delta = endY - startY
    if (delta > 30) setIsSheetOpen(false)
    else if (delta < -30) setIsSheetOpen(true)
  }

  useEffect(() => {
    const syncAuth = () => setIsLoggedIn(Boolean(getCurrentUserId()))
    syncAuth()
    if (!getCurrentUserId()) {
      window.addEventListener('focus', syncAuth)
      return () => window.removeEventListener('focus', syncAuth)
    }

    const load = () => {
      syncAuth()
      if (!getCurrentUserId()) return
      fetchCurrentUser()
        .then((u) => {
          // themeActuel est peuplé par GET /api/users/:uid (objet Theme complet)
          const nextTheme = u.themeActuel && typeof u.themeActuel === 'object' ? u.themeActuel : null
          setTheme(nextTheme)
          applyUiTheme(nextTheme)
          setReducedMotion(Boolean(u.settings?.reducedMotion))
          setAvatarUrl(
            u.avatarActuel && typeof u.avatarActuel === 'object' ? u.avatarActuel.image || null : null,
          )
          const adminRole = u.role === 'admin' || getSessionRole() === 'admin'
          if (adminRole) {
            const devEnabled =
              typeof u.settings?.devMode === 'boolean'
                ? u.settings.devMode
                : getDevModeSetting()
            setDevModeSetting(devEnabled)
            setIsDevMode(devEnabled)
            const cachedView = getDevViewSettings()
            const nextView = {
              devViewPath:
                typeof u.settings?.devViewPath === 'boolean'
                  ? u.settings.devViewPath
                  : cachedView.devViewPath,
              devViewDoors:
                typeof u.settings?.devViewDoors === 'boolean'
                  ? u.settings.devViewDoors
                  : cachedView.devViewDoors,
              devViewNames:
                typeof u.settings?.devViewNames === 'boolean'
                  ? u.settings.devViewNames
                  : cachedView.devViewNames,
            }
            setDevViewSettings(nextView)
            setDevViewPath(nextView.devViewPath)
            setDevViewDoors(nextView.devViewDoors)
            setDevViewNames(nextView.devViewNames)
          } else {
            setIsDevMode(false)
            setIsDevModalOpen(false)
          }
        })
        .catch(() => {
          // Serveur injoignable : on garde le thème déjà affiché pour la session
        })
    }

    load()
    window.addEventListener('focus', load)
    return () => window.removeEventListener('focus', load)
  }, [])

  // Charge les noms et couleurs personnalisés enregistrés dans la base de données pour tous les utilisateurs
  useEffect(() => {
    let cancelled = false
    const syncOverrides = () => {
      fetchMapOverrides()
        .then((remote) => {
          if (cancelled) return
          vectorOverridesRef.current = remote
          setVectorOverrides(remote)
          saveVectorOverrides(remote)
        })
        .catch(() => {
          // Serveur injoignable : on conserve le cache local de la session
        })
    }
    syncOverrides()
    window.addEventListener('focus', syncOverrides)
    return () => {
      cancelled = true
      window.removeEventListener('focus', syncOverrides)
    }
  }, [])

  const persistOverrideToDb = useCallback(async (kind, vectorId, patch) => {
    setOverrideSaveState({ status: 'saving', error: null })
    try {
      await saveMapOverride(kind, vectorId, patch)
      setOverrideSaveState({ status: 'saved', error: null })
    } catch (err) {
      setOverrideSaveState({
        status: 'error',
        error: err?.message || 'Erreur lors de la sauvegarde en BD.',
      })
    }
  }, [])

  const flushPendingOverrides = useCallback(async () => {
    const entries = Array.from(pendingOverridesRef.current.entries())
    for (const [key, timer] of overrideSaveTimersRef.current.entries()) {
      window.clearTimeout(timer)
      overrideSaveTimersRef.current.delete(key)
    }
    if (entries.length === 0) return
    pendingOverridesRef.current.clear()

    if (entries.length === 1) {
      const [, entry] = entries[0]
      await persistOverrideToDb(entry.kind, entry.id, entry.patch)
      return
    }

    setOverrideSaveState({ status: 'saving', error: null })
    try {
      await saveMapOverridesBulk(
        entries.map(([, entry]) => ({
          kind: entry.kind,
          vectorId: entry.id,
          ...entry.patch,
        })),
      )
      setOverrideSaveState({ status: 'saved', error: null })
    } catch (err) {
      setOverrideSaveState({
        status: 'error',
        error: err?.message || 'Erreur lors de la sauvegarde groupée en BD.',
      })
    }
  }, [persistOverrideToDb])

  useEffect(() => {
    const timersMap = overrideSaveTimersRef.current
    return () => {
      for (const timer of timersMap.values()) {
        window.clearTimeout(timer)
      }
      timersMap.clear()
    }
  }, [])

  const handleUpdateOverrides = useCallback(
    (itemsOrItem, patch) => {
      const items = Array.isArray(itemsOrItem) ? itemsOrItem : [itemsOrItem]
      if (items.length === 0) return

      const prev = vectorOverridesRef.current
      const nextRooms = { ...prev.roomOverrides }
      const nextPins = { ...prev.pinOverrides }
      const computedPatches = []

      for (const item of items) {
        const bucket = item.kind === 'pin' ? nextPins : nextRooms
        const updatedEntry = {
          ...bucket[item.id],
          ...patch,
        }
        bucket[item.id] = updatedEntry
        computedPatches.push({
          kind: item.kind,
          id: item.id,
          patch: updatedEntry,
        })
      }

      const next = { roomOverrides: nextRooms, pinOverrides: nextPins }
      vectorOverridesRef.current = next
      setVectorOverrides(next)
      saveVectorOverrides(next)

      if (getSessionRole() !== 'admin') return

      for (const entry of computedPatches) {
        const pendingKey = `${entry.kind}:${entry.id}`
        const existingTimer = overrideSaveTimersRef.current.get(pendingKey)
        if (existingTimer) window.clearTimeout(existingTimer)
        pendingOverridesRef.current.set(pendingKey, entry)
      }

      setOverrideSaveState({ status: 'saving', error: null })

      const batchKey = items.length > 1 ? '__bulk__' : `${items[0].kind}:${items[0].id}`
      const existingBatchTimer = overrideSaveTimersRef.current.get(batchKey)
      if (existingBatchTimer) window.clearTimeout(existingBatchTimer)

      const timer = window.setTimeout(() => {
        overrideSaveTimersRef.current.delete(batchKey)
        flushPendingOverrides()
      }, 450)
      overrideSaveTimersRef.current.set(batchKey, timer)
    },
    [flushPendingOverrides],
  )

  const handleResetOverrides = useCallback(async (itemsOrItem) => {
    const items = Array.isArray(itemsOrItem) ? itemsOrItem : [itemsOrItem]
    if (items.length === 0) return

    for (const item of items) {
      const pendingKey = `${item.kind}:${item.id}`
      const existingTimer = overrideSaveTimersRef.current.get(pendingKey)
      if (existingTimer) {
        window.clearTimeout(existingTimer)
        overrideSaveTimersRef.current.delete(pendingKey)
      }
      pendingOverridesRef.current.delete(pendingKey)
    }

    const prev = vectorOverridesRef.current
    const nextRooms = { ...prev.roomOverrides }
    const nextPins = { ...prev.pinOverrides }
    for (const item of items) {
      if (item.kind === 'pin') delete nextPins[item.id]
      else delete nextRooms[item.id]
    }
    const next = { roomOverrides: nextRooms, pinOverrides: nextPins }
    vectorOverridesRef.current = next
    setVectorOverrides(next)
    saveVectorOverrides(next)

    if (getSessionRole() !== 'admin') return
    setOverrideSaveState({ status: 'saving', error: null })
    try {
      if (items.length === 1) {
        await deleteMapOverride(items[0].kind, items[0].id)
      } else {
        await deleteMapOverridesBulk(
          items.map((item) => ({ kind: item.kind, vectorId: item.id })),
        )
      }
      setOverrideSaveState({ status: 'saved', error: null })
    } catch (err) {
      setOverrideSaveState({
        status: 'error',
        error: err?.message || 'Erreur lors de la réinitialisation en BD.',
      })
    }
  }, [])

  const handleSelectVectors = useCallback((selectedItems, focusItem = null) => {
    const list = Array.isArray(selectedItems) ? selectedItems : selectedItems ? [selectedItems] : []
    const roomIds = []
    for (const it of list) {
      if (it.kind === 'pin') {
        if (it.roomId) roomIds.push(it.roomId)
      } else {
        roomIds.push(it.id)
      }
    }
    setDevSelectedRoomIds(roomIds)

    const target = focusItem || list[list.length - 1] || null
    if (!target) {
      setSelectedPinId(null)
      return
    }
    if (target.kind === 'pin') {
      setSelectedPinId(target.id)
      if (target.roomId) setSelectedRoomId(target.roomId)
    } else {
      setSelectedPinId(null)
      setSelectedRoomId(target.id)
    }
  }, [])

  const handleMapRoomSelect = useCallback(
    (roomId) => {
      setSelectedRoomId(roomId)
      if (isMobile) setIsSheetOpen(false)
      if (pickingField) {
        setPickedRoom({ field: pickingField, roomId, seq: Date.now() })
        setPickingField(null)
      }
    },
    [pickingField, isMobile],
  )

  const handleExploreStart = useCallback(() => {
    setIsSheetOpen(false)
  }, [])

  const handleTogglePick = useCallback((field) => {
    setPickingField((prev) => (prev === field ? null : field))
  }, [])

  const { refreshLocation, position: userPosition, hasHeading: userHasHeading } = userLoc

  // 1er tap : centre sur ma position et la suit. 2e tap : mode boussole (la carte tourne avec moi).
  // 3e tap : retour au suivi, Nord en haut. Déplacer la carte à la main arrête le suivi.
  const handleLocate = useCallback(async () => {
    if (isMobile) setIsSheetOpen(false)
    if (!isLoggedIn) {
      mapControlsRef.current?.recenter()
      return
    }
    if (followMode === 'off' || !userPosition) {
      if (!locationRequested) setLocationRequested(true)
      setOffCampusDismissed(false)
      const updated = await refreshLocation()
      const targetPos = updated?.position || userPosition
      if (targetPos) {
        mapControlsRef.current?.focusLocation(targetPos)
        setFollowMode('follow')
      }
      return
    }
    if (followMode === 'follow') {
      setFollowMode(userHasHeading ? 'compass' : 'follow')
      if (!userHasHeading) mapControlsRef.current?.focusLocation(userPosition)
      return
    }
    setFollowMode('follow')
  }, [isLoggedIn, isMobile, locationRequested, refreshLocation, userPosition, followMode, userHasHeading])

  const devToggle = isDevMode && (
    <button
      type="button"
      className={`${isMobile ? 'mobile-toolbar__dev' : 'map-page-dev-btn'} ${isDevModalOpen ? 'is-open' : ''}`}
      onClick={() => {
        setIsDevModalOpen((prev) => {
          const next = !prev
          if (next && isMobile) setIsSheetOpen(false)
          if (!next) setDevSelectedRoomIds([])
          return next
        })
      }}
      aria-pressed={isDevModalOpen}
    >
      Dev
    </button>
  )

  return (
    <div className={`map-page-screen ${isMobile ? 'is-mobile' : ''} ${pickingField ? 'is-picking-room' : ''}`}>
      {showLoader && (
        <div
          className={`map-page-loader ${isMapReady ? 'is-hidden' : ''}`}
          role="status"
          aria-live="polite"
        >
          <svg
            className="map-page-loader__route"
            viewBox="0 0 1200 220"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              className="map-page-loader__route-track"
              d="M -40 165 C 180 215, 290 35, 510 115 C 720 190, 860 30, 1240 110"
              fill="none"
            />
            <path
              className="map-page-loader__route-dash"
              d="M -40 165 C 180 215, 290 35, 510 115 C 720 190, 860 30, 1240 110"
              fill="none"
            />
          </svg>
          <div className="map-page-loader__center">
            <img
              className="map-page-loader__m-logo"
              src="/momo-m-logo.png"
              alt="MOMO-MAP"
            />
          </div>
        </div>
      )}

      {(userLoc.status === 'anchored' || userLoc.status === 'denied') && !offCampusDismissed && (
        <div className="map-offcampus-toast" role="status" aria-live="polite">
          <span>
            {userLoc.status === 'denied'
              ? 'Localisation refusée ou indisponible — vérifiez les permissions.'
              : 'Vous n’êtes pas près du collège — position ancrée sur le campus.'}
          </span>
          <button
            type="button"
            className="map-offcampus-toast__close"
            onClick={() => setOffCampusDismissed(true)}
            aria-label="Fermer le message"
          >
            ×
          </button>
        </div>
      )}

      {/* Carte interactive plein écran */}
      <MapCanvas
        theme={theme}
        reducedMotion={reducedMotion}
        showRoomNames={isDevMode && devViewNames}
        showPins={isDevMode && devViewDoors}
        showCorridorPath={isDevMode && devViewPath}
        activeAmenityId={activeAmenityId}
        selectedRoomId={selectedRoomId}
        selectedRoomIds={isDevModalOpen ? devSelectedRoomIds : null}
        selectedPinId={selectedPinId}
        onSelectRoom={handleMapRoomSelect}
        onExploreStart={isMobile ? handleExploreStart : undefined}
        isPickingRoom={Boolean(pickingField)}
        roomOverrides={vectorOverrides.roomOverrides}
        pinOverrides={vectorOverrides.pinOverrides}
        route={route}
        hideOverlayControls={isMobile}
        viewportInsets={viewportInsets}
        controlRef={mapControlsRef}
        userLocationStore={userLoc.store}
        showUserLocation={isMobile && userLoc.visible}
        followMode={followMode}
        onFollowModeChange={setFollowMode}
        onLocate={isMobile && isLoggedIn ? handleLocate : null}
      />

      {isDevMode && (
        <>
          {!isMobile && devToggle}
          <DevControlModal
            isOpen={isDevModalOpen}
            onClose={() => {
              flushPendingOverrides()
              setIsDevModalOpen(false)
            }}
            roomOverrides={vectorOverrides.roomOverrides}
            pinOverrides={vectorOverrides.pinOverrides}
            onUpdateOverride={handleUpdateOverrides}
            onResetOverride={handleResetOverrides}
            onSelectVectors={handleSelectVectors}
            saveState={overrideSaveState}
            onFlushSave={flushPendingOverrides}
            isMobile={isMobile}
          />
        </>
      )}

      {isMobile ? (
        <>
          {/* Haut : espace supérieur fondu + recherche d'itinéraire */}
          <header ref={mobileTopRef} className="map-mobile-top">
            <RoutePanel
              onSelectRoom={(rid) => {
                setSelectedRoomId(rid)
                setIsSheetOpen(false)
              }}
              onRouteChange={(nextRoute) => {
                setRoute(nextRoute)
                if (nextRoute) setIsSheetOpen(false)
              }}
              onSearchStart={() => setIsSheetOpen(false)}
              pickingField={pickingField}
              onTogglePick={handleTogglePick}
              pickedRoom={pickedRoom}
              userLocation={userLoc.visible ? userLoc.position : null}
              roomOverrides={vectorOverrides.roomOverrides}
            />
          </header>

          {/* Bas : barre d'outils + panneau des commodités */}
          <div ref={mobileBottomRef} className="map-mobile-bottom">
            {/* Local sélectionné : badge flottant au-dessus de la barre d'outils */}
            {selectedRoomId && !pickingField && (
              <div className="map-mobile-selected" role="status" aria-live="polite">
                <span className="map-mobile-selected__dot" aria-hidden="true" />
                <span className="map-mobile-selected__text">
                  <span className="map-mobile-selected__caption">Local sélectionné</span>
                  <strong className="map-mobile-selected__room">
                    {vectorOverrides.roomOverrides?.[selectedRoomId]?.label || selectedRoomId}
                  </strong>
                </span>
                <button
                  type="button"
                  className="map-mobile-selected__close"
                  onClick={() => {
                    setSelectedRoomId(null)
                    setSelectedPinId(null)
                  }}
                  aria-label="Désélectionner le local"
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      d="M6 6l12 12M18 6L6 18"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              </div>
            )}
            <MobileToolbar
              onLocate={handleLocate}
              followMode={followMode}
              locationStatus={userLoc.status}
              onOpenSettings={() => navigate('/settings')}
              onOpenShop={() => navigate('/shop')}
              onOpenProfile={() => navigate('/settings')}
              avatarUrl={avatarUrl}
              devButton={devToggle || null}
            />
            <section
              className={`map-mobile-sheet ${isSheetOpen ? 'is-open' : 'is-collapsed'}`}
              aria-label="Commodités"
            >
              <button
                type="button"
                className="map-mobile-sheet__handle"
                onClick={() => setIsSheetOpen((prev) => !prev)}
                onTouchStart={handleSheetTouchStart}
                onTouchEnd={handleSheetTouchEnd}
                aria-expanded={isSheetOpen}
                aria-controls="map-mobile-sheet-body"
                aria-label={isSheetOpen ? 'Replier les commodités' : 'Afficher les commodités'}
              >
                <span className="map-mobile-sheet__grabber" aria-hidden="true" />
              </button>
              <div
                id="map-mobile-sheet-body"
                className="map-mobile-sheet__body"
                aria-hidden={!isSheetOpen}
              >
                <div className="map-mobile-sheet__inner">
                  <AmenitiesPanel
                    layout="grid"
                    activeAmenityId={activeAmenityId}
                    onSelectAmenity={setActiveAmenityId}
                  />
                </div>
              </div>
            </section>
          </div>
        </>
      ) : (
        /* Ordinateur : barre latérale flottante à gauche */
        <aside className="map-page-sidebar" aria-label="Navigation et commodités">
          <AuthHeader className="map-page-sidebar__logo" showSubtitle={false} />
          <div className="map-page-sidebar__nav">
            <button
              type="button"
              className="map-page-nav-btn"
              onClick={() => navigate('/shop')}
              aria-label="Boutique"
              title="Boutique"
            >
              <ShopIcon />
            </button>
            <button
              type="button"
              className="map-page-nav-btn"
              onClick={() => navigate('/settings')}
              aria-label="Paramètres"
              title="Paramètres"
            >
              <GearIcon />
            </button>
            <button
              type="button"
              className="map-page-nav-btn map-page-nav-btn--avatar"
              onClick={() => navigate('/settings')}
              aria-label="Mon profil"
              title="Mon profil"
            >
              {avatarUrl ? <img src={avatarUrl} alt="" /> : <UserIcon />}
            </button>
          </div>
          <RoutePanel
            onSelectRoom={setSelectedRoomId}
            onRouteChange={setRoute}
            pickingField={pickingField}
            onTogglePick={handleTogglePick}
            pickedRoom={pickedRoom}
            userLocation={userLoc.visible ? userLoc.position : null}
            roomOverrides={vectorOverrides.roomOverrides}
          />
          <AmenitiesPanel
            activeAmenityId={activeAmenityId}
            onSelectAmenity={setActiveAmenityId}
          />
        </aside>
      )}
    </div>
  )
}

// Logo du Collège Montmorency : placer le fichier officiel dans frontend/public/logo-montmorency.svg.
// Tant qu'il est absent, on affiche le nom du Collège en texte.
const LOGO_URL = '/logo.png'

function MapLogo() {
  const [failed, setFailed] = useState(false)
  if (failed) {
    return (
      <div className="map-mobile-logo map-mobile-logo--text" aria-label="Collège Montmorency">
        <span>Collège</span>
        <span>Montmorency</span>
      </div>
    )
  }
  return (
    <img
      className="map-mobile-logo"
      src={LOGO_URL}
      alt="Collège Montmorency"
      onError={() => setFailed(true)}
    />
  )
}
