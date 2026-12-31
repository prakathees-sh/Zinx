const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const {
  VISUALIZER_MODES,
  clampIntensity,
  computeAverageEnergy,
  createDefaultVisualizerConfig,
  sampleSpectrumBars,
  sanitizeVisualizerConfig,
  validateVisualizerConfig,
} = require('../src/player/visualizer.cjs')
const { createDiagnosticsLog } = require('../src/diagnostics/diagnostics.cjs')
const { validatePreferences } = require('./security.cjs')

function loadAudioEngineClass() {
  const source = fs.readFileSync(require.resolve('../src/player/AudioEngine.ts'), 'utf8')
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const module = { exports: {} }
  vm.runInNewContext(compiled, {
    module,
    exports: module.exports,
    HTMLMediaElement: { HAVE_METADATA: 1 },
    globalThis: {
      setInterval: () => 0,
      clearInterval: () => undefined,
    },
  })
  return module.exports.AudioEngine
}

const AudioEngine = loadAudioEngineClass()

function createFakeAudio() {
  const listeners = new Map()
  return {
    src: '',
    preload: '',
    currentTime: 0,
    duration: 120,
    readyState: 1,
    volume: 1,
    muted: false,
    paused: true,
    listenerCount() {
      let total = 0
      for (const set of listeners.values()) total += set.size
      return total
    },
    addEventListener(type, listener) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type).add(listener)
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener)
    },
    play() {
      this.paused = false
      for (const listener of listeners.get('play') ?? []) listener({ type: 'play' })
      return Promise.resolve()
    },
    pause() {
      this.paused = true
      for (const listener of listeners.get('pause') ?? []) listener({ type: 'pause' })
    },
    removeAttribute(name) {
      if (name === 'src') this.src = ''
    },
    load() {},
  }
}

function createFakeContext({ withAnalyser = true, failResume = false } = {}) {
  const sources = []
  let analyserDisconnects = 0
  let closeCalls = 0
  let resumeCalls = 0
  let state = 'suspended'
  let analyser = null

  const connectable = () => ({
    connect(target) { return target },
    disconnect() {},
  })

  const context = {
    get state() { return state },
    destination: connectable(),
    createMediaElementSource(audio) {
      const node = { ...connectable(), audio, disconnectCalls: 0, disconnect() { this.disconnectCalls += 1 } }
      sources.push(node)
      return node
    },
    createGain() {
      return { ...connectable(), gain: { value: 1 } }
    },
    createBiquadFilter() {
      return { ...connectable(), type: 'peaking', frequency: { value: 0 }, Q: { value: 1 }, gain: { value: 0 } }
    },
    createStereoPanner() {
      return { ...connectable(), pan: { value: 0 } }
    },
    createDynamicsCompressor() {
      return {
        ...connectable(),
        threshold: { value: 0 },
        knee: { value: 0 },
        ratio: { value: 0 },
        attack: { value: 0 },
        release: { value: 0 },
      }
    },
    resume() {
      resumeCalls += 1
      if (failResume) return Promise.reject(new Error('resume blocked'))
      state = 'running'
      return Promise.resolve()
    },
    close() {
      closeCalls += 1
      state = 'closed'
      return Promise.resolve()
    },
  }

  if (withAnalyser) {
    context.createAnalyser = () => {
      analyser = {
        ...connectable(),
        fftSize: 256,
        smoothingTimeConstant: 0.8,
        frequencyBinCount: 16,
        getByteFrequencyData(target) {
          for (let i = 0; i < target.length; i += 1) target[i] = Math.min(255, i * 16)
        },
        getByteTimeDomainData(target) {
          for (let i = 0; i < target.length; i += 1) target[i] = i % 2 === 0 ? 180 : 76
        },
        disconnect() {
          analyserDisconnects += 1
        },
      }
      return analyser
    }
  }

  return {
    context,
    sources,
    getAnalyserDisconnects: () => analyserDisconnects,
    getCloseCalls: () => closeCalls,
    getResumeCalls: () => resumeCalls,
  }
}

const makeTrack = (id) => ({
  id,
  title: `Track ${id}`,
  artists: [],
  durationMs: 120000,
  sourceId: 'local-library',
  audioUrl: `zinx-audio://track/${id}`,
})

test('M6.5: visualizer config validation, sanitization, and zero-allocation sampling helpers', () => {
  const defaults = createDefaultVisualizerConfig()
  assert.equal(defaults.enabled, false)
  assert.equal(defaults.mode, 'spectrum-bars')
  assert.equal(defaults.intensity, 1)
  assert.equal(VISUALIZER_MODES.length, 4)
  assert.equal(validateVisualizerConfig(defaults), true)

  assert.equal(clampIntensity(10), 2)
  assert.equal(clampIntensity(0.01), 0.25)
  assert.equal(clampIntensity(Number.NaN, 1.2), 1.2)

  assert.equal(validateVisualizerConfig({ ...defaults, mode: 'invalid' }), false)
  assert.equal(validateVisualizerConfig({ ...defaults, extra: true }), false)

  const recovered = sanitizeVisualizerConfig({ enabled: true, mode: 'bogus', intensity: 99 })
  assert.equal(validateVisualizerConfig(recovered), true)
  assert.deepEqual(recovered, { enabled: true, mode: 'spectrum-bars', intensity: 2 })

  // IPC validation preserves legacy preferences and validates visualizer
  assert.doesNotThrow(() => validatePreferences({ volume: 50, visualizer: defaults }))
  assert.throws(() => validatePreferences({ volume: 50, visualizer: { enabled: 'yes' } }))
  assert.doesNotThrow(() => validatePreferences({ volume: 50, muted: false }))

  // sampleSpectrumBars reuses target Float32Array
  const freq = new Uint8Array([0, 64, 128, 255])
  const out = new Float32Array(2)
  const result = sampleSpectrumBars(freq, 2, 1, out)
  assert.equal(result, out)
  assert.ok(result[0] > 0 && result[1] > result[0])

  const energy = computeAverageEnergy(freq, 1)
  assert.ok(energy > 0.3 && energy < 0.6)
  assert.equal(computeAverageEnergy(null, 1), 0)
})

test('M6.5: AudioEngine analyser provides reusable frequency/waveform buffers and cleans up on dispose', () => {
  const fake = createFakeContext({ withAnalyser: true })
  const engine = new AudioEngine({
    createAudio: () => createFakeAudio(),
    createAudioContext: () => fake.context,
    haveMetadataState: 1,
  })

  engine.load(makeTrack('t1'))
  assert.equal(engine.ensureAnalysisReady(), true)
  assert.equal(engine.getAnalysisBinCount(), 16)
  assert.equal(fake.sources.length, 1)

  const freq1 = engine.getFrequencyData()
  const freq2 = engine.getFrequencyData()
  assert.ok(freq1)
  assert.equal(freq1, freq2) // reused buffer
  assert.equal(freq1[1], 16)

  const wave1 = engine.getWaveformData()
  const wave2 = engine.getWaveformData()
  assert.ok(wave1)
  assert.equal(wave1, wave2) // reused buffer
  assert.equal(wave1[0], 180)
  assert.equal(wave1[1], 76)

  // Preparing standby connects once to the same graph
  engine.prepareNext(makeTrack('t2'), 'local-library:t2')
  assert.equal(fake.sources.length, 2)

  // Dispose cleans up analyser, sources, and closes context
  engine.dispose()
  engine.dispose()
  assert.equal(fake.getAnalyserDisconnects(), 1)
  assert.equal(fake.getCloseCalls(), 1)
  assert.equal(engine.getFrequencyData(), null)
  assert.equal(engine.getWaveformData(), null)
})

test('M6.5: missing AnalyserNode support degrades gracefully without breaking playback', async () => {
  const fake = createFakeContext({ withAnalyser: false })
  const engine = new AudioEngine({
    createAudio: () => createFakeAudio(),
    createAudioContext: () => fake.context,
    haveMetadataState: 1,
  })

  engine.load(makeTrack('t1'))
  assert.equal(engine.ensureAnalysisReady(), false)
  assert.equal(engine.getSnapshot().analysisSupported, false)
  assert.equal(engine.getFrequencyData(), null)
  assert.equal(engine.getWaveformData(), null)

  await engine.play()
  assert.equal(engine.getSnapshot().playing, true)
  assert.equal(engine.getSnapshot().error, null)
})

test('M6.6: AudioEngine deduplicates diagnostics, handles failed AudioContext resume, and survives long sessions', async () => {
  let nowMs = 0
  const log = createDiagnosticsLog({ maxEntries: 10, now: () => nowMs })
  const fake = createFakeContext({ withAnalyser: true, failResume: true })
  const audios = []
  let contextCreates = 0

  const engine = new AudioEngine({
    createAudio: () => {
      const audio = createFakeAudio()
      audios.push(audio)
      return audio
    },
    createAudioContext: () => {
      contextCreates += 1
      return fake.context
    },
    now: () => nowMs,
    onDiagnostic: (event) => log.record({
      severity: event.severity,
      component: 'audio-engine',
      code: event.code,
      message: event.message,
      context: event.context,
    }),
    haveMetadataState: 1,
  })

  engine.load(makeTrack('t1'))
  engine.ensureAnalysisReady()

  // Rapid repeated play() while AudioContext resume keeps failing -> deduplicated within 2000ms
  await engine.play()
  await engine.play()
  await new Promise((resolve) => process.nextTick(resolve))
  const warnEntries = log.list().filter((entry) => entry.severity === 'warn')
  assert.equal(warnEntries.length, 1)
  assert.equal(warnEntries[0].component, 'audio-engine')
  assert.doesNotMatch(warnEntries[0].message, /\/home|\/secret|resume blocked/)

  // After dedupe window elapses, event can be logged again
  nowMs += 2500
  await engine.play()
  await new Promise((resolve) => process.nextTick(resolve))
  assert.equal(log.list().filter((entry) => entry.severity === 'warn').length, 2)

  // Long session: 40 rapid track switches + prepareNext + dispose leaves zero leaked listeners and single AudioContext
  for (let i = 0; i < 40; i += 1) {
    engine.load(makeTrack(`s-${i}`))
    engine.prepareNext(makeTrack(`n-${i}`), `local-library:n-${i}`)
  }
  assert.equal(contextCreates, 1)
  engine.dispose()
  for (const audio of audios) {
    assert.equal(audio.listenerCount(), 0)
  }
  assert.equal(fake.getCloseCalls(), 1)
})
