/**
 * Phone se Sara: ek alag darwaza (127.0.0.1:47325) jo sirf sahi chaabi wale phone ko andar aane deta hai,
 * aur ngrok us darwaze ko HTTPS par bahar tak le jaata hai. Andar Sara ka wahi page aur call chalta hai.
 *
 * Suraksha:
 *  - Chaabi 256-bit, userData/phone.json mein; har request par cookie ya header se milani padti hai (constant-time).
 *  - Galat chaabi baar-baar: wo pata 15 minute band.
 *  - Sirf Python wala /api/tool kabhi bahar nahi khulta.
 */
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";

const GATE = Number(process.env.SARHA_PHONE_PORT) || 47325; // 47323 installed Sara ke database ka hai
const COOKIE = "sarha_key";
const NEVER = [/^\/api\/tool\b/]; // sirf andar ke liye

let opts; // { data, port, log }
let gate = null;
let tunnel = null;
let url = "";
let problem = "";
const misses = new Map(); // ip -> { n, until }

const file = () => path.join(opts.data, "phone.json");

function load() {
  try {
    return JSON.parse(fs.readFileSync(file(), "utf8"));
  } catch {
    return {};
  }
}

function save(data) {
  fs.writeFileSync(file(), JSON.stringify(data, null, 2), { mode: 0o600 });
}

/** Chaabi (na ho to nayi). */
export function key() {
  const data = load();
  if (typeof data.key === "string" && data.key.length >= 40) return data.key;
  const fresh = crypto.randomBytes(32).toString("base64url");
  save({ ...data, key: fresh });
  return fresh;
}

/** Nayi chaabi: purana phone bahar. */
export function newKey() {
  save({ ...load(), key: crypto.randomBytes(32).toString("base64url") });
  return key();
}

export const status = () => ({ on: Boolean(gate), url, problem, paired: Boolean(load().key), domain: load().domain || "" });

/** ngrok ka pakka (static) domain: link restart par na badle. */
export function setDomain(raw) {
  const domain = String(raw || "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (domain && !/^[a-z0-9-]+(\.[a-z0-9-]+)*\.ngrok(-free)?\.(app|dev|io)$/.test(domain)) return false;
  save({ ...load(), domain });
  if (tunnel) {
    tunnel.kill();
    tunnel = null;
    setTimeout(startTunnel, 800);
  }
  return true;
}

function cookieKey(req) {
  for (const part of String(req.headers.cookie || "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === COOKIE) return decodeURIComponent(v.join("="));
  }
  return req.headers["x-sarha-key"] || "";
}

function same(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

function who(req) {
  return String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").split(",")[0].trim();
}

/** Andar aane do? Galat chaabi ginte hain. */
function letIn(req) {
  const ip = who(req);
  const m = misses.get(ip);
  if (m && m.until > Date.now()) return false;
  if (same(cookieKey(req), key())) {
    misses.delete(ip);
    return true;
  }
  const n = (m?.n ?? 0) + 1;
  misses.set(ip, { n, until: n >= 10 ? Date.now() + 15 * 60_000 : 0 });
  if (n >= 10) opts.log?.(`phone: too many wrong keys, blocked ${ip} for 15 minutes`);
  return false;
}

/** Sara ke server ko lagay ki ye usi ki khidki hai (host aur origin andar wale). */
function inside(headers) {
  const h = { ...headers, host: `127.0.0.1:${opts.port}` };
  if (h.origin) h.origin = `http://127.0.0.1:${opts.port}`;
  if (h.referer) h.referer = `http://127.0.0.1:${opts.port}/`;
  delete h.cookie; // chaabi andar nahi jaati
  delete h["x-sarha-key"];
  for (const k of Object.keys(h)) if (k.startsWith("x-forwarded") || k.startsWith("ngrok") || k.startsWith("x-sarha")) delete h[k];
  h["x-sarha-phone"] = "1"; // server ko pata chale ye phone se hai
  return h;
}

const blocked = (u) => NEVER.some((r) => r.test(String(u).split("?")[0]));

function onRequest(req, res) {
  if (!letIn(req) || blocked(req.url)) {
    res.writeHead(403, { "content-type": "text/plain" }).end("Sara: this phone is not paired.");
    return;
  }
  const up = http.request({ host: "127.0.0.1", port: opts.port, method: req.method, path: req.url, headers: inside(req.headers) }, (back) => {
    const headers = { ...back.headers };
    res.writeHead(back.statusCode || 502, headers);
    back.pipe(res);
  });
  up.on("error", () => !res.headersSent && res.writeHead(502).end("Sara is starting. Try again in a moment."));
  req.pipe(up);
}

function onUpgrade(req, socket, head) {
  if (!letIn(req) || blocked(req.url)) {
    socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
    return;
  }
  const up = net.connect(opts.port, "127.0.0.1", () => {
    const headers = inside(req.headers);
    const lines = [`${req.method} ${req.url} HTTP/1.1`, ...Object.entries(headers).flatMap(([k, v]) => (Array.isArray(v) ? v.map((x) => `${k}: ${x}`) : [`${k}: ${v}`]))];
    up.write(lines.join("\r\n") + "\r\n\r\n");
    if (head?.length) up.write(head);
    up.pipe(socket);
    socket.pipe(up);
  });
  const drop = () => {
    up.destroy();
    socket.destroy();
  };
  up.on("error", drop);
  socket.on("error", drop);
  up.on("close", () => socket.destroy());
  socket.on("close", () => up.destroy());
}

function startGate() {
  if (gate) return;
  const mine = http.createServer(onRequest);
  gate = mine;
  mine.on("upgrade", onUpgrade);
  mine.on("error", (err) => {
    problem = `Phone door could not open (${err.code}).`;
    opts.log?.(`phone: door failed ${err.code}`);
    if (gate === mine) gate = null;
  });
  // ngrok tabhi jab darwaza sach mein hamara ho; warna wo us port par baithe kisi aur program ko bahar khol deta.
  mine.listen(GATE, "127.0.0.1", () => {
    if (gate !== mine) return;
    problem = "";
    startTunnel();
  });
}

/** ngrok: aapke ngrok khaate se HTTPS link. */
function startTunnel() {
  if (tunnel || !gate) return;
  const exe = process.env.SARHA_NGROK || "ngrok";
  const fixed = load().domain;
  tunnel = spawn(exe, ["http", String(GATE), "--log=stdout", "--log-format=json", ...(fixed ? [`--url=https://${fixed}`] : [])], { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  let rest = "";
  tunnel.stdout.on("data", (chunk) => {
    rest += chunk.toString();
    const lines = rest.split("\n");
    rest = lines.pop();
    for (const line of lines) {
      try {
        const e = JSON.parse(line);
        if (e.url && /^https:\/\//.test(e.url)) {
          url = e.url;
          problem = "";
          opts.log?.(`phone: link ready ${url}`);
        }
        if (e.lvl === "eror" || e.err) problem = String(e.err || e.msg || "ngrok problem").slice(0, 200);
      } catch {}
    }
  });
  tunnel.on("error", () => {
    problem = "ngrok was not found on this PC.";
    tunnel = null;
  });
  tunnel.on("exit", () => {
    tunnel = null;
    url = "";
  });
}

export function start(o) {
  opts = o;
  key();
  startGate();
}

export function stop() {
  tunnel?.kill();
  tunnel = null;
  gate?.close();
  gate = null;
  url = "";
}
