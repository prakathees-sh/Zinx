/* global module, URL */
const {
  createSourceEntityReference,
  isValidEntityId,
  isValidSourceId,
  serializeSourceEntityReference,
} = module.require('../library/sourceIdentity.cjs')
const {
  MUSIC_SOURCE_AVAILABILITY_STATUSES,
  assertMusicSource,
  createMusicSourceError,
  isMusicSourceError,
} = module.require('../music-sources/contract.cjs')

const STREAMING_CONTRACT_VERSION = 1

const STREAMING_PROVIDER_AVAILABILITY_STATUSES = Object.freeze([
  ...MUSIC_SOURCE_AVAILABILITY_STATUSES,
  'unsupported-region',
])

const STREAMING_AUTH_STATES = Object.freeze([
  'signed-out',
  'signing-in',
  'authenticated',
  'expired',
  'revoked',
  'error',
])

const STREAMING_PLAYBACK_HANDOFF_MODES = Object.freeze([
  'official-embed',
  'external-app',
  'licensed-stream',
])

const STREAMING_TRACK_UNAVAILABLE_REASONS = Object.freeze([
  'region-restricted',
  'removed',
  'subscription-required',
  'unavailable',
])

const STREAMING_CAPABILITY_METHODS = Object.freeze({
  browseTracks: 'listTracks',
  browseAlbums: 'listAlbums',
  browseArtists: 'listArtists',
  browsePlaylists: 'listPlaylists',
  search: 'search',
  playbackHandoff: 'createPlaybackHandoff',
})

const STREAMING_ERROR_MESSAGES = Object.freeze({
  'unsupported-region': 'This streaming provider is not available in your region.',
  'provider-unavailable': 'This streaming provider is currently unavailable.',
  'authentication-required': 'Sign in to this streaming provider to continue.',
  'capability-unsupported': 'This streaming provider does not support the requested action.',
  'invalid-track': 'The requested streaming track reference is invalid.',
  network: 'This streaming provider could not be reached.',
  'rate-limited': 'This streaming provider is temporarily busy. Try again later.',
})

const DEFAULT_RETRYABLE = new Set(['network', 'rate-limited'])
const REGION_CODE_PATTERN = /^[A-Z]{2}$/
const SENSITIVE_KEY_PATTERN = /^(access_?token|refresh_?token|id_?token|client_?secret|api_?key|secret|password|authorization|cookie|credential)/i
const FORBIDDEN_PROVIDER_KEYS = [
  'getPlayableUrl',
  'extractStream',
  'bypassAds',
  'scrape',
  'accessToken',
  'refreshToken',
  'clientSecret',
  'apiKey',
]

function isPlainRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function isSafeHttpsUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return false
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password
  } catch {
    return false
  }
}

function assertNoSecrets(value, seen = new WeakSet()) {
  if (!value || typeof value !== 'object') return
  if (seen.has(value)) return
  seen.add(value)

  if (Array.isArray(value)) {
    for (const item of value) assertNoSecrets(item, seen)
    return
  }

  for (const key of Object.keys(value)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      throw new TypeError(`Sensitive credential field "${key}" must not be exposed to the renderer`)
    }
    assertNoSecrets(value[key], seen)
  }
}

function createStreamingError(code, retryable = DEFAULT_RETRYABLE.has(code)) {
  if (!Object.hasOwn(STREAMING_ERROR_MESSAGES, code)) {
    throw new TypeError(`Invalid streaming error code: ${String(code)}`)
  }
  if (typeof retryable !== 'boolean') {
    throw new TypeError('Streaming error retryable must be a boolean')
  }
  return Object.freeze({
    code,
    message: STREAMING_ERROR_MESSAGES[code],
    retryable,
  })
}

function isStreamingError(value) {
  if (!isPlainRecord(value)) return false
  const keys = Object.keys(value).sort().join(',')
  if (keys !== 'code,message,retryable') return false
  return (
    Object.hasOwn(STREAMING_ERROR_MESSAGES, value.code) &&
    value.message === STREAMING_ERROR_MESSAGES[value.code] &&
    typeof value.retryable === 'boolean'
  )
}

function isValidRegionCode(code) {
  return typeof code === 'string' && REGION_CODE_PATTERN.test(code)
}

function createProviderAuthSnapshot(input) {
  if (!isPlainRecord(input)) {
    throw new TypeError('Auth snapshot must be a plain object')
  }
  assertNoSecrets(input)

  if (!isValidSourceId(input.providerId)) {
    throw new TypeError('Auth snapshot providerId must be a valid source id')
  }
  if (!STREAMING_AUTH_STATES.includes(input.status)) {
    throw new TypeError(`Invalid auth status: ${String(input.status)}`)
  }

  const accountLabel = typeof input.accountLabel === 'string' && input.accountLabel.trim()
    ? input.accountLabel.trim().slice(0, 80)
    : null
  const expiresAt = typeof input.expiresAt === 'number' && Number.isFinite(input.expiresAt) && input.expiresAt >= 0
    ? input.expiresAt
    : null
  const scopes = Array.isArray(input.scopes)
    ? Object.freeze([...new Set(input.scopes.filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim()))])
    : Object.freeze([])

  return Object.freeze({
    providerId: input.providerId,
    status: input.status,
    accountLabel,
    expiresAt,
    scopes,
    hasSession: input.status === 'authenticated',
  })
}

function assertStreamingProvider(provider) {
  if (!provider || typeof provider !== 'object' || Array.isArray(provider)) {
    throw new TypeError('Streaming provider must be an object')
  }
  assertNoSecrets(provider)

  for (const key of FORBIDDEN_PROVIDER_KEYS) {
    if (provider[key] !== undefined) {
      throw new TypeError(`Forbidden streaming provider property: ${key}`)
    }
  }

  if (provider.contractVersion !== STREAMING_CONTRACT_VERSION) {
    throw new TypeError(`Unsupported streaming contractVersion: expected ${STREAMING_CONTRACT_VERSION}`)
  }
  if (!isValidSourceId(provider.id)) {
    throw new TypeError('Streaming provider id must be a valid source identifier')
  }
  if (typeof provider.name !== 'string' || !provider.name.trim()) {
    throw new TypeError('Streaming provider name is required')
  }
  if (provider.kind !== 'authorized-service') {
    throw new TypeError('Streaming provider kind must be "authorized-service"')
  }
  if (typeof provider.adapterId !== 'string' || !provider.adapterId.trim()) {
    throw new TypeError('Streaming provider adapterId is required')
  }

  if (!isPlainRecord(provider.capabilities)) {
    throw new TypeError('Streaming provider capabilities are required')
  }
  const capabilityKeys = Object.keys(provider.capabilities).sort().join(',')
  const expectedKeys = Object.keys(STREAMING_CAPABILITY_METHODS).sort().join(',')
  if (capabilityKeys !== expectedKeys) {
    throw new TypeError('Streaming provider must declare exactly the supported capability flags')
  }
  for (const [capability, methodName] of Object.entries(STREAMING_CAPABILITY_METHODS)) {
    if (typeof provider.capabilities[capability] !== 'boolean') {
      throw new TypeError(`Capability "${capability}" must be a boolean`)
    }
    if (provider.capabilities[capability] !== (typeof provider[methodName] === 'function')) {
      throw new TypeError(`Method "${methodName}" must match capability "${capability}"`)
    }
  }

  if (!isPlainRecord(provider.availability) || !STREAMING_PROVIDER_AVAILABILITY_STATUSES.includes(provider.availability.status)) {
    throw new TypeError('Invalid streaming provider availability')
  }
  if (provider.availability.error !== undefined && !isStreamingError(provider.availability.error) && !isMusicSourceError(provider.availability.error)) {
    throw new TypeError('Streaming provider availability error must be user-safe')
  }
  if ((provider.availability.status === 'failed' || provider.availability.status === 'unsupported-region') && !provider.availability.error) {
    throw new TypeError(`Status "${provider.availability.status}" requires a user-safe error`)
  }

  if (provider.supportedRegions !== undefined) {
    if (!Array.isArray(provider.supportedRegions) || provider.supportedRegions.some((r) => !isValidRegionCode(r))) {
      throw new TypeError('supportedRegions must be an array of uppercase ISO-3166 alpha-2 codes')
    }
  }

  if (provider.requiresAuthForPlayback !== undefined && typeof provider.requiresAuthForPlayback !== 'boolean') {
    throw new TypeError('requiresAuthForPlayback must be a boolean')
  }

  if (provider.authState !== undefined) {
    createProviderAuthSnapshot(provider.authState)
  }

  return provider
}

function evaluateProviderRegionAvailability(provider, regionCode) {
  assertStreamingProvider(provider)
  if (!provider.supportedRegions || provider.supportedRegions.length === 0) {
    return {
      available: provider.availability.status === 'available',
      status: provider.availability.status,
      error: provider.availability.error ?? null,
    }
  }
  if (!isValidRegionCode(regionCode) || !provider.supportedRegions.includes(regionCode)) {
    return {
      available: false,
      status: 'unsupported-region',
      error: createStreamingError('unsupported-region'),
    }
  }
  return {
    available: provider.availability.status === 'available',
    status: provider.availability.status,
    error: provider.availability.error ?? null,
  }
}

function normalizeProviderTrack(providerId, raw) {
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
  if (typeof raw.title !== 'string' || !raw.title.trim()) {
    throw new TypeError('Provider track title is required')
  }
  if (!Array.isArray(raw.artists) || raw.artists.length === 0 || raw.artists.some((a) => typeof a !== 'string' || !a.trim())) {
    throw new TypeError('Provider track artists must be a non-empty array of strings')
  }
  if (typeof raw.durationSeconds !== 'number' || !Number.isFinite(raw.durationSeconds) || raw.durationSeconds < 0) {
    throw new TypeError('Provider track durationSeconds must be a non-negative finite number')
  }

  const artworkUrl = raw.artworkUrl === undefined || raw.artworkUrl === null
    ? null
    : isSafeHttpsUrl(raw.artworkUrl)
      ? raw.artworkUrl
      : (() => { throw new TypeError('Provider artworkUrl must be a safe https:// URL') })()

  const isAvailable = raw.isAvailable === undefined ? true : Boolean(raw.isAvailable)
  const unavailableReason = isAvailable
    ? null
    : STREAMING_TRACK_UNAVAILABLE_REASONS.includes(raw.unavailableReason)
      ? raw.unavailableReason
      : 'unavailable'

  const ref = createSourceEntityReference(providerId, raw.id, 'track')

  return Object.freeze({
    entityType: 'track',
    sourceId: providerId,
    id: raw.id,
    identityKey: serializeSourceEntityReference(ref),
    title: raw.title.trim(),
    artists: Object.freeze(raw.artists.map((a) => a.trim())),
    album: typeof raw.album === 'string' && raw.album.trim() ? raw.album.trim() : null,
    durationSeconds: raw.durationSeconds,
    artworkUrl,
    isExplicit: Boolean(raw.isExplicit),
    isAvailable,
    unavailableReason,
  })
}

function normalizeProviderSearchResult(providerId, raw) {
  if (!isPlainRecord(raw)) {
    throw new TypeError('Search result must be a plain object')
  }
  if (typeof raw.query !== 'string') {
    throw new TypeError('Search result query must be a string')
  }
  if (!Array.isArray(raw.tracks)) {
    throw new TypeError('Search result tracks must be an array')
  }

  const seenKeys = new Set()
  const tracks = []
  for (const rawTrack of raw.tracks) {
    const normalized = normalizeProviderTrack(providerId, rawTrack)
    if (seenKeys.has(normalized.identityKey)) {
      throw new TypeError(`Duplicate track id in search results: ${normalized.id}`)
    }
    seenKeys.add(normalized.identityKey)
    tracks.push(normalized)
  }

  const total = raw.total === undefined
    ? tracks.length
    : Number.isInteger(raw.total) && raw.total >= tracks.length
      ? raw.total
      : (() => { throw new TypeError('Search result total must be an integer >= tracks.length') })()

  return Object.freeze({
    providerId,
    query: raw.query,
    tracks: Object.freeze(tracks),
    total,
    hasMore: Boolean(raw.hasMore),
  })
}

function createPlaybackHandoffRequest(provider, trackRef, options = {}) {
  assertStreamingProvider(provider)
  if (!provider.capabilities.playbackHandoff) {
    throw new Error(createStreamingError('capability-unsupported').message)
  }
  if (provider.availability.status !== 'available') {
    const code = provider.availability.status === 'unsupported-region' ? 'unsupported-region' : 'provider-unavailable'
    throw new Error(createStreamingError(code).message)
  }
  if (provider.requiresAuthForPlayback && (!provider.authState || provider.authState.status !== 'authenticated')) {
    throw new Error(createStreamingError('authentication-required').message)
  }
  if (!isPlainRecord(trackRef) || trackRef.sourceId !== provider.id || !isValidEntityId(trackRef.id)) {
    throw new TypeError(createStreamingError('invalid-track').message)
  }

  const mode = options.mode ?? 'official-embed'
  if (!STREAMING_PLAYBACK_HANDOFF_MODES.includes(mode)) {
    throw new TypeError(`Unsupported playback handoff mode: ${String(mode)}`)
  }
  const startPositionSeconds = options.startPositionSeconds ?? 0
  if (typeof startPositionSeconds !== 'number' || !Number.isFinite(startPositionSeconds) || startPositionSeconds < 0) {
    throw new TypeError('startPositionSeconds must be a non-negative finite number')
  }

  const ref = createSourceEntityReference(provider.id, trackRef.id, 'track')

  return Object.freeze({
    providerId: provider.id,
    trackRef: Object.freeze({ sourceId: provider.id, id: trackRef.id }),
    identityKey: serializeSourceEntityReference(ref),
    mode,
    startPositionSeconds,
    requestedAt: typeof options.requestedAt === 'number' && Number.isFinite(options.requestedAt) ? options.requestedAt : Date.now(),
  })
}

/**
 * Adapts a validated streaming provider into ZINX's existing MusicSource contract
 * so it can be registered directly with MusicSourceRegistry.
 */
function toMusicSourceAdapter(provider) {
  assertStreamingProvider(provider)

  const mappedStatus = provider.availability.status === 'unsupported-region'
    ? 'unavailable'
    : provider.availability.status

  const mappedError = mappedStatus === 'failed'
    ? (isMusicSourceError(provider.availability.error)
      ? provider.availability.error
      : createMusicSourceError(
        provider.availability.error?.code === 'network' || provider.availability.error?.code === 'rate-limited'
          ? provider.availability.error.code
          : 'unavailable',
      ))
    : undefined

  const source = {
    id: provider.id,
    name: provider.name,
    kind: 'authorized-service',
    capabilities: {
      browse: {
        tracks: provider.capabilities.browseTracks,
        albums: provider.capabilities.browseAlbums,
        artists: provider.capabilities.browseArtists,
        playlists: provider.capabilities.browsePlaylists,
      },
      canSearch: provider.capabilities.search,
    },
    availability: mappedError
      ? { status: mappedStatus, error: mappedError }
      : { status: mappedStatus },
  }

  if (provider.capabilities.browseTracks) source.listTracks = () => provider.listTracks()
  if (provider.capabilities.browseAlbums) source.listAlbums = () => provider.listAlbums()
  if (provider.capabilities.browseArtists) source.listArtists = () => provider.listArtists()
  if (provider.capabilities.browsePlaylists) source.listPlaylists = () => provider.listPlaylists()
  if (provider.capabilities.search) source.search = (query) => provider.search(query)

  return assertMusicSource(source)
}

module.exports = {
  STREAMING_AUTH_STATES,
  STREAMING_CAPABILITY_METHODS,
  STREAMING_CONTRACT_VERSION,
  STREAMING_ERROR_MESSAGES,
  STREAMING_PLAYBACK_HANDOFF_MODES,
  STREAMING_PROVIDER_AVAILABILITY_STATUSES,
  STREAMING_TRACK_UNAVAILABLE_REASONS,
  assertNoSecrets,
  assertStreamingProvider,
  createPlaybackHandoffRequest,
  createProviderAuthSnapshot,
  createStreamingError,
  evaluateProviderRegionAvailability,
  isStreamingError,
  isValidRegionCode,
  normalizeProviderSearchResult,
  normalizeProviderTrack,
  toMusicSourceAdapter,
}
