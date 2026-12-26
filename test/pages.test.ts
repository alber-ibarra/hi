import { describe, expect, it } from "vitest";
import { createPages } from "../src/worker/pages";

const pages = createPages({
  "/index.html": btoa("<!doctype html><title>Panel</title>"),
  "/icon.svg": btoa("<svg/>"),
  "/assets/letra-a1b2.woff2": btoa("\x00\xff\x10"),
  "/assets/index-c3d4.js": btoa("console.log(1)"),
});
const get = (path: string, method = "GET") => pages(new Request(`https://panel.test${path}`, { method }));

describe("las pantallas del panel", () => {
  it("la dirección principal devuelve la página, protegida y siempre reciente", async () => {
    const response = get("/")!;
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("<title>Panel</title>");
    expect(response.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    expect(response.headers.get("Cache-Control")).toBe("no-cache");
    expect(response.headers.get("Content-Security-Policy")).toContain("default-src 'self'");
    expect(response.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'none'");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(response.headers.get("Referrer-Policy")).toBe("same-origin");
  });

  it("los archivos llegan intactos, con su tipo, y se guardan en el navegador", async () => {
    const font = get("/assets/letra-a1b2.woff2")!;
    expect([...new Uint8Array(await font.arrayBuffer())]).toEqual([0, 255, 16]);
    expect(font.headers.get("Content-Type")).toBe("font/woff2");
    expect(font.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
    expect(get("/assets/index-c3d4.js")!.headers.get("Content-Type")).toBe("text/javascript; charset=utf-8");
    expect(get("/icon.svg")!.headers.get("Content-Type")).toBe("image/svg+xml");
    expect(get("/icon.svg")!.headers.get("Cache-Control")).toBe("no-cache");
  });

  it("una dirección cualquiera abre el panel, pero un archivo que ya no existe no", () => {
    expect(get("/lo-que-sea")!.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    expect(get("/assets/index-viejo.js")!.status).toBe(404);
  });

  it("deja pasar lo que no es una página", () => {
    expect(get("/api/state")).toBeNull();
    expect(get("/api/no-existe")).toBeNull();
    expect(get("/media/abc")).toBeNull();
    expect(get("/", "POST")).toBeNull();
  });

  it("responde a HEAD sin contenido", async () => {
    const response = get("/", "HEAD")!;
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("");
  });
});
