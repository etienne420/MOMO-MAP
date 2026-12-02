// utils/geoCalibration.js
// Calibration géographique (GPS <-> coordonnées SVG de MAP-FINAL.svg),
// conversion d'orientation boussole/gyroscope (Nord vrai -> angle SVG),
// et prédicteur de mouvement (dead reckoning) avec correction vers la position réelle.

export const MAP_WORLD_WIDTH = 5483
export const MAP_WORLD_HEIGHT = 4446

// Angle de rotation de MAP-FINAL.svg par rapport au Nord vrai (Google Earth Nord en haut).
// Mesuré sur l'axe du terrain de football (35.55° SVG vs 56.96° Google Earth = -21.41°)
// et l'axe du pavillon nord (-24.02° SVG vs -2.6° Google Earth = -21.42°).
// Signe négatif = la carte SVG est tournée de 21.4° dans le sens anti-horaire par rapport au Nord vrai.
// Ainsi, le Nord vrai (0°) pointe vers -21.4° (haut-gauche) sur la carte non tournée.
export const MAP_ROTATION_FROM_NORTH_DEG = -21.4

// Déclinaison magnétique à Laval (degrés, négatif = Ouest) : la boussole des téléphones
// indique le Nord MAGNÉTIQUE, environ 13-14° à l'ouest du Nord vrai dans la région de Montréal.
// Valeur approximative : la vérifier (et la mettre à jour tous les quelques ans) avec le calculateur
// de Ressources naturelles Canada : https://geomag.nrcan.gc.ca/mag_fld/magdec-en.php
export const MAGNETIC_DECLINATION_DEG = -13.6

// Rotation caméra à appliquer pour orienter la carte avec le Nord vrai exactement vers le haut.
export const CAMERA_TRUE_NORTH_ROTATION_DEG = -MAP_ROTATION_FROM_NORTH_DEG

// Point d'ancrage : centre géométrique du bâtiment principal du Collège Montmorency
// (475 boul. de l'Avenir, Laval, QC).
export const CAMPUS_ANCHOR_LAT = 45.55978
export const CAMPUS_ANCHOR_LNG = -73.71925
export const CAMPUS_ANCHOR_SVG = Object.freeze({ x: 2790.09, y: 2257.96 })

// Échelle vérifiée entre MAP-FINAL.svg et le terrain réel :
// largeur du collège (~1450 u / ~263 m) et longueur du terrain synthétique (~880 u / ~160 m) -> 5.5 u/m.
export const SVG_UNITS_PER_METER = 5.5

const DEG_TO_RAD = Math.PI / 180
const RAD_TO_DEG = 180 / Math.PI
const METERS_PER_DEG_LAT = 111320
const METERS_PER_DEG_LNG = METERS_PER_DEG_LAT * Math.cos(CAMPUS_ANCHOR_LAT * DEG_TO_RAD)

const MAP_THETA_RAD = MAP_ROTATION_FROM_NORTH_DEG * DEG_TO_RAD
const COS_MAP_THETA = Math.cos(MAP_THETA_RAD)
const SIN_MAP_THETA = Math.sin(MAP_THETA_RAD)

// --- Utilitaires d'angles ------------------------------------------------------------

export function normalizeAngle360(deg) {
  if (!Number.isFinite(deg)) return 0
  return ((deg % 360) + 360) % 360
}

export function normalizeAngleSigned(deg) {
  if (!Number.isFinite(deg)) return 0
  let a = ((deg + 180) % 360 + 360) % 360 - 180
  if (a === -180) a = 180
  return a
}

export function shortestAngleDelta(fromDeg, toDeg) {
  return normalizeAngleSigned(toDeg - fromDeg)
}

export function lerpAngle(fromDeg, toDeg, t) {
  return fromDeg + shortestAngleDelta(fromDeg, toDeg) * t
}

// Convertit un cap boussole magnétique (capteur du téléphone) en cap par rapport au Nord vrai.
export function magneticToTrueHeading(magneticDeg) {
  return normalizeAngle360(magneticDeg + MAGNETIC_DECLINATION_DEG)
}

// Convertit un cap boussole (0° = Nord vrai, 90° = Est, sens horaire)
// en angle SVG mesuré dans le sens horaire depuis le haut (-Y).
export function compassHeadingToSvgUpDeg(compassDeg) {
  return normalizeAngle360(compassDeg + MAP_ROTATION_FROM_NORTH_DEG)
}

// Retourne le vecteur unitaire SVG (x droite, y bas) correspondant à un cap boussole.
export function compassHeadingToSvgVector(compassDeg) {
  const rad = compassHeadingToSvgUpDeg(compassDeg) * DEG_TO_RAD
  return {
    x: Math.sin(rad),
    y: -Math.cos(rad),
  }
}

// Convertit un vecteur de direction SVG (dx, dy) en rotation caméra (degrés CSS)
// telle que cette direction pointe droit vers le HAUT de l'écran (-Y).
// Comme l'écran applique rotate(camRot), un vecteur d'angle screenUp = atan2(dx, -dy)
// pointe vers le haut lorsque camRot = -atan2(dx, -dy).
export function svgDirectionToCameraRotationDeg(dx, dy) {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.hypot(dx, dy) < 1e-6) {
    return 0
  }
  const svgUpDeg = Math.atan2(dx, -dy) * RAD_TO_DEG
  return normalizeAngleSigned(-svgUpDeg)
}

// --- Conversion GPS <-> SVG ----------------------------------------------------------

export function latLngToSvg(lat, lng) {
  const eastMeters = (lng - CAMPUS_ANCHOR_LNG) * METERS_PER_DEG_LNG
  const northMeters = (lat - CAMPUS_ANCHOR_LAT) * METERS_PER_DEG_LAT

  // En repère Nord en haut : +X = Est, -Y = Nord
  const xNorthUp = eastMeters * SVG_UNITS_PER_METER
  const yNorthUp = -northMeters * SVG_UNITS_PER_METER

  // Rotation vers le repère incliné de MAP-FINAL.svg
  const dx = xNorthUp * COS_MAP_THETA - yNorthUp * SIN_MAP_THETA
  const dy = xNorthUp * SIN_MAP_THETA + yNorthUp * COS_MAP_THETA

  return {
    x: CAMPUS_ANCHOR_SVG.x + dx,
    y: CAMPUS_ANCHOR_SVG.y + dy,
  }
}

export function svgToLatLng(svgX, svgY) {
  const dx = svgX - CAMPUS_ANCHOR_SVG.x
  const dy = svgY - CAMPUS_ANCHOR_SVG.y

  // Rotation inverse (-MAP_THETA_RAD)
  const xNorthUp = dx * COS_MAP_THETA + dy * SIN_MAP_THETA
  const yNorthUp = -dx * SIN_MAP_THETA + dy * COS_MAP_THETA

  const eastMeters = xNorthUp / SVG_UNITS_PER_METER
  const northMeters = -yNorthUp / SVG_UNITS_PER_METER

  return {
    lat: CAMPUS_ANCHOR_LAT + northMeters / METERS_PER_DEG_LAT,
    lng: CAMPUS_ANCHOR_LNG + eastMeters / METERS_PER_DEG_LNG,
  }
}

export function isPointInsideMap(point, margin = 80) {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false
  return (
    point.x >= margin &&
    point.x <= MAP_WORLD_WIDTH - margin &&
    point.y >= margin &&
    point.y <= MAP_WORLD_HEIGHT - margin
  )
}

export function clampPointToMap(point, margin = 60) {
  return {
    x: Math.max(margin, Math.min(MAP_WORLD_WIDTH - margin, point.x)),
    y: Math.max(margin, Math.min(MAP_WORLD_HEIGHT - margin, point.y)),
  }
}

// Convertit un point GPS en coordonnées SVG utilisables sur la carte.
// Si l'utilisateur est sur le campus (dans les limites de MAP-FINAL.svg), sa position réelle
// exacte est utilisée. S'il teste hors campus, on ancre son premier point GPS au centre du
// collège tout en conservant ses déplacements réels à l'échelle 1:1.
export function projectGpsToMap(lat, lng, offCampusOriginRef = null) {
  const raw = latLngToSvg(lat, lng)
  if (isPointInsideMap(raw)) {
    return { point: raw, isOffCampus: false }
  }

  if (offCampusOriginRef) {
    if (!offCampusOriginRef.current) {
      offCampusOriginRef.current = { x: raw.x, y: raw.y }
    }
    const anchored = clampPointToMap({
      x: CAMPUS_ANCHOR_SVG.x + (raw.x - offCampusOriginRef.current.x),
      y: CAMPUS_ANCHOR_SVG.y + (raw.y - offCampusOriginRef.current.y),
    })
    return { point: anchored, isOffCampus: true }
  }

  return { point: clampPointToMap(CAMPUS_ANCHOR_SVG), isOffCampus: true }
}

// --- Prédicteur de mouvement (Dead Reckoning + Snap-Back Google Maps) ----------------

const SNAP_CORRECTION_THRESHOLD_SVG = 5.5 // ~1 mètre d'écart -> correction animée
const MAX_PREDICTION_DRIFT_SVG = 110 // ~20 mètres max sans nouveau fix GPS
const MAX_WALKING_SPEED_MPS = 4.5 // borne réaliste marche / jogging
const MIN_MOTION_SPEED_MPS = 0.25 // en-dessous : considéré à l'arrêt
const VELOCITY_DECAY_PER_SEC = 0.62 // décélération exponentielle sans nouveau signal
const CORRECTION_DURATION_MS = 420

function easeOutCubic(t) {
  const u = 1 - Math.max(0, Math.min(1, t))
  return 1 - u * u * u
}

export function createPositionPredictor(initialPos = CAMPUS_ANCHOR_SVG) {
  const start = { x: initialPos.x, y: initialPos.y }

  const state = {
    displayed: { ...start },
    actual: { ...start },
    lastFixAt: 0,
    speedMps: 0,
    headingDeg: null,
    correction: null, // { from, to, startedAt, durationMs }
    isCorrecting: false,
  }

  function applyGpsFix(actualSvgPos, options = {}) {
    const now = options.timestamp ?? Date.now()
    const forceSnap = Boolean(options.forceSnap)
    const nextActual = clampPointToMap(actualSvgPos)

    // Estime la vitesse réelle depuis le dernier fix GPS si disponible
    if (state.lastFixAt > 0 && now > state.lastFixAt) {
      const dtSec = (now - state.lastFixAt) / 1000
      if (dtSec >= 0.25 && dtSec <= 12) {
        const movedSvg = Math.hypot(
          nextActual.x - state.actual.x,
          nextActual.y - state.actual.y,
        )
        const measuredMps = movedSvg / SVG_UNITS_PER_METER / dtSec
        const reportedSpeed =
          typeof options.speedMps === 'number' && Number.isFinite(options.speedMps) && options.speedMps >= 0
            ? options.speedMps
            : measuredMps
        const clampedSpeed = Math.min(MAX_WALKING_SPEED_MPS, reportedSpeed)
        // Lissage exponentiel de la vitesse réelle
        state.speedMps =
          clampedSpeed < MIN_MOTION_SPEED_MPS
            ? state.speedMps * 0.25
            : state.speedMps * 0.35 + clampedSpeed * 0.65
      } else if (dtSec > 12) {
        state.speedMps = 0
      }
    }

    const driftSvg = Math.hypot(
      state.displayed.x - nextActual.x,
      state.displayed.y - nextActual.y,
    )

    state.actual = nextActual
    state.lastFixAt = now

    // Si la prédiction s'est trompée (ou si l'utilisateur demande un rafraîchissement manuel),
    // on revient en douceur vers la position réelle confirmée par le GPS.
    if (forceSnap || driftSvg > SNAP_CORRECTION_THRESHOLD_SVG) {
      // Vérifie si le mouvement prédit allait dans la mauvaise direction : si oui, freine la vitesse prédite
      if (driftSvg > SNAP_CORRECTION_THRESHOLD_SVG * 2.5) {
        state.speedMps *= 0.3
      }
      state.correction = {
        from: { ...state.displayed },
        to: { ...nextActual },
        startedAt: now,
        durationMs: forceSnap ? 280 : CORRECTION_DURATION_MS,
      }
      state.isCorrecting = true
    } else if (driftSvg > 0.2) {
      // Léger recentrage progressif sans coupure
      state.displayed = {
        x: state.displayed.x + (nextActual.x - state.displayed.x) * 0.5,
        y: state.displayed.y + (nextActual.y - state.displayed.y) * 0.5,
      }
      state.correction = null
      state.isCorrecting = false
    } else {
      state.displayed = { ...nextActual }
      state.correction = null
      state.isCorrecting = false
    }

    return getSnapshot()
  }

  function step(dtSec, options = {}) {
    const now = options.now ?? Date.now()
    const clampedDt = Math.max(0, Math.min(0.25, dtSec))

    if (typeof options.headingDeg === 'number' && Number.isFinite(options.headingDeg)) {
      state.headingDeg = normalizeAngle360(options.headingDeg)
    }

    // 1) Si une correction vers la position réelle est en cours, on la termine en priorité
    if (state.correction) {
      const elapsed = now - state.correction.startedAt
      const progress = state.correction.durationMs > 0 ? elapsed / state.correction.durationMs : 1
      if (progress >= 1) {
        state.displayed = { ...state.correction.to }
        state.correction = null
        state.isCorrecting = false
      } else {
        const e = easeOutCubic(progress)
        state.displayed = {
          x: state.correction.from.x + (state.correction.to.x - state.correction.from.x) * e,
          y: state.correction.from.y + (state.correction.to.y - state.correction.from.y) * e,
        }
        state.isCorrecting = true
      }
      return getSnapshot()
    }

    // 2) Sinon, prédiction de mouvement (dead reckoning) entre deux mises à jour GPS
    const motionImpulseMps =
      typeof options.motionSpeedMps === 'number' && Number.isFinite(options.motionSpeedMps)
        ? Math.min(MAX_WALKING_SPEED_MPS, Math.max(0, options.motionSpeedMps))
        : 0

    // Intègre l'élan détecté par l'accéléromètre (marche) ou décroît la vitesse GPS
    if (motionImpulseMps > state.speedMps) {
      state.speedMps = state.speedMps * 0.5 + motionImpulseMps * 0.5
    } else {
      state.speedMps *= Math.pow(VELOCITY_DECAY_PER_SEC, clampedDt)
      if (state.speedMps < 0.05) state.speedMps = 0
    }

    if (state.speedMps >= MIN_MOTION_SPEED_MPS && state.headingDeg != null && clampedDt > 0) {
      const dir = compassHeadingToSvgVector(state.headingDeg)
      const stepSvg = state.speedMps * SVG_UNITS_PER_METER * clampedDt
      const candidate = clampPointToMap({
        x: state.displayed.x + dir.x * stepSvg,
        y: state.displayed.y + dir.y * stepSvg,
      })

      // Empêche la prédiction de dériver trop loin du dernier fix réel
      const driftFromActual = Math.hypot(
        candidate.x - state.actual.x,
        candidate.y - state.actual.y,
      )
      if (driftFromActual <= MAX_PREDICTION_DRIFT_SVG) {
        state.displayed = candidate
      } else {
        const scale = MAX_PREDICTION_DRIFT_SVG / driftFromActual
        state.displayed = clampPointToMap({
          x: state.actual.x + (candidate.x - state.actual.x) * scale,
          y: state.actual.y + (candidate.y - state.actual.y) * scale,
        })
      }
    }

    return getSnapshot()
  }

  function getSnapshot() {
    return {
      displayed: { ...state.displayed },
      actual: { ...state.actual },
      speedMps: state.speedMps,
      headingDeg: state.headingDeg,
      isCorrecting: state.isCorrecting,
    }
  }

  return {
    applyGpsFix,
    step,
    getSnapshot,
  }
}
