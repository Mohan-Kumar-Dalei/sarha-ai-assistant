/**
 * Apne aap update (GitHub Releases), sirf install ki hui app mein. Naya version chupchaap download hota hai;
 * Sara band karne par lag jaata hai, ya Settings > Updates / tray ke "Restart to update" se turant.
 */
import { app } from "electron";
import updater from "electron-updater";

const { autoUpdater } = updater;
const now = { state: "", next: "", percent: 0 }; // "", checking, downloading, ready, latest, failed
let on = false;

const set = (fields) => Object.assign(now, fields);
export const status = () => ({ ...now, version: app.getVersion(), on });

/** onReady(version): download poora, lagne ko taiyaar. */
export function watch(onReady) {
  on = true;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on("update-available", (info) => set({ state: "downloading", next: info.version, percent: 0 }));
  autoUpdater.on("update-not-available", () => set({ state: "latest", next: "" }));
  autoUpdater.on("download-progress", (p) => set({ percent: Math.round(p.percent) }));
  autoUpdater.on("update-downloaded", (info) => {
    set({ state: "ready", next: info.version, percent: 100 });
    onReady(info.version);
  });
  autoUpdater.on("error", () => now.state !== "ready" && set({ state: "failed" }));
  setTimeout(check, 30_000);
  setInterval(check, 6 * 60 * 60_000);
}

/** Abhi dekho. Download chal raha ho ya ho chuka ho to dobara nahi. */
export async function check() {
  if (!on || ["checking", "downloading", "ready"].includes(now.state)) return status();
  set({ state: "checking" });
  try {
    const got = await autoUpdater.checkForUpdates();
    got?.downloadPromise?.catch(() => {}); // galti "error" wale sandesh se aati hai
  } catch {
    set({ state: "failed" });
  }
  return status();
}

/** Installer chalao aur naye version mein khulo. Pehle Sara ke peeche wale program band ho chuke hone chahiye. */
export const install = () => autoUpdater.quitAndInstall(true, true);
