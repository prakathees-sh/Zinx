import type { MockAlbum } from '../library/mockData'
import type { LocalPlaylistRecord } from '../library/types'

export type Page = 'Home' | 'Search' | 'Your Library'
export type PendingOperation = 'loading' | 'scanning' | 'rescanning-folder' | 'removing' | 'adding' | null

export interface QualifiedAlbumEntry {
  key: string
  sourceId: string
  album: MockAlbum
}

export interface DisplayPlaylist {
  key: string
  id: string
  sourceId: string
  name: string
  description?: string
  trackKeys: string[]
  createdAt?: number
  updatedAt?: number
  rawPlaylist?: LocalPlaylistRecord
}
