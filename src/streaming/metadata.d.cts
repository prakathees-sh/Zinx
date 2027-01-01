import type { Track } from '../library/types'
import type { ArtworkAccentCache } from '../ui/utils/artworkAccent.cjs'
import type { StreamingTrackUnavailableReason } from './contract.cjs'

export interface ArtworkUrlValidationResult {
  readonly valid: boolean
  readonly url: string | null
  readonly reason: string | null
}

export interface NormalizedProviderArtist {
  readonly entityType: 'artist'
  readonly sourceId: string
  readonly id: string
  readonly identityKey: string
  readonly name: string
  readonly imageUrl: string | null
  readonly genres: readonly string[]
  readonly isIncomplete: boolean
  readonly metadataUpdatedAt: number | null
}

export interface NormalizedProviderAlbum {
  readonly entityType: 'album'
  readonly sourceId: string
  readonly id: string
  readonly identityKey: string
  readonly title: string
  readonly artists: readonly string[]
  readonly artworkUrl: string | null
  readonly releaseDate: string | null
  readonly year: number | null
  readonly trackCount: number | null
  readonly isIncomplete: boolean
  readonly metadataUpdatedAt: number | null
}

export interface NormalizedProviderTrackMetadata {
  readonly entityType: 'track'
  readonly sourceId: string
  readonly id: string
  readonly identityKey: string
  readonly title: string
  readonly artists: readonly string[]
  readonly album: string | null
  readonly albumId: string | null
  readonly albumIdentityKey: string | null
  readonly durationSeconds: number | null
  readonly artworkUrl: string | null
  readonly releaseDate: string | null
  readonly trackNumber: number | null
  readonly discNumber: number | null
  readonly isExplicit: boolean
  readonly isAvailable: boolean
  readonly unavailableReason: StreamingTrackUnavailableReason | null
  readonly isIncomplete: boolean
  readonly metadataUpdatedAt: number | null
}

export interface MetadataCacheStats {
  readonly size: number
  readonly maxEntries: number
  readonly hits: number
  readonly misses: number
  readonly evictions: number
  readonly invalidations: number
  readonly artworkAccentCacheSize: number
}

export type CachedStreamingEntity =
  | NormalizedProviderTrackMetadata
  | NormalizedProviderAlbum
  | NormalizedProviderArtist

export interface MetadataCacheOptions {
  maxEntries?: number
  ttlMs?: number
  now?: () => number
  accentMaxEntries?: number
  artworkAccentCache?: ArtworkAccentCache
}

export interface MetadataCache {
  get(identityKey: string): CachedStreamingEntity | undefined
  has(identityKey: string): boolean
  set(entity: CachedStreamingEntity): string
  invalidateEntry(identityKey: string): boolean
  invalidateProvider(sourceId: string): number
  notifyProviderUpdated(sourceId: string): number
  invalidateAll(): void
  resolveTrackAccent(
    artworkUrl: string | null | undefined,
    options?: {
      fallbackColor?: string
      decodePixels?: (url: string) => Promise<Uint8ClampedArray | number[]>
    },
  ): Promise<string>
  getArtworkAccentCache(): ArtworkAccentCache
  getStats(): MetadataCacheStats
}

export const DEFAULT_UNKNOWN_ARTIST: 'Unknown Artist'
export const DEFAULT_UNTITLED_TRACK: 'Untitled Track'
export const DEFAULT_UNTITLED_ALBUM: 'Untitled Album'

export function validateArtworkUrl(value: unknown): ArtworkUrlValidationResult
export function normalizeArtworkUrl(value: unknown, options?: { strict?: boolean }): string | null
export function normalizeProviderArtist(providerId: string, raw: unknown): NormalizedProviderArtist
export function normalizeProviderAlbum(providerId: string, raw: unknown): NormalizedProviderAlbum
export function normalizeProviderTrackMetadata(providerId: string, raw: unknown): NormalizedProviderTrackMetadata
export function toTrackDisplayMetadata(normalizedTrack: NormalizedProviderTrackMetadata): Track
export function createMetadataCache(options?: MetadataCacheOptions): MetadataCache
