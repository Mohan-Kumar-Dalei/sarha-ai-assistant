/**
 * Camera mein kya badla, uska faisla: koi aaya, gaya, utha, muskuraya, haath hilaya, kuch uthaya.
 * Sirf soch-vichaar; nazaara body.js deta hai, pehchaan faces.js.
 *
 * step(seen, now): seen = body.js ka lookAt(); now millisecond mein.
 * tell(detail, urgent): Sara se bulwao; abhi na bol sake to false.
 * left(), back(): gaya ya lauta; true lautayein to yahan se kuch nahi bolna
 * who(): saamne kaun hai -> Promise<{ known: [naam], strangers: n } | null>
 * stranger(names), owner(): Vicky ke bina koi aur saamne (PC band), ya Vicky pehchaane gaye
 */
const SEC = 1000;
// Ek hi baat itni der tak dobara nahi.
const GAP = {
  gone: 25, came: 8, more: 12, moved: 15, raised: 120, hand: 12,
  happy: 30, laughing: 40, surprised: 60, sad: 180, angry: 180, fear: 120, crying: 300, yawn: 60, shut: 120, thing: 45,
};
// Bhaav: kitna pakka, aur kitni der lagaataar.
const MOOD = { happy: [0.7, 0.8], laughing: [0.6, 0.6], surprised: [0.85, 0.8], sad: [0.8, 4], angry: [0.8, 3], fear: [0.8, 2], crying: [0.85, 6] };
/** Chehre ka bhaav: muskaan (muh band) aur hansi (muh khula) alag; bahut der gehra udaas = shayad ro rahe. */
export function expressions(f) {
  if (!f?.mood) return new Set();
  const out = new Set([f.mood === "happy" && f.mouth >= 25 ? "laughing" : f.mood]);
  if (f.mood === "sad" && f.sure >= 0.85) out.add("crying");
  return out;
}
const SHOWN = { happy: "smiling", laughing: "laughing", sad: "looking sad", angry: "looking angry", surprised: "looking surprised", fear: "looking worried", disgust: "looking annoyed" };

export function createWatch({ name, tell, who, quiet = () => true, left = () => false, back = () => false, stranger = () => {}, owner = () => {} }) {
  const last = {}; // kind -> aakhri baar kab kaha
  const since = {}; // sharth -> kab se sach hai
  let owed = null; // kehna tha par Sara busy thi
  let here = null; // null = camera abhi chalu hua, warna kitne log
  let goneAt = 0;
  let home = null; // aam jagah: chehra { x, size }, shareer { bx, area }
  let away = false; // apni jagah se hata hua
  let things = new Map(); // cheez -> aakhri baar kab dikhi
  let hits = new Map();
  let startAt = 0;
  let label = "";

  /** Sharth kitne ms se lagaataar sach hai. */
  const held = (key, yes, now) => {
    if (!yes) delete since[key];
    else since[key] ??= now;
    return yes ? now - since[key] : -1;
  };

  function say(kind, detail, now, urgent = false, key = kind) {
    if (now - (last[key] ?? -Infinity) < GAP[kind] * SEC) return;
    if (tell(detail, urgent)) last[key] = now;
    else if (urgent) owed = { key, detail, until: now + 5 * SEC };
  }

  async function arrived(count, was, now) {
    const me = name();
    const id = await who().catch(() => null);
    const others = id?.known.filter((n) => n !== me) ?? [];
    const mine = !id || id.known.includes(me);
    if (id && mine) owner();
    else if (id && !was) stranger(others); // Vicky nahi, koi aur: sirf Vicky PC chalwa sakte hain
    if (was) {
      const extra = others.length ? `${others.join(" and ")} just came into view with ${me}` : `someone else just came into view with ${me}; you do not know who`;
      return say("more", extra, now, true);
    }
    if (others.length && !mine) return say("came", `${others.join(" and ")} just came in front of ${me}'s camera; ${me} is not there`, now, true);
    if (!mine && id.strangers >= count) return say("came", `someone you do not recognise is in front of ${me}'s camera; it does not look like ${me}`, now, true);
    if (back()) return; // jhagde ke baad lauta: Sara manayegi
    if (was === null) return say("came", `the camera just came on and you can see ${me}`, now, true);
    const gap = Math.round((now - goneAt) / SEC);
    say("came", `${me} just came back into view after about ${gap} seconds away`, now, true);
  }

  function people(s, now) {
    const { people: n } = s;
    if (n === 0) {
      held("more", false, now);
      if (held("none", true, now) > 2500 && here !== 0) {
        const was = here;
        here = 0;
        goneAt = now;
        home = null;
        away = false;
        if (was && !left()) say("gone", `${name()} just got up and walked out of the camera's view; the chair is empty`, now, true);
      }
      return;
    }
    held("none", false, now);
    if (!here) {
      if (held("some", true, now) > 350) {
        const was = here;
        here = n;
        held("some", false, now);
        arrived(n, was, now);
      }
      return;
    }
    // Ginti ek pal ko galat ho sakti hai: thoda rukkar maano.
    if (n > here && held("more", true, now) > 1200) {
      here = n;
      held("more", false, now);
      arrived(n, 1, now);
    } else if (n <= here) held("more", false, now);
    if (n < here && held("fewer", true, now) > 4000) here = n;
    else if (n >= here) held("fewer", false, now);
  }

  /** Kursi se utha, khidki ke paas gaya, wapas baitha. */
  function place(s, now) {
    if (!here || !s.people) return;
    const me = name();
    // Neeche dekhne ya mudne par chehra chhup jaata hai; tab poore shareer se andaaza.
    const mid = (b) => b && b[0] + b[2] / 2;
    const size = s.face?.size ?? 0;
    const area = s.box ? s.box[2] * s.box[3] : 0;
    if (!home) {
      if (size > 0.06 && held("settle", true, now) > 2500) home = { x: mid(s.face.box), size, bx: mid(s.box), area };
      return;
    }
    const small = area && home.area && area < home.area * 0.6;
    let far, aside;
    if (size) {
      far = size < home.size * 0.6 && (small || !area || !home.area);
      aside = Math.abs(mid(s.face.box) - home.x) > 0.24;
    } else if (area && home.area) {
      far = small;
      aside = Math.abs(mid(s.box) - home.bx) > 0.24;
    } else return;
    if (!away) {
      if (held("off", far || aside, now) > 1300) {
        away = true;
        held("off", false, now);
        say("moved", `${me} just got up from their seat and is now ${aside && !far ? "off to one side" : "standing further away in the room"}; look at the picture to see where`, now, true);
      } else if (!far && !aside && size && area) {
        const drift = (was, is) => (was ? was * 0.97 + is * 0.03 : is);
        home = { x: drift(home.x, mid(s.face.box)), size: drift(home.size, size), bx: drift(home.bx, mid(s.box)), area: drift(home.area, area) };
      }
      return;
    }
    if (held("back", !far && !aside, now) > 700) {
      away = false;
      held("back", false, now);
      say("moved", `${me} just came back and sat down in front of you again`, now, true, "sat");
    } else if (held("new", size > 0.06, now) > 20_000) {
      home = { x: mid(s.face.box), size, bx: mid(s.box), area }; // ab yahin baitha hai
      away = false;
      held("new", false, now);
    }
  }

  function feeling(s, now) {
    const me = name();
    const f = s.face;
    const now_ = expressions(f);
    for (const [mood, [sure, secs]] of Object.entries(MOOD)) {
      if (held(mood, now_.has(mood) && f.sure >= sure, now) < secs * SEC || since[`${mood}-told`]) continue;
      since[`${mood}-told`] = now;
      const words = {
        happy: `${me} just broke into a smile`,
        surprised: `${me} suddenly looks surprised`,
        sad: `${me}'s face has been sad for a while`,
        angry: `${me}'s face looks annoyed and tight`,
        laughing: `${me} is laughing, mouth open in a big smile`,
        fear: `${me} looks worried or scared`,
        crying: `${me} has looked very sad for a while and may be crying; look at the picture to check, and be gentle`,
      };
      say(mood, words[mood], now, mood === "crying");
    }
    // Muskaan hati: agli muskaan nayi ginegi.
    for (const mood of Object.keys(MOOD))
      if (held(`${mood}-off`, !now_.has(mood) || f.sure < MOOD[mood][0] - 0.2, now) > 2500) delete since[`${mood}-told`];

    const silent = quiet(); // bolte waqt muh khulta hai, wo jamhai nahi
    if (held("yawn", silent && f?.mouth >= 45, now) > 1300) say("yawn", `${me} is yawning, mouth wide open`, now);
    if (held("shut", Boolean(f?.shut), now) > 5000) say("shut", `${me}'s eyes have been closed for a few seconds, maybe dozing off`, now);
  }

  function hands(s, now) {
    const me = name();
    const signs = { "thumbs up": "is giving you a thumbs up", victory: "is making a victory sign with two fingers", "open palm": "is waving at you, hand up, palm open" };
    for (const [sign, words] of Object.entries(signs))
      if (held(sign, s.hand === sign, now) > 500) say("hand", `${me} ${words}`, now, true, sign);
    if (held("raised", s.raised && !s.hand, now) > 900) say("raised", `${me} has a hand up in the air`, now);
  }

  function objects(s, now) {
    const me = name();
    for (const thing of s.things) {
      const seenAt = things.get(thing);
      const n = seenAt && now - seenAt < 3000 ? (hits.get(thing) ?? 0) + 1 : 1;
      hits.set(thing, n);
      const fresh = !seenAt || now - (last[`first-${thing}`] ?? -Infinity) > 0;
      things.set(thing, now);
      if (n !== 3 || !fresh) continue;
      // Pehle 6 second mein jo dikha wo pehle se kamre mein tha.
      const known = last[`first-${thing}`] !== undefined && now - last[`first-${thing}`] < 60 * SEC;
      last[`first-${thing}`] = now;
      if (now - startAt > 6 * SEC && !known) say("thing", `${thing} just appeared in view with ${me}`, now, false, `thing-${thing}`);
    }
  }

  return {
    step(s, now) {
      startAt ||= now;
      people(s, now);
      place(s, now);
      feeling(s, now);
      hands(s, now);
      objects(s, now);
      if (owed && now > owed.until) owed = null;
      else if (owed && tell(owed.detail, true)) {
        last[owed.key] = now;
        owed = null;
      }
      label = !s.people ? "I can't see anyone" : s.people > 1 ? `I see ${s.people} people` : s.hand ? `I see you: ${s.hand}` : away ? "I see you, further away" : s.face && s.face.sure > 0.6 && SHOWN[[...expressions(s.face)][0]] ? `I see you ${SHOWN[[...expressions(s.face)][0]]}` : "I see you";
    },
    get people() {
      return here;
    },
    get label() {
      return label;
    },
  };
}
