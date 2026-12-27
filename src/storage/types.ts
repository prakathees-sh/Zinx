import type { PlaybackState } from '../player/types'

export interface StorageAdapter {
  readPlaybackState(): Promise<Partial<PlaybackState> | null>
  writePlaybackState(state: Partial<PlaybackState>): Promise<void>
}
