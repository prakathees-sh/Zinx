import type { LibraryFilter, LibrarySortMode, NavigationRoute } from '../../library/libraryBrowse.cjs'
import type { Page } from '../types'

export interface UserPreferences {
  version: number
  defaultLandingPage: Page
  defaultLibraryFilter: LibraryFilter
  defaultLibrarySort: LibrarySortMode
  restoreLastTrack: boolean
  defaultCrossfadeSeconds: number
  sidebarCollapsedByDefault: boolean
  openNowPlayingOnPlay: boolean
}

export const USER_PREFERENCES_VERSION: number
export const LANDING_PAGES: readonly Page[]
export const LIBRARY_FILTERS: readonly LibraryFilter[]
export const LIBRARY_SORT_MODES: readonly LibrarySortMode[]
export const MIN_CROSSFADE_SECONDS: number
export const MAX_CROSSFADE_SECONDS: number
export const DEFAULT_USER_PREFERENCES: Readonly<UserPreferences>

export function migrateUserPreferences(raw: unknown): UserPreferences
export function sanitizeUserPreferences(raw: unknown): UserPreferences
export function validateUserPreferences(value: unknown): boolean
export function resolveInitialRoute(preferences?: Partial<UserPreferences> | null): NavigationRoute
