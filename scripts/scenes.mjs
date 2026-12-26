// Portadas dibujadas para los videos de prueba.
const svg = (background, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 540 960" width="540" height="960"><rect width="540" height="960" fill="${background}"/>${body}</svg>`;
const circle = (x, y, r, fill, more = "") => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" ${more}/>`;
const plate = (y, rim, food) => circle(278, y + 16, 214, "#0002") + circle(270, y, 210, rim) + circle(270, y, 172, food);
const scatter = (n, y, spread, draw) =>
  Array.from({ length: n }, (_, i) => {
    const angle = i * 2.4;
    const radius = spread * Math.sqrt((i + 0.5) / n);
    return draw(270 + radius * Math.cos(angle), y + radius * Math.sin(angle), i);
  }).join("");

export const SCENES = {
  sopa: svg("#2f6f73", `<path d="M0 700h540v260H0z" fill="#285e62"/>${plate(450, "#f6efe2", "#e08a2c")}${scatter(13, 450, 140, (x, y, i) => circle(x, y, 20 + (i % 3) * 7, "none", 'stroke="#fbd08a" stroke-width="7"'))}${scatter(9, 450, 120, (x, y) => `<ellipse cx="${x + 14}" cy="${y - 10}" rx="12" ry="6" fill="#4f8f3a" transform="rotate(${x} ${x} ${y})"/>`)}`),
  pan: svg("#e9c46a", `<path d="M0 620h540v340H0z" fill="#b5793a"/><path d="M0 620h540v14H0z" fill="#9c6530"/><ellipse cx="270" cy="622" rx="216" ry="26" fill="#0003"/><path d="M70 610c-24-150 70-250 200-250s224 100 200 250z" fill="#a85a24"/><path d="M92 590c-10-130 70-206 178-206s188 76 178 206z" fill="#c97a38"/>${[170, 262, 354].map((x) => `<path d="M${x - 26} 560c-14-60 6-118 44-140 14 50 2 104-20 142z" fill="#f3d9a8"/>`).join("")}`),
  arroz: svg("#8d3b4a", `${plate(470, "#f0d9c4", "#fff6e6")}${scatter(60, 470, 158, (x, y, i) => `<ellipse cx="${x}" cy="${y}" rx="11" ry="5" fill="#efe0c4" transform="rotate(${i * 47} ${x} ${y})"/>`)}${scatter(26, 470, 90, (x, y) => circle(x, y, 7, "#9b5a2c"))}<rect x="330" y="300" width="26" height="260" rx="12" fill="#7a4420" transform="rotate(38 343 430)"/>`),
  huevo: svg("#f4a7b9", `${circle(262, 500, 226, "#0002")}${circle(250, 480, 220, "#33303d")}${circle(250, 480, 190, "#45414f")}<rect x="400" y="640" width="60" height="330" rx="30" fill="#33303d" transform="rotate(-38 430 660)"/><path d="M130 470c-10-90 80-120 140-110s140 30 130 120-60 130-140 120-120-50-130-130z" fill="#fffdf7"/>${circle(262, 468, 62, "#ffb52e")}${circle(244, 448, 16, "#ffe08a")}`),
  limon: svg("#5bc0be", `<path d="M0 760h540v200H0z" fill="#3a9d9b"/><path d="M160 300h220l-26 470H186z" fill="#eafcff"/><path d="M169 420h202l-19 336H188z" fill="#ffe66d"/>${[[220, 480], [292, 540], [236, 620]].map(([x, y]) => `<rect x="${x}" y="${y}" width="60" height="60" rx="10" fill="#fffbe0" opacity=".8" transform="rotate(14 ${x} ${y})"/>`).join("")}${circle(392, 306, 74, "#f7c331")}${circle(392, 306, 60, "#fff3b0")}${[0, 60, 120].map((a) => `<path d="M334 306h116" stroke="#f7c331" stroke-width="7" transform="rotate(${a} 392 306)"/>`).join("")}<rect x="250" y="190" width="18" height="330" rx="9" fill="#ff6b6b" transform="rotate(-9 259 350)"/>`),
  tacos: svg("#ff7f51", `<rect x="40" y="640" width="460" height="50" rx="14" fill="#c9502a"/>${[110, 250, 390].map((x) => `<g transform="translate(${x} 640)">${[-52, -22, 8, 38].map((d, i) => circle(d + 6, -168 + (i % 2) * 14, 30, ["#5fa04e", "#d62839", "#7cb866", "#fff1d0"][i])).join("")}<path d="M-92 0a92 160 0 0 1 184 0z" fill="#f6c667"/><path d="M-92 0a92 160 0 0 1 184 0z" fill="none" stroke="#e0a63f" stroke-width="8"/></g>`).join("")}`),
  monte: svg("#fcbf6a", `${circle(360, 330, 92, "#fff1c9")}<path d="M0 600 150 360l110 150 90-110 190 250v310H0z" fill="#7d6b9e"/><path d="M0 700l130-130 120 110 130-150 160 170v260H0z" fill="#4d4a7c"/><path d="M0 800c120-60 220 10 320-20s160-50 220-30v210H0z" fill="#28305a"/>${[60, 120, 420, 480].map((x) => `<path d="M${x} 740l34 110h-68z" fill="#1b2145"/>`).join("")}`),
};
