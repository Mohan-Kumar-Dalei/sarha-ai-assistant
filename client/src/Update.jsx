import { useCallback, useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import { Download } from "lucide-react";

/** Naya version mila? (electron/update.js) "Later" dabane par Sara ke agli baar khulne tak chup. */
export function useUpdate() {
  const [found, setFound] = useState(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!window.desktop?.onUpdate) return;
    const take = (s) => {
      if (s?.state !== "new") return;
      setFound(s);
      setShown(true);
    };
    window.desktop.onUpdate(take);
    window.desktop.update().then(take, () => {});
  }, []);
  return [shown ? found : null, useCallback(() => setShown(false), [])];
}

const STEPS = [
  ["Wait for the download", "Sara-Setup.exe is downloading in your browser (about 240 MB)."],
  ["Open Sara-Setup.exe", "If Windows shows a blue warning, choose More info, then Run anyway. If it says Sara is running, press OK."],
  ["Press Next, then Install", "Sara opens again in the new version. Your chats, memories and keys stay."],
];

/** Poori screen: naya version, kya naya hai, Download. Download ke baad install ke steps. */
export default function Update({ found, onClose }) {
  const [going, setGoing] = useState(false);
  const main = useRef(null);
  useEffect(() => main.current?.focus(), [going]);
  const download = () => {
    window.desktop.update("download");
    setGoing(true);
  };
  return (
    <div className="update-screen" role="dialog" aria-modal="true" aria-labelledby="update-title" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="box">
        <p className="versions">
          {found.version} <span aria-label="to">→</span> <strong>{found.next}</strong>
        </p>
        <h2 id="update-title">{going ? "Install the new version" : "A new version of Sara is ready"}</h2>
        {going ? (
          <ol>
            {STEPS.map(([title, text]) => (
              <li key={title}>
                <strong>{title}</strong>
                <span>{text}</span>
              </li>
            ))}
          </ol>
        ) : (
          found.notes && (
            <div className="notes" tabIndex={0} aria-label="What's new">
              <Markdown allowedElements={["p", "ul", "li", "strong", "em"]} unwrapDisallowed>
                {found.notes}
              </Markdown>
            </div>
          )
        )}
        <div className="acts">
          {going ? (
            <>
              <button type="button" className="go" ref={main} onClick={onClose}>
                Back to Sara
              </button>
              <button type="button" className="later" onClick={download}>
                Download again
              </button>
            </>
          ) : (
            <>
              <button type="button" className="go" ref={main} onClick={download}>
                <Download size={20} /> Download
              </button>
              <button type="button" className="later" onClick={onClose}>
                Later
              </button>
            </>
          )}
        </div>
        {!going && <p className="hint">This opens Sara&apos;s website and downloads the installer.</p>}
      </div>
    </div>
  );
}
