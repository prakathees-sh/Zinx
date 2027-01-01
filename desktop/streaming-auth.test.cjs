const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const {
  PROVIDER_AUTH_STATES,
  assertCredentialStorageAdapter,
  createAuthError,
  createAuthLifecycleManager,
  createInMemoryCredentialStorage,
  redactSecrets,
  toContractAuthSnapshot,
  validateRequiredScopes,
} = require('../src/streaming/auth.cjs')

const ROOT = path.join(__dirname, '..')

test('M10.5: honest credential storage reports non-persistent and unencrypted for in-memory fallback', () => {
  const storage = createInMemoryCredentialStorage()
  assert.equal(assertCredentialStorageAdapter(storage), storage)
  assert.equal(storage.kind, 'in-memory')
  assert.equal(storage.isPersistent, false)
  assert.equal(storage.isEncrypted, false)

  assert.throws(() => assertCredentialStorageAdapter({
    kind: 'fake',
    isPersistent: 'yes',
    isEncrypted: false,
    get: async () => null,
    set: async () => {},
    delete: async () => false,
  }), /boolean isPersistent/)
})

test('M10.5: manages full auth lifecycle, expiry, refresh, revocation, and renderer-safe snapshots', async () => {
  let clock = 1000
  const events = []
  const manager = createAuthLifecycleManager({
    now: () => clock,
    expiryBufferMs: 100,
  })

  manager.registerAdapter({
    providerId: 'alpha',
    requiredScopes: ['catalog:read', 'playback:handoff'],
    connect: async () => ({
      accountLabel: 'user@example.com',
      expiresAt: 2000,
      scopes: ['catalog:read', 'playback:handoff'],
      credentials: { accessToken: 'top-secret-access', refreshToken: 'top-secret-refresh' },
    }),
    refresh: async (stored) => {
      assert.equal(stored.credentials.refreshToken, 'top-secret-refresh')
      return {
        accountLabel: 'user@example.com',
        expiresAt: 5000,
        scopes: ['catalog:read', 'playback:handoff'],
        credentials: { accessToken: 'new-secret-access', refreshToken: 'new-secret-refresh' },
      }
    },
    disconnect: async () => {},
  })

  const unsubscribe = manager.subscribe((snapshot) => {
    events.push(snapshot.status)
    // Renderer-safe snapshots must never contain raw tokens
    const json = JSON.stringify(snapshot)
    assert.equal(json.includes('top-secret'), false)
    assert.equal(json.includes('new-secret'), false)
  })

  assert.equal(manager.getSnapshot('alpha').status, 'disconnected')
  const connected = await manager.connect('alpha')
  assert.equal(connected.status, 'connected')
  assert.equal(connected.hasSession, true)
  assert.equal(connected.hasRequiredScopes, true)
  assert.equal(toContractAuthSnapshot(connected).status, 'authenticated')

  // Expiry check respects buffer
  clock = 1950
  const expired = manager.checkExpiry('alpha')
  assert.equal(expired.status, 'expired')
  assert.equal(expired.hasSession, false)

  // Refresh succeeds and restores connected state
  const refreshed = await manager.refresh('alpha')
  assert.equal(refreshed.status, 'connected')
  assert.equal(refreshed.expiresAt, 5000)

  // Revocation clears stored credentials
  const revoked = await manager.markRevoked('alpha')
  assert.equal(revoked.status, 'revoked')
  assert.equal(revoked.hasSession, false)
  assert.equal(revoked.error.code, 'credentials-revoked')

  // Disconnect resets to disconnected
  const disconnected = await manager.disconnect('alpha')
  assert.equal(disconnected.status, 'disconnected')

  unsubscribe()
  assert.deepEqual(PROVIDER_AUTH_STATES.includes('refreshing'), true)
  assert.equal(events.includes('connecting'), true)
  assert.equal(events.includes('refreshing'), true)
})

test('M10.5: validates required scopes, handles revoked/failed refresh, and isolates providers', async () => {
  const manager = createAuthLifecycleManager()

  manager.registerAdapter({
    providerId: 'good-provider',
    requiredScopes: ['catalog:read'],
    connect: async () => ({
      accountLabel: 'good',
      scopes: ['catalog:read'],
      credentials: { accessToken: 'good-token' },
    }),
    disconnect: async () => {},
  })

  manager.registerAdapter({
    providerId: 'bad-scope',
    requiredScopes: ['catalog:read', 'playback:handoff'],
    connect: async () => ({
      accountLabel: 'partial',
      scopes: ['catalog:read'],
      credentials: { accessToken: 'partial-token' },
    }),
    disconnect: async () => {},
  })

  manager.registerAdapter({
    providerId: 'revoking-provider',
    connect: async () => ({
      accountLabel: 'user',
      scopes: [],
      credentials: { accessToken: 'old' },
    }),
    refresh: async () => {
      throw createAuthError('credentials-revoked', false)
    },
    disconnect: async () => {},
  })

  const scopeCheck = validateRequiredScopes(['catalog:read'], ['catalog:read', 'playback:handoff'])
  assert.equal(scopeCheck.valid, false)
  assert.deepEqual(scopeCheck.missing, ['playback:handoff'])

  const good = await manager.connect('good-provider')
  assert.equal(good.status, 'connected')

  const badScope = await manager.connect('bad-scope')
  assert.equal(badScope.status, 'failed')
  assert.equal(badScope.error.code, 'invalid-scopes')

  await manager.connect('revoking-provider')
  const rev = await manager.refresh('revoking-provider')
  assert.equal(rev.status, 'revoked')

  // Healthy provider remains completely unaffected
  assert.equal(manager.getSnapshot('good-provider').status, 'connected')
})

test('M10.5: redactSecrets strips nested tokens and handles circular references', () => {
  const payload = {
    providerId: 'alpha',
    accessToken: 'secret-1',
    nested: {
      refresh_token: 'secret-2',
      authorization: 'Bearer secret-3',
      safe: 'keep-me',
    },
  }
  payload.self = payload
  const redacted = redactSecrets(payload)
  assert.equal(redacted.accessToken, '[REDACTED]')
  assert.equal(redacted.nested.refresh_token, '[REDACTED]')
  assert.equal(redacted.nested.authorization, '[REDACTED]')
  assert.equal(redacted.nested.safe, 'keep-me')
  assert.equal(redacted.self, '[Circular]')
})

test('M10.4 & M10.5: src/streaming modules remain strictly platform-neutral', () => {
  const dir = path.join(ROOT, 'src/streaming')
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.cjs'))) {
    const code = fs.readFileSync(path.join(dir, file), 'utf8')
    assert.doesNotMatch(code, /require\(['"](node:|electron)/)
    assert.doesNotMatch(code, /\beval\s*\(|new Function\s*\(/)
  }
})
