// Setup screen aur desktop app ke beech: sirf yahi chaar kaam.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("setup", {
  state: () => ipcRenderer.invoke("setup:state"),
  mongo: () => ipcRenderer.invoke("setup:mongo"),
  node: () => ipcRenderer.invoke("setup:node"),
  link: (which) => ipcRenderer.invoke("setup:link", String(which)),
  save: (form) => ipcRenderer.invoke("setup:save", { gemini: String(form.gemini || ""), pinecone: String(form.pinecone || ""), openrouter: String(form.openrouter || "") }),
});
