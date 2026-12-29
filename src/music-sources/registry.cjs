/* global module */
const { assertMusicSource } = module.require('./contract.cjs')

const SOURCE_ID_PATTERN = /^[a-z0-9][a-z0-9._-]*$/i

function assertSourceId(id) {
  if (typeof id !== 'string' || !SOURCE_ID_PATTERN.test(id)) throw new TypeError('Music source id must be a stable identifier')
}

class MusicSourceRegistry {
  #sources

  constructor() {
    this.#sources = new Map()
  }

  register(source) {
    const validSource = assertMusicSource(source)
    if (this.#sources.has(validSource.id)) throw new Error(`Music source is already registered: ${validSource.id}`)
    this.#sources.set(validSource.id, validSource)
    return validSource
  }

  get(id) {
    assertSourceId(id)
    return this.#sources.get(id)
  }

  has(id) {
    assertSourceId(id)
    return this.#sources.has(id)
  }

  list() {
    return [...this.#sources.values()]
  }
}

module.exports = { MusicSourceRegistry }
