import { useCallback, useEffect, useRef, useState } from 'react'
import { tracks as mockTracks } from '../../library/mockData'
import type { Track } from '../../library/types'
import type { FolderAvailability, LibrarySnapshot, ZinxDesktopBridge } from '../../library/desktopBridge'
import { canStartLibraryOperation } from '../../library/libraryViewState.cjs'
import type { PendingOperation } from '../types'

interface UseLibraryOptions {
  desktop: ZinxDesktopBridge | undefined
  onSnapshot: (snapshot: LibrarySnapshot) => void
}

export function useLibrary({ desktop, onSnapshot }: UseLibraryOptions) {
  const [localTracks, setLocalTracks] = useState<Track[]>([])
  const [libraryLoadState, setLibraryLoadState] = useState<'loading' | 'loaded' | 'failed'>(desktop ? 'loading' : 'loaded')
  const [pendingOperation, setPendingOperation] = useState<PendingOperation>(desktop ? 'loading' : null)
  const pendingOperationRef = useRef<PendingOperation>(desktop ? 'loading' : null)
  const [folderStatuses, setFolderStatuses] = useState<FolderAvailability[]>([])
  const [libraryNotice, setLibraryNotice] = useState('')
  const [libraryError, setLibraryError] = useState('')

  const onSnapshotRef = useRef(onSnapshot)
  useEffect(() => {
    onSnapshotRef.current = onSnapshot
  }, [onSnapshot])

  const activeTracks = desktop ? localTracks : mockTracks

  const applyLibrarySnapshot = useCallback((snapshot: LibrarySnapshot, announce: boolean) => {
    setLocalTracks(snapshot.tracks)
    setLibraryLoadState('loaded')
    setFolderStatuses(snapshot.folderStatuses ?? [])
    setLibraryError('')
    setLibraryNotice(snapshot.notice ?? (announce ? `Library refreshed · ${snapshot.tracks.length} tracks` : ''))
    onSnapshotRef.current(snapshot)
  }, [])

  useEffect(() => {
    if (!desktop) return
    let active = true
    desktop.getLibrary()
      .then((snapshot) => {
        if (active) applyLibrarySnapshot(snapshot, false)
      })
      .catch(() => {
        if (active) {
          setLibraryLoadState('failed')
          setLibraryError('The local library could not be loaded. Try again or add a music folder.')
        }
      })
      .finally(() => {
        if (active) {
          pendingOperationRef.current = null
          setPendingOperation(null)
        }
      })
    return () => { active = false }
  }, [applyLibrarySnapshot, desktop])

  const runOperation = useCallback(async (op: Exclude<PendingOperation, null>, task: () => Promise<void>) => {
    if (!desktop || !canStartLibraryOperation(pendingOperationRef.current)) return
    pendingOperationRef.current = op
    setPendingOperation(op)
    try {
      await task()
    } finally {
      pendingOperationRef.current = null
      setPendingOperation(null)
    }
  }, [desktop])

  const addMusicFolder = useCallback(() => runOperation('adding', async () => {
    try {
      const snapshot = await desktop!.addMusicFolder()
      if (snapshot) applyLibrarySnapshot(snapshot, true)
    } catch {
      setLibraryError('ZINX could not add that folder. Check its permissions and try again.')
    }
  }), [applyLibrarySnapshot, desktop, runOperation])

  const rescanFolders = useCallback(() => runOperation('scanning', async () => {
    try {
      applyLibrarySnapshot(await desktop!.rescanFolders(), true)
    } catch {
      setLibraryError('The selected folders could not be rescanned. Your current library is still available.')
    }
  }), [applyLibrarySnapshot, desktop, runOperation])

  const rescanFolder = useCallback((folderPath: string) => runOperation('rescanning-folder', async () => {
    try {
      applyLibrarySnapshot(await desktop!.rescanFolder(folderPath), true)
    } catch {
      setLibraryError('That folder could not be rescanned. Your current library is still available.')
    }
  }), [applyLibrarySnapshot, desktop, runOperation])

  const removeMusicFolder = useCallback((folderPath: string) => runOperation('removing', async () => {
    try {
      applyLibrarySnapshot(await desktop!.removeMusicFolder(folderPath), true)
    } catch {
      setLibraryError('That folder could not be removed. Your current library has not been changed.')
    }
  }), [applyLibrarySnapshot, desktop, runOperation])

  const retryLibraryLoad = useCallback(() => runOperation('loading', async () => {
    setLibraryLoadState('loading')
    setLibraryError('')
    try {
      applyLibrarySnapshot(await desktop!.getLibrary(), false)
    } catch {
      setLibraryLoadState('failed')
      setLibraryError('The local library could not be loaded. Try again or add a music folder.')
    }
  }), [applyLibrarySnapshot, desktop, runOperation])

  return {
    activeTracks,
    libraryLoadState,
    pendingOperation,
    folderStatuses,
    libraryNotice,
    libraryError,
    setLibraryNotice,
    setLibraryError,
    addMusicFolder,
    rescanFolders,
    rescanFolder,
    removeMusicFolder,
    retryLibraryLoad,
  }
}
