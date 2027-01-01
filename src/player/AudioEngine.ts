import type { Track } from '../library/types'
import type { EqualizerConfig, EqualizerPresetId } from './equalizer.cjs'
import type { AudioDiagnosticEvent, AudioEngineOptions, AudioSnapshot, CrossfadeConfig, PlaybackStatus } from './types'

export type { AudioDiagnosticEvent, AudioEngineOptions, AudioSnapshot, CrossfadeConfig, EqualizerConfig, EqualizerPresetId, PlaybackStatus }

type Listener = (snapshot: AudioSnapshot) => void
type TransitionHandler = (track: Track, trackKey: string) => void

interface AudioGraphState {
  context: AudioContext
  preampNode: GainNode
  bandNodes: BiquadFilterNode[]
  pannerNode: StereoPannerNode | null
  limiterNode: DynamicsCompressorNode | null
  analyserNode: AnalyserNode | null
  frequencyBuffer: Uint8Array<ArrayBuffer> | null
  waveformBuffer: Uint8Array<ArrayBuffer> | null
  connectedSources: WeakMap<HTMLAudioElement, MediaElementAudioSourceNode>
}

interface Deck {
  id: number
  audio: HTMLAudioElement
  listeners: Array<[string, EventListener]>
  track: Track | null
  trackKey: string | null
  token: number
  playIntentId: number
  pendingSeek: number | null
  gain: number
  hasSource: boolean
  ready: boolean
  failed: boolean
  ended: boolean
  duration: number
}

interface ActiveTransition {
  id: number
  outgoing: Deck
  incoming: Deck
  durationMs: number
  elapsedMs: number
  lastTickAt: number
  timerId: unknown
  paused: boolean
  completing: boolean
}

const MAX_CROSSFADE_SECONDS = 12
const MIN_CROSSFADE_TRACK_SECONDS = 1.5
const CROSSFADE_TICK_MS = 50

const EQ_BAND_DEFS: ReadonlyArray<{ frequency: number; type: BiquadFilterType }> = [
  { frequency: 60, type: 'lowshelf' },
  { frequency: 230, type: 'peaking' },
  { frequency: 910, type: 'peaking' },
  { frequency: 3600, type: 'peaking' },
  { frequency: 14000, type: 'highshelf' },
]

const EQ_PRESET_TABLE: ReadonlyArray<{ id: EqualizerPresetId; bands: readonly number[]; preampDb: number }> = [
  { id: 'flat', bands: [0, 0, 0, 0, 0], preampDb: 0 },
  { id: 'bass-boost', bands: [5, 3, 0, 0, 1], preampDb: -2 },
  { id: 'treble-boost', bands: [0, 0, 1, 3.5, 5], preampDb: -1.5 },
  { id: 'vocal', bands: [-2, 0.5, 3.5, 2.5, 0], preampDb: -1 },
  { id: 'balanced', bands: [1.5, 0.5, 0, 1, 1.5], preampDb: -0.5 },
]

const DIAGNOSTIC_DEDUPE_MS = 2000
const ANALYSER_FFT_SIZE = 256
const ANALYSER_SMOOTHING = 0.8

const EQ_MIN_DB = -12
const EQ_MAX_DB = 12
const EQ_BAND_EPSILON = 0.05

function clampRange(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  const clamped = Math.max(min, Math.min(max, value))
  return Math.round(clamped * 100) / 100
}

function dbToLinear(db: number): number {
  return Math.pow(10, clampRange(db, -24, 24, 0) / 20)
}

function detectEqPreset(bands: readonly number[]): EqualizerPresetId {
  for (const preset of EQ_PRESET_TABLE) {
    if (preset.bands.every((gain, index) => Math.abs((bands[index] ?? 0) - gain) <= EQ_BAND_EPSILON)) {
      return preset.id
    }
  }
  return 'custom'
}

function defaultEqualizerConfig(): EqualizerConfig {
  return {
    enabled: false,
    preset: 'flat',
    bands: [0, 0, 0, 0, 0],
    preampDb: 0,
    balance: 0,
  }
}

function cloneEqualizerConfig(config: EqualizerConfig): EqualizerConfig {
  return {
    enabled: config.enabled,
    preset: config.preset,
    bands: [...config.bands],
    preampDb: config.preampDb,
    balance: config.balance,
  }
}

function mergeEqualizerConfig(current: EqualizerConfig, patch: Partial<EqualizerConfig>): EqualizerConfig {
  const enabled = typeof patch.enabled === 'boolean' ? patch.enabled : current.enabled
  let bands = [...current.bands]
  let preampDb = typeof patch.preampDb === 'number'
    ? clampRange(patch.preampDb, EQ_MIN_DB, EQ_MAX_DB, current.preampDb)
    : current.preampDb
  const balance = typeof patch.balance === 'number'
    ? clampRange(patch.balance, -1, 1, current.balance)
    : current.balance
  let preset: EqualizerPresetId = current.preset

  if (patch.preset && patch.preset !== 'custom') {
    const found = EQ_PRESET_TABLE.find((entry) => entry.id === patch.preset)
    if (found) {
      bands = [...found.bands]
      if (patch.preampDb === undefined) {
        preampDb = found.preampDb
      }
      preset = found.id
    }
  }

  if (Array.isArray(patch.bands) && patch.bands.length === EQ_BAND_DEFS.length) {
    bands = patch.bands.map((gain, index) => clampRange(gain, EQ_MIN_DB, EQ_MAX_DB, bands[index] ?? 0))
    preset = detectEqPreset(bands)
  } else if (patch.preset === 'custom') {
    preset = 'custom'
  }

  return { enabled, preset, bands, preampDb, balance }
}

function detectAudioContextSupport(customFactory?: () => AudioContext | null): boolean {
  if (customFactory) return true
  if (typeof globalThis === 'undefined') return false
  const candidate = globalThis as { AudioContext?: unknown; webkitAudioContext?: unknown }
  return typeof candidate.AudioContext === 'function' || typeof candidate.webkitAudioContext === 'function'
}

/**
 * User-safe error messages aligned with `src/diagnostics/errors.cjs` ERROR_CATALOG.
 * Kept inline so AudioEngine stays free of runtime require() calls and works in
 * both Electron/browser bundles and isolated VM test harnesses.
 */
const PLAYBACK_ERRORS = {
  missingSource: { code: 'playback.missing-source', message: 'This track has no playable audio file.' },
  noTrack: { code: 'playback.load-failed', message: 'Choose an available track before playing.' },
  playFailed: { code: 'playback.play-failed', message: 'Playback could not start. The file may have moved or be unavailable.' },
  mediaError: { code: 'playback.media-error', message: 'This audio file is unavailable or uses an unsupported format.' },
  nextLoadFailed: { code: 'playback.next-load-failed', message: 'The next track could not be prepared for playback.' },
} as const

const ALLOWED_TRANSITIONS: Readonly<Record<PlaybackStatus, ReadonlySet<PlaybackStatus>>> = {
  idle: new Set<PlaybackStatus>(['idle', 'loading', 'failed']),
  loading: new Set<PlaybackStatus>(['idle', 'loading', 'playing', 'paused', 'ended', 'failed']),
  playing: new Set<PlaybackStatus>(['idle', 'loading', 'playing', 'paused', 'ended', 'failed']),
  paused: new Set<PlaybackStatus>(['idle', 'loading', 'playing', 'paused', 'ended', 'failed']),
  ended: new Set<PlaybackStatus>(['idle', 'loading', 'playing', 'paused', 'ended', 'failed']),
  failed: new Set<PlaybackStatus>(['idle', 'loading', 'playing', 'failed']),
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}

function sanitizeDuration(raw: number): number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 0
}

function sanitizeTime(raw: number): number {
  return typeof raw === 'number' && Number.isFinite(raw) && raw > 0 ? raw : 0
}

function sanitizeVolumePercent(raw: number): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null
  return Math.max(0, Math.min(raw / 100, 1))
}

function sanitizeCrossfadeSeconds(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null
  return Math.max(0, Math.min(raw, MAX_CROSSFADE_SECONDS))
}

function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const name = (error as { name?: unknown }).name
  return name === 'AbortError'
}

function defaultTrackKey(track: Track): string {
  const sourceId = typeof track.sourceId === 'string' && track.sourceId ? track.sourceId : 'local-library'
  return `${sourceId}:${track.id}`
}

/**
 * Dual-deck HTML audio engine with deterministic state transitions, gapless
 * next-track preparation, and configurable crossfade.
 *
 * Known pipeline limitations (honest contract):
 * - This engine does NOT claim sample-accurate gapless playback. Dual
 *   HTMLAudioElement instances run through separate Chromium/Electron decoder
 *   pipelines, so swapping eliminates filesystem/load latency and minimizes
 *   silence but cannot guarantee zero-sample discontinuities across all codecs.
 * - Lossy formats (MP3, AAC, Ogg) may carry encoder delay/padding frames that
 *   HTMLAudioElement does not expose uniform trimming controls for without a
 *   Web Audio decoded-buffer pipeline.
 */
export class AudioEngine {
  private readonly createAudio: () => HTMLAudioElement
  private readonly createAudioContextFn: (() => AudioContext | null) | null
  private readonly now: () => number
  private readonly setIntervalFn: (callback: () => void, ms: number) => unknown
  private readonly clearIntervalFn: (id: unknown) => void
  private readonly onDiagnostic: ((event: AudioDiagnosticEvent) => void) | null
  private readonly haveMetadataState: number

  private listeners = new Set<Listener>()
  private onEnded: (() => void) | null = null
  private onTrackTransition: TransitionHandler | null = null

  private active: Deck
  private standby: Deck | null = null
  private transition: ActiveTransition | null = null
  private audioGraph: AudioGraphState | null = null
  private audioGraphFailed = false

  private nextDeckId = 1
  private nextTransitionId = 1
  private disposed = false
  private lastDiagnosticKey = ''
  private lastDiagnosticAt = -Infinity

  private volume = 1
  private muted = false
  private crossfade: CrossfadeConfig = { enabled: false, durationSeconds: 0 }
  private equalizer: EqualizerConfig = defaultEqualizerConfig()

  private snapshot: AudioSnapshot = {
    status: 'idle',
    currentTime: 0,
    duration: 0,
    playing: false,
    error: null,
    errorCode: null,
    transitioning: false,
    preparedTrackKey: null,
    equalizerEnabled: false,
    audioEffectsSupported: false,
    analysisSupported: false,
  }

  constructor(options: AudioEngineOptions = {}) {
    this.createAudio = options.createAudio ?? (() => new Audio())
    this.createAudioContextFn = options.createAudioContext ?? null
    this.now = options.now ?? (() => Date.now())
    this.setIntervalFn = options.setInterval ?? ((cb, ms) => globalThis.setInterval(cb, ms))
    this.clearIntervalFn = options.clearInterval ?? ((id) => globalThis.clearInterval(id as ReturnType<typeof setInterval>))
    this.onDiagnostic = options.onDiagnostic ?? null
    this.haveMetadataState = options.haveMetadataState ?? (typeof HTMLMediaElement !== 'undefined' ? HTMLMediaElement.HAVE_METADATA : 1)

    const supported = detectAudioContextSupport(this.createAudioContextFn ?? undefined)
    this.snapshot.audioEffectsSupported = supported
    this.snapshot.analysisSupported = supported

    if (options.crossfade) {
      this.setCrossfade(options.crossfade)
    }

    this.active = this.createDeck()
    this.bindActiveDeck(this.active)

    if (options.equalizer) {
      this.setEqualizer(options.equalizer)
    }
  }

  subscribe(listener: Listener): () => void {
    if (this.disposed) return () => undefined
    this.listeners.add(listener)
    listener(this.snapshot)
    return () => {
      this.listeners.delete(listener)
    }
  }

  setEndedHandler(handler: (() => void) | null): void {
    if (!this.disposed) this.onEnded = handler
  }

  setTransitionHandler(handler: TransitionHandler | null): void {
    if (!this.disposed) this.onTrackTransition = handler
  }

  getCrossfade(): CrossfadeConfig {
    return { ...this.crossfade }
  }

  getEqualizer(): EqualizerConfig {
    return cloneEqualizerConfig(this.equalizer)
  }

  setEqualizer(patch: Partial<EqualizerConfig>): EqualizerConfig {
    if (this.disposed) return cloneEqualizerConfig(this.equalizer)
    this.equalizer = mergeEqualizerConfig(this.equalizer, patch)

    let appliedEnabled = this.equalizer.enabled
    if (this.equalizer.enabled) {
      const graph = this.ensureAudioGraph()
      if (graph) {
        this.connectDeckToGraph(this.active, graph)
        if (this.standby) this.connectDeckToGraph(this.standby, graph)
        this.applyEqualizerToGraph(graph)
      } else {
        appliedEnabled = false
      }
    } else if (this.audioGraph) {
      // Bypass cleanly through the existing graph to avoid dropouts or volume jumps.
      this.applyEqualizerToGraph(this.audioGraph)
    }

    this.update({
      equalizerEnabled: appliedEnabled,
      audioEffectsSupported: !this.audioGraphFailed && detectAudioContextSupport(this.createAudioContextFn ?? undefined),
    })

    return cloneEqualizerConfig(this.equalizer)
  }

  resetEqualizer(): EqualizerConfig {
    return this.setEqualizer({
      preset: 'flat',
      bands: [0, 0, 0, 0, 0],
      preampDb: 0,
      balance: 0,
    })
  }

  ensureAnalysisReady(): boolean {
    if (this.disposed) return false
    const graph = this.ensureAudioGraph()
    if (!graph || !graph.analyserNode) {
      this.update({ analysisSupported: false })
      return false
    }
    this.connectDeckToGraph(this.active, graph)
    if (this.standby) this.connectDeckToGraph(this.standby, graph)
    this.applyEqualizerToGraph(graph)
    this.update({ analysisSupported: true })
    return true
  }

  getAnalysisBinCount(): number {
    return this.audioGraph?.analyserNode?.frequencyBinCount ?? 0
  }

  getFrequencyData(target?: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> | null {
    if (this.disposed) return null
    const graph = this.audioGraph
    const analyser = graph?.analyserNode
    if (!graph || !analyser) return null
    const buffer = target && target.length >= analyser.frequencyBinCount
      ? target
      : graph.frequencyBuffer
    if (!buffer) return null
    try {
      analyser.getByteFrequencyData(buffer)
      return buffer
    } catch {
      return null
    }
  }

  getWaveformData(target?: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> | null {
    if (this.disposed) return null
    const graph = this.audioGraph
    const analyser = graph?.analyserNode
    if (!graph || !analyser) return null
    const buffer = target && target.length >= analyser.frequencyBinCount
      ? target
      : graph.waveformBuffer
    if (!buffer) return null
    try {
      analyser.getByteTimeDomainData(buffer)
      return buffer
    } catch {
      return null
    }
  }

  setCrossfade(config: Partial<CrossfadeConfig>): void {
    if (this.disposed) return
    const enabled = typeof config.enabled === 'boolean' ? config.enabled : this.crossfade.enabled
    const duration = sanitizeCrossfadeSeconds(config.durationSeconds)
    const durationSeconds = duration !== null ? duration : this.crossfade.durationSeconds
    this.crossfade = { enabled, durationSeconds }

    if ((!enabled || durationSeconds <= 0) && this.transition) {
      this.cancelTransition(true)
    }
  }

  load(track: Track, position = 0): boolean {
    if (this.disposed) return false
    if (!track || typeof track.audioUrl !== 'string' || !track.audioUrl.trim()) {
      this.cancelTransition(false)
      this.disposeStandby()
      this.setError(PLAYBACK_ERRORS.missingSource.code, PLAYBACK_ERRORS.missingSource.message)
      return false
    }

    this.cancelTransition(false)
    this.disposeStandby()

    const previous = this.active
    this.disposeDeck(previous)

    const deck = this.createDeck()
    deck.track = track
    deck.trackKey = defaultTrackKey(track)
    deck.hasSource = true
    deck.gain = 1
    deck.pendingSeek = Number.isFinite(position) ? Math.max(0, position) : 0
    deck.audio.preload = 'metadata'
    // Audius is cross-origin. Anonymous CORS keeps Web Audio effects usable
    // without sending credentials to the provider.
    deck.audio.crossOrigin = track.sourceId === 'audius' ? 'anonymous' : null
    this.applyDeckVolume(deck)
    deck.audio.muted = this.muted

    this.active = deck
    this.bindActiveDeck(deck)
    if (this.audioGraph) {
      this.connectDeckToGraph(deck, this.audioGraph)
    }

    this.update({
      status: 'loading',
      currentTime: deck.pendingSeek,
      duration: 0,
      playing: false,
      error: null,
      errorCode: null,
      transitioning: false,
      preparedTrackKey: null,
    })

    deck.audio.src = track.audioUrl
    deck.audio.load()
    return true
  }

  /**
   * Prepare the next track on the standby deck for gapless handoff or crossfade.
   * Safe to call repeatedly; idempotent when the same trackKey is already prepared.
   */
  prepareNext(track: Track | null, trackKey?: string): boolean {
    if (this.disposed) return false
    if (!track || typeof track.audioUrl !== 'string' || !track.audioUrl.trim()) {
      if (!this.transition) {
        this.disposeStandby()
        this.update({ preparedTrackKey: null })
      }
      return false
    }

    const resolvedKey = trackKey && trackKey.trim() ? trackKey : defaultTrackKey(track)

    // If we're actively crossfading to this exact track, keep the transition intact.
    if (this.transition) {
      if (this.transition.incoming.trackKey === resolvedKey) return true
      this.cancelTransition(true)
    }

    if (this.standby && this.standby.trackKey === resolvedKey && !this.standby.failed) {
      return true
    }

    this.disposeStandby()

    const deck = this.createDeck()
    deck.track = track
    deck.trackKey = resolvedKey
    deck.hasSource = true
    deck.gain = 0
    deck.audio.preload = 'auto'
    this.applyDeckVolume(deck)
    deck.audio.muted = this.muted

    this.standby = deck
    this.bindStandbyDeck(deck)
    if (this.audioGraph) {
      this.connectDeckToGraph(deck, this.audioGraph)
    }
    this.update({ preparedTrackKey: resolvedKey })

    deck.audio.src = track.audioUrl
    deck.audio.load()
    return true
  }

  clearPreparedNext(): void {
    if (this.disposed) return
    if (this.transition) {
      this.cancelTransition(true)
    }
    this.disposeStandby()
    this.update({ preparedTrackKey: null, transitioning: false })
  }

  async play(): Promise<void> {
    if (this.disposed) return
    const deck = this.active
    if (!deck.hasSource || !deck.audio.src) {
      this.setError(PLAYBACK_ERRORS.noTrack.code, PLAYBACK_ERRORS.noTrack.message)
      return
    }

    const deckToken = deck.token
    const intentId = ++deck.playIntentId

    this.resumeAudioContextIfNeeded()

    // If resuming during a paused crossfade, resume both decks atomically.
    const activeTransition = this.transition
    if (activeTransition && activeTransition.paused && activeTransition.outgoing === deck) {
      activeTransition.paused = false
      activeTransition.lastTickAt = this.now()
      this.startTransitionTimer(activeTransition)
      const incoming = activeTransition.incoming
      const incomingToken = incoming.token
      void Promise.resolve(incoming.audio.play()).catch((error) => {
        if (this.disposed || this.transition !== activeTransition || incoming.token !== incomingToken || isAbortError(error)) {
          return
        }
        this.emitDiagnostic('warn', PLAYBACK_ERRORS.nextLoadFailed.code, 'Crossfade incoming track failed to resume.')
        this.cancelTransition(true)
      })
    }

    deck.ended = false

    try {
      await deck.audio.play()
    } catch (error) {
      if (this.disposed || deck !== this.active || deck.token !== deckToken || deck.playIntentId !== intentId) {
        return
      }
      if (isAbortError(error)) {
        return
      }
      if (this.transition && this.transition.outgoing === deck) {
        this.cancelTransition(true)
      }
      this.setError(PLAYBACK_ERRORS.playFailed.code, PLAYBACK_ERRORS.playFailed.message)
      this.emitDiagnostic('warn', PLAYBACK_ERRORS.playFailed.code, PLAYBACK_ERRORS.playFailed.message)
    }
  }

  pause(): void {
    if (this.disposed) return
    this.active.playIntentId += 1

    const activeTransition = this.transition
    if (activeTransition && !activeTransition.paused) {
      this.freezeTransitionElapsed(activeTransition)
      activeTransition.paused = true
      this.stopTransitionTimer(activeTransition)
      activeTransition.incoming.audio.pause()
    }

    this.active.audio.pause()
  }

  stop(): void {
    if (this.disposed) return
    this.active.playIntentId += 1
    this.cancelTransition(false)
    this.disposeStandby()
    this.disposeDeck(this.active)

    const deck = this.createDeck()
    this.active = deck
    this.bindActiveDeck(deck)

    this.update({
      status: 'idle',
      currentTime: 0,
      duration: 0,
      playing: false,
      error: null,
      errorCode: null,
      transitioning: false,
      preparedTrackKey: null,
    })
  }

  seek(seconds: number): void {
    if (this.disposed || typeof seconds !== 'number' || !Number.isFinite(seconds)) return

    if (this.transition) {
      this.cancelTransition(true)
    }

    const deck = this.active
    const duration = this.getDeckDuration(deck)
    const target = Math.max(0, duration > 0 ? Math.min(seconds, duration) : seconds)

    if (deck.audio.readyState >= this.haveMetadataState) {
      deck.pendingSeek = null
      deck.ended = false
      deck.audio.currentTime = target
      this.update({ currentTime: target })
    } else {
      deck.pendingSeek = target
      this.update({ currentTime: target })
    }
  }

  getSnapshot(): AudioSnapshot {
    if (this.disposed) return { ...this.snapshot }
    const currentTime = this.active.pendingSeek !== null
      ? this.active.pendingSeek
      : sanitizeTime(this.active.audio.currentTime)
    return {
      ...this.snapshot,
      currentTime,
    }
  }

  setVolume(value: number): void {
    const normalized = sanitizeVolumePercent(value)
    if (normalized === null) return
    this.volume = normalized
    if (this.disposed) return
    this.applyDeckVolume(this.active)
    if (this.standby) this.applyDeckVolume(this.standby)
  }

  setMuted(muted: boolean): void {
    this.muted = Boolean(muted)
    if (this.disposed) return
    this.active.audio.muted = this.muted
    if (this.standby) this.standby.audio.muted = this.muted
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.onEnded = null
    this.onTrackTransition = null

    if (this.transition) {
      this.stopTransitionTimer(this.transition)
      const { outgoing, incoming } = this.transition
      this.transition = null
      this.disposeDeck(outgoing)
      this.disposeDeck(incoming)
    }

    if (this.standby) {
      const standby = this.standby
      this.standby = null
      this.disposeDeck(standby)
    }

    this.disposeDeck(this.active)
    if (this.audioGraph) {
      const { context, analyserNode } = this.audioGraph
      this.audioGraph.frequencyBuffer = null
      this.audioGraph.waveformBuffer = null
      this.audioGraph = null
      if (analyserNode) {
        try {
          analyserNode.disconnect()
        } catch {
          // Ignore disconnect errors during shutdown.
        }
      }
      try {
        if (typeof context.close === 'function') {
          void Promise.resolve(context.close()).catch(() => undefined)
        }
      } catch {
        // Ignore AudioContext close errors during shutdown.
      }
    }
    this.listeners.clear()
  }

  private createDeck(): Deck {
    return {
      id: this.nextDeckId++,
      audio: this.createAudio(),
      listeners: [],
      track: null,
      trackKey: null,
      token: 1,
      playIntentId: 0,
      pendingSeek: null,
      gain: 1,
      hasSource: false,
      ready: false,
      failed: false,
      ended: false,
      duration: 0,
    }
  }

  private addDeckListener(deck: Deck, type: string, handler: EventListener): void {
    const token = deck.token
    const guarded: EventListener = (event) => {
      if (this.disposed || deck.token !== token) return
      handler(event)
    }
    deck.audio.addEventListener(type, guarded)
    deck.listeners.push([type, guarded])
  }

  private unbindDeck(deck: Deck): void {
    for (const [type, handler] of deck.listeners) {
      deck.audio.removeEventListener(type, handler)
    }
    deck.listeners = []
  }

  private disposeDeck(deck: Deck): void {
    deck.token += 1
    deck.playIntentId += 1
    deck.pendingSeek = null
    deck.hasSource = false
    deck.ready = false
    deck.track = null
    deck.trackKey = null
    this.unbindDeck(deck)
    if (this.audioGraph) {
      const source = this.audioGraph.connectedSources.get(deck.audio)
      if (source) {
        try {
          source.disconnect()
        } catch {
          // Ignore disconnect errors on already-detached nodes.
        }
        this.audioGraph.connectedSources.delete(deck.audio)
      }
    }
    deck.audio.pause()
    deck.audio.removeAttribute('src')
    deck.audio.load()
  }

  private disposeStandby(): void {
    if (!this.standby) return
    const standby = this.standby
    this.standby = null
    this.disposeDeck(standby)
  }

  private bindActiveDeck(deck: Deck): void {
    this.unbindDeck(deck)

    this.addDeckListener(deck, 'timeupdate', () => {
      if (deck !== this.active) return
      const currentTime = sanitizeTime(deck.audio.currentTime)
      this.update({ currentTime })
      this.maybeStartCrossfade()
    })

    this.addDeckListener(deck, 'durationchange', () => {
      if (deck !== this.active) return
      const duration = sanitizeDuration(deck.audio.duration)
      deck.duration = duration
      this.update({ duration })
    })

    this.addDeckListener(deck, 'loadedmetadata', () => {
      if (deck !== this.active) return
      const duration = sanitizeDuration(deck.audio.duration)
      deck.duration = duration
      deck.ready = true
      this.update({ duration })
      if (deck.pendingSeek !== null) {
        const position = duration > 0 ? Math.min(deck.pendingSeek, duration) : deck.pendingSeek
        deck.pendingSeek = null
        deck.audio.currentTime = position
        this.update({ currentTime: position })
      }
    })

    this.addDeckListener(deck, 'canplay', () => {
      if (deck !== this.active) return
      deck.ready = true
    })

    this.addDeckListener(deck, 'play', () => {
      if (deck !== this.active) return
      deck.ended = false
      deck.failed = false
      this.update({
        status: 'playing',
        playing: true,
        error: null,
        errorCode: null,
      })
    })

    this.addDeckListener(deck, 'pause', () => {
      if (deck !== this.active) return
      if (deck.ended) return
      const currentTime = sanitizeTime(deck.audio.currentTime)
      const nextStatus: PlaybackStatus = this.snapshot.status === 'failed' || this.snapshot.status === 'idle'
        ? this.snapshot.status
        : 'paused'
      this.update({
        status: nextStatus,
        playing: false,
        currentTime,
      })
    })

    this.addDeckListener(deck, 'ended', () => {
      if (deck !== this.active) return
      this.handleActiveEnded(deck)
    })

    this.addDeckListener(deck, 'error', () => {
      if (deck !== this.active) return
      deck.failed = true
      if (this.transition && this.transition.outgoing === deck) {
        this.cancelTransition(false)
      }
      this.setError(PLAYBACK_ERRORS.mediaError.code, PLAYBACK_ERRORS.mediaError.message)
      this.emitDiagnostic('error', PLAYBACK_ERRORS.mediaError.code, PLAYBACK_ERRORS.mediaError.message)
    })
  }

  private bindStandbyDeck(deck: Deck): void {
    this.unbindDeck(deck)

    this.addDeckListener(deck, 'durationchange', () => {
      if (deck !== this.standby) return
      deck.duration = sanitizeDuration(deck.audio.duration)
    })

    this.addDeckListener(deck, 'loadedmetadata', () => {
      if (deck !== this.standby) return
      deck.duration = sanitizeDuration(deck.audio.duration)
      deck.ready = true
    })

    this.addDeckListener(deck, 'canplay', () => {
      if (deck !== this.standby) return
      deck.ready = true
    })

    this.addDeckListener(deck, 'error', () => {
      if (deck !== this.standby) return
      deck.failed = true
      deck.ready = false
      this.emitDiagnostic('warn', PLAYBACK_ERRORS.nextLoadFailed.code, PLAYBACK_ERRORS.nextLoadFailed.message)
      if (this.transition && this.transition.incoming === deck) {
        this.cancelTransition(true)
      } else {
        this.update({ preparedTrackKey: null })
      }
    })
  }

  private handleActiveEnded(deck: Deck): void {
    if (deck.ended) return
    deck.ended = true

    if (this.transition && this.transition.outgoing === deck) {
      this.completeTransition(this.transition)
      return
    }

    if (this.standby && !this.standby.failed && this.standby.track && this.standby.trackKey) {
      this.performGaplessSwap(deck, this.standby)
      return
    }

    this.update({
      status: 'ended',
      playing: false,
      currentTime: this.getDeckDuration(deck) || sanitizeTime(deck.audio.currentTime),
    })
    this.onEnded?.()
  }

  private performGaplessSwap(outgoing: Deck, incoming: Deck): void {
    const promotedTrack = incoming.track
    const promotedKey = incoming.trackKey
    if (!promotedTrack || !promotedKey) {
      this.onEnded?.()
      return
    }

    this.standby = null
    this.disposeDeck(outgoing)

    incoming.gain = 1
    incoming.ended = false
    incoming.pendingSeek = null
    this.applyDeckVolume(incoming)
    incoming.audio.muted = this.muted

    this.active = incoming
    this.bindActiveDeck(incoming)

    this.update({
      status: 'loading',
      currentTime: 0,
      duration: incoming.duration,
      playing: false,
      error: null,
      errorCode: null,
      transitioning: false,
      preparedTrackKey: null,
    })

    this.onTrackTransition?.(promotedTrack, promotedKey)
    void this.play()
  }

  private getEffectiveCrossfadeSeconds(duration: number): number {
    if (!this.crossfade.enabled || this.crossfade.durationSeconds <= 0) return 0
    if (duration <= 0 || duration < MIN_CROSSFADE_TRACK_SECONDS) return 0
    if (duration < this.crossfade.durationSeconds * 2) {
      return Math.min(this.crossfade.durationSeconds, duration * 0.4)
    }
    return this.crossfade.durationSeconds
  }

  private maybeStartCrossfade(): void {
    if (this.disposed || this.transition || !this.snapshot.playing) return
    const standby = this.standby
    if (!standby || standby.failed || !standby.track || !standby.trackKey) return

    const active = this.active
    const duration = this.getDeckDuration(active)
    const effectiveSeconds = this.getEffectiveCrossfadeSeconds(duration)
    if (effectiveSeconds <= 0) return

    const remaining = duration - sanitizeTime(active.audio.currentTime)
    if (remaining <= 0 || remaining > effectiveSeconds) return

    this.startTransition(active, standby, effectiveSeconds * 1000)
  }

  private startTransition(outgoing: Deck, incoming: Deck, durationMs: number): void {
    if (this.transition || this.disposed) return

    const transition: ActiveTransition = {
      id: this.nextTransitionId++,
      outgoing,
      incoming,
      durationMs: Math.max(CROSSFADE_TICK_MS, durationMs),
      elapsedMs: 0,
      lastTickAt: this.now(),
      timerId: null,
      paused: false,
      completing: false,
    }

    outgoing.gain = 1
    incoming.gain = 0
    incoming.ended = false
    incoming.audio.currentTime = 0
    this.applyDeckVolume(outgoing)
    this.applyDeckVolume(incoming)
    incoming.audio.muted = this.muted

    this.transition = transition
    this.update({ transitioning: true })

    const incomingToken = incoming.token
    void Promise.resolve(incoming.audio.play()).catch((error) => {
      if (this.disposed || this.transition !== transition || incoming.token !== incomingToken) return
      if (isAbortError(error)) return
      this.emitDiagnostic('warn', PLAYBACK_ERRORS.nextLoadFailed.code, PLAYBACK_ERRORS.nextLoadFailed.message)
      this.cancelTransition(true)
    })

    if (this.transition === transition && !transition.paused && !this.disposed) {
      this.startTransitionTimer(transition)
    }
  }

  private startTransitionTimer(transition: ActiveTransition): void {
    this.stopTransitionTimer(transition)
    transition.timerId = this.setIntervalFn(() => {
      this.tickTransition(transition)
    }, CROSSFADE_TICK_MS)
  }

  private stopTransitionTimer(transition: ActiveTransition): void {
    if (transition.timerId !== null) {
      this.clearIntervalFn(transition.timerId)
      transition.timerId = null
    }
  }

  private freezeTransitionElapsed(transition: ActiveTransition): void {
    const now = this.now()
    const delta = Math.max(0, now - transition.lastTickAt)
    transition.elapsedMs = Math.min(transition.durationMs, transition.elapsedMs + delta)
    transition.lastTickAt = now
  }

  private tickTransition(transition: ActiveTransition): void {
    if (this.disposed || this.transition !== transition || transition.paused || transition.completing) {
      this.stopTransitionTimer(transition)
      return
    }

    this.freezeTransitionElapsed(transition)
    const progress = clamp01(transition.elapsedMs / transition.durationMs)
    const angle = progress * Math.PI * 0.5
    transition.outgoing.gain = Math.cos(angle)
    transition.incoming.gain = Math.sin(angle)
    this.applyDeckVolume(transition.outgoing)
    this.applyDeckVolume(transition.incoming)

    if (progress >= 1) {
      this.completeTransition(transition)
    }
  }

  private completeTransition(transition: ActiveTransition): void {
    if (this.disposed || this.transition !== transition || transition.completing) return
    transition.completing = true
    this.stopTransitionTimer(transition)

    const { outgoing, incoming } = transition
    const promotedTrack = incoming.track
    const promotedKey = incoming.trackKey

    this.transition = null
    this.standby = null
    this.disposeDeck(outgoing)

    incoming.gain = 1
    incoming.pendingSeek = null
    this.applyDeckVolume(incoming)
    incoming.audio.muted = this.muted

    this.active = incoming
    this.bindActiveDeck(incoming)

    this.update({
      status: incoming.audio.paused ? 'paused' : 'playing',
      currentTime: sanitizeTime(incoming.audio.currentTime),
      duration: this.getDeckDuration(incoming),
      playing: !incoming.audio.paused,
      error: null,
      errorCode: null,
      transitioning: false,
      preparedTrackKey: null,
    })

    if (promotedTrack && promotedKey) {
      this.onTrackTransition?.(promotedTrack, promotedKey)
    }
  }

  private cancelTransition(keepOutgoingPlaying: boolean): void {
    const transition = this.transition
    if (!transition) return
    this.transition = null
    transition.completing = true
    this.stopTransitionTimer(transition)

    const { outgoing, incoming } = transition
    outgoing.gain = 1
    this.applyDeckVolume(outgoing)

    if (this.standby === incoming) {
      this.standby = null
    }
    this.disposeDeck(incoming)

    this.update({
      transitioning: false,
      preparedTrackKey: null,
      ...(keepOutgoingPlaying ? {} : { playing: false }),
    })
  }

  private ensureAudioGraph(): AudioGraphState | null {
    if (this.audioGraph) return this.audioGraph
    if (this.audioGraphFailed || this.disposed) return null

    let context: AudioContext | null = null
    try {
      if (this.createAudioContextFn) {
        context = this.createAudioContextFn()
      } else if (typeof globalThis !== 'undefined') {
        const host = globalThis as { AudioContext?: new () => AudioContext; webkitAudioContext?: new () => AudioContext }
        const Ctor = host.AudioContext ?? host.webkitAudioContext
        if (typeof Ctor === 'function') {
          context = new Ctor()
        }
      }
    } catch {
      this.audioGraphFailed = true
      this.emitDiagnostic('warn', 'playback.load-failed', 'Audio equalizer could not be initialized.')
      return null
    }

    if (!context || typeof context.createMediaElementSource !== 'function' || typeof context.createBiquadFilter !== 'function' || typeof context.createGain !== 'function') {
      this.audioGraphFailed = true
      return null
    }

    try {
      const preampNode = context.createGain()
      const bandNodes = EQ_BAND_DEFS.map((def) => {
        const filter = context.createBiquadFilter()
        filter.type = def.type
        filter.frequency.value = def.frequency
        if (def.type === 'peaking') {
          filter.Q.value = 1.1
        }
        filter.gain.value = 0
        return filter
      })

      const pannerNode = typeof context.createStereoPanner === 'function'
        ? context.createStereoPanner()
        : null
      if (pannerNode) {
        pannerNode.pan.value = 0
      }

      const limiterNode = typeof context.createDynamicsCompressor === 'function'
        ? context.createDynamicsCompressor()
        : null
      if (limiterNode) {
        limiterNode.threshold.value = -1
        limiterNode.knee.value = 6
        limiterNode.ratio.value = 12
        limiterNode.attack.value = 0.003
        limiterNode.release.value = 0.1
      }

      let analyserNode: AnalyserNode | null = null
      let frequencyBuffer: Uint8Array<ArrayBuffer> | null = null
      let waveformBuffer: Uint8Array<ArrayBuffer> | null = null
      if (typeof context.createAnalyser === 'function') {
        try {
          analyserNode = context.createAnalyser()
          analyserNode.fftSize = ANALYSER_FFT_SIZE
          analyserNode.smoothingTimeConstant = ANALYSER_SMOOTHING
          const binCount = analyserNode.frequencyBinCount
          if (binCount > 0) {
            frequencyBuffer = new Uint8Array(new ArrayBuffer(binCount))
            waveformBuffer = new Uint8Array(new ArrayBuffer(binCount))
          }
        } catch {
          analyserNode = null
          frequencyBuffer = null
          waveformBuffer = null
          this.emitDiagnostic('warn', 'platform.unsupported', 'Audio visualization analyser could not be created.')
        }
      }

      let cursor: AudioNode = preampNode
      for (const band of bandNodes) {
        cursor.connect(band)
        cursor = band
      }
      if (pannerNode) {
        cursor.connect(pannerNode)
        cursor = pannerNode
      }
      if (limiterNode) {
        cursor.connect(limiterNode)
        cursor = limiterNode
      }
      if (analyserNode) {
        cursor.connect(analyserNode)
        cursor = analyserNode
      }
      cursor.connect(context.destination)

      const graph: AudioGraphState = {
        context,
        preampNode,
        bandNodes,
        pannerNode,
        limiterNode,
        analyserNode,
        frequencyBuffer,
        waveformBuffer,
        connectedSources: new WeakMap<HTMLAudioElement, MediaElementAudioSourceNode>(),
      }
      this.audioGraph = graph
      return graph
    } catch {
      this.audioGraphFailed = true
      this.emitDiagnostic('warn', 'playback.load-failed', 'Audio equalizer graph could not be created.')
      return null
    }
  }

  private connectDeckToGraph(deck: Deck, graph: AudioGraphState): void {
    if (graph.connectedSources.has(deck.audio)) return
    try {
      const source = graph.context.createMediaElementSource(deck.audio)
      source.connect(graph.preampNode)
      graph.connectedSources.set(deck.audio, source)
    } catch {
      this.emitDiagnostic('warn', 'playback.load-failed', 'Deck audio element could not be connected to equalizer.')
    }
  }

  private applyEqualizerToGraph(graph: AudioGraphState): void {
    const active = this.equalizer.enabled
    graph.preampNode.gain.value = active ? dbToLinear(this.equalizer.preampDb) : 1
    for (let index = 0; index < graph.bandNodes.length; index += 1) {
      graph.bandNodes[index].gain.value = active ? clampRange(this.equalizer.bands[index], EQ_MIN_DB, EQ_MAX_DB, 0) : 0
    }
    if (graph.pannerNode) {
      graph.pannerNode.pan.value = active ? clampRange(this.equalizer.balance, -1, 1, 0) : 0
    }
  }

  private resumeAudioContextIfNeeded(): void {
    const context = this.audioGraph?.context
    if (!context || context.state !== 'suspended' || typeof context.resume !== 'function') return
    try {
      void Promise.resolve(context.resume()).catch(() => {
        if (!this.disposed) {
          this.emitDiagnostic('warn', 'playback.play-failed', 'Audio context could not be resumed.')
        }
      })
    } catch {
      this.emitDiagnostic('warn', 'playback.play-failed', 'Audio context could not be resumed.')
    }
  }

  private getDeckDuration(deck: Deck): number {
    return sanitizeDuration(deck.audio.duration) || deck.duration
  }

  private applyDeckVolume(deck: Deck): void {
    deck.audio.volume = clamp01(this.volume * clamp01(deck.gain))
  }

  private setError(code: string, message: string): void {
    this.update({
      status: 'failed',
      playing: false,
      error: message,
      errorCode: code,
    })
  }

  private emitDiagnostic(
    severity: 'info' | 'warn' | 'error',
    code: string,
    message: string,
    context?: Record<string, string | number | boolean>,
  ): void {
    if (!this.onDiagnostic) return
    const key = `${severity}:${code}:${message}`
    const timestamp = this.now()
    if (key === this.lastDiagnosticKey && timestamp - this.lastDiagnosticAt < DIAGNOSTIC_DEDUPE_MS) {
      return
    }
    this.lastDiagnosticKey = key
    this.lastDiagnosticAt = timestamp
    try {
      this.onDiagnostic({ severity, code, message, context })
    } catch {
      // Diagnostics callbacks must never interrupt playback.
    }
  }

  private update(patch: Partial<AudioSnapshot>): void {
    if (this.disposed) return
    let nextStatus = this.snapshot.status
    if (patch.status && ALLOWED_TRANSITIONS[this.snapshot.status].has(patch.status)) {
      nextStatus = patch.status
    }
    this.snapshot = {
      ...this.snapshot,
      ...patch,
      status: nextStatus,
    }
    for (const listener of [...this.listeners]) {
      listener(this.snapshot)
    }
  }
}
