/**
 * App mein kuch baj raha hai? (Sara ka browser, ya News TV.)
 * Gaane ke bol mic mein aate hain; is waqt Sara sirf naam sunkar jawab deti hai,
 * aur user ya Sara bolein to gaana dheema (duck) ho jaata hai: app ka bhi aur baaki programs ka bhi.
 */

const state = { browser: false, tv: null, asleep: false }; // tv: { duck(level) }; asleep: khidki band, Sara peeche aaram kar rahi
const listeners = new Set();
let ducked = false;
let depth = 1; // abhi kitna dheema (0.15 = bahut, 1 = bilkul nahi)
let duckUntil = 0;
let timer = 0;

const changed = () => listeners.forEach((fn) => fn(playing()));

export const playing = () => state.browser || Boolean(state.tv);

export function onMedia(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setBrowserPlaying(on) {
  if (state.browser === Boolean(on)) return;
  state.browser = Boolean(on);
  changed();
}

/** News TV khula: uska volume control yahan de do; band hua to null. */
export function setTv(control) {
  state.tv = control;
  changed();
}

function apply(level) {
  window.desktop?.web?.("duck", level);
  state.tv?.duck(level);
}

/**
 * Gaana kuch der dheema rakho (ms). Baar-baar bulao to waqt badhta hai.
 * level: kitna dheema. Sara bol rahi ho ya naam liya ho to bahut (0.15); paas se koi bas bol raha ho to thoda (0.45),
 * taaki user kisi aur se baat kare ya video dekhe to awaaz achanak gayab na ho.
 */
export function duck(ms = 6000, level = 0.15) {
  // App ke andar kuch na baje to bhi: bahar ke program (Chrome, Spotify) ka gaana Electron dheema karta hai (electron/sound.js)
  if (!playing() && !window.desktop?.web) return;
  duckUntil = Math.max(duckUntil, performance.now() + ms);
  if (!ducked || level < depth) {
    ducked = true;
    depth = level;
    apply(level);
  }
  clearTimeout(timer);
  timer = setTimeout(release, Math.max(200, duckUntil - performance.now()));
}

function release() {
  const left = duckUntil - performance.now();
  if (left > 50) {
    timer = setTimeout(release, left);
    return;
  }
  if (!ducked) return;
  ducked = false;
  depth = 1;
  apply(1);
}

/** Khidki band karke Sara peeche chal rahi hai: sirf naam sunkar jaagti hai. */
export const asleep = () => state.asleep;
const wakers = new Set();
/** Tray se khidki wapas khuli (HUD phir se animation ke saath aaye). */
export const onWake = (fn) => (wakers.add(fn), () => wakers.delete(fn));
window.desktop?.onDesk?.((s) => {
  if (!s || !("asleep" in s) || state.asleep === Boolean(s.asleep)) return;
  state.asleep = Boolean(s.asleep);
  changed();
  if (!state.asleep) wakers.forEach((fn) => fn());
});
/** Naam suna: khidki wapas kholo. */
export const wakeWindow = () => window.desktop?.wake?.();
