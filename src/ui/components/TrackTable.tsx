import type { MockAlbum } from '../../library/mockData'
import type { LocalPlaylistRecord, Track } from '../../library/types'
import { activateTrackClick } from '../../library/searchExperience.cjs'
import { getTrackIdentityKey } from '../../library/rendererIdentity.cjs'
import { formatTime } from '../utils/format'
import { Icon } from './Icon'
import { Cover } from './Primitives'

export function TrackTable({
  items,
  selected,
  playing,
  onPlay,
  onQueue,
  onPlayNext,
  likedKeys,
  onToggleLike,
  playlists,
  onAddToPlaylist,
}: {
  items: Track[]
  selected?: string
  playing?: string
  onPlay: (track: Track) => void
  onQueue?: (track: Track) => void
  onPlayNext?: (track: Track) => void
  likedKeys?: Set<string>
  onToggleLike?: (track: Track) => void
  playlists?: LocalPlaylistRecord[]
  onAddToPlaylist?: (playlistId: string, track: Track) => void
}) {
  return (
    <div className="track-table" role="group" aria-label="Track list">
      {items.map((track, index) => {
        const trackKey = getTrackIdentityKey(track)
        const isSelected = selected === trackKey
        const isPlaying = playing === trackKey
        const isLiked = Boolean(likedKeys?.has(trackKey))
        const artistNames = track.artists.map((artist) => artist.name).filter(Boolean).join(', ')
        const accessibleLabel = [
          track.title,
          artistNames && `by ${artistNames}`,
          track.album?.title && `from ${track.album.title}`,
          isSelected && 'Selected',
          isPlaying && 'Currently playing',
        ].filter(Boolean).join(', ')
        return (
          <div className="track-row-wrap" key={trackKey}>
            <button
              className={`track-row ${isSelected ? 'track-selected' : ''} ${isPlaying ? 'track-playing' : ''}`}
              aria-label={accessibleLabel}
              aria-pressed={isSelected}
              aria-current={isPlaying ? 'true' : undefined}
              onClick={(event) => activateTrackClick(event.detail, track, onPlay)}
            >
              <span className="track-number">
                {isPlaying ? <span className="playing-bars" aria-hidden="true"><i /><i /><i /></span> : String(index + 1).padStart(2, '0')}
              </span>
              <span className="track-main">
                <Cover album={track.album as MockAlbum} mini />
                <span><strong>{track.title}</strong><small>{artistNames}</small></span>
              </span>
              <span className="track-album-name">{track.album?.title}</span>
              <span className="track-duration">{formatTime(Math.floor(track.durationMs / 1000))}</span>
            </button>
            {onToggleLike && (
              <button
                className={`icon-button track-like-button ${isLiked ? 'is-active' : ''}`}
                type="button"
                aria-label={isLiked ? `Unlike ${track.title}` : `Like ${track.title}`}
                aria-pressed={isLiked}
                onClick={() => onToggleLike(track)}
              >
                <Icon name="heart" size={15} />
              </button>
            )}
            {onPlayNext && (
              <button className="folder-action" type="button" aria-label={`Play ${track.title} next`} onClick={() => onPlayNext(track)}>
                Next
              </button>
            )}
            {onQueue && (
              <button className="folder-action" type="button" aria-label={`Add ${track.title} to queue`} onClick={() => onQueue(track)}>
                + Queue
              </button>
            )}
            {playlists && playlists.length > 0 && onAddToPlaylist && (
              <select
                className="playlist-add-select"
                aria-label={`Add ${track.title} to playlist`}
                value=""
                onChange={(event) => { if (event.target.value) onAddToPlaylist(event.target.value, track) }}
              >
                <option value="">+ Playlist</option>
                {playlists.map((playlist) => <option key={playlist.id} value={playlist.id}>{playlist.name}</option>)}
              </select>
            )}
          </div>
        )
      })}
    </div>
  )
}
