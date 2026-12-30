import type { Album, Artist, Track } from './types'

export interface ArtistGroup {
  key: string
  sourceId: string
  artist: Artist
  tracks: Track[]
}

export interface AlbumGroup {
  key: string
  sourceId: string
  album: Album
  tracks: Track[]
}

export function normalizeGroupKey(value: string): string
export function getArtistGroupKey(artistOrName: Artist | string): string
export function getAlbumGroupKey(albumArtistName: string, albumTitle: string): string
export function getSourceArtistGroupKey(sourceId: string, artistOrName: Artist | string): string
export function getSourceAlbumGroupKey(sourceId: string, album: Pick<Album, 'title' | 'artists'>): string
export function groupArtistsByKey(tracks: Track[]): ArtistGroup[]
export function groupAlbumsByKey(tracks: Track[]): AlbumGroup[]
