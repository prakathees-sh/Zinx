const fs = require('node:fs/promises')
const path = require('node:path')
const { isValidEntityId, isValidSourceId } = require('../src/library/sourceIdentity.cjs')

const STORE_VERSION = 2
const RECENT_HISTORY_LIMIT = 50
const TRACK_ID_PATTERN = /^[a-f\d]{40}$/i
const SOURCE_TRACK_REF_KEYS = new Set(['sourceId', 'id'])
const RECENT_ENTRY_KEYS = new Set(['sourceId', 'id', 'playedAt'])
const PLAYLIST_KEYS = new Set(['id', 'name', 'description', 'trackRefs', 'createdAt', 'updatedAt'])

function hasOnlyKeys(value, allowedKeys) {
  return Object.keys(value).every((key) => allowedKeys.has(key))
}

function isRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function isNonNegativeInteger(value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isNonNegativeFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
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

function isValidSourceTrackRefShape(ref) {
  return isRecord(ref) && isValidSourceId(ref.sourceId) && isValidEntityId(ref.id)
}

function validateSourceTrackRef(ref) {
  return isValidSourceTrackRefShape(ref) && hasOnlyKeys(ref, SOURCE_TRACK_REF_KEYS)
}

function trackRefKey(ref) {
  return JSON.stringify(['track', ref.sourceId, ref.id])
}

function validateTrackRecord(track) {
  if (!isRecord(track)) return false
  if (typeof track.id !== 'string' || !TRACK_ID_PATTERN.test(track.id)) return false
  if (track.sourceId !== undefined && !isValidSourceId(track.sourceId)) return false
  if (typeof track.title !== 'string' || !track.title.trim() || !Array.isArray(track.artists) || !track.artists.length || !track.artists.every(validArtist)) return false
  if (!isNonNegativeFiniteNumber(track.durationMs) || typeof track.filePath !== 'string' || !track.filePath || track.filePath.includes('\0') || !path.isAbsolute(track.filePath)) return false
  if (track.album !== undefined && !validAlbum(track.album)) return false
  if (track.artworkPath !== undefined && (typeof track.artworkPath !== 'string' || !path.isAbsolute(track.artworkPath))) return false
  if (track.artworkMime !== undefined && typeof track.artworkMime !== 'string') return false
  if (track.albumArtist !== undefined && (typeof track.albumArtist !== 'string' || !track.albumArtist.trim())) return false
  if (track.trackNumber !== undefined && !isNonNegativeInteger(track.trackNumber)) return false
  if (track.discNumber !== undefined && !isNonNegativeInteger(track.discNumber)) return false
  if (track.year !== undefined && (!isNonNegativeInteger(track.year) || track.year > 9999)) return false
  if (track.genre !== undefined && (typeof track.genre !== 'string' || !track.genre.trim())) return false
  if (track.addedAt !== undefined && !isNonNegativeFiniteNumber(track.addedAt)) return false
  if (track.fileSize !== undefined && !isNonNegativeInteger(track.fileSize)) return false
  if (track.mtimeMs !== undefined && !isNonNegativeFiniteNumber(track.mtimeMs)) return false
  return true
}

function isValidRecentEntryShape(entry) {
  return isValidSourceTrackRefShape(entry) && isNonNegativeFiniteNumber(entry.playedAt)
}

function validateRecentEntry(entry) {
  return isValidRecentEntryShape(entry) && hasOnlyKeys(entry, RECENT_ENTRY_KEYS)
}

function validatePlaylistRecord(playlist) {
  if (!isRecord(playlist) || !hasOnlyKeys(playlist, PLAYLIST_KEYS)) return false
  if (!isValidEntityId(playlist.id)) return false
  if (typeof playlist.name !== 'string' || !playlist.name.trim()) return false
  if (playlist.description !== undefined && typeof playlist.description !== 'string') return false
  if (!Array.isArray(playlist.trackRefs)) return false
  const seenTrackKeys = new Set()
  for (const ref of playlist.trackRefs) {
    if (!validateSourceTrackRef(ref)) return false
    const key = trackRefKey(ref)
    if (seenTrackKeys.has(key)) return false
    seenTrackKeys.add(key)
  }
  if (!isNonNegativeFiniteNumber(playlist.createdAt) || !isNonNegativeFiniteNumber(playlist.updatedAt)) return false
  return true
}

function sanitizeLikedTracks(rawLiked) {
  if (rawLiked === undefined) return { likedTracks: [], changed: false }
  if (!Array.isArray(rawLiked)) return { likedTracks: [], changed: true }
  const seen = new Set()
  const likedTracks = []
  let changed = false
  for (const item of rawLiked) {
    if (!isValidSourceTrackRefShape(item)) { changed = true; continue }
    const key = trackRefKey(item)
    if (seen.has(key)) { changed = true; continue }
    seen.add(key)
    likedTracks.push({ sourceId: item.sourceId, id: item.id })
    if (!hasOnlyKeys(item, SOURCE_TRACK_REF_KEYS)) changed = true
  }
  return { likedTracks, changed }
}

function sanitizeRecentHistory(rawHistory) {
  if (rawHistory === undefined) return { recentHistory: [], changed: false }
  if (!Array.isArray(rawHistory)) return { recentHistory: [], changed: true }
  const byKey = new Map()
  const validInputEntries = []
  let changed = false
  for (let index = 0; index < rawHistory.length; index += 1) {
    const item = rawHistory[index]
    if (!isValidRecentEntryShape(item)) { changed = true; continue }
    if (!hasOnlyKeys(item, RECENT_ENTRY_KEYS)) changed = true
    const normalized = { sourceId: item.sourceId, id: item.id, playedAt: item.playedAt }
    const key = trackRefKey(normalized)
    validInputEntries.push({ key, playedAt: normalized.playedAt })
    const existing = byKey.get(key)
    if (!existing) {
      byKey.set(key, { entry: normalized, index })
    } else {
      changed = true
      if (normalized.playedAt > existing.entry.playedAt) {
        byKey.set(key, { entry: normalized, index })
      }
    }
  }
  const sorted = [...byKey.values()].sort((left, right) => {
    if (right.entry.playedAt !== left.entry.playedAt) return right.entry.playedAt - left.entry.playedAt
    return left.index - right.index
  })
  const capped = sorted.slice(0, RECENT_HISTORY_LIMIT).map((item) => item.entry)
  if (sorted.length > RECENT_HISTORY_LIMIT) changed = true
  if (!changed) {
    for (let index = 1; index < validInputEntries.length; index += 1) {
      if (validInputEntries[index - 1].playedAt < validInputEntries[index].playedAt) {
        changed = true
        break
      }
    }
  }
  return { recentHistory: capped, changed }
}

function sanitizePlaylists(rawPlaylists) {
  if (rawPlaylists === undefined) return { playlists: [], changed: false }
  if (!Array.isArray(rawPlaylists)) return { playlists: [], changed: true }
  const seenIds = new Set()
  const playlists = []
  let changed = false
  for (const item of rawPlaylists) {
    if (!isRecord(item) || !isValidEntityId(item.id) || typeof item.name !== 'string' || !item.name.trim()) {
      changed = true
      continue
    }
    if (seenIds.has(item.id)) { changed = true; continue }
    if (item.description !== undefined && typeof item.description !== 'string') { changed = true; continue }
    if (!Array.isArray(item.trackRefs) || !isNonNegativeFiniteNumber(item.createdAt) || !isNonNegativeFiniteNumber(item.updatedAt)) {
      changed = true
      continue
    }
    if (!hasOnlyKeys(item, PLAYLIST_KEYS)) changed = true
    const seenTrackKeys = new Set()
    const trackRefs = []
    for (const ref of item.trackRefs) {
      if (!isValidSourceTrackRefShape(ref)) { changed = true; continue }
      const key = trackRefKey(ref)
      if (seenTrackKeys.has(key)) { changed = true; continue }
      seenTrackKeys.add(key)
      trackRefs.push({ sourceId: ref.sourceId, id: ref.id })
      if (!hasOnlyKeys(ref, SOURCE_TRACK_REF_KEYS)) changed = true
    }
    const normalizedName = item.name.trim()
    if (normalizedName !== item.name) changed = true
    seenIds.add(item.id)
    playlists.push({
      id: item.id,
      name: normalizedName,
      ...(item.description !== undefined ? { description: item.description } : {}),
      trackRefs,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    })
  }
  return { playlists, changed }
}

const { sanitizeEqualizerConfig, validateEqualizerConfig } = require('../src/player/equalizer.cjs')
const { sanitizeVisualizerConfig, validateVisualizerConfig } = require('../src/player/visualizer.cjs')
const { sanitizeAppearancePreferences, validateAppearancePreferences } = require('../src/ui/theme/themes.cjs')
const { sanitizeUserPreferences, validateUserPreferences } = require('../src/ui/preferences/userPreferences.cjs')
const { migrateExtensionState, validateExtensionState } = require('../src/extensions/stateStorage.cjs')

function sanitizePreferences(value, defaults) {
  const preferences = { ...defaults }
  if (!isRecord(value)) return preferences
  if (typeof value.volume === 'number' && Number.isFinite(value.volume) && value.volume >= 0 && value.volume <= 100) preferences.volume = value.volume
  if (typeof value.muted === 'boolean') preferences.muted = value.muted
  if (typeof value.shuffle === 'boolean') preferences.shuffle = value.shuffle
  if ([0, 1, 2].includes(value.repeat)) preferences.repeat = value.repeat
  if (value.currentTrackId === null || (typeof value.currentTrackId === 'string' && TRACK_ID_PATTERN.test(value.currentTrackId))) preferences.currentTrackId = value.currentTrackId
  if (typeof value.position === 'number' && Number.isFinite(value.position) && value.position >= 0) preferences.position = value.position
  if ('equalizer' in value) preferences.equalizer = sanitizeEqualizerConfig(value.equalizer)
  if ('visualizer' in value) preferences.visualizer = sanitizeVisualizerConfig(value.visualizer)
  if ('appearance' in value) preferences.appearance = sanitizeAppearancePreferences(value.appearance)
  if ('userPreferences' in value) preferences.userPreferences = sanitizeUserPreferences(value.userPreferences)
  if ('extensions' in value) preferences.extensions = migrateExtensionState(value.extensions)
  return preferences
}

function validPreferences(value) {
  if (!isRecord(value)) return false
  const allowed = new Set(['volume', 'muted', 'shuffle', 'repeat', 'currentTrackId', 'position', 'equalizer', 'visualizer', 'appearance', 'userPreferences', 'extensions'])
  if (Object.keys(value).some((key) => !allowed.has(key))) return false
  return (value.volume === undefined || (typeof value.volume === 'number' && Number.isFinite(value.volume) && value.volume >= 0 && value.volume <= 100)) &&
    (value.muted === undefined || typeof value.muted === 'boolean') &&
    (value.shuffle === undefined || typeof value.shuffle === 'boolean') &&
    (value.repeat === undefined || [0, 1, 2].includes(value.repeat)) &&
    (value.currentTrackId === undefined || value.currentTrackId === null || (typeof value.currentTrackId === 'string' && TRACK_ID_PATTERN.test(value.currentTrackId))) &&
    (value.position === undefined || (typeof value.position === 'number' && Number.isFinite(value.position) && value.position >= 0)) &&
    (value.equalizer === undefined || validateEqualizerConfig(value.equalizer)) &&
    (value.visualizer === undefined || validateVisualizerConfig(value.visualizer)) &&
    (value.appearance === undefined || validateAppearancePreferences(value.appearance)) &&
    (value.userPreferences === undefined || validateUserPreferences(value.userPreferences)) &&
    (value.extensions === undefined || validateExtensionState(value.extensions))
}

function recoverBaseRecords(raw, defaults, artworkDirectory) {
  const folders = normalizeFolderPaths(raw.folders)
  const tracksById = new Map()
  if (Array.isArray(raw.tracks)) {
    for (const track of raw.tracks) {
      if (
        validateTrackRecord(track) &&
        folders.some((folder) => isWithinDirectory(track.filePath, folder)) &&
        (!track.artworkPath || (artworkDirectory && isWithinDirectory(track.artworkPath, artworkDirectory))) &&
        !tracksById.has(track.id)
      ) {
        tracksById.set(track.id, track)
      }
    }
  }
  const tracks = [...tracksById.values()]
  const preferences = sanitizePreferences(raw.preferences, defaults)
  const foldersChanged = !Array.isArray(raw.folders) || folders.length !== raw.folders.length || raw.folders.some((folder, index) => folder !== folders[index])
  const baseRecovered = foldersChanged || !Array.isArray(raw.tracks) || !validPreferences(raw.preferences) || tracks.length !== (Array.isArray(raw.tracks) ? raw.tracks.length : 0)
  return { folders, tracks, preferences, baseRecovered }
}

function migrateStore(raw, defaults, artworkDirectory = null) {
  if (!isRecord(raw)) {
    return {
      version: STORE_VERSION,
      folders: [],
      tracks: [],
      playlists: [],
      likedTracks: [],
      recentHistory: [],
      preferences: { ...defaults },
      readOnly: false,
      recovered: true,
      migrated: false,
    }
  }

  if (raw.version !== undefined && raw.version !== 1 && raw.version !== STORE_VERSION) {
    return {
      folders: [],
      tracks: [],
      playlists: [],
      likedTracks: [],
      recentHistory: [],
      preferences: { ...defaults },
      readOnly: true,
      recovered: false,
      migrated: false,
      unsupportedVersion: raw.version,
    }
  }

  const { folders, tracks, preferences, baseRecovered } = recoverBaseRecords(raw, defaults, artworkDirectory)

  if (raw.version === undefined || raw.version === 1) {
    const migrated = raw.version === 1
    return {
      version: STORE_VERSION,
      folders,
      tracks,
      playlists: [],
      likedTracks: [],
      recentHistory: [],
      preferences,
      readOnly: false,
      recovered: raw.version === undefined || baseRecovered,
      migrated,
    }
  }

  const { playlists, changed: playlistsChanged } = sanitizePlaylists(raw.playlists)
  const { likedTracks, changed: likedChanged } = sanitizeLikedTracks(raw.likedTracks)
  const { recentHistory, changed: historyChanged } = sanitizeRecentHistory(raw.recentHistory)
  const recovered = baseRecovered || playlistsChanged || likedChanged || historyChanged

  return {
    version: STORE_VERSION,
    folders,
    tracks,
    playlists,
    likedTracks,
    recentHistory,
    preferences,
    readOnly: false,
    recovered,
    migrated: false,
  }
}

function recoverStore(raw, defaults, artworkDirectory = null) {
  return migrateStore(raw, defaults, artworkDirectory)
}

function validateStore(store, artworkDirectory = null) {
  if (!isRecord(store)) throw new Error('Invalid store payload')
  if (store.version !== undefined && store.version !== STORE_VERSION) throw new Error('Unsupported store version')
  if (!Array.isArray(store.folders) || !store.folders.every((folder) => typeof folder === 'string' && folder.trim() && !folder.includes('\0') && path.isAbsolute(folder))) {
    throw new Error('Invalid store folders')
  }
  const normalizedFolders = normalizeFolderPaths(store.folders)
  if (normalizedFolders.length !== store.folders.length) throw new Error('Store folders must be normalized and unique')

  if (!Array.isArray(store.tracks)) throw new Error('Invalid store tracks')
  const trackIds = new Set()
  for (const track of store.tracks) {
    if (!validateTrackRecord(track)) throw new Error('Invalid track record in store')
    if (trackIds.has(track.id)) throw new Error('Duplicate track id in store')
    if (!normalizedFolders.some((folder) => isWithinDirectory(track.filePath, folder))) throw new Error('Track path outside saved folders')
    if (track.artworkPath && artworkDirectory && !isWithinDirectory(track.artworkPath, artworkDirectory)) throw new Error('Track artwork path outside artwork directory')
    trackIds.add(track.id)
  }

  const playlists = store.playlists ?? []
  if (!Array.isArray(playlists)) throw new Error('Invalid store playlists')
  const playlistIds = new Set()
  for (const playlist of playlists) {
    if (!validatePlaylistRecord(playlist)) throw new Error('Invalid playlist record in store')
    if (playlistIds.has(playlist.id)) throw new Error('Duplicate playlist id in store')
    playlistIds.add(playlist.id)
  }

  const likedTracks = store.likedTracks ?? []
  if (!Array.isArray(likedTracks) || !likedTracks.every(validateSourceTrackRef)) throw new Error('Invalid liked tracks in store')
  const likedKeys = new Set()
  for (const ref of likedTracks) {
    const key = trackRefKey(ref)
    if (likedKeys.has(key)) throw new Error('Duplicate liked track reference in store')
    likedKeys.add(key)
  }

  const recentHistory = store.recentHistory ?? []
  if (!Array.isArray(recentHistory) || recentHistory.length > RECENT_HISTORY_LIMIT || !recentHistory.every(validateRecentEntry)) {
    throw new Error('Invalid recent history in store')
  }
  const recentKeys = new Set()
  let previousPlayedAt = Number.POSITIVE_INFINITY
  for (const entry of recentHistory) {
    const key = trackRefKey(entry)
    if (recentKeys.has(key)) throw new Error('Duplicate recent history entry in store')
    if (entry.playedAt > previousPlayedAt) throw new Error('Recent history must be ordered newest-first')
    previousPlayedAt = entry.playedAt
    recentKeys.add(key)
  }

  if (!validPreferences(store.preferences)) throw new Error('Invalid store preferences')

  return {
    version: STORE_VERSION,
    folders: normalizedFolders,
    tracks: store.tracks,
    playlists,
    likedTracks,
    recentHistory,
    preferences: store.preferences,
  }
}

async function createVersionBackup(file, fromVersion) {
  const backupFile = `${file}.v${fromVersion}.bak`
  const temporaryBackup = `${backupFile}.${process.pid}.tmp`
  try {
    await fs.copyFile(file, temporaryBackup)
    try {
      await fs.link(temporaryBackup, backupFile)
      return backupFile
    } catch (error) {
      if (error.code === 'EEXIST') return null
      throw error
    }
  } finally {
    await fs.unlink(temporaryBackup).catch(() => {})
  }
}

async function loadStoreFile(file, defaults) {
  let serialized
  try {
    serialized = await fs.readFile(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') {
      return {
        version: STORE_VERSION,
        folders: [],
        tracks: [],
        playlists: [],
        likedTracks: [],
        recentHistory: [],
        preferences: { ...defaults },
        readOnly: false,
        recovered: false,
        migrated: false,
      }
    }
    throw error
  }
  try {
    return migrateStore(JSON.parse(serialized), defaults, path.join(path.dirname(file), 'artwork'))
  } catch {
    return {
      version: STORE_VERSION,
      folders: [],
      tracks: [],
      playlists: [],
      likedTracks: [],
      recentHistory: [],
      preferences: { ...defaults },
      readOnly: false,
      recovered: true,
      migrated: false,
    }
  }
}

async function writeStoreAtomic(file, store, options = {}) {
  const artworkDirectory = path.join(path.dirname(file), 'artwork')
  const validated = validateStore(store, artworkDirectory)
  if (options.backupFromVersion !== undefined) {
    await createVersionBackup(file, options.backupFromVersion)
  }
  const temporaryFile = `${file}.tmp`
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(temporaryFile, JSON.stringify(validated, null, 2), 'utf8')
  await fs.rename(temporaryFile, file)
}

function createMutationQueue() {
  let chain = Promise.resolve()
  return (operation) => {
    const next = chain.catch(() => {}).then(operation)
    chain = next
    return next
  }
}

module.exports = {
  RECENT_HISTORY_LIMIT,
  STORE_VERSION,
  createMutationQueue,
  loadStoreFile,
  migrateStore,
  normalizeFolderPaths,
  recoverStore,
  validatePlaylistRecord,
  validateRecentEntry,
  validateSourceTrackRef,
  validateStore,
  validateTrackRecord,
  writeStoreAtomic,
}
