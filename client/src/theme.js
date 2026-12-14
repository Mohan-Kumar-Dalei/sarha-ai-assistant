/** Dark, light, ya Windows jaisa. <html data-theme> par lagta hai; desktop app ki khidki ka rang bhi badalta hai. */
const KEY = "sarha-theme";
const light = matchMedia("(prefers-color-scheme: light)");

export const getTheme = () => {
  const saved = localStorage.getItem(KEY);
  return ["dark", "light", "system"].includes(saved) ? saved : "dark";
};

const apply = () => {
  const theme = getTheme();
  document.documentElement.dataset.theme = theme === "system" ? (light.matches ? "light" : "dark") : theme;
};

export function setTheme(theme) {
  localStorage.setItem(KEY, theme);
  window.desktop?.theme(theme);
  apply();
}

/** App khulte hi, kuch dikhne se pehle. */
export function startTheme() {
  light.addEventListener("change", apply);
  window.desktop?.theme(getTheme());
  apply();
}
