// La console du banc (phase 6, lot 7, essai 7 ; wrangler.banc.jsonc, jamais wrangler.jsonc) : le Worker de la console tel
// quel. Sa route à elle, POST /admin/console/base/activer, est passée en production le 14.12.2026 avec le retrait de Neon
// (src/index.js) : c'est ainsi que naît une console sur l'option B. L'entrée reste pour que wrangler.banc.jsonc garde son
// propre « main », à part de la production.
export * from "./index.js";
export { default } from "./index.js";
