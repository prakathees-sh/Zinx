import { useEffect, useState } from 'react'
import type { CSSProperties, FormEvent } from 'react'
import type { MockAlbum } from '../../library/mockData'
import type { LocalPlaylistRecord, Track } from '../../library/types'
import type { AggregatedAlbum, AggregatedArtist, LibraryFilter, LibrarySortMode, NavigationDetail } from '../../library/libraryBrowse.cjs'
import type { PlaybackContext } from '../../library/queue.cjs'
import { activateTrackClick } from '../../library/searchExperience.cjs'
import type { DisplayPlaylist, QualifiedAlbumEntry } from '../types'
import { albumPalette, formatTime } from '../utils/format'
import { LibraryStatePanel } from './LibraryStatePanel'
import { Cover, EmptyState, PageIntro } from './Primitives'
import { TrackTable } from './TrackTable'

export function LibraryView({
  desktop,
  pageTitle,
  libraryFilter,
  currentDetail,
  sort,
  needsLibraryPanel,
  libraryViewState,
  libraryNotice,
  libraryError,
  pending,
  showCreatePlaylist,
  setShowCreatePlaylist,
  currentAlbumEntry,
  currentArtistEntry,
  currentArtistAlbums,
  currentPlaylist,
  currentPlaylistTrackItems,
  sortedAllTracks,
  sortedLikedTracks,
  sortedAlbums,
  sortedArtists,
  sortedPlaylists,
  activeAlbums,
  selectedTrackKey,
  playing,
  likedKeySet,
  localPlaylists,
  onSortChange,
  onOpenLibraryFilter,
  onOpenAlbum,
  onOpenArtist,
  onOpenPlaylist,
  onRescanFolders,
  onAddFolder,
  onRetry,
  onPlayTrack,
  onPlayContextTracks,
  onPlayAlbum,
  onQueue,
  onPlayNext,
  onToggleLike,
  onCreatePlaylist,
  onRenamePlaylist,
  onDeletePlaylist,
  onAddToPlaylist,
  onRemoveFromPlaylist,
  onReorderPlaylistTrack,
}: {
  desktop: boolean
  pageTitle: string
  libraryFilter: LibraryFilter
  currentDetail: NavigationDetail | null
  sort: LibrarySortMode
  needsLibraryPanel: boolean
  libraryViewState: 'loading' | 'failed' | 'empty' | 'populated' | 'partial'
  libraryNotice: string
  libraryError: string
  pending: boolean
  showCreatePlaylist: boolean
  setShowCreatePlaylist: (open: boolean) => void
  currentAlbumEntry: AggregatedAlbum | null
  currentArtistEntry: AggregatedArtist | null
  currentArtistAlbums: AggregatedAlbum[]
  currentPlaylist: DisplayPlaylist | undefined
  currentPlaylistTrackItems: Array<{ key: string; index: number; track: Track | null; ref: { sourceId: string; id: string } | null }>
  sortedAllTracks: Track[]
  sortedLikedTracks: Track[]
  sortedAlbums: AggregatedAlbum[]
  sortedArtists: AggregatedArtist[]
  sortedPlaylists: DisplayPlaylist[]
  activeAlbums: QualifiedAlbumEntry['album'][]
  selectedTrackKey?: string
  playing: boolean
  likedKeySet: Set<string>
  localPlaylists?: LocalPlaylistRecord[]
  onSortChange: (sort: LibrarySortMode) => void
  onOpenLibraryFilter: (filter: LibraryFilter) => void
  onOpenAlbum: (key: string) => void
  onOpenArtist: (key: string) => void
  onOpenPlaylist: (key: string) => void
  onRescanFolders: () => void
  onAddFolder: () => void
  onRetry: () => void
  onPlayTrack: (track: Track, contextTracks: Track[], context: PlaybackContext) => void
  onPlayContextTracks: (contextTracks: Track[], context: PlaybackContext, shouldShuffle: boolean) => void
  onPlayAlbum: (albumKey: string, shouldShuffle: boolean) => void
  onQueue: (track: Track) => void
  onPlayNext?: (track: Track) => void
  onToggleLike: (track: Track) => void
  onCreatePlaylist: (name: string, description?: string) => Promise<boolean>
  onRenamePlaylist: (playlistId: string, name: string, description?: string) => Promise<boolean>
  onDeletePlaylist: (playlistId: string) => Promise<boolean>
  onAddToPlaylist?: (playlistId: string, track: Track) => void
  onRemoveFromPlaylist: (playlistId: string, trackRef: { sourceId: string; id: string }) => void
  onReorderPlaylistTrack: (playlistId: string, fromIndex: number, toIndex: number) => void
}) {
  const [newPlaylistName, setNewPlaylistName] = useState('')
  const [newPlaylistDescription, setNewPlaylistDescription] = useState('')
  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null)
  const [editingPlaylistName, setEditingPlaylistName] = useState('')
  const [editingPlaylistDescription, setEditingPlaylistDescription] = useState('')
  const [confirmDeletePlaylistId, setConfirmDeletePlaylistId] = useState<string | null>(null)

  const clearPlaylistUiState = () => {
    setEditingPlaylistId(null)
    setEditingPlaylistName('')
    setEditingPlaylistDescription('')
    setConfirmDeletePlaylistId(null)
  }

  useEffect(() => {
    clearPlaylistUiState()
  }, [currentDetail?.kind, currentDetail?.key, libraryFilter])

  const playingKey = playing ? selectedTrackKey : undefined
  const subtitle = currentPlaylist?.description
    ?? (currentAlbumEntry
      ? `${currentAlbumEntry.albumArtist}${currentAlbumEntry.year ? ` · ${currentAlbumEntry.year}` : ''} · ${currentAlbumEntry.trackCount} track${currentAlbumEntry.trackCount === 1 ? '' : 's'}`
      : currentArtistEntry
        ? `${currentArtistEntry.albumCount} album${currentArtistEntry.albumCount === 1 ? '' : 's'} · ${currentArtistEntry.trackCount} track${currentArtistEntry.trackCount === 1 ? '' : 's'}`
        : 'Your saved albums, artists, liked songs, and playlists in one place.')

  async function handleCreateSubmit(event: FormEvent) {
    event.preventDefault()
    const ok = await onCreatePlaylist(newPlaylistName, newPlaylistDescription.trim() || undefined)
    if (ok) {
      setNewPlaylistName('')
      setNewPlaylistDescription('')
      setShowCreatePlaylist(false)
    }
  }

  async function handleRenameSubmit(playlistId: string, event: FormEvent) {
    event.preventDefault()
    const ok = await onRenamePlaylist(playlistId, editingPlaylistName, editingPlaylistDescription.trim() || undefined)
    if (ok) clearPlaylistUiState()
  }

  async function handleConfirmDelete(playlistId: string) {
    const ok = await onDeletePlaylist(playlistId)
    if (ok) setConfirmDeletePlaylistId(null)
  }

  const playablePlaylistTracks = currentPlaylistTrackItems
    .map((item) => item.track)
    .filter((item): item is Track => Boolean(item))

  return (
    <>
      <PageIntro kicker="KEPT CLOSE" title={pageTitle} subtitle={subtitle} />
      <div className="library-toolbar">
        <div className="filter-chips">
          {(['All', 'Albums', 'Playlists', 'Artists', 'Liked'] as const).map((filter) => (
            <button
              className={`chip ${libraryFilter === filter && !currentDetail ? 'chip-active' : ''}`}
              aria-pressed={libraryFilter === filter && !currentDetail}
              key={filter}
              onClick={() => onOpenLibraryFilter(filter)}
            >
              {filter}
            </button>
          ))}
        </div>
        <div className="library-actions">
          <label className="sort-select">
            <span>Sort</span>
            <select value={sort} onChange={(event) => onSortChange(event.target.value as LibrarySortMode)}>
              <option>Recently added</option>
              <option>Alphabetical</option>
              <option>Release year</option>
              <option>Track count</option>
            </select>
          </label>
          {desktop && (
            <>
              <button className="chip" onClick={() => { onOpenLibraryFilter('Playlists'); setShowCreatePlaylist(!showCreatePlaylist) }}>New playlist</button>
              <button className="chip" disabled={pending} onClick={onRescanFolders}>Rescan folders</button>
              <button className="chip chip-active" disabled={pending} onClick={onAddFolder}>Add folder</button>
            </>
          )}
        </div>
      </div>

      {desktop && showCreatePlaylist && (
        <form className="playlist-form" onSubmit={handleCreateSubmit} aria-label="Create playlist">
          <input aria-label="New playlist name" value={newPlaylistName} onChange={(event) => setNewPlaylistName(event.target.value)} maxLength={120} placeholder="Playlist name" />
          <input aria-label="New playlist description" value={newPlaylistDescription} onChange={(event) => setNewPlaylistDescription(event.target.value)} maxLength={500} placeholder="Description (optional)" />
          <button className="chip chip-active" type="submit" disabled={!newPlaylistName.trim()}>Create</button>
          <button className="chip" type="button" onClick={() => { setShowCreatePlaylist(false); setNewPlaylistName(''); setNewPlaylistDescription('') }}>Cancel</button>
        </form>
      )}

      {needsLibraryPanel ? (
        <LibraryStatePanel state={libraryViewState} notice={libraryNotice} error={libraryError} pending={pending} onRetry={onRetry} onAdd={onAddFolder} />
      ) : currentAlbumEntry ? (
        <section className="section-block detail-view" aria-label={`Album details for ${currentAlbumEntry.album.title}`}>
          <div className="detail-header">
            <Cover album={currentAlbumEntry.album} large />
            <div className="detail-meta">
              <p className="kicker">ALBUM</p>
              <h2>{currentAlbumEntry.album.title}</h2>
              <p>{currentAlbumEntry.albumArtist}{currentAlbumEntry.year ? ` · ${currentAlbumEntry.year}` : ''} · {currentAlbumEntry.trackCount} track{currentAlbumEntry.trackCount === 1 ? '' : 's'}</p>
              <div className="playlist-detail-actions">
                <button className="chip chip-active" type="button" disabled={!currentAlbumEntry.tracks.length} onClick={() => onPlayAlbum(currentAlbumEntry.key, false)}>Play</button>
                <button className="chip" type="button" disabled={!currentAlbumEntry.tracks.length} onClick={() => onPlayAlbum(currentAlbumEntry.key, true)}>Shuffle</button>
              </div>
            </div>
          </div>
          <TrackTable
            items={currentAlbumEntry.tracks}
            selected={selectedTrackKey}
            playing={playingKey}
            onPlay={(track) => onPlayTrack(track, currentAlbumEntry.tracks, { type: 'album', id: currentAlbumEntry.key, label: currentAlbumEntry.album.title })}
            onQueue={onQueue}
            onPlayNext={onPlayNext}
            likedKeys={likedKeySet}
            onToggleLike={onToggleLike}
            playlists={localPlaylists}
            onAddToPlaylist={onAddToPlaylist}
          />
        </section>
      ) : currentArtistEntry ? (
        <section className="section-block detail-view" aria-label={`Artist details for ${currentArtistEntry.artist.name}`}>
          <div className="detail-header">
            <span className="artist-avatar artist-avatar-large" style={{ '--cover': albumPalette(currentArtistEntry.key) } as CSSProperties}>
              {currentArtistEntry.artist.name.slice(0, 1)}
            </span>
            <div className="detail-meta">
              <p className="kicker">ARTIST</p>
              <h2>{currentArtistEntry.artist.name}</h2>
              <p>{currentArtistEntry.albumCount} album{currentArtistEntry.albumCount === 1 ? '' : 's'} · {currentArtistEntry.trackCount} track{currentArtistEntry.trackCount === 1 ? '' : 's'}</p>
              <div className="playlist-detail-actions">
                <button className="chip chip-active" type="button" disabled={!currentArtistEntry.tracks.length} onClick={() => onPlayContextTracks(currentArtistEntry.tracks, { type: 'artist', id: currentArtistEntry.key, label: currentArtistEntry.artist.name }, false)}>Play</button>
                <button className="chip" type="button" disabled={!currentArtistEntry.tracks.length} onClick={() => onPlayContextTracks(currentArtistEntry.tracks, { type: 'artist', id: currentArtistEntry.key, label: currentArtistEntry.artist.name }, true)}>Shuffle</button>
              </div>
            </div>
          </div>
          {currentArtistAlbums.length > 0 && (
            <div className="detail-subsection">
              <div className="section-heading"><div><p className="kicker">DISCOGRAPHY</p><h2>Albums</h2></div></div>
              <div className="album-grid">
                {currentArtistAlbums.map((entry) => (
                  <button className="album-card" key={entry.key} onClick={() => onOpenAlbum(entry.key)}>
                    <Cover album={entry.album} />
                    <strong>{entry.album.title}</strong>
                    <small>{entry.year ? `${entry.year} · ` : ''}{entry.trackCount} track{entry.trackCount === 1 ? '' : 's'}</small>
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="detail-subsection">
            <div className="section-heading"><div><p className="kicker">TRACKS</p><h2>All songs</h2></div></div>
            <TrackTable
              items={currentArtistEntry.tracks}
              selected={selectedTrackKey}
              playing={playingKey}
              onPlay={(track) => onPlayTrack(track, currentArtistEntry.tracks, { type: 'artist', id: currentArtistEntry.key, label: currentArtistEntry.artist.name })}
              onQueue={onQueue}
              onPlayNext={onPlayNext}
              likedKeys={likedKeySet}
              onToggleLike={onToggleLike}
              playlists={localPlaylists}
              onAddToPlaylist={onAddToPlaylist}
            />
          </div>
        </section>
      ) : currentPlaylist ? (
        <section className="section-block">
          <div className="playlist-detail-actions">
            <button className="chip chip-active" type="button" disabled={!playablePlaylistTracks.length} onClick={() => onPlayContextTracks(playablePlaylistTracks, { type: 'playlist', id: currentPlaylist.key, label: currentPlaylist.name }, false)}>Play</button>
            <button className="chip" type="button" disabled={!playablePlaylistTracks.length} onClick={() => onPlayContextTracks(playablePlaylistTracks, { type: 'playlist', id: currentPlaylist.key, label: currentPlaylist.name }, true)}>Shuffle</button>
            {desktop && currentPlaylist.rawPlaylist && (
              editingPlaylistId === currentPlaylist.id ? (
                <form className="playlist-form" onSubmit={(event) => handleRenameSubmit(currentPlaylist.id, event)} aria-label="Rename playlist">
                  <input aria-label="Playlist name" value={editingPlaylistName} onChange={(event) => setEditingPlaylistName(event.target.value)} maxLength={120} />
                  <input aria-label="Playlist description" value={editingPlaylistDescription} onChange={(event) => setEditingPlaylistDescription(event.target.value)} maxLength={500} placeholder="Description (optional)" />
                  <button className="chip chip-active" type="submit" disabled={!editingPlaylistName.trim()}>Save</button>
                  <button className="chip" type="button" onClick={clearPlaylistUiState}>Cancel</button>
                </form>
              ) : confirmDeletePlaylistId === currentPlaylist.id ? (
                <div className="playlist-form" role="group" aria-label="Confirm playlist deletion">
                  <span>Delete “{currentPlaylist.name}”?</span>
                  <button className="folder-action folder-action-danger" type="button" onClick={() => handleConfirmDelete(currentPlaylist.id)}>Confirm delete</button>
                  <button className="folder-action" type="button" onClick={() => setConfirmDeletePlaylistId(null)}>Cancel</button>
                </div>
              ) : (
                <>
                  <button className="chip" type="button" onClick={() => { setEditingPlaylistId(currentPlaylist.id); setEditingPlaylistName(currentPlaylist.name); setEditingPlaylistDescription(currentPlaylist.description ?? '') }}>Rename</button>
                  <button className="folder-action folder-action-danger" type="button" onClick={() => setConfirmDeletePlaylistId(currentPlaylist.id)}>Delete playlist</button>
                </>
              )
            )}
          </div>
          {currentPlaylistTrackItems.length ? (
            <div className="track-table" role="group" aria-label={`${currentPlaylist.name} tracks`}>
              {currentPlaylistTrackItems.map((entry) => {
                if (!entry.track) {
                  return (
                    <div className="playlist-missing-row" key={`${entry.key}-${entry.index}`}>
                      <span>Unavailable track ({entry.ref?.id.slice(0, 8) ?? 'missing'})</span>
                      {desktop && entry.ref && (
                        <button className="folder-action" type="button" aria-label="Remove unavailable track from playlist" onClick={() => onRemoveFromPlaylist(currentPlaylist.id, entry.ref!)}>
                          Remove
                        </button>
                      )}
                    </div>
                  )
                }
                const track = entry.track
                const isSelected = selectedTrackKey === entry.key
                const isPlaying = playing && isSelected
                const artistNames = track.artists.map((artist) => artist.name).filter(Boolean).join(', ')
                return (
                  <div className={`playlist-track-item ${isSelected ? 'track-selected' : ''} ${isPlaying ? 'track-playing' : ''}`} key={`${entry.key}-${entry.index}`}>
                    <button
                      className="track-row"
                      aria-label={`${track.title}${artistNames ? `, by ${artistNames}` : ''}`}
                      aria-pressed={isSelected}
                      onClick={(event) => activateTrackClick(event.detail, track, (picked) => onPlayTrack(picked, playablePlaylistTracks, { type: 'playlist', id: currentPlaylist.key, label: currentPlaylist.name }))}
                    >
                      <span className="track-number">
                        {isPlaying ? <span className="playing-bars" aria-hidden="true"><i /><i /><i /></span> : String(entry.index + 1).padStart(2, '0')}
                      </span>
                      <span className="track-main">
                        <Cover album={track.album as MockAlbum} mini />
                        <span><strong>{track.title}</strong><small>{artistNames}</small></span>
                      </span>
                      <span className="track-album-name">{track.album?.title}</span>
                      <span className="track-duration">{formatTime(Math.floor(track.durationMs / 1000))}</span>
                    </button>
                    {onPlayNext && (
                      <button className="folder-action" type="button" aria-label={`Play ${track.title} next`} onClick={() => onPlayNext(track)}>Next</button>
                    )}
                    <button className="folder-action" type="button" aria-label={`Add ${track.title} to queue`} onClick={() => onQueue(track)}>+ Queue</button>
                    {desktop && entry.ref && (
                      <div className="playlist-track-controls">
                        <button className="folder-action" type="button" disabled={entry.index === 0} aria-label={`Move ${track.title} up`} onClick={() => onReorderPlaylistTrack(currentPlaylist.id, entry.index, entry.index - 1)}>Up</button>
                        <button className="folder-action" type="button" disabled={entry.index === currentPlaylistTrackItems.length - 1} aria-label={`Move ${track.title} down`} onClick={() => onReorderPlaylistTrack(currentPlaylist.id, entry.index, entry.index + 1)}>Down</button>
                        <button className="folder-action" type="button" aria-label={`Remove ${track.title} from ${currentPlaylist.name}`} onClick={() => onRemoveFromPlaylist(currentPlaylist.id, entry.ref!)}>Remove</button>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          ) : (
            <EmptyState title="This playlist is empty" copy="Add tracks from your library or search results to start building it." />
          )}
        </section>
      ) : libraryFilter === 'Playlists' ? (
        sortedPlaylists.length ? (
          <div className="album-grid library-albums">
            {sortedPlaylists.map((item, i) => (
              <button className="album-card" key={item.key} onClick={() => onOpenPlaylist(item.key)}>
                <Cover album={activeAlbums[i % Math.max(1, activeAlbums.length)]} />
                <strong>{item.name}</strong>
                <small>Playlist · {item.trackKeys.length} track{item.trackKeys.length === 1 ? '' : 's'}</small>
              </button>
            ))}
          </div>
        ) : (
          <EmptyState title="No playlists yet" copy="Create a local playlist to organize your tracks." actionLabel={desktop ? 'New Playlist' : undefined} onAction={desktop ? () => setShowCreatePlaylist(true) : undefined} />
        )
      ) : libraryFilter === 'Liked' ? (
        sortedLikedTracks.length ? (
          <>
            <div className="playlist-detail-actions">
              <button className="chip chip-active" type="button" onClick={() => onPlayContextTracks(sortedLikedTracks, { type: 'liked', label: 'Liked tracks' }, false)}>Play</button>
              <button className="chip" type="button" onClick={() => onPlayContextTracks(sortedLikedTracks, { type: 'liked', label: 'Liked tracks' }, true)}>Shuffle</button>
            </div>
            <TrackTable
              items={sortedLikedTracks}
              selected={selectedTrackKey}
              playing={playingKey}
              onPlay={(track) => onPlayTrack(track, sortedLikedTracks, { type: 'liked', label: 'Liked tracks' })}
              onQueue={onQueue}
              onPlayNext={onPlayNext}
              likedKeys={likedKeySet}
              onToggleLike={onToggleLike}
              playlists={localPlaylists}
              onAddToPlaylist={onAddToPlaylist}
            />
          </>
        ) : (
          <EmptyState title="No liked tracks yet" copy="Tap the heart icon on any track to save it here." />
        )
      ) : libraryFilter === 'Artists' ? (
        sortedArtists.length ? (
          <div className="album-grid library-albums">
            {sortedArtists.map((entry) => (
              <button className="album-card artist-card" key={entry.key} onClick={() => onOpenArtist(entry.key)}>
                <span className="artist-avatar" style={{ '--cover': albumPalette(entry.key) } as CSSProperties}>
                  {entry.artist.name.slice(0, 1)}
                </span>
                <strong>{entry.artist.name}</strong>
                <small>{entry.trackCount} track{entry.trackCount === 1 ? '' : 's'} · {entry.albumCount} album{entry.albumCount === 1 ? '' : 's'}</small>
              </button>
            ))}
          </div>
        ) : (
          <EmptyState title="No artists yet" copy="Add a music folder to browse artists in your library." />
        )
      ) : libraryFilter === 'Albums' ? (
        sortedAlbums.length ? (
          <div className="album-grid library-albums">
            {sortedAlbums.map((entry) => (
              <button className="album-card" key={entry.key} onClick={() => onOpenAlbum(entry.key)}>
                <Cover album={entry.album} />
                <strong>{entry.album.title}</strong>
                <small>{entry.albumArtist}{entry.year ? ` · ${entry.year}` : ''} · {entry.trackCount} track{entry.trackCount === 1 ? '' : 's'}</small>
              </button>
            ))}
          </div>
        ) : (
          <EmptyState title="No albums yet" copy="Add a music folder to browse albums in your library." />
        )
      ) : sortedAllTracks.length ? (
        <TrackTable
          items={sortedAllTracks}
          selected={selectedTrackKey}
          playing={playingKey}
          onPlay={(track) => onPlayTrack(track, sortedAllTracks, { type: 'library', label: 'Library' })}
          onQueue={onQueue}
          onPlayNext={onPlayNext}
          likedKeys={likedKeySet}
          onToggleLike={onToggleLike}
          playlists={localPlaylists}
          onAddToPlaylist={onAddToPlaylist}
        />
      ) : (
        <EmptyState title="Your library is empty" copy="Add a music folder to bring in your local tracks." actionLabel="Add Music Folder" onAction={onAddFolder} />
      )}
    </>
  )
}
