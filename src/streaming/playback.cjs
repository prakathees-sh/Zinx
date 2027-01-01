/* global module, AbortController */
const {
  appendToQueue,
  clearQueue,
  clearUpcomingQueue,
  createEmptyQueue,
  getCurrentTrack,
  getNextTrack,
  getPreviousTrack,
  insertNextInQueue,
  removeFromQueue,
  reorderQueue,
  selectQueueIndex,
  selectQueueTrack,
  setQueue,
} = module.require('../library/queue.cjs')
const { getTrackIdentityKey } = module.require('../library/rendererIdentity.cjs')
const {
  STREAMING_PLAYBACK_HANDOFF_MODES,
  assertNoSecrets,
  createPlaybackHandoffRequest,
  createStreamingError,
  evaluateProviderRegionAvailability,
  isStreamingError,
} = module.require('./contract.cjs')

const DEFAULT_LOCAL_SOURCE_ID = 'local-library'

const PLAYBACK_COORDINATOR_STATES = Object.freeze([
  'idle',
  'loading',
  'ready',
  'playing',
  'paused',
  'ended',
  'unavailable',
  'failed',
])

const NO_CONTROLS = Object.freeze({
  play: false,
  pause: false,
  seek: false,
  stop: false,
})

const FULL_LOCAL_CONTROLS = Object.freeze({
  play: true,
  pause: true,
  seek: true,
  stop: true,
})

function isPlainRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function normalizeControls(raw) {
  if (!isPlainRecord(raw)) return NO_CONTROLS
  return Object.freeze({
    play: Boolean(raw.play),
    pause: Boolean(raw.pause),
    seek: Boolean(raw.seek),
    stop: Boolean(raw.stop),
  })
}

function toSafePlaybackError(error, fallbackCode = 'provider-unavailable') {
  if (isStreamingError(error)) return error
  const message = typeof error?.message === 'string' ? error.message : ''
  if (/sign in/i.test(message)) return createStreamingError('authentication-required', false)
  if (/region/i.test(message)) return createStreamingError('unsupported-region', false)
  if (/does not support/i.test(message)) return createStreamingError('capability-unsupported', false)
  if (/unavailable/i.test(message)) return createStreamingError('provider-unavailable', false)
  if (/invalid/i.test(message)) return createStreamingError('invalid-track', false)
  return createStreamingError(fallbackCode, true)
}

/**
 * Provider-neutral playback coordinator integrating ZINX's existing queue system,
 * local playback adapter, M10.1 streaming playback handoff contract, and M10.5
 * authentication snapshots.
 */
function createProviderPlaybackCoordinator(options = {}) {
  const streamingRegistry = options.streamingRegistry ?? null
  const authManager = options.authManager ?? null
  const localPlayback = options.localPlayback ?? null
  const localSourceId = typeof options.localSourceId === 'string' && options.localSourceId.trim()
    ? options.localSourceId.trim()
    : DEFAULT_LOCAL_SOURCE_ID
  const regionCode = options.regionCode
  const defaultHandoffMode = STREAMING_PLAYBACK_HANDOFF_MODES.includes(options.defaultHandoffMode)
    ? options.defaultHandoffMode
    : 'official-embed'

  let queue = createEmptyQueue()
  let currentSessionId = 0
  let activeController = null
  let activeHandle = null
  let disposed = false

  let state = Object.freeze({
    sessionId: 0,
    queueGeneration: queue.generation,
    status: 'idle',
    activeTrack: null,
    activeTrackKey: null,
    sourceId: null,
    mode: null,
    controls: NO_CONTROLS,
    positionSeconds: 0,
    durationSeconds: 0,
    error: null,
    queue,
  })

  const listeners = new Set()

  function emit(patch = {}) {
    state = Object.freeze({
      ...state,
      ...patch,
      queue,
      queueGeneration: queue.generation,
    })
    for (const listener of listeners) {
      try {
        listener(state)
      } catch {
        // Isolate subscriber errors.
      }
    }
    return state
  }

  function abortActiveSession() {
    if (activeController) {
      activeController.abort()
      activeController = null
    }
    if (activeHandle && typeof activeHandle.dispose === 'function') {
      try {
        activeHandle.dispose()
      } catch {
        // Isolate adapter dispose failures.
      }
    }
    activeHandle = null
  }

  function isLocalTrack(track) {
    return Boolean(track && track.sourceId === localSourceId)
  }

  function withFreshAuthState(provider) {
    if (!authManager || typeof authManager.getContractSnapshot !== 'function') {
      return provider
    }
    const contractSnapshot = authManager.getContractSnapshot(provider.id)
    if (!contractSnapshot) return provider
    return {
      ...provider,
      authState: contractSnapshot,
    }
  }

  function playLocalTrack(track, trackKey, sessionId, startPositionSeconds) {
    if (!localPlayback || typeof localPlayback.load !== 'function') {
      return emit({
        sessionId,
        status: 'unavailable',
        activeTrack: track,
        activeTrackKey: trackKey,
        sourceId: track.sourceId,
        mode: null,
        controls: NO_CONTROLS,
        positionSeconds: 0,
        durationSeconds: typeof track.durationMs === 'number' ? track.durationMs / 1000 : 0,
        error: createStreamingError('provider-unavailable', false),
      })
    }

    try {
      localPlayback.load(track, startPositionSeconds)
      if (typeof localPlayback.play === 'function') {
        localPlayback.play()
      }
      return emit({
        sessionId,
        status: 'playing',
        activeTrack: track,
        activeTrackKey: trackKey,
        sourceId: track.sourceId,
        mode: null,
        controls: FULL_LOCAL_CONTROLS,
        positionSeconds: startPositionSeconds,
        durationSeconds: typeof track.durationMs === 'number' && Number.isFinite(track.durationMs)
          ? track.durationMs / 1000
          : 0,
        error: null,
      })
    } catch (error) {
      return emit({
        sessionId,
        status: 'failed',
        activeTrack: track,
        activeTrackKey: trackKey,
        sourceId: track.sourceId,
        mode: null,
        controls: NO_CONTROLS,
        error: toSafePlaybackError(error),
      })
    }
  }

  async function playTrack(track, playOptions = {}) {
    if (disposed) {
      return Object.freeze({ accepted: false, stale: true, cancelled: true, sessionId: currentSessionId, error: null })
    }

    let trackKey
    try {
      trackKey = getTrackIdentityKey(track)
    } catch {
      const error = createStreamingError('invalid-track', false)
      emit({ status: 'failed', error })
      return Object.freeze({ accepted: false, stale: false, cancelled: false, sessionId: currentSessionId, error })
    }

    abortActiveSession()
    const sessionId = currentSessionId + 1
    currentSessionId = sessionId
    const startPositionSeconds = typeof playOptions.startPositionSeconds === 'number' && Number.isFinite(playOptions.startPositionSeconds) && playOptions.startPositionSeconds >= 0
      ? playOptions.startPositionSeconds
      : 0

    // Keep queue synchronized if the requested track is already in the queue.
    const existingIndex = queue.items.findIndex((item) => getTrackIdentityKey(item) === trackKey)
    if (existingIndex >= 0 && existingIndex !== queue.currentIndex) {
      queue = selectQueueIndex(queue, existingIndex)
    }

    if (isLocalTrack(track)) {
      const next = playLocalTrack(track, trackKey, sessionId, startPositionSeconds)
      return Object.freeze({
        accepted: next.status === 'playing' || next.status === 'ready',
        stale: false,
        cancelled: false,
        sessionId,
        error: next.error,
      })
    }

    if (!streamingRegistry || typeof streamingRegistry.get !== 'function') {
      const error = createStreamingError('provider-unavailable', false)
      emit({
        sessionId,
        status: 'unavailable',
        activeTrack: track,
        activeTrackKey: trackKey,
        sourceId: track.sourceId,
        mode: null,
        controls: NO_CONTROLS,
        error,
      })
      return Object.freeze({ accepted: false, stale: false, cancelled: false, sessionId, error })
    }

    const baseProvider = streamingRegistry.get(track.sourceId)
    if (!baseProvider) {
      const error = createStreamingError('provider-unavailable', false)
      emit({
        sessionId,
        status: 'unavailable',
        activeTrack: track,
        activeTrackKey: trackKey,
        sourceId: track.sourceId,
        mode: null,
        controls: NO_CONTROLS,
        error,
      })
      return Object.freeze({ accepted: false, stale: false, cancelled: false, sessionId, error })
    }

    const provider = withFreshAuthState(baseProvider)
    if (track.isAvailable === false) {
      const error = createStreamingError('provider-unavailable', false)
      emit({
        sessionId,
        status: 'unavailable',
        activeTrack: track,
        activeTrackKey: trackKey,
        sourceId: track.sourceId,
        mode: null,
        controls: NO_CONTROLS,
        error,
      })
      return Object.freeze({ accepted: false, stale: false, cancelled: false, sessionId, error })
    }

    if (!provider.capabilities.playbackHandoff) {
      const error = createStreamingError('capability-unsupported', false)
      emit({
        sessionId,
        status: 'unavailable',
        activeTrack: track,
        activeTrackKey: trackKey,
        sourceId: track.sourceId,
        mode: null,
        controls: NO_CONTROLS,
        error,
      })
      return Object.freeze({ accepted: false, stale: false, cancelled: false, sessionId, error })
    }

    const regionStatus = evaluateProviderRegionAvailability(provider, playOptions.regionCode ?? regionCode)
    if (!regionStatus.available) {
      const error = regionStatus.error
        ? toSafePlaybackError(regionStatus.error)
        : createStreamingError('provider-unavailable', false)
      emit({
        sessionId,
        status: regionStatus.status === 'loading' ? 'loading' : 'unavailable',
        activeTrack: track,
        activeTrackKey: trackKey,
        sourceId: track.sourceId,
        mode: null,
        controls: NO_CONTROLS,
        error: regionStatus.status === 'loading' ? null : error,
      })
      return Object.freeze({ accepted: false, stale: false, cancelled: false, sessionId, error })
    }

    const mode = playOptions.mode ?? defaultHandoffMode
    let request
    try {
      request = createPlaybackHandoffRequest(
        provider,
        { sourceId: track.sourceId, id: track.id },
        { mode, startPositionSeconds },
      )
    } catch (error) {
      const safeError = toSafePlaybackError(error)
      emit({
        sessionId,
        status: safeError.code === 'capability-unsupported' || safeError.code === 'unsupported-region' ? 'unavailable' : 'failed',
        activeTrack: track,
        activeTrackKey: trackKey,
        sourceId: track.sourceId,
        mode,
        controls: NO_CONTROLS,
        error: safeError,
      })
      return Object.freeze({ accepted: false, stale: false, cancelled: false, sessionId, error: safeError })
    }

    const controller = new AbortController()
    activeController = controller

    emit({
      sessionId,
      status: 'loading',
      activeTrack: track,
      activeTrackKey: trackKey,
      sourceId: track.sourceId,
      mode,
      controls: NO_CONTROLS,
      positionSeconds: startPositionSeconds,
      durationSeconds: typeof track.durationMs === 'number' && Number.isFinite(track.durationMs)
        ? track.durationMs / 1000
        : 0,
      error: null,
    })

    try {
      const response = await provider.createPlaybackHandoff(request, { signal: controller.signal })
      if (disposed || sessionId !== currentSessionId || controller.signal.aborted) {
        return Object.freeze({ accepted: false, stale: sessionId !== currentSessionId, cancelled: true, sessionId, error: null })
      }
      if (isPlainRecord(response)) {
        assertNoSecrets(response)
      }
      if (activeController === controller) {
        activeController = null
      }

      if (response && response.accepted === false) {
        const error = response.error ? toSafePlaybackError(response.error) : createStreamingError('provider-unavailable', false)
        emit({
          sessionId,
          status: 'unavailable',
          controls: NO_CONTROLS,
          error,
        })
        return Object.freeze({ accepted: false, stale: false, cancelled: false, sessionId, error })
      }

      const controls = normalizeControls(response?.controls)
      activeHandle = isPlainRecord(response?.handle) ? response.handle : null
      const nextStatus = response?.status === 'playing' ? 'playing' : 'ready'
      const durationSeconds = typeof response?.durationSeconds === 'number' && Number.isFinite(response.durationSeconds) && response.durationSeconds >= 0
        ? response.durationSeconds
        : state.durationSeconds

      emit({
        sessionId,
        status: nextStatus,
        mode,
        controls,
        durationSeconds,
        error: null,
      })

      return Object.freeze({ accepted: true, stale: false, cancelled: false, sessionId, error: null })
    } catch (error) {
      if (disposed || sessionId !== currentSessionId || controller.signal.aborted || error?.name === 'AbortError') {
        return Object.freeze({ accepted: false, stale: sessionId !== currentSessionId, cancelled: true, sessionId, error: null })
      }
      const safeError = toSafePlaybackError(error)
      emit({
        sessionId,
        status: 'failed',
        controls: NO_CONTROLS,
        error: safeError,
      })
      return Object.freeze({ accepted: false, stale: false, cancelled: false, sessionId, error: safeError })
    }
  }

  function invokeControl(controlName, arg) {
    if (disposed || !state.activeTrack) {
      return Object.freeze({ ok: false, error: createStreamingError('invalid-track', false) })
    }
    if (!state.controls[controlName]) {
      return Object.freeze({ ok: false, error: createStreamingError('capability-unsupported', false) })
    }

    if (isLocalTrack(state.activeTrack)) {
      if (!localPlayback || typeof localPlayback[controlName] !== 'function') {
        return Object.freeze({ ok: false, error: createStreamingError('capability-unsupported', false) })
      }
      localPlayback[controlName](arg)
      if (controlName === 'play') emit({ status: 'playing', error: null })
      else if (controlName === 'pause') emit({ status: 'paused' })
      else if (controlName === 'seek' && typeof arg === 'number' && Number.isFinite(arg) && arg >= 0) emit({ positionSeconds: arg })
      else if (controlName === 'stop') emit({ status: 'idle', positionSeconds: 0 })
      return Object.freeze({ ok: true, error: null })
    }

    if (activeHandle && typeof activeHandle[controlName] === 'function') {
      try {
        activeHandle[controlName](arg)
      } catch (error) {
        const safeError = toSafePlaybackError(error)
        emit({ status: 'failed', error: safeError })
        return Object.freeze({ ok: false, error: safeError })
      }
    }

    if (controlName === 'play') emit({ status: 'playing', error: null })
    else if (controlName === 'pause') emit({ status: 'paused' })
    else if (controlName === 'seek' && typeof arg === 'number' && Number.isFinite(arg) && arg >= 0) emit({ positionSeconds: arg })
    else if (controlName === 'stop') {
      abortActiveSession()
      emit({ status: 'idle', positionSeconds: 0 })
    }
    return Object.freeze({ ok: true, error: null })
  }

  function cancelHandoff() {
    abortActiveSession()
    currentSessionId += 1
    if (state.status === 'loading') {
      emit({ sessionId: currentSessionId, status: 'idle', controls: NO_CONTROLS, error: null })
    }
  }

  function applyProviderEvent(sessionId, event) {
    if (disposed || sessionId !== currentSessionId || !isPlainRecord(event)) {
      return false
    }
    const patch = {}
    if (event.status !== undefined && PLAYBACK_COORDINATOR_STATES.includes(event.status)) {
      patch.status = event.status
    }
    if (typeof event.positionSeconds === 'number' && Number.isFinite(event.positionSeconds) && event.positionSeconds >= 0) {
      patch.positionSeconds = event.positionSeconds
    }
    if (typeof event.durationSeconds === 'number' && Number.isFinite(event.durationSeconds) && event.durationSeconds >= 0) {
      patch.durationSeconds = event.durationSeconds
    }
    if (event.error !== undefined) {
      patch.error = event.error ? toSafePlaybackError(event.error) : null
    }
    emit(patch)
    return true
  }

  return Object.freeze({
    // Queue operations reusing src/library/queue.cjs
    getQueue: () => queue,
    getCurrentTrack: () => getCurrentTrack(queue),
    setQueue(tracks, queueOptions) {
      queue = setQueue(tracks, queueOptions, queue.generation)
      emit()
      return queue
    },
    appendToQueue(tracks) {
      queue = appendToQueue(queue, tracks)
      emit()
      return queue
    },
    insertNext(tracks) {
      queue = insertNextInQueue(queue, tracks)
      emit()
      return queue
    },
    removeFromQueue(trackKey) {
      queue = removeFromQueue(queue, trackKey)
      emit()
      return queue
    },
    reorderQueue(fromIndex, toIndex) {
      queue = reorderQueue(queue, fromIndex, toIndex)
      emit()
      return queue
    },
    selectQueueTrack(trackKey) {
      queue = selectQueueTrack(queue, trackKey)
      emit()
      return queue
    },
    clearUpcoming() {
      queue = clearUpcomingQueue(queue)
      emit()
      return queue
    },
    clearQueue() {
      abortActiveSession()
      currentSessionId += 1
      queue = clearQueue(queue)
      emit({
        sessionId: currentSessionId,
        status: 'idle',
        activeTrack: null,
        activeTrackKey: null,
        sourceId: null,
        mode: null,
        controls: NO_CONTROLS,
        positionSeconds: 0,
        durationSeconds: 0,
        error: null,
      })
      return queue
    },

    // Playback operations
    playTrack,
    cancelHandoff,
    play: () => invokeControl('play'),
    pause: () => invokeControl('pause'),
    seek: (positionSeconds) => invokeControl('seek', positionSeconds),
    stop: () => invokeControl('stop'),
    async next(navOptions = {}) {
      const target = getNextTrack(queue, navOptions)
      if (!target) return null
      queue = selectQueueIndex(queue, target.index)
      emit()
      return playTrack(target.track, navOptions)
    },
    async previous(navOptions = {}) {
      const target = getPreviousTrack(queue, navOptions)
      if (!target) return null
      queue = selectQueueIndex(queue, target.index)
      emit()
      return playTrack(target.track, navOptions)
    },
    applyProviderEvent,
    getState: () => state,
    subscribe(listener) {
      if (typeof listener !== 'function') {
        throw new TypeError('Playback coordinator listener must be a function')
      }
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      abortActiveSession()
      listeners.clear()
    },
  })
}

module.exports = {
  DEFAULT_LOCAL_SOURCE_ID,
  PLAYBACK_COORDINATOR_STATES,
  createProviderPlaybackCoordinator,
}
