import type { Track } from './types'

export interface PlayerPreferences {
  volume: number
  muted: boolean
  shuffle: boolean
  repeat: 0 | 1 | 2
  currentTrackId: string | null
  position: number
}

export interface LibrarySnapshot {
  folders: string[]
  folderStatuses?: FolderAvailability[]
  tracks: Track[]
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
  savePreferences(preferences: PlayerPreferences): Promise<void>
}

declare global {
  interface Window { zinx?: ZinxDesktopBridge }
}
