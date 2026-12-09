// utils/theme.js
// Application du thème choisi par l'utilisateur (modèle Theme du backend) à la carte et à l'interface.
//
// Champs du thème utilisés :
//   backgroundColor -> sol de la carte (fond blanc du plan)
//   gridColor       -> blocs et bâtiments du plan (#D9D9D9 dans MAP-FINAL.svg)
//   crosshairColor  -> rues et chemins (#B9B9BE)
//   subgridColor    -> contours des rues (#646464)
//   greenColor      -> (optionnel) espaces verts (#358838)
//   primaryColor    -> (optionnel) couleur principale de l'interface (boutons, focus, tracé)
//   animate         -> active les animations décoratives de la carte
// Les couleurs s'appliquent à tous les niveaux de zoom : les locaux et les pins du plan
// détaillé conservent leur teinte de catégorie (locaux, escaliers, toilettes, ailes) et le
// thème la mélange à sa palette au lieu de l'écraser (voir MapCanvas.css).
// Sans thème équipé, la carte et l'interface gardent leurs couleurs d'origine.

const CACHE_KEY = 'momo-map.theme'

// Variables CSS de l'interface pilotées par primaryColor (voir styles/variables.css)
const UI_VARS = [
  '--color-primary',
  '--color-primary-hover',
  '--color-primary-active',
  '--color-primary-light',
  '--color-primary-ring',
  '--color-border-focus',
  '--color-dark-btn-hover',
]

// N'accepte que des couleurs CSS valides (évite d'injecter n'importe quoi dans le style)
export function sanitizeColor(value) {
  if (typeof value !== 'string') return null
  const color = value.trim()
  if (!color || color.length > 64 || /[;{}<>]/.test(color)) return null
  if (typeof CSS !== 'undefined' && typeof CSS.supports === 'function') {
    return CSS.supports('color', color) ? color : null
  }
  return /^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla)\([\d\s.,%/-]+\)|[a-z]+)$/i.test(color) ? color : null
}

// Convertit une couleur CSS simple (hex ou rgb) en composantes 0-255 pour en déduire la luminosité.
// Les autres formats (hsl, noms) retombent sur le mode du thème.
function parseColorToRgb(value) {
  if (typeof value !== 'string') return null
  const color = value.trim()
  const hex = /^#([0-9a-f]{3,8})$/i.exec(color)
  if (hex) {
    let digits = hex[1]
    if (digits.length === 3 || digits.length === 4) {
      digits = digits
        .split('')
        .map((char) => char + char)
        .join('')
    }
    if (digits.length !== 6 && digits.length !== 8) return null
    return {
      r: parseInt(digits.slice(0, 2), 16),
      g: parseInt(digits.slice(2, 4), 16),
      b: parseInt(digits.slice(4, 6), 16),
    }
  }
  const rgb = /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)/i.exec(color)
  if (rgb) {
    return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]) }
  }
  return null
}

// Luminance relative (WCAG) d'une couleur RGB 0-255.
function relativeLuminance({ r, g, b }) {
  const linear = (component) => {
    const channel = Math.min(Math.max(component, 0), 255) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

// Une couleur de fond sombre demande des étiquettes claires (et inversement).
function isDarkColor(value, fallback = false) {
  const rgb = parseColorToRgb(value)
  if (!rgb) return fallback
  return relativeLuminance(rgb) < 0.5
}

// Choisit le texte (clair ou sombre) qui contraste le mieux avec la couleur de fond.
// Évite le texte blanc illisible sur les thèmes clairs (jaune, cyan, lime…).
function readableTextColor(value, fallback = '#ffffff') {
  const rgb = parseColorToRgb(value)
  if (!rgb) return fallback
  const background = relativeLuminance(rgb)
  const contrast = (a, b) => {
    const high = Math.max(a, b)
    const low = Math.min(a, b)
    return (high + 0.05) / (low + 0.05)
  }
  const white = relativeLuminance({ r: 255, g: 255, b: 255 })
  const dark = relativeLuminance({ r: 0, g: 0, b: 0 })
  return contrast(background, white) >= contrast(background, dark) ? '#ffffff' : '#000000'
}

// Variables CSS appliquées au conteneur de la carte (MapCanvas)
export function getMapThemeVars(theme) {
  if (!theme || typeof theme !== 'object') return {}
  const vars = {}
  const map = {
    '--map-ground': theme.backgroundColor,
    '--map-block': theme.gridColor,
    '--map-road': theme.crosshairColor,
    '--map-road-outline': theme.subgridColor,
    '--map-green': theme.greenColor,
    '--map-accent': theme.primaryColor,
  }
  for (const [name, value] of Object.entries(map)) {
    const color = sanitizeColor(value)
    if (color) vars[name] = color
  }
  // Aucune couleur valide : on ne pose pas de thème (la carte garde ses couleurs d'origine).
  if (Object.keys(vars).length === 0) return vars

  // Couleurs des étiquettes de locaux (niveau de zoom le plus profond) : elles doivent rester
  // lisibles sur le sol du thème, quel que soit le niveau de zoom.
  const darkGround = isDarkColor(vars['--map-ground'] || '#ffffff', theme.mode === 'dark')
  vars['--map-label-fill'] = darkGround ? '#ffffff' : '#111827'
  vars['--map-label-stroke'] = darkGround ? '#0b1220' : '#ffffff'
  return vars
}

// Applique (ou retire) la couleur principale du thème sur toute l'interface
export function applyUiTheme(theme) {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const primary = sanitizeColor(theme?.primaryColor)
  // Le mode de l'interface suit uniquement le thème équipé : « light » ou « dark ».
  // Aucun réglage manuel ne peut le contredire.
  const mode = theme?.mode === 'dark' ? 'dark' : 'light'
  const isDark = mode === 'dark'

  // Mode explicite posé sur <html> : les surfaces, les contrôles natifs et les barres de
  // défilement suivent l'interface de l'application, jamais le thème du système.
  root.setAttribute('data-theme-mode', mode)
  root.style.colorScheme = mode
  const themeColorMeta = document.querySelector('meta[name="theme-color"]')
  if (themeColorMeta) {
    themeColorMeta.setAttribute('content', isDark ? '#12161f' : '#ffffff')
  }

  if (!primary) {
    UI_VARS.forEach((name) => root.style.removeProperty(name))
    root.removeAttribute('data-theme')
  } else {
    root.style.setProperty('--color-primary', primary)
    root.style.setProperty(
      '--color-primary-hover',
      isDark
        ? `color-mix(in srgb, ${primary} 84%, white)`
        : `color-mix(in srgb, ${primary} 82%, black)`,
    )
    root.style.setProperty(
      '--color-primary-active',
      isDark
        ? `color-mix(in srgb, ${primary} 70%, white)`
        : `color-mix(in srgb, ${primary} 66%, black)`,
    )
    root.style.setProperty(
      '--color-primary-light',
      isDark
        ? `color-mix(in srgb, ${primary} 18%, transparent)`
        : `color-mix(in srgb, ${primary} 10%, white)`,
    )
    root.style.setProperty('--color-primary-ring', `color-mix(in srgb, ${primary} 15%, transparent)`)
    root.style.setProperty('--color-border-focus', primary)
    root.style.setProperty('--color-dark-btn-hover', primary)
    root.setAttribute('data-theme', theme?.nom ? String(theme.nom) : 'custom')
  }

  // Texte posé sur les boutons/tabulations à couleur principale : contraste maximal avec
  // cette couleur, pour éviter le texte blanc illisible sur les thèmes clairs.
  const basePrimary = primary || '#1e6b37'
  root.style.setProperty('--color-on-primary', readableTextColor(basePrimary))
  // Couleur de texte/icône « principale » sur les surfaces claires ou sombres : la teinte
  // brute du thème peut être trop pâle (jaune, cyan…) pour rester lisible en petit texte.
  root.style.setProperty(
    '--color-primary-ink',
    isDark
      ? `color-mix(in srgb, ${basePrimary} 50%, white)`
      : `color-mix(in srgb, ${basePrimary} 50%, black)`,
  )

  try {
    if (theme && typeof theme === 'object') {
      window.sessionStorage.setItem(CACHE_KEY, JSON.stringify(theme))
    } else {
      window.sessionStorage.removeItem(CACHE_KEY)
    }
  } catch {
    // stockage indisponible : le thème sera rechargé depuis le serveur
  }
}

// Thème mémorisé pendant la session (affiché tout de suite, avant la réponse du serveur)
export function getCachedTheme() {
  try {
    const raw = window.sessionStorage.getItem(CACHE_KEY)
    const theme = raw ? JSON.parse(raw) : null
    return theme && typeof theme === 'object' ? theme : null
  } catch {
    return null
  }
}

// Retrouve l'objet thème complet : themeActuel peut être un objet (populate) ou un simple id
export function resolveTheme(themeActuel, catalogThemes = []) {
  if (!themeActuel) return null
  if (typeof themeActuel === 'object') return themeActuel
  return catalogThemes.find((t) => t._id === themeActuel) || null
}
