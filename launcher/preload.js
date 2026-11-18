const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("bait", {
  getState: () => ipcRenderer.invoke("bait:get-state"),
  openLog: () => ipcRenderer.invoke("bait:open-log"),
  openUrl: (url) => ipcRenderer.invoke("bait:open-url", url),
  restart: () => ipcRenderer.invoke("bait:restart"),
  quit: () => ipcRenderer.invoke("bait:quit"),
  onState: (cb) => ipcRenderer.on("bait:state", (_e, s) => cb(s)),
  onLog: (cb) => ipcRenderer.on("bait:log", (_e, line) => cb(line)),
  // чат
  chat: (text) => ipcRenderer.send("bait:chat", text),
  stop: () => ipcRenderer.send("bait:stop"),
  newChat: () => ipcRenderer.invoke("bait:new-chat"),
  sessionsList: () => ipcRenderer.invoke("bait:sessions-list"),
  sessionsSearch: (q) => ipcRenderer.invoke("bait:sessions-search", q),
  sessionExport: (id) => ipcRenderer.invoke("bait:session-export", id),
  clipboardWrite: (text) => ipcRenderer.invoke("bait:clipboard-write", text),
  sessionOpen: (id) => ipcRenderer.invoke("bait:session-open", id),
  sessionDelete: (id) => ipcRenderer.invoke("bait:session-delete", id),
  sessionsCurrent: () => ipcRenderer.invoke("bait:sessions-current"),
  onChat: (cb) => ipcRenderer.on("bait:chat-event", (_e, ev) => cb(ev)),
  // голос
  voiceListen: () => ipcRenderer.invoke("bait:voice-listen"),
  voiceCancel: () => ipcRenderer.invoke("bait:voice-cancel"),
  voiceStop: () => ipcRenderer.invoke("bait:voice-stop"),
  voiceSpeak: (text) => ipcRenderer.invoke("bait:voice-speak", text),
  voicesList: () => ipcRenderer.invoke("bait:voices"),
  settingsGet: () => ipcRenderer.invoke("bait:settings-get"),
  settingsSet: (patch) => ipcRenderer.invoke("bait:settings-set", patch),
  // обновления
  updateCheck: () => ipcRenderer.invoke("bait:update-check"),
  updateVersion: () => ipcRenderer.invoke("bait:update-version"),
  updateOpen: (url) => ipcRenderer.invoke("bait:update-open", url),
});
