import type { FolderAvailability } from '../library/desktopBridge'
import type { MusicSourceLifecycleManager } from './lifecycle.cjs'
import type { MusicSourceRegistry } from './registry.cjs'
import type {
  MusicSource,
  MusicSourceAvailabilityStatus,
  MusicSourceCapabilities,
  MusicSourceError,
  MusicSourceErrorCode,
  MusicSourceKind,
  MusicSourceStatusSnapshot,
} from './types'

export interface MusicSourceDescriptor {
  readonly id: string
  readonly name: string
  readonly kind: MusicSourceKind
  readonly capabilities: MusicSourceCapabilities
  readonly status: MusicSourceAvailabilityStatus
  readonly error: MusicSourceError | null
}

export interface MusicSourceRuntimeEvent {
  readonly version: number
  readonly snapshot: MusicSourceStatusSnapshot
  readonly sources: readonly MusicSourceDescriptor[]
}

export interface MusicSourceRuntime {
  readonly registry: MusicSourceRegistry
  readonly lifecycle: MusicSourceLifecycleManager
  getVersion(): number
  registerSource(source: MusicSource): MusicSourceDescriptor
  getSource(id: string): MusicSourceDescriptor | undefined
  hasSource(id: string): boolean
  listSources(): readonly MusicSourceDescriptor[]
  getSourceStatus(id: string): MusicSourceStatusSnapshot | undefined
  listSourceStatuses(): readonly MusicSourceStatusSnapshot[]
  setSourceStatus(id: string, nextStatus: MusicSourceAvailabilityStatus, error?: MusicSourceError): MusicSourceStatusSnapshot
  markSourceFailed(id: string, code?: MusicSourceErrorCode, retryable?: boolean): MusicSourceStatusSnapshot
  syncLocalSourceStatus(
    id: string,
    state: { loadState: 'loading' | 'loaded' | 'failed'; trackCount?: number; folderStatuses?: FolderAvailability[] },
  ): MusicSourceStatusSnapshot | undefined
  subscribe(listener: (event: MusicSourceRuntimeEvent) => void): () => void
}

export function createMusicSourceRuntime(): MusicSourceRuntime
