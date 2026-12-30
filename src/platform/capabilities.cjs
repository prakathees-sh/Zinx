/* global module */

const PLATFORM_CAPABILITY_KEYS = Object.freeze([
  'folderSelection',
  'filesystemAccess',
  'audioPlayback',
  'metadataAndArtwork',
  'persistentStorage',
  'appConfiguration',
  'notifications',
])

function createUnsupportedCapability(reason) {
  const message = typeof reason === 'string' && reason.trim()
    ? reason.trim()
    : 'This capability is not available on the current platform.'
  return Object.freeze({ supported: false, reason: message })
}

function createSupportedCapability() {
  return Object.freeze({ supported: true })
}

function createPlatformCapabilities(overrides = {}) {
  const result = {}
  for (const key of PLATFORM_CAPABILITY_KEYS) {
    const entry = overrides[key]
    if (entry && typeof entry === 'object' && typeof entry.supported === 'boolean') {
      result[key] = entry.supported
        ? createSupportedCapability()
        : createUnsupportedCapability(entry.reason)
    } else {
      result[key] = createUnsupportedCapability(`Capability "${key}" is not implemented on this platform.`)
    }
  }
  return Object.freeze(result)
}

function isCapabilitySupported(capabilities, key) {
  if (!capabilities || typeof capabilities !== 'object') return false
  return Boolean(capabilities[key]?.supported)
}

function assertPlatformCapability(capabilities, key) {
  if (!isCapabilitySupported(capabilities, key)) {
    const reason = capabilities?.[key]?.reason ?? `Capability "${key}" is not supported on this platform.`
    const error = new Error(reason)
    error.name = 'UnsupportedPlatformCapabilityError'
    throw error
  }
}

module.exports = {
  PLATFORM_CAPABILITY_KEYS,
  assertPlatformCapability,
  createPlatformCapabilities,
  createSupportedCapability,
  createUnsupportedCapability,
  isCapabilitySupported,
}
