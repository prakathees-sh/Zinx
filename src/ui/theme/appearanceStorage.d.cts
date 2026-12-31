import type { AppearancePreferences } from './themes.cjs'

export const APPEARANCE_STORAGE_KEY: string

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export function loadAppearanceFromStorage(storage: StorageLike | null | undefined): AppearancePreferences
export function saveAppearanceToStorage(storage: StorageLike | null | undefined, preferences: Partial<AppearancePreferences> | null | undefined): AppearancePreferences
