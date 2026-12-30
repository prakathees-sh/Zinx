const test = require('node:test')
const assert = require('node:assert/strict')
const { DEFAULT_LOCAL_SOURCE_ID, createLocalMusicSource } = require('../src/music-sources/localSource.cjs')
const { createMusicSourceRuntime } = require('../src/music-sources/runtime.cjs')

const localTrackA = { id: 'a'.repeat(40), sourceId: 'local-library', title: 'Dawn', artists: [{ id: '1', name: 'Luna' }], durationMs: 120000 }
const localTrackB = { id: 'b'.repeat(40), sourceId: 'local-library', title: 'Dusk', artists: [{ id: '1', name: 'Luna' }], durationMs: 150000 }

test('local music source satisfies contract, validates ownership, and supports search when provided', async () => {
  const source = createLocalMusicSource({
    getTracks: () => [localTrackA, localTrackB],
    searchTracks: (q) => [localTrackA, localTrackB].filter((track) => track.title.toLowerCase().includes(q.toLowerCase())),
  })

  assert.equal(source.id, DEFAULT_LOCAL_SOURCE_ID)
  assert.equal(source.kind, 'local')
  assert.equal(source.capabilities.browse.tracks, true)
  assert.equal(source.capabilities.browse.albums, false)
  assert.equal(source.capabilities.canSearch, true)
  assert.equal(source.listAlbums, undefined)

  assert.deepEqual(await source.listTracks(), [localTrackA, localTrackB])
  assert.deepEqual(await source.search('dusk'), [localTrackB])

  // Track from wrong source is rejected
  const badSource = createLocalMusicSource({
    getTracks: () => [{ ...localTrackA, sourceId: 'mock-library' }],
  })
  await assert.rejects(() => badSource.listTracks(), /Track sourceId must match its music source/)

  // Missing getTracks is rejected
  assert.throws(() => createLocalMusicSource({}), TypeError)
})

test('music source runtime registers sources, prevents duplicates, and handles lifecycle transitions and errors', () => {
  const runtime = createMusicSourceRuntime()
  const localSource = createLocalMusicSource({
    initialStatus: 'loading',
    getTracks: () => [localTrackA],
  })

  const events = []
  const unsubscribe = runtime.subscribe((event) => events.push(event))

  const descriptor = runtime.registerSource(localSource)
  assert.equal(descriptor.id, DEFAULT_LOCAL_SOURCE_ID)
  assert.equal(descriptor.status, 'loading')
  assert.equal(descriptor.error, null)
  assert.equal(runtime.hasSource(DEFAULT_LOCAL_SOURCE_ID), true)
  assert.equal(runtime.listSources().length, 1)

  // Duplicate registration is rejected
  assert.throws(() => runtime.registerSource(localSource), /already registered/)

  // syncLocalSourceStatus transitions loading -> available -> failed -> unavailable -> available
  runtime.syncLocalSourceStatus(DEFAULT_LOCAL_SOURCE_ID, { loadState: 'loaded', trackCount: 1, folderStatuses: [{ path: '/music', status: 'available' }] })
  assert.equal(runtime.getSourceStatus(DEFAULT_LOCAL_SOURCE_ID).status, 'available')

  // Failure uses structured user-safe MusicSourceError
  runtime.syncLocalSourceStatus(DEFAULT_LOCAL_SOURCE_ID, { loadState: 'failed' })
  const failed = runtime.getSourceStatus(DEFAULT_LOCAL_SOURCE_ID)
  assert.equal(failed.status, 'failed')
  assert.deepEqual(failed.error, {
    code: 'unavailable',
    message: 'This music source is currently unavailable.',
    retryable: true,
  })

  // All folders unavailable + zero tracks -> unavailable
  runtime.syncLocalSourceStatus(DEFAULT_LOCAL_SOURCE_ID, {
    loadState: 'loaded',
    trackCount: 0,
    folderStatuses: [{ path: '/missing', status: 'unavailable' }],
  })
  assert.equal(runtime.getSourceStatus(DEFAULT_LOCAL_SOURCE_ID).status, 'unavailable')
  assert.equal(runtime.getSourceStatus(DEFAULT_LOCAL_SOURCE_ID).error, null)

  // Recovery back to available clears error and increments version monotonically
  runtime.syncLocalSourceStatus(DEFAULT_LOCAL_SOURCE_ID, { loadState: 'loaded', trackCount: 1 })
  assert.equal(runtime.getSourceStatus(DEFAULT_LOCAL_SOURCE_ID).status, 'available')
  assert.ok(events.length >= 4)
  for (let index = 1; index < events.length; index += 1) {
    assert.ok(events[index].version > events[index - 1].version)
  }

  unsubscribe()
})
