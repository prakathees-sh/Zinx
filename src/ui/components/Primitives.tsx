import type { CSSProperties } from 'react'
import type { MockAlbum } from '../../library/mockData'
import type { Album } from '../../library/types'
import { albumPalette } from '../utils/format'
import { Icon } from './Icon'
import type { IconName } from './Icon'

export function NavItem({ icon, label, active, onClick }: { icon: IconName; label: string; active: boolean; onClick: () => void }) {
  return (
    <button className={`nav-item ${active ? 'active' : ''}`} aria-current={active ? 'page' : undefined} onClick={onClick}>
      <Icon name={icon} />
      <span>{label}</span>
      {active && <span className="nav-indicator" />}
    </button>
  )
}

export function PageIntro({ kicker, title, subtitle }: { kicker: string; title: string; subtitle: string }) {
  return (
    <section className="page-intro">
      <p className="kicker">{kicker}</p>
      <h1>{title}</h1>
      <p>{subtitle}</p>
    </section>
  )
}

export function Cover({ album, large = false, mini = false }: { album?: Album; large?: boolean; mini?: boolean }) {
  const palette = 'palette' in (album ?? {}) ? String((album as MockAlbum).palette) : albumPalette(album?.id ?? '')
  const releaseDate = ('releaseDate' in (album ?? {}) ? (album as MockAlbum).releaseDate : undefined) ?? 'LOCAL'
  return (
    <span className={`cover-art ${large ? 'cover-large' : ''} ${mini ? 'cover-mini' : ''}`} style={{ '--cover': palette } as CSSProperties}>
      {album?.artworkUrl && <img className="embedded-cover" src={album.artworkUrl} alt="" draggable={false} />}
      <span className="cover-orbit" />
      <span className="cover-core">{album?.title.slice(0, 1) ?? 'Z'}</span>
      {!mini && <span className="cover-stamp">ZINX · {releaseDate}</span>}
    </span>
  )
}

export function EmptyState({
  title,
  copy,
  actionLabel,
  onAction,
  secondaryActionLabel,
  onSecondaryAction,
  disabled = false,
}: {
  title: string
  copy: string
  actionLabel?: string
  onAction?: () => void
  secondaryActionLabel?: string
  onSecondaryAction?: () => void
  disabled?: boolean
}) {
  return (
    <div className="empty-state">
      <span><Icon name="disc" size={23} /></span>
      <strong>{title}</strong>
      <p>{copy}</p>
      {actionLabel && onAction && (
        <button className="empty-action" disabled={disabled} onClick={onAction}>
          <Icon name={actionLabel === 'Retry' ? 'forward' : 'plus'} size={15} />
          {actionLabel}
        </button>
      )}
      {secondaryActionLabel && onSecondaryAction && (
        <button className="empty-action empty-action-secondary" disabled={disabled} onClick={onSecondaryAction}>
          <Icon name="plus" size={15} />
          {secondaryActionLabel}
        </button>
      )}
    </div>
  )
}
