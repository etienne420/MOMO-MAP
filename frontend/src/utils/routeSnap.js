// utils/routeSnap.js
// « Accroche » de la position sur l'itinéraire, façon Google Maps en navigation :
// le point est projeté sur le tracé, avance le long de celui-ci (virages compris)
// et ne recule pas à cause du bruit GPS. Toutes les distances sont en unités SVG.

// Géométrie pré-calculée d'un itinéraire : points + distance cumulée depuis le départ
export function buildRouteGeometry(points) {
  if (!Array.isArray(points) || points.length < 2) return null
  const pts = points.filter((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y))
  if (pts.length < 2) return null
  const cum = [0]
  for (let i = 1; i < pts.length; i += 1) {
    cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y))
  }
  return { points: pts, cum, total: cum[cum.length - 1] }
}

// Projette p sur l'itinéraire. `hintProgress` (progression actuelle) sert à départager
// deux portions du tracé proches l'une de l'autre (aller-retour dans un couloir) :
// on préfère celle qui est cohérente avec l'endroit où l'on était.
export function projectOntoRoute(geom, p, hintProgress = null, freeJump = 0) {
  if (!geom || !p) return null
  const { points, cum } = geom
  let best = null
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]
    const b = points[i + 1]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const len2 = dx * dx + dy * dy
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0
    const x = a.x + dx * t
    const y = a.y + dy * t
    const dist = Math.hypot(p.x - x, p.y - y)
    const progress = cum[i] + Math.sqrt(len2) * t
    const penalty =
      hintProgress == null ? 0 : Math.max(0, Math.abs(progress - hintProgress) - freeJump) * 0.5
    const cost = dist + penalty
    if (!best || cost < best.cost) best = { x, y, dist, progress, segment: i, cost }
  }
  return best
}

// Point situé à la distance `s` depuis le départ, le long de l'itinéraire
export function pointAtProgress(geom, s) {
  const { points, cum, total } = geom
  const d = Math.max(0, Math.min(total, s))
  let i = 0
  while (i < cum.length - 2 && cum[i + 1] < d) i += 1
  const segLen = cum[i + 1] - cum[i]
  const t = segLen > 0 ? (d - cum[i]) / segLen : 0
  return {
    x: points[i].x + (points[i + 1].x - points[i].x) * t,
    y: points[i].y + (points[i + 1].y - points[i].y) * t,
  }
}
