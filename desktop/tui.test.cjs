const test = require('node:test')
const assert = require('node:assert/strict')
const EventEmitter = require('node:events')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { createTuiState, getCurrentListItems, handleTuiKey } = require('../cli/tui/state.cjs')
const { formatProgressBar, renderTuiFrame, stripAnsi } = require('../cli/tui/render.cjs')
const { runTui } = require('../cli/tui/index.cjs')
const { createLinuxAudioAdapter } = require('../cli/audioAdapter.cjs')
const { getCliPaths, saveCliStore } = require('../cli/storage.cjs')
const { STORE_VERSION } = require('./store.cjs')

function makeTrack(id, title, artistName = 'Artist One', albumTitle = 'Album One') {
  return {
    id,
    sourceId: 'local-library',
    title,
    artists: [{ id: `art-${artistName}`, name: artistName }],
    album: { id: `alb-${albumTitle}`, title: albumTitle, artists: [{ id: `art-${artistName}`, name: artistName }], releaseDate: '2026' },
    durationMs: 200000,
    filePath: `/music/${id}.mp3`,
    fileSize: 2048,
    mtimeMs: 1000,
    addedAt: 1000,
  }
}

const trackA = makeTrack('1'.repeat(40), 'Obsidian Pulse', 'Artist A', 'Night')
const trackB = makeTrack('2'.repeat(40), 'Quiet Horizon', 'Artist B', 'Dawn')
const trackC = makeTrack('3'.repeat(40), 'Violet Drift', 'Artist A', 'Night')

test('M7.3: TUI state handles sidebar navigation, album drill-down, search isolation, and help overlay', () => {
  let state = createTuiState({ tracks: [trackA, trackB, trackC], playlists: [] })
  assert.equal(state.view, 'home')
  assert.equal(state.focus, 'main')

  // Move to sidebar, navigate to Albums, enter main, drill into Night album
  state = handleTuiKey(state, { name: 'left' }).state
  assert.equal(state.focus, 'sidebar')
  state = handleTuiKey(state, { name: 'down' }).state // library
  state = handleTuiKey(state, { name: 'down' }).state // artists
  state = handleTuiKey(state, { name: 'down' }).state // albums
  assert.equal(state.view, 'albums')

  state = handleTuiKey(state, { name: 'enter' }).state
  assert.equal(state.focus, 'main')
  assert.ok(getCurrentListItems(state).length >= 1)

  state = handleTuiKey(state, { name: 'enter' }).state
  assert.ok(state.detail)
  assert.equal(state.detail.kind, 'album')

  // Esc returns from detail view
  state = handleTuiKey(state, { name: 'escape' }).state
  assert.equal(state.detail, null)

  // Search overlay captures 'q', 'n', 'p', 'a' without triggering shortcuts
  state = handleTuiKey(state, { sequence: '/' }).state
  assert.equal(state.overlay, 'search')
  for (const ch of 'quiet') {
    state = handleTuiKey(state, { sequence: ch }).state
  }
  assert.equal(state.shouldQuit, false)
  assert.equal(state.searchQuery, 'quiet')
  const searchItems = getCurrentListItems(state)
  assert.equal(searchItems.length, 1)
  assert.equal(searchItems[0].track.title, 'Quiet Horizon')

  // Enter inside search plays matched track and closes overlay
  const playResult = handleTuiKey(state, { name: 'return' })
  assert.equal(playResult.effect?.type, 'play')
  assert.equal(playResult.effect.track.title, 'Quiet Horizon')
  assert.equal(playResult.state.overlay, null)

  // Help overlay toggles and closes on Esc
  state = handleTuiKey(playResult.state, { sequence: '?' }).state
  assert.equal(state.overlay, 'help')
  state = handleTuiKey(state, { name: 'escape' }).state
  assert.equal(state.overlay, null)
})

test('M7.3: TUI queue operations (add, play next, next/prev, clear) and pause backend check', () => {
  let state = createTuiState({ tracks: [trackA, trackB, trackC] })

  // Enter plays trackA from library
  let res = handleTuiKey(state, { name: 'return' })
  state = res.state
  assert.equal(res.effect.type, 'play')
  assert.equal(res.effect.track.title, 'Obsidian Pulse')

  // Next and Previous navigate queue
  res = handleTuiKey(state, { sequence: 'n' })
  state = res.state
  assert.equal(res.effect.type, 'play')
  assert.equal(res.effect.track.title, 'Quiet Horizon')

  res = handleTuiKey(state, { sequence: 'p' })
  state = res.state
  assert.equal(res.effect.type, 'play')
  assert.equal(res.effect.track.title, 'Obsidian Pulse')

  // Space without IPC support reports clear notice
  res = handleTuiKey(state, { name: 'space', sequence: ' ' }, { supportsPause: false })
  assert.match(res.state.notice, /mpv IPC/i)

  // Play next (x) moves Violet Drift right after current track
  res = handleTuiKey(state, { name: 'down' })
  state = handleTuiKey(res.state, { name: 'down' }).state
  res = handleTuiKey(state, { sequence: 'x' })
  state = res.state
  assert.equal(res.effect.type, 'save-queue')
  assert.equal(state.queue.items[state.queue.currentIndex + 1].title, 'Violet Drift')

  // Clear queue works inside queue view
  state = { ...state, view: 'queue' }
  res = handleTuiKey(state, { sequence: 'c' })
  assert.equal(res.effect.type, 'clear-queue')
  assert.equal(res.state.queue.items.length, 0)
})

test('M7.3: TUI renderer handles full, compact, and small terminal layouts cleanly', () => {
  const state = createTuiState({ tracks: [trackA, trackB] })
  const status = {
    backend: { supported: true, name: 'mpv', supportsPause: true },
    playing: true,
    paused: false,
    positionSeconds: 45,
    durationSeconds: 200,
    track: trackA,
  }

  // Full layout
  const full = renderTuiFrame(state, status, { cols: 110, rows: 26, useColor: true, version: '0.1.0' })
  const fullLines = full.split('\n')
  assert.equal(fullLines.length, 26)
  assert.match(stripAnsi(full), /ZINX v0\.1\.0/)
  assert.match(stripAnsi(full), /NOW PLAYING/)
  assert.match(stripAnsi(full), /Obsidian Pulse/)

  // Compact layout (no right panel)
  const compact = renderTuiFrame(state, status, { cols: 76, rows: 20, useColor: false, version: '0.1.0' })
  assert.equal(compact.split('\n').length, 20)
  assert.doesNotMatch(compact, /NOW PLAYING/)

  // Small terminal fallback
  const small = renderTuiFrame(state, status, { cols: 42, rows: 10, useColor: false, version: '0.1.0' })
  assert.match(small, /Terminal too small/)
  assert.match(small, /Obsidian Pulse/)

  // Progress bar helper
  assert.equal(formatProgressBar(50, 100, 10).length, 10)
})

test('M7.4: runTui falls back cleanly on non-TTY and restores terminal on Q / Ctrl+C', async () => {
  // Non-TTY fallback
  let nonTtyOut = ''
  const nonTtyExit = await runTui({
    stdin: { isTTY: false },
    stdout: { isTTY: false, write: (s) => { nonTtyOut += s } },
    audio: createLinuxAudioAdapter({ backend: { supported: false, name: null, reason: 'none' } }),
  })
  assert.equal(nonTtyExit, 1)
  assert.match(nonTtyOut, /requires a TTY/i)

  // TTY lifecycle with fake stdin/stdout
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'zinx-tui-test-'))
  const paths = getCliPaths(tempDir)
  try {
    await saveCliStore({
      version: STORE_VERSION,
      folders: [tempDir],
      tracks: [{ ...trackA, filePath: path.join(tempDir, 'a.mp3') }],
      playlists: [],
      likedTracks: [],
      recentHistory: [],
      preferences: { volume: 68, muted: false, shuffle: false, repeat: 0, currentTrackId: null, position: 0 },
    }, paths)

    const stdin = new EventEmitter()
    stdin.isTTY = true
    const rawModes = []
    stdin.setRawMode = (mode) => rawModes.push(mode)
    stdin.resume = () => {}
    stdin.pause = () => {}

    let out = ''
    const stdout = new EventEmitter()
    stdout.isTTY = true
    stdout.columns = 100
    stdout.rows = 24
    stdout.write = (chunk) => { out += String(chunk) }

    const audio = createLinuxAudioAdapter({ backend: { supported: false, name: null, reason: 'missing' } })
    const promise = runTui({ stdin, stdout, paths, audio, version: '0.1.0' })

    // Give async store load a tick to attach keypress listener
    await new Promise((resolve) => globalThis.setTimeout(resolve, 30))
    stdout.emit('resize')
    stdin.emit('keypress', 'q', { sequence: 'q', name: 'q' })

    const code = await promise
    assert.equal(code, 0)
    assert.deepEqual(rawModes, [true, false])
    assert.equal(out.includes('\x1b[?1049h'), true) // entered alt screen
    assert.equal(out.includes('\x1b[?25l'), true)   // hid cursor
    assert.equal(out.includes('\x1b[?25h'), true)   // restored cursor
    assert.equal(out.includes('\x1b[?1049l'), true) // left alt screen
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true })
  }
})
