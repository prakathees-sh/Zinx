import type { QueueState } from '../library/queue.cjs'
import type { Track } from '../library/types'
import type { AuthLifecycleManager } from './auth.cjs'
import type { StreamingError, StreamingPlaybackHandoffMode } from './contract.cjs'
import type { StreamingProviderRegistry } from './registry.cjs'

export type PlaybackCoordinatorStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'playing'
  | 'paused'
  | 'ended'
  | 'unavailable'
  | 'failed'

export interface PlaybackControls {
  readonly play: boolean
  readonly pause: boolean
  readonly seek: boolean
  readonly stop: boolean
}

export interface PlaybackControlResult {
  readonly ok: boolean
  readonly error: StreamingError | null
}

export interface PlaybackHandoffOutcome {
  readonly accepted: boolean
  readonly stale: boolean
  readonly cancelled: boolean
  readonly sessionId: number
  readonly error: StreamingError | null
}

export interface LocalPlaybackAdapter {
  load(track: Track, positionSeconds?: number): void
  play?(): void
  pause?(): void
  seek?(positionSeconds: number): void
  stop?(): void
}

export interface PlaybackCoordinatorSnapshot {
  readonly sessionId: number
  readonly queueGeneration: number
  readonly status: PlaybackCoordinatorStatus
  readonly activeTrack: Track | null
  readonly activeTrackKey: string | null
  readonly sourceId: string | null
  readonly mode: StreamingPlaybackHandoffMode | null
  readonly controls: PlaybackControls
  readonly positionSeconds: number
  readonly durationSeconds: number
  readonly error: StreamingError | null
  readonly queue: QueueState
}

export interface ProviderPlaybackCoordinatorOptions {
  streamingRegistry?: StreamingProviderRegistry | null
  authManager?: AuthLifecycleManager | null
  localPlayback?: LocalPlaybackAdapter | null
  localSourceId?: string
  regionCode?: string
  defaultHandoffMode?: StreamingPlaybackHandoffMode
}

export interface ProviderPlaybackCoordinator {
  getQueue(): QueueState
  getCurrentTrack(): Track | null
  setQueue(tracks: Track[], options?: Record<string, unknown>): QueueState
  appendToQueue(tracks: Track[]): QueueState
  insertNext(tracks: Track[]): QueueState
  removeFromQueue(trackKey: string): QueueState
  reorderQueue(fromIndex: number, toIndex: number): QueueState
  selectQueueTrack(trackKey: string): QueueState
  clearUpcoming(): QueueState
  clearQueue(): QueueState
  playTrack(
    track: Track & { isAvailable?: boolean },
    options?: { mode?: StreamingPlaybackHandoffMode; startPositionSeconds?: number; regionCode?: string },
  ): Promise<PlaybackHandoffOutcome>
  cancelHandoff(): void
  play(): PlaybackControlResult
  pause(): PlaybackControlResult
  seek(positionSeconds: number): PlaybackControlResult
  stop(): PlaybackControlResult
  next(options?: Record<string, unknown>): Promise<PlaybackHandoffOutcome | null>
  previous(options?: Record<string, unknown>): Promise<PlaybackHandoffOutcome | null>
  applyProviderEvent(
    sessionId: number,
    event: { status?: PlaybackCoordinatorStatus; positionSeconds?: number; durationSeconds?: number; error?: unknown },
  ): boolean
  getState(): PlaybackCoordinatorSnapshot
  subscribe(listener: (state: PlaybackCoordinatorSnapshot) => void): () => void
  dispose(): void
}

export const DEFAULT_LOCAL_SOURCE_ID: 'local-library'
export const PLAYBACK_COORDINATOR_STATES: readonly PlaybackCoordinatorStatus[]
export function createProviderPlaybackCoordinator(options?: ProviderPlaybackCoordinatorOptions): ProviderPlaybackCoordinator
