/* global module */
const VISUALIZER_MODES = Object.freeze([
  Object.freeze({ id: 'spectrum-bars', label: 'Spectrum bars' }),
  Object.freeze({ id: 'waveform', label: 'Waveform' }),
  Object.freeze({ id: 'frequency-spectrum', label: 'Frequency spectrum' }),
  Object.freeze({ id: 'minimal', label: 'Minimal' }),
])

const VALID_MODE_IDS = new Set(VISUALIZER_MODES.map((mode) => mode.id))
const ALLOWED_CONFIG_KEYS = new Set(['enabled', 'mode', 'intensity'])

const MIN_INTENSITY = 0.25
const MAX_INTENSITY = 2
const DEFAULT_INTENSITY = 1
const DEFAULT_FFT_SIZE = 256
const DEFAULT_TARGET_FPS = 30

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function clampIntensity(value, fallback = DEFAULT_INTENSITY) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  const clamped = Math.max(MIN_INTENSITY, Math.min(MAX_INTENSITY, value))
  return Math.round(clamped * 100) / 100
}

function createDefaultVisualizerConfig() {
  return {
    enabled: false,
    mode: 'spectrum-bars',
    intensity: DEFAULT_INTENSITY,
  }
}

function validateVisualizerConfig(value) {
  if (!isPlainObject(value)) return false
  const keys = Object.keys(value)
  if (keys.some((key) => !ALLOWED_CONFIG_KEYS.has(key))) return false
  if (typeof value.enabled !== 'boolean') return false
  if (typeof value.mode !== 'string' || !VALID_MODE_IDS.has(value.mode)) return false
  if (
    typeof value.intensity !== 'number'
    || !Number.isFinite(value.intensity)
    || value.intensity < MIN_INTENSITY
    || value.intensity > MAX_INTENSITY
  ) {
    return false
  }
  return true
}

function sanitizeVisualizerConfig(raw) {
  const defaults = createDefaultVisualizerConfig()
  if (!isPlainObject(raw)) return defaults
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : defaults.enabled,
    mode: typeof raw.mode === 'string' && VALID_MODE_IDS.has(raw.mode) ? raw.mode : defaults.mode,
    intensity: clampIntensity(raw.intensity, defaults.intensity),
  }
}

/**
 * Downsample frequency-domain byte data (0..255) into normalized bar heights (0..1).
 * Reuses `target` when supplied to avoid per-frame allocations.
 */
function sampleSpectrumBars(frequencyData, barCount, intensity = 1, target = null) {
  const count = Number.isInteger(barCount) && barCount > 0 ? barCount : 0
  const output = target && target.length === count ? target : new Float32Array(count)
  if (!count || !frequencyData || !frequencyData.length) {
    output.fill(0)
    return output
  }
  const scale = clampIntensity(intensity, 1)
  const step = Math.max(1, Math.floor(frequencyData.length / count))
  for (let i = 0; i < count; i += 1) {
    const start = Math.min(frequencyData.length - 1, i * step)
    const end = Math.min(frequencyData.length, start + step)
    let sum = 0
    for (let j = start; j < end; j += 1) {
      sum += frequencyData[j]
    }
    const avg = sum / Math.max(1, end - start)
    output[i] = Math.max(0, Math.min(1, (avg / 255) * scale))
  }
  return output
}

function computeAverageEnergy(frequencyData, intensity = 1) {
  if (!frequencyData || !frequencyData.length) return 0
  let sum = 0
  for (let i = 0; i < frequencyData.length; i += 1) {
    sum += frequencyData[i]
  }
  const scale = clampIntensity(intensity, 1)
  return Math.max(0, Math.min(1, (sum / frequencyData.length / 255) * scale))
}

module.exports = {
  DEFAULT_FFT_SIZE,
  DEFAULT_INTENSITY,
  DEFAULT_TARGET_FPS,
  MAX_INTENSITY,
  MIN_INTENSITY,
  VISUALIZER_MODES,
  clampIntensity,
  computeAverageEnergy,
  createDefaultVisualizerConfig,
  sampleSpectrumBars,
  sanitizeVisualizerConfig,
  validateVisualizerConfig,
}
