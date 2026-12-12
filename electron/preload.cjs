// Gives the page three window buttons and nothing else from Electron.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('fretlessDesktop', {
  window: action => ipcRenderer.send('fretless:window', String(action)),
  resize: edge => ipcRenderer.send('fretless:resize', String(edge)),
  resizeEnd: () => ipcRenderer.send('fretless:resize-end'),
  onState: callback => ipcRenderer.on('fretless:window-state', (_event, state) => callback(state)),
});
