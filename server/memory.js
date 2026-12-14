/**
 * Sara ki pakki yaaddasht.
 * Baat thamne par nayi baaton mein se kaam ki cheezein nikaal kar MongoDB mein rakhta hai.
 * Dhoondne ke liye Pinecone; wo na chale to bhi khaas yaadein MongoDB se mil jaati hain.
 */
import mongoose from "mongoose";
import * as db from "./db.js";

const schema = new mongoose.Schema(
  {
    text: { type: String, required: true, maxlength: 300 },
    kind: { type: String, default: "about" },
    importance: { type: Number, default: 2 }, // 3 = hamesha yaad rahe
    gone: { type: Boolean, default: false }, // Sara ne khud bhulayi; galti ho to wapas la sakein
    indexed: { type: Boolean, default: false }, // Pinecone mein pahunch gayi?
  },
  { timestamps: true },
);
const Memory = mongoose.model("Memory", schema);

const QUIET_MS = 20_000; // itni der baat thame tab yaad karne baithe
const CLOSE_ENOUGH = 0.58; // Pinecone ka score isse kam ho to baat milti nahi
const FEW = 60; // itni hi yaadein hon to sab saath bhej do, dhoondne mein der na lage

let AI = "";
export function setup(url) {
  AI = url;
  later(15_000); // pichli baar jo reh gaya tha
}

async function ai(path, body, ms = 20_000) {
  const res = await fetch(AI + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(ms),
  });
  if (!res.ok) throw new Error(`${path} ${res.status}`);
  return res.json();
}

// Kab ki baat: "today / yesterday / 3 days ago" saaf likha ho, warna model din ka andaaza lagata tha
// (2026-12-14: aaj ki baat ko "shayad pichle hafte" bola).
const DAY = 864e5;
const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
export function ago(d) {
  const days = Math.round((dayStart(new Date()) - dayStart(new Date(d))) / DAY);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  return `${Math.round(days / 30)} months ago`;
}
const line = (m) => {
  const first = m.createdAt || m.updatedAt;
  const again = m.updatedAt && ago(m.updatedAt) !== ago(first) ? `, last confirmed ${ago(m.updatedAt)}` : "";
  return `(${ago(first)}, ${new Date(first).toLocaleDateString("en-CA")}${again}) ${m.text}`;
};

// ── Yaad karna ────────────────────────────────────────────────────────────

let timer;
let busy = false;

/** Baat chal rahi ho to rukte raho; thame to seekho. */
export function later(ms = QUIET_MS) {
  clearTimeout(timer);
  timer = setTimeout(() => learn().catch((err) => console.error("memory:", err.message)), ms);
}

async function learn() {
  if (busy) return later();
  busy = true;
  try {
    for (;;) {
      const turns = await db.unlearned(40);
      if (!turns.length) break;
      if (turns.some((t) => t.role === "user")) {
        const { userName } = await db.getMind();
        const said = turns.filter((t) => t.role === "user").map((t) => t.text).join("\n");
        const [near, top] = await Promise.all([find(said, 12, 0).catch(() => []), core(20)]);
        const known = [...new Map([...near, ...top].map((m) => [String(m._id), m])).values()];
        const { ops } = await ai(
          "/memorize",
          { userName, turns: turns.filter((t) => ["chat", "call"].includes(t.via)), known: known.map((m) => ({ id: String(m._id), text: line(m) })) },
          60_000,
        );
        for (const op of ops) await apply(op);
      }
      await db.markLearned(turns.at(-1).id);
    }
    await index();
  } finally {
    busy = false;
  }
}

async function apply({ op, id, text, kind, importance }) {
  if (op === "remove") await Memory.updateOne({ _id: id }, { gone: true });
  else if (op === "update") await Memory.updateOne({ _id: id }, { text, kind, importance, indexed: false });
  else await Memory.create({ text, kind, importance });
}

/** User ne khud kaha "yaad rakhna": turant, pakka. */
export async function add(raw) {
  const text = String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
  if (!text) return "";
  await Memory.create({ text, kind: "about", importance: 3 });
  index().catch((err) => console.error("memory:", err.message));
  return text;
}

/** Jo yaadein abhi Pinecone mein nahi gayin, unhe bhejo. */
async function index() {
  for (;;) {
    const docs = await Memory.find({ indexed: false }).limit(20).lean();
    if (!docs.length) return;
    await ai("/memory/save", { items: docs.map((m) => ({ id: String(m._id), text: m.text })) }, 90_000);
    for (const m of docs) await Memory.updateOne({ _id: m._id, text: m.text }, { indexed: true }, { timestamps: false });
  }
}

// ── Yaad aana ─────────────────────────────────────────────────────────────

const core = (n) => Memory.find({ gone: { $ne: true }, importance: { $gte: 2 } }).sort({ importance: -1, updatedAt: -1 }).limit(n).lean();

async function find(query, k, least = CLOSE_ENOUGH, ms = 4000) {
  const { hits } = await ai("/memory/search", { query, k }, ms);
  const ids = hits.filter((h) => h.score >= least).map((h) => h.id);
  const docs = new Map((await Memory.find({ _id: { $in: ids }, gone: { $ne: true } }).lean()).map((m) => [String(m._id), m]));
  return ids.map((id) => docs.get(id)).filter(Boolean);
}

/** Hamesha yaad rehne wali baatein. */
export async function always() {
  if ((await Memory.countDocuments()) <= FEW) return (await Memory.find({ gone: { $ne: true } }).sort({ updatedAt: -1 }).lean()).map(line);
  return (await core(30)).map(line);
}

/** Is baat se judi yaadein. */
export async function about(query, k = 8) {
  try {
    return (await find(query, k)).map(line);
  } catch (err) {
    console.error("memory:", err.message);
    return [];
  }
}

/** Likhi hui baat ke jawab ke liye: khaas + isse judi. */
export async function forReply(text) {
  if ((await Memory.countDocuments()) <= FEW) return always();
  const [a, b] = await Promise.all([always(), about(text)]);
  return [...new Set([...a, ...b])];
}

// ── Dekhna aur mitana (Settings) ──────────────────────────────────────────

export const list = async () =>
  (await Memory.find({ gone: { $ne: true } }).sort({ updatedAt: -1 }).lean()).map((m) => ({ id: String(m._id), text: m.text, at: m.updatedAt }));

export async function remove(id) {
  if (!mongoose.isValidObjectId(id)) return;
  await Memory.deleteOne({ _id: id });
  // Pinecone mein sirf number reh jaate hain; na mite to bhi yaad wapas nahi aati.
  ai("/memory/forget", { ids: [String(id)] }).catch((err) => console.error("memory:", err.message));
}

export async function removeAll() {
  await Memory.deleteMany({});
  await db.markAllLearned(); // purani chat se wahi yaadein dobara na banein
  ai("/memory/forget", {}).catch((err) => console.error("memory:", err.message));
}
