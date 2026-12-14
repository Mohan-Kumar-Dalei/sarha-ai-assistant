import { useEffect, useRef, useState } from "react";
import { Check, ChevronUp, Mic, Volume2 } from "lucide-react";

export const MIC = "sarha-mic";
export const SPEAKER = "sarha-speaker";

const clean = (label) => label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)$/i, "").replace(/^(Default|Communications) - /, "");

/** Kaunse mic aur speaker lage hain. "default" = Windows wala. */
async function devices() {
  const all = await navigator.mediaDevices.enumerateDevices();
  const list = (kind) => {
    const found = all.filter((d) => d.kind === kind && d.deviceId && d.deviceId !== "communications");
    const plain = found.filter((d) => d.deviceId !== "default");
    const windows = found.find((d) => d.deviceId === "default");
    return [{ id: "default", label: windows?.label ? `Same as Windows (${clean(windows.label)})` : "Same as Windows" }, ...plain.map((d, i) => ({ id: d.deviceId, label: clean(d.label) || `Device ${i + 1}` }))];
  };
  return { mics: list("audioinput"), speakers: list("audiooutput") };
}

/** Google Meet jaisa: mic ke paas chhota teer, dabao to mic aur speaker chuno. */
export default function Devices({ onMic, onSpeaker }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState({ mics: [], speakers: [] });
  const [now, setNow] = useState(() => ({ mic: localStorage.getItem(MIC) || "default", speaker: localStorage.getItem(SPEAKER) || "default" }));
  const box = useRef(null);

  useEffect(() => {
    if (!open) return;
    const load = () => devices().then(setList, () => {});
    load();
    navigator.mediaDevices.addEventListener("devicechange", load);
    const outside = (e) => !box.current.contains(e.target) && setOpen(false);
    const esc = (e) => e.key === "Escape" && setOpen(false);
    addEventListener("pointerdown", outside);
    addEventListener("keydown", esc);
    return () => {
      navigator.mediaDevices.removeEventListener("devicechange", load);
      removeEventListener("pointerdown", outside);
      removeEventListener("keydown", esc);
    };
  }, [open]);

  const pick = (kind, id) => {
    localStorage.setItem(kind === "mic" ? MIC : SPEAKER, id);
    setNow((n) => ({ ...n, [kind]: id }));
    (kind === "mic" ? onMic : onSpeaker)(id);
  };

  const group = (kind, title, Icon, items) => (
    <div role="group" aria-label={title}>
      <h3>
        <Icon size={16} aria-hidden="true" /> {title}
      </h3>
      {items.map((d) => (
        <button type="button" key={d.id} role="menuitemradio" aria-checked={now[kind] === d.id} onClick={() => pick(kind, d.id)}>
          <Check size={16} aria-hidden="true" />
          {d.label}
        </button>
      ))}
    </div>
  );

  return (
    <div className="devices" ref={box}>
      <button type="button" className="more" aria-label="Choose mic and speaker" title="Choose mic and speaker" aria-expanded={open} onClick={() => setOpen(!open)}>
        <ChevronUp size={16} />
      </button>
      {open && (
        <div className="menu" role="menu">
          {group("mic", "Microphone", Mic, list.mics)}
          {group("speaker", "Speaker", Volume2, list.speakers)}
        </div>
      )}
    </div>
  );
}
