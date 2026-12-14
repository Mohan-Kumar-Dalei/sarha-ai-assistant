/**
 * Jhagde ke beech user uthkar chala jaaye: Sara ro padti hai, khud se baat karti hai, pukarti hai, phir thak kar chup.
 * Wapas dikhe to gussa chhodkar manati hai. Ek baar mein chaar hi baatein, uske baad poori chuppi.
 *
 * audio: useVoice ka audio.current; say(kind): Sara se bulwao (abhi na bol sake to false)
 * tell(now): server ko batao ("left" | "back" | "off"), naya mood lautata hai
 */
const STEPS = [
  ["left", 0],
  ["alone", 17],
  ["call", 22],
  ["hush", 26],
]; // [kya, pichli baat ke kitne second baad]
const LATE = 12_000; // jaate-jaate kuch kaha: mood badalne mein itna waqt lag sakta hai

export function createFight({ audio, say, tell }) {
  let on = false;
  let timer;
  let began = 0;
  let goneAt = 0;

  const now = () => performance.now();
  const fighting = () => ["angry", "crying", "upset"].includes(audio.mood);

  function stop() {
    clearTimeout(timer);
    on = false;
    audio.alone = false;
  }

  function step(i, tries = 0) {
    if (!on || i >= STEPS.length) return; // sab kah chuki: chup, jab tak wo wapas na aaye
    if (audio.heardAt > began) {
      stop(); // usne door se hi jawab diya
      tell("off").catch(() => {});
      return;
    }
    const said = say(STEPS[i][0]);
    if (!said && tries < 8) timer = setTimeout(step, 1500, i, tries + 1);
    else timer = setTimeout(step, (STEPS[i + 1]?.[1] ?? 0) * 1000, i + 1);
  }

  async function begin() {
    on = true;
    began = now();
    audio.alone = true; // aam baatein band
    try {
      await tell("left");
      step(0);
    } catch {
      stop();
    }
  }

  return {
    /** Camera se gaya. true = Sara khud sambhal rahi hai. */
    left() {
      goneAt = now();
      if (on || !fighting() || !audio.selfTalk) return on;
      begin();
      return true;
    },
    /** Wapas dikha. */
    back() {
      goneAt = 0;
      if (!on) return false;
      stop();
      tell("back").then(
        () => say("back") || setTimeout(say, 2500, "back"),
        () => {},
      );
      return true;
    },
    /** Mood badla. */
    felt() {
      if (!on && goneAt && now() - goneAt < LATE && fighting() && audio.selfTalk) begin();
    },
    stop,
  };
}
