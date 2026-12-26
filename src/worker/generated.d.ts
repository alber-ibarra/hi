/** Lo genera `npm run build` a partir de la web. */
declare module "*/dist/pages.json" {
  const files: Record<string, string>;
  export default files;
}
