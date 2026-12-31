import { memo, useEffect, useId, useRef, useState } from 'react'
import {
  ACCENT_PRESETS,
  DEFAULT_BRAND_ACCENT,
  listThemes,
  normalizeHexColor,
} from '../theme/themes.cjs'
import type { AccentMode, AppearancePreferences, MotionMode, ResolvedAppearance } from '../theme/themes.cjs'
import { Icon } from './Icon'

const ACCENT_SOURCE_OPTIONS: Array<{ id: AccentMode; label: string }> = [
  { id: 'artwork', label: 'Artwork' },
  { id: 'brand', label: 'Violet' },
  { id: 'custom', label: 'Custom' },
]

const MOTION_OPTIONS: Array<{ id: MotionMode; label: string }> = [
  { id: 'system', label: 'System' },
  { id: 'off', label: 'Full' },
  { id: 'on', label: 'Reduced' },
]

export const AppearancePopover = memo(function AppearancePopover({
  open,
  preferences,
  resolved,
  onClose,
  onThemeChange,
  onAccentModeChange,
  onCustomAccentChange,
  onAmbientGlowChange,
  onReduceMotionChange,
  onReset,
}: {
  open: boolean
  preferences: AppearancePreferences
  resolved: ResolvedAppearance
  onClose: () => void
  onThemeChange: (themeId: string) => void
  onAccentModeChange: (mode: AccentMode) => void
  onCustomAccentChange: (hex: string | null) => boolean
  onAmbientGlowChange: (enabled: boolean) => void
  onReduceMotionChange: (mode: MotionMode) => void
  onReset: () => void
}) {
  const titleId = useId()
  const hexInputId = useId()
  const errorId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const [hexDraft, setHexDraft] = useState(preferences.customAccent ?? DEFAULT_BRAND_ACCENT)
  const [hexError, setHexError] = useState('')

  useEffect(() => {
    setHexDraft(preferences.customAccent ?? resolved.accent.rawAccent)
    setHexError('')
  }, [preferences.customAccent, resolved.accent.rawAccent, open])

  useEffect(() => {
    if (!open) return
    panelRef.current?.focus({ preventScroll: true })

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }
    }

    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node | null
      if (!target || !panelRef.current) return
      if (panelRef.current.contains(target)) return
      if ((target as HTMLElement).closest?.('[data-appearance-trigger="true"]')) return
      onClose()
    }

    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('pointerdown', handlePointerDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('pointerdown', handlePointerDown)
    }
  }, [open, onClose])

  if (!open) return null

  const themes = listThemes()
  const themeOptions = [
    ...themes.map((theme) => ({ id: theme.id, label: theme.id === 'dark' ? 'Dark' : theme.id === 'light' ? 'Light' : theme.name })),
    { id: 'system', label: 'System' },
  ]

  const accentSourceLabel = resolved.accent.source === 'custom'
    ? 'Custom'
    : resolved.accent.source === 'artwork'
      ? 'From artwork'
      : 'Default violet'

  const handleHexChange = (value: string) => {
    setHexDraft(value)
    const trimmed = value.trim()
    if (!trimmed) {
      setHexError('')
      return
    }
    const candidate = trimmed.startsWith('#') ? trimmed : `#${trimmed}`
    if (normalizeHexColor(candidate)) {
      setHexError('')
      onCustomAccentChange(candidate)
    } else {
      setHexError('Use a valid hex colour (e.g. #8e7cf6).')
    }
  }

  return (
    <div
      ref={panelRef}
      className="appearance-popover"
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      tabIndex={-1}
    >
      <div className="appearance-header">
        <div>
          <p className="kicker">Preferences</p>
          <h2 id={titleId}>Appearance</h2>
        </div>
        <button
          type="button"
          className="icon-button appearance-close"
          aria-label="Close appearance settings"
          onClick={onClose}
        >
          <Icon name="close" size={16} />
        </button>
      </div>

      <section className="appearance-section" aria-label="Theme">
        <div className="appearance-label-row">
          <span className="appearance-label">Theme</span>
          <span className="appearance-meta">{resolved.theme.name}</span>
        </div>
        <div className="appearance-segmented" role="radiogroup" aria-label="Theme mode">
          {themeOptions.map((option) => {
            const active = preferences.themeId === option.id
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`appearance-segment ${active ? 'is-active' : ''}`}
                onClick={() => onThemeChange(option.id)}
              >
                {option.label}
              </button>
            )
          })}
        </div>
      </section>

      <section className="appearance-section" aria-label="Accent colour">
        <div className="appearance-label-row">
          <span className="appearance-label">Accent</span>
          <span className="appearance-meta">
            <span className="appearance-active-dot" style={{ background: resolved.accent.accent }} aria-hidden="true" />
            {accentSourceLabel}
          </span>
        </div>
        <div className="appearance-segmented" role="radiogroup" aria-label="Accent source">
          {ACCENT_SOURCE_OPTIONS.map((option) => {
            const active = preferences.accentMode === option.id
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`appearance-segment ${active ? 'is-active' : ''}`}
                onClick={() => onAccentModeChange(option.id)}
              >
                {option.label}
              </button>
            )
          })}
        </div>

        <div className="appearance-swatches" role="group" aria-label="Accent colour presets">
          {ACCENT_PRESETS.map((preset) => {
            const normalizedCustom = normalizeHexColor(preferences.customAccent)
            const isSelected = preferences.accentMode === 'custom' && normalizedCustom === normalizeHexColor(preset.color)
            return (
              <button
                key={preset.id}
                type="button"
                className={`appearance-swatch ${isSelected ? 'is-selected' : ''}`}
                aria-label={`${preset.name} accent`}
                aria-pressed={isSelected}
                title={preset.name}
                style={{ '--swatch-color': preset.color } as React.CSSProperties}
                onClick={() => {
                  setHexDraft(preset.color)
                  setHexError('')
                  onCustomAccentChange(preset.color)
                }}
              />
            )
          })}
        </div>

        <div className="appearance-hex-row">
          <label className="appearance-hex-label" htmlFor={hexInputId}>Custom hex</label>
          <div className="appearance-hex-controls">
            <input
              type="color"
              className="appearance-color-picker"
              aria-label="Pick custom accent colour"
              value={normalizeHexColor(hexDraft) ?? resolved.accent.accent}
              onChange={(event) => {
                setHexDraft(event.target.value)
                setHexError('')
                onCustomAccentChange(event.target.value)
              }}
            />
            <input
              id={hexInputId}
              type="text"
              className="appearance-hex-input"
              value={hexDraft}
              spellCheck={false}
              maxLength={7}
              placeholder="#8e7cf6"
              aria-invalid={Boolean(hexError)}
              aria-describedby={hexError ? errorId : undefined}
              onChange={(event) => handleHexChange(event.target.value)}
            />
          </div>
        </div>
        {hexError && (
          <p id={errorId} className="appearance-error" role="alert">
            {hexError}
          </p>
        )}
      </section>

      <section className="appearance-section" aria-label="Visual effects">
        <div className="appearance-toggle-row">
          <div>
            <span className="appearance-label">Ambient glow</span>
            <small className="appearance-hint">Subtle accent backdrop behind content</small>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={preferences.ambientGlow}
            aria-label="Toggle ambient glow"
            className={`appearance-switch ${preferences.ambientGlow ? 'is-on' : ''}`}
            onClick={() => onAmbientGlowChange(!preferences.ambientGlow)}
          >
            <span className="appearance-switch-thumb" aria-hidden="true" />
          </button>
        </div>

        <div className="appearance-label-row appearance-motion-label">
          <span className="appearance-label">Motion</span>
        </div>
        <div className="appearance-segmented" role="radiogroup" aria-label="Motion preference">
          {MOTION_OPTIONS.map((option) => {
            const active = preferences.reduceMotion === option.id
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={`appearance-segment ${active ? 'is-active' : ''}`}
                onClick={() => onReduceMotionChange(option.id)}
              >
                {option.label}
              </button>
            )
          })}
        </div>
      </section>

      <footer className="appearance-footer">
        <button type="button" className="appearance-reset-btn" onClick={onReset}>
          Reset to default
        </button>
      </footer>
    </div>
  )
})
