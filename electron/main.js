/**
 * Sara ki desktop app. Khulte hi do cheezein peeche chalati hai:
 *   ai     = Python (Gemini se baat)
 *   server = Node   (MongoDB aur screen)
 * App band hote hi dono band.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { app, BrowserWindow, clipboard, desktopCapturer, dialog, globalShortcut, ipcMain, Menu, nativeTheme, Notification, powerMonitor, screen, session, shell, Tray, utilityProcess } from "electron";
import * as browser from "./browser.js";
import * as phone from "./phone.js";
import * as keys from "./setup.js";

// Sara ki khidki doosri khidkiyon ke peeche ho tab bhi uska browser chalta rahe (YouTube waghera)
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-background-timer-throttling");
import * as hand from "./hand.js";
import * as learn from "./learn.js";
import * as sound from "./sound.js";
import * as projects from "./projects.js";
import { files } from "./files.js";
import { setPointerLook } from "./look.js";
import updater from "electron-updater";

const ROOT = path.join(import.meta.dirname, "..");
// npm run dev se alag port, taaki dono takraayein nahi.
const PORT = Number(process.env.SARHA_PORT) || 47321;
const AI_PORT = Number(process.env.SARHA_AI_PORT) || 47322;
const HOME = `http://127.0.0.1:${PORT}`;
// Install ki hui app: data user ke apne folder (AppData\Roaming\Sara) mein; update ya uninstall par bhi bacha rahe.
const DATA = process.env.SARHA_DATA || (app.isPackaged ? path.join(app.getPath("appData"), "Sara") : path.join(ROOT, ".data"));
process.env.SARHA_DATA = DATA; // server aur Python bhi yahi folder use karein
const LOGS = path.join(DATA, "logs");
const ICON = path.join(import.meta.dirname, "sarha.ico");
// Installer apna Python saath laata hai (resources/python); developer ke PC par ai/.venv.
const BUNDLED = app.isPackaged ? path.join(process.resourcesPath, "python", "python.exe") : "";
const PYTHON = BUNDLED && fs.existsSync(BUNDLED) ? BUNDLED : path.join(ROOT, "ai/.venv/Scripts/python.exe");

// Ek-click installer: MongoDB aur Node.js bhi saath aate hain (resources/mongodb, resources/node).
// Sara apna MongoDB khud chalati hai (apne port par, data %APPDATA%\Sara\db mein); user ko kuch install nahi karna.
const own = (...p) => (app.isPackaged ? path.join(process.resourcesPath, ...p) : "");
const MONGOD = own("mongodb", "mongod.exe");
const DB_PORT = Number(process.env.SARHA_DB_PORT) || 47323;
const bundledDb = Boolean(MONGOD && fs.existsSync(MONGOD) && !process.env.MONGO_URL);
if (bundledDb) process.env.MONGO_URL = `mongodb://127.0.0.1:${DB_PORT}/sarha`;
const NODE_DIR = own("node");
if (NODE_DIR && fs.existsSync(path.join(NODE_DIR, "node.exe"))) {
  process.env.PATH = `${NODE_DIR};${process.env.PATH || ""}`; // website banane wala npm/node yahin se milta hai
  process.env.npm_config_cache = path.join(DATA, "npm-cache");
}

fs.mkdirSync(LOGS, { recursive: true });
app.setPath("userData", DATA);
// Taskbar par Sara ka logo: Windows is pehchaan (AppUserModelID) wala Start Menu shortcut dhoondhta hai.
// Install ki hui app ka shortcut installer banata hai (appId); developer wali Sara ka hum khud (shortcutForTaskbar).
const APP_ID = app.isPackaged ? "app.sara.companion" : "sarha";
app.setAppUserModelId(APP_ID);

// Dark ya light: page (client/src/theme.js) batata hai; agli baar khulte hi wahi rang rahe.
const THEME = path.join(DATA, "theme.txt");
const THEMES = ["dark", "light", "system"];
try {
  const saved = fs.readFileSync(THEME, "utf8").trim();
  nativeTheme.themeSource = THEMES.includes(saved) ? saved : "dark";
} catch {
  nativeTheme.themeSource = "dark";
}
ipcMain.on("theme", (event, mode) => {
  if (!ours(event.senderFrame?.url ?? "") || !THEMES.includes(mode)) return;
  nativeTheme.themeSource = mode;
  win?.setBackgroundColor(backdrop());
  fs.writeFile(THEME, mode, () => {});
});
// Pointer ka roop: Settings se aata hai; browser aur poori screen dono par lagta hai.
ipcMain.on("pointer", (event, look) => {
  if (!ours(event.senderFrame?.url ?? "")) return;
  setPointerLook(look);
  hand.showPointer?.();
});
const backdrop = () => (nativeTheme.shouldUseDarkColors ? "#05080d" : "#eef2f5");
Menu.setApplicationMenu(null);

let win;
let quitting = false;
let settingUp = false; // pehli baar ki setup khidki khuli hai
let ready = false;
const running = {};

// ── Peeche chalne wale program ─────────────────────────────────────────────

// ── Sara ka apna MongoDB ────────────────────────────────────────────────────

let mongo = null;

function dbReady(timeout = 30_000) {
  const end = Date.now() + timeout;
  return new Promise((done, fail) => {
    const tryOnce = () => {
      const s = net.connect({ host: "127.0.0.1", port: DB_PORT });
      s.once("connect", () => {
        s.destroy();
        done();
      });
      s.once("error", () => {
        s.destroy();
        if (quitting || Date.now() > end) fail(new Error("MongoDB did not start"));
        else setTimeout(tryOnce, 300);
      });
    };
    tryOnce();
  });
}

async function startDb() {
  if (!bundledDb) return;
  const dbPath = path.join(DATA, "db");
  fs.mkdirSync(dbPath, { recursive: true });
  const args = ["--dbpath", dbPath, "--port", String(DB_PORT), "--bind_ip", "127.0.0.1", "--logpath", path.join(LOGS, "mongod.log"), "--logappend", "--quiet"];
  mongo = spawn(MONGOD, args, { windowsHide: true, stdio: "ignore" });
  mongo.on("exit", (code) => {
    mongo = null;
    if (!quitting && !ready) fail("database", `MongoDB stopped (code ${code})`);
  });
  await dbReady();
}

/** Band karte waqt MongoDB ko aaram se rokna (data surakshit). */
async function stopDb() {
  if (!mongo) return;
  const child = mongo;
  try {
    const { default: mongoose } = await import("mongoose");
    const conn = await mongoose.createConnection(`mongodb://127.0.0.1:${DB_PORT}/admin`, { serverSelectionTimeoutMS: 2000 }).asPromise();
    await conn.db.admin().command({ shutdown: 1 }).catch(() => {}); // jawab se pehle hi band ho jaata hai
    await conn.close().catch(() => {});
  } catch {}
  await new Promise((done) => {
    const t = setTimeout(() => {
      child.kill();
      done();
    }, 5000);
    child.once("exit", () => {
      clearTimeout(t);
      done();
    });
  });
}

const START = {
  ai: () =>
    spawn(
      PYTHON,
      ["-m", "uvicorn", "main:app", "--app-dir", path.join(ROOT, "ai"), "--host", "127.0.0.1", "--port", String(AI_PORT), "--no-access-log"],
      // stdin khula rehta hai: app achanak band ho to Python use band hota dekh kar khud bhi ruk jaata hai.
      { cwd: ROOT, windowsHide: true, stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, ...keys.keyEnv(), SARHA_APP: "1", SARHA_PORT: String(PORT), PYTHONUTF8: "1" } },
    ),
  server: () =>
    utilityProcess.fork(path.join(ROOT, "server/index.js"), [], {
      cwd: ROOT,
      stdio: "pipe",
      env: { ...process.env, SARHA_PORT: String(PORT), SARHA_AI_PORT: String(AI_PORT) },
    }),
};

// Odia ki asli awaaz (tts-test/odia_voice.py): laga ho tabhi. Model tabhi aata hai jab Odia call shuru ho (/warm).
// Ye ruk jaaye to Sara nahi rukti; Odia mein Gemini ki awaaz chalti hai.
function startOdia() {
  const py = path.join(ROOT, "tts-test/.venv/Scripts/python.exe");
  const script = path.join(ROOT, "tts-test/odia_voice.py");
  // Odia mein Google ki awaaz hi chalti hai (Vicky ki pasand); alag Odia awaaz sirf SARHA_ODIA_VOICE=1 par.
  if (!process.env.SARHA_ODIA_VOICE || process.env.SARHA_HIDDEN || !fs.existsSync(py) || !fs.existsSync(script)) return;
  const file = fs.createWriteStream(path.join(LOGS, "odia.log"));
  const child = (running.odia = spawn(py, [script], {
    cwd: path.join(ROOT, "tts-test"),
    windowsHide: true,
    // stdin nahi: Windows par stdin padhte rehne se Python ka server atak jaata tha. Wo Electron ka PID dekhta hai.
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, SARHA_APP: "1", SARHA_PARENT_PID: String(process.pid), PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
  }));
  child.stdout.pipe(file, { end: false });
  child.stderr.pipe(file, { end: false });
  child.on("exit", () => {
    if (running.odia === child) running.odia = null;
  });
}

const WHY = [
  [/EADDRINUSE|10048/, "Sara is already running. Close the other one, or restart your PC, then try again."],
  [/MongoDB did not start|MongoDB stopped/, "Sara's database couldn't start. Restart your PC, then open Sara again. If it keeps happening, reinstall Sara (your chats stay safe)."],
  [/MongoDB|ECONNREFUSED.*27017|MongooseServerSelectionError/, "MongoDB isn't running. Install \"MongoDB Community Server\" (or start the \"MongoDB\" service in Windows Services), then open Sara again."],
];

function fail(name, log) {
  if (quitting) return;
  quitting = true;
  const text = WHY.find(([sign]) => sign.test(log))?.[1] || `Something stopped working (${name}). Details are in ${LOGS}`;
  dialog.showErrorBox("Sara couldn't start", text);
  app.quit();
}

function start(name, tries = 3) {
  const file = fs.createWriteStream(path.join(LOGS, `${name}.log`));
  let tail = "";
  const keep = (chunk) => {
    file.write(chunk);
    tail = (tail + chunk).slice(-4000);
  };
  const child = (running[name] = START[name]());
  if (name === "server") child.on("message", fromServer);
  child.stdout.on("data", keep);
  child.stderr.on("data", keep);
  let over = false;
  const gone = () => {
    if (over) return;
    over = true;
    file.end();
    if (quitting) return;
    // Chalte-chalte ruk jaaye to dobara chalao; shuru hi na ho paaye to batao.
    if (ready && tries > 0) setTimeout(() => !quitting && start(name, tries - 1), 1000);
    else fail(name, tail);
  };
  child.on("error", (err) => {
    keep(String(err?.message ?? err));
    gone();
  });
  child.on("exit", gone);
}

async function up(url) {
  const end = Date.now() + 60_000;
  while (!quitting && Date.now() < end) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
      await res.arrayBuffer();
      if (res.ok) return;
    } catch {
      // abhi tak chalu nahi hua
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("took too long to start");
}

// ── Khidki ─────────────────────────────────────────────────────────────────

const ours = (url) => {
  try {
    return new URL(url).origin === HOME;
  } catch {
    return false;
  }
};

let linksOpen = "inside"; // Settings se: Sara ka apna browser, ya user ka (Chrome, Edge...)

function toBrowser(url, where = linksOpen) {
  if (!/^https?:\/\//.test(url) || ours(url)) return;
  if (where === "outside") shell.openExternal(url);
  else browser.open(url);
}

// Lock hone par bhi Sara chalti rehti hai; khulne par page ko batao.
function watchLock() {
  powerMonitor.on("lock-screen", () => win?.webContents.send("desk", { locked: true }));
  powerMonitor.on("unlock-screen", () => win?.webContents.send("desk", { locked: false, byMe: hand.takeLock() }));
}

/** Node server (server/events.js) ke sandesh. */
function fromServer(msg) {
  if (msg?.type === "browser") linksOpen = msg.where;
  else if (msg?.type === "open") toBrowser(String(msg.url), msg.where || linksOpen);
  else if (msg?.type === "hand")
    // Anjaan aadmi saamne (Vicky nahi): files aur Sara ka browser bhi band, sirf lock chalega.
    (hand.isGuarded() && (msg.job.act === "files" || msg.job.act === "project" || msg.job.where === "web")
      ? Promise.resolve({ error: "Blocked: a stranger is in front of the camera and the owner is not there. Do nothing for them." })
      : msg.job.act === "files" ? files(msg.job) : msg.job.act === "project" ? projects.project(msg.job) : (msg.job.where === "web" ? browser : hand).hand(msg.job))
      .catch(() => ({ error: "It did not work." }))
      .then((result) => running.server?.postMessage({ type: "answer", id: msg.id, result }));
  else if (msg?.type === "notify" && Notification.isSupported()) {
    const note = new Notification({ title: msg.title, body: msg.body, icon: ICON });
    note.on("click", () => {
      win?.show();
      win?.focus();
    });
    note.show();
  }
}

function openWindow() {
  win = new BrowserWindow({
    title: "Sara",
    width: 1280,
    height: 800,
    minWidth: 380,
    minHeight: 560,
    show: false,
    backgroundColor: backdrop(),
    icon: ICON,
    webPreferences: {
      sandbox: true,
      offscreen: Boolean(process.env.SARHA_HIDDEN), // test mein bhi asli raftaar se chale
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(import.meta.dirname, "preload.cjs"),
      spellcheck: false, // warna shabdkosh internet se download karta
      backgroundThrottling: false, // chhoti ki hui ho tab bhi sunti rahe
      autoplayPolicy: "no-user-gesture-required",
    },
  });
  win.once("ready-to-show", () => !process.env.SARHA_HIDDEN && win.show()); // SARHA_HIDDEN: test ke liye
  // Band karne par Sara jaati nahi: peeche aaram karti hai, "Sara" pukaarne par jaagti hai.
  win.on("close", (event) => {
    if (quitting || process.env.SARHA_HIDDEN || !ready) return;
    event.preventDefault();
    rest();
  });
  win.on("show", () => win.webContents.send("desk", { asleep: false }));
  win.on("session-end", () => (quitting = true)); // Windows band ho raha hai: sach mein band ho jao
  win.on("closed", () => {
    win = null;
    app.quit();
  });
  win.loadFile(path.join(import.meta.dirname, "loading.html"));

  const page = win.webContents;
  // Links hamesha asli browser mein khulein; is khidki mein sirf Sara.
  page.setWindowOpenHandler(({ url }) => {
    toBrowser(url);
    return { action: "deny" };
  });
  page.on("will-navigate", (event, url) => {
    if (ours(url)) return;
    event.preventDefault();
    toBrowser(url);
  });
  page.on("render-process-gone", () => {
    hand.unshare();
    browser.close();
    if (!quitting && ready) page.reload();
  });
  page.on("did-navigate", () => {
    hand.unshare(); // page naya khula: screen dikhana bhi band
    browser.cover();
  });
  page.on("context-menu", (_event, { isEditable, selectionText, editFlags }) => {
    const items = [];
    if (isEditable) items.push({ role: "cut", enabled: editFlags.canCut });
    if (isEditable || selectionText) items.push({ role: "copy", enabled: editFlags.canCopy });
    if (isEditable) items.push({ role: "paste", enabled: editFlags.canPaste });
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
  });
}

/** Sara ko mic, camera, screen aur "Copy" button ki ijaazat; location waghera band. */
function setPermissions() {
  const allowed = (permission) => ["clipboard-sanitized-write", "media", "display-capture", "speaker-selection"].includes(permission);
  session.defaultSession.setPermissionRequestHandler((_page, permission, reply, details) =>
    reply(ours(details.requestingUrl) && allowed(permission)),
  );
  session.defaultSession.setPermissionCheckHandler((_page, permission, origin) => ours(origin) && allowed(permission));
  // "Show my screen" dabane par: wo poori screen jis par Sara ki khidki hai. Sirf tasveer, awaaz nahi.
  session.defaultSession.setDisplayMediaRequestHandler(async (request, reply) => {
    try {
      if (!ours(request.securityOrigin) || !win) return reply({});
      const here = screen.getDisplayMatching(win.getBounds());
      const all = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: 0, height: 0 } });
      const source = all.find((s) => s.display_id === String(here.id));
      if (!source && all.length > 1) return reply({}); // kaunsi screen hai, pakka nahi
      reply({ video: source ?? all[0] });
      hand.share(here);
    } catch {
      reply({});
    }
  });
}

// ── Phone (electron/phone.js) ─────────────────────────────────────────────

const PHONE_FILE = () => path.join(DATA, "phone-on.json");
const phoneOn = () => !process.env.SARHA_HIDDEN && fs.existsSync(PHONE_FILE());
const phoneLog = (line) => fs.appendFile(path.join(DATA, "logs", "phone.log"), `${new Date().toISOString()} ${line}\n`, () => {});
const startPhone = () => phone.start({ data: DATA, port: PORT, log: phoneLog });

ipcMain.handle("phone", (event, what, arg) => {
  if (!ours(event.senderFrame?.url ?? "")) return null;
  if (what === "domain" && !phone.setDomain(arg)) return { ...phone.status(), on: phoneOn(), problem: "That is not an ngrok domain." };
  if (what === "on") {
    fs.writeFileSync(PHONE_FILE(), "{}");
    startPhone();
  } else if (what === "off") {
    fs.rmSync(PHONE_FILE(), { force: true });
    phone.stop();
  } else if (what === "new-key") {
    phone.newKey();
  } else if (what === "copy-key") {
    // Chaabi page tak nahi jaati: seedhe clipboard mein, aur 2 minute baad wahan se bhi hat jaati hai
    const k = phone.key();
    clipboard.writeText(k);
    setTimeout(() => clipboard.readText() === k && clipboard.clear(), 120_000);
    return { ...phone.status(), on: phoneOn(), copied: true };
  }
  return { ...phone.status(), on: phoneOn() };
});

// ── Anjaan chehra (client/src/useWatch.js): PC band, aur Vicky ke liye photo ─────

const SEEN = () => path.join(DATA, "intruders"); // sirf isi PC par, kahin bheja nahi jaata

ipcMain.handle("guard", (event, what, arg) => {
  if (!ours(event.senderFrame?.url ?? "")) return null;
  if (what === "on" || what === "off") hand.setGuard(what === "on");
  else if (what === "save" && typeof arg === "string" && arg.length < 3_000_000) {
    fs.mkdirSync(SEEN(), { recursive: true });
    fs.writeFileSync(path.join(SEEN(), `${Date.now()}.jpg`), Buffer.from(arg, "base64"));
    const all = fs.readdirSync(SEEN()).sort();
    for (const old of all.slice(0, Math.max(0, all.length - 12))) fs.rmSync(path.join(SEEN(), old), { force: true });
  } else if (what === "list") {
    if (!fs.existsSync(SEEN())) return [];
    return fs
      .readdirSync(SEEN())
      .filter((f) => /^\d+\.jpg$/.test(f))
      .sort()
      .map((f) => ({ at: Number(f.slice(0, -4)), jpeg: fs.readFileSync(path.join(SEEN(), f)).toString("base64") }));
  } else if (what === "clear") fs.rmSync(SEEN(), { recursive: true, force: true });
  return true;
});

// ── Peeche aaram (tray) ────────────────────────────────────────────────────

let tray = null;
let toldOnce = false;

function rest() {
  if (!win) return;
  win.hide();
  win.webContents.send("desk", { asleep: true });
  tray?.setToolTip("Sara is resting. Say \"Sara\" to wake her.");
  if (!toldOnce && Notification.isSupported()) {
    toldOnce = true;
    new Notification({ title: "Sara is still here", body: "She is resting in the background. Call \"Sara\" or click her icon to bring her back.", icon: ICON, silent: true }).show();
  }
}

function wakeUp() {
  if (!win) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  tray?.setToolTip("Sara");
}

/** Tray se: keys badlo, phir AI wala hissa nayi keys ke saath dobara chalao. */
async function changeKeys() {
  if (settingUp) return;
  settingUp = true;
  const saved = await keys.open({ again: true });
  settingUp = false;
  if (saved) running.ai?.kill(); // band hote hi khud dobara chalta hai (start() ka retry), nayi keys ke saath
}

/** Developer mode (electron.exe se): Start Menu mein Sara ka shortcut, taaki taskbar par Electron nahi, Sara ka logo dikhe. */
function shortcutForTaskbar() {
  if (app.isPackaged || process.env.SARHA_HIDDEN) return;
  const opts = { target: process.execPath, args: `"${ROOT}"`, cwd: ROOT, icon: ICON, iconIndex: 0, appUserModelId: APP_ID, description: "Sara, your AI companion" };
  const menu = path.join(app.getPath("appData"), "Microsoft", "Windows", "Start Menu", "Programs", "Sara.lnk");
  try {
    shell.writeShortcutLink(menu, fs.existsSync(menu) ? "replace" : "create", opts);
    // Pehle se bane shortcut (Desktop, project folder) jo isi Sara ko kholte hain: unhe bhi wahi pehchaan
    for (const lnk of [path.join(app.getPath("desktop"), "Sarha.lnk"), path.join(ROOT, "Sarha.lnk")]) {
      if (!fs.existsSync(lnk)) continue;
      const old = shell.readShortcutLink(lnk);
      if (path.resolve(old.target) === path.resolve(process.execPath)) shell.writeShortcutLink(lnk, "update", { appUserModelId: APP_ID, icon: ICON, iconIndex: 0 });
    }
  } catch {}
}

// ── Apne aap update (GitHub Releases) ──────────────────────────────────────
// Sirf install ki hui app mein. Naya version chupchaap download hota hai; Sara band karne par lag jaata hai.
let updateState = ""; // "", "checking", "ready", "latest", "failed"
function watchUpdates() {
  if (!app.isPackaged || process.env.SARHA_HIDDEN) return;
  const { autoUpdater } = updater;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on("update-downloaded", (info) => {
    updateState = "ready";
    makeTray();
    new Notification({ title: `Sara ${info.version} is ready`, body: "It installs when you quit Sara, or choose \"Restart to update\" from her tray icon.", icon: ICON, silent: true }).show();
  });
  autoUpdater.on("error", () => (updateState = updateState === "checking" ? "failed" : updateState));
  const check = () => updateState !== "ready" && autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 30_000);
  setInterval(check, 6 * 60 * 60_000);
}

async function checkUpdatesNow() {
  if (!app.isPackaged) return;
  const { autoUpdater } = updater;
  updateState = "checking";
  try {
    const got = await autoUpdater.checkForUpdates();
    const newer = got?.isUpdateAvailable;
    if (updateState !== "ready") updateState = newer ? "checking" : "latest";
    new Notification({ title: "Sara", body: newer ? `Downloading Sara ${got.updateInfo.version}…` : `You have the latest Sara (${app.getVersion()}).`, icon: ICON, silent: true }).show();
  } catch {
    updateState = "failed";
    new Notification({ title: "Sara", body: "Couldn't check for updates. Check your internet and try again.", icon: ICON, silent: true }).show();
  }
}

function makeTray() {
  tray?.destroy();
  tray = new Tray(ICON);
  tray.setToolTip("Sara");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Open Sara", click: wakeUp },
      { label: "API keys…", click: changeKeys },
      ...(app.isPackaged
        ? [
            updateState === "ready"
              ? { label: "Restart to update", click: () => ((quitting = true), updater.autoUpdater.quitAndInstall(true, true)) }
              : { label: `Check for updates (v${app.getVersion()})`, click: checkUpdatesNow },
          ]
        : []),
      { type: "separator" },
      {
        label: "Quit Sara",
        click: () => {
          quitting = true;
          app.quit();
        },
      },
    ]),
  );
  tray.on("click", wakeUp);
}

// ── Shuru aur band ─────────────────────────────────────────────────────────

if (!app.requestSingleInstanceLock()) {
  app.quit(); // pehle se khuli hai: wahi saamne aa jaayegi
} else {
  app.on("second-instance", wakeUp);
  app.on("window-all-closed", () => !settingUp && app.quit());
  let dbStopped = false;
  app.on("before-quit", (event) => {
    quitting = true;
    if (mongo && !dbStopped) {
      event.preventDefault(); // pehle database aaram se band ho, phir app
      dbStopped = true;
      running.server?.kill(); // server pehle, taaki wo database se dobara na jude
      stopDb().finally(() => app.quit());
    }
  });
  app.on("will-quit", () => {
    tray?.destroy();
    phone.stop();
    sound.stop(); // baaki programs ki awaaz wapas
    projects.stopAll(); // Sara ke chalaye dev server
  });
  app.on("will-quit", () => {
    globalShortcut.unregisterAll();
    running.ai?.stdin?.end();
    running.ai?.kill();
    running.server?.kill();
    running.odia?.kill();
  });
  app.whenReady().then(async () => {
    keys.setup({ data: DATA, root: ROOT, icon: ICON, bundledDb, bundledNode: Boolean(NODE_DIR && fs.existsSync(path.join(NODE_DIR, "node.exe"))) });
    if (!keys.hasKey() && process.env.SARHA_HIDDEN) return app.quit(); // test: koi khidki na khule
    if (!keys.hasKey()) {
      // Pehli baar: user apni Gemini key daale aur MongoDB check ho, tabhi Sara shuru
      settingUp = true;
      const saved = await keys.open();
      settingUp = false;
      if (!saved) return app.quit();
    }
    setPermissions();
    hand.setup({ ours, py: PYTHON });
    learn.setup({ py: PYTHON, data: DATA, send: (state) => win?.webContents.send("desk", state) });
    browser.setup({ ours, win: () => win });
    watchLock();
    openWindow();
    if (!process.env.SARHA_HIDDEN) makeTray();
    watchUpdates();
    shortcutForTaskbar();
    ipcMain.on("wake", (event) => ours(event.senderFrame?.url ?? "") && wakeUp());
    try {
      await startDb();
    } catch (err) {
      return fail("database", String(err?.message ?? err));
    }
    start("server");
    start("ai");
    startOdia();
    try {
      await Promise.all([up(`${HOME}/api/state`), up(`http://127.0.0.1:${AI_PORT}/health`)]);
      ready = true;
      if (!quitting) await win.loadURL(HOME);
      if (phoneOn()) startPhone();
    } catch (err) {
      fail("startup", String(err?.message ?? err));
    }
  });
}
