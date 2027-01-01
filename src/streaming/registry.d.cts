import type { MusicSource } from '../music-sources/types'
import type { StreamingError, StreamingProvider, StreamingProviderAvailabilityStatus } from './contract.cjs'

export class StreamingProviderRegistry {
  register(provider: unknown): StreamingProvider
  get(id: string): StreamingProvider | undefined
  has(id: string): boolean
  list(): readonly StreamingProvider[]
  remove(id: string): boolean
  evaluateAvailability(
    id: string,
    regionCode?: string,
  ): { available: boolean; status: StreamingProviderAvailabilityStatus; error: StreamingError | null }
  toMusicSources(): readonly MusicSource[]
}
