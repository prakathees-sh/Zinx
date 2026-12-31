import type { Track } from '../library/types'
import type { EqualizerConfig, EqualizerPresetId } from './equalizer.cjs'
import type { VisualizerConfig, VisualizerMode } from './visualizer.cjs'

export type { EqualizerConfig, EqualizerPresetId, VisualizerConfig, VisualizerMode }

export type PlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'ended' | 'failed'

export interface CrossfadeConfig {
  enabled: boolean
  /** Crossfade duration in seconds (clamped to 0..12). */
  durationSeconds: number
}

export interface AudioSnapshot {
  status: PlaybackStatus
  currentTime: number
  duration: number
  playing: boolean
  error: string | null
  errorCode: string | null
  transitioning: boolean
  preparedTrackKey: string | null
  equalizerEnabled: boolean
  audioEffectsSupported: boolean
  analysisSupported: boolean
}

export interface AudioDiagnosticEvent {
  severity: 'info' | 'warn' | 'error'
  code?: string
  message: string
  context?: Record<string, string | number | boolean>
}

export interface AudioEngineOptions {
  createAudio?: () => HTMLAudioElement
  createAudioContext?: () => AudioContext | null
  now?: () => number
  setInterval?: (callback: () => void, ms: number) => unknown
  clearInterval?: (id: unknown) => void
  crossfade?: Partial<CrossfadeConfig>
  equalizer?: Partial<EqualizerConfig>
  onDiagnostic?: (event: AudioDiagnosticEvent) => void
  haveMetadataState?: number
}

export interface PlaybackState {
  status: PlaybackStatus
  currentTrack: Track | null
  positionMs: number
  durationMs: number
  volume: number
  isMuted: boolean
  repeat: 'off' | 'all' | 'one'
  shuffle: boolean
}
