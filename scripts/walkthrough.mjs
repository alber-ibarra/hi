// Recorre el panel como una persona, contra un Instagram simulado.
// Uso: npm run walkthrough [-- carpeta-para-capturas]
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startFakeInstagram } from "./fake-instagram.mjs";
import { SCENES } from "./scenes.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const PORT = 8799;
const IG_PORT = 8798;
const URL_ = `http://localhost:${PORT}`;
const PASSWORD = "clave-de-prueba-larga";
const work = mkdtempSync(join(tmpdir(), "panel-"));
const shots = process.argv[2] ?? join(work, "capturas");
mkdirSync(shots, { recursive: true });

const browser = await chromium.launch();

/** Un video de prueba a partir de una de las portadas dibujadas. */
async function video(page, name, scene, seconds, extra = []) {
  const picture = join(work, `${name}.png`);
  await page.setContent(`<body style="margin:0">${SCENES[scene]}</body>`);
  await page.screenshot({ path: picture });
  const path = join(work, name);
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-loop", "1", "-r", "24", "-t", String(seconds), "-i", picture, "-preset", "ultrafast", ...extra, "-pix_fmt", "yuv420p", "-movflags", "+faststart", path]);
  return path;
}
const hash = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");

const studio = await browser.newPage({ viewport: { width: 540, height: 960 } });
const files = {};
for (const scene of ["sopa", "pan", "arroz", "huevo", "limon", "tacos"]) files[scene] = await video(studio, `${scene}.mp4`, scene, 4);
// Con grano, para superar los 10 MB y obligar a subir en varias partes.
files.monte = await video(studio, "IMG_2041.MOV", "monte", 6, ["-vf", "noise=alls=14:allf=t", "-qp", "6"]);
files.corto = await video(studio, "corto.mp4", "sopa", 1);
await studio.close();
assert.ok(readFileSync(files.monte).length > 11_000_000, "el video grande debe ocupar más de una parte");

const instagram = await startFakeInstagram(IG_PORT);
const vars = { ADMIN_PASSWORD: PASSWORD, APP_SECRET: "x".repeat(40), IG_APP_ID: "1", IG_APP_SECRET: "s", IG_BASE_URL: `http://localhost:${IG_PORT}` };
const worker = spawn(
  "npx",
  ["wrangler", "dev", "--port", String(PORT), "--persist-to", join(work, "datos"), "--test-scheduled", "--show-interactive-dev-session=false",
    ...Object.entries(vars).flatMap(([key, value]) => ["--var", `${key}:${value}`])],
  { stdio: ["ignore", "pipe", "pipe"], detached: true },
);
let log = "";
worker.stdout.on("data", (chunk) => (log += chunk));
worker.stderr.on("data", (chunk) => (log += chunk));

const publishedBy = (person) => instagram.published.filter((item) => item.person === person);
const clock = () => fetch(`${URL_}/cdn-cgi/handler/scheduled?cron=*+*+*+*+*`).then((r) => assert.equal(r.status, 200));
async function until(check, what, tries = 90) {
  for (let i = 0; i < tries; i++) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`No llegó a pasar: ${what}`);
}

try {
  await until(() => fetch(`${URL_}/api/session`).then((r) => r.ok, () => false), "arrancar el panel", 40);
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2, locale: "es-ES", colorScheme: "light" });
  const problems = [];
  page.on("pageerror", (error) => problems.push(String(error)));
  page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
  // Ninguna subida se corta en este recorrido: decir lo contrario, aunque sea un instante, es un fallo.
  await page.addInitScript(() => {
    new MutationObserver(() => {
      if (document.querySelector(".badge.alert")?.textContent === "Subida parada") console.error("falsa alarma: Subida parada");
    }).observe(document, { childList: true, subtree: true, characterData: true });
  });
  const started = Date.now();
  const shot = async (name, options = {}) => {
    console.log(`${Math.round((Date.now() - started) / 1000)} s  ${name}`);
    await page.waitForFunction(() => [...document.querySelectorAll("video")].every((video) => video.readyState >= 2 || video.error));
    await page.waitForTimeout(350);
    await page.screenshot({ path: join(shots, `${name}.png`), ...options });
  };
  const button = (name, scope = page) => scope.getByRole("button", { name, exact: true });
  const card = (file, scope = page) => scope.getByRole("button", { name: `Abrir ${file}`, exact: true });
  const section = (title) => page.locator("section", { has: page.getByRole("heading", { name: title }) });
  const story = (name) => page.locator(".story", { hasText: name });
  const editor = page.locator("dialog.wide");
  const upload = (...paths) => page.locator('input[type="file"]').setInputFiles(paths);
  const said = (text) => page.locator(".notice", { hasText: text }).waitFor();
  const openAccount = async (name) => {
    await story(name).click();
    await page.getByRole("heading", { level: 1, name }).waitFor();
  };
  const publishNow = async (file, action = "Publicar ahora") => {
    await card(file).click();
    await button(action, editor).click();
    await button("Publicar").click();
  };
  /** Primeros videos del calendario, en orden. */
  const calendar = () => page.locator(".week .card").evaluateAll((cards) => cards.map((item) => item.getAttribute("aria-label").replace("Abrir ", "")));
  const startsWith = (...names) => until(async () => (await calendar()).join().startsWith(names.join()), `calendario: ${names}`, 10);

  // Entrar
  await page.goto(URL_);
  await page.getByLabel("Contraseña").fill("no-es-esta");
  await button("Entrar").click();
  await page.getByText("La contraseña no es correcta.").waitFor();
  await shot("01-entrar");
  await page.getByLabel("Contraseña").fill(PASSWORD);
  await button("Entrar").click();
  await page.getByRole("heading", { name: "Conecta tu primera cuenta" }).waitFor();
  await shot("02-sin-cuentas");

  // Conectar cinco cuentas
  for (const name of ["cocina_lenta", "rutas.norte", "taller_mimbre", "gatos.del.puerto", "vinilos_y_mas"]) {
    await page.locator('a[href="/api/instagram/connect"]').first().click();
    await page.getByRole("heading", { level: 1, name }).waitFor();
    await said(`@${name} está conectada.`);
  }
  await page.locator(".story:not(.add)").nth(4).waitFor();
  assert.equal(await page.locator(".story:not(.add)").count(), 5);
  await shot("03-cuenta-vacia");

  // Cada cuenta, sus videos. En esta, uno grande y a la próxima hora en punto.
  await openAccount("rutas.norte");
  await upload(files.monte);
  await card("IMG_2041.MOV", section("Falta el texto")).waitFor({ timeout: 60_000 });
  await card("IMG_2041.MOV").click();
  await editor.getByLabel("Texto", { exact: true }).fill("Amanecer en el monte");
  await button("Guardar", editor).click();
  await editor.waitFor({ state: "detached" });
  await button("Elegir horario").click();
  const soon = new Date(Date.now() + 60_000 + (new Date().getSeconds() < 50 ? 0 : 10_000));
  await button(/Quitar las 19:00/).click();
  await page.getByLabel("Hora 1").fill(soon.toTimeString().slice(0, 5));
  await button("Guardar horario").click();
  await said("Horario guardado.");

  await openAccount("cocina_lenta");
  assert.equal(await card("IMG_2041.MOV").count(), 0, "los videos no se mezclan entre cuentas");
  await upload(files.sopa, files.pan, files.arroz, files.huevo, files.limon, files.tacos, files.corto);
  await said("corto.mp4: dura menos de 3 segundos");
  await until(async () => (await section("Falta el texto").locator(".card").count()) === 6, "subir seis videos", 20);
  await shot("04-falta-texto");

  // Escribir los textos seguidos, sin volver a abrir cada video
  await card("sopa.mp4").click();
  for (const [file, text] of [
    ["sopa.mp4", "Sopa de cebolla en 3 pasos 🧅\n#recetas #sopa"],
    ["pan.mp4", "Pan de masa madre sin amasar"],
    ["arroz.mp4", "El arroz con leche de mi abuela"],
    ["huevo.mp4", "El huevo frito perfecto, con puntilla"],
    ["limon.mp4", "Limonada con hierbabuena"],
    ["tacos.mp4", "Tacos de verduras para el lunes"],
  ]) {
    await editor.getByRole("heading", { name: file }).waitFor();
    await editor.getByLabel("Texto", { exact: true }).fill(text);
    if (file === "sopa.mp4") await shot("05-editor");
    await button(file === "tacos.mp4" ? "Guardar" : "Guardar y seguir", editor).click();
  }
  await editor.waitFor({ state: "detached" });

  // Horario y orden
  await button("Elegir horario").click();
  await shot("06-horario");
  await button("Guardar horario").click();
  await startsWith("sopa.mp4", "pan.mp4", "arroz.mp4");
  await card("pan.mp4").dragTo(card("sopa.mp4"));
  await startsWith("pan.mp4", "sopa.mp4", "arroz.mp4");
  await card("arroz.mp4").click();
  await button("Adelantar un puesto", editor).click();
  await startsWith("pan.mp4", "arroz.mp4", "sopa.mp4");
  await button("Retrasar un puesto", editor).click();
  await startsWith("pan.mp4", "sopa.mp4", "arroz.mp4");
  await button("Cerrar ventana", editor).click();
  await editor.waitFor({ state: "detached" });
  await button("Cerrar aviso").click();
  await shot("07-calendario");
  await page.emulateMedia({ colorScheme: "dark" });
  await shot("08-calendario-oscuro");
  await page.emulateMedia({ colorScheme: "light" });

  // Un texto a medias no se pierde ni se publica
  await card("tacos.mp4").click();
  await editor.getByLabel("Texto", { exact: true }).fill("a medias");
  await page.keyboard.press("Escape");
  await card("tacos.mp4").getByText("Sin guardar").waitFor();
  await card("tacos.mp4").click();
  assert.equal(await editor.getByLabel("Texto", { exact: true }).inputValue(), "a medias");
  await editor.getByLabel("Texto", { exact: true }).fill("Tacos de verduras para el lunes");
  await page.keyboard.press("Escape");
  await card("tacos.mp4").getByText("Sin guardar").waitFor({ state: "detached" });

  // Fecha fija y vuelta al horario
  const far = new Date(Date.now() + 40 * 86_400_000);
  far.setHours(8, 15, 0, 0);
  await card("pan.mp4").click();
  await editor.getByText("En una fecha fija").click();
  await page.getByLabel("Fecha y hora").fill(new Date(far.getTime() - far.getTimezoneOffset() * 60_000).toISOString().slice(0, 16));
  await button("Guardar", editor).click();
  await card("pan.mp4", section("Más adelante")).getByText("08:15").waitFor();
  await startsWith("sopa.mp4", "arroz.mp4");
  await card("pan.mp4").click();
  await editor.getByText("Por horario").click();
  await button("Guardar", editor).click();
  await startsWith("pan.mp4", "sopa.mp4", "arroz.mp4");

  // Pausar
  await button("Pausar").click();
  await until(async () => (await section("En espera").locator(".card").count()) === 6, "pausar", 10);
  await button("Reanudar").click();
  await startsWith("pan.mp4");

  // Publicar ahora, solo en esta cuenta
  await publishNow("arroz.mp4");
  await section("Publicándose").waitFor();
  await until(async () => (await clock(), publishedBy("cocina_lenta").length === 1), "publicar ahora", 20);
  assert.deepEqual(publishedBy("cocina_lenta")[0], { person: "cocina_lenta", caption: "El arroz con leche de mi abuela", hash: hash(files.arroz) });

  // Una cuenta pierde el permiso; se explica y se puede reconectar
  instagram.revoked.add("cocina_lenta");
  await openAccount("rutas.norte");
  await openAccount("cocina_lenta");
  await section("Publicados").getByRole("link", { name: "Ver en Instagram" }).waitFor();
  await publishNow("sopa.mp4");
  await said("La cuenta está desconectada");
  await page.keyboard.press("Escape");
  await page.getByRole("link", { name: "Volver a conectar" }).waitFor();
  await card("sopa.mp4", section("No se han publicado")).waitFor();
  await shot("09-desconectada");
  assert.equal(publishedBy("cocina_lenta").length, 1);
  instagram.revoked.clear();
  await page.getByRole("link", { name: "Volver a conectar" }).click();
  await said("@cocina_lenta está conectada.");
  await publishNow("sopa.mp4", "Reintentar ahora");
  await said("Publicándose en @cocina_lenta.");
  await until(async () => (await clock(), publishedBy("cocina_lenta").length === 2), "reintentar", 20);
  assert.equal(publishedBy("cocina_lenta")[1].caption, "Sopa de cebolla en 3 pasos 🧅\n#recetas #sopa");

  // Mientras tanto, a la otra cuenta le ha llegado su hora
  await until(async () => (await clock(), publishedBy("rutas.norte").length > 0), "publicar por horario");
  assert.deepEqual(publishedBy("rutas.norte"), [{ person: "rutas.norte", caption: "Amanecer en el monte", hash: hash(files.monte) }]);
  assert.equal(instagram.published.length, 3);

  // Borrar un video y quitar una cuenta
  await card("tacos.mp4").click();
  await button("Borrar video", editor).click();
  await button("Borrar").click();
  await card("tacos.mp4").waitFor({ state: "detached" });
  await openAccount("vinilos_y_mas");
  await page.getByLabel("Más opciones").click();
  await button("Quitar del panel").click();
  await button("Quitar cuenta").click();
  await story("vinilos_y_mas").waitFor({ state: "detached" });
  assert.equal(await page.locator(".story:not(.add)").count(), 4);

  // Móvil
  await openAccount("cocina_lenta");
  await page.setViewportSize({ width: 390, height: 844 });
  await button("Cerrar aviso").click();
  await shot("10-movil", { fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(overflow <= 0, `la página se sale ${overflow}px en móvil`);
  await card("pan.mp4").click();
  await shot("11-movil-editor");
  const save = await button("Guardar", editor).boundingBox();
  assert.ok(save.y + save.height <= 844, "los botones del editor deben verse sin desplazarse");

  // Solo se esperan el 401 de la contraseña equivocada y el 409 sin permiso.
  assert.deepEqual(problems.filter((text) => !/ 40[19] /.test(text)), []);
  console.log("Recorrido completo sin fallos. Capturas en", shots);
} catch (error) {
  const pages = browser.contexts().flatMap((context) => context.pages());
  await pages.at(-1)?.screenshot({ path: join(shots, "fallo.png") });
  console.error(log.slice(-1500));
  throw error;
} finally {
  await browser.close();
  instagram.close();
  process.kill(-worker.pid);
}
