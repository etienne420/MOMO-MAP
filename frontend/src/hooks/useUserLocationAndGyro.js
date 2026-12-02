// hooks/useUserLocationAndGyro.js
// Suit la position GPS de l'utilisateur connecté, lit l'orientation du téléphone
// (gyroscope / boussole), prédit le déplacement entre les mises à jour GPS (dead reckoning)
// et recale en douceur le point sur la position réelle si la prédiction diverge.
import { useEffect, useRef, useState, useCallback } from 'react'
import {
  CAMPUS_ANCHOR_SVG,
  SVG_UNITS_PER_METER,
  createPositionPredictor,
  lerpAngle,
  normalizeAngle360,
  projectGpsToMap,
  shortestAngleDelta,
} from '../utils/geoCalibration'

function getScreenOrientationAngle() {
  if (typeof window === 'undefined') return 0
  if (typeof window.screen?.orientation?.angle === 'number') {
    return window.screen.orientation.angle
  }
  if (typeof window.orientation === 'number') {
    return window.orientation
  }
  return 0
}

function extractCompassHeading(event) {
  if (!event) return null
  const screenAngle = getScreenOrientationAngle()

  // iOS Safari fournit directement le cap boussole (degrés horaires depuis le Nord)
  if (typeof event.webkitCompassHeading === 'number' && Number.isFinite(event.webkitCompassHeading)) {
    return normalizeAngle360(event.webkitCompassHeading + screenAngle)
  }

  // Android / standard : alpha tourne dans le sens anti-horaire depuis le Nord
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

export default function useUserLocationAndGyro({ enabled = false } = {}) {
  const [position, setPosition] = useState(null) // { x, y } affiché (prédit / recalé)
  const [actualPosition, setActualPosition] = useState(null) // { x, y } réel du dernier GPS
  const [heading, setHeading] = useState(null) // degrés horaires depuis le Nord vrai (0..360)
  const [accuracySvg, setAccuracySvg] = useState(32) // rayon d'incertitude en unités SVG
  const [isCorrecting, setIsCorrecting] = useState(false)
  const [status, setStatus] = useState('idle') // 'idle' | 'locating' | 'live' | 'anchored' | 'fallback'
  const [needsCompassPermission, setNeedsCompassPermission] = useState(() =>
    requiresIosSensorPermission(),
  )

  const predictorRef = useRef(null)
  const offCampusOriginRef = useRef(null)
  const headingRef = useRef(null)
  const hasAbsoluteHeadingRef = useRef(false)
  const motionSpeedRef = useRef(0)
  const lastMotionStepAtRef = useRef(0)
  const lastGravityRef = useRef({ x: 0, y: 0, z: 9.81 })
  const sensorsAttachedRef = useRef(false)
  const mountedRef = useRef(true)

  const ensurePredictor = useCallback((initialPos = CAMPUS_ANCHOR_SVG) => {
    if (!predictorRef.current) {
      predictorRef.current = createPositionPredictor(initialPos)
    }
    return predictorRef.current
  }, [])

  // Applique une coordonnée GPS (watchPosition ou getCurrentPosition)
  const handleGeoPosition = useCallback(
    (geoPos, { forceSnap = false } = {}) => {
      if (!mountedRef.current || !geoPos?.coords) return null
      const { latitude, longitude, accuracy, speed, heading: gpsHeading } = geoPos.coords
      const { point, isOffCampus } = projectGpsToMap(latitude, longitude, offCampusOriginRef)

      const isFirstFix = !predictorRef.current
      const predictor = ensurePredictor(point)
      const snap = predictor.applyGpsFix(point, {
        timestamp: geoPos.timestamp || Date.now(),
        speedMps: typeof speed === 'number' && speed >= 0 ? speed : undefined,
        forceSnap: forceSnap || isFirstFix,
      })

      // Si aucun capteur gyroscope n'a encore répondu mais que le GPS fournit un cap de déplacement
      if (
        headingRef.current == null &&
        typeof gpsHeading === 'number' &&
        Number.isFinite(gpsHeading) &&
        gpsHeading >= 0 &&
        (typeof speed !== 'number' || speed > 0.4)
      ) {
        headingRef.current = normalizeAngle360(gpsHeading)
        setHeading(headingRef.current)
      }

      const clampedAccMeters = Math.max(4, Math.min(45, Number.isFinite(accuracy) ? accuracy : 12))
      setAccuracySvg(clampedAccMeters * SVG_UNITS_PER_METER)
      setActualPosition(snap.actual)
      setPosition(snap.displayed)
      setIsCorrecting(snap.isCorrecting)
      setStatus(isOffCampus ? 'anchored' : 'live')

      return {
        position: snap.displayed,
        actualPosition: snap.actual,
        heading: headingRef.current,
      }
    },
    [ensurePredictor],
  )

  // Attache les écouteurs gyroscope / boussole et accéléromètre
  const attachSensorListeners = useCallback(() => {
    if (typeof window === 'undefined' || sensorsAttachedRef.current) return () => {}

    const onOrientation = (event) => {
      // Préfère l'orientation absolue (Nord magnétique/vrai) quand disponible
      if (event.type === 'deviceorientationabsolute' || event.absolute === true) {
        hasAbsoluteHeadingRef.current = true
      } else if (hasAbsoluteHeadingRef.current && typeof event.webkitCompassHeading !== 'number') {
        return
      }

      const raw = extractCompassHeading(event)
      if (raw == null) return

      if (headingRef.current == null) {
        headingRef.current = raw
        setHeading(raw)
        return
      }

      const delta = Math.abs(shortestAngleDelta(headingRef.current, raw))
      if (delta < 0.35) return
      const smoothed = normalizeAngle360(lerpAngle(headingRef.current, raw, 0.28))
      headingRef.current = smoothed
      setHeading(smoothed)
    }

    const onMotion = (event) => {
      const now = Date.now()
      let mag = 0
      const lin = event.acceleration
      if (
        lin &&
        typeof lin.x === 'number' &&
        typeof lin.y === 'number' &&
        typeof lin.z === 'number'
      ) {
        mag = Math.hypot(lin.x, lin.y, lin.z)
      } else if (event.accelerationIncludingGravity) {
        const g = event.accelerationIncludingGravity
        if (typeof g.x === 'number' && typeof g.y === 'number' && typeof g.z === 'number') {
          const prev = lastGravityRef.current
          // Filtre passe-bas pour isoler la gravité et extraire l'accélération linéaire
          const gx = prev.x * 0.8 + g.x * 0.2
          const gy = prev.y * 0.8 + g.y * 0.2
          const gz = prev.z * 0.8 + g.z * 0.2
          lastGravityRef.current = { x: gx, y: gy, z: gz }
          mag = Math.hypot(g.x - gx, g.y - gy, g.z - gz)
        }
      }

      // Détection simple de cadence de marche (accélération linéaire typique 0.7..5.5 m/s²)
      if (mag > 0.7 && mag < 6.5) {
        const estimatedWalkMps = Math.min(2.4, Math.max(0.85, 0.75 + mag * 0.32))
        motionSpeedRef.current = motionSpeedRef.current * 0.4 + estimatedWalkMps * 0.6
        lastMotionStepAtRef.current = now
      } else if (now - lastMotionStepAtRef.current > 650) {
        motionSpeedRef.current *= 0.7
        if (motionSpeedRef.current < 0.15) motionSpeedRef.current = 0
      }
    }

    window.addEventListener('deviceorientationabsolute', onOrientation, true)
    window.addEventListener('deviceorientation', onOrientation, true)
    window.addEventListener('devicemotion', onMotion, true)
    sensorsAttachedRef.current = true

    return () => {
      window.removeEventListener('deviceorientationabsolute', onOrientation, true)
      window.removeEventListener('deviceorientation', onOrientation, true)
      window.removeEventListener('devicemotion', onMotion, true)
      sensorsAttachedRef.current = false
    }
  }, [])

  // Demande explicite des permissions iOS (doit être appelée sur un clic/tap utilisateur)
  const requestSensorPermissions = useCallback(async () => {
    if (typeof window === 'undefined') return false
    try {
      if (typeof window.DeviceOrientationEvent?.requestPermission === 'function') {
        const res = await window.DeviceOrientationEvent.requestPermission()
        if (res === 'granted') {
          setNeedsCompassPermission(false)
          if (typeof window.DeviceMotionEvent?.requestPermission === 'function') {
            try {
              await window.DeviceMotionEvent.requestPermission()
            } catch {
              // Accéléromètre optionnel : la boussole suffit
            }
          }
          attachSensorListeners()
          return true
        }
        return false
      }
      setNeedsCompassPermission(false)
      attachSensorListeners()
      return true
    } catch {
      return false
    }
  }, [attachSensorListeners])

  // Action du bouton "Ma position" : demande les capteurs iOS si requis + force une mesure GPS fraîche
  const refreshLocation = useCallback(async () => {
    if (!enabled) return null

    if (requiresIosSensorPermission()) {
      await requestSensorPermissions()
    } else if (!sensorsAttachedRef.current) {
      attachSensorListeners()
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      const predictor = ensurePredictor(CAMPUS_ANCHOR_SVG)
      const snap = predictor.getSnapshot()
      setPosition(snap.displayed)
      setActualPosition(snap.actual)
      setStatus('fallback')
      return {
        position: snap.displayed,
        actualPosition: snap.actual,
        heading: headingRef.current,
      }
    }

    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (geoPos) => {
          const result = handleGeoPosition(geoPos, { forceSnap: true })
          resolve(result)
        },
        () => {
          const predictor = ensurePredictor(CAMPUS_ANCHOR_SVG)
          const snap = predictor.getSnapshot()
          setPosition(snap.displayed)
          setActualPosition(snap.actual)
          setStatus((prev) => (prev === 'idle' || prev === 'locating' ? 'fallback' : prev))
          resolve({
            position: snap.displayed,
            actualPosition: snap.actual,
            heading: headingRef.current,
          })
        },
        {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: 8000,
        },
      )
    })
  }, [enabled, requestSensorPermissions, attachSensorListeners, ensurePredictor, handleGeoPosition])

  // Effet principal : révèle la position après connexion, écoute GPS + capteurs + prédiction continue
  useEffect(() => {
    mountedRef.current = true
    if (!enabled) {
      predictorRef.current = null
      offCampusOriginRef.current = null
      headingRef.current = null
      hasAbsoluteHeadingRef.current = false
      motionSpeedRef.current = 0
      return undefined
    }

    // Attache les capteurs immédiatement si aucune permission iOS explicite n'est requise
    let detachSensors = () => {}
    if (!requiresIosSensorPermission()) {
      detachSensors = attachSensorListeners()
    }

    // Fallback doux : révèle la position sur le campus si le GPS tarde ou est indisponible
    const fallbackTimer = window.setTimeout(() => {
      if (!mountedRef.current || predictorRef.current) return
      const predictor = ensurePredictor(CAMPUS_ANCHOR_SVG)
      const snap = predictor.getSnapshot()
      setPosition(snap.displayed)
      setActualPosition(snap.actual)
      setStatus('fallback')
    }, 1500)

    let watchId = null
    if (typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (geoPos) => handleGeoPosition(geoPos, { forceSnap: true }),
        () => {
          if (!mountedRef.current || predictorRef.current) return
          const predictor = ensurePredictor(CAMPUS_ANCHOR_SVG)
          const snap = predictor.getSnapshot()
          setPosition(snap.displayed)
          setActualPosition(snap.actual)
          setStatus('fallback')
        },
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 },
      )

      watchId = navigator.geolocation.watchPosition(
        (geoPos) => handleGeoPosition(geoPos, { forceSnap: false }),
        () => {},
        { enableHighAccuracy: true, maximumAge: 1000, timeout: 12000 },
      )
    }

    // Boucle de prédiction de mouvement (dead reckoning) + correction animée (snap-back)
    let rafId = null
    let lastTick = performance.now()
    let lastEmit = 0

    const tick = (now) => {
      const dtSec = (now - lastTick) / 1000
      lastTick = now

      const predictor = predictorRef.current
      if (predictor) {
        const nowEpoch = Date.now()
        // Décroissance si l'accéléromètre n'a détecté aucun pas récent
        if (nowEpoch - lastMotionStepAtRef.current > 700 && motionSpeedRef.current > 0) {
          motionSpeedRef.current *= Math.pow(0.25, Math.min(0.25, dtSec))
          if (motionSpeedRef.current < 0.12) motionSpeedRef.current = 0
        }

        const prevSnap = predictor.getSnapshot()
        const needsStep =
          prevSnap.isCorrecting ||
          prevSnap.speedMps >= 0.25 ||
          motionSpeedRef.current >= 0.25

        if (needsStep) {
          const nextSnap = predictor.step(dtSec, {
            now: nowEpoch,
            headingDeg: headingRef.current,
            motionSpeedMps: motionSpeedRef.current,
          })

          // Limite les re-rendus React à ~30 fps pendant le mouvement pour préserver la fluidité
          if (now - lastEmit >= 32 || prevSnap.isCorrecting !== nextSnap.isCorrecting) {
            const moved = Math.hypot(
              nextSnap.displayed.x - prevSnap.displayed.x,
              nextSnap.displayed.y - prevSnap.displayed.y,
            )
            if (moved > 0.04 || prevSnap.isCorrecting !== nextSnap.isCorrecting) {
              setPosition(nextSnap.displayed)
              setIsCorrecting(nextSnap.isCorrecting)
              lastEmit = now
            }
          }
        }
      }

      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)

    return () => {
      mountedRef.current = false
      window.clearTimeout(fallbackTimer)
      if (watchId != null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchId)
      }
      if (rafId != null) {
        window.cancelAnimationFrame(rafId)
      }
      detachSensors()
    }
  }, [enabled, attachSensorListeners, ensurePredictor, handleGeoPosition])

  return {
    visible: Boolean(enabled && position),
    position: enabled ? position : null,
    actualPosition: enabled ? actualPosition : null,
    heading: enabled ? heading : null,
    accuracySvg,
    isCorrecting: enabled ? isCorrecting : false,
    status: enabled ? (position ? status : 'locating') : 'idle',
    needsCompassPermission,
    refreshLocation,
    requestSensorPermissions,
  }
}
