import type { Track } from './types'

/** Search title, artist names, and album title using trimmed, case-insensitive substring matching. Empty queries return the first 12 tracks. */
export function searchTracks(tracks: Track[], query: string): Track[]
