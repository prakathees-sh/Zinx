const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { createScanCoordinator, extractTrackMetadata, scanLibrary } = require('./scanner.cjs')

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
const run = (roots, previousTracks = [], options = {}) => scanLibrary({ roots, previousTracks, previousStats: options.previousStats, fs: options.fs ?? readableFs(), parseFile: options.parseFile ?? tagged, onArtwork: options.onArtwork })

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

test('an accessible root removes tracks whose files were genuinely deleted', async (t) => {
  const { root, add } = await fixture(t)
  const deleted = await add('deleted.mp3')
  await add('kept.flac')
  const initial = await run([root])
  await fs.unlink(deleted)
  const rescanned = await run([root], initial.tracks)
  assert.deepEqual(rescanned.tracks.map((track) => path.basename(track.filePath)), ['kept.flac'])
})

test('an inaccessible nested subtree retains its tracks while accessible siblings update', async (t) => {
  const { root, add } = await fixture(t)
  const inaccessibleFile = await add('private/kept.mp3')
  const removedFile = await add('visible/removed.mp3')
  const initial = await run([root])
  await fs.unlink(removedFile)
  const rescanned = await run([root], initial.tracks, { fs: readableFs([path.join(root, 'private')]) })
  assert.equal(rescanned.tracks.some((track) => track.filePath === inaccessibleFile), true)
  assert.equal(rescanned.tracks.some((track) => track.filePath === removedFile), false)
})

test('unreadable indexed files remain until they can be checked again', async (t) => {
  const { root, add } = await fixture(t)
  const file = await add('song.mp3')
  const initial = await run([root])
  const inaccessible = await run([root], initial.tracks, { fs: readableFs([file]) })
  assert.equal(inaccessible.tracks.length, 1)
  assert.equal(inaccessible.tracks[0].filePath, file)
  const readableAgain = await run([root], inaccessible.tracks)
  assert.equal(readableAgain.tracks.length, 1)
})

test('renames create a new path-derived ID without moving the prior entry', async (t) => {
  const { root, add } = await fixture(t)
  const oldPath = await add('old-name.mp3')
  const initial = await run([root])
  const newPath = path.join(root, 'new-name.mp3')
  await fs.rename(oldPath, newPath)
  const rescanned = await run([root], initial.tracks)
  assert.equal(rescanned.tracks.length, 1)
  assert.notEqual(rescanned.tracks[0].id, initial.tracks[0].id)
  assert.equal(rescanned.tracks[0].filePath, newPath)
})

test('metadata failures do not cache a changed fingerprint and retry on the next scan', async (t) => {
  const { root, add } = await fixture(t)
  const file = await add('song.mp3', 'initial')
  let parses = 0
  const parseFile = async (name) => { parses += 1; return tagged(name) }
  const initial = await run([root], [], { parseFile })
  await fs.writeFile(file, 'changed size')
  const failed = await run([root], initial.tracks, { previousStats: initial.fileStats, parseFile: async () => { parses += 1; throw new Error('temporary parser failure') } })
  assert.equal(failed.tracks[0].title, initial.tracks[0].title)
  const recovered = await run([root], failed.tracks, { previousStats: failed.fileStats, parseFile })
  assert.equal(parses, 3)
  assert.equal(recovered.tracks[0].title, 'song')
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

test('extracts enriched metadata fields including multiple artists, albumArtist, numbers, year, and genre', async (t) => {
  const { root, add } = await fixture(t)
  const file = await add('enriched.flac')
  const result = await scanLibrary({
    roots: [root],
    previousTracks: [],
    fs: readableFs(),
    now: () => 1700000000000,
    parseFile: async () => ({
      common: {
        title: 'Midnight Drive',
        artists: ['Daft Punk', 'Pharrell Williams', 'daft punk'],
        albumartist: 'Daft Punk',
        album: 'Random Access Memories',
        track: { no: 8, of: 13 },
        disk: { no: 1, of: 2 },
        year: 2013,
        genre: ['  Electronic  ', 'Disco'],
      },
      format: { duration: 369.4 },
    }),
  })
  assert.equal(result.tracks.length, 1)
  const track = result.tracks[0]
  assert.equal(track.title, 'Midnight Drive')
  assert.deepEqual(track.artists.map((artist) => artist.name), ['Daft Punk', 'Pharrell Williams'])
  assert.equal(track.albumArtist, 'Daft Punk')
  assert.equal(track.album.title, 'Random Access Memories')
  assert.equal(track.album.artists[0].name, 'Daft Punk')
  assert.equal(track.trackNumber, 8)
  assert.equal(track.discNumber, 1)
  assert.equal(track.year, 2013)
  assert.equal(track.genre, 'Electronic')
  assert.equal(track.durationMs, 369400)
  assert.equal(track.addedAt, 1700000000000)
  assert.equal(typeof track.fileSize, 'number')
  assert.equal(typeof track.mtimeMs, 'number')
  assert.equal(track.filePath, file)

  // Date string fallback when common.year is missing
  const fromDate = extractTrackMetadata(file, { common: { date: '2021-05-14' }, format: { duration: 10 } })
  assert.equal(fromDate.year, 2021)
})

test('persisted fileSize and mtimeMs reuse cache across restarts and preserve addedAt on re-parse', async (t) => {
  const { root, add } = await fixture(t)
  const file = await add('track.mp3', 'original audio')
  let parses = 0
  let clock = 1000
  const parseFile = async () => {
    parses += 1
    return { common: { title: `parse-${parses}`, artist: 'Artist', album: 'Album' }, format: { duration: 5 } }
  }

  const first = await scanLibrary({ roots: [root], previousTracks: [], fs: readableFs(), parseFile, now: () => clock })
  assert.equal(parses, 1)
  assert.equal(first.tracks[0].addedAt, 1000)

  // Simulate restart: previousStats is empty, only persisted track records remain
  clock = 2000
  const afterRestart = await scanLibrary({ roots: [root], previousTracks: first.tracks, previousStats: new Map(), fs: readableFs(), parseFile, now: () => clock })
  assert.equal(parses, 1)
  assert.equal(afterRestart.tracks[0].title, 'parse-1')
  assert.equal(afterRestart.tracks[0].addedAt, 1000)

  // Modify file content (changes size and/or mtimeMs) -> must re-parse and keep original addedAt
  clock = 3000
  await fs.writeFile(file, 'updated audio content with new length')
  const updated = await scanLibrary({ roots: [root], previousTracks: afterRestart.tracks, previousStats: new Map(), fs: readableFs(), parseFile, now: () => clock })
  assert.equal(parses, 2)
  assert.equal(updated.tracks[0].title, 'parse-2')
  assert.equal(updated.tracks[0].addedAt, 1000)
})

test('case-insensitive artist and album IDs match while preserving original display names', async (t) => {
  const { root, add } = await fixture(t)
  await add('a.mp3')
  await add('b.mp3')
  const result = await scanLibrary({
    roots: [root],
    previousTracks: [],
    fs: readableFs(),
    parseFile: async (file) => file.endsWith('a.mp3')
      ? { common: { title: 'A', artist: 'Daft Punk', album: 'Discovery' }, format: { duration: 100 } }
      : { common: { title: 'B', artist: 'daft punk', album: 'discovery' }, format: { duration: 100 } },
  })
  const first = result.tracks.find((track) => track.title === 'A')
  const second = result.tracks.find((track) => track.title === 'B')
  assert.equal(first.artists[0].id, second.artists[0].id)
  assert.equal(first.album.id, second.album.id)
  assert.equal(first.artists[0].name, 'Daft Punk')
  assert.equal(second.artists[0].name, 'daft punk')
  assert.equal(first.album.title, 'Discovery')
  assert.equal(second.album.title, 'discovery')
})

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

test('scan coordinator queues distinct folder scans FIFO instead of coalescing them', async () => {
  const coordinate = createScanCoordinator()
  const events = []
  const gateA = deferred()
  const gateB = deferred()

  const scanA = coordinate(async () => {
    events.push('A:start')
    await gateA.promise
    events.push('A:end')
    return 'result-A'
  }, 'folder:/music/a')

  const scanB = coordinate(async () => {
    events.push('B:start')
    await gateB.promise
    events.push('B:end')
    return 'result-B'
  }, 'folder:/music/b')

  await Promise.resolve()
  assert.deepEqual(events, ['A:start'])
  gateA.resolve()
  gateB.resolve()
  const [resultA, resultB] = await Promise.all([scanA, scanB])
  assert.equal(resultA, 'result-A')
  assert.equal(resultB, 'result-B')
  assert.deepEqual(events, ['A:start', 'A:end', 'B:start', 'B:end'])
})

test('scan coordinator keeps full and single-folder scans distinct and supports non-coalescing scans', async () => {
  const coordinate = createScanCoordinator()
  const events = []
  const gateFull = deferred()
  const gateFolder = deferred()
  const gateAdd = deferred()

  const full1 = coordinate(async () => {
    events.push('full:start')
    await gateFull.promise
    events.push('full:end')
    return 'full-result'
  }, 'full')
  const fullCoalesced = coordinate(async () => {
    events.push('full-duplicate:should-not-run')
    return 'duplicate'
  }, 'full')
  const singleFolder = coordinate(async () => {
    events.push('folder:start')
    await gateFolder.promise
    events.push('folder:end')
    return 'folder-result'
  }, 'folder:/music/a')
  const nonCoalescingFull = coordinate(async () => {
    events.push('add:start')
    await gateAdd.promise
    events.push('add:end')
    return 'add-result'
  }, null)

  gateFull.resolve()
  gateFolder.resolve()
  gateAdd.resolve()
  const results = await Promise.all([full1, fullCoalesced, singleFolder, nonCoalescingFull])
  assert.deepEqual(results, ['full-result', 'full-result', 'folder-result', 'add-result'])
  assert.deepEqual(events, ['full:start', 'full:end', 'folder:start', 'folder:end', 'add:start', 'add:end'])
})

test('scan coordinator advances queue after a rejected scan', async () => {
  const coordinate = createScanCoordinator()
  const gate = deferred()
  const failing = coordinate(async () => {
    await gate.promise
    throw new Error('scan failed')
  }, 'folder:/music/fail')
  const next = coordinate(async () => 'recovered', 'folder:/music/ok')
  gate.resolve()
  await assert.rejects(() => failing, /scan failed/)
  assert.equal(await next, 'recovered')
})
