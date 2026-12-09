import { describe, expect, it } from 'vitest'
import {
  isInstitutionalEmail,
  isValidEmailFormat,
  validateSignInForm,
  validateSignUpForm,
} from './validation'

describe('validation des formulaires (utils/validation.js)', () => {
  describe('isValidEmailFormat', () => {
    it('accepte les courriels valides et rejette les formats invalides', () => {
      expect(isValidEmailFormat('etudiant@cmontmorency.qc.ca')).toBe(true)
      expect(isValidEmailFormat('  user@example.com  ')).toBe(true)
      expect(isValidEmailFormat('')).toBe(false)
      expect(isValidEmailFormat(null)).toBe(false)
      expect(isValidEmailFormat('invalide-sans-arobase')).toBe(false)
      expect(isValidEmailFormat(`${'a'.repeat(246)}@test.com`)).toBe(false)
    })
  })

  describe('isInstitutionalEmail', () => {
    it('valide uniquement le domaine institutionnel cmontmorency.qc.ca', () => {
      expect(isInstitutionalEmail('Etudiant@Cmontmorency.QC.CA')).toBe(true)
      expect(isInstitutionalEmail('user@etu.cmontmorency.qc.ca')).toBe(true)
      expect(isInstitutionalEmail('etudiant@gmail.com')).toBe(false)
      expect(isInstitutionalEmail('not-an-email')).toBe(false)
    })
  })

  describe('validateSignInForm', () => {
    it('valide un formulaire de connexion complet', () => {
      const res = validateSignInForm({ username: 'etudiant1', password: 'secret' })
      expect(res.isValid).toBe(true)
      expect(res.errors).toEqual({})
    })

    it('signale les champs manquants ou un mot de passe trop court', () => {
      const empty = validateSignInForm({ username: '   ', password: '' })
      expect(empty.isValid).toBe(false)
      expect(empty.errors.username).toBeDefined()
      expect(empty.errors.password).toBeDefined()

      const shortPass = validateSignInForm({ username: 'etudiant1', password: 'ab' })
      expect(shortPass.isValid).toBe(false)
      expect(shortPass.errors.password).toMatch(/au moins 3 caractères/i)
    })
  })

  describe('validateSignUpForm', () => {
    it('valide un formulaire d’inscription conforme', () => {
      const res = validateSignUpForm({
        username: 'etudiant1',
        email: 'etudiant@cmontmorency.qc.ca',
        password: 'password123',
      })
      expect(res.isValid).toBe(true)
      expect(res.errors).toEqual({})
    })

    it('rejette un nom trop court, un courriel non institutionnel ou un mot de passe trop court', () => {
      const res = validateSignUpForm({
        username: 'ab',
        email: 'etudiant@gmail.com',
        password: '12',
      })
      expect(res.isValid).toBe(false)
      expect(res.errors.username).toMatch(/au moins 3 caractères/i)
      expect(res.errors.email).toMatch(/Cégep Montmorency/i)
      expect(res.errors.password).toMatch(/au moins 3 caractères/i)
    })
  })
})
