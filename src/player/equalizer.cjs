/* global module */
const EQUALIZER_BANDS = Object.freeze([
  Object.freeze({ index: 0, frequency: 60, label: '60Hz', type: 'lowshelf' }),
  Object.freeze({ index: 1, frequency: 230, label: '230Hz', type: 'peaking' }),
  Object.freeze({ index: 2, frequency: 910, label: '910Hz', type: 'peaking' }),
  Object.freeze({ index: 3, frequency: 3600, label: '3.6kHz', type: 'peaking' }),
  Object.freeze({ index: 4, frequency: 14000, label: '14kHz', type: 'highshelf' }),
])

const MIN_BAND_DB = -12
const MAX_BAND_DB = 12
const MIN_PREAMP_DB = -12
const MAX_PREAMP_DB = 12
const MIN_BALANCE = -1
const MAX_BALANCE = 1
const BAND_MATCH_EPSILON = 0.05

const EQUALIZER_PRESETS = Object.freeze([
  Object.freeze({ id: 'flat', label: 'Flat', bands: Object.freeze([0, 0, 0, 0, 0]), preampDb: 0 }),
  Object.freeze({ id: 'bass-boost', label: 'Bass Boost', bands: Object.freeze([5, 3, 0, 0, 1]), preampDb: -2 }),
  Object.freeze({ id: 'treble-boost', label: 'Treble Boost', bands: Object.freeze([0, 0, 1, 3.5, 5]), preampDb: -1.5 }),
  Object.freeze({ id: 'vocal', label: 'Vocal', bands: Object.freeze([-2, 0.5, 3.5, 2.5, 0]), preampDb: -1 }),
  Object.freeze({ id: 'balanced', label: 'Balanced', bands: Object.freeze([1.5, 0.5, 0, 1, 1.5]), preampDb: -0.5 }),
  Object.freeze({ id: 'custom', label: 'Custom', bands: Object.freeze([0, 0, 0, 0, 0]), preampDb: 0 }),
])

const BUILT_IN_PRESETS = EQUALIZER_PRESETS.filter((preset) => preset.id !== 'custom')
const VALID_PRESET_IDS = new Set(EQUALIZER_PRESETS.map((preset) => preset.id))
const ALLOWED_CONFIG_KEYS = new Set(['enabled', 'preset', 'bands', 'preampDb', 'balance'])

function clampNumber(value, min, max, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  const clamped = Math.max(min, Math.min(max, value))
  return Math.round(clamped * 100) / 100
}

function clampBandGainDb(value, fallback = 0) {
  return clampNumber(value, MIN_BAND_DB, MAX_BAND_DB, fallback)
}

function clampPreampDb(value, fallback = 0) {
  return clampNumber(value, MIN_PREAMP_DB, MAX_PREAMP_DB, fallback)
}

function clampBalance(value, fallback = 0) {
  return clampNumber(value, MIN_BALANCE, MAX_BALANCE, fallback)
}

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function createDefaultEqualizerConfig() {
  return {
    enabled: false,
    preset: 'flat',
    bands: [0, 0, 0, 0, 0],
    preampDb: 0,
    balance: 0,
  }
}

function getPresetById(presetId) {
  if (typeof presetId !== 'string') return null
  return EQUALIZER_PRESETS.find((preset) => preset.id === presetId) ?? null
}

function detectPreset(bands) {
  if (!Array.isArray(bands) || bands.length !== EQUALIZER_BANDS.length) return 'custom'
  for (const preset of BUILT_IN_PRESETS) {
    const matches = preset.bands.every((gain, index) => (
      typeof bands[index] === 'number'
      && Number.isFinite(bands[index])
      && Math.abs(bands[index] - gain) <= BAND_MATCH_EPSILON
    ))
    if (matches) return preset.id
  }
  return 'custom'
}

function sanitizeEqualizerConfig(raw) {
  const defaults = createDefaultEqualizerConfig()
  if (!isPlainObject(raw)) return defaults

  const enabled = typeof raw.enabled === 'boolean' ? raw.enabled : defaults.enabled
  const bands = Array.isArray(raw.bands) && raw.bands.length === EQUALIZER_BANDS.length
    ? raw.bands.map((value) => clampBandGainDb(value, 0))
    : [...defaults.bands]
  const preampDb = clampPreampDb(raw.preampDb, defaults.preampDb)
  const balance = clampBalance(raw.balance, defaults.balance)

  let preset = 'custom'
  if (typeof raw.preset === 'string' && VALID_PRESET_IDS.has(raw.preset)) {
    const detected = detectPreset(bands)
    preset = raw.preset === 'custom' ? 'custom' : detected
  } else {
    preset = detectPreset(bands)
  }

  return {
    enabled,
    preset,
    bands,
    preampDb,
    balance,
  }
}

function validateEqualizerConfig(value) {
  if (!isPlainObject(value)) return false
  const keys = Object.keys(value)
  if (keys.some((key) => !ALLOWED_CONFIG_KEYS.has(key))) return false
  if (typeof value.enabled !== 'boolean') return false
  if (typeof value.preset !== 'string' || !VALID_PRESET_IDS.has(value.preset)) return false
  if (!Array.isArray(value.bands) || value.bands.length !== EQUALIZER_BANDS.length) return false
  if (value.bands.some((gain) => typeof gain !== 'number' || !Number.isFinite(gain) || gain < MIN_BAND_DB || gain > MAX_BAND_DB)) {
    return false
  }
  if (typeof value.preampDb !== 'number' || !Number.isFinite(value.preampDb) || value.preampDb < MIN_PREAMP_DB || value.preampDb > MAX_PREAMP_DB) {
    return false
  }
  if (typeof value.balance !== 'number' || !Number.isFinite(value.balance) || value.balance < MIN_BALANCE || value.balance > MAX_BALANCE) {
    return false
  }
  return true
}

function applyPreset(config, presetId) {
  const base = sanitizeEqualizerConfig(config)
  const preset = getPresetById(presetId)
  if (!preset) return base
  if (preset.id === 'custom') {
    return {
      ...base,
      preset: 'custom',
    }
  }
  return {
    ...base,
    preset: preset.id,
    bands: [...preset.bands],
    preampDb: preset.preampDb,
  }
}

function updateBandGain(config, bandIndex, gainDb) {
  const base = sanitizeEqualizerConfig(config)
  if (!Number.isInteger(bandIndex) || bandIndex < 0 || bandIndex >= EQUALIZER_BANDS.length) {
    return base
  }
  const bands = [...base.bands]
  bands[bandIndex] = clampBandGainDb(gainDb, bands[bandIndex])
  return {
    ...base,
    bands,
    preset: detectPreset(bands),
  }
}

function resetEqualizer(config) {
  const base = sanitizeEqualizerConfig(config)
  return {
    enabled: base.enabled,
    preset: 'flat',
    bands: [0, 0, 0, 0, 0],
    preampDb: 0,
    balance: 0,
  }
}

function dbToLinearGain(db) {
  if (typeof db !== 'number' || !Number.isFinite(db)) return 1
  return Math.pow(10, clampNumber(db, -24, 24, 0) / 20)
}

module.exports = {
  EQUALIZER_BANDS,
  EQUALIZER_PRESETS,
  MAX_BALANCE,
  MAX_BAND_DB,
  MAX_PREAMP_DB,
  MIN_BALANCE,
  MIN_BAND_DB,
  MIN_PREAMP_DB,
  applyPreset,
  clampBalance,
  clampBandGainDb,
  clampPreampDb,
  createDefaultEqualizerConfig,
  dbToLinearGain,
  detectPreset,
  getPresetById,
  resetEqualizer,
  sanitizeEqualizerConfig,
  updateBandGain,
  validateEqualizerConfig,
}
