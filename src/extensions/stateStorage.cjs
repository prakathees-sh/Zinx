/* global module */
const {
  EXTENSION_MANIFEST_VERSION,
  isValidExtensionId,
  isValidSemver,
} = module.require('./manifest.cjs')
const { isValidPermission } = module.require('./permissions.cjs')

const EXTENSION_STATE_VERSION = 1

const EXTENSION_LIFECYCLE_STATES = Object.freeze([
  'discovered',
  'installed',
  'enabled',
  'disabled',
  'failed',
  'uninstalled',
])

const LIFECYCLE_STATE_SET = new Set(EXTENSION_LIFECYCLE_STATES)

const DEFAULT_EXTENSION_STATE = Object.freeze({
  version: EXTENSION_STATE_VERSION,
  extensions: Object.freeze({}),
})

const ALLOWED_STATE_KEYS = new Set(['version', 'extensions'])
const ALLOWED_RECORD_KEYS = new Set([
  'id',
  'version',
  'state',
  'declaredPermissions',
  'grantedPermissions',
  'lastError',
])

function isPlainRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function sanitizeErrorMessage(value) {
  if (typeof value !== 'string' || !value.trim()) return null
  return value.trim().slice(0, 200)
}

function validateExtensionRecord(id, record) {
  if (!isValidExtensionId(id) || !isPlainRecord(record)) return false
  if (Object.keys(record).some((key) => !ALLOWED_RECORD_KEYS.has(key))) return false
  if (record.id !== id) return false
  if (!isValidSemver(record.version)) return false
  if (!LIFECYCLE_STATE_SET.has(record.state)) return false
  if (!Array.isArray(record.declaredPermissions) || record.declaredPermissions.some((p) => !isValidPermission(p))) return false
  if (!Array.isArray(record.grantedPermissions) || record.grantedPermissions.some((p) => !isValidPermission(p))) return false

  const declaredSet = new Set(record.declaredPermissions)
  if (record.grantedPermissions.some((p) => !declaredSet.has(p))) return false
  if (record.lastError !== undefined && record.lastError !== null && typeof record.lastError !== 'string') return false

  return true
}

function validateExtensionState(value) {
  if (!isPlainRecord(value)) return false
  if (Object.keys(value).some((key) => !ALLOWED_STATE_KEYS.has(key))) return false
  if (value.version !== EXTENSION_STATE_VERSION) return false
  if (!isPlainRecord(value.extensions)) return false

  for (const [id, record] of Object.entries(value.extensions)) {
    if (!validateExtensionRecord(id, record)) return false
  }
  return true
}

/**
 * Migrates and sanitizes persisted extension state.
 *
 * Security invariant:
 * - Unversioned/legacy (v0) or incompatible payloads NEVER silently retain or
 *   grant permissions; grantedPermissions are reset to [] on migration.
 * - Any granted permission not present in declaredPermissions or unknown to
 *   the current permission vocabulary is dropped.
 */
function migrateExtensionState(raw) {
  if (!isPlainRecord(raw)) {
    return { version: EXTENSION_STATE_VERSION, extensions: {} }
  }

  const isLegacyVersion = raw.version === undefined || raw.version === 0
  const isCurrentVersion = raw.version === EXTENSION_STATE_VERSION
  if (!isLegacyVersion && !isCurrentVersion) {
    return { version: EXTENSION_STATE_VERSION, extensions: {} }
  }

  const rawExtensions = isPlainRecord(raw.extensions) ? raw.extensions : {}
  const extensions = {}

  for (const [id, entry] of Object.entries(rawExtensions)) {
    if (!isValidExtensionId(id) || !isPlainRecord(entry)) continue
    if (!isValidSemver(entry.version)) continue

    const declaredPermissions = Array.isArray(entry.declaredPermissions)
      ? [...new Set(entry.declaredPermissions.filter(isValidPermission))]
      : []
    const declaredSet = new Set(declaredPermissions)

    // Never silently grant permissions during migration from legacy/unversioned schemas.
    const grantedPermissions = isCurrentVersion && Array.isArray(entry.grantedPermissions)
      ? [...new Set(entry.grantedPermissions.filter((p) => isValidPermission(p) && declaredSet.has(p)))]
      : []

    let state = LIFECYCLE_STATE_SET.has(entry.state) ? entry.state : 'disabled'
    // If legacy migration stripped permissions from an enabled extension, force disabled.
    if (isLegacyVersion && state === 'enabled') {
      state = 'disabled'
    }

    const lastError = state === 'failed' ? sanitizeErrorMessage(entry.lastError) : null

    extensions[id] = {
      id,
      version: entry.version,
      state,
      declaredPermissions,
      grantedPermissions,
      lastError,
    }
  }

  return {
    version: EXTENSION_STATE_VERSION,
    extensions,
  }
}

module.exports = {
  DEFAULT_EXTENSION_STATE,
  EXTENSION_LIFECYCLE_STATES,
  EXTENSION_MANIFEST_VERSION,
  EXTENSION_STATE_VERSION,
  migrateExtensionState,
  validateExtensionRecord,
  validateExtensionState,
}
