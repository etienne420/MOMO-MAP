// Intensité du flou de mouvement de la caméra (0 = désactivé, 100 = maximum).
// Réglage propre à l'appareil : gardé dans le navigateur, pas sur le serveur.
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
