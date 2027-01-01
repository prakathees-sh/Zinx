/* global Buffer, AbortController, URL, URLSearchParams */
const test = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const { mkdtemp, readFile, rm } = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { createPkcePair, listenForOAuthCallback, validateOAuthCallback } = require('./oauth.cjs')
const { createSpotifyAuthAdapter, createAudiusAuthAdapter } = require('./provider-auth.cjs')
const { createAuthLifecycleManager } = require('../src/streaming/auth.cjs')
const { createEncryptedCredentialStorage } = require('./credential-storage.cjs')

test('PKCE uses a 43 character verifier and S256 base64url challenge', () => {
  const pkce = createPkcePair(() => Buffer.alloc(32, 7))
  assert.equal(pkce.verifier.length, 43)
  assert.equal(pkce.method, 'S256')
  assert.equal(pkce.challenge, createHash('sha256').update(pkce.verifier).digest('base64url'))
  assert.equal(/[+/=]/.test(pkce.challenge), false)
})

test('OAuth callback validates exact loopback route, unique state, code and cancellation', () => {
  const expected = { redirectUri: 'http://127.0.0.1:43821/oauth/callback', state: 'known-state' }
  assert.deepEqual(validateOAuthCallback('/oauth/callback?code=once&state=known-state', expected), { ok: true, code: 'once' })
  assert.equal(validateOAuthCallback('/oauth/callback?code=once&state=other', expected).error, 'invalid-state')
  assert.equal(validateOAuthCallback('/oauth/callback?code=once&state=known-state&state=known-state', expected).error, 'invalid-state')
  assert.equal(validateOAuthCallback('/wrong?code=once&state=known-state', expected).error, 'malformed-callback')
  assert.equal(validateOAuthCallback('/oauth/callback?error=access_denied&state=known-state', expected).error, 'cancelled')
  assert.equal(validateOAuthCallback('/oauth/callback?code=a&code=b&state=known-state', expected).error, 'malformed-callback')
})

test('loopback callback listener cancels without accepting a callback', async () => {
  const controller = new AbortController()
  controller.abort()
  const cancelled = listenForOAuthCallback({ redirectUri: 'http://127.0.0.1:43821/oauth/callback', state: 'cancel-state', signal: controller.signal })
  await assert.rejects(cancelled.ready, (error) => error.code === 'cancelled')
  controller.abort()
  await assert.rejects(cancelled.promise, (error) => error.code === 'cancelled')
})

test('Spotify PKCE adapter validates OAuth callback before exchanging and refreshes tokens', async () => {
  const calls = []
  const adapter = createSpotifyAuthAdapter({
    clientId: 'spotify-app-id', redirectUri: 'http://127.0.0.1:43821/oauth/callback',
    openExternal: async (url) => { calls.push({ authorization: new URL(url) }) },
    listen: ({ state }) => ({ ready: Promise.resolve(), promise: Promise.resolve((calls.push({ state }), 'auth-code')), cancel() {} }),
    fetchImpl: async (url, init) => {
      calls.push({ url, init })
      if (url === 'https://accounts.spotify.com/api/token') return { ok: true, status: 200, json: async () => ({ access_token: 'access-value', refresh_token: 'refresh-value', expires_in: 3600, scope: 'user-read-private' }) }
      return { ok: true, status: 200, json: async () => ({ display_name: 'Listener' }) }
    },
    now: () => 10_000,
  })
  const result = await adapter.connect()
  assert.equal(result.accountLabel, 'Listener')
  assert.equal(result.expiresAt, 3_610_000)
  const authorize = calls.find((entry) => entry.authorization)?.authorization
  assert.equal(authorize.searchParams.get('client_id'), 'spotify-app-id')
  assert.equal(authorize.searchParams.get('state'), calls.find((entry) => entry.state)?.state)
  assert.equal(authorize.searchParams.get('code_challenge_method'), 'S256')
  const exchange = calls.find((entry) => entry.url === 'https://accounts.spotify.com/api/token')
  assert.equal(new URLSearchParams(exchange.init.body).get('code_verifier').length >= 43, true)
  await adapter.refresh({ credentials: { refreshToken: 'refresh-value' }, scopes: ['user-read-private'] })
  assert.equal(calls.filter((entry) => entry.url === 'https://accounts.spotify.com/api/token').length, 2)
})

test('Audius adapter uses documented PKCE query and token endpoints', async () => {
  const calls = []
  const adapter = createAudiusAuthAdapter({
    apiKey: 'registered-audius-key', redirectUri: 'http://127.0.0.1:43821/oauth/callback',
    openExternal: async (url) => calls.push({ authorization: new URL(url) }),
    listen: () => ({ ready: Promise.resolve(), promise: Promise.resolve('audius-code'), cancel() {} }),
    fetchImpl: async (url, init) => {
      calls.push({ url, init })
      if (url === 'https://api.audius.co/v1/oauth/token') return { ok: true, status: 200, json: async () => ({ access_token: 'access', refresh_token: 'refresh', expires_in: 1800 }) }
      return { ok: true, status: 200, json: async () => ({ data: { name: 'Audius listener' } }) }
    },
  })
  const result = await adapter.connect()
  assert.equal(result.accountLabel, 'Audius listener')
  const authorize = calls.find((entry) => entry.authorization).authorization
  assert.equal(authorize.hostname, 'api.audius.co')
  assert.equal(authorize.pathname, '/v1/oauth/authorize')
  assert.equal(authorize.searchParams.get('api_key'), 'registered-audius-key')
  assert.equal(authorize.searchParams.get('response_mode'), 'query')
  const token = calls.find((entry) => entry.url === 'https://api.audius.co/v1/oauth/token')
  assert.equal(JSON.parse(token.init.body).grant_type, 'authorization_code')
})

test('encrypted credential storage keeps provider records isolated and refuses unavailable encryption', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'zinx-auth-'))
  const filePath = path.join(root, 'credentials.enc')
  const safeStorage = {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: (value) => Buffer.from(value.split('').reverse().join('')),
    decryptString: (value) => Buffer.from(value).toString().split('').reverse().join(''),
  }
  try {
    const storage = createEncryptedCredentialStorage({ safeStorage, filePath })
    await storage.set('spotify', { providerId: 'spotify', credentials: { accessToken: 'private-access' } })
    await storage.set('audius', { providerId: 'audius', credentials: { accessToken: 'other-private' } })
    assert.equal((await storage.get('spotify')).credentials.accessToken, 'private-access')
    assert.equal((await storage.get('audius')).credentials.accessToken, 'other-private')
    assert.equal((await readFile(filePath, 'utf8')).includes('private-access'), false)
    assert.equal(storage.isEncrypted, true)
    await storage.delete('spotify')
    assert.equal(await storage.get('spotify'), null)
    assert.equal((await storage.get('audius')).credentials.accessToken, 'other-private')
    const unavailable = createEncryptedCredentialStorage({ safeStorage: { ...safeStorage, isEncryptionAvailable: () => false }, filePath })
    assert.equal(unavailable.isEncrypted, false)
    await assert.rejects(unavailable.set('spotify', {}), /unavailable/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('account manager restores, refreshes, disconnects, marks revoked, and isolates provider failures', async () => {
  const values = new Map()
  const storage = { kind: 'test-encrypted', isPersistent: true, isEncrypted: true,
    async get(id) { return values.get(id) ?? null }, async set(id, value) { values.set(id, value) }, async delete(id) { return values.delete(id) } }
  let now = 100
  let revokedWith = null
  const manager = createAuthLifecycleManager({ storage, now: () => now, expiryBufferMs: 10 })
  manager.registerAdapter({ providerId: 'spotify', requiredScopes: ['read'], connect: async () => ({ accountLabel: 'S', scopes: ['read'], expiresAt: 1100, credentials: { accessToken: 's-access', refreshToken: 's-refresh' } }), refresh: async () => ({ accountLabel: 'S', scopes: ['read'], expiresAt: 2100, credentials: { accessToken: 's-new', refreshToken: 's-refresh' } }), disconnect: async ({ storedCredentials }) => { revokedWith = storedCredentials.refreshToken } })
  manager.registerAdapter({ providerId: 'audius', requiredScopes: ['read'], connect: async () => { throw Object.assign(new Error('bad token'), { code: 'credentials-revoked' }) }, disconnect: async () => {} })
  await manager.connect('spotify')
  now = 1200
  assert.equal(await manager.getAccessToken('spotify'), 's-new')
  assert.equal(manager.getSnapshot('spotify').status, 'connected')
  assert.equal((await manager.disconnect('spotify')).status, 'disconnected')
  assert.equal(revokedWith, 's-refresh')
  assert.equal((await manager.connect('audius')).status, 'revoked')
  assert.equal(manager.getSnapshot('spotify').status, 'disconnected')
})
