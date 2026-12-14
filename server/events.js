/** Server se screen aur desktop app tak khabar: yaad, reminder, naya message. */
const pages = new Set();

export function connect(req, res) {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.flushHeaders();
  pages.add(res);
  const beat = setInterval(() => res.write(":\n\n"), 25_000);
  req.on("close", () => {
    clearInterval(beat);
    pages.delete(res);
  });
}

export const someoneThere = () => pages.size > 0;

export function tell(data) {
  for (const page of pages) page.write(`data: ${JSON.stringify(data)}\n\n`);
}

const asked = new Map();
let nextId = 1;
process.parentPort?.on("message", ({ data }) => {
  if (data?.type !== "answer") return;
  asked.get(data.id)?.(data.result);
  asked.delete(data.id);
});

/** Desktop app se kaam karwao aur jawab ka intezaar karo. Bina desktop app ke null. */
export function askApp(data, wait) {
  if (!process.parentPort) return Promise.resolve(null);
  return new Promise((done) => {
    const id = nextId++;
    const timer = setTimeout(() => {
      asked.delete(id);
      done({ error: "It took too long." });
    }, wait);
    asked.set(id, (result) => {
      clearTimeout(timer);
      done(result);
    });
    process.parentPort.postMessage({ ...data, id });
  });
}

/** Desktop app (electron/main.js) ko: browser kholo, notification dikhao. Bina desktop app ke false. */
export function toApp(data) {
  if (!process.parentPort) return false;
  process.parentPort.postMessage(data);
  return true;
}
