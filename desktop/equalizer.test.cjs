const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const {
  EQUALIZER_BANDS,
  EQUALIZER_PRESETS,
  applyPreset,
  clampBalance,
  clampBandGainDb,
  clampPreampDb,
  createDefaultEqualizerConfig,
  detectPreset,
  resetEqualizer,
  sanitizeEqualizerConfig,
  updateBandGain,
  validateEqualizerConfig,
} = require('../src/player/equalizer.cjs')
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

function createFakeAudioContext() {
  const createdSources = []
  const createdFilters = []
  const createdGains = []
  let createdPanner = null
  let createdLimiter = null
  let resumeCalls = 0
  let closeCalls = 0
  let state = 'suspended'

  const makeConnectable = (kind) => ({
    kind,
    connections: [],
    disconnectCalls: 0,
    connect(target) {
      this.connections.push(target)
      return target
    },
    disconnect() {
      this.disconnectCalls += 1
    },
  })

  const context = {
    get state() { return state },
    destination: makeConnectable('destination'),
    createMediaElementSource(audio) {
      const node = { ...makeConnectable('source'), audio }
      createdSources.push(node)
      return node
    },
    createGain() {
      const node = { ...makeConnectable('gain'), gain: { value: 1 } }
      createdGains.push(node)
      return node
    },
    createBiquadFilter() {
      const node = {
        ...makeConnectable('filter'),
        type: 'peaking',
        frequency: { value: 0 },
        Q: { value: 1 },
        gain: { value: 0 },
      }
      createdFilters.push(node)
      return node
    },
    createStereoPanner() {
      createdPanner = { ...makeConnectable('panner'), pan: { value: 0 } }
      return createdPanner
    },
    createDynamicsCompressor() {
      createdLimiter = {
        ...makeConnectable('limiter'),
        threshold: { value: 0 },
        knee: { value: 0 },
        ratio: { value: 0 },
        attack: { value: 0 },
        release: { value: 0 },
      }
      return createdLimiter
    },
    resume() {
      resumeCalls += 1
      state = 'running'
      return Promise.resolve()
    },
    close() {
      closeCalls += 1
      state = 'closed'
      return Promise.resolve()
    },
  }

  return {
    context,
    createdSources,
    createdFilters,
    createdGains,
    getPanner: () => createdPanner,
    getLimiter: () => createdLimiter,
    getResumeCalls: () => resumeCalls,
    getCloseCalls: () => closeCalls,
  }
}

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

const makeTrack = (id) => ({
  id,
  title: `Track ${id}`,
  artists: [],
  durationMs: 120000,
  sourceId: 'local-library',
  audioUrl: `zinx-audio://track/${id}`,
})

test('M6.3: equalizer validation, clamping, preset application, custom detection, and reset', () => {
  const defaults = createDefaultEqualizerConfig()
  assert.equal(defaults.enabled, false)
  assert.equal(defaults.preset, 'flat')
  assert.equal(defaults.bands.length, EQUALIZER_BANDS.length)
  assert.equal(validateEqualizerConfig(defaults), true)

  // Clamping handles bounds and non-finite inputs
  assert.equal(clampBandGainDb(25), 12)
  assert.equal(clampBandGainDb(-30), -12)
  assert.equal(clampBandGainDb(Number.NaN, 2), 2)
  assert.equal(clampPreampDb(99), 12)
  assert.equal(clampPreampDb(-99), -12)
  assert.equal(clampBalance(5), 1)
  assert.equal(clampBalance(-5), -1)

  // Built-in presets apply validated bands and preamp
  for (const preset of EQUALIZER_PRESETS) {
    const applied = applyPreset(defaults, preset.id)
    assert.equal(validateEqualizerConfig(applied), true)
    assert.equal(applied.preset, preset.id)
  }

  const bassBoost = applyPreset(defaults, 'bass-boost')
  assert.equal(detectPreset(bassBoost.bands), 'bass-boost')
  assert.equal(bassBoost.preampDb, -2)

  // Manual band change switches preset to custom
  const tweaked = updateBandGain(bassBoost, 2, 4.5)
  assert.equal(tweaked.preset, 'custom')
  assert.equal(tweaked.bands[2], 4.5)

  // Reset restores flat bands, 0 preamp, 0 balance while preserving enabled state
  const enabledTweaked = { ...tweaked, enabled: true, balance: 0.6 }
  const reset = resetEqualizer(enabledTweaked)
  assert.equal(reset.enabled, true)
  assert.equal(reset.preset, 'flat')
  assert.deepEqual(reset.bands, [0, 0, 0, 0, 0])
  assert.equal(reset.preampDb, 0)
  assert.equal(reset.balance, 0)
})

test('M6.3: invalid persisted EQ preferences are rejected by IPC validator and recovered safely', () => {
  assert.equal(validateEqualizerConfig(null), false)
  assert.equal(validateEqualizerConfig({ ...createDefaultEqualizerConfig(), extra: true }), false)
  assert.equal(validateEqualizerConfig({ ...createDefaultEqualizerConfig(), bands: [0, 0] }), false)
  assert.equal(validateEqualizerConfig({ ...createDefaultEqualizerConfig(), bands: [99, 0, 0, 0, 0] }), false)
  assert.equal(validateEqualizerConfig({ ...createDefaultEqualizerConfig(), balance: 2 }), false)

  const recovered = sanitizeEqualizerConfig({
    enabled: true,
    preset: 'unknown',
    bands: [99, -50, Number.NaN, 1, 2],
    preampDb: 100,
    balance: -4,
  })
  assert.equal(validateEqualizerConfig(recovered), true)
  assert.equal(recovered.enabled, true)
  assert.deepEqual(recovered.bands, [12, -12, 0, 1, 2])
  assert.equal(recovered.preampDb, 12)
  assert.equal(recovered.balance, -1)
  assert.equal(recovered.preset, 'custom')

  // Security validatePreferences accepts valid EQ and rejects malformed EQ
  assert.doesNotThrow(() => validatePreferences({ volume: 70, equalizer: createDefaultEqualizerConfig() }))
  assert.throws(() => validatePreferences({ volume: 70, equalizer: { enabled: 'yes' } }))
  // Legacy preferences without equalizer remain valid
  assert.doesNotThrow(() => validatePreferences({ volume: 70, muted: false }))
})

test('M6.3: AudioEngine lazily initializes Web Audio graph, connects each deck once, bypasses cleanly, and closes on dispose', async () => {
  let contextCreateCount = 0
  const fake = createFakeAudioContext()
  const audioInstances = []

  const engine = new AudioEngine({
    createAudio: () => {
      const audio = createFakeAudio()
      audioInstances.push(audio)
      return audio
    },
    createAudioContext: () => {
      contextCreateCount += 1
      return fake.context
    },
    haveMetadataState: 1,
  })

  // Disabled by default -> no AudioContext created
  engine.load(makeTrack('t1'))
  assert.equal(contextCreateCount, 0)
  assert.equal(engine.getSnapshot().equalizerEnabled, false)

  // Enable EQ with bass boost -> creates AudioContext once and connects active deck once
  engine.setEqualizer({ enabled: true, preset: 'bass-boost', balance: -0.25 })
  assert.equal(contextCreateCount, 1)
  assert.equal(fake.createdSources.length, 1)
  assert.equal(fake.createdFilters.length, EQUALIZER_BANDS.length)
  assert.equal(fake.createdFilters[0].gain.value, 5)
  assert.equal(fake.getPanner().pan.value, -0.25)
  assert.ok(fake.getLimiter())
  assert.equal(engine.getSnapshot().equalizerEnabled, true)

  // Updating EQ repeatedly must NOT duplicate AudioContext or MediaElementSourceNode
  engine.setEqualizer({ preset: 'vocal' })
  assert.equal(contextCreateCount, 1)
  assert.equal(fake.createdSources.length, 1)
  assert.equal(fake.createdFilters[2].gain.value, 3.5)

  // Preparing standby deck connects standby once as well
  engine.prepareNext(makeTrack('t2'), 'local-library:t2')
  assert.equal(fake.createdSources.length, 2)
  // Re-preparing same track keeps single source node
  engine.prepareNext(makeTrack('t2'), 'local-library:t2')
  assert.equal(fake.createdSources.length, 2)

  // Resumes suspended AudioContext on play()
  await engine.play()
  assert.equal(fake.getResumeCalls(), 1)

  // Bypass keeps graph intact with unity flat gain (no volume jump, no reconnect)
  engine.setEqualizer({ enabled: false })
  assert.equal(fake.createdGains[0].gain.value, 1)
  assert.equal(fake.createdFilters.every((filter) => filter.gain.value === 0), true)
  assert.equal(fake.getPanner().pan.value, 0)
  assert.equal(fake.createdSources.length, 2)
  assert.equal(engine.getSnapshot().equalizerEnabled, false)

  // Dispose disconnects sources and closes AudioContext once
  engine.dispose()
  engine.dispose()
  assert.equal(fake.getCloseCalls(), 1)
  assert.ok(fake.createdSources.every((src) => src.disconnectCalls >= 1))
})

test('M6.3: AudioEngine falls back safely if AudioContext creation fails', async () => {
  const engine = new AudioEngine({
    createAudio: () => createFakeAudio(),
    createAudioContext: () => { throw new Error('AudioContext unsupported') },
    haveMetadataState: 1,
  })

  engine.load(makeTrack('t1'))
  engine.setEqualizer({ enabled: true, preset: 'bass-boost' })
  assert.equal(engine.getSnapshot().equalizerEnabled, false)
  assert.equal(engine.getSnapshot().audioEffectsSupported, false)

  await engine.play()
  assert.equal(engine.getSnapshot().playing, true)
  assert.equal(engine.getSnapshot().error, null)
})
