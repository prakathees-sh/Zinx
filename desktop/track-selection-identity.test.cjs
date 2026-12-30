const test = require('node:test')
const assert = require('node:assert/strict')
const { getTrackIdentityKey } = require('../src/library/rendererIdentity.cjs')
const { activateTrackClick } = require('../src/library/searchExperience.cjs')
const { applyPlaybackSnapshot } = require('../src/library/playbackLifecycle.cjs')

test('tracks with identical raw IDs from different sources have distinct keys and select independently', () => {
  const localTrack = { id: 'shared-id', sourceId: 'local-library', title: 'Local Version' }
  const remoteTrack = { id: 'shared-id', sourceId: 'service-one', title: 'Remote Version' }
  const tracks = [localTrack, remoteTrack]

  const keys = tracks.map((track) => getTrackIdentityKey(track))
  assert.equal(new Set(keys).size, 2)

  const selectByKey = (target) => {
    const targetKey = getTrackIdentityKey(target)
    return tracks.find((candidate) => getTrackIdentityKey(candidate) === targetKey)
  }

  assert.equal(selectByKey(localTrack), localTrack)
  assert.equal(selectByKey(remoteTrack), remoteTrack)
  assert.notEqual(selectByKey(localTrack), selectByKey(remoteTrack))
})

test('stepping and active-row comparisons use qualified identity across sources', () => {
  const first = { id: 'same-id', sourceId: 'local-library', title: 'First' }
  const second = { id: 'same-id', sourceId: 'service-one', title: 'Second' }
  const third = { id: 'other-id', sourceId: 'local-library', title: 'Third' }
  const pool = [first, second, third]

  const activeKey = getTrackIdentityKey(second)
  const activeIndex = pool.findIndex((track) => getTrackIdentityKey(track) === activeKey)
  assert.equal(activeIndex, 1)

  const next = pool[(activeIndex + 1) % pool.length]
  assert.equal(next, third)

  const rowStates = pool.map((track) => {
    const rowKey = getTrackIdentityKey(track)
    return { key: rowKey, isSelected: activeKey === rowKey }
  })
  assert.deepEqual(
    rowStates.map((row) => row.isSelected),
    [false, true, false],
  )
  assert.equal(new Set(rowStates.map((row) => row.key)).size, 3)
})

test('local playback snapshot and click activation preserve raw local track IDs and object references', () => {
  const rawId = 'a'.repeat(40)
  const localTrack = {
    id: rawId,
    sourceId: 'local-library',
    title: 'Local Song',
    durationMs: 180000,
    audioUrl: `zinx-audio://track/${rawId}`,
  }
  const remoteTrack = {
    id: rawId,
    sourceId: 'service-one',
    title: 'Remote Song',
    durationMs: 200000,
  }

  let played = null
  assert.equal(activateTrackClick(1, remoteTrack, (track) => { played = track }), true)
  assert.equal(played, remoteTrack)
  assert.equal(played.id, rawId)
  assert.notEqual(getTrackIdentityKey(played), getTrackIdentityKey(localTrack))

  const playback = applyPlaybackSnapshot(
    [localTrack],
    { volume: 68, muted: false, shuffle: false, repeat: 0, currentTrackId: rawId, position: 12 },
    { trackId: rawId, position: 15 },
    null,
  )
  assert.equal(playback.selected, localTrack)
  assert.equal(playback.preferences.currentTrackId, rawId)
  assert.equal(localTrack.id, rawId)
})
