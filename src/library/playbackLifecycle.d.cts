import type { Track } from './types'

export interface PlaybackPreferences {
  volume: number
  muted: boolean
  shuffle: boolean
  repeat: 0 | 1 | 2
  currentTrackId: string | null
  position: number
}

export const LOCAL_LIBRARY_SOURCE_ID: 'local-library'

export interface ActivePlayback {
  trackId: string | null
  sourceId?: string | null
  trackKey?: string | null
  position: number
}

export type PlaybackSnapshotAction = 'preserve' | 'load' | 'stop'

export function getAudioSourceError(audioUrl: string | undefined): string | null
export function getLocalPreferenceTrackId(track: Track | null | undefined): string | null

export interface PlaybackEngine {
  load(track: Track, position?: number): boolean
  stop(): void
}

export function reconcilePlayback(
  tracks: Track[],
  preferences: PlaybackPreferences,
  activePlayback?: ActivePlayback | null,
): { selected: Track | null; position: number; action: PlaybackSnapshotAction; preferences: PlaybackPreferences }

export function applyPlaybackSnapshot(
  tracks: Track[],
  preferences: PlaybackPreferences,
  activePlayback: ActivePlayback | null,
  engine?: PlaybackEngine | null,
): { selected: Track | null; position: number; action: PlaybackSnapshotAction; preferences: PlaybackPreferences }
