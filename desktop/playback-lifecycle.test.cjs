const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const { applyPlaybackSnapshot, getAudioSourceError, reconcilePlayback } = require('../src/library/playbackLifecycle.cjs')

const preferences = (currentTrackId, position = 0) => ({ volume: 50, muted: false, shuffle: false, repeat: 0, currentTrackId, position })
const track = (id) => ({ id, title: id, artists: [], durationMs: 1000, sourceId: 'local-library', audioUrl: `zinx-audio://track/${id}` })

test('normal rescan preserves a valid current track and playback position', () => {
  const current = track('current')
  const result = reconcilePlayback([track('first'), current], preferences('current', 42))
  assert.equal(result.selected, current)
  assert.equal(result.position, 42)
  assert.equal(result.preferences.currentTrackId, 'current')
})

test('removed current track selects the first remaining track and clears saved position', () => {
  const first = track('first')
  const result = reconcilePlayback([first, track('second')], preferences('removed', 42))
  assert.equal(result.selected, first)
  assert.equal(result.position, 0)
  assert.equal(result.preferences.currentTrackId, 'first')
  assert.equal(result.preferences.position, 0)
})

test('empty library clears selected track and persisted playback reference', () => {
  const result = reconcilePlayback([], preferences('removed', 42))
  assert.equal(result.selected, null)
  assert.equal(result.position, 0)
  assert.equal(result.preferences.currentTrackId, null)
  assert.equal(result.preferences.position, 0)
})

test('active track survives a rescan without loading, pausing, or replacing its engine source', () => {
  const current = track('current')
  const calls = []
  const engine = { load: (...args) => { calls.push(['load', ...args]); return true }, stop: () => calls.push(['stop']) }
  const result = applyPlaybackSnapshot([track('other'), current], preferences('other', 1), { trackId: 'current', position: 27.5 }, engine)
  assert.equal(result.selected, current)
  assert.equal(result.action, 'preserve')
  assert.equal(result.position, 27.5)
  assert.deepEqual(calls, [])
})

test('removed active track loads the first remaining track stopped at zero', () => {
  const first = track('first')
  const calls = []
  const engine = { load: (item, position) => { calls.push(['load', item, position]); return true }, stop: () => calls.push(['stop']) }
  const result = applyPlaybackSnapshot([first, track('second')], preferences('old', 99), { trackId: 'old', position: 99 }, engine)
  assert.equal(result.selected, first)
  assert.equal(result.position, 0)
  assert.equal(result.action, 'load')
  assert.deepEqual(calls, [['load', first, 0]])
})

test('empty snapshot stops the engine and clears playback selection', () => {
  const calls = []
  const engine = { load: () => { calls.push(['load']); return true }, stop: () => calls.push(['stop']) }
  const result = applyPlaybackSnapshot([], preferences('old', 99), { trackId: 'old', position: 99 }, engine)
  assert.equal(result.selected, null)
  assert.equal(result.position, 0)
  assert.deepEqual(calls, [['stop']])
})

test('missing and malformed audio URLs produce user-facing source errors', () => {
  assert.match(getAudioSourceError(undefined), /no playable local audio source/)
  assert.match(getAudioSourceError('https://example.test/song.mp3'), /invalid local audio source/)
  assert.equal(getAudioSourceError(`zinx-audio://track/${'a'.repeat(40)}`), null)
})

function createAudioEngine() {
  const source = fs.readFileSync(require.resolve('../src/player/AudioEngine.ts'), 'utf8')
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  const instances = []
  class FakeAudio {
    constructor() { this.src = ''; this.currentTime = 0; this.duration = 0; this.readyState = 0; this.volume = 1; this.muted = false; this.listeners = new Map(); this.paused = true; this.pauseCount = 0; this.rejectPlay = false; instances.push(this) }
    addEventListener(type, listener) { this.listeners.set(type, listener) }
    removeEventListener(type) { this.listeners.delete(type) }
    emit(type) { this.listeners.get(type)?.({ type }) }
    pause() { this.pauseCount += 1; this.paused = true }
    play() { if (this.rejectPlay) return Promise.reject(new Error('blocked')); this.paused = false; this.emit('play'); return Promise.resolve() }
    removeAttribute(name) { if (name === 'src') this.src = '' }
    load() {}
  }
  const module = { exports: {} }
  vm.runInNewContext(compiled, { module, exports: module.exports, Audio: FakeAudio, HTMLMediaElement: { HAVE_METADATA: 1 } })
  return { engine: new module.exports.AudioEngine(), instances }
}

test('AudioEngine.stop clears the active source and resets playback state', () => {
  const { engine } = createAudioEngine()
  engine.load(track('current'))
  engine.stop()
  assert.equal(engine.getSnapshot().playing, false)
  assert.equal(engine.getSnapshot().currentTime, 0)
  assert.equal(engine.getSnapshot().duration, 0)
})

test('rejected play and media errors are reported; successful play clears the previous error', async () => {
  const { engine, instances } = createAudioEngine()
  const snapshots = []
  engine.subscribe((state) => snapshots.push({ ...state }))
  engine.load(track('current'))
  const audio = instances[1]
  audio.rejectPlay = true
  await engine.play()
  assert.match(engine.getSnapshot().error, /could not start/)
  audio.emit('error')
  assert.match(engine.getSnapshot().error, /unavailable or uses an unsupported format/)
  audio.rejectPlay = false
  await engine.play()
  assert.equal(engine.getSnapshot().playing, true)
  assert.equal(engine.getSnapshot().error, null)
  assert.equal(snapshots.some((state) => state.error), true)
})
