import type { MockAlbum } from '../../library/mockData'
import type { Track } from '../../library/types'
import type { QueueState } from '../../library/queue.cjs'
import { getTrackIdentityKey } from '../../library/rendererIdentity.cjs'
import { Icon } from './Icon'
import { Cover, EmptyState } from './Primitives'

export function NowPlayingPanel({
  selected,
  selectedAlbum,
  isSelectedLiked,
  queue,
  upcomingTracks,
  onClose,
  onToggleLike,
  onStepQueueTo,
  onReorderQueue,
  onRemoveFromQueue,
  onClearQueue,
}: {
  selected: Track | null
  selectedAlbum: MockAlbum
  isSelectedLiked: boolean
  queue: QueueState
  upcomingTracks: Track[]
  onClose: () => void
  onToggleLike: (track: Track) => void
  onStepQueueTo: (index: number, track: Track) => void
  onReorderQueue: (fromIndex: number, toIndex: number) => void
  onRemoveFromQueue: (trackKey: string) => void
  onClearQueue: () => void
}) {
  return (
    <aside className="now-playing-panel" aria-label="Now playing and up next queue">
      <div className="panel-heading">
        <span className="eyebrow">Now playing</span>
        <button className="icon-button" aria-label="Close now playing panel" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      {selected ? (
        <>
          <div className="panel-art"><Cover album={selectedAlbum} large /></div>
          <div className="panel-track">
            <div>
              <h2>{selected.title}</h2>
              <p>{selected.artists.map((a) => a.name).join(', ')}</p>
            </div>
            <button
              className={`icon-button ${isSelectedLiked ? 'is-active' : ''}`}
              aria-label={isSelectedLiked ? 'Unlike track' : 'Like track'}
              aria-pressed={isSelectedLiked}
              onClick={() => onToggleLike(selected)}
            >
              <Icon name="heart" />
            </button>
          </div>
          <div className="panel-album">
            <p className="kicker">FROM THE ALBUM</p>
            <div className="panel-album-row">
              <Cover album={selectedAlbum} />
              <div>
                <strong>{selectedAlbum.title}</strong>
                <small>{selectedAlbum.releaseDate} · Album</small>
              </div>
            </div>
          </div>
          <div className="panel-message">
            <Icon name="music" size={18} />
            <span>{queue.context ? `Playing from ${queue.context.label}` : 'Playing from your local collection'}</span>
          </div>
        </>
      ) : (
        <EmptyState title="Nothing playing" copy="Choose a track to get started." />
      )}

      <section className="up-next-section" aria-label="Up next queue">
        <div className="panel-heading">
          <span className="eyebrow">Up next ({upcomingTracks.length})</span>
          {queue.items.length > 0 && (
            <button className="folder-action" type="button" onClick={onClearQueue}>Clear queue</button>
          )}
        </div>
        {upcomingTracks.length ? (
          <div className="up-next-list" role="list">
            {upcomingTracks.map((track, offset) => {
              const queueIndex = queue.currentIndex + 1 + offset
              const trackKey = getTrackIdentityKey(track)
              const artistNames = track.artists.map((a) => a.name).filter(Boolean).join(', ')
              return (
                <div className="up-next-row" role="listitem" key={trackKey}>
                  <button
                    className="up-next-main"
                    type="button"
                    onClick={() => onStepQueueTo(queueIndex, track)}
                    aria-label={`Play ${track.title} next`}
                  >
                    <Cover album={track.album as MockAlbum} mini />
                    <span><strong>{track.title}</strong><small>{artistNames}</small></span>
                  </button>
                  <div className="up-next-controls">
                    <button className="folder-action" type="button" disabled={offset === 0} aria-label={`Move ${track.title} up in queue`} onClick={() => onReorderQueue(queueIndex, queueIndex - 1)}>↑</button>
                    <button className="folder-action" type="button" disabled={offset === upcomingTracks.length - 1} aria-label={`Move ${track.title} down in queue`} onClick={() => onReorderQueue(queueIndex, queueIndex + 1)}>↓</button>
                    <button className="folder-action" type="button" aria-label={`Remove ${track.title} from queue`} onClick={() => onRemoveFromQueue(trackKey)}>×</button>
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <p className="up-next-empty">Queue is empty. Add tracks with + Queue or start playing an album or playlist.</p>
        )}
      </section>
    </aside>
  )
}
