/* global module */
const { StreamingProviderRegistry } = module.require('./registry.cjs')
const { createAudiusProviderAdapter } = module.require('./adapters/audius.cjs')
const { createDeezerProviderAdapter } = module.require('./adapters/deezer.cjs')
const { createSpotifyProviderAdapter } = module.require('./adapters/spotify.cjs')
const { createSearchCoordinator } = module.require('./search.cjs')

function createStreamingRuntime(options = {}) {
  const registry = new StreamingProviderRegistry()
  registry.register(createAudiusProviderAdapter(options.audius))
  registry.register(createDeezerProviderAdapter(options.deezer))
  registry.register(createSpotifyProviderAdapter(options.spotify))
  const search = createSearchCoordinator({ streamingRegistry: registry, ...options.search })
  return Object.freeze({ registry, search })
}

module.exports = { createStreamingRuntime }
