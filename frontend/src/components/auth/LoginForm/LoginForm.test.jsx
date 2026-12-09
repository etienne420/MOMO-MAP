import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import LoginForm from './LoginForm'
import { signIn, signUp } from '../../../services/auth'

// On remplace les appels au serveur : les tests ne doivent pas dépendre du backend
vi.mock('../../../services/auth', () => ({
  signIn: vi.fn(),
  signUp: vi.fn(),
}))

afterEach(cleanup)

beforeEach(() => {
  signIn.mockReset()
  signUp.mockReset()
})

function renderForm(mode, props = {}) {
  const onModeChange = vi.fn()
  const onSubmitSuccess = vi.fn()
  render(
    <LoginForm
      mode={mode}
      onModeChange={onModeChange}
      onSubmitSuccess={onSubmitSuccess}
      {...props}
    />,
  )
  return { onModeChange, onSubmitSuccess }
}

function fill(label, value) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

describe('LoginForm — connexion', () => {
  it("affiche les erreurs de validation et n'appelle pas le serveur si le formulaire est vide", () => {
    renderForm('signin')
    fireEvent.click(screen.getByRole('button', { name: 'Se connecter' }))

    expect(screen.getByText("Veuillez saisir votre nom d'utilisateur ou votre courriel.")).toBeTruthy()
    expect(screen.getByText('Veuillez saisir votre mot de passe.')).toBeTruthy()
    expect(signIn).not.toHaveBeenCalled()
  })

  it('refuse un mot de passe de moins de 3 caractères', () => {
    renderForm('signin')
    fill(/nom d'utilisateur/i, 'jdoe')
    fill(/^mot de passe/i, 'ab')
    fireEvent.click(screen.getByRole('button', { name: 'Se connecter' }))

    expect(screen.getByText('Le mot de passe doit contenir au moins 3 caractères.')).toBeTruthy()
    expect(signIn).not.toHaveBeenCalled()
  })

  it("efface l'erreur d'un champ dès qu'on le modifie", () => {
    renderForm('signin')
    fireEvent.click(screen.getByRole('button', { name: 'Se connecter' }))
    expect(screen.queryByText("Veuillez saisir votre nom d'utilisateur ou votre courriel.")).not.toBeNull()

    fill(/nom d'utilisateur/i, 'j')
    expect(screen.queryByText("Veuillez saisir votre nom d'utilisateur ou votre courriel.")).toBeNull()
  })

  it("envoie le nom d'utilisateur sans espaces et le mot de passe, puis signale le succès", async () => {
    signIn.mockResolvedValue({ token: 'x' })
    const { onSubmitSuccess } = renderForm('signin')
    fill(/nom d'utilisateur/i, '  jdoe  ')
    fill(/^mot de passe/i, 'secret123')
    fireEvent.click(screen.getByRole('button', { name: 'Se connecter' }))

    expect(await screen.findByText('Connexion réussie ! Bienvenue sur MOMO-MAP.')).toBeTruthy()
    expect(signIn).toHaveBeenCalledWith({ username: 'jdoe', password: 'secret123' })
    expect(onSubmitSuccess).toHaveBeenCalledTimes(1)
  })

  it("affiche le message d'erreur renvoyé par le serveur", async () => {
    signIn.mockRejectedValue(new Error('Identifiants invalides.'))
    const { onSubmitSuccess } = renderForm('signin')
    fill(/nom d'utilisateur/i, 'jdoe')
    fill(/^mot de passe/i, 'mauvais')
    fireEvent.click(screen.getByRole('button', { name: 'Se connecter' }))

    expect(await screen.findByText('Identifiants invalides.')).toBeTruthy()
    expect(onSubmitSuccess).not.toHaveBeenCalled()
  })

  it('affiche ou masque le mot de passe', () => {
    renderForm('signin')
    const password = screen.getByLabelText(/^mot de passe/i)
    expect(password.getAttribute('type')).toBe('password')

    fireEvent.click(screen.getByRole('button', { name: 'Afficher le mot de passe' }))
    expect(password.getAttribute('type')).toBe('text')

    fireEvent.click(screen.getByRole('button', { name: 'Masquer le mot de passe' }))
    expect(password.getAttribute('type')).toBe('password')
  })

  it("passe au mode inscription avec le lien S'inscrire", () => {
    const { onModeChange } = renderForm('signin')
    fireEvent.click(screen.getByRole('button', { name: "S'inscrire" }))
    expect(onModeChange).toHaveBeenCalledWith('signup')
  })
})

describe('LoginForm — inscription', () => {
  it('exige un courriel du domaine cmontmorency.qc.ca', () => {
    renderForm('signup')
    fill(/nom d'utilisateur/i, 'jdoe')
    fill(/courriel/i, 'jdoe@gmail.com')
    fill(/^mot de passe/i, 'motdepasse123')
    fireEvent.click(screen.getByRole('button', { name: "S'inscrire" }))

    expect(screen.getByText('Veuillez utiliser une adresse courriel du Cégep Montmorency.')).toBeTruthy()
    expect(signUp).not.toHaveBeenCalled()
  })

  it("refuse un nom d'utilisateur trop court et un mot de passe de moins de 3 caractères", () => {
    renderForm('signup')
    fill(/nom d'utilisateur/i, 'jd')
    fill(/courriel/i, 'jdoe@cmontmorency.qc.ca')
    fill(/^mot de passe/i, 'ab')
    fireEvent.click(screen.getByRole('button', { name: "S'inscrire" }))

    expect(screen.getByText("Le nom d'utilisateur doit contenir au moins 3 caractères.")).toBeTruthy()
    expect(screen.getByText('Le mot de passe doit contenir au moins 3 caractères.')).toBeTruthy()
    expect(signUp).not.toHaveBeenCalled()
  })

  it('crée le compte avec des données valides', async () => {
    signUp.mockResolvedValue({ token: 'x' })
    const { onSubmitSuccess } = renderForm('signup')
    fill(/nom d'utilisateur/i, ' jdoe ')
    fill(/courriel/i, ' jdoe@cmontmorency.qc.ca ')
    fill(/^mot de passe/i, 'motdepasse123')
    fireEvent.click(screen.getByRole('button', { name: "S'inscrire" }))

    expect(await screen.findByText('Compte créé avec succès ! Bienvenue sur MOMO-MAP.')).toBeTruthy()
    expect(signUp).toHaveBeenCalledWith({
      username: 'jdoe',
      email: 'jdoe@cmontmorency.qc.ca',
      password: 'motdepasse123',
    })
    expect(onSubmitSuccess).toHaveBeenCalledWith({
      username: 'jdoe',
      email: 'jdoe@cmontmorency.qc.ca',
      password: 'motdepasse123',
    })
  })

  it('passe au mode connexion avec le lien Se connecter', () => {
    const { onModeChange } = renderForm('signup')
    fireEvent.click(screen.getByRole('button', { name: 'Se connecter' }))
    expect(onModeChange).toHaveBeenCalledWith('signin')
  })
})

describe('LoginForm — comportements supplémentaires', () => {
  it("désactive le bouton pendant l'envoi pour éviter un double envoi", async () => {
    let resolveRequest
    signIn.mockImplementation(() => new Promise((resolve) => (resolveRequest = resolve)))
    const { container } = render(<LoginForm mode="signin" onModeChange={vi.fn()} />)
    fill(/nom d'utilisateur/i, 'jdoe')
    fill(/^mot de passe/i, 'secret123')
    fireEvent.click(screen.getByRole('button', { name: 'Se connecter' }))

    const submit = container.querySelector('button[type="submit"]')
    expect(submit.disabled).toBe(true)
    fireEvent.click(submit)
    expect(signIn).toHaveBeenCalledTimes(1)

    resolveRequest({ token: 'x' })
    expect(await screen.findByText('Connexion réussie ! Bienvenue sur MOMO-MAP.')).toBeTruthy()
    expect(container.querySelector('button[type="submit"]').disabled).toBe(false)
  })

  it("affiche un message générique si l'erreur du serveur n'a pas de texte", async () => {
    signIn.mockRejectedValue({})
    renderForm('signin')
    fill(/nom d'utilisateur/i, 'jdoe')
    fill(/^mot de passe/i, 'secret123')
    fireEvent.click(screen.getByRole('button', { name: 'Se connecter' }))

    expect(await screen.findByText('Une erreur est survenue. Veuillez réessayer.')).toBeTruthy()
  })

  it("efface le message d'erreur du serveur dès qu'on modifie un champ", async () => {
    signIn.mockRejectedValue(new Error('Identifiants invalides.'))
    renderForm('signin')
    fill(/nom d'utilisateur/i, 'jdoe')
    fill(/^mot de passe/i, 'mauvais')
    fireEvent.click(screen.getByRole('button', { name: 'Se connecter' }))
    await screen.findByText('Identifiants invalides.')

    fill(/^mot de passe/i, 'bon-mot-de-passe')
    expect(screen.queryByText('Identifiants invalides.')).toBeNull()
  })

  it('marque les champs en erreur pour les lecteurs d’écran', () => {
    renderForm('signin')
    fireEvent.click(screen.getByRole('button', { name: 'Se connecter' }))

    const username = screen.getByLabelText(/nom d'utilisateur/i)
    expect(username.getAttribute('aria-invalid')).toBe('true')
    expect(username.getAttribute('aria-describedby')).toBe('signin-username-error')
  })

  it('inscription : affiche toutes les erreurs si le formulaire est vide', () => {
    renderForm('signup')
    fireEvent.click(screen.getByRole('button', { name: "S'inscrire" }))

    expect(screen.getByText("Veuillez saisir un nom d'utilisateur.")).toBeTruthy()
    expect(screen.getByText('Veuillez saisir votre courriel.')).toBeTruthy()
    expect(screen.getByText('Veuillez saisir votre mot de passe.')).toBeTruthy()
    expect(signUp).not.toHaveBeenCalled()
  })

  it('inscription : refuse un courriel mal formé', () => {
    renderForm('signup')
    fill(/nom d'utilisateur/i, 'jdoe')
    fill(/courriel/i, 'pas-un-courriel')
    fill(/^mot de passe/i, 'motdepasse123')
    fireEvent.click(screen.getByRole('button', { name: "S'inscrire" }))

    expect(screen.getByText('Veuillez saisir une adresse courriel valide.')).toBeTruthy()
    expect(signUp).not.toHaveBeenCalled()
  })

  it("inscription : affiche l'erreur du serveur (ex. nom déjà pris) sans signaler de succès", async () => {
    signUp.mockRejectedValue(new Error("Ce nom d'utilisateur est déjà utilisé."))
    const { onSubmitSuccess } = renderForm('signup')
    fill(/nom d'utilisateur/i, 'jdoe')
    fill(/courriel/i, 'jdoe@cmontmorency.qc.ca')
    fill(/^mot de passe/i, 'motdepasse123')
    fireEvent.click(screen.getByRole('button', { name: "S'inscrire" }))

    expect(await screen.findByText("Ce nom d'utilisateur est déjà utilisé.")).toBeTruthy()
    expect(onSubmitSuccess).not.toHaveBeenCalled()
  })
})
