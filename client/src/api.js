const OFFLINE = "Can't reach Sara. Run START-SARHA again.";

async function ask(path, options) {
  let res;
  try {
    res = await fetch(path, options);
  } catch {
    throw new Error(OFFLINE);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) throw new Error(data?.error || OFFLINE);
  return data;
}

const json = (method, body) => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const getState = () => ask("/api/state");
/** now: "left" | "back" | "off" */
export const fight = (now) => ask("/api/fight", json("POST", { now }));
export const getMind = () => ask("/api/mind");
export const saveSettings = (fields) => ask("/api/settings", json("PATCH", fields));
export const clearAll = () => ask("/api/messages", { method: "DELETE" });

export const getMemories = () => ask("/api/memories");
export const forgetMemory = (id) => ask(`/api/memories/${id}`, { method: "DELETE" });
export const forgetAll = () => ask("/api/memories", { method: "DELETE" });

export const getReminders = () => ask("/api/reminders");
export const cancelReminder = (id) => ask(`/api/reminders/${id}`, { method: "DELETE" });
/** Gmail juda hai? { on, address, problem, checked } */
export const getMail = () => ask("/api/mail");
export const notice = (pictures) => ask("/api/notice", json("POST", pictures));
/** Sikhaye hue kaam (ai/skills.py). */
export const getSkills = () => ask("/api/skills");
export const skillAct = (body) => ask("/api/skills", json("POST", body));
export const skillPic = (id, file) => `/api/skills/${id}/${file}`;

/** Is screen ki pehchaan: apne bheje message dobara na aayein (server/events.js). */
export const PAGE = Math.random().toString(36).slice(2, 12);

/** Sara ka jawab tukda-tukda aata hai; har tukde par onEvent chalta hai. */
export async function chat(body, onEvent, signal) {
  let res;
  try {
    res = await fetch("/api/chat", { ...json("POST", { ...body, page: PAGE }), signal });
  } catch (err) {
    if (err.name === "AbortError") return;
    throw new Error(OFFLINE);
  }
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || OFFLINE);

  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  let finished = false;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      rest += value;
      const lines = rest.split("\n");
      rest = lines.pop();
      for (const line of lines) {
        if (!line) continue;
        const event = JSON.parse(line);
        if (event.type === "done" || event.type === "error") finished = true;
        onEvent(event);
      }
    }
  } catch (err) {
    if (err.name === "AbortError") return;
    throw new Error(OFFLINE);
  }
  if (!finished && !signal?.aborted) throw new Error(OFFLINE);
}
