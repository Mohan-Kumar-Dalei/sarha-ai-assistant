import { useCallback, useEffect, useRef, useState } from "react";
import { fight, notice } from "./api.js";
import { lookAt } from "./body.js";
import { stopEyes } from "./eyes.js";
import { addFace, findFaces, identify, thumb } from "./faces.js";
import { createFight } from "./fight.js";
import { createWatch } from "./watch.js";

const REST = 150; // ek nazar ke baad itna aaram
const W = 32;
const H = 24;

/** Tasveer ka chhota, roshni se azaad roop: do aise roop milakar pata chalta hai kitna badla. */
function sketch(video, canvas) {
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d", { willReadFrequently: true });
  g.drawImage(video, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data;
  const out = new Float32Array(W * H);
  let sum = 0;
  for (let i = 0; i < out.length; i++) sum += out[i] = d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2];
  const mean = sum / out.length || 1;
  return out.map((x) => x / mean);
}
const differ = (a, b) => a.reduce((sum, x, i) => sum + Math.abs(x - b[i]), 0) / a.length;

/**
 * Camera par nazar. Log, harkat aur ishaare turant isi PC par; koi badi cheez badle to Gemini se
 * poochho ki kehne layak hai ya nahi. say(detail, urgent) Sara se bulwata hai.
 * act(kind) jhagde ke drishya (fight.js) ki baat bulwata hai.
 * [learn, sees] lautata hai: chehra yaad karna, aur abhi kya dikh raha hai.
 */
export function useWatch({ camera, name, audio, say, act, mood, onMind, onIntruders }) {
  const latest = useRef({});
  latest.current = { name, say, act, onMind, onIntruders };
  const quarrel = useRef(null);

  useEffect(() => {
    quarrel.current?.felt();
  }, [mood]);
  const busy = useRef(false);
  const [sees, setSees] = useState("");

  useEffect(() => {
    if (!camera.on) return;
    let closed = false;
    let timer;
    let ticks = 0;
    let before = null; // { pic, jpeg }: pichli baar jab dhyan se dekha tha
    let last = null;
    let askedAt = performance.now();
    const seen = [];
    const canvas = document.createElement("canvas");
    setSees("Opening my eyes");

    const drama = (quarrel.current = createFight({
      audio: audio.current,
      say: (kind) => latest.current.act(kind),
      async tell(now) {
        const mind = await fight(now);
        audio.current.mood = mind.mood;
        latest.current.onMind(mind);
      },
    }));
    // Vicky ke bina koi aur: PC band, photo isi PC par, aur Vicky lautein to unhe batana.
    let guarded = false;
    let checking = false;
    const away = []; // [{ at, what }]
    const desk = window.desktop?.guard;
    async function stranger(names) {
      if (!desk) return;
      if (!guarded) {
        guarded = true;
        desk("on");
      }
      const jpeg = camera.grab();
      if (!jpeg) return;
      desk("save", jpeg);
      const got = await notice({ now: jpeg, stranger: true }).catch(() => null);
      away.push({ at: Date.now(), what: [names.join(" and "), got?.what].filter(Boolean).join(": ") || "someone you do not know" });
    }
    async function owner() {
      if (!guarded || !desk) return;
      guarded = false;
      desk("off");
      const pics = (await desk("list").catch(() => [])) || [];
      const when = (t) => new Date(t).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
      const told = away.splice(0).map((x) => `at ${when(x.at)}, ${x.what}`);
      if (pics.length) latest.current.onIntruders?.(pics);
      latest.current.say(
        `You just recognised ${latest.current.name}'s face: they are back. While they were away someone else was at their PC (${told.join("; ") || "you saw someone"}). ` +
          "Tell them at once who came (a man or a woman), when, and what you did: asked who they were, locked the PC. Their photo is on the screen now.",
        true,
      );
    }

    const watch = createWatch({
      stranger,
      owner,
      left: drama.left,
      back: drama.back,
      name: () => latest.current.name,
      tell: (detail, urgent) => latest.current.say(detail, urgent),
      quiet: () => performance.now() - audio.current.heardAt > 4000 && audio.current.level < 0.2,
      // Kai baar dekhkar har chehre ka ausat: ek jhalak mein pehchaan chook sakti hai.
      who: () => identify(camera.video.current, 4, latest.current.name),
    });

    async function scene(now) {
      const pic = sketch(camera.video.current, canvas);
      const moving = last ? differ(pic, last) : 0;
      last = pic;
      if (!before) {
        before = { pic, jpeg: camera.grab() };
        return;
      }
      // Der se koi baat nahi hui to kam poochho, taaki Google ki had na khatam ho.
      const idle = now - Math.max(audio.current.heardAt, audio.current.activeAt) > 10 * 60_000;
      // Turant jawab (Vicky ne maanga, 2026-12-13): badlaav par 8 second mein dobara dekh sakti hai.
      if (moving > 0.15 || !watch.people || !audio.current.ready || now - askedAt < (idle ? 120_000 : 8_000)) return;
      if (differ(pic, before.pic) < 0.05) return;
      askedAt = now;
      const jpeg = camera.grab();
      const old = before.jpeg;
      before = { pic, jpeg };
      try {
        const got = await notice({ before: old, now: jpeg, seen });
        if (got.say && !closed && latest.current.say(got.what)) {
          seen.push(got.what);
          if (seen.length > 6) seen.shift();
        }
      } catch {
        // is baar rehne do
      }
    }

    async function tick() {
      const video = camera.video.current;
      let rest = REST;
      if (video?.srcObject && video.readyState >= 2 && !busy.current) {
        try {
          const now = await lookAt(video);
          if (closed) return;
          watch.step(now, performance.now());
          setSees(watch.label);
          if (ticks++ % 3 === 0) scene(performance.now());
          // PC band hai: Vicky bina kursi khaali kiye laut sakte hain, to pehchaan baar-baar.
          if (guarded && !checking && ticks % 20 === 0 && watch.people) {
            checking = true;
            const mine = latest.current.name;
            findFaces(video)
              .then((faces) => faces.some((f) => f.who === mine) && owner())
              .catch(() => {})
              .finally(() => (checking = false));
          }
        } catch (err) {
          if (closed) return;
          setSees("My eyes aren't working");
          console.error("camera:", err);
          rest = 5000; // thodi der baad phir koshish
        }
      }
      if (!closed) timer = setTimeout(tick, rest);
    }
    tick();
    return () => {
      closed = true;
      clearTimeout(timer);
      stopEyes();
      if (guarded) desk?.("off"); // camera band: pehchaan nahi to rok bhi nahi
      drama.stop();
      quarrel.current = null;
      setSees("");
    };
  }, [camera.on, camera.id, camera.video, camera.grab, audio]);

  /** Saamne jo chehra hai use yaad karo. Na ho paaye to kaaran (Error) deta hai. */
  const learn = useCallback(
    async (who) => {
      const video = camera.video.current;
      if (!video?.srcObject) throw new Error("Turn the camera on first, then ask me again.");
      busy.current = true;
      try {
        const prints = [];
        let box = null;
        for (let i = 0; i < 14 && prints.length < 6; i++) {
          const faces = await findFaces(video);
          if (faces.length > 1) throw new Error("I can see more than one face. Only one person in front of the camera, please.");
          if (faces.length) {
            prints.push(faces[0].print);
            box = faces[0].box;
          }
          await new Promise((r) => setTimeout(r, 400));
        }
        if (prints.length < 4) throw new Error("I can't see your face clearly. Sit facing the camera, with some light.");
        // Camera se naya chehra (purane nishaan bhi rahte hain), aur chehre ki chhoti tasveer.
        const k = Math.max(1, Math.max(video.videoWidth, video.videoHeight) / 640); // box 640 wale frame ka tha
        addFace(who, prints, [thumb(video, box && { x: box.x * k, y: box.y * k, w: box.w * k, h: box.h * k })]);
      } finally {
        busy.current = false;
      }
    },
    [camera.video],
  );

  return [learn, sees];
}
