/* global module, URLSearchParams, fetch */
const { isValidEntityId } = module.require('../../library/sourceIdentity.cjs')
const {
  STREAMING_CONTRACT_VERSION,
  assertNoSecrets,
  assertStreamingProvider,
  createPlaybackHandoffRequest,
  createStreamingError,
  isValidRegionCode,
  normalizeProviderSearchResult,
} = module.require('../contract.cjs')
const { normalizeArtworkUrl } = module.require('../metadata.cjs')
const { normalizeProviderError } = module.require('../resilience.cjs')

const SPOTIFY_PROVIDER_ID = 'spotify'
const SPOTIFY_API_BASE_URL = 'https://api.spotify.com/v1'
const SPOTIFY_WEB_BASE_URL = 'https://open.spotify.com'
const SPOTIFY_REQUIRED_PLAYBACK_SCOPES = Object.freeze([
  'streaming',
  'user-read-private',
  'user-modify-playback-state',
])

function mapSpotifyTrack(raw) {
  if (!raw || typeof raw !== 'object' || !isValidEntityId(String(raw.id ?? ''))) {
    return null
  }
  const id = String(raw.id)
  const title = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : 'Untitled Track'
  const artists = Array.isArray(raw.artists)
    ? raw.artists
      .map((a) => (typeof a?.name === 'string' && a.name.trim() ? a.name.trim() : null))
      .filter(Boolean)
    : []
  const albumTitle = typeof raw.album?.name === 'string' && raw.album.name.trim()
    ? raw.album.name.trim()
    : null
  const durationSeconds = typeof raw.duration_ms === 'number' && Number.isFinite(raw.duration_ms) && raw.duration_ms >= 0
    ? raw.duration_ms / 1000
    : 0
  const images = Array.isArray(raw.album?.images) ? raw.album.images : []
  const artworkUrl = images
    .map((img) => normalizeArtworkUrl(img?.url))
    .find(Boolean) ?? null
  const isAvailable = raw.is_playable !== false

  return {
    id,
    title,
    artists: artists.length > 0 ? artists : ['Unknown Artist'],
    album: albumTitle,
    durationSeconds,
    artworkUrl,
    isExplicit: Boolean(raw.explicit),
    isAvailable,
    unavailableReason: isAvailable ? undefined : 'region-restricted',
  }
}

/**
 * Creates a platform-neutral adapter for the official Spotify Web API v1.
 * Requires caller-supplied OAuth access token provider (getAccessToken) which stays
 * strictly inside the closure and is never exposed to renderer snapshots.
 * Playback handoff uses official-embed, external-app, or Web Playback SDK URI handoff.
 */
function createSpotifyProviderAdapter(options = {}) {
  const apiBaseUrl = typeof options.apiBaseUrl === 'string' && options.apiBaseUrl.startsWith('https://')
    ? options.apiBaseUrl.replace(/\/+$/, '')
    : SPOTIFY_API_BASE_URL
  const getFetch = () => options.fetchImpl ?? (typeof fetch === 'function' ? fetch : null)
  const readAccessToken = typeof options.getAccessToken === 'function' ? options.getAccessToken : null
  const defaultMarket = isValidRegionCode(options.market) ? options.market : undefined

  const provider = {
    contractVersion: STREAMING_CONTRACT_VERSION,
    id: SPOTIFY_PROVIDER_ID,
    name: 'Spotify',
    kind: 'authorized-service',
    adapterId: 'spotify-official-v1',
    capabilities: Object.freeze({
      browseTracks: false,
      browseAlbums: false,
      browseArtists: false,
      browsePlaylists: false,
      search: true,
      playbackHandoff: true,
    }),
    availability: Object.freeze({ status: 'available' }),
    requiresAuthForPlayback: true,
    ...(options.authState ? { authState: options.authState } : {}),

    async search(query, searchOptions = {}) {
      const fetchFn = getFetch()
      if (typeof fetchFn !== 'function') {
        throw createStreamingError('provider-unavailable', false)
      }
      const token = readAccessToken ? await readAccessToken() : null
      if (typeof token !== 'string' || !token.trim()) {
        throw createStreamingError('authentication-required', false)
      }

      const trimmed = typeof query === 'string' ? query.trim() : ''
      if (!trimmed) {
        return normalizeProviderSearchResult(SPOTIFY_PROVIDER_ID, {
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
        q: trimmed,
        type: 'track',
        limit: String(limit),
        offset: String(offset),
      })
      const market = isValidRegionCode(searchOptions.market) ? searchOptions.market : defaultMarket
      if (market) {
        params.set('market', market)
      }

      let response
      try {
        response = await fetchFn(`${apiBaseUrl}/search?${params.toString()}`, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${token.trim()}`,
          },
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
          { providerId: SPOTIFY_PROVIDER_ID },
        )
        if (normalized.category === 'authentication' || normalized.category === 'authorization') {
          throw createStreamingError('authentication-required', false)
        }
        if (normalized.category === 'rate-limited') {
          throw createStreamingError('rate-limited', true)
        }
        throw createStreamingError('provider-unavailable', normalized.retryable)
      }

      const payload = await response.json()
      const rawItems = Array.isArray(payload?.tracks?.items) ? payload.tracks.items : []
      const seen = new Set()
      const tracks = []
      for (const item of rawItems) {
        const mapped = mapSpotifyTrack(item)
        if (!mapped || seen.has(mapped.id)) continue
        seen.add(mapped.id)
        tracks.push(mapped)
      }

      const total = typeof payload?.tracks?.total === 'number' && Number.isInteger(payload.tracks.total) && payload.tracks.total >= tracks.length
        ? payload.tracks.total
        : tracks.length

      return normalizeProviderSearchResult(SPOTIFY_PROVIDER_ID, {
        query: trimmed,
        tracks,
        total,
        hasMore: Boolean(payload?.tracks?.next),
      })
    },

    async createPlaybackHandoff(request) {
      const validated = createPlaybackHandoffRequest(
        provider,
        request?.trackRef ?? request,
        {
          mode: request?.mode ?? 'official-embed',
          startPositionSeconds: request?.startPositionSeconds ?? 0,
        },
      )

      const trackId = encodeURIComponent(validated.trackRef.id)
      const spotifyUri = `spotify:track:${validated.trackRef.id}`
      const handoff = Object.freeze({
        accepted: true,
        providerId: SPOTIFY_PROVIDER_ID,
        trackId: validated.trackRef.id,
        mode: validated.mode,
        status: 'ready',
        externalUrl: `${SPOTIFY_WEB_BASE_URL}/track/${trackId}`,
        ...(validated.mode === 'official-embed'
          ? { embedUrl: `${SPOTIFY_WEB_BASE_URL}/embed/track/${trackId}` }
          : {}),
        ...(validated.mode === 'licensed-stream'
          ? { spotifyUri, requiredScopes: SPOTIFY_REQUIRED_PLAYBACK_SCOPES }
          : {}),
        controls: Object.freeze({
          play: validated.mode === 'licensed-stream',
          pause: validated.mode === 'licensed-stream',
          seek: validated.mode === 'licensed-stream',
          stop: validated.mode === 'licensed-stream',
        }),
      })
      assertNoSecrets(handoff)
      return handoff
    },
  }

  return assertStreamingProvider(provider)
}

module.exports = {
  SPOTIFY_API_BASE_URL,
  SPOTIFY_PROVIDER_ID,
  SPOTIFY_REQUIRED_PLAYBACK_SCOPES,
  SPOTIFY_WEB_BASE_URL,
  createSpotifyProviderAdapter,
  mapSpotifyTrack,
}
