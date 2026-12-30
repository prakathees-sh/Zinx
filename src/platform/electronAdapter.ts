import type { ZinxDesktopBridge } from '../library/desktopBridge'
import { createPlatformCapabilities, createSupportedCapability, createUnsupportedCapability } from './capabilities.cjs'
import type { FolderSelectionCapability, PlatformAdapter, PlatformId, StorageCapability } from './types'

function detectDesktopPlatformId(): PlatformId {
  if (typeof navigator !== 'undefined' && /win/i.test(navigator.userAgent)) {
    return 'windows-desktop'
  }
  if (typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent)) {
    return 'android'
  }
  return 'linux-desktop'
}

export function createElectronPlatformAdapter(bridge: ZinxDesktopBridge | undefined): PlatformAdapter {
  const hasDesktopBridge = Boolean(bridge)
  const platformId: PlatformId = hasDesktopBridge ? detectDesktopPlatformId() : 'web'

  const capabilities = createPlatformCapabilities({
    folderSelection: hasDesktopBridge
      ? createSupportedCapability()
      : createUnsupportedCapability('Folder selection requires the ZINX desktop bridge.'),
    filesystemAccess: createUnsupportedCapability(
      'Direct filesystem access is confined to the desktop main process for security.',
    ),
    audioPlayback: createSupportedCapability(),
    metadataAndArtwork: hasDesktopBridge
      ? createSupportedCapability()
      : createUnsupportedCapability('Embedded metadata and artwork extraction require the desktop bridge.'),
    persistentStorage: hasDesktopBridge
      ? createSupportedCapability()
      : createUnsupportedCapability('Persistent Store v2 storage requires the desktop bridge.'),
    appConfiguration: hasDesktopBridge
      ? createSupportedCapability()
      : createUnsupportedCapability('Persistent player configuration requires the desktop bridge.'),
    notifications: createUnsupportedCapability('Native OS notifications are not enabled.'),
  })

  if (!bridge) {
    return Object.freeze({
      configuration: Object.freeze({ platformId, hasDesktopBridge: false }),
      capabilities,
    })
  }

  const foldersImpl: FolderSelectionCapability = {
    addMusicFolder: () => bridge.addMusicFolder(),
    rescanFolders: () => bridge.rescanFolders(),
    rescanFolder: (folderPath) => bridge.rescanFolder(folderPath),
    removeMusicFolder: (folderPath) => bridge.removeMusicFolder(folderPath),
  }

  const storageImpl: StorageCapability = {
    loadLibrary: () => bridge.getLibrary(),
    savePreferences: (preferences) => bridge.savePreferences(preferences),
    createPlaylist: (input) => bridge.createPlaylist(input),
    renamePlaylist: (input) => bridge.renamePlaylist(input),
    deletePlaylist: (input) => bridge.deletePlaylist(input),
    addTrackToPlaylist: (input) => bridge.addTrackToPlaylist(input),
    removeTrackFromPlaylist: (input) => bridge.removeTrackFromPlaylist(input),
    reorderPlaylistTrack: (input) => bridge.reorderPlaylistTrack(input),
    toggleLikedTrack: (trackRef) => bridge.toggleLikedTrack(trackRef),
    recordPlayedTrack: (trackRef) => bridge.recordPlayedTrack(trackRef),
  }

  return Object.freeze({
    configuration: Object.freeze({ platformId, hasDesktopBridge: true }),
    capabilities,
    folders: Object.freeze(foldersImpl),
    storage: Object.freeze(storageImpl),
  })
}
