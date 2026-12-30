const { randomUUID } = require('node:crypto')
const { isValidEntityId, isValidSourceId } = require('../src/library/sourceIdentity.cjs')
const { RECENT_HISTORY_LIMIT } = require('./store.cjs')

const MAX_PLAYLIST_NAME_LENGTH = 120
const MAX_PLAYLIST_DESCRIPTION_LENGTH = 500
const TRACK_REF_KEYS = new Set(['sourceId', 'id'])

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function trackRefKey(ref) {
  return JSON.stringify(['track', ref.sourceId, ref.id])
}

function normalizeTrackRef(ref) {
  if (!isPlainObject(ref)) throw new Error('Invalid request')
  if (!Object.keys(ref).every((key) => TRACK_REF_KEYS.has(key))) throw new Error('Invalid request')
  if (!isValidSourceId(ref.sourceId) || !isValidEntityId(ref.id)) throw new Error('Invalid request')
  return { sourceId: ref.sourceId, id: ref.id }
}

function normalizePlaylistName(name) {
  if (typeof name !== 'string') throw new Error('Invalid request')
  const trimmed = name.trim()
  if (!trimmed || trimmed.length > MAX_PLAYLIST_NAME_LENGTH) throw new Error('Invalid request')
  return trimmed
}

function normalizePlaylistDescription(description) {
  if (description === undefined) return undefined
  if (typeof description !== 'string' || description.length > MAX_PLAYLIST_DESCRIPTION_LENGTH) {
    throw new Error('Invalid request')
  }
  return description
}

function findPlaylistIndex(playlists, id) {
  if (!isValidEntityId(id)) throw new Error('Invalid request')
  const index = playlists.findIndex((playlist) => playlist.id === id)
  if (index === -1) throw new Error('Invalid request')
  return index
}

function createPlaylist(playlists, input, options = {}) {
  if (!isPlainObject(input)) throw new Error('Invalid request')
  const name = normalizePlaylistName(input.name)
  const description = normalizePlaylistDescription(input.description)
  const id = options.id ?? randomUUID()
  if (!isValidEntityId(id)) throw new Error('Invalid request')
  if (playlists.some((playlist) => playlist.id === id)) throw new Error('Invalid request')
  const now = typeof options.now === 'function' ? options.now() : Date.now()
  const playlist = {
    id,
    name,
    ...(description !== undefined ? { description } : {}),
    trackRefs: [],
    createdAt: now,
    updatedAt: now,
  }
  return { playlists: [...playlists, playlist], playlist }
}

function renamePlaylist(playlists, input, options = {}) {
  if (!isPlainObject(input)) throw new Error('Invalid request')
  const index = findPlaylistIndex(playlists, input.id)
  const name = normalizePlaylistName(input.name)
  const description = 'description' in input
    ? normalizePlaylistDescription(input.description)
    : playlists[index].description
  const now = typeof options.now === 'function' ? options.now() : Date.now()
  const updated = {
    ...playlists[index],
    name,
    ...(description !== undefined ? { description } : {}),
    updatedAt: now,
  }
  if (description === undefined) delete updated.description
  const next = [...playlists]
  next[index] = updated
  return { playlists: next, playlist: updated }
}

function deletePlaylist(playlists, input) {
  if (!isPlainObject(input)) throw new Error('Invalid request')
  const index = findPlaylistIndex(playlists, input.id)
  const deleted = playlists[index]
  const next = playlists.filter((playlist) => playlist.id !== deleted.id)
  return { playlists: next, deletedId: deleted.id }
}

function addTrackToPlaylist(playlists, input, options = {}) {
  if (!isPlainObject(input)) throw new Error('Invalid request')
  const index = findPlaylistIndex(playlists, input.id)
  const ref = normalizeTrackRef(input.trackRef)
  const current = playlists[index]
  const targetKey = trackRefKey(ref)
  if (current.trackRefs.some((item) => trackRefKey(item) === targetKey)) {
    return { playlists: [...playlists], playlist: current, added: false }
  }
  const now = typeof options.now === 'function' ? options.now() : Date.now()
  const updated = {
    ...current,
    trackRefs: [...current.trackRefs, ref],
    updatedAt: now,
  }
  const next = [...playlists]
  next[index] = updated
  return { playlists: next, playlist: updated, added: true }
}

function removeTrackFromPlaylist(playlists, input, options = {}) {
  if (!isPlainObject(input)) throw new Error('Invalid request')
  const index = findPlaylistIndex(playlists, input.id)
  const ref = normalizeTrackRef(input.trackRef)
  const current = playlists[index]
  const targetKey = trackRefKey(ref)
  const filtered = current.trackRefs.filter((item) => trackRefKey(item) !== targetKey)
  if (filtered.length === current.trackRefs.length) {
    return { playlists: [...playlists], playlist: current, removed: false }
  }
  const now = typeof options.now === 'function' ? options.now() : Date.now()
  const updated = {
    ...current,
    trackRefs: filtered,
    updatedAt: now,
  }
  const next = [...playlists]
  next[index] = updated
  return { playlists: next, playlist: updated, removed: true }
}

function reorderPlaylistTrack(playlists, input, options = {}) {
  if (!isPlainObject(input)) throw new Error('Invalid request')
  const index = findPlaylistIndex(playlists, input.id)
  const current = playlists[index]
  const { fromIndex, toIndex } = input
  if (
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(toIndex) ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= current.trackRefs.length ||
    toIndex >= current.trackRefs.length
  ) {
    throw new Error('Invalid request')
  }
  if (fromIndex === toIndex) {
    return { playlists: [...playlists], playlist: current, reordered: false }
  }
  const nextRefs = [...current.trackRefs]
  const [moved] = nextRefs.splice(fromIndex, 1)
  nextRefs.splice(toIndex, 0, moved)
  const now = typeof options.now === 'function' ? options.now() : Date.now()
  const updated = {
    ...current,
    trackRefs: nextRefs,
    updatedAt: now,
  }
  const next = [...playlists]
  next[index] = updated
  return { playlists: next, playlist: updated, reordered: true }
}

function toggleLikedTrack(likedTracks, trackRef) {
  const ref = normalizeTrackRef(trackRef)
  const targetKey = trackRefKey(ref)
  const exists = likedTracks.some((item) => trackRefKey(item) === targetKey)
  if (exists) {
    return {
      likedTracks: likedTracks.filter((item) => trackRefKey(item) !== targetKey),
      liked: false,
    }
  }
  return {
    likedTracks: [...likedTracks, ref],
    liked: true,
  }
}

function recordPlayedTrack(recentHistory, trackRef, options = {}) {
  const ref = normalizeTrackRef(trackRef)
  const now = typeof options.now === 'function' ? options.now() : Date.now()
  if (!Number.isFinite(now) || now < 0) throw new Error('Invalid request')
  const targetKey = trackRefKey(ref)
  const byKey = new Map([[targetKey, { sourceId: ref.sourceId, id: ref.id, playedAt: now }]])
  for (const item of recentHistory) {
    const key = trackRefKey(item)
    const existing = byKey.get(key)
    if (!existing || item.playedAt > existing.playedAt) {
      byKey.set(key, { sourceId: item.sourceId, id: item.id, playedAt: item.playedAt })
    }
  }
  const sorted = [...byKey.values()]
    .sort((left, right) => right.playedAt - left.playedAt)
    .slice(0, RECENT_HISTORY_LIMIT)
  return { recentHistory: sorted }
}

module.exports = {
  MAX_PLAYLIST_DESCRIPTION_LENGTH,
  MAX_PLAYLIST_NAME_LENGTH,
  addTrackToPlaylist,
  createPlaylist,
  deletePlaylist,
  normalizePlaylistDescription,
  normalizePlaylistName,
  normalizeTrackRef,
  recordPlayedTrack,
  removeTrackFromPlaylist,
  renamePlaylist,
  reorderPlaylistTrack,
  toggleLikedTrack,
}
