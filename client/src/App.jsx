import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, CloudSun, Tv, Mic, MicOff, MonitorOff, MonitorUp, RotateCw, Video, VideoOff, Settings as Gear, Square } from "lucide-react";
import { chat, getMind, getState, PAGE, skillAct } from "./api.js";
import Browser, { useBrowser } from "./Browser.jsx";
import Core from "./Core.jsx";
import { identify, knownFaces } from "./faces.js";
import { onWake } from "./media.js";
import Devices from "./Devices.jsx";
import Jobs, { nextJobs } from "./Jobs.jsx";
import Message from "./Message.jsx";
import { MOODS } from "./moods.js";
import { getHud, onLook } from "./look.js";
import Settings from "./Settings.jsx";
import Update, { useUpdate } from "./Update.jsx";
/**
 * Alag file tabhi aaye jab khule. App chalte-chalte naya build ho jaaye (purani file hat jaaye) to crash nahi:
 * ek baar page reload karke nayi file lo (sessionStorage se pakka ki baar-baar reload na ho).
 */
const later = (load) =>
  lazy(() =>
    load().then(
      (m) => (sessionStorage.removeItem("sara-reloaded"), m),
      (err) => {
        if (sessionStorage.getItem("sara-reloaded")) throw err;
        sessionStorage.setItem("sara-reloaded", "1");
        location.reload();
        return new Promise(() => {});
      },
    ),
  );
const Weather = later(() => import("./Weather.jsx")); // bada hai (globe): tabhi aaye jab khule
const NewsTV = later(() => import("./NewsTV.jsx"));
import { useCamera } from "./useCamera.js";
import { useScreen } from "./useScreen.js";
import { useVoice } from "./useVoice.js";
import { useWatch } from "./useWatch.js";
import { HOME } from "./where.js";
import { stayQuiet } from "./voice.js";

const STARTERS = ["Can I tell you about my day?", "Help me plan today", "Make me laugh"];

const STATUS = {
  standby: "Listening. Just talk.",
  listening: "Listening",
  hearing: "I hear you",
  thinking: "Thinking",
  speaking: "Speaking",
};
const MIC_STATUS = {
  asking: "Allow the microphone so I can hear you",
  tap: "Click anywhere once to wake me",
  muted: "Mic is off",
  blocked: "I can't hear you",
  elsewhere: "I'm listening in another tab",
  phone: "On a call on your phone",
};

/** Reminder par do narm ghanti, agar Sara abhi bol nahi sakti. */
function chime() {
  const ctx = new AudioContext();
  [660, 880].forEach((hz, i) => {
    const at = ctx.currentTime + i * 0.28;
    const tone = ctx.createOscillator();
    const vol = ctx.createGain();
    tone.frequency.value = hz;
    vol.gain.setValueAtTime(0.0001, at);
    vol.gain.exponentialRampToValueAtTime(0.2, at + 0.03);
    vol.gain.exponentialRampToValueAtTime(0.0001, at + 0.9);
    tone.connect(vol).connect(ctx.destination);
    tone.start(at);
    tone.stop(at + 1);
  });
  setTimeout(() => ctx.close(), 2000);
}

export default function App() {
  const [mind, setMind] = useState({ userName: "Boss", mood: "calm", because: "", language: "Hinglish", voice: "", selfTalk: true, persona: "assistant" });
  const [messages, setMessages] = useState(null); // null = abhi load ho raha hai
  const [draft, setDraft] = useState("");
  const [reply, setReply] = useState(null); // Sara ka chal raha jawab
  const [error, setError] = useState("");
  const [settings, setSettings] = useState(false);
  const [work, setWork] = useState(""); // likhi hui baat ke liye research ya code chal raha hai
  const [news, setNews] = useState(""); // chhoti si khabar, kuch second ke liye
  const [hud, setHudNow] = useState(getHud);
  useEffect(() => onLook(() => setHudNow(getHud())), []);
  const [wake, setWake] = useState(0); // tray se wapas: HUD phir se ban kar aaye
  useEffect(() => onWake(() => setWake((n) => n + 1)), []);
  const [weather, setWeather] = useState(null); // mausam ki screen: kis jagah ki
  const [tv, setTv] = useState(null); // News TV: kaunsa channel
  const [jobs, setJobs] = useState([]); // research, browser, PC: abhi chal rahe kaam
  const web = useBrowser();
  const [update, hideUpdate] = useUpdate(); // naya version: poori screen
  const abort = useRef(null);
  const scroller = useRef(null);
  const input = useRef(null);
  const captions = useRef(null);
  const stick = useRef(true);

  const add = useCallback((list) => setMessages((m) => [...(m || []), ...list.filter((x) => !m?.some((y) => y.id === x.id))]), []);
  const setUserName = useCallback((userName) => setMind((m) => ({ ...m, userName })), []);
  const [phoneCall, setPhoneCall] = useState(false); // phone par call: PC chup (ek hi Sara)
  const [remoteMic, setRemoteMic] = useState(false); // phone sirf mic, jawab yahin PC par
  const voice = useVoice({ onMessages: add, onUserName: setUserName, onMind: setMind }, phoneCall && Boolean(window.desktop), remoteMic && Boolean(window.desktop));
  const camera = useCamera();
  const screen = useScreen();
  voice.audio.current.grab = camera.grab;
  voice.audio.current.screen = screen.grab;
  // Sara ka "who_is_here": abhi camera mein kaun (saved chehron se), kitne anjaan
  voice.audio.current.faces = async () => {
    if (!camera.on || !camera.video.current) return { camera: false };
    const got = await identify(camera.video.current, 4, userName);
    return got ? { camera: true, known: got.known, strangers: got.strangers, saved: knownFaces().map((f) => f.name) } : { camera: true, known: [], strangers: 0, unclear: true, saved: knownFaces().map((f) => f.name) };
  };
  voice.audio.current.chatting = reply !== null; // likhe hue ka jawab aa raha hai, beech mein mat bolo
  voice.audio.current.selfTalk = mind.selfTalk;
  voice.audio.current.mood = mind.mood;
  voice.audio.current.persona = mind.persona;
  voice.audio.current.voice = mind.voice;
  const active = () => (voice.audio.current.activeAt = performance.now()); // likh raha hai to mat toko
  const { userName } = mind;
  const aiName = mind.aiName || "Sara"; // user ne apni AI ko jo naam diya
  useEffect(() => {
    document.title = aiName;
  }, [aiName]);
  const mood = MOODS[mind.mood] || MOODS.calm;
  const { tell } = voice;
  const say = useCallback((detail, urgent) => tell("saw", detail, { urgent }), [tell]);
  const act = useCallback((kind) => tell(kind, "", { urgent: true, fresh: kind === "left" || kind === "back" }), [tell]);
  const [intruders, setIntruders] = useState(null); // anjaan aadmi ki photo, Vicky ke lautne par
  const [learning, setLearning] = useState(null); // Vicky kaam sikha raha hai: { name, steps, secs }
  const [learnBusy, setLearnBusy] = useState(false);
  const [learn, sees] = useWatch({ camera, name: userName, audio: voice.audio, say, act, mood: mind.mood, onMind: setMind, onIntruders: setIntruders });

  // Laptop lock tha, ab khula: Sara ne kisi anjaan ki wajah se lock kiya tha to bataye.
  const now = useRef();
  now.current = { say, userName };
  useEffect(() => {
    window.desktop?.onDesk?.((state) => {
      const { say, userName } = now.current;
      if (state.learning) return setLearning(state.learning.on ? state.learning : null);
      if (state.endLesson) return now.current.endLesson(state.endLesson); // kaam ke upar wale chhote box ka Done/Cancel
      if (state.locked || !state.byMe) return;
      if (state.byMe === "attention") return say(`${userName} just unlocked the laptop. You had locked it because they were ignoring you; tease them sweetly now that they are back, and talk`, true);
      // Anjaan aadmi ki wajah se lock: PIN se khola, matlab Vicky hi hain. Photo dikhao.
      window.desktop?.guard?.("off");
      window.desktop?.guard?.("list").then((pics) => pics?.length && setIntruders(pics), () => {});
      say(`${userName} just unlocked the laptop again. You had locked it because someone else was at their PC and did not answer you properly. Tell them who it was (a man or a woman), what they did, and that their photo is on the screen`, true);
    });
  }, []);

  useEffect(() => {
    if (!news) return;
    const timer = setTimeout(() => setNews(""), 7000);
    return () => clearTimeout(timer);
  }, [news]);

  /** "Learning" patti ke button: Done (samjho aur skill banao) ya Cancel. */
  const endLesson = async (act) => {
    setLearnBusy(true);
    if (act === "stop") setNews("Understanding what you showed me…");
    try {
      const got = await skillAct({ act });
      if (got.learned) setNews(`Learned: ${got.learned}. See it in Settings, Skills.`);
      else if (got.error) setNews(got.error);
      else if (got.cancelled) setNews("Stopped. Nothing was saved.");
    } catch (err) {
      setNews(err.message);
    } finally {
      setLearnBusy(false);
    }
  };

  now.current.endLesson = endLesson;

  /** Chehra yaad karo; Settings bhi isi ka jawab dikhata hai. */
  const learnFace = async (name) => {
    let said;
    try {
      setNews("Look at the camera for a few seconds.");
      await learn(name);
      said = `Saved ${name}'s face.`;
    } catch (err) {
      said = err.message;
    }
    setNews(said);
    return said;
  };

  const closeWeather = useCallback(() => setWeather(null), []);
  const openWeather = () => {
    setTv(null);
    setWeather({ ...HOME });
  };
  const closeTv = useCallback(() => setTv(null), []);
  const openTv = () => {
    setWeather(null);
    setTv("aajtak");
  };

  // Server ki khabarein (server/events.js).
  const onEvent = useRef();
  onEvent.current = (event) => {
    if (event.from && event.from === PAGE) return;
    if (event.type === "messages") add(event.messages);
    else if (event.type === "mind") setMind((m) => ({ ...m, ...event.mind }));
    else if (event.type === "phone") setPhoneCall(Boolean(event.on));
    else if (event.type === "remote-mic") setRemoteMic(Boolean(event.on));
    else if (event.type === "progress") setJobs((j) => nextJobs(j, event));
    else if (event.type === "remembered") setNews(`I'll remember: ${event.text}`);
    else if (event.type === "face") learnFace(event.name || userName);
    else if (event.type === "weather") {
      setTv(null);
      setWeather(event.place);
    } else if (event.type === "tv") {
      setWeather(null);
      setTv(event.channel || "aajtak");
    } else if (event.type === "close") {
      // "Band karo": Sara ki apni screen (mausam, News TV)
      if (event.what !== "news_tv") setWeather(null);
      if (event.what !== "weather") setTv(null);
    }
    else if (event.type === "mail") {
      setNews(event.title);
      tell("mail", event.text, { urgent: true });
    } else if (event.type === "reminder") {
      add([event.message]);
      if (!tell("remind", event.text, { force: true })) chime();
    }
  };
  useEffect(() => {
    const source = new EventSource("/api/events");
    source.onmessage = (e) => onEvent.current(JSON.parse(e.data));
    return () => source.close();
  }, []);

  useEffect(() => {
    let timer;
    let gone = false;
    const load = async () => {
      try {
        const { messages: saved, phoneCall: onPhone, remoteMic: phoneMic, ...state } = await getState();
        if (gone) return;
        setPhoneCall(Boolean(onPhone));
        setRemoteMic(Boolean(phoneMic));
        setMind(state);
        setMessages(saved);
      } catch {
        if (!gone) timer = setTimeout(load, 1500);
      }
    };
    load();
    return () => {
      gone = true;
      clearTimeout(timer);
    };
  }, []);

  // Kaam beech mein toot jaaye to bhi list mein hamesha ke liye na rahe.
  useEffect(() => {
    if (!jobs.length) return;
    const timer = setInterval(() => setJobs((j) => j.filter((x) => Date.now() - x.at < 200_000)), 20_000);
    return () => clearInterval(timer);
  }, [jobs.length]);

  useEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages, reply, error, voice.live, voice.phase, work, jobs]);

  useEffect(() => {
    captions.current.scrollTop = captions.current.scrollHeight; // lambi baat ka naya hissa dikhe
  }, [voice.captions]);

  const send = async (raw) => {
    const text = raw.trim();
    if (!text || reply !== null || !messages) return;
    active();
    const tempId = `temp-${Date.now()}`;
    const ctrl = new AbortController();
    abort.current = ctrl;
    stick.current = true;
    setDraft("");
    setError("");
    setReply("");
    add([{ id: tempId, role: "user", text, via: "chat" }]);
    let soFar = "";
    const keep = (message) => message && add([message]);
    try {
      await chat(
        { text, image: camera.grab(), screen: screen.grab() },
        (event) => {
          if (event.type === "saved") setMessages((m) => m.map((x) => (x.id === tempId ? event.message : x)));
          else if (event.type === "delta") setReply((soFar += event.text));
          else if (event.type === "user_name") setUserName(event.name);
          else if (event.type === "mind") setMind(event.mind);
          else if (event.type === "quiet") stayQuiet(event.minutes);
          else if (event.type === "work") setWork(event.label);
          else if (event.type === "done") keep(event.message);
          else if (event.type === "error") {
            keep(event.saved);
            setError(event.message);
          }
        },
        ctrl.signal,
      );
      if (ctrl.signal.aborted && soFar.trim())
        keep({ id: `cut-${Date.now()}`, role: "sarha", text: soFar.trim(), via: "chat", at: new Date() });
    } catch (err) {
      setError(err.message);
    } finally {
      setReply(null);
      setWork("");
      active();
      input.current?.focus();
      getMind().then(setMind, () => {});
    }
  };

  const onKey = (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send(draft);
    }
  };

  const hears = voice.mic === "on";
  let mode = hears ? voice.phase : "off";
  if (reply !== null && voice.phase === "standby") mode = "thinking";
  let status = hears ? STATUS[voice.phase] : MIC_STATUS[voice.mic];
  if (hears && voice.work) status = voice.work;
  if (!messages) status = "Starting up";
  // Bolte-bolte chat mein dikhe; khatam hote hi wahi baat save hokar messages mein aa jaati hai.
  const hearing = hears && voice.hearing;
  const doing = work || voice.work;

  return (
    <div className={web.open ? "app browsing" : "app"} style={{ "--accent": mood.color }}>
      <section className="stage" aria-label={aiName}>
        <header>
          <h1>{aiName}</h1>
          <dl>
            <div title={mind.because || undefined}>
              <dt>Mood</dt>
              <dd>{mood.label}</dd>
            </div>
            <div>
              <dt>Language</dt>
              <dd>{mind.language}</dd>
            </div>
          </dl>
        </header>

        {web.open && <Browser now={web} hidden={settings || Boolean(weather) || Boolean(tv) || Boolean(update)} />}
        {weather && (
          <Suspense fallback={null}>
            <Weather place={weather} onClose={closeWeather} />
          </Suspense>
        )}
        {tv && (
          <Suspense fallback={null}>
            <NewsTV channel={tv} onClose={closeTv} />
          </Suspense>
        )}
        <Core mode={mode} color={mood.color} audio={voice.audio} hud={hud} wake={wake} />

        <div className="talk">
          <p className="status" role="status">
            {status}
          </p>
          <div className="captions" ref={captions}>
            {voice.captions.user && <p className="you">{voice.captions.user}</p>}
            {voice.captions.sarha && <p className="her">{voice.captions.sarha}</p>}
            {(news || voice.notice || camera.problem || screen.problem) && (
              <p className="notice" role="alert">
                {news || voice.notice || camera.problem || screen.problem}
              </p>
            )}
          </div>
          <div className="switches">
            <div className="pair">
              {voice.mic === "blocked" ? (
                <button type="button" className="round" onClick={voice.retry} aria-label="Try the mic again" title="Try the mic again">
                  <RotateCw size={22} />
                </button>
              ) : (
                <button type="button" className={voice.mic === "muted" ? "round off" : "round"} onClick={voice.toggle} aria-label={voice.mic === "muted" ? "Turn mic on" : "Turn mic off"} title={voice.mic === "muted" ? "Turn mic on" : "Turn mic off"}>
                  {voice.mic === "muted" ? <MicOff size={22} /> : <Mic size={22} />}
                </button>
              )}
              <Devices onMic={voice.setMic} onSpeaker={voice.toSpeaker} />
            </div>
            <button type="button" className={camera.on ? "round" : "round dim"} onClick={camera.toggle} aria-label={camera.on ? "Turn camera off" : "Turn camera on"} title={camera.on ? "Turn camera off" : "Turn camera on"}>
              {camera.on ? <Video size={22} /> : <VideoOff size={22} />}
            </button>
            <button type="button" className={screen.on ? "round on" : "round dim"} onClick={screen.toggle} aria-label={screen.on ? "Stop showing my screen" : "Show my screen"} title={screen.on ? "Stop showing my screen" : "Show my screen"}>
              {screen.on ? <MonitorOff size={22} /> : <MonitorUp size={22} />}
            </button>
          </div>
        </div>
      </section>

      <main className="chat">
        <header>
          <p>
            Hi, <strong>{userName}</strong>
          </p>
          <div className="head-tools">
          <button type="button" className="icon" onClick={openWeather} aria-label="Weather" title="Weather">
            <CloudSun size={20} />
          </button>
          <button type="button" className="icon" onClick={openTv} aria-label="News TV" title="News TV">
            <Tv size={20} />
          </button>
          <button type="button" className="icon" onClick={() => setSettings(true)} aria-label="Settings" disabled={!messages}>
            <Gear size={20} />
          </button>
          </div>
        </header>
        <div className="eyes">
          <figure hidden={!camera.on}>
            <span className="tag">Camera</span>
            <video ref={camera.video} className="mirror" autoPlay muted playsInline aria-label="Your camera" />
            <figcaption>{sees}</figcaption>
          </figure>
          <figure hidden={!screen.on} className="live">
            <span className="tag">Screen</span>
            <video ref={screen.preview} autoPlay muted playsInline aria-label="Your screen" />
            <figcaption>Sharing your screen</figcaption>
          </figure>
        </div>

        <div
          className="scroll"
          ref={scroller}
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
          }}
        >
          {messages?.length === 0 && reply === null && !voice.live.length && !hearing && (
            <div className="empty">
              <h2>I'm Sara, {userName}.</h2>
              <p>Talk to me out loud, or type here. Any language is fine.</p>
              <div className="starters">
                {STARTERS.map((s) => (
                  <button type="button" key={s} onClick={() => send(s)}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          )}
          {messages?.map((m) => <Message key={m.id} role={m.role} text={m.text} via={m.via} at={m.at} />)}
          {voice.live.map((m, i) => (
            <Message key={`live-${i}`} role={m.role} text={m.text} />
          ))}
          {hearing && (
            <p className="typing mine" aria-label="Hearing you">
              <i /> <i /> <i />
            </p>
          )}
          {reply && <Message role="sarha" text={reply} />}
          <Jobs jobs={jobs} />
          {(reply === "" || (doing && !jobs.length)) && (
            <p className="typing" aria-label={doing || "Sara is thinking"}>
              <i /> <i /> <i /> {doing}
            </p>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </div>

        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            send(draft);
          }}
        >
          <textarea
            ref={input}
            rows={1}
            value={draft}
            placeholder={`Message ${aiName}…`}
            aria-label={`Message ${aiName}`}
            onChange={(e) => {
              active();
              setDraft(e.target.value);
            }}
            onKeyDown={onKey}
            disabled={!messages}
          />
          {reply !== null ? (
            <button type="button" className="send" onClick={() => abort.current?.abort()} aria-label="Stop">
              <Square size={18} fill="currentColor" />
            </button>
          ) : (
            <button className="send" disabled={!draft.trim()} aria-label="Send">
              <ArrowUp size={22} />
            </button>
          )}
        </form>
      </main>

      {settings && (
        <Settings mind={mind} camera={camera} hold={voice.audio} onMind={setMind} onLearnFace={learnFace} onCleared={() => setMessages([])} onClose={() => setSettings(false)} />
      )}

      {update && <Update found={update} onClose={hideUpdate} />}

      {learning && (
        <div className="learning" role="status" aria-live="polite">
          <span className="dot" aria-hidden="true" />
          <div className="what">
            <strong>Learning: {learning.name}</strong>
            <span>
              I'm watching your clicks and typing ({learning.steps} so far). Explain each step out loud, or type it in the small box on your screen. Passwords are never kept. Say "ho gaya" or press Done.
            </span>
          </div>
          <button type="button" className="quiet" disabled={learnBusy} onClick={() => endLesson("cancel")}>
            Cancel
          </button>
          <button type="button" disabled={learnBusy} onClick={() => endLesson("stop")}>
            Done
          </button>
        </div>
      )}

      {intruders && (
        <div className="intruders" role="dialog" aria-label="Someone was at your PC">
          <div className="box">
            <h3>Someone was at your PC</h3>
            <p className="hint">These photos are only on this PC.</p>
            <div className="pics">
              {intruders.map((p) => (
                <figure key={p.at}>
                  <img src={`data:image/jpeg;base64,${p.jpeg}`} alt="Person at your PC" />
                  <figcaption>{new Date(p.at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</figcaption>
                </figure>
              ))}
            </div>
            <div className="add">
              <button type="button" className="quiet" onClick={() => setIntruders(null)}>
                Keep photos
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => {
                  window.desktop?.guard?.("clear");
                  setIntruders(null);
                }}
              >
                Delete photos
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
