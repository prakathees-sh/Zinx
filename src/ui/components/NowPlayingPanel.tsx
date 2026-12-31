import { useState } from 'react'
import type { MockAlbum } from '../../library/mockData'
import type { Track } from '../../library/types'
import type { PlaybackContext, QueueState } from '../../library/queue.cjs'
import { getTrackIdentityKey } from '../../library/rendererIdentity.cjs'
import {
  EQUALIZER_BANDS,
  EQUALIZER_PRESETS,
  MAX_BALANCE,
  MAX_BAND_DB,
  MAX_PREAMP_DB,
  MIN_BALANCE,
  MIN_BAND_DB,
  MIN_PREAMP_DB,
} from '../../player/equalizer.cjs'
import type { EqualizerConfig, EqualizerPresetId } from '../../player/types'
import { Icon } from './Icon'
import { Cover, EmptyState } from './Primitives'

function formatContextLabel(context: PlaybackContext | null): string {
  if (!context) return 'Playing from your local collection'
  const typeNames: Record<PlaybackContext['type'], string> = {
    library: 'Library',
    search: 'Search',
    album: 'Album',
    artist: 'Artist',
    playlist: 'Playlist',
    liked: 'Liked',
    queue: 'Manual queue',
  }
  const typeLabel = typeNames[context.type] ?? context.type
  return context.label && context.label !== typeLabel
    ? `Playing from ${typeLabel} · ${context.label}`
    : `Playing from ${typeLabel}`
}

function formatDb(value: number): string {
  const rounded = Math.round(value * 10) / 10
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)} dB`
}

function formatBalance(value: number): string {
  if (Math.abs(value) < 0.05) return 'Center'
  const percent = Math.round(Math.abs(value) * 100)
  return value < 0 ? `${percent}% L` : `${percent}% R`
}

export function NowPlayingPanel({
  selected,
  selectedAlbum,
  isSelectedLiked,
  queue,
  upcomingTracks,
  equalizer,
  audioEffectsSupported,
  onClose,
  onToggleLike,
  onStepQueueTo,
  onReorderQueue,
  onRemoveFromQueue,
  onClearUpcoming,
  onClearQueue,
  onEqualizerEnabledChange,
  onEqualizerPresetChange,
  onEqualizerBandChange,
  onEqualizerPreampChange,
  onEqualizerBalanceChange,
  onResetEqualizer,
}: {
  selected: Track | null
  selectedAlbum: MockAlbum
  isSelectedLiked: boolean
  queue: QueueState
  upcomingTracks: Track[]
  equalizer: EqualizerConfig
  audioEffectsSupported: boolean
  onClose: () => void
  onToggleLike: (track: Track) => void
  onStepQueueTo: (index: number, track: Track) => void
  onReorderQueue: (fromIndex: number, toIndex: number) => void
  onRemoveFromQueue: (trackKey: string) => void
  onClearUpcoming: () => void
  onClearQueue: () => void
  onEqualizerEnabledChange: (enabled: boolean) => void
  onEqualizerPresetChange: (presetId: EqualizerPresetId) => void
  onEqualizerBandChange: (bandIndex: number, gainDb: number) => void
  onEqualizerPreampChange: (preampDb: number) => void
  onEqualizerBalanceChange: (balance: number) => void
  onResetEqualizer: () => void
}) {
  const [eqOpen, setEqOpen] = useState(false)
  const controlsDisabled = !audioEffectsSupported || !equalizer.enabled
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
            <span>{formatContextLabel(queue.context)}</span>
          </div>
        </>
      ) : (
        <EmptyState title="Nothing playing" copy="Choose a track to get started." />
      )}

      <section className="up-next-section" aria-label="Up next queue">
        <div className="panel-heading">
          <span className="eyebrow">Up next ({upcomingTracks.length})</span>
          <div className="up-next-header-actions">
            {upcomingTracks.length > 0 && (
              <button className="folder-action" type="button" onClick={onClearUpcoming}>Clear upcoming</button>
            )}
            {queue.items.length > 0 && (
              <button className="folder-action" type="button" onClick={onClearQueue}>Clear all</button>
            )}
          </div>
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
          <p className="up-next-empty">Queue is empty. Add tracks with + Queue or Next, or start playing an album or playlist.</p>
        )}
      </section>

      <section className="eq-section" aria-label="Equalizer and audio effects">
        <div className="panel-heading">
          <button
            className="eq-disclosure"
            type="button"
            aria-expanded={eqOpen}
            onClick={() => setEqOpen((open) => !open)}
          >
            <span className="eyebrow">Equalizer</span>
            <small>{equalizer.enabled ? (EQUALIZER_PRESETS.find((p) => p.id === equalizer.preset)?.label ?? 'Custom') : 'Bypass'}</small>
          </button>
          <div className="up-next-header-actions">
            <button
              className={`folder-action ${equalizer.enabled ? 'is-active' : ''}`}
              type="button"
              disabled={!audioEffectsSupported}
              aria-pressed={equalizer.enabled}
              aria-label={equalizer.enabled ? 'Bypass equalizer' : 'Enable equalizer'}
              onClick={() => onEqualizerEnabledChange(!equalizer.enabled)}
            >
              {equalizer.enabled ? 'On' : 'Off'}
            </button>
          </div>
        </div>
        {eqOpen && (
          <div className="eq-body">
            {!audioEffectsSupported && (
              <p className="up-next-empty">Audio effects are unavailable in this runtime.</p>
            )}
            <div className="eq-toolbar">
              <label className="eq-preset-label">
                <span>Preset</span>
                <select
                  aria-label="Equalizer preset"
                  value={equalizer.preset}
                  disabled={!audioEffectsSupported}
                  onChange={(event) => onEqualizerPresetChange(event.target.value as EqualizerPresetId)}
                >
                  {EQUALIZER_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.id}>{preset.label}</option>
                  ))}
                </select>
              </label>
              <button
                className="folder-action"
                type="button"
                disabled={!audioEffectsSupported}
                onClick={onResetEqualizer}
              >
                Reset
              </button>
            </div>
            <div className={`eq-sliders ${controlsDisabled ? 'is-bypassed' : ''}`}>
              {EQUALIZER_BANDS.map((band) => {
                const gain = equalizer.bands[band.index] ?? 0
                return (
                  <label className="eq-slider-row" key={band.frequency}>
                    <span className="eq-slider-label">{band.label}</span>
                    <input
                      type="range"
                      aria-label={`${band.label} gain`}
                      min={MIN_BAND_DB}
                      max={MAX_BAND_DB}
                      step="0.5"
                      value={gain}
                      disabled={controlsDisabled}
                      onChange={(event) => onEqualizerBandChange(band.index, Number(event.target.value))}
                    />
                    <span className="eq-slider-value">{formatDb(gain)}</span>
                  </label>
                )
              })}
              <label className="eq-slider-row eq-effect-row">
                <span className="eq-slider-label">Preamp</span>
                <input
                  type="range"
                  aria-label="Preamp gain"
                  min={MIN_PREAMP_DB}
                  max={MAX_PREAMP_DB}
                  step="0.5"
                  value={equalizer.preampDb}
                  disabled={controlsDisabled}
                  onChange={(event) => onEqualizerPreampChange(Number(event.target.value))}
                />
                <span className="eq-slider-value">{formatDb(equalizer.preampDb)}</span>
              </label>
              <label className="eq-slider-row eq-effect-row">
                <span className="eq-slider-label">Balance</span>
                <input
                  type="range"
                  aria-label="Stereo balance"
                  min={MIN_BALANCE}
                  max={MAX_BALANCE}
                  step="0.05"
                  value={equalizer.balance}
                  disabled={controlsDisabled}
                  onChange={(event) => onEqualizerBalanceChange(Number(event.target.value))}
                />
                <span className="eq-slider-value">{formatBalance(equalizer.balance)}</span>
              </label>
            </div>
          </div>
        )}
      </section>
    </aside>
  )
}
