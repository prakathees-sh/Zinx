import { memo, useId, useState } from 'react'
import type { ExtensionPermission } from '../../extensions/manifest.cjs'
import type { ExtensionActionResult, ExtensionViewItem } from '../hooks/useExtensions'

function formatStateLabel(state: ExtensionViewItem['state']) {
  if (state === 'enabled') return 'Enabled'
  if (state === 'disabled') return 'Disabled'
  if (state === 'installed') return 'Installed'
  if (state === 'failed') return 'Failed'
  if (state === 'uninstalled') return 'Uninstalled'
  return 'Discovered'
}

export const ExtensionsSection = memo(function ExtensionsSection({
  items,
  lastError,
  onClearError,
  onInstallManifest,
  onInstallById,
  onEnable,
  onDisable,
  onUninstall,
  onGrantPermission,
  onRevokePermission,
}: {
  items: ExtensionViewItem[]
  lastError: string | null
  onClearError: () => void
  onInstallManifest: (rawJson: string) => ExtensionActionResult
  onInstallById: (id: string) => ExtensionActionResult
  onEnable: (id: string) => ExtensionActionResult
  onDisable: (id: string) => ExtensionActionResult
  onUninstall: (id: string) => ExtensionActionResult
  onGrantPermission: (id: string, permission: ExtensionPermission) => ExtensionActionResult
  onRevokePermission: (id: string, permission: ExtensionPermission) => ExtensionActionResult
}) {
  const manifestInputId = useId()
  const manifestErrorId = useId()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [showInstallForm, setShowInstallForm] = useState(false)
  const [manifestDraft, setManifestDraft] = useState('')
  const [installError, setInstallError] = useState('')
  const [confirmUninstallId, setConfirmUninstallId] = useState<string | null>(null)

  const selected = selectedId ? items.find((item) => item.id === selectedId) ?? null : null

  function handleInstallSubmit() {
    const result = onInstallManifest(manifestDraft)
    if (!result.ok) {
      setInstallError(result.error ?? 'Invalid extension manifest.')
      return
    }
    setInstallError('')
    setManifestDraft('')
    setShowInstallForm(false)
  }

  function handleConfirmUninstall(id: string) {
    const result = onUninstall(id)
    setConfirmUninstallId(null)
    if (result.ok) {
      setSelectedId(null)
    }
  }

  if (selected) {
    const canInstall = selected.hasManifest && ['discovered', 'uninstalled', 'failed'].includes(selected.state)
    const canEnable = selected.hasManifest && selected.compatible && ['installed', 'disabled'].includes(selected.state)
    const canDisable = selected.hasManifest && ['enabled', 'failed'].includes(selected.state)
    const canUninstall = ['installed', 'disabled', 'failed'].includes(selected.state)
    const confirmingUninstall = confirmUninstallId === selected.id

    return (
      <div className="extensions-panel" aria-label={`Extension details for ${selected.name}`}>
        <div className="extensions-toolbar">
          <button
            type="button"
            className="extensions-link-btn"
            onClick={() => {
              setSelectedId(null)
              setConfirmUninstallId(null)
            }}
          >
            Back to extensions
          </button>
          <span className={`extensions-badge is-${selected.state}`}>{formatStateLabel(selected.state)}</span>
        </div>

        <div className="extensions-detail-head">
          <h3>{selected.name}</h3>
          <p className="extensions-id">{selected.id} · v{selected.version}</p>
          <p className="extensions-desc">{selected.description}</p>
        </div>

        {lastError && (
          <div className="extensions-alert" role="alert">
            <span>{lastError}</span>
            <button type="button" className="extensions-link-btn" onClick={onClearError}>Dismiss</button>
          </div>
        )}

        <section className="appearance-section" aria-label="Compatibility and metadata">
          <div className="appearance-label-row">
            <span className="appearance-label">Compatibility</span>
            <span className={`extensions-badge ${selected.compatible ? 'is-enabled' : 'is-failed'}`}>
              {selected.compatible ? 'Compatible' : 'Incompatible'}
            </span>
          </div>
          <div className="extensions-meta-grid">
            <span>Author</span><strong>{selected.author}</strong>
            <span>API version</span><strong>{selected.apiVersion ?? 'Unknown'}</strong>
            <span>ZINX version</span><strong>{selected.zinxVersion ?? 'Unknown'}</strong>
            <span>Dependencies</span><strong>{selected.dependencies.length ? selected.dependencies.join(', ') : 'None'}</strong>
            <span>Conflicts</span><strong>{selected.conflicts.length ? selected.conflicts.join(', ') : 'None'}</strong>
          </div>
          {(selected.compatibilityErrors.length > 0 || selected.relationErrors.length > 0) && (
            <ul className="extensions-error-list" role="alert">
              {[...selected.compatibilityErrors, ...selected.relationErrors].map((err) => (
                <li key={err}>{err}</li>
              ))}
            </ul>
          )}
        </section>

        <section className="appearance-section" aria-label="Permissions">
          <div className="appearance-label-row">
            <span className="appearance-label">Permissions</span>
            <span className="appearance-meta">
              {selected.grantedPermissions.length} / {selected.declaredPermissions.length} granted
            </span>
          </div>
          {selected.declaredPermissions.length === 0 ? (
            <p className="extensions-empty">No permissions declared.</p>
          ) : (
            <div className="extensions-permission-list">
              {selected.declaredPermissions.map((permission) => {
                const granted = selected.grantedPermissions.includes(permission)
                return (
                  <div key={permission} className="appearance-toggle-row">
                    <div>
                      <span className="appearance-label extensions-perm-name">{permission}</span>
                      <small className="appearance-hint">{granted ? 'Explicitly granted' : 'Not granted'}</small>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={granted}
                      aria-label={`${granted ? 'Revoke' : 'Grant'} ${permission} for ${selected.name}`}
                      className={`appearance-switch ${granted ? 'is-on' : ''}`}
                      disabled={!selected.hasManifest}
                      onClick={() => (granted ? onRevokePermission(selected.id, permission) : onGrantPermission(selected.id, permission))}
                    >
                      <span className="appearance-switch-thumb" aria-hidden="true" />
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        {selected.lastError && (
          <section className="appearance-section" aria-label="Diagnostics">
            <span className="appearance-label">Diagnostics</span>
            <p className="extensions-diagnostic" role="status">{selected.lastError}</p>
          </section>
        )}

        <footer className="extensions-actions">
          {canInstall && (
            <button type="button" className="appearance-reset-btn is-primary" onClick={() => onInstallById(selected.id)}>
              Install
            </button>
          )}
          {canEnable && (
            <button type="button" className="appearance-reset-btn is-primary" onClick={() => onEnable(selected.id)}>
              Enable
            </button>
          )}
          {canDisable && (
            <button type="button" className="appearance-reset-btn" onClick={() => onDisable(selected.id)}>
              Disable
            </button>
          )}
          {canUninstall && !confirmingUninstall && (
            <button type="button" className="appearance-reset-btn is-danger" onClick={() => setConfirmUninstallId(selected.id)}>
              Uninstall
            </button>
          )}
          {confirmingUninstall && (
            <div className="extensions-confirm" role="group" aria-label="Confirm uninstall">
              <button type="button" className="appearance-reset-btn is-danger" onClick={() => handleConfirmUninstall(selected.id)}>
                Confirm uninstall
              </button>
              <button type="button" className="appearance-reset-btn" onClick={() => setConfirmUninstallId(null)}>
                Cancel
              </button>
            </div>
          )}
        </footer>
      </div>
    )
  }

  return (
    <div className="extensions-panel" aria-label="Extension management">
      <div className="extensions-toolbar">
        <span className="appearance-meta">{items.length} extension{items.length === 1 ? '' : 's'}</span>
        <button
          type="button"
          className="appearance-reset-btn"
          aria-expanded={showInstallForm}
          onClick={() => {
            setShowInstallForm((open) => !open)
            setInstallError('')
          }}
        >
          {showInstallForm ? 'Cancel' : 'Install manifest'}
        </button>
      </div>

      {lastError && !showInstallForm && (
        <div className="extensions-alert" role="alert">
          <span>{lastError}</span>
          <button type="button" className="extensions-link-btn" onClick={onClearError}>Dismiss</button>
        </div>
      )}

      {showInstallForm && (
        <section className="appearance-section extensions-install-form" aria-label="Install extension manifest">
          <label className="appearance-label" htmlFor={manifestInputId}>Extension manifest JSON</label>
          <textarea
            id={manifestInputId}
            className="extensions-textarea"
            rows={6}
            value={manifestDraft}
            placeholder='{"manifestVersion":1,"id":"zinx.example","name":"Example","version":"1.0.0",...}'
            aria-invalid={Boolean(installError)}
            aria-describedby={installError ? manifestErrorId : undefined}
            onChange={(event) => {
              setManifestDraft(event.target.value)
              if (installError) setInstallError('')
            }}
          />
          <small className="appearance-hint">
            Manifests are validated as metadata only. Third-party extension code is not executed.
          </small>
          {installError && (
            <p id={manifestErrorId} className="appearance-error" role="alert">{installError}</p>
          )}
          <div className="extensions-actions">
            <button type="button" className="appearance-reset-btn is-primary" onClick={handleInstallSubmit}>
              Validate & install
            </button>
          </div>
        </section>
      )}

      {items.length === 0 ? (
        <p className="extensions-empty">
          No extensions installed. Install a validated manifest to manage lifecycle states and permissions.
        </p>
      ) : (
        <ul className="extensions-list" aria-label="Installed extensions">
          {items.map((item) => (
            <li key={item.id} className="extensions-card">
              <div className="extensions-card-top">
                <div>
                  <h3 className="extensions-card-title">{item.name}</h3>
                  <p className="extensions-id">{item.id} · v{item.version}</p>
                </div>
                <span className={`extensions-badge is-${item.state}`}>{formatStateLabel(item.state)}</span>
              </div>
              <p className="extensions-desc">{item.description}</p>
              <div className="extensions-card-meta">
                <span className={item.compatible ? 'is-ok' : 'is-bad'}>
                  {item.compatible ? 'Compatible' : 'Incompatible'}
                </span>
                <span>{item.declaredCapabilities.length} cap · {item.grantedPermissions.length}/{item.declaredPermissions.length} perm</span>
              </div>
              {item.lastError && (
                <p className="extensions-card-error" role="status">{item.lastError}</p>
              )}
              <div className="extensions-card-actions">
                <button
                  type="button"
                  className="extensions-link-btn"
                  onClick={() => setSelectedId(item.id)}
                >
                  Details & permissions
                </button>
                {item.hasManifest && item.state === 'enabled' && (
                  <button type="button" className="appearance-reset-btn" onClick={() => onDisable(item.id)}>
                    Disable
                  </button>
                )}
                {item.hasManifest && item.compatible && ['installed', 'disabled'].includes(item.state) && (
                  <button type="button" className="appearance-reset-btn is-primary" onClick={() => onEnable(item.id)}>
                    Enable
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
})
