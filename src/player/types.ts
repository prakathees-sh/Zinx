import type { Track } from '../library/types'

export type PlaybackStatus = 'idle' | 'playing' | 'paused' | 'loading' | 'error'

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
