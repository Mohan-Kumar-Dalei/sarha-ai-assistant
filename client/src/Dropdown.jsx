import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

/** Hamara apna dropdown: mouse, teer ke button, ya pehla akshar dabakar chuno. */
export default function Dropdown({ label, hint, value, options, onChange }) {
  const id = useId();
  const box = useRef(null);
  const list = useRef(null);
  const typed = useRef({ text: "", timer: 0 });
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);

  const show = () => {
    setAt(Math.max(0, options.indexOf(value)));
    setOpen(true);
  };
  const pick = (i) => {
    onChange(options[i]);
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    typed.current.text = "";
    const outside = (e) => !box.current.contains(e.target) && setOpen(false);
    addEventListener("pointerdown", outside);
    return () => removeEventListener("pointerdown", outside);
  }, [open]);

  useEffect(() => {
    if (open) list.current.children[at]?.scrollIntoView({ block: "nearest" });
  }, [open, at]);

  const find = (key) => {
    const t = typed.current;
    clearTimeout(t.timer);
    t.timer = setTimeout(() => (t.text = ""), 700);
    t.text += key.toLowerCase();
    return options.findIndex((o) => o.toLowerCase().startsWith(t.text));
  };

  const onKey = (e) => {
    const { key } = e;
    if (key === "Tab") return setOpen(false);
    if (key === "Escape") {
      if (!open) return;
      e.preventDefault(); // sirf list band ho, poori Settings nahi
      return setOpen(false);
    }
    const step = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: options.length - 1 }[key];
    if (step !== undefined) {
      e.preventDefault();
      if (!open) return show();
      return setAt(Math.max(0, Math.min(options.length - 1, step)));
    }
    if (key === "Enter" || (key === " " && !typed.current.text)) {
      e.preventDefault();
      return open ? pick(at) : show();
    }
    if (key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      const i = find(key);
      if (i < 0) return;
      if (open) setAt(i);
      else onChange(options[i]);
    }
  };

  return (
    <div className="dropdown" ref={box}>
      <span className="label" id={`${id}-label`}>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <button
        type="button"
        className="pick"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-labelledby={`${id}-label ${id}-value`}
        aria-activedescendant={open ? `${id}-${at}` : undefined}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKey}
      >
        <span id={`${id}-value`}>{value}</span>
        <ChevronDown size={18} />
      </button>
      {open && (
        <ul id={`${id}-list`} ref={list} role="listbox" aria-labelledby={`${id}-label`}>
          {options.map((o, i) => (
            <li
              key={o}
              id={`${id}-${i}`}
              role="option"
              aria-selected={o === value}
              className={i === at ? "at" : undefined}
              onPointerMove={() => setAt(i)}
              onClick={() => pick(i)}
            >
              {o}
              {o === value && <Check size={18} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
