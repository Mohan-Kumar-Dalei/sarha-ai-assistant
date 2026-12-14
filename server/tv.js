/**
 * News TV: channel apna live TV YouTube par muft chalate hain (official channel).
 * Yahan se pata karte hain ki abhi kaunsa live video chal raha hai, aur taaza surkhiyan.
 */

export const CHANNELS = [
  { id: "aajtak", name: "Aaj Tak", lang: "hi" },
  { id: "abpnews", name: "ABP News", lang: "hi" },
  { id: "ndtvindia", name: "NDTV India", lang: "hi" },
  { id: "ddnews", name: "DD News", lang: "hi" },
  { id: "zeenews", name: "Zee News", lang: "hi" },
  { id: "indiatv", name: "India TV", lang: "hi" },
  { id: "IndiaToday", name: "India Today", lang: "en" },
  { id: "NDTV", name: "NDTV 24x7", lang: "en" },
  { id: "aljazeeraenglish", name: "Al Jazeera", lang: "en" },
  { id: "SkyNews", name: "Sky News", lang: "en" },
];

const AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";
const FRESH = 5 * 60_000;
const kept = new Map();

async function remember(key, make) {
  const old = kept.get(key);
  if (old && Date.now() - old.at < FRESH) return old.value;
  const value = await make();
  kept.set(key, { at: Date.now(), value });
  return value;
}

const unescape = (s) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

async function page(url) {
  const res = await fetch(url, { headers: { "user-agent": AGENT, "accept-language": "en" }, signal: AbortSignal.timeout(9000) });
  if (!res.ok) throw new Error(`${res.status}`);
  return res.text();
}

/** Ek channel par abhi kya live hai. */
export function live(id) {
  const ch = CHANNELS.find((c) => c.id.toLowerCase() === String(id).toLowerCase());
  if (!ch) return Promise.resolve(null);
  return remember(`live:${ch.id}`, async () => {
    try {
      const html = await page(`https://www.youtube.com/@${ch.id}/live`);
      const video = html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/)?.[1];
      const title = unescape(html.match(/<meta name="title" content="([^"]*)"/)?.[1] ?? "");
      const ok = video && /"isLiveNow":true/.test(html) && !/"playableInEmbed":false/.test(html);
      return { ...ch, video: ok ? video : null, title: ok ? title : "" };
    } catch {
      return { ...ch, video: null, title: "" };
    }
  });
}

export const allLive = () => Promise.all(CHANNELS.map((c) => live(c.id)));

/** Desh ki taaza surkhiyan (Google News ka khula feed, sirf padhne ke liye). */
export function headlines(lang = "hi") {
  const hl = lang === "en" ? "hl=en-IN&gl=IN&ceid=IN:en" : "hl=hi&gl=IN&ceid=IN:hi";
  return remember(`news:${lang}`, async () => {
    try {
      const xml = await page(`https://news.google.com/rss?${hl}`);
      return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 14).map(([, item]) => {
        const title = unescape(item.match(/<title>([\s\S]*?)<\/title>/)?.[1] ?? "");
        const source = unescape(item.match(/<source[^>]*>([\s\S]*?)<\/source>/)?.[1] ?? "");
        const when = item.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] ?? "";
        return { title: source && title.endsWith(` - ${source}`) ? title.slice(0, -source.length - 3) : title, source, when };
      });
    } catch {
      return [];
    }
  });
}

/** Sara ki baat mein: koi channel naam se ("aaj tak", "ndtv") ya bhasha se. */
export function pick(name = "", lang = "hi") {
  const want = String(name).toLowerCase().replace(/[^a-z0-9]/g, "");
  if (want) {
    const hit = CHANNELS.find((c) => c.name.toLowerCase().replace(/[^a-z0-9]/g, "") === want || c.id.toLowerCase() === want) ??
      CHANNELS.find((c) => c.name.toLowerCase().replace(/[^a-z0-9]/g, "").includes(want) || want.includes(c.name.toLowerCase().replace(/[^a-z0-9]/g, "")));
    if (hit) return hit;
  }
  return CHANNELS.find((c) => c.lang === (lang === "en" ? "en" : "hi"));
}
