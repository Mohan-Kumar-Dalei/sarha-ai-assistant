/** Camera mein kya ho raha hai: log, chehra, haath ke ishaare, cheezein. Dekhne ka kaam eyes.worker.js karta hai. */
import { ask } from "./eyes.js";

// Jo cheezein pehchaani jaati hain aur jin par kuch kehna banta hai.
const THINGS = {
  "cell phone": "a phone",
  cup: "a cup",
  "wine glass": "a glass",
  bottle: "a bottle",
  bowl: "a bowl",
  book: "a book",
  banana: "a banana",
  apple: "an apple",
  orange: "an orange",
  sandwich: "a sandwich",
  pizza: "pizza",
  cake: "cake",
  "teddy bear": "a soft toy",
  toothbrush: "a toothbrush",
  umbrella: "an umbrella",
  backpack: "a bag",
  scissors: "scissors",
  "sports ball": "a ball",
  "tennis racket": "a racket",
  cat: "a cat",
  dog: "a dog",
  bird: "a bird",
};

/**
 * Abhi ka nazaara:
 * { people, box: [x, y, w, h] | null, face: { size, mood, sure, mouth, shut } | null, raised, hand, things }
 * Sab naap 0 se 1 (poori tasveer ke hisaab se). box = sabse bada insaan.
 */
export async function lookAt(video) {
  const r = await ask(video, "look");
  const said = (list, i) => list.filter((g) => g.i === i).map((g) => g.text);

  const faces = r.faces.map((f, i) => {
    const mood = f.mood ?? { emotion: "neutral", score: 0 };
    const g = said(r.saidFace, i);
    return {
      box: f.box,
      size: f.box[2],
      mood: { surprise: "surprised" }[mood.emotion] ?? mood.emotion,
      sure: mood.score,
      mouth: Number(g.map((t) => /mouth (\d+)%/.exec(t)?.[1]).find(Boolean) ?? 0),
      shut: g.includes("blink left eye") && g.includes("blink right eye"),
    };
  });
  faces.sort((a, b) => b.size - a.size);

  const persons = r.objects.filter((o) => o.label === "person" && o.score > 0.4).map((o) => o.box);
  persons.sort((a, b) => b[2] * b[3] - a[2] * a[3]);
  const body = r.bodies.find((b) => b.score > 0.5 && b.points.length >= 7);
  const at = (part) => body?.points.find((k) => k.part === part && k.score > 0.35)?.at;
  const nose = at("nose");
  const raised = Boolean(nose && ["leftWrist", "rightWrist"].some((p) => at(p) && at(p)[1] < nose[1] + 0.03));

  const hands = r.hands.map((h, i) => ({ ...h, g: said(r.saidHand, i) })).filter((h) => h.sure > 0.6 && h.wide > 0.04);
  const any = (name) => hands.some((h) => h.g.includes(name));
  const hand = any("thumbs up") ? "thumbs up" : any("victory") ? "victory" : any("open palm") && raised ? "open palm" : "";

  return {
    people: Math.max(persons.length, faces.length, body ? 1 : 0),
    box: persons[0] ?? body?.box ?? null,
    face: faces[0] ?? null,
    raised,
    hand,
    things: [...new Set(r.objects.filter((o) => o.score > 0.45 && THINGS[o.label]).map((o) => THINGS[o.label]))],
  };
}
