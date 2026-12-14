/**
 * Sara ke kaan aur awaaz. Page khulte hi sunna shuru, koi button nahi.
 *
 * Khaali waqt mein awaaz sirf isi PC par jaanchi jaati hai (mic-worklet.js). Koi bole
 * tabhi Google se line judti hai, aur 30 second chuppi ke baad chhoot jaati hai,
 * taaki bill na badhe. Line judne tak ki baat pending mein rakhte hain, kuch chhootta nahi.
 */
import { createEchoGate } from "./echo.js";
import { asleep, duck, onMedia, playing as mediaPlaying, wakeWindow } from "./media.js";
import { findLiveMic, hearsAnything } from "./micCheck.js";
import { VOICES } from "./voices.js";

export const BANDS = 32;
export const NO_CAPTIONS = { user: "", sarha: "" };

const SLEEP_MS = 30_000;
const FRAME_MS = 1000; // camera ya screen chalu ho to itni der mein ek tasveer (Google ki had bhi yahi hai)
// User chup ho to kitni der baad Sara khud bole; phir user ke bolne tak chup.
const NUDGES = [
  ["open", 5_000, 7_000],
  ["quiet", 22_000, 50_000],
  ["again", 80_000, 180_000],
  ["last", 300_000, 500_000],
  ["lock", 300_000, 420_000], // phir bhi jawab nahi aur PC chala rahe hain: companion Sara PC lock karke baat karwati hai (ai/call.py)
];
const between = ([, from, to]) => from + Math.random() * (to - from); // har baar alag, ghadi jaisa na lage
const QUIET_UNTIL = "sarha-quiet-until";
let greeted = false; // app khulne par ek hi baar
let switched = ""; // mic khud badla: dobara khulne par user ko batana hai

const tone = (mood) => (["angry", "crying"].includes(mood) ? mood : "");
const LOUD = { angry: 1.3, crying: 1.1 };
const HARSH = { angry: -5, crying: -6 }; // "s" aur "ch" kaan mein na chubhein (dB)
// Rote hue: awaaz kaanpti hai (do alag raftaar ki lehar, taaki machine jaisi na lage) aur thodi thartharati hai.
const SHAKE = { wobble: [0.00035, 0.0002], trem: 0.18 };
const QUIET_GAP = 0.28; // itni der chup ho to wahan siskari aa sakti hai (second)

/** User ne kaha "chup raho": itne minute khud se mat bolna. */
export const stayQuiet = (minutes) => localStorage.setItem(QUIET_UNTIL, String(Date.now() + minutes * 60_000));

const PREROLL = 45; // x 40 ms: bolna pehchaanne se pehle ki awaaz
const IN_APP = navigator.userAgent.includes("Electron");
const MIC_HELP = {
  NotAllowedError: IN_APP
    ? "Windows is blocking the mic. Open Windows Settings, Privacy & security, Microphone, let desktop apps use it, then press Try again."
    : "Your mic is blocked. Click the icon to the left of the address bar, allow the microphone, then press Try again.",
  NotFoundError: "No mic found. Plug in a headset or mic, then press Try again.",
  NotReadableError: "Another app is using your mic. Close it, then press Try again.",
};

/**
 * on: { audio, state, messages, userName, mind, reopen }
 * on.audio mein: grab() camera ki tasveer, screen() screen ki, selfTalk khud bolne ki ijaazat,
 * activeAt aakhri baar kab likha, heardAt kab bola, ready = abhi khud bol sakti hai.
 */
const mic = () => localStorage.getItem("sarha-mic") || "default";

const MODE_HELLO = {
  companion:
    "You are their companion again, and a little while ago they had swapped you for the professional Sara. Scold them first, playfully and a bit hurt, like a real girlfriend: ask why they switched you to that professional one, whether you weren't good enough, whether they liked her more, and that you felt replaced. Make them say sorry in a cute way. Then melt and say you missed them. Two or three short lines, teasing, never bitter.",
  professional: "You are now the calm professional assistant. Greet them politely and say you are ready for work.",
};

export function createVoice(on) {
  let closed = false;
  let stream;
  let ear = null; // phone mic ki line (openRemote)
  let micCtx;
  let outCtx;
  let speaker; // Sara ki awaaz yahan bajti hai
  let volume; // gusse mein oonchi
  let soften;
  let shake = null; // kaanpne ki gehraai badalne wale knob
  let tears = null; // Sara ki apni awaaz mein siskiyan: { sob: [], gasp: [] }
  let tearsFor = "";
  let gaspAt = -Infinity;
  let still = 0; // kitne sample se chup (tukdon ke paar bhi)
  let spoken = 0; // is baat mein ab tak kitne sample
  let cushion = 0.3; // itne second ki awaaz jama karke bajana shuru
  let midway = false; // Sara ki baat abhi poori nahi aayi
  const gate = createEchoGate(() => Boolean(on.remote)); // phone-mic ho to goonj der se aati hai
  let link = null; // Google se judi line
  // Gaana/TV baj raha hai: Sara ko batao, taaki wo sirf naam sunkar jawab de.
  const tellMedia = (l = link) => l?.ready && opened(l) && l.ws.send(JSON.stringify({ type: "media", playing: mediaPlaying(), asleep: asleep() }));
  let wasAsleep = false;
  onMedia(() => {
    // Abhi so gayi: chalu line chhod do, agli line aaram wali yaad ke saath khulegi.
    if (asleep() && !wasAsleep && link && !playing.size) letGo(0);
    wasAsleep = asleep();
    tellMedia();
  });
  let phase = "standby"; // standby | hearing | listening | thinking | speaking
  let waiting = false; // user bol chuka, jawab baaki
  let lastActive = 0;
  let retryAt = 0;
  let nextAt = 0;
  let quietFrom = performance.now(); // tab se koi nahi bola
  let typedAt = on.audio.activeAt;
  let nudges = greeted ? 1 : 0;
  let nudgeIn = between(NUDGES[nudges]);
  let soon = null; // { kind, detail, until }: mauka milte hi bolna hai
  let saidAt = -Infinity; // camera dekh kar aakhri baar kab boli
  let unanswered = 0;
  let hearing = 0; // user bol raha hai par likhit roop abhi nahi aaya: aakhri baar kab suna
  let wasHearing = false;
  let working = false; // research ya code chal raha hai
  let stale = false;
  const ring = [];
  const recent = [];
  const playing = new Set();
  const lock = new AbortController();
  let unlock = () => {};

  const setPhase = (next) => {
    if (phase !== next) on.state({ phase: (phase = next) });
  };

  // ── Sara ki awaaz ────────────────────────────────────────────────

  /** Siskiyan (public/cry): Sara ki chuni hui awaaz ki. */
  function cryReady() {
    const who = on.audio.voice || VOICES[0].id;
    if (tearsFor === who || !outCtx) return;
    tearsFor = who;
    tears = null;
    const load = (file) => fetch(`/cry/${who}/${file}`).then((r) => r.arrayBuffer()).then((b) => outCtx.decodeAudioData(b));
    fetch("/cry/index.json")
      .then((r) => r.json())
      .then(async (all) => {
        const set = all[who];
        if (!set) return;
        const got = { sob: await Promise.all(set.sob.map(load)), gasp: await Promise.all(set.gasp.map(load)) };
        if (tearsFor === who) tears = got;
      })
      .catch(() => (tearsFor = ""));
  }

  const any = (list) => list[Math.floor(Math.random() * list.length)];

  /** Baat mein chuppi kahan poori hui (is tukde ka sample number), siskari ke liye. Na mile to -1. Tukde chhote aate hain, isliye ginti beech mein nahi tootti. */
  function quietAt(ch) {
    const step = 480; // 20 ms
    let found = -1;
    for (let i = 0; i + step <= ch.length; i += step) {
      let sum = 0;
      for (let k = i; k < i + step; k++) sum += ch[k] * ch[k];
      still = Math.sqrt(sum / step) < 0.015 ? still + step : 0;
      spoken += step;
      if (found < 0 && still >= QUIET_GAP * 24000 && spoken > 24000 * 0.6) {
        found = i + step;
        still = 0;
      }
    }
    return found;
  }

  function piece(ch, from, to = ch.length) {
    const clip = outCtx.createBuffer(1, to - from, 24000);
    clip.copyToChannel(ch.subarray(from, to), 0);
    return clip;
  }

  /** Timeline par agla tukda. keep < 1: agla tukda thoda pehle shuru ho (siskari ke baad). */
  function queue(clip, keep = 1) {
    const src = outCtx.createBufferSource();
    src.buffer = clip;
    src.connect(speaker);
    src.start(nextAt);
    nextAt += clip.duration * keep;
    playing.add(src);
    src.onended = () => {
      playing.delete(src);
      lastActive = performance.now();
    };
  }

  function trembling(on, at) {
    if (!shake) return;
    shake.a.gain.setValueAtTime(on ? SHAKE.wobble[0] : 0, at);
    shake.b.gain.setValueAtTime(on ? SHAKE.wobble[1] : 0, at);
    shake.t.gain.setValueAtTime(on ? SHAKE.trem : 0, at);
  }

  function play(buffer) {
    const pcm = new Int16Array(buffer);
    if (!pcm.length) return;
    const clip = outCtx.createBuffer(1, pcm.length, 24000);
    const ch = clip.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) ch[i] = pcm[i] / 0x8000;
    const crying = on.audio.mood === "crying";
    if (crying) cryReady();
    const now = outCtx.currentTime;
    if (nextAt < now) {
      // Beech baat mein khaali pad gaya, yaani net dheema hai: aage se thoda zyada jama karo.
      if (midway && now - nextAt < 0.8) cushion = Math.min(0.7, cushion + 0.15);
      nextAt = now + cushion;
      // Baat ke beech awaaz oonchi-neechi na ho, sirf shuru mein.
      volume.gain.cancelScheduledValues(now);
      volume.gain.setValueAtTime(0, nextAt - 0.01);
      volume.gain.linearRampToValueAtTime(LOUD[on.audio.mood] ?? 1, nextAt + 0.01);
      soften.gain.setValueAtTime(HARSH[on.audio.mood] ?? 0, nextAt - 0.01);
      trembling(crying, nextAt);
      still = spoken = 0;
      if (crying && tears && Math.random() < 0.85) queue(any(tears.sob), 0.9); // bolne se pehle sisakna
    }
    midway = true;
    const at = crying ? quietAt(ch) : -1;
    const gap = at > 0 && tears && nextAt - gaspAt > 2.5 && Math.random() < 0.6 ? at : -1;
    if (gap < 0) return queue(clip);
    queue(piece(ch, 0, gap));
    gaspAt = nextAt;
    queue(any(tears.gasp)); // baat ke beech saans atakti hai
    if (gap < ch.length) queue(piece(ch, gap));
  }

  function hush() {
    const now = outCtx?.currentTime ?? 0;
    if (playing.size) {
      volume.gain.cancelScheduledValues(now);
      volume.gain.setTargetAtTime(0, now, 0.02); // khat se nahi, dheere se chup
    }
    for (const src of playing) src.stop(now + 0.1);
    playing.clear();
    nextAt = 0;
    midway = false;
  }

  // ── Google ki line ────────────────────────────────────────────────

  const opened = (l) => l?.ready && l.ws.readyState === WebSocket.OPEN;

  /** User chup hai: Sara khud baat shuru kare. */
  function nudge() {
    const [kind] = NUDGES[nudges++];
    if (nudges < NUDGES.length) nudgeIn = between(NUDGES[nudges]);
    speakUp({ kind });
  }

  function speakUp(note) {
    greeted = true;
    nudges = Math.max(1, nudges);
    quietFrom = performance.now();
    if (!link) wake();
    if (opened(link)) sendNudge(link, note);
    else link.note = note;
  }

  function sendNudge(l, { kind, detail }) {
    look(l, "camera");
    look(l, "screen");
    l.ws.send(JSON.stringify({ type: "nudge", kind, detail }));
    lastActive = performance.now();
  }

  const mayTalk = () => !asleep() && on.audio.selfTalk && Date.now() > Number(localStorage.getItem(QUIET_UNTIL) || 0);

  /** Kuch dikha ya reminder aaya: mauka milte hi Sara bole. force = chup rehne ko kaha ho tab bhi. */
  function tell(kind, detail, { force = false, urgent = false, fresh = false } = {}) {
    const now = performance.now();
    if (closed || !outCtx || outCtx.state !== "running") return false;
    if (!force) {
      // urgent (aaya, gaya, utha): turant. Baaki baatein, jawab na mile to dheere-dheere kam.
      const rest = urgent ? 2_500 : unanswered < 5 ? 6_000 : unanswered < 10 ? 40_000 : 240_000;
      if (!mayTalk() || on.audio.hold || (soon && !urgent) || now - saidAt < rest || now - on.audio.activeAt < 2_500) return false;
      if (!urgent) unanswered++;
    }
    if (fresh && link) stale = true; // naye mood ki awaaz nayi line par
    soon = { kind, detail, until: now + (force ? 120_000 : urgent ? 20_000 : 10_000) };
    return true;
  }

  /** Camera ya screen chalu ho to abhi ki tasveer bhejo. */
  function look(l, from) {
    l.lookedAt = performance.now();
    const jpeg = from === "screen" ? on.audio.screen?.() : on.audio.grab?.();
    if (jpeg) l.ws.send(JSON.stringify({ type: "frame", from, jpeg }));
    return Boolean(jpeg);
  }

  // Dono chalu hon to baari-baari.
  let eye = 0;
  const glance = (l) => look(l, ["camera", "screen"][eye++ % 2]);

  function wake() {
    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/call${asleep() ? "?asleep=1" : ""}`);
    ws.binaryType = "arraybuffer";
    const mine = { ws, ready: false, pending: ring.splice(0), lookedAt: 0, note: null, tone: tone(on.audio.mood) };
    link = mine;
    stale = false;
    working = false;
    waiting = false;
    lastActive = performance.now();
    on.state({ notice: "", captions: NO_CAPTIONS });

    ws.onmessage = ({ data }) => {
      const event = typeof data === "string" ? JSON.parse(data) : null;
      // Line chhootne ke baad bhi aakhri baatein chat mein dikhni chahiye.
      if (event?.type === "messages") {
        waiting = false;
        midway = false;
        if (link === mine || !link) on.state({ live: [] });
        return on.messages(event.messages);
      }
      if (event?.type === "mind") {
        // Baat mein roop badla: purana roop apni baat poori kare, phir naya roop nayi line par khud mile.
        const was = on.audio.persona;
        if (event.mind.persona && was && event.mind.persona !== was) {
          on.audio.persona = event.mind.persona;
          tell("mode", event.mind.persona === "girlfriend" ? MODE_HELLO.companion : MODE_HELLO.professional, { force: true, fresh: true });
        }
        // Gussa ya rona shuru/khatam: agli baat nayi line par, taaki awaaz bhi badle.
        if (link === mine && tone(event.mind.mood) !== mine.tone) stale = true;
        return on.mind(event.mind);
      }
      if (event?.type === "user_name") return on.userName(event.name);
      if (event?.type === "ended") ws.close();
      if (link !== mine) return;
      lastActive = performance.now();
      if (!event) {
        waiting = false;
        return play(data);
      }
      switch (event.type) {
        case "faces?": // Sara ne poochha "saamne kaun hai": camera se chehra pehchaan kar jawab
          Promise.resolve(on.audio.faces?.())
            .catch(() => null)
            .then((got) => opened(mine) && ws.send(JSON.stringify({ type: "faces", id: event.id, ...(got ?? { camera: false }) })));
          break;
        case "ready":
          mine.ready = true;
          tellMedia(mine);
          look(mine, "camera");
          look(mine, "screen");
          for (const pcm of mine.pending.splice(0)) ws.send(pcm);
          look(mine, "camera");
          look(mine, "screen");
          if (mine.note) sendNudge(mine, mine.note);
          mine.note = null;
          break;
        case "work":
          working = Boolean(event.label);
          on.state({ work: event.label });
          break;
        case "named": // user ne gaane ke beech "Sara" kaha: gaana dheema, taaki baaki baat saaf aaye
          duck(9000);
          if (asleep()) wakeWindow();
          break;
        case "quiet":
          stayQuiet(event.minutes);
          break;
        case "reconnecting":
          mine.ready = false;
          break;
        case "caption":
          if (event.role === "user") {
            hearing = 0;
            waiting = true;
            greeted = true;
            nudges = 1; // bola: ab phir se ginti
            unanswered = 0;
            nudgeIn = between(NUDGES[1]);
            on.audio.heardAt = performance.now();
          }
          on.state((s) => ({
            live: [...(s.live.at(-1)?.role === event.role ? s.live.slice(0, -1) : s.live), { role: event.role, text: event.text }],
            captions: event.role === "user" ? { user: event.text, sarha: "" } : { ...s.captions, sarha: event.text },
          }));
          break;
        case "interrupted":
          hush();
          break;
        case "ended":
          letGo(0);
          break;
        case "error":
          letGo(15_000, event.message);
          break;
      }
    };
    ws.onclose = () => link === mine && letGo(4000);
  }

  /** Line chhodo; wait itni der tak dobara mat jodo. */
  function letGo(wait, notice = "") {
    if (!link) return;
    const { ws } = link;
    link = null;
    midway = false;
    waiting = false;
    working = false;
    retryAt = performance.now() + wait;
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "end" }));
      setTimeout(() => ws.close(), 5000);
    } else {
      ws.close();
    }
    on.state({ captions: NO_CAPTIONS, work: "", ...(notice && { notice }) });
    setTimeout(() => !link && !closed && on.state({ live: [] }), 1500);
  }

  // ── Mic ───────────────────────────────────────────────────────────

  let micLevel = 0;

  const wave = new Float32Array(512);
  function playedLevel() {
    if (!playing.size) return 0;
    speaker.getFloatTimeDomainData(wave);
    let sum = 0;
    for (const v of wave) sum += v * v;
    return Math.sqrt(sum / wave.length) * volume.gain.value;
  }

  const bed = []; // mic ki aam awaaz (gaana/shor), pichhle kuch second
  const nearby = []; // in tukdon mein koi paas se bola?
  let nearSentAt = 0;
  function onFrame({ pcm, level, voiced }) {
    if (closed) return;
    const now = performance.now();
    const pieces = gate.pass({ pcm, level, voiced }, playedLevel(), playing.size > 0, now);
    if (on.audio.hold || gate.echo(now)) voiced = false; // Settings khuli hai, ya ye Sara ki hi goonj hai
    micLevel = Math.min(1, level * 6);
    if (playing.size) duck(1500); // Sara bol rahi hai: gaana dheema
    // Vicky bol raha hai: mic ke paas ki awaaz gaane se kaafi tez hoti hai. Bolna shuru hote hi gaana dheema, taaki Sara saaf sune.
    bed.push(level);
    if (bed.length > 75) bed.shift(); // ~3 second
    const usual = [...bed].sort((a, b) => a - b)[Math.floor(bed.length * 0.6)] ?? 0;
    nearby.push(voiced && level > Math.max(0.012, usual * 1.8));
    if (nearby.length > 10) nearby.shift();
    if (!playing.size && nearby.filter(Boolean).length >= 4) {
      duck(3500, 0.45); // thoda hi: shayad Sara se nahi, kisi aur se baat ho rahi hai. Naam liya to "named" poora dheema karta hai.
      // Gaane ke beech paas se koi bola: Sara ko batao, taaki bina naam ki farmaish ("zara skip karo") bhi sune
      if (mediaPlaying() && link && opened(link) && now - nearSentAt > 1000) {
        nearSentAt = now;
        link.ws.send(JSON.stringify({ type: "near" }));
      }
    }
    recent.push(voiced);
    if (recent.length > 15) recent.shift();
    const talking = recent.filter(Boolean).length >= 5;

    // Kisi aur ki baat suni aur Sara chup rahi: jawab ka intezaar chhodo.
    if (waiting && !talking && !playing.size && now - on.audio.heardAt > 9000) waiting = false;

    if (link) {
      if (talking) lastActive = now;
      if (!on.audio.hold) {
        if (opened(link)) for (const p of pieces) link.ws.send(p);
        else if (link.pending.length < 400) link.pending.push(...pieces);
      }
      if (opened(link) && now - link.lookedAt > FRAME_MS && !glance(link)) glance(link);
      if (link.ready && !playing.size && !working && now - lastActive > SLEEP_MS) letGo(0);
    } else {
      ring.push(...pieces);
      while (ring.length > PREROLL) ring.shift();
      if (talking && now > retryAt && !playing.size) wake();
    }

    if (on.audio.activeAt !== typedAt) {
      typedAt = on.audio.activeAt;
      quietFrom = now;
      nudges = 1;
      unanswered = 0;
      greeted = true;
      stale = Boolean(link);
    }
    // Likh kar jo baat hui wo khuli line ko pata nahi; chhod do, agli baar sab yaad rahega.
    if (stale && link && !talking && !waiting && !playing.size && !working) letGo(0);
    const busy = talking || waiting || working || on.audio.chatting || playing.size || on.audio.hold || outCtx.state !== "running";
    on.audio.ready = !busy && mayTalk();
    if (soon && now > soon.until) soon = null;
    if (busy) quietFrom = now;
    else if (soon && now > retryAt && !(stale && link)) {
      const note = soon;
      soon = null;
      saidAt = now;
      speakUp(note);
    } else if (mayTalk() && !on.audio.alone && nudges < NUDGES.length && now - quietFrom > nudgeIn && now > retryAt) nudge();

    // Bolte hi chat mein "..." dikhe, jab tak likhit roop na aaye.
    if (talking && link && !playing.size) hearing = now;
    else if (now - hearing > 6000) hearing = 0;
    if (Boolean(hearing) !== wasHearing) on.state({ hearing: (wasHearing = Boolean(hearing)) });

    if (playing.size) setPhase("speaking");
    else if (!link) setPhase("standby");
    else if (talking) setPhase("hearing");
    else setPhase(waiting ? "thinking" : "listening");
  }

  // ── Awaaz ki lehar, sirf dikhane ke liye ──────────────────────────

  function startMeter(micSide, outSide) {
    const bins = new Uint8Array(outSide.frequencyBinCount);
    const tick = () => {
      if (closed) return;
      const side = playing.size ? outSide : micSide;
      side.getByteFrequencyData(bins);
      const hz = side.context.sampleRate / side.fftSize;
      let sum = 0;
      for (let i = 0; i < BANDS; i++) {
        const v = bins[Math.round((90 * 40 ** (i / (BANDS - 1))) / hz)] / 255;
        on.audio.bands[i] = v;
        sum += v;
      }
      on.audio.level = playing.size ? Math.min(1, (sum / BANDS) * 1.8) : micLevel;
      requestAnimationFrame(tick);
    };
    tick();
  }

  // ── Shuru aur band ────────────────────────────────────────────────

  const resume = () => {
    micCtx?.resume();
    outCtx?.resume();
  };

  async function open() {
    on.state({ mic: "asking", phase: "standby", notice: "", captions: NO_CAPTIONS, live: [], work: "", hearing: false });

    // Do tab khule hon to bhi ek hi sune, warna do-do Sara bolengi.
    const slow = setTimeout(() => on.state({ mic: "elsewhere" }), 500);
    await new Promise((got) => {
      navigator.locks
        .request("sarha-voice", { signal: lock.signal }, () => {
          got();
          return new Promise((done) => (unlock = done));
        })
        .catch(() => {});
    });
    clearTimeout(slow);
    if (closed) return unlock();
    on.state({ mic: "asking" });
    if (on.remote) return openRemote();

    try {
      const got = await navigator.mediaDevices.getUserMedia({
        // noiseSuppression band: warna wo khansi aur naak ki awaaz bhi mita deta hai.
        audio: { ...(mic() !== "default" && { deviceId: { ideal: mic() } }), echoCancellation: true, noiseSuppression: false, autoGainControl: true, channelCount: 1 },
      });
      if (closed) return got.getTracks().forEach((t) => t.stop());
      stream = got;
      micCtx = new AudioContext({ sampleRate: 16000 });
      outCtx = makeOut();
      await toSpeaker(localStorage.getItem("sarha-speaker"));
      await micCtx.audioWorklet.addModule("/mic-worklet.js");
      if (closed) return;
    } catch (err) {
      if (closed) return;
      unlock();
      on.state({ mic: "blocked", notice: MIC_HELP[err.name] || "Couldn't start your mic. Press Try again." });
      return;
    }

    buildSpeaker();
    const micSide = micCtx.createAnalyser();
    micSide.fftSize = 512;
    const source = micCtx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(micCtx, "mic");
    source.connect(node);
    source.connect(micSide);
    node.port.onmessage = ({ data }) => onFrame(data);
    startMeter(micSide, speaker);
    if (switched) on.state({ notice: switched });
    switched = "";
    checkMic(micSide);

    stream.getAudioTracks()[0].onended = () => !closed && setTimeout(on.reopen, 1000); // headphone nikala
    listenForTaps([micCtx, outCtx]);
  }

  // Thoda bada buffer: PC vyast ho (camera, screen) tab bhi awaaz na phate.
  const makeOut = () => new AudioContext({ sampleRate: 24000, latencyHint: 0.12 });

  // Kabhi-kabhi browser ek click maangta hai, tab tak awaaz band rakhta hai.
  function listenForTaps(contexts) {
    const check = () => {
      if (!closed) on.state({ mic: contexts.some((c) => c.state === "suspended") ? "tap" : "on" });
    };
    for (const c of contexts) c.onstatechange = check;
    addEventListener("pointerdown", resume);
    addEventListener("keydown", resume);
    resume();
    setTimeout(check, 400);
  }

  /**
   * Phone hi mic hai (server: /api/remote-mic): uski awaaz ke tukde yahan aate hain, laptop ka mic band.
   * Tukda: [level float32][voiced u8][3 khaali][16 kHz PCM], bilkul mic-worklet.js jaisa.
   */
  async function openRemote() {
    try {
      outCtx = makeOut();
      await toSpeaker(localStorage.getItem("sarha-speaker"));
    } catch {
      if (closed) return;
      unlock();
      on.state({ mic: "blocked", notice: "Couldn't start the speaker. Press Try again." });
      return;
    }
    if (closed) return;
    buildSpeaker();
    const micSide = outCtx.createAnalyser(); // phone ki lehar yahan nahi aati; gola awaaz se hilta hai
    micSide.fftSize = 512;
    startMeter(micSide, speaker);
    ear = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/remote-mic`);
    ear.binaryType = "arraybuffer";
    ear.onmessage = ({ data }) => {
      if (!(data instanceof ArrayBuffer) || data.byteLength < 9) return;
      const head = new DataView(data, 0, 8);
      onFrame({ level: head.getFloat32(0, true), voiced: head.getUint8(4) === 1, pcm: data.slice(8) });
    };
    ear.onclose = () => !closed && setTimeout(on.reopen, 1500);
    on.state({ notice: "Listening through your phone's mic" });
    listenForTaps([outCtx]);
  }

  function buildSpeaker() {
    speaker = outCtx.createAnalyser();
    speaker.fftSize = 512;
    volume = outCtx.createGain();
    const limit = outCtx.createDynamicsCompressor(); // oonchi ho par phate nahi
    limit.threshold.value = -4;
    limit.knee.value = 4;
    limit.ratio.value = 20;
    limit.attack.value = 0.002;
    limit.release.value = 0.12;
    soften = outCtx.createBiquadFilter();
    soften.type = "highshelf";
    soften.frequency.value = 6000;
    // Kaanpna: halki si badalti deri (sur hilta hai) aur oonchai mein thartharahat. Rone ke siwa band.
    const wobble = outCtx.createDelay(0.05);
    wobble.delayTime.value = 0.004;
    const trem = outCtx.createGain();
    shake = { a: outCtx.createGain(), b: outCtx.createGain(), t: outCtx.createGain() };
    for (const [knob, hz, into] of [[shake.a, 5.3, wobble.delayTime], [shake.b, 7.9, wobble.delayTime], [shake.t, 6.1, trem.gain]]) {
      knob.gain.value = 0;
      const wave = outCtx.createOscillator();
      wave.frequency.value = hz;
      wave.connect(knob).connect(into);
      wave.start();
    }
    speaker.connect(wobble).connect(trem).connect(soften).connect(volume).connect(limit).connect(outCtx.destination);
    cryReady();
  }

  /** Mic poori tarah khamosh (nakli mic default hai): asli mic dhoondh kar us par chalo. */
  async function checkMic(micSide) {
    if (mic() !== "default" || (await hearsAnything(micSide, 3000, () => closed)) || closed) return;
    const used = stream.getAudioTracks()[0]?.label ?? "";
    const live = await findLiveMic(used);
    if (closed) return;
    if (!live) return on.state({ notice: "Your mic is sending no sound. Check that it is not muted, or pick another one next to the mic button." });
    localStorage.setItem("sarha-mic", live.id);
    switched = `Your Windows mic was silent, so I switched to ${live.label}. You can change it next to the mic button.`;
    on.reopen();
  }

  /** Sara ki awaaz kis speaker se. Na mile to Windows wala. */
  async function toSpeaker(id) {
    if (!outCtx?.setSinkId) return;
    await outCtx.setSinkId(id && id !== "default" ? id : "").catch(() => outCtx.setSinkId("").catch(() => {}));
  }

  function close() {
    if (closed) return;
    letGo(0);
    closed = true;
    hush();
    lock.abort();
    unlock();
    removeEventListener("pointerdown", resume);
    removeEventListener("keydown", resume);
    stream?.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });
    if (ear) {
      ear.onclose = null;
      ear.close();
    }
    micCtx?.close();
    outCtx?.close();
    on.audio.ready = false;
    on.audio.level = 0;
    on.audio.bands.fill(0);
  }

  open();
  return { close, tell, toSpeaker };
}
