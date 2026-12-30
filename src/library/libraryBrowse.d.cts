import type { Album, Artist, Track } from './types'

export type LibraryFilter = 'All' | 'Albums' | 'Playlists' | 'Artists' | 'Liked'
export type LibrarySortMode = 'Recently added' | 'Alphabetical' | 'Release year' | 'Track count'

export interface AggregatedAlbum {
  key: string
  sourceId: string
  album: Album
  albumArtist: string
  year?: number
  tracks: Track[]
  trackCount: number
  addedAt?: number
}

export interface AggregatedArtist {
  key: string
  sourceId: string
  artist: Artist
  tracks: Track[]
  trackCount: number
  albumKeys: string[]
  albumCount: number
  addedAt?: number
}

export type NavigationDetail =
  | { kind: 'playlist'; key: string }
  | { kind: 'album'; key: string }
  | { kind: 'artist'; key: string }

export type NavigationRoute =
  | { page: 'Home' }
  | { page: 'Search'; query: string }
  | { page: 'Your Library'; filter: LibraryFilter; detail?: NavigationDetail }

export interface NavigationHistory {
  entries: NavigationRoute[]
  index: number
}

export const MAX_NAVIGATION_HISTORY: number

export function aggregateAlbums(tracks: Track[]): AggregatedAlbum[]
export function aggregateArtists(tracks: Track[]): AggregatedArtist[]

export function sortTracks(items: Track[], sortMode: LibrarySortMode): Track[]
export function sortAlbums(items: AggregatedAlbum[], sortMode: LibrarySortMode): AggregatedAlbum[]
export function sortArtists(items: AggregatedArtist[], sortMode: LibrarySortMode): AggregatedArtist[]
export function sortPlaylists<T extends { key: string; name: string; trackKeys: string[]; createdAt?: number; updatedAt?: number }>(items: T[], sortMode: LibrarySortMode): T[]

export function createNavigationHistory(initialRoute?: NavigationRoute): NavigationHistory
export function getCurrentRoute(history: NavigationHistory): NavigationRoute
export function canGoBack(history: NavigationHistory): boolean
export function canGoForward(history: NavigationHistory): boolean
export function pushNavigation(history: NavigationHistory, route: NavigationRoute): NavigationHistory
export function replaceCurrentNavigation(history: NavigationHistory, route: NavigationRoute): NavigationHistory
export function goBack(history: NavigationHistory): NavigationHistory
export function goForward(history: NavigationHistory): NavigationHistory
export function routesEqual(left: NavigationRoute, right: NavigationRoute): boolean
export function reconcileNavigationRoute(
  route: NavigationRoute,
  available: { playlistKeys: Set<string>; albumKeys: Set<string>; artistKeys: Set<string> },
): NavigationRoute
