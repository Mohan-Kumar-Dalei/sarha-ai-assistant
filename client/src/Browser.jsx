import { useEffect, useRef, useState } from "react";
import { setBrowserPlaying } from "./media.js";
import { ArrowLeft, ArrowRight, ExternalLink, RotateCw, Square, X } from "lucide-react";

const desktop = window.desktop?.web ? window.desktop : null;
let state = { open: false };
const listeners = new Set();
desktop?.onWeb((next) => {
  if (next !== "focus") {
    state = next;
    setBrowserPlaying(Boolean(next.open && next.playing));
  }
  for (const fn of listeners) fn(next);
});

/** Andar wale browser ka haal (electron/browser.js). Desktop app na ho to hamesha band. */
export function useBrowser() {
  const [now, setNow] = useState(state);
  useEffect(() => {
    const fn = (next) => next !== "focus" && setNow(next);
    listeners.add(fn);
    desktop?.web("hello");
    return () => listeners.delete(fn);
  }, []);
  return now;
}

/** hidden: upar Settings khuli hai. Asli panna is khaali jagah ke upar Electron rakhta hai, isliye dhakna padta hai. */
export default function Browser({ now, hidden }) {
  const hole = useRef(null);
  const input = useRef(null);
  const [typed, setTyped] = useState(null);

  useEffect(() => {
    const place = () => {
      const r = hole.current.getBoundingClientRect();
      desktop.web("place", hidden ? null : { x: r.x, y: r.y, width: r.width, height: r.height });
    };
    const watch = new ResizeObserver(place);
    watch.observe(hole.current);
    addEventListener("resize", place);
    place();
    const later = setTimeout(place, 400); // khulne ki harkat poori hone par
    return () => {
      watch.disconnect();
      removeEventListener("resize", place);
      clearTimeout(later);
      desktop.web("place", null);
    };
  }, [hidden]);

  useEffect(() => {
    const focus = (next) => next === "focus" && input.current?.select();
    listeners.add(focus);
    return () => listeners.delete(focus);
  }, []);

  const button = (what, label, Icon, off = false) => (
    <button type="button" className="icon" aria-label={label} title={label} disabled={off} onClick={() => desktop.web(what)}>
      <Icon size={18} />
    </button>
  );

  return (
    <section className="web" aria-label="Sara's browser">
      <header>
        {button("back", "Back", ArrowLeft, !now.back)}
        {button("forward", "Forward", ArrowRight, !now.forward)}
        {button("reload", "Reload", RotateCw, !now.url)}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            desktop.web("go", input.current.value);
            setTyped(null);
            input.current.blur();
          }}
        >
          <input
            ref={input}
            value={typed ?? now.url ?? ""}
            placeholder="Search or type a website"
            aria-label="Search or type a website"
            spellCheck={false}
            onChange={(e) => setTyped(e.target.value)}
            onFocus={(e) => e.target.select()}
            onBlur={() => setTyped(null)}
          />
        </form>
        {now.working && (
          <button type="button" className="halt" onClick={() => desktop.web("stop")}>
            <Square size={13} fill="currentColor" /> Stop Sara
          </button>
        )}
        {button("outside", "Open in my usual browser", ExternalLink, !now.url)}
        {button("close", "Close browser", X)}
      </header>
      {now.loading && <span className="load" aria-hidden="true" />}
      <div className={now.working ? "hole working" : "hole"} ref={hole}>
        {(now.problem || !now.url) && <p>{now.problem || "Type a website above, or ask Sara to find something."}</p>}
      </div>
    </section>
  );
}
