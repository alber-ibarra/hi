// Reúne los archivos de la web en dist/pages.json, que el Worker lleva dentro.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, sep } from "node:path";

const pages = Object.fromEntries(
  readdirSync("dist", { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .map((file) => [file.slice("dist".length).split(sep).join("/"), readFileSync(file, "base64")]),
);
writeFileSync(join("dist", "pages.json"), JSON.stringify(pages));
