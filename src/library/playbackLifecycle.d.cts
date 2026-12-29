import type { Track } from './types'

export interface PlaybackPreferences {
  volume: number
  muted: boolean
  shuffle: boolean
  repeat: 0 | 1 | 2
  currentTrackId: string | null
  position: number
}

export function reconcilePlayback(
  tracks: Track[],
  preferences: PlaybackPreferences,
): { selected: Track | null; position: number; preferences: PlaybackPreferences }
