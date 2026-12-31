/* global module */
const { EXTENSION_API_VERSION } = module.require('./manifest.cjs')
const { assertCapabilityAuthorized } = module.require('./permissions.cjs')

class ExtensionCapabilityError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'ExtensionCapabilityError'
    this.code = code
  }
}

function invokeAuthorized(getRecord, capability, adapterFn, ...args) {
  const record = getRecord()
  assertCapabilityAuthorized(record, capability)
  if (typeof adapterFn !== 'function') {
    throw new ExtensionCapabilityError(
      'EXTENSION_CAPABILITY_UNAVAILABLE',
      `Host adapter does not provide capability "${capability}"`,
    )
  }
  return adapterFn(...args)
}

/**
 * Creates a strictly scoped, frozen host API surface for a single extension.
 *
 * Security invariants:
 * - No Node, Electron, filesystem, shell, or unrestricted IPC APIs are exposed.
 * - Every call re-checks extension lifecycle state ('enabled') and explicit
 *   permission grant at the host boundary before invoking the host adapter.
 */
function createExtensionHostApi({ extensionId, getRecord, adapters = {} } = {}) {
  if (typeof extensionId !== 'string' || !extensionId) {
    throw new TypeError('extensionId is required')
  }
  if (typeof getRecord !== 'function') {
    throw new TypeError('getRecord callback is required')
  }

  return Object.freeze({
    apiVersion: EXTENSION_API_VERSION,
    extensionId,
    library: Object.freeze({
      getTracks: () => invokeAuthorized(getRecord, 'library.read', adapters.library?.getTracks),
      getAlbums: () => invokeAuthorized(getRecord, 'library.read', adapters.library?.getAlbums),
      getArtists: () => invokeAuthorized(getRecord, 'library.read', adapters.library?.getArtists),
    }),
    playback: Object.freeze({
      getState: () => invokeAuthorized(getRecord, 'playback.read', adapters.playback?.getState),
      play: () => invokeAuthorized(getRecord, 'playback.control', adapters.playback?.play),
      pause: () => invokeAuthorized(getRecord, 'playback.control', adapters.playback?.pause),
      next: () => invokeAuthorized(getRecord, 'playback.control', adapters.playback?.next),
      previous: () => invokeAuthorized(getRecord, 'playback.control', adapters.playback?.previous),
      seek: (positionSeconds) => {
        if (typeof positionSeconds !== 'number' || !Number.isFinite(positionSeconds) || positionSeconds < 0) {
          throw new TypeError('seek positionSeconds must be a non-negative finite number')
        }
        return invokeAuthorized(getRecord, 'playback.control', adapters.playback?.seek, positionSeconds)
      },
    }),
    ui: Object.freeze({
      registerThemePreset: (preset) => invokeAuthorized(getRecord, 'ui.theme', adapters.ui?.registerThemePreset, preset),
    }),
    storage: Object.freeze({
      get: (key) => {
        if (typeof key !== 'string' || !key) throw new TypeError('storage key must be a non-empty string')
        return invokeAuthorized(getRecord, 'storage.scoped', adapters.storage?.get, extensionId, key)
      },
      set: (key, value) => {
        if (typeof key !== 'string' || !key) throw new TypeError('storage key must be a non-empty string')
        return invokeAuthorized(getRecord, 'storage.scoped', adapters.storage?.set, extensionId, key, value)
      },
      delete: (key) => {
        if (typeof key !== 'string' || !key) throw new TypeError('storage key must be a non-empty string')
        return invokeAuthorized(getRecord, 'storage.scoped', adapters.storage?.delete, extensionId, key)
      },
    }),
    diagnostics: Object.freeze({
      emit: (event) => invokeAuthorized(getRecord, 'diagnostics.emit', adapters.diagnostics?.emit, extensionId, event),
    }),
  })
}

module.exports = {
  ExtensionCapabilityError,
  createExtensionHostApi,
}
