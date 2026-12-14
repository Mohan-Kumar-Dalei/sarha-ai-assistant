/**
 * Camera dekhne ka bhaari kaam, alag dhaage (worker) par aur processor (WASM) se, taaki app na atke.
 * Sab isi PC par. Sandesh: { id, want: "look" | "faces", frame: ImageBitmap } -> { id, got } ya { id, error }
 */
import { Human } from "@vladmandic/human";

const off = { enabled: false };
const CONFIG = {
  backend: "wasm",
  wasmPath: "/wasm/",
  modelBasePath: "/human/",
  debug: false,
  warmup: "none",
  cacheSensitivity: 0,
  filter: off,
  segmentation: off,
  gesture: { enabled: true },
  face: {
    enabled: true,
    detector: { maxDetected: 4, minConfidence: 0.4, rotation: false },
    mesh: { enabled: true },
    iris: off,
    emotion: { enabled: true },
    description: { enabled: true }, // faceres: chehre ki pehchaan (sirf "faces" wali nazar mein chalta hai)
    antispoof: off,
    liveness: off,
  },
  body: { enabled: true, modelPath: "movenet-lightning.json", maxDetected: 1 },
  hand: { enabled: true, maxDetected: 2, rotation: false },
  object: { enabled: true, modelPath: "centernet.json", maxDetected: 10, minConfidence: 0.35 },
};

/** Ek baar taiyaar karo; na ho paaye to agli baar phir koshish. */
const once = (make) => {
  let got;
  return () => {
    got ??= make();
    got.catch(() => (got = undefined));
    return got;
  };
};

const human = once(async () => {
  const h = new Human(CONFIG);
  await h.load();
  return h;
});

const board = new OffscreenCanvas(1, 1);
const pen = board.getContext("2d", { willReadFrequently: true });
function pixels(frame) {
  board.width = frame.width;
  board.height = frame.height;
  pen.drawImage(frame, 0, 0);
  return pen.getImageData(0, 0, frame.width, frame.height);
}

// Cheezein aur haath har baar nahi, baari-baari: har nazar tez rahe.
let turn = 0;
let objects = [];
let hands = { list: [], said: [] };

async function look(frame) {
  const h = await human();
  const turnOfHands = turn++ % 2 === 1;
  const r = await h.detect(pixels(frame), {
    face: { description: { enabled: false }, emotion: { enabled: true }, detector: { rotation: false, minConfidence: 0.4 } },
    body: { enabled: true },
    gesture: { enabled: true },
    hand: { enabled: turnOfHands },
    object: { enabled: !turnOfHands },
  });
  const said = (part) => r.gesture.filter((g) => part in g).map((g) => ({ i: g[part], text: g.gesture }));
  if (turnOfHands) hands = { list: r.hand.map((x) => ({ sure: x.score, wide: x.box[2] / frame.width })), said: said("hand") };
  else objects = r.object.map((o) => ({ label: o.label, score: o.score, box: o.boxRaw }));
  return {
    faces: r.face.map((f) => ({ box: f.boxRaw, mood: f.emotion?.[0] })),
    saidFace: said("face"),
    bodies: r.body.map((b) => ({ score: b.score, box: b.boxRaw, points: b.keypoints.map((k) => ({ part: k.part, score: k.score, at: k.positionRaw })) })),
    hands: hands.list,
    saidHand: hands.said,
    objects,
  };
}

/**
 * Chehre aur unki pehchaan (faceres, 1024 nishaan; chehra mesh se seedha karke).
 * Pehle wala face-api model alag logon ko bhi milta-julta maanta tha: anjaan log saved naam se pehchaane jaate the (2026-12-14).
 */
async function faces(frame) {
  const h = await human();
  const r = await h.detect(pixels(frame), {
    face: { description: { enabled: true }, emotion: { enabled: false }, detector: { rotation: true, minConfidence: 0.3 } },
    body: { enabled: false },
    gesture: { enabled: false },
    hand: { enabled: false },
    object: { enabled: false },
  });
  return r.face
    .filter((f) => f.embedding?.length)
    .map((f) => ({ width: f.box[2], box: { x: f.box[0], y: f.box[1], w: f.box[2], h: f.box[3] }, print: Array.from(f.embedding) }));
}

let queue = Promise.resolve();
onmessage = ({ data: { id, want, frame } }) => {
  queue = queue.then(async () => {
    try {
      postMessage({ id, got: await (want === "faces" ? faces : look)(frame) });
    } catch (err) {
      postMessage({ id, error: String(err?.message ?? err) });
    } finally {
      frame.close();
    }
  });
};
