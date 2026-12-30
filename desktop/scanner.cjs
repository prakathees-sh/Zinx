const path = require('node:path')
const { createHash } = require('node:crypto')
const { getAlbumGroupKey, getArtistGroupKey } = require('../src/library/grouping.cjs')

const AUDIO_EXTENSIONS = new Set(['.mp3', '.wav', '.flac', '.ogg', '.m4a'])

function createScanCoordinator() {
  let activeKey = null
  let activePromise = null
  const pending = []

  function startNext() {
    if (activePromise || !pending.length) return
    const next = pending.shift()
    activeKey = next.key
    const promise = Promise.resolve().then(next.operation)
    activePromise = promise
    promise.then(
      (value) => next.resolve(value),
      (error) => next.reject(error),
    ).finally(() => {
      activePromise = null
      activeKey = null
      startNext()
    })
  }

  return (operation, key = 'full') => {
    if (key !== null && activePromise && activeKey === key && pending.length === 0) {
      return activePromise
    }
    return new Promise((resolve, reject) => {
      pending.push({ key, operation, resolve, reject })
      startNext()
    })
  }
}

function trackId(filePath) { return createHash('sha1').update(filePath).digest('hex') }
function hash(value) { return createHash('sha1').update(value).digest('hex') }
function artistId(name) { return hash(getArtistGroupKey(name)) }
function albumId(albumArtistName, albumTitle) { return hash(getAlbumGroupKey(albumArtistName, albumTitle)) }
function within(filePath, folder) {
  const relative = path.relative(folder, filePath)
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}

function parseNonNegativeInteger(value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined
}

function parseYear(common) {
  if (typeof common.year === 'number' && Number.isInteger(common.year) && common.year >= 0 && common.year <= 9999) {
    return common.year
  }
  if (typeof common.date === 'string') {
    const match = common.date.trim().match(/^(\d{4})\b/)
    if (match) {
      const year = Number(match[1])
      if (Number.isInteger(year) && year >= 0 && year <= 9999) return year
    }
  }
  return undefined
}

function parseArtists(common) {
  const rawNames = []
  if (Array.isArray(common.artists) && common.artists.length) {
    for (const candidate of common.artists) {
      if (typeof candidate === 'string' && candidate.trim()) rawNames.push(candidate.trim())
    }
  }
  if (!rawNames.length && typeof common.artist === 'string' && common.artist.trim()) {
    rawNames.push(common.artist.trim())
  }
  if (!rawNames.length) rawNames.push('Unknown artist')

  const seen = new Set()
  const artists = []
  for (const name of rawNames) {
    const groupKey = getArtistGroupKey(name)
    if (seen.has(groupKey)) continue
    seen.add(groupKey)
    artists.push({ id: artistId(name), name })
  }
  return artists
}

function extractTrackMetadata(filePath, metadata) {
  const common = metadata?.common ?? {}
  const title = (typeof common.title === 'string' && common.title.trim()) || path.basename(filePath, path.extname(filePath))
  const artists = parseArtists(common)
  const albumArtist = typeof common.albumartist === 'string' && common.albumartist.trim() ? common.albumartist.trim() : undefined
  const albumTitle = (typeof common.album === 'string' && common.album.trim()) || 'Unknown album'
  const primaryAlbumArtist = albumArtist ?? artists[0].name
  const albumArtistEntry = { id: artistId(primaryAlbumArtist), name: primaryAlbumArtist }
  const trackNumber = parseNonNegativeInteger(common.track?.no)
  const discNumber = parseNonNegativeInteger(common.disk?.no)
  const year = parseYear(common)
  const genre = Array.isArray(common.genre)
    ? common.genre.find((item) => typeof item === 'string' && item.trim())?.trim()
    : undefined

  return {
    title,
    artists,
    album: { id: albumId(primaryAlbumArtist, albumTitle), title: albumTitle, artists: [albumArtistEntry] },
    durationMs: Math.round((metadata?.format?.duration ?? 0) * 1000),
    ...(albumArtist !== undefined ? { albumArtist } : {}),
    ...(trackNumber !== undefined ? { trackNumber } : {}),
    ...(discNumber !== undefined ? { discNumber } : {}),
    ...(year !== undefined ? { year } : {}),
    ...(genre !== undefined ? { genre } : {}),
    picture: common.picture?.[0],
  }
}

function resolveAddedAt(old, now) {
  if (typeof old?.addedAt === 'number' && Number.isFinite(old.addedAt) && old.addedAt >= 0) return old.addedAt
  const timestamp = now()
  return Number.isFinite(timestamp) && timestamp >= 0 ? timestamp : 0
}

function getCachedStats(id, old, previousStats) {
  const inMemory = previousStats.get(id)
  if (inMemory) return inMemory
  if (typeof old?.fileSize === 'number' && Number.isInteger(old.fileSize) && old.fileSize >= 0 && typeof old?.mtimeMs === 'number' && Number.isFinite(old.mtimeMs) && old.mtimeMs >= 0) {
    return { size: old.fileSize, modifiedTime: old.mtimeMs }
  }
  return undefined
}

function fallbackTrack(filePath, old, now) {
  return old ?? {
    id: trackId(filePath), title: path.basename(filePath, path.extname(filePath)),
    artists: [{ id: 'unknown-artist', name: 'Unknown artist' }],
    album: { id: 'unknown-album', title: 'Unknown album', artists: [{ id: 'unknown-artist', name: 'Unknown artist' }] },
    durationMs: 0, filePath,
    addedAt: resolveAddedAt(undefined, now),
  }
}

async function scanLibrary({ roots, previousTracks, previousStats = new Map(), fs, parseFile, onArtwork, now = Date.now }) {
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
    const cached = getCachedStats(id, old, previousStats)
    if (old && cached?.size === stat.size && cached.modifiedTime === stat.mtimeMs) {
      next.set(id, old)
      fileStats.set(id, { size: stat.size, modifiedTime: stat.mtimeMs })
      continue
    }
    try {
      const metadata = await parseFile(filePath, { duration: true })
      const extracted = extractTrackMetadata(filePath, metadata)
      const { picture, ...fields } = extracted
      const art = await onArtwork?.(id, picture, old)
      next.set(id, {
        id,
        ...fields,
        filePath,
        addedAt: resolveAddedAt(old, now),
        fileSize: stat.size,
        mtimeMs: stat.mtimeMs,
        ...(art?.artworkPath ? { artworkPath: art.artworkPath } : old?.artworkPath ? { artworkPath: old.artworkPath } : {}),
        ...(art?.artworkMime ? { artworkMime: art.artworkMime } : old?.artworkMime ? { artworkMime: old.artworkMime } : {}),
      })
      fileStats.set(id, { size: stat.size, modifiedTime: stat.mtimeMs })
    } catch {
      counters.metadataErrors += 1
      next.set(id, fallbackTrack(filePath, old, now))
    }
  }
  for (const track of previous.values()) {
    if (protectedFolders.some((folder) => within(track.filePath, folder))) next.set(track.id, track)
  }
  const retainedStats = new Map([...fileStats].filter(([id]) => next.has(id)))
  return { tracks: [...next.values()], counters, filesFound: files.size, fileStats: retainedStats }
}

module.exports = { AUDIO_EXTENSIONS, createScanCoordinator, extractTrackMetadata, scanLibrary, trackId }
