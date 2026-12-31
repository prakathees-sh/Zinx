import type * as SourceIdentity from '../library/sourceIdentity.cjs'
import type * as RendererIdentity from '../library/rendererIdentity.cjs'
import type * as Queue from '../library/queue.cjs'
import type * as Search from '../library/search.cjs'
import type * as Grouping from '../library/grouping.cjs'
import type * as LibraryBrowse from '../library/libraryBrowse.cjs'
import type * as MusicSourceContract from '../music-sources/contract.cjs'
import type * as MusicSourceRegistry from '../music-sources/registry.cjs'
import type * as MusicSourceLifecycle from '../music-sources/lifecycle.cjs'
import type * as MusicSourceRuntime from '../music-sources/runtime.cjs'
import type * as LocalMusicSource from '../music-sources/localSource.cjs'
import type * as PlatformCapabilities from '../platform/capabilities.cjs'
import type * as Errors from '../diagnostics/errors.cjs'
import type * as Diagnostics from '../diagnostics/diagnostics.cjs'
import type * as Equalizer from '../player/equalizer.cjs'
import type * as Visualizer from '../player/visualizer.cjs'

export const sourceIdentity: typeof SourceIdentity
export const rendererIdentity: typeof RendererIdentity
export const queue: typeof Queue
export const search: typeof Search
export const grouping: typeof Grouping
export const libraryBrowse: typeof LibraryBrowse
export const musicSourceContract: typeof MusicSourceContract
export const musicSourceRegistry: typeof MusicSourceRegistry
export const musicSourceLifecycle: typeof MusicSourceLifecycle
export const musicSourceRuntime: typeof MusicSourceRuntime
export const localMusicSource: typeof LocalMusicSource
export const platformCapabilities: typeof PlatformCapabilities
export const errors: typeof Errors
export const diagnostics: typeof Diagnostics
export const equalizer: typeof Equalizer
export const visualizer: typeof Visualizer
