/**
 * Sara ki awaaz speaker se wapas mic mein aati hai. Use user ka bolna samajh liya to wo beech mein
 * hi ruk jaati hai. Isliye jab tak wo bol rahi hai, mic tabhi aage jaata hai jab awaaz
 * uski goonj se saaf zyada ho, yaani user sach mein bola.
 */
const HOLD = 18; // x 40 ms: pakka hone se pehle ke tukde, taaki user ka pehla shabd na kate
const SURE = 7; // pichhle 12 tukdon mein itne zor ke hon to user hi hai
// Goonj der se aati hai: PC ke mic mein ~0.1-0.3 s, phone-mic (ngrok) se 1 s tak. Itni der tak Sara ki awaaz yaad rakho,
// aur uske chup hone ke baad bhi itni der gate band rakho.
const LOCAL = { hold: 500, tail: 600 };
const REMOTE = { hold: 1600, tail: 1600 };

export function createEchoGate(isRemote = () => false) {
  let heard = 0; // pichhli kuch der mein Sara sabse zor se kitni baji
  let share = 1; // uska kitna hissa mic mein lautta hai, seekhte rehte hain
  let open = 0; // is waqt tak user ki baari
  let lastSpoke = -Infinity;
  let outs = []; // [samay, speaker ka level]
  let held = [];
  let loud = [];

  return {
    /**
     * Mic ka ek tukda. Jo aage bhejna hai wo lautata hai.
     * out: speaker ka level; speaking: Sara bol rahi hai
     */
    pass({ pcm, level, voiced }, out, speaking, now) {
      const lag = isRemote() ? REMOTE : LOCAL;
      if (speaking) lastSpoke = now;
      outs.push([now, out]);
      while (outs.length && outs[0][0] < now - lag.hold) outs.shift();
      heard = outs.reduce((m, [, v]) => Math.max(m, v), 0);
      const active = speaking || now - lastSpoke < lag.tail;
      if (!active && heard < 0.004) {
        held = [];
        loud = [];
        return [pcm];
      }
      const limit = Math.max(0.02, share * heard * 1.5);
      if (now < open) {
        // Khula tabhi tak rahe jab awaaz goonj se saaf tez ho; warna Sara ki goonj hi use khula rakhti (poori line mic mein chali jaati thi)
        if (voiced && level > limit) open = Math.max(open, now + 700);
        // Tez goonj ne galti se khola ho to bhi seekhte raho (dheere, taaki Vicky ki awaaz ise na bigaade)
        if (speaking && voiced && heard > 0.01) share += (Math.min(6, level / heard) - share) * 0.01;
        return [pcm];
      }
      if (heard > 0.01 && speaking && voiced) {
        // Sirf jab mic mein kuch aa raha ho: phone-mic par goonj der se aati hai, us beech ki chuppi se galat na seekho
        const ratio = Math.min(6, level / heard);
        share += (ratio - share) * (ratio > share ? 0.05 : 0.012);
      }
      loud.push(voiced && level > limit);
      if (loud.length > 12) loud.shift();
      held.push(pcm);
      if (held.length > HOLD) held.shift();
      if (loud.filter(Boolean).length >= SURE) {
        open = now + 1500;
        loud = [];
        return held.splice(0);
      }
      return [new ArrayBuffer(pcm.byteLength)]; // chuppi
    },
    /** Sara bol rahi hai (ya uski goonj abhi aa sakti hai) aur user nahi? */
    echo: (now) => (heard >= 0.004 || now - lastSpoke < (isRemote() ? REMOTE : LOCAL).tail) && now >= open,
  };
}
