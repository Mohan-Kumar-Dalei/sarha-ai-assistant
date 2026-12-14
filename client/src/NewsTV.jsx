import { useEffect, useRef, useState } from "react";
import { RotateCw, Volume2, VolumeX, X } from "lucide-react";
import "./weather.css";
import "./newstv.css";
import { setTv } from "./media.js";

/** Sara News TV: channel ka official live YouTube stream, saath mein taaza surkhiyan. */

const clock = (d) => d.toLocaleTimeString("en-GB", { hour12: false });
const ago = (when) => {
  const m = Math.max(1, Math.round((Date.now() - new Date(when).getTime()) / 60_000));
  return m < 60 ? `${m}M AGO` : `${Math.round(m / 60)}H AGO`;
};

async function getJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`News service said ${res.status}`);
  return res.json();
}

function Panel({ code, title, className = "", children }) {
  return (
    <section className={`hud-panel ${className}`} aria-label={title}>
      <header>
        <span>{title}</span>
        <i aria-hidden="true" />
        <small>{code}</small>
      </header>
      {children}
    </section>
  );
}

export default function NewsTV({ channel: asked, onClose }) {
  const [channels, setChannels] = useState(null);
  const [on, setOn] = useState(asked);
  const [news, setNews] = useState([]);
  const [error, setError] = useState("");
  const [muted, setMuted] = useState(false);
  const [now, setNow] = useState(new Date());
  const player = useRef(null);

  useEffect(() => setOn(asked), [asked]);

  const load = () => {
    setError("");
    getJSON("/api/tv/channels").then(
      ({ channels: all }) => setChannels(all),
      (e) => setError(e.message),
    );
  };
  useEffect(load, []);

  const live = channels?.filter((c) => c.video) ?? [];
  const current = channels?.find((c) => c.id.toLowerCase() === String(on).toLowerCase() && c.video) ?? live[0];
  const lang = current?.lang ?? "hi";

  useEffect(() => {
    let gone = false;
    const get = () => getJSON(`/api/tv/headlines?lang=${lang}`).then(({ headlines }) => !gone && setNews(headlines), () => {});
    get();
    const again = setInterval(get, 5 * 60_000);
    return () => {
      gone = true;
      clearInterval(again);
    };
  }, [lang]);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    const esc = (e) => e.key === "Escape" && onClose();
    addEventListener("keydown", esc);
    return () => {
      clearInterval(t);
      removeEventListener("keydown", esc);
    };
  }, [onClose]);

  // YouTube player ko awaaz ka hukm (iframe API, postMessage se).
  const say = (func, args = []) => player.current?.contentWindow?.postMessage(JSON.stringify({ event: "command", func, args }), "*");
  const ready = () => {
    say("setVolume", [60]);
    if (muted) say("mute");
  };
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  // Baat ke waqt TV dheema (media.js bulata hai).
  useEffect(() => {
    setTv({ duck: (level) => !mutedRef.current && say("setVolume", [level >= 1 ? 60 : Math.round(level * 60)]) });
    return () => setTv(null);
  }, []);
  const toggleSound = () => {
    say(muted ? "unMute" : "mute");
    setMuted(!muted);
  };

  const src = current && `https://www.youtube-nocookie.com/embed/${current.video}?autoplay=1&rel=0&playsinline=1&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`;
  const ticker = news.map((h) => `${h.title}  ◆  ${h.source.toUpperCase()}`).join("     ▸     ");

  return (
    <div className="hud-weather hud-tv" role="dialog" aria-label="News TV">
      <div className="hud-fx" aria-hidden="true" />
      <div className="hud-frame" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </div>

      <header className="hud-top">
        <div className="hud-title">
          <p className="hud-kicker">
            <span className="live" aria-hidden="true" /> SARA // NEWS FEED
          </p>
          <h2>{current ? current.name.toUpperCase() : "NEWS TV"}</h2>
          <p className="hud-sub">
            {current ? "LIVE BROADCAST" : "SCANNING CHANNELS"}
            <span>|</span>
            {live.length} OF {channels?.length ?? 10} CHANNELS ON AIR
          </p>
        </div>
        <div className="hud-clock">
          <div>
            <small>LOCAL</small>
            <b>{clock(now)}</b>
          </div>
        </div>
        <div className="hud-tools">
          <button type="button" className="hud-btn" onClick={toggleSound} aria-label={muted ? "Sound on" : "Mute"} title={muted ? "Sound on" : "Mute"}>
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          <button type="button" className="hud-btn" onClick={load} aria-label="Refresh channels" title="Refresh channels">
            <RotateCw size={16} />
          </button>
          <button type="button" className="hud-btn" onClick={onClose} aria-label="Close news" title="Close (Esc)">
            <X size={18} />
          </button>
        </div>
      </header>

      <aside className="hud-left">
        <Panel code="HDL-01" title="Top headlines" className="tv-heads">
          {news.length === 0 ? (
            <p className="tv-empty">RECEIVING…</p>
          ) : (
            <ol>
              {news.slice(0, 9).map((h, i) => (
                <li key={h.title}>
                  <b>{String(i + 1).padStart(2, "0")}</b>
                  <span>{h.title}</span>
                  <small>
                    {h.source.toUpperCase()} · {ago(h.when)}
                  </small>
                </li>
              ))}
            </ol>
          )}
        </Panel>
      </aside>

      <main className="tv-stage">
        <div className="tv-screen">
          {src ? (
            <iframe
              ref={player}
              key={current.video}
              src={src}
              title={`${current.name} live`}
              allow="autoplay; encrypted-media; picture-in-picture"
              referrerPolicy="strict-origin-when-cross-origin"
              allowFullScreen
              onLoad={ready}
            />
          ) : (
            <p className="tv-empty">{error || (channels ? "NO CHANNEL IS LIVE RIGHT NOW" : "TUNING IN…")}</p>
          )}
          <span className="tv-corner tl" />
          <span className="tv-corner br" />
          {current && <span className="tv-live">● LIVE</span>}
        </div>
        {current && (
          <p className="tv-onair">
            <small>ON AIR</small>
            {current.title}
          </p>
        )}
      </main>

      <aside className="hud-right">
        <Panel code="CH-10" title="Channels" className="tv-list">
          <ul role="radiogroup" aria-label="Channels">
            {(channels ?? []).map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={current?.id === c.id}
                  disabled={!c.video}
                  onClick={() => setOn(c.id)}
                  title={c.title || "Not live right now"}
                >
                  <i className={c.video ? "on" : ""} aria-hidden="true" />
                  <span>
                    <b>{c.name}</b>
                    <small>{c.video ? c.title : "OFF AIR"}</small>
                  </span>
                  <em>{c.lang === "hi" ? "HIN" : "ENG"}</em>
                </button>
              </li>
            ))}
          </ul>
        </Panel>
      </aside>

      <footer className="tv-ticker" aria-label="Headline ticker">
        <strong>BREAKING</strong>
        <div>{ticker && <p style={{ animationDuration: `${Math.max(40, ticker.length / 9)}s` }}>{`${ticker}     ▸     ${ticker}`}</p>}</div>
      </footer>
      <p className="tv-credit">Official live streams via YouTube · Headlines: Google News</p>
    </div>
  );
}
