/** eyes.worker.js se baat: camera ki abhi ki tasveer do, jo dikha wo lo. */
let worker;
let nextId = 1;
const waiting = new Map();

function start() {
  worker = new Worker(new URL("./eyes.worker.js", import.meta.url), { type: "module" });
  worker.onmessage = ({ data: { id, got, error } }) => {
    const w = waiting.get(id);
    waiting.delete(id);
    if (error) w?.reject(new Error(error));
    else w?.resolve(got);
  };
  worker.onerror = (e) => {
    e.preventDefault();
    stopEyes(e.message || "worker stopped");
  };
}

/** Camera band: memory aur processor chhodo. */
export function stopEyes(why = "camera off") {
  worker?.terminate();
  worker = undefined;
  for (const w of waiting.values()) w.reject(new Error(why));
  waiting.clear();
}

/** want: "look" ya "faces". wide: sabse lambi taraf kitne pixel (photo ke liye zyada, taaki chhota chehra bhi saaf aaye). */
export async function ask(video, want, wide = 640) {
  // video, ya photo (Blob/File/ImageBitmap)
  const w = video.videoWidth ?? video.width;
  const h = video.videoHeight ?? video.height;
  const k = w && h ? Math.min(1, wide / Math.max(w, h)) : 1;
  const frame = w && h ? await createImageBitmap(video, { resizeWidth: Math.round(w * k), resizeHeight: Math.round(h * k) }) : await createImageBitmap(video);
  if (!worker) start();
  return new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    worker.postMessage({ id, want, frame }, [frame]);
  });
}
