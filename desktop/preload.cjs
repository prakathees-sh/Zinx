const { contextBridge, ipcRenderer } = require('electron')

const bridge = Object.freeze({
  getLibrary: () => ipcRenderer.invoke('library:get'),
  addMusicFolder: () => ipcRenderer.invoke('library:add-folder'),
  rescanFolders: () => ipcRenderer.invoke('library:rescan'),
  rescanFolder: (folderPath) => ipcRenderer.invoke('library:rescan-folder', folderPath),
  removeMusicFolder: (folderPath) => ipcRenderer.invoke('library:remove-folder', folderPath),
  savePreferences: (preferences) => ipcRenderer.invoke('preferences:save', preferences),
})

contextBridge.exposeInMainWorld('zinx', bridge)
