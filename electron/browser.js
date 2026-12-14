/**
 * Sara ka apna browser: Chromium (open source), jo Electron ke andar pehle se hai. Sara ki khidki ke
 * andar hi ek panel mein khulta hai; user bhi chala sakta hai aur Sara bhi (hand).
 * Iske cookies aur login Sara se bilkul alag rehte hain, aur websites ko camera, mic waghera nahi milta.
 *
 * Panel kahan aur kitna bada ho, page batata hai (client/src/Browser.jsx).
 */
import * as sound from "./sound.js";
import fs from "node:fs";
import path from "node:path";
import { ipcMain, session, shell, WebContentsView } from "electron";
import { ask, words } from "./hand.js";
import { lookCode } from "./look.js";

const HIDDEN = Boolean(process.env.SARHA_HIDDEN);
const POINTER = fs.readFileSync(path.join(import.meta.dirname, "pointer.js"), "utf8");
const WORLD = 7301; // pointer aur padhne ka code website ke apne code se alag duniya mein
const web = (url) => /^https?:\/\//i.test(url);

let app; // { win(), ours(url) }
let view = null;
let rect = null; // page ne jo jagah di; null = abhi dhaka hua
let full = false;
let problem = "";
let working = false; // Sara chala rahi hai
let stopped = false;
let sounding = false; // browser mein gaana/video baj raha hai

/** Address bar mein likha hua: website ho to kholo, warna dhoondho. */
function where(text) {
  const t = text.trim();
  if (!t) return "";
  if (web(t)) return t;
  if (/^[^\s/]+\.[a-z]{2,}(:\d+)?(\/\S*)?$/i.test(t)) return `https://${t}`;
  return `https://www.google.com/search?q=${encodeURIComponent(t)}`;
}

function show() {
  const win = app.win();
  if (!win) return;
  const wc = view?.webContents;
  win.webContents.send(
    "web:state",
    wc
      ? {
          open: true,
          url: wc.getURL() === "about:blank" ? "" : wc.getURL(),
          title: wc.getTitle(),
          loading: wc.isLoading(),
          back: wc.navigationHistory.canGoBack(),
          forward: wc.navigationHistory.canGoForward(),
          problem,
          working,
          playing: sounding,
        }
      : { open: false },
  );
}

function fit() {
  if (!view) return;
  const win = app.win();
  if (full) {
    const { width, height } = win.getContentBounds();
    view.setBounds({ x: 0, y: 0, width, height });
  } else if (rect) {
    const z = win.webContents.getZoomFactor();
    view.setBounds({ x: Math.round(rect.x * z), y: Math.round(rect.y * z), width: Math.round(rect.width * z), height: Math.round(rect.height * z) });
  }
  view.setBorderRadius?.(full ? 0 : 12);
  view.setVisible(full || Boolean(rect));
}

function make() {
  const win = app.win();
  view = new WebContentsView({ webPreferences: { sandbox: true, partition: "persist:browser", spellcheck: false, backgroundThrottling: false } });
  view.setBackgroundColor("#ffffff");
  view.setBounds({ x: 0, y: 0, width: 900, height: 560 });
  view.setVisible(false);
  win.contentView.addChildView(view);

  const wc = view.webContents;
  if (process.env.SARHA_HIDDEN === "1") wc.setAudioMuted(true); // test mein speaker se kuch na baje
  problem = "";
  wc.on("did-start-loading", () => {
    problem = "";
    show();
  });
  for (const e of ["did-stop-loading", "did-navigate", "did-navigate-in-page", "page-title-updated"]) wc.on(e, show);
  sounding = false;
  wc.on("media-started-playing", () => {
    sounding = true;
    show();
  });
  wc.on("media-paused", () => {
    sounding = false;
    show();
  });
  wc.on("did-fail-load", (_e, code, _text, _url, main) => {
    if (!main || code === -3) return;
    problem = "Couldn't open this page. Check the address and your internet.";
    show();
  });
  // Naye tab isi panel mein; sirf websites, koi aur program nahi.
  wc.setWindowOpenHandler(({ url }) => {
    if (web(url)) wc.loadURL(url).catch(() => {});
    return { action: "deny" };
  });
  wc.on("will-frame-navigate", (e) => {
    if (e.isMainFrame && !web(e.url)) e.preventDefault();
  });
  for (const [e, to] of [["enter-html-full-screen", true], ["leave-html-full-screen", false]])
    wc.on(e, () => {
      full = to;
      win.setFullScreen(to);
      fit();
    });
  wc.on("before-input-event", (e, key) => {
    if (key.type !== "keyDown") return;
    const name = key.key.toLowerCase();
    if (name === "escape" && working) halt();
    else if (key.control && name === "l") {
      win.webContents.focus();
      win.webContents.send("web:focus");
    } else if (key.alt && key.key === "ArrowLeft") wc.navigationHistory.goBack();
    else if (key.alt && key.key === "ArrowRight") wc.navigationHistory.goForward();
    else if (key.key === "F5" || (key.control && name === "r")) wc.reload();
    else return;
    e.preventDefault();
  });
  const mine = view;
  wc.on("destroyed", () => {
    if (view !== mine) return;
    view = null;
    full = false;
    show();
  });
  show();
}

/** Kholo. Bina pate ke: khaali panel. */
export function open(url) {
  if (!app.win()) return;
  if (!view) make();
  if (web(url)) view.webContents.loadURL(url).catch(() => {});
}

/** Sara ka page naya khul raha hai: jagah dobara batayega. */
export function cover() {
  rect = null;
  fit();
}

export function close() {
  halt();
  if (!view) return;
  const old = view;
  view = null;
  full = false;
  rect = null;
  app.win()?.contentView.removeChildView(old);
  old.webContents.close();
  show();
}

// ── Sara ka haath, is panel mein ──────────────────────────────────────────

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const within = (ms, work) => Promise.race([work, sleep(ms).then(() => null)]).catch(() => null);

function halt() {
  if (!working) return;
  stopped = true;
  finish();
}

function finish() {
  working = false;
  if (view) {
    run("sarhaPointer.hide()");
    if (view.webContents.debugger.isAttached()) view.webContents.debugger.detach();
  }
  show();
  return { done: true };
}

const run = (code) => within(3000, view.webContents.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]));
const pointer = async (code) => {
  await run(`${POINTER};${lookCode()}void ${code}`);
};

/** Asli mouse aur keyboard jaisa, par sirf is panel mein: user ka mouse hilta nahi. */
async function input(method, params) {
  const d = view.webContents.debugger;
  if (!d.isAttached()) {
    d.attach("1.3");
    await d.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
  }
  return d.sendCommand(method, params);
}

/** Panna khulne tak ruko. */
async function loaded(most = 9000) {
  const end = Date.now() + most;
  await sleep(250);
  while (view?.webContents.isLoadingMainFrame() && Date.now() < end) await sleep(120);
  await sleep(350);
}

const READ = `(() => {
  const all = (document.body?.innerText || "").replace(/[ \\t]+/g, " ").replace(/\\s*\\n\\s*/g, "\\n");
  const down = scrollY / Math.max(1, document.documentElement.scrollHeight);
  const from = Math.max(0, Math.floor(all.length * down) - 800);
  return all.slice(from, from + 6000);
})()`;

/** Panne ke sab link, button aur khaane, number ke saath; jo dikh rahe hain wo pehle. */
const THINGS = `(() => {
  const seen = new Set();
  const all = [];
  for (const e of document.querySelectorAll("a[href], button, input:not([type=hidden]), textarea, select, summary, video, [contenteditable=true], [role=button], [role=link], [role=tab], [role=menuitem], [role=option], [role=checkbox], [role=textbox], [role=searchbox]")) {
    const r = e.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || !e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || e.disabled) continue;
    const field = e.matches("input:not([type=submit], [type=button], [type=checkbox], [type=radio]), textarea, select, [contenteditable=true], [role=textbox], [role=searchbox]");
    const said = [e.getAttribute("aria-label"), field ? e.labels?.[0]?.innerText : e.innerText, e.placeholder, e.title, e.type === "password" ? "" : e.value, e.querySelector("img")?.alt, e.name];
    const name = String(said.find((s) => typeof s === "string" && s.trim()) ?? "").replace(/\\s+/g, " ").trim().slice(0, 70);
    const kind = e.type === "password" ? "password field" : field ? "field" : e.matches("a, [role=link]") ? "link" : e.tagName === "VIDEO" ? "video" : "button";
    const key = kind + name + (e.href ?? "");
    if ((!name && kind !== "video" && kind !== "field") || seen.has(key)) continue;
    seen.add(key);
    all.push({ e, kind, name, here: r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth });
  }
  const some = [...all.filter((x) => x.here), ...all.filter((x) => !x.here)].slice(0, 160);
  globalThis.sarhaThings = some.map((x) => x.e);
  return some.map((x, i) => ({ n: i + 1, kind: x.kind, name: x.name, here: x.here }));
})()`;

/**
 * Us cheez ko saamne lao; uski jagah lautao. Scroll ke baad page khisakta hai (YouTube naye video laata hai),
 * isliye jagah tab tak dobara naapo jab tak ruk na jaaye, aur pakka karo ki us bindu par sach mein wahi cheez hai.
 */
const SPOT = (n) => `(async () => {
  const e = globalThis.sarhaThings?.[${n - 1}];
  if (!e?.isConnected) return null;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const inside = (r) => r.top > 70 && r.bottom < innerHeight - 10 && r.left >= 0 && r.right <= innerWidth;
  if (!inside(e.getBoundingClientRect())) e.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
  const mine = (x, y) => {
    let hit = document.elementFromPoint(x, y);
    while (hit?.shadowRoot && hit.shadowRoot.elementFromPoint(x, y) && hit.shadowRoot.elementFromPoint(x, y) !== hit) hit = hit.shadowRoot.elementFromPoint(x, y);
    return !!hit && (e === hit || e.contains(hit) || hit.contains(e) || e.contains(hit.getRootNode()?.host ?? null));
  };
  const where = () => {
    const rects = [...e.getClientRects()].filter((r) => r.width > 2 && r.height > 2 && r.bottom > 0 && r.top < innerHeight);
    for (const r of rects.length ? rects : [e.getBoundingClientRect()])
      for (const [fx, fy] of [[0.5, 0.5], [0.3, 0.5], [0.7, 0.5], [0.5, 0.3], [0.5, 0.7], [0.15, 0.5]]) {
        const x = Math.round(r.x + r.width * fx), y = Math.round(r.y + r.height * fy);
        if (x >= 0 && y >= 0 && x < innerWidth && y < innerHeight && mine(x, y)) return { x, y, sure: true };
      }
    const r = rects[0] ?? e.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), sure: false };
  };
  let last = null;
  for (let i = 0; i < 12; i++) {
    await wait(i ? 120 : 60);
    const now = where();
    if (last && now.sure && Math.abs(now.x - last.x) < 2 && Math.abs(now.y - last.y) < 2) return now;
    last = now;
  }
  return last;
})()`;

async function look() {
  await loaded();
  if (!view) return { error: "The browser was closed." };
  const wc = view.webContents;
  const url = wc.getURL();
  if (!web(url)) return { picture: "", url: "", title: "", text: "", things: [] }; // abhi kuch khula nahi
  let picture = "";
  const shot = await within(4000, wc.capturePage());
  if (shot && !shot.isEmpty()) picture = (shot.getSize().width > 1280 ? shot.resize({ width: 1280 }) : shot).toJPEG(70).toString("base64");
  if (!picture) picture = (await within(4000, input("Page.captureScreenshot", { format: "jpeg", quality: 65 })))?.data ?? "";
  return { picture, url, title: wc.getTitle(), text: String((await run(READ)) ?? ""), things: (await run(THINGS)) || [] };
}

const KEYS = {
  enter: ["Enter", 13, "\r"], tab: ["Tab", 9], backspace: ["Backspace", 8], space: [" ", 32, " "], home: ["Home", 36], end: ["End", 35],
  "page up": ["PageUp", 33], "page down": ["PageDown", 34], left: ["ArrowLeft", 37], up: ["ArrowUp", 38], right: ["ArrowRight", 39], down: ["ArrowDown", 40],
};
const COMMANDS = { a: "selectAll", c: "copy", v: "paste", x: "cut", z: "undo", y: "redo" };

async function press(name) {
  const letter = name.match(/^ctrl\+([acvxzy])$/)?.[1];
  if (!letter && !KEYS[name]) return false;
  const [key, code, text] = letter ? [letter, letter.toUpperCase().charCodeAt(0)] : KEYS[name];
  const what = { key, windowsVirtualKeyCode: code, modifiers: letter ? 2 : 0 };
  await input("Input.dispatchKeyEvent", { ...what, type: text ? "keyDown" : "rawKeyDown", text, commands: letter ? [COMMANDS[letter]] : undefined });
  await input("Input.dispatchKeyEvent", { ...what, type: "keyUp" });
  return true;
}

async function mouse(x, y, button = "left", times = 1) {
  await input("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  for (let n = 1; n <= times; n++)
    for (const type of ["mousePressed", "mouseReleased"]) await input("Input.dispatchMouseEvent", { type, x, y, button, buttons: button === "left" ? 1 : 2, clickCount: n });
}

async function act(job, x, y) {
  const spot = x !== null;
  if (job.act === "click" || job.act === "double_click" || job.act === "right_click") {
    if (!spot) return false;
    await mouse(x, y, job.act === "right_click" ? "right" : "left", job.act === "double_click" ? 2 : 1);
  } else if (job.act === "scroll_up" || job.act === "scroll_down") {
    const { width, height } = view.getBounds();
    await input("Input.dispatchMouseEvent", { type: "mouseWheel", x: spot ? x : width / 2, y: spot ? y : height / 2, deltaX: 0, deltaY: height * (job.act === "scroll_up" ? -0.8 : 0.8) });
  } else if (job.act === "type") {
    if (spot) await mouse(x, y);
    await sleep(120);
    if (await run('document.activeElement?.type === "password"')) return "secret";
    await input("Input.insertText", { text: job.text });
    if (job.enter) await press("enter");
  } else if (job.act === "press") return press(job.key);
  else if (job.act === "go_back") view.webContents.navigationHistory.goBack();
  else return job.act === "none";
  return true;
}

/** YouTube ke khoj-nateeje: asli video (ad, shorts, playlist nahi), upar se neeche. */
const VIDEOS = `(() => {
  // Har design mein chale: /watch?v= wale link jinka apna naam ho (title). Ad, shorts, chapter link nahi.
  const AD = "ytd-ad-slot-renderer, ytd-in-feed-ad-layout-renderer, ytd-promoted-video-renderer, ytd-promoted-sparkles-web-renderer, ytd-reel-shelf-renderer, ytd-shorts, ytm-shorts-lockup-view-model, ytm-shorts-lockup-view-model-v2, [is-shorts], #masthead, #guide";
  const seen = new Set();
  const list = [];
  const names = [];
  for (const a of document.querySelectorAll('a[href*="/watch?v="]')) {
    const href = a.getAttribute("href") || "";
    const id = (href.match(/[?&]v=([\\w-]{6,})/) || [])[1];
    if (!id || seen.has(id) || /[?&]t=\\d/.test(href) || a.closest(AD)) continue;
    const box = a.closest("ytd-video-renderer, ytd-radio-renderer, ytd-playlist-renderer, yt-lockup-view-model, ytd-rich-item-renderer, ytd-compact-video-renderer") || a.parentElement;
    if (box && /sponsored|\\bad\\b/i.test(box.querySelector("[class*=badge], [class*=Badge], [aria-label*=Sponsored]")?.textContent || "")) continue;
    const name = (a.getAttribute("title") || a.getAttribute("aria-label") || a.innerText || "").replace(/\\s+/g, " ").trim();
    if (name.length < 4 || /^[\\d:]+( now playing)?$/i.test(name)) continue; // thumbnail ka samay, naam nahi
    const r = a.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;
    seen.add(id);
    list.push(a);
    names.push(name.slice(0, 120));
  }
  globalThis.sarhaThings = list;
  return names;
})()`;

/** Gaana/video seedha: khoj kholo, pick-wala video dabao (asli click, taaki apne aap chale), chalne tak ruko. AI ke kadam nahi: kuch second. */
async function play(query, pick, why) {
  const words = String(query || "").trim().slice(0, 150);
  if (!words) return { error: "Say what to play." };
  stopped = false;
  if (!view) open("");
  if (!view) return { error: "The app window is closed." };
  working = true;
  show();
  try {
    await view.webContents.loadURL(`https://www.youtube.com/results?search_query=${encodeURIComponent(words)}`).catch(() => {});
    await loaded();
    let titles = [];
    // YouTube bhaari hai: kabhi 10-20 second mein nateeje aate hain. Pehla video aate hi aage (pick wala bhi aa gaya ho to).
    for (let i = 0; i < 100 && titles.length < pick && !stopped && view; i++) {
      titles = (await run(VIDEOS)) || [];
      // Khidki dhaki ho to Chromium page banana rok deta hai; tasveer lene se page banta rehta hai
      if (!titles.length && i % 3 === 2) await within(1500, view.webContents.capturePage());
      if (titles.length && i > 24) break; // kam mile to jitne hain unhi mein se
      if (titles.length < pick) await sleep(250);
    }
    if (stopped || !view) return { error: "They stopped you." };
    if (/\/sorry\/|consent\./.test(view.webContents.getURL())) return { error: "YouTube or Google wants them to check something first. Ask them to do it in your browser." };
    if (!titles.length) return { error: "YouTube did not show any video in time. Try again in a moment." };
    const n = Math.min(pick, titles.length);
    const at = await run(SPOT(n));
    if (!at?.sure) return { error: "Something on the page is in the way. Try again." };
    await pointer(`sarhaPointer.move(${at.x}, ${at.y}, ${JSON.stringify(why || "Playing")})`);
    await sleep(300);
    const again = await run(SPOT(n));
    const { x, y } = again?.sure ? again : at;
    run("sarhaPointer.click()");
    await mouse(x, y);
    for (let i = 0; i < 40 && view && !stopped; i++) {
      await sleep(250);
      const state = await run(`(() => { const v = document.querySelector("video"); return location.pathname === "/watch" && v ? (v.paused ? "paused" : "playing") : "loading"; })()`);
      if (state === "playing") return { playing: titles[n - 1], others: titles.filter((_, i) => i !== n - 1).slice(0, 4) };
      if (state === "paused" && i > 12) {
        await press("space").catch(() => {}); // kabhi apne aap nahi chalta: ek baar chalao
      }
    }
    return view?.webContents.getURL().includes("/watch") ? { opened: titles[n - 1], now: "The video is open, but it may not have started. Ask them to press play if it is not playing." } : { error: "The video did not open." };
  } finally {
    working = false;
    if (view) run("sarhaPointer.hide()");
    show();
  }
}

/** "Scroll karo", "back karo": Sara ka browser saamne khula ho to usi mein. Na khula ho to { open: false }. */
async function quick(key) {
  if (!view || !view.getVisible() || !web(view.webContents.getURL())) return { open: false };
  if (key === "go_back") view.webContents.navigationHistory.goBack();
  else if (key === "refresh") view.webContents.reload();
  else if (key === "full_screen") await run(`(document.querySelector("video") || document.documentElement).requestFullscreen?.()`);
  else if (key === "scroll_up" || key === "scroll_down") {
    const [w, h] = (await run("[innerWidth, innerHeight]")) ?? [800, 600];
    await input("Input.dispatchMouseEvent", { type: "mouseWheel", x: Math.round(w / 2), y: Math.round(h / 2), deltaX: 0, deltaY: h * (key === "scroll_up" ? -0.8 : 0.8) });
  } else return { open: false };
  return { done: true, where: "your browser" };
}

/** Browser mein abhi kya khula/baj raha hai. */
async function playing() {
  if (!view || !web(view.webContents.getURL())) return { open: false, now: "Your browser has nothing open." };
  const state = await run(`(() => { const v = document.querySelector("video"); return v ? (v.paused ? "paused" : "playing") : "no video"; })()`);
  return { title: view.webContents.getTitle().replace(/ - YouTube$/, ""), site: new URL(view.webContents.getURL()).hostname.replace(/^www\./, ""), video: state };
}

/** hand.js ke hand() jaisa hi hukm, par is panel mein. Screen dikhana zaroori nahi. */
export async function hand(job) {
  if (job.act === "end") return finish();
  if (job.act === "play") return play(job.text, job.n || 1, job.why);
  if (job.act === "now") return playing();
  if (job.act === "quick") return quick(job.key);
  if (job.act === "close") {
    // "Browser band karo": Sara ka apna browser, Windows wala nahi
    if (!view) return { open: false };
    close();
    return { done: true };
  }
  if (job.act === "begin") {
    stopped = false;
    if (!view) open("");
    if (!view) return { error: "The app window is closed." };
    working = true;
    show();
    return { done: true };
  }
  const over = () => (stopped ? { error: "They stopped you." } : !view ? { error: "They closed your browser, so you stopped." } : null);
  if (over()) return over();
  if (job.act === "look") return look();
  const spot = Number.isFinite(job.x) && Number.isFinite(job.y);
  const [width, height] = (await run("[innerWidth, innerHeight]")) ?? [view.getBounds().width, view.getBounds().height]; // page ke apne pixel (zoom ho to bhi)
  let x = spot ? Math.round(job.x * width) : null;
  let y = spot ? Math.round(job.y * height) : null;
  if (job.n) {
    const at = await run(SPOT(job.n));
    if (!at) return { failed: "it is not on the page any more" };
    if (!at.sure) return { failed: "something is covering it (a pop-up or banner); close that first or pick another number" };
    ({ x, y } = at);
  }
  if (x !== null) {
    await pointer(`sarhaPointer.move(${x}, ${y}, ${JSON.stringify(job.why)})`);
    await sleep(380);
  }
  if (job.ask !== false) {
    const yes = await ask(words(job), x !== null && y > height * 0.6, app.win().getBounds());
    if (over()) return over();
    if (yes === null) return { done: false, now: "They did not press Allow in time, so you stopped there." };
    if (!yes) return { done: false, now: "They said no to this step, so you stopped there. Be fine with it." };
  }
  if (over()) return over();
  if (job.n) {
    // Pointer ke chalne tak page khisak gaya ho to nayi jagah par hi click
    const again = await run(SPOT(job.n));
    if (!again?.sure) return { failed: "it moved or got covered just before the click; look again" };
    if (Math.abs(again.x - x) > 2 || Math.abs(again.y - y) > 2) {
      ({ x, y } = again);
      await pointer(`sarhaPointer.move(${x}, ${y}, ${JSON.stringify(job.why)})`);
      await sleep(250);
    }
  }
  if (x !== null && job.act !== "none") run("sarhaPointer.click()");
  const ok = await act(job, x, y).catch(() => false);
  if (ok === "secret") return { done: false, now: "Passwords they must type themselves. Tell them so, warmly; you have stopped here." };
  return ok ? { done: true } : { failed: "the browser could not do that" };
}

// ──────────────────────────────────────────────────────────────────────────

/** o: { win() Sara ki khidki, ours(url) hamara page hai? } */
export function setup(o) {
  app = o;
  const ses = session.fromPartition("persist:browser");
  ses.setUserAgent(ses.getUserAgent().replace(/ sarha\/\S+/i, "")); // app ka naam websites ko na jaaye
  const allowed = (p) => p === "fullscreen" || p === "clipboard-sanitized-write";
  ses.setPermissionRequestHandler((_page, p, reply) => reply(allowed(p)));
  ses.setPermissionCheckHandler((_page, p) => allowed(p));
  ses.on("will-download", (e) => working && e.preventDefault()); // Sara khud kuch download nahi karti

  const on = (name, fn) =>
    ipcMain.on(`web:${name}`, (event, arg) => {
      if (app.ours(event.senderFrame?.url ?? "")) fn(arg);
    });
  on("hello", show);
  on("place", (r) => {
    rect = r && ["x", "y", "width", "height"].every((k) => Number.isFinite(r[k])) && r.width > 0 && r.height > 0 ? r : null;
    fit();
  });
  on("go", (text) => {
    const url = where(String(text));
    if (url) open(url);
  });
  on("open", () => open(""));
  on("back", () => view?.webContents.navigationHistory.goBack());
  on("forward", () => view?.webContents.navigationHistory.goForward());
  on("reload", () => view?.webContents.reload());
  on("outside", () => view && web(view.webContents.getURL()) && shell.openExternal(view.webContents.getURL()));
  on("stop", halt);
  // User ya Sara bol rahe hain: gaane ki awaaz dheemi (level 0-1), phir wapas jaisi thi.
  on("duck", (level) => {
    if (!Number.isFinite(level)) return;
    sound.duck(level); // baaki programs ka gaana bhi (Chrome, Spotify...)
    if (!view) return;
    const to = Math.min(1, Math.max(0, level));
    run(`(() => { for (const m of document.querySelectorAll("video, audio")) {
      if (m.dataset.sarhaVol === undefined) m.dataset.sarhaVol = String(m.volume);
      const was = Number(m.dataset.sarhaVol);
      m.volume = ${to} >= 1 ? was : Math.min(was, ${to});
      if (${to} >= 1) delete m.dataset.sarhaVol;
    } })()`).catch(() => {});
  });
  on("close", close);
}
