const test = require('node:test')
const assert = require('node:assert/strict')
const { getTrackIdentityKey } = require('../src/library/rendererIdentity.cjs')
const {
  appendToQueue,
  clearQueue,
  clearUpcomingQueue,
  createEmptyQueue,
  getCurrentTrack,
  getNextTrack,
  getPreviousTrack,
  getUpcomingTracks,
  insertNextInQueue,
  isCurrentPlaybackGeneration,
  reconcileQueueWithLibrary,
  removeFromQueue,
  reorderQueue,
  selectQueueIndex,
  selectQueueTrack,
  setQueue,
} = require('../src/library/queue.cjs')

const localA = { id: 'same-id', sourceId: 'local-library', title: 'Local A', artists: [], durationMs: 1000 }
const mockA = { id: 'same-id', sourceId: 'mock-library', title: 'Mock A', artists: [], durationMs: 1000 }
const localB = { id: 'b', sourceId: 'local-library', title: 'Local B', artists: [], durationMs: 1000 }
const localC = { id: 'c', sourceId: 'local-library', title: 'Local C', artists: [], durationMs: 1000 }

test('queue creation deduplicates only same-source IDs and preserves cross-source collisions', () => {
  const queue = setQueue([localA, mockA, localA, localB], {
    startTrackKey: getTrackIdentityKey(mockA),
    context: { type: 'album', id: 'alb-1', label: 'Echoes' },
  })
  assert.equal(queue.items.length, 3)
  assert.equal(queue.currentIndex, 1)
  assert.equal(getCurrentTrack(queue), mockA)
  assert.deepEqual(getUpcomingTracks(queue), [localB])
  assert.deepEqual(queue.context, { type: 'album', id: 'alb-1', label: 'Echoes' })
  assert.equal(queue.generation, 1)
})

test('append, remove, reorder, and clear maintain accurate currentIndex and source-qualified identity', () => {
  let queue = createEmptyQueue()
  assert.equal(getCurrentTrack(queue), null)
  assert.deepEqual(getUpcomingTracks(queue), [])
  assert.equal(getNextTrack(queue), null)
  assert.equal(getPreviousTrack(queue), null)

  queue = appendToQueue(queue, [localA, localB])
  assert.equal(queue.currentIndex, 0)
  assert.equal(getCurrentTrack(queue), localA)

  // Appending duplicate same-source track is ignored; same raw ID from other source is added
  queue = appendToQueue(queue, [localA, mockA, localC])
  assert.deepEqual(queue.items.map((t) => t.title), ['Local A', 'Local B', 'Mock A', 'Local C'])

  // Reordering current track moves currentIndex with it
  queue = reorderQueue(queue, 0, 2)
  assert.deepEqual(queue.items.map((t) => t.title), ['Local B', 'Mock A', 'Local A', 'Local C'])
  assert.equal(queue.currentIndex, 2)
  assert.equal(getCurrentTrack(queue), localA)

  // Reordering an item from before current to after current decrements currentIndex
  queue = reorderQueue(queue, 0, 3)
  assert.deepEqual(queue.items.map((t) => t.title), ['Mock A', 'Local A', 'Local C', 'Local B'])
  assert.equal(queue.currentIndex, 1)
  assert.equal(getCurrentTrack(queue), localA)

  // Removing mockA must NOT remove localA
  queue = removeFromQueue(queue, getTrackIdentityKey(mockA))
  assert.deepEqual(queue.items.map((t) => t.title), ['Local A', 'Local C', 'Local B'])
  assert.equal(queue.currentIndex, 0)
  assert.equal(getCurrentTrack(queue), localA)

  // Clear queue resets everything and increments generation
  const prevGen = queue.generation
  queue = clearQueue(queue)
  assert.deepEqual(queue.items, [])
  assert.equal(queue.currentIndex, -1)
  assert.equal(queue.context, null)
  assert.ok(queue.generation > prevGen)
})

test('next, previous, shuffle, and repeat modes operate inside active playback context', () => {
  const queue = setQueue([localA, localB, localC], { startIndex: 2, context: { type: 'playlist', id: 'pl-1', label: 'Mix' } })

  // Repeat off at end stops
  assert.equal(getNextTrack(queue, { repeat: 0 }), null)
  // Repeat all wraps to start
  assert.deepEqual(getNextTrack(queue, { repeat: 1 }), { index: 0, track: localA })
  // Repeat one repeats current unless ignored
  assert.deepEqual(getNextTrack(queue, { repeat: 2 }), { index: 2, track: localC })
  assert.deepEqual(getNextTrack(queue, { repeat: 2, ignoreRepeatOne: true }), { index: 0, track: localA })

  // Previous with repeat off at index 0 returns null, repeat all wraps to last
  const atStart = selectQueueIndex(queue, 0)
  assert.equal(getPreviousTrack(atStart, { repeat: 0 }), null)
  assert.deepEqual(getPreviousTrack(atStart, { repeat: 1 }), { index: 2, track: localC })

  // Shuffle never picks the current index when length > 1
  const shuffled = getNextTrack(atStart, { shuffle: true, randomIndex: () => 0 })
  assert.equal(shuffled.index, 1)
  assert.equal(shuffled.track, localB)

  // Selecting by source-qualified key updates position and generation
  const selected = selectQueueTrack(atStart, getTrackIdentityKey(localC))
  assert.equal(selected.currentIndex, 2)
  assert.equal(isCurrentPlaybackGeneration(selected, atStart.generation), false)
  assert.equal(isCurrentPlaybackGeneration(selected, selected.generation), true)
})

test('reconcileQueueWithLibrary removes deleted tracks, refreshes metadata, and handles empty libraries', () => {
  const initial = setQueue([localA, mockA, localB], { startIndex: 1, context: { type: 'library', label: 'Library' } })
  const refreshedMockA = { ...mockA, title: 'Mock A (Updated)' }

  // Remove localA (before current) and keep mockA + localB
  const afterPartial = reconcileQueueWithLibrary(initial, [refreshedMockA, localB])
  assert.deepEqual(afterPartial.items, [refreshedMockA, localB])
  assert.equal(afterPartial.currentIndex, 0)
  assert.equal(getCurrentTrack(afterPartial).title, 'Mock A (Updated)')
  assert.equal(afterPartial.generation, initial.generation)

  // Remove current track -> advances cleanly and bumps generation
  const afterCurrentRemoved = reconcileQueueWithLibrary(afterPartial, [localB])
  assert.deepEqual(afterCurrentRemoved.items, [localB])
  assert.equal(afterCurrentRemoved.currentIndex, 0)
  assert.ok(afterCurrentRemoved.generation > afterPartial.generation)

  // Empty library clears queue entries cleanly
  const afterEmpty = reconcileQueueWithLibrary(afterCurrentRemoved, [])
  assert.deepEqual(afterEmpty.items, [])
  assert.equal(afterEmpty.currentIndex, -1)
  assert.equal(getCurrentTrack(afterEmpty), null)
})

test('M6.4: insertNextInQueue and clearUpcomingQueue preserve active track, context, identity, and bump generation', () => {
  // Empty queue gets manual queue context
  let queue = insertNextInQueue(createEmptyQueue(), [localA])
  assert.equal(queue.items.length, 1)
  assert.equal(queue.currentIndex, 0)
  assert.deepEqual(queue.context, { type: 'queue', label: 'Queue' })

  queue = appendToQueue(queue, [localB, localC])
  const genBefore = queue.generation

  // Insert mockA (same raw id as localA, different source) to play next
  queue = insertNextInQueue(queue, [mockA])
  assert.deepEqual(queue.items.map((t) => t.title), ['Local A', 'Mock A', 'Local B', 'Local C'])
  assert.equal(queue.currentIndex, 0)
  assert.ok(queue.generation > genBefore)

  // Moving an already-upcoming track to play next deduplicates instead of duplicating
  const genBeforeMove = queue.generation
  queue = insertNextInQueue(queue, [localC])
  assert.deepEqual(queue.items.map((t) => t.title), ['Local A', 'Local C', 'Mock A', 'Local B'])
  assert.ok(queue.generation > genBeforeMove)

  // Clear upcoming keeps current track and context
  const genBeforeClear = queue.generation
  queue = clearUpcomingQueue(queue)
  assert.deepEqual(queue.items.map((t) => t.title), ['Local A'])
  assert.equal(queue.currentIndex, 0)
  assert.deepEqual(queue.context, { type: 'queue', label: 'Queue' })
  assert.ok(queue.generation > genBeforeClear)
})

test('M6.4: shuffle cycle avoids repeating tracks until exhausted and respects repeat modes', () => {
  const queue = setQueue([localA, localB, localC], {
    startIndex: 0,
    context: { type: 'playlist', id: 'pl-shuffle', label: 'Mix' },
  })
  const played = new Set([getTrackIdentityKey(localA)])

  // First pick from unplayed [localB, localC]
  const first = getNextTrack(queue, { shuffle: true, playedKeys: played, randomIndex: () => 0 })
  assert.equal(first.track, localB)
  played.add(getTrackIdentityKey(first.track))

  // Second pick must choose remaining unplayed localC even with randomIndex() === 0
  const second = getNextTrack(selectQueueIndex(queue, first.index), { shuffle: true, playedKeys: played, randomIndex: () => 0 })
  assert.equal(second.track, localC)
  played.add(getTrackIdentityKey(second.track))

  // All played with repeat=0 -> stops cleanly
  assert.equal(getNextTrack(selectQueueIndex(queue, second.index), { repeat: 0, shuffle: true, playedKeys: played }), null)

  // All played with repeat=1 -> wraps into a fresh cycle excluding current
  const wrapped = getNextTrack(selectQueueIndex(queue, second.index), { repeat: 1, shuffle: true, playedKeys: played, randomIndex: () => 0 })
  assert.notEqual(wrapped.track, localC)
})
