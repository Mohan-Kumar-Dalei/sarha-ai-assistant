// Sara Vicky ka kaam dekh kar seekhti hai: har click (kis cheez par, kis khidki mein, saath mein screen ki tasveer), jo likha, jo key dabayi.
// Sirf Vicky ke "seekho" kehne par chalu hota hai; app mein "Learning" patti dikhti hai; 30 minute baad khud band.
// Password ya OTP wale khane mein likha hua kabhi nahi rakha jaata. Sab kuch sirf isi PC par (.data/lessons).
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { BrowserWindow, clipboard, desktopCapturer, ipcMain, screen } from "electron";

const MAX_EVENTS = 400;
const MAX_FRAMES = 160;
const MAX_MS = 30 * 60_000;
const SECRET = /password|passcode|\botp\b|cvv|\bpin\b|\bupi\b|card number|account number|verification code|one[- ]time|passwort|contraseña/i;

let python = "";
let dataDir = "";
let tell = () => {};
let rec = null;

export function setup({ py, data, send }) {
  python = py;
  dataDir = data;
  tell = send;
  ipcMain.on("teach:note", (event, text) => fromBox(event) && note(text));
  // Done/Cancel: app wahi karti hai jo uske apne button se hota hai (samajhna, batana)
  ipcMain.on("teach:end", (event, act) => fromBox(event) && ["stop", "cancel"].includes(act) && tell({ endLesson: act }));
}

/**
 * Chhota box jo kaam ke upar rehta hai: Vicky har step likh kar samjha sakta hai (bolna call mein chalta hai), aur Done/Cancel.
 * Ye box screen ki tasveer mein nahi aata, aur ismein likha hua recording mein sirf samjhane ki tarah jaata hai.
 */
export function teacher(show = true) {
  const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const width = 400;
  const height = 232;
  const w = new BrowserWindow({
    x: area.x + area.width - width - 20, y: area.y + area.height - height - 20, width, height,
    show: false, frame: false, transparent: true, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, hasShadow: false, title: "Teach Sara",
    webPreferences: { sandbox: true, preload: path.join(import.meta.dirname, "teach-preload.cjs") },
  });
  w.setAlwaysOnTop(true, "floating");
  w.setContentProtection(true);
  w.webContents.on("will-navigate", (e) => e.preventDefault());
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  w.loadFile(path.join(import.meta.dirname, "teach.html")).then(() => {
    if (w.isDestroyed()) return;
    if (show) w.showInactive();
    showState();
  }, () => {});
  return w;
}

const fromBox = (event) => rec?.box && !rec.box.isDestroyed() && event.sender === rec.box.webContents;

/** Likh kar samjhaya hua step: agle click se pehle ya pichhle ke baad, jis waqt likha usi jagah par. */
export function note(text) {
  const t = String(text ?? "").trim().slice(0, 1000);
  if (!rec || !t) return false;
  push(rec, { t: "note", at: secs(rec), text: t });
  return true;
}

function showState() {
  const s = state();
  tell({ learning: s });
  if (rec?.box && !rec.box.isDestroyed()) rec.box.webContents.send("teach", s);
}

const mine = () => new Set(BrowserWindow.getAllWindows().map((w) => w.getNativeWindowHandle().readBigUInt64LE(0).toString()));

/** Seekhte waqt ka apna "aankh" (uia.ps1), taaki Sara ke dusre kaam se na takraye. */
function openEye(r) {
  const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(import.meta.dirname, "uia.ps1")], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
  const waiting = [];
  createInterface({ input: child.stdout }).on("line", (line) => {
    let got = null;
    try {
      got = JSON.parse(line).at ?? null;
    } catch {}
    waiting.shift()?.(got);
  });
  child.on("exit", () => waiting.splice(0).forEach((w) => w(null)));
  child.stdin.on("error", () => {});
  r.ask = (line) =>
    new Promise((done) => {
      const timer = setTimeout(() => done(null), 3000);
      waiting.push((v) => {
        clearTimeout(timer);
        done(v);
      });
      child.stdin.write(`${line}\n`);
    });
  return child;
}

/** Click ke waqt jis screen par click hua uski tasveer (1280 chaudi), aur us par click ki jagah 0-1000 mein. */
async function frame(r, x, y) {
  if (r.frames >= MAX_FRAMES) return {};
  const dip = screen.screenToDipPoint({ x, y });
  const d = screen.getDisplayNearestPoint(dip);
  const scale = Math.min(1, 1280 / d.bounds.width);
  const all = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: Math.round(d.bounds.width * scale), height: Math.round(d.bounds.height * scale) } });
  const shot = all.find((s) => s.display_id === String(d.id)) ?? (all.length === 1 ? all[0] : null);
  const spot = { px: Math.round(((dip.x - d.bounds.x) / d.bounds.width) * 1000), py: Math.round(((dip.y - d.bounds.y) / d.bounds.height) * 1000) };
  if (!shot || shot.thumbnail.isEmpty()) return spot;
  r.frames += 1;
  const file = `${String(r.frames).padStart(2, "0")}.jpg`;
  fs.writeFileSync(path.join(r.dir, file), shot.thumbnail.toJPEG(62));
  return { ...spot, frame: file };
}

const secs = (r) => Math.round((Date.now() - r.began) / 100) / 10;
const push = (r, ev) => {
  if (r.events.length >= MAX_EVENTS) return;
  r.events.push(ev);
  if (r === rec) showState();
};

async function handle(r, ev) {
  if (!r.child) return;
  const ours = mine();
  if (ev.t === "click") {
    const at = (await r.ask(`at ${ev.x} ${ev.y}`)) ?? {};
    if (ours.has(String(at.hwnd))) return; // Sara ki apni khidki (jaise "Done" button)
    const pic = await frame(r, ev.x, ev.y);
    push(r, { t: "click", at: secs(r), button: ev.b, what: at.kind || "", name: at.name || "", window: at.window || "", app: at.app || "", ...pic });
  } else if (ev.t === "typing") {
    r.field = (await r.ask("focus")) ?? {};
  } else if (ev.t === "text") {
    const f = r.field ?? {};
    r.field = null;
    if (ours.has(String(f.hwnd))) return; // Sara se chat mein likha
    const secret = f.password || SECRET.test(`${f.name} ${f.window}`);
    push(r, { t: "type", at: secs(r), text: secret ? "" : ev.s.slice(0, 500), secret, what: f.kind || "", name: f.name || "", window: f.window || "", app: f.app || "" });
  } else if (ev.t === "key") {
    const f = (await r.ask("focus")) ?? {};
    if (ours.has(String(f.hwnd))) return;
    let copied = "";
    if (/^ctrl\+(c|x)$/.test(ev.k) && !f.password && !SECRET.test(`${f.name} ${f.window}`)) {
      await new Promise((res) => setTimeout(res, 250)); // program ko copy karne do
      copied = clipboard.readText().slice(0, 300); // kya copy hua: kaam samajhne ke liye (password wale khane se kabhi nahi)
    }
    push(r, { t: "key", at: secs(r), key: ev.k, window: f.window || "", app: f.app || "", ...(copied && { copied }) });
  } else if (ev.t === "scroll") {
    const dir = ev.d > 0 ? "up" : "down";
    const last = r.events.at(-1);
    if (last?.t === "scroll" && last.dir === dir && secs(r) - last.at < 3) {
      last.times += 1;
      last.at = secs(r);
      return;
    }
    push(r, { t: "scroll", at: secs(r), dir, times: 1 });
  }
}

export const state = () => (rec ? { on: true, name: rec.name, steps: rec.events.length, notes: rec.events.filter((e) => e.t === "note").length, secs: Math.round((Date.now() - rec.began) / 1000) } : { on: false });

/** Seekhna shuru. name: kaam ka naam. */
export function start(name) {
  if (rec) return { error: `You are already learning "${rec.name}". Say stop first.` };
  const dir = path.join(dataDir, "lessons", "current");
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const r = { name: String(name || "New task").slice(0, 80), began: Date.now(), events: [], frames: 0, dir, field: null, line: Promise.resolve() };
  r.eye = openEye(r);
  r.child = spawn(python, ["-B", path.join(import.meta.dirname, "watch.py")], { windowsHide: true, stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, SARHA_PARENT_PID: String(process.pid) } });
  createInterface({ input: r.child.stdout }).on("line", (line) => {
    let ev;
    try {
      ev = JSON.parse(line);
    } catch {
      return;
    }
    if (ev.t === "ready" || ev.t === "error") return;
    r.line = r.line.then(() => handle(r, ev)).catch(() => {}); // ek ke baad ek, sahi kram mein
  });
  r.timer = setTimeout(() => rec === r && stop(true), MAX_MS);
  rec = r;
  if (!process.env.SARHA_HIDDEN) r.box = teacher();
  showState();
  return { started: true };
}

/** Seekhna band. keep=false: sab mita do. Wapas: { name, seconds, events, dir }. */
export async function stop(keep = true) {
  const r = rec;
  if (!r) return { error: "You were not learning anything." };
  rec = null;
  clearTimeout(r.timer);
  if (r.box && !r.box.isDestroyed()) r.box.destroy();
  r.child.kill();
  await Promise.race([r.line, new Promise((res) => setTimeout(res, 4000))]);
  r.eye.kill();
  tell({ learning: state() });
  if (!keep) {
    fs.rmSync(r.dir, { recursive: true, force: true });
    return { cancelled: true };
  }
  return { name: r.name, seconds: Math.round((Date.now() - r.began) / 1000), events: r.events, dir: r.dir };
}
