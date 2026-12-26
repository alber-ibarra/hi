const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    ig_id TEXT NOT NULL UNIQUE,
    username TEXT NOT NULL,
    name TEXT,
    picture TEXT,
    status TEXT NOT NULL DEFAULT 'connected',
    paused INTEGER NOT NULL DEFAULT 0,
    token TEXT NOT NULL,
    token_expires_at INTEGER NOT NULL,
    token_refreshed_at INTEGER NOT NULL,
    schedule TEXT,
    last_slot_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS posts (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    filename TEXT NOT NULL,
    size INTEGER NOT NULL,
    caption TEXT NOT NULL DEFAULT '',
    no_caption INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    position INTEGER NOT NULL,
    scheduled_at INTEGER,
    upload_id TEXT,
    has_file INTEGER NOT NULL DEFAULT 0,
    container_id TEXT,
    publish_attempted_at INTEGER,
    started_at INTEGER,
    locked_until INTEGER NOT NULL DEFAULT 0,
    tries INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    permalink TEXT,
    published_at INTEGER,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS posts_by_account ON posts (account_id, status)`,
  `CREATE INDEX IF NOT EXISTS posts_by_status ON posts (status)`,
  `CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS login_attempts (
    ip TEXT PRIMARY KEY,
    failures INTEGER NOT NULL,
    since INTEGER NOT NULL
  )`,
];

export async function createSchema(db: D1Database): Promise<void> {
  await db.batch(SCHEMA.map((statement) => db.prepare(statement)));
}

let ready: Promise<void> | undefined;

/** Prepara la base de datos una vez por instancia, sin pasos manuales. */
export function ensureSchema(db: D1Database): Promise<void> {
  ready ??= createSchema(db).catch((error) => {
    ready = undefined;
    throw error;
  });
  return ready;
}

export async function getSetting(db: D1Database, key: string): Promise<string | null> {
  return db.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first<string>("value");
}

export async function setSetting(db: D1Database, key: string, value: string): Promise<void> {
  await db
    .prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value")
    .bind(key, value)
    .run();
}
