import { useEffect, useState } from "react";
import { Download, Menu, X } from "lucide-react";
import { Button } from "./ui.jsx";
import { EXE } from "../links.js";

const LINKS = [
  ["Features", "#features"],
  ["What you need", "#need"],
  ["Setup", "#setup"],
  ["Phone", "#phone"],
  ["FAQ", "#faq"],
];

export default function Nav() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  useEffect(() => {
    const esc = (e) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, []);

  return (
    <header className={`sticky top-0 z-30 border-b backdrop-blur-xl transition-colors ${scrolled ? "border-line bg-ink/80" : "border-transparent bg-ink/40"}`}>
      <div className="wrap flex h-17 items-center justify-between">
        <a href="#top" className="flex items-center gap-2.5 font-display text-2xl font-bold tracking-wider text-fg no-underline" aria-label="Sara home">
          <img src="/sara-logo.svg" alt="" width="36" height="36" />
          Sara
        </a>
        <button
          type="button"
          className="grid size-11 place-content-center rounded-xl border border-line text-fg md:hidden"
          aria-expanded={open}
          aria-controls="nav-links"
          aria-label={open ? "Close menu" : "Open menu"}
          onClick={() => setOpen(!open)}
        >
          {open ? <X size={22} /> : <Menu size={22} />}
        </button>
        <nav
          id="nav-links"
          className={`${open ? "flex" : "hidden"} absolute inset-x-0 top-17 flex-col border-b border-line bg-ink/97 px-6 pb-5 pt-2 md:static md:flex md:flex-row md:items-center md:gap-7 md:border-0 md:bg-transparent md:p-0`}
          onClick={(e) => e.target.closest("a") && setOpen(false)}
        >
          {LINKS.map(([label, href]) => (
            <a key={href} href={href} className="border-b border-line py-3.5 text-[15px] font-medium text-muted no-underline transition-colors hover:text-fg md:border-0 md:py-0">
              {label}
            </a>
          ))}
          <Button href={EXE} size="sm" className="mt-4 md:mt-0">
            <Download size={16} /> Download
          </Button>
        </nav>
      </div>
    </header>
  );
}
