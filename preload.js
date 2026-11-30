const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bifrost', {
  isElectron: true,
  getBackendUrl: () => ipcRenderer.invoke('get-backend-url'),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  saveSettings: (settings) => ipcRenderer.send('save-settings', settings),
  selectDirectory: () => ipcRenderer.invoke('select-directory'),
  encryptSecret: (value) => ipcRenderer.invoke('encrypt-secret', value),
  decryptSecret: (value) => ipcRenderer.invoke('decrypt-secret', value),
});
