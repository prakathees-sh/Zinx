import type { MusicSource, MusicSourceError, MusicSourceErrorCode } from './types'
import type { Track } from '../library/types'
import type { SourceEntityType } from '../library/sourceIdentity.cjs'

export const MUSIC_SOURCE_AVAILABILITY_STATUSES: readonly ['loading', 'available', 'unavailable', 'failed']

export function isMusicSourceAvailabilityStatus(value: unknown): value is MusicSource['availability']['status']
export function createMusicSourceError(code: MusicSourceErrorCode, retryable?: boolean): MusicSourceError
export function isMusicSourceError(value: unknown): value is MusicSourceError
export function assertMusicSource(source: unknown): MusicSource
export function assertSourceEntities<T extends { id: string; sourceId?: string }>(source: Pick<MusicSource, 'id'>, entityType: SourceEntityType, entities: T[]): T[]
export function assertSourceTracks(source: Pick<MusicSource, 'id'>, tracks: Track[]): Track[]
