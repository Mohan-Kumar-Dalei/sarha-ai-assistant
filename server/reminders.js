/** Reminder: MongoDB mein rehte hain, isliye app band karke kholne par bhi yaad rehte hain. */
import mongoose from "mongoose";

const schema = new mongoose.Schema({
  text: { type: String, required: true, maxlength: 200 },
  at: { type: Date, required: true, index: true },
  repeat: { type: String, enum: ["", "daily", "weekly"], default: "" },
});
const Reminder = mongoose.model("Reminder", schema);

const pad = (n) => String(n).padStart(2, "0");
/** Is PC ke waqt ke hisaab se, jaise 2026-12-11 19:30 */
const local = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
const view = (r) => ({ id: String(r._id), text: r.text, at: r.at, when: local(r.at), repeat: r.repeat });

export async function add({ text, at, repeat }) {
  const when = new Date(at);
  if (!String(text ?? "").trim() || Number.isNaN(+when)) throw new Error("bad reminder");
  if (when < Date.now() - 60_000) return null; // beeta hua waqt
  const kind = ["daily", "weekly"].includes(repeat) ? repeat : "";
  return view(await Reminder.create({ text: String(text).trim().slice(0, 200), at: when, repeat: kind }));
}

export const list = async () => (await Reminder.find().sort({ at: 1 }).limit(50).lean()).map(view);

export async function remove(id) {
  return mongoose.isValidObjectId(id) && (await Reminder.deleteOne({ _id: id })).deletedCount > 0;
}

/** Waqt ho gaya ho to fire(reminder) chalao. ready() false ho to rukta hai, kuch chhootta nahi. */
export function watch(ready, fire) {
  let busy = false;
  setInterval(async () => {
    if (busy || !ready()) return;
    busy = true;
    try {
      for (const r of await Reminder.find({ at: { $lte: new Date() } }).sort({ at: 1 })) {
        if (r.repeat) {
          const next = new Date(r.at);
          while (next <= Date.now()) next.setDate(next.getDate() + (r.repeat === "weekly" ? 7 : 1));
          await Reminder.updateOne({ _id: r._id }, { at: next });
        } else {
          await r.deleteOne();
        }
        await fire(view(r));
      }
    } catch (err) {
      console.error("reminders:", err.message);
    } finally {
      busy = false;
    }
  }, 5000);
}
