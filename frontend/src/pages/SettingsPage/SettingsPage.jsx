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
} from '../../services/auth'
import {
  getMotionBlurSetting,
  setMotionBlurSetting,
  getPerformanceModeSetting,
  setPerformanceModeSetting,
  getClearInputsOnRouteEraseSetting,
  setClearInputsOnRouteEraseSetting,
} from '../../utils/displaySettings'
import './SettingsPage.css'

const TOGGLES = [
  { key: 'turnByTurnGuidance', label: 'Guidage pas à pas' },
  { key: 'showSchoolInsights', label: 'Afficher les infos du collège' },
  { key: 'reducedMotion', label: 'Réduire les animations' },
]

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
  const [motionBlur, setMotionBlur] = useState(() => getMotionBlurSetting())
  const [performanceMode, setPerformanceMode] = useState(() => getPerformanceModeSetting())
  const [clearInputsOnErase, setClearInputsOnErase] = useState(() =>
    getClearInputsOnRouteEraseSetting(),
  )

  const changeMotionBlur = (value) => {
    setMotionBlur(setMotionBlurSetting(value))
  }

  useEffect(() => {
    if (!getCurrentUserId()) {
      navigate('/login', { replace: true })
      return
    }
    fetchCurrentUser()
      .then((u) => {
        const adminRole = u.role === 'admin' || getSessionRole() === 'admin'
        setIsAdmin(adminRole)
        if (u.settings) {
          const cachedView = getDevViewSettings()
          const merged = {
            ...u.settings,
            devMode: adminRole ? Boolean(u.settings.devMode) : false,
            devViewPath: adminRole
              ? typeof u.settings.devViewPath === 'boolean'
                ? u.settings.devViewPath
                : cachedView.devViewPath
              : false,
            devViewDoors: adminRole
              ? typeof u.settings.devViewDoors === 'boolean'
                ? u.settings.devViewDoors
                : cachedView.devViewDoors
              : false,
            devViewNames: adminRole
              ? typeof u.settings.devViewNames === 'boolean'
                ? u.settings.devViewNames
                : cachedView.devViewNames
              : true,
          }
          if (adminRole) {
            if (typeof u.settings.devMode === 'boolean') {
              setDevModeSetting(u.settings.devMode)
            }
            setDevViewSettings({
              devViewPath: merged.devViewPath,
              devViewDoors: merged.devViewDoors,
              devViewNames: merged.devViewNames,
            })
          }
          setSettings((prev) => ({ ...prev, ...merged }))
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

  return (
    <div className="settings-page">
      <header className="settings-page__header">
        <button className="settings-page__back" onClick={() => navigate('/map')}>← Carte</button>
        <h1>Paramètres</h1>
      </header>

      <section className="settings-section">
        <h2>Préférences</h2>
        {visibleToggles.map(({ key, label }) => (
          <label key={key} className="settings-row">
            <span>{label}</span>
            <input
              type="checkbox"
              checked={!!settings[key]}
              onChange={() => toggle(key)}
            />
          </label>
        ))}
        <label className="settings-row">
          <span>
            Mode performance
            <small className="settings-row__hint">Moins d'effets visuels, carte plus fluide</small>
          </span>
          <input
            type="checkbox"
            checked={performanceMode}
            onChange={() => setPerformanceMode(setPerformanceModeSetting(!performanceMode))}
          />
        </label>
        <label className="settings-row">
          <span>
            Vider les champs en effaçant le trajet
            <small className="settings-row__hint">Efface Départ et Destination avec le bouton d'effacement</small>
          </span>
          <input
            type="checkbox"
            checked={clearInputsOnErase}
            onChange={() =>
              setClearInputsOnErase(setClearInputsOnRouteEraseSetting(!clearInputsOnErase))
            }
          />
        </label>
        <label className="settings-row settings-row--slider">
          <span>Flou de mouvement</span>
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
        {status && <p className="settings-status">{status}</p>}
      </section>
    </div>
  )
}
