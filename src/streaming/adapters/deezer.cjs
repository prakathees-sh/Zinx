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

const DEEZER_PROVIDER_ID = 'deezer'
const DEEZER_API_BASE_URL = 'https://api.deezer.com'
const DEEZER_WEB_BASE_URL = 'https://www.deezer.com'
const DEEZER_EMBED_BASE_URL = 'https://widget.deezer.com/widget/dark/track'

function mapDeezerTrack(raw) {
  if (!raw || typeof raw !== 'object' || raw.id === undefined || raw.id === null) {
    return null
  }
  const id = String(raw.id)
  if (!isValidEntityId(id)) return null

  const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : 'Untitled Track'
  const artistName = typeof raw.artist?.name === 'string' && raw.artist.name.trim()
    ? raw.artist.name.trim()
    : 'Unknown Artist'
  const albumTitle = typeof raw.album?.title === 'string' && raw.album.title.trim()
    ? raw.album.title.trim()
    : null
  const durationSeconds = typeof raw.duration === 'number' && Number.isFinite(raw.duration) && raw.duration >= 0
    ? raw.duration
    : 0
  const artworkUrl =
    normalizeArtworkUrl(raw.album?.cover_big) ??
    normalizeArtworkUrl(raw.album?.cover_medium) ??
    normalizeArtworkUrl(raw.album?.cover) ??
    null
  const isAvailable = raw.readable !== false

  return {
    id,
    title,
    artists: [artistName],
    album: albumTitle,
    durationSeconds,
    artworkUrl,
    isExplicit: Boolean(raw.explicit_lyrics),
    isAvailable,
    unavailableReason: isAvailable ? undefined : 'region-restricted',
  }
}

/**
 * Creates a platform-neutral adapter for the official Deezer public catalog API.
 * Respects Deezer terms: no audio caching or stream extraction. Playback handoff
 * uses official-embed or external-app links only (full playback requires Deezer SDK + OAuth).
 */
function createDeezerProviderAdapter(options = {}) {
  const apiBaseUrl = typeof options.apiBaseUrl === 'string' && options.apiBaseUrl.startsWith('https://')
    ? options.apiBaseUrl.replace(/\/+$/, '')
    : DEEZER_API_BASE_URL
  const getFetch = () => options.fetchImpl ?? (typeof fetch === 'function' ? fetch : null)

  const provider = {
    contractVersion: STREAMING_CONTRACT_VERSION,
    id: DEEZER_PROVIDER_ID,
    name: 'Deezer',
    kind: 'authorized-service',
    adapterId: 'deezer-official-catalog',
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
        return normalizeProviderSearchResult(DEEZER_PROVIDER_ID, {
          query: '',
          tracks: [],
          total: 0,
          hasMore: false,
        })
      }

      const limit = Number.isInteger(searchOptions.limit) && searchOptions.limit > 0 && searchOptions.limit <= 50
        ? searchOptions.limit
        : 25
      const index = Number.isInteger(searchOptions.offset) && searchOptions.offset >= 0
        ? searchOptions.offset
        : 0

      const params = new URLSearchParams({
        q: trimmed,
        limit: String(limit),
        index: String(index),
      })

      let response
      try {
        response = await fetchFn(`${apiBaseUrl}/search?${params.toString()}`, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: searchOptions.signal,
        })
      } catch (error) {
        if (error?.name === 'AbortError') throw error
        throw createStreamingError('network', true)
      }

      if (!response?.ok) {
        const normalized = normalizeProviderError(
          { status: response?.status ?? 503 },
          { providerId: DEEZER_PROVIDER_ID },
        )
        if (normalized.category === 'rate-limited') throw createStreamingError('rate-limited', true)
        throw createStreamingError('provider-unavailable', normalized.retryable)
      }

      const payload = await response.json()
      const rawItems = Array.isArray(payload?.data) ? payload.data : []
      const seen = new Set()
      const tracks = []
      for (const item of rawItems) {
        const mapped = mapDeezerTrack(item)
        if (!mapped || seen.has(mapped.id)) continue
        seen.add(mapped.id)
        tracks.push(mapped)
      }

      const total = typeof payload?.total === 'number' && Number.isInteger(payload.total) && payload.total >= tracks.length
        ? payload.total
        : tracks.length

      return normalizeProviderSearchResult(DEEZER_PROVIDER_ID, {
        query: trimmed,
        tracks,
        total,
        hasMore: Boolean(payload?.next),
      })
    },

    async createPlaybackHandoff(request) {
      const mode = request?.mode ?? 'external-app'
      if (mode === 'licensed-stream') {
        return Object.freeze({
          accepted: false,
          providerId: DEEZER_PROVIDER_ID,
          error: createStreamingError('capability-unsupported', false),
        })
      }

      const validated = createPlaybackHandoffRequest(
        provider,
        request?.trackRef ?? request,
        {
          mode,
          startPositionSeconds: request?.startPositionSeconds ?? 0,
        },
      )

      const trackId = encodeURIComponent(validated.trackRef.id)
      const handoff = Object.freeze({
        accepted: true,
        providerId: DEEZER_PROVIDER_ID,
        trackId: validated.trackRef.id,
        mode: validated.mode,
        status: 'ready',
        externalUrl: `${DEEZER_WEB_BASE_URL}/track/${trackId}`,
        ...(validated.mode === 'official-embed'
          ? { embedUrl: `${DEEZER_EMBED_BASE_URL}/${trackId}` }
          : {}),
        controls: Object.freeze({
          play: false,
          pause: false,
          seek: false,
          stop: false,
        }),
      })
      assertNoSecrets(handoff)
      return handoff
    },
  }

  return assertStreamingProvider(provider)
}

module.exports = {
  DEEZER_API_BASE_URL,
  DEEZER_EMBED_BASE_URL,
  DEEZER_PROVIDER_ID,
  DEEZER_WEB_BASE_URL,
  createDeezerProviderAdapter,
  mapDeezerTrack,
}
