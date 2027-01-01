import { memo, useEffect, useId, useRef, useState } from 'react'
import {
  ACCENT_PRESETS,
  DEFAULT_BRAND_ACCENT,
  listThemes,
  normalizeHexColor,
} from '../theme/themes.cjs'
import type { AccentMode, AppearancePreferences, MotionMode, ResolvedAppearance } from '../theme/themes.cjs'
import {
  LANDING_PAGES,
  LIBRARY_FILTERS,
  LIBRARY_SORT_MODES,
  MAX_CROSSFADE_SECONDS,
  MIN_CROSSFADE_SECONDS,
} from '../preferences/userPreferences.cjs'
import type { UserPreferences } from '../preferences/userPreferences.cjs'
import type { ProviderAccountSnapshot } from '../../library/desktopBridge'
import { ProviderAccountsSection } from './ProviderAccountsSection'
import { Icon } from './Icon'

type SettingsTab = 'appearance' | 'preferences' | 'provider-accounts'
export interface ProviderAccountManagementProps {
  accounts: ProviderAccountSnapshot[]
  busyProvider: string | null
  onConnect: (providerId: string) => void
  onCancel: (providerId: string) => void
  onDisconnect: (providerId: string) => void
  onRefresh: (providerId: string) => void
}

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
  userPreferences,
  providerAccounts,
  onClose,
  onThemeChange,
  onAccentModeChange,
  onCustomAccentChange,
  onAmbientGlowChange,
  onReduceMotionChange,
  onReset,
  onUserPreferencesChange,
  onResetUserPreferences,
}: {
  open: boolean
  preferences: AppearancePreferences
  resolved: ResolvedAppearance
  userPreferences?: UserPreferences
  providerAccounts?: ProviderAccountManagementProps
  onClose: () => void
  onThemeChange: (themeId: string) => void
  onAccentModeChange: (mode: AccentMode) => void
  onCustomAccentChange: (hex: string | null) => boolean
  onAmbientGlowChange: (enabled: boolean) => void
  onReduceMotionChange: (mode: MotionMode) => void
  onReset: () => void
  onUserPreferencesChange?: (patch: Partial<UserPreferences>) => void
  onResetUserPreferences?: () => void
}) {
  const titleId = useId()
  const hexInputId = useId()
  const errorId = useId()
  const appearanceTabId = useId()
  const preferencesTabId = useId()
  const providerAccountsTabId = useId()
  const appearancePanelId = useId()
  const preferencesPanelId = useId()
  const providerAccountsPanelId = useId()
  const crossfadeId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const [activeTab, setActiveTab] = useState<SettingsTab>('appearance')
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
      className={`appearance-popover ${activeTab === 'provider-accounts' ? 'is-provider-wide' : ''}`}
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      tabIndex={-1}
    >
      <div className="appearance-header">
        <div>
          <p className="kicker">Settings</p>
          <h2 id={titleId}>{activeTab === 'appearance' ? 'Appearance' : activeTab === 'preferences' ? 'Preferences' : 'Provider accounts'}</h2>
        </div>
        <button
          type="button"
          className="icon-button appearance-close"
          aria-label="Close settings"
          onClick={onClose}
        >
          <Icon name="close" size={16} />
        </button>
      </div>

      {(Boolean(userPreferences && onUserPreferencesChange) || Boolean(providerAccounts)) && (
        <div className="appearance-segmented" role="tablist" aria-label="Settings sections">
          <button
            id={appearanceTabId}
            type="button"
            role="tab"
            aria-selected={activeTab === 'appearance'}
            aria-controls={appearancePanelId}
            className={`appearance-segment ${activeTab === 'appearance' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('appearance')}
          >
            Appearance
          </button>
          {providerAccounts && (
            <button
              id={providerAccountsTabId}
              type="button"
              role="tab"
              aria-selected={activeTab === 'provider-accounts'}
              aria-controls={providerAccountsPanelId}
              className={`appearance-segment ${activeTab === 'provider-accounts' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('provider-accounts')}
            >
              Provider accounts
            </button>
          )}
          <button
            id={preferencesTabId}
            type="button"
            role="tab"
            aria-selected={activeTab === 'preferences'}
            aria-controls={preferencesPanelId}
            className={`appearance-segment ${activeTab === 'preferences' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('preferences')}
          >
            Preferences
          </button>
        </div>
      )}

      {activeTab === 'appearance' && (
        <div id={appearancePanelId} role="tabpanel" aria-labelledby={appearanceTabId} className="appearance-tabpanel">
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
      )}

      {activeTab === 'preferences' && userPreferences && onUserPreferencesChange && (
        <div id={preferencesPanelId} role="tabpanel" aria-labelledby={preferencesTabId} className="appearance-tabpanel">
          <section className="appearance-section" aria-label="Startup behaviour">
            <span className="appearance-label">Startup</span>
            <div className="appearance-select-row">
              <span className="appearance-hex-label">Landing view</span>
              <select
                className="appearance-select"
                aria-label="Default landing view"
                value={userPreferences.defaultLandingPage}
                onChange={(event) => onUserPreferencesChange({ defaultLandingPage: event.target.value as UserPreferences['defaultLandingPage'] })}
              >
                {LANDING_PAGES.map((pageOption) => (
                  <option key={pageOption} value={pageOption}>
                    {pageOption === 'Your Library' ? 'Library' : pageOption}
                  </option>
                ))}
              </select>
            </div>
            <div className="appearance-select-row">
              <span className="appearance-hex-label">Library view</span>
              <select
                className="appearance-select"
                aria-label="Default library view"
                value={userPreferences.defaultLibraryFilter}
                onChange={(event) => onUserPreferencesChange({ defaultLibraryFilter: event.target.value as UserPreferences['defaultLibraryFilter'] })}
              >
                {LIBRARY_FILTERS.map((filterOption) => (
                  <option key={filterOption} value={filterOption}>{filterOption}</option>
                ))}
              </select>
            </div>
            <div className="appearance-toggle-row">
              <div>
                <span className="appearance-label">Restore last track</span>
                <small className="appearance-hint">Resume last track and position on launch</small>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={userPreferences.restoreLastTrack}
                aria-label="Toggle restore last track on startup"
                className={`appearance-switch ${userPreferences.restoreLastTrack ? 'is-on' : ''}`}
                onClick={() => onUserPreferencesChange({ restoreLastTrack: !userPreferences.restoreLastTrack })}
              >
                <span className="appearance-switch-thumb" aria-hidden="true" />
              </button>
            </div>
          </section>

          <section className="appearance-section" aria-label="Library browsing">
            <span className="appearance-label">Library</span>
            <div className="appearance-select-row">
              <span className="appearance-hex-label">Default sort</span>
              <select
                className="appearance-select"
                aria-label="Default library sort"
                value={userPreferences.defaultLibrarySort}
                onChange={(event) => onUserPreferencesChange({ defaultLibrarySort: event.target.value as UserPreferences['defaultLibrarySort'] })}
              >
                {LIBRARY_SORT_MODES.map((sortOption) => (
                  <option key={sortOption} value={sortOption}>{sortOption}</option>
                ))}
              </select>
            </div>
          </section>

          <section className="appearance-section" aria-label="Playback behaviour">
            <div className="appearance-label-row">
              <label className="appearance-label" htmlFor={crossfadeId}>Crossfade</label>
              <span className="appearance-meta">
                {userPreferences.defaultCrossfadeSeconds === 0 ? 'Off' : `${userPreferences.defaultCrossfadeSeconds}s`}
              </span>
            </div>
            <input
              id={crossfadeId}
              type="range"
              className="appearance-range"
              min={MIN_CROSSFADE_SECONDS}
              max={MAX_CROSSFADE_SECONDS}
              step={1}
              value={userPreferences.defaultCrossfadeSeconds}
              onChange={(event) => onUserPreferencesChange({ defaultCrossfadeSeconds: Number(event.target.value) })}
            />
          </section>

          <section className="appearance-section" aria-label="Interface behaviour">
            <span className="appearance-label">Interface</span>
            <div className="appearance-toggle-row">
              <div>
                <span className="appearance-label">Compact sidebar</span>
                <small className="appearance-hint">Start with sidebar collapsed</small>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={userPreferences.sidebarCollapsedByDefault}
                aria-label="Toggle start sidebar collapsed"
                className={`appearance-switch ${userPreferences.sidebarCollapsedByDefault ? 'is-on' : ''}`}
                onClick={() => onUserPreferencesChange({ sidebarCollapsedByDefault: !userPreferences.sidebarCollapsedByDefault })}
              >
                <span className="appearance-switch-thumb" aria-hidden="true" />
              </button>
            </div>
            <div className="appearance-toggle-row">
              <div>
                <span className="appearance-label">Auto-open panel</span>
                <small className="appearance-hint">Show Now Playing when playback starts</small>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={userPreferences.openNowPlayingOnPlay}
                aria-label="Toggle auto-open Now Playing panel on play"
                className={`appearance-switch ${userPreferences.openNowPlayingOnPlay ? 'is-on' : ''}`}
                onClick={() => onUserPreferencesChange({ openNowPlayingOnPlay: !userPreferences.openNowPlayingOnPlay })}
              >
                <span className="appearance-switch-thumb" aria-hidden="true" />
              </button>
            </div>
          </section>

          {onResetUserPreferences && (
            <footer className="appearance-footer">
              <button type="button" className="appearance-reset-btn" onClick={onResetUserPreferences}>
                Reset preferences
              </button>
            </footer>
          )}
        </div>
      )}
      {activeTab === 'provider-accounts' && providerAccounts && (
        <div id={providerAccountsPanelId} role="tabpanel" aria-labelledby={providerAccountsTabId} className="appearance-tabpanel">
          <ProviderAccountsSection {...providerAccounts} />
        </div>
      )}
    </div>
  )
})
