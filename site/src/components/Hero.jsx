import { useEffect, useRef, useState } from "react";
import { Download, ArrowRight, Check } from "lucide-react";
import Core from "./Core.jsx";
import { Button, Reveal } from "./ui.jsx";
import { EXE } from "../links.js";

/** Sara ka asli Reactor HUD (wahi jo app mein hai), ek chhoti si "baat-cheet" chalate hue. */
const SCENES = [
  { mode: "listening", state: "Listening", mood: "Calm", color: "#4fd8ff" },
  { mode: "speaking", state: "Speaking", mood: "Happy", color: "#ffd25e" },
  { mode: "thinking", state: "Thinking", mood: "Calm", color: "#4fd8ff" },
  { mode: "speaking", state: "Speaking", mood: "Playful", color: "#ff8ae2" },
];

function Hud() {
  const [n, setN] = useState(0);
  const scene = SCENES[n];
  const audio = useRef({ level: 0, bands: new Float32Array(32) });
  const mode = useRef(scene.mode);
  mode.current = scene.mode;

  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setN((i) => (i + 1) % SCENES.length), 4200);
    return () => clearInterval(t);
  }, []);

  // Nakli awaaz: bolte waqt shabdon jaisi lehar, sunte waqt halki si
  useEffect(() => {
    let raf;
    const tick = (ms) => {
      const t = ms / 1000;
      const a = audio.current;
      const talk = mode.current === "speaking";
      const syll = Math.max(0, Math.sin(t * 9) * Math.sin(t * 2.3 + 1)) ** 0.6;
      const level = talk ? 0.25 + syll * 0.6 : mode.current === "listening" ? 0.08 + Math.max(0, Math.sin(t * 5)) * 0.12 : 0.03;
      a.level = level;
      for (let i = 0; i < 32; i++) a.bands[i] = level * (0.5 + 0.5 * Math.abs(Math.sin(t * (3 + i * 0.37) + i)));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="relative mx-auto aspect-square w-full max-w-[520px]" aria-hidden="true">
      <div className="absolute inset-[18%] rounded-full blur-3xl transition-colors duration-1000" style={{ background: `${scene.color}22` }} />
      <Core mode={scene.mode} color={scene.color} audio={audio} hud="reactor" className="relative block size-full" />
      <Chip className="left-0 top-[8%]" label={scene.state} value="Hinglish" color="#7fe3ff" />
      <Chip className="right-0 top-[46%] [animation-delay:-2s]" label="Mood" value={scene.mood} color={scene.color} />
      <Chip className="bottom-[6%] left-[8%] [animation-delay:-4s]" label="Face" value="Recognised" color="#3ddc97" />
    </div>
  );
}

const Chip = ({ className, label, value, color }) => (
  <div className={`glass absolute animate-float rounded-xl px-3.5 py-2 text-[13px] text-muted ${className}`}>
    <b className="block text-[11px] font-bold uppercase tracking-[0.12em] transition-colors duration-700" style={{ color }}>
      {label}
    </b>
    {value}
  </div>
);

export default function Hero() {
  return (
    <section className="relative overflow-hidden pb-24 pt-10 md:pt-16">
      {/* Peeche ki roshni aur jaali */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-x-[10%] -top-[20%] h-[900px] bg-[radial-gradient(40%_50%_at_70%_40%,rgb(56_170_255/0.18),transparent_70%),radial-gradient(30%_40%_at_85%_65%,rgb(255_120_44/0.12),transparent_70%),radial-gradient(50%_60%_at_10%_0%,rgb(127_227_255/0.08),transparent_70%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-35 [background-image:linear-gradient(var(--color-line)_1px,transparent_1px),linear-gradient(90deg,var(--color-line)_1px,transparent_1px)] [background-size:56px_56px] [mask-image:radial-gradient(60%_60%_at_60%_40%,#000,transparent_75%)]"
      />

      <div className="wrap relative grid items-center gap-12 lg:grid-cols-[1.05fr_0.95fr]">
        <Reveal className="order-2 lg:order-1">
          <p className="eyebrow">
            <span className="size-2 rounded-full bg-mint animate-ping-soft" aria-hidden="true" /> Free for Windows 10 and 11
          </p>
          <h1 className="mt-4 font-display text-[clamp(44px,6.4vw,80px)] font-bold leading-[1.02]">
            Meet <span className="grad-text">Sara</span>.
            <br />
            The AI who lives on your PC.
          </h1>
          <p className="mt-6 max-w-xl text-lg text-muted md:text-[19px]">
            Talk to her like a friend, in Hindi, English, Hinglish, Odia and more. She sees you, sings for you, finds answers on the web, builds
            websites and runs your computer, all by voice.
          </p>
          <div className="mt-8 flex flex-wrap gap-3.5">
            <Button href={EXE} className="w-full sm:w-auto">
              <Download size={20} strokeWidth={2.2} /> Download for Windows
            </Button>
            <Button href="#setup" variant="ghost" className="w-full sm:w-auto">
              See setup steps <ArrowRight size={18} className="transition-transform group-hover:translate-x-0.5" />
            </Button>
          </div>
          <p className="mt-3 text-sm text-muted">Version 1.0.2 · Windows 10/11 (64-bit) · 240 MB · Free</p>
          <ul className="mt-7 flex flex-wrap gap-x-6 gap-y-2.5 text-[15px] text-muted">
            {["Your chats stay on your PC", "Uses your own free keys", "Name her anything", "Phone app included"].map((t) => (
              <li key={t} className="flex items-center gap-2">
                <span className="grid size-4 place-content-center rounded-full bg-mint/15 text-mint">
                  <Check size={11} strokeWidth={3} />
                </span>
                {t}
              </li>
            ))}
          </ul>
        </Reveal>
        <Reveal className="order-1 lg:order-2" delay={120}>
          <Hud />
        </Reveal>
      </div>
    </section>
  );
}
