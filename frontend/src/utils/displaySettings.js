// Réglages d'affichage propres à l'appareil (gardés dans le navigateur, pas sur le serveur).

// Intensité du flou de mouvement de la caméra (0 = désactivé, 100 = maximum).
const MOTION_BLUR_KEY = 'momo-map.motion-blur'
export const DEFAULT_MOTION_BLUR = 60

export function getMotionBlurSetting() {
  try {
    const raw = window.localStorage.getItem(MOTION_BLUR_KEY)
    if (raw === null) return DEFAULT_MOTION_BLUR
    const value = Number(raw)
    return Number.isFinite(value) ? Math.min(Math.max(Math.round(value), 0), 100) : DEFAULT_MOTION_BLUR
  } catch {
    return DEFAULT_MOTION_BLUR
  }
}

export function setMotionBlurSetting(value) {
  const next = Math.min(Math.max(Math.round(Number(value) || 0), 0), 100)
  try {
    window.localStorage.setItem(MOTION_BLUR_KEY, String(next))
  } catch {
    // stockage indisponible : le réglage ne sera pas mémorisé
  }
  return next
}

// Mode performance : force le mode économie de la carte (moins d'effets, plus fluide).
// Utile sur les ordinateurs portables où la détection automatique ne suffit pas.
const PERFORMANCE_MODE_KEY = 'momo-map.performance-mode'

export function getPerformanceModeSetting() {
  try {
    return window.localStorage.getItem(PERFORMANCE_MODE_KEY) === 'true'
  } catch {
    return false
  }
}

export function setPerformanceModeSetting(enabled) {
  const value = Boolean(enabled)
  try {
    window.localStorage.setItem(PERFORMANCE_MODE_KEY, value ? 'true' : 'false')
    // Retour au mode normal : on oublie aussi la détection automatique de la session
    if (!value) window.sessionStorage.removeItem('momo-map.low-power')
  } catch {
    // stockage indisponible : le réglage ne sera pas mémorisé
  }
  return value
}

// Effacer les champs Départ/Destination lorsqu'on supprime le trajet (activé par défaut).
const CLEAR_INPUTS_ON_ERASE_KEY = 'momo-map.clear-inputs-on-erase'

export function getClearInputsOnRouteEraseSetting() {
  try {
    const raw = window.localStorage.getItem(CLEAR_INPUTS_ON_ERASE_KEY)
    return raw === null ? true : raw === 'true'
  } catch {
    return true
  }
}

export function setClearInputsOnRouteEraseSetting(enabled) {
  const value = Boolean(enabled)
  try {
    window.localStorage.setItem(CLEAR_INPUTS_ON_ERASE_KEY, value ? 'true' : 'false')
  } catch {
    // stockage indisponible : le réglage ne sera pas mémorisé
  }
  return value
}
