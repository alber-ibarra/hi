import { Hono } from "hono";
import { accounts, backToPanel, friendlyMessage } from "./accounts";
import { auth, requireSession, sameOrigin } from "./auth";
import { ensureSchema } from "./db";
import type { Env } from "./env";

const app = new Hono<{ Bindings: Env }>();

app.use("/api/*", async (c, next) => {
  await ensureSchema(c.env.DB);
  await next();
  c.header("Cache-Control", "no-store");
});
app.use("/api/*", sameOrigin);
app.route("/api", auth);
app.use("/api/*", requireSession);
app.route("/api", accounts);

app.notFound((c) => c.json({ error: "Esa dirección no existe." }, 404));
app.onError((error, c) => {
  const known = friendlyMessage(error);
  if (!known) console.error(error);
  const { message, status } = known ?? { message: "Algo ha fallado en el panel. Vuelve a intentarlo.", status: 500 as const };
  // A estas direcciones llega el navegador, no la web del panel.
  if (c.req.path.startsWith("/api/instagram/")) return backToPanel(c, "error", message);
  return c.json({ error: message }, status);
});

export default {
  fetch: app.fetch,
} satisfies ExportedHandler<Env>;
