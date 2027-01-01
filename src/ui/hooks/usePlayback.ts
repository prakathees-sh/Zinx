import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { tracks as mockTracks } from '../../library/mockData'
import type { Track } from '../../library/types'
import type { LibrarySnapshot, PlayerPreferences, ZinxDesktopBridge } from '../../library/desktopBridge'
import { LOCAL_LIBRARY_SOURCE_ID, applyPlaybackSnapshot, getAudioSourceError, getLocalPreferenceTrackId } from '../../library/playbackLifecycle.cjs'
import { getTrackIdentityKey } from '../../library/rendererIdentity.cjs'
import {
  appendToQueue,
  clearQueue,
  clearUpcomingQueue,
  createEmptyQueue,
  getNextTrack,
  getPreviousTrack,
  getUpcomingTracks,
  insertNextInQueue,
  isCurrentPlaybackGeneration,
  reconcileQueueWithLibrary,
  removeFromQueue,
  reorderQueue,
  selectQueueIndex,
  selectQueueTrack,
  setQueue,
} from '../../library/queue.cjs'
import type { PlaybackContext, QueueSelection, QueueState } from '../../library/queue.cjs'
import { createAppError } from '../../diagnostics/errors.cjs'
import { AudioEngine } from '../../player/AudioEngine'
import { isTrustedAudiusStreamUrl } from '../../streaming/playbackSource.cjs'
import {
  applyPreset,
  clampBalance,
  clampPreampDb,
  createDefaultEqualizerConfig,
  resetEqualizer as resetEqualizerConfig,
  sanitizeEqualizerConfig,
  updateBandGain,
} from '../../player/equalizer.cjs'
import {
  clampIntensity,
  createDefaultVisualizerConfig,
  sanitizeVisualizerConfig,
} from '../../player/visualizer.cjs'
import type { AudioDiagnosticEvent, CrossfadeConfig, EqualizerConfig, EqualizerPresetId, PlaybackStatus, VisualizerConfig, VisualizerMode } from '../../player/types'

interface UsePlaybackOptions {
  desktop: ZinxDesktopBridge | undefined
  activeTracks: Track[]
  onRecordPlayed: (track: Track) => void
  onQueueNotice: (message: string) => void
  onDiagnostic?: (event: AudioDiagnosticEvent) => void
}

const DEFAULT_CROSSFADE: CrossfadeConfig = {
  enabled: false,
  durationSeconds: 0,
}

export function usePlayback({ desktop, activeTracks, onRecordPlayed, onQueueNotice, onDiagnostic }: UsePlaybackOptions) {
  const onDiagnosticRef = useRef(onDiagnostic)
  onDiagnosticRef.current = onDiagnostic
  const [engine] = useState(() => desktop
    ? new AudioEngine({
      crossfade: DEFAULT_CROSSFADE,
      onDiagnostic: (event) => onDiagnosticRef.current?.(event),
    })
    : null)
  const [selected, setSelected] = useState<Track | null>(desktop ? null : mockTracks[0])
  const [status, setStatus] = useState<PlaybackStatus>('idle')
  const [playing, setPlaying] = useState(false)
  const [transitioning, setTransitioning] = useState(false)
  const [progress, setProgress] = useState(0)
  const [duration, setDuration] = useState(desktop ? 0 : (mockTracks[0]?.durationMs ?? 0) / 1000)
  const [volume, setVolumeState] = useState(68)
  const [muted, setMutedState] = useState(false)
  const [shuffle, setShuffle] = useState(false)
  const [repeat, setRepeat] = useState<0 | 1 | 2>(0)
  const [crossfade, setCrossfadeState] = useState<CrossfadeConfig>(DEFAULT_CROSSFADE)
  const [equalizer, setEqualizerState] = useState<EqualizerConfig>(() => createDefaultEqualizerConfig())
  const [visualizer, setVisualizerState] = useState<VisualizerConfig>(() => createDefaultVisualizerConfig())
  const [audioEffectsSupported, setAudioEffectsSupported] = useState(() => Boolean(engine?.getSnapshot().audioEffectsSupported))
  const [analysisSupported, setAnalysisSupported] = useState(() => Boolean(engine?.getSnapshot().analysisSupported))
  const [playbackError, setPlaybackError] = useState('')
  const [prefsLoaded, setPrefsLoaded] = useState(!desktop)
  const [queue, setQueueState] = useState<QueueState>(() => createEmptyQueue())

  const queueRef = useRef<QueueState>(queue)
  const repeatRef = useRef(repeat)
  const shuffleRef = useRef(shuffle)
  const trackRef = useRef(selected)
  const tracksRef = useRef<Track[]>(activeTracks)
  const progressRef = useRef(progress)
  const volumeRef = useRef(volume)
  const mutedRef = useRef(muted)
  const equalizerRef = useRef<EqualizerConfig>(equalizer)
  const visualizerRef = useRef<VisualizerConfig>(visualizer)
  const disposeTimer = useRef<number | null>(null)
  const onRecordPlayedRef = useRef(onRecordPlayed)
  const preparedSelectionRef = useRef<QueueSelection | null>(null)
  const shufflePlayedKeysRef = useRef<Set<string>>(new Set())
  const trackLoadRequestRef = useRef(0)

  useEffect(() => {
    repeatRef.current = repeat
    shuffleRef.current = shuffle
    trackRef.current = selected
    tracksRef.current = activeTracks
    progressRef.current = progress
    volumeRef.current = volume
    mutedRef.current = muted
    equalizerRef.current = equalizer
    visualizerRef.current = visualizer
    queueRef.current = queue
    onRecordPlayedRef.current = onRecordPlayed
  }, [repeat, shuffle, selected, activeTracks, progress, volume, muted, equalizer, visualizer, queue, onRecordPlayed])

  const setVolume = useCallback((next: number | ((previous: number) => number)) => {
    setVolumeState((previous) => {
      const candidate = typeof next === 'function' ? next(previous) : next
      if (typeof candidate !== 'number' || !Number.isFinite(candidate)) return previous
      return Math.max(0, Math.min(100, candidate))
    })
  }, [])

  const setMuted = useCallback((next: boolean | ((previous: boolean) => boolean)) => {
    setMutedState((previous) => Boolean(typeof next === 'function' ? next(previous) : next))
  }, [])

  const applyEqualizerUpdate = useCallback((updater: (current: EqualizerConfig) => EqualizerConfig) => {
    setEqualizerState((current) => {
      const next = sanitizeEqualizerConfig(updater(current))
      equalizerRef.current = next
      engine?.setEqualizer(next)
      return next
    })
  }, [engine])

  const setEqualizerEnabled = useCallback((enabled: boolean) => {
    applyEqualizerUpdate((current) => ({ ...current, enabled: Boolean(enabled) }))
  }, [applyEqualizerUpdate])

  const setEqualizerPreset = useCallback((presetId: EqualizerPresetId) => {
    applyEqualizerUpdate((current) => applyPreset(current, presetId))
  }, [applyEqualizerUpdate])

  const setEqualizerBand = useCallback((bandIndex: number, gainDb: number) => {
    applyEqualizerUpdate((current) => updateBandGain(current, bandIndex, gainDb))
  }, [applyEqualizerUpdate])

  const setEqualizerPreamp = useCallback((preampDb: number) => {
    applyEqualizerUpdate((current) => ({ ...current, preampDb: clampPreampDb(preampDb, current.preampDb) }))
  }, [applyEqualizerUpdate])

  const setEqualizerBalance = useCallback((balance: number) => {
    applyEqualizerUpdate((current) => ({ ...current, balance: clampBalance(balance, current.balance) }))
  }, [applyEqualizerUpdate])

  const resetEqualizer = useCallback(() => {
    applyEqualizerUpdate((current) => resetEqualizerConfig(current))
  }, [applyEqualizerUpdate])

  const applyVisualizerUpdate = useCallback((updater: (current: VisualizerConfig) => VisualizerConfig) => {
    setVisualizerState((current) => {
      const next = sanitizeVisualizerConfig(updater(current))
      visualizerRef.current = next
      if (next.enabled && engine) {
        const supported = engine.ensureAnalysisReady()
        setAnalysisSupported(supported)
      }
      return next
    })
  }, [engine])

  const setVisualizerEnabled = useCallback((enabled: boolean) => {
    applyVisualizerUpdate((current) => ({ ...current, enabled: Boolean(enabled) }))
  }, [applyVisualizerUpdate])

  const setVisualizerMode = useCallback((mode: VisualizerMode) => {
    applyVisualizerUpdate((current) => ({ ...current, mode }))
  }, [applyVisualizerUpdate])

  const setVisualizerIntensity = useCallback((intensity: number) => {
    applyVisualizerUpdate((current) => ({ ...current, intensity: clampIntensity(intensity, current.intensity) }))
  }, [applyVisualizerUpdate])

  const getFrequencyData = useCallback((target?: Uint8Array<ArrayBuffer>) => engine?.getFrequencyData(target) ?? null, [engine])
  const getWaveformData = useCallback((target?: Uint8Array<ArrayBuffer>) => engine?.getWaveformData(target) ?? null, [engine])
  const ensureAnalysisReady = useCallback(() => {
    if (!engine) return false
    const ready = engine.ensureAnalysisReady()
    setAnalysisSupported(ready)
    return ready
  }, [engine])

  const setCrossfade = useCallback((next: Partial<CrossfadeConfig>) => {
    setCrossfadeState((previous) => {
      const enabled = typeof next.enabled === 'boolean' ? next.enabled : previous.enabled
      const durationSeconds = typeof next.durationSeconds === 'number' && Number.isFinite(next.durationSeconds)
        ? Math.max(0, Math.min(12, next.durationSeconds))
        : previous.durationSeconds
      const updated = { enabled, durationSeconds }
      engine?.setCrossfade(updated)
      return updated
    })
  }, [engine])

  const commitQueue = useCallback((nextQueue: QueueState) => {
    queueRef.current = nextQueue
    setQueueState(nextQueue)
  }, [])

  const syncPreparedNext = useCallback(() => {
    if (!engine) return
    // Do not pre-load a different track during repeat-one mode.
    if (repeatRef.current === 2) {
      preparedSelectionRef.current = null
      engine.clearPreparedNext()
      return
    }
    const next = getNextTrack(queueRef.current, {
      repeat: repeatRef.current,
      shuffle: shuffleRef.current,
      ignoreRepeatOne: true,
      playedKeys: shufflePlayedKeysRef.current,
    })
    if (!next || !next.track.audioUrl?.trim() || getAudioSourceError(next.track.audioUrl)) {
      preparedSelectionRef.current = null
      engine.clearPreparedNext()
      return
    }
    const nextKey = getTrackIdentityKey(next.track)
    const currentKey = trackRef.current ? getTrackIdentityKey(trackRef.current) : null
    if (nextKey === currentKey) {
      preparedSelectionRef.current = null
      engine.clearPreparedNext()
      return
    }
    preparedSelectionRef.current = next
    engine.prepareNext(next.track, nextKey)
  }, [engine])

  const savePreferencesSafe = useCallback((track: Track | null, position: number) => {
    if (!desktop) return
    const safePosition = Number.isFinite(position) ? Math.max(0, position) : 0
    void desktop.savePreferences({
      volume: volumeRef.current,
      muted: mutedRef.current,
      shuffle: shuffleRef.current,
      repeat: repeatRef.current,
      currentTrackId: getLocalPreferenceTrackId(track),
      position: safePosition,
      equalizer: sanitizeEqualizerConfig(equalizerRef.current),
      visualizer: sanitizeVisualizerConfig(visualizerRef.current),
    })
  }, [desktop])

  const startTrackPlayback = useCallback((playableTrack: Track, generation: number) => {
    const requestId = trackLoadRequestRef.current + 1
    trackLoadRequestRef.current = requestId
    if (engine) {
      if (playableTrack.sourceId === 'audius') {
        if (playableTrack.isAvailable === false) {
          setPlaybackError('This Audius track is not available for streaming.')
          setStatus('failed')
          setPlaying(false)
          return
        }
        if (!desktop?.getAudiusStreamUrl) {
          setPlaybackError('Audius streaming is unavailable in this desktop session.')
          setStatus('failed')
          setPlaying(false)
          return
        }
        preparedSelectionRef.current = null
        engine.stop()
        trackRef.current = playableTrack
        setSelected(playableTrack)
        setProgress(0)
        progressRef.current = 0
        setDuration(playableTrack.durationMs / 1000)
        setPlaybackError('')
        setStatus('loading')
        setPlaying(false)
        void desktop.getAudiusStreamUrl({ sourceId: 'audius', id: playableTrack.id }).then((result) => {
          if (requestId !== trackLoadRequestRef.current || !isCurrentPlaybackGeneration(queueRef.current, generation)) return
          if (result.sourceId !== 'audius' || result.trackId !== playableTrack.id || !isTrustedAudiusStreamUrl(playableTrack, result.audioUrl)) {
            setStatus('failed')
            setPlaybackError('Audius returned an invalid stream handoff.')
            return
          }
          const streamTrack = { ...playableTrack, audioUrl: result.audioUrl }
          if (!engine.load(streamTrack)) {
            setPlaybackError('The Audius stream could not be loaded.')
            setStatus('failed')
            return
          }
          trackRef.current = streamTrack
          setSelected(streamTrack)
          savePreferencesSafe(streamTrack, 0)
          void engine.play().then(() => {
            if (requestId !== trackLoadRequestRef.current || !isCurrentPlaybackGeneration(queueRef.current, generation)) return
            const snap = engine.getSnapshot()
            if (snap.error || !snap.playing) return
            onRecordPlayedRef.current(streamTrack)
          })
        }).catch(() => {
          if (requestId !== trackLoadRequestRef.current || !isCurrentPlaybackGeneration(queueRef.current, generation)) return
          setPlaying(false)
          setStatus('failed')
          setPlaybackError('Audius could not resolve this track for streaming.')
        })
        return
      }
      if (playableTrack.sourceId !== LOCAL_LIBRARY_SOURCE_ID) {
        setPlaybackError('In-player playback is not supported for this provider. Open its official player instead.')
        setStatus('failed')
        setPlaying(false)
        return
      }
      const sourceError = getAudioSourceError(playableTrack.audioUrl)
      if (sourceError) {
        setPlaybackError(sourceError)
        setStatus('failed')
        return
      }
      if (!engine.load(playableTrack)) {
        setPlaybackError(createAppError('playback.load-failed').message)
        setStatus('failed')
        return
      }
      preparedSelectionRef.current = null
      trackRef.current = playableTrack
      setSelected(playableTrack)
      setProgress(0)
      progressRef.current = 0
      setDuration(playableTrack.durationMs / 1000)
      setPlaybackError('')
      savePreferencesSafe(playableTrack, 0)
      void engine.play().then(() => {
        if (!isCurrentPlaybackGeneration(queueRef.current, generation)) return
        const snap = engine.getSnapshot()
        if (snap.error || !snap.playing) return
        onRecordPlayedRef.current(playableTrack)
      })
      return
    }
    setPlaybackError('')
    trackRef.current = playableTrack
    setSelected(playableTrack)
    setProgress(0)
    progressRef.current = 0
    setDuration(playableTrack.durationMs / 1000)
    setStatus('playing')
    setPlaying(true)
    onRecordPlayedRef.current(playableTrack)
  }, [desktop, engine, savePreferencesSafe])

  const stepQueueTo = useCallback((index: number, track: Track) => {
    const nextQueue = selectQueueIndex(queueRef.current, index)
    commitQueue(nextQueue)
    startTrackPlayback(track, nextQueue.generation)
  }, [commitQueue, startTrackPlayback])

  useEffect(() => {
    if (engine) {
      const unsubscribe = engine.subscribe((state) => {
        setStatus(state.status)
        setProgress(state.currentTime)
        progressRef.current = state.currentTime
        if (state.duration > 0 || state.status === 'idle') {
          setDuration(state.duration)
        }
        setPlaying(state.playing)
        setTransitioning(state.transitioning)
        setAudioEffectsSupported(state.audioEffectsSupported)
        setAnalysisSupported(state.analysisSupported)
        if (state.error) {
          if (selected?.sourceId === 'audius') {
            setPlaybackError('This Audius track could not be streamed. It may be gated, unavailable, or temporarily offline.')
            return
          }
          const safeError = state.errorCode ? createAppError(state.errorCode) : null
          setPlaybackError(safeError ? safeError.message : state.error)
        } else if (state.playing) {
          setPlaybackError('')
        }
      })
      return unsubscribe
    }
    if (!playing || !selected) return
    const timer = window.setInterval(() => setProgress((value) => {
      if (value + 1 >= selected.durationMs / 1000) {
        setPlaying(false)
        setStatus('ended')
        return selected.durationMs / 1000
      }
      return value + 1
    }), 1000)
    return () => window.clearInterval(timer)
  }, [engine, playing, selected])

  useEffect(() => {
    if (!engine) return
    if (disposeTimer.current !== null) {
      window.clearTimeout(disposeTimer.current)
      disposeTimer.current = null
    }
    return () => {
      disposeTimer.current = window.setTimeout(() => engine.dispose(), 0)
    }
  }, [engine])

  useEffect(() => () => { trackLoadRequestRef.current += 1 }, [])

  // Keep the standby deck synchronized with the upcoming track.
  useEffect(() => {
    if (!engine || !selected) return
    syncPreparedNext()
  }, [engine, selected, queue, repeat, shuffle, syncPreparedNext])

  useEffect(() => {
    if (!engine || !desktop) return
    engine.setTransitionHandler((transitionedTrack, transitionedKey) => {
      const currentQueue = queueRef.current
      const prepared = preparedSelectionRef.current
      let targetIndex = -1

      if (prepared && getTrackIdentityKey(prepared.track) === transitionedKey && currentQueue.items[prepared.index] && getTrackIdentityKey(currentQueue.items[prepared.index]) === transitionedKey) {
        targetIndex = prepared.index
      } else {
        targetIndex = currentQueue.items.findIndex((item) => getTrackIdentityKey(item) === transitionedKey)
      }

      preparedSelectionRef.current = null
      shufflePlayedKeysRef.current.add(transitionedKey)
      if (targetIndex >= 0) {
        commitQueue(selectQueueIndex(currentQueue, targetIndex))
      }

      trackRef.current = transitionedTrack
      setSelected(transitionedTrack)
      setProgress(0)
      progressRef.current = 0
      setDuration(transitionedTrack.durationMs / 1000)
      setPlaybackError('')
      savePreferencesSafe(transitionedTrack, 0)
      onRecordPlayedRef.current(transitionedTrack)
    })

    engine.setEndedHandler(() => {
      if (repeatRef.current === 2) {
        engine.seek(0)
        void engine.play()
        return
      }
      const next = preparedSelectionRef.current ?? getNextTrack(queueRef.current, {
        repeat: repeatRef.current,
        shuffle: shuffleRef.current,
        ignoreRepeatOne: true,
        playedKeys: shufflePlayedKeysRef.current,
      })
      preparedSelectionRef.current = null
      if (next) {
        if (shuffleRef.current && shufflePlayedKeysRef.current.size >= Math.max(0, queueRef.current.items.length - 1)) {
          shufflePlayedKeysRef.current.clear()
        }
        shufflePlayedKeysRef.current.add(getTrackIdentityKey(next.track))
        stepQueueTo(next.index, next.track)
        return
      }
      setPlaying(false)
      setStatus('ended')
    })

    return () => {
      engine.setTransitionHandler(null)
      engine.setEndedHandler(null)
    }
  }, [commitQueue, desktop, engine, savePreferencesSafe, stepQueueTo])

  useEffect(() => {
    if (engine) {
      engine.setVolume(volume)
      engine.setMuted(muted)
    }
  }, [engine, volume, muted])

  useEffect(() => {
    if (!desktop || !prefsLoaded) return
    const preferences: PlayerPreferences = {
      volume,
      muted,
      shuffle,
      repeat,
      currentTrackId: getLocalPreferenceTrackId(selected),
      position: Number.isFinite(progressRef.current) ? Math.max(0, progressRef.current) : 0,
      equalizer,
      visualizer,
    }
    void desktop.savePreferences(preferences)
  }, [desktop, prefsLoaded, volume, muted, shuffle, repeat, selected, equalizer, visualizer])

  useEffect(() => {
    if (!desktop || !prefsLoaded || !playing) return
    const timer = window.setInterval(() => {
      savePreferencesSafe(selected, progressRef.current)
    }, 15000)
    return () => window.clearInterval(timer)
  }, [desktop, prefsLoaded, playing, selected, savePreferencesSafe])

  const reconcileWithLibrarySnapshot = useCallback((snapshot: LibrarySnapshot) => {
    const providerTracksInQueue = queueRef.current.items.filter((track) => track.sourceId !== LOCAL_LIBRARY_SOURCE_ID)
    const providerTracksInView = tracksRef.current.filter((track) => track.sourceId !== LOCAL_LIBRARY_SOURCE_ID)
    const availableTracks = [...snapshot.tracks, ...providerTracksInQueue, ...providerTracksInView]
    commitQueue(reconcileQueueWithLibrary(queueRef.current, availableTracks))
    setVolume(snapshot.preferences.volume)
    setMuted(snapshot.preferences.muted)
    setShuffle(snapshot.preferences.shuffle)
    setRepeat(snapshot.preferences.repeat)
    if (snapshot.preferences.equalizer !== undefined) {
      const nextEqualizer = sanitizeEqualizerConfig(snapshot.preferences.equalizer)
      equalizerRef.current = nextEqualizer
      setEqualizerState(nextEqualizer)
      engine?.setEqualizer(nextEqualizer)
    }
    if (snapshot.preferences.visualizer !== undefined) {
      const nextVisualizer = sanitizeVisualizerConfig(snapshot.preferences.visualizer)
      visualizerRef.current = nextVisualizer
      setVisualizerState(nextVisualizer)
      if (nextVisualizer.enabled && engine) {
        setAnalysisSupported(engine.ensureAnalysisReady())
      }
    }
    const activeSnapshot = engine?.getSnapshot()
    const playback = applyPlaybackSnapshot(availableTracks, snapshot.preferences, {
      trackId: trackRef.current?.id ?? null,
      sourceId: trackRef.current?.sourceId ?? null,
      trackKey: trackRef.current ? getTrackIdentityKey(trackRef.current) : null,
      position: activeSnapshot?.currentTime ?? progressRef.current,
    }, engine)
    const restored = playback.selected
    trackRef.current = restored
    const nextPosition = playback.action === 'preserve' ? activeSnapshot?.currentTime ?? playback.position : playback.position
    setSelected(restored)
    setProgress(nextPosition)
    progressRef.current = nextPosition
    setDuration(playback.action === 'preserve' && activeSnapshot?.duration ? activeSnapshot.duration : restored ? restored.durationMs / 1000 : 0)
    void desktop?.savePreferences({ ...playback.preferences, position: nextPosition })
    setPrefsLoaded(true)
  }, [commitQueue, desktop, engine, setMuted, setVolume])

  const playTrack = useCallback((track: Track, contextTracks?: Track[], context?: PlaybackContext) => {
    const trackKey = getTrackIdentityKey(track)
    const playableTrack = tracksRef.current.find((candidate) => getTrackIdentityKey(candidate) === trackKey)
    if (!playableTrack) return
    let nextQueue: QueueState
    if (contextTracks && contextTracks.length > 0 && context) {
      shufflePlayedKeysRef.current.clear()
      nextQueue = setQueue(contextTracks, { startTrackKey: trackKey, context }, queueRef.current.generation)
    } else if (queueRef.current.items.some((item) => getTrackIdentityKey(item) === trackKey)) {
      nextQueue = selectQueueTrack(queueRef.current, trackKey)
    } else {
      shufflePlayedKeysRef.current.clear()
      nextQueue = setQueue(tracksRef.current, { startTrackKey: trackKey, context: { type: 'library', label: 'Library' } }, queueRef.current.generation)
    }
    shufflePlayedKeysRef.current.add(trackKey)
    commitQueue(nextQueue)
    startTrackPlayback(playableTrack, nextQueue.generation)
  }, [commitQueue, startTrackPlayback])

  const playContextTracks = useCallback((contextTracks: Track[], context: PlaybackContext, shouldShuffle = false) => {
    if (!contextTracks.length) return
    const ordered = shouldShuffle ? [...contextTracks].sort(() => Math.random() - 0.5) : contextTracks
    const first = ordered[0]
    if (shouldShuffle) setShuffle(true)
    shufflePlayedKeysRef.current.clear()
    shufflePlayedKeysRef.current.add(getTrackIdentityKey(first))
    const nextQueue = setQueue(ordered, { startIndex: 0, context }, queueRef.current.generation)
    commitQueue(nextQueue)
    startTrackPlayback(first, nextQueue.generation)
  }, [commitQueue, startTrackPlayback])

  const stepTrack = useCallback((direction: number) => {
    if (!queueRef.current.items.length) {
      const pool = tracksRef.current
      if (!pool.length) return
      const nextQueue = setQueue(pool, { startIndex: direction >= 0 ? 0 : pool.length - 1, context: { type: 'library', label: 'Library' } }, queueRef.current.generation)
      shufflePlayedKeysRef.current.clear()
      shufflePlayedKeysRef.current.add(getTrackIdentityKey(nextQueue.items[nextQueue.currentIndex]))
      commitQueue(nextQueue)
      startTrackPlayback(nextQueue.items[nextQueue.currentIndex], nextQueue.generation)
      return
    }
    const target = direction >= 0
      ? getNextTrack(queueRef.current, {
        repeat: repeatRef.current,
        shuffle: shuffleRef.current,
        ignoreRepeatOne: true,
        playedKeys: shufflePlayedKeysRef.current,
      })
      : getPreviousTrack(queueRef.current, { repeat: repeatRef.current, ignoreRepeatOne: true })
    if (target) {
      if (direction >= 0 && shuffleRef.current && shufflePlayedKeysRef.current.size >= Math.max(0, queueRef.current.items.length - 1)) {
        shufflePlayedKeysRef.current.clear()
      }
      shufflePlayedKeysRef.current.add(getTrackIdentityKey(target.track))
      stepQueueTo(target.index, target.track)
    }
  }, [commitQueue, startTrackPlayback, stepQueueTo])

  const togglePlayback = useCallback(() => {
    if (!selected) return
    if (!engine) {
      setPlaying((value) => {
        const next = !value
        setStatus(next ? 'playing' : 'paused')
        return next
      })
      return
    }
    if (playing) {
      engine.pause()
      const position = engine.getSnapshot().currentTime
      progressRef.current = position
      savePreferencesSafe(selected, position)
    } else {
      if (status === 'loading') return
      const selectedKey = getTrackIdentityKey(selected)
      const playableTrack = selected.sourceId === 'audius'
        ? (isTrustedAudiusStreamUrl(selected, selected.audioUrl) ? selected : null)
        : tracksRef.current.find(
          (track) => getTrackIdentityKey(track) === selectedKey && track.sourceId === LOCAL_LIBRARY_SOURCE_ID && track.audioUrl?.startsWith('zinx-audio://'),
        )
      if (!playableTrack) {
        setPlaybackError(createAppError('playback.unavailable').message)
        setStatus('failed')
        return
      }
      const sourceError = playableTrack.sourceId === 'audius'
        ? null
        : getAudioSourceError(playableTrack.audioUrl)
      if (sourceError) {
        setPlaybackError(sourceError)
        setStatus('failed')
        return
      }
      void engine.play()
    }
  }, [engine, playing, savePreferencesSafe, selected, status])

  const seekPlayback = useCallback((position: number) => {
    if (typeof position !== 'number' || !Number.isFinite(position)) return
    const clamped = Math.max(0, position)
    setProgress(clamped)
    progressRef.current = clamped
    engine?.seek(clamped)
    if (selected) {
      savePreferencesSafe(selected, clamped)
    }
  }, [engine, savePreferencesSafe, selected])

  const addToQueue = useCallback((track: Track) => {
    const previousQueue = queueRef.current
    const nextQueue = appendToQueue(previousQueue, [track])
    commitQueue(nextQueue)
    if (nextQueue !== previousQueue) {
      onQueueNotice(`Added “${track.title}” to queue.`)
    }
  }, [commitQueue, onQueueNotice])

  const playNextInQueue = useCallback((track: Track) => {
    const previousQueue = queueRef.current
    const nextQueue = insertNextInQueue(previousQueue, [track])
    commitQueue(nextQueue)
    if (nextQueue !== previousQueue) {
      preparedSelectionRef.current = null
      engine?.clearPreparedNext()
      onQueueNotice(`Queued “${track.title}” to play next.`)
    }
  }, [commitQueue, engine, onQueueNotice])

  const removeQueueItem = useCallback((trackKey: string) => {
    const prepared = preparedSelectionRef.current
    if (prepared && getTrackIdentityKey(prepared.track) === trackKey) {
      preparedSelectionRef.current = null
      engine?.clearPreparedNext()
    }
    commitQueue(removeFromQueue(queueRef.current, trackKey))
  }, [commitQueue, engine])

  const reorderQueueItem = useCallback((fromIndex: number, toIndex: number) => {
    commitQueue(reorderQueue(queueRef.current, fromIndex, toIndex))
  }, [commitQueue])

  const clearUpcoming = useCallback(() => {
    preparedSelectionRef.current = null
    engine?.clearPreparedNext()
    commitQueue(clearUpcomingQueue(queueRef.current))
  }, [commitQueue, engine])

  const clearAllQueue = useCallback(() => {
    preparedSelectionRef.current = null
    shufflePlayedKeysRef.current.clear()
    engine?.clearPreparedNext()
    commitQueue(clearQueue(queueRef.current))
  }, [commitQueue, engine])

  const toggleShuffle = useCallback(() => {
    setShuffle((previous) => {
      const next = !previous
      shufflePlayedKeysRef.current.clear()
      if (next && trackRef.current) {
        shufflePlayedKeysRef.current.add(getTrackIdentityKey(trackRef.current))
      }
      return next
    })
  }, [])

  const upcomingTracks = useMemo(() => getUpcomingTracks(queue), [queue])

  return {
    selected,
    status,
    playing,
    transitioning,
    progress,
    duration,
    volume,
    muted,
    shuffle,
    repeat,
    crossfade,
    equalizer,
    visualizer,
    audioEffectsSupported,
    analysisSupported,
    playbackError,
    setPlaybackError,
    setVolume,
    setMuted,
    setShuffle,
    toggleShuffle,
    setRepeat,
    setCrossfade,
    setEqualizerEnabled,
    setEqualizerPreset,
    setEqualizerBand,
    setEqualizerPreamp,
    setEqualizerBalance,
    resetEqualizer,
    setVisualizerEnabled,
    setVisualizerMode,
    setVisualizerIntensity,
    getFrequencyData,
    getWaveformData,
    ensureAnalysisReady,
    queue,
    upcomingTracks,
    reconcileWithLibrarySnapshot,
    playTrack,
    playContextTracks,
    stepQueueTo,
    stepTrack,
    togglePlayback,
    seekPlayback,
    addToQueue,
    playNextInQueue,
    removeQueueItem,
    reorderQueueItem,
    clearUpcoming,
    clearAllQueue,
  }
}
