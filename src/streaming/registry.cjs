/* global module */
const { isValidSourceId } = module.require('../library/sourceIdentity.cjs')
const {
  assertStreamingProvider,
  evaluateProviderRegionAvailability,
  toMusicSourceAdapter,
} = module.require('./contract.cjs')

function assertProviderId(id) {
  if (!isValidSourceId(id)) {
    throw new TypeError(`Invalid streaming provider id: ${String(id)}`)
  }
}

class StreamingProviderRegistry {
  #providers

  constructor() {
    this.#providers = new Map()
  }

  register(provider) {
    const valid = assertStreamingProvider(provider)
    if (this.#providers.has(valid.id)) {
      throw new Error(`Streaming provider is already registered: ${valid.id}`)
    }
    this.#providers.set(valid.id, valid)
    return valid
  }

  get(id) {
    assertProviderId(id)
    return this.#providers.get(id)
  }

  has(id) {
    assertProviderId(id)
    return this.#providers.has(id)
  }

  list() {
    return Object.freeze([...this.#providers.values()])
  }

  remove(id) {
    assertProviderId(id)
    return this.#providers.delete(id)
  }

  evaluateAvailability(id, regionCode) {
    const provider = this.get(id)
    if (!provider) {
      throw new RangeError(`Unknown streaming provider: ${id}`)
    }
    return evaluateProviderRegionAvailability(provider, regionCode)
  }

  toMusicSources() {
    return Object.freeze([...this.#providers.values()].map(toMusicSourceAdapter))
  }
}

module.exports = {
  StreamingProviderRegistry,
}
