const test = require('node:test')
const assert = require('node:assert/strict')
const { createStreamingRuntime } = require('../src/streaming/runtime.cjs')
const { getTrackIdentityKey } = require('../src/library/rendererIdentity.cjs')

function response(payload) {
  return { ok: true, status: 200, json: async () => payload }
}

test('M10.9 runtime registers the three official provider adapters once', () => {
  const runtime = createStreamingRuntime()
  assert.deepEqual(runtime.registry.list().map((provider) => provider.id), ['audius', 'deezer', 'spotify'])
  assert.equal(runtime.registry.get('audius').adapterId, 'audius-official-v1')
  assert.equal(runtime.registry.get('deezer').adapterId, 'deezer-official-catalog')
  assert.equal(runtime.registry.get('spotify').adapterId, 'spotify-official-v1')
})

test('M10.9 provider search keeps source-qualified identity and isolates unauthenticated Spotify', async () => {
  const runtime = createStreamingRuntime({
    audius: { fetchImpl: async () => response({ data: [{ id: 'shared', title: 'Same Song', user: { name: 'Artist A' }, duration: 120 }] }) },
    deezer: { fetchImpl: async () => response({ data: [{ id: 'shared', title: 'Same Song', artist: { name: 'Artist B' }, duration: 120 }] }) },
    spotify: { getAccessToken: async () => null, fetchImpl: async () => response({ tracks: { items: [], total: 0 } }) },
  })
  const result = await runtime.search.search('same song', { timeoutMs: 1000 })
  assert.equal(result.tracks.length, 2)
  assert.deepEqual(new Set(result.tracks.map((track) => track.sourceId)), new Set(['audius', 'deezer']))
  assert.equal(new Set(result.tracks.map(getTrackIdentityKey)).size, 2)
  assert.equal(result.providers.find((provider) => provider.providerId === 'spotify').status, 'failed')
})
