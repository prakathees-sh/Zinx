/* global module */
const { isMusicSourceAvailabilityStatus, isMusicSourceError } = module.require('./contract.cjs')

const ALLOWED_TRANSITIONS = Object.freeze({
  loading: Object.freeze(['available', 'unavailable', 'failed']),
  available: Object.freeze(['loading', 'unavailable', 'failed']),
  unavailable: Object.freeze(['loading', 'available', 'failed']),
  failed: Object.freeze(['loading', 'available', 'unavailable']),
})

function copyError(error) {
  return error ? Object.freeze({ code: error.code, message: error.message, retryable: error.retryable }) : null
}

function makeSnapshot(sourceId, state) {
  return Object.freeze({ sourceId, status: state.status, error: copyError(state.error) })
}

class MusicSourceLifecycleManager {
  #registry
  #states
  #listeners
  #notificationQueue
  #notifying

  constructor(registry) {
    if (!registry || typeof registry.get !== 'function' || typeof registry.list !== 'function') throw new TypeError('A music source registry is required')
    this.#registry = registry
    this.#states = new Map()
    this.#listeners = new Set()
    this.#notificationQueue = []
    this.#notifying = false
    this.#syncRegisteredSources()
  }

  getStatus(sourceId) {
    const source = this.#registry.get(sourceId)
    if (!source) return undefined
    this.#syncRegisteredSources()
    const state = this.#states.get(sourceId)
    return state ? makeSnapshot(sourceId, state) : undefined
  }

  listStatuses() {
    this.#syncRegisteredSources()
    return Object.freeze(this.#registry.list().map((source) => makeSnapshot(source.id, this.#states.get(source.id))))
  }

  transition(sourceId, nextStatus, error) {
    const source = this.#registry.get(sourceId)
    if (!source) throw new RangeError(`Unknown music source: ${sourceId}`)
    if (!isMusicSourceAvailabilityStatus(nextStatus)) throw new TypeError('Invalid music source availability status')
    this.#syncRegisteredSources()

    const current = this.#states.get(sourceId)
    if (!ALLOWED_TRANSITIONS[current.status].includes(nextStatus)) {
      throw new Error(`Invalid music source transition: ${current.status} -> ${nextStatus}`)
    }

    if (nextStatus === 'failed' && !isMusicSourceError(error)) throw new TypeError('Failed status requires a valid music source error')
    if (nextStatus !== 'failed' && error !== undefined) throw new TypeError('Only failed status can include a music source error')

    const next = { status: nextStatus, error: nextStatus === 'failed' ? copyError(error) : null }
    this.#states.set(sourceId, next)
    const snapshot = makeSnapshot(sourceId, next)
    this.#notify(snapshot)
    return snapshot
  }

  subscribe(listener) {
    if (typeof listener !== 'function') throw new TypeError('Music source status listener must be a function')
    this.#listeners.add(listener)
    let subscribed = true
    return () => {
      if (!subscribed) return
      subscribed = false
      this.#listeners.delete(listener)
    }
  }

  #syncRegisteredSources() {
    for (const source of this.#registry.list()) {
      if (!this.#states.has(source.id)) {
        this.#states.set(source.id, {
          status: source.availability.status,
          error: copyError(source.availability.error),
        })
      }
    }
  }

  #notify(snapshot) {
    this.#notificationQueue.push(snapshot)
    if (this.#notifying) return
    this.#notifying = true
    try {
      while (this.#notificationQueue.length) {
        const nextSnapshot = this.#notificationQueue.shift()
        const listeners = [...this.#listeners]
        for (const listener of listeners) {
          try { listener(nextSnapshot) } catch { /* Listener errors must not interrupt lifecycle updates. */ }
        }
      }
    } finally {
      this.#notifying = false
    }
  }
}

module.exports = { ALLOWED_TRANSITIONS, MusicSourceLifecycleManager }
