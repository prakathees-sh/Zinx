import type { Track } from '../library/types'

export interface AudioSnapshot {
  currentTime: number
  duration: number
  playing: boolean
  error: string | null
}

type Listener = (snapshot: AudioSnapshot) => void

/** Small HTML audio wrapper. The renderer owns playback; filesystem access stays in Electron. */
export class AudioEngine {
  private audio = new Audio()
  private listeners = new Set<Listener>()
  private audioListeners: Array<[string, EventListener]> = []
  private onEnded: (() => void) | null = null
  private snapshot: AudioSnapshot = { currentTime: 0, duration: 0, playing: false, error: null }
  private pendingSeek: number | null = null
  private disposed = false
  private volume = 1
  private muted = false

  constructor() {
    this.bindAudio(this.audio)
  }

  subscribe(listener: Listener) {
    if (this.disposed) return () => undefined
    this.listeners.add(listener)
    listener(this.snapshot)
    return () => this.listeners.delete(listener)
  }
  setEndedHandler(handler: () => void) { if (!this.disposed) this.onEnded = handler }

  load(track: Track, position = 0) {
    if (this.disposed) return false
    if (!track.audioUrl?.trim()) {
      this.update({ currentTime: 0, duration: 0, playing: false, error: 'This track has no playable audio file.' })
      return false
    }

    const previous = this.audio
    this.unbindAudio(previous)
    previous.pause()
    previous.removeAttribute('src')
    previous.load()

    this.audio = new Audio()
    this.audio.preload = 'metadata'
    this.audio.volume = this.volume
    this.audio.muted = this.muted
    this.bindAudio(this.audio)
    this.pendingSeek = Number.isFinite(position) ? Math.max(0, position) : 0
    this.update({ currentTime: 0, duration: 0, error: null, playing: false })
    this.audio.src = track.audioUrl
    this.audio.load()
    return true
  }

  async play() {
    if (this.disposed || !this.audio.src) {
      if (!this.disposed) this.update({ playing: false, error: 'Choose an available track before playing.' })
      return
    }
    const audio = this.audio
    try {
      await audio.play()
    } catch {
      if (!this.disposed && audio === this.audio) this.update({ playing: false, error: 'Playback could not start. The file may have moved or be unavailable.' })
    }
  }

  pause() { if (!this.disposed) this.audio.pause() }
  stop() {
    if (this.disposed) return
    this.pendingSeek = null
    this.audio.pause()
    this.audio.removeAttribute('src')
    this.audio.load()
    this.update({ currentTime: 0, duration: 0, playing: false, error: null })
  }
  seek(seconds: number) {
    if (this.disposed || !Number.isFinite(seconds)) return
    const target = Math.max(0, Number.isFinite(this.audio.duration) ? Math.min(seconds, this.audio.duration) : seconds)
    if (this.audio.readyState >= HTMLMediaElement.HAVE_METADATA) this.audio.currentTime = target
    else this.pendingSeek = target
  }
  getSnapshot() {
    return this.disposed ? this.snapshot : { ...this.snapshot, currentTime: this.audio.currentTime }
  }
  setVolume(value: number) {
    this.volume = Math.max(0, Math.min(value / 100, 1))
    if (!this.disposed) this.audio.volume = this.volume
  }
  setMuted(muted: boolean) {
    this.muted = muted
    if (!this.disposed) this.audio.muted = muted
  }
  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.onEnded = null
    this.unbindAudio(this.audio)
    this.audio.pause()
    this.audio.removeAttribute('src')
    this.audio.load()
    this.listeners.clear()
    this.pendingSeek = null
  }

  private bindAudio(audio: HTMLAudioElement) {
    const bind = (type: string, handler: EventListener) => {
      const guardedHandler: EventListener = (event) => {
        if (!this.disposed && audio === this.audio) handler(event)
      }
      audio.addEventListener(type, guardedHandler)
      this.audioListeners.push([type, guardedHandler])
    }
    bind('timeupdate', () => this.update({ currentTime: audio.currentTime }))
    bind('durationchange', () => this.update({ duration: Number.isFinite(audio.duration) ? audio.duration : 0 }))
    bind('loadedmetadata', () => {
      this.update({ duration: Number.isFinite(audio.duration) ? audio.duration : 0 })
      if (this.pendingSeek !== null) {
        const position = Math.min(this.pendingSeek, Number.isFinite(audio.duration) ? audio.duration : this.pendingSeek)
        this.pendingSeek = null
        audio.currentTime = position
        this.update({ currentTime: position })
      }
    })
    bind('play', () => this.update({ playing: true, error: null }))
    bind('pause', () => this.update({ playing: false, currentTime: audio.currentTime }))
    bind('ended', () => this.onEnded?.())
    bind('error', () => this.update({ playing: false, error: 'This audio file is unavailable or uses an unsupported format.' }))
  }

  private unbindAudio(audio: HTMLAudioElement) {
    this.audioListeners.forEach(([type, handler]) => audio.removeEventListener(type, handler))
    this.audioListeners = []
  }

  private update(patch: Partial<AudioSnapshot>) {
    if (this.disposed) return
    this.snapshot = { ...this.snapshot, ...patch }
    this.listeners.forEach((listener) => listener(this.snapshot))
  }
}
