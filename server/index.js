import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import express from "express";
import { WebSocket, WebSocketServer } from "ws";
import * as db from "./db.js";
import * as events from "./events.js";
import * as memory from "./memory.js";
import * as reminders from "./reminders.js";
import * as tv from "./tv.js";
import { tool } from "./tools.js";

// Test ke liye doosre port par bhi chal sakta hai.
const PORT = Number(process.env.SARHA_PORT) || 4000;
const WEB = Number(process.env.SARHA_WEB_PORT) || 5173;
const AI = `http://127.0.0.1:${process.env.SARHA_AI_PORT || 8000}`;
const PAGE = path.join(import.meta.dirname, "../client/dist"); // desktop app yahi dikhati hai
const AI_DOWN = "Sara is still waking up. Try again in a few seconds.";
const LOCAL = new Set(["localhost", "127.0.0.1"]);

// Sirf isi PC ka Sara page baat kar sake, koi doosri website nahi.
function allowed(req) {
  try {
    if (!LOCAL.has(new URL(`http://${req.headers.host}`).hostname)) return false;
    const { origin } = req.headers;
    if (!origin) return req.headers["sec-fetch-site"] !== "cross-site";
    return [WEB, PORT].some((p) => origin === `http://localhost:${p}` || origin === `http://127.0.0.1:${p}`);
  } catch {
    return false;
  }
}

// Mausam ki screen (client/src/Weather.jsx) sirf in jagahon se data aur naqshe leti hai.
const WEATHER = ["https://api.open-meteo.com", "https://geocoding-api.open-meteo.com", "https://air-quality-api.open-meteo.com", "https://ipwho.is", "https://get.geojs.io", "https://api.rainviewer.com", "https://tilecache.rainviewer.com", "https://gibs.earthdata.nasa.gov", "https://tiles.openfreemap.org"].join(" ");

const app = express();
app.disable("x-powered-by");
app.use((req, res, next) => (allowed(req) ? next() : res.status(403).json({ error: "not allowed" })));
app.use(express.json({ limit: "2mb" }));
app.use((_req, res, next) => {
  res.setHeader(
    "Content-Security-Policy",
    `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; child-src blob:; connect-src 'self' ws://127.0.0.1:${PORT} ${WEATHER}; font-src 'self' data:; img-src 'self' data: blob: ${WEATHER}; object-src 'none'; base-uri 'none'; frame-src https://www.youtube-nocookie.com; frame-ancestors 'none'`,
  );
  next();
});
app.use(express.static(PAGE));

/** Website ka chhota nishaan (Sources ke gol ghere). */
const icons = new Map();
app.get("/api/icon/:host", async (req, res) => {
  const host = req.params.host.toLowerCase();
  if (!/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(host) || host.length > 80) return res.sendStatus(404);
  if (!icons.has(host)) {
    if (icons.size > 300) icons.clear();
    icons.set(
      host,
      fetch(`https://icons.duckduckgo.com/ip3/${host}.ico`, { signal: AbortSignal.timeout(6000) })
        .then(async (up) => {
          const type = up.headers.get("content-type") || "";
          if (!up.ok || !/^image\/(x-icon|vnd\.microsoft\.icon|png|jpeg|gif|webp)/.test(type)) return null;
          return { type, body: Buffer.from(await up.arrayBuffer()) };
        })
        .catch(() => null),
    );
  }
  const icon = await icons.get(host);
  if (!icon) return res.sendStatus(404);
  res.set({ "Content-Type": icon.type, "Cache-Control": "max-age=604800", "X-Content-Type-Options": "nosniff" }).send(icon.body);
});

app.get("/api/state", async (_req, res) => {
  const [mind, messages] = await Promise.all([db.getMind(), db.recentMessages()]);
  res.json({ ...mind, messages, phoneCall: phoneCalls > 0, remoteMic: phoneMics.size > 0 });
});

// Ek hi Sara: phone (electron/phone.js) par call chal rahi ho to PC chup rahe.
let phoneCalls = 0;
const page = (req) => String(req.body?.page ?? "").slice(0, 40); // jisne bheja, use dobara nahi

/** Sara ne baat mein roop badla (companion / professional). Settings jaisa hi: naya roop, saaf shuruaat. */
async function setPersona(persona) {
  if (persona === "assistant" || persona === "girlfriend") await db.saveMind({ persona, mood: "calm", heat: 0, because: "" });
  return db.getMind();
}

app.patch("/api/settings", async (req, res) => {
  const { userName, aiName, language, voice, selfTalk, askFirst, browser, persona } = req.body ?? {};
  const fields = {};
  if (aiName !== undefined) {
    fields.aiName = db.cleanName(aiName);
    if (!fields.aiName) return res.status(400).json({ error: "Enter a name for your assistant." });
  }
  if (userName !== undefined) {
    fields.userName = db.cleanName(userName);
    if (!fields.userName) return res.status(400).json({ error: "Enter a name." });
  }
  if (language !== undefined) {
    fields.language = db.cleanName(language);
    if (!fields.language) return res.status(400).json({ error: "Enter a language." });
    if (fields.language !== (await db.getMind()).language) fields.languageAsked = true;
  }
  if (voice !== undefined) fields.voice = String(voice).slice(0, 60);
  if (selfTalk !== undefined) fields.selfTalk = Boolean(selfTalk);
  if (askFirst !== undefined) fields.askFirst = Boolean(askFirst);
  if (browser === "inside" || browser === "outside") fields.browser = browser;
  if (persona === "assistant" || persona === "girlfriend") {
    fields.persona = persona;
    Object.assign(fields, { mood: "calm", heat: 0, because: "" }); // naya roop, saaf shuruaat
  }
  await db.saveMind(fields);
  const mind = await db.getMind();
  if (fields.aiName) writeAiName(mind.aiName);
  events.toApp({ type: "browser", where: mind.browser });
  res.json(mind);
});

app.get("/api/events", events.connect);
app.post("/api/tool", tool); // sirf Python bulata hai

// News TV (client/src/NewsTV.jsx)
app.get("/api/tv/channels", async (_req, res) => res.json({ channels: await tv.allLive() }));
app.get("/api/tv/headlines", async (req, res) => res.json({ headlines: await tv.headlines(req.query.lang === "en" ? "en" : "hi") }));

app.get("/api/reminders", async (_req, res) => res.json({ reminders: await reminders.list() }));

app.delete("/api/reminders/:id", async (req, res) => {
  await reminders.remove(req.params.id);
  res.json({ ok: true });
});

// ── Sikhaye hue kaam (ai/skills.py): Settings ka "Skills" panna aur "Learning" patti ──
// AI ka naam ek chhoti file mein bhi: Python (ai/persona.py) wahin se padhta hai, har request mein bhejna nahi padta
const AI_NAME_FILE = path.join(process.env.SARHA_DATA || path.join(import.meta.dirname, "..", ".data"), "ai-name.txt");
function writeAiName(name) {
  try {
    fs.mkdirSync(path.dirname(AI_NAME_FILE), { recursive: true });
    fs.writeFileSync(AI_NAME_FILE, String(name || "Sara"));
  } catch {}
}

// Gmail juda hai? (ai/mail.py) Settings ka "Mail" panna; password yahan kabhi nahi aata
app.get("/api/mail", async (_req, res) => {
  try {
    const up = await fetch(`${AI}/mail`, { signal: AbortSignal.timeout(8000) });
    res.json(await up.json());
  } catch {
    res.status(503).json({ error: AI_DOWN });
  }
});

const SKILLS_DIR = path.join(process.env.SARHA_DATA || path.join(import.meta.dirname, "..", ".data"), "skills");

app.get("/api/skills", async (_req, res) => {
  try {
    const up = await fetch(`${AI}/skills`, { signal: AbortSignal.timeout(8000) });
    res.json(await up.json());
  } catch {
    res.status(503).json({ error: AI_DOWN });
  }
});

app.post("/api/skills", async (req, res) => {
  const { userName } = await db.getMind();
  const { act, id, name, title, when, steps } = req.body ?? {};
  try {
    const up = await fetch(`${AI}/skills`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ act: String(act ?? ""), id: String(id ?? ""), name: String(name ?? "").slice(0, 80), userName, title, when, steps: Array.isArray(steps) ? steps.map(String) : undefined }),
      signal: AbortSignal.timeout(150_000), // seekhi hui baat samajhne mein waqt lagta hai
    });
    res.json(await up.json());
  } catch {
    res.status(503).json({ error: AI_DOWN });
  }
});

app.get("/api/skills/:id/:file", (req, res) => {
  const { id, file } = req.params;
  if (!/^[a-f0-9]{12}$/.test(id) || !/^v\d+-\d{2}\.jpg$/.test(file)) return res.status(404).end();
  res.sendFile(path.join(SKILLS_DIR, id, file), (err) => err && !res.headersSent && res.status(404).end());
});

/** Camera mein kuch badla: kuch kehne layak hai? Tasveer kahin save nahi hoti. */
app.post("/api/notice", async (req, res) => {
  const { userName } = await db.getMind();
  const { before, now, seen, stranger } = req.body ?? {};
  const up = await fetch(`${AI}/notice`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userName, before, now, seen, stranger: stranger === true }),
    signal: AbortSignal.timeout(15000),
  });
  res.json(up.ok ? await up.json() : { say: false });
});

// Chat ke baad browser naya mood yahan se leta hai.
app.get("/api/mind", async (_req, res) => {
  await reflecting;
  res.json(await db.getMind());
});

// ── Har baat ke baad: mood aur language yaad rakhna ────────────────────────

let reflecting = null; // chal raha kaam
let again = false;
let scene = 0; // jhagde mein uthkar jaana ya lautna: us waqt ka mood reflect na badle
let alone = false;

/** Kabhi fail ho to purana mood rehta hai; baat-cheet nahi rukti. */
function reflect() {
  if (reflecting) {
    again = true;
    return reflecting;
  }
  reflecting = (async () => {
    do {
      again = false;
      const began = scene;
      const [mind, turns] = await Promise.all([db.getMind(), db.historyFor(8, 6000)]);
      if (!turns.length) return;
      const up = await fetch(`${AI}/reflect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...mind, turns }),
        signal: AbortSignal.timeout(45000),
      });
      if (!up.ok) return;
      const { mood, heat, because, language, asked } = await up.json();
      const now = await db.getMind();
      const fields = alone || scene !== began ? {} : { mood, heat, because };
      // Isi beech user ne Settings mein language badli ho to uski chalegi.
      if (now.language === mind.language && (asked || !now.languageAsked)) {
        fields.language = language;
        fields.languageAsked = asked || now.languageAsked;
      }
      await db.saveMind(fields);
    } while (again);
  })()
    .catch((err) => console.error("reflect:", err.message))
    .finally(() => (reflecting = null));
  return reflecting;
}

/** Jhagde ke beech user uthkar gaya (left), wapas aaya (back), ya door se bola (off). */
app.post("/api/fight", async (req, res) => {
  const { now } = req.body ?? {};
  const { userName, heat, persona } = await db.getMind();
  if (persona !== "girlfriend") return res.json(await db.getMind()); // assistant jhagda nahi karti
  scene++;
  alone = now === "left";
  if (now === "left") await db.saveMind({ mood: "crying", heat: Math.max(2, heat), because: `${userName} walked out of a quarrel`.slice(0, 80) });
  if (now === "back") await db.saveMind({ mood: "loving", heat: 0, because: `${userName} came back, making up`.slice(0, 80) });
  res.json(await db.getMind());
});

app.delete("/api/messages", async (_req, res) => {
  await db.clearMessages();
  res.json({ ok: true });
});

app.get("/api/memories", async (_req, res) => res.json({ memories: await memory.list() }));

app.delete("/api/memories/:id", async (req, res) => {
  await memory.remove(req.params.id);
  res.json({ ok: true });
});

app.delete("/api/memories", async (_req, res) => {
  await memory.removeAll();
  res.json({ ok: true });
});

app.post("/api/chat", async (req, res) => {
  const text = String(req.body?.text ?? "").trim();
  if (!text) return res.status(400).json({ error: "Type a message." });
  const image = String(req.body?.image ?? "").slice(0, 700_000); // camera; kahin save nahi hoti
  const screen = String(req.body?.screen ?? "").slice(0, 1_400_000);
  if (text.length > 20000) return res.status(400).json({ error: "That message is too long." });

  const [mind, history, memories] = await Promise.all([db.getMind(), db.historyFor(40), memory.forReply(text)]);
  const mine = await db.saveMessage("user", text);
  events.tell({ type: "messages", messages: [mine], from: page(req) });

  res.setHeader("Content-Type", "application/x-ndjson");
  res.setHeader("Cache-Control", "no-cache");
  const send = (data) => res.writable && res.write(JSON.stringify(data) + "\n");
  send({ type: "saved", message: mine });

  const stop = new AbortController();
  res.on("close", () => stop.abort());

  let reply = "";
  let problem = null;
  try {
    const up = await fetch(`${AI}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...mind, history, memories, text, image, screen }),
      signal: stop.signal,
    });
    if (!up.ok) throw new Error(`ai ${up.status}`);
    const decoder = new TextDecoder();
    let rest = "";
    for await (const chunk of up.body) {
      rest += decoder.decode(chunk, { stream: true });
      const lines = rest.split("\n");
      rest = lines.pop();
      for (const line of lines) {
        if (!line) continue;
        const event = JSON.parse(line);
        if (event.type === "delta") {
          reply += event.text;
          send(event);
        } else if (event.type === "user_name") {
          const saved = await db.setUserName(event.name);
          if (saved) send({ type: "user_name", name: saved });
        } else if (event.type === "persona") {
          send({ type: "mind", mind: await setPersona(event.persona) });
        } else if (event.type === "quiet" || event.type === "work") {
          send(event);
        } else if (event.type === "error") {
          problem = event.message;
        }
      }
    }
  } catch (err) {
    if (!stop.signal.aborted) {
      console.error("chat:", err.message);
      problem = AI_DOWN;
    }
  }

  // Beech mein roka ho to bhi jitna bola utna yaad rahe.
  const message = reply.trim() ? await db.saveMessage("sarha", reply.trim()) : null;
  if (message) {
    events.tell({ type: "messages", messages: [message], from: page(req) });
    reflect().then(async () => events.tell({ type: "mind", mind: await db.getMind() })).catch(() => {});
  }
  memory.later();
  if (problem) send({ type: "error", message: problem, saved: message });
  else send({ type: "done", message });
  res.end();
});

app.use((err, _req, res, _next) => {
  console.error(err.message);
  if (res.headersSent) return res.end();
  res.status(err.status || 500).json({ error: "Something went wrong. Please try again." });
});

// ── Voice call: browser <-> yahan <-> Python ───────────────────────────────

const server = http.createServer(app);
const calls = new WebSocketServer({ noServer: true, maxPayload: 1 << 21 });

// Phone sirf mic (CallApp "Answer on PC"): phone ki awaaz ke tukde PC ki Sara tak; jawab PC ke speaker se.
const mics = new WebSocketServer({ noServer: true, maxPayload: 1 << 16 });
const phoneMics = new Set();
const pcEars = new Set();
function startMic(ws, req) {
  if (req.headers["x-sarha-phone"] === "1") {
    phoneMics.add(ws);
    events.tell({ type: "remote-mic", on: true });
    ws.on("message", (data, binary) => {
      if (!binary || data.length > 4096) return;
      for (const ear of pcEars) if (ear.readyState === WebSocket.OPEN) ear.send(data);
    });
    ws.on("close", () => {
      phoneMics.delete(ws);
      events.tell({ type: "remote-mic", on: phoneMics.size > 0 });
    });
  } else {
    pcEars.add(ws); // sirf isi PC ka page sun sakta hai
    ws.on("close", () => pcEars.delete(ws));
  }
  ws.on("error", () => {});
}

server.on("upgrade", (req, socket, head) => {
  const path = req.url?.split("?")[0];
  if (allowed(req) && path === "/api/remote-mic") return mics.handleUpgrade(req, socket, head, (ws) => startMic(ws, req));
  if (!allowed(req) || path !== "/api/call") {
    socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
    return;
  }
  calls.handleUpgrade(req, socket, head, (ws) => startCall(ws, req).catch((err) => {
    console.error("call:", err.message);
    ws.close();
  }));
});

async function startCall(browser, req) {
  const asleep = new URL(req.url, "http://x").searchParams.get("asleep") === "1"; // khidki band thi: Sara aaram mein
  const ai = new WebSocket(`${AI.replace("http", "ws")}/call`);
  const toBrowser = (data) => browser.readyState === WebSocket.OPEN && browser.send(JSON.stringify(data));
  const fromPhone = req.headers["x-sarha-phone"] === "1"; // sirf phone.js ka darwaza lagata hai
  if (fromPhone) {
    phoneCalls++;
    events.tell({ type: "phone", on: true });
    browser.on("close", () => {
      phoneCalls = Math.max(0, phoneCalls - 1);
      events.tell({ type: "phone", on: phoneCalls > 0 });
    });
  }

  // Suno pehle, database baad mein: warna jaldi aaye message chhoot jaate hain.
  browser.on("message", (data, binary) => {
    if (ai.readyState !== WebSocket.OPEN) return;
    ai.send(binary ? data : data.toString());
  });
  browser.on("close", () => {
    // Python ko aakhri baat bhejne ka mauka do, phir line band.
    if (ai.readyState === WebSocket.OPEN) ai.send(JSON.stringify({ type: "end" }));
    setTimeout(() => ai.terminate(), 5000);
  });
  browser.on("error", () => {});

  // Ek ke baad ek, taaki baatein database mein sahi tarteeb se jaayein.
  let queue = Promise.resolve();
  ai.on("message", (data, binary) => {
    if (binary) {
      if (browser.readyState === WebSocket.OPEN) browser.send(data);
      return;
    }
    const event = JSON.parse(data.toString());
    queue = queue.then(() => onAiEvent(event)).catch((err) => console.error("call:", err.message));
  });
  async function onAiEvent(event) {
    if (event.type === "turn") {
      if (event.lines.some((l) => l.role === "user")) alone = false;
      const messages = [];
      for (const line of event.lines) messages.push(await db.saveMessage(line.role, line.text, "call"));
      toBrowser({ type: "messages", messages });
      events.tell({ type: "messages", messages }); // doosri screen (PC ya phone) par bhi
      memory.later();
      reflect()
        .then(async () => {
          const mind = await db.getMind();
          toBrowser({ type: "mind", mind });
          events.tell({ type: "mind", mind });
        })
        .catch(() => {});
    } else if (event.type === "user_name") {
      const name = await db.setUserName(event.name);
      if (name) toBrowser({ type: "user_name", name });
    } else if (event.type === "persona") {
      const mind = await setPersona(event.persona);
      toBrowser({ type: "mind", mind });
      events.tell({ type: "mind", mind });
    } else {
      toBrowser(event);
    }
  }
  ai.on("error", () => toBrowser({ type: "error", message: AI_DOWN }));
  ai.on("close", () => queue.then(() => browser.close()));

  const [mind, history, memories] = await Promise.all([db.getMind(), db.historyFor(30, 8000), memory.always()]);
  const start = JSON.stringify({ type: "start", ...mind, history, memories, asleep });
  if (ai.readyState === WebSocket.OPEN) ai.send(start);
  else ai.once("open", () => ai.send(start));
}

// ── Shuru ──────────────────────────────────────────────────────────────────

try {
  await db.connect();
} catch (err) {
  console.error("Can't connect to MongoDB. Start the 'MongoDB' service in Windows.", err.message);
  process.exit(1);
}
memory.setup(AI);
db.getMind().then((mind) => writeAiName(mind.aiName), () => {});
reminders.watch(events.someoneThere, async (r) => {
  const message = await db.saveMessage("sarha", `⏰ ${r.text}`, "reminder");
  const { aiName } = await db.getMind();
  events.toApp({ type: "notify", title: `Reminder from ${aiName}`, body: r.text });
  events.tell({ type: "reminder", text: r.text, message });
});
server.listen(PORT, "127.0.0.1", () => {
  console.log(`Sara server: http://127.0.0.1:${PORT}`);
  db.getMind().then((mind) => events.toApp({ type: "browser", where: mind.browser }), () => {});
});
