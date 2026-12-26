// Instagram simulado para probar el panel entero sin tocar cuentas reales.
// Descarga de verdad cada video y guarda su huella.
import { createHash } from "node:crypto";
import { createServer } from "node:http";

const PEOPLE = ["cocina_lenta", "rutas.norte", "taller_mimbre", "gatos.del.puerto", "vinilos_y_mas"];

export function startFakeInstagram(port) {
  const containers = new Map();
  const published = [];
  const revoked = new Set();
  let logins = 0;
  let ids = 0;

  const server = createServer(async (request, response) => {
    const url = new URL(request.url, `http://localhost:${port}`);
    let body = "";
    for await (const chunk of request) body += chunk;
    const params = { ...Object.fromEntries(url.searchParams), ...Object.fromEntries(new URLSearchParams(body)) };
    const path = url.pathname.replace(/^\/v\d+\.\d+/, "");
    const reply = (value, status = 200) =>
      response.writeHead(status, { "Content-Type": "application/json" }).end(JSON.stringify(value));

    if (path === "/oauth/authorize") {
      const back = new URL(params.redirect_uri);
      back.searchParams.set("code", `code~${PEOPLE[logins++ % PEOPLE.length]}`);
      back.searchParams.set("state", params.state);
      return response.writeHead(302, { Location: `${back}#_` }).end();
    }
    if (path === "/oauth/access_token") return reply({ access_token: `corto~${params.code.split("~")[1]}`, user_id: 1 });

    const person = params.access_token?.split("~")[1];
    if (!person || revoked.has(person)) return reply({ error: { message: "Invalid token", code: 190 } }, 401);
    if (path.endsWith("access_token")) return reply({ access_token: `largo~${person}~${++ids}`, expires_in: 5_184_000 });
    if (path === "/me") return reply({ user_id: `1784140000000000${PEOPLE.indexOf(person)}`, username: person, name: person });
    if (path.endsWith("/media")) {
      const id = `c${++ids}`;
      const container = { person, caption: params.caption, status: "IN_PROGRESS" };
      containers.set(id, container);
      fetch(params.video_url)
        .then(async (video) => {
          container.hash = createHash("sha256").update(Buffer.from(await video.arrayBuffer())).digest("hex");
          container.status = video.ok ? "FINISHED" : "ERROR";
        })
        .catch(() => { container.status = "ERROR"; });
      return reply({ id });
    }
    if (path.endsWith("/media_publish")) {
      const container = containers.get(params.creation_id);
      if (container.status !== "FINISHED") return reply({ error: { message: "Not ready", code: 9007, error_subcode: 2207027 } }, 400);
      container.status = "PUBLISHED";
      published.push({ person, caption: container.caption, hash: container.hash });
      return reply({ id: `m${++ids}` });
    }
    const container = containers.get(path.slice(1));
    if (container) return reply({ status_code: container.status });
    return reply({ permalink: `https://www.instagram.com/reel/${path.slice(1)}/` });
  });
  return new Promise((resolve) => server.listen(port, () => resolve({ published, revoked, close: () => server.close() })));
}
