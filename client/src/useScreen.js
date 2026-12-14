import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Screen dikhana. App khulne par hamesha band; user khud chalu kare. Tasveer kahin save nahi hoti.
 * grab() abhi ki screen deta hai (base64 jpeg), band ho to "".
 */
export function useScreen() {
  const [on, setOn] = useState(false);
  const [problem, setProblem] = useState("");
  const stream = useRef(null);
  const video = useRef(null);
  const preview = useRef(null); // app mein chhoti tasveer
  const canvas = useRef(null);

  const stop = useCallback(() => {
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = video.current = null;
    if (preview.current) preview.current.srcObject = null;
    setOn(false);
    window.desktop?.stoppedSharing(); // border hatao
  }, []);

  const toggle = useCallback(async () => {
    setProblem("");
    if (stream.current) return stop();
    try {
      const got = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { max: 5 } }, audio: false });
      stream.current = got;
      got.getVideoTracks()[0].onended = stop;
      const el = document.createElement("video");
      el.muted = true;
      el.srcObject = got;
      await el.play();
      video.current = el;
      preview.current.srcObject = got;
      setOn(true);
    } catch (err) {
      stop();
      if (err.name !== "AbortError") setProblem("Couldn't show your screen. Press Show my screen again.");
    }
  }, [stop]);

  useEffect(() => stop, [stop]);

  const grab = useCallback(() => {
    const el = video.current;
    if (!el || el.readyState < 2 || !el.videoWidth) return "";
    const c = (canvas.current ??= document.createElement("canvas"));
    const scale = Math.min(1, 1440 / el.videoWidth);
    c.width = Math.round(el.videoWidth * scale);
    c.height = Math.round(el.videoHeight * scale);
    c.getContext("2d").drawImage(el, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.65).split(",")[1];
  }, []);

  return { on, problem, toggle, grab, preview };
}
