const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const EventEmitter = require('node:events')
const core = require('../src/core/index.cjs')
const { parseCliArgs, tokenizeReplLine } = require('../cli/args.cjs')
const { createLinuxAudioAdapter, detectLinuxAudioBackend } = require('../cli/audioAdapter.cjs')
const { createCliRunner } = require('../cli/index.cjs')
const { getCliPaths, saveCliStore } = require('../cli/storage.cjs')
const { STORE_VERSION } = require('./store.cjs')

function createMemoryStream() {
  let buffer = ''
  return {
    isTTY: false,
    write(chunk) {
      buffer += String(chunk)
      return true
    },
    read() {
      return buffer
    },
    clear() {
      buffer = ''
    },
  }
}

function makeTrack(id, title, filePath) {
  return {
    id,
    title,
    artists: [{ id: 'art-1', name: 'Test Artist' }],
    album: { id: 'alb-1', title: 'Test Album', artists: [{ id: 'art-1', name: 'Test Artist' }], releaseDate: '2026' },
    durationMs: 185000,
    filePath,
    fileSize: 1024,
    mtimeMs: 1000,
    addedAt: 1000,
  }
}

test('M7.1: platform-neutral core facade exposes shared domain modules cleanly', () => {
  assert.equal(Object.isFrozen(core), true)
  assert.equal(typeof core.sourceIdentity.serializeSourceEntityReference, 'function')
  assert.equal(typeof core.rendererIdentity.getTrackIdentityKey, 'function')
  assert.equal(typeof core.queue.setQueue, 'function')
  assert.equal(typeof core.queue.insertNextInQueue, 'function')
  assert.equal(typeof core.search.searchTracks, 'function')
  assert.equal(typeof core.grouping.groupAlbumsByKey, 'function')
  assert.equal(typeof core.libraryBrowse.aggregateAlbums, 'function')
  assert.equal(typeof core.libraryBrowse.sortTracks, 'function')
  assert.equal(typeof core.musicSourceRuntime.createMusicSourceRuntime, 'function')
  assert.equal(typeof core.platformCapabilities.createPlatformCapabilities, 'function')
  assert.equal(typeof core.diagnostics.createDiagnosticsLog, 'function')
  assert.equal(typeof core.errors.createAppError, 'function')
  assert.equal(typeof core.equalizer.validateEqualizerConfig, 'function')
  assert.equal(typeof core.visualizer.validateVisualizerConfig, 'function')
})

test('M7.2: CLI argument parsing handles all commands, flags, REPL tokens, and invalid inputs', () => {
  assert.deepEqual(parseCliArgs([]), { command: 'tui', args: [] })
  assert.deepEqual(parseCliArgs(['tui']), { command: 'tui', args: [] })
  assert.deepEqual(parseCliArgs(['--help']), { command: 'help', args: [] })
  assert.deepEqual(parseCliArgs(['-h']), { command: 'help', args: [] })
  assert.deepEqual(parseCliArgs(['--version']), { command: 'version', args: [] })
  assert.deepEqual(parseCliArgs(['-v']), { command: 'version', args: [] })
  assert.deepEqual(parseCliArgs(['scan', '/tmp/music']), { command: 'scan', directory: '/tmp/music' })
  assert.deepEqual(parseCliArgs(['library']), { command: 'library', args: [] })
  assert.deepEqual(parseCliArgs(['search', 'blue', 'train']), { command: 'search', query: 'blue train' })
  assert.deepEqual(parseCliArgs(['play', '1']), { command: 'play', selector: '1' })
  assert.deepEqual(parseCliArgs(['queue']), { command: 'queue-show' })
  assert.deepEqual(parseCliArgs(['queue', 'add', '2']), { command: 'queue-add', selector: '2' })
  assert.deepEqual(parseCliArgs(['queue', 'next', '3']), { command: 'queue-next', selector: '3' })
  assert.deepEqual(parseCliArgs(['queue', 'clear']), { command: 'queue-clear' })
  assert.deepEqual(parseCliArgs(['status']), { command: 'status' })
  assert.deepEqual(parseCliArgs(['stop']), { command: 'stop' })
  assert.deepEqual(parseCliArgs(['repl']), { command: 'repl' })

  assert.equal(parseCliArgs(['scan']).command, 'error')
  assert.equal(parseCliArgs(['search']).command, 'error')
  assert.equal(parseCliArgs(['play']).command, 'error')
  assert.equal(parseCliArgs(['queue', 'add']).command, 'error')
  assert.equal(parseCliArgs(['queue', 'bogus']).command, 'error')
  assert.equal(parseCliArgs(['unknown-cmd']).command, 'error')

  assert.deepEqual(tokenizeReplLine('search "blue train"'), ['search', 'blue train'])
  assert.deepEqual(tokenizeReplLine("play 'Track One'"), ['play', 'Track One'])
  assert.deepEqual(tokenizeReplLine('   '), [])
})

test('M7.2: Linux audio adapter reports capabilities, spawns safely, handles missing backend, and shuts down cleanly', () => {
  // Missing backend reports explicit unsupported capability (never fakes playback)
  const missingBackend = detectLinuxAudioBackend(() => false)
  assert.equal(missingBackend.supported, false)
  const unsupportedAdapter = createLinuxAudioAdapter({ backend: missingBackend })
  assert.equal(unsupportedAdapter.getCapabilities().audioPlayback.supported, false)
  assert.equal(unsupportedAdapter.getCapabilities().folderSelection.supported, false)
  const attempt = unsupportedAdapter.play(makeTrack('a'.repeat(40), 'Song', '/music/song.mp3'))
  assert.equal(attempt.started, false)
  assert.match(attempt.reason, /mpv|ffplay/i)

  // Available backend spawns with shell: false and "--" delimiter, kills on dispose
  const spawned = []
  const adapter = createLinuxAudioAdapter({
    backend: detectLinuxAudioBackend((name) => name === 'mpv'),
    spawn(cmd, args, opts) {
      const child = new EventEmitter()
      child.kills = []
      child.kill = (sig) => child.kills.push(sig)
      spawned.push({ cmd, args, opts, child })
      return child
    },
  })
  assert.equal(adapter.getCapabilities().audioPlayback.supported, true)
  const playResult = adapter.play(makeTrack('b'.repeat(40), 'Weird', '/music/-weird.flac'))
  assert.equal(playResult.started, true)
  assert.equal(spawned.length, 1)
  assert.equal(spawned[0].cmd, 'mpv')
  assert.equal(spawned[0].opts.shell, false)
  assert.equal(spawned[0].args.includes('--'), true)
  assert.equal(adapter.getStatus().playing, true)

  adapter.dispose()
  adapter.dispose()
  assert.deepEqual(spawned[0].child.kills, ['SIGTERM'])
  assert.equal(adapter.getStatus().playing, false)
})

test('M7.2: CLI runner executes help, version, library, search, queue, play, status, and errors end-to-end', async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zinx-cli-test-'))
  const paths = getCliPaths(tempDir)
  const idA = '1'.repeat(40)
  const idB = '2'.repeat(40)

  try {
    await saveCliStore({
      version: STORE_VERSION,
      folders: [tempDir],
      tracks: [
        makeTrack(idA, 'Midnight Echo', path.join(tempDir, 'a.mp3')),
        makeTrack(idB, 'Solar Wind', path.join(tempDir, 'b.mp3')),
      ],
      playlists: [],
      likedTracks: [],
      recentHistory: [],
      preferences: { volume: 68, muted: false, shuffle: false, repeat: 0, currentTrackId: null, position: 0 },
    }, paths)

    const stdout = createMemoryStream()
    const stderr = createMemoryStream()
    const fakeChild = new EventEmitter()
    fakeChild.kill = () => {}
    const audio = createLinuxAudioAdapter({
      backend: { supported: true, name: 'mpv', buildArgs: (f) => ['--', f] },
      spawn: () => fakeChild,
    })

    const runner = createCliRunner({ stdout, stderr, paths, audio, version: '0.1.0' })

    assert.equal(await runner.execute(['--help']), 0)
    assert.match(stdout.read(), /ZINX/)
    stdout.clear()

    assert.equal(await runner.execute(['--version']), 0)
    assert.equal(stdout.read().trim(), 'zinx 0.1.0')
    stdout.clear()

    assert.equal(await runner.execute(['library']), 0)
    assert.match(stdout.read(), /Midnight Echo/)
    assert.match(stdout.read(), /Solar Wind/)
    stdout.clear()

    assert.equal(await runner.execute(['search', 'solar']), 0)
    assert.match(stdout.read(), /Solar Wind/)
    assert.doesNotMatch(stdout.read(), /Midnight Echo/)
    stdout.clear()

    assert.equal(await runner.execute(['play', '1']), 0)
    assert.match(stdout.read(), /Playing \(mpv\): Midnight Echo/)
    stdout.clear()

    assert.equal(await runner.execute(['queue', 'add', '2']), 0)
    stdout.clear()

    assert.equal(await runner.execute(['queue']), 0)
    assert.match(stdout.read(), /Midnight Echo/)
    assert.match(stdout.read(), /Solar Wind/)
    stdout.clear()

    assert.equal(await runner.execute(['queue', 'next', 'Solar']), 0)
    assert.match(stdout.read(), /Queued next: Solar Wind/)
    stdout.clear()

    assert.equal(await runner.execute(['status']), 0)
    assert.match(stdout.read(), /Playing/)
    assert.match(stdout.read(), /Midnight Echo/)
    stdout.clear()

    assert.equal(await runner.execute(['queue', 'clear']), 0)
    assert.match(stdout.read(), /Queue cleared/)
    stdout.clear()

    assert.equal(await runner.execute(['play', 'nonexistent']), 1)
    assert.match(stderr.read(), /Track not found/)

    runner.dispose()
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true })
  }
})
