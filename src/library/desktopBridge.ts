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
  tracks: Track[]
  preferences: PlayerPreferences
  notice?: string
}

export interface ZinxDesktopBridge {
  getLibrary(): Promise<LibrarySnapshot>
  addMusicFolder(): Promise<LibrarySnapshot | null>
  rescanFolders(): Promise<LibrarySnapshot>
  savePreferences(preferences: PlayerPreferences): Promise<void>
}

declare global {
  interface Window { zinx?: ZinxDesktopBridge }
}
