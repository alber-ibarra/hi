import { Hono } from "hono";
import { auth, requireSession, sameOrigin } from "./auth";
import { ensureSchema } from "./db";
import type { Env } from "./env";
import { UserError } from "./errors";

const app = new Hono<{ Bindings: Env }>();

app.use("/api/*", async (c, next) => {
  await ensureSchema(c.env.DB);
  await next();
  c.header("Cache-Control", "no-store");
});
app.use("/api/*", sameOrigin);
app.route("/api", auth);
app.use("/api/*", requireSession);
app.get("/api/state", (c) => c.json({ accounts: [] }));

app.notFound((c) => c.json({ error: "Esa dirección no existe." }, 404));
app.onError((error, c) => {
  if (error instanceof UserError) return c.json({ error: error.message }, error.status);
  console.error(error);
  return c.json({ error: "Algo ha fallado en el panel. Vuelve a intentarlo." }, 500);
});

export default {
  fetch: app.fetch,
} satisfies ExportedHandler<Env>;
