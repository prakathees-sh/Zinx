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
  private readonly audio = new Audio()
  private listeners = new Set<Listener>()
  private onEnded: (() => void) | null = null
  private snapshot: AudioSnapshot = { currentTime: 0, duration: 0, playing: false, error: null }

  constructor() {
    this.audio.preload = 'metadata'
    this.audio.addEventListener('timeupdate', () => this.update({ currentTime: this.audio.currentTime }))
    this.audio.addEventListener('durationchange', () => this.update({ duration: Number.isFinite(this.audio.duration) ? this.audio.duration : 0 }))
    this.audio.addEventListener('play', () => this.update({ playing: true, error: null }))
    this.audio.addEventListener('pause', () => this.update({ playing: false }))
    this.audio.addEventListener('ended', () => this.onEnded?.())
    this.audio.addEventListener('error', () => this.update({ playing: false, error: 'This audio file could not be played.' }))
  }

  subscribe(listener: Listener) { this.listeners.add(listener); listener(this.snapshot); return () => this.listeners.delete(listener) }
  setEndedHandler(handler: () => void) { this.onEnded = handler }
  load(track: Track) {
    this.audio.pause()
    this.audio.src = track.audioUrl ?? ''
    this.audio.currentTime = 0
    this.update({ currentTime: 0, duration: track.durationMs / 1000, error: null, playing: false })
    this.audio.load()
  }
  async play() { try { await this.audio.play() } catch { this.update({ playing: false, error: 'Playback could not start. The file may have moved or be unavailable.' }) } }
  pause() { this.audio.pause() }
  seek(seconds: number) { if (Number.isFinite(seconds)) this.audio.currentTime = Math.max(0, Math.min(seconds, this.audio.duration || seconds)) }
  setVolume(value: number) { this.audio.volume = Math.max(0, Math.min(value / 100, 1)) }
  setMuted(muted: boolean) { this.audio.muted = muted }
  private update(patch: Partial<AudioSnapshot>) { this.snapshot = { ...this.snapshot, ...patch }; this.listeners.forEach((listener) => listener(this.snapshot)) }
}
