// utils/geoCalibration.js
// Calibration géographique (GPS <-> coordonnées SVG de MAP-FINAL.svg) et
// conversion d'orientation boussole/gyroscope (Nord vrai -> angle SVG).

export const MAP_WORLD_WIDTH = 5483
export const MAP_WORLD_HEIGHT = 4446

// Angle de rotation de MAP-FINAL.svg par rapport au Nord vrai (Google Maps Nord en haut).
// Calibré sur les locaux B-3369 (45°33'35.3"N 73°43'05.7"W) et A-3941 (45°33'37.6"N 73°43'12.1"W),
// et validé sur B-3491, A-3141 et C-3692.
// La carte SVG est tournée d'environ 159.64° dans le sens horaire par rapport au Nord vrai
// (l'Ouest pointe vers la droite et le Nord vers le bas-droite).
export const MAP_ROTATION_FROM_NORTH_DEG = 159.64

// Déclinaison magnétique à Laval (degrés, négatif = Ouest) : la boussole des téléphones
// indique le Nord MAGNÉTIQUE, environ 13-14° à l'ouest du Nord vrai dans la région de Montréal.
// Valeur approximative : la vérifier (et la mettre à jour tous les quelques ans) avec le calculateur
// de Ressources naturelles Canada : https://geomag.nrcan.gc.ca/mag_fld/magdec-en.php
export const MAGNETIC_DECLINATION_DEG = -13.6

// Point d'ancrage calibré sur le local B-3369 (45°33'35.3"N 73°43'05.7"W).
export const CAMPUS_ANCHOR_LAT = 45.559805555555556
export const CAMPUS_ANCHOR_LNG = -73.71825
export const CAMPUS_ANCHOR_SVG = Object.freeze({ x: 2532.49, y: 2227.86 })
// Rotation caméra à appliquer pour orienter la carte avec le Nord vrai exactement vers le haut.
export const CAMERA_TRUE_NORTH_ROTATION_DEG = -MAP_ROTATION_FROM_NORTH_DEG

// Point d'ancrage calibré sur le centroïde de B-3369 et A-3941.
export const CAMPUS_ANCHOR_LAT = 45.560125
export const CAMPUS_ANCHOR_LNG = -73.7191388889
export const CAMPUS_ANCHOR_SVG = Object.freeze({ x: 2945.2, y: 2277.155 })

// Échelle calibrée sur la distance réelle entre B-3369 et A-3941 (~155.8 m pour 831.3 u SVG).
export const SVG_UNITS_PER_METER = 5.3373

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
