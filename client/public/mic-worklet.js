// Mic ki awaaz ko 16 kHz PCM ke chhote tukdon (40 ms) mein baantta hai, aur
// pehchaanta hai ki koi bol raha hai ya sirf shor hai. Sab isi PC par hota hai.
const N = 640;

class Mic extends AudioWorkletProcessor {
  constructor() {
    super();
    this.x = new Float32Array(N);
    this.n = 0;
    this.floor = 0.01;
  }

  /** Insaan ki awaaz mein har 2.5-12 ms par ek jaisi lehar dohrati hai; pankhe ya keyboard mein nahi. */
  pitch() {
    const x = this.x;
    let best = 0;
    for (let lag = 40; lag <= 200; lag += 2) {
      let xy = 0;
      let xx = 1e-9;
      let yy = 1e-9;
      for (let i = 0; i + lag < N; i += 2) {
        const a = x[i];
        const b = x[i + lag];
        xy += a * b;
        xx += a * a;
        yy += b * b;
      }
      best = Math.max(best, xy / Math.sqrt(xx * yy));
    }
    return best;
  }

  frame() {
    let sum = 0;
    const pcm = new Int16Array(N);
    for (let i = 0; i < N; i++) {
      const s = Math.max(-1, Math.min(1, this.x[i]));
      sum += s * s;
      pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    const level = Math.sqrt(sum / N);
    const voiced = level > 0.008 && level > this.floor * 2.2 && this.pitch() > 0.55;
    this.floor += (level - this.floor) * (level < this.floor ? 0.2 : 0.004);
    this.port.postMessage({ pcm: pcm.buffer, level, voiced }, [pcm.buffer]);
  }

  process([input]) {
    const ch = input[0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.x[this.n++] = ch[i];
      if (this.n === N) {
        this.frame();
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor("mic", Mic);
