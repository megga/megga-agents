// Le catalogue des applications du clone (GET /applications, lot C4.6c), tel que l'écran Applications le montre : chaque
// application réduite à son identifiant de serveur (« c-<nom court> »), son nom, sa description, son logo copié sur notre
// domaine et son état ; rien d'autre ne va au navigateur.

import { ETATS, logoAdmis } from "./clone-outils";

export type ApplicationVue = { id: string; nom: string; description: string; logo?: string; etat: string };
export type PageApplications = { applications: ApplicationVue[]; suivant?: string };

const NOM_COURT = /^(?=.{1,40}$)[a-z0-9]+(?:_[a-z0-9]+)*$/;
const texte = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Une page du catalogue rendue par le clone : les applications bien formées, au plus 100, et le curseur de la suivante. */
export function pageApplications(v: unknown): PageApplications {
  const c = (v ?? {}) as Record<string, unknown>;
  const l: ApplicationVue[] = [];
  for (const x of Array.isArray(c.applications) ? c.applications.slice(0, 100) : []) {
    const a = (x ?? {}) as Record<string, unknown>;
    if (typeof a.slug !== "string" || !NOM_COURT.test(a.slug)) continue;
    const nom = texte(a.nom, 80) || a.slug;
    const logo = logoAdmis(a.logo);
    l.push({
      id: `c-${a.slug}`,
      nom,
      description: texte(a.description, 200),
      ...(logo ? { logo } : {}),
      etat: (ETATS as readonly string[]).includes(a.etat as string) ? (a.etat as string) : "non_branche",
    });
  }
  const suivant = typeof c.suivant === "string" && /^[A-Za-z0-9+/=_-]{1,500}$/.test(c.suivant) ? c.suivant : undefined;
  return { applications: l, ...(suivant ? { suivant } : {}) };
}

/** L'adresse de lecture du catalogue au clone : la recherche (100 signes) et le curseur, s'il y en a. */
export function cheminApplications(recherche: string | null, curseur: string | null): string {
  const q = new URLSearchParams();
  const r = (recherche ?? "").trim().slice(0, 100);
  if (r) q.set("recherche", r);
  if (curseur && /^[A-Za-z0-9+/=_-]{1,500}$/.test(curseur)) q.set("curseur", curseur);
  const s = q.toString();
  return s ? `/applications?${s}` : "/applications";
}
