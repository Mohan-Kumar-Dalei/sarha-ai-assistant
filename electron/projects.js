/**
 * Sara ke banaye code projects: React (Vite + Tailwind), MERN (React client + Express/MongoDB server), ya Node.
 * Asli folder structure, npm install, dev server chalana/rokna, errors pakadna, VS Code mein kholna.
 *
 * Code Python (ai/project.py) likhta hai; yahan sirf files rakhna aur programs chalana hota hai.
 * Sirf user ke allowed folders mein (files.js ka where). npm packages sirf jaani-maani list se, aur
 * --ignore-scripts ke saath (install ke waqt kisi package ka code nahi chalta).
 */
import { spawn, execFile } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { BrowserWindow, shell } from "electron";
import { launch, vscode, where } from "./files.js";

const HIDDEN = process.env.SARHA_HIDDEN === "1";
const SKIP_DIRS = new Set(["node_modules", "dist", "build", ".git", ".vite", ".next", "coverage"]);
const TEXT = /\.(jsx?|tsx?|mjs|cjs|css|html|json|md|svg|txt|env\.example)$/i;
const NAME = /^(@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;

// Jaane-maane npm packages (galat ya nakli naam se bachne ke liye). "@radix-ui/*" jaise poore parivaar bhi.
const KNOWN = new Set(
  `react react-dom react-router react-router-dom vite @vitejs/plugin-react tailwindcss @tailwindcss/vite gsap @gsap/react framer-motion motion lucide-react
  react-icons axios zustand @tanstack/react-query clsx tailwind-merge three @react-three/fiber @react-three/drei lenis swiper recharts chart.js react-chartjs-2
  react-hot-toast sonner @headlessui/react react-hook-form @hookform/resolvers zod styled-components date-fns dayjs uuid nanoid socket.io socket.io-client
  express mongoose cors dotenv jsonwebtoken bcryptjs multer helmet morgan cookie-parser express-validator express-rate-limit compression
  react-intersection-observer react-countup typed.js aos @emotion/react @emotion/styled @mui/material @mui/icons-material marked dompurify
  react-markdown leaflet react-leaflet canvas-confetti howler matter-js split-type embla-carousel-react react-player qrcode.react`.split(/\s+/),
);
const FAMILIES = ["@radix-ui/", "@fontsource/", "@fontsource-variable/", "@tiptap/"];
export const allowed = (p) => NAME.test(p) && (KNOWN.has(p) || FAMILIES.some((f) => p.startsWith(f)));

// ── Shuruaati dhaancha (template) ─────────────────────────────────────────

const reactBase = (title, apiProxy) => ({
  "package.json": JSON.stringify(
    {
      name: slug(title),
      private: true,
      version: "0.1.0",
      type: "module",
      scripts: { dev: "vite", build: "vite build", preview: "vite preview" },
      dependencies: { react: "^19.1.0", "react-dom": "^19.1.0" },
      devDependencies: { vite: "^7.1.0", "@vitejs/plugin-react": "^5.0.0", tailwindcss: "^4.1.0", "@tailwindcss/vite": "^4.1.0" },
    },
    null,
    2,
  ),
  "vite.config.js": `import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],${
    apiProxy
      ? `
  // /api wali requests Express server par jaati hain
  server: { proxy: { "/api": \`http://localhost:\${process.env.API_PORT || 5000}\` } },`
      : ""
  }
});
`,
  "index.html": `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title.replace(/[<>&"]/g, "")}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>
`,
  "src/main.jsx": `import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./index.css";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
`,
  "src/index.css": `@import "tailwindcss";
`,
  "src/App.jsx": `export default function App() {
  return <main className="grid min-h-screen place-items-center text-3xl font-bold">Hello</main>;
}
`,
  ".gitignore": "node_modules\ndist\n.env\n",
});

const serverBase = (title) => ({
  "package.json": JSON.stringify(
    {
      name: `${slug(title)}-server`,
      private: true,
      version: "0.1.0",
      type: "module",
      scripts: { dev: "node --watch src/index.js", start: "node src/index.js" },
      dependencies: { express: "^5.1.0", mongoose: "^8.16.0", cors: "^2.8.5", dotenv: "^16.5.0" },
    },
    null,
    2,
  ),
  ".env.example": `PORT=5000\nMONGO_URL=mongodb://127.0.0.1:27017/${slug(title)}\n`,
  "src/index.js": `import "dotenv/config";
import express from "express";
import cors from "cors";
import mongoose from "mongoose";

const app = express();
app.use(cors());
app.use(express.json());

app.get("/api/health", (_req, res) => res.json({ ok: true, db: mongoose.connection.readyState === 1 }));

const PORT = process.env.PORT || 5000;
mongoose
  .connect(process.env.MONGO_URL || "mongodb://127.0.0.1:27017/${slug(title)}")
  .then(() => console.log("MongoDB connected"))
  .catch((err) => console.error("MongoDB error:", err.message));
app.listen(PORT, () => console.log(\`API on http://localhost:\${PORT}\`));
`,
  ".gitignore": "node_modules\n.env\n",
});

const tasks = (kind) =>
  JSON.stringify(
    {
      version: "2.0.0",
      tasks:
        kind === "mern"
          ? [
              { label: "server", type: "npm", script: "dev", path: "server", isBackground: true, problemMatcher: [] },
              { label: "client", type: "npm", script: "dev", path: "client", isBackground: true, problemMatcher: [] },
              { label: "dev", dependsOn: ["server", "client"], group: { kind: "build", isDefault: true }, problemMatcher: [] },
            ]
          : [{ label: "dev", type: "npm", script: "dev", isBackground: true, group: { kind: "build", isDefault: true }, problemMatcher: [] }],
    },
    null,
    2,
  );

export const slug = (s) =>
  String(s || "my-app")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "my-app";

/** Project ke hisse: kahan kaunsa package.json hai aur kaun dev server hai. */
export const parts = (kind) => (kind === "mern" ? ["server", "client"] : ["."]);

function template(kind, title) {
  if (kind === "mern") {
    const out = {};
    for (const [k, v] of Object.entries(reactBase(title, true))) out[`client/${k}`] = v;
    for (const [k, v] of Object.entries(serverBase(title))) out[`server/${k}`] = v;
    out[".gitignore"] = "node_modules\ndist\n.env\n";
    return out;
  }
  if (kind === "node") return serverBase(title);
  return reactBase(title, false);
}

// ── Files ────────────────────────────────────────────────────────────────

/** Project ke andar ka raasta, bahar nahi. */
function inside(root, rel) {
  const clean = String(rel).replace(/\\/g, "/").replace(/^\.?\//, "");
  if (!clean || clean.split("/").some((p) => p === ".." || p === "node_modules" || p === ".git")) return null;
  const full = path.resolve(root, clean);
  return full.startsWith(root + path.sep) ? full : null;
}

function addPackages(pkgFile, packages, dev) {
  const pkg = JSON.parse(fs.readFileSync(pkgFile, "utf8"));
  const key = dev ? "devDependencies" : "dependencies";
  pkg[key] ??= {};
  for (const p of packages) if (!pkg.dependencies?.[p] && !pkg.devDependencies?.[p]) pkg[key][p] = "latest";
  fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2));
}

function readTree(root) {
  const out = {};
  let total = 0;
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name) && !e.name.startsWith(".") || e.name === ".vscode") walk(path.join(dir, e.name));
        continue;
      }
      const full = path.join(dir, e.name);
      const rel = path.relative(root, full).replace(/\\/g, "/");
      if (!TEXT.test(e.name) || /package-lock\.json$/.test(rel)) continue;
      const size = fs.statSync(full).size;
      if (size > 120_000 || total + size > 600_000) continue;
      total += size;
      out[rel] = fs.readFileSync(full, "utf8");
    }
  };
  walk(root);
  return out;
}

// ── Chalana ──────────────────────────────────────────────────────────────

const running = new Map(); // folder -> [{ part, child, lines, url, port }]

function cleanEnv(more = {}) {
  const env = { ...process.env, FORCE_COLOR: "0", BROWSER: "none", ...more };
  for (const k of Object.keys(env)) if (k.startsWith("ELECTRON_") || k.startsWith("SARHA_") || k === "NODE_OPTIONS") delete env[k];
  return env;
}

function npm(args, cwd, env) {
  return spawn(process.env.ComSpec || "cmd.exe", ["/d", "/s", "/c", `npm ${args}`], { cwd, env: cleanEnv(env), windowsHide: true });
}

const killTree = (pid) => new Promise((done) => execFile("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true }, () => done()));

// Port tabhi khaali jab IPv4 aur IPv6 dono par koi na ho (Vite "localhost" par ::1 le leta hai)
const canListen = (p, host) =>
  new Promise((done) => {
    const srv = net.createServer();
    srv.once("error", (err) => done(err.code === "EADDRNOTAVAIL" || err.code === "EAFNOSUPPORT")); // IPv6 hi nahi to theek
    srv.once("listening", () => srv.close(() => done(true)));
    srv.listen(p, host);
  });

const freePort = async (from) => {
  for (let p = from; p < from + 200; p++) {
    if ((await canListen(p, "127.0.0.1")) && (await canListen(p, "::1"))) return p;
  }
  return from + 200;
};

const tail = (lines, n = 40) => lines.slice(-n).join("\n").slice(-4000);
const strip = (s) => s.replace(/\x1b\[[0-9;]*m/g, "");

async function install(root, kind, timeoutMs = 8 * 60_000) {
  if (HIDDEN) return { done: true };
  for (const part of parts(kind)) {
    const cwd = path.join(root, part);
    const lines = [];
    const child = npm("install --no-audit --no-fund --ignore-scripts --loglevel=error", cwd);
    const ok = await new Promise((done) => {
      const timer = setTimeout(() => {
        killTree(child.pid);
        done(false);
      }, timeoutMs);
      for (const s of [child.stdout, child.stderr]) s.on("data", (d) => lines.push(...strip(String(d)).split(/\r?\n/).filter(Boolean)));
      child.on("close", (code) => {
        clearTimeout(timer);
        done(code === 0);
      });
      child.on("error", () => done(false));
    });
    if (!ok && /is not recognized|not found|ENOENT/i.test(tail(lines)) && /npm/i.test(tail(lines)))
      return { error: "Node.js isn't installed on this PC, so websites can't be built yet. Install Node.js LTS from nodejs.org, then ask again.", log: tail(lines) };
    if (!ok) return { error: `npm install failed in ${part === "." ? "the project" : part}`, log: tail(lines) };
  }
  return { done: true };
}

async function stop(root) {
  const list = running.get(root) ?? [];
  running.delete(root);
  await Promise.all(list.map((r) => killTree(r.child.pid)));
  return { stopped: list.length };
}

/** Dev server(s) chalao; tayyar hone (ya fail hone) tak ruko. */
async function run(root, kind) {
  await stop(root);
  if (HIDDEN) return { url: "http://localhost:5173/" };
  const apiPort = kind === "react" ? 0 : await freePort(5000);
  const webPort = kind === "node" ? 0 : await freePort(5173);
  const list = [];
  for (const part of parts(kind)) {
    const isServer = kind === "node" || part === "server";
    const args = isServer ? "run dev" : `run dev -- --port ${webPort} --strictPort`;
    const child = npm(args, path.join(root, part), isServer ? { PORT: String(apiPort) } : { API_PORT: String(apiPort) });
    const r = { part, child, lines: [], url: "", port: isServer ? apiPort : webPort, server: isServer, exited: null };
    for (const s of [child.stdout, child.stderr])
      s.on("data", (d) => {
        r.lines.push(...strip(String(d)).split(/\r?\n/).filter(Boolean));
        if (r.lines.length > 400) r.lines.splice(0, r.lines.length - 400);
      });
    child.on("close", (code) => (r.exited = code ?? -1));
    list.push(r);
  }
  running.set(root, list);
  // Tayyar: vite "Local:" likhta hai; server ka port khulta hai
  const began = Date.now();
  while (Date.now() - began < 45_000) {
    await new Promise((res) => setTimeout(res, 500));
    for (const r of list) if (!r.url && !r.server) r.url = (r.lines.join("\n").match(/Local:\s+(http:\/\/\S+)/) ?? [])[1] ?? "";
    const dead = list.find((r) => r.exited !== null);
    if (dead) return { error: `The ${dead.server ? "server" : "dev server"} stopped with an error.`, log: tail(dead.lines) };
    const web = list.find((r) => !r.server);
    const api = list.find((r) => r.server);
    const apiUp = !api || (await fetch(`http://127.0.0.1:${api.port}/api/health`).then((x) => x.status < 500, () => false));
    if ((!web || web.url) && apiUp) return { url: web?.url || `http://localhost:${api.port}/api/health`, ...(api && { api: `http://localhost:${api.port}` }) };
  }
  return { error: "It did not start in 45 seconds.", log: list.map((r) => `[${r.part}]\n${tail(r.lines, 20)}`).join("\n") };
}

/** Chal rahe dev server se poochho: page aur main code bina error ke banta hai? (Vite galti par 500 deta hai.) */
async function check(root, kind) {
  const list = running.get(root) ?? [];
  if (!list.length) return { ok: false, notRunning: true, problems: "The dev server is not running." };
  const web = list.find((r) => !r.server);
  const problems = [];
  for (const r of list) if (r.exited !== null) problems.push(`[${r.part} stopped]\n${tail(r.lines, 25)}`);
  if (web?.url) {
    const base = web.url.replace(/\/$/, "");
    const src = kind === "mern" ? path.join(root, "client", "src") : path.join(root, "src");
    const mods = fs.existsSync(src)
      ? fs
          .readdirSync(src, { recursive: true })
          .map(String)
          .filter((f) => /\.(jsx?|tsx?|css)$/.test(f))
          .slice(0, 40)
      : [];
    for (const f of ["", ...mods.map((m) => `src/${m.replace(/\\/g, "/")}`)]) {
      const res = await fetch(`${base}/${f}`).catch(() => null);
      if (!res) {
        problems.push(`Could not reach ${base}/${f}`);
        break;
      }
      if (res.status >= 400) {
        // Vite ki error wali HTML mein se sirf asli baat (message, file, line)
        const body = strip(await res.text());
        const msg = body.match(/"message":"((?:[^"\\]|\\.)*)"/)?.[1];
        const frame = body.match(/"frame":"((?:[^"\\]|\\.)*)"/)?.[1];
        const text = msg ? JSON.parse(`"${msg}"`) + (frame ? `\n${JSON.parse(`"${frame}"`)}` : "") : body;
        problems.push(`${f || "page"}: ${text.slice(0, 1500)}`);
      }
    }
  }
  const api = list.find((r) => r.server);
  if (api && api.exited === null) {
    const errs = api.lines.filter((l) => /error|cannot find|is not defined|unexpected/i.test(l) && !/MongoDB error/i.test(l));
    if (errs.length) problems.push(`[server]\n${errs.slice(-8).join("\n")}`);
  }
  return { ok: !problems.length, problems: problems.slice(0, 6).join("\n\n").slice(0, 6000) };
}

// ── Hukm (ai/project.py se, Node ke raaste) ──────────────────────────────

export async function project(job) {
  const spot = where(job.path);
  if (spot.error) return spot;
  const root = spot.full;
  const kind = ["react", "mern", "node"].includes(job.kind) ? job.kind : "react";
  try {
    if (job.op === "create") {
      if (fs.existsSync(root) && fs.readdirSync(root).length) {
        if (!job.replace) return { error: "That folder already has files in it. Ask them for another name, or whether to replace it." };
        await stop(root);
        await shell.trashItem(root);
      }
      fs.mkdirSync(root, { recursive: true });
      const files = { ...template(kind, job.title || path.basename(root)), ".vscode/tasks.json": tasks(kind), ...(job.files ?? {}) };
      return write(root, kind, files, job.packages);
    }
    if (!fs.existsSync(root)) return { error: "That project folder is not there." };
    if (job.op === "write") return write(root, kind, job.files ?? {}, job.packages);
    if (job.op === "read") return { files: readTree(root) };
    if (job.op === "install") return await install(root, kind);
    if (job.op === "run") return await run(root, kind);
    if (job.op === "check") return await check(root, kind);
    if (job.op === "stop") return await stop(root);
    if (job.op === "shot") return await shots(root);
    if (job.op === "logs") return { logs: (running.get(root) ?? []).map((r) => `[${r.part}${r.exited !== null ? " stopped" : ""}]\n${tail(r.lines, 30)}`).join("\n\n") || "Not running." };
    if (job.op === "open") {
      if (job.with === "browser") {
        const web = (running.get(root) ?? []).find((r) => !r.server && r.url);
        if (!web) return { error: "The dev server is not running." };
        if (!HIDDEN) shell.openExternal(web.url);
        return { opened: web.url };
      }
      const exe = vscode();
      if (!exe) return { error: "VS Code was not found on this PC." };
      const file = job.file && inside(root, job.file);
      launch(exe, ["-n", root, ...(file && fs.existsSync(file) ? ["-g", file] : [])]); // apni khidki mein poora folder, aur khaas file saamne
      return { opened: "VS Code" };
    }
    return { error: "Unknown project job." };
  } catch (err) {
    return { error: err.code === "EPERM" || err.code === "EACCES" ? "Windows did not allow it there." : `That did not work: ${String(err.message).slice(0, 200)}` };
  }
}

function write(root, kind, files, packages) {
  const wrote = [];
  for (const [rel, text] of Object.entries(files)) {
    const full = inside(root, rel);
    if (!full || !TEXT.test(full) && !/(^|\/)\.(gitignore|env\.example)$/.test(rel)) continue;
    if (/(^|\/)package\.json$/.test(rel) && fs.existsSync(full)) continue; // package.json hum khud sambhalte hain (packages se)
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, String(text), "utf8");
    wrote.push(rel.replace(/\\/g, "/"));
  }
  const skipped = [];
  for (const [where, list] of Object.entries(packages ?? {})) {
    if ((kind === "react" && where === "server") || (kind === "node" && where === "client")) continue; // galat hisse ke packages
    const pkgFile = path.join(root, kind === "mern" ? (where === "server" ? "server" : "client") : ".", "package.json");
    const good = (Array.isArray(list) ? list : []).map(String).filter((p) => (allowed(p) ? true : (skipped.push(p), false)));
    if (good.length && fs.existsSync(pkgFile)) addPackages(pkgFile, good, false);
  }
  return { done: true, folder: root, wrote, ...(skipped.length && { skipped_packages: skipped }) };
}

/** Chalti site ki tasveerein (desktop poora page + mobile pehli screen): Sara apni banayi site dekh kar sudhaar sake. */
async function shots(root) {
  const web = (running.get(root) ?? []).find((r) => !r.server && r.url);
  if (!web) return { error: "The dev server is not running." };
  const take = async (width, height, full) => {
    const win = new BrowserWindow({ show: false, width, height, webPreferences: { offscreen: true, partition: "sarha-preview" } });
    try {
      win.webContents.setAudioMuted(true);
      await Promise.race([win.loadURL(web.url).catch(() => {}), new Promise((r) => setTimeout(r, 15000))]); // Vite kabhi load ko "abort" bata deta hai: page phir bhi khulta hai
      await new Promise((r) => setTimeout(r, 2500)); // animation aur fonts
      let h = height;
      if (full) {
        h = Math.min(4200, Math.max(height, Number(await win.webContents.executeJavaScript("document.documentElement.scrollHeight").catch(() => height))));
        // Scroll karke neeche tak: scroll par aane wale hisse bhi dikh jaayein
        await win.webContents.executeJavaScript(`(async()=>{for(let y=0;y<${h};y+=600){scrollTo(0,y);await new Promise(r=>setTimeout(r,120))}scrollTo(0,0)})()`).catch(() => {});
        win.setContentSize(width, h);
        await new Promise((r) => setTimeout(r, 900));
      }
      const img = await win.webContents.capturePage();
      const small = img.resize({ width: Math.round(width * (full ? 0.5 : 0.8)) });
      return small.toJPEG(70).toString("base64");
    } finally {
      win.destroy();
    }
  };
  const limit = (p) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("too slow")), 30000))]).catch(() => "");
  const desktop = await limit(take(1440, 900, true));
  if (!desktop) return { error: "Could not take a picture of the page." };
  return { desktop, mobile: await limit(take(390, 844, false)) }; // phone wali na bane to bhi desktop se kaam chale
}

/** Sara band: uske chalaye dev server bhi band. */
export function stopAll() {
  for (const list of running.values()) for (const r of list) execFile("taskkill", ["/pid", String(r.child.pid), "/T", "/F"], { windowsHide: true }, () => {});
  running.clear();
}
