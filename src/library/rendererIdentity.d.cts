import type { SourceEntityReference } from './sourceIdentity.cjs'
import type { Album, Playlist, Track } from './types'

export const MOCK_LIBRARY_SOURCE_ID: 'mock-library'

export type TrackWithAlbum = Pick<Track, 'sourceId'> & { album: Pick<Album, 'id'> }

export function getTrackIdentityReference(track: Pick<Track, 'sourceId' | 'id'>): SourceEntityReference<'track'>
export function getTrackIdentityKey(track: Pick<Track, 'sourceId' | 'id'>): string

export function getAlbumIdentityReference(track: TrackWithAlbum): SourceEntityReference<'album'>
export function getAlbumIdentityKey(track: TrackWithAlbum): string

export function getPlaylistIdentityReference(sourceId: string, playlist: Pick<Playlist, 'id'>): SourceEntityReference<'playlist'>
export function getPlaylistIdentityKey(sourceId: string, playlist: Pick<Playlist, 'id'>): string

export function getMockPlaylistIdentityReference(playlist: Pick<Playlist, 'id'>): SourceEntityReference<'playlist'>
export function getMockPlaylistIdentityKey(playlist: Pick<Playlist, 'id'>): string
