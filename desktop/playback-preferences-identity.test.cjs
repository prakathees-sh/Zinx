const test = require('node:test')
const assert = require('node:assert/strict')
const {
  LOCAL_LIBRARY_SOURCE_ID,
  applyPlaybackSnapshot,
  getAudioSourceError,
  getLocalPreferenceTrackId,
  reconcilePlayback,
} = require('../src/library/playbackLifecycle.cjs')
const { getTrackIdentityKey } = require('../src/library/rendererIdentity.cjs')
const { STORE_VERSION, recoverStore } = require('./store.cjs')

const rawId = 'a'.repeat(40)
const otherRawId = 'b'.repeat(40)
const defaultPrefs = (currentTrackId = null, position = 0) => ({
  volume: 68,
  muted: false,
  shuffle: false,
  repeat: 0,
  currentTrackId,
  position,
})

const localTrack = (id = rawId) => ({
  id,
  title: `Local ${id}`,
  artists: [],
  durationMs: 180000,
  sourceId: LOCAL_LIBRARY_SOURCE_ID,
  audioUrl: `zinx-audio://track/${id}`,
})

const remoteTrack = (id = rawId) => ({
  id,
  title: `Remote ${id}`,
  artists: [],
  durationMs: 200000,
  sourceId: 'service-one',
})

test('active-track preservation uses source-qualified identity across colliding raw IDs', () => {
  const local = localTrack(rawId)
  const remote = remoteTrack(rawId)
  const calls = []
  const engine = {
    load: (track, position) => { calls.push(['load', track, position]); return true },
    stop: () => calls.push(['stop']),
  }

  const result = applyPlaybackSnapshot(
    [local, remote],
    defaultPrefs(rawId, 10),
    { trackId: rawId, sourceId: 'service-one', trackKey: getTrackIdentityKey(remote), position: 25 },
    engine,
  )

  assert.equal(result.selected, remote)
  assert.equal(result.action, 'preserve')
  assert.equal(result.position, 25)
  assert.equal(result.preferences.currentTrackId, null)
  assert.deepEqual(calls, [])
})

test('removing the active qualified track reconciles even when another source shares the same raw ID', () => {
  const remote = remoteTrack(rawId)
  const localFallback = localTrack(otherRawId)
  const calls = []
  const engine = {
    load: (track, position) => { calls.push(['load', track, position]); return true },
    stop: () => calls.push(['stop']),
  }

  const result = applyPlaybackSnapshot(
    [localFallback, remote],
    defaultPrefs(rawId, 12),
    { trackId: rawId, sourceId: LOCAL_LIBRARY_SOURCE_ID, trackKey: getTrackIdentityKey(localTrack(rawId)), position: 42 },
    engine,
  )

  assert.equal(result.selected, localFallback)
  assert.equal(result.action, 'load')
  assert.equal(result.position, 0)
  assert.equal(result.preferences.currentTrackId, otherRawId)
  assert.deepEqual(calls, [['load', localFallback, 0]])
})

test('local preference restoration never selects a colliding non-local track', () => {
  const remote = remoteTrack(rawId)
  const local = localTrack(rawId)

  // When both are present, local-library track matches preferences.currentTrackId and preserves position.
  const restored = reconcilePlayback([remote, local], defaultPrefs(rawId, 33))
  assert.equal(restored.selected, local)
  assert.equal(restored.position, 33)
  assert.equal(restored.preferences.currentTrackId, rawId)
  assert.equal(restored.action, 'load')

  // When only the colliding remote track is present, it must not restore the local position or leak its ID.
  const collisionOnly = reconcilePlayback([remote], defaultPrefs(rawId, 33))
  assert.equal(collisionOnly.selected, remote)
  assert.equal(collisionOnly.position, 0)
  assert.equal(collisionOnly.preferences.currentTrackId, null)
})

test('getLocalPreferenceTrackId preserves raw local IDs and suppresses non-local IDs', () => {
  assert.equal(getLocalPreferenceTrackId(localTrack(rawId)), rawId)
  assert.equal(getLocalPreferenceTrackId(remoteTrack(rawId)), null)
  assert.equal(getLocalPreferenceTrackId(null), null)
  assert.equal(getAudioSourceError(`zinx-audio://track/${rawId}`), null)
  assert.match(getAudioSourceError('https://example.test/stream.mp3'), /invalid local audio source/)
})

test('stored local preferences remain backwards-compatible and reject malformed track IDs', () => {
  const defaults = defaultPrefs()
  const validStore = recoverStore({
    version: STORE_VERSION,
    folders: [],
    tracks: [],
    preferences: { volume: 75, muted: true, shuffle: true, repeat: 2, currentTrackId: rawId, position: 19.5 },
  }, defaults)

  assert.equal(validStore.recovered, false)
  assert.equal(validStore.preferences.currentTrackId, rawId)
  assert.equal(validStore.preferences.position, 19.5)
  assert.equal(validStore.preferences.volume, 75)

  const qualifiedKeyInStore = recoverStore({
    version: STORE_VERSION,
    folders: [],
    tracks: [],
    preferences: { volume: 60, muted: false, shuffle: false, repeat: 0, currentTrackId: getTrackIdentityKey(localTrack(rawId)), position: 12 },
  }, defaults)

  assert.equal(qualifiedKeyInStore.recovered, true)
  assert.equal(qualifiedKeyInStore.preferences.currentTrackId, null)
  assert.equal(qualifiedKeyInStore.preferences.volume, 60)
})
