import type { LocalPlaylistRecord, RecentTrackEntry, SourceTrackRef, Track } from './types'
import type { EqualizerConfig } from '../player/equalizer.cjs'
import type { VisualizerConfig } from '../player/visualizer.cjs'
import type { AppearancePreferences } from '../ui/theme/themes.cjs'
import type { UserPreferences } from '../ui/preferences/userPreferences.cjs'
import type { PersistedExtensionState } from '../extensions/stateStorage.cjs'

export interface PlayerPreferences {
  volume: number
  muted: boolean
  shuffle: boolean
  repeat: 0 | 1 | 2
  currentTrackId: string | null
  position: number
  equalizer?: EqualizerConfig
  visualizer?: VisualizerConfig
  appearance?: AppearancePreferences
  userPreferences?: UserPreferences
  extensions?: PersistedExtensionState
}

export interface LibrarySnapshot {
  folders: string[]
  folderStatuses?: FolderAvailability[]
  tracks: Track[]
  playlists?: LocalPlaylistRecord[]
  likedTracks?: SourceTrackRef[]
  recentHistory?: RecentTrackEntry[]
  preferences: PlayerPreferences
  notice?: string
}

export interface FolderAvailability {
  path: string
  status: 'available' | 'partial' | 'inaccessible'
  trackCount?: number
}

export interface ZinxDesktopBridge {
  getLibrary(): Promise<LibrarySnapshot>
  addMusicFolder(): Promise<LibrarySnapshot | null>
  rescanFolders(): Promise<LibrarySnapshot>
  rescanFolder(folderPath: string): Promise<LibrarySnapshot>
  removeMusicFolder(folderPath: string): Promise<LibrarySnapshot>
  createPlaylist(input: { name: string; description?: string }): Promise<LibrarySnapshot>
  renamePlaylist(input: { id: string; name: string; description?: string }): Promise<LibrarySnapshot>
  deletePlaylist(input: { id: string }): Promise<LibrarySnapshot>
  addTrackToPlaylist(input: { id: string; trackRef: SourceTrackRef }): Promise<LibrarySnapshot>
  removeTrackFromPlaylist(input: { id: string; trackRef: SourceTrackRef }): Promise<LibrarySnapshot>
  reorderPlaylistTrack(input: { id: string; fromIndex: number; toIndex: number }): Promise<LibrarySnapshot>
  toggleLikedTrack(trackRef: SourceTrackRef): Promise<LibrarySnapshot>
  recordPlayedTrack(trackRef: SourceTrackRef): Promise<LibrarySnapshot>
  savePreferences(preferences: Partial<PlayerPreferences>): Promise<void>
}

declare global {
  interface Window { zinx?: ZinxDesktopBridge }
}
