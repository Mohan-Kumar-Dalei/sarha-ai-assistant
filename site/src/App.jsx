import Nav from "./components/Nav.jsx";
import Hero from "./components/Hero.jsx";
import Features from "./components/Features.jsx";
import { Needs, Steps } from "./components/Setup.jsx";
import { DownloadCta, Faq, Footer, Phone } from "./components/More.jsx";

export default function App() {
  return (
    <div id="top">
      <a href="#main" className="absolute -left-[999px] top-2 z-50 rounded-lg bg-sky px-3.5 py-2 text-ink focus:left-2">
        Skip to content
      </a>
      <Nav />
      <main id="main">
        <Hero />
        <Features />
        <Needs />
        <Steps />
        <Phone />
        <DownloadCta />
        <Faq />
      </main>
      <Footer />
    </div>
  );
}
