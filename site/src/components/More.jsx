import { useEffect, useState } from "react";
import { Download, Smartphone, Plus, ShieldCheck } from "lucide-react";
import { Button, Ext, Reveal, SectionHead } from "./ui.jsx";
import { APK, EXE, NGROK, RELEASES, REPO } from "../links.js";

export function Phone() {
  return (
    <section id="phone" className="border-y border-line bg-gradient-to-b from-ink-2 to-ink py-20 md:py-28">
      <div className="wrap grid items-center gap-14 lg:grid-cols-[1.2fr_0.8fr]">
        <Reveal>
          <p className="eyebrow">Optional</p>
          <h2 className="mt-3 font-display text-[clamp(34px,4.2vw,52px)] font-bold leading-[1.05]">Sara on your phone</h2>
          <p className="mt-4 text-lg text-muted">Talk to the Sara on your PC from anywhere with the Android app. Your PC must be on, with Sara running.</p>
          <ol className="mt-6 grid list-decimal gap-3 pl-5 text-muted marker:font-bold marker:text-cyan [&_b]:font-semibold [&_b]:text-fg">
            <li>
              Make a free <Ext href={NGROK}>ngrok account</Ext>, install ngrok, and run the <b>ngrok config add-authtoken …</b> command it shows you, once.
            </li>
            <li>
              In the ngrok dashboard open <b>Domains</b> and copy your free fixed domain (like{" "}
              <code className="rounded-md bg-sky/10 px-1.5 font-mono text-[0.9em]">name.ngrok-free.app</code>).
            </li>
            <li>
              In Sara open <b>Settings → Phone</b>, paste the domain, then turn on <b>Phone access</b>.
            </li>
            <li>
              Install the Sara phone app. Type in the <b>link</b> shown in Settings, press <b>Copy key</b>, and paste the key in the app.
            </li>
          </ol>
          <Button href={APK} variant="ghost" className="mt-8">
            <Smartphone size={18} /> Download the Android app
          </Button>
        </Reveal>

        <Reveal delay={120} className="grid place-items-center" aria-hidden="true">
          <div className="relative grid h-[470px] w-[240px] -rotate-4 content-center justify-items-center gap-3.5 rounded-[40px] border border-cyan/25 bg-gradient-to-br from-[#0f1d2c] to-ink p-5 text-center shadow-[0_40px_80px_-30px_rgb(56_170_255/0.45),0_0_0_8px_#0b1119]">
            <span className="absolute left-1/2 top-3 h-5 w-20 -translate-x-1/2 rounded-xl bg-black" />
            <img src="/sara-logo.svg" alt="" width="96" height="96" className="animate-float" />
            <p className="font-display text-[26px] font-bold">Sara</p>
            <span className="h-2.5 w-36 rounded-md bg-sky/20" />
            <span className="h-2.5 w-24 rounded-md bg-sky/20" />
            <span className="mt-6 grid size-14 place-content-center rounded-full bg-gradient-to-br from-cyan to-sky text-ink shadow-[0_0_30px_-4px_rgb(56_170_255/0.8)]">
              <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3Zm7 9a7 7 0 0 1-14 0m7 7v2" />
              </svg>
            </span>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

// Sara ki update screen yahan ?update=1 ke saath laati hai (electron/update.js): installer khud utarna shuru ho.
const UPDATING = new URLSearchParams(location.search).has("update");

export function DownloadCta() {
  useEffect(() => {
    if (!UPDATING) return;
    document.getElementById("download")?.scrollIntoView({ behavior: "instant" });
    history.replaceState(null, "", "/#download"); // reload par dobara download na ho
    const timer = setTimeout(() => location.assign(EXE), 800);
    return () => clearTimeout(timer);
  }, []);
  return (
    <section id="download" className="py-20 md:py-28">
      <div className="wrap">
        <Reveal className="relative mx-auto max-w-3xl overflow-hidden rounded-[28px] border border-sky/30 bg-panel px-6 py-14 text-center shadow-[0_40px_100px_-40px_rgb(56_170_255/0.5)] md:px-12">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(80%_100%_at_50%_0%,rgb(56_170_255/0.18),transparent_70%)]" />
          <div className="relative">
            <img src="/sara-logo.svg" alt="" width="84" height="84" className="mx-auto" />
            <h2 className="mt-5 font-display text-[clamp(34px,4.2vw,52px)] font-bold leading-[1.05]">{UPDATING ? "Your update is downloading" : "Download Sara"}</h2>
            <p className="mx-auto mt-4 max-w-xl text-muted" role={UPDATING ? "status" : undefined}>
              {UPDATING
                ? "When Sara-Setup.exe is ready, open it and press Next, then Install. Your chats, memories and keys stay. If the download didn't start, use the button below."
                : "Version 1.0.4 for Windows 10 and 11 (64-bit), about 240 MB. One installer with everything inside; you only add your keys."}
            </p>
            <div className="mt-8 flex flex-wrap justify-center gap-3.5">
              <Button href={EXE} className="w-full sm:w-auto">
                <Download size={20} strokeWidth={2.4} /> Download for Windows
              </Button>
              <Button href={APK} variant="ghost" className="w-full sm:w-auto">
                <Smartphone size={20} /> Android app
              </Button>
            </div>
            <p className="mt-6 inline-flex items-center gap-2 text-sm text-muted">
              <ShieldCheck size={16} className="text-mint" />
              Only download Sara from here or from <Ext href={RELEASES}>its GitHub Releases</Ext>.
            </p>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

const FAQ = [
  ["Is Sara free?", "Yes. Sara is free, and Gemini, Pinecone, OpenRouter and ngrok all have free plans. Free Gemini keys have daily limits, so on a very busy day a few features (like singing) may pause until the next day."],
  ["Where do my chats and photos go?", "Chats, memories, reminders and saved faces stay on your PC, in Sara's own folder. What you say, and any mail Sara reads for you, is sent to Gemini to get an answer. Pinecone stores only number codes of memories, not the words."],
  ['Why does Windows say "Windows protected your PC"?', "New apps without a paid code-signing certificate show this warning. Click More info, then Run anyway. Only download Sara from this page or its GitHub page."],
  ["Do I need to install MongoDB, Python or Node.js?", "No. The installer brings everything: Sara's own database, Python, Node.js and the face models. You only paste your keys."],
  ["How do I get new versions?", "Sara shows a full screen when a new version is out. Press Download: this website opens and the installer downloads. Run it and press Next; your chats, memories and keys stay. You can also check any time in Settings → Updates. (Versions 1.0.1 to 1.0.3 update by themselves.) The Android app, from version 1.3, also tells you when an update is ready; if yours is older, download it here once and install it over the old one."],
  ["Can she read and answer my mail?", "Yes, if you connect Gmail in Settings → Mail with your address and an app password. She tells you about new personal mail and reads any mail you ask for. She replies only when you tell her to, and only after you see the full reply and press Allow."],
  ["Can I give her a different name?", "Yes. Open Settings → You → Her name and type any name. She calls herself that and answers when you call her by it. Sara is just the default."],
  ["How do I change my keys?", "Right-click Sara's icon in the taskbar tray and choose API keys and Gmail…. Paste the new key and press Start Sara."],
  ["Does it work on Mac or Linux?", "Not yet. Sara is made for Windows 10 and 11, because she controls Windows apps directly."],
];

export function Faq() {
  const [open, setOpen] = useState(0);
  return (
    <section id="faq" className="border-t border-line bg-gradient-to-b from-ink-2 to-ink py-20 md:py-28">
      <div className="mx-auto w-[min(820px,100%-48px)]">
        <SectionHead eyebrow="Questions" title="FAQ" />
        <div className="grid gap-3">
          {FAQ.map(([q, a], i) => {
            const on = open === i;
            return (
              <Reveal key={q} className={`glass rounded-xl transition-colors ${on ? "border-sky/35" : ""}`}>
                <h3>
                  <button
                    type="button"
                    className="flex w-full cursor-pointer items-center justify-between gap-4 px-6 py-5 text-left text-base font-semibold"
                    aria-expanded={on}
                    aria-controls={`faq-${i}`}
                    onClick={() => setOpen(on ? -1 : i)}
                  >
                    {q}
                    <Plus size={20} className={`shrink-0 text-cyan transition-transform duration-200 ${on ? "rotate-45" : ""}`} />
                  </button>
                </h3>
                <div id={`faq-${i}`} hidden={!on}>
                  <p className="px-6 pb-5 text-muted">{a}</p>
                </div>
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}

export function Footer() {
  return (
    <footer className="border-t border-line py-10">
      <div className="wrap flex flex-wrap items-center justify-between gap-5">
        <a href="#top" className="flex items-center gap-2.5 font-display text-xl font-bold text-fg no-underline">
          <img src="/sara-logo.svg" alt="" width="28" height="28" /> Sara
        </a>
        <p className="text-sm text-muted">Made in India with care. Sara is an independent project.</p>
        <a className="text-sm text-muted no-underline hover:text-fg" href={REPO} target="_blank" rel="noopener noreferrer">
          Source on GitHub
        </a>
      </div>
    </footer>
  );
}
