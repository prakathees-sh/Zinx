/* global URL, URLSearchParams */
const crypto = module.require('node:crypto')
const { createPkcePair, listenForOAuthCallback } = module.require('./oauth.cjs')

const SPOTIFY_AUTHORIZATION_URL = 'https://accounts.spotify.com/authorize'
const SPOTIFY_TOKEN_URL = 'https://accounts.spotify.com/api/token'
const SPOTIFY_PROFILE_URL = 'https://api.spotify.com/v1/me'
const AUDIUS_AUTHORIZATION_URL = 'https://api.audius.co/v1/oauth/authorize'
const AUDIUS_TOKEN_URL = 'https://api.audius.co/v1/oauth/token'
const AUDIUS_PROFILE_URL = 'https://api.audius.co/v1/me'
const AUDIUS_REVOKE_URL = 'https://api.audius.co/v1/oauth/revoke'
const DEFAULT_REDIRECT_URI = 'http://127.0.0.1:43821/oauth/callback'

function safeText(value, fallback) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 80) : fallback
}

function parseScopes(value) {
  return typeof value === 'string' ? [...new Set(value.split(/\s+/).filter(Boolean))] : []
}

async function requestJson(fetchImpl, url, options) {
  const response = await fetchImpl(url, options)
  let payload = null
  try { payload = await response.json() } catch { /* handled below */ }
  if (response.status === 401 || payload?.error === 'invalid_grant') {
    const error = new Error('Provider credentials were rejected')
    error.code = 'credentials-revoked'
    throw error
  }
  if (!response.ok || !payload || typeof payload !== 'object' || Array.isArray(payload)) {
    const error = new Error('Provider request failed')
    error.code = 'connection-failed'
    throw error
  }
  return payload
}

function makeTokenResult(token, accountLabel, now, previousRefreshToken = null) {
  if (typeof token.access_token !== 'string' || !token.access_token || (token.expires_in !== undefined && (!Number.isFinite(token.expires_in) || token.expires_in <= 0))) {
    throw Object.assign(new Error('Invalid token response'), { code: 'connection-failed' })
  }
  const refreshToken = typeof token.refresh_token === 'string' && token.refresh_token
    ? token.refresh_token
    : previousRefreshToken
  return {
    accountLabel,
    expiresAt: Number.isFinite(token.expires_in) ? now() + token.expires_in * 1000 : null,
    scopes: parseScopes(token.scope),
    credentials: { accessToken: token.access_token, refreshToken },
  }
}

function createOAuthAdapter({ providerId, clientId, redirectUri, authorizationUrl, openExternal, requiredScopes, buildAuthorizeParams, exchangeCode, readProfile, refreshToken, revoke, now = Date.now, listen = listenForOAuthCallback }) {
  return Object.freeze({
    providerId,
    requiredScopes,
    async connect({ signal } = {}) {
      if (typeof clientId !== 'string' || !clientId.trim()) throw Object.assign(new Error('Provider app is not configured'), { code: 'connection-failed' })
      const state = crypto.randomBytes(32).toString('base64url')
      const pkce = createPkcePair()
      const callback = listen({ redirectUri, state, signal })
      void callback.promise.catch(() => {})
      await callback.ready
      const authorize = new URL(authorizationUrl)
      for (const [key, value] of Object.entries(buildAuthorizeParams({ clientId: clientId.trim(), state, pkce, redirectUri }))) authorize.searchParams.set(key, value)
      try {
        await openExternal(authorize.href)
        const code = await callback.promise
        const token = await exchangeCode({ code, pkce, redirectUri, clientId: clientId.trim() })
        const profile = await readProfile(token.access_token)
        const result = makeTokenResult(token, profile, now)
        if (!result.credentials.refreshToken) throw Object.assign(new Error('Provider did not issue a refresh token'), { code: 'connection-failed' })
        if (result.scopes.length === 0 && requiredScopes.length > 0) result.scopes = [...requiredScopes]
        return result
      } finally {
        callback.cancel()
      }
    },
    async refresh(stored) {
      const refresh = stored?.credentials?.refreshToken
      if (typeof refresh !== 'string' || !refresh) throw Object.assign(new Error('Refresh credential is missing'), { code: 'credentials-revoked' })
      const token = await refreshToken({ refresh, clientId: clientId.trim() })
      const profile = await readProfile(token.access_token)
      const result = makeTokenResult(token, profile, now, refresh)
      if (!result.scopes.length) result.scopes = [...(stored.scopes ?? requiredScopes)]
      return result
    },
    async disconnect({ storedCredentials } = {}) {
      const refresh = storedCredentials?.refreshToken
      if (typeof revoke === 'function' && typeof refresh === 'string' && refresh) {
        try { await revoke({ refresh, clientId: clientId.trim() }) } catch { /* local deletion remains authoritative */ }
      }
    },
  })
}

async function spotifyToken(fetchImpl, body) {
  return requestJson(fetchImpl, SPOTIFY_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(body).toString(),
  })
}

function createSpotifyAuthAdapter(options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch
  const clientId = options.clientId ?? process.env.ZINX_SPOTIFY_CLIENT_ID
  const redirectUri = options.redirectUri ?? process.env.ZINX_SPOTIFY_REDIRECT_URI ?? DEFAULT_REDIRECT_URI
  return createOAuthAdapter({
    providerId: 'spotify', clientId, redirectUri, authorizationUrl: SPOTIFY_AUTHORIZATION_URL,
    fetchImpl, openExternal: options.openExternal, requiredScopes: ['user-read-private'], now: options.now, listen: options.listen,
    buildAuthorizeParams: ({ clientId: appId, state, pkce, redirectUri: callback }) => ({ client_id: appId, response_type: 'code', redirect_uri: callback, state, scope: 'user-read-private', code_challenge_method: 'S256', code_challenge: pkce.challenge }),
    exchangeCode: ({ code, pkce, redirectUri: callback, clientId: appId }) => spotifyToken(fetchImpl, { grant_type: 'authorization_code', code, redirect_uri: callback, client_id: appId, code_verifier: pkce.verifier }),
    readProfile: async (accessToken) => {
      const profile = await requestJson(fetchImpl, SPOTIFY_PROFILE_URL, { headers: { Authorization: `Bearer ${accessToken}` } })
      return safeText(profile.display_name ?? profile.id, 'Spotify account')
    },
    refreshToken: ({ refresh, clientId: appId }) => spotifyToken(fetchImpl, { grant_type: 'refresh_token', refresh_token: refresh, client_id: appId }),
  })
}

function createAudiusAuthAdapter(options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch
  const clientId = options.apiKey ?? process.env.ZINX_AUDIUS_API_KEY
  const redirectUri = options.redirectUri ?? process.env.ZINX_AUDIUS_REDIRECT_URI ?? DEFAULT_REDIRECT_URI
  const tokenRequest = (payload) => requestJson(fetchImpl, AUDIUS_TOKEN_URL, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(payload),
  })
  return createOAuthAdapter({
    providerId: 'audius', clientId, redirectUri, authorizationUrl: AUDIUS_AUTHORIZATION_URL,
    fetchImpl, openExternal: options.openExternal, requiredScopes: ['read'], now: options.now, listen: options.listen,
    buildAuthorizeParams: ({ clientId: appId, state, pkce, redirectUri: callback }) => ({ response_type: 'code', scope: 'read', api_key: appId, redirect_uri: callback, response_mode: 'query', state, code_challenge: pkce.challenge, code_challenge_method: 'S256' }),
    exchangeCode: ({ code, pkce, redirectUri: callback, clientId: appId }) => tokenRequest({ grant_type: 'authorization_code', code, code_verifier: pkce.verifier, client_id: appId, redirect_uri: callback }),
    readProfile: async (accessToken) => {
      const profile = await requestJson(fetchImpl, AUDIUS_PROFILE_URL, { headers: { Authorization: `Bearer ${accessToken}` } })
      return safeText(profile.data?.name ?? profile.data?.handle, 'Audius account')
    },
    refreshToken: ({ refresh, clientId: appId }) => tokenRequest({ grant_type: 'refresh_token', refresh_token: refresh, client_id: appId }),
    revoke: ({ refresh, clientId: appId }) => fetchImpl(AUDIUS_REVOKE_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: refresh, client_id: appId }),
    }),
  })
}

function createDeezerAuthAdapterBoundary() {
  return Object.freeze({
    providerId: 'deezer', requiredScopes: Object.freeze([]),
    async connect() { throw Object.assign(new Error('Deezer account OAuth is not configured for safe desktop use'), { code: 'connection-failed' }) },
    async disconnect() {},
  })
}

module.exports = { DEFAULT_REDIRECT_URI, createAudiusAuthAdapter, createDeezerAuthAdapterBoundary, createSpotifyAuthAdapter }
