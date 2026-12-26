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

const { chromium } = createRequire(import.meta.url)("playwright");
const PORT = 8799;
const IG_PORT = 8798;
const URL_ = `http://localhost:${PORT}`;
const PASSWORD = "clave-de-prueba-larga";
const work = mkdtempSync(join(tmpdir(), "panel-"));
const shots = process.argv[2] ?? join(work, "capturas");
mkdirSync(shots, { recursive: true });

function video(name, color, seconds, extra = []) {
  const path = join(work, name);
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", `color=${color}:s=540x960:r=24:d=${seconds}`, ...extra, "-pix_fmt", "yuv420p", "-movflags", "+faststart", path]);
  return path;
}
const hash = (path) => createHash("sha256").update(readFileSync(path)).digest("hex");

const files = {
  sopa: video("sopa.mp4", "0xd9822b", 4),
  pan: video("pan.mp4", "0xc9a26b", 4),
  arroz: video("arroz.mp4", "0x9c3d2e", 4),
  // Con ruido, para superar los 10 MB y obligar a subir en varias partes.
  monte: video("IMG_2041.MOV", "0x3c6e57", 6, ["-vf", "noise=alls=60:allf=t", "-preset", "ultrafast", "-b:v", "22M", "-minrate", "22M"]),
  corto: video("corto.mp4", "0x222222", 1),
};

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

const browser = await chromium.launch();
try {
  await until(() => fetch(`${URL_}/api/session`).then((r) => r.ok, () => false), "arrancar el panel", 40);
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2, locale: "es-ES" });
  const problems = [];
  page.on("pageerror", (error) => problems.push(String(error)));
  page.on("console", (message) => message.type() === "error" && problems.push(message.text()));
  const shot = (name) => page.screenshot({ path: join(shots, `${name}.png`) });
  const button = (name, scope = page) => scope.getByRole("button", { name, exact: true });
  const row = (file) => page.locator("li.post", { has: page.getByLabel(`Texto de ${file}`) });
  const group = (title) => page.locator("section.group", { has: page.getByRole("heading", { name: title }) });
  const upload = (...paths) => page.locator('input[type="file"]').setInputFiles(paths);
  const write = async (file, text) => {
    await row(file).getByRole("textbox").fill(text);
    await button("Guardar texto", row(file)).click();
    await button("Guardar texto", row(file)).waitFor({ state: "detached" });
  };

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
    await page.getByRole("link", { name: "Conectar Instagram" }).click();
    await page.getByRole("heading", { level: 1, name }).waitFor();
    await page.getByText(`@${name} está conectada.`).waitFor();
  }
  await page.locator(".tile").nth(4).waitFor();
  assert.equal(await page.locator(".tile").count(), 5);

  // Cada cuenta, sus videos
  await page.locator(".tile", { hasText: "rutas.norte" }).click();
  await page.getByRole("heading", { level: 1, name: "rutas.norte" }).waitFor();
  await shot("03-cuenta-vacia");
  await upload(files.monte);
  await group("Falta el texto").getByLabel("Texto de IMG_2041.MOV").waitFor({ timeout: 60_000 });
  await write("IMG_2041.MOV", "Amanecer en el monte");
  await button("Elegir horario").click();
  // El próximo minuto en punto, con margen para guardar el horario.
  const soon = new Date(Date.now() + 60_000 + (new Date().getSeconds() < 50 ? 0 : 10_000));
  await button(/Quitar las 19:00/).click();
  await page.getByLabel("Hora 1").fill(soon.toTimeString().slice(0, 5));
  await button("Guardar horario").click();
  await page.getByText("Horario guardado.").waitFor();

  await page.locator(".tile", { hasText: "cocina_lenta" }).click();
  await page.getByRole("heading", { level: 1, name: "cocina_lenta" }).waitFor();
  assert.equal(await page.getByLabel("Texto de IMG_2041.MOV").count(), 0, "los videos no se mezclan entre cuentas");
  await upload(files.sopa, files.pan, files.arroz, files.corto);
  await page.getByText("corto.mp4: dura menos de 3 segundos").waitFor();
  await group("Falta el texto").getByLabel("Texto de arroz.mp4").waitFor();
  await shot("04-falta-texto");
  await write("sopa.mp4", "Sopa de cebolla en 3 pasos 🧅\n#recetas #sopa");
  await write("pan.mp4", "Pan de masa madre sin amasar");
  await write("arroz.mp4", "El arroz con leche de mi abuela");

  // Horario y orden
  await button("Elegir horario").click();
  await shot("05-horario");
  await button("Guardar horario").click();
  await page.getByText("Todos los días a las 12:00 y 19:00").first().waitFor();
  await button("Subir un puesto", row("pan.mp4")).click();
  await until(async () => (await page.locator("li.post .filename").first().textContent()) === "pan.mp4", "cambiar el orden", 10);
  await button("Cerrar").click().catch(() => {});
  await shot("06-cola");

  // Arrastrar, fecha fija, ver, pausar
  const first = async () => page.locator("li.post .filename").first().textContent();
  await row("sopa.mp4").locator(".when").dragTo(row("pan.mp4"));
  await until(async () => (await first()) === "sopa.mp4", "arrastrar", 10);
  await row("pan.mp4").locator(".when").dragTo(row("sopa.mp4"));
  await until(async () => (await first()) === "pan.mp4", "arrastrar de vuelta", 10);
  const far = new Date(Date.now() + 40 * 86_400_000);
  far.setHours(8, 15, 0, 0);
  const local = new Date(far.getTime() - far.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  await button("Poner fecha", row("pan.mp4")).click();
  await page.getByLabel("Fecha y hora").fill(local);
  await button("Guardar fecha").click();
  await row("pan.mp4").getByText("fecha fija").waitFor();
  assert.equal(await row("pan.mp4").locator("time").textContent(), "08:15");
  assert.equal(await first(), "sopa.mp4");
  await button("Volver a la cola", row("pan.mp4")).click();
  await until(async () => (await first()) === "pan.mp4", "volver a la cola", 10);
  await page.getByRole("button", { name: "Ver sopa.mp4" }).click();
  await page.locator("dialog video").waitFor();
  await page.keyboard.press("Escape");
  await page.locator("dialog").waitFor({ state: "detached" });
  await button("Pausar").click();
  await group("En espera").getByText("Saldrán cuando reanudes la cuenta.").waitFor();
  await button("Reanudar").click();
  await group("En espera").waitFor({ state: "detached" });

  // Publicar ahora, solo en esta cuenta
  await button("Publicar ahora", row("arroz.mp4")).click();
  await shot("07-confirmar");
  await button("Publicar ahora", page.locator("dialog")).click();
  await group("Publicándose ahora").waitFor();
  await until(async () => (await clock(), publishedBy("cocina_lenta").length === 1), "publicar ahora", 20);
  assert.deepEqual(publishedBy("cocina_lenta")[0], { person: "cocina_lenta", caption: "El arroz con leche de mi abuela", hash: hash(files.arroz) });

  // Una cuenta pierde el permiso; se explica y se puede reconectar
  instagram.revoked.add("cocina_lenta");
  await page.locator(".tile", { hasText: "cocina_lenta" }).click();
  await page.getByRole("heading", { level: 1, name: "cocina_lenta" }).waitFor();
  await group("Publicados").getByRole("link", { name: "Ver en Instagram" }).waitFor();
  await button("Publicar ahora", row("sopa.mp4")).click();
  await button("Publicar ahora", page.locator("dialog")).click();
  await page.getByRole("link", { name: "Volver a conectar" }).waitFor();
  await group("No se han publicado").getByText("La cuenta está desconectada").waitFor();
  await shot("08-desconectada");
  assert.equal(publishedBy("cocina_lenta").length, 1);

  // Reconectar y reintentar
  instagram.revoked.clear();
  await page.getByRole("link", { name: "Volver a conectar" }).click();
  await page.getByText("@cocina_lenta está conectada.").waitFor();
  await button("Reintentar", row("sopa.mp4")).click();
  await button("Publicar ahora", page.locator("dialog")).click();
  await page.getByText("Publicándose en @cocina_lenta.").waitFor();
  await until(async () => (await clock(), publishedBy("cocina_lenta").length === 2), "reintentar", 20);
  assert.equal(publishedBy("cocina_lenta")[1].caption, "Sopa de cebolla en 3 pasos 🧅\n#recetas #sopa");

  // Mientras tanto, a la otra cuenta le ha llegado su hora
  await until(async () => (await clock(), publishedBy("rutas.norte").length > 0), "publicar por horario");
  assert.deepEqual(publishedBy("rutas.norte"), [{ person: "rutas.norte", caption: "Amanecer en el monte", hash: hash(files.monte) }]);
  assert.equal(instagram.published.length, 3);

  // Borrar un video y quitar una cuenta
  await button("Borrar", row("pan.mp4")).click();
  await button("Borrar video").click();
  await row("pan.mp4").waitFor({ state: "detached" });
  await page.locator(".tile", { hasText: "vinilos_y_mas" }).click();
  await page.getByRole("heading", { level: 1, name: "vinilos_y_mas" }).waitFor();
  await button("Quitar @vinilos_y_mas del panel").click();
  await button("Quitar cuenta").click();
  await page.locator(".tile", { hasText: "vinilos_y_mas" }).waitFor({ state: "detached" });
  assert.equal(await page.locator(".tile").count(), 4);

  // Móvil
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("09-movil");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(overflow <= 0, `la página se sale ${overflow}px en móvil`);
  await page.screenshot({ path: join(shots, "10-movil-completa.png"), fullPage: true });

  // Solo se esperan el 401 de la contraseña equivocada y el 409 sin permiso.
  assert.deepEqual(problems.filter((text) => !/ 40[19] /.test(text)), []);
  console.log("Recorrido completo sin fallos. Capturas en", shots);
} catch (error) {
  console.error(log.slice(-3000));
  throw error;
} finally {
  await browser.close();
  instagram.close();
  process.kill(-worker.pid);
}
