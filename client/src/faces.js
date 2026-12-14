/** Chehre dhoondhna aur pehchaanna. Sab kuch isi PC par hota hai, kahin bheja nahi jaata. */
import { ask, stopEyes } from "./eyes.js";

const STORE = "sarha-faces";
// Nishaan (faceres, 1024 number) ke beech ki doori: 0 = bilkul wahi, 2 = bilkul ulta.
// Test (2026-12-14, 24 log, photo se yaad, camera jaisi roshni/dhundh): ek nazar 0.8 par anjaan ko saved maanna ~1%;
// kai nazar ka ausat 0.86 par saved insaan 98% sahi, anjaan ~1%. Purana face-api 0.57 par anjaan ~30% baar saved naam paate the.
const ONE = 0.8; // ek nazar
const MANY = 0.86; // kai nazar ka ausat
const CLOSE = 0.04; // do saved log itne paas: kisi ka naam mat lo
const SURE = 0.55; // itna pakka ho to camera wala chehra bhi yaad karo (photo se yaad kiye log camera mein aur achhe pehchaane jaayein)
const KEEP = 16;
// Anjaan tabhi jab har saved insaan se saaf door ho. Beech ka (0.86-0.98) "pata nahi": kuch mat karo.
// (2026-12-14: Vicky khud anjaan maane gaye aur PC lock ho gaya. Galat lock, chhooti pehchaan se kahin bura hai.)
const FAR = 0.98;

/** [{ name, ids: [[1024 number]], pics: [data URL] }]  (purane: prints [[128]], ids nahi) */
export function knownFaces() {
  try {
    return JSON.parse(localStorage.getItem(STORE)) || [];
  } catch {
    return [];
  }
}

const save = (list) => localStorage.setItem(STORE, JSON.stringify(list));
const unit = (v) => {
  const n = Math.hypot(...v) || 1;
  return v.map((x) => Math.round((x / n) * 1e4) / 1e4);
};
const apart = (a, b) => Math.sqrt(Math.max(0, a.reduce((sum, x, i) => sum + (x - b[i]) ** 2, 0)));

/** Purane version mein yaad kiya: pehchaan nahi sakti, ya sirf chhoti tasveer se bana kamzor nishaan (weak). Nayi photo/camera chahiye. */
export const needsPhoto = (f) => (f.ids?.length ?? 0) < 3 || Boolean(f.weak); // 3 se kam nishaan: purani chhoti tasveer se bana, pehchaan kamzor

export const forgetFace = (name) => save(knownFaces().filter((f) => f.name !== name));

/** ids: chehre ke nishaan. pics: chhoti tasveerein (Settings mein dikhti hain), sirf isi PC par. */
export function addFace(name, ids, pics = [], { weak = false, learned = false } = {}) {
  const old = knownFaces().find((f) => f.name === name);
  // Kamzor (purane version se bane) nishaan: asli photo/camera aate hi hata do
  const keep = old?.weak && !weak && !learned ? [] : (old?.ids ?? []);
  const all = [...keep, ...ids.map(unit)];
  // pehle ke kuch (photo/camera se jaan-boojhkar diye) hamesha rakho, baaki naye
  const kept = all.length > KEEP ? [...all.slice(0, 6), ...all.slice(-(KEEP - 6))] : all;
  const stillWeak = weak || (Boolean(old?.weak) && learned);
  save([...knownFaces().filter((f) => f.name !== name), { name, ids: kept, pics: [...pics, ...(old?.pics ?? [])].filter(Boolean).slice(0, 4), ...(stillWeak ? { weak: true } : {}) }]);
}

/** Chhoti (128 px) tasveer, data URL. box diya ho to chehre ke aas-paas se, warna beech se. */
export function thumb(source, box) {
  const w = source.videoWidth ?? source.width;
  const h = source.videoHeight ?? source.height;
  if (!w || !h) return "";
  let side = Math.min(w, h);
  let x = (w - side) / 2;
  let y = (h - side) / 2;
  if (box) {
    side = Math.min(Math.max(box.w, box.h) * 1.8, w, h);
    x = Math.min(Math.max(box.x + box.w / 2 - side / 2, 0), w - side);
    y = Math.min(Math.max(box.y + box.h / 2 - side / 2, 0), h - side);
  }
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  c.getContext("2d").drawImage(source, x, y, side, side, 0, 0, 128, 128);
  return c.toDataURL("image/jpeg", 0.8);
}

/** Har saved insaan se doori, sabse paas pehle: [{ name, d }] */
function distances(print) {
  const out = [];
  for (const f of knownFaces()) {
    if (!f.ids?.length) continue;
    let d = Infinity;
    for (const p of f.ids) d = Math.min(d, apart(p, print));
    out.push({ name: f.name, d });
  }
  return out.sort((a, b) => a.d - b.d);
}

/** Naam tabhi jab kaafi paas ho, aur koi doosra saved insaan bhi utna hi paas na ho. */
function decide(list, limit) {
  const [best, next] = list;
  if (!best || best.d >= limit) return "";
  if (next && next.d - best.d < CLOSE) return "";
  return best.name;
}

/** Ek tasveer/frame ke chehre. Camera frame 640 par; photo 1280 par (chhota chehra bhi saaf). */
async function look(source, wide = 640) {
  const found = await ask(source, "faces", wide);
  return found
    .filter((f) => wide !== 640 || f.width > 32) // camera: bahut door ka chehra nahi
    .sort((a, b) => b.width - a.width)
    .map((f) => ({ ...f, print: unit(f.print) }));
}

/** Photo se chehra yaad karo (Settings > Camera). Photo isi PC par padhi jaati hai, kahin bheji nahi jaati. */
export async function addFaceFromPhotos(name, files) {
  const ids = [];
  const pics = [];
  let crowded = false;
  try {
    for (const file of files) {
      const pic = await createImageBitmap(file);
      const k = Math.min(1, 1280 / Math.max(pic.width, pic.height));
      const found = await look(pic, 1280);
      if (!found.length) continue;
      // Group photo: kaun sa chehra hai, pata nahi. Andaaze se galat insaan yaad ho jaata tha.
      if (found.length > 1 && found[1].width > found[0].width * 0.6) {
        crowded = true;
        continue;
      }
      const face = found[0];
      ids.push(face.print);
      // Ulta (mirror) bhi: camera aksar ulti tasveer deta hai.
      const flipped = new OffscreenCanvas(pic.width, pic.height);
      const pen = flipped.getContext("2d");
      pen.translate(pic.width, 0);
      pen.scale(-1, 1);
      pen.drawImage(pic, 0, 0);
      const back = (await look(flipped, 1280))[0];
      if (back) ids.push(back.print);
      const box = { x: face.box.x / k, y: face.box.y / k, w: face.box.w / k, h: face.box.h / k };
      pics.push(thumb(pic, box));
    }
  } finally {
    stopEyes("photo done"); // engine band: camera wala dekhna phir saaf shuru ho
  }
  if (!ids.length) {
    throw new Error(
      crowded
        ? "That photo has more than one face, so I don't know which one is " + name + ". Use a photo with only their face."
        : "I couldn't find a face in that photo. Use a clear photo of one face, looking at the camera.",
    );
  }
  addFace(name, ids, pics);
  return pics.length;
}

/** Purane version ke chehre (bina naye nishaan): unki saved chhoti tasveeron se dobara banao. */
let upgrading = null;
export function upgradeFaces() {
  upgrading ??= (async () => {
    for (const f of knownFaces().filter(needsPhoto)) {
      const ids = [];
      for (const src of f.pics ?? []) {
        try {
          const pic = await createImageBitmap(await (await fetch(src)).blob());
          const face = (await ask(pic, "faces", 640)).sort((a, b) => b.width - a.width)[0];
          if (face) ids.push(face.print);
        } catch {
          // ye tasveer nahi chali
        }
      }
      if (ids.length) addFace(f.name, ids, [], { weak: true }); // chhoti tasveer se: bharosa nahi, lock ke liye nahi
    }
  })().catch(() => {});
  return upgrading;
}

/** Camera mein abhi ke chehre (ek nazar), sabse bada pehle: [{ print, box, who }] */
export async function findFaces(video) {
  await upgradeFaces();
  return (await look(video)).map((f) => ({ print: f.print, box: f.box, who: decide(distances(f.print), ONE) }));
}

/**
 * Saamne kaun-kaun hai: kai baar dekhkar, har chehre ki doori ka ausat (ek jhalak mein galti ho sakti hai).
 * -> { known: [naam], strangers: n } ya null (koi saved chehra nahi)
 */
export async function identify(video, looks = 4, owner = "") {
  await upgradeFaces();
  // Pakke (photo/camera se) chehre na hon to pehchaan par koi faisla nahi: na anjaan, na lock
  if (!knownFaces().some((f) => f.ids?.length && !f.weak)) return null;
  // Maalik ka apna pakka chehra hi saved nahi: kisi ko anjaan mat maano (warna maalik khud anjaan lagkar PC lock karwa dete)
  const ownerSure = !owner || knownFaces().some((f) => f.name === owner && f.ids?.length && !f.weak);
  const groups = []; // [{ x, y, w, sums: {naam: [kul doori, kitni baar]}, prints: [] }]
  for (let i = 0; i < looks; i++) {
    if (i) await new Promise((r) => setTimeout(r, 180));
    let faces;
    try {
      faces = await look(video);
    } catch {
      continue;
    }
    for (const f of faces) {
      const x = f.box.x + f.box.w / 2;
      const y = f.box.y + f.box.h / 2;
      let g = groups.find((q) => Math.hypot(q.x - x, q.y - y) < Math.max(q.w, f.box.w) * 0.7);
      if (!g) groups.push((g = { x, y, w: f.box.w, n: 0, sums: {}, prints: [] }));
      Object.assign(g, { x, y, w: f.box.w });
      g.n++;
      g.prints.push(f.print);
      for (const { name, d } of distances(f.print)) {
        const s = (g.sums[name] ??= [0, 0]);
        s[0] += d;
        s[1]++;
      }
    }
  }
  const seen = groups.filter((g) => g.n >= Math.min(2, looks)); // ek baar ki jhalak: shayad galat chehra
  if (!seen.length) return null; // koi chehra saaf nahi dikha: pata nahi (anjaan maankar PC band mat karo)
  const known = [];
  let strangers = 0;
  for (const g of seen) {
    const list = Object.entries(g.sums)
      .map(([name, [sum, n]]) => ({ name, d: sum / n }))
      .sort((a, b) => a.d - b.d);
    const who = decide(list, MANY);
    if (!who) {
      if (ownerSure && (!list.length || list[0].d >= FAR)) strangers++; // saaf alag insaan; beech wala: pata nahi
      continue;
    }
    known.push(who);
    // Bahut pakka: is camera ki roshni wala chehra bhi yaad karo (sirf naya ho to)
    const [best, next] = list;
    if (best.d < SURE && (!next || next.d - best.d > 0.15)) {
      const ids = knownFaces().find((f) => f.name === who)?.ids ?? [];
      const fresh = g.prints.at(-1);
      if (ids.every((p) => apart(p, fresh) > 0.35)) addFace(who, [fresh], [], { learned: true });
    }
  }
  if (!known.length && !strangers) return null; // sab "pata nahi": koi faisla nahi (anjaan maankar lock nahi)
  return { known: [...new Set(known)], strangers };
}
