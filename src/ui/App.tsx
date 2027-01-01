import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { albums as mockAlbums } from '../library/mockData'
import type { MockAlbum } from '../library/mockData'
import { searchTracks } from '../library/search.cjs'
import { getSearchKeyAction } from '../library/searchExperience.cjs'
import { getLibraryMessages, getLibraryOperationFeedback, getLibraryViewState } from '../library/libraryViewState.cjs'
import { getTrackIdentityKey } from '../library/rendererIdentity.cjs'
import {
  aggregateAlbums,
  aggregateArtists,
  sortAlbums,
  sortArtists,
  sortPlaylists,
  sortTracks,
} from '../library/libraryBrowse.cjs'
import type { LibrarySortMode } from '../library/libraryBrowse.cjs'
import type { LibrarySnapshot } from '../library/desktopBridge'
import type { Track } from '../library/types'
import { createElectronPlatformAdapter } from '../platform/electronAdapter'
import { useAppearance } from './hooks/useAppearance'
import { useCollection } from './hooks/useCollection'
import { useLibrary } from './hooks/useLibrary'
import { useMusicSources } from './hooks/useMusicSources'
import { useNavigation } from './hooks/useNavigation'
import { usePlayback } from './hooks/usePlayback'
import { useUserPreferences } from './hooks/useUserPreferences'
import { useStreamingAccounts } from './hooks/useStreamingAccounts'
import { resolveInitialRoute } from './preferences/userPreferences.cjs'
import type { UserPreferences } from './preferences/userPreferences.cjs'
import type { QualifiedAlbumEntry } from './types'
import { albumPalette, toMockAlbum } from './utils/format'
import { AppearancePopover } from './components/AppearancePopover'
import { FolderStatusList } from './components/FolderStatusList'
import { HomeView } from './components/HomeView'
import { Icon } from './components/Icon'
import { LibraryView } from './components/LibraryView'
import { NowPlayingPanel } from './components/NowPlayingPanel'
import { PlaybackDock } from './components/PlaybackDock'
import { SearchView } from './components/SearchView'
import { Sidebar } from './components/Sidebar'
import { Topbar } from './components/Topbar'

export default function App() {
  const desktop = window.zinx
  const [platform] = useState(() => createElectronPlatformAdapter(desktop))
  const userPrefs = useUserPreferences({ desktop })
  const streamingAccounts = useStreamingAccounts(desktop)
  const [sidebarOpen, setSidebarOpen] = useState(() => !userPrefs.preferences.sidebarCollapsedByDefault)
  const [panelOpen, setPanelOpen] = useState(false)
  const [appearanceOpen, setAppearanceOpen] = useState(false)
  const [sort, setSort] = useState<LibrarySortMode>(() => userPrefs.preferences.defaultLibrarySort)
  const [showCreatePlaylist, setShowCreatePlaylist] = useState(false)
  const [providerTracks, setProviderTracks] = useState<Track[]>([])
  const [providerMessage, setProviderMessage] = useState('')
  const [artworkAccent, setArtworkAccent] = useState<string | null>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const searchFocusRequestedRef = useRef(false)
  const wasPlayingRef = useRef(false)
  const initialCrossfadeAppliedRef = useRef(false)

  const nav = useNavigation(resolveInitialRoute(userPrefs.preferences))
  const onSnapshotRef = useRef<(snapshot: LibrarySnapshot) => void>(() => {})

  const handleLibrarySnapshot = useCallback((snapshot: LibrarySnapshot) => {
    onSnapshotRef.current(snapshot)
  }, [])

  const library = useLibrary({ platform, onSnapshot: handleLibrarySnapshot })

  const musicSources = useMusicSources({
    tracks: library.activeTracks,
    libraryLoadState: library.libraryLoadState,
    folderStatuses: library.folderStatuses,
    isDesktop: platform.configuration.hasDesktopBridge,
  })

  const collection = useCollection({
    desktop,
    onError: library.setLibraryError,
    onNotice: library.setLibraryNotice,
    onPlaylistDeleted: () => nav.openLibraryFilter('Playlists'),
  })

  const playbackTracks = useMemo(() => [...library.activeTracks, ...providerTracks], [library.activeTracks, providerTracks])

  const handleAudioDiagnostic = useCallback((event: { severity: 'info' | 'warn' | 'error'; code?: string; message: string; context?: Record<string, string | number | boolean> }) => {
    musicSources.diagnostics.record({
      severity: event.severity,
      component: 'audio-engine',
      code: event.code,
      message: event.message,
      context: event.context,
    })
  }, [musicSources.diagnostics])

  const playback = usePlayback({
    desktop,
    activeTracks: playbackTracks,
    onRecordPlayed: collection.recordPlayed,
    onQueueNotice: library.setLibraryNotice,
    onDiagnostic: handleAudioDiagnostic,
  })

  const appearance = useAppearance({ desktop, artworkAccent })

  onSnapshotRef.current = (snapshot: LibrarySnapshot) => {
    collection.applyCollectionSnapshot(snapshot)
    const effectiveSnapshot = userPrefs.preferences.restoreLastTrack
      ? snapshot
      : { ...snapshot, preferences: { ...snapshot.preferences, currentTrackId: null, position: 0 } }
    playback.reconcileWithLibrarySnapshot(effectiveSnapshot)
    appearance.applySnapshotAppearance(snapshot)
    userPrefs.applySnapshotUserPreferences(snapshot)
  }

  useEffect(() => {
    if (initialCrossfadeAppliedRef.current) return
    initialCrossfadeAppliedRef.current = true
    const seconds = userPrefs.preferences.defaultCrossfadeSeconds
    if (seconds > 0) {
      playback.setCrossfade({ enabled: true, durationSeconds: seconds })
    }
  }, [playback, userPrefs.preferences.defaultCrossfadeSeconds])

  useEffect(() => {
    const justStarted = playback.playing && !wasPlayingRef.current
    wasPlayingRef.current = playback.playing
    if (justStarted && userPrefs.preferences.openNowPlayingOnPlay) {
      setPanelOpen(true)
    }
  }, [playback.playing, userPrefs.preferences.openNowPlayingOnPlay])

  const handleUserPreferencesChange = useCallback((patch: Partial<UserPreferences>) => {
    userPrefs.updatePreferences(patch)
    if (patch.defaultLibrarySort) {
      setSort(patch.defaultLibrarySort)
    }
    if (patch.defaultCrossfadeSeconds !== undefined) {
      playback.setCrossfade({
        enabled: patch.defaultCrossfadeSeconds > 0,
        durationSeconds: patch.defaultCrossfadeSeconds,
      })
    }
  }, [playback, userPrefs])

  const handleResetUserPreferences = useCallback(() => {
    userPrefs.resetUserPreferences()
    setSort('Recently added')
    playback.setCrossfade({ enabled: false, durationSeconds: 0 })
  }, [playback, userPrefs])

  // Derived browsing collections (no duplicated state)
  const aggregatedAlbums = useMemo(() => aggregateAlbums(library.activeTracks), [library.activeTracks])
  const aggregatedArtists = useMemo(() => aggregateArtists(library.activeTracks), [library.activeTracks])
  const activeAlbumEntries = useMemo<QualifiedAlbumEntry[]>(() => (
    aggregatedAlbums.map((entry) => ({ key: entry.key, sourceId: entry.sourceId, album: toMockAlbum(entry.album) }))
  ), [aggregatedAlbums])
  const activeAlbums = useMemo(() => activeAlbumEntries.map((entry) => entry.album), [activeAlbumEntries])

  const currentPlaylist = collection.displayPlaylists.find((item) => item.key === nav.playlistPage)
  const currentAlbumEntry = nav.currentDetail?.kind === 'album'
    ? aggregatedAlbums.find((item) => item.key === nav.currentDetail?.key) ?? null
    : null
  const currentArtistEntry = nav.currentDetail?.kind === 'artist'
    ? aggregatedArtists.find((item) => item.key === nav.currentDetail?.key) ?? null
    : null
  const currentArtistAlbums = useMemo(() => {
    if (!currentArtistEntry) return []
    const allowed = new Set(currentArtistEntry.albumKeys)
    return aggregatedAlbums.filter((entry) => allowed.has(entry.key))
  }, [aggregatedAlbums, currentArtistEntry])

  const currentPlaylistTrackItems = useMemo(() => {
    if (!currentPlaylist) return []
    const byKey = new Map(library.activeTracks.map((track) => [getTrackIdentityKey(track), track]))
    return currentPlaylist.trackKeys.map((key, index) => ({
      key,
      index,
      track: byKey.get(key) ?? null,
      ref: currentPlaylist.rawPlaylist?.trackRefs[index] ?? null,
    }))
  }, [library.activeTracks, currentPlaylist])

  const recentAlbumEntries = useMemo<QualifiedAlbumEntry[]>(() => {
    const seen = new Set<string>()
    const entries: QualifiedAlbumEntry[] = []
    for (const recentKey of collection.recent) {
      const track = library.activeTracks.find((candidate) => getTrackIdentityKey(candidate) === recentKey)
      if (!track?.album) continue
      const match = aggregatedAlbums.find((entry) => entry.tracks.includes(track))
      if (!match || seen.has(match.key)) continue
      seen.add(match.key)
      entries.push({ key: match.key, sourceId: match.sourceId, album: toMockAlbum(match.album) })
    }
    return entries
  }, [aggregatedAlbums, collection.recent, library.activeTracks])

  const availableRouteKeys = useMemo(() => ({
    playlistKeys: new Set(collection.displayPlaylists.map((item) => item.key)),
    albumKeys: new Set(aggregatedAlbums.map((item) => item.key)),
    artistKeys: new Set(aggregatedArtists.map((item) => item.key)),
  }), [aggregatedAlbums, aggregatedArtists, collection.displayPlaylists])

  nav.useReconcileRoute(availableRouteKeys)

  const searchResults = useMemo(() => searchTracks(library.activeTracks, nav.query), [library.activeTracks, nav.query])

  useEffect(() => {
    if (nav.page !== 'Search' || !desktop?.searchStreaming || !nav.query.trim()) {
      setProviderTracks([])
      setProviderMessage('')
      return
    }
    let active = true
    const timer = window.setTimeout(() => {
      void desktop.searchStreaming!(nav.query).then((result) => {
        if (!active) return
        setProviderTracks(result.tracks)
        setProviderMessage(result.providers.map((provider) => `${provider.providerName}: ${provider.status}`).join(' · '))
      }).catch(() => {
        if (active) { setProviderTracks([]); setProviderMessage('Streaming search is temporarily unavailable.') }
      })
    }, 250)
    return () => { active = false; window.clearTimeout(timer) }
  }, [desktop, nav.page, nav.query])
  const likedTrackItems = useMemo(
    () => library.activeTracks.filter((track) => collection.likedKeySet.has(getTrackIdentityKey(track))),
    [collection.likedKeySet, library.activeTracks],
  )
  const sortedAllTracks = useMemo(() => sortTracks(library.activeTracks, sort), [library.activeTracks, sort])
  const sortedLikedTracks = useMemo(() => sortTracks(likedTrackItems, sort), [likedTrackItems, sort])
  const sortedAlbums = useMemo(() => sortAlbums(aggregatedAlbums, sort), [aggregatedAlbums, sort])
  const sortedArtists = useMemo(() => sortArtists(aggregatedArtists, sort), [aggregatedArtists, sort])
  const sortedPlaylists = useMemo(() => sortPlaylists(collection.displayPlaylists, sort), [collection.displayPlaylists, sort])

  // Global search keyboard shortcuts (Cmd/Ctrl+K, Escape)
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
        isSearchPage: nav.page === 'Search',
        query: nav.query,
        targetIsEditable,
        targetIsSearchInput: target === searchInputRef.current,
      })
      if (action === 'none') return
      event.preventDefault()
      if (action === 'focus-search') {
        if (nav.page === 'Search') searchInputRef.current?.focus()
        else { searchFocusRequestedRef.current = true; nav.navigateTo({ page: 'Search', query: nav.query }) }
      } else if (action === 'clear-query') {
        nav.updateSearchQuery('')
        searchInputRef.current?.focus()
      } else {
        nav.navigateTo({ page: 'Home' })
      }
    }
    window.addEventListener('keydown', handleSearchKeys)
    return () => window.removeEventListener('keydown', handleSearchKeys)
  }, [nav])

  useEffect(() => {
    if (nav.page === 'Search' && searchFocusRequestedRef.current) {
      searchFocusRequestedRef.current = false
      searchInputRef.current?.focus()
    }
  }, [nav.page])

  // Dynamic accent extraction from active artwork
  useEffect(() => {
    const selected = playback.selected
    if (!selected?.artworkUrl) {
      setArtworkAccent(selected ? albumPalette(selected.album?.id ?? selected.id) : null)
      return
    }
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => {
      try {
        const canvas = document.createElement('canvas')
        canvas.width = 8
        canvas.height = 8
        const context = canvas.getContext('2d', { willReadFrequently: true })
        if (!context) return
        context.drawImage(image, 0, 0, 8, 8)
        const pixels = context.getImageData(0, 0, 8, 8).data
        let red = 0; let green = 0; let blue = 0; let count = 0
        for (let index = 0; index < pixels.length; index += 4) {
          if (pixels[index + 3] > 100) { red += pixels[index]; green += pixels[index + 1]; blue += pixels[index + 2]; count += 1 }
        }
        const toHex = (value: number) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0')
        if (count) setArtworkAccent(`#${toHex(red / count)}${toHex(green / count)}${toHex(blue / count)}`)
      } catch {
        setArtworkAccent(albumPalette(selected.album?.id ?? selected.id))
      }
    }
    image.onerror = () => setArtworkAccent(albumPalette(selected.album?.id ?? selected.id))
    image.src = selected.artworkUrl
  }, [playback.selected])

  const selectedTrackKey = playback.selected ? getTrackIdentityKey(playback.selected) : undefined
  const isSelectedLiked = Boolean(selectedTrackKey && collection.liked.includes(selectedTrackKey))
  const selectedAlbum = (playback.selected?.album as MockAlbum | undefined) ?? activeAlbums[0] ?? mockAlbums[0]
  const appStyle = {
    '--accent': appearance.resolved.accent.accent,
    '--accent-soft': appearance.resolved.accent.soft,
    '--accent-edge': appearance.resolved.accent.edge,
  } as CSSProperties
  const libraryViewState = getLibraryViewState(library.libraryLoadState, library.activeTracks.length, library.folderStatuses)
  const needsLibraryPanel = Boolean(desktop && (libraryViewState === 'loading' || libraryViewState === 'failed' || libraryViewState === 'empty' || (libraryViewState === 'partial' && library.activeTracks.length === 0)))
  const operationFeedback = getLibraryOperationFeedback(library.pendingOperation)
  const messages = getLibraryMessages({ libraryError: library.libraryError, playbackError: playback.playbackError, notice: library.libraryNotice })
  const pageTitle = currentPlaylist?.name ?? currentAlbumEntry?.album.title ?? currentArtistEntry?.artist.name ?? nav.page

  const playAlbum = useCallback((albumKey: string, shouldShuffle = false) => {
    const albumEntry = aggregatedAlbums.find((entry) => entry.key === albumKey)
    if (!albumEntry || !albumEntry.tracks.length) return
    playback.playContextTracks(albumEntry.tracks, { type: 'album', id: albumEntry.key, label: albumEntry.album.title }, shouldShuffle)
  }, [aggregatedAlbums, playback])

  const handleToggleAppearance = useCallback(() => setAppearanceOpen((open) => !open), [])
  const providerAccountManagementProps = useMemo(() => ({
    accounts: streamingAccounts.accounts,
    busyProvider: streamingAccounts.busyProvider,
    onConnect: (providerId: string) => { void streamingAccounts.connect(providerId) },
    onCancel: streamingAccounts.cancel,
    onDisconnect: (providerId: string) => { void streamingAccounts.disconnect(providerId) },
    onRefresh: (providerId: string) => { void streamingAccounts.refresh(providerId) },
  }), [streamingAccounts])
  const handleCloseAppearance = useCallback(() => {
    setAppearanceOpen(false)
    const trigger = document.querySelector<HTMLButtonElement>('[data-appearance-trigger="true"]')
    trigger?.focus({ preventScroll: true })
  }, [])

  return (
    <div className={`app-shell ${sidebarOpen ? '' : 'sidebar-collapsed'} ${panelOpen ? 'now-playing-open' : ''}`} style={appStyle}>
      <Sidebar
        page={nav.page}
        currentDetail={nav.currentDetail}
        playlistPage={nav.playlistPage}
        displayPlaylists={collection.displayPlaylists}
        libraryLoadState={library.libraryLoadState}
        libraryViewState={libraryViewState}
        localSourceStatus={musicSources.localSourceStatus}
        onOpenPage={nav.openPage}
        onCollapse={() => setSidebarOpen(false)}
        onCreatePlaylist={() => { nav.openLibraryFilter('Playlists'); if (desktop) setShowCreatePlaylist(true) }}
        onOpenPlaylist={nav.openPlaylist}
      />

      <main className="main-area">
        <Topbar
          sidebarOpen={sidebarOpen}
          canBack={nav.canBack}
          canForward={nav.canForward}
          appearanceOpen={appearanceOpen}
          onExpandSidebar={() => setSidebarOpen(true)}
          onBack={nav.handleBack}
          onForward={nav.handleForward}
          onToggleAppearance={handleToggleAppearance}
        />
        <AppearancePopover
          open={appearanceOpen}
          preferences={appearance.preferences}
          resolved={appearance.resolved}
          userPreferences={userPrefs.preferences}
          providerAccounts={desktop?.getStreamingAccounts ? providerAccountManagementProps : undefined}
          onClose={handleCloseAppearance}
          onThemeChange={appearance.setThemeId}
          onAccentModeChange={appearance.setAccentMode}
          onCustomAccentChange={appearance.setCustomAccent}
          onAmbientGlowChange={appearance.setAmbientGlow}
          onReduceMotionChange={appearance.setReduceMotion}
          onReset={appearance.resetAppearance}
          onUserPreferencesChange={handleUserPreferencesChange}
          onResetUserPreferences={handleResetUserPreferences}
        />
        <div
          className="content-scroll"
          aria-busy={library.pendingOperation === 'scanning' || library.pendingOperation === 'rescanning-folder' || library.pendingOperation === 'removing' || library.pendingOperation === 'adding'}
        >
          {messages.map((message) => (
            <div
              className={`library-notice ${message.role === 'alert' ? 'library-error' : ''} ${message.kind}`}
              role={message.role}
              aria-live={message.role === 'alert' ? 'assertive' : 'polite'}
              aria-atomic="true"
              key={message.kind}
            >
              <span>{message.text}</span>
              <button
                onClick={() => message.kind === 'library-error' ? library.setLibraryError('') : message.kind === 'playback-error' ? playback.setPlaybackError('') : library.setLibraryNotice('')}
                aria-label={`Dismiss ${message.kind.replaceAll('-', ' ')}`}
              >
                <Icon name="close" size={15} />
              </button>
            </div>
          ))}
          {operationFeedback && (
            <div className="scan-progress" role="status" aria-live="polite" aria-busy="true">
              <span className="scan-spinner" aria-hidden="true" />
              {operationFeedback}
            </div>
          )}
          {library.folderStatuses.length > 0 && (
            <FolderStatusList
              statuses={library.folderStatuses}
              pending={Boolean(library.pendingOperation)}
              onConfirmRemove={library.removeMusicFolder}
              onRescan={library.rescanFolder}
            />
          )}

          {nav.page === 'Home' && (
            <HomeView
              needsLibraryPanel={needsLibraryPanel}
              libraryViewState={libraryViewState}
              libraryNotice={library.libraryNotice}
              libraryError={library.libraryError}
              pending={Boolean(library.pendingOperation)}
              likedCount={collection.liked.length}
              recent={collection.recent}
              activeTracks={library.activeTracks}
              recentAlbumEntries={recentAlbumEntries}
              activeAlbumEntries={activeAlbumEntries}
              activeAlbums={activeAlbums}
              displayPlaylists={collection.displayPlaylists}
              onRetry={library.retryLibraryLoad}
              onAddFolder={library.addMusicFolder}
              onOpenLibraryFilter={nav.openLibraryFilter}
              onOpenAlbum={nav.openAlbum}
              onOpenPlaylist={nav.openPlaylist}
              onPlayLibraryTrack={(track) => playback.playTrack(track, library.activeTracks, { type: 'library', label: 'Library' })}
            />
          )}

          {nav.page === 'Search' && (
            <SearchView
              query={nav.query}
              searchInputRef={searchInputRef}
              searchResults={searchResults}
              providerTracks={providerTracks}
              providerMessage={providerMessage}
              needsLibraryPanel={needsLibraryPanel}
              libraryViewState={libraryViewState}
              libraryNotice={library.libraryNotice}
              libraryError={library.libraryError}
              pending={Boolean(library.pendingOperation)}
              selectedTrackKey={selectedTrackKey}
              playingTrackKey={playback.playing ? selectedTrackKey : undefined}
              likedKeySet={collection.likedKeySet}
              localPlaylists={desktop ? collection.localPlaylists : undefined}
              onQueryChange={nav.updateSearchQuery}
              onRetry={library.retryLibraryLoad}
              onAddFolder={library.addMusicFolder}
              onPlayTrack={(track, tracks, context) => {
                if (track.sourceId === 'local-library' || track.sourceId === 'audius') {
                  const contextTracks = track.sourceId === 'audius' ? tracks.filter((item) => item.sourceId === 'audius') : tracks
                  playback.playTrack(track, contextTracks, context)
                } else {
                  if (playback.playing) playback.togglePlayback()
                  void desktop?.handoffStreamingTrack?.({ sourceId: track.sourceId, id: track.id }).then(() => {
                    library.setLibraryNotice(`${track.sourceId === 'spotify' ? 'Spotify' : 'Deezer'} opened. Playback is controlled by that provider.`)
                  }).catch(() => playback.setPlaybackError('Could not open this provider track.'))
                }
              }}
              onQueue={(track) => {
                if (track.sourceId === 'local-library' || track.sourceId === 'audius') playback.addToQueue(track)
                else library.setLibraryNotice('Spotify and Deezer tracks play in their official players and cannot be queued in ZINX.')
              }}
              onPlayNext={(track) => {
                if (track.sourceId === 'local-library' || track.sourceId === 'audius') playback.playNextInQueue(track)
                else library.setLibraryNotice('Spotify and Deezer tracks play in their official players and cannot be queued in ZINX.')
              }}
              onToggleLike={collection.toggleLike}
              onAddToPlaylist={desktop ? collection.addTrackToPlaylist : undefined}
            />
          )}

          {nav.page === 'Your Library' && (
            <LibraryView
              desktop={Boolean(desktop)}
              pageTitle={pageTitle}
              libraryFilter={nav.libraryFilter}
              currentDetail={nav.currentDetail}
              sort={sort}
              needsLibraryPanel={needsLibraryPanel}
              libraryViewState={libraryViewState}
              libraryNotice={library.libraryNotice}
              libraryError={library.libraryError}
              pending={Boolean(library.pendingOperation)}
              showCreatePlaylist={showCreatePlaylist}
              setShowCreatePlaylist={setShowCreatePlaylist}
              currentAlbumEntry={currentAlbumEntry}
              currentArtistEntry={currentArtistEntry}
              currentArtistAlbums={currentArtistAlbums}
              currentPlaylist={currentPlaylist}
              currentPlaylistTrackItems={currentPlaylistTrackItems}
              sortedAllTracks={sortedAllTracks}
              sortedLikedTracks={sortedLikedTracks}
              sortedAlbums={sortedAlbums}
              sortedArtists={sortedArtists}
              sortedPlaylists={sortedPlaylists}
              activeAlbums={activeAlbums}
              selectedTrackKey={selectedTrackKey}
              playing={playback.playing}
              likedKeySet={collection.likedKeySet}
              localPlaylists={desktop ? collection.localPlaylists : undefined}
              onSortChange={setSort}
              onOpenLibraryFilter={nav.openLibraryFilter}
              onOpenAlbum={nav.openAlbum}
              onOpenArtist={nav.openArtist}
              onOpenPlaylist={nav.openPlaylist}
              onRescanFolders={library.rescanFolders}
              onAddFolder={library.addMusicFolder}
              onRetry={library.retryLibraryLoad}
              onPlayTrack={playback.playTrack}
              onPlayContextTracks={playback.playContextTracks}
              onPlayAlbum={playAlbum}
              onQueue={playback.addToQueue}
              onPlayNext={playback.playNextInQueue}
              onToggleLike={collection.toggleLike}
              onCreatePlaylist={collection.createPlaylist}
              onRenamePlaylist={collection.renamePlaylist}
              onDeletePlaylist={collection.deletePlaylist}
              onAddToPlaylist={desktop ? collection.addTrackToPlaylist : undefined}
              onRemoveFromPlaylist={collection.removeTrackFromPlaylist}
              onReorderPlaylistTrack={collection.reorderPlaylistTrack}
            />
          )}
        </div>
      </main>

      {panelOpen && (
        <NowPlayingPanel
          selected={playback.selected}
          selectedAlbum={selectedAlbum}
          isSelectedLiked={isSelectedLiked}
          playing={playback.playing}
          transitioning={playback.transitioning}
          queue={playback.queue}
          upcomingTracks={playback.upcomingTracks}
          crossfade={playback.crossfade}
          equalizer={playback.equalizer}
          visualizer={playback.visualizer}
          audioEffectsSupported={playback.audioEffectsSupported}
          analysisSupported={playback.analysisSupported}
          getFrequencyData={playback.getFrequencyData}
          getWaveformData={playback.getWaveformData}
          onClose={() => setPanelOpen(false)}
          onToggleLike={collection.toggleLike}
          onStepQueueTo={playback.stepQueueTo}
          onReorderQueue={playback.reorderQueueItem}
          onRemoveFromQueue={playback.removeQueueItem}
          onClearUpcoming={playback.clearUpcoming}
          onClearQueue={playback.clearAllQueue}
          onCrossfadeChange={playback.setCrossfade}
          onEqualizerEnabledChange={playback.setEqualizerEnabled}
          onEqualizerPresetChange={playback.setEqualizerPreset}
          onEqualizerBandChange={playback.setEqualizerBand}
          onEqualizerPreampChange={playback.setEqualizerPreamp}
          onEqualizerBalanceChange={playback.setEqualizerBalance}
          onResetEqualizer={playback.resetEqualizer}
          onVisualizerEnabledChange={playback.setVisualizerEnabled}
          onVisualizerModeChange={playback.setVisualizerMode}
          onVisualizerIntensityChange={playback.setVisualizerIntensity}
        />
      )}

      <PlaybackDock
        selected={playback.selected}
        selectedAlbum={selectedAlbum}
        isSelectedLiked={isSelectedLiked}
        playing={playback.playing}
        progress={playback.progress}
        duration={playback.duration}
        volume={playback.volume}
        muted={playback.muted}
        shuffle={playback.shuffle}
        repeat={playback.repeat}
        panelOpen={panelOpen}
        onToggleLike={collection.toggleLike}
        onToggleShuffle={playback.toggleShuffle}
        onStepTrack={playback.stepTrack}
        onTogglePlayback={playback.togglePlayback}
        onCycleRepeat={() => playback.setRepeat((value) => ((value + 1) % 3) as 0 | 1 | 2)}
        onSeek={playback.seekPlayback}
        onTogglePanel={() => setPanelOpen((open) => !open)}
        onToggleMute={() => playback.setMuted((value) => !value)}
        onVolumeChange={(nextVolume) => { playback.setVolume(nextVolume); if (playback.muted) playback.setMuted(false) }}
      />
    </div>
  )
}
