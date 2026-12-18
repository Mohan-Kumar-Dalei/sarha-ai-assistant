/**
 * Sara ka haath, user ki screen par. Volume, program kholna jaise seedhe hukm kabhi bhi; baaki sirf
 * jab user "Show my screen" dabakar screen dikha raha ho:
 *   border = screen dikh rahi hai (laal), ya Sara kaam kar rahi hai (neela)
 *   arrow  = Sara kahan dikha rahi hai ya kya daba rahi hai
 *   "Allow?" = jab kuch aisa karna ho jo user ne kaha nahi (ya Settings mein "pehle poocho" chalu ho)
 * Esc dabate hi Sara ka kaam ruk jaata hai. Ye khidkiyaan screen ki tasveer mein nahi aatin.
 */
import * as learn from "./learn.js";
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { BrowserWindow, clipboard, desktopCapturer, globalShortcut, ipcMain, powerMonitor, screen } from "electron";
import { pointerLook } from "./look.js";

const HIDDEN = Boolean(process.env.SARHA_HIDDEN); // test: kuch dikhta nahi, kuch dabta nahi
const WAIT = 100_000; // "Allow" ka intezaar
const WAIT_SAVE = 10 * 60_000; // sikhaye hue kaam mein Save se pehle: user aaram se dekh le
const SAVE = { title: "Shall I save this?", yes: "Save", no: "Don't save" };
const GLIDE = 380; // arrow ke pahunchne ka samay
const STEP = { click: "Click", double_click: "Double-click", right_click: "Right-click", scroll_up: "Scroll up on", scroll_down: "Scroll down on", open_app: "Open" };

let shared = null; // kaunsi screen dikhayi ja rahi hai
let own = false; // user ne nahi dikhayi; Sara ne kaam ke liye khud li
let lockedByMe = ""; // Sara ne kyun lock kiya: "stranger" (anjaan aadmi), "attention" (Vicky baat nahi kar rahe the), warna ""
let guarded = false; // anjaan chehra saamne, Vicky nahi: PC par koi kaam nahi
let glass = null; // poori screen par sheesha: border aur arrow
let card = null; // "Allow?" wali khidki
let python;
let busy = false;
let working = false; // koi kaam chal raha hai
let stopped = false; // user ne Esc dabaya
let idle; // Python beech mein band ho jaaye to bhi Esc aur border chhoot jaayein

const alive = (w) => w && !w.isDestroyed();

const panel = (bounds) => {
  const w = new BrowserWindow({
    ...bounds,
    show: false, frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, focusable: false, hasShadow: false, thickFrame: false, title: "Sara",
    webPreferences: { sandbox: true, preload: path.join(import.meta.dirname, "panel-preload.cjs"), backgroundThrottling: false },
  });
  w.setBounds(bounds); // Windows banate waqt taskbar jitna kaat deta hai
  w.setAlwaysOnTop(true, "screen-saver");
  w.setContentProtection(true);
  w.webContents.on("will-navigate", (e) => e.preventDefault());
  w.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  return w;
};

async function load(w, file) {
  await w.loadFile(path.join(import.meta.dirname, file));
  if (w.isDestroyed() || HIDDEN) return;
  w.showInactive();
}

const draw = (state) => alive(glass) && glass.webContents.send("panel", state);

/** Settings mein roop badla: dikh rahe pointer par bhi lagao. */
export function showPointer() {
  draw({ look: pointerLook() });
}

/** Screen dikhana shuru: border. */
export function share(display, working = false) {
  unshare();
  shared = { id: display.id, bounds: display.bounds };
  const mine = (glass = panel(display.bounds));
  mine.setIgnoreMouseEvents(true); // click aar-paar jaata hai
  load(mine, "glass.html")
    .then(() => {
      if (glass !== mine) return;
      mine.setBounds(shared.bounds);
      draw({ border: true, look: pointerLook() });
      if (working && alive(glass)) draw({ working: true });
    })
    .catch(() => {});
}

export function unshare() {
  own = false;
  shared = null;
  finish();
  if (alive(glass)) glass.destroy();
  if (alive(card)) card.destroy();
  glass = card = null;
}

function begin() {
  stopped = false;
  working = true;
  if (!HIDDEN) globalShortcut.register("Escape", () => {
    stopped = true;
    if (alive(card)) card.destroy();
    finish();
  });
  draw({ working: true });
  return { done: true };
}

function finish() {
  clearTimeout(idle);
  if (alive(card)) card.destroy(); // ruk gaye: khula "Allow?" ab kuch nahi karega
  if (working && !HIDDEN) globalShortcut.unregister("Escape");
  working = false;
  draw({ working: false, arrow: null });
  if (own) unshare(); // kaam khatam: Sara ki li hui screen chhod do
  return { done: true };
}

/** Kaam shuru, par user ne screen nahi dikhayi: jis screen par mouse hai, wahi. Neela border dikhta rahega. */
function claim() {
  share(screen.getDisplayNearestPoint(screen.getCursorScreenPoint()), true);
  own = true;
}

/** Lock, sleep, restart, shutdown. Vicky ko turant chahiye (2026-12-13): restart/shutdown 4 second mein, bas Sara ka bye bolne bhar ka waqt. */
const POWER = {
  lock: ["rundll32.exe", ["user32.dll,LockWorkStation"]],
  sleep: ["powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)"]],
  // /t 0: Windows zabardasti band nahi karta, to bina save kiya kaam ho to wo poochh leta hai.
  restart: ["shutdown.exe", ["/r", "/t", "0"]],
  shutdown: ["shutdown.exe", ["/s", "/t", "0"]],
  cancel: ["shutdown.exe", ["/a"]],
};

let soon = null; // restart/shutdown ka chhota intezaar

function power(key, why) {
  if (!POWER[key]) return { error: "Unknown power action." };
  if (key === "lock") lockedByMe = ["stranger", "attention"].includes(why) ? why : "";
  // Busy Vicky ka dhyan: sirf tab jab wo sach mein PC chala rahe hon (2 minute ke andar mouse/keyboard).
  if (key === "lock" && why === "attention" && powerMonitor.getSystemIdleTime() > 120) return { skipped: true };
  if (key === "cancel" && soon) {
    clearTimeout(soon);
    soon = null;
    return { done: true };
  }
  if (HIDDEN) return { done: true };
  if (key === "restart" || key === "shutdown") {
    clearTimeout(soon);
    const [file, args] = POWER[key];
    soon = setTimeout(() => {
      soon = null;
      execFile(file, args, { windowsHide: true }, () => {});
    }, 4000);
    return { done: true };
  }
  const [file, args] = POWER[key];
  return new Promise((done) =>
    execFile(file, args, { windowsHide: true, timeout: 15_000 }, (err) =>
      done(!err || key === "sleep" ? { done: true } : { error: key === "cancel" ? "Nothing was waiting to restart or shut down." : "Windows did not allow it." }),
    ),
  );
}

/** Unlock hone par: kya Sara ne anjaan aadmi ki wajah se lock kiya tha? Ek hi baar sach. */
export function takeLock() {
  const was = lockedByMe;
  lockedByMe = "";
  return was;
}

/** Windows se: saamne wali khidki aur taskbar mein kya dabaya ja sakta hai (uia.ps1). Tasveer se andaza lagane se zyada pakka. */
let eye;
let eyeWaiting = [];
function warmEye() {
  if (eye) return;
  const child = (eye = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(import.meta.dirname, "uia.ps1")], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] }));
  const gone = () => {
    if (eye === child) eye = undefined;
    for (const w of eyeWaiting.splice(0)) w(null);
  };
  createInterface({ input: child.stdout }).on("line", (line) => {
    let got = null;
    try {
      got = JSON.parse(line);
    } catch {}
    eyeWaiting.shift()?.(got);
  });
  child.stdin.on("error", () => {});
  child.on("error", gone);
  child.on("close", gone);
}

/** [{n, kind, name, x, y}] x, y 0 se 1, is screen ke hisaab se. 2.5 s mein na mile to khaali. */
async function things(here) {
  if (HIDDEN) return [];
  warmEye();
  const mine = BrowserWindow.getAllWindows().map((w) => w.getNativeWindowHandle().readBigUInt64LE(0).toString());
  const got = await new Promise((done) => {
    const timer = setTimeout(() => done(null), 2500);
    eyeWaiting.push((v) => {
      clearTimeout(timer);
      done(v);
    });
    eye.stdin.write(`look ${mine.join(",")}\n`);
  });
  const b = here.bounds;
  const seen = new Set();
  const out = [];
  for (const t of got?.things ?? []) {
    // Browser ka tab: naam wale sire par, kyunki chhote tab ke beech mein band karne wala "x" hota hai
    const mid = screen.screenToDipPoint({ x: t.x + (t.kind === "tab" ? Math.min(t.w / 2, 24) : t.w / 2), y: t.y + t.h / 2 });
    const x = (mid.x - b.x) / b.width;
    const y = (mid.y - b.y) / b.height;
    if (x < 0 || x > 1 || y < 0 || y > 1) continue;
    const key = `${t.kind}|${t.name}|${Math.round(x * 200)}|${Math.round(y * 200)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    // w, h: tasveer se chuni jagah kis cheez ke upar hai, ye jaanne ke liye (screen.py)
    const { x: left, y: top } = screen.screenToDipPoint({ x: t.x, y: t.y });
    const box = { left: (left - b.x) / b.width, top: (top - b.y) / b.height, w: (2 * (screen.screenToDipPoint({ x: t.x + t.w / 2, y: t.y }).x - left)) / b.width, h: (2 * (mid.y - top)) / b.height };
    out.push({ n: out.length + 1, kind: t.from === "taskbar" ? `taskbar ${t.kind}` : t.kind, name: t.name, x, y, ...box, here: true });
  }
  return { window: got?.title ?? "", things: out };
}

/** Dikhayi ja rahi screen ki abhi ki tasveer, aur us par kya-kya hai. */
async function look(sharp) {
  if (HIDDEN) return { picture: fs.readFileSync(path.join(process.env.SARHA_DATA, "screen.jpg")).toString("base64") };
  const here = screen.getAllDisplays().find((d) => d.id === shared.id);
  if (!here) return { error: "That screen is gone." };
  const [shot, parts] = await Promise.all([picture(here, sharp), things(here).catch(() => ({ things: [] }))]);
  return shot.error ? shot : { ...shot, ...parts };
}

/** PC ka sawaal: Sara khud screen dekh le, "Show my screen" ke bina. Jo screen dikhayi ja rahi hai, warna jahan mouse hai. */
async function peek() {
  if (HIDDEN) return { picture: fs.readFileSync(path.join(process.env.SARHA_DATA, "screen.jpg")).toString("base64"), window: "" };
  const here = (shared && screen.getAllDisplays().find((d) => d.id === shared.id)) ?? screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const late = new Promise((r) => setTimeout(() => r({ window: "" }), 1500));
  const [shot, parts] = await Promise.all([picture(here), Promise.race([things(here).catch(() => ({ window: "" })), late])]);
  return shot.error ? shot : { picture: shot.picture, window: parts?.window ?? "" };
}

/** sharp: sikhaya hua kaam. Sheet ke chhote akshar bhi padhe jaayein, isliye asli pixel tak (2400 chaudi). */
async function picture(here, sharp) {
  const scale = Math.min(sharp ? here.scaleFactor : 1, (sharp ? 2400 : 1600) / here.bounds.width);
  const size = { width: Math.round(here.bounds.width * scale), height: Math.round(here.bounds.height * scale) };
  const all = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: size });
  const mine = all.find((s) => s.display_id === String(here.id)) ?? (all.length === 1 ? all[0] : null);
  if (!mine || mine.thumbnail.isEmpty()) return { error: "The screen could not be seen." };
  return { picture: mine.thumbnail.toJPEG(sharp ? 80 : 72).toString("base64") };
}

/**
 * User se poochho: true (Allow), false (Don't) ya null (jawab nahi aaya).
 * apart(khidki): PC ke kaam se alag, badi khidki (mail.js); Esc ya PC ka kaam khatam hone se band nahi hoti.
 * save: sikhaye hue kaam mein Save se pehle; badi khidki, lamba intezaar, button par "Save".
 */
export function ask(what, low, near, apart, save) {
  return new Promise((done) => {
    const area = (near ? screen.getDisplayMatching(near) : (screen.getAllDisplays().find((d) => d.id === shared.id) ?? screen.getPrimaryDisplay())).workArea;
    const width = Math.min(480, area.width - 32);
    const height = apart ? Math.min(520, area.height - 32) : save ? Math.min(400, area.height - 32) : 280;
    // Jis cheez par arrow hai use dhake nahi.
    const y = low ? area.y + 24 : area.y + area.height - height - 24;
    const mine = panel({ x: Math.round(area.x + (area.width - width) / 2), y: apart ? Math.round(area.y + (area.height - height) / 2) : y, width, height });
    if (apart) apart(mine);
    else card = mine;
    let over = false;
    const end = (yes) => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      ipcMain.off("panel:answer", hear);
      if (alive(mine)) mine.destroy();
      if (card === mine) card = null;
      done(yes);
    };
    const hear = (event, yes) => event.sender === mine.webContents && end(yes === true);
    const timer = setTimeout(() => end(null), save ? WAIT_SAVE : WAIT);
    ipcMain.on("panel:answer", hear);
    mine.on("closed", () => end(false));
    load(mine, "ask.html")
      .then(() => alive(mine) && mine.webContents.send("panel", { what, ...(save && SAVE) }))
      .catch(() => end(false));
  });
}

/** Asli mouse/keyboard. hand.py chalu rehta hai; ek ke baad ek kaam. */
let helper;
let answer;
export function warm() {
  if (helper) return;
  const child = (helper = spawn(python, ["-B", path.join(import.meta.dirname, "hand.py")], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] }));
  const gone = () => {
    if (helper === child) helper = undefined;
    answer?.(false);
  };
  createInterface({ input: child.stdout }).on("line", (line) => answer?.(line.trim() === "ok"));
  child.stdin.on("error", () => {});
  child.on("error", gone);
  child.on("close", gone);
}

function act(job) {
  return new Promise((done) => {
    warm();
    const timer = setTimeout(() => helper?.kill(), 30_000);
    answer = (ok) => {
      clearTimeout(timer);
      answer = undefined;
      done(ok);
    };
    helper.stdin.write(`${JSON.stringify({ ...job, dry: HIDDEN })}\n`);
  });
}

// ── Program kholna: Start menu mein jo hai wahi ────────────────────────────

let apps;
function startMenu() {
  apps ??= new Promise((done) =>
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8; ConvertTo-Json @(Get-StartApps)"], { windowsHide: true, timeout: 20_000, maxBuffer: 4e6 }, (err, out) => {
      try {
        done(JSON.parse(out).filter((a) => a.Name && a.AppID));
      } catch {
        apps = undefined;
        done([]);
      }
    }),
  );
  return apps;
}

// Log jo naam bolte hain -> Start menu ka naam
const ALIAS = {
  "vs code": "Visual Studio Code", vscode: "Visual Studio Code", vs: "Visual Studio Code", "visual code": "Visual Studio Code", code: "Visual Studio Code",
  chrome: "Google Chrome", "ms word": "Word", "microsoft word": "Word", "ms excel": "Excel", "microsoft excel": "Excel", powerpoint: "PowerPoint", ppt: "PowerPoint",
  cmd: "Command Prompt", "command prompt": "Command Prompt", terminal: "Terminal", "file explorer": "File Explorer", explorer: "File Explorer", "my computer": "File Explorer",
  "this pc": "File Explorer", "file manager": "File Explorer", files: "File Explorer", calculator: "Calculator", calc: "Calculator", settings: "Settings",
  "control panel": "Control Panel", edge: "Microsoft Edge", paint: "Paint", camera: "Camera", screenshot: "Snipping Tool", "screenshot tool": "Snipping Tool",
  "voice recorder": "Sound Recorder", "music player": "Media Player", "video player": "Media Player", "play store": "Microsoft Store", "app store": "Microsoft Store",
  notes: "Sticky Notes", "task scheduler": "Task Scheduler", "ms teams": "Microsoft Teams", "pdf reader": "Adobe Acrobat", pdf: "Adobe Acrobat", "ets 2": "Euro Truck Simulator 2", ets2: "Euro Truck Simulator 2",
};
const FILLER = /\b(app|application|program|programme|software|desktop|the|open|ms|microsoft|browser|wala|waala|kholo|chalao)\b/g;
const JUNK = /uninstall|\bhelp\b|readme|manual|website|release notes|faq|documentation|what is new|reset preferences/i;
const plain = (s) => s.toLowerCase().replace(/\+\+/g, " plus plus ").replace(/\+/g, " plus ").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const tight = (s) => s.replace(/ /g, "");
/** "photo shop" -> "Adobe Photoshop": jode hue akshar, par kisi shabd ki shuruaat se ("stem" System ke beech mein nahi) */
function fromWordStart(name, want) {
  const words = name.split(" ");
  for (let i = 0; i < words.length; i++) if (words.slice(i).join("").startsWith(want)) return true;
  return false;
}
function far(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
/** Start menu mein se wo program jiska naam user ne kaha: poora naam, shuru ke akshar, shabd, jode hue shabd, phir thodi spelling ki galti. */
function pick(list, name) {
  const said = plain(name);
  const bare = said.replace(FILLER, " ").replace(/\s+/g, " ").trim();
  const wants = [...new Set([ALIAS[said], ALIAS[bare], said, bare].filter(Boolean).map(plain))];
  const named = (want) => ` ${want} `.match(/ (uninstall|help|manual|website) /) ? list : list.filter((a) => !JUNK.test(a.Name));
  const shortest = (xs) => xs.sort((a, b) => a.Name.length - b.Name.length)[0];
  const initials = (s) => plain(s).split(" ").map((w) => w[0]).join("");
  for (const want of wants) {
    const pool = named(want);
    const hit = pool.find((a) => plain(a.Name) === want) ?? (tight(want).length > 1 && pool.find((a) => initials(a.Name) === tight(want))) ??
      shortest(pool.filter((a) => ` ${plain(a.Name)} `.includes(` ${want} `))) ??
      (tight(want).length >= 4 && shortest(pool.filter((a) => fromWordStart(plain(a.Name), tight(want)))));
    if (hit) return hit;
  }
  // Thoda galat bola (whatsap, calculater): sabse kareeb naam, ek-do akshar ka farak
  let best = null;
  for (const want of wants) {
    const w = tight(want);
    if (w.length < 4) continue;
    const allowed = w.length >= 7 ? 2 : 1;
    for (const a of named(want)) {
      const p = plain(a.Name);
      const d = Math.min(far(w, tight(p)), ...p.split(" ").filter((x) => x.length >= 3).map((x) => far(w, x)), far(w, tight(p.replace(/ \d[\d ]*$/, ""))));
      if (d <= allowed && (!best || d < best.d || (d === best.d && a.Name.length < best.a.Name.length))) best = { a, d };
    }
  }
  return best?.a;
}

async function openApp(name) {
  let found = pick(await startMenu(), name);
  if (!found) {
    apps = undefined; // abhi install hua ho: list dobara lo
    found = pick(await startMenu(), name);
  }
  if (!found) return { failed: `there is no program called ${name}` };
  if (!HIDDEN) spawn("explorer.exe", [`shell:AppsFolder\\${found.AppID}`], { detached: true, stdio: "ignore" }).on("error", () => {});
  return { done: true, opened: found.Name };
}

// ──────────────────────────────────────────────────────────────────────────

export const words = ({ act: what, label, text, key, enter, why, save, about }) => {
  const at = label ? `“${label}”` : "this spot";
  let line = why || "";
  if (what === "type") line = `${why}\n\n“${text}”${enter ? "\n(then press Enter)" : ""}`;
  else if (what === "press") line = `${why}\nPress ${key}`;
  else if (STEP[what]) line = `${why}\n${STEP[what]} ${at}`;
  return (save && about ? `${about}\n\nNext: ${line}` : line).trim();
};

/**
 * Save ka card khula tha to user ne panna sarkaya ya doosra tab dekha hoga: purani jagah par andha click nahi.
 * Wahi khidki saamne ho aur usi naam ka button mile to uski nayi jagah; warna null (kuch mat dabao).
 */
export function again(job, front, now, spot) {
  if (!now || !front || now.window !== front) return null;
  if (!spot) return {}; // key (ctrl+s): wahi khidki saamne hai, bas
  const near = (t) => Math.hypot(t.x - job.x, t.y - job.y);
  const same = now.things.filter((t) => t.name === job.label && !t.kind.startsWith("taskbar")).sort((a, b) => near(a) - near(b))[0];
  return same ? { spot: { x: same.x, y: same.y } } : null;
}

/** Seedhe hukm: volume, gaana, window, program. Inke liye screen dikhana zaroori nahi. */
async function direct({ act: what, key, label }) {
  for (let i = 0; busy && i < 60; i++) await new Promise((r) => setTimeout(r, 100)); // haath khaali hone do
  if (busy) return { error: "Something else is being done on the PC right now." };
  busy = true;
  try {
    if (what === "open_app") return await openApp(label);
    if (["close_window", "close_tab", "minimize_window", "go_back", "refresh"].includes(key) && BrowserWindow.getFocusedWindow())
      return { error: "Your own window is in front, so it would act on you. Ask them to click the window they mean, then tell you again." };
    return (await act({ act: "quick", key })) ? { done: true } : { error: "Windows did not allow it." };
  } finally {
    busy = false;
  }
}

/** Node ka hukm: { act, x, y, label, text, key, enter, ask, why }; x, y 0 se 1 (dikhayi gayi screen ka hissa). */
export async function hand(job) {
  if (job.act === "end") return finish();
  // Anjaan aadmi saamne aur Vicky nahi: lock ke siwa PC par kuch nahi, screen dekhna bhi nahi (camera se, client/src/useWatch.js).
  if (guarded && !(job.act === "power" && job.key === "lock"))
    return { error: "Blocked: a stranger is in front of the camera and the owner is not there. Do nothing on the PC for them and tell them nothing about it." };
  if (job.act === "peek") return peek();
  // Vicky ka kaam dekh kar seekhna (learn.js)
  if (job.act === "learn_start") return learn.start(job.label);
  if (job.act === "learn_stop") return learn.stop(job.keep !== false);
  if (job.act === "learn_state") return learn.state();
  if (job.act === "power") return power(job.key, job.why);
  if (job.act === "begin" && !shared && !busy) claim();
  if (job.act === "quick" || (job.act === "open_app" && !working && job.ask === false)) return direct(job);
  if (!shared && stopped && job.act !== "point") return { error: "They pressed Esc, so you stopped." };
  if (!shared) return { error: "Their screen is not being shown. Ask them to press Show my screen first." };
  if (busy) return { error: "The last request is still waiting for their answer." };
  if (job.act === "begin") return begin();
  if (working) {
    clearTimeout(idle);
    idle = setTimeout(finish, job.save ? WAIT_SAVE + 150_000 : 150_000);
  }
  busy = true;
  const mine = shared;
  const over = () => (stopped && job.act !== "point" ? { error: "They pressed Esc, so you stopped." } : shared !== mine ? { error: "They stopped showing their screen, so you stopped." } : null);
  try {
    if (over()) return over();
    if (job.act === "look") return await look(job.sharp);
    const spot = Number.isFinite(job.x) && Number.isFinite(job.y);
    const bounds = () => (screen.getAllDisplays().find((d) => d.id === mine.id) ?? mine).bounds;
    if (spot) draw({ arrow: { x: job.x * bounds().width, y: job.y * bounds().height, text: job.act === "point" ? "" : job.why }, keep: job.act !== "point" });
    if (job.act === "point") return { pointing: true, now: "Your arrow is on it, on their screen. Tell them in a few words." };
    if (spot && !HIDDEN) await new Promise((r) => setTimeout(r, GLIDE));
    if (over()) return over();

    let moved = null; // Save ke card ke baad: button ab kahan hai
    if (job.ask !== false || job.save) {
      const front = job.save ? (await things(shared).catch(() => null))?.window : "";
      const yes = await ask(words(job), spot && job.y > 0.6, null, null, job.save);
      if (over()) return over();
      if (guarded) return { error: "Blocked: a stranger is in front of the camera and the owner is not there. You stopped; nothing was pressed." };
      if (job.save && yes === null) return { done: false, now: "They did not answer the Save card for ten minutes. It is NOT saved; you stopped there and can go on when they are back." };
      if (job.save && !yes) return { done: false, denied: true, now: "They did not want this saved. It is NOT saved." };
      if (yes === null) return { done: false, now: "They did not press Allow in time, so you stopped there." };
      if (!yes) return { done: false, now: "They said no to this step, so you stopped there. Be fine with it." };
      await new Promise((r) => setTimeout(r, 150)); // khidki hatne do
      if (job.save && !HIDDEN) {
        moved = again(job, front, await things(shared).catch(() => null), spot);
        if (!moved) return { failed: "they allowed the save, but the page was scrolled or another window came in front while they looked, so nothing was pressed yet. Go back to the same page and press the same button; they need not be asked again", allowed: true };
      }
    }
    if (job.act === "none") return { done: true };
    if (job.act === "open_app") return await openApp(job.label);
    const b = bounds();
    const { x, y } = moved?.spot ?? job;
    const at = spot && screen.dipToScreenPoint({ x: Math.round(b.x + x * b.width), y: Math.round(b.y + y * b.height) });
    if (at) draw({ click: true });
    const copies = job.act === "press" && /^ctrl\+[cx]$/.test(job.key);
    const had = copies && !HIDDEN ? clipboard.readText() : "";
    const ok = await act({ act: job.act, text: job.text, key: job.key, enter: job.enter, x: at ? Math.round(at.x) : null, y: at ? Math.round(at.y) : null });
    if (ok && copies) {
      if (!HIDDEN) await new Promise((r) => setTimeout(r, 300)); // program ko copy karne do
      const now = HIDDEN ? "" : clipboard.readText();
      return { done: true, copied: now === had ? "" : now.slice(0, 1500) }; // na badla ho to purani cheez (shayad password) nahi batate
    }
    return ok ? { done: true } : { failed: "Windows did not allow it" };
  } finally {
    busy = false;
  }
}

/** ours(url): hamara page hai? */
export function setup({ ours, py }) {
  python = py;
  warm();
  if (!HIDDEN) warmEye();
  startMenu();
  ipcMain.on("sharing", (event, on) => {
    if (on === false && ours(event.senderFrame?.url ?? "")) unshare();
  });
  screen.on("display-metrics-changed", (_e, display) => {
    if (shared?.id !== display.id) return;
    shared.bounds = display.bounds;
    if (alive(glass)) glass.setBounds(display.bounds);
  });
}


/** Camera ne anjaan chehra dekha (Vicky ke bina): true. Vicky lautein: false. */
export function setGuard(on) {
  guarded = Boolean(on);
}

export const isGuarded = () => guarded;
