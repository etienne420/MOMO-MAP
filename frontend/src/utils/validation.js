/**
 * Fonctions de validation pour l'authentification.
 */

export function isValidEmailFormat(email) {
  if (!email || typeof email !== 'string') return false
  const clean = email.trim().toLowerCase()
  // Longueur maximale d'une adresse courriel (RFC 5321), alignée avec le backend.
  if (clean.length > 254) return false
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  return emailRegex.test(clean)
}

export function isInstitutionalEmail(email, domain = 'cmontmorency.qc.ca') {
  if (!isValidEmailFormat(email)) return false
  const cleanEmail = email.trim().toLowerCase()
  const emailDomain = cleanEmail.slice(cleanEmail.lastIndexOf('@') + 1)
  return emailDomain === domain || emailDomain.endsWith(`.${domain}`)
}

export function validateSignInForm(formData) {
  const errors = {}

  if (!formData.username || !formData.username.trim()) {
    errors.username = "Veuillez saisir votre nom d'utilisateur ou votre courriel."
  }

  if (!formData.password) {
    errors.password = 'Veuillez saisir votre mot de passe.'
  } else if (formData.password.length < 3) {
    errors.password = 'Le mot de passe doit contenir au moins 3 caractères.'
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  }
}

export function validateSignUpForm(formData) {
  const errors = {}

  if (!formData.username || !formData.username.trim()) {
    errors.username = "Veuillez saisir un nom d'utilisateur."
  } else if (formData.username.trim().length < 3) {
    errors.username = "Le nom d'utilisateur doit contenir au moins 3 caractères."
  }

  if (!formData.email || !formData.email.trim()) {
    errors.email = 'Veuillez saisir votre courriel.'
  } else if (!isValidEmailFormat(formData.email)) {
    errors.email = 'Veuillez saisir une adresse courriel valide.'
  } else if (!isInstitutionalEmail(formData.email)) {
    errors.email = 'Veuillez utiliser une adresse courriel du Cégep Montmorency.'
  }

  if (!formData.password) {
    errors.password = 'Veuillez saisir votre mot de passe.'
  } else if (formData.password.length < 3) {
    errors.password = 'Le mot de passe doit contenir au moins 3 caractères.'
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors,
  }
}
