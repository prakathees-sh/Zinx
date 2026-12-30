import { useEffect, useRef, useState } from 'react'
import { createDiagnosticsLog } from '../../diagnostics/diagnostics.cjs'
import { fromMusicSourceError } from '../../diagnostics/errors.cjs'
import type { FolderAvailability } from '../../library/desktopBridge'
import { searchTracks } from '../../library/search.cjs'
import type { Track } from '../../library/types'
import { DEFAULT_LOCAL_SOURCE_ID, createLocalMusicSource } from '../../music-sources/localSource.cjs'
import { createMusicSourceRuntime } from '../../music-sources/runtime.cjs'
import type { MusicSourceDescriptor, MusicSourceRuntime } from '../../music-sources/runtime.cjs'

export function useMusicSources({
  tracks,
  libraryLoadState,
  folderStatuses,
  isDesktop,
}: {
  tracks: Track[]
  libraryLoadState: 'loading' | 'loaded' | 'failed'
  folderStatuses: FolderAvailability[]
  isDesktop: boolean
}) {
  const tracksRef = useRef(tracks)
  tracksRef.current = tracks

  const [diagnostics] = useState(() => createDiagnosticsLog({ maxEntries: 100 }))
  const [runtime] = useState<MusicSourceRuntime>(() => {
    const instance = createMusicSourceRuntime()
    if (isDesktop) {
      const localSource = createLocalMusicSource({
        id: DEFAULT_LOCAL_SOURCE_ID,
        name: 'Local Library',
        initialStatus: 'loading',
        getTracks: () => tracksRef.current,
        searchTracks: (query) => searchTracks(tracksRef.current, query),
      })
      instance.registerSource(localSource)
    }
    return instance
  })

  const lastVersionRef = useRef(runtime.getVersion())
  const [sources, setSources] = useState<readonly MusicSourceDescriptor[]>(() => runtime.listSources())

  useEffect(() => {
    return runtime.subscribe((event) => {
      if (event.version < lastVersionRef.current) return
      lastVersionRef.current = event.version
      setSources(event.sources)
      if (event.snapshot.status === 'failed' && event.snapshot.error) {
        const appError = fromMusicSourceError(event.snapshot.error, { sourceId: event.snapshot.sourceId })
        diagnostics.record({
          severity: 'error',
          component: `music-source:${event.snapshot.sourceId}`,
          code: appError.code,
          message: appError.message,
          context: { retryable: appError.retryable },
        })
      } else {
        diagnostics.record({
          severity: event.snapshot.status === 'unavailable' ? 'warn' : 'info',
          component: `music-source:${event.snapshot.sourceId}`,
          message: `Source status changed to ${event.snapshot.status}.`,
        })
      }
    })
  }, [diagnostics, runtime])

  useEffect(() => {
    if (!isDesktop) return
    runtime.syncLocalSourceStatus(DEFAULT_LOCAL_SOURCE_ID, {
      loadState: libraryLoadState,
      trackCount: tracks.length,
      folderStatuses,
    })
  }, [folderStatuses, isDesktop, libraryLoadState, runtime, tracks.length])

  const localSourceStatus = sources.find((source) => source.id === DEFAULT_LOCAL_SOURCE_ID) ?? null

  return {
    runtime,
    diagnostics,
    sources,
    localSourceStatus,
  }
}
