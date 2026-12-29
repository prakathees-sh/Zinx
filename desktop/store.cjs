const fs = require('node:fs/promises')
const path = require('node:path')

const STORE_VERSION = 1

function isRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function normalizeFolderPaths(folders) {
  if (!Array.isArray(folders)) return []
  const normalized = new Map()
  for (const folder of folders) {
    if (typeof folder !== 'string' || !folder.trim() || folder.includes('\0') || !path.isAbsolute(folder)) continue
    const fullPath = path.normalize(path.resolve(folder))
    const key = process.platform === 'win32' ? fullPath.toLowerCase() : fullPath
    if (!normalized.has(key)) normalized.set(key, fullPath)
  }
  return [...normalized.values()]
}

function isWithinDirectory(file, directory) {
  const relative = path.relative(directory, file)
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))
}

function validArtist(artist) {
  return isRecord(artist) && typeof artist.id === 'string' && artist.id.length > 0 && typeof artist.name === 'string' && artist.name.trim().length > 0
}

function validAlbum(album) {
  return isRecord(album) && typeof album.id === 'string' && album.id.length > 0 && typeof album.title === 'string' && album.title.trim().length > 0 && Array.isArray(album.artists) && album.artists.every(validArtist) && (album.artworkUrl === undefined || typeof album.artworkUrl === 'string') && (album.releaseDate === undefined || typeof album.releaseDate === 'string')
}

function validateTrackRecord(track) {
  if (!isRecord(track)) return false
  if (typeof track.id !== 'string' || !/^[a-f\d]{40}$/i.test(track.id)) return false
  if (typeof track.title !== 'string' || !track.title.trim() || !Array.isArray(track.artists) || !track.artists.length || !track.artists.every(validArtist)) return false
  if (!Number.isFinite(track.durationMs) || track.durationMs < 0 || typeof track.filePath !== 'string' || !track.filePath || track.filePath.includes('\0') || !path.isAbsolute(track.filePath)) return false
  if (track.album !== undefined && !validAlbum(track.album)) return false
  if (track.artworkPath !== undefined && (typeof track.artworkPath !== 'string' || !path.isAbsolute(track.artworkPath))) return false
  if (track.artworkMime !== undefined && typeof track.artworkMime !== 'string') return false
  return true
}

function sanitizePreferences(value, defaults) {
  const preferences = { ...defaults }
  if (!isRecord(value)) return preferences
  if (typeof value.volume === 'number' && Number.isFinite(value.volume) && value.volume >= 0 && value.volume <= 100) preferences.volume = value.volume
  if (typeof value.muted === 'boolean') preferences.muted = value.muted
  if (typeof value.shuffle === 'boolean') preferences.shuffle = value.shuffle
  if ([0, 1, 2].includes(value.repeat)) preferences.repeat = value.repeat
  if (value.currentTrackId === null || (typeof value.currentTrackId === 'string' && /^[a-f\d]{40}$/i.test(value.currentTrackId))) preferences.currentTrackId = value.currentTrackId
  if (typeof value.position === 'number' && Number.isFinite(value.position) && value.position >= 0) preferences.position = value.position
  return preferences
}

function validPreferences(value) {
  if (!isRecord(value)) return false
  const allowed = new Set(['volume', 'muted', 'shuffle', 'repeat', 'currentTrackId', 'position'])
  if (Object.keys(value).some((key) => !allowed.has(key))) return false
  return (value.volume === undefined || (typeof value.volume === 'number' && Number.isFinite(value.volume) && value.volume >= 0 && value.volume <= 100)) &&
    (value.muted === undefined || typeof value.muted === 'boolean') &&
    (value.shuffle === undefined || typeof value.shuffle === 'boolean') &&
    (value.repeat === undefined || [0, 1, 2].includes(value.repeat)) &&
    (value.currentTrackId === undefined || value.currentTrackId === null || (typeof value.currentTrackId === 'string' && /^[a-f\d]{40}$/i.test(value.currentTrackId))) &&
    (value.position === undefined || (typeof value.position === 'number' && Number.isFinite(value.position) && value.position >= 0))
}

function recoverStore(raw, defaults, artworkDirectory = null) {
  if (!isRecord(raw)) return { folders: [], tracks: [], preferences: { ...defaults }, readOnly: false, recovered: true }
  if (raw.version !== undefined && raw.version !== STORE_VERSION) {
    return { folders: [], tracks: [], preferences: { ...defaults }, readOnly: true, recovered: false, unsupportedVersion: raw.version }
  }

  const folders = normalizeFolderPaths(raw.folders)
  const tracksById = new Map()
  if (Array.isArray(raw.tracks)) {
    for (const track of raw.tracks) {
      if (validateTrackRecord(track) && folders.some((folder) => isWithinDirectory(track.filePath, folder)) && (!track.artworkPath || (artworkDirectory && isWithinDirectory(track.artworkPath, artworkDirectory))) && !tracksById.has(track.id)) tracksById.set(track.id, track)
    }
  }
  const tracks = [...tracksById.values()]
  const preferences = sanitizePreferences(raw.preferences, defaults)
  const foldersChanged = !Array.isArray(raw.folders) || folders.length !== raw.folders.length || raw.folders.some((folder, index) => folder !== folders[index])
  const recovered = raw.version !== STORE_VERSION || foldersChanged || !Array.isArray(raw.tracks) || !validPreferences(raw.preferences) || tracks.length !== (Array.isArray(raw.tracks) ? raw.tracks.length : 0)
  return { folders, tracks, preferences, readOnly: false, recovered }
}

async function loadStoreFile(file, defaults) {
  let serialized
  try {
    serialized = await fs.readFile(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return { folders: [], tracks: [], preferences: { ...defaults }, readOnly: false, recovered: false }
    throw error
  }
  try {
    return recoverStore(JSON.parse(serialized), defaults, path.join(path.dirname(file), 'artwork'))
  } catch {
    return { folders: [], tracks: [], preferences: { ...defaults }, readOnly: false, recovered: true }
  }
}

async function writeStoreAtomic(file, store) {
  const temporaryFile = `${file}.tmp`
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(temporaryFile, JSON.stringify({ ...store, version: STORE_VERSION }, null, 2), 'utf8')
  await fs.rename(temporaryFile, file)
}

module.exports = { STORE_VERSION, loadStoreFile, normalizeFolderPaths, recoverStore, validateTrackRecord, writeStoreAtomic }
