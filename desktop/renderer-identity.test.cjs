const test = require('node:test')
const assert = require('node:assert/strict')
const {
  MOCK_LIBRARY_SOURCE_ID,
  getAlbumIdentityKey,
  getAlbumIdentityReference,
  getMockPlaylistIdentityKey,
  getMockPlaylistIdentityReference,
  getPlaylistIdentityKey,
  getPlaylistIdentityReference,
  getTrackIdentityKey,
  getTrackIdentityReference,
} = require('../src/library/rendererIdentity.cjs')
const { serializeSourceEntityReference } = require('../src/library/sourceIdentity.cjs')

test('cross-source tracks, albums, and playlists with identical local IDs do not collide', () => {
  const localTrack = { id: 'shared-id', sourceId: 'local-library', album: { id: 'shared-album' } }
  const remoteTrack = { id: 'shared-id', sourceId: 'service-one', album: { id: 'shared-album' } }
  const playlist = { id: 'shared-playlist' }

  assert.notEqual(getTrackIdentityKey(localTrack), getTrackIdentityKey(remoteTrack))
  assert.notEqual(getAlbumIdentityKey(localTrack), getAlbumIdentityKey(remoteTrack))
  assert.notEqual(
    getPlaylistIdentityKey('local-library', playlist),
    getPlaylistIdentityKey('service-one', playlist),
  )
})

test('same-source entities produce equal references and stable serialized keys', () => {
  const firstTrack = { id: 'track-1', sourceId: 'local-library', album: { id: 'album-1' } }
  const secondTrack = { id: 'track-1', sourceId: 'local-library', album: { id: 'album-1' } }
  const playlist = { id: 'playlist-1' }

  assert.deepEqual(getTrackIdentityReference(firstTrack), getTrackIdentityReference(secondTrack))
  assert.equal(getTrackIdentityKey(firstTrack), getTrackIdentityKey(secondTrack))
  assert.deepEqual(getAlbumIdentityReference(firstTrack), getAlbumIdentityReference(secondTrack))
  assert.equal(getAlbumIdentityKey(firstTrack), getAlbumIdentityKey(secondTrack))
  assert.deepEqual(
    getPlaylistIdentityReference('local-library', playlist),
    getPlaylistIdentityReference('local-library', { id: 'playlist-1' }),
  )
  assert.equal(
    getPlaylistIdentityKey('local-library', playlist),
    getPlaylistIdentityKey('local-library', { id: 'playlist-1' }),
  )
})

test('entity types remain separate even with identical sourceId and local ID', () => {
  const track = { id: 'same-id', sourceId: 'source-one', album: { id: 'same-id' } }
  const playlist = { id: 'same-id' }

  const keys = [
    getTrackIdentityKey(track),
    getAlbumIdentityKey(track),
    getPlaylistIdentityKey('source-one', playlist),
  ]

  assert.equal(new Set(keys).size, 3)
  assert.equal(getTrackIdentityReference(track).entityType, 'track')
  assert.equal(getAlbumIdentityReference(track).entityType, 'album')
  assert.equal(getPlaylistIdentityReference('source-one', playlist).entityType, 'playlist')
})

test('Unicode and punctuation IDs serialize without collisions via sourceIdentity', () => {
  const unicodeId = '日本語-🎵-café'
  const punctuationId = 'id:|/[],"\\:a.b'
  const trackUnicode = { id: unicodeId, sourceId: 'source-one', album: { id: unicodeId } }
  const trackPunctuation = { id: punctuationId, sourceId: 'source-one', album: { id: punctuationId } }
  const delimiterA = { id: 'c', sourceId: 'a.b', album: { id: 'c' } }
  const delimiterB = { id: 'b.c', sourceId: 'a', album: { id: 'b.c' } }

  assert.deepEqual(JSON.parse(getTrackIdentityKey(trackUnicode)), ['track', 'source-one', unicodeId])
  assert.deepEqual(JSON.parse(getAlbumIdentityKey(trackUnicode)), ['album', 'source-one', unicodeId])
  assert.deepEqual(JSON.parse(getPlaylistIdentityKey('source-one', { id: unicodeId })), ['playlist', 'source-one', unicodeId])

  assert.deepEqual(JSON.parse(getTrackIdentityKey(trackPunctuation)), ['track', 'source-one', punctuationId])
  assert.deepEqual(JSON.parse(getAlbumIdentityKey(trackPunctuation)), ['album', 'source-one', punctuationId])
  assert.notEqual(getTrackIdentityKey(delimiterA), getTrackIdentityKey(delimiterB))
  assert.notEqual(getAlbumIdentityKey(delimiterA), getAlbumIdentityKey(delimiterB))
})

test('existing local IDs remain unchanged and delegate to serializeSourceEntityReference', () => {
  const localTrackId = 'a'.repeat(40)
  const localAlbumId = 'b'.repeat(40)
  const track = { id: localTrackId, sourceId: 'local-library', album: { id: localAlbumId } }

  const trackRef = getTrackIdentityReference(track)
  const albumRef = getAlbumIdentityReference(track)

  assert.equal(trackRef.id, localTrackId)
  assert.equal(trackRef.sourceId, 'local-library')
  assert.equal(albumRef.id, localAlbumId)
  assert.equal(albumRef.sourceId, 'local-library')
  assert.equal(getTrackIdentityKey(track), serializeSourceEntityReference(trackRef))
  assert.equal(getAlbumIdentityKey(track), serializeSourceEntityReference(albumRef))
  assert.equal(Object.isFrozen(trackRef), true)
  assert.equal(Object.isFrozen(albumRef), true)
})

test('mock playlist helpers use mock-library sourceId', () => {
  const playlist = { id: 'late-night' }

  assert.equal(MOCK_LIBRARY_SOURCE_ID, 'mock-library')
  assert.deepEqual(getMockPlaylistIdentityReference(playlist), {
    entityType: 'playlist',
    sourceId: 'mock-library',
    id: 'late-night',
  })
  assert.equal(
    getMockPlaylistIdentityKey(playlist),
    getPlaylistIdentityKey('mock-library', playlist),
  )
  assert.notEqual(
    getMockPlaylistIdentityKey(playlist),
    getPlaylistIdentityKey('local-library', playlist),
  )
})

test('invalid or missing identity data is rejected', () => {
  for (const bad of [null, undefined, 'str', 42, []]) {
    assert.throws(() => getTrackIdentityReference(bad), /Track must be an object/)
    assert.throws(() => getTrackIdentityKey(bad), /Track must be an object/)
    assert.throws(() => getAlbumIdentityReference(bad), /Track must be an object/)
    assert.throws(() => getAlbumIdentityKey(bad), /Track must be an object/)
    assert.throws(() => getPlaylistIdentityReference('mock-library', bad), /Playlist must be an object/)
    assert.throws(() => getPlaylistIdentityKey('mock-library', bad), /Playlist must be an object/)
    assert.throws(() => getMockPlaylistIdentityReference(bad), /Playlist must be an object/)
    assert.throws(() => getMockPlaylistIdentityKey(bad), /Playlist must be an object/)
  }

  assert.throws(() => getTrackIdentityReference({ id: 'track-1' }), /invalid sourceId/)
  assert.throws(() => getTrackIdentityReference({ sourceId: 'local-library' }), /invalid id/)
  assert.throws(() => getTrackIdentityReference({ id: 'track-1', sourceId: 'bad source' }), /invalid sourceId/)
  assert.throws(() => getTrackIdentityReference({ id: '   ', sourceId: 'local-library' }), /invalid id/)
  assert.throws(() => getTrackIdentityReference({ id: 'bad\u0000id', sourceId: 'local-library' }), /invalid id/)

  assert.throws(() => getAlbumIdentityReference({ id: 'track-1', sourceId: 'local-library' }), /Track album must be an object/)
  assert.throws(() => getAlbumIdentityReference({ id: 'track-1', sourceId: 'local-library', album: null }), /Track album must be an object/)
  assert.throws(() => getAlbumIdentityReference({ id: 'track-1', sourceId: 'local-library', album: [] }), /Track album must be an object/)
  assert.throws(() => getAlbumIdentityReference({ id: 'track-1', album: { id: 'album-1' } }), /invalid sourceId/)
  assert.throws(() => getAlbumIdentityReference({ id: 'track-1', sourceId: 'local-library', album: {} }), /invalid id/)
  assert.throws(() => getAlbumIdentityReference({ id: 'track-1', sourceId: 'bad source', album: { id: 'album-1' } }), /invalid sourceId/)
  assert.throws(() => getAlbumIdentityReference({ id: 'track-1', sourceId: 'local-library', album: { id: '' } }), /invalid id/)

  assert.throws(() => getPlaylistIdentityReference(undefined, { id: 'pl-1' }), /invalid sourceId/)
  assert.throws(() => getPlaylistIdentityReference(null, { id: 'pl-1' }), /invalid sourceId/)
  assert.throws(() => getPlaylistIdentityReference('bad source', { id: 'pl-1' }), /invalid sourceId/)
  assert.throws(() => getPlaylistIdentityReference('', { id: 'pl-1' }), /invalid sourceId/)
  assert.throws(() => getMockPlaylistIdentityReference({}), /invalid id/)
  assert.throws(() => getMockPlaylistIdentityReference({ id: '  ' }), /invalid id/)
  assert.throws(() => getMockPlaylistIdentityReference({ id: 'has\nnewline' }), /invalid id/)
})
