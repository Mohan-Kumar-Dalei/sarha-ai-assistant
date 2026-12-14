// Installer ke liye Python taiyaar karo: Python ka apna install + ai/.venv ke packages, ek hi folder (build/python) mein.
// Naye PC par kuch install nahi karna padta. Chalao: node scripts/bundle-python.mjs
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.join(import.meta.dirname, "..");
const VENV = path.join(ROOT, "ai", ".venv");
const OUT = path.join(ROOT, "build", "python");

const cfg = fs.readFileSync(path.join(VENV, "pyvenv.cfg"), "utf8");
const HOME = cfg.match(/^home\s*=\s*(.+)$/m)?.[1].trim();
if (!HOME || !fs.existsSync(path.join(HOME, "python.exe"))) throw new Error("Python install not found (ai/.venv/pyvenv.cfg home)");

// Ye hisse Sara ko nahi chahiye: test, IDLE, Tk, docs, pip setup
const SKIP = new Set(["test", "idlelib", "tkinter", "turtledemo", "ensurepip", "site-packages", "__pycache__"]);
const SKIP_PKG = /^(pip|setuptools|_distutils_hack)(-|$)|^__pycache__$/;

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
for (const f of fs.readdirSync(HOME)) {
  if (/\.(exe|dll)$/i.test(f) || f === "LICENSE.txt") fs.copyFileSync(path.join(HOME, f), path.join(OUT, f));
}
fs.cpSync(path.join(HOME, "DLLs"), path.join(OUT, "DLLs"), { recursive: true });
fs.cpSync(path.join(HOME, "Lib"), path.join(OUT, "Lib"), {
  recursive: true,
  filter: (src) => !SKIP.has(path.basename(src)) || path.dirname(src) !== path.join(HOME, "Lib") && path.basename(src) !== "__pycache__",
});
const site = path.join(VENV, "Lib", "site-packages");
fs.cpSync(site, path.join(OUT, "Lib", "site-packages"), {
  recursive: true,
  filter: (src) => !(path.dirname(src) === site && SKIP_PKG.test(path.basename(src))) && path.basename(src) !== "__pycache__",
});

// Jaanch: naya Python apne aap chalta hai aur Sara ke packages dhoondh leta hai
const py = path.join(OUT, "python.exe");
const ok = execFileSync(py, ["-I", "-c", "import sys, google.genai, fastapi, uvicorn, langchain, langchain_google_genai, trafilatura, httpx2; print(sys.prefix)"], { encoding: "utf8" });
console.log("Python ready:", ok.trim());
