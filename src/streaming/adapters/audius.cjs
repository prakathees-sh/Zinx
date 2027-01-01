/* global module, URLSearchParams, fetch */
const { isValidEntityId } = module.require('../../library/sourceIdentity.cjs')
const {
  STREAMING_CONTRACT_VERSION,
  assertNoSecrets,
  assertStreamingProvider,
  createPlaybackHandoffRequest,
  createStreamingError,
  normalizeProviderSearchResult,
} = module.require('../contract.cjs')
const { normalizeArtworkUrl } = module.require('../metadata.cjs')
const { normalizeProviderError } = module.require('../resilience.cjs')

const AUDIUS_PROVIDER_ID = 'audius'
const AUDIUS_API_BASE_URL = 'https://api.audius.co/v1'
const AUDIUS_WEB_BASE_URL = 'https://audius.co'

function resolveArtwork(rawArtwork) {
  if (!rawArtwork || typeof rawArtwork !== 'object') return null
  return (
    normalizeArtworkUrl(rawArtwork['480x480']) ??
    normalizeArtworkUrl(rawArtwork['1000x1000']) ??
    normalizeArtworkUrl(rawArtwork['150x150']) ??
    null
  )
}

function mapAudiusTrack(raw) {
  if (!raw || typeof raw !== 'object' || !isValidEntityId(String(raw.id ?? ''))) {
    return null
  }
  const id = String(raw.id)
  const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : 'Untitled Track'
  const artistName = typeof raw.user?.name === 'string' && raw.user.name.trim()
    ? raw.user.name.trim()
    : 'Unknown Artist'
  const durationSeconds = typeof raw.duration === 'number' && Number.isFinite(raw.duration) && raw.duration >= 0
    ? raw.duration
    : 0

  return {
    id,
    title,
    artists: [artistName],
    album: null,
    durationSeconds,
    artworkUrl: resolveArtwork(raw.artwork),
    isExplicit: false,
    isAvailable: raw.is_streamable !== false,
    unavailableReason: raw.is_streamable === false ? 'unavailable' : undefined,
  }
}

function buildAudiusExternalUrl(trackId, permalink) {
  if (typeof permalink === 'string' && permalink.startsWith('/')) {
    return `${AUDIUS_WEB_BASE_URL}${permalink}`
  }
  return `${AUDIUS_WEB_BASE_URL}/tracks/${encodeURIComponent(trackId)}`
}

/**
 * Creates a platform-neutral adapter for the official Audius REST API v1.
 * No credentials are required for public search/metadata discovery.
 * Optional apiKey is kept inside the closure and never exposed on provider snapshots.
 */
function createAudiusProviderAdapter(options = {}) {
  const apiBaseUrl = typeof options.apiBaseUrl === 'string' && options.apiBaseUrl.startsWith('https://')
    ? options.apiBaseUrl.replace(/\/+$/, '')
    : AUDIUS_API_BASE_URL
  const appName = typeof options.appName === 'string' && options.appName.trim()
    ? options.appName.trim()
    : 'ZINX'
  const getFetch = () => options.fetchImpl ?? (typeof fetch === 'function' ? fetch : null)
  const readApiKey = typeof options.getApiKey === 'function' ? options.getApiKey : null

  const provider = {
    contractVersion: STREAMING_CONTRACT_VERSION,
    id: AUDIUS_PROVIDER_ID,
    name: 'Audius',
    kind: 'authorized-service',
    adapterId: 'audius-official-v1',
    capabilities: Object.freeze({
      browseTracks: false,
      browseAlbums: false,
      browseArtists: false,
      browsePlaylists: false,
      search: true,
      playbackHandoff: true,
    }),
    availability: Object.freeze({ status: 'available' }),
    requiresAuthForPlayback: false,

    async search(query, searchOptions = {}) {
      const fetchFn = getFetch()
      if (typeof fetchFn !== 'function') {
        throw createStreamingError('provider-unavailable', false)
      }
      const trimmed = typeof query === 'string' ? query.trim() : ''
      if (!trimmed) {
        return normalizeProviderSearchResult(AUDIUS_PROVIDER_ID, {
          query: '',
          tracks: [],
          total: 0,
          hasMore: false,
        })
      }

      const limit = Number.isInteger(searchOptions.limit) && searchOptions.limit > 0 && searchOptions.limit <= 50
        ? searchOptions.limit
        : 20
      const offset = Number.isInteger(searchOptions.offset) && searchOptions.offset >= 0
        ? searchOptions.offset
        : 0

      const params = new URLSearchParams({
        query: trimmed,
        app_name: appName,
        limit: String(limit),
        offset: String(offset),
      })

      const headers = { Accept: 'application/json' }
      const apiKey = readApiKey ? await readApiKey() : null
      if (typeof apiKey === 'string' && apiKey.trim()) {
        headers['x-api-key'] = apiKey.trim()
      }

      let response
      try {
        response = await fetchFn(`${apiBaseUrl}/tracks/search?${params.toString()}`, {
          method: 'GET',
          headers,
          signal: searchOptions.signal,
        })
      } catch (error) {
        if (error?.name === 'AbortError') throw error
        throw createStreamingError('network', true)
      }

      if (!response?.ok) {
        if (response?.status === 401 && typeof options.onAuthFailure === 'function') {
          try { await options.onAuthFailure() } catch { /* auth state reporting cannot alter search safety */ }
        }
        const normalized = normalizeProviderError(
          { status: response?.status ?? 503 },
          { providerId: AUDIUS_PROVIDER_ID },
        )
        if (normalized.category === 'rate-limited') throw createStreamingError('rate-limited', true)
        if (normalized.category === 'authentication') throw createStreamingError('authentication-required', false)
        throw createStreamingError('provider-unavailable', normalized.retryable)
      }

      const payload = await response.json()
      const rawItems = Array.isArray(payload?.data) ? payload.data : []
      const seen = new Set()
      const tracks = []
      for (const item of rawItems) {
        const mapped = mapAudiusTrack(item)
        if (!mapped || seen.has(mapped.id)) continue
        seen.add(mapped.id)
        tracks.push(mapped)
      }

      return normalizeProviderSearchResult(AUDIUS_PROVIDER_ID, {
        query: trimmed,
        tracks,
        total: tracks.length,
        hasMore: tracks.length === limit,
      })
    },

    async createPlaybackHandoff(request) {
      const validated = createPlaybackHandoffRequest(
        provider,
        request?.trackRef ?? request,
        {
          mode: request?.mode ?? 'external-app',
          startPositionSeconds: request?.startPositionSeconds ?? 0,
        },
      )

      const trackId = validated.trackRef.id
      const isStreamMode = validated.mode === 'licensed-stream'
      const handoff = Object.freeze({
        accepted: true,
        providerId: AUDIUS_PROVIDER_ID,
        trackId,
        mode: validated.mode,
        status: 'ready',
        externalUrl: buildAudiusExternalUrl(trackId),
        ...(isStreamMode
          ? {
            endpoint: `${apiBaseUrl}/tracks/${encodeURIComponent(trackId)}/stream?app_name=${encodeURIComponent(appName)}`,
          }
          : {}),
        controls: Object.freeze({
          play: isStreamMode,
          pause: isStreamMode,
          seek: isStreamMode,
          stop: isStreamMode,
        }),
      })
      assertNoSecrets(handoff)
      return handoff
    },
  }

  return assertStreamingProvider(provider)
}

module.exports = {
  AUDIUS_API_BASE_URL,
  AUDIUS_PROVIDER_ID,
  AUDIUS_WEB_BASE_URL,
  createAudiusProviderAdapter,
  mapAudiusTrack,
}
