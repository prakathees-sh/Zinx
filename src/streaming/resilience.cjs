/* global module, setTimeout, clearTimeout */
const { isValidSourceId } = module.require('../library/sourceIdentity.cjs')
const { isMusicSourceError } = module.require('../music-sources/contract.cjs')
const { isStreamingError } = module.require('./contract.cjs')
const { isAuthError, redactSecrets } = module.require('./auth.cjs')

const NORMALIZED_ERROR_CATEGORIES = Object.freeze([
  'network',
  'timeout',
  'authentication',
  'authorization',
  'rate-limited',
  'unavailable',
  'unsupported-region',
  'unsupported-capability',
  'invalid-response',
  'cancelled',
  'internal',
])

const NON_RETRYABLE_CATEGORIES = new Set([
  'authentication',
  'authorization',
  'invalid-response',
  'unsupported-capability',
  'unsupported-region',
  'cancelled',
  'internal',
])

const DEFAULT_RETRYABLE_CATEGORIES = new Set([
  'network',
  'timeout',
  'rate-limited',
  'unavailable',
])

const NORMALIZED_ERROR_MESSAGES = Object.freeze({
  network: 'This streaming provider could not be reached.',
  timeout: 'This streaming provider took too long to respond.',
  authentication: 'Sign in to this streaming provider to continue.',
  authorization: 'You do not have permission to access this content on the provider.',
  'rate-limited': 'This streaming provider is temporarily busy. Try again later.',
  unavailable: 'This streaming provider is currently unavailable.',
  'unsupported-region': 'This streaming provider is not available in your region.',
  'unsupported-capability': 'This streaming provider does not support the requested action.',
  'invalid-response': 'This streaming provider returned an invalid response.',
  cancelled: 'The request was cancelled.',
  internal: 'An unexpected streaming provider error occurred.',
})

const CIRCUIT_BREAKER_STATES = Object.freeze([
  'closed',
  'open',
  'half-open',
])

const PROVIDER_AVAILABILITY_STATES = Object.freeze([
  'available',
  'degraded',
  'unavailable',
  'recovering',
])

const SENSITIVE_DIAGNOSTIC_KEYS = /(token|secret|password|credential|authorization|cookie|apikey|api_key|bearer|header)/i

function sanitizeDiagnosticContext(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const redacted = redactSecrets(raw)
  const clean = {}
  let count = 0
  for (const [key, value] of Object.entries(redacted)) {
    if (SENSITIVE_DIAGNOSTIC_KEYS.test(key)) continue
    if (typeof value === 'string') {
      clean[key] = value.length > 120 ? `${value.slice(0, 117)}...` : value
      count += 1
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      clean[key] = value
      count += 1
    } else if (typeof value === 'boolean') {
      clean[key] = value
      count += 1
    }
  }
  return count > 0 ? Object.freeze(clean) : undefined
}

function parseRetryAfterMs(value, nowMs = Date.now()) {
  if (value === undefined || value === null) return null
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return Math.round(value)
  }
  if (typeof value === 'string' && value.trim()) {
    const trimmed = value.trim()
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      return Math.round(Number(trimmed) * 1000)
    }
    const parsedDate = Date.parse(trimmed)
    if (Number.isFinite(parsedDate)) {
      return Math.max(0, parsedDate - nowMs)
    }
  }
  return null
}

function createNormalizedProviderError(input = {}) {
  const category = NORMALIZED_ERROR_CATEGORIES.includes(input.category)
    ? input.category
    : 'internal'
  const retryable = NON_RETRYABLE_CATEGORIES.has(category)
    ? false
    : typeof input.retryable === 'boolean'
      ? input.retryable
      : DEFAULT_RETRYABLE_CATEGORIES.has(category)
  const providerId = typeof input.providerId === 'string' && isValidSourceId(input.providerId)
    ? input.providerId
    : null
  const retryAfterMs = typeof input.retryAfterMs === 'number' && Number.isFinite(input.retryAfterMs) && input.retryAfterMs >= 0
    ? Math.round(input.retryAfterMs)
    : null
  const occurredAt = typeof input.occurredAt === 'number' && Number.isFinite(input.occurredAt) && input.occurredAt >= 0
    ? input.occurredAt
    : Date.now()
  const context = sanitizeDiagnosticContext(input.context)

  return Object.freeze({
    category,
    message: NORMALIZED_ERROR_MESSAGES[category],
    retryable,
    providerId,
    retryAfterMs,
    occurredAt,
    ...(context ? { context } : {}),
  })
}

function isNormalizedProviderError(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  return (
    NORMALIZED_ERROR_CATEGORIES.includes(value.category) &&
    value.message === NORMALIZED_ERROR_MESSAGES[value.category] &&
    typeof value.retryable === 'boolean' &&
    (value.providerId === null || isValidSourceId(value.providerId)) &&
    (value.retryAfterMs === null || (typeof value.retryAfterMs === 'number' && Number.isFinite(value.retryAfterMs) && value.retryAfterMs >= 0)) &&
    typeof value.occurredAt === 'number' &&
    Number.isFinite(value.occurredAt)
  )
}

function normalizeProviderError(error, options = {}) {
  const nowMs = typeof options.now === 'function' ? options.now() : Date.now()
  const providerId = options.providerId ?? null

  if (isNormalizedProviderError(error)) {
    return error.providerId === providerId
      ? error
      : createNormalizedProviderError({ ...error, providerId, occurredAt: error.occurredAt })
  }

  if (isStreamingError(error)) {
    const map = {
      'unsupported-region': 'unsupported-region',
      'provider-unavailable': 'unavailable',
      'authentication-required': 'authentication',
      'capability-unsupported': 'unsupported-capability',
      'invalid-track': 'invalid-response',
      network: 'network',
      'rate-limited': 'rate-limited',
    }
    return createNormalizedProviderError({
      category: map[error.code] ?? 'internal',
      providerId,
      retryable: error.retryable,
      occurredAt: nowMs,
      context: { sourceCode: error.code },
    })
  }

  if (isAuthError(error)) {
    const map = {
      'authentication-required': 'authentication',
      'invalid-scopes': 'authorization',
      'refresh-failed': 'authentication',
      'credentials-revoked': 'authentication',
      'storage-unavailable': 'internal',
      'connection-failed': 'network',
      cancelled: 'cancelled',
    }
    return createNormalizedProviderError({
      category: map[error.code] ?? 'authentication',
      providerId,
      retryable: error.code === 'connection-failed',
      occurredAt: nowMs,
      context: { authCode: error.code },
    })
  }

  if (isMusicSourceError(error)) {
    const map = {
      unavailable: 'unavailable',
      'authentication-required': 'authentication',
      network: 'network',
      'rate-limited': 'rate-limited',
      unknown: 'internal',
    }
    return createNormalizedProviderError({
      category: map[error.code] ?? 'internal',
      providerId,
      retryable: error.retryable,
      occurredAt: nowMs,
      context: { sourceCode: error.code },
    })
  }

  if (error?.name === 'AbortError' || error?.code === 'ABORT_ERR') {
    return createNormalizedProviderError({ category: 'cancelled', providerId, occurredAt: nowMs })
  }
  if (error?.name === 'TimeoutError' || error?.code === 'ETIMEDOUT' || error?.code === 'timeout') {
    return createNormalizedProviderError({ category: 'timeout', providerId, retryable: true, occurredAt: nowMs })
  }

  const status = typeof error?.status === 'number'
    ? error.status
    : typeof error?.statusCode === 'number'
      ? error.statusCode
      : null
  const retryAfterMs = parseRetryAfterMs(error?.retryAfterMs ?? error?.retryAfter ?? error?.headers?.['retry-after'], nowMs)

  if (status !== null) {
    if (status === 401) return createNormalizedProviderError({ category: 'authentication', providerId, occurredAt: nowMs, context: { status } })
    if (status === 403) return createNormalizedProviderError({ category: 'authorization', providerId, occurredAt: nowMs, context: { status } })
    if (status === 408 || status === 504) return createNormalizedProviderError({ category: 'timeout', providerId, retryable: true, occurredAt: nowMs, context: { status } })
    if (status === 429) return createNormalizedProviderError({ category: 'rate-limited', providerId, retryable: true, retryAfterMs, occurredAt: nowMs, context: { status } })
    if (status === 404 || status === 502 || status === 503) return createNormalizedProviderError({ category: 'unavailable', providerId, retryable: status !== 404, retryAfterMs, occurredAt: nowMs, context: { status } })
    if (status >= 400 && status < 500) return createNormalizedProviderError({ category: 'invalid-response', providerId, occurredAt: nowMs, context: { status } })
    if (status >= 500) return createNormalizedProviderError({ category: 'unavailable', providerId, retryable: true, retryAfterMs, occurredAt: nowMs, context: { status } })
  }

  if (error instanceof TypeError || error instanceof SyntaxError) {
    return createNormalizedProviderError({ category: 'invalid-response', providerId, occurredAt: nowMs })
  }

  const message = typeof error?.message === 'string' ? error.message : ''
  if (/timeout|timed out/i.test(message)) {
    return createNormalizedProviderError({ category: 'timeout', providerId, retryable: true, occurredAt: nowMs })
  }
  if (/rate.?limit|too many requests/i.test(message)) {
    return createNormalizedProviderError({ category: 'rate-limited', providerId, retryable: true, retryAfterMs, occurredAt: nowMs })
  }
  if (/network|econnreset|enotfound|fetch failed/i.test(message)) {
    return createNormalizedProviderError({ category: 'network', providerId, retryable: true, occurredAt: nowMs })
  }

  return createNormalizedProviderError({ category: 'internal', providerId, occurredAt: nowMs })
}

function computeRetryDelayMs({
  attempt = 0,
  baseDelayMs = 150,
  maxDelayMs = 5000,
  jitterRatio = 0.2,
  retryAfterMs = null,
  random = Math.random,
} = {}) {
  const safeBase = Number.isFinite(baseDelayMs) && baseDelayMs >= 0 ? baseDelayMs : 150
  const safeMax = Number.isFinite(maxDelayMs) && maxDelayMs >= safeBase ? maxDelayMs : Math.max(safeBase, 5000)
  const safeJitter = Number.isFinite(jitterRatio) ? Math.max(0, Math.min(1, jitterRatio)) : 0.2
  const exp = Math.min(safeMax, safeBase * (2 ** Math.max(0, attempt)))
  const jitterFactor = 1 + ((random() * 2 - 1) * safeJitter)
  const jittered = Math.max(0, Math.min(safeMax, Math.round(exp * jitterFactor)))
  if (typeof retryAfterMs === 'number' && Number.isFinite(retryAfterMs) && retryAfterMs >= 0) {
    return Math.min(safeMax, Math.max(jittered, Math.round(retryAfterMs)))
  }
  return jittered
}

function defaultSleep(ms, signal, setTimer = setTimeout, clearTimer = clearTimeout) {
  if (signal?.aborted) {
    return Promise.reject(Object.assign(new Error('Cancelled'), { name: 'AbortError' }))
  }
  return new Promise((resolve, reject) => {
    let settled = false
    const onAbort = () => {
      if (settled) return
      settled = true
      clearTimer(timer)
      reject(Object.assign(new Error('Cancelled'), { name: 'AbortError' }))
    }
    const timer = setTimer(() => {
      if (settled) return
      settled = true
      if (signal && typeof signal.removeEventListener === 'function') {
        signal.removeEventListener('abort', onAbort)
      }
      resolve()
    }, ms)
    if (signal && typeof signal.addEventListener === 'function') {
      signal.addEventListener('abort', onAbort, { once: true })
    }
  })
}

function runWithTimeout(executor, timeoutMs, signal, setTimer = setTimeout, clearTimer = clearTimeout) {
  if (signal?.aborted) {
    return Promise.reject(Object.assign(new Error('Cancelled'), { name: 'AbortError' }))
  }
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return Promise.resolve().then(() => executor({ signal }))
  }
  return new Promise((resolve, reject) => {
    let settled = false
    let timer = null

    const cleanup = () => {
      if (timer !== null) {
        clearTimer(timer)
        timer = null
      }
      if (signal && typeof signal.removeEventListener === 'function') {
        signal.removeEventListener('abort', onAbort)
      }
    }

    const onAbort = () => {
      if (settled) return
      settled = true
      cleanup()
      reject(Object.assign(new Error('Cancelled'), { name: 'AbortError' }))
    }

    if (signal && typeof signal.addEventListener === 'function') {
      signal.addEventListener('abort', onAbort, { once: true })
    }

    timer = setTimer(() => {
      if (settled) return
      settled = true
      cleanup()
      reject(Object.assign(new Error('Timed out'), { name: 'TimeoutError' }))
    }, timeoutMs)

    Promise.resolve()
      .then(() => executor({ signal }))
      .then(
        (value) => {
          if (settled) return
          settled = true
          cleanup()
          resolve(value)
        },
        (err) => {
          if (settled) return
          settled = true
          cleanup()
          reject(err)
        },
      )
  })
}

async function executeWithRetry(operation, options = {}) {
  const providerId = options.providerId ?? null
  const maxRetries = Number.isInteger(options.maxRetries) && options.maxRetries >= 0 ? Math.min(options.maxRetries, 5) : 2
  const baseDelayMs = options.baseDelayMs ?? 150
  const maxDelayMs = options.maxDelayMs ?? 5000
  const jitterRatio = options.jitterRatio ?? 0.2
  const timeoutMs = options.timeoutMs
  const signal = options.signal
  const random = typeof options.random === 'function' ? options.random : Math.random
  const now = typeof options.now === 'function' ? options.now : () => Date.now()
  const setTimer = typeof options.setTimer === 'function' ? options.setTimer : setTimeout
  const clearTimer = typeof options.clearTimer === 'function' ? options.clearTimer : clearTimeout
  const sleep = typeof options.sleep === 'function'
    ? options.sleep
    : (ms, abortSignal) => defaultSleep(ms, abortSignal, setTimer, clearTimer)

  let attempts = 0
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    if (signal?.aborted) {
      return Object.freeze({
        ok: false,
        error: createNormalizedProviderError({ category: 'cancelled', providerId, occurredAt: now() }),
        attempts,
        cancelled: true,
      })
    }

    attempts += 1
    try {
      const value = await runWithTimeout(operation, timeoutMs, signal, setTimer, clearTimer)
      return Object.freeze({
        ok: true,
        value,
        attempts,
        cancelled: false,
      })
    } catch (rawError) {
      const normalized = normalizeProviderError(rawError, { providerId, now })
      if (normalized.category === 'cancelled' || signal?.aborted) {
        return Object.freeze({
          ok: false,
          error: createNormalizedProviderError({ category: 'cancelled', providerId, occurredAt: now() }),
          attempts,
          cancelled: true,
        })
      }
      if (!normalized.retryable || attempt >= maxRetries) {
        return Object.freeze({
          ok: false,
          error: normalized,
          attempts,
          cancelled: false,
        })
      }
      const delayMs = computeRetryDelayMs({
        attempt,
        baseDelayMs,
        maxDelayMs,
        jitterRatio,
        retryAfterMs: normalized.retryAfterMs,
        random,
      })
      try {
        await sleep(delayMs, signal)
      } catch {
        return Object.freeze({
          ok: false,
          error: createNormalizedProviderError({ category: 'cancelled', providerId, occurredAt: now() }),
          attempts,
          cancelled: true,
        })
      }
    }
  }

  return Object.freeze({
    ok: false,
    error: createNormalizedProviderError({ category: 'internal', providerId, occurredAt: now() }),
    attempts,
    cancelled: false,
  })
}

function createCircuitBreaker(options = {}) {
  const providerId = options.providerId ?? 'unknown'
  const failureThreshold = Number.isInteger(options.failureThreshold) && options.failureThreshold > 0 ? options.failureThreshold : 3
  const openDurationMs = typeof options.openDurationMs === 'number' && Number.isFinite(options.openDurationMs) && options.openDurationMs > 0
    ? options.openDurationMs
    : 30000
  const halfOpenSuccessThreshold = Number.isInteger(options.halfOpenSuccessThreshold) && options.halfOpenSuccessThreshold > 0
    ? options.halfOpenSuccessThreshold
    : 1
  const now = typeof options.now === 'function' ? options.now : () => Date.now()

  let state = 'closed'
  let consecutiveFailures = 0
  let halfOpenSuccesses = 0
  let openedAt = null
  let lastFailureAt = null
  let lastSuccessAt = null
  let totalFailures = 0
  let totalSuccesses = 0
  let totalRejections = 0

  function evaluateTransition() {
    if (state === 'open' && openedAt !== null && now() - openedAt >= openDurationMs) {
      state = 'half-open'
      halfOpenSuccesses = 0
    }
    return state
  }

  function canExecute() {
    const current = evaluateTransition()
    if (current === 'open') {
      totalRejections += 1
      return false
    }
    return true
  }

  function recordSuccess() {
    const current = evaluateTransition()
    lastSuccessAt = now()
    totalSuccesses += 1
    consecutiveFailures = 0
    if (current === 'half-open') {
      halfOpenSuccesses += 1
      if (halfOpenSuccesses >= halfOpenSuccessThreshold) {
        state = 'closed'
        openedAt = null
        halfOpenSuccesses = 0
      }
    } else {
      state = 'closed'
      openedAt = null
    }
    return getSnapshot()
  }

  function recordFailure(normalizedError) {
    if (normalizedError?.category === 'cancelled') {
      return getSnapshot()
    }
    const current = evaluateTransition()
    lastFailureAt = now()
    totalFailures += 1
    consecutiveFailures += 1
    if (current === 'half-open') {
      state = 'open'
      openedAt = lastFailureAt
      halfOpenSuccesses = 0
    } else if (consecutiveFailures >= failureThreshold) {
      state = 'open'
      openedAt = lastFailureAt
    }
    return getSnapshot()
  }

  function reset() {
    state = 'closed'
    consecutiveFailures = 0
    halfOpenSuccesses = 0
    openedAt = null
    return getSnapshot()
  }

  function getSnapshot() {
    const current = evaluateTransition()
    return Object.freeze({
      providerId,
      state: current,
      consecutiveFailures,
      halfOpenSuccesses,
      openedAt,
      lastFailureAt,
      lastSuccessAt,
      totalFailures,
      totalSuccesses,
      totalRejections,
    })
  }

  return Object.freeze({
    canExecute,
    recordSuccess,
    recordFailure,
    reset,
    getSnapshot,
  })
}

function deriveAvailability(breakerSnapshot) {
  if (breakerSnapshot.state === 'open') return 'unavailable'
  if (breakerSnapshot.state === 'half-open') return 'recovering'
  if (breakerSnapshot.consecutiveFailures > 0) return 'degraded'
  return 'available'
}

function createProviderResilienceManager(options = {}) {
  const now = typeof options.now === 'function' ? options.now : () => Date.now()
  const maxEvents = Number.isInteger(options.maxEvents) && options.maxEvents > 0 ? options.maxEvents : 50
  const breakerDefaults = {
    failureThreshold: options.failureThreshold,
    openDurationMs: options.openDurationMs,
    halfOpenSuccessThreshold: options.halfOpenSuccessThreshold,
    now,
  }

  const providers = new Map()
  const events = []
  const listeners = new Set()

  function ensureProvider(providerId) {
    if (!isValidSourceId(providerId)) {
      throw new TypeError(`Invalid providerId: ${String(providerId)}`)
    }
    let entry = providers.get(providerId)
    if (!entry) {
      entry = {
        providerId,
        breaker: createCircuitBreaker({ ...breakerDefaults, providerId }),
        availability: 'available',
        lastError: null,
        generation: 0,
      }
      providers.set(providerId, entry)
    }
    return entry
  }

  function recordEvent(providerId, type, error = null) {
    events.push(Object.freeze({
      providerId,
      type,
      category: error ? error.category : null,
      timestamp: now(),
    }))
    if (events.length > maxEvents) {
      events.splice(0, events.length - maxEvents)
    }
  }

  function snapshotEntry(entry) {
    const breakerSnap = entry.breaker.getSnapshot()
    const availability = deriveAvailability(breakerSnap)
    entry.availability = availability
    return Object.freeze({
      providerId: entry.providerId,
      availability,
      circuitState: breakerSnap.state,
      consecutiveFailures: breakerSnap.consecutiveFailures,
      lastError: entry.lastError,
      lastSuccessAt: breakerSnap.lastSuccessAt,
      lastFailureAt: breakerSnap.lastFailureAt,
      totalSuccesses: breakerSnap.totalSuccesses,
      totalFailures: breakerSnap.totalFailures,
      totalRejections: breakerSnap.totalRejections,
      generation: entry.generation,
    })
  }

  function emit(entry) {
    const snap = snapshotEntry(entry)
    for (const listener of listeners) {
      try {
        listener(snap)
      } catch {
        // Isolate subscriber errors.
      }
    }
    return snap
  }

  async function execute(providerId, operation, execOptions = {}) {
    const entry = ensureProvider(providerId)
    if (!entry.breaker.canExecute()) {
      const error = createNormalizedProviderError({
        category: 'unavailable',
        providerId,
        retryable: true,
        occurredAt: now(),
        context: { reason: 'circuit-open' },
      })
      entry.lastError = error
      recordEvent(providerId, 'circuit-rejected', error)
      emit(entry)
      return Object.freeze({
        ok: false,
        error,
        attempts: 0,
        cancelled: false,
        stale: false,
        circuitRejected: true,
      })
    }

    const expectedGen = entry.generation
    const result = await executeWithRetry(operation, {
      ...execOptions,
      providerId,
      now,
    })

    if (expectedGen !== entry.generation) {
      return Object.freeze({
        ok: false,
        error: createNormalizedProviderError({ category: 'cancelled', providerId, occurredAt: now() }),
        attempts: result.attempts,
        cancelled: true,
        stale: true,
        circuitRejected: false,
      })
    }

    if (result.ok) {
      entry.breaker.recordSuccess()
      entry.lastError = null
      recordEvent(providerId, 'success')
      emit(entry)
      return Object.freeze({ ...result, stale: false, circuitRejected: false })
    }

    if (!result.cancelled) {
      entry.breaker.recordFailure(result.error)
      entry.lastError = result.error
      recordEvent(providerId, 'failure', result.error)
      emit(entry)
    }

    return Object.freeze({ ...result, stale: false, circuitRejected: false })
  }

  function invalidateProvider(providerId) {
    const entry = ensureProvider(providerId)
    entry.generation += 1
    return entry.generation
  }

  function resetProvider(providerId) {
    const entry = ensureProvider(providerId)
    entry.generation += 1
    entry.breaker.reset()
    entry.lastError = null
    recordEvent(providerId, 'reset')
    return emit(entry)
  }

  function getProviderSnapshot(providerId) {
    const entry = providers.get(providerId)
    return entry ? snapshotEntry(entry) : null
  }

  function getDiagnosticSnapshot() {
    const list = []
    for (const entry of providers.values()) {
      list.push(snapshotEntry(entry))
    }
    return Object.freeze({
      providers: Object.freeze(list),
      events: Object.freeze([...events]),
      capturedAt: now(),
    })
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') {
      throw new TypeError('Resilience listener must be a function')
    }
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  return Object.freeze({
    execute,
    invalidateProvider,
    resetProvider,
    getProviderSnapshot,
    getDiagnosticSnapshot,
    subscribe,
  })
}

module.exports = {
  CIRCUIT_BREAKER_STATES,
  NORMALIZED_ERROR_CATEGORIES,
  NORMALIZED_ERROR_MESSAGES,
  PROVIDER_AVAILABILITY_STATES,
  computeRetryDelayMs,
  createCircuitBreaker,
  createNormalizedProviderError,
  createProviderResilienceManager,
  executeWithRetry,
  isNormalizedProviderError,
  normalizeProviderError,
  parseRetryAfterMs,
}
