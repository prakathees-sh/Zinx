import type { NavigationDetail } from '../../library/libraryBrowse.cjs'
import type { MusicSourceDescriptor } from '../../music-sources/runtime.cjs'
import type { DisplayPlaylist, Page } from '../types'
import { Icon } from './Icon'
import { NavItem } from './Primitives'

export function Sidebar({
  page,
  currentDetail,
  playlistPage,
  displayPlaylists,
  libraryLoadState,
  libraryViewState,
  localSourceStatus,
  onOpenPage,
  onCollapse,
  onCreatePlaylist,
  onOpenPlaylist,
}: {
  page: Page
  currentDetail: NavigationDetail | null
  playlistPage: string | null
  displayPlaylists: DisplayPlaylist[]
  libraryLoadState: 'loading' | 'loaded' | 'failed'
  libraryViewState: 'loading' | 'failed' | 'empty' | 'populated' | 'partial'
  localSourceStatus?: MusicSourceDescriptor | null
  onOpenPage: (next: Page) => void
  onCollapse: () => void
  onCreatePlaylist: () => void
  onOpenPlaylist: (key: string) => void
}) {
  const statusLabel = localSourceStatus?.status === 'failed'
    ? (localSourceStatus.error?.message ?? 'Library unavailable')
    : localSourceStatus?.status === 'unavailable'
      ? 'Local source unavailable'
      : libraryLoadState === 'loading'
        ? 'Loading library'
        : libraryLoadState === 'failed'
          ? 'Library unavailable'
          : libraryViewState === 'partial'
            ? 'Some folders unavailable'
            : libraryViewState === 'empty'
              ? 'Library is empty'
              : 'Local library ready'

  return (
    <aside className="sidebar" aria-label="Main navigation">
      <div className="brand-row">
        <button className="wordmark" onClick={() => onOpenPage('Home')}>ZINX<span>•</span></button>
        <button className="icon-button collapse-button" aria-label="Collapse sidebar" onClick={onCollapse}>
          <Icon name="library" />
        </button>
      </div>
      <nav className="primary-nav" aria-label="Primary">
        <NavItem icon="home" label="Home" active={page === 'Home' && !currentDetail} onClick={() => onOpenPage('Home')} />
        <NavItem icon="search" label="Search" active={page === 'Search'} onClick={() => onOpenPage('Search')} />
        <NavItem icon="library" label="Your Library" active={page === 'Your Library' || Boolean(currentDetail)} onClick={() => onOpenPage('Your Library')} />
      </nav>
      <div className="library-heading">
        <span className="eyebrow">Your collection</span>
        <button className="icon-button small-button" aria-label="Create playlist" onClick={onCreatePlaylist}>
          <Icon name="plus" size={17} />
        </button>
      </div>
      <div className="playlist-list">
        {displayPlaylists.map((playlist, index) => (
          <button
            className={`playlist-link ${playlistPage === playlist.key ? 'selected-playlist' : ''}`}
            key={playlist.key}
            onClick={() => onOpenPlaylist(playlist.key)}
          >
            <span className={`playlist-mark mark-${(index % 3) + 1}`}>{playlist.name.slice(0, 1)}</span>
            <span>{playlist.name}</span>
          </button>
        ))}
      </div>
      <div className="sidebar-footnote">
        <span className="status-dot" />
        {statusLabel}
      </div>
    </aside>
  )
}
