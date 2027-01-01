import type { MusicSource, MusicSourceAvailabilityStatus } from '../music-sources/types'

export type StreamingProviderAvailabilityStatus = MusicSourceAvailabilityStatus | 'unsupported-region'
export type StreamingAuthStatus = 'signed-out' | 'signing-in' | 'authenticated' | 'expired' | 'revoked' | 'error'
export type StreamingPlaybackHandoffMode = 'official-embed' | 'external-app' | 'licensed-stream'
export type StreamingTrackUnavailableReason = 'region-restricted' | 'removed' | 'subscription-required' | 'unavailable'
export type StreamingErrorCode =
  | 'unsupported-region'
  | 'provider-unavailable'
  | 'authentication-required'
  | 'capability-unsupported'
  | 'invalid-track'
  | 'network'
  | 'rate-limited'

export interface StreamingError {
  readonly code: StreamingErrorCode
  readonly message: string
  readonly retryable: boolean
}

export interface StreamingProviderCapabilities {
  readonly browseTracks: boolean
  readonly browseAlbums: boolean
  readonly browseArtists: boolean
  readonly browsePlaylists: boolean
  readonly search: boolean
  readonly playbackHandoff: boolean
}

export interface ProviderAuthSnapshot {
  readonly providerId: string
  readonly status: StreamingAuthStatus
  readonly accountLabel: string | null
  readonly expiresAt: number | null
  readonly scopes: readonly string[]
  readonly hasSession: boolean
}

export interface NormalizedProviderTrack {
  readonly entityType: 'track'
  readonly sourceId: string
  readonly id: string
  readonly identityKey: string
  readonly title: string
  readonly artists: readonly string[]
  readonly album: string | null
  readonly durationSeconds: number
  readonly artworkUrl: string | null
  readonly isExplicit: boolean
  readonly isAvailable: boolean
  readonly unavailableReason: StreamingTrackUnavailableReason | null
}

export interface NormalizedProviderSearchResult {
  readonly providerId: string
  readonly query: string
  readonly tracks: readonly NormalizedProviderTrack[]
  readonly total: number
  readonly hasMore: boolean
}

export interface PlaybackHandoffRequest {
  readonly providerId: string
  readonly trackRef: Readonly<{ sourceId: string; id: string }>
  readonly identityKey: string
  readonly mode: StreamingPlaybackHandoffMode
  readonly startPositionSeconds: number
  readonly requestedAt: number
}

export interface StreamingProvider {
  readonly contractVersion: 1
  readonly id: string
  readonly name: string
  readonly kind: 'authorized-service'
  readonly adapterId: string
  readonly capabilities: StreamingProviderCapabilities
  readonly availability: {
    readonly status: StreamingProviderAvailabilityStatus
    readonly error?: StreamingError
  }
  readonly supportedRegions?: readonly string[]
  readonly requiresAuthForPlayback?: boolean
  readonly authState?: ProviderAuthSnapshot
  listTracks?: () => Promise<NormalizedProviderTrack[]>
  listAlbums?: () => Promise<unknown[]>
  listArtists?: () => Promise<unknown[]>
  listPlaylists?: () => Promise<unknown[]>
  search?: (query: string) => Promise<NormalizedProviderSearchResult>
  createPlaybackHandoff?: (request: PlaybackHandoffRequest) => Promise<unknown>
}

export const STREAMING_CONTRACT_VERSION: 1
export const STREAMING_PROVIDER_AVAILABILITY_STATUSES: readonly StreamingProviderAvailabilityStatus[]
export const STREAMING_AUTH_STATES: readonly StreamingAuthStatus[]
export const STREAMING_PLAYBACK_HANDOFF_MODES: readonly StreamingPlaybackHandoffMode[]
export const STREAMING_TRACK_UNAVAILABLE_REASONS: readonly StreamingTrackUnavailableReason[]

export function assertNoSecrets(value: unknown): void
export function createStreamingError(code: StreamingErrorCode, retryable?: boolean): StreamingError
export function isStreamingError(value: unknown): value is StreamingError
export function isValidRegionCode(code: unknown): code is string
export function createProviderAuthSnapshot(input: {
  providerId: string
  status: StreamingAuthStatus
  accountLabel?: string | null
  expiresAt?: number | null
  scopes?: readonly string[]
}): ProviderAuthSnapshot
export function assertStreamingProvider(provider: unknown): StreamingProvider
export function evaluateProviderRegionAvailability(
  provider: StreamingProvider,
  regionCode?: string,
): { available: boolean; status: StreamingProviderAvailabilityStatus; error: StreamingError | null }
export function normalizeProviderTrack(providerId: string, raw: unknown): NormalizedProviderTrack
export function normalizeProviderSearchResult(providerId: string, raw: unknown): NormalizedProviderSearchResult
export function createPlaybackHandoffRequest(
  provider: StreamingProvider,
  trackRef: { sourceId: string; id: string },
  options?: { mode?: StreamingPlaybackHandoffMode; startPositionSeconds?: number; requestedAt?: number },
): PlaybackHandoffRequest
export function toMusicSourceAdapter(provider: StreamingProvider): MusicSource
