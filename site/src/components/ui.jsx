import { useEffect, useRef, useState } from "react";

/** Scroll karke saamne aate hi dheere se dikhe. */
export function Reveal({ as: Tag = "div", delay = 0, className = "", children, ...rest }) {
  const ref = useRef(null);
  const [seen, setSeen] = useState(false); // state mein: warna className badalte hi React "in" mita deta hai aur hissa gaayab
  useEffect(() => {
    const el = ref.current;
    if (!el || !("IntersectionObserver" in window)) return setSeen(true);
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setSeen(true);
          io.disconnect();
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -40px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <Tag ref={ref} className={`reveal ${seen ? "in" : ""} ${className}`} style={{ transitionDelay: `${delay}ms` }} {...rest}>
      {children}
    </Tag>
  );
}

const BTN = {
  primary:
    "relative overflow-hidden text-[#021018] bg-gradient-to-r from-cyan via-sky to-[#4f8dff] shadow-[0_10px_30px_-10px_rgb(56_170_255/0.7),inset_0_0_0_1px_rgb(255_255_255/0.15)] hover:shadow-[0_16px_36px_-10px_rgb(56_170_255/0.85),inset_0_0_0_1px_rgb(255_255_255/0.25)]",
  ghost: "text-fg bg-white/[0.05] ring-1 ring-inset ring-white/15 hover:bg-white/[0.1] hover:ring-white/25",
};

export function Button({ variant = "primary", size = "lg", className = "", children, ...rest }) {
  const pad = size === "sm" ? "h-9 px-4 text-sm rounded-xl" : "h-14 px-7 text-[17px] rounded-2xl";
  return (
    <a
      className={`group inline-flex items-center justify-center gap-2.5 font-bold tracking-[0.01em] no-underline whitespace-nowrap transition duration-200 ease-out-soft hover:-translate-y-0.5 ${pad} ${BTN[variant]} ${className}`}
      {...rest}
    >
      {variant === "primary" && (
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 animate-sheen motion-reduce:hidden bg-[linear-gradient(105deg,transparent_30%,rgb(255_255_255/0.18)_42%,rgb(255_255_255/0.5)_50%,rgb(255_255_255/0.18)_58%,transparent_70%)]" />
      )}
      <span className="relative inline-flex items-center gap-2.5">{children}</span>
    </a>
  );
}

export function SectionHead({ eyebrow, title, children }) {
  return (
    <Reveal className="mx-auto mb-14 max-w-2xl text-center">
      <p className="eyebrow">{eyebrow}</p>
      <h2 className="mt-3 font-display text-[clamp(34px,4.2vw,52px)] font-bold leading-[1.05]">{title}</h2>
      {children && <p className="mt-4 text-lg text-muted">{children}</p>}
    </Reveal>
  );
}

export const Ext = ({ href, children }) => (
  <a className="link" href={href} target="_blank" rel="noopener noreferrer">
    {children}
  </a>
);
