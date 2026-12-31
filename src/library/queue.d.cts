import type { Track } from './types'

export type PlaybackContextType = 'library' | 'search' | 'album' | 'artist' | 'playlist' | 'liked' | 'queue'

export interface PlaybackContext {
  type: PlaybackContextType
  id?: string
  label: string
}

export interface QueueState {
  items: Track[]
  currentIndex: number
  context: PlaybackContext | null
  generation: number
}

export interface QueueSelection {
  index: number
  track: Track
}

export function createEmptyQueue(): QueueState
export function setQueue(
  tracks: Track[],
  options?: { startIndex?: number; startTrackKey?: string; context?: PlaybackContext | null },
  previousGeneration?: number,
): QueueState
export function appendToQueue(queue: QueueState, tracks: Track[]): QueueState
export function insertNextInQueue(queue: QueueState, tracks: Track[]): QueueState
export function removeFromQueue(queue: QueueState, trackKey: string): QueueState
export function reorderQueue(queue: QueueState, fromIndex: number, toIndex: number): QueueState
export function clearUpcomingQueue(queue: QueueState): QueueState
export function clearQueue(queue: QueueState): QueueState
export function getCurrentTrack(queue: QueueState): Track | null
export function getUpcomingTracks(queue: QueueState): Track[]
export function getNextTrack(
  queue: QueueState,
  options?: {
    repeat?: 0 | 1 | 2
    shuffle?: boolean
    ignoreRepeatOne?: boolean
    playedKeys?: readonly string[] | Set<string>
    randomIndex?: (max: number) => number
  },
): QueueSelection | null
export function getPreviousTrack(
  queue: QueueState,
  options?: { repeat?: 0 | 1 | 2; ignoreRepeatOne?: boolean },
): QueueSelection | null
export function selectQueueIndex(queue: QueueState, index: number): QueueState
export function selectQueueTrack(queue: QueueState, trackKey: string): QueueState
export function reconcileQueueWithLibrary(queue: QueueState, availableTracks: Track[]): QueueState
export function isCurrentPlaybackGeneration(queue: QueueState, generation: number): boolean
