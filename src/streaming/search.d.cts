import type { Track } from '../library/types'
import type { StreamingError } from './contract.cjs'
import type { MetadataCache } from './metadata.cjs'
import type { StreamingProviderRegistry } from './registry.cjs'

export type SearchAggregateState =
  | 'idle'
  | 'loading'
  | 'populated'
  | 'empty'
  | 'partial'
  | 'unavailable'
  | 'failed'
  | 'cancelled'

export type ProviderSearchStatus =
  | 'loading'
  | 'available'
  | 'empty'
  | 'unavailable'
  | 'failed'
  | 'unsupported-region'
  | 'cancelled'

export interface ProviderSearchOutcome {
  readonly providerId: string
  readonly providerName: string
  readonly kind: 'local' | 'authorized-service'
  readonly status: ProviderSearchStatus
  readonly tracks: readonly Track[]
  readonly total: number
  readonly hasMore: boolean
  readonly error: StreamingError | null
}

export interface AggregatedSearchResult {
  readonly state: SearchAggregateState
  readonly query: string
  readonly tracks: readonly Track[]
  readonly providers: readonly ProviderSearchOutcome[]
  readonly hasErrors: boolean
  readonly cancelled: boolean
}

export interface LocalSearchSourceLike {
  id?: string
  name?: string
  search: (query: string) => Track[] | Promise<Track[]>
}

export interface SearchProvidersOptions {
  query?: string
  streamingRegistry?: StreamingProviderRegistry
  localSource?: LocalSearchSourceLike
  localTracks?: Track[]
  regionCode?: string
  providerIds?: readonly string[]
  signal?: AbortSignal
  metadataCache?: MetadataCache
  timeoutMs?: number
}

export interface SearchCoordinatorSnapshot extends AggregatedSearchResult {
  readonly requestId: number
  readonly updatedAt: number | null
}

export interface SearchCoordinatorResult extends AggregatedSearchResult {
  readonly requestId: number
  readonly stale: boolean
}

export interface SearchCoordinator {
  search(query: string, overrides?: Omit<SearchProvidersOptions, 'query' | 'signal'>): Promise<SearchCoordinatorResult>
  cancel(): void
  getState(): SearchCoordinatorSnapshot
  subscribe(listener: (state: SearchCoordinatorSnapshot) => void): () => void
  invalidateProvider(sourceId: string): number
}

export const SEARCH_STATES: readonly SearchAggregateState[]
export const PROVIDER_SEARCH_STATUSES: readonly ProviderSearchStatus[]

export function deduplicateTracksByIdentity<T extends { sourceId: string; id: string }>(tracks: readonly T[]): readonly T[]
export function searchProviders(options?: SearchProvidersOptions): Promise<AggregatedSearchResult>
export function createSearchCoordinator(defaultOptions?: Omit<SearchProvidersOptions, 'query' | 'signal'>): SearchCoordinator
