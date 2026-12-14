import { useEffect, useRef } from "react";

/** Scroll karke saamne aate hi dheere se dikhe. */
export function Reveal({ as: Tag = "div", delay = 0, className = "", children, ...rest }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !("IntersectionObserver" in window)) return el?.classList.add("in");
    const io = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          el.classList.add("in");
          io.disconnect();
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -40px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <Tag ref={ref} className={`reveal ${className}`} style={{ transitionDelay: `${delay}ms` }} {...rest}>
      {children}
    </Tag>
  );
}

const BTN = {
  primary:
    "relative overflow-hidden text-[#03121e] bg-gradient-to-r from-cyan via-sky to-[#4f8dff] shadow-[0_10px_30px_-10px_rgb(56_170_255/0.7),inset_0_0_0_1px_rgb(255_255_255/0.15)] hover:shadow-[0_16px_36px_-10px_rgb(56_170_255/0.85),inset_0_0_0_1px_rgb(255_255_255/0.25)]",
  ghost: "text-fg bg-white/[0.04] ring-1 ring-inset ring-line hover:bg-white/[0.08]",
};

export function Button({ variant = "primary", size = "lg", className = "", children, ...rest }) {
  const pad = size === "sm" ? "px-4 py-2 text-sm rounded-xl" : "px-6 py-3.5 text-base rounded-2xl";
  return (
    <a
      className={`group inline-flex items-center justify-center gap-2.5 font-semibold no-underline transition duration-200 ease-out-soft hover:-translate-y-0.5 ${pad} ${BTN[variant]} ${className}`}
      {...rest}
    >
      {variant === "primary" && (
        <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-0 w-1/3 -skew-x-12 bg-white/35 blur-md animate-sheen" />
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
