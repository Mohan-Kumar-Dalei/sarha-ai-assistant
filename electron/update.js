/**
 * Naya version: GitHub Releases se dekho. Mile to Sara ki poori screen par dikhta hai (client/src/Update.jsx);
 * Download dabane par Sara ki website khulti hai aur wahan se Sara-Setup.exe utarta hai, jise user khud chalata hai.
 * Project folder se chalti Sara (developer) mein band: wo hamesha taaza code hi hoti hai.
 */
import { app, net, shell } from "electron";

const LATEST = process.env.SARHA_UPDATE_API || "https://api.github.com/repos/Mohan-Kumar-Dalei/sarha-ai-assistant/releases/latest";
const SITE = "https://sara-ai-assistantt.netlify.app/?update=1#download"; // ye page download khud shuru karta hai (site/src/components/More.jsx)
const EVERY = 6 * 60 * 60_000;

const now = { state: "", next: "", notes: "" }; // "", checking, new, latest, failed
let on = false;
let onNew = () => {};

export const status = () => ({ ...now, version: app.getVersion(), on });

/** "1.0.10" > "1.0.9" */
export function newer(a, b) {
  const x = a.split(".").map(Number);
  const y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

/** tell(status): naya version pehli baar mila. */
export function watch(tell) {
  on = true;
  onNew = tell;
  setTimeout(check, 8000);
  setInterval(check, EVERY);
}

/** Abhi dekho. Internet na ho to pehle mila naya version bhoolte nahi. */
export async function check() {
  if (!on || now.state === "checking") return status();
  const before = { ...now };
  now.state = "checking";
  try {
    const res = await net.fetch(LATEST, { headers: { accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(String(res.status));
    const { tag_name: tag, body } = await res.json();
    const next = /^v?(\d+\.\d+\.\d+)$/.exec(String(tag))?.[1];
    if (!next) throw new Error("no version");
    if (newer(next, app.getVersion())) {
      Object.assign(now, { state: "new", next, notes: String(body || "").slice(0, 3000) });
      if (before.next !== next) onNew(status());
    } else Object.assign(now, { state: "latest", next: "", notes: "" });
  } catch {
    Object.assign(now, before, { state: before.next ? "new" : "failed" });
  }
  return status();
}

/** Website kholo; download wahin se. */
export const download = () => shell.openExternal(SITE);
