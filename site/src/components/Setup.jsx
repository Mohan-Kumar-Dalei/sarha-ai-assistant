import { Monitor, KeyRound, Brain, Smartphone, PackageCheck, Sparkles } from "lucide-react";
import { Ext, Reveal, SectionHead } from "./ui.jsx";
import { GEMINI, NGROK, OPENROUTER, PINECONE } from "../links.js";

const NEEDS = [
  [Monitor, true, "Windows 10 or 11", <>64-bit PC with a mic. A webcam is optional but recommended.</>],
  [KeyRound, true, "Gemini API key", <>Sara's brain and voice. Free from <Ext href={GEMINI}>Google AI Studio</Ext>.</>],
  [Brain, false, "Pinecone API key", <>Long-term memory search in any language. Free plan at <Ext href={PINECONE}>pinecone.io</Ext>.</>],
  [Sparkles, false, "OpenRouter API key", <>A backup brain for research and building websites when Gemini is busy. Free at <Ext href={OPENROUTER}>openrouter.ai</Ext>.</>],
  [PackageCheck, "included", "Everything else", <>Database (MongoDB), Python, Node.js and the face models come inside the installer. Nothing extra to install.</>],
  [Smartphone, false, "ngrok account", <>Only for the phone app: a secure link to your PC. Free at <Ext href={NGROK}>ngrok.com</Ext>.</>],
];

const STEPS = [
  ["Get your Gemini key", <>Open <Ext href={GEMINI}>Google AI Studio</Ext>, sign in with Google, press <b>Create API key</b> and copy it. Keep it private, like a password.</>],
  ["Get your Pinecone key", <>Sign up at <Ext href={PINECONE}>Pinecone</Ext> (free Starter plan), open <b>API Keys</b> and copy the key. Sara creates her memory index by herself.</>],
  ["Get your OpenRouter key (optional)", <>Sign in at <Ext href={OPENROUTER}>OpenRouter</Ext> with Google or GitHub, open <b>Settings → Keys</b>, press <b>Create Key</b>, give it any name and copy the key (it starts with <b>sk-or-</b>). No payment needed: Sara only uses the free models, as a backup when Gemini is busy.</>],
  ["Download and install Sara", <>Download <b>Sara-Setup.exe</b> and run it. It installs everything Sara needs in one go: database, Python, Node.js and all models. Windows may say <b>"Windows protected your PC"</b> because Sara is new and not code-signed yet. Click <b>More info</b>, then <b>Run anyway</b>, and finish the installer.</>],
  ["First start: paste your keys", <>Sara opens a welcome screen. Paste your <b>Gemini</b> key (and <b>Pinecone</b> and <b>OpenRouter</b>, if you have them) and press <b>Start Sara</b>. To change keys later: tray icon → <b>API keys and Gmail…</b></>],
  ["Allow mic and camera, and say hi", <>Allow the microphone (and the camera, if you like), then say <b>"Hi Sara"</b>. To teach her your face, turn the camera on and say <b>"Sara, mera chehra yaad rakho"</b> ("remember my face"). Want a different name for her? Change it in <b>Settings → You → Her name</b>, and she answers to that name from then on.</>],
];

export function Needs() {
  return (
    <section id="need" className="border-y border-line bg-gradient-to-b from-ink-2 to-ink py-20 md:py-28">
      <div className="wrap">
        <SectionHead eyebrow="Before you start" title="What you need">
          Everything here has a free plan. Your keys stay on your own PC and are never sent anywhere else.
        </SectionHead>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {NEEDS.map(([Icon, must, title, text], i) => (
            <Reveal key={title} delay={i * 60} className="glass p-6">
              <div className="flex items-center justify-between">
                <Icon size={22} className="text-cyan" strokeWidth={1.8} />
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${must === "included" ? "border-mint/40 bg-mint/10 text-mint" : must ? "border-ember/40 bg-ember/10 text-ember" : "border-line text-muted"}`}
                >
                  {must === "included" ? "Included" : must ? "Required" : "Optional"}
                </span>
              </div>
              <h3 className="mt-4 font-display text-xl font-bold leading-tight">{title}</h3>
              <p className="mt-2 text-[15px] text-muted">{text}</p>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

export function Steps() {
  return (
    <section id="setup" className="py-20 md:py-28">
      <div className="mx-auto w-[min(820px,100%-48px)]">
        <SectionHead eyebrow="Setup guide" title="Up and running in about 5 minutes" />
        <ol className="relative">
          <span aria-hidden="true" className="absolute bottom-3 left-[23px] top-3 w-0.5 bg-gradient-to-b from-sky to-ember opacity-40" />
          {STEPS.map(([title, text], i) => (
            <Reveal as="li" key={title} className="relative pb-10 pl-20 last:pb-0">
              <span className="absolute -top-1 left-0 grid size-12 place-content-center rounded-full border-2 border-sky/50 bg-ink font-display text-[22px] font-bold text-cyan shadow-[0_0_24px_-4px_rgb(56_170_255/0.5)]">
                {i + 1}
              </span>
              <h3 className="font-display text-[23px] font-bold leading-tight">{title}</h3>
              <p className="mt-2 text-muted [&_b]:font-semibold [&_b]:text-fg">{text}</p>
            </Reveal>
          ))}
        </ol>
      </div>
    </section>
  );
}
