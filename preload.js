const { contextBridge, ipcRenderer, webFrame } = require('electron');
contextBridge.exposeInMainWorld('api', {
  setZoom: f => webFrame.setZoomFactor(f),
  viewHeight: () => ipcRenderer.invoke('view:height'),
  scan: () => ipcRenderer.invoke('games:scan'),
  details: id => ipcRenderer.invoke('game:details', id),
  artPick: id => ipcRenderer.invoke('art:pick', id),
  artClear: id => ipcRenderer.invoke('art:clear', id),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSetting: (k, v) => ipcRenderer.invoke('settings:set', k, v),
  exitApp: () => ipcRenderer.invoke('app:exit'),
  power: what => ipcRenderer.invoke('power:action', what),
  addGame: () => ipcRenderer.invoke('games:add'),
  addFolder: () => ipcRenderer.invoke('games:addFolder'),
  hideGame: id => ipcRenderer.invoke('games:hide', id),
  unhideAll: () => ipcRenderer.invoke('games:unhideAll'),
  launch: id => ipcRenderer.invoke('game:launch', id),
  resume: () => ipcRenderer.invoke('game:resume'),
  quit: () => ipcRenderer.invoke('game:quit'),
  onPadFallback: cb => ipcRenderer.on('pad-fallback', () => cb()),
  onPad: cb => ipcRenderer.on('pad', (e, name) => cb(name)),
  onPaused: cb => ipcRenderer.on('game:paused', (e, name) => cb(name)),
  onResumed: cb => ipcRenderer.on('game:resumed', () => cb())
});
