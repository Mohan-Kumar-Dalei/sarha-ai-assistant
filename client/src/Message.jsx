import { memo, useState } from "react";
import { AudioLines, Check, Copy } from "lucide-react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import Sites, { splitSources } from "./Sites.jsx";

function Code({ node, children, ...props }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    const text = node.children[0]?.children?.map((c) => c.value ?? "").join("") ?? "";
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  return (
    <div className="code">
      <button type="button" onClick={copy}>
        {copied ? <Check size={15} /> : <Copy size={15} />}
        {copied ? "Copied" : "Copy"}
      </button>
      <pre {...props}>{children}</pre>
    </div>
  );
}

const parts = {
  pre: Code,
  a: ({ node, ...props }) => <a {...props} target="_blank" rel="noreferrer" />,
  // Jawab mein likhi tasveer apne aap internet se na khule.
  img: ({ alt }) => <span>{alt}</span>,
};

const time = (at) => new Date(at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

export default memo(function Message({ role, text, via, at }) {
  const [body, sites] = role === "sarha" && via === "work" ? splitSources(text) : [text, []];
  return (
    <article className={`msg ${role}`} aria-label={role === "user" ? "You said" : "Sara said"}>
      {role === "user" ? (
        <p>{text}</p>
      ) : (
        <Markdown remarkPlugins={[remarkGfm]} components={parts}>
          {body}
        </Markdown>
      )}
      <Sites sites={sites} />
      {at && (
        <footer>
          {via === "call" && <AudioLines size={12} aria-label="Said by voice" />}
          {time(at)}
        </footer>
      )}
    </article>
  );
});
