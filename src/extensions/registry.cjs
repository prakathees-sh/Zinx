/* global module */
const {
  assertExtensionManifest,
  checkDependenciesAndConflicts,
  checkHostCompatibility,
  isValidExtensionId,
} = module.require('./manifest.cjs')

function assertExtensionId(id) {
  if (!isValidExtensionId(id)) {
    throw new TypeError(`Invalid extension id: ${String(id)}`)
  }
}

class ExtensionRegistry {
  #manifests
  #hostOptions

  constructor(hostOptions = {}) {
    this.#manifests = new Map()
    this.#hostOptions = {
      hostVersion: hostOptions.hostVersion,
      apiVersion: hostOptions.apiVersion,
    }
  }

  register(rawManifest) {
    const manifest = assertExtensionManifest(rawManifest)
    if (this.#manifests.has(manifest.id)) {
      throw new Error(`Extension is already registered: ${manifest.id}`)
    }
    const compat = checkHostCompatibility(manifest, this.#hostOptions)
    if (!compat.compatible) {
      throw new Error(`Extension "${manifest.id}" is incompatible: ${compat.errors.join('; ')}`)
    }
    this.#manifests.set(manifest.id, manifest)
    return manifest
  }

  get(id) {
    assertExtensionId(id)
    return this.#manifests.get(id)
  }

  has(id) {
    assertExtensionId(id)
    return this.#manifests.has(id)
  }

  list() {
    return Object.freeze([...this.#manifests.values()])
  }

  remove(id) {
    assertExtensionId(id)
    return this.#manifests.delete(id)
  }

  validateRelations(manifest) {
    const validManifest = assertExtensionManifest(manifest)
    return checkDependenciesAndConflicts(validManifest, [...this.#manifests.values()])
  }
}

module.exports = {
  ExtensionRegistry,
}
