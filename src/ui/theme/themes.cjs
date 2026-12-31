/* global module */

const DEFAULT_THEME_ID = 'dark'
const DEFAULT_BRAND_ACCENT = '#8e7cf6'
const HEX_COLOR_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i

const THEME_MODES = Object.freeze(['dark', 'light', 'system'])
const ACCENT_MODES = Object.freeze(['artwork', 'brand', 'custom'])
const MOTION_MODES = Object.freeze(['system', 'on', 'off'])

const ACCENT_PRESETS = Object.freeze([
  Object.freeze({ id: 'violet', name: 'Violet', color: '#8e7cf6' }),
  Object.freeze({ id: 'silver', name: 'Silver', color: '#b4bac8' }),
  Object.freeze({ id: 'cyan', name: 'Glacier', color: '#5cb8d6' }),
  Object.freeze({ id: 'emerald', name: 'Emerald', color: '#56be95' }),
  Object.freeze({ id: 'amber', name: 'Amber', color: '#d9a55b' }),
  Object.freeze({ id: 'rose', name: 'Rose', color: '#d97895' }),
])

const BUILT_IN_THEMES = [
  Object.freeze({
    id: 'dark',
    name: 'Obsidian',
    description: 'Obsidian charcoal surfaces with brushed silver chrome.',
    colorScheme: 'dark',
    tokens: Object.freeze({
      '--surface-void': '#090a0d',
      '--surface-bg': '#0e0f13',
      '--surface-sidebar': '#121318',
      '--surface-panel': '#14161c',
      '--surface-card': '#181a21',
      '--surface-raised': '#20232b',
      '--surface-dock': 'rgba(16, 17, 22, 0.90)',
      '--surface-hover': 'rgba(255, 255, 255, 0.045)',
      '--surface-active': 'rgba(255, 255, 255, 0.075)',
      '--chrome-highlight': '#f2f3f6',
      '--chrome-primary': '#d8dae1',
      '--chrome-mid': '#a7acb8',
      '--chrome-muted': '#8d92a2',
      '--chrome-subtle': '#7b8090',
      '--chrome-hairline': 'rgba(218, 224, 236, 0.075)',
      '--chrome-border': 'rgba(218, 224, 236, 0.12)',
      '--chrome-border-strong': 'rgba(230, 234, 244, 0.22)',
      '--chrome-button': 'linear-gradient(160deg, #f1f2f5 0%, #cdd0d8 58%, #aeb2be 100%)',
      '--chrome-button-hover': 'linear-gradient(160deg, #ffffff 0%, #e1e3e9 58%, #c6c9d3 100%)',
      '--status-danger-text': '#f3beb8',
      '--status-danger-bg': 'rgba(146, 48, 44, 0.15)',
      '--status-danger-border': 'rgba(226, 114, 106, 0.28)',
      '--status-warn-text': '#e8c3a5',
      '--shadow-art': '0 18px 40px rgba(0, 0, 0, 0.48), 0 0 0 1px rgba(230, 234, 244, 0.12)',
      '--shadow-panel': '-16px 0 44px rgba(0, 0, 0, 0.42)',
      '--shadow-dock': '0 -14px 36px rgba(0, 0, 0, 0.34)',
      '--shadow-control': '0 6px 18px rgba(0, 0, 0, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.55)',
      '--scrollbar-thumb': 'rgba(218, 224, 236, 0.18)',
    }),
  }),
  Object.freeze({
    id: 'light',
    name: 'Alabaster',
    description: 'Clean alabaster surfaces with graphite ink and subtle chrome.',
    colorScheme: 'light',
    tokens: Object.freeze({
      '--surface-void': '#e6e8ee',
      '--surface-bg': '#f4f5f8',
      '--surface-sidebar': '#eceef3',
      '--surface-panel': '#f8f9fc',
      '--surface-card': '#ffffff',
      '--surface-raised': '#e8ebf2',
      '--surface-dock': 'rgba(248, 249, 252, 0.94)',
      '--surface-hover': 'rgba(20, 22, 28, 0.045)',
      '--surface-active': 'rgba(20, 22, 28, 0.08)',
      '--chrome-highlight': '#14161c',
      '--chrome-primary': '#262a34',
      '--chrome-mid': '#4e5362',
      '--chrome-muted': '#676d7c',
      '--chrome-subtle': '#7e8494',
      '--chrome-hairline': 'rgba(20, 22, 28, 0.085)',
      '--chrome-border': 'rgba(20, 22, 28, 0.14)',
      '--chrome-border-strong': 'rgba(20, 22, 28, 0.24)',
      '--chrome-button': 'linear-gradient(160deg, #2b2f3a 0%, #1c1f27 100%)',
      '--chrome-button-hover': 'linear-gradient(160deg, #3a3f4d 0%, #242833 100%)',
      '--status-danger-text': '#9e2a25',
      '--status-danger-bg': 'rgba(186, 56, 50, 0.1)',
      '--status-danger-border': 'rgba(186, 56, 50, 0.28)',
      '--status-warn-text': '#8f521e',
      '--shadow-art': '0 14px 32px rgba(20, 22, 28, 0.14), 0 0 0 1px rgba(20, 22, 28, 0.10)',
      '--shadow-panel': '-12px 0 36px rgba(20, 22, 28, 0.10)',
      '--shadow-dock': '0 -10px 28px rgba(20, 22, 28, 0.07)',
      '--shadow-control': '0 4px 12px rgba(20, 22, 28, 0.18), inset 0 1px 0 rgba(255, 255, 255, 0.25)',
      '--scrollbar-thumb': 'rgba(20, 22, 28, 0.2)',
    }),
  }),
]

const themeRegistry = new Map(BUILT_IN_THEMES.map((theme) => [theme.id, theme]))

const DEFAULT_APPEARANCE_PREFERENCES = Object.freeze({
  themeId: DEFAULT_THEME_ID,
  accentMode: 'artwork',
  customAccent: null,
  reduceMotion: 'system',
  ambientGlow: true,
})

const APPEARANCE_KEYS = new Set(['themeId', 'accentMode', 'customAccent', 'reduceMotion', 'ambientGlow'])

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

function isRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function isValidHexColor(value) {
  return typeof value === 'string' && HEX_COLOR_PATTERN.test(value.trim())
}

function normalizeHexColor(value) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim().toLowerCase()
  if (!HEX_COLOR_PATTERN.test(trimmed)) return null
  if (trimmed.length === 4) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`
  }
  return trimmed
}

function hexToRgb(hex) {
  const normalized = normalizeHexColor(hex)
  if (!normalized) return null
  return {
    r: Number.parseInt(normalized.slice(1, 3), 16),
    g: Number.parseInt(normalized.slice(3, 5), 16),
    b: Number.parseInt(normalized.slice(5, 7), 16),
  }
}

function rgbToHsl(r, g, b) {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  if (max === min) return { h: 0, s: 0, l }
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6
  else if (max === gn) h = ((bn - rn) / d + 2) / 6
  else h = ((rn - gn) / d + 4) / 6
  return { h, s, l }
}

function hslToHex(h, s, l) {
  const hue2rgb = (p, q, t) => {
    let tn = t
    if (tn < 0) tn += 1
    if (tn > 1) tn -= 1
    if (tn < 1 / 6) return p + (q - p) * 6 * tn
    if (tn < 1 / 2) return q
    if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6
    return p
  }
  let r = l
  let g = l
  let b = l
  if (s !== 0) {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s
    const p = 2 * l - q
    r = hue2rgb(p, q, h + 1 / 3)
    g = hue2rgb(p, q, h)
    b = hue2rgb(p, q, h - 1 / 3)
  }
  const toHex = (v) => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}

function hexToRgba(hex, alpha) {
  const rgb = hexToRgb(hex)
  if (!rgb) return `rgba(142, 124, 246, ${clamp(alpha, 0, 1)})`
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${Number(clamp(alpha, 0, 1).toFixed(3))})`
}

function adaptAccentForColorScheme(hex, colorScheme = 'dark') {
  const normalized = normalizeHexColor(hex)
  if (!normalized) return DEFAULT_BRAND_ACCENT
  const rgb = hexToRgb(normalized)
  const { h, s, l } = rgbToHsl(rgb.r, rgb.g, rgb.b)
  if (colorScheme === 'light') {
    const targetL = clamp(l, 0.34, 0.50)
    const targetS = s < 0.08 ? s : clamp(s, 0.32, 0.78)
    return hslToHex(h, targetS, targetL)
  }
  const targetL = clamp(l, 0.52, 0.74)
  return hslToHex(h, s, targetL)
}

function registerTheme(definition) {
  if (!isRecord(definition) || typeof definition.id !== 'string' || !definition.id.trim()) {
    throw new TypeError('Theme definition requires a non-empty string id')
  }
  if (definition.colorScheme !== 'dark' && definition.colorScheme !== 'light') {
    throw new TypeError('Theme definition colorScheme must be "dark" or "light"')
  }
  if (!isRecord(definition.tokens)) {
    throw new TypeError('Theme definition requires a tokens object')
  }
  const id = definition.id.trim().toLowerCase()
  const frozen = Object.freeze({
    id,
    name: typeof definition.name === 'string' && definition.name.trim() ? definition.name.trim() : id,
    description: typeof definition.description === 'string' ? definition.description : '',
    colorScheme: definition.colorScheme,
    tokens: Object.freeze({ ...definition.tokens }),
  })
  themeRegistry.set(id, frozen)
  return frozen
}

function getThemeDefinition(themeId) {
  if (typeof themeId !== 'string') return themeRegistry.get(DEFAULT_THEME_ID)
  return themeRegistry.get(themeId.trim().toLowerCase()) ?? themeRegistry.get(DEFAULT_THEME_ID)
}

function listThemes() {
  return [...themeRegistry.values()]
}

function sanitizeAppearancePreferences(raw) {
  const result = { ...DEFAULT_APPEARANCE_PREFERENCES }
  if (!isRecord(raw)) return result

  if (typeof raw.themeId === 'string') {
    const candidate = raw.themeId.trim().toLowerCase()
    if (candidate === 'system' || themeRegistry.has(candidate)) {
      result.themeId = candidate
    }
  }
  if (typeof raw.accentMode === 'string' && ACCENT_MODES.includes(raw.accentMode)) {
    result.accentMode = raw.accentMode
  }
  if (raw.customAccent === null) {
    result.customAccent = null
  } else if (typeof raw.customAccent === 'string') {
    result.customAccent = normalizeHexColor(raw.customAccent)
  }
  if (typeof raw.reduceMotion === 'string' && MOTION_MODES.includes(raw.reduceMotion)) {
    result.reduceMotion = raw.reduceMotion
  }
  if (typeof raw.ambientGlow === 'boolean') {
    result.ambientGlow = raw.ambientGlow
  }

  return result
}

function validateAppearancePreferences(value) {
  if (!isRecord(value)) return false
  if (Object.keys(value).some((key) => !APPEARANCE_KEYS.has(key))) return false

  if ('themeId' in value) {
    if (typeof value.themeId !== 'string') return false
    const candidate = value.themeId.trim().toLowerCase()
    if (candidate !== 'system' && !themeRegistry.has(candidate)) return false
  }
  if ('accentMode' in value && (typeof value.accentMode !== 'string' || !ACCENT_MODES.includes(value.accentMode))) {
    return false
  }
  if ('customAccent' in value && value.customAccent !== null && !isValidHexColor(value.customAccent)) {
    return false
  }
  if ('reduceMotion' in value && (typeof value.reduceMotion !== 'string' || !MOTION_MODES.includes(value.reduceMotion))) {
    return false
  }
  if ('ambientGlow' in value && typeof value.ambientGlow !== 'boolean') {
    return false
  }

  return true
}

function resolveTheme({ themeId = DEFAULT_THEME_ID, systemPrefersDark = true } = {}) {
  const normalized = typeof themeId === 'string' ? themeId.trim().toLowerCase() : DEFAULT_THEME_ID
  const effectiveId = normalized === 'system'
    ? (systemPrefersDark ? 'dark' : 'light')
    : (themeRegistry.has(normalized) ? normalized : DEFAULT_THEME_ID)
  const definition = getThemeDefinition(effectiveId)
  return {
    themeId: definition.id,
    colorScheme: definition.colorScheme,
    definition,
  }
}

/**
 * Precedence order:
 * 1. Custom mode with valid customAccent -> user custom color
 * 2. Brand mode -> default violet brand accent
 * 3. Artwork mode (or custom mode without valid color) -> artwork accent if valid, else brand accent
 */
function resolveAccent({
  accentMode = 'artwork',
  customAccent = null,
  artworkAccent = null,
  colorScheme = 'dark',
} = {}) {
  const normalizedCustom = normalizeHexColor(customAccent)
  const normalizedArtwork = normalizeHexColor(artworkAccent)

  let rawAccent = DEFAULT_BRAND_ACCENT
  let source = 'brand'

  if (accentMode === 'custom' && normalizedCustom) {
    rawAccent = normalizedCustom
    source = 'custom'
  } else if (accentMode === 'brand') {
    rawAccent = DEFAULT_BRAND_ACCENT
    source = 'brand'
  } else if (normalizedArtwork) {
    rawAccent = normalizedArtwork
    source = 'artwork'
  } else {
    rawAccent = DEFAULT_BRAND_ACCENT
    source = 'brand'
  }

  const accent = source === 'brand' && colorScheme === 'dark'
    ? DEFAULT_BRAND_ACCENT
    : adaptAccentForColorScheme(rawAccent, colorScheme)

  return {
    accent,
    rawAccent,
    source,
    soft: hexToRgba(accent, colorScheme === 'light' ? 0.14 : 0.16),
    edge: hexToRgba(accent, colorScheme === 'light' ? 0.32 : 0.28),
  }
}

function resolveAppearance({
  preferences = DEFAULT_APPEARANCE_PREFERENCES,
  artworkAccent = null,
  systemPrefersDark = true,
} = {}) {
  const sanitized = sanitizeAppearancePreferences(preferences)
  const theme = resolveTheme({ themeId: sanitized.themeId, systemPrefersDark })
  const accent = resolveAccent({
    accentMode: sanitized.accentMode,
    customAccent: sanitized.customAccent,
    artworkAccent,
    colorScheme: theme.colorScheme,
  })

  const cssVariables = {
    ...theme.definition.tokens,
    '--brand-purple': adaptAccentForColorScheme(DEFAULT_BRAND_ACCENT, theme.colorScheme),
    '--brand-purple-soft': hexToRgba(adaptAccentForColorScheme(DEFAULT_BRAND_ACCENT, theme.colorScheme), 0.14),
    '--brand-purple-edge': hexToRgba(adaptAccentForColorScheme(DEFAULT_BRAND_ACCENT, theme.colorScheme), 0.28),
    '--accent': accent.accent,
    '--accent-soft': accent.soft,
    '--accent-edge': accent.edge,
    '--color-accent-soft': accent.soft,
  }

  return {
    preferences: sanitized,
    themeId: theme.themeId,
    colorScheme: theme.colorScheme,
    theme: theme.definition,
    accent,
    reduceMotion: sanitized.reduceMotion,
    ambientGlow: sanitized.ambientGlow,
    cssVariables,
  }
}

module.exports = {
  ACCENT_MODES,
  ACCENT_PRESETS,
  DEFAULT_APPEARANCE_PREFERENCES,
  DEFAULT_BRAND_ACCENT,
  DEFAULT_THEME_ID,
  MOTION_MODES,
  THEME_MODES,
  adaptAccentForColorScheme,
  getThemeDefinition,
  hexToRgba,
  isValidHexColor,
  listThemes,
  normalizeHexColor,
  registerTheme,
  resolveAccent,
  resolveAppearance,
  resolveTheme,
  sanitizeAppearancePreferences,
  validateAppearancePreferences,
}
