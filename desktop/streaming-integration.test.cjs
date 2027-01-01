/* global AbortController */
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const {
  STREAMING_CONTRACT_VERSION,
  createStreamingError,
} = require('../src/streaming/contract.cjs')
const { StreamingProviderRegistry } = require('../src/streaming/registry.cjs')
const { createMetadataCache } = require('../src/streaming/metadata.cjs')
const { createSearchCoordinator } = require('../src/streaming/search.cjs')
const {
  createAuthError,
  createAuthLifecycleManager,
  redactSecrets,
} = require('../src/streaming/auth.cjs')
const { createProviderPlaybackCoordinator } = require('../src/streaming/playback.cjs')
const {
  NORMALIZED_ERROR_CATEGORIES,
  computeRetryDelayMs,
  createCircuitBreaker,
  createProviderResilienceManager,
  executeWithRetry,
  normalizeProviderError,
  parseRetryAfterMs,
} = require('../src/streaming/resilience.cjs')
const { getTrackIdentityKey } = require('../src/library/rendererIdentity.cjs')

const ROOT = path.join(__dirname, '..')

function makeDeferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function makeProvider(id, overrides = {}) {
  return {
    contractVersion: STREAMING_CONTRACT_VERSION,
    id,
    name: `Provider ${id}`,
    kind: 'authorized-service',
    adapterId: `${id}-adapter`,
    capabilities: {
      browseTracks: false,
      browseAlbums: false,
      browseArtists: false,
      browsePlaylists: false,
      search: true,
      playbackHandoff: true,
    },
    availability: { status: 'available' },
    search: async (query) => ({
      providerId: id,
      query,
      tracks: [
        {
          id: 'shared-track',
          title: 'Starlight',
          artists: [`Artist ${id}`],
          durationSeconds: 200,
          artworkUrl: `https://cdn.example.com/${id}/cover.jpg`,
        },
      ],
      total: 1,
      hasMore: false,
    }),
    createPlaybackHandoff: async (request) => ({
      accepted: true,
      request,
      status: 'ready',
      controls: { play: true, pause: true, seek: true, stop: true },
    }),
    ...overrides,
  }
}

test('M10.6: normalizes errors across all 11 categories and strips credentials from context', () => {
  assert.equal(NORMALIZED_ERROR_CATEGORIES.length, 11)

  const cases = [
    [{ status: 401, message: 'Bearer secret-token' }, 'authentication', false],
    [{ status: 403, message: 'forbidden' }, 'authorization', false],
    [{ status: 408 }, 'timeout', true],
    [{ status: 429, headers: { 'retry-after': '2' } }, 'rate-limited', true],
    [{ status: 503 }, 'unavailable', true],
    [{ status: 404 }, 'unavailable', false],
    [new TypeError('bad json shape'), 'invalid-response', false],
    [Object.assign(new Error('aborted'), { name: 'AbortError' }), 'cancelled', false],
    [createStreamingError('unsupported-region'), 'unsupported-region', false],
    [createStreamingError('capability-unsupported'), 'unsupported-capability', false],
    [createStreamingError('network'), 'network', true],
    [createAuthError('credentials-revoked', false), 'authentication', false],
    [new Error('mystery failure with apiKey=XYZ'), 'internal', false],
  ]

  for (const [input, expectedCategory, expectedRetryable] of cases) {
    const normalized = normalizeProviderError(input, { providerId: 'alpha', now: () => 1234 })
    assert.equal(normalized.category, expectedCategory)
    assert.equal(normalized.retryable, expectedRetryable)
    assert.equal(normalized.providerId, 'alpha')
    assert.equal(normalized.message.includes('secret-token'), false)
    assert.equal(normalized.message.includes('XYZ'), false)
    assert.equal(Object.isFrozen(normalized), true)
    // Renderer-safe JSON serialization round-trip
    assert.equal(JSON.parse(JSON.stringify(normalized)).category, expectedCategory)
  }

  assert.equal(parseRetryAfterMs('3'), 3000)
  assert.equal(parseRetryAfterMs(1500), 1500)
  assert.equal(parseRetryAfterMs('invalid'), null)
})

test('M10.6: bounded retry uses backoff, jitter, Retry-After, and skips non-retryable errors', async () => {
  const recordedDelays = []
  let calls = 0

  const result = await executeWithRetry(
    async () => {
      calls += 1
      if (calls < 3) {
        const err = new Error('rate limited')
        err.status = 429
        err.retryAfter = '0.5'
        throw err
      }
      return 'ok'
    },
    {
      providerId: 'alpha',
      maxRetries: 3,
      baseDelayMs: 100,
      maxDelayMs: 2000,
      jitterRatio: 0.2,
      random: () => 0.5,
      sleep: async (ms) => {
        recordedDelays.push(ms)
      },
    },
  )

  assert.equal(result.ok, true)
  assert.equal(result.value, 'ok')
  assert.equal(result.attempts, 3)
  assert.deepEqual(recordedDelays, [500, 500])

  // Non-retryable authentication error must NEVER be retried
  let authCalls = 0
  const authResult = await executeWithRetry(
    async () => {
      authCalls += 1
      const err = new Error('unauthorized')
      err.status = 401
      throw err
    },
    { providerId: 'alpha', maxRetries: 4, sleep: async () => {} },
  )
  assert.equal(authResult.ok, false)
  assert.equal(authResult.error.category, 'authentication')
  assert.equal(authCalls, 1)

  // Cancellation during retry wait stops immediately
  const controller = new AbortController()
  const cancelResult = await executeWithRetry(
    async () => {
      const err = new Error('network down')
      err.code = 'ECONNRESET'
      throw err
    },
    {
      providerId: 'alpha',
      maxRetries: 3,
      signal: controller.signal,
      sleep: async () => {
        controller.abort()
        throw Object.assign(new Error('aborted'), { name: 'AbortError' })
      },
    },
  )
  assert.equal(cancelResult.cancelled, true)
  assert.equal(cancelResult.error.category, 'cancelled')
  assert.equal(computeRetryDelayMs({ attempt: 2, baseDelayMs: 100, maxDelayMs: 1000, random: () => 0.5 }), 400)
})

test('M10.6: circuit breaker and resilience manager isolate providers and recover cleanly', async () => {
  let clock = 1000
  const manager = createProviderResilienceManager({
    failureThreshold: 2,
    openDurationMs: 5000,
    halfOpenSuccessThreshold: 1,
    now: () => clock,
  })

  // Provider alpha hits 2 failures -> open / unavailable
  const failOp = async () => {
    const err = new Error('service down')
    err.status = 503
    throw err
  }
  const f1 = await manager.execute('alpha', failOp, { maxRetries: 0 })
  assert.equal(f1.ok, false)
  assert.equal(manager.getProviderSnapshot('alpha').availability, 'degraded')

  const f2 = await manager.execute('alpha', failOp, { maxRetries: 0 })
  assert.equal(f2.ok, false)
  assert.equal(manager.getProviderSnapshot('alpha').circuitState, 'open')
  assert.equal(manager.getProviderSnapshot('alpha').availability, 'unavailable')

  // While open, alpha rejects immediately without calling operation (prevents retry storms)
  let alphaCalls = 0
  const rejected = await manager.execute('alpha', async () => {
    alphaCalls += 1
    return 'never'
  })
  assert.equal(rejected.circuitRejected, true)
  assert.equal(alphaCalls, 0)

  // Healthy provider beta is completely unaffected
  const betaOk = await manager.execute('beta', async () => 'beta-data')
  assert.equal(betaOk.ok, true)
  assert.equal(betaOk.value, 'beta-data')
  assert.equal(manager.getProviderSnapshot('beta').availability, 'available')

  // Advance clock -> half-open / recovering -> success closes breaker
  clock = 7000
  assert.equal(manager.getProviderSnapshot('alpha').circuitState, 'half-open')
  assert.equal(manager.getProviderSnapshot('alpha').availability, 'recovering')

  const recovered = await manager.execute('alpha', async () => 'back-online')
  assert.equal(recovered.ok, true)
  assert.equal(manager.getProviderSnapshot('alpha').circuitState, 'closed')
  assert.equal(manager.getProviderSnapshot('alpha').availability, 'available')

  // Stale async response cannot overwrite newer reset state
  const deferred = makeDeferred()
  const stalePromise = manager.execute('alpha', () => deferred.promise, { maxRetries: 0 })
  manager.invalidateProvider('alpha')
  deferred.reject(new Error('late stale failure'))
  const staleResult = await stalePromise
  assert.equal(staleResult.stale, true)
  assert.equal(manager.getProviderSnapshot('alpha').availability, 'available')

  // Diagnostic snapshot is frozen and renderer-safe
  const diagnostics = manager.getDiagnosticSnapshot()
  assert.equal(Object.isFrozen(diagnostics), true)
  assert.equal(diagnostics.providers.length, 2)
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(diagnostics)))

  // Direct circuit breaker unit check
  const breaker = createCircuitBreaker({ providerId: 'gamma', failureThreshold: 1, openDurationMs: 100, now: () => clock })
  assert.equal(breaker.canExecute(), true)
  breaker.recordFailure(normalizeProviderError({ status: 503 }))
  assert.equal(breaker.canExecute(), false)
})

test('M10.7: end-to-end integration across registry, auth, search, metadata cache, queue, playback, and local fallback', async () => {
  const registry = new StreamingProviderRegistry()
  const authManager = createAuthLifecycleManager()
  const metadataCache = createMetadataCache()
  const resilience = createProviderResilienceManager({ failureThreshold: 2, openDurationMs: 5000 })

  registry.register(makeProvider('alpha', { requiresAuthForPlayback: true }))
  registry.register(makeProvider('beta', {
    search: async () => {
      throw new Error('upstream crash Bearer leaky-token')
    },
  }))

  authManager.registerAdapter({
    providerId: 'alpha',
    requiredScopes: ['catalog:read', 'playback:handoff'],
    connect: async () => ({
      accountLabel: 'user@example.com',
      scopes: ['catalog:read', 'playback:handoff'],
      credentials: { accessToken: 'alpha-secret-token', refreshToken: 'alpha-refresh' },
    }),
    disconnect: async () => {},
  })

  const localTrack = {
    sourceId: 'local-library',
    id: 'shared-track',
    title: 'Starlight',
    artists: [{ id: 'local-a1', name: 'Local Artist' }],
    durationMs: 210000,
  }

  const localEvents = []
  const coordinator = createProviderPlaybackCoordinator({
    streamingRegistry: registry,
    authManager,
    localPlayback: {
      load: (t) => localEvents.push(`load:${t.sourceId}:${t.id}`),
      play: () => localEvents.push('play'),
      pause: () => localEvents.push('pause'),
      stop: () => localEvents.push('stop'),
    },
  })

  // 1. Concurrent search returns alpha + local while isolating beta's failure
  const searchCoordinator = createSearchCoordinator({
    streamingRegistry: registry,
    metadataCache,
    localTracks: [localTrack],
  })
  const searchResult = await searchCoordinator.search('starlight')
  assert.equal(searchResult.state, 'partial')
  assert.equal(searchResult.tracks.length, 2)
  assert.equal(JSON.stringify(searchResult).includes('leaky-token'), false)

  // 2. Identity preserved through queue with identical raw IDs across sources
  coordinator.setQueue(searchResult.tracks)
  assert.equal(coordinator.getQueue().items.length, 2)

  // 3. Online playback gated on auth, local playback always works even when beta fails
  const localOutcome = await coordinator.playTrack(localTrack)
  assert.equal(localOutcome.accepted, true)
  assert.deepEqual(localEvents, ['load:local-library:shared-track', 'play'])

  const alphaTrack = searchResult.tracks.find((t) => t.sourceId === 'alpha')
  assert.notEqual(getTrackIdentityKey(alphaTrack), getTrackIdentityKey(localTrack))

  const beforeAuth = await coordinator.playTrack(alphaTrack)
  assert.equal(beforeAuth.accepted, false)
  assert.equal(beforeAuth.error.code, 'authentication-required')

  await authManager.connect('alpha')
  const afterAuth = await coordinator.playTrack(alphaTrack)
  assert.equal(afterAuth.accepted, true)
  assert.equal(coordinator.getState().activeTrackKey, getTrackIdentityKey(alphaTrack))

  // 4. Verify zero secret leakage across snapshots & diagnostics
  const combinedSnapshot = JSON.stringify({
    auth: authManager.listSnapshots(),
    playback: coordinator.getState(),
    diagnostics: resilience.getDiagnosticSnapshot(),
    redacted: redactSecrets({ accessToken: 'nope', cookie: 'sid=1', safe: 'yes' }),
  })
  assert.equal(combinedSnapshot.includes('alpha-secret-token'), false)
  assert.equal(combinedSnapshot.includes('alpha-refresh'), false)
  assert.equal(combinedSnapshot.includes('leaky-token'), false)
  assert.equal(combinedSnapshot.includes('sid=1'), false)

  coordinator.dispose()
})

test('M10.7: architecture & security boundaries hold for src/streaming/ and Electron preload', () => {
  const streamingDir = path.join(ROOT, 'src/streaming')
  for (const file of fs.readdirSync(streamingDir).filter((name) => name.endsWith('.cjs'))) {
    const code = fs.readFileSync(path.join(streamingDir, file), 'utf8')
    assert.doesNotMatch(code, /require\(['"](node:|electron)/, `Disallowed import in ${file}`)
    assert.doesNotMatch(code, /from\s+['"](node:|electron)/, `Disallowed ESM import in ${file}`)
    assert.doesNotMatch(code, /\beval\s*\(|new Function\s*\(/, `Disallowed dynamic execution in ${file}`)
    assert.doesNotMatch(code, /window\.zinx|ipcRenderer|contextBridge/, `Disallowed privileged desktop API in ${file}`)
  }

  // Ensure Electron main keeps contextIsolation/nodeIntegration/sandbox intact
  const mainCode = fs.readFileSync(path.join(ROOT, 'desktop/main.cjs'), 'utf8')
  assert.match(mainCode, /contextIsolation:\s*true/)
  assert.match(mainCode, /nodeIntegration:\s*false/)
  assert.match(mainCode, /sandbox:\s*true/)
})
