/**
 * Pehli baar ki setup screen: user apni Gemini key (zaroori), Pinecone key (yaadon ke liye) aur OpenRouter key
 * (research/website mein Gemini atke to bachaav) daalta hai,
 * aur dekhta hai ki MongoDB is PC par chal raha hai. Keys sirf isi PC par, Windows ki taala-chaabi
 * (safeStorage) se band karke rakhi jaati hain; kabhi log nahi hoti.
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { BrowserWindow, ipcMain, safeStorage, shell } from "electron";

let opts = { data: "", root: "", icon: "", bundledDb: false, bundledNode: false };
const file = () => path.join(opts.data, "keys.json");

export function setup(o) {
  opts = { ...opts, ...o };
}

function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(file(), "utf8"));
    const open = (v) => {
      if (!v) return "";
      if (raw.locked && safeStorage.isEncryptionAvailable()) return safeStorage.decryptString(Buffer.from(v, "base64"));
      return raw.locked ? "" : v;
    };
    return { gemini: open(raw.gemini), pinecone: open(raw.pinecone), openrouter: open(raw.openrouter) };
  } catch {
    return { gemini: "", pinecone: "", openrouter: "" };
  }
}

function save(keys) {
  const locked = safeStorage.isEncryptionAvailable();
  const close = (v) => (!v ? "" : locked ? safeStorage.encryptString(v).toString("base64") : v);
  fs.mkdirSync(opts.data, { recursive: true });
  fs.writeFileSync(file(), JSON.stringify({ locked, gemini: close(keys.gemini), pinecone: close(keys.pinecone), openrouter: close(keys.openrouter) }), { mode: 0o600 });
}

/** Python ko di jaane wali keys (jo setup screen par daali gayi). */
export function keyEnv() {
  const k = load();
  return { ...(k.gemini && { GEMINI_API_KEY: k.gemini }), ...(k.pinecone && { PINECONE_API_KEY: k.pinecone }), ...(k.openrouter && { OPENROUTER_API_KEY: k.openrouter }) };
}

/** Gemini key kahin se mil rahi hai? (setup screen, ya developer ki apni .env / keys file) */
export function hasKey() {
  if (load().gemini || process.env.GEMINI_API_KEY || process.env.SARHA_KEYS_FILE) return true;
  try {
    return /^\s*GEMINI_API_KEY\s*=\s*\S{20,}/m.test(fs.readFileSync(path.join(opts.root, "ai/.env"), "utf8"));
  } catch {
    return false;
  }
}

function mongoUp() {
  const url = new URL((process.env.MONGO_URL || "mongodb://127.0.0.1:27017").replace(/^mongodb(\+srv)?:/, "http:"));
  return new Promise((done) => {
    const s = net.connect({ host: url.hostname, port: Number(url.port) || 27017 });
    const end = (ok) => {
      s.destroy();
      done(ok);
    };
    s.setTimeout(1500, () => end(false));
    s.once("connect", () => end(true));
    s.once("error", () => end(false));
  });
}

/** Node.js laga hai? (website banane ke liye npm chahiye; Sara khud iske bina chalti hai) */
const nodeUp = () => new Promise((done) => execFile("node", ["--version"], { windowsHide: true, timeout: 5000 }, (err, out) => done(err ? "" : String(out).trim())));

async function checkGemini(key) {
  try {
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", {
      headers: { "x-goog-api-key": key },
      signal: AbortSignal.timeout(12000),
    });
    if (res.ok) return "";
    if ([400, 401, 403].includes(res.status)) return "Google didn't accept this Gemini key. Copy it again from AI Studio.";
    return `Google answered with an error (${res.status}). Try again in a minute.`;
  } catch {
    return "Couldn't reach Google. Check your internet and try again.";
  }
}

async function checkPinecone(key) {
  try {
    const res = await fetch("https://api.pinecone.io/indexes", {
      headers: { "Api-Key": key, "X-Pinecone-API-Version": "2025-10" },
      signal: AbortSignal.timeout(12000),
    });
    if (res.ok) return "";
    if ([401, 403].includes(res.status)) return "Pinecone didn't accept this key. Copy it again from the Pinecone console.";
    return `Pinecone answered with an error (${res.status}). Try again in a minute.`;
  } catch {
    return "Couldn't reach Pinecone. Check your internet and try again.";
  }
}

async function checkOpenRouter(key) {
  try {
    const res = await fetch("https://openrouter.ai/api/v1/key", { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(12000) });
    if (res.ok) return "";
    if ([401, 403].includes(res.status)) return "OpenRouter didn't accept this key. Copy it again from openrouter.ai.";
    return `OpenRouter answered with an error (${res.status}). Try again in a minute.`;
  } catch {
    return "Couldn't reach OpenRouter. Check your internet and try again.";
  }
}

const LINKS = {
  openrouter: "https://openrouter.ai/settings/keys",
  gemini: "https://aistudio.google.com/apikey",
  pinecone: "https://app.pinecone.io/",
  mongo: "https://www.mongodb.com/try/download/community",
  node: "https://nodejs.org/en/download",
};

/**
 * Setup khidki kholo. Save hone par true; user ne band kar di to false.
 * again = tray se "API keys" (pehle se keys hain, sirf badalni hain).
 */
export function open({ again = false } = {}) {
  return new Promise((done) => {
    const win = new BrowserWindow({
      width: 620,
      height: opts.bundledDb && opts.bundledNode ? 860 : 1000, // ek-click installer mein sirf keys
      resizable: false,
      maximizable: false,
      title: "Set up Sara",
      icon: opts.icon,
      backgroundColor: "#05080d",
      autoHideMenuBar: true,
      webPreferences: { preload: path.join(import.meta.dirname, "setup-preload.cjs"), contextIsolation: true, sandbox: true },
    });
    let saved = false;
    const mine = (e) => e.sender === win.webContents;
    const handlers = {
      "setup:state": async (e) => {
        if (!mine(e)) return null;
        const k = load();
        const [mongo, node] = await Promise.all([opts.bundledDb || mongoUp(), opts.bundledNode ? "included" : nodeUp()]);
        return { again, mongo, node, bundledDb: opts.bundledDb, bundledNode: opts.bundledNode, hasGemini: Boolean(k.gemini), hasPinecone: Boolean(k.pinecone), hasOpenRouter: Boolean(k.openrouter) };
      },
      "setup:mongo": async (e) => (mine(e) ? mongoUp() : false),
      "setup:node": async (e) => (mine(e) ? nodeUp() : ""),
      "setup:link": (e, which) => {
        if (mine(e) && LINKS[which]) shell.openExternal(LINKS[which]);
      },
      "setup:save": async (e, form) => {
        if (!mine(e)) return { error: "Not allowed." };
        const old = load();
        const gemini = String(form?.gemini ?? "").trim() || old.gemini;
        const pinecone = String(form?.pinecone ?? "").trim() || old.pinecone;
        const openrouter = String(form?.openrouter ?? "").trim() || old.openrouter;
        if (!/^[\w.-]{30,}$/.test(gemini)) return { field: "gemini", error: "Paste your Gemini API key. It is a long code that often starts with AIza." };
        if (pinecone && !/^[\w-]{20,}$/.test(pinecone)) return { field: "pinecone", error: "That doesn't look like a Pinecone key. It usually starts with pcsk_." };
        if (openrouter && !/^sk-or-[\w-]{20,}$/.test(openrouter)) return { field: "openrouter", error: "That doesn't look like an OpenRouter key. It starts with sk-or-." };
        if (gemini !== old.gemini) {
          const bad = await checkGemini(gemini);
          if (bad) return { field: "gemini", error: bad };
        }
        if (pinecone && pinecone !== old.pinecone) {
          const bad = await checkPinecone(pinecone);
          if (bad) return { field: "pinecone", error: bad };
        }
        if (openrouter && openrouter !== old.openrouter) {
          const bad = await checkOpenRouter(openrouter);
          if (bad) return { field: "openrouter", error: bad };
        }
        if (!opts.bundledDb && !(await mongoUp())) return { field: "mongo", error: "MongoDB isn't running yet. Install it (see step 3), then press Check again." };
        save({ gemini, pinecone, openrouter });
        saved = true;
        setTimeout(() => win.close(), 600);
        return { ok: true };
      },
    };
    for (const [name, fn] of Object.entries(handlers)) {
      ipcMain.removeHandler(name);
      ipcMain.handle(name, fn);
    }
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    win.on("closed", () => {
      for (const name of Object.keys(handlers)) ipcMain.removeHandler(name);
      done(saved);
    });
    win.loadFile(path.join(import.meta.dirname, "setup.html"));
  });
}
