/** Sara ke wo kaam jo Python (Gemini) yahan se karwata hai. Har ek Gemini ko chhota sa jawab lautata hai. */
import * as db from "./db.js";
import { askApp, someoneThere, tell, toApp } from "./events.js";
import * as memory from "./memory.js";
import * as tv from "./tv.js";
import * as reminders from "./reminders.js";

const SEARCH = {
  youtube: (q) => `https://www.youtube.com/results?search_query=${q}`,
  amazon: (q) => `https://www.amazon.in/s?k=${q}`,
  flipkart: (q) => `https://www.flipkart.com/search?q=${q}`,
  wikipedia: (q) => `https://en.wikipedia.org/w/index.php?search=${q}`,
  github: (q) => `https://github.com/search?q=${q}`,
  reddit: (q) => `https://www.reddit.com/search/?q=${q}`,
  maps: (q) => `https://www.google.com/maps/search/${q}`,
  imdb: (q) => `https://www.imdb.com/find/?q=${q}`,
  stackoverflow: (q) => `https://stackoverflow.com/search?q=${q}`,
  ycombinator: () => "https://news.ycombinator.com/", // log front page hi chahte hain
  "news.google": (q) => `https://news.google.com/search?q=${q}`,
  myntra: (q) => `https://www.myntra.com/${q}`,
  quora: (q) => `https://www.quora.com/search?q=${q}`,
  "translate.google": (q) => `https://translate.google.com/?sl=auto&tl=en&text=${q}`,
};

/** Website ka saaf pata. Sirf naam aur raasta, taaki pate mein chhupa kar kuch bahar na jaaye. */
export function address({ site = "", search = "" }) {
  const words = encodeURIComponent(String(search).trim().slice(0, 200));
  const name = String(site).trim().toLowerCase().replace(/^(https?:)?\/\//, "").split(/[?#\s]/)[0];
  if (words) {
    const known = Object.keys(SEARCH).find((k) => name.includes(k)) ?? (name.includes(".") ? "" : Object.keys(SEARCH).find((k) => decodeURIComponent(words).toLowerCase().includes(k)));
    if (!name.includes(".") && !known) return `https://www.google.com/search?q=${words}`; // "search", "google" jaise naam: bas dhoondho
    return known ? SEARCH[known](words) : `https://www.google.com/search?q=${words}${name ? encodeURIComponent(` site:${name.split("/")[0]}`) : ""}`;
  }
  const full = /^[a-z0-9-]+$/.test(name) ? `${name}.com` : name;
  return /^([a-z0-9-]+\.)+[a-z]{2,}(\/[\w\-./~%@]{0,120})?$/.test(full) ? `https://${full}` : "";
}

const run = {
  async remember({ text }) {
    const saved = await memory.add(text);
    if (!saved) return { error: "Nothing to remember." };
    tell({ type: "remembered", text: saved });
    return { saved: true };
  },
  async recall({ query }) {
    return { memories: await memory.about(String(query ?? "")) };
  },
  async set_reminder(args) {
    const r = await reminders.add(args);
    if (!r) return { error: "That time has already passed. Ask them when." };
    tell({ type: "reminders" });
    return { set: true, for: r.when, repeat: r.repeat || "once" };
  },
  async list_reminders() {
    return { reminders: (await reminders.list()).map(({ id, text, when, repeat }) => ({ id, text, when, repeat })) };
  },
  async cancel_reminder({ id }) {
    const done = await reminders.remove(id);
    if (done) tell({ type: "reminders" });
    return done ? { cancelled: true } : { error: "No reminder with that id. Call list_reminders." };
  },
  async open_browser(args) {
    const url = args.site || args.search ? address(args) : "https://www.google.com/";
    if (!url) return { error: "That is not a website name. Ask which site." };
    const where = ["inside", "outside"].includes(args.where) ? args.where : "";
    return toApp({ type: "open", url, where }) ? { opened: url } : { error: "This only works in the Sara desktop app." };
  },
  async remember_face({ name }) {
    tell({ type: "face", name: db.cleanName(name) });
    return { started: true, now: "The camera is learning the face; it takes a few seconds and the app shows when it is done. Ask them to look at the camera." };
  },
  /** Arrow dikhana, ya user ke "Allow" par click/type. */
  async hand({ act, where, n, x, y, label, text, key, enter, ask, why, keep, sharp, save, about }) {
    const job = { act: String(act), where: where === "web" ? "web" : "pc", n: Number.isInteger(n) && n > 0 && n < 1000 ? n : 0, x, y, ask: ask !== false, why: String(why ?? "").slice(0, 140), label: String(label ?? "").slice(0, 80), text: String(text ?? "").slice(0, 1500), key: String(key ?? "").slice(0, 30), enter: enter === true, keep: keep !== false, sharp: sharp === true, save: save === true, about: String(about ?? "").slice(0, 4000) };
    return (await askApp({ type: "hand", job }, save === true ? 11 * 60_000 : 120_000)) ?? { error: "This only works in the Sara desktop app." };
  },
  /** Folder/file banana ya kholna (electron/files.js). */
  async files({ op, path, text, replace, open_with: how }) {
    const job = { act: "files", op: String(op ?? ""), path: String(path ?? "").slice(0, 400), text: String(text ?? "").slice(0, 1_500_000), replace: replace === true, with: String(how ?? "").slice(0, 20) };
    return (await askApp({ type: "hand", job }, 30_000)) ?? { error: "This only works in the Sara desktop app." };
  },
  /** Code project (electron/projects.js): banana, npm install, dev server, VS Code. */
  async project({ op, path, kind, title, files, packages, replace, with: how, file }) {
    const text = (v, n) => String(v ?? "").slice(0, n);
    const job = { act: "project", op: text(op, 20), path: text(path, 400), kind: text(kind, 10), title: text(title, 80), replace: replace === true, with: text(how, 20), file: text(file, 300) };
    if (files && typeof files === "object") job.files = Object.fromEntries(Object.entries(files).slice(0, 120).map(([k, v]) => [text(k, 300), text(v, 400_000)]));
    if (packages && typeof packages === "object") job.packages = { client: [].concat(packages.client ?? []).slice(0, 30), server: [].concat(packages.server ?? []).slice(0, 30) };
    return (await askApp({ type: "hand", job }, 10 * 60_000)) ?? { error: "This only works in the Sara desktop app." };
  },
  /**
   * Mail (ai/mail.py). look: abhi mail dikhana theek hai? (anjaan aadmi saamne ho to nahi)
   * reply: poora jawab card par, user Allow dabaye tabhi { allowed: true }. cancel: card band.
   */
  async mail_ok({ op, me, to, name, other, subject, text }) {
    if (!["look", "reply", "cancel"].includes(op)) return { error: "Unknown." };
    const job = { op };
    if (op === "reply") {
      // Kaatna nahi: card par jo dikhe, bilkul wahi jaana chahiye
      if (typeof text !== "string" || !text || text.length > 5000 || !to) return { error: "The reply is empty or too long. It was NOT sent." };
      Object.assign(job, { me: String(me ?? ""), to: String(to), name: String(name ?? ""), other: String(other ?? ""), subject: String(subject ?? ""), text });
    }
    const got = await askApp({ type: "mail", job }, op === "reply" ? 130_000 : 5_000);
    return got ?? (op === "reply" ? { error: "Mails can only be sent from the Sara desktop app. It was NOT sent." } : { ok: true });
  },
  /** Naye mail aaye: Windows notification, aur Sara bata de. Koi sunne wala na ho to baad mein (held). */
  async new_mail({ total, mails }) {
    if (!someoneThere()) return { held: true };
    if ((await askApp({ type: "mail", job: { op: "look" } }, 5_000))?.error) return { held: true };
    const n = Number(total) || 1;
    const list = (Array.isArray(mails) ? mails : []).slice(0, 3).map((m) => ({ from: String(m?.from ?? "").slice(0, 40), subject: String(m?.subject ?? "").slice(0, 60) }));
    if (!list.length) return { ok: true };
    const title = n === 1 ? `New mail from ${list[0].from}` : `${n} new mails`;
    toApp({ type: "notify", title, body: n === 1 ? list[0].subject : list.map((m) => `${m.from}: ${m.subject}`).join("\n") });
    tell({ type: "mail", title, text: `${n} new. ${list.map((m) => `From ${m.from}: "${m.subject}"`).join("; ")}` });
    return { ok: true };
  },
  /** Chal raha kaam (research, browser, PC): client/src/Jobs.jsx mein dikhta hai. */
  async progress({ id, kind, title, now, sites, over }) {
    const text = (s, n) => String(s ?? "").slice(0, n);
    const job = { type: "progress", id: text(id, 40), over: over === true };
    if (!job.over) {
      Object.assign(job, { kind: text(kind, 20), title: text(title, 160), now: text(now, 120) });
      if (Array.isArray(sites))
        job.sites = sites
          .slice(0, 12)
          .map((s) => ({ url: text(s.url, 2000), host: text(s.host, 80), title: text(s.title, 100), state: text(s.state, 10) }))
          .filter((s) => /^https:\/\//.test(s.url));
    }
    tell(job);
    return { ok: true };
  },
  /** Sara ki mausam wali screen (client/src/Weather.jsx). */
  async tv({ channel, language }) {
    const ch = tv.pick(channel, /english/i.test(String(language)) ? "en" : "hi");
    const [now, news] = await Promise.all([tv.live(ch.id), tv.headlines(ch.lang)]);
    tell({ type: "tv", channel: ch.id });
    return {
      shown: true,
      channel: ch.name,
      on_air: now?.video ? now.title : "This channel is not live right now; the screen shows the others.",
      headlines: news.slice(0, 8).map((h) => `${h.title} (${h.source})`),
      other_channels: tv.CHANNELS.map((c) => c.name),
    };
  },
  /** Sara ki apni screen band: weather, news_tv ya all (browser electron mein band hota hai). */
  async close_view({ what }) {
    const w = ["weather", "news_tv", "all"].includes(what) ? what : "all";
    tell({ type: "close", what: w });
    return { done: true };
  },
  async weather({ place }) {
    const num = (v, lo, hi) => (Number.isFinite(v) && v >= lo && v <= hi ? v : null);
    const spot = { name: String(place?.name ?? "").slice(0, 80), region: String(place?.region ?? "").slice(0, 80), country: String(place?.country ?? "").slice(0, 60), lat: num(place?.lat, -90, 90), lon: num(place?.lon, -180, 180) };
    if (spot.lat === null || spot.lon === null) return { error: "No place." };
    tell({ type: "weather", place: spot });
    return { shown: true };
  },
  async card({ text }) {
    tell({ type: "messages", messages: [await db.saveMessage("sarha", String(text).slice(0, 40_000), "work")] });
    return { ok: true };
  },
};

export async function tool(req, res) {
  const { name, args } = req.body ?? {};
  if (!Object.hasOwn(run, name)) return res.status(404).json({ error: "no such tool" });
  res.json(await run[name](args ?? {}));
}
