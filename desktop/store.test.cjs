const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const {
  RECENT_HISTORY_LIMIT,
  STORE_VERSION,
  createMutationQueue,
  loadStoreFile,
  migrateStore,
  normalizeFolderPaths,
  recoverStore,
  validatePlaylistRecord,
  validateRecentEntry,
  validateSourceTrackRef,
  validateStore,
  validateTrackRecord,
  writeStoreAtomic,
} = require('./store.cjs')

const defaults = { volume: 68, muted: false, shuffle: false, repeat: 0, currentTrackId: null, position: 0 }
let temporaryDirectory

test.beforeEach(async () => { temporaryDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'zinx-store-test-')) })
test.afterEach(async () => { await fs.rm(temporaryDirectory, { recursive: true, force: true }) })

function validTrack(id = 'a'.repeat(40)) {
  const artist = { id: 'artist-1', name: 'Example Artist' }
  return {
    id,
    title: 'Example Track',
    artists: [artist],
    album: { id: 'album-1', title: 'Example Album', artists: [artist] },
    durationMs: 1234,
    filePath: path.join(temporaryDirectory, 'song.mp3'),
  }
}

test('valid store round-trips with an explicit version', async () => {
  const file = path.join(temporaryDirectory, 'zinx-library.json')
  const data = {
    folders: [temporaryDirectory],
    tracks: [validTrack()],
    playlists: [{ id: 'pl-1', name: 'Favorites', description: 'Saved mix', trackRefs: [{ sourceId: 'local-library', id: 'a'.repeat(40) }], createdAt: 100, updatedAt: 200 }],
    likedTracks: [{ sourceId: 'local-library', id: 'a'.repeat(40) }],
    recentHistory: [{ sourceId: 'local-library', id: 'a'.repeat(40), playedAt: 300 }],
    preferences: { ...defaults, volume: 42 },
  }
  await writeStoreAtomic(file, data)
  const loaded = await loadStoreFile(file, defaults)
  assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).version, STORE_VERSION)
  assert.deepEqual(loaded, { version: STORE_VERSION, ...data, readOnly: false, recovered: false, migrated: false })
})

test('malformed JSON recovers to safe defaults', async () => {
  const file = path.join(temporaryDirectory, 'zinx-library.json')
  await fs.writeFile(file, '{broken json', 'utf8')
  assert.deepEqual(await loadStoreFile(file, defaults), {
    version: STORE_VERSION,
    folders: [],
    tracks: [],
    playlists: [],
    likedTracks: [],
    recentHistory: [],
    preferences: defaults,
    readOnly: false,
    recovered: true,
    migrated: false,
  })
})

test('parseable but structurally invalid data preserves valid fields and records', () => {
  const track = validTrack()
  const recovered = recoverStore({
    version: STORE_VERSION,
    folders: [temporaryDirectory, 42],
    tracks: [track, { id: 'bad' }],
    playlists: [],
    likedTracks: [],
    recentHistory: [],
    preferences: { volume: 'loud', muted: true, unknown: 1 },
  }, defaults)
  assert.deepEqual(recovered.folders, [temporaryDirectory])
  assert.deepEqual(recovered.tracks, [track])
  assert.deepEqual(recovered.preferences, { ...defaults, muted: true })
  assert.equal(recovered.recovered, true)
})

test('unsupported versions are read-only and preserve the original file', async () => {
  const file = path.join(temporaryDirectory, 'zinx-library.json')
  const contents = JSON.stringify({ version: STORE_VERSION + 1, folders: [temporaryDirectory], tracks: [validTrack()], preferences: defaults })
  await fs.writeFile(file, contents, 'utf8')
  const recovered = await loadStoreFile(file, defaults)
  assert.equal(recovered.readOnly, true)
  assert.equal(recovered.unsupportedVersion, STORE_VERSION + 1)
  assert.equal(recovered.migrated, false)
  assert.deepEqual(recovered.folders, [])
  assert.deepEqual(recovered.tracks, [])
  assert.deepEqual(recovered.playlists, [])
  assert.deepEqual(recovered.likedTracks, [])
  assert.deepEqual(recovered.recentHistory, [])
  assert.equal(await fs.readFile(file, 'utf8'), contents)
})

test('folder roots are normalized and deduplicated', () => {
  const nested = path.join(temporaryDirectory, 'music')
  assert.deepEqual(normalizeFolderPaths([nested, path.join(nested, '..', 'music'), '', 'relative/music', 1]), [nested])
})

test('invalid track records are rejected and invalid preferences fall back safely', () => {
  const valid = validTrack()
  for (const track of [
    null,
    { ...valid, id: '../../bad' },
    { ...valid, title: '' },
    { ...valid, artists: [] },
    { ...valid, durationMs: Number.NaN },
    { ...valid, filePath: '../relative.mp3' },
    { ...valid, artworkPath: '../outside.png' },
    { ...valid, sourceId: 'bad source!' },
    { ...valid, albumArtist: '   ' },
    { ...valid, trackNumber: -1 },
    { ...valid, discNumber: 1.5 },
    { ...valid, year: 10000 },
    { ...valid, genre: '' },
    { ...valid, addedAt: -5 },
    { ...valid, fileSize: 1.2 },
    { ...valid, mtimeMs: Number.POSITIVE_INFINITY },
  ]) assert.equal(validateTrackRecord(track), false)
  assert.equal(validateTrackRecord({
    ...valid,
    sourceId: 'local-library',
    albumArtist: 'Album Artist',
    trackNumber: 2,
    discNumber: 1,
    year: 2024,
    genre: 'Electronic',
    addedAt: 1700000000000,
    fileSize: 4096,
    mtimeMs: 1700000001000.5,
  }), true)
  const recovered = recoverStore({
    version: STORE_VERSION,
    folders: [temporaryDirectory],
    tracks: [valid],
    playlists: [],
    likedTracks: [],
    recentHistory: [],
    preferences: { volume: 300, repeat: 8, position: -1, currentTrackId: '../path' },
  }, defaults)
  assert.deepEqual(recovered.tracks, [valid])
  assert.deepEqual(recovered.preferences, defaults)
  assert.equal(recovered.recovered, true)
})

test('recovery does not discard valid library data because another record is invalid', async () => {
  const file = path.join(temporaryDirectory, 'zinx-library.json')
  const goodTrack = validTrack()
  await fs.writeFile(file, JSON.stringify({
    version: STORE_VERSION,
    folders: [temporaryDirectory],
    tracks: [goodTrack, { id: 'invalid' }],
    playlists: [],
    likedTracks: [],
    recentHistory: [],
    preferences: defaults,
  }), 'utf8')
  const loaded = await loadStoreFile(file, defaults)
  assert.deepEqual(loaded.tracks, [goodTrack])
  assert.deepEqual(loaded.folders, [temporaryDirectory])
  assert.equal(loaded.recovered, true)
})

test('clean v1 store migrates explicitly to v2 preserving all valid data', async () => {
  const file = path.join(temporaryDirectory, 'zinx-library.json')
  const track = validTrack()
  const v1 = { version: 1, folders: [temporaryDirectory], tracks: [track], preferences: { ...defaults, volume: 55, currentTrackId: track.id, position: 12.5 } }
  await fs.writeFile(file, JSON.stringify(v1), 'utf8')
  const migrated = await loadStoreFile(file, defaults)
  assert.equal(migrated.version, 2)
  assert.equal(migrated.migrated, true)
  assert.equal(migrated.recovered, false)
  assert.equal(migrated.readOnly, false)
  assert.deepEqual(migrated.folders, [temporaryDirectory])
  assert.deepEqual(migrated.tracks, [track])
  assert.deepEqual(migrated.preferences, v1.preferences)
  assert.deepEqual(migrated.playlists, [])
  assert.deepEqual(migrated.likedTracks, [])
  assert.deepEqual(migrated.recentHistory, [])
})

test('v1 to v2 migration is idempotent', () => {
  const track = validTrack()
  const v1 = { version: 1, folders: [temporaryDirectory], tracks: [track], preferences: { ...defaults, currentTrackId: track.id } }
  const first = migrateStore(v1, defaults)
  const second = migrateStore({
    version: first.version,
    folders: first.folders,
    tracks: first.tracks,
    playlists: first.playlists,
    likedTracks: first.likedTracks,
    recentHistory: first.recentHistory,
    preferences: first.preferences,
  }, defaults)
  assert.equal(first.migrated, true)
  assert.equal(second.migrated, false)
  assert.equal(second.recovered, false)
  assert.deepEqual(second.folders, first.folders)
  assert.deepEqual(second.tracks, first.tracks)
  assert.deepEqual(second.playlists, first.playlists)
  assert.deepEqual(second.likedTracks, first.likedTracks)
  assert.deepEqual(second.recentHistory, first.recentHistory)
  assert.deepEqual(second.preferences, first.preferences)
})

test('invalid playlist, liked, and history references are rejected and recovered safely', () => {
  assert.equal(validateSourceTrackRef({ sourceId: 'local-library', id: 'track-1' }), true)
  assert.equal(validateSourceTrackRef({ sourceId: 'bad source', id: 'track-1' }), false)
  assert.equal(validateSourceTrackRef({ sourceId: 'local-library', id: '' }), false)
  assert.equal(validateSourceTrackRef({ sourceId: 'local-library', id: 'bad\nid' }), false)
  assert.equal(validateRecentEntry({ sourceId: 'local-library', id: 'track-1', playedAt: -1 }), false)
  assert.equal(validatePlaylistRecord({ id: 'pl-1', name: ' ', trackRefs: [], createdAt: 0, updatedAt: 0 }), false)

  const oversizedHistory = Array.from({ length: RECENT_HISTORY_LIMIT + 5 }, (_, index) => ({
    sourceId: 'local-library',
    id: `track-${index}`,
    playedAt: index,
  }))
  const recovered = recoverStore({
    version: STORE_VERSION,
    folders: [temporaryDirectory],
    tracks: [validTrack()],
    playlists: [
      {
        id: 'pl-1',
        name: '  Roadtrip  ',
        trackRefs: [
          { sourceId: 'local-library', id: 'a'.repeat(40) },
          { sourceId: 'local-library', id: 'a'.repeat(40) },
          { sourceId: 'invalid!', id: 'bad' },
        ],
        createdAt: 1,
        updatedAt: 2,
      },
      { id: 'pl-1', name: 'Duplicate id', trackRefs: [], createdAt: 1, updatedAt: 2 },
      { id: 'bad\0id', name: 'Bad', trackRefs: [], createdAt: 1, updatedAt: 2 },
    ],
    likedTracks: [
      { sourceId: 'local-library', id: 'a'.repeat(40) },
      { sourceId: 'local-library', id: 'a'.repeat(40) },
      { sourceId: 'mock-library', id: 'm1', extra: true },
      { sourceId: 'bad source', id: 'x' },
    ],
    recentHistory: oversizedHistory,
    preferences: defaults,
  }, defaults)

  assert.equal(recovered.recovered, true)
  assert.deepEqual(recovered.playlists, [{
    id: 'pl-1',
    name: 'Roadtrip',
    trackRefs: [{ sourceId: 'local-library', id: 'a'.repeat(40) }],
    createdAt: 1,
    updatedAt: 2,
  }])
  assert.deepEqual(recovered.likedTracks, [
    { sourceId: 'local-library', id: 'a'.repeat(40) },
    { sourceId: 'mock-library', id: 'm1' },
  ])
  assert.equal(recovered.recentHistory.length, RECENT_HISTORY_LIMIT)
})

test('writeStoreAtomic validates payload before persisting and creates non-destructive v1 backup', async () => {
  const file = path.join(temporaryDirectory, 'zinx-library.json')
  const v1Contents = JSON.stringify({ version: 1, folders: [temporaryDirectory], tracks: [validTrack()], preferences: defaults })
  await fs.writeFile(file, v1Contents, 'utf8')

  const invalidStore = { folders: [temporaryDirectory], tracks: [{ id: 'bad' }], playlists: [], likedTracks: [], recentHistory: [], preferences: defaults }
  assert.throws(() => validateStore(invalidStore))
  await assert.rejects(() => writeStoreAtomic(file, invalidStore))
  assert.equal(await fs.readFile(file, 'utf8'), v1Contents)

  const migrated = migrateStore(JSON.parse(v1Contents), defaults)
  await writeStoreAtomic(file, migrated, { backupFromVersion: 1 })
  assert.equal(await fs.readFile(`${file}.v1.bak`, 'utf8'), v1Contents)
  assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).version, STORE_VERSION)

  // Subsequent backup call must not overwrite the original v1 backup
  await writeStoreAtomic(file, { ...migrated, preferences: { ...defaults, volume: 15 } }, { backupFromVersion: 1 })
  assert.equal(await fs.readFile(`${file}.v1.bak`, 'utf8'), v1Contents)
})

test('mutation queue serializes concurrent async operations in FIFO order', async () => {
  const enqueue = createMutationQueue()
  const order = []
  let state = 0

  const first = enqueue(async () => {
    order.push('first:start')
    await new Promise((resolve) => globalThis.setTimeout(resolve, 25))
    state = 1
    order.push('first:end')
    return state
  })
  const failing = enqueue(async () => {
    order.push('failing:start')
    throw new Error('boom')
  })
  const third = enqueue(async () => {
    order.push('third:start')
    state += 10
    order.push('third:end')
    return state
  })

  const [r1, r3] = await Promise.all([first, failing.catch(() => null).then(() => third)])
  assert.equal(r1, 1)
  assert.equal(r3, 11)
  assert.deepEqual(order, ['first:start', 'first:end', 'failing:start', 'third:start', 'third:end'])
})

test('strict write validation rejects extra keys and duplicate playlist trackRefs', async () => {
  const file = path.join(temporaryDirectory, 'zinx-library.json')
  const base = {
    folders: [temporaryDirectory],
    tracks: [validTrack()],
    playlists: [],
    likedTracks: [],
    recentHistory: [],
    preferences: defaults,
  }
  const ref = { sourceId: 'local-library', id: 'a'.repeat(40) }

  assert.equal(validateSourceTrackRef({ ...ref, extra: true }), false)
  assert.equal(validateRecentEntry({ ...ref, playedAt: 10, extra: true }), false)
  assert.equal(validatePlaylistRecord({ id: 'pl-1', name: 'Mix', trackRefs: [], createdAt: 1, updatedAt: 2, extra: true }), false)
  assert.equal(validatePlaylistRecord({ id: 'pl-1', name: 'Mix', trackRefs: [ref, ref], createdAt: 1, updatedAt: 2 }), false)

  for (const invalid of [
    { ...base, likedTracks: [{ ...ref, extra: true }] },
    { ...base, recentHistory: [{ ...ref, playedAt: 10, extra: true }] },
    { ...base, playlists: [{ id: 'pl-1', name: 'Mix', trackRefs: [ref], createdAt: 1, updatedAt: 2, extra: true }] },
    { ...base, playlists: [{ id: 'pl-1', name: 'Mix', trackRefs: [ref, ref], createdAt: 1, updatedAt: 2 }] },
    { ...base, recentHistory: [{ ...ref, playedAt: 10 }, { sourceId: 'local-library', id: 'b'.repeat(40), playedAt: 20 }] },
  ]) {
    assert.throws(() => validateStore(invalid))
    await assert.rejects(() => writeStoreAtomic(file, invalid))
  }
})

test('playlist recovery flags extra keys on playlist records', () => {
  const recovered = recoverStore({
    version: STORE_VERSION,
    folders: [temporaryDirectory],
    tracks: [validTrack()],
    playlists: [{ id: 'pl-1', name: 'Clean', trackRefs: [], createdAt: 1, updatedAt: 2, extra: 'drop-me' }],
    likedTracks: [],
    recentHistory: [],
    preferences: defaults,
  }, defaults)
  assert.equal(recovered.recovered, true)
  assert.deepEqual(recovered.playlists, [{ id: 'pl-1', name: 'Clean', trackRefs: [], createdAt: 1, updatedAt: 2 }])
})

test('recentHistory recovery deduplicates by newest playedAt, sorts newest-first, then caps', () => {
  const entries = Array.from({ length: RECENT_HISTORY_LIMIT + 5 }, (_, index) => ({
    sourceId: 'local-library',
    id: `track-${index}`,
    playedAt: index,
  }))
  // Add an older duplicate before and a newer duplicate after for track-0
  entries.push({ sourceId: 'local-library', id: 'track-0', playedAt: 1000 })
  entries.unshift({ sourceId: 'local-library', id: 'track-0', playedAt: 1 })
  // Add a different source with same raw ID
  entries.push({ sourceId: 'mock-library', id: 'track-0', playedAt: 999 })

  const recovered = recoverStore({
    version: STORE_VERSION,
    folders: [temporaryDirectory],
    tracks: [validTrack()],
    playlists: [],
    likedTracks: [],
    recentHistory: entries,
    preferences: defaults,
  }, defaults)

  assert.equal(recovered.recovered, true)
  assert.equal(recovered.recentHistory.length, RECENT_HISTORY_LIMIT)
  assert.deepEqual(recovered.recentHistory[0], { sourceId: 'local-library', id: 'track-0', playedAt: 1000 })
  assert.deepEqual(recovered.recentHistory[1], { sourceId: 'mock-library', id: 'track-0', playedAt: 999 })
  assert.equal(recovered.recentHistory[2].playedAt, RECENT_HISTORY_LIMIT + 4)
  for (let index = 1; index < recovered.recentHistory.length; index += 1) {
    assert.ok(recovered.recentHistory[index - 1].playedAt >= recovered.recentHistory[index].playedAt)
  }
})

test('partially corrupted v1 store migrates preserving valid records and original backup', async () => {
  const file = path.join(temporaryDirectory, 'zinx-library.json')
  const goodTrack = validTrack()
  const original = JSON.stringify({
    version: 1,
    folders: [temporaryDirectory, 999],
    tracks: [goodTrack, { id: 'corrupt' }],
    preferences: { volume: 33, repeat: 99 },
  })
  await fs.writeFile(file, original, 'utf8')

  const migrated = await loadStoreFile(file, defaults)
  assert.equal(migrated.version, STORE_VERSION)
  assert.equal(migrated.migrated, true)
  assert.equal(migrated.recovered, true)
  assert.deepEqual(migrated.folders, [temporaryDirectory])
  assert.deepEqual(migrated.tracks, [goodTrack])
  assert.deepEqual(migrated.preferences, { ...defaults, volume: 33 })

  await writeStoreAtomic(file, migrated, { backupFromVersion: 1 })
  assert.equal(await fs.readFile(`${file}.v1.bak`, 'utf8'), original)
  assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).version, STORE_VERSION)
})

test('failed atomic backup cleans up temporary file and leaves target untouched', async () => {
  const file = path.join(temporaryDirectory, 'zinx-library.json')
  const store = {
    version: STORE_VERSION,
    folders: [temporaryDirectory],
    tracks: [validTrack()],
    playlists: [],
    likedTracks: [],
    recentHistory: [],
    preferences: defaults,
  }
  await assert.rejects(() => writeStoreAtomic(file, store, { backupFromVersion: 1 }))
  const entries = await fs.readdir(temporaryDirectory)
  assert.equal(entries.some((name) => name.endsWith('.tmp')), false)
  assert.equal(entries.includes('zinx-library.json.v1.bak'), false)
})
