import React from 'react'
import './AmenitiesPanel.css'

const AMENITIES = [
  {
    id: 'toilettes',
    label: 'Toilettes',
    bgColor: '#2563EB',
    icon: (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="#FFFFFF" aria-hidden="true">
        {/* Male figure */}
        <circle cx="7" cy="4.5" r="2" />
        <path d="M5.5 8h3a1 1 0 0 1 1 1v5.5H8V20.5H6V14.5H4.5V9a1 1 0 0 1 1-1z" />
        {/* Female figure */}
        <circle cx="17" cy="4.5" r="2" />
        <path d="M14.5 8h5a1 1 0 0 1 1 1l-1 5.5h-1V20.5h-2V14.5h-1L14.5 9a1 1 0 0 1 1-1z" />
      </svg>
    ),
  },
  {
    id: 'ccti',
    label: 'CCTI',
    bgColor: '#7C3AED',
    icon: (
      <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="5.5" y="2.5" width="13" height="19" rx="3.5" fill="#FFFFFF" />
        <rect x="10.75" y="6" width="2.5" height="7.5" rx="1.25" fill="#7C3AED" />
        <circle cx="12" cy="17" r="1.4" fill="#7C3AED" />
      </svg>
    ),
  },
  {
    id: 'ascenseur',
    label: 'Ascenseur',
    bgColor: '#047857',
    icon: (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="#FFFFFF" aria-hidden="true">
        <polygon points="12,3.5 5.5,10.5 18.5,10.5" />
        <polygon points="12,20.5 5.5,13.5 18.5,13.5" />
      </svg>
    ),
  },
]

// layout : 'list' (une colonne, barre latérale) ou 'grid' (deux colonnes, panneau du bas sur mobile)
export default function AmenitiesPanel({
  activeAmenityId = null,
  onSelectAmenity = null,
  layout = 'list',
}) {
  return (
    <div
      className={`amenities-card ${layout === 'grid' ? 'amenities-card--grid' : ''}`}
      role="region"
      aria-label="Commodités"
    >
      <div className="amenities-card__list">
        {AMENITIES.map((amenity) => {
          const isActive = activeAmenityId === amenity.id
          return (
            <button
              key={amenity.id}
              type="button"
              className={`amenity-row ${isActive ? 'is-active' : ''}`}
              onClick={() => onSelectAmenity && onSelectAmenity(isActive ? null : amenity.id)}
              aria-label={amenity.label}
              aria-pressed={isActive}
            >
              <div
                className="amenity-row__icon-tile"
                style={{ backgroundColor: amenity.bgColor }}
              >
                {amenity.icon}
              </div>
              <span className="amenity-row__label">{amenity.label}</span>
              {isActive && (
                <span className="amenity-row__active-dot" aria-hidden="true" />
              )}
            </button>
          )
        })}
      </div>
    </div>
  )
}
