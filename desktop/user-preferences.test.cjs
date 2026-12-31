const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const {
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
} = require('../src/ui/preferences/userPreferences.cjs')
const {
  USER_PREFERENCES_STORAGE_KEY,
  loadUserPreferencesFromStorage,
  saveUserPreferencesToStorage,
} = require('../src/ui/preferences/userPreferencesStorage.cjs')
const { validatePreferences } = require('./security.cjs')
const { migrateStore } = require('./store.cjs')

const ROOT = path.join(__dirname, '..')

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial))
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null
    },
    setItem(key, value) {
      map.set(key, String(value))
    },
  }
}

test('M9.3: default user preferences are frozen, versioned, and valid', () => {
  assert.equal(Object.isFrozen(DEFAULT_USER_PREFERENCES), true)
  assert.equal(DEFAULT_USER_PREFERENCES.version, USER_PREFERENCES_VERSION)
  assert.equal(DEFAULT_USER_PREFERENCES.defaultLandingPage, 'Home')
  assert.equal(DEFAULT_USER_PREFERENCES.defaultLibraryFilter, 'All')
  assert.equal(DEFAULT_USER_PREFERENCES.defaultLibrarySort, 'Recently added')
  assert.equal(DEFAULT_USER_PREFERENCES.restoreLastTrack, true)
  assert.equal(DEFAULT_USER_PREFERENCES.defaultCrossfadeSeconds, 0)
  assert.equal(DEFAULT_USER_PREFERENCES.sidebarCollapsedByDefault, false)
  assert.equal(DEFAULT_USER_PREFERENCES.openNowPlayingOnPlay, false)
  assert.equal(validateUserPreferences({ ...DEFAULT_USER_PREFERENCES }), true)
})

test('M9.3: sanitizeUserPreferences clamps/falls back invalid values cleanly', () => {
  const sanitized = sanitizeUserPreferences({
    version: 99,
    defaultLandingPage: 'Settings',
    defaultLibraryFilter: 'Podcasts',
    defaultLibrarySort: 'Random',
    restoreLastTrack: 'yes',
    defaultCrossfadeSeconds: 4.6,
    sidebarCollapsedByDefault: 1,
    openNowPlayingOnPlay: true,
    extraKey: 'ignored',
  })

  assert.deepEqual(sanitized, {
    ...DEFAULT_USER_PREFERENCES,
    defaultCrossfadeSeconds: 5,
    openNowPlayingOnPlay: true,
  })

  assert.equal(
    sanitizeUserPreferences({ defaultCrossfadeSeconds: MAX_CROSSFADE_SECONDS + 1 }).defaultCrossfadeSeconds,
    DEFAULT_USER_PREFERENCES.defaultCrossfadeSeconds,
  )
  assert.equal(
    sanitizeUserPreferences({ defaultCrossfadeSeconds: MIN_CROSSFADE_SECONDS - 1 }).defaultCrossfadeSeconds,
    DEFAULT_USER_PREFERENCES.defaultCrossfadeSeconds,
  )
  assert.deepEqual(sanitizeUserPreferences(null), DEFAULT_USER_PREFERENCES)
  assert.deepEqual(sanitizeUserPreferences([]), DEFAULT_USER_PREFERENCES)
})

test('M9.3: migrateUserPreferences upgrades unversioned v0 payloads', () => {
  const migrated = migrateUserPreferences({
    landingPage: 'Your Library',
    defaultLibraryFilter: 'Liked',
    defaultCrossfadeSeconds: 6,
  })

  assert.equal(migrated.version, USER_PREFERENCES_VERSION)
  assert.equal(migrated.defaultLandingPage, 'Your Library')
  assert.equal(migrated.defaultLibraryFilter, 'Liked')
  assert.equal(migrated.defaultCrossfadeSeconds, 6)
  assert.deepEqual(migrateUserPreferences('invalid'), DEFAULT_USER_PREFERENCES)
})

test('M9.3: validateUserPreferences strictly rejects unknown keys and bad types', () => {
  assert.equal(validateUserPreferences({}), true)
  assert.equal(validateUserPreferences({
    version: USER_PREFERENCES_VERSION,
    defaultLandingPage: LANDING_PAGES[1],
    defaultLibraryFilter: LIBRARY_FILTERS[2],
    defaultLibrarySort: LIBRARY_SORT_MODES[3],
    restoreLastTrack: false,
    defaultCrossfadeSeconds: 8,
    sidebarCollapsedByDefault: true,
    openNowPlayingOnPlay: true,
  }), true)

  assert.equal(validateUserPreferences(null), false)
  assert.equal(validateUserPreferences([]), false)
  assert.equal(validateUserPreferences({ unknown: true }), false)
  assert.equal(validateUserPreferences({ version: 2 }), false)
  assert.equal(validateUserPreferences({ defaultLandingPage: 'Albums' }), false)
  assert.equal(validateUserPreferences({ defaultLibraryFilter: 'Folders' }), false)
  assert.equal(validateUserPreferences({ defaultLibrarySort: 'Duration' }), false)
  assert.equal(validateUserPreferences({ restoreLastTrack: 'true' }), false)
  assert.equal(validateUserPreferences({ defaultCrossfadeSeconds: 2.5 }), false)
  assert.equal(validateUserPreferences({ defaultCrossfadeSeconds: 99 }), false)
  assert.equal(validateUserPreferences({ defaultCrossfadeSeconds: -1 }), false)
  assert.equal(validateUserPreferences({ sidebarCollapsedByDefault: 0 }), false)
  assert.equal(validateUserPreferences({ openNowPlayingOnPlay: null }), false)
})

test('M9.3: resolveInitialRoute maps landing page and library filter accurately', () => {
  assert.deepEqual(resolveInitialRoute({ defaultLandingPage: 'Home' }), { page: 'Home' })
  assert.deepEqual(resolveInitialRoute({ defaultLandingPage: 'Search' }), { page: 'Search', query: '' })
  assert.deepEqual(
    resolveInitialRoute({ defaultLandingPage: 'Your Library', defaultLibraryFilter: 'Albums' }),
    { page: 'Your Library', filter: 'Albums' },
  )
  assert.deepEqual(resolveInitialRoute({ defaultLandingPage: 'Invalid' }), { page: 'Home' })
})

test('M9.3: userPreferencesStorage persists, migrates, and recovers from corrupt JSON', () => {
  const storage = createMemoryStorage()
  assert.deepEqual(loadUserPreferencesFromStorage(storage), DEFAULT_USER_PREFERENCES)

  const saved = saveUserPreferencesToStorage(storage, {
    defaultLandingPage: 'Search',
    defaultCrossfadeSeconds: 4,
    openNowPlayingOnPlay: true,
  })
  assert.equal(saved.defaultLandingPage, 'Search')
  assert.equal(saved.defaultCrossfadeSeconds, 4)
  assert.equal(saved.openNowPlayingOnPlay, true)
  assert.deepEqual(loadUserPreferencesFromStorage(storage), saved)

  const legacyStorage = createMemoryStorage({
    [USER_PREFERENCES_STORAGE_KEY]: JSON.stringify({ landingPage: 'Search', defaultLibrarySort: 'Alphabetical' }),
  })
  const migrated = loadUserPreferencesFromStorage(legacyStorage)
  assert.equal(migrated.version, USER_PREFERENCES_VERSION)
  assert.equal(migrated.defaultLandingPage, 'Search')
  assert.equal(migrated.defaultLibrarySort, 'Alphabetical')

  const corruptStorage = createMemoryStorage({
    [USER_PREFERENCES_STORAGE_KEY]: '{not-json',
  })
  assert.deepEqual(loadUserPreferencesFromStorage(corruptStorage), DEFAULT_USER_PREFERENCES)
  assert.deepEqual(loadUserPreferencesFromStorage(null), DEFAULT_USER_PREFERENCES)
})

test('M9.3: Store v2 and IPC security validator accept valid userPreferences and reject invalid payloads', () => {
  const validPayload = {
    userPreferences: {
      ...DEFAULT_USER_PREFERENCES,
      defaultLandingPage: 'Your Library',
      defaultLibraryFilter: 'Playlists',
      defaultCrossfadeSeconds: 3,
      sidebarCollapsedByDefault: true,
    },
  }
  assert.deepEqual(validatePreferences(validPayload), validPayload)

  assert.throws(() => validatePreferences({
    userPreferences: { defaultCrossfadeSeconds: 100 },
  }))
  assert.throws(() => validatePreferences({
    userPreferences: { injected: true },
  }))

  const defaults = { volume: 80, muted: false, shuffle: false, repeat: 0, currentTrackId: null, position: 0 }
  const migrated = migrateStore({
    version: 2,
    folders: [],
    tracks: [],
    playlists: [],
    likedTracks: [],
    recentHistory: [],
    preferences: { ...defaults, userPreferences: validPayload.userPreferences },
  }, defaults)
  assert.equal(migrated.recovered, false)
  assert.deepEqual(migrated.preferences.userPreferences, validPayload.userPreferences)
})

test('M9.3: Preferences tab CSS classes and accessibility attributes are present', () => {
  const css = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8')
  const popover = fs.readFileSync(path.join(ROOT, 'src/ui/components/AppearancePopover.tsx'), 'utf8')

  for (const selector of ['.appearance-tabpanel', '.appearance-select-row', '.appearance-select', '.appearance-range']) {
    assert.ok(css.includes(selector), `Expected ${selector} in styles.css`)
  }
  assert.ok(popover.includes('role="tablist"'))
  assert.ok(popover.includes('role="tabpanel"'))
  assert.ok(popover.includes('Reset preferences'))
})
