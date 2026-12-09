import React, { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  updateUserSettings,
  getCurrentUserId,
  fetchCurrentUser,
  getSessionRole,
  getDevModeSetting,
  setDevModeSetting,
  getDevViewSettings,
  setDevViewSettings,
  resolveDevSettings,
} from '../../services/auth'
import {
  getMotionBlurSetting,
  setMotionBlurSetting,
  getPerformanceModeSetting,
  setPerformanceModeSetting,
  getClearInputsOnRouteEraseSetting,
  setClearInputsOnRouteEraseSetting,
  getAccessibleRouteSetting,
  setAccessibleRouteSetting,
  getDefaultFloorSetting,
  setDefaultFloorSetting,
  FLOOR_OPTIONS,
  getShowPoiSetting,
  setShowPoiSetting,
  getWashroomPreferenceSetting,
  setWashroomPreferenceSetting,
  WASHROOM_OPTIONS,
  getRoomNumberDisplaySetting,
  setRoomNumberDisplaySetting,
  ROOM_NUMBER_OPTIONS,
} from '../../utils/displaySettings'
import './SettingsPage.css'

const TOGGLES = [
  { key: 'turnByTurnGuidance', label: 'Guidage pas à pas' },
  { key: 'showSchoolInsights', label: 'Afficher les infos du collège' },
  { key: 'reducedMotion', label: 'Réduire les animations' },
]

function SectionIcon({ children }) {
  return (
    <span className="settings-card__icon" aria-hidden="true">
      {children}
    </span>
  )
}

function ToggleRow({ label, hint, checked, onChange, disabled = false }) {
  return (
    <label className={`settings-row ${disabled ? 'is-disabled' : ''}`}>
      <span className="settings-row__text">
        <span className="settings-row__label">{label}</span>
        {hint && <small className="settings-row__hint">{hint}</small>}
      </span>
      <span className="settings-switch">
        <input
          type="checkbox"
          className="settings-switch__input"
          checked={checked}
          onChange={onChange}
          disabled={disabled}
        />
        <span className="settings-switch__track" aria-hidden="true">
          <span className="settings-switch__thumb" />
        </span>
      </span>
    </label>
  )
}

export default function SettingsPage() {
  const navigate = useNavigate()
  const [isAdmin, setIsAdmin] = useState(() => getSessionRole() === 'admin')
  const [settings, setSettings] = useState(() => ({
    turnByTurnGuidance: true,
    showSchoolInsights: true,
    reducedMotion: false,
    devMode: getDevModeSetting(),
    ...getDevViewSettings(),
  }))
  const [status, setStatus] = useState('')
  const [user, setUser] = useState(null)
  const [motionBlur, setMotionBlur] = useState(() => getMotionBlurSetting())
  const [performanceMode, setPerformanceMode] = useState(() => getPerformanceModeSetting())
  const [clearInputsOnErase, setClearInputsOnErase] = useState(() =>
    getClearInputsOnRouteEraseSetting(),
  )
  const [accessibleRoute, setAccessibleRoute] = useState(() => getAccessibleRouteSetting())
  const [defaultFloor, setDefaultFloor] = useState(() => getDefaultFloorSetting())
  const [showPoi, setShowPoi] = useState(() => getShowPoiSetting())
  const [washroomPreference, setWashroomPreference] = useState(() =>
    getWashroomPreferenceSetting(),
  )
  const [roomNumbers, setRoomNumbers] = useState(() => getRoomNumberDisplaySetting())

  const changeMotionBlur = (value) => {
    setMotionBlur(setMotionBlurSetting(value))
  }

  const changeAccessibleRoute = (value) => {
    setAccessibleRoute(setAccessibleRouteSetting(value))
  }

  const changeDefaultFloor = (value) => {
    setDefaultFloor(setDefaultFloorSetting(value))
  }

  const changeShowPoi = (value) => {
    setShowPoi(setShowPoiSetting(value))
  }

  const changeWashroomPreference = (value) => {
    setWashroomPreference(setWashroomPreferenceSetting(value))
  }

  const changeRoomNumbers = (value) => {
    setRoomNumbers(setRoomNumberDisplaySetting(value))
  }

  useEffect(() => {
    if (!getCurrentUserId()) {
      navigate('/login', { replace: true })
      return
    }
    fetchCurrentUser()
      .then((u) => {
        setUser(u)
        const adminRole = u.role === 'admin' || getSessionRole() === 'admin'
        setIsAdmin(adminRole)
        if (u.settings) {
          const dev = resolveDevSettings(u.settings, adminRole)
          setSettings((prev) => ({ ...prev, ...u.settings, ...dev }))
        }
      })
      .catch((e) => setStatus(e.message))
  }, [navigate])

  const toggle = async (key) => {
    const currentUid = getCurrentUserId()
    if (!currentUid) {
      navigate('/login', { replace: true })
      return
    }
    const next = { ...settings, [key]: !settings[key] }
    setSettings(next)
    if (key === 'devMode' && isAdmin) {
      setDevModeSetting(next.devMode)
    }
    if ((key === 'devViewPath' || key === 'devViewDoors' || key === 'devViewNames') && isAdmin) {
      setDevViewSettings({ [key]: next[key] })
    }
    setStatus('Enregistrement…')
    try {
      const payload = isAdmin
        ? next
        : {
            ...next,
            devMode: undefined,
            devViewPath: undefined,
            devViewDoors: undefined,
            devViewNames: undefined,
          }
      await updateUserSettings(currentUid, payload)
      setStatus('Enregistré')
    } catch (e) {
      setStatus(e.message)
    }
  }

  const visibleToggles = isAdmin
    ? [
        ...TOGGLES,
        { key: 'devMode', label: 'Mode développeur' },
        ...(settings.devMode
          ? [
              { key: 'devViewPath', label: 'View path' },
              { key: 'devViewDoors', label: 'View doors' },
              { key: 'devViewNames', label: 'View names' },
            ]
          : []),
      ]
    : TOGGLES

  const selectedRoomNumberOption = ROOM_NUMBER_OPTIONS.find(
    (option) => option.value === roomNumbers,
  )
  const userInitial = (user?.username || user?.email || '?').trim().charAt(0).toUpperCase()

  return (
    <div className="settings-page">
      <header className="settings-page__header">
        <button className="settings-page__back" onClick={() => navigate('/map')}>
          ← Carte
        </button>
        <div className="settings-page__titles">
          <h1>Préférences</h1>
          <p>Personnalisez votre carte et vos itinéraires.</p>
        </div>
        {status && (
          <span className="settings-page__status" role="status" aria-live="polite">
            {status}
          </span>
        )}
      </header>

      {user && (
        <section className="settings-profile" aria-label="Compte connecté">
          <span className="settings-profile__avatar" aria-hidden="true">
            {userInitial}
          </span>
          <div className="settings-profile__identity">
            <strong className="settings-profile__username">{user.username || 'Utilisateur'}</strong>
            <span className="settings-profile__email">{user.email}</span>
          </div>
        </section>
      )}

      <main className="settings-page__content">
        <section className="settings-card">
          <div className="settings-card__heading">
            <SectionIcon>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="4.5" r="2" />
                <path d="M12 8v5h4.5l2 5" />
                <path d="M8 11a4.5 4.5 0 1 0 2.4 8.3" />
              </svg>
            </SectionIcon>
            <div>
              <h2>Accessibilité</h2>
              <p>Adaptez les déplacements à vos besoins.</p>
            </div>
          </div>
          <div className="settings-card__rows">
            <ToggleRow
              label="Accessibilité (PMR)"
              hint="Éviter les escaliers et privilégier uniquement les ascenseurs, rampes d’accès et portes automatiques."
              checked={accessibleRoute}
              onChange={(e) => changeAccessibleRoute(e.target.checked)}
            />
          </div>
        </section>

        <section className="settings-card">
          <div className="settings-card__heading">
            <SectionIcon>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 6.5 9 3l6 3.5L21 3v14.5L15 21l-6-3.5L3 21z" />
                <path d="M9 3v14.5M15 6.5V21" />
              </svg>
            </SectionIcon>
            <div>
              <h2>Carte</h2>
              <p>Choisissez ce qui s’affiche à l’ouverture et pendant la navigation.</p>
            </div>
          </div>

          <div className="settings-card__rows">
            <div className="settings-field">
              <div className="settings-field__label">
                <span className="settings-row__label">Étage par défaut à l’ouverture</span>
                <small className="settings-row__hint">
                  L’étage affiché en premier lorsque vous ouvrez la carte.
                </small>
              </div>
              <div className="settings-floor-picker" role="group" aria-label="Étage par défaut à l’ouverture">
                {FLOOR_OPTIONS.map((floor) => {
                  const active = defaultFloor === floor.value
                  return (
                    <button
                      key={floor.value}
                      type="button"
                      className={`settings-floor-option ${active ? 'is-active' : ''}`}
                      aria-pressed={active}
                      onClick={() => changeDefaultFloor(floor.value)}
                    >
                      <span className="settings-floor-option__short">{floor.shortLabel}</span>
                      <span className="settings-floor-option__label">{floor.label}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <ToggleRow
              label="Afficher les points d’intérêt (POI)"
              hint="Affiche les repères utiles directement sur la carte."
              checked={showPoi}
              onChange={(e) => changeShowPoi(e.target.checked)}
            />

            <div className="settings-field">
              <div className="settings-field__label">
                <span className="settings-row__label">Numéros de locaux</span>
                <small className="settings-row__hint">
                  {selectedRoomNumberOption?.hint}
                </small>
              </div>
              <div className="settings-choice-grid" role="group" aria-label="Affichage des numéros de locaux">
                {ROOM_NUMBER_OPTIONS.map((option) => {
                  const active = roomNumbers === option.value
                  return (
                    <button
                      key={option.value}
                      type="button"
                      className={`settings-choice ${active ? 'is-active' : ''}`}
                      aria-pressed={active}
                      onClick={() => changeRoomNumbers(option.value)}
                    >
                      <span className="settings-choice__check" aria-hidden="true">
                        {active && (
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                            <path d="m5 12 5 5L20 7" />
                          </svg>
                        )}
                      </span>
                      <span className="settings-choice__text">
                        <strong>{option.label}</strong>
                        <small>{option.hint}</small>
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        </section>

        <section className="settings-card">
          <div className="settings-card__heading">
            <SectionIcon>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="6" cy="19" r="2.5" />
                <circle cx="18" cy="5" r="2.5" />
                <path d="M8.5 19h4a3.5 3.5 0 0 0 0-7h-1a3.5 3.5 0 0 1 0-7h4" />
              </svg>
            </SectionIcon>
            <div>
              <h2>Itinéraire</h2>
              <p>Précisez vos habitudes pour des trajets plus pertinents.</p>
            </div>
          </div>
          <div className="settings-card__rows">
            <div className="settings-field">
              <div className="settings-field__label">
                <span className="settings-row__label">Chemin vers les toilettes</span>
                <small className="settings-row__hint">
                  Indiquez le type de toilettes à privilégier lors de vos déplacements.
                </small>
              </div>
              <div className="settings-segmented" role="group" aria-label="Chemin vers les toilettes">
                {WASHROOM_OPTIONS.map((option) => {
                  const active = washroomPreference === option.value
                  return (
                    <button
                      key={option.value}
                      type="button"
                      className={`settings-segmented__item ${active ? 'is-active' : ''}`}
                      aria-pressed={active}
                      onClick={() => changeWashroomPreference(option.value)}
                    >
                      {option.label}
                    </button>
                  )
                })}
              </div>
            </div>

            <ToggleRow
              label="Vider les champs en effaçant le trajet"
              hint="Efface Départ et Destination avec le bouton d’effacement."
              checked={clearInputsOnErase}
              onChange={(e) =>
                setClearInputsOnErase(setClearInputsOnRouteEraseSetting(e.target.checked))
              }
            />
          </div>
        </section>

        <section className="settings-card">
          <div className="settings-card__heading">
            <SectionIcon>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M4 6h10M4 12h7M4 18h10" />
                <circle cx="18" cy="6" r="2" />
                <circle cx="15" cy="18" r="2" />
                <path d="M18 8v3a3 3 0 0 1-3 3h-2" />
              </svg>
            </SectionIcon>
            <div>
              <h2>Affichage et performance</h2>
              <p>Ajustez les effets et la fluidité de la carte.</p>
            </div>
          </div>
          <div className="settings-card__rows">
            <ToggleRow
              label="Mode performance"
              hint="Moins d’effets visuels, carte plus fluide."
              checked={performanceMode}
              onChange={(e) => setPerformanceMode(setPerformanceModeSetting(e.target.checked))}
            />
            <label className="settings-row settings-row--slider">
              <span className="settings-row__text">
                <span className="settings-row__label">Flou de mouvement</span>
                <small className="settings-row__hint">
                  Intensité du flou pendant les déplacements de la caméra.
                </small>
              </span>
              <span className="settings-slider">
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="5"
                  value={motionBlur}
                  onChange={(e) => changeMotionBlur(e.target.value)}
                  aria-valuetext={motionBlur === 0 ? 'Désactivé' : `${motionBlur} %`}
                />
                <span className="settings-slider__value">
                  {motionBlur === 0 ? 'Désactivé' : `${motionBlur} %`}
                </span>
              </span>
            </label>
          </div>
        </section>

        <section className="settings-card">
          <div className="settings-card__heading">
            <SectionIcon>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="8" r="3.5" />
                <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
              </svg>
            </SectionIcon>
            <div>
              <h2>Compte</h2>
              <p>Réglages synchronisés avec votre compte.</p>
            </div>
          </div>
          <div className="settings-card__rows">
            {visibleToggles.map(({ key, label }) => (
              <ToggleRow
                key={key}
                label={label}
                checked={!!settings[key]}
                onChange={() => toggle(key)}
              />
            ))}
          </div>
        </section>

        <p className="settings-page__footnote">
          Les préférences de cet appareil sont enregistrées automatiquement.
        </p>
      </main>
    </div>
  )
}
