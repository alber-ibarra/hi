export type Theme = "light" | "dark";
const KEY = "tema";
const device = matchMedia("(prefers-color-scheme: dark)");

/** El elegido a mano o, si no, el del dispositivo. */
export function currentTheme(): Theme {
  const saved = localStorage.getItem(KEY);
  if (saved === "light" || saved === "dark") return saved;
  return device.matches ? "dark" : "light";
}

/** Avisa cuando el dispositivo cambia de claro a oscuro o al revés. */
export function onDeviceTheme(notify: () => void) {
  device.addEventListener("change", notify);
  return () => device.removeEventListener("change", notify);
}

export function restoreTheme() {
  if (localStorage.getItem(KEY)) document.documentElement.dataset.theme = currentTheme();
}

export function chooseTheme(theme: Theme) {
  localStorage.setItem(KEY, theme);
  document.documentElement.dataset.theme = theme;
}
