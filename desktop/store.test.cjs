const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { STORE_VERSION, loadStoreFile, normalizeFolderPaths, recoverStore, validateTrackRecord, writeStoreAtomic } = require('./store.cjs')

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
  const data = { folders: [temporaryDirectory], tracks: [validTrack()], preferences: { ...defaults, volume: 42 } }
  await writeStoreAtomic(file, data)
  const loaded = await loadStoreFile(file, defaults)
  assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).version, STORE_VERSION)
  assert.deepEqual(loaded, { ...data, readOnly: false, recovered: false })
})

test('malformed JSON recovers to safe defaults', async () => {
  const file = path.join(temporaryDirectory, 'zinx-library.json')
  await fs.writeFile(file, '{broken json', 'utf8')
  assert.deepEqual(await loadStoreFile(file, defaults), { folders: [], tracks: [], preferences: defaults, readOnly: false, recovered: true })
})

test('parseable but structurally invalid data preserves valid fields and records', () => {
  const track = validTrack()
  const recovered = recoverStore({ version: STORE_VERSION, folders: [temporaryDirectory, 42], tracks: [track, { id: 'bad' }], preferences: { volume: 'loud', muted: true, unknown: 1 } }, defaults)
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
  assert.deepEqual(recovered.folders, [])
  assert.deepEqual(recovered.tracks, [])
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
  ]) assert.equal(validateTrackRecord(track), false)
  const recovered = recoverStore({ version: STORE_VERSION, folders: [temporaryDirectory], tracks: [valid], preferences: { volume: 300, repeat: 8, position: -1, currentTrackId: '../path' } }, defaults)
  assert.deepEqual(recovered.tracks, [valid])
  assert.deepEqual(recovered.preferences, defaults)
  assert.equal(recovered.recovered, true)
})

test('recovery does not discard valid library data because another record is invalid', async () => {
  const file = path.join(temporaryDirectory, 'zinx-library.json')
  const goodTrack = validTrack()
  await fs.writeFile(file, JSON.stringify({ version: STORE_VERSION, folders: [temporaryDirectory], tracks: [goodTrack, { id: 'invalid' }], preferences: defaults }), 'utf8')
  const loaded = await loadStoreFile(file, defaults)
  assert.deepEqual(loaded.tracks, [goodTrack])
  assert.deepEqual(loaded.folders, [temporaryDirectory])
  assert.equal(loaded.recovered, true)
})
