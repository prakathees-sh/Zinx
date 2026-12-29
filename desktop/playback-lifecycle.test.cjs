const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const { reconcilePlayback } = require('../src/library/playbackLifecycle.cjs')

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

test('AudioEngine.stop clears the active source and resets playback state', () => {
  const source = fs.readFileSync(require.resolve('../src/player/AudioEngine.ts'), 'utf8')
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  class FakeAudio {
    constructor() { this.src = ''; this.currentTime = 0; this.duration = 0; this.readyState = 0; this.volume = 1; this.muted = false; this.listeners = new Map(); this.paused = true }
    addEventListener(type, listener) { this.listeners.set(type, listener) }
    removeEventListener(type) { this.listeners.delete(type) }
    pause() { this.paused = true }
    play() { this.paused = false; return Promise.resolve() }
    removeAttribute(name) { if (name === 'src') this.src = '' }
    load() {}
  }
  const module = { exports: {} }
  vm.runInNewContext(compiled, { module, exports: module.exports, Audio: FakeAudio, HTMLMediaElement: { HAVE_METADATA: 1 } })
  const engine = new module.exports.AudioEngine()
  engine.load(track('current'))
  engine.stop()
  assert.equal(engine.getSnapshot().playing, false)
  assert.equal(engine.getSnapshot().currentTime, 0)
  assert.equal(engine.getSnapshot().duration, 0)
})
