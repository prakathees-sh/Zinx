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

export interface Track {
  id: string
  title: string
  artists: Artist[]
  album?: Album
  durationMs: number
  sourceId: string
  artworkUrl?: string
  audioUrl?: string
}

export interface Playlist {
  id: string
  name: string
  description?: string
  trackIds: string[]
  artworkUrl?: string
}
