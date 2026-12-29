import type { Album, Artist, Playlist, Track } from '../library/types'

export type MusicSourceKind = 'local' | 'authorized-service'
export type MusicSourceAvailabilityStatus = 'loading' | 'available' | 'unavailable' | 'failed'
export type MusicSourceErrorCode = 'unavailable' | 'authentication-required' | 'network' | 'rate-limited' | 'unknown'

export interface MusicSourceError {
  readonly code: MusicSourceErrorCode
  /** A fixed, user-safe message. Provider details, URLs, paths, and credentials are never included. */
  readonly message: string
  readonly retryable: boolean
}

export interface MusicSourceCapabilities {
  readonly browse: {
    readonly tracks: boolean
    readonly albums: boolean
    readonly artists: boolean
    readonly playlists: boolean
  }
  readonly canSearch: boolean
}

export interface MusicSourceAvailability {
  readonly status: MusicSourceAvailabilityStatus
  readonly error?: MusicSourceError
}

/** Immutable runtime status reported by a MusicSourceLifecycleManager. */
export interface MusicSourceStatusSnapshot {
  readonly sourceId: string
  readonly status: MusicSourceAvailabilityStatus
  readonly error: MusicSourceError | null
}

/**
 * A capability-based boundary for one explicitly registered source.
 *
 * `id` must be stable and unique across the application's registered sources.
 * Entity IDs only need to be unique within that source. Consumers should use
 * `SourceEntityReference` (the pair `(source.id, entity.id)`) as cross-source
 * identity. Entity type, source ID, and raw entity ID together define identity.
 * Returned tracks must set `track.sourceId` to this source's `id`.
 *
 * An unsupported operation is represented by both a false capability and an
 * absent method. Implementations must not provide methods for unsupported
 * capabilities. A supported operation may still fail at runtime and should
 * reject with a `MusicSourceError`.
 *
 * Playback and playlist mutation are intentionally not part of this contract
 * yet. They need concrete, source-safe operations before they can be exposed;
 * in particular, sources must not return arbitrary playback URLs.
 */
export interface MusicSource {
  readonly id: string
  readonly name: string
  readonly kind: MusicSourceKind
  readonly capabilities: MusicSourceCapabilities
  /** Initial availability only; lifecycle managers keep subsequent state separately. */
  readonly availability: MusicSourceAvailability
  listTracks?(): Promise<Track[]>
  listAlbums?(): Promise<Album[]>
  listArtists?(): Promise<Artist[]>
  listPlaylists?(): Promise<Playlist[]>
  search?(query: string): Promise<Track[]>
}
