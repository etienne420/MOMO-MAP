const SESSION_TOKEN_KEY = 'momo-map.access-token'
const DEV_MODE_KEY = 'momo-map.dev-mode'
const DEV_VIEW_KEY = 'momo-map.dev-view'
const DEFAULT_DEV_VIEW = { devViewPath: false, devViewDoors: false, devViewNames: true }
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL?.trim()

function getTokenClaims(token) {
  const payload = token.split('.')[1]
  const base64Payload = payload.replace(/-/g, '+').replace(/_/g, '/')
  const paddedPayload =
    base64Payload + '='.repeat((4 - (base64Payload.length % 4)) % 4)

  try {
    const claims = JSON.parse(window.atob(paddedPayload))
    if (!claims || typeof claims !== 'object' || Array.isArray(claims)) {
      throw new Error()
    }
    return claims
  } catch {
    throw new Error('Le JWT retourné par le serveur est invalide.')
  }
}

function getApiUrl(path) {
  if (!API_BASE_URL) {
    throw new Error(
      'Le service d’authentification n’est pas configuré. Définissez VITE_API_BASE_URL.',
    )
  }

  return `${API_BASE_URL.replace(/\/+$/, '')}${path}`
}

function getTokenExpiration(token) {
  const expiration = getTokenClaims(token).exp
  if (!Number.isFinite(expiration)) {
    throw new Error('Le JWT retourné par le serveur est invalide ou sans expiration.')
  }
  return expiration * 1000
}

function storeAuthSession(token) {
  try {
    window.sessionStorage.setItem(SESSION_TOKEN_KEY, token)
  } catch {
    throw new Error(
      'La session a été créée, mais le navigateur ne permet pas de la conserver.',
    )
  }
}

async function requestAuth(path, credentials) {
  let response
  try {
    response = await fetch(getApiUrl(path), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(credentials),
    })
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error(
        'Impossible de joindre le serveur d’authentification. Vérifiez son adresse et réessayez.',
      )
    }
    throw error
  }

  const responseText = await response.text()
  let result = {}

  if (responseText) {
    try {
      const parsedResult = JSON.parse(responseText)
      result =
        parsedResult && typeof parsedResult === 'object' ? parsedResult : {}
    } catch {
      if (response.ok) {
        throw new Error('Le serveur a retourné une réponse invalide.')
      }
    }
  }

  if (!response.ok) {
    throw new Error(
      result.message ||
        result.error ||
        `Le serveur a refusé la demande (HTTP ${response.status}).`,
    )
  }

  const token = result.accessToken || result.token
  if (
    typeof token !== 'string' ||
    token.split('.').length !== 3 ||
    token.split('.').some((part) => !part)
  ) {
    throw new Error('Le serveur n’a pas retourné de jeton JWT valide.')
  }
  if (getTokenExpiration(token) <= Date.now()) {
    throw new Error('Le serveur a retourné un jeton JWT déjà expiré.')
  }

  storeAuthSession(token)

  return result
}

export function signIn(credentials) {
  return requestAuth('/api/users/login', credentials)
}

export function signUp(credentials) {
  return requestAuth('/api/users/register', credentials)
}

export function getAuthToken() {
  const token = window.sessionStorage.getItem(SESSION_TOKEN_KEY)
  if (!token) {
    return null
  }

  try {
    if (getTokenExpiration(token) > Date.now()) {
      return token
    }
  } catch {
    clearAuthSession()
    return null
  }

  clearAuthSession()
  return null
}

export function getAuthSession() {
  const token = window.sessionStorage.getItem(SESSION_TOKEN_KEY)
  if (!token) {
    return { token: null, expiresAt: null, expired: false }
  }

  try {
    const expiresAt = getTokenExpiration(token)
    if (expiresAt > Date.now()) {
      return { token, expiresAt, expired: false }
    }

    return { token: null, expiresAt, expired: true }
  } catch {
    clearAuthSession()
    return { token: null, expiresAt: null, expired: false }
  }
}

export function getSessionRole() {
  const token = getAuthSession().token
  if (!token) {
    return null
  }

  const role = getTokenClaims(token).role
  if (typeof role !== 'string') {
    return null
  }

  const normalizedRole = role.trim().toLowerCase()
  return normalizedRole === 'admin' || normalizedRole === 'user'
    ? normalizedRole
    : null
}

export function clearAuthSession() {
  window.sessionStorage.removeItem(SESSION_TOKEN_KEY)
}

async function authedRequest(path, { method = 'GET', body } = {}) {
  const token = getAuthToken()
  if (!token) {
    throw new Error('Session expirée. Veuillez vous reconnecter.')
  }

  let response
  try {
    response = await fetch(getApiUrl(path), {
      method,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch (error) {
    if (error instanceof TypeError) {
      throw new Error('Impossible de joindre le serveur.')
    }
    throw error
  }

  const text = await response.text()
  let data = {}
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = {}
    }
  }
  if (!response.ok) {
    if (response.status === 401) {
      clearAuthSession()
      throw new Error('Session expirée. Veuillez vous reconnecter.')
    }
    throw new Error(data.message || `Erreur HTTP ${response.status}.`)
  }
  return data
}

export function fetchShopCatalog() {
  return authedRequest('/api/users/shop/catalog')
}

export function purchaseItem(uid, kind, itemId) {
  return authedRequest(`/api/users/${uid}/shop/purchase`, {
    method: 'POST',
    body: { kind, itemId },
  })
}

export function equipItem(uid, kind, itemId) {
  return authedRequest(`/api/users/${uid}/shop/equip`, {
    method: 'PATCH',
    body: { kind, itemId },
  })
}

export function updateUserSettings(uid, settings) {
  return authedRequest(`/api/users/${uid}/settings`, {
    method: 'PATCH',
    body: { settings },
  })
}

export function getDevModeSetting() {
  if (getSessionRole() !== 'admin') return false
  try {
    return window.localStorage.getItem(DEV_MODE_KEY) === 'true'
  } catch {
    return false
  }
}

export function setDevModeSetting(enabled) {
  if (getSessionRole() !== 'admin') {
    try {
      window.localStorage.removeItem(DEV_MODE_KEY)
    } catch {
      // ignore storage errors
    }
    return false
  }
  const value = Boolean(enabled)
  try {
    window.localStorage.setItem(DEV_MODE_KEY, value ? 'true' : 'false')
  } catch {
    // ignore storage errors
  }
  return value
}

export function getDevViewSettings() {
  if (getSessionRole() !== 'admin') return { ...DEFAULT_DEV_VIEW }
  try {
    const raw = window.localStorage.getItem(DEV_VIEW_KEY)
    if (!raw) return { ...DEFAULT_DEV_VIEW }
    const parsed = JSON.parse(raw)
    return {
      devViewPath: typeof parsed.devViewPath === 'boolean' ? parsed.devViewPath : false,
      devViewDoors: typeof parsed.devViewDoors === 'boolean' ? parsed.devViewDoors : false,
      devViewNames: typeof parsed.devViewNames === 'boolean' ? parsed.devViewNames : true,
    }
  } catch {
    return { ...DEFAULT_DEV_VIEW }
  }
}

export function setDevViewSettings(partial) {
  if (getSessionRole() !== 'admin') {
    try {
      window.localStorage.removeItem(DEV_VIEW_KEY)
    } catch {
      // ignore storage errors
    }
    return { ...DEFAULT_DEV_VIEW }
  }
  const next = { ...getDevViewSettings(), ...partial }
  try {
    window.localStorage.setItem(DEV_VIEW_KEY, JSON.stringify(next))
  } catch {
    // ignore storage errors
  }
  return next
}

// Fusionne les réglages du mode développeur reçus du serveur (profil utilisateur)
// avec le cache local, persiste le résultat et le retourne normalisé.
// Utilisé par MapPage et SettingsPage pour éviter de dupliquer la logique de fusion.
export function resolveDevSettings(serverSettings, isAdmin) {
  const cachedView = getDevViewSettings()
  if (!isAdmin) {
    return {
      devMode: false,
      devViewPath: false,
      devViewDoors: false,
      devViewNames: true,
    }
  }

  const devMode =
    typeof serverSettings?.devMode === 'boolean'
      ? serverSettings.devMode
      : getDevModeSetting()
  const nextView = {
    devViewPath:
      typeof serverSettings?.devViewPath === 'boolean'
        ? serverSettings.devViewPath
        : cachedView.devViewPath,
    devViewDoors:
      typeof serverSettings?.devViewDoors === 'boolean'
        ? serverSettings.devViewDoors
        : cachedView.devViewDoors,
    devViewNames:
      typeof serverSettings?.devViewNames === 'boolean'
        ? serverSettings.devViewNames
        : cachedView.devViewNames,
  }
  setDevModeSetting(devMode)
  setDevViewSettings(nextView)
  return { devMode, ...nextView }
}

export function getCurrentUserId() {
  const token = getAuthToken()
  if (!token) return null
  try {
    const claims = getTokenClaims(token)
    return typeof claims.sub === 'string' && claims.sub ? claims.sub : null
  } catch {
    clearAuthSession()
    return null
  }
}

export function fetchCurrentUser() {
  const uid = getCurrentUserId()
  if (!uid) {
    return Promise.reject(new Error('Session expirée. Veuillez vous reconnecter.'))
  }
  return authedRequest(`/api/users/${uid}`)
}

export async function fetchMapOverrides() {
  if (!API_BASE_URL) {
    throw new Error('Service API non configuré.')
  }
  const response = await fetch(getApiUrl('/api/map-overrides'))
  const text = await response.text()
  const data = text ? JSON.parse(text) : {}
  if (!response.ok) {
    throw new Error(data.message || `Erreur HTTP ${response.status}.`)
  }
  return {
    roomOverrides:
      data?.roomOverrides && typeof data.roomOverrides === 'object'
        ? data.roomOverrides
        : {},
    pinOverrides:
      data?.pinOverrides && typeof data.pinOverrides === 'object'
        ? data.pinOverrides
        : {},
  }
}

export function saveMapOverride(kind, vectorId, patch) {
  return authedRequest(
    `/api/map-overrides/${encodeURIComponent(kind)}/${encodeURIComponent(vectorId)}`,
    {
      method: 'PUT',
      body: patch,
    },
  )
}

export function deleteMapOverride(kind, vectorId) {
  return authedRequest(
    `/api/map-overrides/${encodeURIComponent(kind)}/${encodeURIComponent(vectorId)}`,
    {
      method: 'DELETE',
    },
  )
}

export function saveMapOverridesBulk(items) {
  return authedRequest('/api/map-overrides/bulk', {
    method: 'PUT',
    body: { items },
  })
}

export function deleteMapOverridesBulk(items) {
  return authedRequest('/api/map-overrides/bulk', {
    method: 'DELETE',
    body: { items },
  })
}
