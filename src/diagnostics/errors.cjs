/* global module */
const { isMusicSourceError } = module.require('../music-sources/contract.cjs')

const ERROR_CATEGORIES = Object.freeze(['source', 'library', 'playback', 'platform', 'persistence', 'unknown'])
const ERROR_SEVERITIES = Object.freeze(['recoverable', 'fatal'])

const SENSITIVE_KEY_PATTERN = /(token|secret|password|credential|authorization|cookie|path|stack|filepath|artworkpath|audiourl)/i

const ERROR_CATALOG = Object.freeze({
  'source.unavailable': Object.freeze({ category: 'source', message: 'This music source is currently unavailable.', retryable: true, severity: 'recoverable' }),
  'source.authentication-required': Object.freeze({ category: 'source', message: 'Sign in to this music source to continue.', retryable: false, severity: 'recoverable' }),
  'source.network': Object.freeze({ category: 'source', message: 'This music source could not be reached.', retryable: true, severity: 'recoverable' }),
  'source.rate-limited': Object.freeze({ category: 'source', message: 'This music source is temporarily busy. Try again later.', retryable: true, severity: 'recoverable' }),
  'source.unknown': Object.freeze({ category: 'source', message: 'This music source request could not be completed.', retryable: false, severity: 'recoverable' }),
  'library.load-failed': Object.freeze({ category: 'library', message: 'The local library could not be loaded. Try again or add a music folder.', retryable: true, severity: 'recoverable' }),
  'library.scan-failed': Object.freeze({ category: 'library', message: 'The selected folders could not be rescanned. Your current library is still available.', retryable: true, severity: 'recoverable' }),
  'library.folder-add-failed': Object.freeze({ category: 'library', message: 'ZINX could not add that folder. Check its permissions and try again.', retryable: true, severity: 'recoverable' }),
  'library.folder-remove-failed': Object.freeze({ category: 'library', message: 'That folder could not be removed. Your current library has not been changed.', retryable: false, severity: 'recoverable' }),
  'playback.load-failed': Object.freeze({ category: 'playback', message: 'This track could not be loaded.', retryable: false, severity: 'recoverable' }),
  'playback.unavailable': Object.freeze({ category: 'playback', message: 'This track is no longer available in your local library.', retryable: false, severity: 'recoverable' }),
  'playback.missing-source': Object.freeze({ category: 'playback', message: 'This track has no playable audio file.', retryable: false, severity: 'recoverable' }),
  'playback.play-failed': Object.freeze({ category: 'playback', message: 'Playback could not start. The file may have moved or be unavailable.', retryable: true, severity: 'recoverable' }),
  'playback.media-error': Object.freeze({ category: 'playback', message: 'This audio file is unavailable or uses an unsupported format.', retryable: false, severity: 'recoverable' }),
  'playback.next-load-failed': Object.freeze({ category: 'playback', message: 'The next track could not be prepared for playback.', retryable: true, severity: 'recoverable' }),
  'platform.unsupported': Object.freeze({ category: 'platform', message: 'This capability is not available on the current platform.', retryable: false, severity: 'recoverable' }),
  'persistence.read-only': Object.freeze({ category: 'persistence', message: 'The library store is read-only to protect existing data.', retryable: false, severity: 'fatal' }),
  'persistence.write-failed': Object.freeze({ category: 'persistence', message: 'Your changes could not be saved.', retryable: true, severity: 'recoverable' }),
  'app.unknown': Object.freeze({ category: 'unknown', message: 'Something went wrong. Please try again.', retryable: false, severity: 'recoverable' }),
})

function sanitizeDiagnosticContext(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const clean = {}
  let hasEntries = false
  for (const [key, value] of Object.entries(raw)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) continue
    if (typeof value === 'string') {
      clean[key] = value.length > 120 ? `${value.slice(0, 117)}...` : value
      hasEntries = true
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      clean[key] = value
      hasEntries = true
    } else if (typeof value === 'boolean') {
      clean[key] = value
      hasEntries = true
    }
  }
  return hasEntries ? Object.freeze(clean) : undefined
}

function createAppError(code, options = {}) {
  const entry = Object.hasOwn(ERROR_CATALOG, code) ? ERROR_CATALOG[code] : ERROR_CATALOG['app.unknown']
  const resolvedCode = Object.hasOwn(ERROR_CATALOG, code) ? code : 'app.unknown'
  const category = ERROR_CATEGORIES.includes(options.category) ? options.category : entry.category
  const severity = ERROR_SEVERITIES.includes(options.severity) ? options.severity : entry.severity
  const retryable = typeof options.retryable === 'boolean' ? options.retryable : entry.retryable
  const context = sanitizeDiagnosticContext(options.context)
  return Object.freeze({
    code: resolvedCode,
    message: entry.message,
    category,
    retryable,
    severity,
    ...(context ? { context } : {}),
  })
}

function fromMusicSourceError(error, context) {
  if (!isMusicSourceError(error)) return createAppError('source.unknown', { context })
  const code = `source.${error.code}`
  return createAppError(code, {
    category: 'source',
    retryable: error.retryable,
    severity: 'recoverable',
    context,
  })
}

function isAppError(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  return Object.hasOwn(ERROR_CATALOG, value.code)
    && value.message === ERROR_CATALOG[value.code].message
    && ERROR_CATEGORIES.includes(value.category)
    && ERROR_SEVERITIES.includes(value.severity)
    && typeof value.retryable === 'boolean'
}

function toSafeAppError(error, fallbackCode = 'app.unknown', context) {
  if (isAppError(error)) return error
  if (isMusicSourceError(error)) return fromMusicSourceError(error, context)
  if (error && typeof error === 'object' && error.name === 'UnsupportedPlatformCapabilityError') {
    return createAppError('platform.unsupported', { context })
  }
  return createAppError(fallbackCode, { context })
}

module.exports = {
  ERROR_CATALOG,
  ERROR_CATEGORIES,
  ERROR_SEVERITIES,
  createAppError,
  fromMusicSourceError,
  isAppError,
  sanitizeDiagnosticContext,
  toSafeAppError,
}
