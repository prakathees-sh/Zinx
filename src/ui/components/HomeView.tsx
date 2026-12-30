import type { Track } from '../../library/types'
import type { LibraryFilter } from '../../library/libraryBrowse.cjs'
import { getTrackIdentityKey } from '../../library/rendererIdentity.cjs'
import type { DisplayPlaylist, QualifiedAlbumEntry } from '../types'
import { AlbumSection } from './AlbumSection'
import { Icon } from './Icon'
import { LibraryStatePanel } from './LibraryStatePanel'
import { Cover, PageIntro } from './Primitives'

export function HomeView({
  needsLibraryPanel,
  libraryViewState,
  libraryNotice,
  libraryError,
  pending,
  likedCount,
  recent,
  activeTracks,
  recentAlbumEntries,
  activeAlbumEntries,
  activeAlbums,
  displayPlaylists,
  onRetry,
  onAddFolder,
  onOpenLibraryFilter,
  onOpenAlbum,
  onOpenPlaylist,
  onPlayLibraryTrack,
}: {
  needsLibraryPanel: boolean
  libraryViewState: 'loading' | 'failed' | 'empty' | 'populated' | 'partial'
  libraryNotice: string
  libraryError: string
  pending: boolean
  likedCount: number
  recent: string[]
  activeTracks: Track[]
  recentAlbumEntries: QualifiedAlbumEntry[]
  activeAlbumEntries: QualifiedAlbumEntry[]
  activeAlbums: QualifiedAlbumEntry['album'][]
  displayPlaylists: DisplayPlaylist[]
  onRetry: () => void
  onAddFolder: () => void
  onOpenLibraryFilter: (filter: LibraryFilter) => void
  onOpenAlbum: (key: string) => void
  onOpenPlaylist: (key: string) => void
  onPlayLibraryTrack: (track: Track) => void
}) {
  if (needsLibraryPanel) {
    return (
      <>
        <PageIntro kicker="YOUR LOCAL LIBRARY" title="Your music starts here" subtitle="Choose a folder to add the music stored on this device." />
        <LibraryStatePanel state={libraryViewState} notice={libraryNotice} error={libraryError} pending={pending} onRetry={onRetry} onAdd={onAddFolder} />
      </>
    )
  }

  return (
    <>
      <section className="welcome-block">
        <div className="welcome-copy">
          <p className="kicker">YOUR SOUND, YOUR SPACE</p>
          <h1>Good evening</h1>
          <p className="welcome-subtitle">A quieter place for all the things you listen to.</p>
        </div>
        <div className="welcome-art">
          <div className="art-orbit orbit-one" />
          <div className="art-orbit orbit-two" />
          <div className="art-core"><span>Z</span></div>
          <div className="art-glint glint-one" />
          <div className="art-glint glint-two" />
        </div>
      </section>

      <section className="quick-grid" aria-label="Your library shortcuts">
        {[
          ['Liked tracks', `${likedCount} saved songs`, 'liked'],
          ['Recently played', recent.length ? `${recent.length} recent track${recent.length === 1 ? '' : 's'}` : 'Pick up where you left off', 'recent'],
          ['Made for you', 'A mix from your collection', 'mix'],
        ].map(([title, sub, kind]) => (
          <button
            className={`quick-card quick-${kind}`}
            key={title}
            onClick={() => {
              if (kind === 'liked') {
                onOpenLibraryFilter('Liked')
              } else {
                const target = activeTracks.find((t) => getTrackIdentityKey(t) === recent[0]) ?? activeTracks[0]
                if (target) onPlayLibraryTrack(target)
              }
            }}
          >
            <span className="quick-art">{kind === 'liked' ? <Icon name="heart" size={21} /> : kind === 'recent' ? <Icon name="clock" size={21} /> : <span className="quick-spark">✳</span>}</span>
            <span className="quick-copy"><strong>{title}</strong><small>{sub}</small></span>
            <span className="quick-play"><Icon name="play" size={17} /></span>
          </button>
        ))}
      </section>

      {recentAlbumEntries.length > 0 && (
        <AlbumSection title="Recently played" subtitle="BACK IN YOUR ROTATION" items={recentAlbumEntries} onAlbum={(entry) => onOpenAlbum(entry.key)} onSeeAll={() => onOpenLibraryFilter('All')} />
      )}
      <AlbumSection title="Made for your library" subtitle="A PLACE TO BEGIN" items={activeAlbumEntries.slice(0, 4)} onAlbum={(entry) => onOpenAlbum(entry.key)} onSeeAll={() => onOpenLibraryFilter('Albums')} />

      {displayPlaylists.length > 0 && (
        <section className="section-block">
          <div className="section-heading">
            <div><p className="kicker">YOUR MIXES</p><h2>Playlists</h2></div>
            <button className="text-button" onClick={() => onOpenLibraryFilter('Playlists')}>See all <Icon name="chevron" size={15} /></button>
          </div>
          <div className="album-grid">
            {displayPlaylists.map((item, i) => (
              <button className="album-card" key={item.key} onClick={() => onOpenPlaylist(item.key)}>
                <Cover album={activeAlbums[i % Math.max(1, activeAlbums.length)]} />
                <strong>{item.name}</strong>
                <small>{item.description ?? `${item.trackKeys.length} track${item.trackKeys.length === 1 ? '' : 's'}`}</small>
              </button>
            ))}
          </div>
        </section>
      )}
    </>
  )
}
