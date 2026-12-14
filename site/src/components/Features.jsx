import { Mic, ScanFace, Search, LayoutTemplate, MousePointer2, Music } from "lucide-react";
import { Reveal, SectionHead } from "./ui.jsx";

const FEATURES = [
  [Mic, "Live voice calls", "Talk naturally and interrupt her any time. She speaks your language, keeps a mood, and remembers what matters to you."],
  [ScanFace, "Sees and knows you", "She recognises saved faces and notices a smile, a laugh or a sad face. A stranger at your PC? She can lock it."],
  [Search, "Researches the web", "Ask anything. She searches news, Wikipedia and articles, reads the pages and gives a short answer with sources."],
  [LayoutTemplate, "Builds websites", "Say what you want and get a premium React or MERN site, checked on desktop and mobile, then polished."],
  [MousePointer2, "Runs your PC", "Opens apps and files, types, clicks, browses, plays videos and sets reminders, while you just talk."],
  [Music, "Sings and more", "She sings any words you give her. Plus live gold and currency rates, weather, a News TV and seven animated HUDs. Call her Sara, or give her any name you like."],
];

export default function Features() {
  return (
    <section id="features" className="relative py-20 md:py-28">
      <div className="wrap">
        <SectionHead eyebrow="What Sara can do" title="A companion that actually gets things done">
          Sara is a real desktop app, not a chat page. With your permission she uses your mic, camera and screen to help in real time.
        </SectionHead>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(([Icon, title, text], i) => (
            <Reveal
              as="article"
              key={title}
              delay={(i % 3) * 80}
              className="glass group relative overflow-hidden p-7 transition duration-300 ease-out-soft hover:-translate-y-1 hover:border-sky/40"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-16 -top-16 size-40 rounded-full bg-sky/10 opacity-0 blur-2xl transition-opacity duration-500 group-hover:opacity-100"
              />
              <div className="mb-5 grid size-12 place-content-center rounded-2xl border border-sky/30 bg-gradient-to-br from-sky/25 to-ember/10 text-cyan">
                <Icon size={24} strokeWidth={1.8} />
              </div>
              <h3 className="font-display text-[23px] font-bold leading-tight">{title}</h3>
              <p className="mt-2.5 text-base text-muted">{text}</p>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
