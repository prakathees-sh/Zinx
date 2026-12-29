const path = require('node:path')
const { createHash } = require('node:crypto')

const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.flac', '.ogg', '.m4a'])

function createScanCoordinator() {
  let inProgress = null
  return (operation) => {
    if (inProgress) return inProgress
    inProgress = Promise.resolve().then(operation)
    return inProgress.finally(() => { inProgress = null })
  }
}

function trackId(filePath) { return createHash('sha1').update(filePath).digest('hex') }
function hash(value) { return createHash('sha1').update(value).digest('hex') }
function within(filePath, folder) {
  const relative = path.relative(folder, filePath)
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}
function fallbackTrack(filePath, old) {
  return old ?? {
    id: trackId(filePath), title: path.basename(filePath, path.extname(filePath)),
    artists: [{ id: 'unknown-artist', name: 'Unknown artist' }],
    album: { id: 'unknown-album', title: 'Unknown album', artists: [{ id: 'unknown-artist', name: 'Unknown artist' }] },
    durationMs: 0, filePath,
  }
}

async function scanLibrary({ roots, previousTracks, previousStats = new Map(), fs, parseFile, onArtwork }) {
  const counters = { unsupported: 0, inaccessible: 0, metadataErrors: 0, inaccessibleFolders: [], failedRoots: [], successfulRoots: [] }
  const previous = new Map(previousTracks.map((track) => [track.id, track]))
  const fileStats = new Map(previousStats)
  const files = new Map()
  const protectedFolders = []
  async function discover(folder, root) {
    let entries
    try { entries = await fs.readdir(folder, { withFileTypes: true }) }
    catch {
      counters.inaccessible += 1
      counters.inaccessibleFolders.push(folder)
      protectedFolders.push(folder)
      if (folder === root) counters.failedRoots.push(root)
      return folder === root ? false : true
    }
    for (const entry of entries) {
      const fullPath = path.join(folder, entry.name)
      if (entry.isDirectory()) await discover(fullPath, root)
      else if (entry.isFile()) {
        if (AUDIO_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) files.set(fullPath, root)
        else counters.unsupported += 1
      }
    }
    return true
  }

  for (const root of roots) {
    let stat
    try { stat = await fs.stat(root) } catch {
      counters.inaccessible += 1; counters.inaccessibleFolders.push(root); counters.failedRoots.push(root); protectedFolders.push(root); continue
    }
    if (!stat.isDirectory()) {
      counters.inaccessible += 1; counters.inaccessibleFolders.push(root); counters.failedRoots.push(root); protectedFolders.push(root); continue
    }
    await discover(root, root)
    if (!counters.failedRoots.includes(root)) counters.successfulRoots.push(root)
  }

  const next = new Map()
  // A path found through any saved root is processed once, including nested/overlapping roots.
  for (const filePath of files.keys()) {
    const id = trackId(filePath)
    const old = previous.get(id)
    let stat
    try { stat = await fs.stat(filePath); if (!stat.isFile()) continue }
    catch {
      counters.inaccessible += 1
      if (old) next.set(id, old)
      continue
    }
    const cached = fileStats.get(id)
    if (old && cached?.size === stat.size && cached.modifiedTime === stat.mtimeMs) { next.set(id, old); continue }
    try {
      const metadata = await parseFile(filePath, { duration: true })
      const common = metadata.common ?? {}
      const title = common.title?.trim() || path.basename(filePath, path.extname(filePath))
      const artistName = common.artist?.trim() || 'Unknown artist'
      const albumTitle = common.album?.trim() || 'Unknown album'
      const art = await onArtwork?.(id, common.picture?.[0], old)
      const artist = { id: hash(artistName), name: artistName }
      next.set(id, {
        id, title, artists: [artist], album: { id: hash(`${artistName}\0${albumTitle}`), title: albumTitle, artists: [artist] },
        durationMs: Math.round((metadata.format?.duration ?? 0) * 1000), filePath,
        ...(art?.artworkPath ? { artworkPath: art.artworkPath } : old?.artworkPath ? { artworkPath: old.artworkPath } : {}),
        ...(art?.artworkMime ? { artworkMime: art.artworkMime } : old?.artworkMime ? { artworkMime: old.artworkMime } : {}),
      })
      fileStats.set(id, { size: stat.size, modifiedTime: stat.mtimeMs })
    } catch {
      counters.metadataErrors += 1
      next.set(id, fallbackTrack(filePath, old))
    }
  }
  for (const track of previous.values()) {
    if (protectedFolders.some((folder) => within(track.filePath, folder))) next.set(track.id, track)
  }
  const retainedStats = new Map([...fileStats].filter(([id]) => next.has(id)))
  return { tracks: [...next.values()], counters, filesFound: files.size, fileStats: retainedStats }
}

module.exports = { AUDIO_EXTENSIONS, createScanCoordinator, scanLibrary, trackId }
