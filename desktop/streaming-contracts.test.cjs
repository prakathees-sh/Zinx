const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const {
  STREAMING_CONTRACT_VERSION,
  assertNoSecrets,
  assertStreamingProvider,
  createPlaybackHandoffRequest,
  createProviderAuthSnapshot,
  createStreamingError,
  evaluateProviderRegionAvailability,
  normalizeProviderSearchResult,
  normalizeProviderTrack,
} = require('../src/streaming/contract.cjs')
const { StreamingProviderRegistry } = require('../src/streaming/registry.cjs')
const { MusicSourceRegistry } = require('../src/music-sources/registry.cjs')

const ROOT = path.join(__dirname, '..')

function makeProvider(overrides = {}) {
  return {
    contractVersion: STREAMING_CONTRACT_VERSION,
    id: 'provider-alpha',
    name: 'Provider Alpha',
    kind: 'authorized-service',
    adapterId: 'alpha-official-adapter',
    capabilities: {
      browseTracks: true,
      browseAlbums: false,
      browseArtists: false,
      browsePlaylists: false,
      search: true,
      playbackHandoff: true,
    },
    availability: { status: 'available' },
    supportedRegions: ['US', 'GB', 'IN'],
    requiresAuthForPlayback: true,
    authState: createProviderAuthSnapshot({
      providerId: 'provider-alpha',
      status: 'authenticated',
      accountLabel: 'user@example.com',
      scopes: ['catalog:read', 'playback:handoff'],
    }),
    listTracks: async () => [],
    search: async (query) => ({ providerId: 'provider-alpha', query, tracks: [], total: 0, hasMore: false }),
    createPlaybackHandoff: async (request) => ({ accepted: true, request }),
    ...overrides,
  }
}

test('M10.1: assertStreamingProvider validates contract and rejects metadata/capability mismatches', () => {
  const valid = makeProvider()
  assert.equal(assertStreamingProvider(valid), valid)

  // Missing method for declared capability
  assert.throws(() => assertStreamingProvider(makeProvider({ listTracks: undefined })), /listTracks/)
  // Present method for undeclared capability
  assert.throws(() => assertStreamingProvider(makeProvider({ listAlbums: async () => [] })), /listAlbums/)
  // Wrong contractVersion or kind
  assert.throws(() => assertStreamingProvider(makeProvider({ contractVersion: 2 })), /contractVersion/)
  assert.throws(() => assertStreamingProvider(makeProvider({ kind: 'local' })), /authorized-service/)
  // Forbidden properties
  assert.throws(() => assertStreamingProvider(makeProvider({ getPlayableUrl: () => 'https://example.com' })), /Forbidden/)
  assert.throws(() => assertStreamingProvider(makeProvider({ extractStream: () => null })), /Forbidden/)
  assert.throws(() => assertStreamingProvider(makeProvider({ bypassAds: true })), /Forbidden/)
  // Secret credential leak rejection
  assert.throws(() => assertStreamingProvider(makeProvider({ accessToken: 'secret-token' })), /Sensitive credential/)
  // Invalid region code
  assert.throws(() => assertStreamingProvider(makeProvider({ supportedRegions: ['usa'] })), /ISO-3166/)
  // Failed / unsupported-region requires user-safe error
  assert.throws(() => assertStreamingProvider(makeProvider({ availability: { status: 'unsupported-region' } })), /requires a user-safe error/)
})

test('M10.1: auth snapshots never expose tokens or secrets to renderer', () => {
  const snapshot = createProviderAuthSnapshot({
    providerId: 'provider-alpha',
    status: 'authenticated',
    accountLabel: 'Listener',
    expiresAt: 1700000000000,
    scopes: ['library:read', 'library:read'],
  })
  assert.equal(snapshot.hasSession, true)
  assert.deepEqual(snapshot.scopes, ['library:read'])
  assert.equal(Object.isFrozen(snapshot), true)

  for (const badField of ['accessToken', 'refresh_token', 'clientSecret', 'apiKey', 'password', 'authorization']) {
    assert.throws(() => assertNoSecrets({ [badField]: 'leaky' }), /Sensitive credential/)
    assert.throws(() => createProviderAuthSnapshot({
      providerId: 'provider-alpha',
      status: 'authenticated',
      [badField]: 'leaky',
    }), /Sensitive credential/)
  }
})

test('M10.1: normalized tracks and search results preserve source-qualified identity and isolate providers', () => {
  const trackA = normalizeProviderTrack('provider-alpha', {
    id: 'shared-track-1',
    title: 'Horizon',
    artists: ['Artist A'],
    album: 'Album A',
    durationSeconds: 215,
    artworkUrl: 'https://cdn.example.com/art.jpg',
  })
  const trackB = normalizeProviderTrack('provider-beta', {
    id: 'shared-track-1',
    title: 'Horizon (Beta)',
    artists: ['Artist B'],
    durationSeconds: 180,
    isAvailable: false,
    unavailableReason: 'region-restricted',
  })

  assert.notEqual(trackA.identityKey, trackB.identityKey)
  assert.equal(trackA.sourceId, 'provider-alpha')
  assert.equal(trackB.sourceId, 'provider-beta')
  assert.equal(trackB.unavailableReason, 'region-restricted')

  // Reject unsafe artwork URL schemes
  assert.throws(() => normalizeProviderTrack('provider-alpha', {
    id: 'bad-art',
    title: 'Bad Art',
    artists: ['Artist'],
    durationSeconds: 100,
    artworkUrl: 'javascript:alert(1)',
  }), /https/)

  const search = normalizeProviderSearchResult('provider-alpha', {
    query: 'horizon',
    tracks: [{ id: 't1', title: 'Horizon', artists: ['Artist A'], durationSeconds: 200 }],
    total: 5,
    hasMore: true,
  })
  assert.equal(search.providerId, 'provider-alpha')
  assert.equal(search.total, 5)
  assert.equal(search.hasMore, true)

  // Duplicate track id inside search results rejected
  assert.throws(() => normalizeProviderSearchResult('provider-alpha', {
    query: 'dup',
    tracks: [
      { id: 't1', title: 'One', artists: ['A'], durationSeconds: 10 },
      { id: 't1', title: 'Two', artists: ['B'], durationSeconds: 20 },
    ],
  }), /Duplicate track id/)
})

test('M10.1: region availability and playback handoff enforce compatibility, availability, and auth', () => {
  const provider = makeProvider()
  assert.equal(evaluateProviderRegionAvailability(provider, 'US').available, true)
  const blocked = evaluateProviderRegionAvailability(provider, 'JP')
  assert.equal(blocked.available, false)
  assert.equal(blocked.status, 'unsupported-region')
  assert.equal(blocked.error.code, 'unsupported-region')

  const handoff = createPlaybackHandoffRequest(provider, { sourceId: 'provider-alpha', id: 'track-42' }, {
    mode: 'official-embed',
    startPositionSeconds: 15,
    requestedAt: 1700000000000,
  })
  assert.equal(handoff.providerId, 'provider-alpha')
  assert.equal(handoff.mode, 'official-embed')
  assert.equal(handoff.startPositionSeconds, 15)

  // Cross-provider track ref rejected
  assert.throws(() => createPlaybackHandoffRequest(provider, { sourceId: 'provider-beta', id: 'track-42' }))

  // Signed-out provider blocked when requiresAuthForPlayback is true
  const signedOut = makeProvider({
    authState: createProviderAuthSnapshot({ providerId: 'provider-alpha', status: 'signed-out' }),
  })
  assert.throws(() => createPlaybackHandoffRequest(signedOut, { sourceId: 'provider-alpha', id: 'track-42' }), /Sign in/)

  // Unavailable provider blocked
  const unavailable = makeProvider({
    availability: { status: 'unavailable', error: createStreamingError('provider-unavailable') },
  })
  assert.throws(() => createPlaybackHandoffRequest(unavailable, { sourceId: 'provider-alpha', id: 'track-42' }), /unavailable/)
})

test('M10.1: registry and MusicSource adapter reuse existing ZINX abstractions cleanly', () => {
  const streamingRegistry = new StreamingProviderRegistry()
  const provider = makeProvider()
  streamingRegistry.register(provider)

  assert.equal(streamingRegistry.has('provider-alpha'), true)
  assert.throws(() => streamingRegistry.register(provider), /already registered/)
  assert.equal(streamingRegistry.evaluateAvailability('provider-alpha', 'GB').available, true)
  assert.equal(streamingRegistry.evaluateAvailability('provider-alpha', 'FR').status, 'unsupported-region')

  const sourceRegistry = new MusicSourceRegistry()
  for (const source of streamingRegistry.toMusicSources()) {
    sourceRegistry.register(source)
  }
  assert.equal(sourceRegistry.has('provider-alpha'), true)
  assert.equal(sourceRegistry.get('provider-alpha').kind, 'authorized-service')

  // Platform-neutral check: no Node, Electron, or eval imports in src/streaming/
  const dir = path.join(ROOT, 'src/streaming')
  for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.cjs'))) {
    const code = fs.readFileSync(path.join(dir, file), 'utf8')
    assert.doesNotMatch(code, /require\(['"](node:|electron)/)
    assert.doesNotMatch(code, /\beval\s*\(|new Function\s*\(/)
  }
})
