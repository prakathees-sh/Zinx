const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { createScanCoordinator, scanLibrary } = require('./scanner.cjs')

async function fixture(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'zinx-scanner-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  const root = path.join(dir, 'music')
  await fs.mkdir(root)
  const add = async (relative, contents = 'audio') => {
    const file = path.join(root, relative)
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.writeFile(file, contents)
    return file
  }
  return { dir, root, add }
}
function readableFs(failPaths = []) {
  return {
    readdir: async (folder, options) => {
      if (failPaths.includes(folder)) throw new Error('denied')
      return fs.readdir(folder, options)
    },
    stat: async (file) => {
      if (failPaths.includes(file)) throw new Error('denied')
      return fs.stat(file)
    },
  }
}
const tagged = async (file) => ({ common: { title: path.basename(file, path.extname(file)), artist: 'Test artist', album: 'Test album' }, format: { duration: 12 } })
const run = (roots, previousTracks = [], options = {}) => scanLibrary({ roots, previousTracks, fs: options.fs ?? readableFs(), parseFile: options.parseFile ?? tagged, onArtwork: options.onArtwork })

test('discovers supported formats recursively and ignores unsupported formats', async (t) => {
  const { root, add } = await fixture(t)
  for (const ext of ['mp3', 'wav', 'flac', 'ogg', 'm4a', 'MP3']) await add(`nested/song.${ext}`)
  await add('nested/readme.txt')
  const result = await run([root])
  assert.equal(result.tracks.length, 6)
  assert.equal(result.counters.unsupported, 1)
})

test('scans independent roots and retains tracks from inaccessible roots', async (t) => {
  const { dir, root, add } = await fixture(t)
  const keptFile = await add('kept.mp3')
  const otherRoot = path.join(dir, 'other')
  await fs.mkdir(otherRoot)
  await fs.writeFile(path.join(otherRoot, 'new.flac'), 'audio')
  const initial = (await run([root, otherRoot])).tracks
  const next = await run([root, otherRoot], initial, { fs: readableFs([root]) })
  assert.equal(next.tracks.length, 2)
  assert.equal(next.counters.failedRoots.includes(root), true)
  assert.equal(next.counters.successfulRoots.includes(otherRoot), true)
  assert.equal(next.tracks.some((track) => track.filePath === keptFile), true)
})

test('keeps readable files with fallback metadata and isolates unreadable files', async (t) => {
  const { root, add } = await fixture(t)
  const bad = await add('bad.mp3')
  const parseFail = await add('tags.wav')
  const result = await run([root], [], { fs: readableFs([bad]), parseFile: async (file) => { if (file === parseFail) throw new Error('bad tags'); return tagged(file) } })
  assert.equal(result.tracks.length, 1)
  assert.equal(result.tracks[0].title, 'tags')
  assert.equal(result.tracks[0].artists[0].name, 'Unknown artist')
  assert.equal(result.counters.metadataErrors, 1)
  assert.equal(result.counters.inaccessible, 1)
})

test('deduplicates overlapping roots and avoids metadata work for unchanged files', async (t) => {
  const { root, add } = await fixture(t)
  const file = await add('nested/one.m4a')
  let parses = 0
  const parseFile = async (name) => { parses += 1; return tagged(name) }
  const first = await run([root, path.join(root, 'nested')], [], { parseFile })
  const second = await scanLibrary({ roots: [root, path.join(root, 'nested')], previousTracks: first.tracks, previousStats: first.fileStats, fs: readableFs(), parseFile })
  assert.equal(first.tracks.length, 1)
  assert.equal(second.tracks.length, 1)
  assert.equal(parses, 1)
  await fs.writeFile(file, 'changed audio payload')
  const third = await scanLibrary({ roots: [root], previousTracks: second.tracks, previousStats: second.fileStats, fs: readableFs(), parseFile })
  assert.equal(parses, 2)
  assert.equal(third.tracks.length, 1)
})

test('failed roots do not clear prior data and repeated scans are stable', async (t) => {
  const { root, add } = await fixture(t)
  await add('one.mp3')
  const first = await run([root])
  const repeated = await run([root], first.tracks)
  assert.deepEqual(repeated.tracks, first.tracks)
  const failed = await run([root], first.tracks, { fs: readableFs([root]) })
  assert.deepEqual(failed.tracks, first.tracks)
})

test('concurrent scan calls can be serialized through a shared in-flight promise', async (t) => {
  const { root, add } = await fixture(t)
  await add('one.mp3')
  let parses = 0
  let release
  const gate = new Promise((resolve) => { release = resolve })
  const parseFile = async (file) => { parses += 1; await gate; return tagged(file) }
  const coordinate = createScanCoordinator()
  const operation = () => run([root], [], { parseFile })
  const first = coordinate(operation)
  const duplicate = coordinate(operation)
  release()
  const [a, b] = await Promise.all([first, duplicate])
  assert.equal(parses, 1)
  assert.deepEqual(a.tracks, b.tracks)
})
