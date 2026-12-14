/**
 * Kuch "mic" nakli hote hain (jaise AMD Streaming Audio Device): sirf khamoshi bhejte hain.
 * Windows mein wahi default ho to Sara kuch nahi sunti. Ye pakadta hai, aur asli mic dhoondhta hai.
 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Itni der mein ek bhi sample shunya ke alawa aaya? (asli mic mein halki si sarsarahat hamesha hoti hai) */
export async function hearsAnything(analyser, ms, stop = () => false) {
  const buf = new Float32Array(analyser.fftSize);
  const end = performance.now() + ms;
  while (performance.now() < end) {
    await sleep(150);
    if (stop()) return true;
    analyser.getFloatTimeDomainData(buf);
    if (buf.some((v) => v !== 0)) return true;
  }
  return false;
}

/** Doosre mic mein se pehla jo sach mein kuch sun raha ho: { id, label } ya null. */
export async function findLiveMic(skipLabel) {
  const all = (await navigator.mediaDevices.enumerateDevices()).filter(
    (d) => d.kind === "audioinput" && d.deviceId && !["default", "communications"].includes(d.deviceId) && d.label !== skipLabel,
  );
  for (const d of all) {
    let stream;
    let ctx;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: d.deviceId } } });
      ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(analyser);
      if (await hearsAnything(analyser, 1500)) return { id: d.deviceId, label: d.label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)$/i, "") };
    } catch {
      // ye mic khul nahi paaya, agla
    } finally {
      stream?.getTracks().forEach((t) => t.stop());
      ctx?.close();
    }
  }
  return null;
}
