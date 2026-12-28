const { app, BrowserWindow, dialog, ipcMain, net, protocol, session } = require('electron')
const fs = require('node:fs/promises')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { pathToFileURL, URL } = require('node:url')
const { createReadStream } = require('node:fs')
const { Readable } = require('node:stream')
const { contentSecurityPolicy, protectWebContents, registerTrustedHandler, validateNoArguments, validatePreferences } = require('./security.cjs')
const { STORE_VERSION, loadStoreFile, normalizeFolderPaths, writeStoreAtomic } = require('./store.cjs')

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
const audioExtensions = new Set(['.mp3', '.wav', '.flac', '.ogg', '.m4a'])
const parseMusic = import('music-metadata')
const preferencesDefault = { volume: 68, muted: false, shuffle: false, repeat: 0, currentTrackId: null, position: 0 }
let tracksById = new Map()
let savedFolders = []
let persistenceQueue = Promise.resolve()
let storePersistenceAllowed = true
let mainWindow = null

function getStorePath() { return path.join(app.getPath('userData'), 'zinx-library.json') }
function getArtworkDirectory() { return path.join(app.getPath('userData'), 'artwork') }
async function readStore() {
  try {
    const stored = await loadStoreFile(getStorePath(), preferencesDefault)
    savedFolders = stored.folders
    tracksById = new Map(stored.tracks.map((track) => [track.id, track]))
    storePersistenceAllowed = !stored.readOnly
    if (stored.recovered) console.warn('ZINX library store contained invalid data; valid records were recovered.')
    if (stored.readOnly) console.warn(`ZINX library store version ${stored.unsupportedVersion} is unsupported; persistence is disabled to protect the existing store.`)
    return { preferences: stored.preferences }
  } catch (error) {
    storePersistenceAllowed = false
    console.warn('ZINX library store could not be read; persistence is disabled to protect the existing store:', error.message)
    return { preferences: { ...preferencesDefault } }
  }
}
function writeStore(preferences) {
  if (!storePersistenceAllowed) return Promise.resolve()
  persistenceQueue = persistenceQueue.catch(() => {}).then(async () => {
    await writeStoreAtomic(getStorePath(), { version: STORE_VERSION, folders: savedFolders, tracks: [...tracksById.values()], preferences })
  })
  return persistenceQueue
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
  }
}
function snapshot(preferences, notice) {
  return { folders: [...savedFolders], tracks: [...tracksById.values()].map(publicTrack), preferences, notice }
}
function trackId(filePath) { return createHash('sha1').update(filePath).digest('hex') }
async function discoverFiles(folder, output, counters) {
  let entries
  try { entries = await fs.readdir(folder, { withFileTypes: true }) } catch { counters.inaccessible += 1; counters.inaccessibleFolders.push(folder); return }
  for (const entry of entries) {
    const fullPath = path.join(folder, entry.name)
    if (entry.isDirectory()) await discoverFiles(fullPath, output, counters)
    else if (entry.isFile()) {
      if (audioExtensions.has(path.extname(entry.name).toLowerCase())) output.push(fullPath)
      else counters.unsupported += 1
    }
  }
}
async function scanLibrary(preferences) {
  const counters = { unsupported: 0, inaccessible: 0, metadataErrors: 0, inaccessibleFolders: [] }
  const files = []
  for (const folder of savedFolders) await discoverFiles(folder, files, counters)
  const next = new Map()
  const { parseFile } = await parseMusic
  await fs.mkdir(getArtworkDirectory(), { recursive: true })
  for (const filePath of files) {
    const id = trackId(filePath)
    let old = tracksById.get(id)
    try {
      const metadata = await parseFile(filePath, { duration: true })
      const common = metadata.common
      const title = common.title?.trim() || path.basename(filePath, path.extname(filePath))
      const artistName = common.artist?.trim() || 'Unknown artist'
      const albumTitle = common.album?.trim() || 'Unknown album'
      let artworkPath = old?.artworkPath
      const picture = common.picture?.[0]
      let artworkMime = old?.artworkMime
      if (picture?.data?.length) {
        const extension = picture.format?.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'img'
        artworkPath = path.join(getArtworkDirectory(), `${id}.${extension}`)
        await fs.writeFile(artworkPath, picture.data)
        artworkMime = picture.format
      }
      const albumId = createHash('sha1').update(`${artistName}\0${albumTitle}`).digest('hex')
      next.set(id, {
        id,
        title,
        artists: [{ id: createHash('sha1').update(artistName).digest('hex'), name: artistName }],
        album: { id: albumId, title: albumTitle, artists: [{ id: createHash('sha1').update(artistName).digest('hex'), name: artistName }] },
        durationMs: Math.round((metadata.format.duration ?? 0) * 1000),
        filePath,
        artworkPath, artworkMime,
      })
    } catch (error) {
      counters.metadataErrors += 1
      // Keep readable files in the library even when their tags cannot be parsed.
      try {
        const stat = await fs.stat(filePath)
        if (!stat.isFile()) continue
        next.set(id, old ?? {
          id, title: path.basename(filePath, path.extname(filePath)), artists: [{ id: 'unknown-artist', name: 'Unknown artist' }],
          album: { id: 'unknown-album', title: 'Unknown album', artists: [{ id: 'unknown-artist', name: 'Unknown artist' }] }, durationMs: 0, filePath,
        })
      } catch { counters.inaccessible += 1 }
      console.warn(`ZINX could not read metadata for ${path.basename(filePath)}:`, error.message)
    }
  }
  for (const previous of tracksById.values()) {
    if (counters.inaccessibleFolders.some((folder) => previous.filePath === folder || previous.filePath.startsWith(`${folder}${path.sep}`))) next.set(previous.id, previous)
  }
  tracksById = next
  const details = []
  if (!files.length) details.push('No supported audio files found in selected folders.')
  if (counters.unsupported) details.push(`${counters.unsupported} unsupported file${counters.unsupported === 1 ? '' : 's'} skipped.`)
  if (counters.inaccessible) details.push(`${counters.inaccessible} folder or file${counters.inaccessible === 1 ? '' : 's'} could not be accessed.`)
  if (counters.metadataErrors) details.push(`${counters.metadataErrors} file${counters.metadataErrors === 1 ? '' : 's'} had limited metadata.`)
  await writeStore(preferences)
  return snapshot(preferences, details.join(' ') || undefined)
}
async function selectAndScan(owner, preferences) {
  const result = await dialog.showOpenDialog(owner, { title: 'Add a music folder', properties: ['openDirectory', 'multiSelections'] })
  if (result.canceled || !result.filePaths.length) return null
  savedFolders = normalizeFolderPaths([...savedFolders, ...result.filePaths])
  return scanLibrary(preferences)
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
  const stored = await readStore()
  const policy = contentSecurityPolicy(developmentOrigin)
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    if (details.resourceType !== 'mainFrame') return callback({})
    const responseHeaders = Object.fromEntries(Object.entries(details.responseHeaders ?? {}).filter(([name]) => name.toLowerCase() !== 'content-security-policy'))
    responseHeaders['Content-Security-Policy'] = [policy]
    callback({ responseHeaders })
  })
  protocol.handle('zinx-audio', async (request) => {
    const id = new URL(request.url).pathname.slice(1)
    const track = tracksById.get(id)
    if (!track?.filePath) return new globalThis.Response('Track not found', { status: 404 })
    try { return await net.fetch(pathToFileURL(track.filePath).toString(), { headers: request.headers }) }
    catch { return new globalThis.Response('Track is not available', { status: 404 }) }
  })
  protocol.handle('zinx-art', async (request) => {
    const id = new URL(request.url).pathname.slice(1)
    const track = tracksById.get(id)
    if (!track?.artworkPath) return new globalThis.Response(null, { status: 404 })
    try {
      const stream = createReadStream(track.artworkPath)
      const body = Readable.toWeb(stream)
      return new globalThis.Response(body, { headers: { 'Content-Type': track.artworkMime || 'application/octet-stream', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' } })
    }
    catch { return new globalThis.Response(null, { status: 404 }) }
  })
  registerTrustedHandler(ipcMain, 'library:get', () => mainWindow, developmentOrigin, productionFileUrl, validateNoArguments, () => snapshot(stored.preferences))
  registerTrustedHandler(ipcMain, 'library:add-folder', () => mainWindow, developmentOrigin, productionFileUrl, validateNoArguments, (event) => {
    const owner = BrowserWindow.fromWebContents(event.sender)
    if (!owner || owner.isDestroyed()) throw new Error('Request failed')
    return selectAndScan(owner, stored.preferences)
  })
  registerTrustedHandler(ipcMain, 'library:rescan', () => mainWindow, developmentOrigin, productionFileUrl, validateNoArguments, () => scanLibrary(stored.preferences))
  registerTrustedHandler(ipcMain, 'preferences:save', () => mainWindow, developmentOrigin, productionFileUrl, (args) => {
    if (args.length !== 1) throw new Error('Invalid request')
    validatePreferences(args[0])
  }, async (_event, value) => {
    const next = value
    const numericVolume = typeof next.volume === 'number' ? next.volume : Number.NaN
    const numericPosition = typeof next.position === 'number' ? next.position : Number.NaN
    stored.preferences = {
      volume: Number.isFinite(numericVolume) ? Math.max(0, Math.min(100, numericVolume)) : stored.preferences.volume,
      muted: typeof next.muted === 'boolean' ? next.muted : stored.preferences.muted,
      shuffle: typeof next.shuffle === 'boolean' ? next.shuffle : stored.preferences.shuffle,
      repeat: [0, 1, 2].includes(next.repeat) ? next.repeat : stored.preferences.repeat,
      currentTrackId: typeof next.currentTrackId === 'string' || next.currentTrackId === null ? next.currentTrackId : stored.preferences.currentTrackId,
      position: Number.isFinite(numericPosition) ? Math.max(0, numericPosition) : stored.preferences.position,
    }
    await writeStore(stored.preferences)
  })
  createWindow()
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
})

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
