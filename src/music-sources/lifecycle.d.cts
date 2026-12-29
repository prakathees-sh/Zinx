import type { MusicSourceAvailabilityStatus, MusicSourceError, MusicSourceStatusSnapshot } from './types'
import type { MusicSourceRegistry } from './registry.cjs'

export const ALLOWED_TRANSITIONS: Readonly<Record<MusicSourceAvailabilityStatus, readonly MusicSourceAvailabilityStatus[]>>

export type MusicSourceStatusListener = (snapshot: MusicSourceStatusSnapshot) => void

export class MusicSourceLifecycleManager {
  constructor(registry: MusicSourceRegistry)
  /** Returns undefined when the valid source ID is not registered. */
  getStatus(sourceId: string): MusicSourceStatusSnapshot | undefined
  /** Returns a frozen array of frozen snapshots in source registration order. */
  listStatuses(): readonly MusicSourceStatusSnapshot[]
  /** Invalid transitions, statuses, and errors throw; unknown source IDs throw RangeError. */
  transition(sourceId: string, nextStatus: MusicSourceAvailabilityStatus, error?: MusicSourceError): MusicSourceStatusSnapshot
  /** Listener notifications are synchronous, ordered, and do not emit an initial snapshot. */
  subscribe(listener: MusicSourceStatusListener): () => void
}
