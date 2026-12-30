/* global module */
const { createSourceEntityReference, serializeSourceEntityReference } = module.require('./sourceIdentity.cjs')

const MOCK_LIBRARY_SOURCE_ID = 'mock-library'

function assertObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError(`${label} must be an object`)
  }
  return value
}

function getTrackIdentityReference(track) {
  assertObject(track, 'Track')
  return createSourceEntityReference(track.sourceId, track.id, 'track')
}

function getTrackIdentityKey(track) {
  return serializeSourceEntityReference(getTrackIdentityReference(track))
}

function getAlbumIdentityReference(track) {
  assertObject(track, 'Track')
  assertObject(track.album, 'Track album')
  return createSourceEntityReference(track.sourceId, track.album.id, 'album')
}

function getAlbumIdentityKey(track) {
  return serializeSourceEntityReference(getAlbumIdentityReference(track))
}

function getPlaylistIdentityReference(sourceId, playlist) {
  assertObject(playlist, 'Playlist')
  return createSourceEntityReference(sourceId, playlist.id, 'playlist')
}

function getPlaylistIdentityKey(sourceId, playlist) {
  return serializeSourceEntityReference(getPlaylistIdentityReference(sourceId, playlist))
}

function getMockPlaylistIdentityReference(playlist) {
  return getPlaylistIdentityReference(MOCK_LIBRARY_SOURCE_ID, playlist)
}

function getMockPlaylistIdentityKey(playlist) {
  return getPlaylistIdentityKey(MOCK_LIBRARY_SOURCE_ID, playlist)
}

module.exports = {
  MOCK_LIBRARY_SOURCE_ID,
  getAlbumIdentityKey,
  getAlbumIdentityReference,
  getMockPlaylistIdentityKey,
  getMockPlaylistIdentityReference,
  getPlaylistIdentityKey,
  getPlaylistIdentityReference,
  getTrackIdentityKey,
  getTrackIdentityReference,
}
