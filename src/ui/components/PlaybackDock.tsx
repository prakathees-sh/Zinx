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
  return (
    <footer className="playback-dock">
      <div className="track-summary">
        {selected ? <Cover album={selectedAlbum} mini /> : <div className="mini-art"><Icon name="music" size={19} /></div>}
        <div className="track-copy">
          <strong>{selected?.title ?? 'No track selected'}</strong>
          <span>{selected?.artists.map((a) => a.name).join(', ') ?? 'Your music will show up here'}</span>
        </div>
        <button
          className={`icon-button save-button ${isSelectedLiked ? 'is-active' : ''}`}
          aria-label={isSelectedLiked ? 'Unlike track' : 'Like track'}
          aria-pressed={isSelectedLiked}
          onClick={() => selected && onToggleLike(selected)}
        >
          <Icon name="heart" size={18} />
        </button>
      </div>
      <div className="player-center">
        <div className="transport-controls">
          <button className={`icon-button subtle-control ${shuffle ? 'is-active' : ''}`} aria-label="Shuffle" aria-pressed={shuffle} onClick={onToggleShuffle}>
            <Icon name="shuffle" size={17} />
          </button>
          <button className="icon-button subtle-control" aria-label="Previous track" onClick={() => onStepTrack(-1)}>
            <Icon name="previous" size={18} />
          </button>
          <button className="play-button" aria-label={playing ? 'Pause' : 'Play'} onClick={onTogglePlayback}>
            <Icon name={playing ? 'pause' : 'play'} size={17} />
          </button>
          <button className="icon-button subtle-control" aria-label="Next track" onClick={() => onStepTrack(1)}>
            <Icon name="next" size={18} />
          </button>
          <button className={`icon-button subtle-control ${repeat ? 'is-active' : ''}`} aria-label={`Repeat ${['off', 'all', 'one'][repeat]}`} aria-pressed={repeat !== 0} onClick={onCycleRepeat}>
            <Icon name="repeat" size={17} />
            <span className="repeat-mark">{repeat === 2 ? '1' : ''}</span>
          </button>
        </div>
        <div className="timeline">
          <span>{formatTime(progress)}</span>
          <input
            aria-label="Playback position"
            type="range"
            min="0"
            max={Math.max(1, duration)}
            value={Math.min(progress, Math.max(1, duration))}
            onChange={(event) => onSeek(Number(event.target.value))}
            style={{ '--range-progress': `${duration ? progress / duration * 100 : 0}%` } as CSSProperties}
          />
          <span>{formatTime(Math.floor(duration))}</span>
        </div>
      </div>
      <div className="dock-tools">
        <button className={`icon-button subtle-control ${panelOpen ? 'is-active' : ''}`} aria-label={panelOpen ? 'Hide now playing panel' : 'Show now playing panel'} aria-pressed={panelOpen} onClick={onTogglePanel}>
          <Icon name="queue" size={18} />
        </button>
        <button className={`icon-button subtle-control ${muted ? 'is-active' : ''}`} aria-label={muted ? 'Unmute' : 'Mute'} aria-pressed={muted} onClick={onToggleMute}>
          <Icon name="volume" size={18} />
        </button>
        <input
          className="volume-slider"
          aria-label="Volume"
          type="range"
          min="0"
          max="100"
          value={volume}
          onChange={(event) => onVolumeChange(Number(event.target.value))}
          style={{ '--range-progress': `${volume}%` } as CSSProperties}
        />
      </div>
    </footer>
  )
}
