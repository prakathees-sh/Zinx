const { contextBridge, ipcRenderer } = require('electron')

const bridge = Object.freeze({
  getLibrary: () => ipcRenderer.invoke('library:get'),
  addMusicFolder: () => ipcRenderer.invoke('library:add-folder'),
  rescanFolders: () => ipcRenderer.invoke('library:rescan'),
  rescanFolder: (folderPath) => ipcRenderer.invoke('library:rescan-folder', folderPath),
  removeMusicFolder: (folderPath) => ipcRenderer.invoke('library:remove-folder', folderPath),
  createPlaylist: (input) => ipcRenderer.invoke('collection:create-playlist', input),
  renamePlaylist: (input) => ipcRenderer.invoke('collection:rename-playlist', input),
  deletePlaylist: (input) => ipcRenderer.invoke('collection:delete-playlist', input),
  addTrackToPlaylist: (input) => ipcRenderer.invoke('collection:add-playlist-track', input),
  removeTrackFromPlaylist: (input) => ipcRenderer.invoke('collection:remove-playlist-track', input),
  reorderPlaylistTrack: (input) => ipcRenderer.invoke('collection:reorder-playlist-track', input),
  toggleLikedTrack: (trackRef) => ipcRenderer.invoke('collection:toggle-like', trackRef),
  recordPlayedTrack: (trackRef) => ipcRenderer.invoke('collection:record-play', trackRef),
  savePreferences: (preferences) => ipcRenderer.invoke('preferences:save', preferences),
  searchStreaming: (query) => ipcRenderer.invoke('streaming:search', query),
  handoffStreamingTrack: (trackRef) => ipcRenderer.invoke('streaming:handoff', trackRef),
  getAudiusStreamUrl: (trackRef) => ipcRenderer.invoke('streaming:audius-stream', trackRef),
  getStreamingAccounts: () => ipcRenderer.invoke('streaming:accounts'),
  connectStreamingAccount: (providerId) => ipcRenderer.invoke('streaming:connect', providerId),
  cancelStreamingConnect: (providerId) => ipcRenderer.invoke('streaming:cancel-connect', providerId),
  disconnectStreamingAccount: (providerId) => ipcRenderer.invoke('streaming:disconnect', providerId),
  refreshStreamingAccount: (providerId) => ipcRenderer.invoke('streaming:refresh', providerId),
})

contextBridge.exposeInMainWorld('zinx', bridge)
