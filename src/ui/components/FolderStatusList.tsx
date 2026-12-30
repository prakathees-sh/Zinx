import { useState } from 'react'
import type { FolderAvailability } from '../../library/desktopBridge'

export function FolderStatusList({
  statuses,
  pending,
  onConfirmRemove,
  onRescan,
}: {
  statuses: FolderAvailability[]
  pending: boolean
  onConfirmRemove: (folderPath: string) => void
  onRescan: (folderPath: string) => void
}) {
  const [confirmRemovePath, setConfirmRemovePath] = useState<string | null>(null)

  return (
    <div className="folder-statuses" role="list" aria-label="Music folder availability">
      {statuses.map((folder) => {
        const statusLabel = folder.status === 'available' ? 'Available' : folder.status === 'partial' ? 'Partially available' : 'Unavailable'
        const countLabel = typeof folder.trackCount === 'number' ? `${folder.trackCount} ${folder.trackCount === 1 ? 'track' : 'tracks'}` : null
        const confirming = confirmRemovePath === folder.path
        return (
          <div className={`folder-status folder-${folder.status}`} role="listitem" key={folder.path}>
            <span className="folder-status-path" title={folder.path}>{folder.path}</span>
            <span className="folder-status-meta">{countLabel && <span className="folder-track-count">{countLabel}</span>}<span>{statusLabel}</span></span>
            <span className="folder-status-actions">
              {confirming ? (
                <>
                  <button
                    type="button"
                    className="folder-action folder-action-danger"
                    disabled={pending}
                    aria-label={`Confirm removing ${folder.path} from library`}
                    onClick={() => { setConfirmRemovePath(null); onConfirmRemove(folder.path) }}
                  >
                    Confirm remove
                  </button>
                  <button
                    type="button"
                    className="folder-action"
                    disabled={pending}
                    aria-label={`Cancel removing ${folder.path}`}
                    onClick={() => setConfirmRemovePath(null)}
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="folder-action"
                    disabled={pending}
                    aria-label={`Rescan folder ${folder.path}`}
                    onClick={() => { setConfirmRemovePath(null); onRescan(folder.path) }}
                  >
                    Rescan
                  </button>
                  <button
                    type="button"
                    className="folder-action"
                    disabled={pending}
                    aria-label={`Remove folder ${folder.path}`}
                    onClick={() => setConfirmRemovePath(folder.path)}
                  >
                    Remove
                  </button>
                </>
              )}
            </span>
          </div>
        )
      })}
    </div>
  )
}
