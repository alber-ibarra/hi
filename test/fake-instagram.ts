import { vi } from "vitest";

export interface Call {
  method: string;
  path: string;
  params: Record<string, string>;
}

interface Container {
  owner: string;
  videoUrl: string;
  caption: string;
  status: string;
  detail?: string;
}

/** IDs reales de Instagram: no caben con exactitud en un número de JavaScript. */
export const IDS: Record<string, string> = {
  ana: "17841400000000001",
  bea: "17841400000000003",
};

/**
 * Instagram simulado en el límite de red. Una persona "ana" autoriza con el
 * código "code-ana" y usa permisos "long-ana-N".
 */
export class FakeInstagram {
  calls: Call[] = [];
  containers = new Map<string, Container>();
  published: { owner: string; videoUrl: string; caption: string }[] = [];
  revoked = new Set<string>();
  permissions = "instagram_business_basic,instagram_business_content_publish";
  /** Estado con el que nacen los contenedores nuevos. */
  initialStatus = "FINISHED";
  /** Se ejecuta antes de responder; puede sustituir la respuesta o lanzar. */
  before: (call: Call) => Response | undefined | void = () => undefined;
  /** Igual, pero cuando Instagram ya ha hecho lo pedido. */
  after: (call: Call) => Response | undefined | void = () => undefined;
  private counter = 0;

  install() {
    vi.stubGlobal("fetch", async (input: RequestInfo, init?: RequestInit) => {
      const request = new Request(input, init);
      const url = new URL(request.url);
      const params = Object.fromEntries(url.searchParams);
      if (request.method === "POST") Object.assign(params, Object.fromEntries(new URLSearchParams(await request.text())));
      const call = { method: request.method, path: url.pathname.replace(/^\/v\d+\.\d+/, ""), params };
      this.calls.push(call);
      return this.before(call) ?? this.respond(call);
    });
    return this;
  }

  static error(code: number, status = 400, extra: object = {}) {
    return Response.json({ error: { message: `error ${code}`, type: "OAuthException", code, ...extra } }, { status });
  }

  private respond(call: Call): Response {
    const { path, params } = call;
    if (path === "/oauth/access_token") {
      const person = params.code?.replace("code-", "") ?? "";
      if (!IDS[person]) return Response.json({ error_type: "OAuthException", code: 400, error_message: "Invalid code" }, { status: 400 });
      // Instagram devuelve aquí el id como número, con pérdida de precisión.
      return Response.json({ access_token: `short-${person}`, user_id: Number(IDS[person]), permissions: this.permissions });
    }
    const token = params.access_token ?? "";
    const person = token.split("-")[1] ?? "";
    if (!IDS[person] || this.revoked.has(person)) return FakeInstagram.error(190, 401);
    if (path === "/access_token" || path === "/refresh_access_token") {
      return Response.json({ access_token: `long-${person}-${++this.counter}`, token_type: "bearer", expires_in: 5_184_000 });
    }
    if (path === "/me") {
      return Response.json({ user_id: IDS[person], username: person, name: person.toUpperCase(), account_type: "BUSINESS", profile_picture_url: `https://cdn.test/${person}.jpg` });
    }
    if (path === `/${IDS[person]}/media`) {
      const id = `container-${++this.counter}`;
      this.containers.set(id, { owner: person, videoUrl: params.video_url!, caption: params.caption ?? "", status: this.initialStatus });
      return this.after(call) ?? Response.json({ id });
    }
    if (path === `/${IDS[person]}/media_publish`) {
      const container = this.containers.get(params.creation_id!);
      if (container?.status !== "FINISHED") return FakeInstagram.error(9007, 400, { error_subcode: 2207027 });
      container.status = "PUBLISHED";
      this.published.push({ owner: container.owner, videoUrl: container.videoUrl, caption: container.caption });
      return this.after(call) ?? Response.json({ id: `media-${++this.counter}` });
    }
    const id = path.slice(1);
    const container = this.containers.get(id);
    if (container) return Response.json({ id, status_code: container.status, status: container.detail });
    if (id.startsWith("media-")) return Response.json({ id, permalink: `https://www.instagram.com/reel/${id}/` });
    return FakeInstagram.error(100);
  }
}
