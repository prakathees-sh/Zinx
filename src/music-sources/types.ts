import type { Album, Artist, Playlist, Track } from '../library/types'

export type MusicSourceKind = 'local' | 'authorized-service'

export interface MusicSourceCapabilities {
  canBrowse: boolean
  canPlay: boolean
  canSearch: boolean
  canManagePlaylists: boolean
}

/** A provider boundary for sources the user is authorized to access. */
export interface MusicSource {
  readonly id: string
  readonly name: string
  readonly kind: MusicSourceKind
  readonly capabilities: MusicSourceCapabilities
  listTracks(): Promise<Track[]>
  listAlbums(): Promise<Album[]>
  listArtists(): Promise<Artist[]>
  listPlaylists(): Promise<Playlist[]>
  search?(query: string): Promise<Track[]>
  getPlayableUrl?(track: Track): Promise<string | null>
}
