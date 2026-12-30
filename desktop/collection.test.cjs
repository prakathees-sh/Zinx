const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const {
  addTrackToPlaylist,
  createPlaylist,
  deletePlaylist,
  recordPlayedTrack,
  removeTrackFromPlaylist,
  renamePlaylist,
  reorderPlaylistTrack,
  toggleLikedTrack,
} = require('./collection.cjs')
const { RECENT_HISTORY_LIMIT, STORE_VERSION, loadStoreFile, writeStoreAtomic } = require('./store.cjs')

const localA = { sourceId: 'local-library', id: 'a'.repeat(40) }
const localB = { sourceId: 'local-library', id: 'b'.repeat(40) }
const otherA = { sourceId: 'mock-library', id: 'a'.repeat(40) }

test('playlist CRUD creates, renames, updates description, and deletes immutably', () => {
  const initial = []
  const created = createPlaylist(initial, { name: '  Late Night  ', description: 'Chill' }, { id: 'pl-1', now: () => 100 })
  assert.deepEqual(initial, [])
  assert.deepEqual(created.playlist, {
    id: 'pl-1',
    name: 'Late Night',
    description: 'Chill',
    trackRefs: [],
    createdAt: 100,
    updatedAt: 100,
  })

  const renamed = renamePlaylist(created.playlists, { id: 'pl-1', name: 'Midnight' }, { now: () => 200 })
  assert.equal(renamed.playlist.name, 'Midnight')
  assert.equal(renamed.playlist.description, 'Chill')
  assert.equal(renamed.playlist.createdAt, 100)
  assert.equal(renamed.playlist.updatedAt, 200)
  assert.equal(created.playlist.name, 'Late Night')

  const clearedDesc = renamePlaylist(renamed.playlists, { id: 'pl-1', name: 'Midnight', description: undefined }, { now: () => 300 })
  assert.equal('description' in clearedDesc.playlist, false)

  const deleted = deletePlaylist(clearedDesc.playlists, { id: 'pl-1' })
  assert.equal(deleted.deletedId, 'pl-1')
  assert.deepEqual(deleted.playlists, [])
  assert.equal(clearedDesc.playlists.length, 1)
})

test('playlist membership prevents duplicates, isolates cross-source IDs, removes, and reorders accurately', () => {
  let { playlists } = createPlaylist([], { name: 'Mix' }, { id: 'pl-1', now: () => 1 })

  const add1 = addTrackToPlaylist(playlists, { id: 'pl-1', trackRef: localA }, { now: () => 2 })
  assert.equal(add1.added, true)
  playlists = add1.playlists

  // Duplicate same source + id is rejected as a no-op
  const dup = addTrackToPlaylist(playlists, { id: 'pl-1', trackRef: localA }, { now: () => 3 })
  assert.equal(dup.added, false)
  assert.equal(dup.playlist.trackRefs.length, 1)

  // Same raw id from a different source is distinct
  playlists = addTrackToPlaylist(playlists, { id: 'pl-1', trackRef: otherA }, { now: () => 4 }).playlists
  playlists = addTrackToPlaylist(playlists, { id: 'pl-1', trackRef: localB }, { now: () => 5 }).playlists
  assert.deepEqual(playlists[0].trackRefs, [localA, otherA, localB])

  // Reorder localB (index 2) to front (index 0)
  const reordered = reorderPlaylistTrack(playlists, { id: 'pl-1', fromIndex: 2, toIndex: 0 }, { now: () => 6 })
  assert.equal(reordered.reordered, true)
  assert.deepEqual(reordered.playlist.trackRefs, [localB, localA, otherA])

  // Removing localA must NOT remove otherA
  const removed = removeTrackFromPlaylist(reordered.playlists, { id: 'pl-1', trackRef: localA }, { now: () => 7 })
  assert.equal(removed.removed, true)
  assert.deepEqual(removed.playlist.trackRefs, [localB, otherA])

  // Invalid reorder bounds reject cleanly
  assert.throws(() => reorderPlaylistTrack(removed.playlists, { id: 'pl-1', fromIndex: -1, toIndex: 0 }), /Invalid request/)
  assert.throws(() => reorderPlaylistTrack(removed.playlists, { id: 'pl-1', fromIndex: 0, toIndex: 5 }), /Invalid request/)
})

test('playlist and track ref mutations reject malformed inputs', () => {
  const { playlists } = createPlaylist([], { name: 'Valid' }, { id: 'pl-1', now: () => 1 })
  assert.throws(() => createPlaylist([], { name: '   ' }), /Invalid request/)
  assert.throws(() => createPlaylist([], { name: 'x'.repeat(121) }), /Invalid request/)
  assert.throws(() => createPlaylist([], { name: 'Ok', description: 'd'.repeat(501) }), /Invalid request/)
  assert.throws(() => renamePlaylist(playlists, { id: 'missing', name: 'Nope' }), /Invalid request/)
  assert.throws(() => deletePlaylist(playlists, { id: 'missing' }), /Invalid request/)
  assert.throws(() => addTrackToPlaylist(playlists, { id: 'pl-1', trackRef: { sourceId: 'bad source', id: '1' } }), /Invalid request/)
  assert.throws(() => addTrackToPlaylist(playlists, { id: 'pl-1', trackRef: { sourceId: 'local-library', id: '1', extra: true } }), /Invalid request/)
})

test('toggleLikedTrack preserves cross-source identity and prevents duplicates', () => {
  let liked = []
  const first = toggleLikedTrack(liked, localA)
  assert.equal(first.liked, true)
  liked = first.likedTracks

  const second = toggleLikedTrack(liked, otherA)
  assert.equal(second.liked, true)
  liked = second.likedTracks
  assert.deepEqual(liked, [localA, otherA])

  const unlikeLocal = toggleLikedTrack(liked, localA)
  assert.equal(unlikeLocal.liked, false)
  assert.deepEqual(unlikeLocal.likedTracks, [otherA])
})

test('recordPlayedTrack keeps newest-first order, deduplicates by source-qualified identity, and caps at 50', () => {
  let history = []
  for (let index = 0; index < RECENT_HISTORY_LIMIT + 5; index += 1) {
    history = recordPlayedTrack(history, { sourceId: 'local-library', id: `t-${index}` }, { now: () => index }).recentHistory
  }
  assert.equal(history.length, RECENT_HISTORY_LIMIT)
  assert.equal(history[0].id, `t-${RECENT_HISTORY_LIMIT + 4}`)
  assert.equal(history[history.length - 1].id, 't-5')

  // Replay an existing track -> moves to front with newest playedAt, length stays capped
  history = recordPlayedTrack(history, { sourceId: 'local-library', id: 't-10' }, { now: () => 9999 }).recentHistory
  assert.equal(history.length, RECENT_HISTORY_LIMIT)
  assert.deepEqual(history[0], { sourceId: 'local-library', id: 't-10', playedAt: 9999 })
  assert.equal(history.filter((entry) => entry.id === 't-10').length, 1)

  // Same raw ID from another source stays separate
  history = recordPlayedTrack(history, { sourceId: 'mock-library', id: 't-10' }, { now: () => 10000 }).recentHistory
  assert.equal(history.length, RECENT_HISTORY_LIMIT)
  assert.deepEqual(history[0], { sourceId: 'mock-library', id: 't-10', playedAt: 10000 })
  assert.deepEqual(history[1], { sourceId: 'local-library', id: 't-10', playedAt: 9999 })
})

test('collection mutations round-trip cleanly through Store v2 persistence and reload', async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zinx-collection-store-'))
  const storePath = path.join(tempDir, 'zinx-library.json')
  const defaults = { volume: 68, muted: false, shuffle: false, repeat: 0, currentTrackId: null, position: 0 }

  try {
    let playlists = []
    let likedTracks = []
    let recentHistory = []

    playlists = createPlaylist(playlists, { name: 'Roadtrip', description: 'Night drive' }, { id: 'pl-1', now: () => 100 }).playlists
    playlists = addTrackToPlaylist(playlists, { id: 'pl-1', trackRef: localA }, { now: () => 101 }).playlists
    playlists = addTrackToPlaylist(playlists, { id: 'pl-1', trackRef: otherA }, { now: () => 102 }).playlists
    playlists = addTrackToPlaylist(playlists, { id: 'pl-1', trackRef: localB }, { now: () => 103 }).playlists
    playlists = reorderPlaylistTrack(playlists, { id: 'pl-1', fromIndex: 2, toIndex: 0 }, { now: () => 104 }).playlists
    playlists = renamePlaylist(playlists, { id: 'pl-1', name: 'Midnight Drive', description: 'Updated' }, { now: () => 105 }).playlists

    likedTracks = toggleLikedTrack(likedTracks, localA).likedTracks
    likedTracks = toggleLikedTrack(likedTracks, otherA).likedTracks

    recentHistory = recordPlayedTrack(recentHistory, localA, { now: () => 200 }).recentHistory
    recentHistory = recordPlayedTrack(recentHistory, otherA, { now: () => 205 }).recentHistory
    recentHistory = recordPlayedTrack(recentHistory, localA, { now: () => 210 }).recentHistory

    await writeStoreAtomic(storePath, {
      version: STORE_VERSION,
      folders: [],
      tracks: [],
      playlists,
      likedTracks,
      recentHistory,
      preferences: defaults,
    })

    const reloaded = await loadStoreFile(storePath, defaults)
    assert.equal(reloaded.version, STORE_VERSION)
    assert.equal(reloaded.recovered, false)
    assert.equal(reloaded.readOnly, false)
    assert.deepEqual(reloaded.playlists, [{
      id: 'pl-1',
      name: 'Midnight Drive',
      description: 'Updated',
      trackRefs: [localB, localA, otherA],
      createdAt: 100,
      updatedAt: 105,
    }])
    assert.deepEqual(reloaded.likedTracks, [localA, otherA])
    assert.deepEqual(reloaded.recentHistory, [
      { ...localA, playedAt: 210 },
      { ...otherA, playedAt: 205 },
    ])

    // Stale/unavailable references remain removable and unlikable after reload
    const afterRemove = removeTrackFromPlaylist(reloaded.playlists, { id: 'pl-1', trackRef: localA }, { now: () => 300 }).playlists
    const afterUnlike = toggleLikedTrack(reloaded.likedTracks, localA).likedTracks
    const afterDelete = deletePlaylist(afterRemove, { id: 'pl-1' }).playlists

    await writeStoreAtomic(storePath, {
      version: STORE_VERSION,
      folders: [],
      tracks: [],
      playlists: afterDelete,
      likedTracks: afterUnlike,
      recentHistory: reloaded.recentHistory,
      preferences: defaults,
    })

    const finalState = await loadStoreFile(storePath, defaults)
    assert.deepEqual(finalState.playlists, [])
    assert.deepEqual(finalState.likedTracks, [otherA])
    assert.deepEqual(finalState.recentHistory, [
      { ...localA, playedAt: 210 },
      { ...otherA, playedAt: 205 },
    ])
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true })
  }
})
