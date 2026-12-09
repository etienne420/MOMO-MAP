import React, { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import LocalSearchBar from './LocalSearchBar'

// Ces tests utilisent la vraie liste des locaux (assets/map/momo-main-rooms.json).

afterEach(cleanup)

// Le champ est contrôlé : ce petit parent garde la valeur, comme RoutePanel
function Harness({ initial = '', ...props }) {
  const [value, setValue] = useState(initial)
  return <LocalSearchBar value={value} onChange={setValue} ariaLabel="Rechercher un local" {...props} />
}

function setup(props = {}) {
  const onSelect = vi.fn()
  const onSubmit = vi.fn()
  render(<Harness onSelect={onSelect} onSubmit={onSubmit} {...props} />)
  const input = screen.getByRole('combobox', { name: 'Rechercher un local' })
  return { input, onSelect, onSubmit }
}

function type(input, value) {
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value } })
}

const optionLabels = () =>
  screen
    .queryAllByRole('option')
    .map((o) => o.querySelector('.local-search__option-label').textContent)

describe('LocalSearchBar — suggestions', () => {
  it("n'affiche aucune suggestion tant que rien n'est tapé", () => {
    const { input } = setup()
    fireEvent.focus(input)
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(input.getAttribute('aria-expanded')).toBe('false')
  })

  it('propose les locaux qui commencent par ce qui est tapé, le plus proche en premier', () => {
    const { input } = setup()
    type(input, 'A-313')

    expect(screen.getByRole('listbox')).toBeTruthy()
    expect(input.getAttribute('aria-expanded')).toBe('true')
    const labels = optionLabels()
    expect(labels[0]).toBe('A-3133')
    expect(labels.every((l) => l.startsWith('A-313'))).toBe(true)
  })

  it('trouve un local écrit sans tiret, en minuscules ou par son numéro seul', () => {
    const { input } = setup()
    type(input, 'a3133')
    expect(optionLabels()[0]).toBe('A-3133')

    fireEvent.change(input, { target: { value: '3133' } })
    expect(optionLabels()).toContain('A-3133')
  })

  it('limite le nombre de suggestions', () => {
    const { input } = setup({ maxSuggestions: 3 })
    type(input, 'B')
    expect(screen.getAllByRole('option')).toHaveLength(3)
  })

  it("n'affiche pas les identifiants internes du plan (rect…, path…)", () => {
    const { input } = setup()
    type(input, 'rect')
    expect(screen.queryAllByRole('option')).toHaveLength(0)
    expect(screen.getByText('Aucun local ne correspond')).toBeTruthy()
  })

  it('affiche un message quand aucun local ne correspond', () => {
    const { input } = setup()
    type(input, 'ZZ-0000')
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(screen.getByText('Aucun local ne correspond')).toBeTruthy()
  })

  it('cherche aussi dans les noms personnalisés, sans tenir compte des accents', () => {
    const { input } = setup({ roomOverrides: { 'A-3133': { label: 'Bibliothèque' } } })
    type(input, 'biblio')

    const option = screen.getByRole('option', { name: /Bibliothèque/ })
    expect(option.textContent).toContain('A-3133')

    fireEvent.change(input, { target: { value: 'bibliotheque' } })
    expect(optionLabels()).toEqual(['Bibliothèque'])
  })
})

describe('LocalSearchBar — clavier et souris', () => {
  it('parcourt les suggestions avec les flèches (et revient au début)', () => {
    const { input } = setup({ maxSuggestions: 3 })
    type(input, 'A-3')
    const options = screen.getAllByRole('option')

    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(options[0].getAttribute('aria-selected')).toBe('true')
    expect(input.getAttribute('aria-activedescendant')).toBe(options[0].id)

    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    expect(screen.getAllByRole('option')[0].getAttribute('aria-selected')).toBe('true')

    fireEvent.keyDown(input, { key: 'ArrowUp' })
    expect(screen.getAllByRole('option')[2].getAttribute('aria-selected')).toBe('true')
  })

  it('choisit la suggestion surlignée avec Entrée et ferme la liste', () => {
    const { input, onSelect, onSubmit } = setup()
    type(input, 'a313')
    fireEvent.keyDown(input, { key: 'ArrowDown' })
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect.mock.calls[0][0].id).toBe('A-3133')
    expect(onSubmit).not.toHaveBeenCalled()
    expect(input.value).toBe('A-3133')
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it('sans suggestion surlignée, Entrée envoie le texte tapé', () => {
    const { input, onSelect, onSubmit } = setup()
    type(input, 'a3133')
    fireEvent.keyDown(input, { key: 'Enter' })

    expect(onSubmit).toHaveBeenCalledWith('a3133')
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('choisit une suggestion au clic', () => {
    const { input, onSelect } = setup()
    type(input, 'B-330')
    fireEvent.mouseDown(screen.getByRole('option', { name: /^B-3300/ }))

    expect(onSelect.mock.calls[0][0].id).toBe('B-3300')
    expect(input.value).toBe('B-3300')
  })

  it('le choix écrit le nom personnalisé dans le champ', () => {
    const { input, onSelect } = setup({ roomOverrides: { 'A-3133': { label: 'Bibliothèque' } } })
    type(input, 'biblio')
    fireEvent.mouseDown(screen.getByRole('option', { name: /Bibliothèque/ }))

    expect(onSelect.mock.calls[0][0]).toEqual(
      expect.objectContaining({ id: 'A-3133', label: 'Bibliothèque' }),
    )
    expect(input.value).toBe('Bibliothèque')
  })

  it('Échap ferme la liste ; taper à nouveau la rouvre', () => {
    const { input } = setup()
    type(input, 'A-3')
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()

    fireEvent.change(input, { target: { value: 'A-31' } })
    expect(screen.getByRole('listbox')).toBeTruthy()
  })

  it('la liste se ferme quand le champ perd le focus', () => {
    const { input } = setup()
    type(input, 'A-3')
    fireEvent.blur(input)
    expect(screen.queryByRole('listbox')).toBeNull()
  })
})
