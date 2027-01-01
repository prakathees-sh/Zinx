/* global module, setTimeout, clearTimeout, AbortController */
const { searchTracks } = module.require('../library/search.cjs')
const {
  createSourceEntityReference,
  serializeSourceEntityReference,
} = module.require('../library/sourceIdentity.cjs')
const { isMusicSourceError } = module.require('../music-sources/contract.cjs')
const {
  assertNoSecrets,
  createStreamingError,
  evaluateProviderRegionAvailability,
  isStreamingError,
  normalizeProviderSearchResult,
} = module.require('./contract.cjs')
const {
  normalizeProviderTrackMetadata,
  toTrackDisplayMetadata,
} = module.require('./metadata.cjs')

const SEARCH_STATES = Object.freeze([
  'idle',
  'loading',
  'populated',
  'empty',
  'partial',
  'unavailable',
  'failed',
  'cancelled',
])

const PROVIDER_SEARCH_STATUSES = Object.freeze([
  'loading',
  'available',
  'empty',
  'unavailable',
  'failed',
  'unsupported-region',
  'cancelled',
])

function isPlainRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function toSafeStreamingError(error) {
  if (isStreamingError(error)) return error
  if (isMusicSourceError(error)) {
    if (error.code === 'network' || error.code === 'rate-limited' || error.code === 'authentication-required') {
      return createStreamingError(error.code, error.retryable)
    }
    return createStreamingError('provider-unavailable', error.retryable)
  }
  return createStreamingError('provider-unavailable', true)
}

function makeTrackIdentityKey(sourceId, id) {
  return serializeSourceEntityReference(createSourceEntityReference(sourceId, id, 'track'))
}

/**
 * Deduplicates tracks strictly by source-qualified identityKey.
 * Never merges tracks solely because titles, artists, or raw IDs match across sources.
 */
function deduplicateTracksByIdentity(tracks) {
  if (!Array.isArray(tracks)) return Object.freeze([])
  const seen = new Set()
  const unique = []
  for (const track of tracks) {
    if (!track || typeof track !== 'object') continue
    let key
    try {
      key = makeTrackIdentityKey(track.sourceId, track.id)
    } catch {
      continue
    }
    if (seen.has(key)) continue
    seen.add(key)
    unique.push(track)
  }
  return Object.freeze(unique)
}

function normalizeProviderSearchPayload(providerId, rawResult, metadataCache) {
  if (!isPlainRecord(rawResult)) {
    throw new TypeError('Search result must be a plain object')
  }
  assertNoSecrets(rawResult)

  if (!Array.isArray(rawResult.tracks)) {
    throw new TypeError('Search result tracks must be an array')
  }

  let strictTracks = null
  try {
    const strict = normalizeProviderSearchResult(providerId, rawResult)
    strictTracks = strict.tracks
  } catch {
    strictTracks = null
  }

  const candidateTracks = strictTracks ?? rawResult.tracks
  const seenKeys = new Set()
  const normalizedTracks = []

  for (const rawTrack of candidateTracks) {
    let normalized
    try {
      normalized = normalizeProviderTrackMetadata(providerId, rawTrack)
    } catch {
      continue
    }
    if (seenKeys.has(normalized.identityKey)) continue
    seenKeys.add(normalized.identityKey)
    if (metadataCache && typeof metadataCache.set === 'function') {
      metadataCache.set(normalized)
    }
    normalizedTracks.push(normalized)
  }

  const total = typeof rawResult.total === 'number' && Number.isInteger(rawResult.total) && rawResult.total >= normalizedTracks.length
    ? rawResult.total
    : normalizedTracks.length

  return Object.freeze({
    providerId,
    query: typeof rawResult.query === 'string' ? rawResult.query : '',
    tracks: Object.freeze(normalizedTracks),
    displayTracks: Object.freeze(normalizedTracks.map(toTrackDisplayMetadata)),
    total,
    hasMore: Boolean(rawResult.hasMore),
  })
}

function runWithAbortAndTimeout(executor, signal, timeoutMs) {
  if (signal?.aborted) {
    return Promise.reject(Object.assign(new Error('Search cancelled'), { name: 'AbortError' }))
  }

  return new Promise((resolve, reject) => {
    let settled = false
    let timer = null

    const cleanup = () => {
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
      if (signal && typeof signal.removeEventListener === 'function') {
        signal.removeEventListener('abort', onAbort)
      }
    }

    const onAbort = () => {
      if (settled) return
      settled = true
      cleanup()
      reject(Object.assign(new Error('Search cancelled'), { name: 'AbortError' }))
    }

    if (signal && typeof signal.addEventListener === 'function') {
      signal.addEventListener('abort', onAbort, { once: true })
    }

    if (typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0) {
      timer = setTimeout(() => {
        if (settled) return
        settled = true
        cleanup()
        reject(createStreamingError('network', true))
      }, timeoutMs)
    }

    Promise.resolve()
      .then(() => executor())
      .then(
        (value) => {
          if (settled) return
          settled = true
          cleanup()
          resolve(value)
        },
        (error) => {
          if (settled) return
          settled = true
          cleanup()
          reject(error)
        },
      )
  })
}

function buildAggregateState({ cancelled, tracks, providers }) {
  if (cancelled) return 'cancelled'
  if (providers.length === 0) {
    return tracks.length > 0 ? 'populated' : 'empty'
  }

  const hasLoading = providers.some((p) => p.status === 'loading')
  const hasSuccessWithTracks = providers.some((p) => p.status === 'available' && p.tracks.length > 0)
  const hasEmptySuccess = providers.some((p) => p.status === 'empty')
  const hasFailed = providers.some((p) => p.status === 'failed')
  const hasUnavailable = providers.some((p) => p.status === 'unavailable' || p.status === 'unsupported-region')
  const allFailed = providers.every((p) => p.status === 'failed')
  const allUnavailable = providers.every((p) => p.status === 'unavailable' || p.status === 'unsupported-region')

  if (allFailed) return 'failed'
  if (allUnavailable && tracks.length === 0) return 'unavailable'
  if ((hasFailed || hasUnavailable) && (hasSuccessWithTracks || hasEmptySuccess || tracks.length > 0)) {
    return 'partial'
  }
  if (tracks.length > 0) return 'populated'
  if (hasLoading) return 'loading'
  return 'empty'
}

function makeProviderOutcome({
  providerId,
  providerName,
  kind,
  status,
  tracks = [],
  total = 0,
  hasMore = false,
  error = null,
}) {
  const frozenTracks = Object.freeze(tracks)
  return Object.freeze({
    providerId,
    providerName,
    kind,
    status,
    tracks: frozenTracks,
    total,
    hasMore,
    error,
  })
}

async function searchSingleStreamingProvider(provider, query, { regionCode, signal, metadataCache, timeoutMs }) {
  if (!provider.capabilities.search) {
    return makeProviderOutcome({
      providerId: provider.id,
      providerName: provider.name,
      kind: provider.kind,
      status: 'unavailable',
      error: createStreamingError('capability-unsupported', false),
    })
  }

  const availability = evaluateProviderRegionAvailability(provider, regionCode)
  if (!availability.available) {
    return makeProviderOutcome({
      providerId: provider.id,
      providerName: provider.name,
      kind: provider.kind,
      status: availability.status,
      error: availability.error
        ? toSafeStreamingError(availability.error)
        : availability.status === 'loading'
          ? null
          : createStreamingError('provider-unavailable', false),
    })
  }

  try {
    const rawResult = await runWithAbortAndTimeout(
      () => provider.search(query, { signal }),
      signal,
      timeoutMs,
    )
    const normalized = normalizeProviderSearchPayload(provider.id, rawResult, metadataCache)
    return makeProviderOutcome({
      providerId: provider.id,
      providerName: provider.name,
      kind: provider.kind,
      status: normalized.tracks.length > 0 ? 'available' : 'empty',
      tracks: normalized.displayTracks,
      total: normalized.total,
      hasMore: normalized.hasMore,
    })
  } catch (error) {
    if (error?.name === 'AbortError' || signal?.aborted) {
      return makeProviderOutcome({
        providerId: provider.id,
        providerName: provider.name,
        kind: provider.kind,
        status: 'cancelled',
      })
    }
    return makeProviderOutcome({
      providerId: provider.id,
      providerName: provider.name,
      kind: provider.kind,
      status: 'failed',
      error: toSafeStreamingError(error),
    })
  }
}

async function searchLocalSource({ localSource, localTracks }, query, { signal, timeoutMs }) {
  if (localSource && typeof localSource.search === 'function') {
    const sourceId = typeof localSource.id === 'string' && localSource.id.trim() ? localSource.id : 'local-library'
    const sourceName = typeof localSource.name === 'string' && localSource.name.trim() ? localSource.name : 'Local Library'
    try {
      const result = await runWithAbortAndTimeout(
        () => localSource.search(query),
        signal,
        timeoutMs,
      )
      const unique = deduplicateTracksByIdentity(Array.isArray(result) ? result : [])
      return makeProviderOutcome({
        providerId: sourceId,
        providerName: sourceName,
        kind: 'local',
        status: unique.length > 0 ? 'available' : 'empty',
        tracks: unique,
        total: unique.length,
        hasMore: false,
      })
    } catch (error) {
      if (error?.name === 'AbortError' || signal?.aborted) {
        return makeProviderOutcome({
          providerId: sourceId,
          providerName: sourceName,
          kind: 'local',
          status: 'cancelled',
        })
      }
      return makeProviderOutcome({
        providerId: sourceId,
        providerName: sourceName,
        kind: 'local',
        status: 'failed',
        error: toSafeStreamingError(error),
      })
    }
  }

  if (Array.isArray(localTracks)) {
    const matched = deduplicateTracksByIdentity(searchTracks(localTracks, query))
    return makeProviderOutcome({
      providerId: 'local-library',
      providerName: 'Local Library',
      kind: 'local',
      status: matched.length > 0 ? 'available' : 'empty',
      tracks: matched,
      total: matched.length,
      hasMore: false,
    })
  }

  return null
}

/**
 * Concurrently searches registered streaming providers and optional local library sources.
 * Preserves source-qualified identities, isolates failures, and supports cancellation.
 */
async function searchProviders(options = {}) {
  const query = typeof options.query === 'string' ? options.query.trim() : ''
  const signal = options.signal
  const regionCode = options.regionCode
  const metadataCache = options.metadataCache
  const timeoutMs = options.timeoutMs
  const providerIdFilter = Array.isArray(options.providerIds) ? new Set(options.providerIds) : null

  if (signal?.aborted) {
    return Object.freeze({
      state: 'cancelled',
      query,
      tracks: Object.freeze([]),
      providers: Object.freeze([]),
      hasErrors: false,
      cancelled: true,
    })
  }

  if (!query) {
    return Object.freeze({
      state: 'empty',
      query: '',
      tracks: Object.freeze([]),
      providers: Object.freeze([]),
      hasErrors: false,
      cancelled: false,
    })
  }

  const registeredProviders = options.streamingRegistry && typeof options.streamingRegistry.list === 'function'
    ? options.streamingRegistry.list().filter((p) => !providerIdFilter || providerIdFilter.has(p.id))
    : []

  const tasks = []
  if (options.localSource || Array.isArray(options.localTracks)) {
    tasks.push(searchLocalSource(options, query, { signal, timeoutMs }))
  }
  for (const provider of registeredProviders) {
    tasks.push(searchSingleStreamingProvider(provider, query, { regionCode, signal, metadataCache, timeoutMs }))
  }

  const settled = await Promise.allSettled(tasks)
  const providers = []
  const collectedTracks = []

  for (const entry of settled) {
    if (entry.status === 'fulfilled' && entry.value) {
      providers.push(entry.value)
      if (entry.value.tracks.length > 0) {
        collectedTracks.push(...entry.value.tracks)
      }
    }
  }

  const cancelled = Boolean(signal?.aborted) || (providers.length > 0 && providers.every((p) => p.status === 'cancelled'))
  const tracks = cancelled ? Object.freeze([]) : deduplicateTracksByIdentity(collectedTracks)
  const hasErrors = providers.some((p) => p.status === 'failed')
  const state = buildAggregateState({ cancelled, tracks, providers })

  return Object.freeze({
    state,
    query,
    tracks,
    providers: Object.freeze(providers),
    hasErrors,
    cancelled,
  })
}

/**
 * Coordinates sequential user searches with automatic cancellation and
 * stale-response protection via monotonic request identifiers.
 */
function createSearchCoordinator(defaultOptions = {}) {
  let activeController = null
  let latestRequestId = 0
  let state = Object.freeze({
    requestId: 0,
    state: 'idle',
    query: '',
    tracks: Object.freeze([]),
    providers: Object.freeze([]),
    hasErrors: false,
    cancelled: false,
    updatedAt: null,
  })
  const listeners = new Set()

  function emit(nextState) {
    state = nextState
    for (const listener of listeners) {
      try {
        listener(state)
      } catch {
        // Isolate subscriber errors.
      }
    }
  }

  function abortActive() {
    if (activeController) {
      activeController.abort()
      activeController = null
    }
  }

  async function search(query, overrides = {}) {
    abortActive()
    const requestId = latestRequestId + 1
    latestRequestId = requestId
    const trimmedQuery = typeof query === 'string' ? query.trim() : ''
    const controller = new AbortController()
    activeController = controller

    emit(Object.freeze({
      requestId,
      state: trimmedQuery ? 'loading' : 'empty',
      query: trimmedQuery,
      tracks: Object.freeze([]),
      providers: Object.freeze([]),
      hasErrors: false,
      cancelled: false,
      updatedAt: Date.now(),
    }))

    const merged = {
      ...defaultOptions,
      ...overrides,
      query: trimmedQuery,
      signal: controller.signal,
    }

    const result = await searchProviders(merged)

    if (requestId !== latestRequestId || controller.signal.aborted) {
      return Object.freeze({
        ...result,
        requestId,
        stale: requestId !== latestRequestId,
        cancelled: true,
      })
    }

    if (activeController === controller) {
      activeController = null
    }

    const committed = Object.freeze({
      requestId,
      state: result.state,
      query: result.query,
      tracks: result.tracks,
      providers: result.providers,
      hasErrors: result.hasErrors,
      cancelled: result.cancelled,
      updatedAt: Date.now(),
    })
    emit(committed)

    return Object.freeze({
      ...result,
      requestId,
      stale: false,
    })
  }

  function cancel() {
    abortActive()
    latestRequestId += 1
    emit(Object.freeze({
      requestId: latestRequestId,
      state: 'cancelled',
      query: state.query,
      tracks: Object.freeze([]),
      providers: Object.freeze([]),
      hasErrors: false,
      cancelled: true,
      updatedAt: Date.now(),
    }))
  }

  function getState() {
    return state
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') {
      throw new TypeError('Search coordinator listener must be a function')
    }
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  function invalidateProvider(sourceId) {
    if (defaultOptions.metadataCache && typeof defaultOptions.metadataCache.invalidateProvider === 'function') {
      return defaultOptions.metadataCache.invalidateProvider(sourceId)
    }
    return 0
  }

  return Object.freeze({
    search,
    cancel,
    getState,
    subscribe,
    invalidateProvider,
  })
}

module.exports = {
  PROVIDER_SEARCH_STATUSES,
  SEARCH_STATES,
  createSearchCoordinator,
  deduplicateTracksByIdentity,
  searchProviders,
}
