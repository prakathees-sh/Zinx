const { contextBridge, ipcRenderer } = require('electron')

const bridge = Object.freeze({
  getLibrary: () => ipcRenderer.invoke('library:get'),
  addMusicFolder: () => ipcRenderer.invoke('library:add-folder'),
  rescanFolders: () => ipcRenderer.invoke('library:rescan'),
  savePreferences: (preferences) => ipcRenderer.invoke('preferences:save', preferences),
})

contextBridge.exposeInMainWorld('zinx', bridge)
