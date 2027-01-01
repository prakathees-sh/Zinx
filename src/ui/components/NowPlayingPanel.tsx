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
import type {
  CrossfadeConfig,
  EqualizerConfig,
  EqualizerPresetId,
  VisualizerConfig,
  VisualizerMode,
} from '../../player/types'
import { MAX_INTENSITY, MIN_INTENSITY, VISUALIZER_MODES } from '../../player/visualizer.cjs'
import { AudioVisualizer } from './AudioVisualizer'
import { Icon } from './Icon'
import { Cover, EmptyState } from './Primitives'

function formatContextLabel(context: PlaybackContext | null): string {
  if (!context) return 'Local collection'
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
    ? `${typeLabel} · ${context.label}`
    : typeLabel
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
  playing,
  transitioning = false,
  queue,
  upcomingTracks,
  crossfade,
  equalizer,
  visualizer,
  audioEffectsSupported,
  analysisSupported,
  getFrequencyData,
  getWaveformData,
  onClose,
  onToggleLike,
  onStepQueueTo,
  onReorderQueue,
  onRemoveFromQueue,
  onClearUpcoming,
  onClearQueue,
  onCrossfadeChange,
  onEqualizerEnabledChange,
  onEqualizerPresetChange,
  onEqualizerBandChange,
  onEqualizerPreampChange,
  onEqualizerBalanceChange,
  onResetEqualizer,
  onVisualizerEnabledChange,
  onVisualizerModeChange,
  onVisualizerIntensityChange,
}: {
  selected: Track | null
  selectedAlbum: MockAlbum
  isSelectedLiked: boolean
  playing: boolean
  transitioning?: boolean
  queue: QueueState
  upcomingTracks: Track[]
  crossfade?: CrossfadeConfig
  equalizer: EqualizerConfig
  visualizer: VisualizerConfig
  audioEffectsSupported: boolean
  analysisSupported: boolean
  getFrequencyData: (target?: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer> | null
  getWaveformData: (target?: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer> | null
  onClose: () => void
  onToggleLike: (track: Track) => void
  onStepQueueTo: (index: number, track: Track) => void
  onReorderQueue: (fromIndex: number, toIndex: number) => void
  onRemoveFromQueue: (trackKey: string) => void
  onClearUpcoming: () => void
  onClearQueue: () => void
  onCrossfadeChange?: (config: CrossfadeConfig) => void
  onEqualizerEnabledChange: (enabled: boolean) => void
  onEqualizerPresetChange: (presetId: EqualizerPresetId) => void
  onEqualizerBandChange: (bandIndex: number, gainDb: number) => void
  onEqualizerPreampChange: (preampDb: number) => void
  onEqualizerBalanceChange: (balance: number) => void
  onResetEqualizer: () => void
  onVisualizerEnabledChange: (enabled: boolean) => void
  onVisualizerModeChange: (mode: VisualizerMode) => void
  onVisualizerIntensityChange: (intensity: number) => void
}) {
  const [eqOpen, setEqOpen] = useState(false)
  const [vizOpen, setVizOpen] = useState(false)
  const controlsDisabled = !audioEffectsSupported || !equalizer.enabled
  const vizDisabled = !analysisSupported || !visualizer.enabled
  const statusLabel = transitioning ? 'Crossfading' : playing ? 'Playing' : 'Paused'

  return (
    <aside className="now-playing-panel" aria-label="Now playing and up next queue">
      <div className="panel-ambient" aria-hidden="true" />

      <div className="panel-heading panel-heading-top">
        <div className="panel-status-group">
          <span className="eyebrow">Now playing</span>
          {selected && (
            <span className={`panel-live-badge ${playing ? 'is-playing' : ''}`}>
              <i aria-hidden="true" />
              {statusLabel}
            </span>
          )}
        </div>
        <button className="icon-button panel-close-button" aria-label="Close now playing panel" onClick={onClose}>
          <Icon name="close" size={16} />
        </button>
      </div>

      {selected ? (
        <div className="panel-hero">
          <div className={`panel-art ${playing ? 'is-playing' : ''}`}>
            <Cover album={selectedAlbum} large />
          </div>

          <div className="panel-track">
            <div className="panel-track-copy">
              <h2>{selected.title}</h2>
              <p className="panel-artist">{selected.artists.map((a) => a.name).join(', ')}</p>
              {selected.sourceId !== 'local-library' && <small className="provider-attribution">Streaming from {selected.sourceId === 'audius' ? 'Audius' : selected.sourceId}</small>}
            </div>
            <button
              className={`icon-button panel-like-button ${isSelectedLiked ? 'is-active' : ''}`}
              aria-label={isSelectedLiked ? 'Unlike track' : 'Like track'}
              aria-pressed={isSelectedLiked}
              onClick={() => onToggleLike(selected)}
            >
              <Icon name="heart" size={18} />
            </button>
          </div>

          <div className="panel-meta-strip">
            <div className="panel-album-row">
              <Cover album={selectedAlbum} mini />
              <div className="panel-album-copy">
                <span className="kicker">Album</span>
                <strong>{selectedAlbum.title}</strong>
                <small>{selectedAlbum.releaseDate ? `${selectedAlbum.releaseDate} · ` : ''}{formatContextLabel(queue.context)}</small>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <EmptyState title="Nothing playing" copy="Select a track from your library to illuminate the stage." />
      )}

      <section className="up-next-section" aria-label="Up next queue">
        <div className="panel-heading">
          <span className="eyebrow">
            Up next
            <span className="panel-count-pill">{upcomingTracks.length}</span>
          </span>
          <div className="up-next-header-actions">
            {upcomingTracks.length > 0 && (
              <button className="folder-action" type="button" onClick={onClearUpcoming}>Clear next</button>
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
                    <span className="up-next-index" aria-hidden="true">{offset + 1}</span>
                    <Cover album={track.album as MockAlbum} mini />
                    <span className="up-next-copy">
                      <strong>{track.title}</strong>
                      <small>{artistNames}</small>
                    </span>
                  </button>
                  <div className="up-next-controls">
                    <button
                      className="queue-icon-btn"
                      type="button"
                      disabled={offset === 0}
                      aria-label={`Move ${track.title} up in queue`}
                      onClick={() => onReorderQueue(queueIndex, queueIndex - 1)}
                    >
                      ↑
                    </button>
                    <button
                      className="queue-icon-btn"
                      type="button"
                      disabled={offset === upcomingTracks.length - 1}
                      aria-label={`Move ${track.title} down in queue`}
                      onClick={() => onReorderQueue(queueIndex, queueIndex + 1)}
                    >
                      ↓
                    </button>
                    <button
                      className="queue-icon-btn queue-remove-btn"
                      type="button"
                      aria-label={`Remove ${track.title} from queue`}
                      onClick={() => onRemoveFromQueue(trackKey)}
                    >
                      <Icon name="close" size={12} />
                    </button>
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
            <span className="eyebrow">Audio &amp; EQ</span>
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
            {crossfade && onCrossfadeChange && (
              <div className="crossfade-row">
                <span className="eq-slider-label">Fade</span>
                <input
                  type="range"
                  aria-label="Crossfade duration in seconds"
                  min={0}
                  max={12}
                  step={1}
                  value={crossfade.enabled ? crossfade.durationSeconds : 0}
                  onChange={(event) => {
                    const seconds = Number(event.target.value)
                    onCrossfadeChange({ enabled: seconds > 0, durationSeconds: seconds })
                  }}
                />
                <span className="eq-slider-value">{crossfade.enabled ? `${crossfade.durationSeconds}s` : 'Off'}</span>
              </div>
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

      <section className="eq-section visualizer-section" aria-label="Audio visualizer">
        <div className="panel-heading">
          <button
            className="eq-disclosure"
            type="button"
            aria-expanded={vizOpen}
            onClick={() => setVizOpen((open) => !open)}
          >
            <span className="eyebrow">Visualizer</span>
            <small>{visualizer.enabled && analysisSupported ? (VISUALIZER_MODES.find((m) => m.id === visualizer.mode)?.label ?? 'On') : 'Off'}</small>
          </button>
          <div className="up-next-header-actions">
            <button
              className={`folder-action ${visualizer.enabled ? 'is-active' : ''}`}
              type="button"
              disabled={!analysisSupported}
              aria-pressed={visualizer.enabled}
              aria-label={visualizer.enabled ? 'Disable visualizer' : 'Enable visualizer'}
              onClick={() => {
                const next = !visualizer.enabled
                onVisualizerEnabledChange(next)
                if (next) setVizOpen(true)
              }}
            >
              {visualizer.enabled ? 'On' : 'Off'}
            </button>
          </div>
        </div>
        {(vizOpen || visualizer.enabled) && (
          <div className="eq-body">
            {!analysisSupported && (
              <p className="up-next-empty">Audio visualization is unavailable in this runtime.</p>
            )}
            <AudioVisualizer
              config={visualizer}
              playing={playing}
              supported={analysisSupported}
              getFrequencyData={getFrequencyData}
              getWaveformData={getWaveformData}
            />
            {vizOpen && (
              <div className={`visualizer-controls ${vizDisabled ? 'is-bypassed' : ''}`}>
                <label className="eq-preset-label">
                  <span>Mode</span>
                  <select
                    aria-label="Visualizer mode"
                    value={visualizer.mode}
                    disabled={vizDisabled}
                    onChange={(event) => onVisualizerModeChange(event.target.value as VisualizerMode)}
                  >
                    {VISUALIZER_MODES.map((mode) => (
                      <option key={mode.id} value={mode.id}>{mode.label}</option>
                    ))}
                  </select>
                </label>
                <label className="eq-slider-row">
                  <span className="eq-slider-label">Scale</span>
                  <input
                    type="range"
                    aria-label="Visualizer intensity"
                    min={MIN_INTENSITY}
                    max={MAX_INTENSITY}
                    step="0.05"
                    value={visualizer.intensity}
                    disabled={vizDisabled}
                    onChange={(event) => onVisualizerIntensityChange(Number(event.target.value))}
                  />
                  <span className="eq-slider-value">{Math.round(visualizer.intensity * 100)}%</span>
                </label>
              </div>
            )}
          </div>
        )}
      </section>
    </aside>
  )
}
