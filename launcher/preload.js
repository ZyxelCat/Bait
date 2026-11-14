const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("bait", {
  getState: () => ipcRenderer.invoke("bait:get-state"),
  openLog: () => ipcRenderer.invoke("bait:open-log"),
  restart: () => ipcRenderer.invoke("bait:restart"),
  quit: () => ipcRenderer.invoke("bait:quit"),
  onState: (cb) => ipcRenderer.on("bait:state", (_e, s) => cb(s)),
  onLog: (cb) => ipcRenderer.on("bait:log", (_e, line) => cb(line)),
});
