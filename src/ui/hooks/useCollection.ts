import { useCallback, useMemo, useState } from 'react'
import { playlists as mockPlaylists, recentlyPlayedIds } from '../../library/mockData'
import type { LocalPlaylistRecord, Playlist, Track } from '../../library/types'
import type { LibrarySnapshot, ZinxDesktopBridge } from '../../library/desktopBridge'
import { LOCAL_LIBRARY_SOURCE_ID } from '../../library/playbackLifecycle.cjs'
import { MOCK_LIBRARY_SOURCE_ID, getPlaylistIdentityKey, getTrackIdentityKey } from '../../library/rendererIdentity.cjs'
import type { DisplayPlaylist } from '../types'

interface UseCollectionOptions {
  desktop: ZinxDesktopBridge | undefined
  onError: (message: string) => void
  onNotice: (message: string) => void
  onPlaylistDeleted: () => void
}

export function useCollection({ desktop, onError, onNotice, onPlaylistDeleted }: UseCollectionOptions) {
  const [localPlaylists, setLocalPlaylists] = useState<LocalPlaylistRecord[]>([])
  const [liked, setLiked] = useState<string[]>(() =>
    desktop ? [] : [getTrackIdentityKey({ id: 'still-water-1', sourceId: MOCK_LIBRARY_SOURCE_ID })],
  )
  const [recent, setRecent] = useState<string[]>(() =>
    desktop ? [] : recentlyPlayedIds.map((id) => getTrackIdentityKey({ id, sourceId: MOCK_LIBRARY_SOURCE_ID })),
  )

  const likedKeySet = useMemo(() => new Set(liked), [liked])

  const displayPlaylists = useMemo<DisplayPlaylist[]>(() => {
    if (desktop) {
      return localPlaylists.map((playlist) => ({
        key: getPlaylistIdentityKey(LOCAL_LIBRARY_SOURCE_ID, playlist),
        id: playlist.id,
        sourceId: LOCAL_LIBRARY_SOURCE_ID,
        name: playlist.name,
        description: playlist.description,
        trackKeys: playlist.trackRefs.map((ref) => getTrackIdentityKey({ id: ref.id, sourceId: ref.sourceId })),
        createdAt: playlist.createdAt,
        updatedAt: playlist.updatedAt,
        rawPlaylist: playlist,
      }))
    }
    return mockPlaylists.map((playlist: Playlist) => ({
      key: getPlaylistIdentityKey(MOCK_LIBRARY_SOURCE_ID, playlist),
      id: playlist.id,
      sourceId: MOCK_LIBRARY_SOURCE_ID,
      name: playlist.name,
      description: playlist.description,
      trackKeys: playlist.trackIds.map((id) => getTrackIdentityKey({ id, sourceId: MOCK_LIBRARY_SOURCE_ID })),
    }))
  }, [desktop, localPlaylists])

  const applyCollectionSnapshot = useCallback((snapshot: LibrarySnapshot) => {
    if (Array.isArray(snapshot.playlists)) setLocalPlaylists(snapshot.playlists)
    if (Array.isArray(snapshot.likedTracks)) {
      setLiked(snapshot.likedTracks.map((ref) => getTrackIdentityKey({ id: ref.id, sourceId: ref.sourceId })))
    }
    if (Array.isArray(snapshot.recentHistory)) {
      setRecent(snapshot.recentHistory.map((entry) => getTrackIdentityKey({ id: entry.id, sourceId: entry.sourceId })))
    }
  }, [])

  const recordPlayed = useCallback((track: Track) => {
    const trackKey = getTrackIdentityKey(track)
    if (desktop) {
      void desktop.recordPlayedTrack({ sourceId: track.sourceId, id: track.id })
        .then((nextSnapshot) => applyCollectionSnapshot(nextSnapshot))
        .catch(() => onError('Could not save listening history.'))
    } else {
      setRecent((keys) => [trackKey, ...keys.filter((key) => key !== trackKey)].slice(0, 50))
    }
  }, [applyCollectionSnapshot, desktop, onError])

  const toggleLike = useCallback(async (track: Track) => {
    const trackKey = getTrackIdentityKey(track)
    if (!desktop) {
      setLiked((items) => items.includes(trackKey) ? items.filter((item) => item !== trackKey) : [...items, trackKey])
      return
    }
    try {
      const nextSnapshot = await desktop.toggleLikedTrack({ sourceId: track.sourceId, id: track.id })
      applyCollectionSnapshot(nextSnapshot)
      onError('')
    } catch {
      onError('Could not update liked tracks.')
    }
  }, [applyCollectionSnapshot, desktop, onError])

  const createPlaylist = useCallback(async (name: string, description?: string): Promise<boolean> => {
    if (!desktop) return false
    const trimmed = name.trim()
    if (!trimmed) return false
    try {
      const nextSnapshot = await desktop.createPlaylist({
        name: trimmed,
        ...(description !== undefined ? { description } : {}),
      })
      applyCollectionSnapshot(nextSnapshot)
      onError('')
      onNotice(nextSnapshot.notice ?? '')
      return true
    } catch {
      onError('Could not create playlist. Enter a valid playlist name and try again.')
      return false
    }
  }, [applyCollectionSnapshot, desktop, onError, onNotice])

  const renamePlaylist = useCallback(async (playlistId: string, name: string, description?: string): Promise<boolean> => {
    if (!desktop) return false
    const trimmed = name.trim()
    if (!trimmed) return false
    try {
      const nextSnapshot = await desktop.renamePlaylist({ id: playlistId, name: trimmed, description })
      applyCollectionSnapshot(nextSnapshot)
      onError('')
      onNotice(nextSnapshot.notice ?? '')
      return true
    } catch {
      onError('Could not rename playlist.')
      return false
    }
  }, [applyCollectionSnapshot, desktop, onError, onNotice])

  const deletePlaylist = useCallback(async (playlistId: string): Promise<boolean> => {
    if (!desktop) return false
    try {
      const nextSnapshot = await desktop.deletePlaylist({ id: playlistId })
      applyCollectionSnapshot(nextSnapshot)
      onPlaylistDeleted()
      onError('')
      onNotice(nextSnapshot.notice ?? '')
      return true
    } catch {
      onError('Could not delete playlist.')
      return false
    }
  }, [applyCollectionSnapshot, desktop, onError, onNotice, onPlaylistDeleted])

  const addTrackToPlaylist = useCallback(async (playlistId: string, track: Track) => {
    if (!desktop) return
    try {
      const nextSnapshot = await desktop.addTrackToPlaylist({
        id: playlistId,
        trackRef: { sourceId: track.sourceId, id: track.id },
      })
      applyCollectionSnapshot(nextSnapshot)
      onError('')
      if (nextSnapshot.notice) onNotice(nextSnapshot.notice)
    } catch {
      onError('Could not add track to playlist.')
    }
  }, [applyCollectionSnapshot, desktop, onError, onNotice])

  const removeTrackFromPlaylist = useCallback(async (playlistId: string, trackRefToRemove: { sourceId: string; id: string }) => {
    if (!desktop) return
    try {
      const nextSnapshot = await desktop.removeTrackFromPlaylist({ id: playlistId, trackRef: trackRefToRemove })
      applyCollectionSnapshot(nextSnapshot)
      onError('')
      if (nextSnapshot.notice) onNotice(nextSnapshot.notice)
    } catch {
      onError('Could not remove track from playlist.')
    }
  }, [applyCollectionSnapshot, desktop, onError, onNotice])

  const reorderPlaylistTrack = useCallback(async (playlistId: string, fromIndex: number, toIndex: number) => {
    if (!desktop) return
    try {
      const nextSnapshot = await desktop.reorderPlaylistTrack({ id: playlistId, fromIndex, toIndex })
      applyCollectionSnapshot(nextSnapshot)
      onError('')
    } catch {
      onError('Could not reorder playlist tracks.')
    }
  }, [applyCollectionSnapshot, desktop, onError])

  return {
    localPlaylists,
    displayPlaylists,
    liked,
    likedKeySet,
    recent,
    applyCollectionSnapshot,
    recordPlayed,
    toggleLike,
    createPlaylist,
    renamePlaylist,
    deletePlaylist,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
    reorderPlaylistTrack,
  }
}
