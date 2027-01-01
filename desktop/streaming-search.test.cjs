/* global AbortController, setImmediate */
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
const {
  createSearchCoordinator,
  deduplicateTracksByIdentity,
  searchProviders,
} = require('../src/streaming/search.cjs')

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
      playbackHandoff: false,
    },
    availability: { status: 'available' },
    search: async (query) => ({ providerId: id, query, tracks: [], total: 0, hasMore: false }),
    ...overrides,
  }
}

test('M10.2: concurrent provider searches run in parallel and integrate with local search', async () => {
  const registry = new StreamingProviderRegistry()
  const started = []
  const alphaDeferred = makeDeferred()
  const betaDeferred = makeDeferred()

  registry.register(makeProvider('alpha', {
    search: async (query) => {
      started.push('alpha')
      await alphaDeferred.promise
      return {
        providerId: 'alpha',
        query,
        tracks: [{ id: 'shared-1', title: 'Horizon', artists: ['Artist A'], durationSeconds: 200 }],
      }
    },
  }))
  registry.register(makeProvider('beta', {
    search: async (query) => {
      started.push('beta')
      await betaDeferred.promise
      return {
        providerId: 'beta',
        query,
        tracks: [{ id: 'shared-1', title: 'Horizon', artists: ['Artist B'], durationSeconds: 185 }],
      }
    },
  }))

  const localTracks = [
    {
      id: 'shared-1',
      sourceId: 'local-library',
      title: 'Horizon',
      artists: [{ id: 'local-artist-1', name: 'Local Artist' }],
      durationMs: 210000,
    },
  ]

  const promise = searchProviders({
    query: 'horizon',
    streamingRegistry: registry,
    localTracks,
  })

  // Both providers should start before either deferred resolves.
  await new Promise((r) => setImmediate(r))
  assert.deepEqual(started.sort(), ['alpha', 'beta'])

  alphaDeferred.resolve()
  betaDeferred.resolve()

  const result = await promise
  assert.equal(result.state, 'populated')
  assert.equal(result.hasErrors, false)
  assert.equal(result.cancelled, false)
  // Same raw id and same title across 3 sources must remain 3 distinct tracks.
  assert.equal(result.tracks.length, 3)
  assert.deepEqual(
    result.tracks.map((t) => t.sourceId).sort(),
    ['alpha', 'beta', 'local-library'],
  )
})

test('M10.2: isolates provider failures and prevents secret leakage', async () => {
  const registry = new StreamingProviderRegistry()
  registry.register(makeProvider('healthy', {
    search: async (query) => ({
      providerId: 'healthy',
      query,
      tracks: [{ id: 't1', title: 'Skyline', artists: ['Artist One'], durationSeconds: 180 }],
    }),
  }))
  registry.register(makeProvider('failing', {
    search: async () => {
      throw new Error('upstream failed with Bearer super-secret-token')
    },
  }))
  registry.register(makeProvider('leaky', {
    search: async (query) => ({
      providerId: 'leaky',
      query,
      accessToken: 'should-never-surface',
      tracks: [],
    }),
  }))

  const result = await searchProviders({ query: 'skyline', streamingRegistry: registry })
  assert.equal(result.state, 'partial')
  assert.equal(result.hasErrors, true)
  assert.equal(result.tracks.length, 1)
  assert.equal(result.tracks[0].sourceId, 'healthy')

  const failingOutcome = result.providers.find((p) => p.providerId === 'failing')
  assert.equal(failingOutcome.status, 'failed')
  assert.equal(failingOutcome.error.code, 'provider-unavailable')
  assert.equal(failingOutcome.error.message.includes('super-secret-token'), false)

  const leakyOutcome = result.providers.find((p) => p.providerId === 'leaky')
  assert.equal(leakyOutcome.status, 'failed')
  assert.equal(JSON.stringify(leakyOutcome).includes('should-never-surface'), false)
})

test('M10.2: handles empty, loading, unavailable, unsupported-region, and all-failed states', async () => {
  const registry = new StreamingProviderRegistry()

  // Empty query short-circuits without calling providers
  let called = false
  registry.register(makeProvider('p1', {
    search: async () => {
      called = true
      return { providerId: 'p1', query: '', tracks: [] }
    },
  }))
  const emptyQuery = await searchProviders({ query: '   ', streamingRegistry: registry })
  assert.equal(emptyQuery.state, 'empty')
  assert.equal(called, false)

  // Unavailable + unsupported-region + non-search provider
  const unavailRegistry = new StreamingProviderRegistry()
  unavailRegistry.register(makeProvider('geo', {
    supportedRegions: ['US'],
  }))
  unavailRegistry.register(makeProvider('offline', {
    availability: { status: 'unavailable', error: createStreamingError('provider-unavailable') },
  }))
  unavailRegistry.register(makeProvider('no-search', {
    capabilities: {
      browseTracks: false,
      browseAlbums: false,
      browseArtists: false,
      browsePlaylists: false,
      search: false,
      playbackHandoff: false,
    },
    search: undefined,
  }))
  const unavailResult = await searchProviders({ query: 'jazz', streamingRegistry: unavailRegistry, regionCode: 'JP' })
  assert.equal(unavailResult.state, 'unavailable')
  assert.equal(unavailResult.providers.find((p) => p.providerId === 'geo').status, 'unsupported-region')
  assert.equal(unavailResult.providers.find((p) => p.providerId === 'offline').status, 'unavailable')
  assert.equal(unavailResult.providers.find((p) => p.providerId === 'no-search').status, 'unavailable')

  // All failed
  const failedRegistry = new StreamingProviderRegistry()
  failedRegistry.register(makeProvider('bad', {
    availability: { status: 'failed', error: createStreamingError('network') },
  }))
  const failedResult = await searchProviders({ query: 'jazz', streamingRegistry: failedRegistry })
  assert.equal(failedResult.state, 'failed')
  assert.equal(failedResult.hasErrors, true)

  // Loading provider
  const loadingRegistry = new StreamingProviderRegistry()
  loadingRegistry.register(makeProvider('booting', {
    availability: { status: 'loading' },
  }))
  const loadingResult = await searchProviders({ query: 'jazz', streamingRegistry: loadingRegistry })
  assert.equal(loadingResult.state, 'loading')
})

test('M10.2: deduplicates duplicates within a source without merging distinct sources', async () => {
  const mixed = [
    { sourceId: 'alpha', id: '1', title: 'Same Title' },
    { sourceId: 'alpha', id: '1', title: 'Same Title Duplicate' },
    { sourceId: 'beta', id: '1', title: 'Same Title' },
    { sourceId: 'alpha', id: '2', title: 'Same Title' },
  ]
  const deduped = deduplicateTracksByIdentity(mixed)
  assert.equal(deduped.length, 3)
  assert.deepEqual(
    deduped.map((t) => `${t.sourceId}:${t.id}`),
    ['alpha:1', 'beta:1', 'alpha:2'],
  )
})

test('M10.2: supports AbortSignal cancellation and SearchCoordinator stale-search protection', async () => {
  const registry = new StreamingProviderRegistry()
  const slowDeferred = makeDeferred()
  const fastDeferred = makeDeferred()

  registry.register(makeProvider('dynamic', {
    search: async (query) => {
      if (query === 'slow') {
        await slowDeferred.promise
        return {
          providerId: 'dynamic',
          query,
          tracks: [{ id: 'slow-1', title: 'Slow Result', artists: ['Artist'], durationSeconds: 100 }],
        }
      }
      await fastDeferred.promise
      return {
        providerId: 'dynamic',
        query,
        tracks: [{ id: 'fast-1', title: 'Fast Result', artists: ['Artist'], durationSeconds: 120 }],
      }
    },
  }))

  // Pre-aborted signal
  const aborted = new AbortController()
  aborted.abort()
  const abortedResult = await searchProviders({ query: 'test', streamingRegistry: registry, signal: aborted.signal })
  assert.equal(abortedResult.state, 'cancelled')
  assert.equal(abortedResult.cancelled, true)

  // Stale-search protection via coordinator
  const cache = createMetadataCache()
  const coordinator = createSearchCoordinator({ streamingRegistry: registry, metadataCache: cache })
  const seenStates = []
  const unsubscribe = coordinator.subscribe((s) => seenStates.push(`${s.state}:${s.query}`))

  const pSlow = coordinator.search('slow')
  const pFast = coordinator.search('fast')

  fastDeferred.resolve()
  const rFast = await pFast
  assert.equal(rFast.stale, false)
  assert.equal(rFast.state, 'populated')
  assert.equal(rFast.tracks[0].title, 'Fast Result')

  slowDeferred.resolve()
  const rSlow = await pSlow
  assert.equal(rSlow.stale, true)
  assert.equal(rSlow.cancelled, true)
  // Latest committed state must still be 'fast'
  assert.equal(coordinator.getState().query, 'fast')
  assert.equal(coordinator.getState().tracks[0].title, 'Fast Result')
  assert.equal(cache.getStats().size >= 1, true)

  coordinator.cancel()
  assert.equal(coordinator.getState().state, 'cancelled')
  assert.equal(coordinator.invalidateProvider('dynamic'), 1)
  unsubscribe()
  assert.equal(seenStates.includes('loading:slow'), true)
  assert.equal(seenStates.includes('populated:fast'), true)
})

test('M10.2: per-provider timeout isolates hung providers', async () => {
  const registry = new StreamingProviderRegistry()
  registry.register(makeProvider('fast', {
    search: async (query) => ({
      providerId: 'fast',
      query,
      tracks: [{ id: 'f1', title: 'Quick', artists: ['A'], durationSeconds: 90 }],
    }),
  }))
  registry.register(makeProvider('hung', {
    search: async () => new Promise(() => {}),
  }))

  const result = await searchProviders({
    query: 'quick',
    streamingRegistry: registry,
    timeoutMs: 25,
  })
  assert.equal(result.state, 'partial')
  assert.equal(result.tracks.length, 1)
  assert.equal(result.providers.find((p) => p.providerId === 'hung').status, 'failed')
  assert.equal(result.providers.find((p) => p.providerId === 'hung').error.code, 'network')
})

test('M10.2: src/streaming modules remain platform-neutral and avoid eval', () => {
  const dir = path.join(ROOT, 'src/streaming')
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.cjs'))) {
    const code = fs.readFileSync(path.join(dir, file), 'utf8')
    assert.doesNotMatch(code, /require\(['"](node:|electron)/)
    assert.doesNotMatch(code, /\beval\s*\(|new Function\s*\(/)
  }
})
