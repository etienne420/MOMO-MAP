// utils/locationFilter.js
// Lissage de la position GPS façon Google Maps :
//  - filtre de Kalman position + vitesse (chaque mesure pèse selon sa précision annoncée),
//  - rejet des mesures aberrantes (sauts impossibles, mesures très imprécises),
//  - la vitesse estimée fait glisser le point entre deux mesures quand on marche,
//  - petit « store » pour diffuser la position animée sans re-rendre React à chaque image.
import { SVG_UNITS_PER_METER } from './geoCalibration'

// Bruit d'accélération du modèle (m/s²) : à quel point la marche peut changer de rythme/direction
const ACCEL_NOISE_MPS2 = 0.5
// Au-delà, un déplacement entre deux mesures est jugé impossible à pied sur le campus
const MAX_PLAUSIBLE_SPEED_MPS = 8
// Après N rejets d'affilée, on accepte quand même (l'utilisateur s'est vraiment déplacé)…
const MAX_CONSECUTIVE_REJECTS = 3
// …mais seulement si la nouvelle mesure est précise : sinon une rafale de mesures grossières
// (fréquent sur iPhone : la précision saute soudain à plusieurs km) remplaçait la bonne position.
const FORCE_ACCEPT_MAX_ACCURACY_M = 40
// Au-delà, la mesure ne sert à rien sur un campus d'environ 1 km : elle est ignorée.
// (Avant, la précision était plafonnée à 500 m, donc une mesure à 10 km d'erreur passait
// pour une mesure « à 500 m » et pouvait finir par déplacer le point.)
export const UNUSABLE_ACCURACY_M = 300
// iOS annonce parfois 5 m à l'intérieur alors que l'erreur réelle est plus grande
const MIN_ACCURACY_M = 5
// Une mesure plus imprécise que ça est ignorée si on a déjà une bonne position récente
const POOR_ACCURACY_M = 65
// Durée maximale pendant laquelle on prolonge le mouvement après la dernière mesure
const MAX_EXTRAPOLATION_SEC = 1.5
// En dessous de cette vitesse, on considère l'utilisateur immobile (pas d'extrapolation)
const MIN_MOVING_SPEED_MPS = 0.45
// Vitesse maximale gardée par le modèle (course)
const MAX_SPEED_MPS = 6

const clamp = (v, min, max) => Math.min(max, Math.max(min, v))

// Filtre de Kalman « position + vitesse » sur un axe (modèle à vitesse constante).
// P = [[pp, pv], [pv, vv]] : incertitudes sur la position, la vitesse et leur corrélation.
function createAxis(p0, varP0) {
  let p = p0
  let v = 0
  let pp = varP0
  let pv = 0
  let vv = 1 // on ne connaît pas la vitesse au départ (≈ 1 m/s d'incertitude)

  return {
    predict(dt) {
      const q = ACCEL_NOISE_MPS2 * ACCEL_NOISE_MPS2
      const dt2 = dt * dt
      p += v * dt
      pp += 2 * dt * pv + dt2 * vv + (q * dt2 * dt2) / 4
      pv += dt * vv + (q * dt2 * dt) / 2
      vv += q * dt2
    },
    update(z, r) {
      const s = pp + r
      const kp = pp / s
      const kv = pv / s
      const y = z - p
      p += kp * y
      v = clamp(v + kv * y, -MAX_SPEED_MPS, MAX_SPEED_MPS)
      const npp = (1 - kp) * pp
      const npv = (1 - kp) * pv
      const nvv = vv - kv * pv
      pp = npp
      pv = npv
      vv = Math.max(nvv, 1e-4)
    },
    dampVelocity(factor) {
      v *= factor
    },
    get p() {
      return p
    },
    get v() {
      return v
    },
    get varP() {
      return pp
    },
  }
}

export function createLocationFilter() {
  let ax = null // axe x (mètres)
  let ay = null // axe y (mètres)
  let lastAt = 0 // horodatage de la dernière mesure acceptée (ms)
  let rejects = 0

  function reset(m, acc, timestamp) {
    ax = createAxis(m.x, acc * acc)
    ay = createAxis(m.y, acc * acc)
    lastAt = timestamp
    rejects = 0
  }

  // Retourne true si la mesure a été prise en compte
  function update(pointSvg, accuracyM, timestamp = Date.now(), speedMps = null) {
    if (!pointSvg || !Number.isFinite(pointSvg.x) || !Number.isFinite(pointSvg.y)) return false
    if (Number.isFinite(accuracyM) && accuracyM > UNUSABLE_ACCURACY_M) return false
    const acc = Math.max(MIN_ACCURACY_M, Number.isFinite(accuracyM) ? accuracyM : 25)
    const m = { x: pointSvg.x / SVG_UNITS_PER_METER, y: pointSvg.y / SVG_UNITS_PER_METER }

    if (!ax) {
      reset(m, acc, timestamp)
      return true
    }

    const dt = clamp((timestamp - lastAt) / 1000, 0.001, 30)
    // Position prédite au moment de la mesure (sans modifier le filtre tant qu'on n'a pas validé)
    const predX = ax.p + ax.v * dt
    const predY = ay.p + ay.v * dt
    const predAcc = Math.sqrt((ax.varP + ay.varP) / 2) + 0.5 * ACCEL_NOISE_MPS2 * dt * dt

    // Mesure très imprécise (wifi, intérieur) alors qu'on a une bonne position récente : ignorée
    if (acc > POOR_ACCURACY_M && predAcc < acc / 2 && dt < 30) return false

    // Saut impossible à pied : probablement une mesure aberrante
    const jump = Math.hypot(m.x - predX, m.y - predY)
    if (jump / dt > MAX_PLAUSIBLE_SPEED_MPS && jump > 2.5 * (acc + predAcc)) {
      rejects += 1
      if (rejects < MAX_CONSECUTIVE_REJECTS || acc > FORCE_ACCEPT_MAX_ACCURACY_M) return false
      reset(m, acc, timestamp)
      return true
    }
    rejects = 0

    const r = acc * acc
    ax.predict(dt)
    ay.predict(dt)
    ax.update(m.x, r)
    ay.update(m.y, r)

    // Le GPS dit que l'on est immobile : on coupe l'élan
    if (Number.isFinite(speedMps) && speedMps >= 0 && speedMps < 0.3) {
      ax.dampVelocity(0.3)
      ay.dampVelocity(0.3)
    } else if (!Number.isFinite(speedMps) && jump < acc) {
      // Safari (iPhone) ne donne souvent pas de vitesse à l'intérieur : si la mesure reste dans
      // la marge d'erreur, on considère que c'est du bruit et on freine l'élan (sinon le point dérive)
      ax.dampVelocity(0.5)
      ay.dampVelocity(0.5)
    }

    lastAt = timestamp
    return true
  }

  function hasFix() {
    return ax !== null
  }

  // Position filtrée au moment de la dernière mesure (unités SVG)
  function estimateSvg() {
    if (!ax) return null
    return { x: ax.p * SVG_UNITS_PER_METER, y: ay.p * SVG_UNITS_PER_METER }
  }

  // Position prédite « maintenant » : prolonge le mouvement en cours pendant au plus 1,5 s
  function predictSvg(now = Date.now()) {
    if (!ax) return null
    if (speedMps() < MIN_MOVING_SPEED_MPS) return estimateSvg()
    const age = clamp((now - lastAt) / 1000, 0, MAX_EXTRAPOLATION_SEC)
    return {
      x: (ax.p + ax.v * age) * SVG_UNITS_PER_METER,
      y: (ay.p + ay.v * age) * SVG_UNITS_PER_METER,
    }
  }

  // Rayon d'incertitude actuel en mètres (ce que montre le halo bleu)
  function accuracyMeters() {
    if (!ax) return 0
    return Math.sqrt((ax.varP + ay.varP) / 2)
  }

  function speedMps() {
    if (!ax) return 0
    return Math.hypot(ax.v, ay.v)
  }

  function lastFixAt() {
    return lastAt
  }

  return { update, hasFix, estimateSvg, predictSvg, accuracyMeters, speedMps, lastFixAt }
}

// Petit « store » : la position animée change à chaque image, on la diffuse aux abonnés
// (point bleu, caméra qui suit) sans passer par l'état React.
export function createLocationStore() {
  let current = null
  const listeners = new Set()

  function changed(prev, next) {
    if (!prev || !next) return prev !== next
    return (
      Math.abs(prev.x - next.x) > 0.01 ||
      Math.abs(prev.y - next.y) > 0.01 ||
      Math.abs(prev.accuracy - next.accuracy) > 0.25 ||
      prev.stale !== next.stale ||
      prev.headingAccuracy !== next.headingAccuracy ||
      (prev.heading == null) !== (next.heading == null) ||
      (next.heading != null && Math.abs(((next.heading - prev.heading + 540) % 360) - 180) > 0.1)
    )
  }

  return {
    get: () => current,
    set(next) {
      if (!changed(current, next)) return
      current = next
      listeners.forEach((fn) => fn(current))
    },
    subscribe(fn) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
  }
}
