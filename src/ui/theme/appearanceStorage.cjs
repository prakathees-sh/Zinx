/* global module */

const { DEFAULT_APPEARANCE_PREFERENCES, sanitizeAppearancePreferences } = module.require('./themes.cjs')

const APPEARANCE_STORAGE_KEY = 'zinx.appearance.v1'

function loadAppearanceFromStorage(storage) {
  if (!storage || typeof storage.getItem !== 'function') {
    return { ...DEFAULT_APPEARANCE_PREFERENCES }
  }
  try {
    const raw = storage.getItem(APPEARANCE_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_APPEARANCE_PREFERENCES }
    const parsed = JSON.parse(raw)
    return sanitizeAppearancePreferences(parsed)
  } catch {
    return { ...DEFAULT_APPEARANCE_PREFERENCES }
  }
}

function saveAppearanceToStorage(storage, preferences) {
  const sanitized = sanitizeAppearancePreferences(preferences)
  if (!storage || typeof storage.setItem !== 'function') return sanitized
  try {
    storage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(sanitized))
  } catch {
    // Ignore storage quota or private-mode errors gracefully.
  }
  return sanitized
}

module.exports = {
  APPEARANCE_STORAGE_KEY,
  loadAppearanceFromStorage,
  saveAppearanceToStorage,
}
