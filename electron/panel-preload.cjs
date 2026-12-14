const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("panel", {
  on: (fn) => ipcRenderer.on("panel", (_e, state) => fn(state)),
  answer: (yes) => ipcRenderer.send("panel:answer", yes === true),
});
