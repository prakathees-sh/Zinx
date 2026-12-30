import type { Album, Artist, Playlist, Track } from '../library/types'
import type { MusicSource, MusicSourceAvailabilityStatus } from './types'

export const DEFAULT_LOCAL_SOURCE_ID: 'local-library'
export const DEFAULT_LOCAL_SOURCE_NAME: 'Local Library'

export interface LocalMusicSourceOptions {
  id?: string
  name?: string
  initialStatus?: MusicSourceAvailabilityStatus
  getTracks: () => Track[] | Promise<Track[]>
  getAlbums?: () => Album[] | Promise<Album[]>
  getArtists?: () => Artist[] | Promise<Artist[]>
  getPlaylists?: () => Playlist[] | Promise<Playlist[]>
  searchTracks?: (query: string) => Track[] | Promise<Track[]>
}

export function createLocalMusicSource(options: LocalMusicSourceOptions): MusicSource
