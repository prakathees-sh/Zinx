import type { LibrarySnapshot, PlayerPreferences } from '../library/desktopBridge'
import type { LocalPlaylistRecord, SourceTrackRef } from '../library/types'

export type PlatformId = 'linux-desktop' | 'linux-cli' | 'windows-desktop' | 'android' | 'web'

export type PlatformCapabilityKey =
  | 'folderSelection'
  | 'filesystemAccess'
  | 'audioPlayback'
  | 'metadataAndArtwork'
  | 'persistentStorage'
  | 'appConfiguration'
  | 'notifications'

export interface PlatformCapabilitySupport {
  readonly supported: boolean
  readonly reason?: string
}

export type PlatformCapabilities = Readonly<Record<PlatformCapabilityKey, PlatformCapabilitySupport>>

export interface FolderSelectionCapability {
  addMusicFolder(): Promise<LibrarySnapshot | null>
  rescanFolders(): Promise<LibrarySnapshot>
  rescanFolder(folderPath: string): Promise<LibrarySnapshot>
  removeMusicFolder(folderPath: string): Promise<LibrarySnapshot>
}

export interface StorageCapability {
  loadLibrary(): Promise<LibrarySnapshot>
  savePreferences(preferences: PlayerPreferences): Promise<void>
  createPlaylist(input: { name: string; description?: string }): Promise<LibrarySnapshot>
  renamePlaylist(input: { id: string; name: string; description?: string }): Promise<LibrarySnapshot>
  deletePlaylist(input: { id: string }): Promise<LibrarySnapshot>
  addTrackToPlaylist(input: { id: string; trackRef: SourceTrackRef }): Promise<LibrarySnapshot>
  removeTrackFromPlaylist(input: { id: string; trackRef: SourceTrackRef }): Promise<LibrarySnapshot>
  reorderPlaylistTrack(input: { id: string; fromIndex: number; toIndex: number }): Promise<LibrarySnapshot>
  toggleLikedTrack(trackRef: SourceTrackRef): Promise<LibrarySnapshot>
  recordPlayedTrack(trackRef: SourceTrackRef): Promise<LibrarySnapshot>
}

export interface PlatformConfiguration {
  readonly platformId: PlatformId
  readonly hasDesktopBridge: boolean
}

export interface PlatformAdapter {
  readonly configuration: PlatformConfiguration
  readonly capabilities: PlatformCapabilities
  readonly folders?: FolderSelectionCapability
  readonly storage?: StorageCapability
  /** Optional local playlist snapshot type anchor for cross-platform implementations. */
  readonly _playlistRecordType?: LocalPlaylistRecord
}
