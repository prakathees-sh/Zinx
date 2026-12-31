/* global module */
/**
 * Platform-neutral ZINX core facade.
 *
 * Re-exports existing shared domain, identity, queue, search, grouping,
 * music-source, platform capability, diagnostics, and audio-config modules
 * without introducing Node.js, Electron, or browser DOM dependencies.
 */
const sourceIdentity = module.require('../library/sourceIdentity.cjs')
const rendererIdentity = module.require('../library/rendererIdentity.cjs')
const queue = module.require('../library/queue.cjs')
const search = module.require('../library/search.cjs')
const grouping = module.require('../library/grouping.cjs')
const libraryBrowse = module.require('../library/libraryBrowse.cjs')
const musicSourceContract = module.require('../music-sources/contract.cjs')
const musicSourceRegistry = module.require('../music-sources/registry.cjs')
const musicSourceLifecycle = module.require('../music-sources/lifecycle.cjs')
const musicSourceRuntime = module.require('../music-sources/runtime.cjs')
const localMusicSource = module.require('../music-sources/localSource.cjs')
const platformCapabilities = module.require('../platform/capabilities.cjs')
const errors = module.require('../diagnostics/errors.cjs')
const diagnostics = module.require('../diagnostics/diagnostics.cjs')
const equalizer = module.require('../player/equalizer.cjs')
const visualizer = module.require('../player/visualizer.cjs')

module.exports = Object.freeze({
  sourceIdentity,
  rendererIdentity,
  queue,
  search,
  grouping,
  libraryBrowse,
  musicSourceContract,
  musicSourceRegistry,
  musicSourceLifecycle,
  musicSourceRuntime,
  localMusicSource,
  platformCapabilities,
  errors,
  diagnostics,
  equalizer,
  visualizer,
})
