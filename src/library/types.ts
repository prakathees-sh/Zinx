export interface Artist {
  id: string
  name: string
  imageUrl?: string
}

export interface Album {
  id: string
  title: string
  artists: Artist[]
  artworkUrl?: string
  releaseDate?: string
}

export interface SourceTrackRef {
  sourceId: string
  id: string
}

export interface RecentTrackEntry extends SourceTrackRef {
  playedAt: number
}

export interface LocalPlaylistRecord {
  id: string
  name: string
  description?: string
  trackRefs: SourceTrackRef[]
  createdAt: number
  updatedAt: number
}

export interface Track {
  id: string
  title: string
  artists: Artist[]
  album?: Album
  durationMs: number
  sourceId: string
  artworkUrl?: string
  audioUrl?: string
  albumArtist?: string
  trackNumber?: number
  discNumber?: number
  year?: number
  genre?: string
  addedAt?: number
  isAvailable?: boolean
  unavailableReason?: string
}

export interface Playlist {
  id: string
  name: string
  description?: string
  trackIds: string[]
  artworkUrl?: string
}
