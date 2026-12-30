import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { tracks as mockTracks } from '../../library/mockData'
import type { Track } from '../../library/types'
import type { LibrarySnapshot, PlayerPreferences, ZinxDesktopBridge } from '../../library/desktopBridge'
import { LOCAL_LIBRARY_SOURCE_ID, applyPlaybackSnapshot, getAudioSourceError, getLocalPreferenceTrackId } from '../../library/playbackLifecycle.cjs'
import { getTrackIdentityKey } from '../../library/rendererIdentity.cjs'
import {
  appendToQueue,
  clearQueue,
  createEmptyQueue,
  getNextTrack,
  getPreviousTrack,
  getUpcomingTracks,
  isCurrentPlaybackGeneration,
  reconcileQueueWithLibrary,
  removeFromQueue,
  reorderQueue,
  selectQueueIndex,
  selectQueueTrack,
  setQueue,
} from '../../library/queue.cjs'
import type { PlaybackContext, QueueState } from '../../library/queue.cjs'
import { AudioEngine } from '../../player/AudioEngine'

interface UsePlaybackOptions {
  desktop: ZinxDesktopBridge | undefined
  activeTracks: Track[]
  onRecordPlayed: (track: Track) => void
  onQueueNotice: (message: string) => void
}

export function usePlayback({ desktop, activeTracks, onRecordPlayed, onQueueNotice }: UsePlaybackOptions) {
  const [engine] = useState(() => desktop ? new AudioEngine() : null)
  const [selected, setSelected] = useState<Track | null>(desktop ? null : mockTracks[0])
  const [playing, setPlaying] = useState(false)
  const [progress, setProgress] = useState(0)
  const [duration, setDuration] = useState(desktop ? 0 : (mockTracks[0]?.durationMs ?? 0) / 1000)
  const [volume, setVolume] = useState(68)
  const [muted, setMuted] = useState(false)
  const [shuffle, setShuffle] = useState(false)
  const [repeat, setRepeat] = useState<0 | 1 | 2>(0)
  const [playbackError, setPlaybackError] = useState('')
  const [prefsLoaded, setPrefsLoaded] = useState(!desktop)
  const [queue, setQueueState] = useState<QueueState>(() => createEmptyQueue())

  const queueRef = useRef<QueueState>(queue)
  const repeatRef = useRef(repeat)
  const shuffleRef = useRef(shuffle)
  const trackRef = useRef(selected)
  const tracksRef = useRef<Track[]>(activeTracks)
  const progressRef = useRef(progress)
  const disposeTimer = useRef<number | null>(null)
  const onRecordPlayedRef = useRef(onRecordPlayed)

  useEffect(() => {
    repeatRef.current = repeat
    shuffleRef.current = shuffle
    trackRef.current = selected
    tracksRef.current = activeTracks
    progressRef.current = progress
    queueRef.current = queue
    onRecordPlayedRef.current = onRecordPlayed
  }, [repeat, shuffle, selected, activeTracks, progress, queue, onRecordPlayed])

  const commitQueue = useCallback((nextQueue: QueueState) => {
    queueRef.current = nextQueue
    setQueueState(nextQueue)
  }, [])

  const startTrackPlayback = useCallback((playableTrack: Track, generation: number) => {
    if (engine) {
      const sourceError = getAudioSourceError(playableTrack.audioUrl)
      if (sourceError) {
        setPlaybackError(sourceError)
        return
      }
      if (!engine.load(playableTrack)) {
        setPlaybackError('This track could not be loaded.')
        return
      }
      trackRef.current = playableTrack
      setSelected(playableTrack)
      setProgress(0)
      setDuration(playableTrack.durationMs / 1000)
      if (desktop) {
        void desktop.savePreferences({
          volume,
          muted,
          shuffle,
          repeat,
          currentTrackId: getLocalPreferenceTrackId(playableTrack),
          position: 0,
        })
      }
      void engine.play().then(() => {
        if (!isCurrentPlaybackGeneration(queueRef.current, generation)) return
        if (engine.getSnapshot().error || !engine.getSnapshot().playing) return
        onRecordPlayedRef.current(playableTrack)
      })
      return
    }
    setPlaybackError('')
    trackRef.current = playableTrack
    setSelected(playableTrack)
    setProgress(0)
    setDuration(playableTrack.durationMs / 1000)
    setPlaying(true)
    onRecordPlayedRef.current(playableTrack)
  }, [desktop, engine, muted, repeat, shuffle, volume])

  const stepQueueTo = useCallback((index: number, track: Track) => {
    const nextQueue = selectQueueIndex(queueRef.current, index)
    commitQueue(nextQueue)
    startTrackPlayback(track, nextQueue.generation)
  }, [commitQueue, startTrackPlayback])

  useEffect(() => {
    if (engine) {
      const unsubscribe = engine.subscribe((state) => {
        setProgress(state.currentTime)
        progressRef.current = state.currentTime
        setDuration(state.duration)
        setPlaying(state.playing)
        if (state.error) setPlaybackError(state.error)
        else if (state.playing) setPlaybackError('')
      })
      return unsubscribe
    }
    if (!playing || !selected) return
    const timer = window.setInterval(() => setProgress((value) => {
      if (value + 1 >= selected.durationMs / 1000) {
        setPlaying(false)
        return selected.durationMs / 1000
      }
      return value + 1
    }), 1000)
    return () => window.clearInterval(timer)
  }, [engine, playing, selected])

  useEffect(() => {
    if (!engine) return
    if (disposeTimer.current !== null) window.clearTimeout(disposeTimer.current)
    return () => {
      disposeTimer.current = window.setTimeout(() => engine.dispose(), 0)
    }
  }, [engine])

  useEffect(() => {
    if (!engine || !desktop) return
    engine.setEndedHandler(() => {
      if (repeatRef.current === 2) {
        engine.seek(0)
        void engine.play()
        return
      }
      const next = getNextTrack(queueRef.current, {
        repeat: repeatRef.current,
        shuffle: shuffleRef.current,
        ignoreRepeatOne: true,
      })
      if (next) {
        stepQueueTo(next.index, next.track)
        return
      }
      setPlaying(false)
    })
  }, [desktop, engine, stepQueueTo])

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
      position: progressRef.current,
    }
    void desktop.savePreferences(preferences)
  }, [desktop, prefsLoaded, volume, muted, shuffle, repeat, selected])

  useEffect(() => {
    if (!desktop || !prefsLoaded || !playing) return
    const timer = window.setInterval(() => {
      void desktop.savePreferences({
        volume,
        muted,
        shuffle,
        repeat,
        currentTrackId: getLocalPreferenceTrackId(selected),
        position: progressRef.current,
      })
    }, 15000)
    return () => window.clearInterval(timer)
  }, [desktop, prefsLoaded, playing, volume, muted, shuffle, repeat, selected])

  const reconcileWithLibrarySnapshot = useCallback((snapshot: LibrarySnapshot) => {
    commitQueue(reconcileQueueWithLibrary(queueRef.current, snapshot.tracks))
    setVolume(snapshot.preferences.volume)
    setMuted(snapshot.preferences.muted)
    setShuffle(snapshot.preferences.shuffle)
    setRepeat(snapshot.preferences.repeat)
    const activeSnapshot = engine?.getSnapshot()
    const playback = applyPlaybackSnapshot(snapshot.tracks, snapshot.preferences, {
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
  }, [commitQueue, desktop, engine])

  const playTrack = useCallback((track: Track, contextTracks?: Track[], context?: PlaybackContext) => {
    const trackKey = getTrackIdentityKey(track)
    const playableTrack = tracksRef.current.find((candidate) => getTrackIdentityKey(candidate) === trackKey)
    if (!playableTrack) return
    let nextQueue: QueueState
    if (contextTracks && contextTracks.length > 0 && context) {
      nextQueue = setQueue(contextTracks, { startTrackKey: trackKey, context }, queueRef.current.generation)
    } else if (queueRef.current.items.some((item) => getTrackIdentityKey(item) === trackKey)) {
      nextQueue = selectQueueTrack(queueRef.current, trackKey)
    } else {
      nextQueue = setQueue(tracksRef.current, { startTrackKey: trackKey, context: { type: 'library', label: 'Library' } }, queueRef.current.generation)
    }
    commitQueue(nextQueue)
    startTrackPlayback(playableTrack, nextQueue.generation)
  }, [commitQueue, startTrackPlayback])

  const playContextTracks = useCallback((contextTracks: Track[], context: PlaybackContext, shouldShuffle = false) => {
    if (!contextTracks.length) return
    const ordered = shouldShuffle ? [...contextTracks].sort(() => Math.random() - 0.5) : contextTracks
    const first = ordered[0]
    if (shouldShuffle) setShuffle(true)
    const nextQueue = setQueue(ordered, { startIndex: 0, context }, queueRef.current.generation)
    commitQueue(nextQueue)
    startTrackPlayback(first, nextQueue.generation)
  }, [commitQueue, startTrackPlayback])

  const stepTrack = useCallback((direction: number) => {
    if (!queueRef.current.items.length) {
      const pool = tracksRef.current
      if (!pool.length) return
      const nextQueue = setQueue(pool, { startIndex: direction >= 0 ? 0 : pool.length - 1, context: { type: 'library', label: 'Library' } }, queueRef.current.generation)
      commitQueue(nextQueue)
      startTrackPlayback(nextQueue.items[nextQueue.currentIndex], nextQueue.generation)
      return
    }
    const target = direction >= 0
      ? getNextTrack(queueRef.current, { repeat: repeatRef.current, shuffle: shuffleRef.current, ignoreRepeatOne: true })
      : getPreviousTrack(queueRef.current, { repeat: repeatRef.current, ignoreRepeatOne: true })
    if (target) stepQueueTo(target.index, target.track)
  }, [commitQueue, startTrackPlayback, stepQueueTo])

  const togglePlayback = useCallback(() => {
    if (!selected) return
    if (!engine) {
      setPlaying((value) => !value)
      return
    }
    if (playing) {
      engine.pause()
      const position = engine.getSnapshot().currentTime
      progressRef.current = position
      if (desktop) {
        void desktop.savePreferences({
          volume,
          muted,
          shuffle,
          repeat,
          currentTrackId: getLocalPreferenceTrackId(selected),
          position,
        })
      }
    } else {
      const selectedKey = getTrackIdentityKey(selected)
      const playableTrack = tracksRef.current.find(
        (track) => getTrackIdentityKey(track) === selectedKey && track.sourceId === LOCAL_LIBRARY_SOURCE_ID && track.audioUrl?.startsWith('zinx-audio://'),
      )
      if (!playableTrack) {
        setPlaybackError('This track is no longer available in your local library.')
        return
      }
      const sourceError = getAudioSourceError(playableTrack.audioUrl)
      if (sourceError) {
        setPlaybackError(sourceError)
        return
      }
      void engine.play()
    }
  }, [desktop, engine, muted, playing, repeat, selected, shuffle, volume])

  const seekPlayback = useCallback((position: number) => {
    setProgress(position)
    progressRef.current = position
    engine?.seek(position)
    if (desktop && selected) {
      void desktop.savePreferences({
        volume,
        muted,
        shuffle,
        repeat,
        currentTrackId: getLocalPreferenceTrackId(selected),
        position,
      })
    }
  }, [desktop, engine, muted, repeat, selected, shuffle, volume])

  const addToQueue = useCallback((track: Track) => {
    const previousQueue = queueRef.current
    const nextQueue = appendToQueue(previousQueue, [track])
    commitQueue(nextQueue)
    if (nextQueue !== previousQueue) {
      onQueueNotice(`Added “${track.title}” to queue.`)
    }
  }, [commitQueue, onQueueNotice])

  const removeQueueItem = useCallback((trackKey: string) => {
    commitQueue(removeFromQueue(queueRef.current, trackKey))
  }, [commitQueue])

  const reorderQueueItem = useCallback((fromIndex: number, toIndex: number) => {
    commitQueue(reorderQueue(queueRef.current, fromIndex, toIndex))
  }, [commitQueue])

  const clearAllQueue = useCallback(() => {
    commitQueue(clearQueue(queueRef.current))
  }, [commitQueue])

  const upcomingTracks = useMemo(() => getUpcomingTracks(queue), [queue])

  return {
    selected,
    playing,
    progress,
    duration,
    volume,
    muted,
    shuffle,
    repeat,
    playbackError,
    setPlaybackError,
    setVolume,
    setMuted,
    setShuffle,
    setRepeat,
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
    removeQueueItem,
    reorderQueueItem,
    clearAllQueue,
  }
}
