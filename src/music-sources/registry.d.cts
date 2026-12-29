import type { MusicSource } from './types'

/** Instance-owned registry. `get` returns undefined for a valid but unknown ID. */
export class MusicSourceRegistry {
  register(source: MusicSource): MusicSource
  get(id: string): MusicSource | undefined
  has(id: string): boolean
  /** Returns a new array in registration order; mutating it does not change the registry. */
  list(): MusicSource[]
}
