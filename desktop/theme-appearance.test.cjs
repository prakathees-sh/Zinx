const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const {
  DEFAULT_APPEARANCE_PREFERENCES,
  DEFAULT_BRAND_ACCENT,
  DEFAULT_THEME_ID,
  adaptAccentForColorScheme,
  getThemeDefinition,
  isValidHexColor,
  listThemes,
  normalizeHexColor,
  registerTheme,
  resolveAccent,
  resolveAppearance,
  resolveTheme,
  sanitizeAppearancePreferences,
  validateAppearancePreferences,
} = require('../src/ui/theme/themes.cjs')
const {
  APPEARANCE_STORAGE_KEY,
  loadAppearanceFromStorage,
  saveAppearanceToStorage,
} = require('../src/ui/theme/appearanceStorage.cjs')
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

test('M9.1: default theme preserves ZINX dark obsidian identity and violet brand accent', () => {
  assert.equal(DEFAULT_THEME_ID, 'dark')
  assert.equal(DEFAULT_BRAND_ACCENT, '#8e7cf6')

  const defaultResolved = resolveAppearance()
  assert.equal(defaultResolved.themeId, 'dark')
  assert.equal(defaultResolved.colorScheme, 'dark')
  assert.equal(defaultResolved.accent.accent, '#8e7cf6')
  assert.equal(defaultResolved.accent.source, 'brand')
  assert.equal(defaultResolved.cssVariables['--surface-bg'], '#0e0f13')
  assert.equal(defaultResolved.cssVariables['--brand-purple'], '#8e7cf6')
})

test('M9.1: theme resolution supports dark, light, system, and unknown fallback', () => {
  assert.equal(resolveTheme({ themeId: 'dark' }).themeId, 'dark')
  assert.equal(resolveTheme({ themeId: 'light' }).themeId, 'light')
  assert.equal(resolveTheme({ themeId: 'light' }).colorScheme, 'light')
  assert.equal(resolveTheme({ themeId: 'system', systemPrefersDark: true }).themeId, 'dark')
  assert.equal(resolveTheme({ themeId: 'system', systemPrefersDark: false }).themeId, 'light')
  assert.equal(resolveTheme({ themeId: 'nonexistent-theme' }).themeId, 'dark')

  const light = resolveAppearance({ preferences: { themeId: 'light' } })
  assert.equal(light.colorScheme, 'light')
  assert.equal(light.cssVariables['--surface-bg'], '#f4f5f8')
  assert.notEqual(light.cssVariables['--chrome-highlight'], '#f2f3f6')
})

test('M9.1: theme registry supports future themes without modifying consumers', () => {
  const registered = registerTheme({
    id: 'midnight-test',
    name: 'Midnight Test',
    colorScheme: 'dark',
    tokens: {
      '--surface-bg': '#07080f',
      '--chrome-highlight': '#f5f6ff',
    },
  })
  assert.equal(registered.id, 'midnight-test')
  assert.equal(getThemeDefinition('midnight-test').tokens['--surface-bg'], '#07080f')
  assert.ok(listThemes().some((theme) => theme.id === 'midnight-test'))

  const resolved = resolveTheme({ themeId: 'midnight-test' })
  assert.equal(resolved.themeId, 'midnight-test')
  assert.equal(resolved.colorScheme, 'dark')

  assert.throws(() => registerTheme({ id: '', colorScheme: 'dark', tokens: {} }), TypeError)
  assert.throws(() => registerTheme({ id: 'bad', colorScheme: 'neon', tokens: {} }), TypeError)
})

test('M9.2: hex colour normalization and invalid colour handling are strict', () => {
  assert.equal(isValidHexColor('#8e7cf6'), true)
  assert.equal(isValidHexColor('#ABC'), true)
  assert.equal(normalizeHexColor('  #AbC  '), '#aabbcc')
  assert.equal(normalizeHexColor('#8E7CF6'), '#8e7cf6')

  const invalids = ['', '#12', '#12345', '#1234567', '#zzzzzz', 'red', 'rgb(0,0,0)', 'javascript:alert(1)', null, undefined, 42]
  for (const invalid of invalids) {
    assert.equal(isValidHexColor(invalid), false, `Expected invalid: ${String(invalid)}`)
    assert.equal(normalizeHexColor(invalid), null, `Expected null normalization: ${String(invalid)}`)
  }
})

test('M9.2: accent precedence enforces custom > brand > artwork > default violet', () => {
  // Custom wins over artwork when valid
  const custom = resolveAccent({
    accentMode: 'custom',
    customAccent: '#5cb8d6',
    artworkAccent: '#d97895',
    colorScheme: 'dark',
  })
  assert.equal(custom.source, 'custom')
  assert.equal(custom.rawAccent, '#5cb8d6')

  // Brand mode always uses violet even when artwork and custom exist
  const brand = resolveAccent({
    accentMode: 'brand',
    customAccent: '#5cb8d6',
    artworkAccent: '#d97895',
    colorScheme: 'dark',
  })
  assert.equal(brand.source, 'brand')
  assert.equal(brand.accent, DEFAULT_BRAND_ACCENT)

  // Artwork mode uses valid artwork accent
  const artwork = resolveAccent({
    accentMode: 'artwork',
    customAccent: '#5cb8d6',
    artworkAccent: '#56be95',
    colorScheme: 'dark',
  })
  assert.equal(artwork.source, 'artwork')
  assert.equal(artwork.rawAccent, '#56be95')

  // Artwork mode falls back to brand violet when no artwork exists
  const fallbackBrand = resolveAccent({
    accentMode: 'artwork',
    customAccent: null,
    artworkAccent: null,
    colorScheme: 'dark',
  })
  assert.equal(fallbackBrand.source, 'brand')
  assert.equal(fallbackBrand.accent, DEFAULT_BRAND_ACCENT)

  // Custom mode with invalid/missing color falls back gracefully to artwork/brand
  const customInvalidFallback = resolveAccent({
    accentMode: 'custom',
    customAccent: 'not-a-color',
    artworkAccent: '#56be95',
    colorScheme: 'dark',
  })
  assert.equal(customInvalidFallback.source, 'artwork')
  assert.equal(customInvalidFallback.rawAccent, '#56be95')

  // Light theme adapts bright accents to darker readable variants
  const adaptedLight = adaptAccentForColorScheme('#b4bac8', 'light')
  assert.match(adaptedLight, /^#[0-9a-f]{6}$/)
  assert.notEqual(adaptedLight, '#b4bac8')
})

test('M9.2: appearance resolution handles artwork accent inputs, adaptation, and custom override', () => {
  const normalizedArtwork = resolveAppearance({
    preferences: { themeId: 'dark', accentMode: 'artwork' },
    artworkAccent: ' #5C98E0 ',
  })
  assert.equal(normalizedArtwork.accent.source, 'artwork')
  assert.equal(normalizedArtwork.accent.rawAccent, '#5c98e0')
  assert.match(normalizedArtwork.accent.accent, /^#[0-9a-f]{6}$/)
  assert.match(normalizedArtwork.cssVariables['--accent-soft'], /^rgba\(/)
  assert.match(normalizedArtwork.cssVariables['--accent-edge'], /^rgba\(/)

  const invalidArtworkFallback = resolveAppearance({
    preferences: { themeId: 'dark', accentMode: 'artwork' },
    artworkAccent: 'not-a-hex-color',
  })
  assert.equal(invalidArtworkFallback.accent.source, 'brand')
  assert.equal(invalidArtworkFallback.accent.accent, DEFAULT_BRAND_ACCENT)

  const lightArtwork = resolveAppearance({
    preferences: { themeId: 'light', accentMode: 'artwork' },
    artworkAccent: '#a8b8e8',
  })
  assert.equal(lightArtwork.accent.source, 'artwork')
  assert.equal(lightArtwork.accent.rawAccent, '#a8b8e8')
  assert.notEqual(lightArtwork.accent.accent, '#a8b8e8')

  const resolvedCustomOverride = resolveAppearance({
    preferences: { themeId: 'dark', accentMode: 'custom', customAccent: '#d9a55b' },
    artworkAccent: '#5c98e0',
  })
  assert.equal(resolvedCustomOverride.accent.source, 'custom')
  assert.equal(resolvedCustomOverride.accent.rawAccent, '#d9a55b')
})

test('M9.2: appearance storage persists, restores, and recovers from corrupt payloads', () => {
  const storage = createMemoryStorage()
  assert.deepEqual(loadAppearanceFromStorage(storage), DEFAULT_APPEARANCE_PREFERENCES)

  saveAppearanceToStorage(storage, {
    themeId: 'light',
    accentMode: 'custom',
    customAccent: '#5CB8D6',
    reduceMotion: 'on',
    ambientGlow: false,
  })

  const restored = loadAppearanceFromStorage(storage)
  assert.deepEqual(restored, {
    themeId: 'light',
    accentMode: 'custom',
    customAccent: '#5cb8d6',
    reduceMotion: 'on',
    ambientGlow: false,
  })

  // Corrupt JSON falls back to defaults
  const corruptStorage = createMemoryStorage({ [APPEARANCE_STORAGE_KEY]: '{not valid json' })
  assert.deepEqual(loadAppearanceFromStorage(corruptStorage), DEFAULT_APPEARANCE_PREFERENCES)

  // Invalid fields get sanitized cleanly
  const dirty = sanitizeAppearancePreferences({
    themeId: 'invalid',
    accentMode: 'weird',
    customAccent: 'blue',
    reduceMotion: 'fast',
    ambientGlow: 'yes',
  })
  assert.deepEqual(dirty, DEFAULT_APPEARANCE_PREFERENCES)
})

test('M9.1 & M9.2: Store v2 and IPC security validator accept valid appearance and reject invalid payloads', () => {
  const validAppearance = {
    themeId: 'light',
    accentMode: 'custom',
    customAccent: '#8e7cf6',
    reduceMotion: 'system',
    ambientGlow: true,
  }
  assert.equal(validateAppearancePreferences(validAppearance), true)
  assert.equal(validateAppearancePreferences({ customAccent: 'not-hex' }), false)
  assert.equal(validateAppearancePreferences({ themeId: 'unknown-theme' }), false)
  assert.equal(validateAppearancePreferences({ extraKey: true }), false)

  assert.doesNotThrow(() => validatePreferences({ appearance: validAppearance }))
  assert.throws(() => validatePreferences({ appearance: { customAccent: 'bad' } }))

  const defaults = { volume: 68, muted: false, shuffle: false, repeat: 0, currentTrackId: null, position: 0 }
  const migrated = migrateStore({
    version: 2,
    folders: [],
    tracks: [],
    playlists: [],
    likedTracks: [],
    recentHistory: [],
    preferences: { ...defaults, appearance: validAppearance },
  }, defaults)
  assert.equal(migrated.recovered, false)
  assert.deepEqual(migrated.preferences.appearance, validAppearance)
})

test('M9.1 & M9.2: UI tokens, reduced-motion, ambient-glow, and popover accessibility contracts hold', () => {
  const tokens = fs.readFileSync(path.join(ROOT, 'src/ui/tokens.css'), 'utf8')
  const styles = fs.readFileSync(path.join(ROOT, 'src/ui/styles.css'), 'utf8')
  const popover = fs.readFileSync(path.join(ROOT, 'src/ui/components/AppearancePopover.tsx'), 'utf8')
  const topbar = fs.readFileSync(path.join(ROOT, 'src/ui/components/Topbar.tsx'), 'utf8')

  assert.match(tokens, /:root\[data-theme='light'\]/)
  assert.match(tokens, /:root\[data-reduce-motion='on'\]/)
  assert.match(styles, /:root\[data-theme-transitioning='true'\]/)
  assert.match(styles, /:root\[data-ambient-glow='false'\]/)
  assert.doesNotMatch(styles, /^:root\s*\{[\s\S]*--color-bg:\s*#101113/m)

  assert.match(popover, /role="dialog"/)
  assert.match(popover, /role="radiogroup"/)
  assert.match(popover, /role="switch"/)
  assert.match(popover, /event\.key === 'Escape'/)
  assert.match(popover, /\bmemo\(/)
  assert.doesNotMatch(popover, /require\(['"](node:|electron)/)

  assert.match(topbar, /aria-haspopup="dialog"/)
  assert.match(topbar, /aria-expanded=/)
})
