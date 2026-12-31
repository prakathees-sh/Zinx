import { Icon } from './Icon'

export function Topbar({
  sidebarOpen,
  canBack,
  canForward,
  appearanceOpen = false,
  onExpandSidebar,
  onBack,
  onForward,
  onToggleAppearance,
}: {
  sidebarOpen: boolean
  canBack: boolean
  canForward: boolean
  appearanceOpen?: boolean
  onExpandSidebar: () => void
  onBack: () => void
  onForward: () => void
  onToggleAppearance?: () => void
}) {
  return (
    <header className="topbar">
      <div className="history-controls">
        {!sidebarOpen && (
          <button className="icon-button restore-sidebar" aria-label="Expand sidebar" onClick={onExpandSidebar}>
            <Icon name="library" />
          </button>
        )}
        <button className="round-button" aria-label="Go back" disabled={!canBack} onClick={onBack}>
          <Icon name="back" size={18} />
        </button>
        <button className="round-button" aria-label="Go forward" disabled={!canForward} onClick={onForward}>
          <Icon name="forward" size={18} />
        </button>
      </div>
      <div className="topbar-right">
        <span className="local-badge"><span />Local mode</span>
        <button
          type="button"
          className={`profile-button ${appearanceOpen ? 'is-active' : ''}`}
          data-appearance-trigger="true"
          aria-label="Appearance settings"
          aria-haspopup="dialog"
          aria-expanded={appearanceOpen}
          onClick={onToggleAppearance}
        >
          Z
        </button>
      </div>
    </header>
  )
}
