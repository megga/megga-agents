import { timingSafeEqual } from "node:crypto";

/**
 * Le jeton des routes internes, présenté par l'objet de la console (en-tête x-megga-interne) : comparé en temps constant à
 * INTERNE_TOKEN, que l'objet remet au conteneur (console/hebergement, phase 6, lot 3). Sans jeton attendu, jamais. Le
 * Worker refuse en plus /interne/… venu d'Internet, et retire cet en-tête de toute requête d'un visiteur.
 */
export function jetonInterneValide(presente: string | null | undefined, attendu = process.env.INTERNE_TOKEN): boolean {
  if (!attendu || !presente) return false;
  const a = Buffer.from(presente);
  const b = Buffer.from(attendu);
  return a.length === b.length && timingSafeEqual(a, b);
}
