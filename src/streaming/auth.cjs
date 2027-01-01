/* global module */
const { isValidSourceId } = module.require('../library/sourceIdentity.cjs')
const {
  assertNoSecrets,
  createProviderAuthSnapshot,
  isStreamingError,
} = module.require('./contract.cjs')

const PROVIDER_AUTH_STATES = Object.freeze([
  'disconnected',
  'connecting',
  'connected',
  'refreshing',
  'expired',
  'revoked',
  'failed',
])

const AUTH_ERROR_MESSAGES = Object.freeze({
  'authentication-required': 'Sign in to this streaming provider to continue.',
  'invalid-scopes': 'This streaming provider did not grant the required permissions.',
  'refresh-failed': 'Your session could not be refreshed. Please sign in again.',
  'credentials-revoked': 'Access to this streaming provider was revoked. Please sign in again.',
  'storage-unavailable': 'Secure credential storage is unavailable for this provider.',
  'connection-failed': 'Could not connect to this streaming provider.',
  cancelled: 'Authentication was cancelled.',
})

const SENSITIVE_KEY_PATTERN = /^(access_?token|refresh_?token|id_?token|client_?secret|api_?key|secret|password|authorization|cookie|credential)/i
const FORBIDDEN_AUTH_ADAPTER_KEYS = [
  'scrape',
  'bypassAds',
  'extractStream',
  'getPlayableUrl',
  'accessToken',
  'refreshToken',
  'clientSecret',
  'apiKey',
]

function isPlainRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function createAuthError(code, retryable = code === 'connection-failed' || code === 'refresh-failed') {
  if (!Object.hasOwn(AUTH_ERROR_MESSAGES, code)) {
    throw new TypeError(`Invalid auth error code: ${String(code)}`)
  }
  return Object.freeze({
    code,
    message: AUTH_ERROR_MESSAGES[code],
    retryable: Boolean(retryable),
  })
}

function isAuthError(value) {
  if (!isPlainRecord(value)) return false
  const keys = Object.keys(value).sort().join(',')
  if (keys !== 'code,message,retryable') return false
  return (
    Object.hasOwn(AUTH_ERROR_MESSAGES, value.code) &&
    value.message === AUTH_ERROR_MESSAGES[value.code] &&
    typeof value.retryable === 'boolean'
  )
}

function normalizeScopes(scopes) {
  if (!Array.isArray(scopes)) return Object.freeze([])
  const unique = new Set()
  for (const scope of scopes) {
    if (typeof scope === 'string' && scope.trim()) {
      unique.add(scope.trim())
    }
  }
  return Object.freeze([...unique])
}

function validateRequiredScopes(grantedScopes, requiredScopes = []) {
  const granted = normalizeScopes(grantedScopes)
  const required = normalizeScopes(requiredScopes)
  const grantedSet = new Set(granted)
  const missing = required.filter((scope) => !grantedSet.has(scope))
  return Object.freeze({
    valid: missing.length === 0,
    granted,
    missing: Object.freeze(missing),
  })
}

/**
 * Recursively redacts credential-bearing fields before logging or diagnostics.
 */
function redactSecrets(value, seen = new WeakSet()) {
  if (value === null || value === undefined || typeof value !== 'object') {
    return value
  }
  if (seen.has(value)) return '[Circular]'
  seen.add(value)

  if (Array.isArray(value)) {
    return value.map((item) => redactSecrets(item, seen))
  }

  const out = {}
  for (const key of Object.keys(value)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      out[key] = '[REDACTED]'
    } else {
      out[key] = redactSecrets(value[key], seen)
    }
  }
  return out
}

function assertCredentialStorageAdapter(storage) {
  if (!storage || typeof storage !== 'object' || Array.isArray(storage)) {
    throw new TypeError('Credential storage adapter must be an object')
  }
  if (typeof storage.kind !== 'string' || !storage.kind.trim()) {
    throw new TypeError('Credential storage adapter must declare a kind')
  }
  if (typeof storage.isPersistent !== 'boolean') {
    throw new TypeError('Credential storage adapter must explicitly declare boolean isPersistent')
  }
  if (typeof storage.isEncrypted !== 'boolean') {
    throw new TypeError('Credential storage adapter must explicitly declare boolean isEncrypted')
  }
  if (typeof storage.get !== 'function' || typeof storage.set !== 'function' || typeof storage.delete !== 'function') {
    throw new TypeError('Credential storage adapter must implement get, set, and delete')
  }
  return storage
}

/**
 * Ephemeral in-memory credential storage fallback.
 * Explicitly reports isPersistent: false and isEncrypted: false.
 */
function createInMemoryCredentialStorage() {
  const store = new Map()
  return Object.freeze({
    kind: 'in-memory',
    isPersistent: false,
    isEncrypted: false,
    async get(providerId) {
      if (!isValidSourceId(providerId)) throw new TypeError('Invalid providerId')
      return store.get(providerId) ?? null
    },
    async set(providerId, record) {
      if (!isValidSourceId(providerId)) throw new TypeError('Invalid providerId')
      store.set(providerId, record)
    },
    async delete(providerId) {
      if (!isValidSourceId(providerId)) throw new TypeError('Invalid providerId')
      return store.delete(providerId)
    },
  })
}

function assertAuthAdapter(adapter) {
  if (!adapter || typeof adapter !== 'object' || Array.isArray(adapter)) {
    throw new TypeError('Auth adapter must be an object')
  }
  assertNoSecrets(adapter)
  for (const key of FORBIDDEN_AUTH_ADAPTER_KEYS) {
    if (adapter[key] !== undefined) {
      throw new TypeError(`Forbidden auth adapter property: ${key}`)
    }
  }
  if (!isValidSourceId(adapter.providerId)) {
    throw new TypeError('Auth adapter providerId must be a valid source id')
  }
  if (typeof adapter.connect !== 'function') {
    throw new TypeError('Auth adapter must implement connect()')
  }
  if (typeof adapter.disconnect !== 'function') {
    throw new TypeError('Auth adapter must implement disconnect()')
  }
  if (adapter.refresh !== undefined && typeof adapter.refresh !== 'function') {
    throw new TypeError('Auth adapter refresh must be a function when provided')
  }
  if (adapter.requiredScopes !== undefined && !Array.isArray(adapter.requiredScopes)) {
    throw new TypeError('Auth adapter requiredScopes must be an array of strings')
  }
  return adapter
}

function createProviderAccountSnapshot(input) {
  if (!isPlainRecord(input)) {
    throw new TypeError('Account snapshot must be a plain object')
  }
  assertNoSecrets(input)

  if (!isValidSourceId(input.providerId)) {
    throw new TypeError('Account snapshot providerId must be a valid source id')
  }
  if (!PROVIDER_AUTH_STATES.includes(input.status)) {
    throw new TypeError(`Invalid provider auth state: ${String(input.status)}`)
  }

  const accountLabel = typeof input.accountLabel === 'string' && input.accountLabel.trim()
    ? input.accountLabel.trim().slice(0, 80)
    : null
  const expiresAt = typeof input.expiresAt === 'number' && Number.isFinite(input.expiresAt) && input.expiresAt >= 0
    ? input.expiresAt
    : null
  const scopes = normalizeScopes(input.scopes)
  const requiredScopes = normalizeScopes(input.requiredScopes)
  const scopeCheck = validateRequiredScopes(scopes, requiredScopes)
  const storageKind = typeof input.storageKind === 'string' && input.storageKind.trim()
    ? input.storageKind.trim()
    : 'none'
  const error = input.error && (isAuthError(input.error) || isStreamingError(input.error))
    ? input.error
    : null
  const updatedAt = typeof input.updatedAt === 'number' && Number.isFinite(input.updatedAt) && input.updatedAt >= 0
    ? input.updatedAt
    : Date.now()

  return Object.freeze({
    providerId: input.providerId,
    status: input.status,
    accountLabel,
    expiresAt,
    scopes,
    hasSession: input.status === 'connected',
    hasRequiredScopes: scopeCheck.valid,
    storageKind,
    error,
    updatedAt,
  })
}

const AUTH_TO_CONTRACT_STATUS = Object.freeze({
  disconnected: 'signed-out',
  connecting: 'signing-in',
  connected: 'authenticated',
  refreshing: 'signing-in',
  expired: 'expired',
  revoked: 'revoked',
  failed: 'error',
})

/**
 * Maps an M10.5 renderer-safe account snapshot into M10.1's ProviderAuthSnapshot.
 */
function toContractAuthSnapshot(accountSnapshot) {
  if (!isPlainRecord(accountSnapshot)) {
    throw new TypeError('Account snapshot must be a plain object')
  }
  assertNoSecrets(accountSnapshot)
  const mappedStatus = AUTH_TO_CONTRACT_STATUS[accountSnapshot.status]
  if (!mappedStatus) {
    throw new TypeError(`Cannot map auth state: ${String(accountSnapshot.status)}`)
  }
  return createProviderAuthSnapshot({
    providerId: accountSnapshot.providerId,
    status: mappedStatus,
    accountLabel: accountSnapshot.accountLabel,
    expiresAt: accountSnapshot.expiresAt,
    scopes: accountSnapshot.scopes,
  })
}

function toSafeAuthError(error, fallbackCode = 'connection-failed') {
  if (isAuthError(error)) return error
  if (error?.name === 'AbortError' || error?.code === 'cancelled') return createAuthError('cancelled', false)
  if (error?.code === 'credentials-revoked') return createAuthError('credentials-revoked', false)
  return createAuthError(fallbackCode, fallbackCode !== 'credentials-revoked')
}

function createAuthLifecycleManager(options = {}) {
  const storage = assertCredentialStorageAdapter(options.storage ?? createInMemoryCredentialStorage())
  const now = typeof options.now === 'function' ? options.now : () => Date.now()
  const expiryBufferMs = typeof options.expiryBufferMs === 'number' && Number.isFinite(options.expiryBufferMs) && options.expiryBufferMs >= 0
    ? options.expiryBufferMs
    : 0

  const adapters = new Map()
  const snapshots = new Map()
  const generations = new Map()
  const listeners = new Set()

  function getGeneration(providerId) {
    return generations.get(providerId) ?? 0
  }

  function bumpGeneration(providerId) {
    const next = getGeneration(providerId) + 1
    generations.set(providerId, next)
    return next
  }

  function emit(snapshot) {
    snapshots.set(snapshot.providerId, snapshot)
    for (const listener of listeners) {
      try {
        listener(snapshot)
      } catch {
        // Isolate subscriber errors.
      }
    }
    return snapshot
  }

  function makeSnapshot(providerId, status, extra = {}) {
    const adapter = adapters.get(providerId)
    return createProviderAccountSnapshot({
      providerId,
      status,
      accountLabel: extra.accountLabel ?? null,
      expiresAt: extra.expiresAt ?? null,
      scopes: extra.scopes ?? [],
      requiredScopes: adapter?.requiredScopes ?? [],
      storageKind: storage.kind,
      error: extra.error ?? null,
      updatedAt: now(),
    })
  }

  function registerAdapter(adapter) {
    const valid = assertAuthAdapter(adapter)
    if (adapters.has(valid.providerId)) {
      throw new Error(`Auth adapter already registered: ${valid.providerId}`)
    }
    adapters.set(valid.providerId, valid)
    generations.set(valid.providerId, 0)
    emit(makeSnapshot(valid.providerId, 'disconnected'))
    return valid
  }

  function getAdapter(providerId) {
    if (!isValidSourceId(providerId)) throw new TypeError('Invalid providerId')
    return adapters.get(providerId)
  }

  function getSnapshot(providerId) {
    if (!isValidSourceId(providerId)) throw new TypeError('Invalid providerId')
    return snapshots.get(providerId) ?? null
  }

  function getContractSnapshot(providerId) {
    const snapshot = getSnapshot(providerId)
    return snapshot ? toContractAuthSnapshot(snapshot) : null
  }

  async function restore(providerId) {
    const adapter = getAdapter(providerId)
    if (!adapter) throw new RangeError(`Unknown auth adapter: ${providerId}`)
    try {
      const stored = await storage.get(providerId)
      if (!stored) return getSnapshot(providerId)
      if (
        !isPlainRecord(stored) ||
        stored.providerId !== providerId ||
        !isPlainRecord(stored.credentials) ||
        typeof stored.credentials.accessToken !== 'string' ||
        !stored.credentials.accessToken ||
        (stored.credentials.refreshToken !== null && stored.credentials.refreshToken !== undefined && typeof stored.credentials.refreshToken !== 'string')
      ) {
        await storage.delete(providerId)
        return emit(makeSnapshot(providerId, 'revoked', { error: createAuthError('credentials-revoked', false) }))
      }
      const scopeCheck = validateRequiredScopes(stored.scopes, adapter.requiredScopes)
      if (!scopeCheck.valid) {
        await storage.delete(providerId)
        return emit(makeSnapshot(providerId, 'revoked', { error: createAuthError('invalid-scopes', false) }))
      }
      const expiresAt = typeof stored.expiresAt === 'number' && Number.isFinite(stored.expiresAt) ? stored.expiresAt : null
      const expired = expiresAt !== null && now() + expiryBufferMs >= expiresAt
      return emit(makeSnapshot(providerId, expired ? 'expired' : 'connected', {
        accountLabel: stored.accountLabel,
        expiresAt,
        scopes: scopeCheck.granted,
        error: expired ? createAuthError('authentication-required', true) : null,
      }))
    } catch {
      return emit(makeSnapshot(providerId, 'failed', { error: createAuthError('storage-unavailable', false) }))
    }
  }

  async function getAccessToken(providerId) {
    let current = checkExpiry(providerId)
    if (!current || !['connected', 'expired'].includes(current.status)) return null
    if (current.status === 'expired') current = await refresh(providerId)
    if (current?.status !== 'connected') return null
    const stored = await storage.get(providerId)
    const token = stored?.credentials?.accessToken
    return typeof token === 'string' && token ? token : null
  }

  function listSnapshots() {
    return Object.freeze([...snapshots.values()])
  }

  function hasRequiredScopes(providerId, requiredScopes) {
    const snapshot = getSnapshot(providerId)
    const adapter = adapters.get(providerId)
    if (!snapshot) return false
    const needed = requiredScopes ?? adapter?.requiredScopes ?? []
    return validateRequiredScopes(snapshot.scopes, needed).valid
  }

  async function storeCredentialsSafe(providerId, result) {
    if (!isPlainRecord(result.credentials)) return
    await storage.set(providerId, Object.freeze({
      providerId,
      credentials: result.credentials,
      expiresAt: typeof result.expiresAt === 'number' && Number.isFinite(result.expiresAt) ? result.expiresAt : null,
      scopes: normalizeScopes(result.scopes),
      accountLabel: typeof result.accountLabel === 'string' && result.accountLabel.trim()
        ? result.accountLabel.trim().slice(0, 80)
        : null,
      storedAt: now(),
    }))
  }

  async function connect(providerId, connectOptions = {}) {
    const adapter = getAdapter(providerId)
    if (!adapter) {
      throw new RangeError(`Unknown auth adapter: ${providerId}`)
    }
    if (storage.isPersistent && !storage.isEncrypted) {
      return emit(makeSnapshot(providerId, 'failed', { error: createAuthError('storage-unavailable', false) }))
    }
    if (connectOptions.signal?.aborted) {
      return emit(makeSnapshot(providerId, 'disconnected', { error: createAuthError('cancelled', false) }))
    }

    const gen = bumpGeneration(providerId)
    emit(makeSnapshot(providerId, 'connecting'))

    try {
      const result = await adapter.connect(connectOptions)
      if (gen !== getGeneration(providerId)) {
        return getSnapshot(providerId)
      }
      if (connectOptions.signal?.aborted) {
        return emit(makeSnapshot(providerId, 'disconnected', { error: createAuthError('cancelled', false) }))
      }
      if (!isPlainRecord(result)) {
        return emit(makeSnapshot(providerId, 'failed', { error: createAuthError('connection-failed', true) }))
      }

      const scopeCheck = validateRequiredScopes(result.scopes, adapter.requiredScopes)
      if (!scopeCheck.valid) {
        await storage.delete(providerId)
        return emit(makeSnapshot(providerId, 'failed', {
          scopes: scopeCheck.granted,
          error: createAuthError('invalid-scopes', false),
        }))
      }

      try {
        await storeCredentialsSafe(providerId, result)
      } catch {
        return emit(makeSnapshot(providerId, 'failed', { error: createAuthError('storage-unavailable', false) }))
      }

      if (gen !== getGeneration(providerId)) {
        await storage.delete(providerId)
        return getSnapshot(providerId)
      }

      const expiresAt = typeof result.expiresAt === 'number' && Number.isFinite(result.expiresAt) && result.expiresAt >= 0
        ? result.expiresAt
        : null
      const status = expiresAt !== null && now() + expiryBufferMs >= expiresAt ? 'expired' : 'connected'

      return emit(makeSnapshot(providerId, status, {
        accountLabel: result.accountLabel,
        expiresAt,
        scopes: scopeCheck.granted,
      }))
    } catch (error) {
      if (gen !== getGeneration(providerId)) {
        return getSnapshot(providerId)
      }
      if (error?.name === 'AbortError' || connectOptions.signal?.aborted) {
        return emit(makeSnapshot(providerId, 'disconnected', { error: createAuthError('cancelled', false) }))
      }
      const authError = toSafeAuthError(error, 'connection-failed')
      if (authError.code === 'credentials-revoked') {
        await storage.delete(providerId)
        return emit(makeSnapshot(providerId, 'revoked', { error: authError }))
      }
      return emit(makeSnapshot(providerId, 'failed', { error: authError }))
    }
  }

  async function refresh(providerId, refreshOptions = {}) {
    const adapter = getAdapter(providerId)
    if (!adapter) {
      throw new RangeError(`Unknown auth adapter: ${providerId}`)
    }
    const current = getSnapshot(providerId)
    if (typeof adapter.refresh !== 'function') {
      return emit(makeSnapshot(providerId, 'expired', {
        accountLabel: current?.accountLabel,
        scopes: current?.scopes,
        error: createAuthError('refresh-failed', false),
      }))
    }

    const gen = bumpGeneration(providerId)
    emit(makeSnapshot(providerId, 'refreshing', {
      accountLabel: current?.accountLabel,
      expiresAt: current?.expiresAt,
      scopes: current?.scopes,
    }))

    try {
      const stored = await storage.get(providerId)
      if (gen !== getGeneration(providerId)) return getSnapshot(providerId)
      const result = await adapter.refresh(stored, refreshOptions)
      if (gen !== getGeneration(providerId)) return getSnapshot(providerId)

      if (!isPlainRecord(result)) {
        return emit(makeSnapshot(providerId, 'failed', {
          accountLabel: current?.accountLabel,
          error: createAuthError('refresh-failed', true),
        }))
      }

      const scopeCheck = validateRequiredScopes(result.scopes ?? current?.scopes, adapter.requiredScopes)
      if (!scopeCheck.valid) {
        await storage.delete(providerId)
        return emit(makeSnapshot(providerId, 'failed', {
          scopes: scopeCheck.granted,
          error: createAuthError('invalid-scopes', false),
        }))
      }

      try {
        await storeCredentialsSafe(providerId, result)
      } catch {
        return emit(makeSnapshot(providerId, 'failed', { error: createAuthError('storage-unavailable', false) }))
      }

      const expiresAt = typeof result.expiresAt === 'number' && Number.isFinite(result.expiresAt) && result.expiresAt >= 0
        ? result.expiresAt
        : null
      const status = expiresAt !== null && now() + expiryBufferMs >= expiresAt ? 'expired' : 'connected'

      return emit(makeSnapshot(providerId, status, {
        accountLabel: result.accountLabel ?? current?.accountLabel,
        expiresAt,
        scopes: scopeCheck.granted,
      }))
    } catch (error) {
      if (gen !== getGeneration(providerId)) return getSnapshot(providerId)
      const authError = toSafeAuthError(error, 'refresh-failed')
      if (authError.code === 'credentials-revoked') {
        await storage.delete(providerId)
        return emit(makeSnapshot(providerId, 'revoked', {
          accountLabel: current?.accountLabel,
          error: authError,
        }))
      }
      return emit(makeSnapshot(providerId, 'failed', {
        accountLabel: current?.accountLabel,
        expiresAt: current?.expiresAt,
        scopes: current?.scopes,
        error: authError,
      }))
    }
  }

  async function disconnect(providerId, disconnectOptions = {}) {
    const adapter = getAdapter(providerId)
    if (!adapter) {
      throw new RangeError(`Unknown auth adapter: ${providerId}`)
    }
    bumpGeneration(providerId)
    let stored
    try { stored = await storage.get(providerId) } catch {
      return emit(makeSnapshot(providerId, 'failed', { error: createAuthError('storage-unavailable', false) }))
    }
    try { await adapter.disconnect({ ...disconnectOptions, storedCredentials: stored?.credentials ?? null }) } catch { /* local deletion remains authoritative */ }
    try { await storage.delete(providerId) } catch {
      return emit(makeSnapshot(providerId, 'failed', { error: createAuthError('storage-unavailable', false) }))
    }
    return emit(makeSnapshot(providerId, 'disconnected'))
  }

  async function markRevoked(providerId) {
    const adapter = getAdapter(providerId)
    if (!adapter) {
      throw new RangeError(`Unknown auth adapter: ${providerId}`)
    }
    bumpGeneration(providerId)
    try {
      await storage.delete(providerId)
    } catch {
      // Continue transitioning state to revoked.
    }
    const current = getSnapshot(providerId)
    return emit(makeSnapshot(providerId, 'revoked', {
      accountLabel: current?.accountLabel,
      error: createAuthError('credentials-revoked', false),
    }))
  }

  function checkExpiry(providerId) {
    const snapshot = getSnapshot(providerId)
    if (!snapshot || snapshot.status !== 'connected' || snapshot.expiresAt === null) {
      return snapshot
    }
    if (now() + expiryBufferMs >= snapshot.expiresAt) {
      return emit(makeSnapshot(providerId, 'expired', {
        accountLabel: snapshot.accountLabel,
        expiresAt: snapshot.expiresAt,
        scopes: snapshot.scopes,
        error: createAuthError('authentication-required', true),
      }))
    }
    return snapshot
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') {
      throw new TypeError('Auth lifecycle listener must be a function')
    }
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  return Object.freeze({
    storageKind: storage.kind,
    storageIsPersistent: storage.isPersistent,
    storageIsEncrypted: storage.isEncrypted,
    registerAdapter,
    getAdapter,
    getSnapshot,
    getContractSnapshot,
    listSnapshots,
    restore,
    getAccessToken,
    hasRequiredScopes,
    connect,
    refresh,
    disconnect,
    markRevoked,
    checkExpiry,
    subscribe,
  })
}

module.exports = {
  AUTH_ERROR_MESSAGES,
  PROVIDER_AUTH_STATES,
  assertAuthAdapter,
  assertCredentialStorageAdapter,
  createAuthError,
  createAuthLifecycleManager,
  createInMemoryCredentialStorage,
  createProviderAccountSnapshot,
  isAuthError,
  redactSecrets,
  toContractAuthSnapshot,
  validateRequiredScopes,
}
