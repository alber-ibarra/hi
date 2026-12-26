import files from "../../dist/pages.json";
import type { Env } from "./env";
import worker from "./index";
import { createPages } from "./pages";

const pages = createPages(files);

/** Lo que se instala en Cloudflare: las pantallas y el servidor, juntos. */
export default {
  fetch: (request, env, context) => pages(request) ?? worker.fetch(request, env, context),
  scheduled: worker.scheduled,
} satisfies ExportedHandler<Env>;
