import type { UserPreferences } from './userPreferences.cjs'

export const USER_PREFERENCES_STORAGE_KEY: string

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export function loadUserPreferencesFromStorage(storage: StorageLike | null | undefined): UserPreferences
export function saveUserPreferencesToStorage(
  storage: StorageLike | null | undefined,
  preferences: Partial<UserPreferences> | null | undefined,
): UserPreferences
