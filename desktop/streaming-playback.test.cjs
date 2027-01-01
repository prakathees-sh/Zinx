const test = require('node:test')
const assert = require('node:assert/strict')

const { STREAMING_CONTRACT_VERSION, createStreamingError } = require('../src/streaming/contract.cjs')
const { StreamingProviderRegistry } = require('../src/streaming/registry.cjs')
const { createAuthLifecycleManager } = require('../src/streaming/auth.cjs')
const { createProviderPlaybackCoordinator } = require('../src/streaming/playback.cjs')
const { getTrackIdentityKey } = require('../src/library/rendererIdentity.cjs')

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
      search: false,
      playbackHandoff: true,
    },
    availability: { status: 'available' },
    createPlaybackHandoff: async (request) => ({
      accepted: true,
      request,
      status: 'ready',
      controls: { play: true, pause: true, seek: false, stop: true },
    }),
    ...overrides,
  }
}

function makeTrack(sourceId, id, title = 'Song') {
  return {
    sourceId,
    id,
    title,
    artists: [{ id: `${sourceId}-artist-1`, name: 'Artist' }],
    durationMs: 180000,
  }
}

test('M10.4: supports official-embed, external-app, and licensed-stream handoff modes and enforces controls', async () => {
  const registry = new StreamingProviderRegistry()
  const receivedModes = []
  const handleCalls = []

  registry.register(makeProvider('alpha', {
    createPlaybackHandoff: async (request) => {
      receivedModes.push(request.mode)
      return {
        accepted: true,
        status: request.mode === 'licensed-stream' ? 'playing' : 'ready',
        controls: request.mode === 'external-app'
          ? { play: false, pause: false, seek: false, stop: false }
          : { play: true, pause: true, seek: true, stop: true },
        handle: {
          play: () => handleCalls.push('play'),
          pause: () => handleCalls.push('pause'),
          seek: (pos) => handleCalls.push(`seek:${pos}`),
          stop: () => handleCalls.push('stop'),
        },
      }
    },
  }))

  const coordinator = createProviderPlaybackCoordinator({ streamingRegistry: registry })
  const track = makeTrack('alpha', 'track-1', 'Horizon')

  // official-embed
  const r1 = await coordinator.playTrack(track, { mode: 'official-embed' })
  assert.equal(r1.accepted, true)
  assert.equal(coordinator.getState().status, 'ready')
  assert.equal(coordinator.getState().mode, 'official-embed')
  assert.equal(coordinator.play().ok, true)
  assert.equal(coordinator.getState().status, 'playing')
  assert.equal(coordinator.seek(42).ok, true)
  assert.equal(coordinator.getState().positionSeconds, 42)
  assert.equal(coordinator.pause().ok, true)
  assert.equal(coordinator.getState().status, 'paused')

  // external-app without controls
  const r2 = await coordinator.playTrack(track, { mode: 'external-app' })
  assert.equal(r2.accepted, true)
  assert.equal(coordinator.getState().mode, 'external-app')
  const blockedPause = coordinator.pause()
  assert.equal(blockedPause.ok, false)
  assert.equal(blockedPause.error.code, 'capability-unsupported')

  // licensed-stream
  const r3 = await coordinator.playTrack(track, { mode: 'licensed-stream' })
  assert.equal(r3.accepted, true)
  assert.equal(coordinator.getState().status, 'playing')
  assert.deepEqual(receivedModes, ['official-embed', 'external-app', 'licensed-stream'])
  assert.deepEqual(handleCalls, ['play', 'seek:42', 'pause'])
})

test('M10.4: preserves source-qualified identity across queue and cross-provider collisions', async () => {
  const registry = new StreamingProviderRegistry()
  registry.register(makeProvider('alpha'))
  registry.register(makeProvider('beta'))

  const localCalls = []
  const coordinator = createProviderPlaybackCoordinator({
    streamingRegistry: registry,
    localPlayback: {
      load: (track, pos) => localCalls.push({ action: 'load', key: getTrackIdentityKey(track), pos }),
      play: () => localCalls.push({ action: 'play' }),
      pause: () => localCalls.push({ action: 'pause' }),
      seek: (pos) => localCalls.push({ action: 'seek', pos }),
      stop: () => localCalls.push({ action: 'stop' }),
    },
  })

  const localTrack = makeTrack('local-library', 'shared-1', 'Echo')
  const alphaTrack = makeTrack('alpha', 'shared-1', 'Echo')
  const betaTrack = makeTrack('beta', 'shared-1', 'Echo')

  coordinator.setQueue([localTrack, alphaTrack, betaTrack])
  assert.equal(coordinator.getQueue().items.length, 3)

  // Local playback preserved
  const rLocal = await coordinator.playTrack(localTrack, { startPositionSeconds: 10 })
  assert.equal(rLocal.accepted, true)
  assert.equal(coordinator.getState().status, 'playing')
  assert.equal(coordinator.getState().sourceId, 'local-library')
  assert.equal(localCalls[0].pos, 10)

  // Advance queue to alpha then beta — identical raw IDs remain distinct
  await coordinator.next()
  assert.equal(coordinator.getState().sourceId, 'alpha')
  assert.equal(coordinator.getState().activeTrackKey, getTrackIdentityKey(alphaTrack))

  await coordinator.next()
  assert.equal(coordinator.getState().sourceId, 'beta')
  assert.equal(coordinator.getState().activeTrackKey, getTrackIdentityKey(betaTrack))
})

test('M10.4: enforces capabilities, region availability, and M10.5 auth state before handoff', async () => {
  const registry = new StreamingProviderRegistry()
  registry.register(makeProvider('no-handoff', {
    capabilities: {
      browseTracks: false,
      browseAlbums: false,
      browseArtists: false,
      browsePlaylists: false,
      search: false,
      playbackHandoff: false,
    },
    createPlaybackHandoff: undefined,
  }))
  registry.register(makeProvider('geo', { supportedRegions: ['US'] }))
  registry.register(makeProvider('auth-gated', { requiresAuthForPlayback: true }))

  const authManager = createAuthLifecycleManager()
  authManager.registerAdapter({
    providerId: 'auth-gated',
    requiredScopes: ['playback:handoff'],
    connect: async () => ({
      accountLabel: 'listener@example.com',
      scopes: ['playback:handoff'],
      credentials: { accessToken: 'secret-token' },
    }),
    disconnect: async () => {},
  })

  const coordinator = createProviderPlaybackCoordinator({
    streamingRegistry: registry,
    authManager,
    regionCode: 'JP',
  })

  const unsupported = await coordinator.playTrack(makeTrack('no-handoff', '1'))
  assert.equal(unsupported.accepted, false)
  assert.equal(unsupported.error.code, 'capability-unsupported')
  assert.equal(coordinator.getState().status, 'unavailable')

  const geoBlocked = await coordinator.playTrack(makeTrack('geo', '1'))
  assert.equal(geoBlocked.accepted, false)
  assert.equal(geoBlocked.error.code, 'unsupported-region')
  assert.equal(coordinator.getState().status, 'unavailable')

  // Signed-out auth-gated provider rejected before handoff
  const signedOut = await coordinator.playTrack(makeTrack('auth-gated', '1'))
  assert.equal(signedOut.accepted, false)
  assert.equal(signedOut.error.code, 'authentication-required')

  // Once connected via M10.5 auth manager, handoff succeeds
  await authManager.connect('auth-gated')
  const connected = await coordinator.playTrack(makeTrack('auth-gated', '1'))
  assert.equal(connected.accepted, true)
  assert.equal(coordinator.getState().status, 'ready')
})

test('M10.4: prevents duplicate sessions, ignores stale callbacks, and isolates failures', async () => {
  const registry = new StreamingProviderRegistry()
  const slow = makeDeferred()
  const fast = makeDeferred()
  let disposedFirst = false

  registry.register(makeProvider('alpha', {
    createPlaybackHandoff: async (request) => {
      if (request.trackRef.id === 'slow') {
        await slow.promise
        return {
          accepted: true,
          status: 'playing',
          controls: { play: true, pause: true, seek: false, stop: true },
          handle: { dispose: () => { disposedFirst = true } },
        }
      }
      if (request.trackRef.id === 'fail') {
        throw new Error('upstream boom with secret-token')
      }
      await fast.promise
      return {
        accepted: true,
        status: 'playing',
        controls: { play: true, pause: true, seek: false, stop: true },
        handle: { dispose: () => { disposedFirst = true } },
      }
    },
  }))

  const coordinator = createProviderPlaybackCoordinator({ streamingRegistry: registry })

  const pSlow = coordinator.playTrack(makeTrack('alpha', 'slow'))
  const slowSessionId = coordinator.getState().sessionId
  const pFast = coordinator.playTrack(makeTrack('alpha', 'fast'))
  const fastSessionId = coordinator.getState().sessionId

  fast.resolve()
  const rFast = await pFast
  assert.equal(rFast.accepted, true)
  assert.equal(rFast.stale, false)

  slow.resolve()
  const rSlow = await pSlow
  assert.equal(rSlow.stale, true)
  assert.equal(rSlow.cancelled, true)
  assert.equal(coordinator.getState().activeTrack.id, 'fast')

  // Stale provider event rejected; current session event accepted
  assert.equal(coordinator.applyProviderEvent(slowSessionId, { status: 'ended' }), false)
  assert.equal(coordinator.getState().status, 'playing')
  assert.equal(coordinator.applyProviderEvent(fastSessionId, { status: 'ended', positionSeconds: 180 }), true)
  assert.equal(coordinator.getState().status, 'ended')

  // Failure isolated and redacted
  const rFail = await coordinator.playTrack(makeTrack('alpha', 'fail'))
  assert.equal(rFail.accepted, false)
  assert.equal(coordinator.getState().status, 'failed')
  assert.equal(coordinator.getState().error.message.includes('secret-token'), false)

  // Cancellation & disposal cleanly tears down the previously active handle
  coordinator.cancelHandoff()
  coordinator.dispose()
  assert.equal(disposedFirst, true)
})

test('M10.4: rejected handoff with user-safe error transitions to unavailable', async () => {
  const registry = new StreamingProviderRegistry()
  registry.register(makeProvider('beta', {
    createPlaybackHandoff: async () => ({
      accepted: false,
      error: createStreamingError('unsupported-region'),
    }),
  }))
  const coordinator = createProviderPlaybackCoordinator({ streamingRegistry: registry })
  const outcome = await coordinator.playTrack(makeTrack('beta', 'blocked'))
  assert.equal(outcome.accepted, false)
  assert.equal(coordinator.getState().status, 'unavailable')
  assert.equal(coordinator.getState().error.code, 'unsupported-region')
})
