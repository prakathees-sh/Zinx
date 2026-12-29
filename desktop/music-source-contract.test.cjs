const test = require('node:test')
const assert = require('node:assert/strict')
const {
  MUSIC_SOURCE_AVAILABILITY_STATUSES,
  assertMusicSource,
  assertSourceTracks,
  createMusicSourceError,
  isMusicSourceAvailabilityStatus,
  isMusicSourceError,
} = require('../src/music-sources/contract.cjs')

function source(overrides = {}) {
  return {
    id: 'sample-source',
    name: 'Sample source',
    kind: 'authorized-service',
    capabilities: {
      browse: { tracks: true, albums: true, artists: false, playlists: false },
      canSearch: true,
    },
    availability: { status: 'available' },
    listTracks: async () => [],
    listAlbums: async () => [],
    search: async () => [],
    ...overrides,
  }
}

test('browse and search capabilities match the operations a source exposes', () => {
  assert.equal(assertMusicSource(source()).id, 'sample-source')
  assert.throws(() => assertMusicSource(source({ listArtists: async () => [] })), /listArtists must match/)
  assert.throws(() => assertMusicSource(source({ capabilities: { browse: { tracks: true, albums: true, artists: false, playlists: false }, canSearch: false } })), /search must match/)
  assert.throws(() => assertMusicSource(source({ capabilities: { browse: { tracks: true, albums: true, artists: false }, canSearch: true } })), /each browse capability/)
})

test('invalid source definitions are rejected, including legacy arbitrary playback URL contracts', () => {
  assert.throws(() => assertMusicSource(null), /must be an object/)
  assert.throws(() => assertMusicSource(source({ id: ' ' })), /stable identifier/)
  assert.throws(() => assertMusicSource(source({ kind: 'unknown' })), /source kind/)
  assert.throws(() => assertMusicSource(source({ getPlayableUrl: async () => 'https://example.test/audio' })), /not part of this source contract/)
  assert.throws(() => assertMusicSource(source({ availability: { status: 'failed' } })), /must provide a user-safe error/)
})

test('availability accepts only the four documented status values', () => {
  assert.deepEqual(MUSIC_SOURCE_AVAILABILITY_STATUSES, ['loading', 'available', 'unavailable', 'failed'])
  for (const status of MUSIC_SOURCE_AVAILABILITY_STATUSES) assert.equal(isMusicSourceAvailabilityStatus(status), true)
  assert.equal(isMusicSourceAvailabilityStatus('connecting'), false)
  assert.equal(isMusicSourceAvailabilityStatus(null), false)
})

test('source errors expose only fixed user-safe data', () => {
  const error = createMusicSourceError('network')
  assert.equal(isMusicSourceError(error), true)
  assert.deepEqual(Object.keys(error).sort(), ['code', 'message', 'retryable'])
  assert.deepEqual(error, {
    code: 'network',
    message: 'This music source could not be reached.',
    retryable: true,
  })
  assert.equal(isMusicSourceError({ ...error, providerDetails: 'token=secret' }), false)
  assert.equal(isMusicSourceError({ ...error, message: 'token=secret' }), false)
  assert.throws(() => createMusicSourceError('provider-error'), /error code/)
})

test('local track identity and audio URL remain source-owned and unchanged', () => {
  const localSource = source({
    id: 'local-library',
    name: 'Local library',
    kind: 'local',
    capabilities: { browse: { tracks: true, albums: true, artists: true, playlists: false }, canSearch: false },
    search: undefined,
    listArtists: async () => [],
  })
  const localTrack = {
    id: 'a'.repeat(40),
    title: 'Local track',
    artists: [],
    durationMs: 1000,
    sourceId: 'local-library',
    audioUrl: `zinx-audio://track/${'a'.repeat(40)}`,
  }
  assertMusicSource(localSource)
  assert.equal(assertSourceTracks(localSource, [localTrack])[0], localTrack)
  assert.equal(localTrack.id, 'a'.repeat(40))
  assert.equal(localTrack.audioUrl, `zinx-audio://track/${'a'.repeat(40)}`)
  assert.throws(() => assertSourceTracks(localSource, [{ ...localTrack, sourceId: 'other-source' }]), /sourceId must match/)
  assert.throws(() => assertSourceTracks(localSource, [localTrack, { ...localTrack }]), /unique within a music source/)
})
