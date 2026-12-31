/* global module */

const { DEFAULT_USER_PREFERENCES, migrateUserPreferences, sanitizeUserPreferences } = module.require('./userPreferences.cjs')

const USER_PREFERENCES_STORAGE_KEY = 'zinx.user-preferences.v1'

function loadUserPreferencesFromStorage(storage) {
  if (!storage || typeof storage.getItem !== 'function') {
    return { ...DEFAULT_USER_PREFERENCES }
  }
  try {
    const raw = storage.getItem(USER_PREFERENCES_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_USER_PREFERENCES }
    const parsed = JSON.parse(raw)
    return migrateUserPreferences(parsed)
  } catch {
    return { ...DEFAULT_USER_PREFERENCES }
  }
}

function saveUserPreferencesToStorage(storage, preferences) {
  const sanitized = sanitizeUserPreferences(preferences)
  if (!storage || typeof storage.setItem !== 'function') return sanitized
  try {
    storage.setItem(USER_PREFERENCES_STORAGE_KEY, JSON.stringify(sanitized))
  } catch {
    // Ignore storage quota or private-mode errors gracefully.
  }
  return sanitized
}

module.exports = {
  USER_PREFERENCES_STORAGE_KEY,
  loadUserPreferencesFromStorage,
  saveUserPreferencesToStorage,
}
