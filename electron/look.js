/** Sara ke pointer ka roop (Settings > Appearance): style aur size. Agli baar khulne par bhi wahi. */
import fs from "node:fs";
import path from "node:path";
import { app } from "electron";

const STYLES = ["comet", "classic", "dot", "ring"];
const SIZES = ["small", "medium", "large"];
let now = null;
const file = () => path.join(app.getPath("userData"), "pointer.json");

export function pointerLook() {
  if (!now) {
    try {
      now = JSON.parse(fs.readFileSync(file(), "utf8"));
    } catch {
      now = {};
    }
  }
  return { style: STYLES.includes(now.style) ? now.style : "comet", size: SIZES.includes(now.size) ? now.size : "small" };
}

export function setPointerLook(next) {
  const was = pointerLook();
  now = { style: STYLES.includes(next?.style) ? next.style : was.style, size: SIZES.includes(next?.size) ? next.size : was.size };
  fs.writeFile(file(), JSON.stringify(now), () => {});
  return now;
}

/** Page mein chalne wala code: pehle roop lagao. */
export const lookCode = () => `sarhaPointer.look(${JSON.stringify(pointerLook().style)}, ${JSON.stringify(pointerLook().size)});`;
