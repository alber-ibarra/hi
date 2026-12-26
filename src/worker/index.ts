import { Hono } from "hono";
import { accounts, backToPanel, friendlyMessage } from "./accounts";
import { auth, requireSession, sameOrigin } from "./auth";
import { ensureSchema } from "./db";
import { missingConfig, type Env } from "./env";
import { media } from "./media";
import { posts } from "./posts";
import { tick } from "./publisher";

const app = new Hono<{ Bindings: Env }>();

app.use("/api/*", async (c, next) => {
  await ensureSchema(c.env.DB);
  await next();
  if (!c.res.headers.has("Cache-Control")) c.header("Cache-Control", "no-store");
});
app.use("/api/*", sameOrigin);
app.route("/api", auth);
app.use("/api/*", requireSession);
app.route("/api", accounts);
app.route("/api", posts);
app.route("/media", media);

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
  async scheduled(_event, env) {
    if (missingConfig(env).length) return;
    await ensureSchema(env.DB);
    await tick(env, Date.now());
  },
} satisfies ExportedHandler<Env>;
