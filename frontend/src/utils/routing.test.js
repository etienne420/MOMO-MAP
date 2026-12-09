import { describe, expect, it } from 'vitest'
import { findRoute, findRouteFromPoint, resolveRoom } from './routing'

describe('routing (utils/routing.js)', () => {
  describe('resolveRoom', () => {
    it('résout un identifiant exact et insensible à la casse ou au tiret', () => {
      const exact = resolveRoom('B-3369')
      expect(exact).not.toBeNull()
      expect(exact.id).toBe('B-3369')

      const noDash = resolveRoom('b3369')
      expect(noDash).not.toBeNull()
      expect(noDash.id).toBe('B-3369')
    })

    it('résout un local via son libellé personnalisé dans roomOverrides', () => {
      const overrides = { 'B-3369': { label: 'Cafétéria Nord' } }
      const resolved = resolveRoom('cafétéria nord', overrides)
      expect(resolved).not.toBeNull()
      expect(resolved.id).toBe('B-3369')
    })

    it('retourne null pour une entrée vide ou introuvable', () => {
      expect(resolveRoom('')).toBeNull()
      expect(resolveRoom('LOCAL-INCONNU-9999')).toBeNull()
    })
  })

  describe('findRoute', () => {
    it('calcule un itinéraire valide entre deux locaux', () => {
      const result = findRoute('B-3369', 'A-3941')
      expect(result.error).toBeUndefined()
      expect(result.fromId).toBe('B-3369')
      expect(result.toId).toBe('A-3941')
      expect(Array.isArray(result.points)).toBe(true)
      expect(result.points.length).toBeGreaterThanOrEqual(2)
      expect(result.length).toBeGreaterThan(0)
      expect(result.bounds.minX).toBeLessThanOrEqual(result.bounds.maxX)
      expect(result.bounds.minY).toBeLessThanOrEqual(result.bounds.maxY)
    })

    it('utilise les libellés personnalisés dans le résultat', () => {
      const overrides = {
        'B-3369': { label: 'Départ Perso' },
        'A-3941': { label: 'Arrivée Perso' },
      }
      const result = findRoute('Départ Perso', 'Arrivée Perso', overrides)
      expect(result.error).toBeUndefined()
      expect(result.fromLabel).toBe('Départ Perso')
      expect(result.toLabel).toBe('Arrivée Perso')
    })

    it('retourne une erreur si le départ ou la destination est introuvable ou identique', () => {
      expect(findRoute('INCONNU-1', 'A-3941').error).toMatch(/Local introuvable/i)
      expect(findRoute('B-3369', 'INCONNU-2').error).toMatch(/Local introuvable/i)
      expect(findRoute('B-3369', 'B-3369').error).toMatch(/même local/i)
    })
  })

  describe('findRouteFromPoint', () => {
    it('calcule un itinéraire depuis une position SVG vers un local', () => {
      const result = findRouteFromPoint({ x: 2532.49, y: 2227.86 }, 'A-3941')
      expect(result.error).toBeUndefined()
      expect(result.fromId).toBe('Ma position')
      expect(result.fromLabel).toBe('Ma position')
      expect(result.toId).toBe('A-3941')
      expect(result.points.length).toBeGreaterThanOrEqual(2)
      expect(result.length).toBeGreaterThan(0)
    })

    it('retourne une erreur si la position ou la destination est invalide', () => {
      expect(findRouteFromPoint(null, 'A-3941').error).toMatch(/Position de départ indisponible/i)
      expect(findRouteFromPoint({ x: 2532.49, y: 2227.86 }, 'INCONNU-9').error).toMatch(
        /Local introuvable/i,
      )
    })
  })
})
