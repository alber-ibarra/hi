/** Un tono por cuenta: se reconoce de un vistazo en cuál se está. */
const TONES = [
  { from: "#ff9a3d", to: "#d6249f", solid: "#bd1c8a" },
  { from: "#2bd0e6", to: "#2f5bff", solid: "#2a4fe0" },
  { from: "#9be04a", to: "#0c9a6b", solid: "#0a7a55" },
  { from: "#ff7ac0", to: "#7c3aed", solid: "#7432e0" },
  { from: "#ffc93c", to: "#f0561d", solid: "#b5420f" },
  { from: "#6ff0dc", to: "#0e7490", solid: "#0e6f8a" },
];

export const toneOf = (index: number) => TONES[Math.max(0, index) % TONES.length]!;

export function toneStyle(index: number) {
  const { from, to, solid } = toneOf(index);
  return { "--from": from, "--to": to, "--solid": solid };
}
