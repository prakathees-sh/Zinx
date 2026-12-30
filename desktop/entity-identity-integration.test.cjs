const test = require('node:test')
const assert = require('node:assert/strict')
const {
  MOCK_LIBRARY_SOURCE_ID,
  getAlbumIdentityKey,
  getMockPlaylistIdentityKey,
  getPlaylistIdentityKey,
  getTrackIdentityKey,
} = require('../src/library/rendererIdentity.cjs')

function toggleLike(likedKeys, track) {
  const key = getTrackIdentityKey(track)
  return likedKeys.includes(key) ? likedKeys.filter((item) => item !== key) : [...likedKeys, key]
}

function recordRecent(recentKeys, track, limit = 6) {
  const key = getTrackIdentityKey(track)
  return [key, ...recentKeys.filter((item) => item !== key)].slice(0, limit)
}

function filterPlaylistTracks(tracks, playlistSourceId, playlist) {
  const memberKeys = new Set(playlist.trackIds.map((id) => getTrackIdentityKey({ id, sourceId: playlistSourceId })))
  return tracks.filter((track) => memberKeys.has(getTrackIdentityKey(track)))
}

function aggregateAlbums(tracks) {
  const unique = new Map()
  for (const track of tracks) {
    if (!track.album) continue
    const key = getAlbumIdentityKey(track)
    if (!unique.has(key)) {
      unique.set(key, { key, sourceId: track.sourceId, album: track.album })
    }
  }
  return [...unique.values()]
}

test('likes remain independent for tracks with identical raw IDs across sources', () => {
  const localTrack = { id: 'shared-track', sourceId: 'local-library' }
  const remoteTrack = { id: 'shared-track', sourceId: 'service-one' }

  const localKey = getTrackIdentityKey(localTrack)
  const remoteKey = getTrackIdentityKey(remoteTrack)
  assert.notEqual(localKey, remoteKey)

  let liked = []
  liked = toggleLike(liked, localTrack)
  assert.equal(liked.includes(localKey), true)
  assert.equal(liked.includes(remoteKey), false)

  liked = toggleLike(liked, remoteTrack)
  assert.equal(liked.includes(localKey), true)
  assert.equal(liked.includes(remoteKey), true)
  assert.equal(new Set(liked).size, 2)

  liked = toggleLike(liked, localTrack)
  assert.equal(liked.includes(localKey), false)
  assert.equal(liked.includes(remoteKey), true)
})

test('recent tracks preserve cross-source identities and deduplicate only same-source duplicates', () => {
  const localTrack = { id: 'shared-track', sourceId: 'local-library' }
  const remoteTrack = { id: 'shared-track', sourceId: 'service-one' }
  const otherTrack = { id: 'other-track', sourceId: 'local-library' }

  let recent = []
  recent = recordRecent(recent, localTrack)
  recent = recordRecent(recent, remoteTrack)
  recent = recordRecent(recent, otherTrack)
  assert.equal(recent.length, 3)
  assert.equal(new Set(recent).size, 3)

  // Re-playing localTrack moves only its qualified key to the front.
  recent = recordRecent(recent, localTrack)
  assert.deepEqual(recent, [
    getTrackIdentityKey(localTrack),
    getTrackIdentityKey(otherTrack),
    getTrackIdentityKey(remoteTrack),
  ])
})

test('playlist identity and membership are source-qualified across mock and other sources', () => {
  const playlist = { id: 'shared-playlist', trackIds: ['track-1', 'track-2'] }
  const mockPlaylistKey = getMockPlaylistIdentityKey(playlist)
  const localPlaylistKey = getPlaylistIdentityKey('local-library', playlist)

  assert.equal(mockPlaylistKey, getPlaylistIdentityKey(MOCK_LIBRARY_SOURCE_ID, playlist))
  assert.notEqual(mockPlaylistKey, localPlaylistKey)

  const mockTrack = { id: 'track-1', sourceId: MOCK_LIBRARY_SOURCE_ID }
  const localCollidingTrack = { id: 'track-1', sourceId: 'local-library' }
  const remoteCollidingTrack = { id: 'track-2', sourceId: 'service-one' }
  const allTracks = [mockTrack, localCollidingTrack, remoteCollidingTrack]

  const mockMembers = filterPlaylistTracks(allTracks, MOCK_LIBRARY_SOURCE_ID, playlist)
  assert.deepEqual(mockMembers, [mockTrack])

  const localMembers = filterPlaylistTracks(allTracks, 'local-library', playlist)
  assert.deepEqual(localMembers, [localCollidingTrack])
})

test('album aggregation and filtering keep cross-source albums separate and ignore missing albums', () => {
  const localA = { id: 't1', sourceId: 'local-library', album: { id: 'shared-album', title: 'Local Album' } }
  const localB = { id: 't2', sourceId: 'local-library', album: { id: 'shared-album', title: 'Local Album' } }
  const remoteA = { id: 't1', sourceId: 'service-one', album: { id: 'shared-album', title: 'Remote Album' } }
  const noAlbum = { id: 't3', sourceId: 'local-library' }
  const allTracks = [localA, localB, remoteA, noAlbum]

  const entries = aggregateAlbums(allTracks)
  assert.equal(entries.length, 2)
  assert.equal(new Set(entries.map((entry) => entry.key)).size, 2)
  assert.equal(entries[0].album.title, 'Local Album')
  assert.equal(entries[1].album.title, 'Remote Album')

  const localAlbumKey = getAlbumIdentityKey(localA)
  const remoteAlbumKey = getAlbumIdentityKey(remoteA)
  assert.deepEqual(
    allTracks.filter((track) => track.album && getAlbumIdentityKey(track) === localAlbumKey),
    [localA, localB],
  )
  assert.deepEqual(
    allTracks.filter((track) => track.album && getAlbumIdentityKey(track) === remoteAlbumKey),
    [remoteA],
  )
})
