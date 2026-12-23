// La recherche par le sens (lot C3.3, docs/clone-agent/04, « Le dossier du tour », et 09) : les vecteurs des exemples, des
// décisions et des faits confirmés, calculés par le modèle d'embedding maison (bge-m3, choix de Julien du 22.11.2026), gardés
// chiffrés dans l'instance, et cherchés exactement, parmi ceux du seul titulaire : pas d'index commun.
//
// Un vecteur est normé puis rangé en octets signés (un octet par dimension) : quatre fois moins de place qu'en flottants,
// assez pour classer des voisins. Déchiffrés une fois, ils restent en mémoire de l'instance tant que rien ne change.

import type { Magasin } from "./magasin";

export type GenreVecteur = "exemple" | "decision" | "fait";

/** La proximité au-dessous de laquelle un élément ne sert pas (bge-m3 donne souvent 0,3 à deux textes sans rapport). */
const SEUIL = 0.4;

/** Les éléments vectorisés au plus par appel à la passerelle. */
const PAR_APPEL = 50;

export function encoder(v: number[]): string {
  const n = Math.hypot(...v) || 1;
  const q = Int8Array.from(v, (x) => Math.max(-127, Math.min(127, Math.round((x / n) * 127))));
  return btoa(String.fromCharCode(...new Uint8Array(q.buffer)));
}

export function decoder(b: string): Float32Array {
  const q = new Int8Array(Uint8Array.from(atob(b), (c) => c.charCodeAt(0)).buffer);
  const v = Float32Array.from(q, (x) => x / 127);
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}

const cosinus = (a: Float32Array, b: Float32Array) => {
  let s = 0;
  for (let i = 0; i < Math.min(a.length, b.length); i++) s += a[i] * b[i];
  return s;
};

/** Les vecteurs déchiffrés, par instance, avec la version de la table qu'ils reflètent. */
const caches = new WeakMap<Magasin, { version: string; vecteurs: Map<string, Float32Array> }>();

const versionDe = (m: Magasin) => m.reglage("vecteurs_version") ?? "0";
const changer = (m: Magasin) => m.poser("vecteurs_version", Number(versionDe(m)) + 1);

async function tous(m: Magasin): Promise<Map<string, Float32Array>> {
  // La version lue avant le déchiffrement : un changement pendant les attentes laisse le cache à refaire au tour suivant.
  const version = versionDe(m);
  const c = caches.get(m);
  if (c && c.version === version) return c.vecteurs;
  const vecteurs = new Map<string, Float32Array>();
  for (const x of m.sql<{ genre: string; ref: number; v_c: string }>("SELECT genre, ref, v_c FROM vecteurs"))
    vecteurs.set(`${x.genre}:${x.ref}`, decoder(await m.d(x.v_c, "vecteurs:v")));
  caches.set(m, { version, vecteurs });
  return vecteurs;
}

/**
 * Les vecteurs de ce qui n'existe plus, effacés tout de suite (avec la source, une correction, une fusion) : un identifiant
 * réutilisé par une nouvelle ligne ne retrouve jamais le vecteur d'un texte effacé. Seule une décision vue deux fois au
 * moins, ou dite par le titulaire, garde le sien. Vrai si quelque chose a changé.
 */
export function oublierVecteurs(m: Magasin): boolean {
  const avant = m.compte("SELECT COUNT(*) AS n FROM vecteurs");
  m.sql("DELETE FROM vecteurs WHERE genre = 'exemple' AND ref NOT IN (SELECT id FROM exemples)");
  m.sql("DELETE FROM vecteurs WHERE genre = 'decision' AND ref NOT IN (SELECT id FROM decisions WHERE vu >= 2 OR dit = 1)");
  m.sql("DELETE FROM vecteurs WHERE genre = 'fait' AND ref NOT IN (SELECT id FROM faits WHERE confirme = 1 AND sensible = 0)");
  const change = m.compte("SELECT COUNT(*) AS n FROM vecteurs") !== avant;
  if (change) changer(m);
  return change;
}

/** Le vecteur d'une ligne dont le texte change (un fait corrigé) : effacé, il sera recalculé. */
export function oublierVecteur(m: Magasin, genre: GenreVecteur, ref: number): void {
  m.sql("DELETE FROM vecteurs WHERE genre = ? AND ref = ?", genre, ref);
  changer(m);
}

/** Ce qui représente un élément pour la recherche, chiffré : un champ, ou deux. [] : la ligne n'est plus à chercher. */
const CHAMPS: Record<GenreVecteur, { requete: string; ou: string[] }> = {
  exemple: { requete: "SELECT texte_c FROM exemples WHERE id = ?", ou: ["exemples:texte"] },
  decision: { requete: "SELECT situation_c, choix_c FROM decisions WHERE id = ?", ou: ["decisions:situation", "decisions:choix"] },
  fait: { requete: "SELECT attribut_c, valeur_c FROM faits WHERE id = ? AND confirme = 1 AND sensible = 0", ou: ["faits:attribut", "faits:valeur"] },
};
const chiffresDe = (m: Magasin, genre: GenreVecteur, ref: number): string[] => Object.values(m.sql<Record<string, string>>(CHAMPS[genre].requete, ref)[0] ?? {});

/** Les vecteurs de quelques textes, par la passerelle (modèles maison) ; leur coût est compté. null si elle ne répond pas. */
async function calculer(m: Magasin, textes: string[]): Promise<number[][] | null> {
  try {
    const r = await m.env.PASSERELLE.vecteurs({ titulaire: m.titulaire, textes, gratuit: (m.reglage("offre") ?? "free") === "free" });
    m.depenser(r.cout);
    m.compter("vecteurs_cout_micro", r.cout);
    m.compter("vecteurs", textes.length);
    return r.vecteurs;
  } catch {
    m.compter("vecteurs_en_panne");
    return null;
  }
}

/**
 * Vectoriser ce qui ne l'est pas encore : les exemples, les décisions vues deux fois au moins ou dites par le titulaire (le
 * dossier ne prend que celles vues trois fois ou dites), les faits confirmés et non sensibles ; `max` au plus.
 * Une panne laisse le reste pour la prochaine fois (la consolidation de nuit y revient). Les vecteurs orphelins s'effacent.
 */
export async function vectoriser(m: Magasin, max = 200): Promise<number> {
  oublierVecteurs(m);
  const manquants: { genre: GenreVecteur; ref: number }[] = [
    ...m.sql<{ ref: number }>("SELECT id AS ref FROM exemples WHERE id NOT IN (SELECT ref FROM vecteurs WHERE genre = 'exemple') ORDER BY id DESC LIMIT ?", max).map((x) => ({ genre: "exemple" as const, ref: x.ref })),
    ...m
      .sql<{ ref: number }>("SELECT id AS ref FROM decisions WHERE (vu >= 2 OR dit = 1) AND id NOT IN (SELECT ref FROM vecteurs WHERE genre = 'decision') ORDER BY id DESC LIMIT ?", max)
      .map((x) => ({ genre: "decision" as const, ref: x.ref })),
    ...m
      .sql<{ ref: number }>("SELECT id AS ref FROM faits WHERE confirme = 1 AND sensible = 0 AND id NOT IN (SELECT ref FROM vecteurs WHERE genre = 'fait') ORDER BY id DESC LIMIT ?", max)
      .map((x) => ({ genre: "fait" as const, ref: x.ref })),
  ].slice(0, max);
  let faits = 0;
  for (let i = 0; i < manquants.length; i += PAR_APPEL) {
    const lot = [];
    for (const x of manquants.slice(i, i + PAR_APPEL)) {
      const chiffres = chiffresDe(m, x.genre, x.ref);
      const texte = (await Promise.all(chiffres.map((c, j) => m.d(c, CHAMPS[x.genre].ou[j])))).join(" : ");
      if (texte) lot.push({ ...x, texte, chiffres: chiffres.join() });
    }
    if (!lot.length) continue;
    const v = await calculer(m, lot.map((x) => x.texte));
    if (!v) break;
    for (const [j, x] of lot.entries()) {
      const v_c = await m.c(encoder(v[j]), "vecteurs:v");
      // Corrigée ou effacée pendant l'appel (un geste du Portrait) : ce vecteur est celui de l'ancien texte.
      if (chiffresDe(m, x.genre, x.ref).join() === x.chiffres) m.sql("INSERT OR REPLACE INTO vecteurs (genre, ref, v_c) VALUES (?, ?, ?)", x.genre, x.ref, v_c);
    }
    faits += lot.length;
  }
  if (faits) changer(m);
  return faits;
}

/**
 * Les éléments les plus proches d'une demande, par genre, du plus proche au moins proche (au-dessus d'un seuil). Rien n'est
 * calculé si le titulaire n'a aucun vecteur de ce genre ; [] si la passerelle ne répond pas.
 */
export async function proches(m: Magasin, demande: string, genres: GenreVecteur[], k: number): Promise<Record<GenreVecteur, number[]>> {
  const vide = { exemple: [], decision: [], fait: [] } as Record<GenreVecteur, number[]>;
  const v = await tous(m);
  if (!demande.trim() || ![...v.keys()].some((c) => genres.some((g) => c.startsWith(`${g}:`)))) return vide;
  const q = await calculer(m, [demande.slice(0, 4000)]);
  if (!q) return vide;
  const d = decoder(encoder(q[0]));
  const r = vide;
  for (const g of genres)
    r[g] = [...v.entries()]
      .filter(([c]) => c.startsWith(`${g}:`))
      .map(([c, x]) => ({ ref: Number(c.slice(g.length + 1)), s: cosinus(d, x) }))
      .filter((x) => x.s > SEUIL)
      .sort((a, b) => b.s - a.s)
      .slice(0, k)
      .map((x) => x.ref);
  return r;
}
