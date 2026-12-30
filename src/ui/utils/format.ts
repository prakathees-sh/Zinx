import type { MockAlbum } from '../../library/mockData'
import type { Album } from '../../library/types'

const PALETTE = ['#6d83a5', '#bd8b6d', '#628b83', '#9b7187', '#b79b5e', '#668c68']

export function formatTime(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

export function albumPalette(seed: string): string {
  let value = 0
  for (let index = 0; index < seed.length; index += 1) {
    value = (value * 31 + seed.charCodeAt(index)) >>> 0
  }
  return PALETTE[value % PALETTE.length]
}

export function toMockAlbum(album: Album): MockAlbum {
  if ('palette' in album) return album as MockAlbum
  return { ...album, palette: albumPalette(album.id), description: album.title } as MockAlbum
}
