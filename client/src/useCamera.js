import { useCallback, useEffect, useRef, useState } from "react";

const ON = "sarha-camera";
const WHICH = "sarha-camera-id";
const HELP = {
  NotAllowedError: "Your camera is blocked. Allow it in Windows Settings, Privacy & security, Camera, then turn it on again.",
  NotFoundError: "No camera found. Plug one in, then turn it on again.",
  NotReadableError: "Another app is using your camera. Close it, then turn it on again.",
};

/** PC ke camere: [{ id, label }] */
export async function listCameras() {
  const all = await navigator.mediaDevices.enumerateDevices();
  return all
    .filter((d) => d.kind === "videoinput" && d.label && !/privacy view/i.test(d.label)) // wo asli camera nahi hai
    .map((d) => ({ id: d.deviceId, label: d.label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)$/i, "") }));
}

/**
 * Sara ki aankhein. Tasveer kahin save nahi hoti; sirf baat karte waqt Google ko jaati hai.
 * grab() abhi ki chhoti tasveer deta hai (base64 jpeg), camera band ho to "".
 */
export function useCamera() {
  const [on, setOn] = useState(() => localStorage.getItem(ON) === "1");
  const [id, setId] = useState(() => localStorage.getItem(WHICH) || "");
  const [problem, setProblem] = useState("");
  const video = useRef(null);
  const canvas = useRef(null);

  const toggle = useCallback(() => {
    setProblem("");
    setOn((was) => {
      localStorage.setItem(ON, was ? "0" : "1");
      return !was;
    });
  }, []);

  const choose = useCallback((next) => {
    localStorage.setItem(WHICH, next);
    setId(next);
  }, []);

  useEffect(() => {
    if (!on) return;
    let stream;
    let closed = false;
    const el = video.current;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { ...(id && { deviceId: { ideal: id } }), width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { max: 15 } } });
        if (closed) return stream.getTracks().forEach((t) => t.stop());
        el.srcObject = stream;
        stream.getVideoTracks()[0].onended = () => !closed && setOn(false); // camera nikala
      } catch (err) {
        if (closed) return;
        setProblem(HELP[err.name] || "Couldn't start your camera. Turn it on again.");
        setOn(false);
      }
    })();
    return () => {
      closed = true;
      stream?.getTracks().forEach((t) => t.stop());
      el.srcObject = null;
    };
  }, [on, id]);

  const grab = useCallback(() => {
    const el = video.current;
    if (!el?.srcObject || el.readyState < 2) return "";
    const c = (canvas.current ??= document.createElement("canvas"));
    c.width = 640;
    c.height = Math.round((640 * el.videoHeight) / el.videoWidth);
    c.getContext("2d").drawImage(el, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.7).split(",")[1];
  }, []);

  return { on, id, problem, toggle, choose, grab, video };
}
