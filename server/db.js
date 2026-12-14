import mongoose from "mongoose";

const MONGO_URL = process.env.MONGO_URL || "mongodb://127.0.0.1:27017/sarha";

// ai/persona.py PRO_MOODS jaisa hi
const PRO_MOODS = ["calm", "happy", "caring", "excited", "worried", "curious", "proud"];

const settingsSchema = new mongoose.Schema({
  _id: { type: String, default: "main" },
  userName: { type: String, default: "Boss", maxlength: 30 },
  aiName: { type: String, default: "Sara", maxlength: 30 }, // user apni AI ko jo naam de (default Sara)
  language: { type: String, default: "Hinglish", maxlength: 30 },
  languageAsked: { type: Boolean, default: false }, // user ne khud maangi: wo badle tabhi badle
  learnedTo: { type: mongoose.Schema.Types.ObjectId, default: null }, // yahan tak ki chat yaad kar li
  selfTalk: { type: Boolean, default: true }, // user chup ho to Sara khud baat shuru kare
  voice: { type: String, default: "", maxlength: 60 },
  mood: { type: String, default: "calm", maxlength: 20 },
  because: { type: String, default: "", maxlength: 80 },
  heat: { type: Number, default: 0 }, // gussa kitna hai, 0 se 3
  askFirst: { type: Boolean, default: false }, // PC par bhejne, likhne, mitaane se pehle poochhe
  browser: { type: String, enum: ["inside", "outside"], default: "inside" }, // links kahan khulein
  persona: { type: String, enum: ["assistant", "girlfriend"], default: "assistant" }, // professional assistant (default) ya girlfriend
});

const messageSchema = new mongoose.Schema(
  {
    role: { type: String, enum: ["user", "sarha"], required: true },
    text: { type: String, required: true },
    via: { type: String, enum: ["chat", "call", "work", "reminder"], default: "chat" },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
messageSchema.index({ createdAt: -1, _id: -1 });

const Settings = mongoose.model("Settings", settingsSchema);
const Message = mongoose.model("Message", messageSchema);

export async function connect() {
  await mongoose.connect(MONGO_URL, { serverSelectionTimeoutMS: 5000 });
}

const view = (m) => ({ id: String(m._id), role: m.role, text: m.text, via: m.via, at: m.createdAt });

export function cleanName(raw) {
  return String(raw ?? "")
    .replace(/[^\p{L}\p{M}\p{N} .'-]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 30);
}

const HOUR = 3600e3;

function gapText(ms) {
  if (ms < HOUR) return "";
  const [n, unit] = ms < 48 * HOUR ? [Math.round(ms / HOUR), "hour"] : [Math.round(ms / (24 * HOUR)), "day"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

/** Sara abhi kaisi hai: naam, language, awaaz, mood. Lambe waqt baad mood apne aap shaant. */
export async function getMind() {
  const [doc, last] = await Promise.all([
    Settings.findById("main").lean(),
    Message.findOne().sort({ createdAt: -1, _id: -1 }).select("createdAt").lean(),
  ]);
  const away = last ? Date.now() - last.createdAt : 0;
  const faded = !last || away > 8 * HOUR;
  if (faded && doc && (doc.mood !== "calm" || doc.heat)) await saveMind({ mood: "calm", because: "", heat: 0 });
  const persona = doc?.persona === "girlfriend" ? "girlfriend" : "assistant";
  const pro = persona === "assistant" && !PRO_MOODS.includes(doc?.mood || "calm"); // assistant na roti hai na gussa
  return {
    userName: doc?.userName || "Boss",
    aiName: doc?.aiName || "Sara",
    language: doc?.language || "Hinglish",
    languageAsked: Boolean(doc?.languageAsked),
    selfTalk: doc?.selfTalk ?? true,
    voice: doc?.voice || "",
    mood: faded || pro ? "calm" : doc?.mood || "calm",
    because: faded || pro ? "" : doc?.because || "",
    heat: faded || persona === "assistant" ? 0 : doc?.heat || 0,
    askFirst: Boolean(doc?.askFirst),
    browser: doc?.browser || "inside",
    persona,
    gap: gapText(away),
  };
}

export async function saveMind(fields) {
  await Settings.findByIdAndUpdate("main", fields, { upsert: true, runValidators: true });
}

export async function setUserName(raw) {
  const userName = cleanName(raw);
  if (!userName) return null;
  await Settings.findByIdAndUpdate("main", { userName }, { upsert: true });
  return userName;
}

export async function saveMessage(role, text, via = "chat") {
  return view(await Message.create({ role, text, via }));
}

export async function recentMessages(limit = 80) {
  const docs = await Message.find().sort({ createdAt: -1, _id: -1 }).limit(limit).lean();
  return docs.reverse().map(view);
}

/** Chat ka wo hissa jisse abhi yaadein nahi nikaali, purane se naye. */
export async function unlearned(limit) {
  const doc = await Settings.findById("main").select("learnedTo").lean();
  const docs = await Message.find(doc?.learnedTo ? { _id: { $gt: doc.learnedTo } } : {}).sort({ _id: 1 }).limit(limit).lean();
  return docs.map(view);
}

export const markLearned = (id) => saveMind({ learnedTo: id });

export async function markAllLearned() {
  const last = await Message.findOne().sort({ _id: -1 }).select("_id").lean();
  if (last) await markLearned(last._id);
}

/** Gemini ko bhejne layak pichli baatein: zyada lambi nahi, taaki kharcha kam rahe. */
export async function historyFor(limit, maxChars = 16000) {
  const kept = [];
  let chars = 0;
  for (const m of (await recentMessages(limit)).reverse()) {
    // Research aur code ke lambe jawab ka sirf shuru ka hissa, bina links ke.
    const text = m.via === "work" ? m.text.split("\n\n**Sources**")[0].slice(0, 1200) : m.text;
    chars += text.length;
    if (chars > maxChars) break;
    kept.push({ role: m.role, text, at: m.at }); // at: kab kaha (Sara ko "aaj/kal" pata rahe)
  }
  return kept.reverse();
}

export async function clearMessages() {
  await Message.deleteMany({});
  await saveMind({ mood: "calm", because: "", heat: 0 });
}
