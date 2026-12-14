// Baaki programs ki awaaz (Chrome, Spotify, VLC...): Vicky ya Sara bolein to dheemi, phir wapas (sound.ps1).
// Sara ki apni awaaz kabhi dheemi nahi hoti: uske saare process chhod diye jaate hain.
import { spawn } from "node:child_process";
import path from "node:path";
import { createInterface } from "node:readline";
import { app } from "electron";

let child;
let low = false;

function helper() {
  if (child) return child;
  const c = (child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(import.meta.dirname, "sound.ps1")], { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] }));
  createInterface({ input: c.stdout }).on("line", () => {});
  c.on("exit", () => {
    if (child === c) child = undefined;
  });
  c.stdin.on("error", () => {});
  return c;
}

const mine = () => app.getAppMetrics().map((m) => m.pid).join(",");

/** level < 1: jo baj raha hai use itna dheema; 1: wapas jaisa tha. */
export function duck(level) {
  if (level >= 1) {
    if (!low) return;
    low = false;
    helper().stdin.write("restore\n");
    return;
  }
  low = true;
  helper().stdin.write(`duck ${Math.max(0.15, Math.min(1, level)).toFixed(2)} ${mine()}\n`);
}

/** Sara band ho rahi hai: sab ki awaaz wapas (helper stdin band hote hi khud wapas karta hai). */
export function stop() {
  child?.stdin.end();
}
