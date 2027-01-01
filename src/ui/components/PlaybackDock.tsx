import type { CSSProperties } from 'react'
import type { MockAlbum } from '../../library/mockData'
import type { Track } from '../../library/types'
import { formatTime } from '../utils/format'
import { Icon } from './Icon'
import { Cover } from './Primitives'

export function PlaybackDock({
  selected,
  selectedAlbum,
  isSelectedLiked,
  playing,
  progress,
  duration,
  volume,
  muted,
  shuffle,
  repeat,
  panelOpen,
  onToggleLike,
  onToggleShuffle,
  onStepTrack,
  onTogglePlayback,
  onCycleRepeat,
  onSeek,
  onTogglePanel,
  onToggleMute,
  onVolumeChange,
}: {
  selected: Track | null
  selectedAlbum: MockAlbum
  isSelectedLiked: boolean
  playing: boolean
  progress: number
  duration: number
  volume: number
  muted: boolean
  shuffle: boolean
  repeat: 0 | 1 | 2
  panelOpen: boolean
  onToggleLike: (track: Track) => void
  onToggleShuffle: () => void
  onStepTrack: (direction: number) => void
  onTogglePlayback: () => void
  onCycleRepeat: () => void
  onSeek: (position: number) => void
  onTogglePanel: () => void
  onToggleMute: () => void
  onVolumeChange: (volume: number) => void
}) {
  const safeDuration = Math.max(1, duration)
  const progressPercent = duration > 0 ? Math.min(100, Math.max(0, (progress / duration) * 100)) : 0
  const artistNames = selected?.artists.map((a) => a.name).filter(Boolean).join(', ')
  const providerName = selected?.sourceId === 'audius' ? 'Audius' : selected?.sourceId === 'spotify' ? 'Spotify' : selected?.sourceId === 'deezer' ? 'Deezer' : null
  const subtitle = selected
    ? [providerName, artistNames, selected.album?.title].filter(Boolean).join(' · ')
    : 'Your music will show up here'

  return (
    <footer className="playback-dock" aria-label="Playback controls">
      <div className="track-summary">
        <button
          className="dock-art-trigger"
          type="button"
          onClick={onTogglePanel}
          aria-label={panelOpen ? 'Hide now playing panel' : 'Open now playing panel'}
        >
          {selected ? <Cover album={selectedAlbum} mini /> : <div className="mini-art"><Icon name="music" size={19} /></div>}
        </button>
        <div className="track-copy">
          <strong>{selected?.title ?? 'No track selected'}</strong>
          <span>{subtitle}</span>
        </div>
        <button
          className={`icon-button save-button ${isSelectedLiked ? 'is-active' : ''}`}
          aria-label={isSelectedLiked ? 'Unlike track' : 'Like track'}
          aria-pressed={isSelectedLiked}
          disabled={!selected}
          onClick={() => selected && onToggleLike(selected)}
        >
          <Icon name="heart" size={17} />
        </button>
      </div>

      <div className="player-center">
        <div className="transport-controls">
          <button
            className={`icon-button subtle-control ${shuffle ? 'is-active has-dot' : ''}`}
            aria-label="Shuffle"
            aria-pressed={shuffle}
            onClick={onToggleShuffle}
          >
            <Icon name="shuffle" size={16} />
          </button>
          <button className="icon-button subtle-control" aria-label="Previous track" onClick={() => onStepTrack(-1)}>
            <Icon name="previous" size={17} />
          </button>
          <button
            className={`play-button ${playing ? 'is-playing' : ''}`}
            aria-label={playing ? 'Pause' : 'Play'}
            onClick={onTogglePlayback}
          >
            <Icon name={playing ? 'pause' : 'play'} size={17} />
          </button>
          <button className="icon-button subtle-control" aria-label="Next track" onClick={() => onStepTrack(1)}>
            <Icon name="next" size={17} />
          </button>
          <button
            className={`icon-button subtle-control ${repeat ? 'is-active has-dot' : ''}`}
            aria-label={`Repeat ${['off', 'all', 'one'][repeat]}`}
            aria-pressed={repeat !== 0}
            onClick={onCycleRepeat}
          >
            <Icon name="repeat" size={16} />
            {repeat === 2 && <span className="repeat-mark" aria-hidden="true">1</span>}
          </button>
        </div>
        <div className="timeline">
          <span className="timecode">{formatTime(progress)}</span>
          <input
            aria-label="Playback position"
            type="range"
            min="0"
            max={safeDuration}
            value={Math.min(progress, safeDuration)}
            onChange={(event) => onSeek(Number(event.target.value))}
            style={{ '--range-progress': `${progressPercent}%` } as CSSProperties}
          />
          <span className="timecode">{formatTime(Math.floor(duration))}</span>
        </div>
      </div>

      <div className="dock-tools">
        <button
          className={`icon-button subtle-control dock-panel-toggle ${panelOpen ? 'is-active' : ''}`}
          aria-label={panelOpen ? 'Hide now playing panel' : 'Show now playing panel'}
          aria-pressed={panelOpen}
          onClick={onTogglePanel}
        >
          <Icon name="queue" size={17} />
        </button>
        <div className="volume-cluster">
          <button
            className={`icon-button subtle-control ${muted ? 'is-active' : ''}`}
            aria-label={muted ? 'Unmute' : 'Mute'}
            aria-pressed={muted}
            onClick={onToggleMute}
          >
            <Icon name="volume" size={17} />
          </button>
          <input
            className="volume-slider"
            aria-label="Volume"
            type="range"
            min="0"
            max="100"
            value={muted ? 0 : volume}
            title={`Volume: ${muted ? 0 : Math.round(volume)}%`}
            onChange={(event) => onVolumeChange(Number(event.target.value))}
            style={{ '--range-progress': `${muted ? 0 : volume}%` } as CSSProperties}
          />
        </div>
      </div>
    </footer>
  )
}
