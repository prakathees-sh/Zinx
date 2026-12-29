const test = require('node:test')
const assert = require('node:assert/strict')
const { MusicSourceRegistry } = require('../src/music-sources/registry.cjs')

function source(id) {
  return {
    id,
    name: `Source ${id}`,
    kind: 'authorized-service',
    capabilities: {
      browse: { tracks: true, albums: false, artists: false, playlists: false },
      canSearch: false,
    },
    availability: { status: 'available' },
    listTracks: async () => [],
  }
}

test('valid sources can be registered and retrieved by ID', () => {
  const registry = new MusicSourceRegistry()
  const first = source('first-source')
  assert.equal(registry.register(first), first)
  assert.equal(registry.get('first-source'), first)
  assert.equal(registry.has('first-source'), true)
})

test('duplicate source IDs are rejected', () => {
  const registry = new MusicSourceRegistry()
  registry.register(source('same-source'))
  assert.throws(() => registry.register(source('same-source')), /already registered/)
  assert.equal(registry.list().length, 1)
})

test('invalid source definitions and invalid lookup IDs are rejected clearly', () => {
  const registry = new MusicSourceRegistry()
  assert.throws(() => registry.register({ ...source('bad-source'), listTracks: undefined }), /listTracks must match/)
  assert.throws(() => registry.register(source('bad id')), /stable identifier/)
  assert.throws(() => registry.get(''), /stable identifier/)
  assert.throws(() => registry.has(null), /stable identifier/)
  assert.equal(registry.list().length, 0)
})

test('valid unknown IDs return undefined and report not registered', () => {
  const registry = new MusicSourceRegistry()
  assert.equal(registry.get('unknown-source'), undefined)
  assert.equal(registry.has('unknown-source'), false)
})

test('listing preserves deterministic registration order', () => {
  const registry = new MusicSourceRegistry()
  const registered = ['third-source', 'first-source', 'second-source'].map(source)
  registered.forEach((item) => registry.register(item))
  assert.deepEqual(registry.list(), registered)
})

test('registry instances own independent registrations', () => {
  const firstRegistry = new MusicSourceRegistry()
  const secondRegistry = new MusicSourceRegistry()
  firstRegistry.register(source('first-source'))
  secondRegistry.register(source('second-source'))
  assert.equal(firstRegistry.has('second-source'), false)
  assert.equal(secondRegistry.has('first-source'), false)
  assert.deepEqual(firstRegistry.list().map((item) => item.id), ['first-source'])
  assert.deepEqual(secondRegistry.list().map((item) => item.id), ['second-source'])
})

test('listing returns a copy and does not expose the internal collection', () => {
  const registry = new MusicSourceRegistry()
  const registered = source('first-source')
  registry.register(registered)
  const listed = registry.list()
  listed.push(source('external-source'))
  listed.length = 0
  assert.equal(registry.sources, undefined)
  assert.deepEqual(registry.list(), [registered])
  assert.equal(registry.has('external-source'), false)
})
