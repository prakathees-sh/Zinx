/* global module */
const { createMusicSourceError } = module.require('./contract.cjs')
const { MusicSourceLifecycleManager } = module.require('./lifecycle.cjs')
const { MusicSourceRegistry } = module.require('./registry.cjs')

function makeDescriptor(source, snapshot) {
  return Object.freeze({
    id: source.id,
    name: source.name,
    kind: source.kind,
    capabilities: source.capabilities,
    status: snapshot.status,
    error: snapshot.error,
  })
}

function createMusicSourceRuntime() {
  const registry = new MusicSourceRegistry()
  const lifecycle = new MusicSourceLifecycleManager(registry)
  let version = 0

  lifecycle.subscribe(() => {
    version += 1
  })

  function getVersion() {
    return version
  }

  function registerSource(source) {
    const registered = registry.register(source)
    const snapshot = lifecycle.getStatus(registered.id)
    return makeDescriptor(registered, snapshot)
  }

  function getSource(id) {
    const source = registry.get(id)
    if (!source) return undefined
    return makeDescriptor(source, lifecycle.getStatus(id))
  }

  function hasSource(id) {
    return registry.has(id)
  }

  function listSources() {
    return Object.freeze(
      registry.list().map((source) => makeDescriptor(source, lifecycle.getStatus(source.id))),
    )
  }

  function getSourceStatus(id) {
    return lifecycle.getStatus(id)
  }

  function listSourceStatuses() {
    return lifecycle.listStatuses()
  }

  function setSourceStatus(id, nextStatus, error) {
    const current = lifecycle.getStatus(id)
    if (!current) throw new RangeError(`Unknown music source: ${id}`)
    if (current.status === nextStatus) {
      if (nextStatus !== 'failed') return current
      if (current.error && error && current.error.code === error.code && current.error.retryable === error.retryable) {
        return current
      }
      // Transition through loading to update a failed error deterministically.
      lifecycle.transition(id, 'loading')
    }
    return lifecycle.transition(id, nextStatus, nextStatus === 'failed' ? error : undefined)
  }

  function markSourceFailed(id, code = 'unknown', retryable) {
    const error = createMusicSourceError(code, retryable)
    return setSourceStatus(id, 'failed', error)
  }

  function syncLocalSourceStatus(id, { loadState, trackCount = 0, folderStatuses = [] }) {
    if (!registry.has(id)) return undefined
    if (loadState === 'loading') {
      return setSourceStatus(id, 'loading')
    }
    if (loadState === 'failed') {
      return markSourceFailed(id, 'unavailable', true)
    }
    const allUnavailable = folderStatuses.length > 0 && folderStatuses.every((folder) => folder.status === 'unavailable')
    if (allUnavailable && trackCount === 0) {
      return setSourceStatus(id, 'unavailable')
    }
    return setSourceStatus(id, 'available')
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') throw new TypeError('Music source runtime listener must be a function')
    return lifecycle.subscribe((snapshot) => {
      listener(Object.freeze({
        version,
        snapshot,
        sources: listSources(),
      }))
    })
  }

  return Object.freeze({
    registry,
    lifecycle,
    getVersion,
    registerSource,
    getSource,
    hasSource,
    listSources,
    getSourceStatus,
    listSourceStatuses,
    setSourceStatus,
    markSourceFailed,
    syncLocalSourceStatus,
    subscribe,
  })
}

module.exports = { createMusicSourceRuntime }
