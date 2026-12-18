import { useEffect, useRef, useState } from "react";
import { Bell, Brain, Check, Download, GraduationCap, Mail as MailIcon, Monitor, Smartphone, Moon, MousePointer2, Palette, Play, Sun, Trash2, User, Video, Volume2, X } from "lucide-react";
import { cancelReminder, clearAll, forgetAll, forgetMemory, getMail, getMemories, getReminders, getSkills, saveSettings, skillAct, skillPic } from "./api.js";
import Dropdown from "./Dropdown.jsx";
import { addFaceFromPhotos, forgetFace, knownFaces, needsPhoto, upgradeFaces } from "./faces.js";
import { getTheme, setTheme } from "./theme.js";
import Core, { HUDS } from "./Core.jsx";
import { getHud, getPointer, setHud, setPointer } from "./look.js";
import { listCameras } from "./useCamera.js";
import { VOICES } from "./voices.js";

const LANGUAGES = ["Hinglish", "Hindi", "English", "Odia", "Bengali", "Tamil", "Telugu", "Marathi", "Gujarati", "Kannada", "Malayalam", "Punjabi"];
const BROWSERS = { inside: "Sara's own browser", outside: "My usual browser" };
const THEMES = [
  { id: "dark", label: "Dark", icon: Moon },
  { id: "light", label: "Light", icon: Sun },
  { id: "system", label: "Match Windows", icon: Monitor },
];
const PERSONAS = { assistant: "Professional assistant", girlfriend: "Companion" };

const PAGES = [
  { id: "you", label: "You and Sara", icon: User, page: You },
  { id: "look", label: "Appearance", icon: Palette, page: Look },
  { id: "voice", label: "Voice", icon: Volume2, page: Voice },
  { id: "camera", label: "Camera", icon: Video, page: Camera },
  { id: "pc", label: "PC control", icon: MousePointer2, page: Pc },
  { id: "mail", label: "Mail", icon: MailIcon, page: Mail },
  { id: "skills", label: "Skills", icon: GraduationCap, page: Skills },
  ...(window.desktop?.phone ? [{ id: "phone", label: "Phone", icon: Smartphone, page: Phone }] : []),
  { id: "memory", label: "Memory", icon: Brain, page: Memory },
  { id: "reminders", label: "Reminders", icon: Bell, page: Reminders },
  ...(window.desktop?.update ? [{ id: "updates", label: "Updates", icon: Download, page: Updates }] : []),
];

/** Har badlaav usi waqt save hota hai. */
export default function Settings({ mind, camera, hold, onMind, onLearnFace, onCleared, onClose }) {
  const dialog = useRef(null);
  const content = useRef(null);
  const [at, setAt] = useState("you");
  const [saved, setSaved] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!dialog.current.open) dialog.current.showModal();
    // Namoona sunte waqt Sara apni hi awaaz ka jawab na dene lage.
    const audio = hold.current;
    audio.hold = true;
    return () => {
      audio.hold = false;
    };
  }, [hold]);

  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(0), 1800);
    return () => clearTimeout(timer);
  }, [saved]);

  const set = async (fields) => {
    setError("");
    onMind((m) => ({ ...m, ...fields }));
    try {
      onMind(await saveSettings(fields));
      setSaved((n) => n + 1);
    } catch (err) {
      onMind((m) => ({ ...m, ...Object.fromEntries(Object.keys(fields).map((k) => [k, mind[k]])) }));
      setError(err.message);
    }
  };

  const open = (id) => {
    setAt(id);
    setError("");
    content.current.scrollTop = 0;
  };

  const { page: Page, label } = PAGES.find((p) => p.id === at);
  return (
    <dialog className="settings" ref={dialog} onClose={onClose} onClick={(e) => e.target === dialog.current && onClose()} aria-labelledby="set-title">
      <nav aria-label="Settings">
        <h2 id="set-title">Settings</h2>
        <ul>
          {PAGES.map(({ id, label: text, icon: Icon }) => (
            <li key={id}>
              <button type="button" aria-current={id === at ? "page" : undefined} onClick={() => open(id)}>
                <Icon size={19} aria-hidden="true" /> {text}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <div className="pane">
        <header>
          <h3>{label}</h3>
          <span className="saved" role="status">
            {saved > 0 && (
              <>
                <Check size={16} /> Saved
              </>
            )}
          </span>
          <button type="button" className="icon" onClick={onClose} aria-label="Close settings">
            <X size={20} />
          </button>
        </header>
        <div className="content" ref={content}>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <Page
            mind={mind}
            camera={camera}
            set={set}
            onError={setError}
            onLearn={onLearnFace}
            onWiped={() => {
              onCleared();
              onClose();
            }}
            onClose={onClose}
          />
        </div>
      </div>
    </dialog>
  );
}

// ── Panne ─────────────────────────────────────────────────────────────────

function You({ mind, set }) {
  const [name, setName] = useState(mind.userName);
  const [ai, setAi] = useState(mind.aiName || "Sara");
  const latest = useRef();
  latest.current = () => {
    const next = name.trim();
    const call = ai.trim();
    const fields = {
      ...(next && next !== mind.userName && { userName: next }),
      ...(call && call !== (mind.aiName || "Sara") && { aiName: call }),
    };
    if (Object.keys(fields).length) set(fields); // ek hi baar: dono saath badle to ek doosre ko na mitaayein
  };
  useEffect(() => () => latest.current(), []); // panna badla ya band kiya tab bhi

  return (
    <>
      <div className="option">
        <label htmlFor="name">
          Your name
          <small>What {mind.aiName || "Sara"} calls you</small>
        </label>
        <input id="name" value={name} maxLength={30} autoComplete="off" onChange={(e) => setName(e.target.value)} onBlur={() => latest.current()} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
      </div>
      <div className="option">
        <label htmlFor="ai-name">
          Her name
          <small>Call her anything you like; she answers to it. Default: Sara</small>
        </label>
        <input id="ai-name" value={ai} maxLength={30} autoComplete="off" onChange={(e) => setAi(e.target.value)} onBlur={() => latest.current()} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />
      </div>
      <Dropdown
        label={`${mind.aiName || "Sara"} is your`}
        hint="Professional: helpful and calm. Companion: close, with moods and feelings."
        value={PERSONAS[mind.persona] ?? PERSONAS.assistant}
        options={Object.values(PERSONAS)}
        onChange={(label) => set({ persona: Object.keys(PERSONAS).find((k) => PERSONAS[k] === label) })}
      />
      <Dropdown label="Language" hint="You can talk in any language" value={mind.language} options={[...new Set([mind.language, ...LANGUAGES])]} onChange={(language) => set({ language })} />
      <Switch label="Let her start talking" hint="When you are quiet, or she sees something on the camera" on={mind.selfTalk} onChange={(selfTalk) => set({ selfTalk })} />
    </>
  );
}

function Look() {
  const [theme, choose] = useState(getTheme);
  return (
    <>
    <fieldset className="themes">
      <legend>Theme</legend>
      {THEMES.map(({ id, label, icon: Icon }) => (
        <label key={id} className={`theme ${id}`}>
          <input
            type="radio"
            name="theme"
            checked={theme === id}
            onChange={() => {
              setTheme(id);
              choose(id);
            }}
          />
          <span className="sample" aria-hidden="true">
            <i />
            <b />
            <b />
          </span>
          <span className="name">
            <Icon size={17} aria-hidden="true" /> {label}
          </span>
        </label>
      ))}
      <p className="hint">Sara's colour follows her mood in every theme.</p>
    </fieldset>
    <Huds />
    <Pointers />
    </>
  );
}

/** Chhote namoone ke liye nakli awaaz, taaki HUD bolta hua dikhe. */
function useFakeVoice() {
  const audio = useRef({ level: 0, bands: new Array(32).fill(0) });
  useEffect(() => {
    let t = 0;
    const id = setInterval(() => {
      t += 0.12;
      const level = 0.25 + 0.2 * Math.sin(t * 2.3) * Math.sin(t * 0.7);
      audio.current.level = Math.max(0, level);
      audio.current.bands = audio.current.bands.map((_, i) => Math.max(0, 0.35 + 0.35 * Math.sin(t * 3 + i * 0.6) * Math.cos(t * 1.3 - i * 0.2)));
    }, 60);
    return () => clearInterval(id);
  }, []);
  return audio;
}

function Huds() {
  const [hud, choose] = useState(getHud);
  const audio = useFakeVoice();
  return (
    <fieldset className="looks">
      <legend>Sara's HUD</legend>
      {HUDS.map(({ id, label }) => (
        <label key={id} className="look">
          <input type="radio" name="hud" checked={hud === id} onChange={() => (setHud(id), choose(id))} />
          <span className="sample" aria-hidden="true">
            <Core mode={hud === id ? "speaking" : "standby"} color="#4fd8ff" audio={audio} hud={id} className="mini-core" />
          </span>
          <span className="name">{label}</span>
        </label>
      ))}
      <p className="hint">The big animation in the middle of the app.</p>
    </fieldset>
  );
}

const POINTERS = [
  { id: "comet", label: "Comet" },
  { id: "classic", label: "Classic" },
  { id: "dot", label: "Dot" },
  { id: "ring", label: "Ring" },
];
const POINTER_SIZES = [
  { id: "small", label: "Small" },
  { id: "medium", label: "Medium" },
  { id: "large", label: "Large" },
];
const ARROW = "M3.2 4.6 C2.7 3 4 1.9 5.5 2.6 L26.6 13.4 C28.4 14.4 28.1 16.6 26.2 17.1 L17.6 19.4 C16.9 19.6 16.4 20 16.1 20.7 L12.6 28.8 C11.8 30.6 9.6 30.4 9.1 28.5 Z";

function PointerSample({ id, size }) {
  const k = { small: 0.62, medium: 0.8, large: 1 }[size];
  return (
    <svg viewBox="0 0 80 60" className={`pointer-sample ${id}`} aria-hidden="true">
      <defs>
        <linearGradient id={`pg-${id}`} x1="0" y1="0" x2="0.75" y2="1">
          <stop offset="0" stopColor="#d9faff" />
          <stop offset="0.4" stopColor="#4fd8ff" />
          <stop offset="1" stopColor="#6f62ff" />
        </linearGradient>
        <radialGradient id={`ph-${id}`}>
          <stop offset="0" stopColor="#4fd8ff" stopOpacity=".45" />
          <stop offset="1" stopColor="#4fd8ff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g transform={`translate(30 22) scale(${k})`}>
        {id === "comet" && (
          <>
            <circle r="30" fill={`url(#ph-${id})`} />
            {[0, 1, 2, 3].map((i) => <circle key={i} cx={-10 - i * 7} cy={8 + i * 5} r={5 - i} fill="#4fd8ff" opacity={0.5 - i * 0.1} />)}
            <path d={ARROW} fill={`url(#pg-${id})`} stroke="#fff" strokeWidth="1.9" transform="translate(-3 -3)" />
          </>
        )}
        {id === "classic" && <path d={ARROW} fill="#fff" stroke="#1690c8" strokeWidth="2.2" transform="translate(-3 -3)" />}
        {id === "dot" && (
          <>
            <circle r="22" fill={`url(#ph-${id})`} />
            <circle r="7" fill="#7fe6ff" />
            <circle r="3" cx="-2" cy="-2" fill="#fff" />
          </>
        )}
        {id === "ring" && (
          <>
            <circle r="22" fill={`url(#ph-${id})`} />
            <circle r="15" fill="none" stroke="#7fe6ff" strokeWidth="2" />
            <circle r="2.2" fill="#fff" />
          </>
        )}
      </g>
    </svg>
  );
}

function Pointers() {
  const [p, set] = useState(getPointer);
  const pick = (next) => set(setPointer(next));
  return (
    <>
      <fieldset className="looks">
        <legend>Sara's pointer</legend>
        {POINTERS.map(({ id, label }) => (
          <label key={id} className="look">
            <input type="radio" name="pointer" checked={p.style === id} onChange={() => pick({ style: id })} />
            <span className="sample" aria-hidden="true">
              <PointerSample id={id} size={p.size} />
            </span>
            <span className="name">{label}</span>
          </label>
        ))}
      </fieldset>
      <fieldset className="sizes">
        <legend>Pointer size</legend>
        {POINTER_SIZES.map(({ id, label }) => (
          <label key={id} className={p.size === id ? "on" : ""}>
            <input type="radio" name="pointer-size" checked={p.size === id} onChange={() => pick({ size: id })} />
            {label}
          </label>
        ))}
        <p className="hint">The pointer Sara moves when she clicks for you, on your screen and in her browser.</p>
      </fieldset>
    </>
  );
}

function Voice({ mind, set, onError }) {
  const player = useRef(null);
  const now = mind.voice || VOICES[0].id;
  useEffect(() => () => player.current?.pause(), []);

  const hear = (id) => {
    player.current?.pause();
    player.current = new Audio(`/voices/${id}.wav`);
    player.current.play().catch(() => onError("Couldn't play the sample."));
  };

  return (
    <fieldset className="voices">
      <legend>Her voice</legend>
      {VOICES.map((v) => (
        <div className="voice" key={v.id}>
          <label>
            <input type="radio" name="voice" checked={now === v.id} onChange={() => set({ voice: v.id })} />
            {v.label}
          </label>
          <button type="button" className="icon" onClick={() => hear(v.id)} aria-label={`Hear the ${v.label} voice`}>
            <Play size={18} />
          </button>
        </div>
      ))}
    </fieldset>
  );
}

function Camera({ mind, camera, onLearn }) {
  const [cameras, setCameras] = useState([]);
  const [faces, setFaces] = useState(knownFaces);
  const [who, setWho] = useState(mind.userName);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [wantShot, setWantShot] = useState(false); // camera band tha: khulte hi chehra lo
  const preview = useRef(null);
  const now = cameras.find((c) => c.id === camera.id) ?? cameras[0];
  const refresh = () => setFaces(knownFaces());

  useEffect(() => {
    listCameras().then(setCameras, () => {});
    // purane version ke chehre naye tareeke se dobara (saved chhoti tasveeron se)
    if (knownFaces().some(needsPhoto)) upgradeFaces().then(() => setFaces(knownFaces()));
  }, []);

  // Live camera yahin dikhe, taaki saaf, abhi ka chehra save ho.
  useEffect(() => {
    if (!camera.on) return;
    let timer;
    const hook = () => {
      const stream = camera.video.current?.srcObject;
      if (stream && preview.current) preview.current.srcObject = stream;
      else timer = setTimeout(hook, 200);
    };
    hook();
    return () => clearTimeout(timer);
  }, [camera.on, camera.id, camera.video]);

  const fromCamera = async () => {
    const name = who.trim() || mind.userName;
    if (!name) return;
    if (!camera.on) {
      setWantShot(true);
      camera.toggle();
      return;
    }
    setSaving(true);
    setNote("Look at the camera for a few seconds…");
    setNote((await onLearn(name)) || "");
    setSaving(false);
    refresh();
  };

  // Camera abhi khula aur chehra lena baaki tha.
  useEffect(() => {
    if (!wantShot || !camera.on) return;
    const timer = setTimeout(() => {
      setWantShot(false);
      fromCamera();
    }, 1500);
    return () => clearTimeout(timer);
  }, [wantShot, camera.on]); // eslint-disable-line react-hooks/exhaustive-deps

  const forget = (name) => {
    forgetFace(name);
    refresh();
  };

  return (
    <>
      {cameras.length > 1 && (
        <Dropdown label="Camera" hint="Which one Sara looks through" value={now.label} options={cameras.map((c) => c.label)} onChange={(label) => camera.choose(cameras.find((c) => c.label === label).id)} />
      )}
      <section>
        <h4>Faces she knows</h4>
        <p className="hint">Faces stay on this PC. Ask other people before you save theirs.</p>
        {faces.length ? (
          <ul className="faces">
            {faces.map((f) => (
              <li key={f.name}>
                <div className="pics">
                  {(f.pics ?? []).length ? (
                    f.pics.map((src, i) => <img key={i} src={src} alt={`${f.name}'s saved face`} />)
                  ) : (
                    <span className="hint">No picture (saved before pictures were kept)</span>
                  )}
                </div>
                <span className="name">
                  {f.name}
                  {needsPhoto(f) && <span className="hint"> · Save their face again so I can recognise them</span>}
                </span>
                <button type="button" className="quiet" onClick={() => forget(f.name)} aria-label={`Forget ${f.name}'s face`}>
                  Forget
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="hint">No faces saved yet.</p>
        )}
        {camera.on && <video ref={preview} className="face-preview" autoPlay muted playsInline aria-label="Live camera" />}
        <div className="add">
          <input value={who} maxLength={30} onChange={(e) => setWho(e.target.value)} aria-label="Whose face is it?" />
        </div>
        <div className="add">
          <button type="button" className="quiet" disabled={saving || wantShot || !(who.trim() || mind.userName)} onClick={fromCamera}>
            {camera.on ? "Save from camera now" : "Open camera and save"}
          </button>
          <label className="quiet button">
            Save from a photo
            <input
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={async (e) => {
                const files = [...e.target.files].slice(0, 6);
                e.target.value = "";
                const name = who.trim() || mind.userName;
                if (!files.length || !name) return;
                setNote("Reading the photo…");
                try {
                  const n = await addFaceFromPhotos(name, files);
                  refresh();
                  setNote(`Saved ${name}'s face from ${n} photo${n > 1 ? "s" : ""}.`);
                } catch (err) {
                  setNote(err.message);
                }
              }}
            />
          </label>
        </div>
        {note && <p className="hint" role="status">{note}</p>}
        <p className="hint">Only {mind.userName || "you"} can make me do things on this PC. If someone else sits here, I ask who they are, lock the PC if they don't answer properly, and show you their photo when you're back.</p>
      </section>
    </>
  );
}

function Pc({ mind, set, onClose }) {
  return (
    <>
      <Switch label="Ask me first" hint="Before she sends, types or deletes anything on your PC" on={Boolean(mind.askFirst)} onChange={(askFirst) => set({ askFirst })} />
      <Dropdown
        label="Open websites in"
        hint="When you ask her to open one"
        value={BROWSERS[mind.browser || "inside"]}
        options={Object.values(BROWSERS)}
        onChange={(label) => set({ browser: Object.keys(BROWSERS).find((k) => BROWSERS[k] === label) })}
      />
      {window.desktop?.web && (
        <div className="line">
          <span>
            Sara&apos;s browser
            <small className="hint">She browses and researches in it by herself; you can use it too</small>
          </span>
          <button
            type="button"
            className="mic"
            onClick={() => {
              window.desktop.web("open");
              onClose();
            }}
          >
            Open
          </button>
        </div>
      )}
      <p className="hint">Press Esc any time to stop what she is doing. Passwords and payments are always yours to do.</p>
    </>
  );
}

/** Gmail (ai/mail.py). Address aur app password sirf setup khidki mein daale jaate hain, is page par nahi. */
function Mail({ onError }) {
  const [s, setS] = useState(null);
  useEffect(() => {
    const load = () => getMail().then(setS, (err) => onError(err.message));
    load();
    const t = setInterval(load, 5000); // password badalne ke baad naya haal
    return () => clearInterval(t);
  }, [onError]);
  if (!s) return <p className="hint">Loading</p>;
  const checked = s.checked ? `Checked at ${new Date(s.checked * 1000).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}` : "Connecting…";
  return (
    <>
      <div className="line">
        <span>
          {s.on ? s.address : "Gmail is not connected"}
          <small className="hint" role="status">
            {s.on ? s.problem || checked : "You need your Gmail address and a Google app password"}
          </small>
        </span>
        {window.desktop?.keys && (
          <button type="button" className="mic" onClick={() => window.desktop.keys()}>
            {s.on ? "Change" : "Connect Gmail"}
          </button>
        )}
      </div>
      <p className="hint">Sara checks for new mail every 30 seconds and tells you about personal mail. She stays quiet about promotions, social, forums and updates, but can find them when you ask.</p>
      <p className="hint">She replies only when you tell her to. You see the whole reply first, and it goes out only after you press Allow.</p>
    </>
  );
}

/** Naya version (electron/update.js): dekho, aur website se installer utaaro. */
function Updates({ onError }) {
  const [s, setS] = useState(null);
  const [checking, setChecking] = useState(false);
  const ask = (what) => window.desktop.update(what).then(setS, () => onError("Couldn't check for updates. Try again."));
  useEffect(() => {
    ask();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!s) return <p className="hint">Loading</p>;
  const says = {
    new: `Sara ${s.next} is ready to download`,
    latest: "You have the latest version",
    failed: "Couldn't check for updates. Check your internet and try again.",
  };
  const press = async () => {
    if (s.next) return ask("download");
    setChecking(true);
    await ask("check");
    setChecking(false);
  };
  return (
    <>
      <div className="line">
        <span>
          Sara {s.version}
          <small className="hint" role="status">
            {!s.on ? "This Sara runs from the project folder, so it is always current" : checking ? "Checking for a new version…" : says[s.state] || "Sara looks for new versions by herself"}
          </small>
        </span>
        {s.on && (
          <button type="button" className="mic" disabled={checking} onClick={press}>
            {s.next ? "Download" : "Check for updates"}
          </button>
        )}
      </div>
      {s.on && <p className="hint">Download opens Sara&apos;s website and gets the installer. Run it and press Next; your chats, memories and keys stay as they are.</p>}
    </>
  );
}

/** Phone se Sara (electron/phone.js): ngrok ka HTTPS link, chaabi wala darwaza. */
function Phone() {
  const [s, setS] = useState(null);
  const ask = (what, arg) => window.desktop.phone(what, arg).then(setS, () => {});
  const [domain, setDomain] = useState(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    ask("status");
    const t = setInterval(() => ask("status"), 3000);
    return () => clearInterval(t);
  }, []);
  if (!s) return null;
  return (
    <>
      <Switch label="Phone access" hint="Talk to Sara from the Sara app on your phone, at home or outside" on={s.on} onChange={(on) => ask(on ? "on" : "off")} />
      {s.on && (
        <div className="line">
          <span>
            Link
            <small className="hint">{s.url || s.problem || "Opening a secure link…"}</small>
          </span>
        </div>
      )}
      {s.on && (
        <div className="line">
          <span>
            Pairing key
            <small className="hint">{copied ? "Copied. Paste it in the Sara phone app now; it is cleared from the clipboard in 2 minutes" : "In the Sara phone app, enter the link above and this key"}</small>
          </span>
          <button type="button" className="mic" onClick={() => window.desktop.phone("copy-key").then(() => setCopied(true), () => {})}>
            Copy key
          </button>
        </div>
      )}
      <div className="option">
        <label htmlFor="ngrok-domain">
          Fixed ngrok domain
          <small>From dashboard.ngrok.com → Domains, so the link stays the same after restarts</small>
        </label>
        <input
          id="ngrok-domain"
          autoComplete="off"
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          value={domain ?? s.domain}
          placeholder="name.ngrok-free.app"
          onChange={(e) => setDomain(e.target.value)}
          onBlur={() => domain !== null && ask("domain", domain).then(() => setDomain(null))}
        />
      </div>
      <div className="line">
        <span>
          Unpair phones
          <small className="hint">Makes a new key; phones paired before can no longer connect</small>
        </span>
        <button type="button" className="mic" onClick={() => window.confirm("Unpair all phones?") && ask("new-key")}>
          Unpair
        </button>
      </div>
      <p className="hint">Only a phone with Sara&apos;s secret key can connect. Pair it over USB; the key is never shown here.</p>
    </>
  );
}

function Memory({ onError, onWiped }) {
  const [list, setList] = useState(null);

  useEffect(() => {
    getMemories().then((r) => setList(r.memories), (err) => onError(err.message));
  }, [onError]);

  const forget = async (id) => {
    try {
      await forgetMemory(id);
      setList((l) => l.filter((m) => m.id !== id));
    } catch (err) {
      onError(err.message);
    }
  };

  return (
    <>
      <section>
        <h4>What she remembers</h4>
        <List items={list?.map((m) => ({ id: m.id, text: m.text, remove: `Forget: ${m.text}` }))} empty="Nothing yet. She learns about you as you talk." onRemove={forget} />
        {list?.length > 0 && <Sure label="Forget everything" yes="Yes, forget" onYes={() => forgetAll().then(() => setList([]))} onError={onError} />}
      </section>
      <section>
        <h4>Chat</h4>
        <p className="hint">Deleting messages clears the chat from this PC. What she remembers stays.</p>
        <Sure label="Delete all messages" yes="Yes, delete" onYes={() => clearAll().then(onWiped)} onError={onError} />
      </section>
    </>
  );
}

function Reminders({ onError }) {
  const [list, setList] = useState(null);

  useEffect(() => {
    getReminders().then((r) => setList(r.reminders), (err) => onError(err.message));
  }, [onError]);

  const cancel = async (id) => {
    try {
      await cancelReminder(id);
      setList((l) => l.filter((r) => r.id !== id));
    } catch (err) {
      onError(err.message);
    }
  };
  const when = (r) => new Date(r.at).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

  return (
    <List
      items={list?.map((r) => ({ id: r.id, text: r.text, note: `${when(r)}${r.repeat ? `, ${r.repeat}` : ""}`, remove: `Cancel: ${r.text}` }))}
      empty="No reminders. Just ask Sara to remind you about something."
      onRemove={cancel}
    />
  );
}

/** Vicky ke sikhaye hue office ke kaam: dekhna, badalna, dobara sikhana, mitana. */
function Skills({ mind, onError, onClose }) {
  const [list, setList] = useState(null);
  const [name, setName] = useState("");
  const [open, setOpen] = useState(null); // kaunsi skill khuli hai
  const [editing, setEditing] = useState(null); // { id, text }
  const [busy, setBusy] = useState(false);
  const who = mind.userName || "you";

  const load = () => getSkills().then((r) => setList(r.skills), (err) => onError(err.message));
  useEffect(() => {
    load();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (body, then) => {
    setBusy(true);
    try {
      const got = await skillAct(body);
      if (got.error) onError(got.error);
      else then?.(got);
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const teach = (body) => act({ act: "start", ...body }, () => onClose());
  const when = (t) => new Date(t * 1000).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

  return (
    <>
      <section>
        <h4>Teach Sara a task</h4>
        <p className="hint">
          Do the task once on your PC while Sara watches, and explain each step: out loud in a call, or in the small box that stays on your screen. If it is a list of links or rows,
          one or two are enough; she then goes through the rest herself and shows you before every save. Your clicks, typing and screen pictures stay on this PC and go to Google's
          Gemini only so she can understand the task. Passwords are never kept.
        </p>
        <div className="add">
          <input value={name} maxLength={80} placeholder="Task name, e.g. GST invoice in Tally" onChange={(e) => setName(e.target.value)} aria-label="Task name" />
          <button type="button" disabled={busy || !name.trim()} onClick={() => teach({ name: name.trim() })}>
            Start teaching
          </button>
        </div>
      </section>
      <section>
        <h4>Tasks she knows</h4>
        {!list ? (
          <p className="hint">Loading</p>
        ) : !list.length ? (
          <p className="hint">Nothing yet. Teach her your first task above.</p>
        ) : (
          <ul className="skills">
            {list.map((s) => (
              <li key={s.id}>
                <button type="button" className="head" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>
                  <strong>{s.title}</strong>
                  <small>
                    {s.steps.length} steps{s.repeat ? ` for ${s.repeat.item}` : ""}{s.app ? ` · ${s.app}` : ""} · {s.times_done ? `done ${s.times_done} time${s.times_done > 1 ? "s" : ""}` : "not done yet"} · learned {when(s.created)}
                  </small>
                </button>
                {open === s.id && (
                  <div className="body">
                    {s.summary && <p>{s.summary}</p>}
                    {s.when && <p className="hint">Ask for it like: {s.when}</p>}
                    {s.repeat && (
                      <p className="hint">
                        Repeats for {s.repeat.item}
                        {s.repeat.where ? `, from ${s.repeat.where}` : ""}. Stops when: {s.repeat.stop || "the list ends"}.
                      </p>
                    )}
                    {s.progress && (
                      <p className="hint">
                        Not finished yet: {s.progress.finished} done{s.progress.skipped ? `, ${s.progress.skipped} left out` : ""}
                        {s.progress.on ? `, stopped at ${s.progress.on}` : ""}. Ask her to go on.
                      </p>
                    )}
                    {s.inputs?.length > 0 && <p className="hint">She asks each time: {s.inputs.map((i) => i.name).join(", ")}</p>}
                    {editing?.id === s.id ? (
                      <>
                        <label className="hint" htmlFor={`steps-${s.id}`}>
                          One step per line
                        </label>
                        <textarea id={`steps-${s.id}`} rows={Math.min(16, s.steps.length + 2)} value={editing.text} onChange={(e) => setEditing({ id: s.id, text: e.target.value })} />
                        <div className="add">
                          <button type="button" className="quiet" onClick={() => setEditing(null)}>
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              act({ act: "edit", id: s.id, steps: editing.text.split("\n").map((l) => l.replace(/^\s*\d+[.)]\s*/, "").trim()).filter(Boolean) }, () => {
                                setEditing(null);
                                load();
                              })
                            }
                          >
                            Save steps
                          </button>
                        </div>
                      </>
                    ) : (
                      <ol className="steps">
                        {s.steps.map((st, i) => (
                          <li key={i}>
                            <b>{i + 1}.</b>
                            {st.picture && <img src={skillPic(s.id, st.picture)} alt={`Step ${i + 1} on the screen`} loading="lazy" />}
                            <span>
                              {st.do}
                              {st.save ? <small> (shows you and asks before saving)</small> : st.careful && <small> (careful step)</small>}
                            </span>
                          </li>
                        ))}
                      </ol>
                    )}
                    {s.rules?.length > 0 && (
                      <>
                        <p className="hint">How she decides, from what you explained:</p>
                        <ul className="rules">
                          {s.rules.map((r) => (
                            <li key={r}>{r}</li>
                          ))}
                        </ul>
                      </>
                    )}
                    {s.tips?.length > 0 && (
                      <p className="hint">
                        {who === "you" ? "Your" : `${who}'s`} tips: {s.tips.join(" · ")}
                      </p>
                    )}
                    {editing?.id !== s.id && (
                      <div className="add">
                        <button type="button" className="quiet" onClick={() => setEditing({ id: s.id, text: s.steps.map((st) => st.do).join("\n") })}>
                          Edit steps
                        </button>
                        <button type="button" className="quiet" disabled={busy} onClick={() => teach({ id: s.id, name: s.title })}>
                          Show her again
                        </button>
                        <button type="button" className="danger" disabled={busy} onClick={() => act({ act: "forget", id: s.id }, load)}>
                          Forget
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

// ── Chhote hisse ──────────────────────────────────────────────────────────

function Switch({ label, hint, on, onChange }) {
  return (
    <label className="option">
      <span>
        {label}
        <small>{hint}</small>
      </span>
      <input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function List({ items, empty, onRemove }) {
  if (!items) return <p className="hint">Loading</p>;
  if (!items.length) return <p className="hint">{empty}</p>;
  return (
    <ul className="items">
      {items.map((x) => (
        <li key={x.id}>
          <span>
            {x.text}
            {x.note && <small>{x.note}</small>}
          </span>
          <button type="button" className="icon" onClick={() => onRemove(x.id)} aria-label={x.remove}>
            <Trash2 size={17} />
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Mitane se pehle ek baar poochho. */
function Sure({ label, yes, onYes, onError }) {
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <button type="button" className="quiet" onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  return (
    <>
      <p>Are you sure? You can't get them back.</p>
      <div className="row">
        <button type="button" className="danger" onClick={() => onYes().catch((err) => onError(err.message))}>
          {yes}
        </button>
        <button type="button" className="quiet" onClick={() => setAsking(false)}>
          No, keep them
        </button>
      </div>
    </>
  );
}
