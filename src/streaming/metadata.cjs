/* global module, URL */
const {
  createSourceEntityReference,
  isValidEntityId,
  isValidSourceId,
  serializeSourceEntityReference,
} = module.require('../library/sourceIdentity.cjs')
const {
  DEFAULT_BRAND_ACCENT,
  createArtworkAccentCache,
  resolveArtworkAccent,
} = module.require('../ui/utils/artworkAccent.cjs')
const {
  STREAMING_TRACK_UNAVAILABLE_REASONS,
  assertNoSecrets,
} = module.require('./contract.cjs')

const DEFAULT_UNKNOWN_ARTIST = 'Unknown Artist'
const DEFAULT_UNTITLED_TRACK = 'Untitled Track'
const DEFAULT_UNTITLED_ALBUM = 'Untitled Album'

function isPlainRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function hasControlChars(value) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

function validateArtworkUrl(value) {
  if (value === undefined || value === null) {
    return Object.freeze({ valid: true, url: null, reason: null })
  }
  if (typeof value !== 'string') {
    return Object.freeze({ valid: false, url: null, reason: 'invalid-type' })
  }
  const trimmed = value.trim()
  if (!trimmed) {
    return Object.freeze({ valid: true, url: null, reason: null })
  }
  if (hasControlChars(trimmed)) {
    return Object.freeze({ valid: false, url: null, reason: 'control-characters' })
  }
  let parsed
  try {
    parsed = new URL(trimmed)
  } catch {
    return Object.freeze({ valid: false, url: null, reason: 'malformed-url' })
  }
  if (parsed.protocol !== 'https:') {
    return Object.freeze({ valid: false, url: null, reason: 'unsafe-protocol' })
  }
  if (parsed.username || parsed.password) {
    return Object.freeze({ valid: false, url: null, reason: 'embedded-credentials' })
  }
  if (!parsed.hostname) {
    return Object.freeze({ valid: false, url: null, reason: 'missing-host' })
  }
  return Object.freeze({ valid: true, url: trimmed, reason: null })
}

function normalizeArtworkUrl(value, options = {}) {
  const result = validateArtworkUrl(value)
  if (!result.valid && options.strict) {
    throw new TypeError(`Invalid artwork URL: ${result.reason}`)
  }
  return result.url
}

function normalizeOptionalString(value, maxLength = 256) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed) return null
  return trimmed.slice(0, maxLength)
}

function normalizePositiveInt(value) {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null
}

function normalizeNonNegativeInt(value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null
}

function normalizeYear(value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1000 && value <= 9999
    ? value
    : null
}

function normalizeTimestamp(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

function normalizeArtistNames(rawArtists) {
  if (!Array.isArray(rawArtists)) return []
  const names = []
  for (const item of rawArtists) {
    if (typeof item === 'string') {
      const clean = normalizeOptionalString(item)
      if (clean) names.push(clean)
    } else if (isPlainRecord(item)) {
      const clean = normalizeOptionalString(item.name)
      if (clean) names.push(clean)
    }
  }
  return names
}

function normalizeProviderArtist(providerId, raw) {
  if (!isValidSourceId(providerId)) {
    throw new TypeError('Invalid streaming providerId')
  }
  if (!isPlainRecord(raw)) {
    throw new TypeError('Provider artist must be a plain object')
  }
  assertNoSecrets(raw)

  if (!isValidEntityId(raw.id)) {
    throw new TypeError('Provider artist id must be a valid entity identifier')
  }

  const rawName = normalizeOptionalString(raw.name)
  const isIncomplete = !rawName
  const genres = Array.isArray(raw.genres)
    ? Object.freeze(
      [...new Set(raw.genres.map((g) => normalizeOptionalString(g, 64)).filter(Boolean))],
    )
    : Object.freeze([])

  const ref = createSourceEntityReference(providerId, raw.id, 'artist')

  return Object.freeze({
    entityType: 'artist',
    sourceId: providerId,
    id: raw.id,
    identityKey: serializeSourceEntityReference(ref),
    name: rawName ?? DEFAULT_UNKNOWN_ARTIST,
    imageUrl: normalizeArtworkUrl(raw.imageUrl),
    genres,
    isIncomplete,
    metadataUpdatedAt: normalizeTimestamp(raw.metadataUpdatedAt),
  })
}

function normalizeProviderAlbum(providerId, raw) {
  if (!isValidSourceId(providerId)) {
    throw new TypeError('Invalid streaming providerId')
  }
  if (!isPlainRecord(raw)) {
    throw new TypeError('Provider album must be a plain object')
  }
  assertNoSecrets(raw)

  if (!isValidEntityId(raw.id)) {
    throw new TypeError('Provider album id must be a valid entity identifier')
  }

  const rawTitle = normalizeOptionalString(raw.title)
  const rawArtistNames = normalizeArtistNames(raw.artists)
  const isIncomplete = !rawTitle || rawArtistNames.length === 0
  const releaseDate = normalizeOptionalString(raw.releaseDate, 32)
  let year = normalizeYear(raw.year)
  if (year === null && releaseDate) {
    const match = /^(\d{4})/.exec(releaseDate)
    if (match) year = normalizeYear(Number(match[1]))
  }

  const ref = createSourceEntityReference(providerId, raw.id, 'album')

  return Object.freeze({
    entityType: 'album',
    sourceId: providerId,
    id: raw.id,
    identityKey: serializeSourceEntityReference(ref),
    title: rawTitle ?? DEFAULT_UNTITLED_ALBUM,
    artists: Object.freeze(rawArtistNames.length > 0 ? rawArtistNames : [DEFAULT_UNKNOWN_ARTIST]),
    artworkUrl: normalizeArtworkUrl(raw.artworkUrl),
    releaseDate,
    year,
    trackCount: normalizeNonNegativeInt(raw.trackCount),
    isIncomplete,
    metadataUpdatedAt: normalizeTimestamp(raw.metadataUpdatedAt),
  })
}

function normalizeProviderTrackMetadata(providerId, raw) {
  if (!isValidSourceId(providerId)) {
    throw new TypeError('Invalid streaming providerId')
  }
  if (!isPlainRecord(raw)) {
    throw new TypeError('Provider track must be a plain object')
  }
  assertNoSecrets(raw)

  if (!isValidEntityId(raw.id)) {
    throw new TypeError('Provider track id must be a valid entity identifier')
  }

  const rawTitle = normalizeOptionalString(raw.title)
  const rawArtistNames = normalizeArtistNames(raw.artists)
  const durationSeconds = typeof raw.durationSeconds === 'number' && Number.isFinite(raw.durationSeconds) && raw.durationSeconds >= 0
    ? raw.durationSeconds
    : null

  let album = null
  let albumId = null
  let albumIdentityKey = null
  if (typeof raw.album === 'string') {
    album = normalizeOptionalString(raw.album)
  } else if (isPlainRecord(raw.album)) {
    album = normalizeOptionalString(raw.album.title)
    if (isValidEntityId(raw.album.id)) {
      albumId = raw.album.id
      albumIdentityKey = serializeSourceEntityReference(
        createSourceEntityReference(providerId, raw.album.id, 'album'),
      )
    }
  }

  const isAvailable = raw.isAvailable === undefined ? true : Boolean(raw.isAvailable)
  const unavailableReason = isAvailable
    ? null
    : STREAMING_TRACK_UNAVAILABLE_REASONS.includes(raw.unavailableReason)
      ? raw.unavailableReason
      : 'unavailable'

  const isIncomplete = !rawTitle || rawArtistNames.length === 0 || durationSeconds === null
  const ref = createSourceEntityReference(providerId, raw.id, 'track')

  return Object.freeze({
    entityType: 'track',
    sourceId: providerId,
    id: raw.id,
    identityKey: serializeSourceEntityReference(ref),
    title: rawTitle ?? DEFAULT_UNTITLED_TRACK,
    artists: Object.freeze(rawArtistNames.length > 0 ? rawArtistNames : [DEFAULT_UNKNOWN_ARTIST]),
    album,
    albumId,
    albumIdentityKey,
    durationSeconds,
    artworkUrl: normalizeArtworkUrl(raw.artworkUrl),
    releaseDate: normalizeOptionalString(raw.releaseDate, 32),
    trackNumber: normalizePositiveInt(raw.trackNumber),
    discNumber: normalizePositiveInt(raw.discNumber),
    isExplicit: Boolean(raw.isExplicit),
    isAvailable,
    unavailableReason,
    isIncomplete,
    metadataUpdatedAt: normalizeTimestamp(raw.metadataUpdatedAt),
  })
}

/**
 * Converts a normalized streaming track into ZINX's existing Track display shape
 * while strictly preserving source-qualified identity.
 */
function toTrackDisplayMetadata(normalizedTrack) {
  if (!isPlainRecord(normalizedTrack)) {
    throw new TypeError('Normalized track must be a plain object')
  }
  const ref = createSourceEntityReference(normalizedTrack.sourceId, normalizedTrack.id, 'track')
  const artists = (Array.isArray(normalizedTrack.artists) && normalizedTrack.artists.length > 0
    ? normalizedTrack.artists
    : [DEFAULT_UNKNOWN_ARTIST]
  ).map((name, index) => Object.freeze({
    id: `${ref.sourceId}:artist:${ref.id}:${index}`,
    name: typeof name === 'string' && name.trim() ? name.trim() : DEFAULT_UNKNOWN_ARTIST,
  }))

  const safeArtwork = normalizeArtworkUrl(normalizedTrack.artworkUrl)
  const durationSeconds = typeof normalizedTrack.durationSeconds === 'number' && Number.isFinite(normalizedTrack.durationSeconds) && normalizedTrack.durationSeconds >= 0
    ? normalizedTrack.durationSeconds
    : 0

  const track = {
    id: ref.id,
    sourceId: ref.sourceId,
    title: normalizeOptionalString(normalizedTrack.title) ?? DEFAULT_UNTITLED_TRACK,
    artists: Object.freeze(artists),
    durationMs: Math.round(durationSeconds * 1000),
    isAvailable: normalizedTrack.isAvailable !== false,
    ...(typeof normalizedTrack.unavailableReason === 'string' ? { unavailableReason: normalizedTrack.unavailableReason } : {}),
  }

  if (safeArtwork) {
    track.artworkUrl = safeArtwork
  }

  if (typeof normalizedTrack.album === 'string' && normalizedTrack.album.trim()) {
    const albumId = isValidEntityId(normalizedTrack.albumId)
      ? normalizedTrack.albumId
      : `album:${ref.id}`
    track.album = Object.freeze({
      id: albumId,
      title: normalizedTrack.album.trim(),
      artists: Object.freeze(artists),
      ...(safeArtwork ? { artworkUrl: safeArtwork } : {}),
      ...(typeof normalizedTrack.releaseDate === 'string' && normalizedTrack.releaseDate.trim()
        ? { releaseDate: normalizedTrack.releaseDate.trim() }
        : {}),
    })
  }

  if (normalizePositiveInt(normalizedTrack.trackNumber) !== null) {
    track.trackNumber = normalizedTrack.trackNumber
  }
  if (normalizePositiveInt(normalizedTrack.discNumber) !== null) {
    track.discNumber = normalizedTrack.discNumber
  }

  return Object.freeze(track)
}

/**
 * Bounded LRU + TTL cache keyed strictly by source-qualified identityKey.
 * Reuses ZINX's existing artworkAccentCache infrastructure for artwork accent caching.
 */
function createMetadataCache(options = {}) {
  const maxEntries = Number.isInteger(options.maxEntries) && options.maxEntries > 0 ? options.maxEntries : 256
  const ttlMs = typeof options.ttlMs === 'number' && Number.isFinite(options.ttlMs) && options.ttlMs >= 0
    ? options.ttlMs
    : 5 * 60 * 1000
  const now = typeof options.now === 'function' ? options.now : () => Date.now()
  const artworkAccentCache = options.artworkAccentCache ?? createArtworkAccentCache({
    maxEntries: Number.isInteger(options.accentMaxEntries) && options.accentMaxEntries > 0 ? options.accentMaxEntries : 64,
  })

  const entries = new Map()
  const providerVersions = new Map()
  let hits = 0
  let misses = 0
  let evictions = 0
  let invalidations = 0

  function getProviderVersion(sourceId) {
    return providerVersions.get(sourceId) ?? 0
  }

  function isExpired(record, currentTime) {
    if (ttlMs === 0) return currentTime >= record.cachedAt
    return currentTime - record.cachedAt >= ttlMs
  }

  function isStale(record, currentTime) {
    return record.providerVersion !== getProviderVersion(record.value.sourceId) || isExpired(record, currentTime)
  }

  function get(identityKey) {
    if (typeof identityKey !== 'string' || !entries.has(identityKey)) {
      misses += 1
      return undefined
    }
    const record = entries.get(identityKey)
    const currentTime = now()
    if (isStale(record, currentTime)) {
      entries.delete(identityKey)
      invalidations += 1
      misses += 1
      return undefined
    }
    // Refresh recency for LRU eviction.
    entries.delete(identityKey)
    entries.set(identityKey, record)
    hits += 1
    return record.value
  }

  function has(identityKey) {
    if (typeof identityKey !== 'string' || !entries.has(identityKey)) return false
    const record = entries.get(identityKey)
    if (isStale(record, now())) {
      entries.delete(identityKey)
      invalidations += 1
      return false
    }
    return true
  }

  function set(entity) {
    if (!isPlainRecord(entity)) {
      throw new TypeError('Cached metadata entity must be a plain object')
    }
    assertNoSecrets(entity)
    const ref = createSourceEntityReference(entity.sourceId, entity.id, entity.entityType)
    const key = serializeSourceEntityReference(ref)
    const record = {
      value: entity,
      cachedAt: now(),
      providerVersion: getProviderVersion(ref.sourceId),
    }

    if (entries.has(key)) entries.delete(key)
    entries.set(key, record)

    while (entries.size > maxEntries) {
      const oldestKey = entries.keys().next().value
      entries.delete(oldestKey)
      evictions += 1
    }
    return key
  }

  function invalidateEntry(identityKey) {
    if (typeof identityKey !== 'string') return false
    const deleted = entries.delete(identityKey)
    if (deleted) invalidations += 1
    return deleted
  }

  function invalidateProvider(sourceId) {
    if (!isValidSourceId(sourceId)) {
      throw new TypeError('Invalid streaming providerId')
    }
    providerVersions.set(sourceId, getProviderVersion(sourceId) + 1)
    let removed = 0
    for (const [key, record] of entries.entries()) {
      if (record.value.sourceId === sourceId) {
        entries.delete(key)
        removed += 1
      }
    }
    invalidations += removed
    return removed
  }

  function notifyProviderUpdated(sourceId) {
    return invalidateProvider(sourceId)
  }

  function invalidateAll() {
    invalidations += entries.size
    entries.clear()
    artworkAccentCache.clear()
  }

  async function resolveTrackAccent(artworkUrl, accentOptions = {}) {
    const safeUrl = normalizeArtworkUrl(artworkUrl)
    const fallbackColor = accentOptions.fallbackColor ?? DEFAULT_BRAND_ACCENT
    if (!safeUrl) return fallbackColor
    return resolveArtworkAccent({
      artworkUrl: safeUrl,
      fallbackColor,
      cache: artworkAccentCache,
      decodePixels: accentOptions.decodePixels,
    })
  }

  function getArtworkAccentCache() {
    return artworkAccentCache
  }

  function getStats() {
    return Object.freeze({
      size: entries.size,
      maxEntries,
      hits,
      misses,
      evictions,
      invalidations,
      artworkAccentCacheSize: artworkAccentCache.size(),
    })
  }

  return Object.freeze({
    get,
    has,
    set,
    invalidateEntry,
    invalidateProvider,
    notifyProviderUpdated,
    invalidateAll,
    resolveTrackAccent,
    getArtworkAccentCache,
    getStats,
  })
}

module.exports = {
  DEFAULT_UNKNOWN_ARTIST,
  DEFAULT_UNTITLED_ALBUM,
  DEFAULT_UNTITLED_TRACK,
  createMetadataCache,
  normalizeArtworkUrl,
  normalizeProviderAlbum,
  normalizeProviderArtist,
  normalizeProviderTrackMetadata,
  toTrackDisplayMetadata,
  validateArtworkUrl,
}
