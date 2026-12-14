/**
 * Sara ka pointer. Poori screen ke sheeshe (glass.html) par aur uske browser ke panne par, dono jagah yahi.
 * sarhaPointer.move(x, y, kya kar rahi hai), .click(), .hide(), .look(style, size)
 * style: comet (chamakti nok aur peeche roshni), classic (saada teer), dot (roshni ka bindu), ring (nishana)
 * size: small, medium, large. Pehle se: comet, small.
 */
(() => {
  if (globalThis.sarhaPointer) return;
  const SVG = "http://www.w3.org/2000/svg";
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const el = (into, style, tag = "div") => {
    const e = document.createElement(tag);
    Object.assign(e.style, style);
    into.append(e);
    return e;
  };
  const svg = (into, tag, attrs) => {
    const e = document.createElementNS(SVG, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    into.append(e);
    return e;
  };

  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  Object.assign(host.style, { all: "initial", position: "fixed", inset: "0", zIndex: "2147483647", pointerEvents: "none", overflow: "hidden", opacity: "0", transition: "opacity .3s" });
  const root = host.attachShadow({ mode: "closed" });
  const round = { position: "absolute", left: "0", top: "0", borderRadius: "50%", willChange: "transform" };

  const SIZES = { small: 0.62, medium: 0.8, large: 1 };
  const STYLES = ["comet", "classic", "dot", "ring"];
  let style = "comet";
  let k = SIZES.small;

  // Peeche chhootti roshni (sirf comet)
  const trail = Array.from({ length: 6 }, () => el(root, { ...round, opacity: "0", filter: "blur(1.2px)" }));

  const body = el(root, { position: "absolute", left: "0", top: "0", willChange: "transform" });
  const halo = el(body, { position: "absolute", borderRadius: "50%" });
  const ring = el(body, { position: "absolute", borderRadius: "50%", boxSizing: "border-box", opacity: "0" });
  const arrow = svg(body, "svg", { viewBox: "0 0 32 36" });
  Object.assign(arrow.style, { position: "absolute", transformOrigin: "3px 3px" });
  const defs = svg(arrow, "defs", {});
  const paint = svg(defs, "linearGradient", { id: "g", x1: "0", y1: "0", x2: "0.75", y2: "1" });
  for (const [at, color] of [["0", "#d9faff"], ["0.4", "#4fd8ff"], ["1", "#6f62ff"]]) svg(paint, "stop", { offset: at, "stop-color": color });
  const tip = svg(arrow, "path", { d: "M3.2 4.6 C2.7 3 4 1.9 5.5 2.6 L26.6 13.4 C28.4 14.4 28.1 16.6 26.2 17.1 L17.6 19.4 C16.9 19.6 16.4 20 16.1 20.7 L12.6 28.8 C11.8 30.6 9.6 30.4 9.1 28.5 Z", "stroke-linejoin": "round" });
  const dot = el(body, { position: "absolute", borderRadius: "50%" });
  const cross = el(body, { position: "absolute", borderRadius: "50%", boxSizing: "border-box" });

  const tag = el(body, {
    position: "absolute", display: "flex", alignItems: "center", gap: "6px", maxWidth: "300px", borderRadius: "11px", whiteSpace: "nowrap",
    font: '600 12px/1.25 "Segoe UI", "Nirmala UI", sans-serif', color: "#eefaff", background: "rgb(9 18 32 / .88)", border: "1px solid rgb(127 230 255 / .38)", boxShadow: "0 6px 18px rgb(0 6 20 / .4)", padding: "5px 11px 5px 9px",
  });
  const mark = el(tag, { flex: "none", width: "7px", height: "7px", borderRadius: "50%", background: "linear-gradient(135deg, #4fd8ff, #8f7bff)" });
  const name = el(tag, { flex: "none" }, "span");
  name.textContent = "Sara";
  const doing = el(tag, { overflow: "hidden", textOverflow: "ellipsis", fontWeight: "400", color: "#b9d4e2" }, "span");
  if (!still) mark.animate([{ opacity: 1 }, { opacity: 0.35 }, { opacity: 1 }], { duration: 1400, iterations: Infinity });

  /** Style aur size ke hisaab se sab hisse dobara naapo. */
  function shape() {
    const px = (n) => `${n * k}px`;
    const box = (e, size, off = -size / 2) => Object.assign(e.style, { width: px(size), height: px(size), left: px(off), top: px(off) });
    const show = (e, on) => (e.style.display = on ? "" : "none");
    show(arrow, style === "comet" || style === "classic");
    show(dot, style === "dot");
    show(cross, style === "ring");
    show(halo, style !== "classic");
    trail.forEach((t, i) => {
      const s = (13 - i * 1.6) * k;
      Object.assign(t.style, { width: `${s}px`, height: `${s}px`, margin: `${-s / 2}px 0 0 ${-s / 2}px`, background: `hsl(${192 + i * 9} 95% 66%)`, display: style === "comet" ? "" : "none" });
    });
    box(halo, style === "comet" ? 70 : 56);
    halo.style.background = "radial-gradient(circle, rgb(79 216 255 / .3), rgb(122 108 255 / .1) 48%, transparent 70%)";
    box(ring, 46);
    ring.style.border = `${Math.max(1.5, 2.5 * k)}px solid #7fe6ff`;
    Object.assign(arrow.style, { width: px(32), height: px(36), left: px(-3), top: px(-3) });
    if (style === "comet") {
      tip.setAttribute("fill", "url(#g)");
      tip.setAttribute("stroke", "#fff");
      tip.setAttribute("stroke-width", "1.9");
      arrow.style.filter = "drop-shadow(0 3px 6px rgb(2 10 24 / .5)) drop-shadow(0 0 7px rgb(79 216 255 / .55))";
    } else {
      tip.setAttribute("fill", "#ffffff");
      tip.setAttribute("stroke", "#1690c8");
      tip.setAttribute("stroke-width", "2.2");
      arrow.style.filter = "drop-shadow(0 2px 3px rgb(0 0 0 / .45))";
    }
    box(dot, 14);
    Object.assign(dot.style, { background: "radial-gradient(circle at 35% 35%, #fff, #4fd8ff 55%, #6f62ff)", boxShadow: "0 0 14px 3px rgb(79 216 255 / .7)" });
    box(cross, 30);
    Object.assign(cross.style, { border: `${Math.max(1.5, 2 * k)}px solid #7fe6ff`, boxShadow: "0 0 10px rgb(79 216 255 / .6), inset 0 0 8px rgb(79 216 255 / .4)", background: "radial-gradient(circle, #fff 0 2px, transparent 2.5px)" });
  }
  shape();

  let at = null;
  const spot = (x, y) => `translate(${x}px, ${y}px)`;

  globalThis.sarhaPointer = {
    look(nextStyle, nextSize) {
      style = STYLES.includes(nextStyle) ? nextStyle : "comet";
      k = SIZES[nextSize] ?? SIZES.small;
      shape();
    },
    move(x, y, text = "") {
      if (!host.isConnected) document.documentElement.append(host);
      const from = at ?? { x: innerWidth * 0.62, y: innerHeight * 0.6 };
      at = { x, y };
      doing.textContent = text;
      doing.style.display = text ? "" : "none";
      const wide = tag.offsetWidth || 110;
      const left = x + 30 + wide > innerWidth - 8;
      const up = y + 60 > innerHeight;
      Object.assign(tag.style, { left: left ? "auto" : `${20 * k + 6}px`, right: left ? "10px" : "auto", top: up ? "-38px" : `${24 * k + 4}px` });
      host.style.opacity = "1";
      body.style.transform = spot(x, y);
      const far = Math.hypot(x - from.x, y - from.y);
      if (still || far < 2) return;
      // Seedhi lakeer nahi, haath jaisa halka sa mod.
      const bend = Math.min(60, far * 0.12) * (x >= from.x ? -1 : 1);
      const mid = { x: (from.x + x) / 2 - ((y - from.y) / far) * bend, y: (from.y + y) / 2 + ((x - from.x) / far) * bend };
      const path = [{ transform: spot(from.x, from.y) }, { transform: spot(mid.x, mid.y), offset: 0.45 }, { transform: spot(x, y) }];
      const ease = "cubic-bezier(.3, .75, .25, 1)";
      body.animate(path, { duration: 320, easing: ease });
      if (style === "comet")
        trail.forEach((t, i) => t.animate(path.map((p, n) => ({ ...p, opacity: [0, 0.6 - i * 0.08, 0][n] })), { duration: 360, delay: 20 * (i + 1), easing: ease }));
    },
    click() {
      if (still) return;
      ring.animate([{ transform: "scale(.15)", opacity: 1 }, { transform: "scale(1.5)", opacity: 0 }], { duration: 520, easing: "cubic-bezier(.2,.7,.3,1)" });
      const main = style === "dot" ? dot : style === "ring" ? cross : arrow;
      main.animate([{ transform: "scale(1)" }, { transform: "scale(.78)" }, { transform: "scale(1)" }], { duration: 240, easing: "ease-out" });
    },
    hide() {
      host.style.opacity = "0";
    },
  };
})();
