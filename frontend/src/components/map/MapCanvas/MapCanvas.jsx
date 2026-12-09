import React, {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
  useId,
  useImperativeHandle,
} from 'react'
import mapFinalSvgRaw from '../../../assets/map/MAP-FINAL.svg?raw'
import momoRoomsData from '../../../assets/map/momo-main-rooms.json'
import { getMapThemeVars } from '../../../utils/theme'
import { getMotionBlurSetting, getPerformanceModeSetting } from '../../../utils/displaySettings'
import {
  MAP_ROTATION_FROM_NORTH_DEG,
  SVG_UNITS_PER_METER,
  compassHeadingToSvgUpDeg,
  normalizeAngleSigned,
  shortestAngleDelta,
  svgDirectionToCameraRotationDeg,
} from '../../../utils/geoCalibration'
import './MapCanvas.css'

const DEG_TO_RAD = Math.PI / 180
const RAD_TO_DEG = 180 / Math.PI
const TWO_FINGER_ROTATE_DEADZONE_DEG = 4

function screenToWorld(sx, sy, pan, zoom, rotDeg = 0) {
  if (!zoom) return { x: 0, y: 0 }
  const dx = sx - pan.x
  const dy = sy - pan.y
  if (Math.abs(rotDeg) < 1e-6) {
    return { x: dx / zoom, y: dy / zoom }
  }
  const rad = rotDeg * DEG_TO_RAD
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  return {
    x: (dx * cos + dy * sin) / zoom,
    y: (-dx * sin + dy * cos) / zoom,
  }
}

function panForWorldAtScreen(wx, wy, sx, sy, zoom, rotDeg = 0) {
  if (Math.abs(rotDeg) < 1e-6) {
    return {
      x: sx - wx * zoom,
      y: sy - wy * zoom,
    }
  }
  const rad = rotDeg * DEG_TO_RAD
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  return {
    x: sx - zoom * (wx * cos - wy * sin),
    y: sy - zoom * (wx * sin + wy * cos),
  }
}

// Extrait la direction initiale significative d'un itinéraire (évite un micro-segment de porte)
function getRouteInitialDirection(points, lookAheadSvg = 35) {
  if (!points || points.length < 2) return null
  const start = points[0]
  let acc = 0
  let target = points[points.length - 1]
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]
    const curr = points[i]
    const segLen = Math.hypot(curr.x - prev.x, curr.y - prev.y)
    if (acc + segLen >= lookAheadSvg && segLen > 1e-4) {
      const remain = lookAheadSvg - acc
      const t = remain / segLen
      target = {
        x: prev.x + (curr.x - prev.x) * t,
        y: prev.y + (curr.y - prev.y) * t,
      }
      break
    }
    acc += segLen
  }
  const dx = target.x - start.x
  const dy = target.y - start.y
  const len = Math.hypot(dx, dy)
  if (len < 1e-3) return null
  return { dx, dy, lookPoint: target }
}

const MAP_WIDTH = momoRoomsData.viewBox.width // 5483
const MAP_HEIGHT = momoRoomsData.viewBox.height // 4446
const INSET_BOUNDS = momoRoomsData.insetBounds // { x: 1062.67, y: 1046.08, width: 3194, height: 2346 }
const BUILDING_BOUNDS = momoRoomsData.buildingBounds // { minX: 2067, minY: 1842, maxX: 3513, maxY: 2674, cx: 2790, cy: 2258 }

// Safe interior bounds of Layer 2 (<rect x="1062.67" y="1046.08" width="3194" height="2346" fill="white" />).
// Inset by 8px on each side so the seam/edge of Layer 1 is never visible once Layer 2 opens.
const SAFE_INSET = {
  minX: INSET_BOUNDS.x + 8, // 1070.67
  minY: INSET_BOUNDS.y + 8, // 1054.08
  width: INSET_BOUNDS.width - 16, // 3178
  height: INSET_BOUNDS.height - 16, // 2330
  maxX: INSET_BOUNDS.x + INSET_BOUNDS.width - 8, // 4248.67
  maxY: INSET_BOUNDS.y + INSET_BOUNDS.height - 8, // 3384.08
  cx: INSET_BOUNDS.x + INSET_BOUNDS.width / 2, // 2659.67
  cy: INSET_BOUNDS.y + INSET_BOUNDS.height / 2, // 2219.08
}

// Pre-index rooms and pins by ID for O(1) lookups
const ROOMS_BY_ID = new Map()
const ROOMS_BY_LOWER_ID = new Map()
for (const room of momoRoomsData.rooms) {
  if (room.id) {
    ROOMS_BY_ID.set(room.id, room)
    ROOMS_BY_LOWER_ID.set(room.id.toLowerCase(), room)
  }
}

const PINS_BY_ID = new Map()
for (const pin of momoRoomsData.pins || []) {
  if (pin.id) {
    PINS_BY_ID.set(pin.id, pin)
  }
}

function getRoomById(id) {
  if (!id) return null
  return ROOMS_BY_ID.get(id) || ROOMS_BY_LOWER_ID.get(id.toLowerCase()) || null
}

function pointInPolygon(x, y, polygon) {
  if (!polygon || polygon.length < 3) return false
  let inside = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i]
    const [xj, yj] = polygon[j]
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi
    if (intersect) inside = !inside
  }
  return inside
}

function findRoomAtWorldPoint(wx, wy) {
  for (const room of momoRoomsData.rooms) {
    if (!room.id || room.type === 'wall' || !room.polygon) continue
    if (pointInPolygon(wx, wy, room.polygon)) {
      return room
    }
  }
  return null
}

// Extract inner SVG contents
function extractInnerSvg(rawSvg) {
  const match = rawSvg.match(/<svg[^>]*>([\s\S]*?)<\/svg>/i)
  return match ? match[1] : rawSvg
}

// Deduplicate consecutive identical <path> elements
function deduplicatePaths(svgText) {
  const lines = svgText.split('\n')
  const result = []
  let prevLine = ''
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim()
    if (trimmed && trimmed.startsWith('<path') && trimmed === prevLine) {
      continue
    }
    prevLine = trimmed
    result.push(lines[i])
  }
  return result.join('\n')
}

// Structure all layers directly from MAP-FINAL into controllable Russian-doll layers
function buildLayeredMainSvg(rawFinalSvg) {
  const inner = extractInnerSvg(rawFinalSvg)
  const insetStart = inner.indexOf('<rect x="1062.67" y="1046.08"')
  const roomsStart = inner.indexOf('<g opacity="0.78" id="momo-rooms-layer">')
  const borderStart = inner.indexOf('<path d="M5.33301 5.33331H5477.33V4440.5H5.33301V5.33331Z"')
  const defsStart = inner.indexOf('<defs>')

  if (insetStart === -1 || roomsStart === -1 || borderStart === -1 || defsStart === -1) {
    return {
      unzoomedMarkup: '',
      baseZoomedMarkup: deduplicatePaths(inner),
      roomsMarkup: '',
      defsMarkup: '',
    }
  }

  const rawUnzoomed = inner.slice(0, insetStart)
  const outerBorder =
    '<path d="M5.33301 5.33331H5477.33V4440.5H5.33301V5.33331Z" stroke-width="10.6667" stroke="black" fill="none" />'
  const insetPart = inner.slice(insetStart, roomsStart)
  const roomsGroup = inner.slice(roomsStart, borderStart)
  const rawDefsPart = inner.slice(defsStart)

  // Safeguard against any remaining blur filters so zoomed pan/zoom stays 60fps
  const cleanedUnzoomed = rawUnzoomed.replace(/\s*filter="url\(#filter\d+_d_120_7893\)"/g, '')
  const cleanedBase = insetPart.replace(/\s*filter="url\(#filter\d+_d_120_7893\)"/g, '')
  // Inclut le bloc des stationnements (#C2C2C2) de la vue zoomée dans la vue dézoomée
  const parkingStart = cleanedBase.indexOf('<g><g transform="translate(14, -23)"')
  const parkingMarkup = parkingStart !== -1 ? cleanedBase.slice(parkingStart) : ''
  const buildingSilhouette = momoRoomsData.buildingOutlineD
    ? `<path class="momo-building-silhouette" d="${momoRoomsData.buildingOutlineD}" fill="#eaeaea" fill-opacity="1" stroke="#a3a3a3" stroke-width="3.3814" />`
    : ''
  const cleanedDefs = rawDefsPart.replace(/<filter\b[^>]*>[\s\S]*?<\/filter>/gi, '')

  return {
    unzoomedMarkup: deduplicatePaths(cleanedUnzoomed) + parkingMarkup + outerBorder,
    baseZoomedMarkup: deduplicatePaths(cleanedBase) + buildingSilhouette,
    roomsMarkup: roomsGroup,
    defsMarkup: cleanedDefs,
  }
}

const {
  unzoomedMarkup: MAIN_UNZOOMED_MARKUP,
  baseZoomedMarkup: MAIN_BASE_MARKUP,
  roomsMarkup: MAIN_ROOMS_MARKUP,
  defsMarkup: MAIN_DEFS_MARKUP,
} = buildLayeredMainSvg(mapFinalSvgRaw)

const MAX_RELATIVE_ZOOM = 12

// --- Mode « économie » pour les ordinateurs moins puissants --------------------------
// Activé d'emblée si le matériel annonce peu de ressources, ou en cours de route si le zoom
// tourne sous ~35 images/s. Mémorisé pour la session pour ne pas repartir en mode normal.
const LOW_POWER_KEY = 'momo-map.low-power'
const LOW_POWER_FRAME_MS = 24 // durée médiane d'une image au-delà de laquelle on passe en mode économie
const LOW_POWER_MIN_SAMPLES = 12

function detectLowPowerHardware() {
  if (getPerformanceModeSetting()) return true
  try {
    if (window.sessionStorage.getItem(LOW_POWER_KEY) === 'true') return true
  } catch {
    // stockage indisponible : on se fie au matériel
  }
  const cores = navigator.hardwareConcurrency || 8
  const memory = navigator.deviceMemory || 8
  return cores <= 2 || memory <= 2
}

function prefersReducedMotion() {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

function rememberLowPower() {
  try {
    window.sessionStorage.setItem(LOW_POWER_KEY, 'true')
  } catch {
    // ignore storage errors
  }
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

// Memoized subcomponents for static SVG layers so React avoids reconciling 1,500+ path nodes
const SvgDefs = React.memo(function SvgDefs() {
  return <g dangerouslySetInnerHTML={{ __html: MAIN_DEFS_MARKUP }} />
})

const UnzoomedLayer = React.memo(function UnzoomedLayer({ isCovered }) {
  return (
    <g
      id="momo-unzoomed-layer"
      className={`momo-layer momo-layer--unzoomed ${isCovered ? 'is-covered' : ''}`}
      dangerouslySetInnerHTML={{ __html: MAIN_UNZOOMED_MARKUP }}
    />
  )
})

const ZoomedInsetLayer = React.memo(function ZoomedInsetLayer({ isOpen }) {
  return (
    <g
      id="momo-zoomed-inset-layer"
      className={`momo-layer momo-layer--zoomed-inset ${isOpen ? 'is-open' : 'is-closed'}`}
      dangerouslySetInnerHTML={{ __html: MAIN_BASE_MARKUP }}
    />
  )
})

const BuildingRoomsLayer = React.memo(function BuildingRoomsLayer({
  wrapperRef,
  isOpen,
  amenityFilterClass,
  showPins,
  showCorridorPath,
  hasRoute,
}) {
  const hidePinsClass = showPins ? '' : 'hide-pins'
  const hidePathClass = showCorridorPath ? '' : 'hide-corridor-path'
  const routeClass = hasRoute ? 'has-route' : ''
  return (
    <g
      ref={wrapperRef}
      id="momo-building-rooms-wrapper"
      className={`momo-layer momo-layer--rooms ${isOpen ? 'is-open' : 'is-closed'} ${amenityFilterClass} ${hidePinsClass} ${hidePathClass} ${routeClass}`}
      dangerouslySetInnerHTML={{ __html: MAIN_ROOMS_MARKUP }}
    />
  )
})

const RoomHighlightLayer = React.memo(function RoomHighlightLayer({
  activeRooms,
  focusedRoomId,
  selectedRoomId,
}) {
  return (
    <>
      {activeRooms.map((room) => {
        const isSelected = room.id === focusedRoomId || room.id === selectedRoomId
        const pts = room.polygon.map((p) => `${p[0]},${p[1]}`).join(' ')
        return (
          <polygon
            key={`highlight-${room.id}`}
            points={pts}
            className={`momo-room-highlight ${isSelected ? 'is-selected' : 'is-hovered'}`}
            pointerEvents="none"
          />
        )
      })}
    </>
  )
})

// Itinéraire calculé (utils/routing.js) : tracé le long du couloir, de porte à porte
const RouteLayer = React.memo(function RouteLayer({ route, pinRef }) {
  const pts = useMemo(
    () => (route?.points?.length ? route.points.map((p) => `${p.x},${p.y}`).join(' ') : ''),
    [route],
  )
  if (!pts) return null
  const start = route.points[0]
  const end = route.points[route.points.length - 1]
  const routeKey = `${start.x},${start.y}-${end.x},${end.y}-${route.points.length}`
  return (
    <g id="momo-route-layer" key={routeKey} pointerEvents="none">
      <polyline points={pts} pathLength="1" className="momo-route-line" />
      {/* Points qui défilent vers la destination, une fois le tracé dessiné */}
      <polyline points={pts} className="momo-route-flow" />
      <circle cx={start.x} cy={start.y} r="6" className="momo-route-marker momo-route-marker--start" />
      {/* Épingle d'arrivée : la pointe touche la porte du local de destination et reste toujours droite */}
      <g transform={`translate(${end.x}, ${end.y})`}>
        <g ref={pinRef}>
          <path
            d="M0 0 C-3 -5.5 -7.5 -10.5 -7.5 -14.8 A7.5 7.5 0 1 1 7.5 -14.8 C7.5 -10.5 3 -5.5 0 0 Z M0 -6.4 C-1.2 -8.9 -3.0 -11.7 -3.0 -14.6 A3.0 3.0 0 1 1 3.0 -14.6 C3.0 -11.7 1.2 -8.9 0 -6.4 Z"
            fillRule="evenodd"
            className="momo-route-marker momo-route-marker--end"
          />
        </g>
      </g>
    </g>
  )
})

// Largeur du cône de direction selon la précision de la boussole (comme Google Maps)
function userConePath(headingAccuracyDeg = 25) {
  const half = Math.max(15, Math.min(45, headingAccuracyDeg)) * DEG_TO_RAD
  const r = 70
  const x = (r * Math.sin(half)).toFixed(2)
  const y = (-r * Math.cos(half)).toFixed(2)
  return { fill: `M 0 0 L -${x} ${y} A ${r} ${r} 0 0 1 ${x} ${y} Z`, edge: `M -${x} ${y} A ${r} ${r} 0 0 1 ${x} ${y}` }
}

// Position en direct de l'utilisateur + cône de direction (calibré sur le Nord vrai).
// La position et le cap animés arrivent par `store` (hooks/useUserLocationAndGyro.js) et sont
// appliqués directement au DOM : le point glisse à 60 i/s sans re-rendre la carte.
const UserLocationLayer = React.memo(function UserLocationLayer({ store, zoom = 1, avatarUrl = null }) {
  const rootRef = useRef(null)
  // Identifiant unique pour le détourage circulaire de l'avatar (les « : » de useId sont retirés
  // pour rester valides dans une référence url(#...) SVG)
  const avatarClipId = useId().replace(/:/g, '')
  // URL de l'avatar qui n'a pas pu être chargé : on retombe alors sur le point bleu
  const [failedAvatarUrl, setFailedAvatarUrl] = useState(null)
  const hasAvatar = Boolean(avatarUrl) && failedAvatarUrl !== avatarUrl
  const accuracyRef = useRef(null)
  const coneGroupRef = useRef(null)
  const coneFillRef = useRef(null)
  const coneEdgeRef = useRef(null)
  const lastConeAccRef = useRef(null)

  useEffect(() => {
    if (!store) return undefined
    const apply = (loc) => {
      const root = rootRef.current
      if (!root) return
      if (!loc) {
        root.style.display = 'none'
        return
      }
      root.style.display = ''
      root.setAttribute('transform', `translate(${loc.x.toFixed(2)}, ${loc.y.toFixed(2)})`)
      root.classList.toggle('is-stale', Boolean(loc.stale))
      // Halo : rayon réel d'incertitude (3 à 150 m), comme Google Maps
      const acc = Math.max(3 * SVG_UNITS_PER_METER, Math.min(150 * SVG_UNITS_PER_METER, loc.accuracy || 0))
      accuracyRef.current?.setAttribute('r', acc.toFixed(1))

      const cone = coneGroupRef.current
      if (cone) {
        if (Number.isFinite(loc.heading)) {
          cone.style.display = ''
          cone.setAttribute('transform', `rotate(${compassHeadingToSvgUpDeg(loc.heading).toFixed(2)})`)
          if (lastConeAccRef.current !== loc.headingAccuracy) {
            lastConeAccRef.current = loc.headingAccuracy
            const path = userConePath(loc.headingAccuracy)
            coneFillRef.current?.setAttribute('d', path.fill)
            coneEdgeRef.current?.setAttribute('d', path.edge)
          }
        } else {
          cone.style.display = 'none'
        }
      }
    }
    apply(store.get())
    return store.subscribe(apply)
  }, [store])

  // Garde le point bleu et le cône bien lisibles à tous les niveaux de zoom (étapes 1 à 4)
  const invScale = Math.max(0.28, Math.min(2.6, 1 / Math.max(zoom, 0.25)))
  const initialCone = userConePath(25)

  return (
    <g
      ref={rootRef}
      id="momo-user-location-layer"
      className="momo-user-location"
      style={{ display: 'none' }}
      pointerEvents="none"
    >
      <defs>
        <radialGradient id="momo-user-cone-grad" cx="50%" cy="100%" r="100%" fx="50%" fy="100%">
          <stop offset="0%" stopColor="#2563eb" stopOpacity="0.52" />
          <stop offset="55%" stopColor="#3b82f6" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#3b82f6" stopOpacity="0" />
        </radialGradient>
        <clipPath id={avatarClipId}>
          <circle cx="0" cy="0" r="13" />
        </clipPath>
      </defs>

      {/* Halo de précision GPS en unités monde */}
      <circle ref={accuracyRef} cx="0" cy="0" r="40" className="momo-user-accuracy" />

      {/* Marqueur mis à l'échelle pour rester net quel que soit le zoom */}
      <g transform={`scale(${invScale})`}>
        <g ref={coneGroupRef} className="momo-user-cone-group" style={{ display: 'none' }}>
          <path ref={coneFillRef} d={initialCone.fill} fill="url(#momo-user-cone-grad)" className="momo-user-cone" />
          <path
            ref={coneEdgeRef}
            d={initialCone.edge}
            fill="none"
            stroke="#2563eb"
            strokeOpacity="0.35"
            strokeWidth="1.4"
          />
        </g>

        <circle cx="0" cy="1.2" r="9.5" fill="rgba(15, 23, 42, 0.22)" />
        <circle cx="0" cy="0" r="14" className="momo-user-pulse" />

        {hasAvatar ? (
          // Avatar équipé : il remplace le point bleu à la position actuelle de l'utilisateur
          <g className="momo-user-avatar">
            <circle cx="0" cy="1.5" r="15.5" fill="rgba(15, 23, 42, 0.28)" />
            <circle cx="0" cy="0" r="14.5" className="momo-user-avatar-ring" />
            <image
              href={avatarUrl}
              x="-13"
              y="-13"
              width="26"
              height="26"
              preserveAspectRatio="xMidYMid slice"
              clipPath={`url(#${avatarClipId})`}
              className="momo-user-avatar-img"
              onError={() => setFailedAvatarUrl(avatarUrl)}
            />
          </g>
        ) : (
          <>
            <circle cx="0" cy="0" r="8.5" className="momo-user-dot-outer" />
            <circle cx="0" cy="0" r="6" className="momo-user-dot-inner" />
          </>
        )}
      </g>
    </g>
  )
})

const RoomLabelsLayer = React.memo(function RoomLabelsLayer({
  isRoomsVisible,
  visibleRoomLabels,
  hoveredRoomId,
  focusedRoomId,
  selectedRoomId,
  roomOverrides,
  rotation = 0,
}) {
  const counterRotate = Math.abs(rotation) > 0.1
  return (
    <g
      id="momo-room-names-layer"
      className={`momo-layer momo-layer--labels ${isRoomsVisible ? 'is-active' : ''}`}
      pointerEvents="none"
    >
      {visibleRoomLabels.map((room) => {
        const override = roomOverrides?.[room.id]
        const isHighlighted =
          room.id === hoveredRoomId ||
          room.id === focusedRoomId ||
          room.id === selectedRoomId
        const displayText = override?.label || room.label || room.id
        const fontSize = override?.fontSize ?? room.fontSize
        const textStyle = override?.textColor ? { fill: override.textColor } : undefined
        const labelTransform = counterRotate
          ? `translate(${room.cx}, ${room.cy}) rotate(${-rotation})`
          : `translate(${room.cx}, ${room.cy})`
        return (
          <g
            key={`label-${room.id}`}
            className={`momo-room-label-group ${isHighlighted ? 'is-highlighted' : ''}`}
            transform={labelTransform}
          >
            <text
              x="0"
              y="0"
              fontSize={`${fontSize}px`}
              style={textStyle}
              className={`momo-room-label-text momo-room-label-text--${room.type}`}
              data-room-label={room.id}
            >
              {displayText}
            </text>
          </g>
        )
      })}
    </g>
  )
})

export default function MapCanvas({
  theme = null,
  activeAmenityId = null,
  selectedRoomId = null,
  selectedRoomIds = null,
  selectedPinId = null,
  onSelectRoom = null,
  onExploreStart = null,
  isPickingRoom = false,
  showRoomNames = true,
  showPins = true,
  showCorridorPath = true,
  // 'always' : numéros de locaux toujours visibles ; 'zoom' : seulement au zoom rapproché
  roomNumberMode = 'zoom',
  // Toilettes mises en avant : 'any' | 'm' | 'f'
  toiletPreference = 'any',
  roomOverrides = null,
  pinOverrides = null,
  route = null,
  reducedMotion = false,
  // Mobile : masque la pastille d'étape et les boutons de zoom (remplacés par la barre d'outils)
  hideOverlayControls = false,
  // Zones de l'écran couvertes par l'interface (px) : la caméra centre la carte dans l'espace libre
  viewportInsets = null,
  // Commandes de la caméra : { recenter(), advanceStage(), focusLocation(), resetRotation() }
  controlRef = null,
  // Position en direct de l'utilisateur connecté (store animé de useUserLocationAndGyro)
  userLocationStore = null,
  // Avatar équipé, affiché comme marqueur à la position de l'utilisateur
  userAvatarUrl = null,
  showUserLocation = false,
  // Suivi de la position comme Google Maps : 'off' | 'follow' (centré) | 'compass' (carte orientée)
  followMode = 'off',
  onFollowModeChange = null,
  onLocate = null,
}) {
  const containerRef = useRef(null)
  const insetsRef = useRef({ top: 0, bottom: 0 })
  insetsRef.current = {
    top: viewportInsets?.top || 0,
    bottom: viewportInsets?.bottom || 0,
  }
  const cameraSvgRef = useRef(null)
  // Calque séparé pour l'itinéraire et les indicateurs animés : évite de redessiner les 1500+ vecteurs de la carte
  const routeSvgRef = useRef(null)
  const routePinRef = useRef(null)
  const movingTimeoutRef = useRef(null)
  const buildingRoomsWrapperRef = useRef(null)

  // Couleurs du thème -> variables CSS lues par MapCanvas.css (sol, blocs, rues, espaces verts)
  const themeVars = useMemo(() => getMapThemeVars(theme), [theme])
  const hasTheme = Object.keys(themeVars).length > 0
  const bgColor = themeVars['--map-ground'] || '#ffffff'
  const animate = Boolean(theme?.animate) && !reducedMotion

  // Min zoom is computed dynamically so the 5483x4446 SVG covers the entire viewport (cannot unzoom out of the SVG)
  const [minZoom, setMinZoom] = useState(0.35)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(0.35)
  const [rotation, setRotation] = useState(0)
  const [isDragging, setIsDragging] = useState(false)
  const [hoveredRoomId, setHoveredRoomId] = useState(null)
  const [hoveredPinId, setHoveredPinId] = useState(null)
  const [focusedRoomId, setFocusedRoomId] = useState(null)
  const [viewportSize, setViewportSize] = useState({ width: 1280, height: 800 })
  const [isLowPower, setIsLowPower] = useState(() => detectLowPowerHardware())
  const isLowPowerRef = useRef(isLowPower)

  // Le mode économie touche aussi les panneaux posés sur la carte (effet verre dépoli) :
  // on le signale sur <html> pour que leur CSS puisse l'alléger.
  useEffect(() => {
    const root = document.documentElement
    root.classList.toggle('momo-low-power', isLowPower)
    return () => root.classList.remove('momo-low-power')
  }, [isLowPower])
  const frameSamplesRef = useRef([])

  const hoveredRoomIdRef = useRef(null)
  const hoveredPinIdRef = useRef(null)
  const roomOverridesRef = useRef(roomOverrides)
  const pinOverridesRef = useRef(pinOverrides)
  useEffect(() => {
    hoveredRoomIdRef.current = hoveredRoomId
  }, [hoveredRoomId])
  useEffect(() => {
    hoveredPinIdRef.current = hoveredPinId
  }, [hoveredPinId])
  useEffect(() => {
    roomOverridesRef.current = roomOverrides
  }, [roomOverrides])
  useEffect(() => {
    pinOverridesRef.current = pinOverrides
  }, [pinOverrides])

  const hasInitializedRef = useRef(false)
  const isPointerDownRef = useRef(false)
  const isDraggingRef = useRef(false)
  const dragMovedRef = useRef(false)
  const pointerDownPosRef = useRef({ x: 0, y: 0 })
  const dragStartRef = useRef({ x: 0, y: 0 })
  const isPickingRoomRef = useRef(isPickingRoom)
  useEffect(() => {
    isPickingRoomRef.current = isPickingRoom
  }, [isPickingRoom])
  const onExploreStartRef = useRef(onExploreStart)
  useEffect(() => {
    onExploreStartRef.current = onExploreStart
  }, [onExploreStart])

  // Mode suivi (Google Maps) : quitté dès que l'utilisateur déplace ou tourne la carte lui-même
  const followModeRef = useRef(followMode)
  followModeRef.current = followMode
  const onFollowModeChangeRef = useRef(onFollowModeChange)
  onFollowModeChangeRef.current = onFollowModeChange
  const exitFollowModeRef = useRef(() => {})
  exitFollowModeRef.current = () => {
    if (followModeRef.current === 'off') return
    followModeRef.current = 'off'
    onFollowModeChangeRef.current?.('off')
  }
  const currentPanRef = useRef({ x: 0, y: 0 })
  const currentZoomRef = useRef(0.35)
  const currentRotationRef = useRef(0)
  const targetPanRef = useRef({ x: 0, y: 0 })
  const targetZoomRef = useRef(0.35)
  const targetRotationRef = useRef(0)
  const rafIdRef = useRef(null)
  const lastFrameTimeRef = useRef(0)
  // Vol de caméra en cours (sélection d'un local, d'un pin ou cadrage d'un trajet), sinon null
  const flightRef = useRef(null)
  const minZoomRef = useRef(0.35)
  const viewportSizeRef = useRef({ width: 1280, height: 800 })
  const currentStageRef = useRef(1)
  const isRoomsVisibleRef = useRef(false)
  const lastThrottledSyncRef = useRef(0)

  const initialTouchDistanceRef = useRef(null)
  const initialTouchZoomRef = useRef(0.35)
  const initialTouchAngleRef = useRef(0)
  const initialTouchRotationRef = useRef(0)
  const initialTouchAnchorWorldRef = useRef({ x: 0, y: 0 })
  const touchRotationUnlockedRef = useRef(false)
  const wheelGestureRef = useRef({
    lastTime: 0,
    screenX: 0,
    screenY: 0,
    worldX: 0,
    worldY: 0,
  })

  // Direct DOM transform updater - applies the camera as a CSS transform on the <svg> element.
  // A CSS transform lets the browser composite the map on the GPU instead of re-rasterizing
  // every SVG path on each frame (big win on older / integrated GPUs).
  const lastPinRotRef = useRef('')
  const lastShadowOpacityRef = useRef('')
  const shadowElsRef = useRef(null)

  const applyCameraTransform = useCallback((p, z, r = currentRotationRef.current) => {
    const rotStr = Math.abs(r) > 0.001 ? ` rotate(${r}deg)` : ''
    const transform = `translate3d(${p.x}px, ${p.y}px, 0)${rotStr} scale(${z})`
    if (cameraSvgRef.current) cameraSvgRef.current.style.transform = transform
    // Le calque de l'itinéraire suit exactement la même caméra
    if (routeSvgRef.current) routeSvgRef.current.style.transform = transform
    // Garde l'épingle d'arrivée droite uniquement quand la rotation change
    const pinRot = Math.abs(r) > 0.001 ? `rotate(${-r})` : ''
    if (routePinRef.current && pinRot !== lastPinRotRef.current) {
      lastPinRotRef.current = pinRot
      routePinRef.current.setAttribute('transform', pinRot)
    }
    // Estompe directement les quelques groupes d'ombres 3D (sans invalider le CSS de toute la carte)
    if (cameraSvgRef.current && minZoomRef.current > 0) {
      const minZ = minZoomRef.current
      const vp = viewportSizeRef.current
      const insetCoverZ = Math.max(vp.width / SAFE_INSET.width, vp.height / SAFE_INSET.height)
      const span = Math.max(0.01, insetCoverZ - minZ)
      const t = Math.max(0, Math.min(1, (z - minZ) / span))
      const nextShadow = (0.24 * (1 - t)).toFixed(2)
      if (nextShadow !== lastShadowOpacityRef.current) {
        lastShadowOpacityRef.current = nextShadow
        if (!shadowElsRef.current) {
          shadowElsRef.current = Array.from(
            cameraSvgRef.current.querySelectorAll('[data-vector-shadow="true"]'),
          )
        }
        const els = shadowElsRef.current
        for (let i = 0; i < els.length; i++) {
          els[i].style.opacity = nextShadow
        }
      }
    }
  }, [])

  // Flou de mouvement pendant un vol de caméra. Appliqué uniquement sur la carte principale
  // (pas sur le calque d'itinéraire) pour éviter un second passage de flou sur un SVG 5483x4446.
  const applyMotionBlur = useCallback((px, z = 1) => {
    const value = px < 0.15 || !z ? '' : `blur(${(px / z).toFixed(3)}px)`
    const svg = cameraSvgRef.current
    if (svg && svg.style.filter !== value) svg.style.filter = value
  }, [])

  // While the camera moves, promote the SVG to its own GPU layer (will-change) so it is scaled
  // as a cached bitmap. Once motion stops, drop the layer so the browser redraws it crisp.
  const setMoving = useCallback((moving) => {
    const svg = cameraSvgRef.current
    if (!svg) return
    if (movingTimeoutRef.current) {
      clearTimeout(movingTimeoutRef.current)
      movingTimeoutRef.current = null
    }
    const routeSvg = routeSvgRef.current
    if (moving) {
      svg.classList.add('is-moving')
      routeSvg?.classList.add('is-moving')
    } else {
      movingTimeoutRef.current = setTimeout(() => {
        svg.classList.remove('is-moving')
        routeSvg?.classList.remove('is-moving')
        movingTimeoutRef.current = null
      }, 150)
    }
  }, [])

  useEffect(() => {
    return () => {
      if (movingTimeoutRef.current) clearTimeout(movingTimeoutRef.current)
    }
  }, [])

  // Prevent React re-renders (e.g. room hover/label sync) from briefly resetting the 60fps RAF camera transform
  useLayoutEffect(() => {
    applyCameraTransform(currentPanRef.current, currentZoomRef.current, currentRotationRef.current)
  })

  // Imperatively apply control-panel overrides (color, stroke, visibility) without re-rendering SVG markup
  useEffect(() => {
    const wrapper = buildingRoomsWrapperRef.current
    if (!wrapper) return

    // Les couleurs personnalisées passent par le style en ligne : elles gardent ainsi la priorité
    // sur le thème CSS (voir le bloc « Thème de l'utilisateur » de MapCanvas.css). Quand elles
    // sont retirées, les attributs fill/stroke d'origine (et le cas échéant le thème) reprennent.
    const roomEls = wrapper.querySelectorAll('#momo-rooms-vectors [data-name]')
    roomEls.forEach((el) => {
      const rid = el.getAttribute('data-name')
      const ov = roomOverrides?.[rid]
      if (ov?.color) {
        el.style.fill = ov.color
      } else {
        el.style.removeProperty('fill')
      }
      if (ov?.stroke) {
        el.style.stroke = ov.stroke
      } else {
        el.style.removeProperty('stroke')
      }
      el.style.display = ov?.visible === false ? 'none' : ''
    })

    const pinEls = wrapper.querySelectorAll('#momo-pins-layer [data-pin-id]')
    pinEls.forEach((el) => {
      const pid = el.getAttribute('data-pin-id')
      const cat = el.getAttribute('data-pin-category')
      const ov = pinOverrides?.[pid] || pinOverrides?.[cat]
      if (ov?.color) {
        el.style.fill = ov.color
      } else {
        el.style.removeProperty('fill')
      }
      el.style.display = ov?.visible === false ? 'none' : ''
    })
  }, [roomOverrides, pinOverrides])

  const updateDataAttributes = useCallback((z, stage) => {
    if (containerRef.current) {
      const minZ = minZoomRef.current
      if (minZ > 0) {
        containerRef.current.setAttribute('data-relative-zoom', (z / minZ).toFixed(2))
        const vp = viewportSizeRef.current
        const insetCoverZ = Math.max(vp.width / SAFE_INSET.width, vp.height / SAFE_INSET.height)
        const span = Math.max(0.01, insetCoverZ - minZ)
        const t = Math.max(0, Math.min(1, (z - minZ) / span))
        const shadowOpacity = Math.max(0, 0.24 * (1 - t))
        containerRef.current.style.setProperty('--map-shadow-opacity', shadowOpacity.toFixed(3))
      }
      if (stage !== undefined) {
        containerRef.current.setAttribute('data-zoom-stage', String(stage))
      }
    }
  }, [])

  // Russian-doll stage step calculator
  const getStageStep = useCallback((z, vp = viewportSizeRef.current) => {
    const minZ = minZoomRef.current
    const relZ = minZ > 0 ? z / minZ : 1
    const insetCoverZ = Math.max(vp.width / SAFE_INSET.width, vp.height / SAFE_INSET.height)
    const isZoomed = z >= insetCoverZ * 0.998
    const insetCoverRel = minZ > 0 ? insetCoverZ / minZ : 1.73
    const roomsVisThresh = Math.max(insetCoverRel * 1.35, 2.4)
    const roomNamesThresh = Math.max(insetCoverRel * 2.05, 3.6)

    if (relZ >= roomNamesThresh) return 4
    if (relZ >= roomsVisThresh) return 3
    if (isZoomed) return 2
    return 1
  }, [])

  // Clamp pan so:
  // 1) At minZoom (1.0x), the user cannot pan or unzoom outside the 5483x4446 Layer 1 boundaries.
  // 2) As zoom approaches insetCoverZoom, the allowed bounds smoothly converge to SAFE_INSET.
  // 3) Supports arbitrary camera rotation rotDeg seamlessly via rotated viewport extents.
  const clampPan = useCallback(
    (candidatePan, targetZoom, vp = viewportSizeRef.current, rotDeg = currentRotationRef.current) => {
      const outerCoverZoom = Math.max(vp.width / MAP_WIDTH, vp.height / MAP_HEIGHT)
      const insetCoverZoom = Math.max(vp.width / SAFE_INSET.width, vp.height / SAFE_INSET.height)

      const zoomSpan = Math.max(insetCoverZoom - outerCoverZoom, 0.0001)
      const t = Math.min(Math.max((targetZoom - outerCoverZoom) / zoomSpan, 0), 1)

      const worldMinX = SAFE_INSET.minX * t
      const worldMaxX = MAP_WIDTH + (SAFE_INSET.maxX - MAP_WIDTH) * t
      const worldMinY = SAFE_INSET.minY * t
      const worldMaxY = MAP_HEIGHT + (SAFE_INSET.maxY - MAP_HEIGHT) * t

      if (Math.abs(rotDeg) < 0.01) {
        const boxScreenW = (worldMaxX - worldMinX) * targetZoom
        const boxScreenH = (worldMaxY - worldMinY) * targetZoom

        let minX = vp.width - worldMaxX * targetZoom
        let maxX = -worldMinX * targetZoom
        if (boxScreenW <= vp.width) {
          const worldCenterX = (worldMinX + worldMaxX) / 2
          minX = vp.width / 2 - worldCenterX * targetZoom
          maxX = minX
        }

        let minY = vp.height - worldMaxY * targetZoom
        let maxY = -worldMinY * targetZoom
        if (boxScreenH <= vp.height) {
          const worldCenterY = (worldMinY + worldMaxY) / 2
          minY = vp.height / 2 - worldCenterY * targetZoom
          maxY = minY
        }

        return {
          x: Math.min(Math.max(candidatePan.x, minX), maxX),
          y: Math.min(Math.max(candidatePan.y, minY), maxY),
        }
      }

      // Généralisation exacte avec rotation : borne le centre écran projeté en coordonnées monde
      const rad = rotDeg * DEG_TO_RAD
      const absCos = Math.abs(Math.cos(rad))
      const absSin = Math.abs(Math.sin(rad))
      const halfW = (vp.width * absCos + vp.height * absSin) / (2 * Math.max(targetZoom, 0.0001))
      const halfH = (vp.width * absSin + vp.height * absCos) / (2 * Math.max(targetZoom, 0.0001))

      const centerWorld = screenToWorld(vp.width / 2, vp.height / 2, candidatePan, targetZoom, rotDeg)

      const boxW = worldMaxX - worldMinX
      const boxH = worldMaxY - worldMinY
      let clampedCenterX = centerWorld.x
      if (boxW <= halfW * 2) {
        clampedCenterX = (worldMinX + worldMaxX) / 2
      } else {
        clampedCenterX = Math.min(Math.max(centerWorld.x, worldMinX + halfW), worldMaxX - halfW)
      }

      let clampedCenterY = centerWorld.y
      if (boxH <= halfH * 2) {
        clampedCenterY = (worldMinY + worldMaxY) / 2
      } else {
        clampedCenterY = Math.min(Math.max(centerWorld.y, worldMinY + halfH), worldMaxY - halfH)
      }

      return panForWorldAtScreen(
        clampedCenterX,
        clampedCenterY,
        vp.width / 2,
        vp.height / 2,
        targetZoom,
        rotDeg,
      )
    },
    [],
  )

  const stopCameraAnimation = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current)
      rafIdRef.current = null
    }
    lastFrameTimeRef.current = 0
    flightRef.current = null
    applyMotionBlur(0)
  }, [applyMotionBlur])

  // Smooth 60fps requestAnimationFrame camera interpolation loop for silky trackpad & button zooming
  // Direct DOM updates bypass React re-renders during interpolation
  // Par défaut (molette, boutons, pincement) : amortissement exponentiel qui suit la cible.
  // Avec { flight }, la caméra fait un vol à durée fixe, adouci au départ et à l'arrivée.
  const startCameraAnimation = useCallback((options = {}) => {
    flightRef.current = options.flight || null
    if (!flightRef.current) applyMotionBlur(0)
    setMoving(true)
    if (rafIdRef.current !== null) return

    const step = (now) => {
      const rawDtMs = lastFrameTimeRef.current ? now - lastFrameTimeRef.current : 0
      const dt = rawDtMs ? Math.min(rawDtMs / 1000, 0.05) : 1 / 60
      lastFrameTimeRef.current = now

      // Mesure de la fluidité réelle (on ignore les gros trous : onglet en arrière-plan, etc.)
      if (!isLowPowerRef.current && rawDtMs > 0 && rawDtMs < 250 && !document.hidden) {
        const samples = frameSamplesRef.current
        samples.push(rawDtMs)
        if (samples.length > 40) samples.shift()
        if (samples.length >= LOW_POWER_MIN_SAMPLES && median(samples) > LOW_POWER_FRAME_MS) {
          isLowPowerRef.current = true
          rememberLowPower()
          setIsLowPower(true)
        }
      }

      // --- Vol de caméra : interpolation temporelle adoucie (easeInOutCubic) ---
      const flight = flightRef.current
      if (flight) {
        if (!flight.startTime) flight.startTime = now
        const t = Math.min((now - flight.startTime) / flight.duration, 1)
        const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2

        // Zoom interpolé en échelle logarithmique : la vitesse de zoom paraît constante
        const z = flight.z0 * Math.pow(flight.z1 / flight.z0, e)
        // Le point visé se déplace surtout tant que la carte est encore dézoomée,
        // puis se pose doucement au centre pendant la fin du zoom.
        let u = e
        if (Math.abs(Math.log(flight.z1 / flight.z0)) > 0.05) {
          u = (1 / flight.z0 - 1 / z) / (1 / flight.z0 - 1 / flight.z1)
        }
        const wx = flight.w0.x + (flight.w1.x - flight.w0.x) * u
        const wy = flight.w0.y + (flight.w1.y - flight.w0.y) * u
        // Rotation : chemin le plus court entre l'angle de départ et l'angle d'arrivée
        const r = normalizeAngleSigned(flight.r0 + shortestAngleDelta(flight.r0, flight.r1) * e)
        const p = clampPan(
          panForWorldAtScreen(wx, wy, flight.screen.x, flight.screen.y, z, r),
          z,
          viewportSizeRef.current,
          r,
        )

        // Flou de mouvement proportionnel à la vitesse à l'écran (déplacement + zoom).
        // Désactivé en mode économie et si le système demande de réduire les animations.
        if (flight.blur && flight.prevZ && dt > 0) {
          const vp = viewportSizeRef.current
          // Vitesse du point visé qui glisse à l'écran (sans compter l'effet du zoom)
          const panSpeed = (Math.hypot(wx - flight.prevW.x, wy - flight.prevW.y) * z) / dt
          const zoomSpeed = (Math.abs(Math.log(z / flight.prevZ)) / dt) * Math.hypot(vp.width, vp.height) * 0.5
          // Lissage pour éviter que le flou ne scintille d'une image à l'autre
          // Intensité réglable dans les paramètres : 100 % = flou max de 10 px
          const target = Math.min((panSpeed + zoomSpeed) * 0.004 * flight.blur, 10 * flight.blur)
          flight.blurPx = flight.blurPx + (target - flight.blurPx) * 0.5
          applyMotionBlur(t >= 1 ? 0 : flight.blurPx, z)
        }
        flight.prevZ = z
        flight.prevW = { x: wx, y: wy }

        if (t >= 1) {
          // Arrivée : on laisse la fin de boucle ci-dessous poser exactement la cible
          applyMotionBlur(0)
          flightRef.current = null
          currentZoomRef.current = targetZoomRef.current
          currentPanRef.current = targetPanRef.current
          currentRotationRef.current = targetRotationRef.current
        } else {
          currentZoomRef.current = z
          currentPanRef.current = p
          currentRotationRef.current = r
          applyCameraTransform(p, z, r)
          const stageNow = getStageStep(z)
          if (stageNow !== currentStageRef.current) {
            currentStageRef.current = stageNow
            updateDataAttributes(z, stageNow)
            setZoom(z)
            setPan(p)
            setRotation(r)
          }
          rafIdRef.current = requestAnimationFrame(step)
          return
        }
      }

      // Frame-rate independent exponential damping (~0.18 per frame at 60fps)
      const alpha = 1 - Math.exp(-12 * dt)

      const curZ = currentZoomRef.current
      const tgtZ = targetZoomRef.current
      const curP = currentPanRef.current
      const tgtP = targetPanRef.current
      const curR = currentRotationRef.current
      const tgtR = targetRotationRef.current

      const zoomDiff = tgtZ - curZ
      const panDiffX = tgtP.x - curP.x
      const panDiffY = tgtP.y - curP.y
      const rotDiff = shortestAngleDelta(curR, tgtR)

      // Snap to target when very close
      if (
        Math.abs(zoomDiff) < 0.00015 &&
        Math.hypot(panDiffX, panDiffY) < 0.25 &&
        Math.abs(rotDiff) < 0.08
      ) {
        const finalRot = normalizeAngleSigned(tgtR)
        const finalPan = clampPan(tgtP, tgtZ, viewportSizeRef.current, finalRot)
        currentZoomRef.current = tgtZ
        currentPanRef.current = finalPan
        currentRotationRef.current = finalRot
        targetPanRef.current = finalPan
        targetRotationRef.current = finalRot

        applyCameraTransform(finalPan, tgtZ, finalRot)
        const finalStage = getStageStep(tgtZ)
        updateDataAttributes(tgtZ, finalStage)
        currentStageRef.current = finalStage

        setZoom(tgtZ)
        setPan(finalPan)
        setRotation(finalRot)
        rafIdRef.current = null
        lastFrameTimeRef.current = 0
        setMoving(false)
        return
      }

      const nextZ = curZ + zoomDiff * alpha
      const nextR = normalizeAngleSigned(curR + rotDiff * alpha)
      const nextP = clampPan(
        {
          x: curP.x + panDiffX * alpha,
          y: curP.y + panDiffY * alpha,
        },
        nextZ,
        viewportSizeRef.current,
        nextR,
      )

      currentZoomRef.current = nextZ
      currentPanRef.current = nextP
      currentRotationRef.current = nextR

      // Zero-re-render direct DOM update
      applyCameraTransform(nextP, nextZ, nextR)
      const stageNow = getStageStep(nextZ)

      // Commit React state only when crossing a stage threshold. Room labels are refreshed once
      // the zoom settles, so the map isn't re-rendered (and re-rasterized) mid-animation.
      if (stageNow !== currentStageRef.current) {
        currentStageRef.current = stageNow
        updateDataAttributes(nextZ, stageNow)
        setZoom(nextZ)
        setPan(nextP)
        setRotation(nextR)
      }

      rafIdRef.current = requestAnimationFrame(step)
    }

    rafIdRef.current = requestAnimationFrame(step)
  }, [clampPan, applyCameraTransform, applyMotionBlur, updateDataAttributes, getStageStep, setMoving])

  useEffect(() => {
    return () => stopCameraAnimation()
  }, [stopCameraAnimation])

  // Compute cover scale so the SVG fills the entire screen
  const computeCoverView = useCallback((el) => {
    if (!el) return null
    const rect = el.getBoundingClientRect()
    const w = rect.width || window.innerWidth
    const h = rect.height || window.innerHeight

    const coverScale = Math.max(w / MAP_WIDTH, h / MAP_HEIGHT)
    const computedMinZoom = parseFloat(coverScale.toFixed(5))

    const mapScreenW = MAP_WIDTH * computedMinZoom
    const mapScreenH = MAP_HEIGHT * computedMinZoom
    const centerX = (w - mapScreenW) / 2
    const centerY = (h - mapScreenH) / 2

    return {
      minZoom: computedMinZoom,
      pan: { x: centerX, y: centerY },
      viewport: { width: w, height: h },
    }
  }, [])

  // Initialize to most unzoomed cover view on mount & update on resize
  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    const applyCover = (resetPosition = false) => {
      const fit = computeCoverView(el)
      if (!fit) return
      setViewportSize(fit.viewport)
      viewportSizeRef.current = fit.viewport
      setMinZoom(fit.minZoom)
      minZoomRef.current = fit.minZoom

      if (!hasInitializedRef.current || resetPosition) {
        hasInitializedRef.current = true
        stopCameraAnimation()
        currentZoomRef.current = fit.minZoom
        targetZoomRef.current = fit.minZoom
        currentPanRef.current = fit.pan
        targetPanRef.current = fit.pan
        currentRotationRef.current = 0
        targetRotationRef.current = 0
        applyCameraTransform(fit.pan, fit.minZoom, 0)
        const stage = getStageStep(fit.minZoom, fit.viewport)
        currentStageRef.current = stage
        updateDataAttributes(fit.minZoom, stage)
        setZoom(fit.minZoom)
        setPan(fit.pan)
        setRotation(0)
      } else {
        const nextZoom = Math.max(targetZoomRef.current, fit.minZoom)
        const nextRot = targetRotationRef.current
        const nextPan = clampPan(targetPanRef.current, nextZoom, fit.viewport, nextRot)
        currentZoomRef.current = nextZoom
        targetZoomRef.current = nextZoom
        currentPanRef.current = nextPan
        targetPanRef.current = nextPan
        currentRotationRef.current = nextRot
        applyCameraTransform(nextPan, nextZoom, nextRot)
        const stage = getStageStep(nextZoom, fit.viewport)
        currentStageRef.current = stage
        updateDataAttributes(nextZoom, stage)
        setZoom(nextZoom)
        setPan(nextPan)
        setRotation(nextRot)
      }
    }

    applyCover(true)

    const handleResize = () => applyCover(false)
    window.addEventListener('resize', handleResize)
    return () => window.removeEventListener('resize', handleResize)
  }, [computeCoverView, clampPan, stopCameraAnimation, applyCameraTransform, updateDataAttributes, getStageStep])

  // Relative zoom ratio (1.0 = most unzoomed starting state)
  const relativeZoom = useMemo(() => {
    return minZoom > 0 ? zoom / minZoom : 1
  }, [zoom, minZoom])

  // Exact zoom level where Layer 2 (SAFE_INSET: 3178x2330) fills 100% of the viewport
  // so 0 pixels of Layer 1 can be seen around it.
  const insetCoverZoom = useMemo(() => {
    return Math.max(
      viewportSize.width / SAFE_INSET.width,
      viewportSize.height / SAFE_INSET.height
    )
  }, [viewportSize])

  const insetCoverRelZoom = useMemo(() => {
    return minZoom > 0 ? insetCoverZoom / minZoom : 1.73
  }, [insetCoverZoom, minZoom])

  const roomsVisibleThreshold = useMemo(() => {
    return Math.max(insetCoverRelZoom * 1.35, 2.4)
  }, [insetCoverRelZoom])

  const roomNamesThreshold = useMemo(() => {
    return Math.max(insetCoverRelZoom * 2.05, 3.6)
  }, [insetCoverRelZoom])

  // Russian-doll stage states:
  const isZoomedMapVisible = zoom >= insetCoverZoom * 0.998
  const isRoomsVisible = relativeZoom >= roomsVisibleThreshold
  const isRoomNamesGlobalZoom = relativeZoom >= roomNamesThreshold

  // Keep refs in sync with render state
  useEffect(() => {
    isRoomsVisibleRef.current = isRoomsVisible
  }, [isRoomsVisible])

  // Calculate current viewport center and visible bounds in SVG world coordinates (supports rotation)
  const visibleWorldBounds = useMemo(() => {
    const c1 = screenToWorld(0, 0, pan, zoom, rotation)
    const c2 = screenToWorld(viewportSize.width, 0, pan, zoom, rotation)
    const c3 = screenToWorld(viewportSize.width, viewportSize.height, pan, zoom, rotation)
    const c4 = screenToWorld(0, viewportSize.height, pan, zoom, rotation)
    const minX = Math.min(c1.x, c2.x, c3.x, c4.x)
    const maxX = Math.max(c1.x, c2.x, c3.x, c4.x)
    const minY = Math.min(c1.y, c2.y, c3.y, c4.y)
    const maxY = Math.max(c1.y, c2.y, c3.y, c4.y)
    const center = screenToWorld(viewportSize.width / 2, viewportSize.height / 2, pan, zoom, rotation)
    return { minX, minY, maxX, maxY, centerX: center.x, centerY: center.y }
  }, [pan, zoom, rotation, viewportSize])

  // Filter rooms that should display their vector name based on zoom level, screen size, hover, or focus
  const visibleRoomLabels = useMemo(() => {
    if (!isRoomsVisible || !showRoomNames || roomNumberMode === 'never') return []

    const pad = 120
    const { minX, minY, maxX, maxY, centerX, centerY } = visibleWorldBounds
    const showAllRoomNumbers = roomNumberMode === 'always'

    return momoRoomsData.rooms.filter((room) => {
      if (room.type === 'wall' || !room.id) return false
      if (roomOverrides?.[room.id]?.visible === false) return false

      const activeId = selectedRoomId || focusedRoomId
      if (room.id === hoveredRoomId || room.id === activeId) {
        return true
      }

      // Must be within current viewport bounds
      if (
        room.maxX < minX - pad ||
        room.minX > maxX + pad ||
        room.maxY < minY - pad ||
        room.minY > maxY + pad
      ) {
        return false
      }

      // Calculate how large this room is on screen (in pixels)
      const screenWidthPx = room.width * zoom
      const screenHeightPx = room.height * zoom

      // Réglage « Toujours visibles » : dès que les locaux sont affichés, on montre
      // les numéros de tous les locaux visibles (avec un minimum lisible à l'écran).
      if (showAllRoomNumbers) {
        const k = isLowPower ? 1.2 : 1
        return screenWidthPx >= 12 * k && screenHeightPx >= 7 * k
      }

      // Distance from viewport center in screen pixels
      const distFromCenterPx = Math.hypot(
        (room.cx - centerX) * zoom,
        (room.cy - centerY) * zoom
      )
      const isNearViewportCenter =
        distFromCenterPx < Math.min(viewportSize.width, viewportSize.height) * 0.38

      // En mode économie, on n'affiche que les étiquettes des locaux un peu plus grands à l'écran
      const k = isLowPower ? 1.35 : 1

      // When zoomed in enough on a specific room (or past ROOM_NAMES_THRESHOLD):
      if (isRoomNamesGlobalZoom) {
        if (relativeZoom >= 5.5) {
          return screenWidthPx >= 22 * k && screenHeightPx >= 12 * k
        }
        if (isNearViewportCenter && screenWidthPx >= 28 * k && screenHeightPx >= 15 * k) {
          return true
        }
        return screenWidthPx >= 42 * k && screenHeightPx >= 22 * k
      }

      // Between ROOMS_VISIBLE_THRESHOLD and ROOM_NAMES_THRESHOLD:
      // Show label for large rooms near the center of the user's zoom
      if (relativeZoom >= 2.7 && isNearViewportCenter && screenWidthPx >= 64 && screenHeightPx >= 34) {
        return true
      }

      return false
    })
  }, [
    isRoomsVisible,
    showRoomNames,
    roomOverrides,
    roomNumberMode,
    isRoomNamesGlobalZoom,
    relativeZoom,
    visibleWorldBounds,
    zoom,
    viewportSize,
    hoveredRoomId,
    focusedRoomId,
    selectedRoomId,
    isLowPower,
  ])

  // Active rooms for highlight polygon overlay
  const activeRooms = useMemo(() => {
    const ids = [
      hoveredRoomId,
      focusedRoomId,
      selectedRoomId,
      ...(Array.isArray(selectedRoomIds) ? selectedRoomIds : []),
    ].filter(Boolean)
    if (ids.length === 0) return []
    const seen = new Set()
    const result = []
    for (const id of ids) {
      const room = getRoomById(id)
      if (room && !seen.has(room.id)) {
        seen.add(room.id)
        result.push(room)
      }
    }
    return result
  }, [hoveredRoomId, focusedRoomId, selectedRoomId, selectedRoomIds])

  // Zoom to a specific SVG world coordinate (x, y) with optional target rotation and screen anchor ratio
  const zoomToWorldPoint = useCallback(
    (worldX, worldY, targetRelZoom, options = {}) => {
      const avoidSidebar = Boolean(options.avoidSidebar)
      // Aller voir un local ou un trajet arrête de suivre l'utilisateur (sauf « Ma position »)
      if (!options.keepFollow) exitFollowModeRef.current()
      const el = containerRef.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      // Par défaut, le point visé est centré au milieu de l'écran. Le cadrage d'un itinéraire
      // peut demander d'éviter la barre latérale (avoidSidebar) pour voir tout le trajet.
      const sidebarOffset = avoidSidebar && rect.width > 768 ? 260 : 0
      const { top, bottom } = insetsRef.current
      const freeW = Math.max(rect.width - sidebarOffset, 0)
      const freeH = Math.max(rect.height - top - bottom, 0)
      const anchorXRatio = typeof options.anchorXRatio === 'number' ? options.anchorXRatio : 0.5
      const anchorYRatio = typeof options.anchorYRatio === 'number' ? options.anchorYRatio : 0.5
      const targetScreenX = sidebarOffset + freeW * anchorXRatio
      const targetScreenY = top + freeH * anchorYRatio

      const nextRot =
        typeof options.rotationDeg === 'number'
          ? normalizeAngleSigned(options.rotationDeg)
          : targetRotationRef.current

      const clampedZoom = Math.min(
        Math.max(minZoomRef.current * targetRelZoom, minZoomRef.current),
        minZoomRef.current * MAX_RELATIVE_ZOOM,
      )

      const nextZoom = parseFloat(clampedZoom.toFixed(5))
      const rawPan = panForWorldAtScreen(
        worldX,
        worldY,
        targetScreenX,
        targetScreenY,
        nextZoom,
        nextRot,
      )
      const nextPan = clampPan(rawPan, nextZoom, { width: rect.width, height: rect.height }, nextRot)

      // Point du monde actuellement au point visé de l'écran, et celui qui y sera à l'arrivée
      const z0 = currentZoomRef.current
      const p0 = currentPanRef.current
      const screen = { x: targetScreenX, y: targetScreenY }
      const r0 = currentRotationRef.current
      const w0 = screenToWorld(screen.x, screen.y, p0, z0, r0)
      const w1 = screenToWorld(screen.x, screen.y, nextPan, nextZoom, nextRot)

      // Durée selon la distance à parcourir (à l'écran) et l'ampleur du zoom
      const distPx = Math.hypot(w1.x - w0.x, w1.y - w0.y) * Math.min(z0, nextZoom)
      const zoomSpan = Math.abs(Math.log(nextZoom / z0))
      const duration = Math.min(Math.max(520 + distPx * 0.3 + zoomSpan * 220, 700), 1300)

      targetZoomRef.current = nextZoom
      targetPanRef.current = nextPan
      targetRotationRef.current = nextRot
      startCameraAnimation(
        z0 > 0
          ? {
              flight: {
                z0,
                z1: nextZoom,
                r0,
                r1: nextRot,
                w0,
                w1,
                screen,
                duration,
                startTime: 0,
                // 0 à 1 selon le réglage « Flou de mouvement » ; 0 = pas de flou
                blur:
                  !isLowPowerRef.current && !prefersReducedMotion()
                    ? getMotionBlurSetting() / 100
                    : 0,
                blurPx: 0,
                prevZ: 0,
                prevW: null,
              },
            }
          : {}
      )
    },
    [clampPan, startCameraAnimation],
  )

  // If parent selects a room (e.g., via search or dev panel), smoothly zoom to that room
  const prevSelectedRoomRef = useRef(null)
  useEffect(() => {
    // Désélection par le parent (ex. bouton « × » sur mobile) : on retire aussi la surbrillance
    if (!selectedRoomId) {
      if (prevSelectedRoomRef.current) setFocusedRoomId(null)
      prevSelectedRoomRef.current = null
      return
    }
    if (selectedRoomId === prevSelectedRoomRef.current) return
    prevSelectedRoomRef.current = selectedRoomId
    const room = getRoomById(selectedRoomId)
    if (room) {
      const curRelZoom = minZoomRef.current > 0 ? currentZoomRef.current / minZoomRef.current : 1
      zoomToWorldPoint(room.cx, room.cy, Math.max(curRelZoom, 5.2))
    }
  }, [selectedRoomId, zoomToWorldPoint])

  // If parent selects a specific pin (e.g., via dev panel), smoothly zoom to that pin
  const prevSelectedPinRef = useRef(null)
  useEffect(() => {
    if (!selectedPinId || selectedPinId === prevSelectedPinRef.current) return
    prevSelectedPinRef.current = selectedPinId
    const pin = PINS_BY_ID.get(selectedPinId)
    if (pin) {
      const curRelZoom = minZoomRef.current > 0 ? currentZoomRef.current / minZoomRef.current : 1
      zoomToWorldPoint(pin.cx, pin.cy, Math.max(curRelZoom, 5.6))
    }
  }, [selectedPinId, zoomToWorldPoint])

  // Quand un itinéraire est calculé, centre la caméra sur le point de départ orientée dans la direction
  // initiale du trajet (vers le haut de l'écran, façon navigation Google Maps).
  // Quand l'itinéraire est effacé, réoriente la carte à 0° sans dézoomer pour éviter tout changement de calque.
  const hadRouteRef = useRef(false)
  useEffect(() => {
    if (!route?.points?.length || !route?.bounds) {
      if (hadRouteRef.current && !route) {
        hadRouteRef.current = false
        const el = containerRef.current
        const minZ = minZoomRef.current
        if (el && minZ) {
          const rect = el.getBoundingClientRect()
          const curRelZoom = currentZoomRef.current / minZ
          const floorRel = curRelZoom >= roomsVisibleThreshold ? roomsVisibleThreshold * 1.08 : curRelZoom
          const nextRelZoom = Math.max(floorRel, curRelZoom * 0.75)
          const needsZoom = Math.abs(nextRelZoom - curRelZoom) > 0.05
          const needsRot = Math.abs(currentRotationRef.current) > 0.5
          if (needsZoom || needsRot) {
            const worldCenter = screenToWorld(
              rect.width / 2,
              rect.height / 2,
              currentPanRef.current,
              currentZoomRef.current,
              currentRotationRef.current,
            )
            zoomToWorldPoint(worldCenter.x, worldCenter.y, nextRelZoom, {
              rotationDeg: 0,
            })
          }
        }
      }
      return
    }
    hadRouteRef.current = true
    const el = containerRef.current
    const minZ = minZoomRef.current
    if (!el || !minZ) return
    const rect = el.getBoundingClientRect()
    const sidebarOffset = rect.width > 768 ? 260 : 0
    const { top, bottom } = insetsRef.current
    const pad = rect.width > 640 ? 72 : 28
    const availW = Math.max(rect.width - sidebarOffset - pad * 2, 120)
    const reservedBottom = hideOverlayControls ? 0 : 60
    const availH = Math.max(rect.height - top - bottom - pad * 2 - reservedBottom, 120)

    const start = route.points[0]
    const dir = getRouteInitialDirection(route.points, 42)
    const targetRot = dir
      ? svgDirectionToCameraRotationDeg(dir.dx, dir.dy)
      : targetRotationRef.current

    // Calcule un zoom suffisant pour voir les locaux/couloirs dès le départ et le chemin devant soi
    const { minX, minY, maxX, maxY } = route.bounds
    const routeSpan = Math.hypot(maxX - minX, maxY - minY)
    const fitZoom = Math.min(availW / Math.max(routeSpan * 0.55, 110), availH / Math.max(routeSpan * 0.68, 130))
    const minNavZoom = minZ * Math.max(roomsVisibleThreshold * 1.2, 3.2)
    const maxNavZoom = minZ * 6.5
    const desiredZoom = Math.min(Math.max(fitZoom, minNavZoom), maxNavZoom)
    const relZoom = desiredZoom / minZ

    // Place le marqueur de départ légèrement sous le centre vertical (62%) pour voir le trajet devant soi
    zoomToWorldPoint(start.x, start.y, relZoom, {
      rotationDeg: targetRot,
      anchorXRatio: 0.5,
      anchorYRatio: 0.62,
      avoidSidebar: true,
    })
  }, [route, zoomToWorldPoint, hideOverlayControls, roomsVisibleThreshold])

  // Pendant un glissement, les étiquettes sont recalculées à intervalle régulier. Chaque mise à jour
  // force le navigateur à redessiner la carte : on espace ces mises à jour en mode économie.
  const dragSyncIntervalMs = useCallback(() => (isLowPowerRef.current ? 450 : 120), [])

  // Mouse Drag Handlers with direct DOM transform updates
  const handleMouseDown = (e) => {
    if (e.button !== 0) return // Only primary click
    stopCameraAnimation()
    isPointerDownRef.current = true
    dragMovedRef.current = false
    pointerDownPosRef.current = { x: e.clientX, y: e.clientY }
    dragStartRef.current = {
      x: e.clientX - currentPanRef.current.x,
      y: e.clientY - currentPanRef.current.y,
    }
  }

  const dragRafRef = useRef(0)
  const pendingDragPanRef = useRef(null)
  const hoverRafRef = useRef(0)

  const handleMouseMove = useCallback(
    (e) => {
      if (!isPointerDownRef.current) return
      if (!isDraggingRef.current) {
        const dx = e.clientX - pointerDownPosRef.current.x
        const dy = e.clientY - pointerDownPosRef.current.y
        if (dx * dx + dy * dy <= 16) return
        dragMovedRef.current = true
        isDraggingRef.current = true
        setIsDragging(true)
        setMoving(true)
        onExploreStartRef.current?.()
        exitFollowModeRef.current()
      }
      const candidatePan = {
        x: e.clientX - dragStartRef.current.x,
        y: e.clientY - dragStartRef.current.y,
      }
      const clamped = clampPan(
        candidatePan,
        currentZoomRef.current,
        viewportSizeRef.current,
        currentRotationRef.current,
      )
      currentPanRef.current = clamped
      targetPanRef.current = clamped
      pendingDragPanRef.current = clamped

      // Coalesce DOM transform writes to one requestAnimationFrame per display refresh
      // and avoid mid-drag React setPan() re-renders
      if (!dragRafRef.current) {
        dragRafRef.current = requestAnimationFrame(() => {
          dragRafRef.current = 0
          const panToApply = pendingDragPanRef.current
          if (panToApply) {
            applyCameraTransform(panToApply, currentZoomRef.current, currentRotationRef.current)
          }
        })
      }
    },
    [clampPan, applyCameraTransform, setMoving]
  )

  const handleMouseUp = useCallback(() => {
    isPointerDownRef.current = false
    if (dragRafRef.current) {
      cancelAnimationFrame(dragRafRef.current)
      dragRafRef.current = 0
    }
    if (isDraggingRef.current) {
      isDraggingRef.current = false
      setIsDragging(false)
      setMoving(false)
      applyCameraTransform(currentPanRef.current, currentZoomRef.current, currentRotationRef.current)
      setPan(currentPanRef.current)
      setZoom(currentZoomRef.current)
    }
  }, [setMoving, applyCameraTransform])

  // Hover & click detection on room vectors and door pins inside #momo-rooms-layer (rAF-throttled)
  const handleSvgMouseMove = useCallback((e) => {
    if (isDraggingRef.current) return
    if (!isRoomsVisibleRef.current) {
      if (hoveredRoomIdRef.current) setHoveredRoomId(null)
      if (hoveredPinIdRef.current) setHoveredPinId(null)
      return
    }
    const targetEl = e.target
    if (hoverRafRef.current) return
    hoverRafRef.current = requestAnimationFrame(() => {
      hoverRafRef.current = 0
      if (isDraggingRef.current || !targetEl?.closest) return

      const pinTarget = targetEl.closest('[data-pin-id]')
      if (pinTarget) {
        const pid = pinTarget.getAttribute('data-pin-id')
        const pcat = pinTarget.getAttribute('data-pin-category')
        const rid = pinTarget.getAttribute('data-room-id')
        const pinHidden =
          pinOverridesRef.current?.[pid]?.visible === false ||
          pinOverridesRef.current?.[pcat]?.visible === false
        if (pid && !pinHidden) {
          if (hoveredPinIdRef.current !== pid) setHoveredPinId(pid)
          if (rid && roomOverridesRef.current?.[rid]?.visible !== false) {
            if (hoveredRoomIdRef.current !== rid) setHoveredRoomId(rid)
          }
          return
        }
      }
      if (hoveredPinIdRef.current) setHoveredPinId(null)

      const target = targetEl.closest('[data-name]')
      if (target) {
        const rid = target.getAttribute('data-name')
        const rtype = target.getAttribute('data-type')
        if (rid && rtype !== 'wall' && roomOverridesRef.current?.[rid]?.visible !== false) {
          if (hoveredRoomIdRef.current !== rid) setHoveredRoomId(rid)
          return
        }
      }
      if (hoveredRoomIdRef.current) setHoveredRoomId(null)
    })
  }, [])

  const handleSvgClick = useCallback(
    (e) => {
      if (dragMovedRef.current) {
        dragMovedRef.current = false
        return
      }
      if (!isRoomsVisibleRef.current && !isPickingRoomRef.current) return

      const pinTarget = e.target.closest('[data-pin-id]')
      if (pinTarget) {
        const pid = pinTarget.getAttribute('data-pin-id')
        const rid = pinTarget.getAttribute('data-room-id')
        if (rid) {
          setFocusedRoomId(rid)
          onSelectRoom?.(rid)
          const room = getRoomById(rid)
          const pin = PINS_BY_ID.get(pid)
          const curRelZoom = minZoomRef.current > 0 ? currentZoomRef.current / minZoomRef.current : 1
          const targetX = room?.cx ?? pin?.cx
          const targetY = room?.cy ?? pin?.cy
          if (targetX != null && targetY != null && curRelZoom < roomNamesThreshold * 1.3) {
            zoomToWorldPoint(targetX, targetY, Math.max(roomNamesThreshold * 1.4, 4.8))
          }
          return
        }
      }

      const target = e.target.closest('[data-name]')
      if (target) {
        const rid = target.getAttribute('data-name')
        const rtype = target.getAttribute('data-type')
        if (rid && rtype !== 'wall') {
          setFocusedRoomId(rid)
          onSelectRoom?.(rid)
          const room = getRoomById(rid)
          const curRelZoom = minZoomRef.current > 0 ? currentZoomRef.current / minZoomRef.current : 1
          if (room && curRelZoom < roomNamesThreshold * 1.3) {
            zoomToWorldPoint(room.cx, room.cy, Math.max(roomNamesThreshold * 1.4, 4.8))
          }
          return
        }
      }

      // Fallback: hit-test room polygons directly in world coordinates
      const rect = containerRef.current?.getBoundingClientRect()
      if (rect && currentZoomRef.current > 0) {
        const worldPt = screenToWorld(
          e.clientX - rect.left,
          e.clientY - rect.top,
          currentPanRef.current,
          currentZoomRef.current,
          currentRotationRef.current,
        )
        const hitRoom = findRoomAtWorldPoint(worldPt.x, worldPt.y)
        if (hitRoom) {
          setFocusedRoomId(hitRoom.id)
          onSelectRoom?.(hitRoom.id)
          const curRelZoom = minZoomRef.current > 0 ? currentZoomRef.current / minZoomRef.current : 1
          if (curRelZoom < roomNamesThreshold * 1.3) {
            zoomToWorldPoint(hitRoom.cx, hitRoom.cy, Math.max(roomNamesThreshold * 1.4, 4.8))
          }
        }
      }
    },
    [roomNamesThreshold, onSelectRoom, zoomToWorldPoint]
  )

  // Touch Handlers (1 doigt : déplacement, 2 doigts : zoom + rotation libre autour du point médian)
  const handleTouchStart = (e) => {
    stopCameraAnimation()
    if (e.touches.length === 1) {
      isPointerDownRef.current = true
      dragMovedRef.current = false
      const touch = e.touches[0]
      pointerDownPosRef.current = { x: touch.clientX, y: touch.clientY }
      dragStartRef.current = {
        x: touch.clientX - currentPanRef.current.x,
        y: touch.clientY - currentPanRef.current.y,
      }
    } else if (e.touches.length === 2) {
      isPointerDownRef.current = false
      dragMovedRef.current = true
      isDraggingRef.current = false
      setIsDragging(false)
      onExploreStartRef.current?.()
      exitFollowModeRef.current()
      const rect = containerRef.current?.getBoundingClientRect()
      const offsetX = rect ? rect.left : 0
      const offsetY = rect ? rect.top : 0
      const t0 = e.touches[0]
      const t1 = e.touches[1]
      const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY)
      const angleDeg = Math.atan2(t1.clientY - t0.clientY, t1.clientX - t0.clientX) * RAD_TO_DEG
      const centerX = (t0.clientX + t1.clientX) / 2 - offsetX
      const centerY = (t0.clientY + t1.clientY) / 2 - offsetY

      initialTouchDistanceRef.current = Math.max(dist, 1)
      initialTouchZoomRef.current = currentZoomRef.current
      initialTouchAngleRef.current = angleDeg
      initialTouchRotationRef.current = currentRotationRef.current
      touchRotationUnlockedRef.current = false
      initialTouchAnchorWorldRef.current = screenToWorld(
        centerX,
        centerY,
        currentPanRef.current,
        currentZoomRef.current,
        currentRotationRef.current,
      )
    }
  }

  const handleTouchMove = (e) => {
    if (e.touches.length === 1 && isPointerDownRef.current) {
      const touch = e.touches[0]
      if (!isDraggingRef.current) {
        const dist = Math.hypot(
          touch.clientX - pointerDownPosRef.current.x,
          touch.clientY - pointerDownPosRef.current.y,
        )
        if (dist <= 6) return
        dragMovedRef.current = true
        isDraggingRef.current = true
        setIsDragging(true)
        onExploreStartRef.current?.()
        exitFollowModeRef.current()
      }
      const candidatePan = {
        x: touch.clientX - dragStartRef.current.x,
        y: touch.clientY - dragStartRef.current.y,
      }
      const clamped = clampPan(
        candidatePan,
        currentZoomRef.current,
        viewportSizeRef.current,
        currentRotationRef.current,
      )
      currentPanRef.current = clamped
      targetPanRef.current = clamped
      setMoving(true)

      applyCameraTransform(clamped, currentZoomRef.current, currentRotationRef.current)

      if (isRoomsVisibleRef.current) {
        const now = performance.now()
        if (now - lastThrottledSyncRef.current > dragSyncIntervalMs()) {
          lastThrottledSyncRef.current = now
          setPan(clamped)
        }
      }
    } else if (e.touches.length === 2 && initialTouchDistanceRef.current) {
      const rect = containerRef.current?.getBoundingClientRect()
      const offsetX = rect ? rect.left : 0
      const offsetY = rect ? rect.top : 0
      const t0 = e.touches[0]
      const t1 = e.touches[1]

      const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY)
      const rawFactor = dist / initialTouchDistanceRef.current
      const factor = Math.pow(Math.max(rawFactor, 0.01), 0.78)
      const maxZoom = minZoomRef.current * MAX_RELATIVE_ZOOM
      const nextZoom = Math.min(
        Math.max(initialTouchZoomRef.current * factor, minZoomRef.current),
        maxZoom,
      )
      const roundedZoom = parseFloat(nextZoom.toFixed(5))

      // Rotation à deux doigts avec petite zone morte (4°) pour ne pas faire pivoter lors d'un pincement pur
      const currentAngleDeg = Math.atan2(t1.clientY - t0.clientY, t1.clientX - t0.clientX) * RAD_TO_DEG
      const rawDeltaDeg = shortestAngleDelta(initialTouchAngleRef.current, currentAngleDeg)
      if (!touchRotationUnlockedRef.current && Math.abs(rawDeltaDeg) >= TWO_FINGER_ROTATE_DEADZONE_DEG) {
        touchRotationUnlockedRef.current = true
      }

      let nextRotation = initialTouchRotationRef.current
      if (touchRotationUnlockedRef.current) {
        const adjustedDelta =
          Math.abs(rawDeltaDeg) > TWO_FINGER_ROTATE_DEADZONE_DEG
            ? rawDeltaDeg - Math.sign(rawDeltaDeg) * TWO_FINGER_ROTATE_DEADZONE_DEG
            : 0
        nextRotation = normalizeAngleSigned(initialTouchRotationRef.current + adjustedDelta)
      }

      const liveCenterX = (t0.clientX + t1.clientX) / 2 - offsetX
      const liveCenterY = (t0.clientY + t1.clientY) / 2 - offsetY
      const anchorWorld = initialTouchAnchorWorldRef.current
      const candidatePan = panForWorldAtScreen(
        anchorWorld.x,
        anchorWorld.y,
        liveCenterX,
        liveCenterY,
        roundedZoom,
        nextRotation,
      )
      const clamped = clampPan(candidatePan, roundedZoom, viewportSizeRef.current, nextRotation)

      currentZoomRef.current = roundedZoom
      targetZoomRef.current = roundedZoom
      currentRotationRef.current = nextRotation
      targetRotationRef.current = nextRotation
      currentPanRef.current = clamped
      targetPanRef.current = clamped

      setMoving(true)
      applyCameraTransform(clamped, roundedZoom, nextRotation)
      const stageNow = getStageStep(roundedZoom)

      // Labels refresh when the gesture ends (see handleTouchEnd)
      if (stageNow !== currentStageRef.current) {
        currentStageRef.current = stageNow
        updateDataAttributes(roundedZoom, stageNow)
        setZoom(roundedZoom)
        setPan(clamped)
        setRotation(nextRotation)
      }
    }
  }

  const handleTouchEnd = (e) => {
    const wasPinching = initialTouchDistanceRef.current !== null
    if (e.touches.length < 2) {
      initialTouchDistanceRef.current = null
      touchRotationUnlockedRef.current = false
      if (wasPinching) {
        setPan(currentPanRef.current)
        setZoom(currentZoomRef.current)
        setRotation(currentRotationRef.current)
      }
      if (e.touches.length === 1) {
        // Transition remaining single touch to drag
        isDraggingRef.current = true
        setIsDragging(true)
        const touch = e.touches[0]
        dragStartRef.current = {
          x: touch.clientX - currentPanRef.current.x,
          y: touch.clientY - currentPanRef.current.y,
        }
      }
    }
    if (e.touches.length === 0) {
      isPointerDownRef.current = false
      setMoving(false)
      if (isDraggingRef.current) {
        isDraggingRef.current = false
        setIsDragging(false)
        setPan(currentPanRef.current)
        setZoom(currentZoomRef.current)
        setRotation(currentRotationRef.current)
      }
    }
  }

  // Smooth, slow Laptop Trackpad & Mouse Wheel Zoom anchored stably at the cursor
  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    const handleWheel = (e) => {
      e.preventDefault()
      onExploreStartRef.current?.()
      exitFollowModeRef.current()
      const rect = el.getBoundingClientRect()
      const cursorX = e.clientX - rect.left
      const cursorY = e.clientY - rect.top
      const now = performance.now()

      let rawDelta = e.deltaY
      if (e.deltaMode === 1) rawDelta *= 16
      else if (e.deltaMode === 2) rawDelta *= 100

      const maxDelta = e.ctrlKey ? 18 : 28
      const clampedDelta = Math.max(-maxDelta, Math.min(maxDelta, rawDelta))

      const sensitivity = e.ctrlKey ? 0.0042 : 0.0018
      const zoomFactor = Math.exp(-clampedDelta * sensitivity)

      const minZ = minZoomRef.current
      const maxZ = minZ * MAX_RELATIVE_ZOOM

      const gesture = wheelGestureRef.current
      const cursorMoved = Math.hypot(cursorX - gesture.screenX, cursorY - gesture.screenY) > 6
      const gestureExpired = now - gesture.lastTime > 180

      if (gestureExpired || cursorMoved) {
        gesture.screenX = cursorX
        gesture.screenY = cursorY
        const worldAnchor = screenToWorld(
          cursorX,
          cursorY,
          currentPanRef.current,
          currentZoomRef.current,
          currentRotationRef.current,
        )
        gesture.worldX = worldAnchor.x
        gesture.worldY = worldAnchor.y
      }
      gesture.lastTime = now

      const nextTargetZoom = parseFloat(
        Math.min(Math.max(targetZoomRef.current * zoomFactor, minZ), maxZ).toFixed(5),
      )

      const rotDeg = targetRotationRef.current
      const idealTargetPan = panForWorldAtScreen(
        gesture.worldX,
        gesture.worldY,
        gesture.screenX,
        gesture.screenY,
        nextTargetZoom,
        rotDeg,
      )

      const clampedPan = clampPan(
        idealTargetPan,
        nextTargetZoom,
        {
          width: rect.width,
          height: rect.height,
        },
        rotDeg,
      )

      const clampedWorldAnchor = screenToWorld(
        gesture.screenX,
        gesture.screenY,
        clampedPan,
        nextTargetZoom,
        rotDeg,
      )
      gesture.worldX = clampedWorldAnchor.x
      gesture.worldY = clampedWorldAnchor.y

      targetZoomRef.current = nextTargetZoom
      targetPanRef.current = clampedPan

      startCameraAnimation()
    }

    // Les gestionnaires tactiles de React sont « passifs » et ne peuvent pas annuler le geste du
    // navigateur : sans ceci, glisser ou pincer la carte faisait aussi défiler ou zoomer la page.
    const preventBrowserTouch = (e) => {
      if (e.cancelable) e.preventDefault()
    }

    el.addEventListener('wheel', handleWheel, { passive: false })
    el.addEventListener('touchmove', preventBrowserTouch, { passive: false })
    return () => {
      el.removeEventListener('wheel', handleWheel)
      el.removeEventListener('touchmove', preventBrowserTouch)
    }
  }, [clampPan, startCameraAnimation])

  // Floating Controls Zoom In/Out
  const handleZoomIn = () => {
    if (!containerRef.current) return
    const rect = containerRef.current.getBoundingClientRect()
    const centerX = rect.width / 2
    const centerY = rect.height / 2

    const maxZ = minZoomRef.current * MAX_RELATIVE_ZOOM
    const nextZoom = parseFloat(Math.min(targetZoomRef.current * 1.38, maxZ).toFixed(5))
    const rotDeg = targetRotationRef.current
    const worldCenter = screenToWorld(centerX, centerY, targetPanRef.current, targetZoomRef.current, rotDeg)
    const rawPan = panForWorldAtScreen(worldCenter.x, worldCenter.y, centerX, centerY, nextZoom, rotDeg)

    targetZoomRef.current = nextZoom
    targetPanRef.current = clampPan(rawPan, nextZoom, { width: rect.width, height: rect.height }, rotDeg)
    startCameraAnimation()
  }

  const handleZoomOut = () => {
    if (!containerRef.current) return
    const rect = containerRef.current.getBoundingClientRect()
    const centerX = rect.width / 2
    const centerY = rect.height / 2

    const minZ = minZoomRef.current
    const nextZoom = parseFloat(Math.max(targetZoomRef.current / 1.38, minZ).toFixed(5))
    const rotDeg = targetRotationRef.current
    const worldCenter = screenToWorld(centerX, centerY, targetPanRef.current, targetZoomRef.current, rotDeg)
    const rawPan = panForWorldAtScreen(worldCenter.x, worldCenter.y, centerX, centerY, nextZoom, rotDeg)

    targetZoomRef.current = nextZoom
    targetPanRef.current = clampPan(rawPan, nextZoom, { width: rect.width, height: rect.height }, rotDeg)
    startCameraAnimation()
  }

  const handleResetRotation = useCallback(() => {
    if (followModeRef.current === 'compass') {
      onFollowModeChangeRef.current?.('follow')
      return
    }
    if (!containerRef.current) return
    const rect = containerRef.current.getBoundingClientRect()
    const sidebarOffset = rect.width > 768 ? 260 : 0
    const { top, bottom } = insetsRef.current
    const centerX = sidebarOffset + (rect.width - sidebarOffset) / 2
    const centerY = top + Math.max(rect.height - top - bottom, 0) / 2

    const curZ = targetZoomRef.current
    const worldCenter = screenToWorld(centerX, centerY, targetPanRef.current, curZ, targetRotationRef.current)
    const rawPan = panForWorldAtScreen(worldCenter.x, worldCenter.y, centerX, centerY, curZ, 0)

    targetRotationRef.current = 0
    targetPanRef.current = clampPan(rawPan, curZ, { width: rect.width, height: rect.height }, 0)
    startCameraAnimation()
  }, [clampPan, startCameraAnimation])

  const handleReset = () => {
    if (!containerRef.current) return
    const fit = computeCoverView(containerRef.current)
    if (!fit) return
    setFocusedRoomId(null)
    setHoveredRoomId(null)
    setHoveredPinId(null)
    targetZoomRef.current = fit.minZoom
    targetPanRef.current = fit.pan
    targetRotationRef.current = 0
    startCameraAnimation()
  }

  // Centre la caméra sur la position en direct de l'utilisateur
  const focusLocation = useCallback(
    (point, { minRelZoom = 4.2, rotationDeg } = {}) => {
      if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return
      const curRelZoom = minZoomRef.current > 0 ? currentZoomRef.current / minZoomRef.current : 1
      const targetRel = Math.max(curRelZoom, roomsVisibleThreshold * 1.15, minRelZoom)
      zoomToWorldPoint(point.x, point.y, targetRel, {
        rotationDeg: typeof rotationDeg === 'number' ? rotationDeg : undefined,
        keepFollow: true,
      })
    },
    [roomsVisibleThreshold, zoomToWorldPoint],
  )

  // --- Suivi de la position (comme Google Maps) ------------------------------------------
  // 'follow' : la carte reste centrée sur le point bleu ; 'compass' : en plus, la carte tourne
  // pour que la direction regardée pointe vers le haut. La caméra suit la position animée du
  // store à chaque image, via l'amortissement normal de la caméra (aucun re-rendu React).
  const lastFollowRef = useRef(null)
  const followUser = useCallback(
    (loc, { force = false } = {}) => {
      const mode = followModeRef.current
      if (!loc || mode === 'off') return
      // Pendant un vol (« Ma position », sélection) ou un geste, on ne touche pas à la caméra
      if (flightRef.current || isPointerDownRef.current || initialTouchDistanceRef.current !== null) return

      const wantsCompass = mode === 'compass' && Number.isFinite(loc.heading)
      const rot = wantsCompass
        ? normalizeAngleSigned(-compassHeadingToSvgUpDeg(loc.heading))
        : targetRotationRef.current

      // Petits mouvements ignorés : évite de garder la carte « en mouvement » (floue) à l'arrêt
      const last = lastFollowRef.current
      if (
        !force &&
        last &&
        Math.hypot(loc.x - last.x, loc.y - last.y) < 0.3 &&
        Math.abs(shortestAngleDelta(last.rot, rot)) < 1
      ) {
        return
      }
      lastFollowRef.current = { x: loc.x, y: loc.y, rot }

      const vp = viewportSizeRef.current
      const { top, bottom } = insetsRef.current
      const sx = vp.width / 2
      const sy = top + Math.max(vp.height - top - bottom, 0) / 2
      const z = targetZoomRef.current
      targetRotationRef.current = rot
      targetPanRef.current = clampPan(panForWorldAtScreen(loc.x, loc.y, sx, sy, z, rot), z, vp, rot)
      startCameraAnimation()
    },
    [clampPan, startCameraAnimation],
  )

  useEffect(() => {
    if (!userLocationStore) return undefined
    return userLocationStore.subscribe((loc) => followUser(loc))
  }, [userLocationStore, followUser])

  // Changement de mode : boussole -> suivi remet le Nord en haut ; sinon on recadre tout de suite
  const prevFollowModeRef = useRef(followMode)
  useEffect(() => {
    const prev = prevFollowModeRef.current
    prevFollowModeRef.current = followMode
    if (followMode === 'off' || !userLocationStore) return
    if (prev === 'compass' && followMode === 'follow') targetRotationRef.current = 0
    lastFollowRef.current = null
    followUser(userLocationStore.get(), { force: true })
  }, [followMode, userLocationStore, followUser])

  // Étape réelle du zoom (1 à 4), utilisée par la caméra
  const stageStep = isRoomNamesGlobalZoom ? 4 : isRoomsVisible ? 3 : isZoomedMapVisible ? 2 : 1

  // Étape affichée dans la pastille. Sans les noms des locaux (utilisateur standard),
  // l'étape 4 « Locaux & Noms » n'existe pas : la pastille s'arrête à 3.
  const stageCount = showRoomNames ? 4 : 3
  const currentStageInfo = useMemo(() => {
    if (isRoomNamesGlobalZoom && showRoomNames) {
      return { step: 4, label: 'Locaux & Noms', detail: 'Noms des locaux affichés' }
    }
    if (isRoomsVisible) {
      return {
        step: 3,
        label: 'Intérieur du bâtiment',
        detail: showRoomNames
          ? 'Locaux visibles — zoomez sur un local pour son nom'
          : 'Survolez ou touchez un local pour voir son nom',
      }
    }
    if (isZoomedMapVisible) {
      return { step: 2, label: 'Plan du campus (Zoomé)', detail: 'Zoomez sur le bâtiment pour voir les locaux' }
    }
    return { step: 1, label: 'Vue générale (Dézoomée)', detail: 'Zoomez pour ouvrir le plan détaillé' }
  }, [isZoomedMapVisible, isRoomsVisible, isRoomNamesGlobalZoom, showRoomNames])

  useEffect(() => {
    currentStageRef.current = stageStep
  }, [stageStep])

  // Passe à l'étape suivante (vue générale -> campus -> locaux -> noms), puis revient au début
  const advanceStage = () => {
    if (!isZoomedMapVisible) {
      zoomToWorldPoint(SAFE_INSET.cx, SAFE_INSET.cy, insetCoverRelZoom * 1.05)
    } else if (!isRoomsVisible) {
      zoomToWorldPoint(BUILDING_BOUNDS.cx, BUILDING_BOUNDS.cy, roomsVisibleThreshold * 1.08)
    } else if (showRoomNames && !isRoomNamesGlobalZoom) {
      zoomToWorldPoint(BUILDING_BOUNDS.cx, BUILDING_BOUNDS.cy, roomNamesThreshold * 1.15)
    } else {
      handleReset()
    }
  }

  const latestControlsRef = useRef({})
  latestControlsRef.current = {
    recenter: handleReset,
    advanceStage,
    focusLocation,
    resetRotation: handleResetRotation,
  }
  useImperativeHandle(
    controlRef,
    () => ({
      recenter: () => latestControlsRef.current.recenter(),
      advanceStage: () => latestControlsRef.current.advanceStage(),
      focusLocation: (pt, opts) => latestControlsRef.current.focusLocation(pt, opts),
      resetRotation: () => latestControlsRef.current.resetRotation(),
    }),
    [],
  )

  const amenityFilterClass = activeAmenityId
    ? `amenity-filter-${activeAmenityId}${
        activeAmenityId === 'toilettes' && toiletPreference !== 'any'
          ? ` toilet-filter-${toiletPreference}`
          : ''
      }`
    : ''
  const svgTransform =
    Math.abs(rotation) > 0.001
      ? `translate3d(${pan.x}px, ${pan.y}px, 0) rotate(${rotation}deg) scale(${zoom})`
      : `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`
  const showCompassReset = Math.abs(rotation) > 1.5
  const compassNeedleDeg = rotation + MAP_ROTATION_FROM_NORTH_DEG

  return (
    <div
      ref={containerRef}
      className={`map-canvas-container ${isDragging ? 'is-dragging' : ''} ${animate ? 'is-animated' : ''} ${isLowPower ? 'is-low-power' : ''} ${hasTheme ? 'has-theme' : ''}`}
      style={{ backgroundColor: bgColor, ...themeVars }}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      role="application"
      aria-label="Carte interactive MOMO-MAIN"
      data-zoom-stage={stageStep}
      data-relative-zoom={relativeZoom.toFixed(2)}
    >
      <svg
        ref={cameraSvgRef}
        className="map-canvas-svg"
        width={MAP_WIDTH}
        height={MAP_HEIGHT}
        viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
        fill="none"
        style={{ transform: svgTransform }}
        onMouseMove={handleSvgMouseMove}
        onClick={handleSvgClick}
      >
        {/* World Space group: the camera is a CSS transform on the <svg> (see applyCameraTransform) */}
        <g className="momo-world-camera">
          {/* Shared Defs from MAP-FINAL */}
          <SvgDefs />

          {/* DOLL 1: Unzoomed Outer Map (restyled Layer 1 from MAP-FINAL filling 0..5483 x 0..4446) */}
          <UnzoomedLayer isCovered={isZoomedMapVisible} />

          {/* DOLL 2: Zoomed Campus Inset Map */}
          <ZoomedInsetLayer isOpen={isZoomedMapVisible} />

          {/* DOLL 3: Building Rooms, Corridor Path & Door Pins Layer */}
          <BuildingRoomsLayer
            wrapperRef={buildingRoomsWrapperRef}
            isOpen={isRoomsVisible}
            amenityFilterClass={amenityFilterClass}
            showPins={showPins}
            showCorridorPath={showCorridorPath}
            hasRoute={Boolean(route)}
          />
        </g>
      </svg>

      {/* Itinéraire, surbrillances, position mobile et étiquettes dans leur propre calque GPU par-dessus la carte.
          Les animations et rotations locales ne redessinent ainsi pas les 1500+ formes de la carte. */}
      <svg
        ref={routeSvgRef}
        className={`map-canvas-svg map-canvas-route-svg ${route ? 'has-route' : ''}`}
        width={MAP_WIDTH}
        height={MAP_HEIGHT}
        viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
        fill="none"
        style={{ transform: svgTransform }}
        aria-hidden="true"
      >
        <g className="momo-world-camera">
          {/* Highlight overlay for hovered or focused room & selected/hovered pin */}
          {isRoomsVisible && (
            <>
              <RoomHighlightLayer
                activeRooms={activeRooms}
                focusedRoomId={focusedRoomId}
                selectedRoomId={selectedRoomId}
              />
              {(hoveredPinId || selectedPinId) && (() => {
                const pin = PINS_BY_ID.get(hoveredPinId || selectedPinId)
                if (!pin) return null
                return (
                  <ellipse
                    cx={pin.cx}
                    cy={pin.cy}
                    rx={(pin.rx || 3.66) + 2.4}
                    ry={(pin.ry || 3.59) + 2.4}
                    transform={pin.transform || undefined}
                    className="momo-pin-highlight"
                    pointerEvents="none"
                  />
                )
              })()}
            </>
          )}

          <RouteLayer route={route} pinRef={routePinRef} />

          {/* Position GPS de l'utilisateur connecté et orientation du gyroscope (mobile uniquement) */}
          {showUserLocation && userLocationStore && (
            <UserLocationLayer store={userLocationStore} zoom={zoom} avatarUrl={userAvatarUrl} />
          )}

          {/* DOLL 4: Room Vector Names Layer */}
          {showRoomNames && (
            <RoomLabelsLayer
              isRoomsVisible={isRoomsVisible}
              visibleRoomLabels={visibleRoomLabels}
              hoveredRoomId={hoveredRoomId}
              focusedRoomId={focusedRoomId}
              selectedRoomId={selectedRoomId}
              roomOverrides={roomOverrides}
              rotation={rotation}
            />
          )}
        </g>
      </svg>

      {/* Bouton boussole : affiché dès que la carte est tournée (mobile et ordinateur) */}
      {showCompassReset && (
        <button
          type="button"
          className={`momo-compass-btn ${hideOverlayControls ? 'is-mobile' : ''}`}
          style={hideOverlayControls ? { top: `${(viewportInsets?.top || 16) + 12}px` } : undefined}
          onClick={handleResetRotation}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          title="Réinitialiser l'orientation de la carte"
          aria-label="Réinitialiser l'orientation de la carte"
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            style={{ transform: `rotate(${compassNeedleDeg}deg)` }}
            aria-hidden="true"
          >
            <polygon points="12,2 15.5,12 12,10.2 8.5,12" fill="#dc2626" />
            <polygon points="12,22 15.5,12 12,13.8 8.5,12" fill="#94a3b8" />
            <circle cx="12" cy="12" r="1.6" fill="#0f172a" />
          </svg>
        </button>
      )}

      {/* Russian-Doll Zoom Stage Indicator Pill (Bottom Center) */}
      {!hideOverlayControls && (
      <div className="momo-zoom-stage-bar" aria-live="polite">
        <div className="momo-zoom-stage-pill">
          <div className="momo-zoom-stage-dots" aria-hidden="true">
            {Array.from({ length: stageCount }, (_, i) => i + 1).map((s) => (
              <span
                key={s}
                className={`momo-zoom-stage-dot ${currentStageInfo.step >= s ? 'is-active' : ''}`}
              />
            ))}
          </div>
          <div className="momo-zoom-stage-text">
            <span className="momo-zoom-stage-title">{currentStageInfo.label}</span>
            <span className="momo-zoom-stage-subtitle">
              {hoveredRoomId
                ? `${hoveredPinId ? `${pinOverrides?.[hoveredPinId]?.label ?? hoveredPinId} · ` : ''}Local : ${roomOverrides?.[hoveredRoomId]?.label ?? hoveredRoomId}`
                : focusedRoomId
                  ? `Local sélectionné : ${roomOverrides?.[focusedRoomId]?.label ?? focusedRoomId}`
                  : currentStageInfo.detail}
            </span>
          </div>
          <div className="momo-zoom-quick-actions">
            {!isZoomedMapVisible && (
              <button
                type="button"
                className="momo-stage-jump-btn"
                onClick={() =>
                  zoomToWorldPoint(
                    SAFE_INSET.cx,
                    SAFE_INSET.cy,
                    insetCoverRelZoom * 1.05
                  )
                }
              >
                Ouvrir le campus
              </button>
            )}
            {isZoomedMapVisible && !isRoomsVisible && (
              <button
                type="button"
                className="momo-stage-jump-btn"
                onClick={() =>
                  zoomToWorldPoint(BUILDING_BOUNDS.cx, BUILDING_BOUNDS.cy, roomsVisibleThreshold * 1.08)
                }
              >
                Voir les locaux
              </button>
            )}
            {showRoomNames && isRoomsVisible && !isRoomNamesGlobalZoom && (
              <button
                type="button"
                className="momo-stage-jump-btn"
                onClick={() =>
                  zoomToWorldPoint(BUILDING_BOUNDS.cx, BUILDING_BOUNDS.cy, roomNamesThreshold * 1.15)
                }
              >
                Voir les noms
              </button>
            )}
          </div>
        </div>
      </div>

      )}

      {/* Floating Google Maps Zoom & Reset Controls - Centered Vertically */}
      {!hideOverlayControls && (
      <div className="google-maps-controls-right">
        {/* Locate me button (shown when logged in) */}
        {onLocate && (
          <button
            type="button"
            className="google-maps-ctrl-btn-single google-maps-ctrl-btn-locate"
            onClick={onLocate}
            onMouseDown={(e) => e.stopPropagation()}
            title="Actualiser ma position"
            aria-label="Ma position"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v3" />
              <path d="M12 19v3" />
              <path d="M2 12h3" />
              <path d="M19 12h3" />
            </svg>
          </button>
        )}

        {/* Recenter button */}
        <button
          type="button"
          className="google-maps-ctrl-btn-single"
          onClick={handleReset}
          onMouseDown={(e) => e.stopPropagation()}
          title="Dézoomer au maximum (Vue initiale)"
          aria-label="Recentrer la grille"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="7" />
            <line x1="12" y1="1" x2="12" y2="5" />
            <line x1="12" y1="19" x2="12" y2="23" />
            <line x1="1" y1="12" x2="5" y2="12" />
            <line x1="19" y1="12" x2="23" y2="12" />
          </svg>
        </button>

        {/* Zoom In & Out Buttons */}
        <div className="google-maps-btn-stack">
          <button
            type="button"
            className="google-maps-ctrl-btn"
            onClick={handleZoomIn}
            title="Zoom avant"
            aria-label="Zoom avant"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
          </button>
          <button
            type="button"
            className="google-maps-ctrl-btn"
            onClick={handleZoomOut}
            title="Zoom arrière"
            aria-label="Zoom arrière"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4">
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
          </button>
        </div>
      </div>
      )}
    </div>
  )
}
