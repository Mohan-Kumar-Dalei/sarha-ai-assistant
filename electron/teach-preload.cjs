const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("teach", {
  on: (fn) => ipcRenderer.on("teach", (_e, state) => fn(state)),
  note: (text) => ipcRenderer.send("teach:note", String(text)),
  end: (act) => ipcRenderer.send("teach:end", String(act)),
});
