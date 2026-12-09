// hooks/useUserLocationAndGyro.js
// Position GPS de l'utilisateur connecté et orientation du téléphone, façon Google Maps :
//  - chaque mesure GPS passe par un filtre de Kalman (utils/locationFilter.js) qui écarte
//    les mesures aberrantes et pondère selon la précision annoncée par le téléphone ;
//  - entre deux mesures, le point glisse en douceur (et prolonge le mouvement si on marche) ;
//  - la boussole est corrigée de la déclinaison magnétique (Nord magnétique -> Nord vrai) ;
//  - la position animée est diffusée par un « store » (abonnement) pour ne pas re-rendre
//    toute la carte à chaque image.
// Pas de fausse position : tant que le GPS n'a rien donné, aucun point n'est affiché.
import { useEffect, useRef, useState, useCallback } from 'react'
import {
  SVG_UNITS_PER_METER,
  lerpAngle,
  magneticToTrueHeading,
  normalizeAngle360,
  projectGpsToMap,
} from '../utils/geoCalibration'
import {
  UNUSABLE_ACCURACY_M,
  createLocationFilter,
  createLocationStore,
} from '../utils/locationFilter'
import { buildRouteGeometry, pointAtProgress, projectOntoRoute } from '../utils/routeSnap'

// Sans nouvelle mesure depuis ce délai, le point devient gris (position périmée)
const STALE_AFTER_MS = 25000
// Constantes de lissage de l'affichage (plus grand = suit plus vite)
const POSITION_SMOOTHING = 6
const HEADING_SMOOTHING = 9
// Au-delà de ce saut (après un rejet / une réinitialisation du filtre), le point se téléporte
const TELEPORT_DISTANCE_SVG = 60 * SVG_UNITS_PER_METER
// Le cap GPS (direction de déplacement) remplace la boussole si elle se tait depuis ce délai
const COMPASS_SILENCE_MS = 3000
// Une mesure plus vieille que ça (position en cache rendue par iOS) est ignorée
const MAX_FIX_AGE_MS = 15000
// Sans mesure exploitable depuis ce délai alors qu'on ne reçoit que des positions approximatives,
// on prévient l'utilisateur (« Position exacte » désactivée sur iPhone, intérieur, etc.)
const APPROXIMATE_WARN_AFTER_MS = 8000

// --- Accroche sur l'itinéraire (navigation façon Google Maps) ---
// On s'accroche au tracé si l'on en est à moins de cette distance (bornée par la précision GPS)…
const SNAP_ENTER_MIN_M = 10
const SNAP_ENTER_MAX_M = 25
// …et on le quitte au-delà de cette marge supplémentaire (hystérésis : pas de clignotement)
const SNAP_EXIT_EXTRA_M = 12
// Un recul plus petit que ça le long du tracé est du bruit GPS : ignoré (le point n'oscille pas)
const SNAP_BACKTRACK_TOLERANCE_M = 8
// Saut le long du tracé toléré sans pénalité lors de la projection (portions voisines du trajet)
const SNAP_FREE_JUMP_M = 20
// Vitesse de glissement le long du tracé et de la transition accroché/libre
const SNAP_PROGRESS_SMOOTHING = 5
const SNAP_BLEND_SMOOTHING = 4

function getScreenOrientationAngle() {
  if (typeof window === 'undefined') return 0
  if (typeof window.screen?.orientation?.angle === 'number') return window.screen.orientation.angle
  if (typeof window.orientation === 'number') return window.orientation
  return 0
}

// Cap magnétique du haut de l'écran (degrés horaires depuis le Nord magnétique), ou null
function extractMagneticHeading(event) {
  if (!event) return null
  const screenAngle = getScreenOrientationAngle()
  // iOS Safari : cap boussole fourni directement (par rapport au Nord magnétique)
  if (typeof event.webkitCompassHeading === 'number' && Number.isFinite(event.webkitCompassHeading)) {
    return normalizeAngle360(event.webkitCompassHeading + screenAngle)
  }
  // Android : alpha tourne dans le sens anti-horaire depuis le Nord
  if (typeof event.alpha === 'number' && Number.isFinite(event.alpha)) {
    return normalizeAngle360(360 - event.alpha + screenAngle)
  }
  return null
}

function requiresIosSensorPermission() {
  return (
    typeof window !== 'undefined' &&
    typeof window.DeviceOrientationEvent !== 'undefined' &&
    typeof window.DeviceOrientationEvent.requestPermission === 'function'
  )
}

const createSnapState = () => ({ on: false, weight: 0, targetProgress: null, shownProgress: null })

export default function useUserLocationAndGyro({ enabled = false, route = null } = {}) {
  // État React : seulement ce qui change rarement (une fois par mesure GPS au plus)
  const [position, setPosition] = useState(null) // position filtrée { x, y } (unités SVG)
  const [accuracySvg, setAccuracySvg] = useState(null)
  const [hasHeading, setHasHeading] = useState(false)
  const [status, setStatus] = useState('idle') // idle | locating | live | anchored | approximate | denied | unavailable
  const [needsCompassPermission, setNeedsCompassPermission] = useState(() =>
    requiresIosSensorPermission(),
  )

  // Position et cap animés, diffusés à chaque image (point bleu, caméra qui suit).
  // Créé une seule fois via un initialisateur paresseux (pas de re-création à chaque rendu).
  const [store] = useState(() => createLocationStore())

  const filterRef = useRef(null)
  const offCampusOriginRef = useRef(null)
  const lastFixAtRef = useRef(0)
  const lastGeoTimestampRef = useRef(0) // horodatage (GPS) de la dernière mesure traitée
  const approximateSinceRef = useRef(0) // depuis quand on ne reçoit que des positions approximatives
  const headingTargetRef = useRef(null) // cap visé (Nord vrai)
  const headingAccuracyRef = useRef(25) // incertitude du cap (degrés) -> largeur du cône
  const lastCompassAtRef = useRef(0)
  const hasAbsoluteEventRef = useRef(false)
  const hasHeadingRef = useRef(false)
  const sensorsAttachedRef = useRef(false)
  const mountedRef = useRef(true)
  const routeGeomRef = useRef(null) // itinéraire actif (géométrie pré-calculée) ou null
  const snapRef = useRef(createSnapState())

  // Itinéraire sélectionné : le point de localisation s'y accroche (voir l'animation plus bas)
  useEffect(() => {
    routeGeomRef.current = buildRouteGeometry(route?.points)
    snapRef.current = createSnapState()
  }, [route])

  const markHeadingAvailable = useCallback(() => {
    if (hasHeadingRef.current) return
    hasHeadingRef.current = true
    setHasHeading(true)
  }, [])

  // Une mesure GPS (watchPosition ou getCurrentPosition)
  const handleGeoPosition = useCallback(
    (geoPos) => {
      if (!mountedRef.current || !geoPos?.coords) return null
      const { latitude, longitude, accuracy, speed, heading: gpsHeading } = geoPos.coords
      if (!filterRef.current) filterRef.current = createLocationFilter()
      const filter = filterRef.current
      const current = () => ({ position: filter.estimateSvg(), heading: headingTargetRef.current })
      const now = Date.now()

      // 1) Mesures en double, dans le désordre ou en cache : getCurrentPosition et watchPosition
      //    tournent en même temps, et iOS renvoie volontiers une ancienne position mémorisée
      //    (parfois prise ailleurs). Une telle mesure plaçait le point au mauvais endroit.
      const geoTs = Number.isFinite(geoPos.timestamp) ? geoPos.timestamp : now
      if (geoTs <= lastGeoTimestampRef.current) return current()
      if (now - geoTs > MAX_FIX_AGE_MS) return current()
      lastGeoTimestampRef.current = geoTs

      // 2) Position approximative (iPhone : « Position exacte » désactivée, ou précision qui saute
      //    soudain à plusieurs km) : inutilisable sur un campus d'environ 1 km. On ne l'affiche pas
      //    et on ne s'en sert pas pour décider « hors campus » (sinon le point était ancré au
      //    centre du collège, loin de la vraie position).
      if (!Number.isFinite(accuracy) || accuracy > UNUSABLE_ACCURACY_M) {
        if (!approximateSinceRef.current) approximateSinceRef.current = now
        if (
          now - approximateSinceRef.current > APPROXIMATE_WARN_AFTER_MS &&
          now - lastFixAtRef.current > APPROXIMATE_WARN_AFTER_MS
        ) {
          setStatus('approximate')
        }
        return current()
      }
      approximateSinceRef.current = 0

      const { point, isOffCampus } = projectGpsToMap(latitude, longitude, offCampusOriginRef)
      // 3) Le filtre travaille avec l'horloge du téléphone (Date.now()), la même que l'animation :
      //    avant, il mélangeait l'heure du GPS et Date.now().
      const accepted = filter.update(point, accuracy, now, speed)
      if (!accepted) return current()
      lastFixAtRef.current = now

      // Sans boussole (ou boussole muette), on utilise la direction de déplacement du GPS
      if (
        Number.isFinite(gpsHeading) &&
        gpsHeading >= 0 &&
        Number.isFinite(speed) &&
        speed > 0.8 &&
        Date.now() - lastCompassAtRef.current > COMPASS_SILENCE_MS
      ) {
        headingTargetRef.current = normalizeAngle360(gpsHeading) // déjà par rapport au Nord vrai
        headingAccuracyRef.current = 30
        markHeadingAvailable()
      }

      const estimate = filter.estimateSvg()
      setPosition(estimate)
      setAccuracySvg(filter.accuracyMeters() * SVG_UNITS_PER_METER)
      setStatus(isOffCampus ? 'anchored' : 'live')
      return { position: estimate, heading: headingTargetRef.current }
    },
    [markHeadingAvailable],
  )

  // Boussole (orientation absolue du téléphone)
  const attachSensorListeners = useCallback(() => {
    if (typeof window === 'undefined' || sensorsAttachedRef.current) return () => {}

    const onOrientation = (event) => {
      const isIosCompass =
        typeof event.webkitCompassHeading === 'number' && Number.isFinite(event.webkitCompassHeading)
      const isAbsolute = event.type === 'deviceorientationabsolute' || event.absolute === true
      // Une orientation « relative » n'est pas liée au Nord : inutilisable pour une boussole
      if (!isIosCompass && !isAbsolute) return
      if (event.type === 'deviceorientationabsolute') hasAbsoluteEventRef.current = true
      else if (hasAbsoluteEventRef.current && !isIosCompass) return // évite les doublons Android

      const magnetic = extractMagneticHeading(event)
      if (magnetic == null) return
      headingTargetRef.current = magneticToTrueHeading(magnetic)
      lastCompassAtRef.current = Date.now()
      // iOS donne la précision de la boussole : cône plus large si elle est mal calibrée
      const iosAccuracy = event.webkitCompassAccuracy
      headingAccuracyRef.current =
        Number.isFinite(iosAccuracy) && iosAccuracy >= 0
          ? Math.round(Math.min(60, Math.max(12, iosAccuracy)))
          : 25
      markHeadingAvailable()
    }

    window.addEventListener('deviceorientationabsolute', onOrientation, true)
    window.addEventListener('deviceorientation', onOrientation, true)
    sensorsAttachedRef.current = true

    return () => {
      window.removeEventListener('deviceorientationabsolute', onOrientation, true)
      window.removeEventListener('deviceorientation', onOrientation, true)
      sensorsAttachedRef.current = false
    }
  }, [markHeadingAvailable])

  // Permission iOS pour la boussole (doit être appelée sur un tap de l'utilisateur)
  const requestSensorPermissions = useCallback(async () => {
    if (typeof window === 'undefined') return false
    try {
      if (typeof window.DeviceOrientationEvent?.requestPermission === 'function') {
        const res = await window.DeviceOrientationEvent.requestPermission()
        if (res !== 'granted') return false
      }
      setNeedsCompassPermission(false)
      attachSensorListeners()
      return true
    } catch {
      return false
    }
  }, [attachSensorListeners])

  // Bouton « Ma position » : permission boussole (iOS) + mesure GPS fraîche
  const refreshLocation = useCallback(async () => {
    if (!enabled) return null
    if (requiresIosSensorPermission()) await requestSensorPermissions()
    else if (!sensorsAttachedRef.current) attachSensorListeners()

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setStatus('unavailable')
      return null
    }
    const fallback = () => {
      const estimate = filterRef.current?.estimateSvg() || null
      return estimate ? { position: estimate, heading: headingTargetRef.current } : null
    }
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (geoPos) => {
          const res = handleGeoPosition(geoPos)
          resolve(res?.position ? res : fallback())
        },
        (err) => {
          if (err?.code === 1) setStatus('denied')
          resolve(fallback())
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 10000 },
      )
    })
  }, [enabled, requestSensorPermissions, attachSensorListeners, handleGeoPosition])

  // Effet principal : écoute GPS + boussole + animation du point
  useEffect(() => {
    mountedRef.current = true
    if (!enabled) {
      filterRef.current = null
      offCampusOriginRef.current = null
      lastGeoTimestampRef.current = 0
      approximateSinceRef.current = 0
      lastFixAtRef.current = 0
      headingTargetRef.current = null
      hasAbsoluteEventRef.current = false
      store.set(null)
      setPosition(null)
      setStatus('idle')
      return undefined
    }

    setStatus((prev) => (prev === 'idle' ? 'locating' : prev))
    let detachSensors = () => {}
    if (!requiresIosSensorPermission()) detachSensors = attachSensorListeners()

    let watchId = null
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      const onError = (err) => {
        if (!mountedRef.current) return
        if (err?.code === 1) setStatus('denied')
      }
      // Première position (fraîche : une position en cache d'iOS peut être très fausse), puis suivi continu
      navigator.geolocation.getCurrentPosition(handleGeoPosition, onError, {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 10000,
      })
      watchId = navigator.geolocation.watchPosition(handleGeoPosition, onError, {
        enableHighAccuracy: true,
        maximumAge: 0,
        timeout: 20000,
      })
    } else {
      setStatus('unavailable')
    }

    // Animation : le point affiché glisse vers la position estimée, le cône vers le cap mesuré
    let rafId = null
    let lastTick = performance.now()
    let displayed = null
    let displayedHeading = null

    const tick = (now) => {
      const dt = Math.min((now - lastTick) / 1000, 0.1)
      lastTick = now
      const filter = filterRef.current

      if (filter?.hasFix()) {
        const target = filter.predictSvg(Date.now())
        if (!displayed || Math.hypot(target.x - displayed.x, target.y - displayed.y) > TELEPORT_DISTANCE_SVG) {
          displayed = { ...target }
        } else {
          const a = 1 - Math.exp(-dt * POSITION_SMOOTHING)
          displayed = {
            x: displayed.x + (target.x - displayed.x) * a,
            y: displayed.y + (target.y - displayed.y) * a,
          }
        }

        // Itinéraire actif : le point est projeté sur le tracé et glisse le long de celui-ci
        let shown = displayed
        let onRoute = false
        const geom = routeGeomRef.current
        if (geom) {
          const snap = snapRef.current
          const proj = projectOntoRoute(
            geom,
            target,
            snap.targetProgress,
            SNAP_FREE_JUMP_M * SVG_UNITS_PER_METER,
          )
          const distM = proj.dist / SVG_UNITS_PER_METER
          const enterM = Math.max(SNAP_ENTER_MIN_M, Math.min(SNAP_ENTER_MAX_M, filter.accuracyMeters()))
          snap.on = snap.on ? distM < enterM + SNAP_EXIT_EXTRA_M : distM < enterM

          if (snap.on) {
            let s = proj.progress
            // Le bruit GPS ne fait pas reculer le point ; un vrai demi-tour, si
            const back = snap.targetProgress == null ? 0 : snap.targetProgress - s
            if (back > 0 && back < SNAP_BACKTRACK_TOLERANCE_M * SVG_UNITS_PER_METER) {
              s = snap.targetProgress
            }
            snap.targetProgress = s
            if (
              snap.shownProgress == null ||
              snap.weight < 0.05 ||
              Math.abs(s - snap.shownProgress) > TELEPORT_DISTANCE_SVG
            ) {
              snap.shownProgress = s
            } else {
              snap.shownProgress +=
                (s - snap.shownProgress) * (1 - Math.exp(-dt * SNAP_PROGRESS_SMOOTHING))
            }
          } else {
            // Hors du tracé : on suit la projection pour se raccrocher en douceur ensuite
            snap.targetProgress = proj.progress
            snap.shownProgress = proj.progress
          }

          snap.weight += ((snap.on ? 1 : 0) - snap.weight) * (1 - Math.exp(-dt * SNAP_BLEND_SMOOTHING))
          if (snap.weight > 0.001) {
            const routePt = pointAtProgress(geom, snap.shownProgress)
            shown = {
              x: displayed.x + (routePt.x - displayed.x) * snap.weight,
              y: displayed.y + (routePt.y - displayed.y) * snap.weight,
            }
          }
          onRoute = snap.on
        }

        const headingTarget = headingTargetRef.current
        if (headingTarget != null) {
          displayedHeading =
            displayedHeading == null
              ? headingTarget
              : normalizeAngle360(
                  lerpAngle(displayedHeading, headingTarget, 1 - Math.exp(-dt * HEADING_SMOOTHING)),
                )
        }

        store.set({
          x: shown.x,
          y: shown.y,
          onRoute,
          heading: displayedHeading,
          headingAccuracy: headingAccuracyRef.current,
          accuracy: filter.accuracyMeters() * SVG_UNITS_PER_METER,
          stale: Date.now() - lastFixAtRef.current > STALE_AFTER_MS,
        })
      }

      rafId = window.requestAnimationFrame(tick)
    }
    rafId = window.requestAnimationFrame(tick)

    return () => {
      mountedRef.current = false
      if (watchId != null && navigator.geolocation) navigator.geolocation.clearWatch(watchId)
      if (rafId != null) window.cancelAnimationFrame(rafId)
      detachSensors()
    }
  }, [enabled, attachSensorListeners, handleGeoPosition, store])

  return {
    visible: Boolean(enabled && position),
    position: enabled ? position : null, // position filtrée, mise à jour à chaque mesure GPS
    accuracySvg,
    hasHeading: enabled && hasHeading,
    status: enabled
      ? position
        ? status
        : status === 'denied' || status === 'approximate'
          ? status
          : 'locating'
      : 'idle',
    needsCompassPermission,
    store, // position et cap animés (abonnement), pour la carte
    refreshLocation,
    requestSensorPermissions,
  }
}
