/* global module */
const { ENTITY_TYPES, assertSourceEntityReference, isValidSourceId } = module.require('../library/sourceIdentity.cjs')

const MUSIC_SOURCE_AVAILABILITY_STATUSES = Object.freeze(['loading', 'available', 'unavailable', 'failed'])

const ERROR_MESSAGES = Object.freeze({
  unavailable: 'This music source is currently unavailable.',
  'authentication-required': 'Sign in to this music source to continue.',
  network: 'This music source could not be reached.',
  'rate-limited': 'This music source is temporarily busy. Try again later.',
  unknown: 'This music source request could not be completed.',
})

const DEFAULT_RETRYABLE = new Set(['network', 'rate-limited'])
const BROWSE_METHODS = Object.freeze({
  tracks: 'listTracks',
  albums: 'listAlbums',
  artists: 'listArtists',
  playlists: 'listPlaylists',
})

function isMusicSourceAvailabilityStatus(value) {
  return MUSIC_SOURCE_AVAILABILITY_STATUSES.includes(value)
}

function createMusicSourceError(code, retryable = DEFAULT_RETRYABLE.has(code)) {
  if (!Object.hasOwn(ERROR_MESSAGES, code)) throw new TypeError('Invalid music source error code')
  if (typeof retryable !== 'boolean') throw new TypeError('Music source retryable must be a boolean')
  return Object.freeze({ code, message: ERROR_MESSAGES[code], retryable })
}

function isMusicSourceError(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const keys = Object.keys(value).sort()
  if (keys.join(',') !== 'code,message,retryable') return false
  return Object.hasOwn(ERROR_MESSAGES, value.code) && value.message === ERROR_MESSAGES[value.code] && typeof value.retryable === 'boolean'
}

function assertMusicSource(source) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) throw new TypeError('Music source must be an object')
  if (!isValidSourceId(source.id)) throw new TypeError('Music source id must be a stable identifier')
  if (typeof source.name !== 'string' || !source.name.trim()) throw new TypeError('Music source name is required')
  if (!['local', 'authorized-service'].includes(source.kind)) throw new TypeError('Invalid music source kind')
  if (!source.capabilities || typeof source.capabilities !== 'object') throw new TypeError('Music source capabilities are required')

  const { browse, canSearch } = source.capabilities
  if (!browse || typeof browse !== 'object' || typeof canSearch !== 'boolean') throw new TypeError('Invalid music source capabilities')
  if (Object.keys(source.capabilities).sort().join(',') !== 'browse,canSearch') throw new TypeError('Music source declares an unsupported capability')
  if (Object.keys(browse).sort().join(',') !== 'albums,artists,playlists,tracks') throw new TypeError('Music source must declare each browse capability')
  if (source.getPlayableUrl !== undefined || source.canPlay !== undefined || source.canManagePlaylists !== undefined) throw new TypeError('Playback URLs and playlist mutation are not part of this source contract')
  for (const [entity, method] of Object.entries(BROWSE_METHODS)) {
    if (typeof browse[entity] !== 'boolean') throw new TypeError(`Browse capability for ${entity} must be a boolean`)
    if (browse[entity] !== (typeof source[method] === 'function')) throw new TypeError(`${method} must match the ${entity} browse capability`)
  }
  if (canSearch !== (typeof source.search === 'function')) throw new TypeError('search must match the canSearch capability')

  const availability = source.availability
  if (!availability || typeof availability !== 'object' || !isMusicSourceAvailabilityStatus(availability.status)) throw new TypeError('Invalid music source availability')
  if (availability.error !== undefined && !isMusicSourceError(availability.error)) throw new TypeError('Music source availability error must be user-safe')
  if (availability.status === 'failed' && !availability.error) throw new TypeError('Failed music sources must provide a user-safe error')
  return source
}

function assertSourceEntities(source, entityType, entities) {
  if (!source || !isValidSourceId(source.id)) throw new TypeError('A valid music source is required')
  if (!ENTITY_TYPES.includes(entityType)) throw new TypeError('Invalid source entity type')
  if (!Array.isArray(entities)) throw new TypeError('Music source entities must be an array')
  const ids = new Set()
  for (const entity of entities) {
    try { assertSourceEntityReference({ entityType, sourceId: source.id, id: entity?.id }) }
    catch { throw new TypeError(`Every source ${entityType} must have a valid id`) }
    if (entityType === 'track' && entity.sourceId !== source.id) throw new TypeError('Track sourceId must match its music source')
    if (ids.has(entity.id)) throw new TypeError(`${entityType} ids must be unique within a music source`)
    ids.add(entity.id)
  }
  return entities
}

function assertSourceTracks(source, tracks) {
  return assertSourceEntities(source, 'track', tracks)
}

module.exports = {
  MUSIC_SOURCE_AVAILABILITY_STATUSES,
  assertMusicSource,
  assertSourceEntities,
  assertSourceTracks,
  createMusicSourceError,
  isMusicSourceAvailabilityStatus,
  isMusicSourceError,
}
