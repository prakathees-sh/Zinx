const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('zinx', {
  getLibrary: () => ipcRenderer.invoke('library:get'),
  addMusicFolder: () => ipcRenderer.invoke('library:add-folder'),
  rescanFolders: () => ipcRenderer.invoke('library:rescan'),
  savePreferences: (preferences) => ipcRenderer.invoke('preferences:save', preferences),
})
