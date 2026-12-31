/* global module */
const {
  checkDependenciesAndConflicts,
  checkHostCompatibility,
} = module.require('./manifest.cjs')
const {
  assertCapabilityAuthorized,
  grantPermissions,
  hasPermission,
  revokePermissions,
} = module.require('./permissions.cjs')
const {
  EXTENSION_LIFECYCLE_STATES,
  EXTENSION_STATE_VERSION,
  migrateExtensionState,
} = module.require('./stateStorage.cjs')

const ALLOWED_LIFECYCLE_ACTIONS = Object.freeze({
  install: Object.freeze(['discovered', 'uninstalled', 'failed']),
  enable: Object.freeze(['installed', 'disabled']),
  disable: Object.freeze(['enabled', 'failed']),
  uninstall: Object.freeze(['installed', 'disabled', 'failed']),
})

function sanitizeErrorMessage(error) {
  const message = error instanceof Error ? error.message : String(error ?? 'Extension operation failed')
  const trimmed = message.trim()
  return trimmed ? trimmed.slice(0, 200) : 'Extension operation failed'
}

function makeSnapshot(record) {
  return Object.freeze({
    id: record.id,
    version: record.version,
    state: record.state,
    declaredCapabilities: Object.freeze([...record.declaredCapabilities]),
    declaredPermissions: Object.freeze([...record.declaredPermissions]),
    grantedPermissions: Object.freeze([...record.grantedPermissions]),
    lastError: record.lastError,
  })
}

class ExtensionLifecycleManager {
  #registry
  #records
  #listeners
  #notificationQueue
  #notifying
  #hostOptions
  #hooks

  constructor(registry, options = {}) {
    if (!registry || typeof registry.get !== 'function' || typeof registry.list !== 'function') {
      throw new TypeError('An ExtensionRegistry instance is required')
    }
    this.#registry = registry
    this.#records = new Map()
    this.#listeners = new Set()
    this.#notificationQueue = []
    this.#notifying = false
    this.#hostOptions = {
      hostVersion: options.hostVersion,
      apiVersion: options.apiVersion,
    }
    this.#hooks = {
      onEnable: typeof options.onEnable === 'function' ? options.onEnable : null,
      onDisable: typeof options.onDisable === 'function' ? options.onDisable : null,
      onUninstall: typeof options.onUninstall === 'function' ? options.onUninstall : null,
      onCleanup: typeof options.onCleanup === 'function' ? options.onCleanup : null,
    }
    this.#syncRegisteredExtensions()
  }

  getRecord(id) {
    this.#syncRegisteredExtensions()
    const record = this.#records.get(id)
    return record ? makeSnapshot(record) : undefined
  }

  listRecords() {
    this.#syncRegisteredExtensions()
    return Object.freeze([...this.#records.values()].map(makeSnapshot))
  }

  install(id) {
    const manifest = this.#requireManifest(id)
    const record = this.#ensureRecord(manifest)
    this.#assertActionAllowed(record, 'install')

    const compat = checkHostCompatibility(manifest, this.#hostOptions)
    if (!compat.compatible) {
      this.#setFailed(record, compat.errors.join('; '))
      throw new Error(`Cannot install "${id}": ${compat.errors.join('; ')}`)
    }

    const activeManifests = this.#getInstalledOrEnabledManifests(id)
    const relations = checkDependenciesAndConflicts(manifest, activeManifests)
    if (!relations.compatible) {
      this.#setFailed(record, relations.errors.join('; '))
      throw new Error(`Cannot install "${id}": ${relations.errors.join('; ')}`)
    }

    record.version = manifest.version
    record.declaredCapabilities = [...manifest.capabilities]
    record.declaredPermissions = [...manifest.permissions]
    record.grantedPermissions = record.grantedPermissions.filter((p) => manifest.permissions.includes(p))
    record.state = 'installed'
    record.lastError = null
    return this.#emit(record)
  }

  enable(id) {
    const manifest = this.#requireManifest(id)
    const record = this.#ensureRecord(manifest)
    this.#assertActionAllowed(record, 'enable')

    const compat = checkHostCompatibility(manifest, this.#hostOptions)
    if (!compat.compatible) {
      this.#runCleanupSafely(id)
      this.#setFailed(record, compat.errors.join('; '))
      throw new Error(`Cannot enable "${id}": ${compat.errors.join('; ')}`)
    }

    const otherInstalled = this.#getInstalledOrEnabledManifests(id)
    const relations = checkDependenciesAndConflicts(manifest, otherInstalled)
    if (!relations.compatible) {
      this.#runCleanupSafely(id)
      this.#setFailed(record, relations.errors.join('; '))
      throw new Error(`Cannot enable "${id}": ${relations.errors.join('; ')}`)
    }

    if (this.#hooks.onEnable) {
      try {
        this.#hooks.onEnable(makeSnapshot(record))
      } catch (error) {
        this.#runCleanupSafely(id)
        this.#setFailed(record, error)
        throw error
      }
    }

    record.state = 'enabled'
    record.lastError = null
    return this.#emit(record)
  }

  disable(id) {
    const manifest = this.#requireManifest(id)
    const record = this.#ensureRecord(manifest)
    this.#assertActionAllowed(record, 'disable')

    let cleanupError = null
    if (this.#hooks.onDisable) {
      try {
        this.#hooks.onDisable(makeSnapshot(record))
      } catch (error) {
        cleanupError = sanitizeErrorMessage(error)
      }
    }
    this.#runCleanupSafely(id)

    record.state = 'disabled'
    record.lastError = cleanupError
    return this.#emit(record)
  }

  uninstall(id) {
    const manifest = this.#requireManifest(id)
    const record = this.#ensureRecord(manifest)
    this.#assertActionAllowed(record, 'uninstall')

    if (this.#hooks.onUninstall) {
      try {
        this.#hooks.onUninstall(makeSnapshot(record))
      } catch {
        // Uninstall must still revoke permissions and settle cleanly.
      }
    }
    this.#runCleanupSafely(id)

    record.grantedPermissions = []
    record.state = 'uninstalled'
    record.lastError = null
    return this.#emit(record)
  }

  grantPermissions(id, permissionsToGrant) {
    const manifest = this.#requireManifest(id)
    const record = this.#ensureRecord(manifest)
    const updated = grantPermissions(record, permissionsToGrant)
    record.grantedPermissions = [...updated]
    return this.#emit(record)
  }

  revokePermissions(id, permissionsToRevoke) {
    const manifest = this.#requireManifest(id)
    const record = this.#ensureRecord(manifest)
    const updated = revokePermissions(record, permissionsToRevoke)
    record.grantedPermissions = [...updated]
    return this.#emit(record)
  }

  hasPermission(id, permission) {
    this.#syncRegisteredExtensions()
    return hasPermission(this.#records.get(id), permission)
  }

  assertCapabilityAuthorized(id, capability) {
    this.#syncRegisteredExtensions()
    return assertCapabilityAuthorized(this.#records.get(id), capability)
  }

  exportState() {
    this.#syncRegisteredExtensions()
    const extensions = {}
    for (const [id, record] of this.#records.entries()) {
      extensions[id] = {
        id: record.id,
        version: record.version,
        state: record.state,
        declaredPermissions: [...record.declaredPermissions],
        grantedPermissions: [...record.grantedPermissions],
        lastError: record.lastError,
      }
    }
    return {
      version: EXTENSION_STATE_VERSION,
      extensions,
    }
  }

  restoreState(rawState) {
    const sanitized = migrateExtensionState(rawState)
    this.#syncRegisteredExtensions()

    for (const [id, persisted] of Object.entries(sanitized.extensions)) {
      const manifest = this.#registry.get(id)
      if (!manifest) {
        // Keep metadata record for unknown/unregistered extensions without enabling or granting.
        this.#records.set(id, {
          id: persisted.id,
          version: persisted.version,
          state: persisted.state === 'enabled' ? 'disabled' : persisted.state,
          declaredCapabilities: [],
          declaredPermissions: [...persisted.declaredPermissions],
          grantedPermissions: [],
          lastError: persisted.lastError,
        })
        continue
      }

      const manifestPermSet = new Set(manifest.permissions)
      // Only restore granted permissions that are explicitly declared by the current manifest.
      const grantedPermissions = persisted.grantedPermissions.filter((p) => manifestPermSet.has(p))
      const record = this.#ensureRecord(manifest)
      record.grantedPermissions = grantedPermissions
      record.state = persisted.state
      record.lastError = persisted.state === 'failed' ? persisted.lastError : null

      // Do not keep an extension enabled if host compatibility is now broken.
      if (record.state === 'enabled' && !checkHostCompatibility(manifest, this.#hostOptions).compatible) {
        record.state = 'disabled'
        record.lastError = 'Disabled due to host incompatibility'
      }
    }

    return this.listRecords()
  }

  subscribe(listener) {
    if (typeof listener !== 'function') {
      throw new TypeError('Extension lifecycle listener must be a function')
    }
    this.#listeners.add(listener)
    let active = true
    return () => {
      if (!active) return
      active = false
      this.#listeners.delete(listener)
    }
  }

  #requireManifest(id) {
    const manifest = this.#registry.get(id)
    if (!manifest) {
      throw new RangeError(`Unknown extension: ${id}`)
    }
    return manifest
  }

  #ensureRecord(manifest) {
    let record = this.#records.get(manifest.id)
    if (!record) {
      record = {
        id: manifest.id,
        version: manifest.version,
        state: 'discovered',
        declaredCapabilities: [...manifest.capabilities],
        declaredPermissions: [...manifest.permissions],
        grantedPermissions: [],
        lastError: null,
      }
      this.#records.set(manifest.id, record)
    }
    return record
  }

  #syncRegisteredExtensions() {
    for (const manifest of this.#registry.list()) {
      this.#ensureRecord(manifest)
    }
  }

  #getInstalledOrEnabledManifests(excludeId) {
    const result = []
    for (const manifest of this.#registry.list()) {
      if (manifest.id === excludeId) continue
      const record = this.#records.get(manifest.id)
      if (record && (record.state === 'installed' || record.state === 'enabled' || record.state === 'disabled')) {
        result.push(manifest)
      }
    }
    return result
  }

  #assertActionAllowed(record, action) {
    const allowed = ALLOWED_LIFECYCLE_ACTIONS[action]
    if (!allowed || !allowed.includes(record.state)) {
      throw new Error(`Invalid extension lifecycle transition: cannot "${action}" extension "${record.id}" from state "${record.state}"`)
    }
  }

  #setFailed(record, error) {
    record.state = 'failed'
    record.lastError = sanitizeErrorMessage(error)
    this.#emit(record)
  }

  #runCleanupSafely(id) {
    if (!this.#hooks.onCleanup) return
    try {
      this.#hooks.onCleanup(id)
    } catch {
      // Cleanup errors must never leave the lifecycle manager inconsistent.
    }
  }

  #emit(record) {
    const snapshot = makeSnapshot(record)
    this.#notificationQueue.push(snapshot)
    if (this.#notifying) return snapshot
    this.#notifying = true
    try {
      while (this.#notificationQueue.length) {
        const next = this.#notificationQueue.shift()
        for (const listener of [...this.#listeners]) {
          try {
            listener(next)
          } catch {
            // Listener failures must not corrupt lifecycle state.
          }
        }
      }
    } finally {
      this.#notifying = false
    }
    return snapshot
  }
}

module.exports = {
  ALLOWED_LIFECYCLE_ACTIONS,
  EXTENSION_LIFECYCLE_STATES,
  ExtensionLifecycleManager,
}
