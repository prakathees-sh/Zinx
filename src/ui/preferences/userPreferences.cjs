/* global module */

const USER_PREFERENCES_VERSION = 1

const LANDING_PAGES = Object.freeze(['Home', 'Search', 'Your Library'])
const LIBRARY_FILTERS = Object.freeze(['All', 'Albums', 'Playlists', 'Artists', 'Liked'])
const LIBRARY_SORT_MODES = Object.freeze(['Recently added', 'Alphabetical', 'Release year', 'Track count'])
const MIN_CROSSFADE_SECONDS = 0
const MAX_CROSSFADE_SECONDS = 12

const DEFAULT_USER_PREFERENCES = Object.freeze({
  version: USER_PREFERENCES_VERSION,
  defaultLandingPage: 'Home',
  defaultLibraryFilter: 'All',
  defaultLibrarySort: 'Recently added',
  restoreLastTrack: true,
  defaultCrossfadeSeconds: 0,
  sidebarCollapsedByDefault: false,
  openNowPlayingOnPlay: false,
})

const USER_PREFERENCES_KEYS = new Set([
  'version',
  'defaultLandingPage',
  'defaultLibraryFilter',
  'defaultLibrarySort',
  'restoreLastTrack',
  'defaultCrossfadeSeconds',
  'sidebarCollapsedByDefault',
  'openNowPlayingOnPlay',
])

function isRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function isValidCrossfadeSeconds(value) {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_CROSSFADE_SECONDS &&
    value <= MAX_CROSSFADE_SECONDS
  )
}

/**
 * Migrates older or unversioned user preference payloads to the current schema.
 * Always returns a clean, validated preferences object.
 */
function migrateUserPreferences(raw) {
  if (!isRecord(raw)) {
    return { ...DEFAULT_USER_PREFERENCES }
  }
  const source = { ...raw }
  // Legacy unversioned payloads (v0) used landingPage instead of defaultLandingPage.
  if (source.version === undefined || source.version === 0) {
    if (source.defaultLandingPage === undefined && typeof source.landingPage === 'string') {
      source.defaultLandingPage = source.landingPage
    }
    source.version = USER_PREFERENCES_VERSION
  }
  return sanitizeUserPreferences(source)
}

function sanitizeUserPreferences(raw) {
  const result = { ...DEFAULT_USER_PREFERENCES }
  if (!isRecord(raw)) return result

  if (typeof raw.defaultLandingPage === 'string' && LANDING_PAGES.includes(raw.defaultLandingPage)) {
    result.defaultLandingPage = raw.defaultLandingPage
  }
  if (typeof raw.defaultLibraryFilter === 'string' && LIBRARY_FILTERS.includes(raw.defaultLibraryFilter)) {
    result.defaultLibraryFilter = raw.defaultLibraryFilter
  }
  if (typeof raw.defaultLibrarySort === 'string' && LIBRARY_SORT_MODES.includes(raw.defaultLibrarySort)) {
    result.defaultLibrarySort = raw.defaultLibrarySort
  }
  if (typeof raw.restoreLastTrack === 'boolean') {
    result.restoreLastTrack = raw.restoreLastTrack
  }
  if (typeof raw.defaultCrossfadeSeconds === 'number' && Number.isFinite(raw.defaultCrossfadeSeconds)) {
    const rounded = Math.round(raw.defaultCrossfadeSeconds)
    if (rounded >= MIN_CROSSFADE_SECONDS && rounded <= MAX_CROSSFADE_SECONDS) {
      result.defaultCrossfadeSeconds = rounded
    }
  }
  if (typeof raw.sidebarCollapsedByDefault === 'boolean') {
    result.sidebarCollapsedByDefault = raw.sidebarCollapsedByDefault
  }
  if (typeof raw.openNowPlayingOnPlay === 'boolean') {
    result.openNowPlayingOnPlay = raw.openNowPlayingOnPlay
  }

  result.version = USER_PREFERENCES_VERSION
  return result
}

function validateUserPreferences(value) {
  if (!isRecord(value)) return false
  if (Object.keys(value).some((key) => !USER_PREFERENCES_KEYS.has(key))) return false

  if ('version' in value && value.version !== USER_PREFERENCES_VERSION) return false
  if ('defaultLandingPage' in value && !LANDING_PAGES.includes(value.defaultLandingPage)) return false
  if ('defaultLibraryFilter' in value && !LIBRARY_FILTERS.includes(value.defaultLibraryFilter)) return false
  if ('defaultLibrarySort' in value && !LIBRARY_SORT_MODES.includes(value.defaultLibrarySort)) return false
  if ('restoreLastTrack' in value && typeof value.restoreLastTrack !== 'boolean') return false
  if ('defaultCrossfadeSeconds' in value && !isValidCrossfadeSeconds(value.defaultCrossfadeSeconds)) return false
  if ('sidebarCollapsedByDefault' in value && typeof value.sidebarCollapsedByDefault !== 'boolean') return false
  if ('openNowPlayingOnPlay' in value && typeof value.openNowPlayingOnPlay !== 'boolean') return false

  return true
}

function resolveInitialRoute(preferences) {
  const sanitized = sanitizeUserPreferences(preferences)
  if (sanitized.defaultLandingPage === 'Search') {
    return { page: 'Search', query: '' }
  }
  if (sanitized.defaultLandingPage === 'Your Library') {
    return { page: 'Your Library', filter: sanitized.defaultLibraryFilter }
  }
  return { page: 'Home' }
}

module.exports = {
  DEFAULT_USER_PREFERENCES,
  LANDING_PAGES,
  LIBRARY_FILTERS,
  LIBRARY_SORT_MODES,
  MAX_CROSSFADE_SECONDS,
  MIN_CROSSFADE_SECONDS,
  USER_PREFERENCES_VERSION,
  migrateUserPreferences,
  resolveInitialRoute,
  sanitizeUserPreferences,
  validateUserPreferences,
}
