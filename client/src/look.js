/** Sara ka roop: beech wala HUD aur uske pointer ka style/size. localStorage mein; pointer desktop app ko bhi bataya jaata hai. */
const HUD_KEY = "sarha-hud";
const POINTER_KEY = "sarha-pointer";
const fans = new Set();

// Radar hata diya (2026-12-13): purani pasand ho to Reactor.
export const getHud = () => ({ radar: "reactor" })[localStorage.getItem(HUD_KEY)] || localStorage.getItem(HUD_KEY) || "reactor";
export function setHud(id) {
  localStorage.setItem(HUD_KEY, id);
  for (const fn of fans) fn();
}
export const onLook = (fn) => (fans.add(fn), () => fans.delete(fn));

export function getPointer() {
  try {
    const p = JSON.parse(localStorage.getItem(POINTER_KEY)) || {};
    return { style: p.style || "comet", size: p.size || "small" };
  } catch {
    return { style: "comet", size: "small" };
  }
}
export function setPointer(next) {
  const p = { ...getPointer(), ...next };
  localStorage.setItem(POINTER_KEY, JSON.stringify(p));
  window.desktop?.pointer?.(p);
  for (const fn of fans) fn();
  return p;
}
/** App khulte hi desktop app ko yaad dilao. */
export const startLook = () => window.desktop?.pointer?.(getPointer());
