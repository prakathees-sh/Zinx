import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { albums, playlists, recentlyPlayedIds, tracks } from '../library/mockData'
import { searchTracks } from '../library/search.cjs'
import { activateTrackClick, getSearchKeyAction, getSearchPresentation } from '../library/searchExperience.cjs'
import type { MockAlbum } from '../library/mockData'
import type { Album, LocalPlaylistRecord, Playlist, Track } from '../library/types'
import type { FolderAvailability, LibrarySnapshot, PlayerPreferences } from '../library/desktopBridge'
import { LOCAL_LIBRARY_SOURCE_ID, applyPlaybackSnapshot, getAudioSourceError, getLocalPreferenceTrackId } from '../library/playbackLifecycle.cjs'
import { canStartLibraryOperation, getLibraryMessages, getLibraryOperationFeedback, getLibraryViewState } from '../library/libraryViewState.cjs'
import { MOCK_LIBRARY_SOURCE_ID, getPlaylistIdentityKey, getTrackIdentityKey } from '../library/rendererIdentity.cjs'
import {
  aggregateAlbums,
  aggregateArtists,
  canGoBack,
  canGoForward,
  createNavigationHistory,
  getCurrentRoute,
  goBack,
  goForward,
  pushNavigation,
  reconcileNavigationRoute,
  replaceCurrentNavigation,
  sortAlbums,
  sortArtists,
  sortPlaylists,
  sortTracks,
} from '../library/libraryBrowse.cjs'
import type { AggregatedAlbum, LibraryFilter, LibrarySortMode, NavigationHistory, NavigationRoute } from '../library/libraryBrowse.cjs'
import {
  appendToQueue,
  clearQueue,
  createEmptyQueue,
  getNextTrack,
  getPreviousTrack,
  getUpcomingTracks,
  isCurrentPlaybackGeneration,
  reconcileQueueWithLibrary,
  removeFromQueue,
  reorderQueue,
  selectQueueIndex,
  selectQueueTrack,
  setQueue,
} from '../library/queue.cjs'
import type { PlaybackContext, QueueState } from '../library/queue.cjs'
import { AudioEngine } from '../player/AudioEngine'

interface QualifiedAlbumEntry {
  key: string
  sourceId: string
  album: MockAlbum
}

type Page = 'Home' | 'Search' | 'Your Library'
type IconName = 'home' | 'search' | 'library' | 'plus' | 'heart' | 'chevron' | 'more' | 'back' | 'forward' | 'play' | 'pause' | 'shuffle' | 'previous' | 'next' | 'repeat' | 'volume' | 'queue' | 'close' | 'music' | 'clock' | 'disc'

function Icon({ name, size = 19 }: { name: IconName; size?: number }) {
  const path: Record<IconName, ReactNode> = {
    home: <><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z" /></>, search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 5 5" /></>, library: <><path d="M4 4v16M8 4v16M12 5l4 14M16 4l4 16" /></>, plus: <><path d="M12 5v14M5 12h14" /></>, heart: <><path d="M20.8 8.7c0 4.1-8.8 10-8.8 10s-8.8-5.9-8.8-10a4.7 4.7 0 0 1 8.8-2.3 4.7 4.7 0 0 1 8.8 2.3Z" /></>, chevron: <path d="m9 18 6-6-6-6" />, more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>, back: <path d="m15 18-6-6 6-6" />, forward: <path d="m9 18 6-6-6-6" />, play: <path d="m8 5 12 7-12 7z" fill="currentColor" stroke="none" />, pause: <path d="M8 5h3v14H8zM15 5h3v14h-3z" fill="currentColor" stroke="none" />, shuffle: <><path d="m17 3 4 4-4 4M3 17l5-5m4-4 5-5m0 14 4 4m-4-4 4-4M3 7h2a5 5 0 0 1 4 2l2 3a5 5 0 0 0 4 2h6" /></>, previous: <><path d="M6 5v14m12-14L8 12l10 7z" fill="currentColor" stroke="none" /></>, next: <><path d="M18 5v14M6 5l10 7-10 7z" fill="currentColor" stroke="none" /></>, repeat: <><path d="m17 2 4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4m14-1v2a3 3 0 0 1-3 3H3" /></>, volume: <><path d="M11 5 6 9H3v6h3l5 4zM15 9a5 5 0 0 1 0 6m3-9a9 9 0 0 1 0 12" /></>, queue: <><path d="M4 6h12M4 11h12M4 16h7m4-2 5 3-5 3z" /></>, close: <path d="m6 6 12 12M18 6 6 18" />, music: <><path d="M9 18V5l12-2v13M9 18a3 3 0 1 1-3-3c1.7 0 3 1.3 3 3Zm12-2a3 3 0 1 1-3-3c1.7 0 3 1.3 3 3Z" /></>, clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>, disc: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2" /></>,
  }
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{path[name]}</svg>
}

export default function App() {
  const desktop = window.zinx
  const [engine] = useState(() => desktop ? new AudioEngine() : null)
  const [navHistory, setNavHistory] = useState<NavigationHistory>(() => createNavigationHistory({ page: 'Home' }))
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [panelOpen, setPanelOpen] = useState(false)
  const [query, setQuery] = useState('')
  const searchInputRef = useRef<HTMLInputElement>(null)
  const searchFocusRequestedRef = useRef(false)
  const [selected, setSelected] = useState<Track | null>(desktop ? null : tracks[0])
  const [playing, setPlaying] = useState(false)
  const [progress, setProgress] = useState(0)
  const [duration, setDuration] = useState(desktop ? 0 : (tracks[0]?.durationMs ?? 0) / 1000)
  const [volume, setVolume] = useState(68)
  const [shuffle, setShuffle] = useState(false)
  const [repeat, setRepeat] = useState<0 | 1 | 2>(0)
  const [sort, setSort] = useState<LibrarySortMode>('Recently added')
  const [liked, setLiked] = useState<string[]>(() => desktop ? [] : [getTrackIdentityKey({ id: 'still-water-1', sourceId: MOCK_LIBRARY_SOURCE_ID })])
  const [recent, setRecent] = useState<string[]>(() => desktop ? [] : recentlyPlayedIds.map((id) => getTrackIdentityKey({ id, sourceId: MOCK_LIBRARY_SOURCE_ID })))
  const [localTracks, setLocalTracks] = useState<Track[]>([])
  const [localPlaylists, setLocalPlaylists] = useState<LocalPlaylistRecord[]>([])
  const [queue, setQueueState] = useState<QueueState>(() => createEmptyQueue())
  const queueRef = useRef<QueueState>(queue)
  const [newPlaylistName, setNewPlaylistName] = useState('')
  const [newPlaylistDescription, setNewPlaylistDescription] = useState('')
  const [showCreatePlaylist, setShowCreatePlaylist] = useState(false)
  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null)
  const [editingPlaylistName, setEditingPlaylistName] = useState('')
  const [editingPlaylistDescription, setEditingPlaylistDescription] = useState('')
  const [confirmDeletePlaylistId, setConfirmDeletePlaylistId] = useState<string | null>(null)
  const [libraryLoadState, setLibraryLoadState] = useState<'loading' | 'loaded' | 'failed'>(desktop ? 'loading' : 'loaded')
  const [pendingOperation, setPendingOperation] = useState<'loading' | 'scanning' | 'rescanning-folder' | 'removing' | 'adding' | null>(desktop ? 'loading' : null)
  const pendingOperationRef = useRef<'loading' | 'scanning' | 'rescanning-folder' | 'removing' | 'adding' | null>(desktop ? 'loading' : null)
  const [folderStatuses, setFolderStatuses] = useState<FolderAvailability[]>([])
  const [confirmRemovePath, setConfirmRemovePath] = useState<string | null>(null)
  const [libraryNotice, setLibraryNotice] = useState('')
  const [libraryError, setLibraryError] = useState('')
  const [playbackError, setPlaybackError] = useState('')
  const [muted, setMuted] = useState(false)
  const [accent, setAccent] = useState('#a7a9ae')
  const [prefsLoaded, setPrefsLoaded] = useState(!desktop)
  const repeatRef = useRef(repeat)
  const shuffleRef = useRef(shuffle)
  const trackRef = useRef(selected)
  const tracksRef = useRef<Track[]>(desktop ? [] : tracks)
  const progressRef = useRef(progress)
  const disposeTimer = useRef<number | null>(null)

  const currentRoute = getCurrentRoute(navHistory)
  const page: Page = currentRoute.page
  const libraryFilter: LibraryFilter = currentRoute.page === 'Your Library' ? currentRoute.filter : 'All'
  const currentDetail = currentRoute.page === 'Your Library' ? currentRoute.detail ?? null : null
  const playlistPage = currentDetail?.kind === 'playlist' ? currentDetail.key : null

  const activeTracks = desktop ? localTracks : tracks
  const aggregatedAlbums = useMemo<AggregatedAlbum[]>(() => aggregateAlbums(activeTracks), [activeTracks])
  const aggregatedArtists = useMemo(() => aggregateArtists(activeTracks), [activeTracks])
  const activeAlbumEntries = useMemo<QualifiedAlbumEntry[]>(() => {
    return aggregatedAlbums.map((entry) => ({
      key: entry.key,
      sourceId: entry.sourceId,
      album: ('palette' in entry.album
        ? entry.album
        : { ...entry.album, palette: albumPalette(entry.album.id), description: entry.album.title }) as MockAlbum,
    }))
  }, [aggregatedAlbums])
  const activeAlbums = useMemo(() => activeAlbumEntries.map((entry) => entry.album), [activeAlbumEntries])
  const displayPlaylists = useMemo<Array<{ key: string; id: string; sourceId: string; name: string; description?: string; trackKeys: string[]; createdAt?: number; updatedAt?: number; rawPlaylist?: LocalPlaylistRecord }>>(() => {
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
    return playlists.map((playlist: Playlist) => ({
      key: getPlaylistIdentityKey(MOCK_LIBRARY_SOURCE_ID, playlist),
      id: playlist.id,
      sourceId: MOCK_LIBRARY_SOURCE_ID,
      name: playlist.name,
      description: playlist.description,
      trackKeys: playlist.trackIds.map((id) => getTrackIdentityKey({ id, sourceId: MOCK_LIBRARY_SOURCE_ID })),
    }))
  }, [desktop, localPlaylists])

  useEffect(() => {
    if (engine) {
      const unsubscribe = engine.subscribe((state) => {
        setProgress(state.currentTime); progressRef.current = state.currentTime; setDuration(state.duration); setPlaying(state.playing)
        if (state.error) setPlaybackError(state.error)
        else if (state.playing) setPlaybackError('')
      })
      return unsubscribe
    }
    if (!playing || !selected) return
    const timer = window.setInterval(() => setProgress((value) => {
      if (value + 1 >= selected.durationMs / 1000) { setPlaying(false); return selected.durationMs / 1000 }
      return value + 1
    }), 1000)
    return () => window.clearInterval(timer)
  }, [engine, playing, selected])

  useEffect(() => {
    function handleSearchKeys(event: KeyboardEvent) {
      if (event.defaultPrevented) return
      const target = event.target instanceof HTMLElement ? event.target : null
      const targetIsEditable = Boolean(target && (target.isContentEditable || target.closest('input, textarea, select, [contenteditable="true"]')))
      const action = getSearchKeyAction({
        key: event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        isSearchPage: page === 'Search',
        query,
        targetIsEditable,
        targetIsSearchInput: target === searchInputRef.current,
      })
      if (action === 'none') return
      event.preventDefault()
      if (action === 'focus-search') {
        if (page === 'Search') searchInputRef.current?.focus()
        else { searchFocusRequestedRef.current = true; navigateTo({ page: 'Search', query }) }
      } else if (action === 'clear-query') {
        updateSearchQuery('')
        searchInputRef.current?.focus()
      } else {
        navigateTo({ page: 'Home' })
      }
    }
    window.addEventListener('keydown', handleSearchKeys)
    return () => window.removeEventListener('keydown', handleSearchKeys)
  }, [page, query])

  useEffect(() => {
    if (page === 'Search' && searchFocusRequestedRef.current) {
      searchFocusRequestedRef.current = false
      searchInputRef.current?.focus()
    }
  }, [page])

  useEffect(() => {
    if (!engine) return
    if (disposeTimer.current !== null) window.clearTimeout(disposeTimer.current)
    return () => { disposeTimer.current = window.setTimeout(() => engine.dispose(), 0) }
  }, [engine])

  useEffect(() => {
    repeatRef.current = repeat; shuffleRef.current = shuffle; trackRef.current = selected; tracksRef.current = activeTracks; progressRef.current = progress; queueRef.current = queue
  }, [repeat, shuffle, selected, activeTracks, progress, queue])

  useEffect(() => {
    if (!engine || !desktop) return
    engine.setEndedHandler(() => {
      if (repeatRef.current === 2) { engine.seek(0); void engine.play(); return }
      const next = getNextTrack(queueRef.current, { repeat: repeatRef.current, shuffle: shuffleRef.current, ignoreRepeatOne: true })
      if (next) {
        stepQueueTo(next.index, next.track)
        return
      }
      setPlaying(false)
    })
  }, [engine, desktop])

  useEffect(() => {
    if (!desktop) return
    let active = true
    desktop.getLibrary().then((snapshot) => { if (active) applyLibrarySnapshot(snapshot, false) }).catch(() => {
      if (active) { setLibraryLoadState('failed'); setLibraryError('The local library could not be loaded. Try again or add a music folder.') }
    }).finally(() => {
      if (active) { pendingOperationRef.current = null; setPendingOperation(null) }
    })
    return () => { active = false }
  }, [desktop])

  useEffect(() => { if (engine) { engine.setVolume(volume); engine.setMuted(muted) } }, [engine, volume, muted])

  useEffect(() => {
    if (!desktop || !prefsLoaded) return
    const preferences: PlayerPreferences = { volume, muted, shuffle, repeat, currentTrackId: getLocalPreferenceTrackId(selected), position: progressRef.current }
    void desktop.savePreferences(preferences)
  }, [desktop, prefsLoaded, volume, muted, shuffle, repeat, selected])

  useEffect(() => {
    if (!desktop || !prefsLoaded || !playing) return
    const timer = window.setInterval(() => { void desktop.savePreferences({ volume, muted, shuffle, repeat, currentTrackId: getLocalPreferenceTrackId(selected), position: progressRef.current }) }, 15000)
    return () => window.clearInterval(timer)
  }, [desktop, prefsLoaded, playing, volume, muted, shuffle, repeat, selected])

  useEffect(() => {
    if (!selected?.artworkUrl) { setAccent(selected ? albumPalette(selected.album?.id ?? selected.id) : '#a7a9ae'); return }
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas'); canvas.width = 8; canvas.height = 8
        const context = canvas.getContext('2d', { willReadFrequently: true }); if (!context) return
        context.drawImage(image, 0, 0, 8, 8)
        const pixels = context.getImageData(0, 0, 8, 8).data
        let red = 0; let green = 0; let blue = 0; let count = 0
        for (let index = 0; index < pixels.length; index += 4) { if (pixels[index + 3] > 100) { red += pixels[index]; green += pixels[index + 1]; blue += pixels[index + 2]; count += 1 } }
        if (count) setAccent(`rgb(${Math.round(red / count)}, ${Math.round(green / count)}, ${Math.round(blue / count)})`)
      } catch { setAccent(albumPalette(selected.album?.id ?? selected.id)) }
    }
    image.onerror = () => setAccent(albumPalette(selected.album?.id ?? selected.id))
    image.src = selected.artworkUrl
  }, [selected])

  const selectedTrackKey = selected ? getTrackIdentityKey(selected) : undefined
  const isSelectedLiked = Boolean(selectedTrackKey && liked.includes(selectedTrackKey))
  const selectedAlbum = (selected?.album as MockAlbum | undefined) ?? activeAlbums[0] ?? albums[0]
  const appStyle = { '--accent': accent, '--accent-soft': `${accent}28` } as CSSProperties
  const currentPlaylist = displayPlaylists.find((item) => item.key === playlistPage)
  const currentAlbumEntry = currentDetail?.kind === 'album' ? aggregatedAlbums.find((item) => item.key === currentDetail.key) ?? null : null
  const currentArtistEntry = currentDetail?.kind === 'artist' ? aggregatedArtists.find((item) => item.key === currentDetail.key) ?? null : null
  const currentArtistAlbums = useMemo(() => {
    if (!currentArtistEntry) return []
    const allowed = new Set(currentArtistEntry.albumKeys)
    return aggregatedAlbums.filter((entry) => allowed.has(entry.key))
  }, [aggregatedAlbums, currentArtistEntry])
  const currentPlaylistTrackItems = useMemo(() => {
    if (!currentPlaylist) return []
    const byKey = new Map(activeTracks.map((track) => [getTrackIdentityKey(track), track]))
    return currentPlaylist.trackKeys.map((key, index) => ({
      key,
      index,
      track: byKey.get(key) ?? null,
      ref: currentPlaylist.rawPlaylist?.trackRefs[index] ?? null,
    }))
  }, [activeTracks, currentPlaylist])
  const recentAlbumEntries = useMemo<QualifiedAlbumEntry[]>(() => {
    const seen = new Set<string>()
    const entries: QualifiedAlbumEntry[] = []
    for (const recentKey of recent) {
      const track = activeTracks.find((candidate) => getTrackIdentityKey(candidate) === recentKey)
      if (!track?.album) continue
      const match = aggregatedAlbums.find((entry) => entry.tracks.includes(track))
      if (!match || seen.has(match.key)) continue
      seen.add(match.key)
      entries.push({
        key: match.key,
        sourceId: match.sourceId,
        album: ('palette' in match.album
          ? match.album
          : { ...match.album, palette: albumPalette(match.album.id), description: match.album.title }) as MockAlbum,
      })
    }
    return entries
  }, [activeTracks, aggregatedAlbums, recent])
  const searchResults = useMemo(() => searchTracks(activeTracks, query), [query, activeTracks])
  const searchPresentation = getSearchPresentation(query, searchResults.length)
  const upcomingTracks = useMemo(() => getUpcomingTracks(queue), [queue])

  useEffect(() => {
    const available = {
      playlistKeys: new Set(displayPlaylists.map((item) => item.key)),
      albumKeys: new Set(aggregatedAlbums.map((item) => item.key)),
      artistKeys: new Set(aggregatedArtists.map((item) => item.key)),
    }
    const reconciled = reconcileNavigationRoute(currentRoute, available)
    if (reconciled !== currentRoute) {
      setNavHistory((prev) => replaceCurrentNavigation(prev, reconciled))
    }
  }, [aggregatedAlbums, aggregatedArtists, currentRoute, displayPlaylists])

  function applyCollectionSnapshot(snapshot: LibrarySnapshot) {
    if (Array.isArray(snapshot.playlists)) setLocalPlaylists(snapshot.playlists)
    if (Array.isArray(snapshot.likedTracks)) {
      setLiked(snapshot.likedTracks.map((ref) => getTrackIdentityKey({ id: ref.id, sourceId: ref.sourceId })))
    }
    if (Array.isArray(snapshot.recentHistory)) {
      setRecent(snapshot.recentHistory.map((entry) => getTrackIdentityKey({ id: entry.id, sourceId: entry.sourceId })))
    }
  }
  function applyLibrarySnapshot(snapshot: LibrarySnapshot, announce: boolean) {
    setLocalTracks(snapshot.tracks); setLibraryLoadState('loaded'); setFolderStatuses(snapshot.folderStatuses ?? [])
    applyCollectionSnapshot(snapshot)
    const reconciledQueue = reconcileQueueWithLibrary(queueRef.current, snapshot.tracks)
    queueRef.current = reconciledQueue
    setQueueState(reconciledQueue)
    setLibraryError(''); setLibraryNotice(snapshot.notice ?? '')
    setVolume(snapshot.preferences.volume); setMuted(snapshot.preferences.muted); setShuffle(snapshot.preferences.shuffle); setRepeat(snapshot.preferences.repeat)
    const activeSnapshot = engine?.getSnapshot()
    const playback = applyPlaybackSnapshot(snapshot.tracks, snapshot.preferences, {
      trackId: trackRef.current?.id ?? null,
      sourceId: trackRef.current?.sourceId ?? null,
      trackKey: trackRef.current ? getTrackIdentityKey(trackRef.current) : null,
      position: activeSnapshot?.currentTime ?? progressRef.current,
    }, engine)
    const restored = playback.selected
    trackRef.current = restored
    const nextPosition = playback.action === 'preserve' ? activeSnapshot?.currentTime ?? playback.position : playback.position
    setSelected(restored); setProgress(nextPosition); progressRef.current = nextPosition
    setDuration(playback.action === 'preserve' && activeSnapshot?.duration ? activeSnapshot.duration : restored ? restored.durationMs / 1000 : 0)
    void desktop?.savePreferences({ ...playback.preferences, position: nextPosition })
    setPrefsLoaded(true)
    if (announce && !snapshot.notice) setLibraryNotice(`Library refreshed · ${snapshot.tracks.length} tracks`)
  }

  async function addMusicFolder() {
    if (!desktop || !canStartLibraryOperation(pendingOperationRef.current)) return
    pendingOperationRef.current = 'adding'; setPendingOperation('adding')
    try {
      const snapshot = await desktop.addMusicFolder()
      if (snapshot) applyLibrarySnapshot(snapshot, true)
    } catch { setLibraryError('ZINX could not add that folder. Check its permissions and try again.') }
    finally { pendingOperationRef.current = null; setPendingOperation(null) }
  }
  async function rescanFolders() {
    if (!desktop || !canStartLibraryOperation(pendingOperationRef.current)) return
    pendingOperationRef.current = 'scanning'; setPendingOperation('scanning')
    try { applyLibrarySnapshot(await desktop.rescanFolders(), true) }
    catch { setLibraryError('The selected folders could not be rescanned. Your current library is still available.') }
    finally { pendingOperationRef.current = null; setPendingOperation(null) }
  }
  async function rescanFolder(folderPath: string) {
    if (!desktop || !canStartLibraryOperation(pendingOperationRef.current)) return
    pendingOperationRef.current = 'rescanning-folder'; setPendingOperation('rescanning-folder'); setConfirmRemovePath(null)
    try { applyLibrarySnapshot(await desktop.rescanFolder(folderPath), true) }
    catch { setLibraryError('That folder could not be rescanned. Your current library is still available.') }
    finally { pendingOperationRef.current = null; setPendingOperation(null) }
  }
  async function removeMusicFolder(folderPath: string) {
    if (!desktop || !canStartLibraryOperation(pendingOperationRef.current)) return
    pendingOperationRef.current = 'removing'; setPendingOperation('removing'); setConfirmRemovePath(null)
    try { applyLibrarySnapshot(await desktop.removeMusicFolder(folderPath), true) }
    catch { setLibraryError('That folder could not be removed. Your current library has not been changed.') }
    finally { pendingOperationRef.current = null; setPendingOperation(null) }
  }
  async function retryLibraryLoad() {
    if (!desktop || !canStartLibraryOperation(pendingOperationRef.current)) return
    pendingOperationRef.current = 'loading'; setPendingOperation('loading'); setLibraryLoadState('loading'); setLibraryError('')
    try { applyLibrarySnapshot(await desktop.getLibrary(), false) }
    catch { setLibraryLoadState('failed'); setLibraryError('The local library could not be loaded. Try again or add a music folder.') }
    finally { pendingOperationRef.current = null; setPendingOperation(null) }
  }

  function commitQueue(nextQueue: QueueState) {
    queueRef.current = nextQueue
    setQueueState(nextQueue)
  }
  function startTrackPlayback(playableTrack: Track, generation: number) {
    const trackKey = getTrackIdentityKey(playableTrack)
    if (engine) {
      const sourceError = getAudioSourceError(playableTrack.audioUrl)
      if (sourceError) { setPlaybackError(sourceError); return }
      if (!engine.load(playableTrack)) { setPlaybackError('This track could not be loaded.'); return }
      trackRef.current = playableTrack
      setSelected(playableTrack); setProgress(0); setDuration(playableTrack.durationMs / 1000)
      if (desktop) void desktop.savePreferences({ volume, muted, shuffle, repeat, currentTrackId: getLocalPreferenceTrackId(playableTrack), position: 0 })
      void engine.play().then(() => {
        if (!isCurrentPlaybackGeneration(queueRef.current, generation)) return
        if (engine.getSnapshot().error || !engine.getSnapshot().playing) return
        if (desktop) {
          void desktop.recordPlayedTrack({ sourceId: playableTrack.sourceId, id: playableTrack.id })
            .then((nextSnapshot) => applyCollectionSnapshot(nextSnapshot))
            .catch(() => setLibraryError('Could not save listening history.'))
        } else {
          setRecent((keys) => [trackKey, ...keys.filter((key) => key !== trackKey)].slice(0, 50))
        }
      })
      return
    }
    setPlaybackError('')
    trackRef.current = playableTrack
    setSelected(playableTrack); setProgress(0); setDuration(playableTrack.durationMs / 1000); setPlaying(true)
    setRecent((keys) => [trackKey, ...keys.filter((key) => key !== trackKey)].slice(0, 50))
  }
  function playTrack(track: Track, contextTracks?: Track[], context?: PlaybackContext) {
    const trackKey = getTrackIdentityKey(track)
    const playableTrack = activeTracks.find((candidate) => getTrackIdentityKey(candidate) === trackKey)
    if (!playableTrack) return
    let nextQueue: QueueState
    if (contextTracks && contextTracks.length > 0 && context) {
      nextQueue = setQueue(contextTracks, { startTrackKey: trackKey, context }, queueRef.current.generation)
    } else if (queueRef.current.items.some((item) => getTrackIdentityKey(item) === trackKey)) {
      nextQueue = selectQueueTrack(queueRef.current, trackKey)
    } else {
      nextQueue = setQueue(activeTracks, { startTrackKey: trackKey, context: { type: 'library', label: 'Library' } }, queueRef.current.generation)
    }
    commitQueue(nextQueue)
    startTrackPlayback(playableTrack, nextQueue.generation)
  }
  function playContextTracks(contextTracks: Track[], context: PlaybackContext, shouldShuffle = false) {
    if (!contextTracks.length) return
    const ordered = shouldShuffle
      ? [...contextTracks].sort(() => Math.random() - 0.5)
      : contextTracks
    const first = ordered[0]
    if (shouldShuffle) setShuffle(true)
    const nextQueue = setQueue(ordered, { startIndex: 0, context }, queueRef.current.generation)
    commitQueue(nextQueue)
    startTrackPlayback(first, nextQueue.generation)
  }
  function stepQueueTo(index: number, track: Track) {
    const nextQueue = selectQueueIndex(queueRef.current, index)
    commitQueue(nextQueue)
    startTrackPlayback(track, nextQueue.generation)
  }
  function playAlbum(albumKey: string, shouldShuffle = false) {
    const albumEntry = aggregatedAlbums.find((entry) => entry.key === albumKey)
    if (!albumEntry || !albumEntry.tracks.length) return
    playContextTracks(albumEntry.tracks, { type: 'album', id: albumEntry.key, label: albumEntry.album.title }, shouldShuffle)
  }
  function handleAddToQueue(track: Track) {
    const previousQueue = queueRef.current
    const nextQueue = appendToQueue(previousQueue, [track])
    commitQueue(nextQueue)
    if (nextQueue !== previousQueue) {
      setLibraryNotice(`Added “${track.title}” to queue.`)
    }
  }
  function handleRemoveFromQueue(trackKey: string) {
    commitQueue(removeFromQueue(queueRef.current, trackKey))
  }
  function handleReorderQueue(fromIndex: number, toIndex: number) {
    commitQueue(reorderQueue(queueRef.current, fromIndex, toIndex))
  }
  function handleClearQueue() {
    commitQueue(clearQueue(queueRef.current))
  }
  async function toggleLike(track: Track) {
    const trackKey = getTrackIdentityKey(track)
    if (!desktop) {
      setLiked((items) => items.includes(trackKey) ? items.filter((item) => item !== trackKey) : [...items, trackKey])
      return
    }
    try {
      const nextSnapshot = await desktop.toggleLikedTrack({ sourceId: track.sourceId, id: track.id })
      applyCollectionSnapshot(nextSnapshot)
      setLibraryError('')
    } catch {
      setLibraryError('Could not update liked tracks.')
    }
  }
  async function handleCreatePlaylist(event: React.FormEvent) {
    event.preventDefault()
    if (!desktop) return
    const trimmed = newPlaylistName.trim()
    if (!trimmed) return
    const description = newPlaylistDescription.trim() || undefined
    try {
      const nextSnapshot = await desktop.createPlaylist({ name: trimmed, ...(description !== undefined ? { description } : {}) })
      applyCollectionSnapshot(nextSnapshot)
      setNewPlaylistName('')
      setNewPlaylistDescription('')
      setShowCreatePlaylist(false)
      setLibraryError('')
      setLibraryNotice(nextSnapshot.notice ?? '')
    } catch {
      setLibraryError('Could not create playlist. Enter a valid playlist name and try again.')
    }
  }
  async function handleRenamePlaylist(playlistId: string, event: React.FormEvent) {
    event.preventDefault()
    if (!desktop) return
    const trimmed = editingPlaylistName.trim()
    if (!trimmed) return
    const description = editingPlaylistDescription.trim() || undefined
    try {
      const nextSnapshot = await desktop.renamePlaylist({ id: playlistId, name: trimmed, description })
      applyCollectionSnapshot(nextSnapshot)
      setEditingPlaylistId(null)
      setEditingPlaylistName('')
      setEditingPlaylistDescription('')
      setLibraryError('')
      setLibraryNotice(nextSnapshot.notice ?? '')
    } catch {
      setLibraryError('Could not rename playlist.')
    }
  }
  async function handleDeletePlaylist(playlistId: string) {
    if (!desktop) return
    try {
      const nextSnapshot = await desktop.deletePlaylist({ id: playlistId })
      applyCollectionSnapshot(nextSnapshot)
      setConfirmDeletePlaylistId(null)
      navigateTo({ page: 'Your Library', filter: 'Playlists' })
      setLibraryError('')
      setLibraryNotice(nextSnapshot.notice ?? '')
    } catch {
      setLibraryError('Could not delete playlist.')
    }
  }
  async function handleAddTrackToPlaylist(playlistId: string, track: Track) {
    if (!desktop) return
    try {
      const nextSnapshot = await desktop.addTrackToPlaylist({ id: playlistId, trackRef: { sourceId: track.sourceId, id: track.id } })
      applyCollectionSnapshot(nextSnapshot)
      setLibraryError('')
      if (nextSnapshot.notice) setLibraryNotice(nextSnapshot.notice)
    } catch {
      setLibraryError('Could not add track to playlist.')
    }
  }
  async function handleRemoveTrackFromPlaylist(playlistId: string, trackRefToRemove: { sourceId: string; id: string }) {
    if (!desktop) return
    try {
      const nextSnapshot = await desktop.removeTrackFromPlaylist({ id: playlistId, trackRef: trackRefToRemove })
      applyCollectionSnapshot(nextSnapshot)
      setLibraryError('')
      if (nextSnapshot.notice) setLibraryNotice(nextSnapshot.notice)
    } catch {
      setLibraryError('Could not remove track from playlist.')
    }
  }
  async function handleReorderPlaylistTrack(playlistId: string, fromIndex: number, toIndex: number) {
    if (!desktop) return
    try {
      const nextSnapshot = await desktop.reorderPlaylistTrack({ id: playlistId, fromIndex, toIndex })
      applyCollectionSnapshot(nextSnapshot)
      setLibraryError('')
    } catch {
      setLibraryError('Could not reorder playlist tracks.')
    }
  }
  function stepTrack(direction: number) {
    if (!queueRef.current.items.length) {
      const pool = tracksRef.current
      if (!pool.length) return
      const nextQueue = setQueue(pool, { startIndex: direction >= 0 ? 0 : pool.length - 1, context: { type: 'library', label: 'Library' } }, queueRef.current.generation)
      commitQueue(nextQueue)
      startTrackPlayback(nextQueue.items[nextQueue.currentIndex], nextQueue.generation)
      return
    }
    const target = direction >= 0
      ? getNextTrack(queueRef.current, { repeat: repeatRef.current, shuffle: shuffleRef.current, ignoreRepeatOne: true })
      : getPreviousTrack(queueRef.current, { repeat: repeatRef.current, ignoreRepeatOne: true })
    if (target) stepQueueTo(target.index, target.track)
  }
  function togglePlayback() {
    if (!selected) return
    if (!engine) { setPlaying((value) => !value); return }
    if (playing) {
      engine.pause()
      const position = engine.getSnapshot().currentTime
      progressRef.current = position
      if (desktop) void desktop.savePreferences({ volume, muted, shuffle, repeat, currentTrackId: getLocalPreferenceTrackId(selected), position })
    } else {
      const selectedKey = getTrackIdentityKey(selected)
      const playableTrack = activeTracks.find((track) => getTrackIdentityKey(track) === selectedKey && track.sourceId === LOCAL_LIBRARY_SOURCE_ID && track.audioUrl?.startsWith('zinx-audio://'))
      if (!playableTrack) { setPlaybackError('This track is no longer available in your local library.'); return }
      const sourceError = getAudioSourceError(playableTrack.audioUrl)
      if (sourceError) { setPlaybackError(sourceError); return }
      void engine.play()
    }
  }
  function seekPlayback(position: number) {
    setProgress(position)
    progressRef.current = position
    engine?.seek(position)
    if (desktop && selected) void desktop.savePreferences({ volume, muted, shuffle, repeat, currentTrackId: getLocalPreferenceTrackId(selected), position })
  }
  function clearPlaylistUiState() {
    setEditingPlaylistId(null)
    setEditingPlaylistName('')
    setEditingPlaylistDescription('')
    setConfirmDeletePlaylistId(null)
  }
  function applyRouteSideEffects(route: NavigationRoute) {
    if (route.page === 'Search') setQuery(route.query)
  }
  function navigateTo(route: NavigationRoute) {
    clearPlaylistUiState()
    setNavHistory((prev) => pushNavigation(prev, route))
    applyRouteSideEffects(route)
  }
  function handleBack() {
    clearPlaylistUiState()
    setNavHistory((prev) => {
      const next = goBack(prev)
      if (next !== prev) applyRouteSideEffects(getCurrentRoute(next))
      return next
    })
  }
  function handleForward() {
    clearPlaylistUiState()
    setNavHistory((prev) => {
      const next = goForward(prev)
      if (next !== prev) applyRouteSideEffects(getCurrentRoute(next))
      return next
    })
  }
  function updateSearchQuery(nextQuery: string) {
    setQuery(nextQuery)
    setNavHistory((prev) => replaceCurrentNavigation(prev, { page: 'Search', query: nextQuery }))
  }
  function openLibraryFilter(filter: LibraryFilter) {
    navigateTo({ page: 'Your Library', filter })
  }
  function openPlaylist(playlistKey: string) {
    navigateTo({ page: 'Your Library', filter: 'Playlists', detail: { kind: 'playlist', key: playlistKey } })
  }
  function openAlbum(albumKey: string) {
    navigateTo({ page: 'Your Library', filter: 'Albums', detail: { kind: 'album', key: albumKey } })
  }
  function openArtist(artistKey: string) {
    navigateTo({ page: 'Your Library', filter: 'Artists', detail: { kind: 'artist', key: artistKey } })
  }
  function openPage(next: Page) {
    if (next === 'Home') navigateTo({ page: 'Home' })
    else if (next === 'Search') navigateTo({ page: 'Search', query })
    else navigateTo({ page: 'Your Library', filter: libraryFilter })
  }
  function pageTitle() {
    return currentPlaylist?.name ?? currentAlbumEntry?.album.title ?? currentArtistEntry?.artist.name ?? page
  }

  const likedKeySet = useMemo(() => new Set(liked), [liked])
  const likedTrackItems = useMemo(() => activeTracks.filter((track) => likedKeySet.has(getTrackIdentityKey(track))), [activeTracks, likedKeySet])
  const sortedAllTracks = useMemo(() => sortTracks(activeTracks, sort), [activeTracks, sort])
  const sortedLikedTracks = useMemo(() => sortTracks(likedTrackItems, sort), [likedTrackItems, sort])
  const sortedAlbums = useMemo(() => sortAlbums(aggregatedAlbums, sort), [aggregatedAlbums, sort])
  const sortedArtists = useMemo(() => sortArtists(aggregatedArtists, sort), [aggregatedArtists, sort])
  const sortedPlaylists = useMemo(() => sortPlaylists(displayPlaylists, sort), [displayPlaylists, sort])
  const libraryViewState = getLibraryViewState(libraryLoadState, activeTracks.length, folderStatuses)
  const needsLibraryPanel = desktop && (libraryViewState === 'loading' || libraryViewState === 'failed' || libraryViewState === 'empty' || (libraryViewState === 'partial' && activeTracks.length === 0))
  const operationFeedback = getLibraryOperationFeedback(pendingOperation)
  const messages = getLibraryMessages({ libraryError, playbackError, notice: libraryNotice })
  return <div className={`app-shell ${sidebarOpen ? '' : 'sidebar-collapsed'} ${panelOpen ? 'now-playing-open' : ''}`} style={appStyle}>
    <aside className="sidebar" aria-label="Main navigation">
      <div className="brand-row"><button className="wordmark" onClick={() => openPage('Home')}>ZINX<span>•</span></button><button className="icon-button collapse-button" aria-label="Collapse sidebar" onClick={() => setSidebarOpen(false)}><Icon name="library" /></button></div>
      <nav className="primary-nav" aria-label="Primary">
        <NavItem icon="home" label="Home" active={page === 'Home' && !currentDetail} onClick={() => openPage('Home')} />
        <NavItem icon="search" label="Search" active={page === 'Search'} onClick={() => openPage('Search')} />
        <NavItem icon="library" label="Your Library" active={page === 'Your Library' || Boolean(currentDetail)} onClick={() => openPage('Your Library')} />
      </nav>
      <div className="library-heading"><span className="eyebrow">Your collection</span><button className="icon-button small-button" aria-label="Create playlist" onClick={() => { openLibraryFilter('Playlists'); if (desktop) setShowCreatePlaylist(true) }}><Icon name="plus" size={17} /></button></div>
      <div className="playlist-list">{displayPlaylists.map((playlist, index) => <button className={`playlist-link ${playlistPage === playlist.key ? 'selected-playlist' : ''}`} key={playlist.key} onClick={() => openPlaylist(playlist.key)}><span className={`playlist-mark mark-${(index % 3) + 1}`}>{playlist.name.slice(0, 1)}</span><span>{playlist.name}</span></button>)}</div>
      <div className="sidebar-footnote"><span className="status-dot" />{libraryLoadState === 'loading' ? 'Loading library' : libraryLoadState === 'failed' ? 'Library unavailable' : libraryViewState === 'partial' ? 'Some folders unavailable' : libraryViewState === 'empty' ? 'Library is empty' : 'Local library ready'}</div>
    </aside>

    <main className="main-area"><header className="topbar"><div className="history-controls">{!sidebarOpen && <button className="icon-button restore-sidebar" aria-label="Expand sidebar" onClick={() => setSidebarOpen(true)}><Icon name="library" /></button>}<button className="round-button" aria-label="Go back" disabled={!canGoBack(navHistory)} onClick={handleBack}><Icon name="back" size={18} /></button><button className="round-button" aria-label="Go forward" disabled={!canGoForward(navHistory)} onClick={handleForward}><Icon name="forward" size={18} /></button></div><div className="topbar-right"><span className="local-badge"><span />Local mode</span><button className="profile-button" aria-label="ZINX profile">Z</button></div></header>
      <div className="content-scroll" aria-busy={pendingOperation === 'scanning' || pendingOperation === 'rescanning-folder' || pendingOperation === 'removing' || pendingOperation === 'adding'}>
        {messages.map((message) => <div className={`library-notice ${message.role === 'alert' ? 'library-error' : ''} ${message.kind}`} role={message.role} aria-live={message.role === 'alert' ? 'assertive' : 'polite'} aria-atomic="true" key={message.kind}><span>{message.text}</span><button onClick={() => message.kind === 'library-error' ? setLibraryError('') : message.kind === 'playback-error' ? setPlaybackError('') : setLibraryNotice('')} aria-label={`Dismiss ${message.kind.replaceAll('-', ' ')}`}><Icon name="close" size={15} /></button></div>)}
        {operationFeedback && <div className="scan-progress" role="status" aria-live="polite" aria-busy="true"><span className="scan-spinner" aria-hidden="true" />{operationFeedback}</div>}
        {folderStatuses.length > 0 && <FolderStatusList statuses={folderStatuses} pending={Boolean(pendingOperation)} confirmRemovePath={confirmRemovePath} onRequestRemove={(folderPath) => setConfirmRemovePath(folderPath)} onCancelRemove={() => setConfirmRemovePath(null)} onConfirmRemove={removeMusicFolder} onRescan={rescanFolder} />}
        {page === 'Home' && (needsLibraryPanel ? <><PageIntro kicker="YOUR LOCAL LIBRARY" title="Your music starts here" subtitle="Choose a folder to add the music stored on this device." /><LibraryStatePanel state={libraryViewState} notice={libraryNotice} error={libraryError} pending={Boolean(pendingOperation)} onRetry={retryLibraryLoad} onAdd={addMusicFolder} /></> : <><section className="welcome-block"><div className="welcome-copy"><p className="kicker">YOUR SOUND, YOUR SPACE</p><h1>Good evening</h1><p className="welcome-subtitle">A quieter place for all the things you listen to.</p></div><div className="welcome-art"><div className="art-orbit orbit-one" /><div className="art-orbit orbit-two" /><div className="art-core"><span>Z</span></div><div className="art-glint glint-one" /><div className="art-glint glint-two" /></div></section>
          <section className="quick-grid" aria-label="Your library shortcuts">{[['Liked tracks', `${liked.length} saved songs`, 'liked'], ['Recently played', recent.length ? `${recent.length} recent track${recent.length === 1 ? '' : 's'}` : 'Pick up where you left off', 'recent'], ['Made for you', 'A mix from your collection', 'mix']].map(([title, sub, kind]) => <button className={`quick-card quick-${kind}`} key={title} onClick={() => { if (kind === 'liked') { openLibraryFilter('Liked') } else { const target = activeTracks.find((t) => getTrackIdentityKey(t) === recent[0]) ?? activeTracks[0]; if (target) playTrack(target, activeTracks, { type: 'library', label: 'Library' }) } }}><span className="quick-art">{kind === 'liked' ? <Icon name="heart" size={21} /> : kind === 'recent' ? <Icon name="clock" size={21} /> : <span className="quick-spark">✳</span>}</span><span className="quick-copy"><strong>{title}</strong><small>{sub}</small></span><span className="quick-play"><Icon name="play" size={17} /></span></button>)}</section>
          {recentAlbumEntries.length > 0 && <AlbumSection title="Recently played" subtitle="BACK IN YOUR ROTATION" items={recentAlbumEntries} onAlbum={(entry) => openAlbum(entry.key)} onSeeAll={() => openLibraryFilter('All')} />}
          <AlbumSection title="Made for your library" subtitle="A PLACE TO BEGIN" items={activeAlbumEntries.slice(0, 4)} onAlbum={(entry) => openAlbum(entry.key)} onSeeAll={() => openLibraryFilter('Albums')} />
          {displayPlaylists.length > 0 && <section className="section-block"><div className="section-heading"><div><p className="kicker">YOUR MIXES</p><h2>Playlists</h2></div><button className="text-button" onClick={() => openLibraryFilter('Playlists')}>See all <Icon name="chevron" size={15} /></button></div><div className="album-grid">{displayPlaylists.map((item, i) => <button className="album-card" key={item.key} onClick={() => openPlaylist(item.key)}><Cover album={activeAlbums[i % Math.max(1, activeAlbums.length)]} /><strong>{item.name}</strong><small>{item.description ?? `${item.trackKeys.length} track${item.trackKeys.length === 1 ? '' : 's'}`}</small></button>)}</div></section>}
        </>)}
        {page === 'Search' && <><PageIntro kicker="FIND YOUR NEXT LISTEN" title="Search" subtitle="Explore songs and albums in your library." /><div className="search-box"><Icon name="search" size={20} /><input ref={searchInputRef} id="library-search" aria-label="Search tracks, artists, and albums" value={query} onChange={(event) => updateSearchQuery(event.target.value)} placeholder="What do you want to listen to?" /><kbd>⌘ K</kbd>{Boolean(query) && <button className="search-clear" type="button" aria-label="Clear search" onClick={() => { updateSearchQuery(''); searchInputRef.current?.focus() }}><Icon name="close" size={15} /></button>}</div><section className="section-block results-block"><div className="section-heading"><div><p className="kicker">{query.trim() ? 'IN YOUR LIBRARY' : 'BROWSE YOUR LIBRARY'}</p><h2>{searchPresentation.heading}</h2></div><span className="result-count">{searchPresentation.countLabel}</span></div>{needsLibraryPanel ? <LibraryStatePanel state={libraryViewState} notice={libraryNotice} error={libraryError} pending={Boolean(pendingOperation)} onRetry={retryLibraryLoad} onAdd={addMusicFolder} /> : searchResults.length ? <TrackTable items={searchResults} selected={selectedTrackKey} playing={playing ? selectedTrackKey : undefined} onPlay={(track) => playTrack(track, searchResults, { type: 'search', label: query.trim() ? `Search: ${query.trim()}` : 'Search results' })} onQueue={handleAddToQueue} likedKeys={likedKeySet} onToggleLike={toggleLike} playlists={desktop ? localPlaylists : undefined} onAddToPlaylist={desktop ? handleAddTrackToPlaylist : undefined} /> : <EmptyState title={searchPresentation.emptyTitle} copy={searchPresentation.emptyCopy} />}</section></>}
        {page === 'Your Library' && <><PageIntro kicker="KEPT CLOSE" title={pageTitle()} subtitle={currentPlaylist?.description ?? (currentAlbumEntry ? `${currentAlbumEntry.albumArtist}${currentAlbumEntry.year ? ` · ${currentAlbumEntry.year}` : ''} · ${currentAlbumEntry.trackCount} track${currentAlbumEntry.trackCount === 1 ? '' : 's'}` : currentArtistEntry ? `${currentArtistEntry.albumCount} album${currentArtistEntry.albumCount === 1 ? '' : 's'} · ${currentArtistEntry.trackCount} track${currentArtistEntry.trackCount === 1 ? '' : 's'}` : 'Your saved albums, artists, liked songs, and playlists in one place.')} />
          <div className="library-toolbar"><div className="filter-chips">{(['All', 'Albums', 'Playlists', 'Artists', 'Liked'] as const).map((filter) => <button className={`chip ${libraryFilter === filter && !currentDetail ? 'chip-active' : ''}`} aria-pressed={libraryFilter === filter && !currentDetail} key={filter} onClick={() => openLibraryFilter(filter)}>{filter}</button>)}</div><div className="library-actions"><label className="sort-select"><span>Sort</span><select value={sort} onChange={(event) => setSort(event.target.value as LibrarySortMode)}><option>Recently added</option><option>Alphabetical</option><option>Release year</option><option>Track count</option></select></label>{desktop && <><button className="chip" onClick={() => { openLibraryFilter('Playlists'); setShowCreatePlaylist((open) => !open) }}>New playlist</button><button className="chip" disabled={Boolean(pendingOperation)} onClick={rescanFolders}>Rescan folders</button><button className="chip chip-active" disabled={Boolean(pendingOperation)} onClick={addMusicFolder}>Add folder</button></>}</div></div>
          {desktop && showCreatePlaylist && <form className="playlist-form" onSubmit={handleCreatePlaylist} aria-label="Create playlist"><input aria-label="New playlist name" value={newPlaylistName} onChange={(event) => setNewPlaylistName(event.target.value)} maxLength={120} placeholder="Playlist name" /><input aria-label="New playlist description" value={newPlaylistDescription} onChange={(event) => setNewPlaylistDescription(event.target.value)} maxLength={500} placeholder="Description (optional)" /><button className="chip chip-active" type="submit" disabled={!newPlaylistName.trim()}>Create</button><button className="chip" type="button" onClick={() => { setShowCreatePlaylist(false); setNewPlaylistName(''); setNewPlaylistDescription('') }}>Cancel</button></form>}
          {needsLibraryPanel ? <LibraryStatePanel state={libraryViewState} notice={libraryNotice} error={libraryError} pending={Boolean(pendingOperation)} onRetry={retryLibraryLoad} onAdd={addMusicFolder} />
            : currentAlbumEntry ? <section className="section-block detail-view" aria-label={`Album details for ${currentAlbumEntry.album.title}`}>
              <div className="detail-header">
                <Cover album={currentAlbumEntry.album} large />
                <div className="detail-meta">
                  <p className="kicker">ALBUM</p>
                  <h2>{currentAlbumEntry.album.title}</h2>
                  <p>{currentAlbumEntry.albumArtist}{currentAlbumEntry.year ? ` · ${currentAlbumEntry.year}` : ''} · {currentAlbumEntry.trackCount} track{currentAlbumEntry.trackCount === 1 ? '' : 's'}</p>
                  <div className="playlist-detail-actions">
                    <button className="chip chip-active" type="button" disabled={!currentAlbumEntry.tracks.length} onClick={() => playAlbum(currentAlbumEntry.key, false)}>Play</button>
                    <button className="chip" type="button" disabled={!currentAlbumEntry.tracks.length} onClick={() => playAlbum(currentAlbumEntry.key, true)}>Shuffle</button>
                  </div>
                </div>
              </div>
              <TrackTable items={currentAlbumEntry.tracks} selected={selectedTrackKey} playing={playing ? selectedTrackKey : undefined} onPlay={(track) => playTrack(track, currentAlbumEntry.tracks, { type: 'album', id: currentAlbumEntry.key, label: currentAlbumEntry.album.title })} onQueue={handleAddToQueue} likedKeys={likedKeySet} onToggleLike={toggleLike} playlists={desktop ? localPlaylists : undefined} onAddToPlaylist={desktop ? handleAddTrackToPlaylist : undefined} />
            </section>
            : currentArtistEntry ? <section className="section-block detail-view" aria-label={`Artist details for ${currentArtistEntry.artist.name}`}>
              <div className="detail-header">
                <span className="artist-avatar artist-avatar-large" style={{ '--cover': albumPalette(currentArtistEntry.key) } as CSSProperties}>{currentArtistEntry.artist.name.slice(0, 1)}</span>
                <div className="detail-meta">
                  <p className="kicker">ARTIST</p>
                  <h2>{currentArtistEntry.artist.name}</h2>
                  <p>{currentArtistEntry.albumCount} album{currentArtistEntry.albumCount === 1 ? '' : 's'} · {currentArtistEntry.trackCount} track{currentArtistEntry.trackCount === 1 ? '' : 's'}</p>
                  <div className="playlist-detail-actions">
                    <button className="chip chip-active" type="button" disabled={!currentArtistEntry.tracks.length} onClick={() => playContextTracks(currentArtistEntry.tracks, { type: 'artist', id: currentArtistEntry.key, label: currentArtistEntry.artist.name }, false)}>Play</button>
                    <button className="chip" type="button" disabled={!currentArtistEntry.tracks.length} onClick={() => playContextTracks(currentArtistEntry.tracks, { type: 'artist', id: currentArtistEntry.key, label: currentArtistEntry.artist.name }, true)}>Shuffle</button>
                  </div>
                </div>
              </div>
              {currentArtistAlbums.length > 0 && <div className="detail-subsection"><div className="section-heading"><div><p className="kicker">DISCOGRAPHY</p><h2>Albums</h2></div></div><div className="album-grid">{currentArtistAlbums.map((entry) => <button className="album-card" key={entry.key} onClick={() => openAlbum(entry.key)}><Cover album={entry.album} /><strong>{entry.album.title}</strong><small>{entry.year ? `${entry.year} · ` : ''}{entry.trackCount} track{entry.trackCount === 1 ? '' : 's'}</small></button>)}</div></div>}
              <div className="detail-subsection"><div className="section-heading"><div><p className="kicker">TRACKS</p><h2>All songs</h2></div></div><TrackTable items={currentArtistEntry.tracks} selected={selectedTrackKey} playing={playing ? selectedTrackKey : undefined} onPlay={(track) => playTrack(track, currentArtistEntry.tracks, { type: 'artist', id: currentArtistEntry.key, label: currentArtistEntry.artist.name })} onQueue={handleAddToQueue} likedKeys={likedKeySet} onToggleLike={toggleLike} playlists={desktop ? localPlaylists : undefined} onAddToPlaylist={desktop ? handleAddTrackToPlaylist : undefined} /></div>
            </section>
            : currentPlaylist ? <section className="section-block">
              <div className="playlist-detail-actions">
                <button className="chip chip-active" type="button" disabled={!currentPlaylistTrackItems.some((item) => item.track)} onClick={() => playContextTracks(currentPlaylistTrackItems.map((item) => item.track).filter((track): track is Track => Boolean(track)), { type: 'playlist', id: currentPlaylist.key, label: currentPlaylist.name }, false)}>Play</button>
                <button className="chip" type="button" disabled={!currentPlaylistTrackItems.some((item) => item.track)} onClick={() => playContextTracks(currentPlaylistTrackItems.map((item) => item.track).filter((track): track is Track => Boolean(track)), { type: 'playlist', id: currentPlaylist.key, label: currentPlaylist.name }, true)}>Shuffle</button>
                {desktop && currentPlaylist.rawPlaylist && (
                  editingPlaylistId === currentPlaylist.id ? <form className="playlist-form" onSubmit={(event) => handleRenamePlaylist(currentPlaylist.id, event)} aria-label="Rename playlist"><input aria-label="Playlist name" value={editingPlaylistName} onChange={(event) => setEditingPlaylistName(event.target.value)} maxLength={120} /><input aria-label="Playlist description" value={editingPlaylistDescription} onChange={(event) => setEditingPlaylistDescription(event.target.value)} maxLength={500} placeholder="Description (optional)" /><button className="chip chip-active" type="submit" disabled={!editingPlaylistName.trim()}>Save</button><button className="chip" type="button" onClick={clearPlaylistUiState}>Cancel</button></form>
                    : confirmDeletePlaylistId === currentPlaylist.id ? <div className="playlist-form" role="group" aria-label="Confirm playlist deletion"><span>Delete “{currentPlaylist.name}”?</span><button className="folder-action folder-action-danger" type="button" onClick={() => handleDeletePlaylist(currentPlaylist.id)}>Confirm delete</button><button className="folder-action" type="button" onClick={() => setConfirmDeletePlaylistId(null)}>Cancel</button></div>
                      : <><button className="chip" type="button" onClick={() => { setEditingPlaylistId(currentPlaylist.id); setEditingPlaylistName(currentPlaylist.name); setEditingPlaylistDescription(currentPlaylist.description ?? '') }}>Rename</button><button className="folder-action folder-action-danger" type="button" onClick={() => setConfirmDeletePlaylistId(currentPlaylist.id)}>Delete playlist</button></>
                )}
              </div>
              {currentPlaylistTrackItems.length ? <div className="track-table" role="group" aria-label={`${currentPlaylist.name} tracks`}>{currentPlaylistTrackItems.map((entry) => {
                if (!entry.track) {
                  return <div className="playlist-missing-row" key={`${entry.key}-${entry.index}`}><span>Unavailable track ({entry.ref?.id.slice(0, 8) ?? 'missing'})</span>{desktop && entry.ref && <button className="folder-action" type="button" aria-label="Remove unavailable track from playlist" onClick={() => handleRemoveTrackFromPlaylist(currentPlaylist.id, entry.ref!)}>Remove</button>}</div>
                }
                const track = entry.track
                const playableList = currentPlaylistTrackItems.map((item) => item.track).filter((item): item is Track => Boolean(item))
                const isSelected = selectedTrackKey === entry.key
                const isPlaying = playing && isSelected
                const artistNames = track.artists.map((artist) => artist.name).filter(Boolean).join(', ')
                return <div className={`playlist-track-item ${isSelected ? 'track-selected' : ''} ${isPlaying ? 'track-playing' : ''}`} key={`${entry.key}-${entry.index}`}>
                  <button className="track-row" aria-label={`${track.title}${artistNames ? `, by ${artistNames}` : ''}`} aria-pressed={isSelected} onClick={(event) => activateTrackClick(event.detail, track, (picked) => playTrack(picked, playableList, { type: 'playlist', id: currentPlaylist.key, label: currentPlaylist.name }))}><span className="track-number">{isPlaying ? <span className="playing-bars" aria-hidden="true"><i /><i /><i /></span> : String(entry.index + 1).padStart(2, '0')}</span><span className="track-main"><Cover album={track.album as MockAlbum} mini /><span><strong>{track.title}</strong><small>{artistNames}</small></span></span><span className="track-album-name">{track.album?.title}</span><span className="track-duration">{formatTime(Math.floor(track.durationMs / 1000))}</span></button>
                  <button className="folder-action" type="button" aria-label={`Add ${track.title} to queue`} onClick={() => handleAddToQueue(track)}>+ Queue</button>
                  {desktop && entry.ref && <div className="playlist-track-controls">
                    <button className="folder-action" type="button" disabled={entry.index === 0} aria-label={`Move ${track.title} up`} onClick={() => handleReorderPlaylistTrack(currentPlaylist.id, entry.index, entry.index - 1)}>Up</button>
                    <button className="folder-action" type="button" disabled={entry.index === currentPlaylistTrackItems.length - 1} aria-label={`Move ${track.title} down`} onClick={() => handleReorderPlaylistTrack(currentPlaylist.id, entry.index, entry.index + 1)}>Down</button>
                    <button className="folder-action" type="button" aria-label={`Remove ${track.title} from ${currentPlaylist.name}`} onClick={() => handleRemoveTrackFromPlaylist(currentPlaylist.id, entry.ref!)}>Remove</button>
                  </div>}
                </div>
              })}</div> : <EmptyState title="This playlist is empty" copy="Add tracks from your library or search results to start building it." />}
            </section>
            : libraryFilter === 'Playlists' ? sortedPlaylists.length ? <div className="album-grid library-albums">{sortedPlaylists.map((item, i) => <button className="album-card" key={item.key} onClick={() => openPlaylist(item.key)}><Cover album={activeAlbums[i % Math.max(1, activeAlbums.length)]} /><strong>{item.name}</strong><small>Playlist · {item.trackKeys.length} track{item.trackKeys.length === 1 ? '' : 's'}</small></button>)}</div> : <EmptyState title="No playlists yet" copy="Create a local playlist to organize your tracks." actionLabel={desktop ? 'New Playlist' : undefined} onAction={desktop ? () => setShowCreatePlaylist(true) : undefined} />
              : libraryFilter === 'Liked' ? sortedLikedTracks.length ? <><div className="playlist-detail-actions"><button className="chip chip-active" type="button" onClick={() => playContextTracks(sortedLikedTracks, { type: 'liked', label: 'Liked tracks' }, false)}>Play</button><button className="chip" type="button" onClick={() => playContextTracks(sortedLikedTracks, { type: 'liked', label: 'Liked tracks' }, true)}>Shuffle</button></div><TrackTable items={sortedLikedTracks} selected={selectedTrackKey} playing={playing ? selectedTrackKey : undefined} onPlay={(track) => playTrack(track, sortedLikedTracks, { type: 'liked', label: 'Liked tracks' })} onQueue={handleAddToQueue} likedKeys={likedKeySet} onToggleLike={toggleLike} playlists={desktop ? localPlaylists : undefined} onAddToPlaylist={desktop ? handleAddTrackToPlaylist : undefined} /></> : <EmptyState title="No liked tracks yet" copy="Tap the heart icon on any track to save it here." />
              : libraryFilter === 'Artists' ? sortedArtists.length ? <div className="album-grid library-albums">{sortedArtists.map((entry) => <button className="album-card artist-card" key={entry.key} onClick={() => openArtist(entry.key)}><span className="artist-avatar" style={{ '--cover': albumPalette(entry.key) } as CSSProperties}>{entry.artist.name.slice(0, 1)}</span><strong>{entry.artist.name}</strong><small>{entry.trackCount} track{entry.trackCount === 1 ? '' : 's'} · {entry.albumCount} album{entry.albumCount === 1 ? '' : 's'}</small></button>)}</div> : <EmptyState title="No artists yet" copy="Add a music folder to browse artists in your library." />
                : libraryFilter === 'Albums' ? sortedAlbums.length ? <div className="album-grid library-albums">{sortedAlbums.map((entry) => <button className="album-card" key={entry.key} onClick={() => openAlbum(entry.key)}><Cover album={entry.album} /><strong>{entry.album.title}</strong><small>{entry.albumArtist}{entry.year ? ` · ${entry.year}` : ''} · {entry.trackCount} track{entry.trackCount === 1 ? '' : 's'}</small></button>)}</div> : <EmptyState title="No albums yet" copy="Add a music folder to browse albums in your library." />
                  : sortedAllTracks.length ? <TrackTable items={sortedAllTracks} selected={selectedTrackKey} playing={playing ? selectedTrackKey : undefined} onPlay={(track) => playTrack(track, sortedAllTracks, { type: 'library', label: 'Library' })} onQueue={handleAddToQueue} likedKeys={likedKeySet} onToggleLike={toggleLike} playlists={desktop ? localPlaylists : undefined} onAddToPlaylist={desktop ? handleAddTrackToPlaylist : undefined} /> : <EmptyState title="Your library is empty" copy="Add a music folder to bring in your local tracks." actionLabel="Add Music Folder" onAction={addMusicFolder} />}
        </>}
      </div>
    </main>

    {panelOpen && <aside className="now-playing-panel" aria-label="Now playing and up next queue"><div className="panel-heading"><span className="eyebrow">Now playing</span><button className="icon-button" aria-label="Close now playing panel" onClick={() => setPanelOpen(false)}><Icon name="close" /></button></div>{selected ? <><div className="panel-art"><Cover album={selectedAlbum} large /></div><div className="panel-track"><div><h2>{selected.title}</h2><p>{selected.artists.map((a) => a.name).join(', ')}</p></div><button className={`icon-button ${isSelectedLiked ? 'is-active' : ''}`} aria-label={isSelectedLiked ? 'Unlike track' : 'Like track'} aria-pressed={isSelectedLiked} onClick={() => toggleLike(selected)}><Icon name="heart" /></button></div><div className="panel-album"><p className="kicker">FROM THE ALBUM</p><div className="panel-album-row"><Cover album={selectedAlbum} /><div><strong>{selectedAlbum.title}</strong><small>{selectedAlbum.releaseDate} · Album</small></div></div></div><div className="panel-message"><Icon name="music" size={18} /><span>{queue.context ? `Playing from ${queue.context.label}` : 'Playing from your local collection'}</span></div></> : <EmptyState title="Nothing playing" copy="Choose a track to get started." />}
      <section className="up-next-section" aria-label="Up next queue">
        <div className="panel-heading"><span className="eyebrow">Up next ({upcomingTracks.length})</span>{queue.items.length > 0 && <button className="folder-action" type="button" onClick={handleClearQueue}>Clear queue</button>}</div>
        {upcomingTracks.length ? <div className="up-next-list" role="list">{upcomingTracks.map((track, offset) => {
          const queueIndex = queue.currentIndex + 1 + offset
          const trackKey = getTrackIdentityKey(track)
          const artistNames = track.artists.map((a) => a.name).filter(Boolean).join(', ')
          return <div className="up-next-row" role="listitem" key={trackKey}>
            <button className="up-next-main" type="button" onClick={() => stepQueueTo(queueIndex, track)} aria-label={`Play ${track.title} next`}>
              <Cover album={track.album as MockAlbum} mini />
              <span><strong>{track.title}</strong><small>{artistNames}</small></span>
            </button>
            <div className="up-next-controls">
              <button className="folder-action" type="button" disabled={offset === 0} aria-label={`Move ${track.title} up in queue`} onClick={() => handleReorderQueue(queueIndex, queueIndex - 1)}>↑</button>
              <button className="folder-action" type="button" disabled={offset === upcomingTracks.length - 1} aria-label={`Move ${track.title} down in queue`} onClick={() => handleReorderQueue(queueIndex, queueIndex + 1)}>↓</button>
              <button className="folder-action" type="button" aria-label={`Remove ${track.title} from queue`} onClick={() => handleRemoveFromQueue(trackKey)}>×</button>
            </div>
          </div>
        })}</div> : <p className="up-next-empty">Queue is empty. Add tracks with + Queue or start playing an album or playlist.</p>}
      </section>
    </aside>}

    <footer className="playback-dock"><div className="track-summary">{selected ? <Cover album={selectedAlbum} mini /> : <div className="mini-art"><Icon name="music" size={19} /></div>}<div className="track-copy"><strong>{selected?.title ?? 'No track selected'}</strong><span>{selected?.artists.map((a) => a.name).join(', ') ?? 'Your music will show up here'}</span></div><button className={`icon-button save-button ${isSelectedLiked ? 'is-active' : ''}`} aria-label={isSelectedLiked ? 'Unlike track' : 'Like track'} aria-pressed={isSelectedLiked} onClick={() => selected && toggleLike(selected)}><Icon name="heart" size={18} /></button></div>
      <div className="player-center"><div className="transport-controls"><button className={`icon-button subtle-control ${shuffle ? 'is-active' : ''}`} aria-label="Shuffle" aria-pressed={shuffle} onClick={() => setShuffle((value) => !value)}><Icon name="shuffle" size={17} /></button><button className="icon-button subtle-control" aria-label="Previous track" onClick={() => stepTrack(-1)}><Icon name="previous" size={18} /></button><button className="play-button" aria-label={playing ? 'Pause' : 'Play'} onClick={togglePlayback}><Icon name={playing ? 'pause' : 'play'} size={17} /></button><button className="icon-button subtle-control" aria-label="Next track" onClick={() => stepTrack(1)}><Icon name="next" size={18} /></button><button className={`icon-button subtle-control ${repeat ? 'is-active' : ''}`} aria-label={`Repeat ${['off', 'all', 'one'][repeat]}`} aria-pressed={repeat !== 0} onClick={() => setRepeat((value) => (value + 1) % 3 as 0 | 1 | 2)}><Icon name="repeat" size={17} /><span className="repeat-mark">{repeat === 2 ? '1' : ''}</span></button></div><div className="timeline"><span>{formatTime(progress)}</span><input aria-label="Playback position" type="range" min="0" max={Math.max(1, duration)} value={Math.min(progress, Math.max(1, duration))} onChange={(event) => seekPlayback(Number(event.target.value))} style={{ '--range-progress': `${duration ? progress / duration * 100 : 0}%` } as CSSProperties} /><span>{formatTime(Math.floor(duration))}</span></div></div>
      <div className="dock-tools"><button className={`icon-button subtle-control ${panelOpen ? 'is-active' : ''}`} aria-label={panelOpen ? 'Hide now playing panel' : 'Show now playing panel'} aria-pressed={panelOpen} onClick={() => setPanelOpen((open) => !open)}><Icon name="queue" size={18} /></button><button className={`icon-button subtle-control ${muted ? 'is-active' : ''}`} aria-label={muted ? 'Unmute' : 'Mute'} aria-pressed={muted} onClick={() => setMuted((value) => !value)}><Icon name="volume" size={18} /></button><input className="volume-slider" aria-label="Volume" type="range" min="0" max="100" value={volume} onChange={(event) => { setVolume(Number(event.target.value)); if (muted) setMuted(false) }} style={{ '--range-progress': `${volume}%` } as CSSProperties} /></div>
    </footer>
  </div>
}

function NavItem({ icon, label, active, onClick }: { icon: IconName; label: string; active: boolean; onClick: () => void }) { return <button className={`nav-item ${active ? 'active' : ''}`} aria-current={active ? 'page' : undefined} onClick={onClick}><Icon name={icon} /><span>{label}</span>{active && <span className="nav-indicator" />}</button> }
function PageIntro({ kicker, title, subtitle }: { kicker: string; title: string; subtitle: string }) { return <section className="page-intro"><p className="kicker">{kicker}</p><h1>{title}</h1><p>{subtitle}</p></section> }
function AlbumSection({ title, subtitle, items, onAlbum, onSeeAll }: { title: string; subtitle: string; items: QualifiedAlbumEntry[]; onAlbum: (entry: QualifiedAlbumEntry) => void; onSeeAll?: () => void }) { return <section className="section-block"><div className="section-heading"><div><p className="kicker">{subtitle}</p><h2>{title}</h2></div>{onSeeAll && <button className="text-button" onClick={onSeeAll}>See all <Icon name="chevron" size={15} /></button>}</div><div className="album-grid">{items.slice(0, 6).map((entry) => <button className="album-card" key={entry.key} onClick={() => onAlbum(entry)}><Cover album={entry.album} /><strong>{entry.album.title}</strong><small>{entry.album.artists[0].name} · Album</small></button>)}</div></section> }
function Cover({ album, large = false, mini = false }: { album?: Album; large?: boolean; mini?: boolean }) { return <span className={`cover-art ${large ? 'cover-large' : ''} ${mini ? 'cover-mini' : ''}`} style={{ '--cover': 'palette' in (album ?? {}) ? String((album as MockAlbum).palette) : albumPalette(album?.id ?? '') } as CSSProperties}>{album?.artworkUrl && <img className="embedded-cover" src={album.artworkUrl} alt="" draggable={false} />}<span className="cover-orbit" /><span className="cover-core">{album?.title.slice(0, 1) ?? 'Z'}</span>{!mini && <span className="cover-stamp">ZINX · {('releaseDate' in (album ?? {}) ? (album as MockAlbum).releaseDate : undefined) ?? 'LOCAL'}</span>}</span> }
function TrackTable({ items, selected, playing, onPlay, onQueue, likedKeys, onToggleLike, playlists, onAddToPlaylist }: { items: Track[]; selected?: string; playing?: string; onPlay: (track: Track) => void; onQueue?: (track: Track) => void; likedKeys?: Set<string>; onToggleLike?: (track: Track) => void; playlists?: LocalPlaylistRecord[]; onAddToPlaylist?: (playlistId: string, track: Track) => void }) {
  return <div className="track-table" role="group" aria-label="Track list">{items.map((track, index) => {
    const trackKey = getTrackIdentityKey(track)
    const isSelected = selected === trackKey
    const isPlaying = playing === trackKey
    const isLiked = Boolean(likedKeys?.has(trackKey))
    const artistNames = track.artists.map((artist) => artist.name).filter(Boolean).join(', ')
    const accessibleLabel = [track.title, artistNames && `by ${artistNames}`, track.album?.title && `from ${track.album.title}`, isSelected && 'Selected', isPlaying && 'Currently playing'].filter(Boolean).join(', ')
    return <div className="track-row-wrap" key={trackKey}><button className={`track-row ${isSelected ? 'track-selected' : ''} ${isPlaying ? 'track-playing' : ''}`} aria-label={accessibleLabel} aria-pressed={isSelected} aria-current={isPlaying ? 'true' : undefined} onClick={(event) => activateTrackClick(event.detail, track, onPlay)}><span className="track-number">{isPlaying ? <span className="playing-bars" aria-hidden="true"><i /><i /><i /></span> : String(index + 1).padStart(2, '0')}</span><span className="track-main"><Cover album={track.album as MockAlbum} mini /><span><strong>{track.title}</strong><small>{artistNames}</small></span></span><span className="track-album-name">{track.album?.title}</span><span className="track-duration">{formatTime(Math.floor(track.durationMs / 1000))}</span></button>{onToggleLike && <button className={`icon-button track-like-button ${isLiked ? 'is-active' : ''}`} type="button" aria-label={isLiked ? `Unlike ${track.title}` : `Like ${track.title}`} aria-pressed={isLiked} onClick={() => onToggleLike(track)}><Icon name="heart" size={15} /></button>}{onQueue && <button className="folder-action" type="button" aria-label={`Add ${track.title} to queue`} onClick={() => onQueue(track)}>+ Queue</button>}{playlists && playlists.length > 0 && onAddToPlaylist && <select className="playlist-add-select" aria-label={`Add ${track.title} to playlist`} value="" onChange={(event) => { if (event.target.value) onAddToPlaylist(event.target.value, track) }}><option value="">+ Playlist</option>{playlists.map((playlist) => <option key={playlist.id} value={playlist.id}>{playlist.name}</option>)}</select>}</div>
  })}</div>
}
function LibraryStatePanel({ state, notice, error, pending, onRetry, onAdd }: { state: 'loading' | 'failed' | 'empty' | 'populated' | 'partial'; notice: string; error: string; pending: boolean; onRetry: () => void; onAdd: () => void }) {
  if (state === 'loading') return <EmptyState title="Loading your library" copy="Checking the folders you selected." />
  if (state === 'failed') return <EmptyState title="Your library could not be loaded" copy={error || 'Try loading your library again, or add a music folder.'} actionLabel="Retry" onAction={onRetry} secondaryActionLabel="Add Music Folder" onSecondaryAction={onAdd} disabled={pending} />
  if (state === 'partial') return <EmptyState title="Some folders are unavailable" copy={notice || 'Check folder access or connect the missing storage, then rescan.'} actionLabel="Add Music Folder" onAction={onAdd} disabled={pending} />
  if (state === 'empty') return <EmptyState title="Your library is empty" copy={notice || 'Add a folder that contains supported audio files to get started.'} actionLabel="Add Music Folder" onAction={onAdd} disabled={pending} />
  return null
}
function FolderStatusList({
  statuses,
  pending,
  confirmRemovePath,
  onRequestRemove,
  onCancelRemove,
  onConfirmRemove,
  onRescan,
}: {
  statuses: FolderAvailability[]
  pending: boolean
  confirmRemovePath: string | null
  onRequestRemove: (folderPath: string) => void
  onCancelRemove: () => void
  onConfirmRemove: (folderPath: string) => void
  onRescan: (folderPath: string) => void
}) {
  return <div className="folder-statuses" role="list" aria-label="Music folder availability">{statuses.map((folder) => {
    const statusLabel = folder.status === 'available' ? 'Available' : folder.status === 'partial' ? 'Partially available' : 'Unavailable'
    const countLabel = typeof folder.trackCount === 'number' ? `${folder.trackCount} ${folder.trackCount === 1 ? 'track' : 'tracks'}` : null
    const confirming = confirmRemovePath === folder.path
    return <div className={`folder-status folder-${folder.status}`} role="listitem" key={folder.path}>
      <span className="folder-status-path" title={folder.path}>{folder.path}</span>
      <span className="folder-status-meta">{countLabel && <span className="folder-track-count">{countLabel}</span>}<span>{statusLabel}</span></span>
      <span className="folder-status-actions">
        {confirming ? <>
          <button type="button" className="folder-action folder-action-danger" disabled={pending} aria-label={`Confirm removing ${folder.path} from library`} onClick={() => onConfirmRemove(folder.path)}>Confirm remove</button>
          <button type="button" className="folder-action" disabled={pending} aria-label={`Cancel removing ${folder.path}`} onClick={onCancelRemove}>Cancel</button>
        </> : <>
          <button type="button" className="folder-action" disabled={pending} aria-label={`Rescan folder ${folder.path}`} onClick={() => onRescan(folder.path)}>Rescan</button>
          <button type="button" className="folder-action" disabled={pending} aria-label={`Remove folder ${folder.path}`} onClick={() => onRequestRemove(folder.path)}>Remove</button>
        </>}
      </span>
    </div>
  })}</div>
}
function EmptyState({ title, copy, actionLabel, onAction, secondaryActionLabel, onSecondaryAction, disabled = false }: { title: string; copy: string; actionLabel?: string; onAction?: () => void; secondaryActionLabel?: string; onSecondaryAction?: () => void; disabled?: boolean }) { return <div className="empty-state"><span><Icon name="disc" size={23} /></span><strong>{title}</strong><p>{copy}</p>{actionLabel && onAction && <button className="empty-action" disabled={disabled} onClick={onAction}><Icon name={actionLabel === 'Retry' ? 'forward' : 'plus'} size={15} />{actionLabel}</button>}{secondaryActionLabel && onSecondaryAction && <button className="empty-action empty-action-secondary" disabled={disabled} onClick={onSecondaryAction}><Icon name="plus" size={15} />{secondaryActionLabel}</button>}</div> }
function formatTime(seconds: number) { return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` }
function albumPalette(seed: string) { const colors = ['#6d83a5', '#bd8b6d', '#628b83', '#9b7187', '#b79b5e', '#668c68']; let value = 0; for (let index = 0; index < seed.length; index += 1) value = (value * 31 + seed.charCodeAt(index)) >>> 0; return colors[value % colors.length] }
