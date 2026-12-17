// Sara ke page aur desktop app ke beech: screen dikhana band hua, dark ya light, aur andar wala browser.
const { contextBridge, ipcRenderer } = require("electron");

const WEB = ["hello", "place", "go", "open", "back", "forward", "reload", "outside", "stop", "close", "duck"];

contextBridge.exposeInMainWorld("desktop", {
  stoppedSharing: () => ipcRenderer.send("sharing", false),
  web: (what, arg) => WEB.includes(what) && ipcRenderer.send(`web:${what}`, arg),
  onWeb: (fn) => {
    ipcRenderer.on("web:state", (_e, state) => fn(state));
    ipcRenderer.on("web:focus", () => fn("focus"));
  },
  onDesk: (fn) => ipcRenderer.on("desk", (_e, state) => fn(state)),
  theme: (mode) => ipcRenderer.send("theme", mode),
  pointer: (look) => ipcRenderer.send("pointer", look),
  keys: () => ipcRenderer.send("keys"), // setup khidki: API keys aur Gmail
  update: (what) => ipcRenderer.invoke("update", String(what ?? "")), // "check", "download", ya sirf haal
  onUpdate: (fn) => ipcRenderer.on("update:new", (_e, found) => fn(found)),
  wake: () => ipcRenderer.send("wake"),
  phone: (what, arg) => ipcRenderer.invoke("phone", what, String(arg ?? "").slice(0, 120)),
  // Anjaan chehra: "on" / "off" (PC band), "save" (photo), "list", "clear"
  guard: (what, jpeg) => ipcRenderer.invoke("guard", String(what), typeof jpeg === "string" ? jpeg : ""),
});
