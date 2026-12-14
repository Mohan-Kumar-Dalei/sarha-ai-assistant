import { useCallback, useEffect, useRef, useState } from "react";
import { BANDS, createVoice, NO_CAPTIONS } from "./voice.js";

const MUTED = "sarha-muted";

/** audio.current har frame badalta hai (re-render ke bina): { level, bands, hold, selfTalk, grab, screen, activeAt, heardAt, ready } */
export function useVoice(handlers, paused = false, remote = false) {
  const [muted, setMuted] = useState(() => localStorage.getItem(MUTED) === "1");
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({ mic: "asking", phase: "standby", captions: NO_CAPTIONS, live: [], work: "", hearing: false, notice: "" });
  const voice = useRef(null);
  const audio = useRef({ level: 0, bands: new Float32Array(BANDS), hold: false, selfTalk: true, grab: null, screen: null, activeAt: 0, heardAt: 0, ready: false, chatting: false, mood: "calm" });
  const latest = useRef(handlers);
  latest.current = handlers;

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const toggle = useCallback(() => {
    setMuted((m) => {
      localStorage.setItem(MUTED, m ? "0" : "1");
      return !m;
    });
  }, []);

  useEffect(() => {
    if ((muted && !remote) || paused) {
      setState({ mic: paused ? "phone" : "muted", phase: "standby", captions: NO_CAPTIONS, live: [], work: "", hearing: false, notice: "" });
      return;
    }
    const mine = createVoice({
      audio: audio.current,
      state: (patch) => setState((s) => ({ ...s, ...(typeof patch === "function" ? patch(s) : patch) })),
      messages: (list) => latest.current.onMessages(list),
      userName: (name) => latest.current.onUserName(name),
      mind: (mind) => latest.current.onMind(mind),
      reopen: retry,
      remote, // phone hi mic hai: laptop mic mute ho tab bhi suno
    });
    voice.current = mine;
    return () => {
      mine.close();
      voice.current = null;
    };
  }, [muted, paused, remote, attempt, retry]);

  /** Sara se kuch bulwao; abhi na bol sake to false. */
  const tell = useCallback((...note) => voice.current?.tell(...note) ?? false, []);

  const toSpeaker = useCallback((id) => voice.current?.toSpeaker(id), []);

  return { ...state, audio, toggle, retry, tell, toSpeaker, setMic: retry };
}
