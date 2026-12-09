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

// Accessibilité (PMR) : itinéraires sans escaliers, en privilégiant les ascenseurs,
// les rampes d'accès et les portes automatiques.
const ACCESSIBLE_ROUTE_KEY = 'momo-map.accessible-route'

export function getAccessibleRouteSetting() {
  try {
    return window.localStorage.getItem(ACCESSIBLE_ROUTE_KEY) === 'true'
  } catch {
    return false
  }
}

export function setAccessibleRouteSetting(enabled) {
  const value = Boolean(enabled)
  try {
    window.localStorage.setItem(ACCESSIBLE_ROUTE_KEY, value ? 'true' : 'false')
  } catch {
    // stockage indisponible : le réglage ne sera pas mémorisé
  }
  return value
}

// Étage affiché par défaut à l'ouverture de la carte.
export const DEFAULT_FLOOR_KEY = 'momo-map.default-floor'
export const DEFAULT_FLOOR = '3'
export const FLOOR_OPTIONS = [
  { value: 'ss', label: 'Sous-sol', shortLabel: 'SS' },
  { value: 'rc', label: 'Rez-de-chaussée', shortLabel: 'RC' },
  { value: '1', label: 'Niveau 1', shortLabel: '1' },
  { value: '2', label: 'Niveau 2', shortLabel: '2' },
  { value: '3', label: 'Niveau 3', shortLabel: '3' },
  { value: '4', label: 'Niveau 4', shortLabel: '4' },
]

export function getDefaultFloorSetting() {
  try {
    const raw = window.localStorage.getItem(DEFAULT_FLOOR_KEY)
    return FLOOR_OPTIONS.some((floor) => floor.value === raw) ? raw : DEFAULT_FLOOR
  } catch {
    return DEFAULT_FLOOR
  }
}

export function setDefaultFloorSetting(value) {
  const next = FLOOR_OPTIONS.some((floor) => floor.value === value) ? value : DEFAULT_FLOOR
  try {
    window.localStorage.setItem(DEFAULT_FLOOR_KEY, next)
  } catch {
    // stockage indisponible : le réglage ne sera pas mémorisé
  }
  return next
}

// Points d'intérêt (POI) : pastilles de portes et repères affichés sur la carte.
const SHOW_POI_KEY = 'momo-map.show-poi'

export function getShowPoiSetting() {
  try {
    const raw = window.localStorage.getItem(SHOW_POI_KEY)
    return raw === null ? false : raw === 'true'
  } catch {
    return false
  }
}

export function setShowPoiSetting(enabled) {
  const value = Boolean(enabled)
  try {
    window.localStorage.setItem(SHOW_POI_KEY, value ? 'true' : 'false')
  } catch {
    // stockage indisponible : le réglage ne sera pas mémorisé
  }
  return value
}

// Toilettes visées lors d'un itinéraire : 'any', 'm' (hommes) ou 'f' (femmes).
const WASHROOM_PREFERENCE_KEY = 'momo-map.washroom-preference'
export const WASHROOM_OPTIONS = [
  { value: 'any', label: 'Aucune préférence' },
  { value: 'm', label: 'Hommes' },
  { value: 'f', label: 'Femmes' },
]

export function getWashroomPreferenceSetting() {
  try {
    const raw = window.localStorage.getItem(WASHROOM_PREFERENCE_KEY)
    return WASHROOM_OPTIONS.some((option) => option.value === raw) ? raw : 'any'
  } catch {
    return 'any'
  }
}

export function setWashroomPreferenceSetting(value) {
  const next = WASHROOM_OPTIONS.some((option) => option.value === value) ? value : 'any'
  try {
    window.localStorage.setItem(WASHROOM_PREFERENCE_KEY, next)
  } catch {
    // stockage indisponible : le réglage ne sera pas mémorisé
  }
  return next
}

// Numéros de locaux : 'always' (toujours visibles), 'zoom' (au zoom rapproché)
// ou 'never' (ne pas afficher les locaux).
const ROOM_NUMBERS_KEY = 'momo-map.room-numbers'
export const ROOM_NUMBER_OPTIONS = [
  {
    value: 'always',
    label: 'Toujours visibles',
    hint: 'Les numéros apparaissent dès que les locaux sont visibles.',
  },
  {
    value: 'zoom',
    label: 'Au zoom rapproché',
    hint: 'Affiche les numéros seulement quand vous zoomez pour éviter de surcharger l’écran.',
  },
  {
    value: 'never',
    label: 'Ne pas afficher les locaux',
    hint: 'Masque les numéros et les noms des locaux sur la carte.',
  },
]

export function getRoomNumberDisplaySetting() {
  try {
    const raw = window.localStorage.getItem(ROOM_NUMBERS_KEY)
    return ROOM_NUMBER_OPTIONS.some((option) => option.value === raw) ? raw : 'zoom'
  } catch {
    return 'zoom'
  }
}

export function setRoomNumberDisplaySetting(value) {
  const next = ROOM_NUMBER_OPTIONS.some((option) => option.value === value) ? value : 'zoom'
  try {
    window.localStorage.setItem(ROOM_NUMBERS_KEY, next)
  } catch {
    // stockage indisponible : le réglage ne sera pas mémorisé
  }
  return next
}
