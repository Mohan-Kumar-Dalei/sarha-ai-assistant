import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Phone, PhoneOff, SwitchCamera, Video, VideoOff } from "lucide-react";
import { getState } from "./api.js";
import Core from "./Core.jsx";
import Jobs, { nextJobs } from "./Jobs.jsx";
import { getHud } from "./look.js";
import { MOODS } from "./moods.js";
import { useVoice } from "./useVoice.js";
import "./call.css";

// Phone (Sara app) par: sirf call. App khulte hi call nahi lagti; hara button dabane par.
localStorage.setItem("sarha-muted", "1");

const STATUS = {
  standby: "Listening",
  listening: "Listening",
  hearing: "I hear you",
  thinking: "Thinking",
  speaking: "Speaking",
};
const MIC = {
  asking: "Connecting…",
  tap: "Tap once to start",
  muted: "Tap to call Sara",
  blocked: "Allow the microphone for the Sara app",
  elsewhere: "Sara is busy on another screen",
};

/**
 * Phone ka camera: Sara ko nazara dikhao. Peeche wala camera pehle; ghuma kar aage wala.
 * Tasveer kahin save nahi hoti; call ke dauraan har second ek chhoti tasveer Sara (Gemini) ko jaati hai.
 */
function usePhoneCamera() {
  const [facing, setFacing] = useState(null); // null = band, "environment" = peeche, "user" = aage
  const [problem, setProblem] = useState("");
  const video = useRef(null);
  const canvas = useRef(null);

  useEffect(() => {
    if (!facing) return;
    let stream;
    let closed = false;
    const el = video.current;
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { max: 15 } } })
      .then(
        (s) => {
          stream = s;
          if (closed) return s.getTracks().forEach((t) => t.stop());
          el.srcObject = s;
          setProblem("");
        },
        (err) => {
          if (closed) return;
          setProblem(err.name === "NotAllowedError" ? "Allow the camera for the Sara app" : "Couldn't start the camera");
          setFacing(null);
        },
      );
    return () => {
      closed = true;
      stream?.getTracks().forEach((t) => t.stop());
      if (el) el.srcObject = null;
    };
  }, [facing]);

  const grab = useCallback(() => {
    const el = video.current;
    if (!el?.srcObject || el.readyState < 2 || !el.videoWidth) return "";
    const c = (canvas.current ??= document.createElement("canvas"));
    c.width = 640;
    c.height = Math.round((640 * el.videoHeight) / el.videoWidth);
    c.getContext("2d").drawImage(el, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.7).split(",")[1];
  }, []);

  const toggle = useCallback(() => setFacing((f) => (f ? null : "environment")), []);
  const flip = useCallback(() => setFacing((f) => (f === "user" ? "environment" : "user")), []);
  return { on: Boolean(facing), facing, problem, video, grab, toggle, flip };
}

/**
 * "Answer on PC": phone sirf mic hai. Awaaz 16 kHz ke tukdon mein (mic-worklet.js) server se PC ki Sara tak jaati hai;
 * Sara PC ke speaker se bolti hai. Tukda: [level float32][voiced u8][3 khaali][PCM].
 */
function usePhoneMic(audio) {
  const [state, setState] = useState("off"); // off | asking | on | blocked
  const [voiced, setVoiced] = useState(false);
  const parts = useRef(null);

  const stop = useCallback(() => {
    const p = parts.current;
    parts.current = null;
    if (p) {
      p.ws.onclose = null;
      p.ws.close();
      p.stream?.getTracks().forEach((t) => t.stop());
      p.ctx?.close();
    }
    audio.level = 0;
    audio.bands.fill(0);
    setVoiced(false);
    setState("off");
  }, [audio]);

  const start = useCallback(async () => {
    setState("asking");
    const p = { ws: null, stream: null, ctx: null };
    parts.current = p;
    try {
      p.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: false, autoGainControl: true, channelCount: 1 } });
      p.ctx = new AudioContext({ sampleRate: 16000 });
      await p.ctx.audioWorklet.addModule("/mic-worklet.js");
    } catch {
      if (parts.current === p) {
        stop();
        setState("blocked");
      }
      return;
    }
    if (parts.current !== p) return;
    p.ws = new WebSocket(`wss://${location.host}/api/remote-mic`);
    p.ws.binaryType = "arraybuffer";
    p.ws.onclose = () => parts.current === p && stop();
    const node = new AudioWorkletNode(p.ctx, "mic");
    p.ctx.createMediaStreamSource(p.stream).connect(node);
    let was = false;
    node.port.onmessage = ({ data }) => {
      audio.level = Math.min(1, data.level * 6);
      for (let i = 0; i < audio.bands.length; i++) audio.bands[i] = audio.level * (0.6 + 0.4 * Math.sin(i + performance.now() / 120));
      if (data.voiced !== was) setVoiced((was = data.voiced));
      if (p.ws.readyState !== WebSocket.OPEN) return;
      const out = new Uint8Array(8 + data.pcm.byteLength);
      const head = new DataView(out.buffer);
      head.setFloat32(0, data.level, true);
      head.setUint8(4, data.voiced ? 1 : 0);
      out.set(new Uint8Array(data.pcm), 8);
      p.ws.send(out.buffer);
    };
    p.ws.onopen = () => setState("on");
    p.ctx.resume();
  }, [audio, stop]);

  useEffect(() => stop, [stop]);
  return { state, on: state !== "off" && state !== "blocked", voiced, start, stop };
}

const WHERE = "sarha-answer-on";

// Phone app 1.3 se khud update hoti hai (phone/.../Updater.java); purani app mein ye button kuch nahi karta.
const [, major, minor] = navigator.userAgent.match(/SarhaPhone\/(\d+)\.(\d+)/) || [];
const canUpdate = Number(major) > 1 || (Number(major) === 1 && Number(minor) >= 3);

const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/** Phone ki call screen: wahi Sara (wahi yaad, wahi chat, wahi kaam) jo PC par hai. */
export default function CallApp() {
  const [mind, setMind] = useState({ userName: "", mood: "calm", persona: "assistant", selfTalk: true, voice: "" });
  const [messages, setMessages] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [online, setOnline] = useState(true);
  const [since, setSince] = useState(0);
  const [, tick] = useState(0);

  const add = useCallback((list) => setMessages((m) => [...m, ...list.filter((x) => !m.some((y) => y.id === x.id))].slice(-20)), []);
  const setUserName = useCallback((userName) => setMind((m) => ({ ...m, userName })), []);
  const voice = useVoice({ onMessages: add, onUserName: setUserName, onMind: setMind });
  const camera = usePhoneCamera();
  const a = voice.audio.current;
  a.grab = camera.on ? camera.grab : null;
  a.selfTalk = mind.selfTalk;
  a.mood = mind.mood;
  a.persona = mind.persona;
  a.voice = mind.voice;

  const pcMic = usePhoneMic(a);
  const [where, setWhere] = useState(() => localStorage.getItem(WHERE) || "phone"); // jawab kahan: phone ya PC
  const pick = (w) => {
    localStorage.setItem(WHERE, w);
    setWhere(w);
  };
  const calling = voice.mic !== "muted" || pcMic.on;
  const live = voice.mic === "on" || pcMic.state === "on";
  const call = () => (where === "pc" ? pcMic.start() : voice.toggle());
  const hangUp = () => (pcMic.on ? pcMic.stop() : voice.toggle());

  useEffect(() => {
    let timer;
    const load = () =>
      getState().then(
        ({ messages: saved, phoneCall, ...state }) => {
          setMind((m) => ({ ...m, ...state }));
          setMessages(saved.slice(-20));
          setOnline(true);
        },
        () => {
          setOnline(false);
          timer = setTimeout(load, 3000);
        },
      );
    load();
    return () => clearTimeout(timer);
  }, []);

  // Server ki khabarein: PC par hui baatein, mood, chal rahe kaam.
  const onEvent = useRef();
  onEvent.current = (event) => {
    if (event.type === "messages") add(event.messages);
    else if (event.type === "mind") setMind((m) => ({ ...m, ...event.mind }));
    else if (event.type === "progress") setJobs((j) => nextJobs(j, event));
    else if (event.type === "mail") voice.tell("mail", event.text, { urgent: true });
    else if (event.type === "reminder") {
      add([event.message]);
      voice.tell("remind", event.text, { force: true });
    }
  };
  useEffect(() => {
    const source = new EventSource("/api/events");
    source.onmessage = (e) => onEvent.current(JSON.parse(e.data));
    source.onopen = () => setOnline(true);
    source.onerror = () => setOnline(false);
    return () => source.close();
  }, []);

  useEffect(() => {
    if (!jobs.length) return;
    const timer = setInterval(() => setJobs((j) => j.filter((x) => Date.now() - x.at < 200_000)), 20_000);
    return () => clearInterval(timer);
  }, [jobs.length]);

  useEffect(() => {
    if (!live) return setSince(0);
    setSince(Date.now());
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [live]);

  const mood = MOODS[mind.mood] || MOODS.calm;
  let status = live ? voice.work || STATUS[voice.phase] || "Listening" : MIC[voice.mic] || "";
  if (pcMic.on) status = pcMic.state === "on" ? (pcMic.voiced ? "I hear you · Sara answers on your PC" : "Talk · Sara answers on your PC") : "Connecting…";
  else if (pcMic.state === "blocked") status = "Allow the microphone for the Sara app";
  if (!online) status = "Can't reach Sara. Is your PC on?";

  const last = messages.slice(-2);
  const caption = voice.captions.user || voice.captions.sarha;

  return (
    <main className={calling ? "call on" : "call"} style={{ "--accent": mood.color }}>
      <header>
        <span className={online ? "dot" : "dot off"} aria-hidden="true" />
        <span>{online ? "Connected to your PC" : "Offline"}</span>
        <span className="mood">{mood.label}</span>
        {canUpdate && !calling && (
          <a className="update" href="sara-app://update" aria-label="Check for app update">
            <Download size={18} />
          </a>
        )}
      </header>

      <section className="who" aria-label={mind.aiName || "Sara"}>
        <figure className="view" hidden={!camera.on}>
          <video ref={camera.video} className={camera.facing === "user" ? "mirror" : undefined} poster="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7" autoPlay muted playsInline aria-label="Your camera" />
          <figcaption>{live ? `${mind.aiName || "Sara"} can see this` : `Call ${mind.aiName || "Sara"} to show her`}</figcaption>
        </figure>
        {!camera.on && <Core mode={pcMic.on ? (pcMic.voiced ? "hearing" : "listening") : live ? voice.phase : "off"} color={mood.color} audio={voice.audio} hud={getHud()} className="core call-core" />}
        <h1>{mind.aiName || "Sara"}</h1>
        <p className="state" role="status">
          {status}
          {live && since > 0 && <span className="time"> · {clock(Math.floor((Date.now() - since) / 1000))}</span>}
        </p>
        {(voice.notice || camera.problem) && <p className="notice">{camera.problem || voice.notice}</p>}
      </section>

      <section className="said" aria-label="Conversation" aria-live="polite">
        {caption ? (
          <>
            {voice.captions.user && <p className="you">{voice.captions.user}</p>}
            {voice.captions.sarha && <p className="her">{voice.captions.sarha}</p>}
          </>
        ) : (
          last.map((m) => (
            <p key={m.id} className={m.role === "user" ? "you" : "her"}>
              {m.text}
            </p>
          ))
        )}
      </section>

      {jobs.length > 0 && (
        <section className="work" aria-label="What Sara is doing">
          <Jobs jobs={jobs} />
        </section>
      )}

      <div className="where" role="radiogroup" aria-label="Where Sara answers">
        <span>Sara answers on</span>
        {[
          ["phone", "Phone"],
          ["pc", "PC"],
        ].map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={where === id} className={where === id ? "lit" : undefined} disabled={calling} onClick={() => pick(id)}>
            {label}
          </button>
        ))}
      </div>

      <footer>
        <div className="side">
          <button type="button" className={camera.on ? "small lit" : "small"} onClick={camera.toggle} disabled={where === "pc"} aria-label={camera.on ? "Turn camera off" : "Show Sara with the camera"}>
            {camera.on ? <Video size={24} /> : <VideoOff size={24} />}
          </button>
          <small>Camera</small>
        </div>
        <div className="main">
        {calling ? (
          <button type="button" className="hang" onClick={hangUp} aria-label="End call">
            <PhoneOff size={30} />
          </button>
        ) : (
          <button type="button" className="dial" onClick={call} disabled={!online} aria-label="Call Sara">
            <Phone size={30} />
          </button>
        )}
        <small>{calling ? "End call" : "Call"}</small>
        </div>
        <div className="side">
          <button type="button" className="small" onClick={camera.flip} disabled={!camera.on} aria-label="Switch camera">
            <SwitchCamera size={24} />
          </button>
          <small>Flip</small>
        </div>
      </footer>
    </main>
  );
}
