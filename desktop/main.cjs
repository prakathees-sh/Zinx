/* global AbortController */
const { app, BrowserWindow, dialog, ipcMain, net, protocol, session, shell, safeStorage } = require('electron')
const fs = require('node:fs/promises')
const path = require('node:path')
const { pathToFileURL, URL } = require('node:url')
const { createReadStream } = require('node:fs')
const { Readable } = require('node:stream')
const { sanitizeAppearancePreferences } = require('../src/ui/theme/themes.cjs')
const { sanitizeUserPreferences } = require('../src/ui/preferences/userPreferences.cjs')
const { migrateExtensionState } = require('../src/extensions/stateStorage.cjs')
const {
  contentSecurityPolicy,
  parseProtocolTrackId,
  protectWebContents,
  registerTrustedHandler,
  resolveConfinedRealPath,
  validateCreatePlaylistArgs,
  validateFolderPathArgument,
  validateNoArguments,
  validatePlaylistIdArgs,
  validatePlaylistTrackArgs,
  validatePreferences,
  validateRenamePlaylistArgs,
  validateReorderPlaylistArgs,
  validateTrackRefArgs,
} = require('./security.cjs')
const {
  addTrackToPlaylist,
  createPlaylist,
  deletePlaylist,
  recordPlayedTrack,
  removeTrackFromPlaylist,
  renamePlaylist,
  reorderPlaylistTrack,
  toggleLikedTrack,
} = require('./collection.cjs')
const { STORE_VERSION, createMutationQueue, loadStoreFile, normalizeFolderPaths, writeStoreAtomic } = require('./store.cjs')
const { createScanCoordinator, scanLibrary: scanFolders } = require('./scanner.cjs')
const { cleanupOrphanedArtwork, persistThenCleanup } = require('./artwork.cjs')
const { reconcilePlayback } = require('../src/library/playbackLifecycle.cjs')
const { createStreamingRuntime } = require('../src/streaming/runtime.cjs')
const { createAuthLifecycleManager } = require('../src/streaming/auth.cjs')
const { createAudiusAuthAdapter, createDeezerAuthAdapterBoundary, createSpotifyAuthAdapter } = require('./provider-auth.cjs')
const { createEncryptedCredentialStorage } = require('./credential-storage.cjs')
const { projectFolderStatuses } = require('./folder-status.cjs')
const { containsPath, countTracksByFolder, findSavedFolder, mergeSingleFolderScan, normalizeComparablePath, reconcileScanWithSavedFolders, removeFolderFromLibrary } = require('./folders.cjs')

protocol.registerSchemesAsPrivileged([
  { scheme: 'zinx-audio', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
  { scheme: 'zinx-art', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
])

const developmentUrl = (() => {
  try {
    const candidate = new URL(process.env.ZINX_DEV_SERVER_URL)
    if (candidate.protocol !== 'http:' || candidate.hostname !== '127.0.0.1' || candidate.port !== '5173' || candidate.pathname !== '/' || candidate.search || candidate.hash || candidate.username || candidate.password) return null
    return candidate
  } catch { return null }
})()
const developmentOrigin = developmentUrl?.origin ?? null
const isDevelopment = Boolean(developmentUrl)
const productionFileUrl = pathToFileURL(path.join(__dirname, '../dist/index.html')).href
const parseMusic = import('music-metadata')
const preferencesDefault = { volume: 68, muted: false, shuffle: false, repeat: 0, currentTrackId: null, position: 0 }
let tracksById = new Map()
let scanFileStats = new Map()
let savedFolders = []
let lastFolderStatuses = new Map()
let playlists = []
let likedTracks = []
let recentHistory = []
let currentPreferences = { ...preferencesDefault }
const enqueueMutation = createMutationQueue()
let storePersistenceAllowed = true
let mainWindow = null
const coordinateScan = createScanCoordinator()
let streamingRuntime = null
let streamingAuthManager = null
const streamingAuthControllers = new Map()

function getStorePath() { return path.join(app.getPath('userData'), 'zinx-library.json') }
function getArtworkDirectory() { return path.join(app.getPath('userData'), 'artwork') }
async function readStore() {
  try {
    const stored = await loadStoreFile(getStorePath(), preferencesDefault)
    savedFolders = stored.folders
    tracksById = new Map(stored.tracks.map((track) => [track.id, track]))
    scanFileStats = new Map(
      stored.tracks
        .filter((track) => Number.isInteger(track.fileSize) && track.fileSize >= 0 && Number.isFinite(track.mtimeMs) && track.mtimeMs >= 0)
        .map((track) => [track.id, { size: track.fileSize, modifiedTime: track.mtimeMs }]),
    )
    playlists = stored.playlists ?? []
    likedTracks = stored.likedTracks ?? []
    recentHistory = stored.recentHistory ?? []
    currentPreferences = { ...stored.preferences }
    storePersistenceAllowed = !stored.readOnly
    if (stored.recovered) console.warn('ZINX library store contained invalid data; valid records were recovered.')
    if (stored.readOnly) console.warn(`ZINX library store version ${stored.unsupportedVersion} is unsupported; persistence is disabled to protect the existing store.`)
    if (stored.migrated && storePersistenceAllowed) {
      try {
        await writeStore(currentPreferences, { backupFromVersion: 1 })
      } catch (error) {
        storePersistenceAllowed = false
        console.warn('ZINX library store migration could not be persisted; persistence is disabled to protect the existing store:', error.message)
      }
    }
    return { preferences: currentPreferences }
  } catch (error) {
    storePersistenceAllowed = false
    console.warn('ZINX library store could not be read; persistence is disabled to protect the existing store:', error.message)
    currentPreferences = { ...preferencesDefault }
    return { preferences: currentPreferences }
  }
}
function writeStoreSnapshot(next, options = {}) {
  if (!storePersistenceAllowed) return Promise.resolve(false)
  return writeStoreAtomic(getStorePath(), {
    version: STORE_VERSION,
    folders: next.folders,
    tracks: next.tracks,
    playlists: next.playlists ?? playlists,
    likedTracks: next.likedTracks ?? likedTracks,
    recentHistory: next.recentHistory ?? recentHistory,
    preferences: next.preferences,
  }, options).then(() => true)
}
function writeStore(preferences = currentPreferences, options = {}) {
  return writeStoreSnapshot({
    folders: savedFolders,
    tracks: [...tracksById.values()],
    preferences,
  }, options)
}
function buildFolderStatuses(roots = savedFolders, tracks = [...tracksById.values()]) {
  const counts = countTracksByFolder(roots, tracks)
  return roots.map((folderPath) => ({
    path: folderPath,
    status: lastFolderStatuses.get(folderPath) ?? 'available',
    trackCount: counts.get(folderPath) ?? 0,
  }))
}
function buildScanNotice(result) {
  const { counters } = result
  const details = []
  if (!result.filesFound) details.push('No supported audio files found in selected folders.')
  if (counters.unsupported) details.push(`${counters.unsupported} unsupported file${counters.unsupported === 1 ? '' : 's'} skipped.`)
  if (counters.inaccessible) details.push(`${counters.inaccessible} folder or file${counters.inaccessible === 1 ? '' : 's'} could not be accessed.`)
  if (counters.metadataErrors) details.push(`${counters.metadataErrors} file${counters.metadataErrors === 1 ? '' : 's'} had limited metadata.`)
  return details.join(' ') || undefined
}
function publicTrack(track) {
  return {
    id: track.id,
    title: track.title,
    artists: track.artists,
    album: track.album ? { ...track.album, artworkUrl: track.artworkPath ? `zinx-art://track/${track.id}` : undefined } : undefined,
    durationMs: track.durationMs,
    sourceId: 'local-library',
    artworkUrl: track.artworkPath ? `zinx-art://track/${track.id}` : undefined,
    audioUrl: `zinx-audio://track/${track.id}`,
    ...(track.albumArtist !== undefined ? { albumArtist: track.albumArtist } : {}),
    ...(track.trackNumber !== undefined ? { trackNumber: track.trackNumber } : {}),
    ...(track.discNumber !== undefined ? { discNumber: track.discNumber } : {}),
    ...(track.year !== undefined ? { year: track.year } : {}),
    ...(track.genre !== undefined ? { genre: track.genre } : {}),
    ...(track.addedAt !== undefined ? { addedAt: track.addedAt } : {}),
  }
}
function snapshot(preferences, notice, folderStatuses) {
  const tracks = [...tracksById.values()]
  const resolvedStatuses = folderStatuses ?? (savedFolders.length ? buildFolderStatuses(savedFolders, tracks) : undefined)
  return {
    folders: [...savedFolders],
    tracks: tracks.map(publicTrack),
    playlists: playlists.map((playlist) => ({ ...playlist, trackRefs: playlist.trackRefs.map((ref) => ({ ...ref })) })),
    likedTracks: likedTracks.map((ref) => ({ ...ref })),
    recentHistory: recentHistory.map((entry) => ({ ...entry })),
    preferences,
    notice,
    ...(resolvedStatuses ? { folderStatuses: resolvedStatuses } : {}),
  }
}
async function mutateCollection(updater) {
  return enqueueMutation(async () => {
    if (!storePersistenceAllowed) throw new Error('Request failed')
    const next = updater({ playlists, likedTracks, recentHistory })
    const nextPlaylists = next.playlists ?? playlists
    const nextLikedTracks = next.likedTracks ?? likedTracks
    const nextRecentHistory = next.recentHistory ?? recentHistory
    await writeStoreSnapshot({
      folders: savedFolders,
      tracks: [...tracksById.values()],
      playlists: nextPlaylists,
      likedTracks: nextLikedTracks,
      recentHistory: nextRecentHistory,
      preferences: currentPreferences,
    })
    playlists = nextPlaylists
    likedTracks = nextLikedTracks
    recentHistory = nextRecentHistory
    return snapshot({ ...currentPreferences }, next.notice)
  })
}
async function extractArtwork(id, picture) {
  if (!picture?.data?.length) return undefined
  await fs.mkdir(getArtworkDirectory(), { recursive: true })
  const extension = picture.format?.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'img'
  const artworkPath = path.join(getArtworkDirectory(), `${id}.${extension}`)
  await fs.writeFile(artworkPath, picture.data)
  return { artworkPath, artworkMime: picture.format }
}
async function scanLibrary({ coalesce = true } = {}) {
  const scanKey = coalesce ? 'full' : null
  return coordinateScan(async () => {
    const { parseFile } = await parseMusic
    const roots = [...savedFolders]
    const result = await scanFolders({ roots, previousTracks: [...tracksById.values()], previousStats: scanFileStats, fs, parseFile, onArtwork: extractArtwork })
    return enqueueMutation(async () => {
      const reconciled = reconcileScanWithSavedFolders({
        savedFolders,
        tracks: result.tracks,
        fileStats: result.fileStats,
        projectedStatuses: projectFolderStatuses(roots, result.counters),
      })
      const nextPreferences = { ...reconcilePlayback(reconciled.tracks, currentPreferences).preferences }
      const persisted = await persistThenCleanup(
        () => writeStoreSnapshot({ folders: savedFolders, tracks: reconciled.tracks, preferences: nextPreferences }),
        async () => {
          try { await cleanupOrphanedArtwork(getArtworkDirectory(), reconciled.tracks.map((track) => track.artworkPath), fs) }
          catch (error) { console.warn('ZINX could not clean orphaned artwork:', error.message) }
        },
      )
      if (persisted || !storePersistenceAllowed) {
        tracksById = new Map(reconciled.tracks.map((track) => [track.id, track]))
        scanFileStats = reconciled.fileStats
        currentPreferences = nextPreferences
        lastFolderStatuses = new Map(reconciled.projectedStatuses.map((entry) => [entry.path, entry.status]))
      }
      return snapshot({ ...currentPreferences }, buildScanNotice(result), buildFolderStatuses(savedFolders, [...tracksById.values()]))
    })
  }, scanKey)
}
async function rescanSingleFolder(targetPath) {
  const matched = findSavedFolder(savedFolders, targetPath)
  if (!matched) throw new Error('Invalid request')
  const scanKey = `folder:${normalizeComparablePath(matched)}`
  return coordinateScan(async () => {
    const { parseFile } = await parseMusic
    const stillSavedBeforeScan = findSavedFolder(savedFolders, matched)
    if (!stillSavedBeforeScan) throw new Error('Invalid request')
    const previousTracks = [...tracksById.values()].filter((track) => containsPath(stillSavedBeforeScan, track.filePath))
    const result = await scanFolders({ roots: [stillSavedBeforeScan], previousTracks, previousStats: scanFileStats, fs, parseFile, onArtwork: extractArtwork })
    return enqueueMutation(async () => {
      const stillSaved = findSavedFolder(savedFolders, matched)
      if (!stillSaved) throw new Error('Invalid request')
      const merged = mergeSingleFolderScan({
        targetFolder: stillSaved,
        previousTracks: [...tracksById.values()],
        scannedTracks: result.tracks,
        previousStats: scanFileStats,
        scannedStats: result.fileStats,
      })
      const reconciled = reconcileScanWithSavedFolders({
        savedFolders,
        tracks: merged.tracks,
        fileStats: merged.fileStats,
        projectedStatuses: projectFolderStatuses([stillSaved], result.counters),
      })
      const nextPreferences = { ...reconcilePlayback(reconciled.tracks, currentPreferences).preferences }
      const persisted = await persistThenCleanup(
        () => writeStoreSnapshot({ folders: savedFolders, tracks: reconciled.tracks, preferences: nextPreferences }),
        async () => {
          try { await cleanupOrphanedArtwork(getArtworkDirectory(), reconciled.tracks.map((track) => track.artworkPath), fs) }
          catch (error) { console.warn('ZINX could not clean orphaned artwork:', error.message) }
        },
      )
      if (persisted || !storePersistenceAllowed) {
        tracksById = new Map(reconciled.tracks.map((track) => [track.id, track]))
        scanFileStats = reconciled.fileStats
        currentPreferences = nextPreferences
        if (reconciled.projectedStatuses[0]) {
          lastFolderStatuses.set(stillSaved, reconciled.projectedStatuses[0].status)
        }
      }
      return snapshot({ ...currentPreferences }, buildScanNotice(result), buildFolderStatuses(savedFolders, [...tracksById.values()]))
    })
  }, scanKey)
}
async function removeFolder(targetPath) {
  return enqueueMutation(async () => {
    if (!storePersistenceAllowed) throw new Error('Request failed')
    const matched = findSavedFolder(savedFolders, targetPath)
    if (!matched) throw new Error('Invalid request')
    const removal = removeFolderFromLibrary({
      savedFolders,
      tracks: [...tracksById.values()],
      targetFolder: matched,
    })
    const nextPreferences = { ...reconcilePlayback(removal.tracks, currentPreferences).preferences }
    const nextStats = new Map([...scanFileStats].filter(([id]) => removal.tracks.some((track) => track.id === id)))
    await writeStoreSnapshot({ folders: removal.folders, tracks: removal.tracks, preferences: nextPreferences })
    savedFolders = removal.folders
    tracksById = new Map(removal.tracks.map((track) => [track.id, track]))
    scanFileStats = nextStats
    currentPreferences = nextPreferences
    lastFolderStatuses.delete(removal.removedFolder)
    try { await cleanupOrphanedArtwork(getArtworkDirectory(), removal.tracks.map((track) => track.artworkPath), fs) }
    catch (error) { console.warn('ZINX could not clean orphaned artwork:', error.message) }
    const removedCount = removal.removedTrackIds.length
    const notice = removedCount
      ? `Removed folder and ${removedCount} track${removedCount === 1 ? '' : 's'}.`
      : 'Removed folder.'
    return snapshot({ ...currentPreferences }, notice, buildFolderStatuses(savedFolders, removal.tracks))
  })
}
async function selectAndScan(owner) {
  const result = await dialog.showOpenDialog(owner, { title: 'Add a music folder', properties: ['openDirectory', 'multiSelections'] })
  if (result.canceled || !result.filePaths.length) return null
  await enqueueMutation(() => {
    savedFolders = normalizeFolderPaths([...savedFolders, ...result.filePaths])
  })
  return scanLibrary({ coalesce: false })
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1440, height: 900, minWidth: 760, minHeight: 560, backgroundColor: '#111214', title: 'ZINX',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
    },
  })
  mainWindow = window
  protectWebContents(window.webContents, developmentOrigin, productionFileUrl)
  window.on('closed', () => { if (mainWindow === window) mainWindow = null })
  if (isDevelopment) void window.loadURL(developmentUrl.href)
  else void window.loadFile(path.join(__dirname, '../dist/index.html'))
}

app.whenReady().then(async () => {
  await readStore()
  const credentialStorage = createEncryptedCredentialStorage({
    safeStorage,
    filePath: path.join(app.getPath('userData'), 'streaming-credentials.enc'),
  })
  streamingAuthManager = createAuthLifecycleManager({ storage: credentialStorage, expiryBufferMs: 60_000 })
  const openOAuthUrl = (url) => shell.openExternal(url)
  streamingAuthManager.registerAdapter(createSpotifyAuthAdapter({ openExternal: openOAuthUrl }))
  streamingAuthManager.registerAdapter(createAudiusAuthAdapter({ openExternal: openOAuthUrl }))
  streamingAuthManager.registerAdapter(createDeezerAuthAdapterBoundary())
  await Promise.all(['spotify', 'audius', 'deezer'].map((providerId) => streamingAuthManager.restore(providerId)))
  streamingRuntime = createStreamingRuntime({
    audius: {
      getApiKey: () => process.env.ZINX_AUDIUS_API_KEY ?? null,
      onAuthFailure: () => streamingAuthManager.markRevoked('audius'),
    },
    spotify: {
      getAccessToken: () => streamingAuthManager.getAccessToken('spotify'),
      onAuthFailure: () => streamingAuthManager.markRevoked('spotify'),
    },
  })
  const policy = contentSecurityPolicy(developmentOrigin)
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (details.resourceType !== 'mainFrame') return callback({})
    const responseHeaders = Object.fromEntries(Object.entries(details.responseHeaders ?? {}).filter(([name]) => name.toLowerCase() !== 'content-security-policy'))
    responseHeaders['Content-Security-Policy'] = [policy]
    callback({ responseHeaders })
  })
  protocol.handle('zinx-audio', async (request) => {
    const id = parseProtocolTrackId(request.url, 'zinx-audio')
    if (!id) return new globalThis.Response('Invalid request', { status: 400 })
    const track = tracksById.get(id)
    if (!track?.filePath) return new globalThis.Response('Track not found', { status: 404 })
    const realAudioPath = await resolveConfinedRealPath(track.filePath, savedFolders, fs)
    if (!realAudioPath) return new globalThis.Response('Track not found', { status: 404 })
    try { return await net.fetch(pathToFileURL(realAudioPath).toString(), { headers: request.headers }) }
    catch { return new globalThis.Response('Track is not available', { status: 404 }) }
  })
  protocol.handle('zinx-art', async (request) => {
    const id = parseProtocolTrackId(request.url, 'zinx-art')
    if (!id) return new globalThis.Response(null, { status: 400 })
    const track = tracksById.get(id)
    if (!track?.artworkPath) return new globalThis.Response(null, { status: 404 })
    const realArtworkPath = await resolveConfinedRealPath(track.artworkPath, [getArtworkDirectory()], fs)
    if (!realArtworkPath) return new globalThis.Response(null, { status: 404 })
    try {
      const stream = createReadStream(realArtworkPath)
      const body = Readable.toWeb(stream)
      return new globalThis.Response(body, { headers: { 'Content-Type': track.artworkMime || 'application/octet-stream', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' } })
    }
    catch { return new globalThis.Response(null, { status: 404 }) }
  })
  registerTrustedHandler(ipcMain, 'library:get', () => mainWindow, developmentOrigin, productionFileUrl, validateNoArguments, () => snapshot({ ...currentPreferences }))
  registerTrustedHandler(ipcMain, 'streaming:search', () => mainWindow, developmentOrigin, productionFileUrl, (args) => {
    if (args.length !== 1 || typeof args[0] !== 'string' || args[0].length > 200) throw new Error('Invalid request')
  }, async (_event, query) => {
    const result = await streamingRuntime.search.search(query, { timeoutMs: 8000 })
    return { state: result.state, query: result.query, tracks: result.tracks, providers: result.providers.map(({ providerId, providerName, status }) => ({ providerId, providerName, status })) }
  })
  registerTrustedHandler(ipcMain, 'streaming:accounts', () => mainWindow, developmentOrigin, productionFileUrl, validateNoArguments, () => (
    ['spotify', 'audius', 'deezer'].map((providerId) => streamingAuthManager.checkExpiry(providerId))
  ))
  registerTrustedHandler(ipcMain, 'streaming:connect', () => mainWindow, developmentOrigin, productionFileUrl, (args) => {
    if (args.length !== 1 || !['spotify', 'audius', 'deezer'].includes(args[0])) throw new Error('Invalid request')
  }, async (_event, providerId) => {
    streamingAuthControllers.get(providerId)?.abort()
    const controller = new AbortController()
    streamingAuthControllers.set(providerId, controller)
    try { return await streamingAuthManager.connect(providerId, { signal: controller.signal }) }
    finally { if (streamingAuthControllers.get(providerId) === controller) streamingAuthControllers.delete(providerId) }
  })
  registerTrustedHandler(ipcMain, 'streaming:cancel-connect', () => mainWindow, developmentOrigin, productionFileUrl, (args) => {
    if (args.length !== 1 || !['spotify', 'audius', 'deezer'].includes(args[0])) throw new Error('Invalid request')
  }, (_event, providerId) => { streamingAuthControllers.get(providerId)?.abort(); return { cancelled: true } })
  registerTrustedHandler(ipcMain, 'streaming:disconnect', () => mainWindow, developmentOrigin, productionFileUrl, (args) => {
    if (args.length !== 1 || !['spotify', 'audius', 'deezer'].includes(args[0])) throw new Error('Invalid request')
  }, (_event, providerId) => {
    streamingAuthControllers.get(providerId)?.abort()
    return streamingAuthManager.disconnect(providerId)
  })
  registerTrustedHandler(ipcMain, 'streaming:refresh', () => mainWindow, developmentOrigin, productionFileUrl, (args) => {
    if (args.length !== 1 || !['spotify', 'audius', 'deezer'].includes(args[0])) throw new Error('Invalid request')
  }, (_event, providerId) => streamingAuthManager.refresh(providerId))
  registerTrustedHandler(ipcMain, 'streaming:handoff', () => mainWindow, developmentOrigin, productionFileUrl, (args) => {
    if (args.length !== 1 || !args[0] || typeof args[0].sourceId !== 'string' || typeof args[0].id !== 'string') throw new Error('Invalid request')
    if (!['audius', 'deezer', 'spotify'].includes(args[0].sourceId) || !/^[a-zA-Z0-9_-]{1,128}$/.test(args[0].id)) throw new Error('Invalid request')
  }, async (_event, trackRef) => {
    const provider = streamingRuntime.registry.get(trackRef.sourceId)
    if (!provider) throw new Error('Invalid request')
    const result = await provider.createPlaybackHandoff({ trackRef, mode: 'external-app' })
    const target = result?.externalUrl
    let parsed
    try { parsed = new URL(target) } catch { throw new Error('Request failed') }
    const allowedHosts = { audius: 'audius.co', deezer: 'www.deezer.com', spotify: 'open.spotify.com' }
    if (parsed.protocol !== 'https:' || parsed.hostname !== allowedHosts[trackRef.sourceId]) throw new Error('Request failed')
    await shell.openExternal(parsed.href)
    return { accepted: Boolean(result.accepted), providerId: trackRef.sourceId }
  })
  registerTrustedHandler(ipcMain, 'streaming:audius-stream', () => mainWindow, developmentOrigin, productionFileUrl, (args) => {
    if (args.length !== 1 || !args[0] || args[0].sourceId !== 'audius' || typeof args[0].id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(args[0].id)) throw new Error('Invalid request')
  }, async (_event, trackRef) => {
    const provider = streamingRuntime.registry.get('audius')
    const handoff = await provider.createPlaybackHandoff({ trackRef, mode: 'licensed-stream' })
    if (!handoff?.accepted || handoff.providerId !== 'audius' || handoff.trackId !== trackRef.id) throw new Error('Request failed')
    let target
    try { target = new URL(handoff.endpoint) } catch { throw new Error('Request failed') }
    const expectedPath = `/v1/tracks/${encodeURIComponent(trackRef.id)}/stream`
    if (target.protocol !== 'https:' || target.hostname !== 'api.audius.co' || target.port || target.username || target.password || target.pathname !== expectedPath || target.searchParams.get('app_name') !== 'ZINX' || [...target.searchParams.keys()].some((key) => key !== 'app_name')) throw new Error('Request failed')
    return { sourceId: 'audius', trackId: trackRef.id, audioUrl: target.href }
  })
  registerTrustedHandler(ipcMain, 'library:add-folder', () => mainWindow, developmentOrigin, productionFileUrl, validateNoArguments, (event) => {
    const owner = BrowserWindow.fromWebContents(event.sender)
    if (!owner || owner.isDestroyed()) throw new Error('Request failed')
    return selectAndScan(owner)
  })
  registerTrustedHandler(ipcMain, 'library:rescan', () => mainWindow, developmentOrigin, productionFileUrl, validateNoArguments, () => scanLibrary())
  registerTrustedHandler(ipcMain, 'library:rescan-folder', () => mainWindow, developmentOrigin, productionFileUrl, validateFolderPathArgument, (_event, folderPath) => rescanSingleFolder(folderPath))
  registerTrustedHandler(ipcMain, 'library:remove-folder', () => mainWindow, developmentOrigin, productionFileUrl, validateFolderPathArgument, (_event, folderPath) => removeFolder(folderPath))
  registerTrustedHandler(ipcMain, 'collection:create-playlist', () => mainWindow, developmentOrigin, productionFileUrl, validateCreatePlaylistArgs, (_event, input) => mutateCollection((state) => {
    const result = createPlaylist(state.playlists, input)
    return { playlists: result.playlists, notice: `Created playlist “${result.playlist.name}”.` }
  }))
  registerTrustedHandler(ipcMain, 'collection:rename-playlist', () => mainWindow, developmentOrigin, productionFileUrl, validateRenamePlaylistArgs, (_event, input) => mutateCollection((state) => {
    const result = renamePlaylist(state.playlists, input)
    return { playlists: result.playlists, notice: `Renamed playlist to “${result.playlist.name}”.` }
  }))
  registerTrustedHandler(ipcMain, 'collection:delete-playlist', () => mainWindow, developmentOrigin, productionFileUrl, validatePlaylistIdArgs, (_event, input) => mutateCollection((state) => {
    const result = deletePlaylist(state.playlists, input)
    return { playlists: result.playlists, notice: 'Deleted playlist.' }
  }))
  registerTrustedHandler(ipcMain, 'collection:add-playlist-track', () => mainWindow, developmentOrigin, productionFileUrl, validatePlaylistTrackArgs, (_event, input) => mutateCollection((state) => {
    if (input.trackRef.sourceId === 'local-library' && !tracksById.has(input.trackRef.id)) throw new Error('Invalid request')
    const result = addTrackToPlaylist(state.playlists, input)
    return { playlists: result.playlists, notice: result.added ? `Added track to “${result.playlist.name}”.` : `Track is already in “${result.playlist.name}”.` }
  }))
  registerTrustedHandler(ipcMain, 'collection:remove-playlist-track', () => mainWindow, developmentOrigin, productionFileUrl, validatePlaylistTrackArgs, (_event, input) => mutateCollection((state) => {
    const result = removeTrackFromPlaylist(state.playlists, input)
    return { playlists: result.playlists, notice: result.removed ? `Removed track from “${result.playlist.name}”.` : undefined }
  }))
  registerTrustedHandler(ipcMain, 'collection:reorder-playlist-track', () => mainWindow, developmentOrigin, productionFileUrl, validateReorderPlaylistArgs, (_event, input) => mutateCollection((state) => {
    const result = reorderPlaylistTrack(state.playlists, input)
    return { playlists: result.playlists }
  }))
  registerTrustedHandler(ipcMain, 'collection:toggle-like', () => mainWindow, developmentOrigin, productionFileUrl, validateTrackRefArgs, (_event, trackRef) => mutateCollection((state) => {
    const result = toggleLikedTrack(state.likedTracks, trackRef)
    if (result.liked && trackRef.sourceId === 'local-library' && !tracksById.has(trackRef.id)) throw new Error('Invalid request')
    return { likedTracks: result.likedTracks }
  }))
  registerTrustedHandler(ipcMain, 'collection:record-play', () => mainWindow, developmentOrigin, productionFileUrl, validateTrackRefArgs, (_event, trackRef) => mutateCollection((state) => {
    if (trackRef.sourceId === 'local-library' && !tracksById.has(trackRef.id)) throw new Error('Invalid request')
    const result = recordPlayedTrack(state.recentHistory, trackRef)
    return { recentHistory: result.recentHistory }
  }))
  registerTrustedHandler(ipcMain, 'preferences:save', () => mainWindow, developmentOrigin, productionFileUrl, (args) => {
    if (args.length !== 1) throw new Error('Invalid request')
    validatePreferences(args[0])
  }, async (_event, value) => enqueueMutation(async () => {
    const next = value
    const numericVolume = typeof next.volume === 'number' ? next.volume : Number.NaN
    const numericPosition = typeof next.position === 'number' ? next.position : Number.NaN
    currentPreferences = {
      ...currentPreferences,
      volume: Number.isFinite(numericVolume) ? Math.max(0, Math.min(100, numericVolume)) : currentPreferences.volume,
      muted: typeof next.muted === 'boolean' ? next.muted : currentPreferences.muted,
      shuffle: typeof next.shuffle === 'boolean' ? next.shuffle : currentPreferences.shuffle,
      repeat: [0, 1, 2].includes(next.repeat) ? next.repeat : currentPreferences.repeat,
      currentTrackId: typeof next.currentTrackId === 'string' || next.currentTrackId === null ? next.currentTrackId : currentPreferences.currentTrackId,
      position: Number.isFinite(numericPosition) ? Math.max(0, numericPosition) : currentPreferences.position,
      ...('appearance' in next ? { appearance: sanitizeAppearancePreferences(next.appearance) } : {}),
      ...('userPreferences' in next ? { userPreferences: sanitizeUserPreferences(next.userPreferences) } : {}),
      ...('extensions' in next ? { extensions: migrateExtensionState(next.extensions) } : {}),
    }
    await writeStore(currentPreferences)
  }))
  createWindow()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
