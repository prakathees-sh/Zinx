const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const { ERROR_CATALOG } = require('../src/diagnostics/errors.cjs')
const { createEmptyQueue, getNextTrack, setQueue } = require('../src/library/queue.cjs')

const makeTrack = (id, durationMs = 120000) => ({
  id,
  title: `Track ${id}`,
  artists: [],
  durationMs,
  sourceId: 'local-library',
  audioUrl: `zinx-audio://track/${id}`,
})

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
      setInterval: () => { throw new Error('Test must use injected setInterval') },
      clearInterval: () => { throw new Error('Test must use injected clearInterval') },
    },
  })
  return module.exports.AudioEngine
}

const AudioEngine = loadAudioEngineClass()

function createHarness(initialOptions = {}) {
  const audioInstances = []
  const diagnostics = []
  let nowMs = 0
  let nextTimerId = 1
  const timers = new Map()

  class FakeAudio {
    constructor() {
      this.src = ''
      this.preload = ''
      this.currentTime = 0
      this.duration = Number.NaN
      this.readyState = 0
      this.volume = 1
      this.muted = false
      this.paused = true
      this.pauseCount = 0
      this.playCount = 0
      this.loadCount = 0
      this.listeners = new Map()
      this.playHandler = null
      this.volumeHistory = []
      audioInstances.push(this)
    }

    addEventListener(type, listener) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set())
      this.listeners.get(type).add(listener)
    }

    removeEventListener(type, listener) {
      const set = this.listeners.get(type)
      if (!set) return
      set.delete(listener)
      if (!set.size) this.listeners.delete(type)
    }

    listenerCount() {
      let total = 0
      for (const set of this.listeners.values()) total += set.size
      return total
    }

    emit(type, payload = {}) {
      const set = this.listeners.get(type)
      if (!set) return
      for (const listener of [...set]) {
        listener({ type, ...payload })
      }
    }

    play() {
      this.playCount += 1
      if (this.playHandler) {
        return this.playHandler(this)
      }
      this.paused = false
      this.emit('play')
      return Promise.resolve()
    }

    pause() {
      this.pauseCount += 1
      if (!this.paused) {
        this.paused = true
        this.emit('pause')
      }
    }

    removeAttribute(name) {
      if (name === 'src') this.src = ''
    }

    load() {
      this.loadCount += 1
    }
  }

  const engine = new AudioEngine({
    createAudio: () => new FakeAudio(),
    now: () => nowMs,
    setInterval: (callback, ms) => {
      const id = nextTimerId++
      timers.set(id, { callback, ms })
      return id
    },
    clearInterval: (id) => {
      timers.delete(id)
    },
    onDiagnostic: (event) => diagnostics.push(event),
    haveMetadataState: 1,
    ...initialOptions,
  })

  function advanceTime(ms) {
    nowMs += ms
    for (const entry of [...timers.values()]) {
      entry.callback()
    }
  }

  function flushMicrotasks() {
    return new Promise((resolve) => process.nextTick(resolve))
  }

  return {
    engine,
    audioInstances,
    diagnostics,
    timers,
    advanceTime,
    flushMicrotasks,
    getNow: () => nowMs,
  }
}

test('M6.1: playback state transitions follow idle -> loading -> playing -> paused -> ended -> idle', async () => {
  const { engine, audioInstances } = createHarness()
  assert.equal(engine.getSnapshot().status, 'idle')

  engine.load(makeTrack('t1'))
  assert.equal(engine.getSnapshot().status, 'loading')
  assert.equal(engine.getSnapshot().playing, false)

  const audio = audioInstances[1]
  audio.duration = 120
  audio.readyState = 1
  audio.emit('loadedmetadata')
  assert.equal(engine.getSnapshot().duration, 120)

  await engine.play()
  assert.equal(engine.getSnapshot().status, 'playing')
  assert.equal(engine.getSnapshot().playing, true)

  engine.pause()
  assert.equal(engine.getSnapshot().status, 'paused')
  assert.equal(engine.getSnapshot().playing, false)

  audio.currentTime = 120
  audio.emit('ended')
  assert.equal(engine.getSnapshot().status, 'ended')
  assert.equal(engine.getSnapshot().playing, false)

  engine.stop()
  assert.equal(engine.getSnapshot().status, 'idle')
  assert.equal(engine.getSnapshot().currentTime, 0)
  assert.equal(engine.getSnapshot().duration, 0)
})

test('M10.9: cross-origin Audius streams use anonymous CORS while local audio stays unchanged', () => {
  const { engine, audioInstances } = createHarness()
  engine.load({ ...makeTrack('aud-1'), sourceId: 'audius', audioUrl: 'https://api.audius.co/v1/tracks/aud-1/stream?app_name=ZINX' })
  assert.equal(audioInstances[1].crossOrigin, 'anonymous')

  engine.load(makeTrack('local-1'))
  assert.equal(audioInstances[2].crossOrigin, null)
  engine.dispose()
})

test('M6.1: rapid track switching disposes previous decks and ignores stale events and rejections', async () => {
  const { engine, audioInstances } = createHarness()
  let rejectFirstPlay
  engine.load(makeTrack('first'))
  const firstAudio = audioInstances[1]
  firstAudio.playHandler = () => new Promise((_, reject) => { rejectFirstPlay = reject })
  const firstPlayPromise = engine.play()

  // Switch rapidly before first play settles
  engine.load(makeTrack('second'))
  const secondAudio = audioInstances[2]
  engine.load(makeTrack('third'))
  const thirdAudio = audioInstances[3]

  assert.equal(firstAudio.listenerCount(), 0)
  assert.equal(secondAudio.listenerCount(), 0)
  assert.equal(firstAudio.src, '')
  assert.equal(secondAudio.src, '')

  await engine.play()
  assert.equal(engine.getSnapshot().status, 'playing')

  // Reject stale play and fire stale events
  rejectFirstPlay(new Error('stale rejection'))
  await firstPlayPromise
  firstAudio.emit('error')
  firstAudio.emit('ended')
  secondAudio.emit('timeupdate')

  assert.equal(engine.getSnapshot().status, 'playing')
  assert.equal(engine.getSnapshot().playing, true)
  assert.equal(engine.getSnapshot().error, null)
  assert.ok(thirdAudio.listenerCount() > 0)
})

test('M6.1: AbortError from interrupted play does not enter failed state', async () => {
  const { engine, audioInstances } = createHarness()
  engine.load(makeTrack('t1'))
  const audio = audioInstances[1]
  audio.playHandler = () => Promise.reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
  await engine.play()
  assert.equal(engine.getSnapshot().status, 'loading')
  assert.equal(engine.getSnapshot().error, null)
})

test('M6.1: seeking validates numbers, handles missing metadata/duration, and applies pendingSeek', () => {
  const { engine, audioInstances } = createHarness()
  engine.load(makeTrack('t1'), 15)
  const audio = audioInstances[1]

  assert.equal(engine.getSnapshot().currentTime, 15)

  // Invalid values ignored
  engine.seek(Number.NaN)
  engine.seek(Number.POSITIVE_INFINITY)
  assert.equal(engine.getSnapshot().currentTime, 15)

  // Negative value clamped to 0
  engine.seek(-10)
  assert.equal(engine.getSnapshot().currentTime, 0)

  // Seek before metadata stored as pendingSeek
  engine.seek(250)
  assert.equal(engine.getSnapshot().currentTime, 250)

  // Metadata arrives with shorter duration -> clamped to duration
  audio.duration = 90
  audio.readyState = 1
  audio.emit('loadedmetadata')
  assert.equal(audio.currentTime, 90)
  assert.equal(engine.getSnapshot().currentTime, 90)

  // Invalid duration coerced to 0
  audio.duration = Number.POSITIVE_INFINITY
  audio.emit('durationchange')
  assert.equal(engine.getSnapshot().duration, 0)
})

test('M6.1: volume validates bounds, ignores invalid values, and mute preserves volume', () => {
  const { engine, audioInstances } = createHarness()
  engine.load(makeTrack('t1'))
  const activeAudio = audioInstances[1]
  engine.prepareNext(makeTrack('t2'), 'local-library:t2')
  const standbyAudio = audioInstances[2]

  engine.setVolume(75)
  assert.equal(activeAudio.volume, 0.75)
  assert.equal(standbyAudio.volume, 0) // gain is 0 until crossfade

  engine.setVolume(Number.NaN)
  engine.setVolume(Number.POSITIVE_INFINITY)
  assert.equal(activeAudio.volume, 0.75)

  engine.setVolume(150)
  assert.equal(activeAudio.volume, 1)
  engine.setVolume(-20)
  assert.equal(activeAudio.volume, 0)

  engine.setVolume(60)
  engine.setMuted(true)
  assert.equal(activeAudio.muted, true)
  assert.equal(standbyAudio.muted, true)
  assert.equal(activeAudio.volume, 0.6)

  engine.setMuted(false)
  assert.equal(activeAudio.muted, false)
  assert.equal(standbyAudio.muted, false)
  assert.equal(activeAudio.volume, 0.6)
})

test('M6.1: failures emit structured error codes matching ERROR_CATALOG and never leak raw errors', async () => {
  const { engine, audioInstances, diagnostics } = createHarness()

  assert.equal(engine.load({ id: 'bad', title: 'Bad', artists: [], durationMs: 0, sourceId: 'local-library', audioUrl: '' }), false)
  assert.equal(engine.getSnapshot().status, 'failed')
  assert.equal(engine.getSnapshot().errorCode, 'playback.missing-source')
  assert.equal(engine.getSnapshot().error, ERROR_CATALOG['playback.missing-source'].message)

  engine.load(makeTrack('t1'))
  const audio = audioInstances[1]
  audio.playHandler = () => Promise.reject(new Error('/secret/internal/path/song.mp3'))
  await engine.play()
  assert.equal(engine.getSnapshot().errorCode, 'playback.play-failed')
  assert.equal(engine.getSnapshot().error, ERROR_CATALOG['playback.play-failed'].message)
  assert.doesNotMatch(engine.getSnapshot().error, /secret|internal|path/)
  assert.equal(diagnostics.some((d) => d.code === 'playback.play-failed'), true)
})

test('M6.1: dispose is idempotent, clears listeners/timers, and blocks post-dispose callbacks', () => {
  const { engine, audioInstances, timers } = createHarness({ crossfade: { enabled: true, durationSeconds: 4 } })
  const seen = []
  engine.subscribe((s) => seen.push(s.status))
  engine.load(makeTrack('t1'))
  engine.prepareNext(makeTrack('t2'), 'local-library:t2')
  const active = audioInstances[1]
  const standby = audioInstances[2]

  engine.dispose()
  engine.dispose()

  assert.equal(active.listenerCount(), 0)
  assert.equal(standby.listenerCount(), 0)
  assert.equal(timers.size, 0)

  const countBefore = seen.length
  active.emit('play')
  active.emit('ended')
  assert.equal(engine.load(makeTrack('t3')), false)
  assert.equal(engine.prepareNext(makeTrack('t4')), false)
  assert.equal(seen.length, countBefore)
})

test('M6.2: next-track preparation is idempotent and gapless swap prevents duplicate advancement', async () => {
  const { engine, audioInstances } = createHarness()
  const transitions = []
  const endedCalls = []
  engine.setTransitionHandler((track, key) => transitions.push({ id: track.id, key }))
  engine.setEndedHandler(() => endedCalls.push('ended'))

  engine.load(makeTrack('t1'))
  const first = audioInstances[1]
  await engine.play()

  assert.equal(engine.prepareNext(makeTrack('t2'), 'local-library:t2'), true)
  const standby = audioInstances[2]
  // Calling prepareNext again with same key is idempotent
  assert.equal(engine.prepareNext(makeTrack('t2'), 'local-library:t2'), true)
  assert.equal(audioInstances.length, 3)

  // Duplicate ended events should advance only once
  first.emit('ended')
  first.emit('ended')

  assert.equal(transitions.length, 1)
  assert.equal(transitions[0].id, 't2')
  assert.equal(endedCalls.length, 0)
  assert.equal(first.listenerCount(), 0)
  assert.equal(standby.volume, 1)
})

test('M6.2: crossfade ramps outgoing and incoming volumes smoothly and completes once', async () => {
  const { engine, audioInstances, advanceTime, timers } = createHarness({
    crossfade: { enabled: true, durationSeconds: 4 },
  })
  const transitions = []
  engine.setTransitionHandler((track, key) => transitions.push({ id: track.id, key }))

  engine.setVolume(100)
  engine.load(makeTrack('t1'))
  const outgoing = audioInstances[1]
  outgoing.duration = 20
  outgoing.readyState = 1
  outgoing.emit('loadedmetadata')
  await engine.play()

  engine.prepareNext(makeTrack('t2'), 'local-library:t2')
  const incoming = audioInstances[2]

  // Not yet in crossfade window
  outgoing.currentTime = 10
  outgoing.emit('timeupdate')
  assert.equal(engine.getSnapshot().transitioning, false)
  assert.equal(timers.size, 0)

  // Enter crossfade window (4s remaining)
  outgoing.currentTime = 16
  outgoing.emit('timeupdate')
  assert.equal(engine.getSnapshot().transitioning, true)
  assert.equal(timers.size, 1)
  assert.equal(incoming.volume, 0)
  assert.equal(outgoing.volume, 1)

  // Halfway through crossfade (2000ms) -> equal-power (~0.707 each)
  advanceTime(2000)
  assert.ok(outgoing.volume > 0.65 && outgoing.volume < 0.76)
  assert.ok(incoming.volume > 0.65 && incoming.volume < 0.76)
  assert.equal(transitions.length, 0)

  // Complete crossfade
  advanceTime(2000)
  assert.equal(engine.getSnapshot().transitioning, false)
  assert.equal(timers.size, 0)
  assert.equal(transitions.length, 1)
  assert.equal(transitions[0].id, 't2')
  assert.equal(incoming.volume, 1)
  assert.equal(outgoing.listenerCount(), 0)
})

test('M6.2: pause and resume during crossfade freezes and resumes transition progress', async () => {
  const { engine, audioInstances, advanceTime, timers } = createHarness({
    crossfade: { enabled: true, durationSeconds: 4 },
  })
  const transitions = []
  engine.setTransitionHandler((track) => transitions.push(track.id))

  engine.load(makeTrack('t1'))
  const outgoing = audioInstances[1]
  outgoing.duration = 20
  outgoing.readyState = 1
  outgoing.emit('loadedmetadata')
  await engine.play()

  engine.prepareNext(makeTrack('t2'), 'local-library:t2')
  const incoming = audioInstances[2]

  outgoing.currentTime = 16
  outgoing.emit('timeupdate')
  advanceTime(1000)
  const outgoingVolAtPause = outgoing.volume

  engine.pause()
  assert.equal(outgoing.paused, true)
  assert.equal(incoming.paused, true)
  assert.equal(timers.size, 0)

  // Advancing time while paused does not progress crossfade
  advanceTime(5000)
  assert.equal(outgoing.volume, outgoingVolAtPause)
  assert.equal(transitions.length, 0)

  await engine.play()
  assert.equal(outgoing.paused, false)
  assert.equal(incoming.paused, false)
  assert.equal(timers.size, 1)

  advanceTime(3000)
  assert.equal(transitions.length, 1)
  assert.equal(transitions[0], 't2')
})

test('M6.2: seek, stop, manual load, and disabling crossfade cancel active transition cleanly', async () => {
  // 1) Seek cancels crossfade
  {
    const { engine, audioInstances, timers } = createHarness({ crossfade: { enabled: true, durationSeconds: 4 } })
    engine.load(makeTrack('t1'))
    const outgoing = audioInstances[1]
    outgoing.duration = 20
    outgoing.readyState = 1
    outgoing.emit('loadedmetadata')
    await engine.play()
    engine.prepareNext(makeTrack('t2'), 'local-library:t2')
    const incoming = audioInstances[2]

    outgoing.currentTime = 16.5
    outgoing.emit('timeupdate')
    assert.equal(engine.getSnapshot().transitioning, true)

    engine.seek(5)
    assert.equal(engine.getSnapshot().transitioning, false)
    assert.equal(timers.size, 0)
    assert.equal(outgoing.volume, 1)
    assert.equal(outgoing.currentTime, 5)
    assert.equal(incoming.listenerCount(), 0)
  }

  // 2) Manual load cancels crossfade and disposes both old decks
  {
    const { engine, audioInstances, timers } = createHarness({ crossfade: { enabled: true, durationSeconds: 4 } })
    engine.load(makeTrack('t1'))
    const outgoing = audioInstances[1]
    outgoing.duration = 20
    outgoing.readyState = 1
    outgoing.emit('loadedmetadata')
    await engine.play()
    engine.prepareNext(makeTrack('t2'), 'local-library:t2')
    const incoming = audioInstances[2]
    outgoing.currentTime = 16.5
    outgoing.emit('timeupdate')

    engine.load(makeTrack('manual'))
    assert.equal(engine.getSnapshot().transitioning, false)
    assert.equal(timers.size, 0)
    assert.equal(outgoing.listenerCount(), 0)
    assert.equal(incoming.listenerCount(), 0)
  }

  // 3) Disabling crossfade restores outgoing volume
  {
    const { engine, audioInstances, advanceTime, timers } = createHarness({ crossfade: { enabled: true, durationSeconds: 4 } })
    engine.load(makeTrack('t1'))
    const outgoing = audioInstances[1]
    outgoing.duration = 20
    outgoing.readyState = 1
    outgoing.emit('loadedmetadata')
    await engine.play()
    engine.prepareNext(makeTrack('t2'), 'local-library:t2')
    outgoing.currentTime = 16.5
    outgoing.emit('timeupdate')
    advanceTime(1500)
    assert.ok(outgoing.volume < 1)

    engine.setCrossfade({ enabled: false })
    assert.equal(engine.getSnapshot().transitioning, false)
    assert.equal(timers.size, 0)
    assert.equal(outgoing.volume, 1)
  }

  // 4) Stop during crossfade resets to idle and disposes both decks
  {
    const { engine, audioInstances, timers } = createHarness({ crossfade: { enabled: true, durationSeconds: 4 } })
    engine.load(makeTrack('t1'))
    const outgoing = audioInstances[1]
    outgoing.duration = 20
    outgoing.readyState = 1
    outgoing.emit('loadedmetadata')
    await engine.play()
    engine.prepareNext(makeTrack('t2'), 'local-library:t2')
    const incoming = audioInstances[2]
    outgoing.currentTime = 16.5
    outgoing.emit('timeupdate')

    engine.stop()
    assert.equal(engine.getSnapshot().status, 'idle')
    assert.equal(engine.getSnapshot().transitioning, false)
    assert.equal(timers.size, 0)
    assert.equal(outgoing.listenerCount(), 0)
    assert.equal(incoming.listenerCount(), 0)
  }
})

test('M6.2: failed standby preparation and failed incoming play keep active track playing safely', async () => {
  const { engine, audioInstances, diagnostics, flushMicrotasks } = createHarness({
    crossfade: { enabled: true, durationSeconds: 4 },
  })
  engine.load(makeTrack('t1'))
  const outgoing = audioInstances[1]
  outgoing.duration = 20
  outgoing.readyState = 1
  outgoing.emit('loadedmetadata')
  await engine.play()

  // Standby media error before transition
  engine.prepareNext(makeTrack('bad-next'), 'local-library:bad-next')
  const badStandby = audioInstances[2]
  badStandby.emit('error')
  assert.equal(engine.getSnapshot().preparedTrackKey, null)
  assert.equal(engine.getSnapshot().playing, true)
  assert.equal(engine.getSnapshot().error, null)
  assert.equal(diagnostics.some((d) => d.code === 'playback.next-load-failed'), true)

  // Standby play rejection during crossfade start
  engine.prepareNext(makeTrack('reject-next'), 'local-library:reject-next')
  const rejectStandby = audioInstances[3]
  rejectStandby.playHandler = () => Promise.reject(new Error('cannot play incoming'))
  outgoing.currentTime = 16.5
  outgoing.emit('timeupdate')
  await flushMicrotasks()

  assert.equal(engine.getSnapshot().transitioning, false)
  assert.equal(engine.getSnapshot().playing, true)
  assert.equal(outgoing.volume, 1)
})

test('M6.2: short tracks and missing duration handle crossfade boundaries safely', async () => {
  // Very short track (< 1.5s) skips crossfade
  {
    const { engine, audioInstances, timers } = createHarness({ crossfade: { enabled: true, durationSeconds: 6 } })
    engine.load(makeTrack('tiny'))
    const outgoing = audioInstances[1]
    outgoing.duration = 1.0
    outgoing.readyState = 1
    outgoing.emit('loadedmetadata')
    await engine.play()
    engine.prepareNext(makeTrack('t2'), 'local-library:t2')

    outgoing.currentTime = 0.8
    outgoing.emit('timeupdate')
    assert.equal(engine.getSnapshot().transitioning, false)
    assert.equal(timers.size, 0)
  }

  // Medium-short track (< 2 * crossfade) scales effective duration to 40%
  {
    const { engine, audioInstances } = createHarness({ crossfade: { enabled: true, durationSeconds: 6 } })
    engine.load(makeTrack('short'))
    const outgoing = audioInstances[1]
    outgoing.duration = 5.0 // effective crossfade = 2.0s (starts at >= 3.0s)
    outgoing.readyState = 1
    outgoing.emit('loadedmetadata')
    await engine.play()
    engine.prepareNext(makeTrack('t2'), 'local-library:t2')

    outgoing.currentTime = 2.5
    outgoing.emit('timeupdate')
    assert.equal(engine.getSnapshot().transitioning, false)

    outgoing.currentTime = 3.2
    outgoing.emit('timeupdate')
    assert.equal(engine.getSnapshot().transitioning, true)
  }

  // Missing duration metadata skips crossfade safely
  {
    const { engine, audioInstances, timers } = createHarness({ crossfade: { enabled: true, durationSeconds: 4 } })
    engine.load(makeTrack('nodur'))
    const outgoing = audioInstances[1]
    outgoing.duration = Number.NaN
    await engine.play()
    engine.prepareNext(makeTrack('t2'), 'local-library:t2')

    outgoing.currentTime = 10
    outgoing.emit('timeupdate')
    assert.equal(engine.getSnapshot().transitioning, false)
    assert.equal(timers.size, 0)
  }
})

test('M6.2: queue mutations, repeat-one, repeat-all, and shuffle stay synchronized with preparation', async () => {
  const { engine } = createHarness()
  const t1 = makeTrack('1')
  const t2 = makeTrack('2')
  const t3 = makeTrack('3')

  let queue = setQueue([t1, t2, t3], { startIndex: 0 }, createEmptyQueue().generation)
  engine.load(t1)
  await engine.play()

  // Repeat-all wraps from last track to first
  const lastQueue = setQueue([t1, t2, t3], { startIndex: 2 }, queue.generation)
  const repeatAllNext = getNextTrack(lastQueue, { repeat: 1, shuffle: false, ignoreRepeatOne: true })
  assert.equal(repeatAllNext.track.id, '1')
  engine.prepareNext(repeatAllNext.track, `local-library:${repeatAllNext.track.id}`)
  assert.equal(engine.getSnapshot().preparedTrackKey, 'local-library:1')

  // Queue mutation clears outdated preparation
  engine.clearPreparedNext()
  assert.equal(engine.getSnapshot().preparedTrackKey, null)

  // Repeat-one does not advance to another track
  const repeatOneNext = getNextTrack(lastQueue, { repeat: 2, shuffle: false })
  assert.equal(repeatOneNext.track.id, '3')

  // Shuffle picks another track deterministically when randomIndex provided
  const shuffledNext = getNextTrack(lastQueue, { repeat: 0, shuffle: true, randomIndex: () => 0 })
  assert.notEqual(shuffledNext.track.id, '3')
  engine.prepareNext(shuffledNext.track, `local-library:${shuffledNext.track.id}`)
  assert.equal(engine.getSnapshot().preparedTrackKey, `local-library:${shuffledNext.track.id}`)

  // Shutdown during active crossfade cleans up all decks and timers
  const shutdownHarness = createHarness({ crossfade: { enabled: true, durationSeconds: 4 } })
  shutdownHarness.engine.load(t1)
  const out = shutdownHarness.audioInstances[1]
  out.duration = 20
  out.readyState = 1
  out.emit('loadedmetadata')
  await shutdownHarness.engine.play()
  shutdownHarness.engine.prepareNext(t2, 'local-library:2')
  const inc = shutdownHarness.audioInstances[2]
  out.currentTime = 16.5
  out.emit('timeupdate')
  assert.equal(shutdownHarness.timers.size, 1)

  shutdownHarness.engine.dispose()
  assert.equal(shutdownHarness.timers.size, 0)
  assert.equal(out.listenerCount(), 0)
  assert.equal(inc.listenerCount(), 0)
})
