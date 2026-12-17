/**
 * Mail ka jawab jaane se pehle user ki haan (ai/mail.py poochta hai). Card par kise aur kya ja raha hai, poora;
 * Allow ke bina koi mail nahi jaata, chahe Settings mein "Ask me first" band ho.
 */
import { screen } from "electron";
import { ask, isGuarded } from "./hand.js";

const STRANGER = { error: "Blocked: a stranger is in front of the camera and the owner is not there. Do nothing with their mail and tell them nothing about it. No mail was sent." };
let card = null;

export async function mail(job) {
  if (job.op === "cancel") {
    if (card && !card.isDestroyed()) card.destroy();
    return { done: true };
  }
  if (isGuarded()) return STRANGER;
  if (job.op === "look") return { ok: true };
  if (job.op !== "reply") return { error: "Unknown." };
  if (card) return { error: "Another reply is still waiting for their Allow. This one was NOT sent." };
  const what = [
    "Send this reply",
    `From: ${job.me}`,
    `To: ${job.to}${job.name ? ` (${job.name})` : ""}`,
    ...(job.other ? [`Careful: their mail came from ${job.other}, but asks for replies at the address above.`] : []),
    `Subject: ${job.subject}`,
    "",
    job.text,
  ].join("\n");
  const at = screen.getCursorScreenPoint();
  try {
    const yes = await ask(what, false, { ...at, width: 1, height: 1 }, (w) => (card = w));
    if (isGuarded()) return STRANGER;
    if (yes === null) return { allowed: false, now: "They did not press Allow in time. The mail was NOT sent; say so, and that you can show it again." };
    if (!yes) return { allowed: false, now: "They did not allow it. The mail was NOT sent. Be fine with it; ask in a few words if they want something changed." };
    return { allowed: true };
  } finally {
    card = null;
  }
}
