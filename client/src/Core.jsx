import { useEffect, useRef } from "react";

/**
 * Core: Sara ki maujoodgi. Roshni ka gola, charon taraf ghoomte chhalle.
 * Sunte waqt simat-ta hai, sochte waqt tez ghoomta hai, bolte waqt phailta hai.
 * Rang mood se aata hai.
 */
const MODES = {
  off: { spin: 0.15, light: 0.35, size: 0.88, swirl: 0 },
  standby: { spin: 0.5, light: 0.72, size: 0.94, swirl: 0 },
  listening: { spin: 0.8, light: 0.95, size: 0.94, swirl: 0 },
  hearing: { spin: 0.9, light: 1.1, size: 0.84, swirl: 0 },
  thinking: { spin: 4, light: 0.95, size: 0.78, swirl: 1 },
  speaking: { spin: 1.3, light: 1.2, size: 1.04, swirl: 0.15 },
};
const TAU = Math.PI * 2;
const DOTS = 520;
const BARS = 96;

// Gole par barabar faile bindu.
const SPHERE = Array.from({ length: DOTS }, (_, i) => {
  const y = 1 - (2 * (i + 0.5)) / DOTS;
  const r = Math.sqrt(1 - y * y);
  const a = i * Math.PI * (3 - Math.sqrt(5));
  return [Math.cos(a) * r, y, Math.sin(a) * r];
});

const toRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** HUD ke roop (Settings > Appearance). */
export const HUDS = [
  { id: "reactor", label: "Reactor" },
  { id: "orb", label: "Orb" },
  { id: "wave", label: "Wave" },
  { id: "threads", label: "Threads" }, // ApexUI ke Kinetic Threads se
  { id: "gyro", label: "Gyro" },
  { id: "console", label: "Console" }, // Vicky ki pasand ki tasveer jaisa sci-fi dashboard (apna banaya, copy nahi)
  { id: "iris", label: "Iris" }, // neela-narangi do rang ki aankh, roshni ki lakeeron ke saath (apna banaya)
];
const BLUE = [56, 170, 255];
const ORANGE = [255, 120, 44];
// Bijli aane jaisi jhilmilahat: pehle ruk-ruk kar jalti, phir tik jaati (sirf on hote waqt)
const flicker = (b, ms) => {
  if (b >= 0.7) return 1;
  if (b < 0.04) return 0;
  const n = Math.sin(ms * 0.071) * Math.sin(ms * 0.0237 + 2.1) * Math.sin(ms * 0.013 + 0.7);
  return n > 0.22 - b * 0.9 ? 0.5 + b * 0.7 : 0.05;
};
const elastic = (b) => (b >= 1 ? 1 : Math.max(0.02, 1 - Math.cos(b * 7.5) * Math.exp(-b * 6))); // uchhal kar tikna
const BOOT_MS = 2600; // khulte waqt HUD ka animation
const part = (b, from, to) => Math.max(0, Math.min(1, (b - from) / (to - from)));

// Gyro ke teen chhalle: jhukaav (x, z) aur ghoomne ki raftaar
const RINGS = [
  { tx: 1.15, tz: 0.2, speed: 0.9, size: 0.82 },
  { tx: 0.35, tz: 1.05, speed: -0.7, size: 0.74 },
  { tx: 1.9, tz: -0.75, speed: 0.55, size: 0.9 },
];

export default function Core({ mode, color, audio, hud = "reactor", className = "core", wake = 0 }) {
  const canvas = useRef(null);
  const want = useRef({});
  want.current = { mode, color, wake, hud: HUDS.some((x) => x.id === hud) ? hud : "reactor" };

  useEffect(() => {
    const el = canvas.current;
    const g = el.getContext("2d");
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    const now = { ...MODES.off };
    const bars = new Float32Array(BARS);
    let rgb = toRgb(want.current.color);
    let voice = 0;
    let turn = 0; // khud jodte hain, taaki raftaar badle to jhatka na lage
    let time = 0;
    let last = performance.now();
    let raf;
    let w = 0;
    let h = 0;
    let small = false; // chhota preview (Settings): kam rekhaayein
    let bornAt = performance.now(); // khulne ka pal: yahin se HUD ban kar aata hai
    let woke = want.current.wake;

    const fit = () => {
      const dpr = Math.min(devicePixelRatio, 2);
      w = el.clientWidth;
      h = el.clientHeight;
      el.width = w * dpr;
      el.height = h * dpr;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    fit();

    let light = false;
    // Dark mein roshni jaisa (safed ki taraf), light mein gehri syahi jaisa.
    const ink = (alpha, white = 0) =>
      `rgba(${rgb.map((c) => Math.round(light ? c * (0.66 - white * 0.25) : c + (255 - c) * white)).join(",")},${Math.max(0, Math.min(1, alpha))})`;

    const arc = (radius, from, length, width, alpha) => {
      g.lineWidth = width;
      g.strokeStyle = ink(alpha);
      g.beginPath();
      g.arc(0, 0, radius, from, from + length);
      g.stroke();
    };

    // Rekha ka utna hissa jitna ban chuka (0-1): khulte waqt rekhaayein khinchti hui aati hain
    const path = (pts, prog, alpha, width = 1, style = "") => {
      if (prog <= 0 || alpha <= 0) return;
      const lens = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
      let left = lens.reduce((a, b) => a + b, 0) * Math.min(1, prog);
      g.beginPath();
      g.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length && left > 0; i++) {
        const t = Math.min(1, left / lens[i - 1]);
        g.lineTo(pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t);
        left -= lens[i - 1];
      }
      g.lineWidth = width;
      g.strokeStyle = style || ink(alpha);
      g.stroke();
    };
    const dashes = (x1, x2, y, prog, alpha) => {
      const n = Math.max(4, Math.round(Math.abs(x2 - x1) / 14));
      g.lineWidth = 1;
      g.strokeStyle = ink(alpha);
      g.beginPath();
      for (let i = 0; i < n * Math.min(1, prog); i++) {
        const a = x1 + ((x2 - x1) * i) / n;
        g.moveTo(a, y);
        g.lineTo(a + ((x2 - x1) / n) * 0.55, y);
      }
      g.stroke();
    };
    const box = (x, y, s, alpha, fill = false) => {
      g.lineWidth = 1;
      g.strokeStyle = g.fillStyle = ink(alpha);
      (fill ? g.fillRect : g.strokeRect).call(g, x - s / 2, y - s / 2, s, s);
    };

    // Console: chaudi sci-fi dashboard. Beech mein nishana aur chhalle, dono taraf koneedar frame, maap-seedhi aur dhaaridaar rekhaayein.
    const consoleHud = (R, L, B) => {
      const loud = want.current.mode === "off" ? 0 : voice;
      const busy = want.current.mode === "thinking" ? 1 : 0;
      const S = Math.min(w * 0.48, R * 2.5); // frame ki aadhi chaudai
      const V = Math.min(h / 2, R / 0.97) * 0.94; // aadhi oonchai
      const a = 0.5 * L;
      const wide = S > R * 1.45 && !small;
      // Beech: upar patla chhalla, neeche mota chamakta chhalla (awaaz par roshan)
      const ring = R * 0.8;
      const pr = part(B, 0, 0.55);
      arc(ring, Math.PI + 0.35, (Math.PI - 0.7) * pr, 1, a * 0.9);
      arc(ring, 0.5, (Math.PI - 1) * pr, Math.max(2, R * 0.022), (0.55 + loud * 0.45) * L);
      arc(ring * 1.035, 0.62 + Math.sin(time * 0.8) * 0.05, (Math.PI - 1.24) * pr, 1, a * 0.5);
      for (const k of [0, 1]) arc(ring, turn * (k ? -0.6 : 0.45) + k * 2.2, 0.32 * pr, Math.max(2, R * 0.012), (0.5 + busy * 0.4) * L); // ghoomti roshni
      arc(R * 0.47, 0, TAU * pr, 1, a * 0.55);
      // Nishana (crosshair)
      const c = part(B, 0.3, 0.7);
      for (let i = 0; i < 4; i++) {
        const ang = (i * Math.PI) / 2;
        path([[Math.cos(ang) * R * 0.5, Math.sin(ang) * R * 0.5], [Math.cos(ang) * R * 0.58, Math.sin(ang) * R * 0.58]], c, a);
      }
      // Ghode ki naal jaise kinaare: chhalle ke dono taraf
      for (const sx of [-1, 1]) {
        path([[sx * ring * 0.98, -R * 0.36], [sx * ring * 1.08, -R * 0.42]], pr, a);
        path([[sx * ring * 0.98, R * 0.36], [sx * ring * 1.08, R * 0.42]], pr, a);
        box(sx * ring * 1.0, -R * 0.03, R * 0.03, a * c);
      }
      // Upar title ki patti, neeche dhaaridaar rekha
      const t = part(B, 0.15, 0.7);
      path([[-R * 0.62, -V * 0.995], [-R * 0.48, -V * 0.93], [R * 0.48, -V * 0.93], [R * 0.62, -V * 0.995]], t, a);
      box(0, -V * 0.86, R * 0.1, (0.35 + loud * 0.6) * L * t, false);
      dashes(-R * 0.95, R * 0.95, V * 0.97, t, a * 0.7);
      path([[0, V * 0.93], [0, V]], t, a);
      if (!wide) return;
      for (const sx of [-1, 1]) {
        const f = part(B, 0.1, 0.75);
        const X = (k) => sx * S * k;
        // Bahar ka koneedar frame
        path([[X(0.9), -V * 0.98], [X(0.9), -V * 0.84], [X(0.72), -V * 0.62], [X(0.52), -V * 0.62], [X(0.4), -V * 0.36]], f, a);
        path([[X(0.86), -V * 0.5], [X(0.985), -V * 0.36], [X(0.985), V * 0.56], [X(0.86), V * 0.72]], f, a);
        path([[X(0.82), V * 0.98], [X(0.6), V * 0.74], [X(0.5), V * 0.74], [X(0.36), V * 0.98], [X(0.22), V * 0.98]], f, a);
        path([[X(0.7), -V * 0.5], [X(0.6), -V * 0.5]], f, a * 1.3, 2);
        // Beech wale koneedar kaans (bracket)
        path([[X(0.58), -V * 0.34], [X(0.52), -V * 0.26], [X(0.52), -V * 0.1], [X(0.58), -V * 0.02]], f, a);
        path([[X(0.58), V * 0.34], [X(0.52), V * 0.26], [X(0.52), V * 0.1], [X(0.58), V * 0.02]], f, a);
        // Orb ke paas wala lamba kaans, beech mein daanta
        const ix = R * 1.12;
        path([[sx * (ix + R * 0.16), -R * 0.62], [sx * ix, -R * 0.46], [sx * ix, -R * 0.05], [sx * (ix - R * 0.03), 0], [sx * ix, R * 0.05], [sx * ix, R * 0.46], [sx * (ix + R * 0.16), R * 0.62]], f, a);
        // Maap-seedhiyaan: awaaz par chamakti, upar-neeche ek roshni daudti
        const lad = part(B, 0.3, 0.85);
        for (const [lx, top, bot, n] of [[X(0.945), -V * 0.3, V * 0.5, 40], [sx * R * 1.28, -R * 0.42, R * 0.42, 20]]) {
          const scan = ((time * 0.35 + (sx > 0 ? 0.5 : 0)) % 1) * n;
          for (let i = 0; i < n * lad; i++) {
            const y = top + ((bot - top) * i) / (n - 1);
            const band = audio.current.bands[(i * 2) % 32] || 0;
            const lit = Math.max(0, 1 - Math.abs(i - scan) / 3);
            g.lineWidth = 1;
            g.strokeStyle = ink((0.22 + lit * 0.6 + band * loud * 0.6) * L);
            g.beginPath();
            g.moveTo(lx, y);
            g.lineTo(lx - sx * R * (0.025 + band * loud * 0.06), y);
            g.stroke();
          }
        }
        // Beech ki dhaaridaar rekha, kinaare par dabba, us par daudta bindu
        const d = part(B, 0.4, 0.95);
        const far = X(0.8);
        const near = sx * R * 1.34;
        dashes(far, near, 0, d, a * 0.8);
        box(far, 0, R * 0.055, a * d);
        const run = (Math.sin(time * (0.7 + busy) + (sx > 0 ? 1.5 : 0)) + 1) / 2;
        box(far + (near - far) * run, 0, R * 0.025, (0.6 + loud * 0.4) * L * d, true);
        box(X(0.42), 0, R * 0.02, a * d, true);
        // Chhoti patti-rekhaayein
        path([[X(0.9), -V * 0.42], [X(0.76), -V * 0.42]], f, a, 2);
        dashes(X(0.9), X(0.76), -V * 0.39, f, a * 0.8);
        for (let k = 0; k < 3; k++) path([[X(0.9), V * 0.6 + k * 4], [X(0.9 - 0.1 + k * 0.03), V * 0.6 + k * 4]], f, a);
      }
    };

    // Khulte waqt (har HUD par): bahar ek roshni ka chhalla ghoom kar banta hai, neeche "SYSTEM ONLINE"
    const bootLayer = (R, L, B, kind) => {
      if (B >= 1.45 || !["reactor", "console", "iris"].includes(kind)) return; // baaki HUD ka on hona khud hi dikhta hai
      const fade = 1 - part(B, 1, 1.45);
      const e = 1 - (1 - Math.min(1, B)) ** 3;
      if (kind === "reactor") {
        arc(R * 0.99, -Math.PI / 2, TAU * e, Math.max(1.5, R * 0.008), 0.7 * L * fade);
        for (let i = 0; i < 3; i++) arc(R * (0.99 - i * 0.025), -Math.PI / 2 + TAU * e - 0.25, 0.25, 1, 0.9 * L * fade * (1 - i * 0.3));
      }
      if (small) return;
      const done = { reactor: "POWER ONLINE", console: "SYSTEM ONLINE", iris: "IRIS ONLINE" }[kind];
      const word = B < 0.75 ? "INITIALIZING" : done;
      const shown = word.slice(0, Math.ceil(word.length * (B < 0.75 ? part(B, 0.05, 0.5) : part(B, 0.75, 0.95))));
      g.font = `600 ${Math.max(12, R * 0.075)}px Rajdhani, Mukta, sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = ink(0.95 * L * fade, 0.5);
      g.fillText(shown.split("").join("\u200a"), 0, R * 0.68);
      if (kind !== "console") return;
      const checks = ["VOICE", "VISION", "MEMORY"];
      g.font = `500 ${Math.max(10, R * 0.045)}px Rajdhani, Mukta, sans-serif`;
      checks.forEach((c, i) => {
        const on = part(B, 0.2 + i * 0.18, 0.3 + i * 0.18);
        if (!on) return;
        g.fillStyle = ink(0.75 * L * fade * on);
        g.fillText(`${c} ${B > 0.35 + i * 0.18 ? "OK" : "..."}`, (i - 1) * R * 0.32, R * 0.79);
      });
    };

    // Orb: bina chhallon ke, awaaz par lehrati roshni ki parten
    const orb = (R, L) => {
      for (let k = 0; k < 3; k++) {
        const r = R * (0.62 + k * 0.1 + voice * 0.12) * (1 + Math.sin(time * 1.4 + k * 2) * 0.02);
        g.lineWidth = Math.max(1, R * (0.012 - k * 0.003));
        g.strokeStyle = ink((0.32 - k * 0.09) * L + voice * 0.2);
        g.beginPath();
        for (let i = 0; i <= 120; i++) {
          const a = (i / 120) * TAU;
          const band = audio.current.bands[Math.floor(((i % 60) / 60) * 32)] || 0;
          const wob = 1 + Math.sin(a * (3 + k) + time * (1.2 + k * 0.4)) * 0.025 + band * band * 0.12 * (want.current.mode === "off" ? 0 : 1);
          const x = Math.cos(a) * r * wob;
          const y = Math.sin(a) * r * wob;
          i ? g.lineTo(x, y) : g.moveTo(x, y);
        }
        g.stroke();
      }
    };
    // Threads (ApexUI "Kinetic Threads"): dono kinaaron se roshni ki dhaariyan, beech mein phail kar lehrati hain.
    // Shader ki jagah canvas: dhaariyan kinaare par ek gucchhe mein, beech ki taraf awaaz ke saath khulti hain.
    const noise = (x, t, k) => Math.sin(x * 3.1 + t * 0.9 + k * 1.7) * 0.55 + Math.sin(x * 7.3 - t * 1.3 + k * 0.6) * 0.3 + Math.sin(x * 13.7 + t * 2.1) * 0.15;
    const threads = (R, L, B = 9) => {
      const span = Math.min(w * 0.48, R * 2.7);
      const reach = 1 - (1 - part(B, 0, 0.75)) ** 2; // on hote waqt: kinaaron se beech tak daudti
      const N = small ? 8 : 22;
      const loud = want.current.mode === "off" ? 0 : voice;
      const busy = want.current.mode === "thinking" ? 1 : 0;
      for (const side of [-1, 1]) {
        for (let k = 0; k < N; k++) {
          const p = k / (N - 1);
          g.lineWidth = Math.max(0.7, (1 - p) * R * 0.012);
          g.strokeStyle = ink((0.75 - p * 0.55) * L * (0.7 + loud * 0.6), (1 - p) * 0.35);
          g.beginPath();
          for (let i = 0; i <= 70 * reach; i++) {
            const t = i / 70; // 0 = kinaara, 1 = beech
            const x = side * span * (1 - t);
            const open = t * t * (3 - 2 * t); // kinaare par gucchha, beech mein khula
            const band = audio.current.bands[Math.min(31, Math.floor(t * 31))] || 0;
            const amp = R * (0.1 + loud * 0.55 + band * band * 0.25 + busy * 0.12) * open;
            const y = (p - 0.5) * R * 0.55 * open + noise(t * 2 + p, time * (1 + busy * 2), k * side) * amp * 0.5;
            i ? g.lineTo(x, y) : g.moveTo(x, y);
          }
          g.stroke();
        }
      }
      const heart = R * (0.14 + loud * 0.14) * now.size * part(B, 0.6, 1);
      const glow = g.createRadialGradient(0, 0, 0, 0, 0, heart * 2.2);
      glow.addColorStop(0, ink(0.9 * L, 0.85));
      glow.addColorStop(0.3, ink(0.35 * L, 0.25));
      glow.addColorStop(1, ink(0));
      g.fillStyle = glow;
      g.beginPath();
      g.arc(0, 0, heart * 2.2, 0, TAU);
      g.fill();
    };

    // Gyro: chamakte core ke charon taraf teen jhuke, ghoomte 3D chhalle; un par roshni ke moti daudte hain.
    // Awaaz par chhalle phailte hain, sochte waqt tez ghoomte hain. Peeche wala hissa dhundhla (gehraai).
    const gyro = (R, L, B = 9) => {
      const loud = want.current.mode === "off" ? 0 : voice;
      const yaw = turn * 0.35;
      for (const [n, ring] of RINGS.entries()) {
        const open = 1 - (1 - part(B, n * 0.18, n * 0.18 + 0.6)) ** 3; // on hote waqt: ek-ek chhalla patli rekha se khulta
        if (open <= 0) continue;
        const r = R * ring.size * (0.92 + loud * 0.12 + Math.sin(time * 1.1 + n) * 0.015) * (0.5 + 0.5 * open);
        const spin = turn * ring.speed;
        const tx = ring.tx * open + (Math.PI / 2) * (1 - open);
        const [cx, sx, cz, sz, cy, sy] = [Math.cos(tx), Math.sin(tx), Math.cos(ring.tz), Math.sin(ring.tz), Math.cos(yaw), Math.sin(yaw)];
        const at = (a) => {
          let [x, y, z] = [Math.cos(a), Math.sin(a), 0];
          [y, z] = [y * cx - z * sx, y * sx + z * cx];
          [x, y] = [x * cz - y * sz, x * sz + y * cz];
          [x, z] = [x * cy + z * sy, z * cy - x * sy];
          return [x * r, y * r, z];
        };
        // Chhalla, tukdon mein: aage gaadha, peeche halka
        const STEPS = small ? 48 : 120;
        g.lineWidth = Math.max(1, R * (n === 0 ? 0.012 : 0.008));
        let prev = at(0);
        for (let i = 1; i <= STEPS; i++) {
          const cur = at((i / STEPS) * TAU);
          const near = (cur[2] + 1) / 2;
          const band = audio.current.bands[(i + n * 9) % 32] || 0;
          g.strokeStyle = ink((0.12 + near * 0.5 + band * loud * 0.4) * L * open, near * 0.3);
          g.beginPath();
          g.moveTo(prev[0], prev[1]);
          g.lineTo(cur[0], cur[1]);
          g.stroke();
          prev = cur;
        }
        // Daudte moti, peeche chamak ki poonchh
        for (let b = 0; b < 2; b++) {
          const head = spin * 1.6 + b * Math.PI + n;
          for (let tail = 0; tail < 10; tail++) {
            const [x, y, z] = at(head - tail * 0.06);
            const near = (z + 1) / 2;
            const size = Math.max(1, R * (0.022 - tail * 0.0018) * (0.6 + near * 0.6));
            g.fillStyle = ink((1 - tail / 10) * (0.35 + near * 0.65) * L, 0.6);
            g.beginPath();
            g.arc(x, y, size, 0, TAU);
            g.fill();
          }
        }
      }
    };
    // Wave: beech mein awaaz ki chaudi lehar, poori chaudai mein
    const waves = (R, L, B = 9) => {
      const span = Math.min(w * 0.46, R * 2.6) * (1 - (1 - part(B, 0, 0.45)) ** 3); // on hote waqt: beech se phailti rekha
      const rise = part(B, 0.4, 1); // phir lehar uthti
      for (let k = 0; k < 3; k++) {
        g.lineWidth = k === 0 ? Math.max(1.5, R * 0.014) : 1;
        g.strokeStyle = ink((k === 0 ? 0.85 : 0.35 - k * 0.08) * L, k === 0 ? 0.3 : 0);
        g.beginPath();
        for (let i = 0; i <= 160; i++) {
          const t = i / 160;
          const x = (t * 2 - 1) * span;
          const fade = Math.sin(t * Math.PI) ** 1.6;
          const band = audio.current.bands[Math.min(31, Math.floor(Math.abs(t * 2 - 1) * 32))] || 0;
          const loud = want.current.mode === "off" ? 0 : band * (0.6 + voice);
          const amp = R * (0.05 + loud * 0.5 + (want.current.mode === "thinking" ? 0.08 : 0)) * fade;
          const y = Math.sin(t * (9 + k * 3) * Math.PI + time * (2.4 + k) * (k % 2 ? -1 : 1)) * amp * (1 - k * 0.25) * rise;
          i ? g.lineTo(x, y) : g.moveTo(x, y);
        }
        g.stroke();
      }
      const heart = R * (0.12 + voice * 0.12) * now.size;
      const glow = g.createRadialGradient(0, 0, 0, 0, 0, heart * 2.4);
      glow.addColorStop(0, ink(0.85 * L, 0.8));
      glow.addColorStop(0.35, ink(0.3 * L, 0.2));
      glow.addColorStop(1, ink(0));
      g.fillStyle = glow;
      g.beginPath();
      g.arc(0, 0, heart * 2.4, 0, TAU);
      g.fill();
    };

    // Iris: neela (baayein) aur narangi (daayein) do rang ki aankh. Tukdon wale chhalle ulti dishaon mein ghoomte,
    // beech mein maap ka chhalla, dono taraf roshni ki lambi lakeerein aur circuit jaisi rekhaayein.
    const tint = (c, alpha, white = 0) =>
      `rgba(${c.map((v) => Math.round(light ? v * (0.72 - white * 0.2) : v + (255 - v) * white)).join(",")},${Math.max(0, Math.min(1, alpha))})`;
    const seg = (c, r, from, len, width, alpha) => {
      if (len <= 0) return;
      g.lineWidth = width;
      g.strokeStyle = tint(c, alpha);
      g.beginPath();
      g.arc(0, 0, r, from, from + len);
      g.stroke();
    };
    // [rang, radius, shuru, lambai, motai, dishaa]
    const IRIS = [
      [ORANGE, 0.9, Math.PI * 0.6, 0.62, 0.05, 1],
      [ORANGE, 0.7, Math.PI * 0.62, 1.55, 0.022, 1],
      [BLUE, 0.84, -1.25, 1.05, 0.03, 1],
      [ORANGE, 0.62, -1.55, 0.6, 0.03, -1],
      [ORANGE, 0.62, -0.9, 0.62, 0.03, -1],
      [ORANGE, 0.62, Math.PI * 0.62, 0.3, 0.03, -1],
      [BLUE, 0.62, Math.PI * 0.2, 0.45, 0.03, -1],
      [BLUE, 0.53, Math.PI * 0.85, 0.75, 0.012, 1],
      [BLUE, 0.53, -0.3, 0.55, 0.012, 1],
      [ORANGE, 0.53, -1.6, 0.5, 0.008, 1],
    ];
    const iris = (R, L, B) => {
      const loud = want.current.mode === "off" ? 0 : voice;
      const busy = want.current.mode === "thinking" ? 1 : 0;
      const e = 1 - (1 - Math.min(1, B)) ** 3;
      const swing = (1 - e) * 2.8; // on hote waqt tukde ulti dishaon se ghoom kar jagah lete
      // Roshni ki lambi lakeerein (on hote waqt beech se bahar daudti)
      const st = 1 - (1 - part(B, 0.45, 1)) ** 2;
      if (st > 0 && !small) {
        for (const side of [-1, 1]) {
          const c = side < 0 ? BLUE : ORANGE;
          for (let k = 0; k < 7; k++) {
            const y = (k - 3) * R * 0.045 + (k === 3 ? 0 : Math.sin(k * 3.1) * R * 0.01);
            const len = Math.min(w / 2, R * 3.2) * st * (k === 3 ? 1 : 0.35 + ((k * 37) % 10) / 16) * (0.85 + loud * 0.3);
            const from = side * R * 0.72;
            const grad = g.createLinearGradient(from, 0, from + side * len, 0);
            grad.addColorStop(0, tint(c, (k === 3 ? 0.95 : 0.35) * L * (0.7 + loud * 0.6), 0.4));
            grad.addColorStop(1, tint(c, 0));
            g.strokeStyle = grad;
            g.lineWidth = k === 3 ? Math.max(1.5, R * 0.008) : 1;
            g.beginPath();
            g.moveTo(from, y);
            g.lineTo(from + side * len, y);
            g.stroke();
          }
        }
      }
      // Circuit jaisi rekhaayein, dono taraf
      const cp = part(B, 0.3, 0.9);
      if (!small && w > R * 2.6) {
        for (const side of [-1, 1]) {
          const c = side < 0 ? BLUE : ORANGE;
          for (const [k, y] of [[0, -0.42], [1, -0.28], [2, 0.28], [3, 0.42]].map(([k, y]) => [k, y * R])) {
            const x0 = side * R * (0.95 + k * 0.05);
            const step = Math.sign(y) * R * 0.06;
            path([[x0, y], [x0 + side * R * 0.3, y], [x0 + side * R * 0.36, y - step], [x0 + side * R * (0.85 + k * 0.1), y - step]], cp, 0, 1, tint(c, 0.45 * L));
          }
        }
      }
      // Bahar ke patle chhalle (do rang)
      const pr = part(B, 0, 0.6);
      seg(BLUE, R * 0.98, Math.PI * 0.55 - swing, Math.PI * 0.9 * pr, 1, 0.45 * L);
      seg(ORANGE, R * 0.98, -Math.PI * 0.45 + swing, Math.PI * 0.9 * pr, 1, 0.45 * L);
      seg(BLUE, R * 0.78, Math.PI / 2, Math.PI * pr, 1.2, 0.6 * L);
      seg(ORANGE, R * 0.78, -Math.PI / 2, Math.PI * pr, 1.2, 0.6 * L);
      seg(BLUE, R * 0.74, Math.PI * 0.5 + swing, Math.PI * 0.8 * pr, 1, 0.3 * L);
      // Tukdon wale chhalle: awaaz par chamakte, sochte waqt tez
      for (const [i, [c, r, from, len, wide, dir]] of IRIS.entries()) {
        const show = part(B, 0.05 + i * 0.04, 0.45 + i * 0.04);
        const at = from + dir * (turn * (0.12 + busy * 0.2) + swing * (1 + i * 0.1));
        seg(c, R * r, at, len * show, Math.max(1.5, R * wide), (0.7 + loud * 0.3) * L * show);
      }
      // Maap ka chhalla: neela se narangi
      const tk = part(B, 0.2, 0.8);
      const n = small ? 36 : 96;
      g.lineWidth = 1;
      for (let i = 0; i < n * tk; i++) {
        const a = (i / n) * TAU - Math.PI / 2;
        const band = audio.current.bands[i % 32] || 0;
        const mix = (Math.cos(a) + 1) / 2; // daayein = narangi
        const c = BLUE.map((v, j) => v + (ORANGE[j] - v) * mix);
        const len = R * (0.035 + band * loud * 0.05);
        g.strokeStyle = tint(c, (0.55 + band * loud * 0.45) * L);
        g.beginPath();
        g.moveTo(Math.cos(a) * R * 0.4, Math.sin(a) * R * 0.4);
        g.lineTo(Math.cos(a) * (R * 0.4 + len), Math.sin(a) * (R * 0.4 + len));
        g.stroke();
      }
      // Andar ki gehri putli, awaaz par halki chamak
      seg(BLUE, R * 0.33, 0, TAU * pr, 1, 0.4 * L);
      const pupil = g.createRadialGradient(0, 0, 0, 0, 0, R * 0.33);
      pupil.addColorStop(0, tint(BLUE, (0.12 + loud * 0.35) * L, 0.3));
      pupil.addColorStop(0.7, tint(BLUE, 0.06 * L));
      pupil.addColorStop(1, tint(BLUE, 0));
      g.fillStyle = pupil;
      g.beginPath();
      g.arc(0, 0, R * 0.33, 0, TAU);
      g.fill();
      // Do chamakte bindu (baayein neela, daayein narangi)
      for (const [c, x] of [[BLUE, -R * 0.78], [ORANGE, R * 0.78]]) {
        const glow = g.createRadialGradient(x, 0, 0, x, 0, R * 0.12);
        glow.addColorStop(0, tint(c, (0.6 + loud * 0.4) * L * pr, 0.6));
        glow.addColorStop(1, tint(c, 0));
        g.fillStyle = glow;
        g.fillRect(x - R * 0.12, -R * 0.12, R * 0.24, R * 0.24);
      }
    };

    const draw = (ms) => {
      const dt = Math.min(0.05, Math.max(0, (ms - last) / 1000));
      last = ms;
      light = document.documentElement.dataset.theme === "light";
      const still = calm.matches ? 0.12 : 1;
      const goal = MODES[want.current.mode] || MODES.standby;
      const ease = 1 - Math.exp(-dt * 5);
      for (const k in goal) now[k] += (goal[k] - now[k]) * ease;
      const target = toRgb(want.current.color);
      rgb = rgb.map((c, i) => c + (target[i] - c) * (1 - Math.exp(-dt * 2)));
      voice += ((want.current.mode === "off" ? 0 : audio.current.level) - voice) * (1 - Math.exp(-dt * 14));
      if (want.current.wake !== woke) {
        woke = want.current.wake; // tray se wapas aayi: HUD phir se ban kar aaye
        bornAt = ms;
      }
      const B = (ms - bornAt) / BOOT_MS; // 0 se 1: HUD ban raha hai; 1.45 ke baad sab normal
      const grow = 1 - (1 - Math.min(1, B)) ** 3;
      const kind = want.current.hud;
      // Har HUD ka apna on hona (Vicky: "sab mein ek jaisa mat lagao")
      //   reactor: bijli ki tarah jhilmila kar on, tez ghoom kar dheema | console: jhilmilahat + rekhaayein khinchti
      //   orb: bindu se uchhal kar phailta | wave: beech se rekha phaile, phir lehar uthe | threads: kinaaron se dhaariyan daudti
      //   gyro: chhalle ek-ek karke rekha se khulte, tez ghoomte | iris: tukde ulti dishaon se ghoom kar jagah lete, phir roshni ki lakeerein
      const fl = flicker(B, ms);
      const boost = { reactor: 4, gyro: 7, iris: 2, orb: 1 }[kind] || 0;
      turn += dt * now.spin * still + dt * (1 - grow) * boost;
      time += dt * still;

      const full = (Math.min(w, h) / 2) * 0.97;
      small = full < 60;
      const scale = { reactor: 0.9 + 0.1 * grow, orb: elastic(Math.min(1, B * 1.2)), gyro: 0.8 + 0.2 * grow, iris: 0.88 + 0.12 * grow }[kind] ?? 1;
      const R = full * scale;
      const breath = Math.sin(time * 1.2) * 0.018;
      const dim = { reactor: fl, console: fl * (0.5 + 0.5 * grow), orb: 0.3 + 0.7 * grow, gyro: 0.4 + 0.6 * grow, iris: (0.25 + 0.75 * grow) * (B < 0.35 ? fl : 1) }[kind] ?? 1;
      const L = now.light * dim;

      g.clearRect(0, 0, w, h);
      g.save();
      g.translate(w / 2, h / 2);
      g.globalCompositeOperation = light ? "source-over" : "lighter";
      g.lineCap = "butt";

      // Aas-paas ki chamak
      const halo = g.createRadialGradient(0, 0, 0, 0, 0, R);
      halo.addColorStop(0, ink(0.2 * L + voice * 0.16));
      halo.addColorStop(0.55, ink(0.055 * L));
      halo.addColorStop(1, ink(0));
      g.fillStyle = halo;
      g.fillRect(-R, -R, R * 2, R * 2);

      bootLayer(full, now.light * (kind === "reactor" || kind === "console" ? fl : 1), B, kind);
      if (kind === "wave" || kind === "threads" || kind === "iris") {
        (kind === "wave" ? waves : kind === "threads" ? threads : iris)(R, L, B);
        g.restore();
        raf = requestAnimationFrame(draw);
        return;
      }
      if (kind === "gyro") gyro(R, L, B);
      if (kind === "console") consoleHud(R, L, Math.min(1, B));
      if (!small && kind === "reactor") {
        // Bahar ka maap-chhalla, jis par ek roshni ghoomti hai
        const sweep = (turn * 0.5) % TAU;
        for (let i = 0; i < 120; i++) {
          const a = (i / 120) * TAU;
          const behind = (((sweep - a) % TAU) + TAU) % TAU;
          const lit = Math.max(0, 1 - behind / 1.4);
          const long = i % 10 === 0;
          g.strokeStyle = ink((long ? 0.34 : 0.16) * L + lit * 0.6 * L);
          g.lineWidth = long ? 1.6 : 1;
          g.beginPath();
          g.moveTo(Math.cos(a) * R * 0.955, Math.sin(a) * R * 0.955);
          g.lineTo(Math.cos(a) * R * (long ? 0.995 : 0.98), Math.sin(a) * R * (long ? 0.995 : 0.98));
          g.stroke();
        }
      }

      if (kind === "reactor") {
      // Ghoomte chhalle
      const thick = Math.max(1.5, R * 0.018);
      arc(R * 0.895, 0, TAU, 1, 0.14 * L);
      arc(R * 0.895, turn * 0.32, 1.25, 2, 0.75 * L);
      arc(R * 0.895, turn * 0.32 + 2.5, 0.4, 2, 0.75 * L);
      arc(R * 0.895, turn * 0.32 + 4.1, 0.75, 2, 0.45 * L);
      arc(R * 0.83, -turn * 0.45, 0.62, thick, 0.6 * L);
      arc(R * 0.83, -turn * 0.45 + 0.7, 0.16, thick, 0.35 * L);
      arc(R * 0.83, -turn * 0.45 + 3.3, 1.05, thick, 0.42 * L);
      arc(R * 0.83, -turn * 0.45 + 4.43, 0.08, thick, 0.42 * L);

      // Awaaz ki lehar
      const inner = R * 0.6;
      g.lineWidth = Math.max(1, R * 0.011);
      for (let i = 0; i < BARS; i++) {
        const side = Math.abs(((i / BARS) * 2 + 1) % 2 - 1); // dono taraf ek jaisi
        const band = audio.current.bands[Math.min(31, Math.floor(side * 32))] || 0;
        bars[i] += ((want.current.mode === "off" ? 0 : band * band) - bars[i]) * (1 - Math.exp(-dt * 16));
        const rest = 0.1 + 0.06 * Math.sin(i * 0.5 + time * 2);
        const len = R * 0.16 * Math.min(1, rest + bars[i] * (0.5 + voice));
        const a = (i / BARS) * TAU - Math.PI / 2;
        g.strokeStyle = ink((0.25 + bars[i] * 0.75) * L);
        g.beginPath();
        g.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
        g.lineTo(Math.cos(a) * (inner + len), Math.sin(a) * (inner + len));
        g.stroke();
      }
      arc(R * 0.565, 0, TAU, 1, 0.28 * L);
      }
      if (kind === "orb") orb(R, L);

      // Beech ka gola
      const size = R * (kind === "orb" ? 0.5 : kind === "gyro" || kind === "console" ? 0.3 : 0.4) * (now.size + breath + voice * 0.2);
      const yaw = turn * 0.4;
      const tilt = 0.35 + Math.sin(time * 0.3) * 0.12;
      const [cy, sy, ct, st] = [Math.cos(yaw), Math.sin(yaw), Math.cos(tilt), Math.sin(tilt)];
      for (let i = 0; i < DOTS; i += small ? 4 : 1) {
        let [x, y, z] = SPHERE[i];
        const push =
          1 +
          Math.sin(x * 4 + time * 2.1) * Math.cos(y * 5 - time * 1.7) * (0.035 + voice * 0.28) -
          now.swirl * 0.22 * (0.5 + 0.5 * Math.sin(y * 7 + time * 6));
        [x, z] = [x * cy + z * sy, z * cy - x * sy];
        [y, z] = [y * ct - z * st, y * st + z * ct];
        const near = (z + 1) / 2;
        const dot = Math.max(0.5, (0.5 + near * 1.3) * (R / 260));
        g.fillStyle = ink((0.1 + near * 0.8) * L, near * 0.45);
        g.fillRect(x * push * size - dot / 2, y * push * size - dot / 2, dot, dot);
      }

      const heart = size * (0.62 + voice * 0.5);
      const glow = g.createRadialGradient(0, 0, 0, 0, 0, heart);
      glow.addColorStop(0, ink(0.75 * L + voice * 0.25, 0.8));
      glow.addColorStop(0.25, ink(0.35 * L, 0.3));
      glow.addColorStop(1, ink(0));
      g.fillStyle = glow;
      g.beginPath();
      g.arc(0, 0, heart, 0, TAU);
      g.fill();

      g.restore();
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      watch.disconnect();
    };
  }, [audio]);

  return <canvas ref={canvas} className={className} aria-hidden="true" />;
}
