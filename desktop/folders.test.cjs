const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const {
  containsPath,
  countTracksByFolder,
  findSavedFolder,
  mergeSingleFolderScan,
  reconcileScanWithSavedFolders,
  removeFolderFromLibrary,
} = require('./folders.cjs')
const { reconcilePlayback } = require('../src/library/playbackLifecycle.cjs')
const { validateStore } = require('./store.cjs')

const track = (id, filePath, artworkPath) => ({
  id,
  sourceId: 'local-library',
  title: `Track ${id}`,
  artists: [{ id: 'a1', name: 'Artist' }],
  durationMs: 1000,
  filePath,
  ...(artworkPath ? { artworkPath } : {}),
})

test('containsPath and findSavedFolder handle normalized paths and reject sibling prefixes', () => {
  const root = path.resolve('/music/rock')
  const child = path.join(root, 'album', 'song.mp3')
  const sibling = path.resolve('/music/rock-other/song.mp3')
  assert.equal(containsPath(root, child), true)
  assert.equal(containsPath(root, sibling), false)
  assert.equal(containsPath(root, '../escape.mp3'), false)
  assert.equal(findSavedFolder([root], path.join(root, 'sub', '..')), root)
  assert.equal(findSavedFolder([root], sibling), null)
  assert.equal(findSavedFolder([root], 'relative/path'), null)
  assert.equal(findSavedFolder([root], `${root}\0evil`), null)
})

test('countTracksByFolder deduplicates duplicate track IDs within a root and counts nested roots accurately', () => {
  const parent = path.resolve('/music')
  const child = path.resolve('/music/jazz')
  const t1 = track('a'.repeat(40), path.join(parent, 'one.mp3'))
  const t2 = track('b'.repeat(40), path.join(child, 'two.mp3'))
  const duplicateT2 = track('b'.repeat(40), path.join(child, 'two.mp3'))

  const counts = countTracksByFolder([parent, child], [t1, t2, duplicateT2])
  assert.equal(counts.get(parent), 2)
  assert.equal(counts.get(child), 1)
})

test('removeFolderFromLibrary removes exclusively owned tracks and retains tracks owned by nested/overlapping roots', () => {
  const parent = path.resolve('/music')
  const child = path.resolve('/music/favorites')
  const other = path.resolve('/archive')
  const parentOnly = track('1'.repeat(40), path.join(parent, 'a.mp3'))
  const inChild = track('2'.repeat(40), path.join(child, 'b.mp3'))
  const inOther = track('3'.repeat(40), path.join(other, 'c.mp3'))

  // Removing child keeps its track because parent still covers it
  const removeChild = removeFolderFromLibrary({
    savedFolders: [parent, child, other],
    tracks: [parentOnly, inChild, inOther],
    targetFolder: child,
  })
  assert.deepEqual(removeChild.folders, [parent, other])
  assert.deepEqual(removeChild.tracks.map((item) => item.id), [parentOnly.id, inChild.id, inOther.id])
  assert.deepEqual(removeChild.removedTrackIds, [])

  // Removing parent removes parentOnly but retains inChild (owned by child) and inOther (owned by other)
  const removeParent = removeFolderFromLibrary({
    savedFolders: [parent, child, other],
    tracks: [parentOnly, inChild, inOther],
    targetFolder: parent,
  })
  assert.deepEqual(removeParent.folders, [child, other])
  assert.deepEqual(removeParent.tracks.map((item) => item.id), [inChild.id, inOther.id])
  assert.deepEqual(removeParent.removedTrackIds, [parentOnly.id])

  // Unsaved folder request is rejected
  assert.throws(() => removeFolderFromLibrary({
    savedFolders: [other],
    tracks: [inOther],
    targetFolder: path.resolve('/unsaved'),
  }), /not in saved library/)
})

test('active playback reconciles cleanly when its owning folder is removed', () => {
  const removed = path.resolve('/music/removed')
  const kept = path.resolve('/music/kept')
  const removedTrack = track('1'.repeat(40), path.join(removed, 'a.mp3'))
  const keptTrack = track('2'.repeat(40), path.join(kept, 'b.mp3'))
  const prefs = { volume: 50, muted: false, shuffle: false, repeat: 0, currentTrackId: removedTrack.id, position: 42 }

  const result = removeFolderFromLibrary({
    savedFolders: [removed, kept],
    tracks: [removedTrack, keptTrack],
    targetFolder: removed,
  })
  const reconciled = reconcilePlayback(result.tracks, prefs)
  assert.equal(reconciled.selected.id, keptTrack.id)
  assert.equal(reconciled.position, 0)
  assert.equal(reconciled.preferences.currentTrackId, keptTrack.id)
  assert.equal(reconciled.preferences.volume, 50)
})

test('mergeSingleFolderScan replaces target folder tracks while keeping tracks and stats outside target', () => {
  const rootA = path.resolve('/music/a')
  const rootB = path.resolve('/music/b')
  const oldA = track('1'.repeat(40), path.join(rootA, 'old.mp3'))
  const newA = track('2'.repeat(40), path.join(rootA, 'new.mp3'))
  const keepB = track('3'.repeat(40), path.join(rootB, 'keep.mp3'))

  const previousStats = new Map([
    [oldA.id, { size: 1, modifiedTime: 1 }],
    [keepB.id, { size: 2, modifiedTime: 2 }],
  ])
  const scannedStats = new Map([
    [newA.id, { size: 3, modifiedTime: 3 }],
  ])

  const merged = mergeSingleFolderScan({
    targetFolder: rootA,
    previousTracks: [oldA, keepB],
    scannedTracks: [newA],
    previousStats,
    scannedStats,
  })
  assert.deepEqual(merged.tracks.map((item) => item.id), [keepB.id, newA.id])
  assert.deepEqual(merged.fileStats.get(keepB.id), { size: 2, modifiedTime: 2 })
  assert.deepEqual(merged.fileStats.get(newA.id), { size: 3, modifiedTime: 3 })
  assert.equal(merged.fileStats.has(oldA.id), false)
})

test('reconcileScanWithSavedFolders drops exclusively removed tracks, stats, and statuses while keeping overlapping root tracks', () => {
  const parent = path.resolve('/music')
  const child = path.resolve('/music/keep')
  const other = path.resolve('/other')
  const parentOnly = track('1'.repeat(40), path.join(parent, 'removed.mp3'))
  const inChild = track('2'.repeat(40), path.join(child, 'kept-in-child.mp3'))
  const inOther = track('3'.repeat(40), path.join(other, 'kept-in-other.mp3'))

  const fileStats = new Map([
    [parentOnly.id, { size: 10, modifiedTime: 100 }],
    [inChild.id, { size: 20, modifiedTime: 200 }],
    [inOther.id, { size: 30, modifiedTime: 300 }],
  ])
  const projectedStatuses = [
    { path: parent, status: 'available' },
    { path: child, status: 'partial' },
    { path: other, status: 'available' },
  ]

  // Simulate parent removed while full scan over [parent, child, other] was in flight
  const remainingFolders = [child, other]
  const reconciled = reconcileScanWithSavedFolders({
    savedFolders: remainingFolders,
    tracks: [parentOnly, inChild, inOther],
    fileStats,
    projectedStatuses,
  })

  assert.deepEqual(reconciled.tracks.map((item) => item.id), [inChild.id, inOther.id])
  assert.equal(reconciled.fileStats.has(parentOnly.id), false)
  assert.deepEqual(reconciled.fileStats.get(inChild.id), { size: 20, modifiedTime: 200 })
  assert.deepEqual(reconciled.fileStats.get(inOther.id), { size: 30, modifiedTime: 300 })
  assert.deepEqual(reconciled.projectedStatuses, [
    { path: child, status: 'partial' },
    { path: other, status: 'available' },
  ])
  assert.doesNotThrow(() => validateStore({
    folders: remainingFolders,
    tracks: reconciled.tracks,
    playlists: [],
    likedTracks: [],
    recentHistory: [],
    preferences: { volume: 68, muted: false, shuffle: false, repeat: 0, currentTrackId: null, position: 0 },
  }))
})
