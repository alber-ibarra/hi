import type { Env } from "./env";

const API_VERSION = "v25.0";
const SCOPES = ["instagram_business_basic", "instagram_business_content_publish"];
const TIMEOUT_MS = 25_000;

/**
 * auth: hay que volver a conectar la cuenta.
 * limit: Instagram no admite más publicaciones por ahora.
 * rejected: Instagram no acepta este video; repetir sin cambios no sirve.
 * transient: fallo pasajero; el resultado de la petición es desconocido.
 */
export type FailureKind = "auth" | "limit" | "rejected" | "transient";

export class InstagramError extends Error {
  constructor(
    readonly kind: FailureKind,
    message: string,
  ) {
    super(message);
  }
}

interface ApiError {
  code?: number;
  error_subcode?: number;
  error_user_msg?: string;
  message?: string;
  is_transient?: boolean;
}

const AUTH_CODES = new Set([10, 102, 190, 200]);
const BUSY_CODES = new Set([1, 2, 4, 17, 32, 613]);
/** Fallo interno, descarga lenta, y "todavía no está listo". */
const BUSY_SUBCODES = new Set([2207001, 2207003, 2207027]);

function classify(status: number, error: ApiError | undefined): InstagramError {
  const { code = 0, error_subcode: subcode = 0 } = error ?? {};
  if (code === 9 || subcode === 2207042) {
    return new InstagramError("limit", "Esta cuenta ha llegado al máximo de publicaciones que Instagram permite en 24 horas.");
  }
  if (!error || status >= 500 || status === 429 || error.is_transient || BUSY_CODES.has(code) || BUSY_SUBCODES.has(subcode)) {
    return new InstagramError("transient", "Instagram no responde bien ahora mismo.");
  }
  if (status === 401 || AUTH_CODES.has(code)) {
    return new InstagramError("auth", "Instagram ha retirado el permiso de esta cuenta. Vuelve a conectarla.");
  }
  const reason = error.error_user_msg ?? error.message ?? `código ${code}`;
  return new InstagramError("rejected", `Instagram no ha aceptado el video: ${reason}`);
}

export interface Permission {
  token: string;
  expiresAt: number;
}

export interface Profile {
  id: string;
  username: string;
  name: string | null;
  picture: string | null;
}

export class Instagram {
  private readonly login: string;
  private readonly codes: string;
  private readonly graph: string;

  constructor(private readonly env: Pick<Env, "IG_APP_ID" | "IG_APP_SECRET" | "IG_BASE_URL">) {
    this.login = env.IG_BASE_URL ?? "https://www.instagram.com";
    this.codes = env.IG_BASE_URL ?? "https://api.instagram.com";
    this.graph = env.IG_BASE_URL ?? "https://graph.instagram.com";
  }

  authorizeUrl(redirectUri: string, state: string): string {
    const query = new URLSearchParams({
      client_id: this.env.IG_APP_ID!,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: SCOPES.join(","),
      state,
      // Pide iniciar sesión cada vez, para poder elegir otra cuenta.
      force_reauth: "true",
    });
    return `${this.login}/oauth/authorize?${query}`;
  }

  async exchangeCode(code: string, redirectUri: string): Promise<Permission> {
    const reply = await this.request("POST", `${this.codes}/oauth/access_token`, {
      client_id: this.env.IG_APP_ID!,
      client_secret: this.env.IG_APP_SECRET!,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
      code,
    });
    const granted = [reply.permissions ?? SCOPES].flat().join(",");
    if (!SCOPES.every((scope) => granted.includes(scope))) {
      throw new InstagramError("rejected", "Falta el permiso para publicar. Vuelve a conectar y deja marcadas todas las casillas.");
    }
    return this.permission(
      await this.request("GET", `${this.graph}/access_token`, {
        grant_type: "ig_exchange_token",
        client_secret: this.env.IG_APP_SECRET!,
        access_token: reply.access_token,
      }),
    );
  }

  async refresh(token: string): Promise<Permission> {
    return this.permission(
      await this.request("GET", `${this.graph}/refresh_access_token`, {
        grant_type: "ig_refresh_token",
        access_token: token,
      }),
    );
  }

  async profile(token: string): Promise<Profile> {
    const reply = await this.call("GET", "me", token, { fields: "user_id,username,name,profile_picture_url" });
    return {
      id: String(reply.user_id),
      username: reply.username,
      name: reply.name ?? null,
      picture: reply.profile_picture_url ?? null,
    };
  }

  /** Pide a Instagram que descargue y procese el video. No publica nada. */
  async createReel(accountId: string, token: string, reel: { videoUrl: string; caption: string }): Promise<string> {
    const reply = await this.call("POST", `${accountId}/media`, token, {
      media_type: "REELS",
      video_url: reel.videoUrl,
      caption: reel.caption,
    });
    return String(reply.id);
  }

  async containerStatus(containerId: string, token: string): Promise<{ code: string; detail: string | null }> {
    const reply = await this.call("GET", containerId, token, { fields: "status_code,status" });
    return { code: String(reply.status_code), detail: reply.status ?? null };
  }

  async publish(accountId: string, token: string, containerId: string): Promise<string> {
    const reply = await this.call("POST", `${accountId}/media_publish`, token, { creation_id: containerId });
    return String(reply.id);
  }

  async permalink(mediaId: string, token: string): Promise<string | null> {
    return (await this.call("GET", mediaId, token, { fields: "permalink" })).permalink ?? null;
  }

  private permission(reply: any): Permission {
    return { token: reply.access_token, expiresAt: Date.now() + Number(reply.expires_in) * 1000 };
  }

  private call(method: "GET" | "POST", path: string, token: string, params: Record<string, string>): Promise<any> {
    return this.request(method, `${this.graph}/${API_VERSION}/${path}`, { ...params, access_token: token });
  }

  private async request(method: "GET" | "POST", url: string, params: Record<string, string>): Promise<any> {
    const query = new URLSearchParams(params);
    let response: Response;
    let reply: any;
    try {
      const signal = AbortSignal.timeout(TIMEOUT_MS);
      response =
        method === "GET"
          ? await fetch(`${url}?${query}`, { signal })
          : await fetch(url, { method, body: query, signal });
      reply = await response.json();
    } catch {
      throw classify(503, undefined);
    }
    if (!response.ok || reply?.error || reply?.error_type) {
      const error: ApiError = reply?.error ?? { code: reply?.code, message: reply?.error_message };
      const failure = classify(response.status, error);
      console.warn("Instagram:", response.status, failure.kind, error.code, error.error_subcode, error.message);
      throw failure;
    }
    // Algunas respuestas de Instagram llegan envueltas en `data`.
    return Array.isArray(reply?.data) ? reply.data[0] : reply;
  }
}
