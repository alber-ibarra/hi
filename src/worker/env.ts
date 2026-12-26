export interface Env {
  DB: D1Database;
  VIDEOS: R2Bucket;
  ADMIN_PASSWORD?: string;
  APP_SECRET?: string;
  IG_APP_ID?: string;
  IG_APP_SECRET?: string;
  /** Solo para pruebas: envía todas las llamadas de Instagram a otra dirección. */
  IG_BASE_URL?: string;
}

const MIN_PASSWORD = 12;
const MIN_SECRET = 32;

/** Nombres de los secretos que faltan o son demasiado cortos. */
export function missingConfig(env: Env): string[] {
  const missing: string[] = [];
  if ((env.ADMIN_PASSWORD ?? "").length < MIN_PASSWORD) missing.push("ADMIN_PASSWORD");
  if ((env.APP_SECRET ?? "").length < MIN_SECRET) missing.push("APP_SECRET");
  if (!env.IG_APP_ID) missing.push("IG_APP_ID");
  if (!env.IG_APP_SECRET) missing.push("IG_APP_SECRET");
  return missing;
}
