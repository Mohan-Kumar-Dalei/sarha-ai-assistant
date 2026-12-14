import { useState } from "react";
import { ChevronDown } from "lucide-react";

const MOST = 6;

/** Safed par safed, ya bilkul khaali nishaan: dikhega hi nahi. */
function blank(img) {
  const c = document.createElement("canvas");
  c.width = c.height = 16;
  const pen = c.getContext("2d");
  pen.fillStyle = "#fff";
  pen.fillRect(0, 0, 16, 16);
  pen.drawImage(img, 0, 0, 16, 16);
  return pen.getImageData(0, 0, 16, 16).data.every((v) => v > 235);
}

/** Website ka chhota nishaan; na mile to naam ka pehla akshar. */
function Icon({ host }) {
  const [bad, setBad] = useState(false);
  if (bad || !host) return <b aria-hidden="true">{(host || "?")[0].toUpperCase()}</b>;
  return <img src={`/api/icon/${host}`} alt="" onError={() => setBad(true)} onLoad={(e) => blank(e.target) && setBad(true)} />;
}

/**
 * Kaun-kaun si website dekhi: gol nishaan, dabane par poori list.
 * sites: [{ url, host, title, state }]; state: found | reading | read. live = abhi chal raha hai
 */
export default function Sites({ sites, live = false }) {
  const [open, setOpen] = useState(false);
  if (!sites.length) return null;
  const read = sites.filter((s) => s.state === "read" || s.state === "reading").length;
  const label = live ? (read ? `Read ${read} of ${sites.length}` : `Found ${sites.length}`) : `${sites.length} ${sites.length === 1 ? "source" : "sources"}`;
  return (
    <div className="sites">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="circles">
          {sites.slice(0, MOST).map((s) => (
            <i key={s.url} className={s.state} title={s.host}>
              <Icon host={s.host} />
            </i>
          ))}
          {sites.length > MOST && <i className="more">+{sites.length - MOST}</i>}
        </span>
        {label}
        <ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <ul>
          {sites.map((s) => (
            <li key={s.url}>
              <a href={s.url} target="_blank" rel="noreferrer">
                <i>
                  <Icon host={s.host} />
                </i>
                <span>
                  {s.title || s.host}
                  <small>
                    {s.host}
                    {live && { reading: ", reading now", read: ", read" }[s.state]}
                  </small>
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const LINK = /^- \[([^\]]*)\]\((https:\/\/[^\s)]+)(?: "([^"]*)")?\)$/;

/** Sara ke jawab se neeche wali "Sources" list alag karo: [jawab, sites] */
export function splitSources(text) {
  const [body, list] = text.split("\n\n**Sources**\n\n");
  if (!list) return [text, []];
  const sites = list
    .split("\n")
    .map((line) => line.match(LINK))
    .filter(Boolean)
    .map(([, title, url, host]) => ({ title, url, host: host || new URL(url).hostname.replace(/^www\./, "") }));
  return [body, sites];
}
