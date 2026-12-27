import type { Album, Playlist, Track } from './types'

export interface MockAlbum extends Album {
  palette: string
  description: string
}

const artist = (id: string, name: string) => ({ id, name })

export const albums: MockAlbum[] = [
  { id: 'blue-hour', title: 'Blue Hour', artists: [artist('mira-sol', 'Mira Sol')], releaseDate: '2024', palette: '#6d83a5', description: 'A little space to breathe' },
  { id: 'soft-landing', title: 'Soft Landing', artists: [artist('june-park', 'June Park')], releaseDate: '2023', palette: '#bd8b6d', description: 'Warm light, slow days' },
  { id: 'still-water', title: 'Still Water', artists: [artist('north-window', 'North Window')], releaseDate: '2025', palette: '#628b83', description: 'Somewhere between here and there' },
  { id: 'afterglow', title: 'Afterglow Studies', artists: [artist('low-season', 'Low Season')], releaseDate: '2022', palette: '#9b7187', description: 'Small hours, softer edges' },
  { id: 'open-circuit', title: 'Open Circuit', artists: [artist('kaito', 'Kaito')], releaseDate: '2024', palette: '#b79b5e', description: 'A quiet kind of momentum' },
  { id: 'greenhouse', title: 'Greenhouse', artists: [artist('lena-grey', 'Lena Grey')], releaseDate: '2021', palette: '#668c68', description: 'Songs for getting lost' },
]

const rows: Array<[string, string, string, number]> = [
  ['blue-hour-1', 'Somewhere Blue', 'blue-hour', 218000], ['blue-hour-2', 'Window Seat', 'blue-hour', 194000], ['soft-landing-1', 'Easy Does It', 'soft-landing', 203000],
  ['still-water-1', 'Low Tide', 'still-water', 237000], ['afterglow-1', 'Night Garden', 'afterglow', 186000], ['open-circuit-1', 'Small Signals', 'open-circuit', 221000],
  ['greenhouse-1', 'Good Weather', 'greenhouse', 205000], ['blue-hour-3', 'Blue in Between', 'blue-hour', 249000], ['soft-landing-2', 'Almost Home', 'soft-landing', 177000],
  ['still-water-2', 'Driftwood', 'still-water', 211000], ['afterglow-2', 'Quiet Company', 'afterglow', 229000], ['open-circuit-2', 'Soft Machine', 'open-circuit', 199000],
]

export const tracks: Track[] = rows.map(([id, title, albumId, durationMs]) => {
  const album = albums.find((item) => item.id === albumId)!
  return { id, title, artists: album.artists, album, durationMs, sourceId: 'mock-library' }
})

export const playlists: Playlist[] = [
  { id: 'late-night', name: 'Late night focus', description: 'For the last few things', trackIds: ['blue-hour-1', 'afterglow-1', 'still-water-1'] },
  { id: 'soft-edges', name: 'Soft edges', description: 'Ease into the day', trackIds: ['soft-landing-1', 'greenhouse-1', 'blue-hour-2'] },
  { id: 'on-repeat', name: 'On repeat', description: 'Your recent favorites', trackIds: ['open-circuit-1', 'still-water-2', 'afterglow-2'] },
]

export const recentlyPlayedIds = ['blue-hour-1', 'soft-landing-1', 'still-water-1', 'afterglow-1', 'open-circuit-1', 'greenhouse-1']
