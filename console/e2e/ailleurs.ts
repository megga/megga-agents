import type { Page } from "@playwright/test";

/** Les requêtes de la page hors de la console (ni localhost, ni son espace client app.localhost, ni 127.0.0.1) : aucune. */
export function requetesAilleurs(page: Page): string[] {
  const ailleurs: string[] = [];
  page.on("request", (r) => {
    const h = new URL(r.url()).hostname;
    if (!["localhost", "app.localhost", "127.0.0.1"].includes(h) && !r.url().startsWith("data:")) ailleurs.push(r.url());
  });
  return ailleurs;
}
