/**
 * Folder aur file seedhe banana, aur kholna (VS Code, Notepad, folder). Mouse-keyboard se kahin tez.
 * Sirf user ke apne folders (Desktop, Documents…) ya doosri drive; chalne wali files (exe, bat…) kabhi nahi.
 * Pehle se bani file tabhi badalti hai jab user ne kaha ho, aur purani Recycle Bin mein jaati hai.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { app, shell } from "electron";

const HIDDEN = process.env.SARHA_HIDDEN === "1";
const PLACES = ["desktop", "documents", "downloads", "pictures", "music", "videos"];
const RUNS = /\.(exe|com|bat|cmd|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|hta|msi|msp|scr|lnk|url|reg|dll|sys|cpl|inf|scf|pif|jar|appref-ms)$/i;
const CODE_OK = /\.(js|mjs|cjs)$/i; // code ki files ban sakti hain (website ka script.js); bas kabhi double-click jaisi khulti nahi
const ROOT = path.resolve(import.meta.dirname, ".."); // Sara ka apna code
// Test mein asli Desktop ko haath nahi lagta
const base = (place) => (HIDDEN ? path.join(process.env.SARHA_DATA || app.getPath("userData"), "places", place) : app.getPath(place));

const inside = (child, parent) => {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
};

/** "Desktop/Demo/index.html" ya "D:/Projects/x" ko asli raaste mein badlo. Galat ho to { error }. */
export function where(raw) {
  const text = String(raw ?? "").trim().replace(/^["']|["']$/g, "");
  if (!text) return { error: "Say where: for example Desktop/Demo." };
  let full;
  const [first, ...rest] = text.split(/[\\/]+/).filter(Boolean);
  const place = PLACES.find((p) => p === first?.toLowerCase().replace(/^my\s*/, ""));
  if (place) full = path.join(base(place), ...rest);
  else if (/^[a-z]:[\\/]/i.test(text)) full = path.resolve(text);
  else if (/^~[\\/]/.test(text)) full = path.join(app.getPath("home"), text.slice(2));
  else full = path.join(base("desktop"), text); // naam bas diya to Desktop par
  full = path.normalize(full);
  const home = HIDDEN ? base("") : app.getPath("home");
  const drive = path.parse(full).root.toUpperCase();
  const system = drive === path.parse(process.env.SystemRoot || "C:\\Windows").root.toUpperCase();
  const okHome = inside(full, home) && !inside(full, path.join(home, "AppData")) && !path.relative(home, full).split(path.sep).some((p) => p.startsWith("."));
  const okDrive = !system && full.length > drive.length;
  if (!(okHome || okDrive) || inside(full, ROOT) || /\\(windows|program files( \(x86\))?|programdata|\$recycle\.bin|system volume information)(\\|$)/i.test(full))
    return { error: "That place is not allowed. Use their Desktop, Documents, Downloads, Pictures, Music or Videos, or a folder on another drive." };
  return { full };
}

export function vscode() {
  const local = process.env.LOCALAPPDATA ?? "";
  const tries = [path.join(local, "Programs", "Microsoft VS Code", "Code.exe"), "C:\\Program Files\\Microsoft VS Code\\Code.exe"];
  for (const dir of (process.env.PATH ?? "").split(";")) if (/microsoft vs code[\\/]bin[\\/]?$/i.test(dir)) tries.push(path.join(dir, "..", "Code.exe"));
  return tries.find((p) => fs.existsSync(p));
}

export function launch(exe, args) {
  if (HIDDEN) return;
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (k.startsWith("ELECTRON_")) delete env[k];
  spawn(exe, args, { detached: true, stdio: "ignore", env, windowsHide: false }).on("error", () => {}).unref();
}

function open(full, how) {
  if (!fs.existsSync(full)) return { error: "It is not there." };
  const folder = fs.statSync(full).isDirectory();
  let use = String(how || "default").toLowerCase().replace(/[^a-z]/g, "");
  if (use === "auto") {
    // Banaya hua kaam dikhao: web page browser mein, baaki code VS Code (na ho to Notepad) mein.
    if (!folder && /\.(html?|svg)$/i.test(full)) {
      if (!HIDDEN) shell.openPath(full);
      return { opened: "the browser" };
    }
    use = vscode() ? "vscode" : folder ? "folder" : "notepad";
  }
  if (/vs|code|visualstudio/.test(use)) {
    const exe = vscode();
    if (!exe) return { error: "VS Code was not found on this PC." };
    launch(exe, [full]);
    return { opened: "VS Code" };
  }
  if (!folder && RUNS.test(full)) return { error: "Program files are not opened like this." };
  if (use.startsWith("notepad") && !folder) {
    launch("notepad.exe", [full]);
    return { opened: "Notepad" };
  }
  if (folder || use === "folder" || use === "explorer") {
    launch("explorer.exe", folder ? [full] : [`/select,${full}`]);
    return { opened: "the folder" };
  }
  if (!HIDDEN) shell.openPath(full);
  return { opened: "its usual app" };
}

/** job: { op: folder|file|open, path, text, replace, with } */
export async function files(job) {
  const spot = where(job.path);
  if (spot.error) return spot;
  const { full } = spot;
  const show = full.replace((HIDDEN ? base("") : app.getPath("home")) + path.sep, "");
  try {
    if (job.op === "folder") {
      fs.mkdirSync(full, { recursive: true });
      const opened = job.with ? open(full, job.with) : {};
      return { done: true, folder: show, ...opened };
    }
    if (job.op === "file") {
      if (RUNS.test(full) && !CODE_OK.test(full)) return { error: "Program and script files (exe, bat, ps1…) are not made like this, for safety." };
      if (fs.existsSync(full)) {
        if (fs.statSync(full).isDirectory()) return { error: "A folder with that name is already there." };
        if (!job.replace) return { error: `${show} already exists. Ask them whether to replace it, or use another name.` };
        await shell.trashItem(full); // purani Recycle Bin mein, wapas mil sakti hai
      }
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, String(job.text ?? ""), "utf8");
      const opened = job.with ? open(full, job.with) : {};
      return { done: true, file: show, ...(job.replace && { old: "the old one is in the Recycle Bin" }), ...opened };
    }
    if (job.op === "open") return { ...open(full, job.with), path: show };
    return { error: "Use folder, file or open." };
  } catch (err) {
    return { error: err.code === "EPERM" || err.code === "EACCES" ? "Windows did not allow it there." : "That did not work." };
  }
}
