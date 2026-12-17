// Setup screen aur desktop app ke beech: sirf yahi kaam.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("setup", {
  state: () => ipcRenderer.invoke("setup:state"),
  mongo: () => ipcRenderer.invoke("setup:mongo"),
  node: () => ipcRenderer.invoke("setup:node"),
  link: (which) => ipcRenderer.invoke("setup:link", String(which)),
  mailOff: () => ipcRenderer.invoke("setup:mail-off"),
  save: (form) => ipcRenderer.invoke("setup:save", Object.fromEntries(["gemini", "pinecone", "openrouter", "mailUser", "mailPass"].map((k) => [k, String(form[k] || "")]))),
});
