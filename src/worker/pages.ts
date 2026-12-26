const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  svg: "image/svg+xml",
  woff2: "font/woff2",
};

const SECURITY = {
  "Content-Security-Policy":
    "default-src 'self'; img-src 'self' https: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  "Referrer-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Robots-Tag": "noindex",
};

/**
 * Sirve las pantallas del panel, que viajan dentro del propio programa:
 * dirección de cada archivo y su contenido en base64.
 * Devuelve `null` si lo que se pide no es una página.
 */
export function createPages(files: Record<string, string>) {
  const ready = new Map<string, Uint8Array<ArrayBuffer>>();
  function read(path: string) {
    if (!Object.hasOwn(files, path)) return null;
    const content = ready.get(path) ?? Uint8Array.from(atob(files[path]!), (char) => char.charCodeAt(0));
    ready.set(path, content);
    return content;
  }
  return (request: Request): Response | null => {
    const { pathname } = new URL(request.url);
    if (request.method !== "GET" && request.method !== "HEAD") return null;
    if (pathname.startsWith("/api/") || pathname.startsWith("/media/")) return null;
    // Sus nombres cambian con el contenido, así que no caducan.
    const hashed = pathname.startsWith("/assets/");
    const path = hashed || Object.hasOwn(files, pathname) ? pathname : "/index.html";
    const content = read(path);
    if (!content) return new Response("Ese archivo ya no existe.", { status: 404, headers: SECURITY });
    return new Response(request.method === "HEAD" ? null : content, {
      headers: {
        ...SECURITY,
        "Content-Type": TYPES[path.split(".").pop()!] ?? "application/octet-stream",
        "Cache-Control": hashed ? "public, max-age=31536000, immutable" : "no-cache",
      },
    });
  };
}
