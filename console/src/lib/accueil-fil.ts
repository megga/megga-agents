// Le fil de l'accueil tel qu'il s'affiche : les bulles de la conversation, et les cartes tirées des outils de l'agent
// d'accueil (atelier/accueil.py). Une fonction pure, sans React : l'écran la suit, les essais la vérifient.

export type ModeleVu = { id: string; titre: string; description: string };
export type VoixVue = { id: string; nom: string; description: string };
export type OutilVu = { id: string; titre: string; description: string; branche: boolean };

export type Carte =
  | { genre: "modeles"; modeles: ModeleVu[] }
  | { genre: "choisi"; titre: string }
  | { genre: "prenom"; prenom: string }
  | { genre: "voix"; voix: VoixVue[] }
  | { genre: "voixChoisie"; nom: string }
  | { genre: "outils"; outils: OutilVu[] }
  | { genre: "outilChoisi"; titre: string }
  | { genre: "pret"; version: number; manques: string[]; aBrancher: string[]; parMegga: boolean };

export type Element = { id: string; genre: "bulle"; role: "user" | "assistant"; texte: string } | { id: string; genre: "carte"; carte: Carte };

type Appel = { id?: unknown; function?: { name?: unknown } };
type Message = { id: string; role: string; content?: unknown; toolCalls?: Appel[]; toolCallId?: unknown };

function texteDe(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((p) => (p && typeof p === "object" && "text" in p ? String((p as { text: unknown }).text ?? "") : "")).join("");
  return "";
}

function objet(v: unknown): Record<string, unknown> | null {
  if (typeof v !== "string") return null;
  try {
    const o: unknown = JSON.parse(v);
    return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** La carte d'un résultat d'outil, ou rien (une erreur, une note : les notes vont à côté, pas dans le fil). */
export function carteDe(outil: string, resultat: unknown): Carte | null {
  const r = objet(resultat);
  if (!r || "erreur" in r) return null;
  if (outil === "chercher_modele" && Array.isArray(r.modeles)) {
    const modeles = r.modeles.filter(
      (m): m is ModeleVu => !!m && typeof m === "object" && typeof m.id === "string" && typeof m.titre === "string" && typeof m.description === "string",
    );
    return modeles.length ? { genre: "modeles", modeles } : null;
  }
  if (outil === "choisir_modele" && typeof r.titre === "string") return { genre: "choisi", titre: r.titre };
  if (outil === "nommer_agent" && typeof r.prenom === "string") return { genre: "prenom", prenom: r.prenom };
  if (outil === "proposer_voix" && Array.isArray(r.voix)) {
    const voix = r.voix.filter(
      (v): v is VoixVue => !!v && typeof v === "object" && typeof v.id === "string" && /^[A-Za-z0-9]{10,40}$/.test(v.id) && typeof v.nom === "string",
    ).map((v) => ({ id: v.id, nom: v.nom, description: typeof v.description === "string" ? v.description : "" }));
    return voix.length ? { genre: "voix", voix } : null;
  }
  if (outil === "choisir_voix" && typeof r.nom === "string") return { genre: "voixChoisie", nom: r.nom };
  if (outil === "proposer_outils" && Array.isArray(r.outils)) {
    const outils = r.outils.filter(
      (o): o is OutilVu => !!o && typeof o === "object" && typeof o.id === "string" && /^[a-z0-9][a-z0-9-]{1,30}$/.test(o.id) && typeof o.titre === "string",
    ).map((o) => ({ id: o.id, titre: o.titre, description: typeof o.description === "string" ? o.description : "", branche: o.branche === true }));
    return outils.length ? { genre: "outils", outils } : null;
  }
  if (outil === "choisir_outil" && typeof r.titre === "string") return { genre: "outilChoisi", titre: r.titre };
  if (outil === "preparer_agent" && Number.isInteger(r.version)) {
    const textes = (v: unknown) => (Array.isArray(v) ? v.filter((m): m is string => typeof m === "string") : []);
    return { genre: "pret", version: r.version as number, manques: textes(r.manques), aBrancher: textes(r.a_brancher),
      parMegga: r.mise_en_service === "megga" };
  }
  return null;
}

/** Les bulles et les cartes, dans l'ordre de la conversation. */
export function elements(messages: readonly Message[]): Element[] {
  const noms = new Map<string, string>();
  for (const m of messages) {
    for (const a of m.toolCalls ?? []) if (typeof a.id === "string" && typeof a.function?.name === "string") noms.set(a.id, a.function.name);
  }
  const sortie: Element[] = [];
  for (const m of messages) {
    if (m.role === "user" || m.role === "assistant") {
      const texte = texteDe(m.content);
      if (texte.trim()) sortie.push({ id: m.id, genre: "bulle", role: m.role, texte });
    } else if (m.role === "tool" && typeof m.toolCallId === "string") {
      const carte = carteDe(noms.get(m.toolCallId) ?? "", m.content);
      if (carte) sortie.push({ id: m.id, genre: "carte", carte });
    }
  }
  return sortie;
}

/** Pour chaque carte : la seule active de son genre est la dernière (une voix, des outils), et l'agent prêt seulement
 * pour la version que l'atelier dit la dernière préparée (une autre, préparée dans un autre onglet, rend celle-ci périmée). */
export function actives(els: readonly Element[], versionPreparee: number | null): Set<string> {
  const sortie = new Set<string>();
  const vus = new Set<string>();
  for (let i = els.length - 1; i >= 0; i--) {
    const e = els[i];
    if (e.genre !== "carte") continue;
    const g = e.carte.genre;
    if (g === "pret") {
      if (versionPreparee === null ? !vus.has(g) : e.carte.version === versionPreparee) sortie.add(e.id);
      vus.add(g);
    } else if (g === "voix" || g === "outils") {
      if (!vus.has(g)) sortie.add(e.id);
      vus.add(g);
    } else {
      sortie.add(e.id);
    }
  }
  return sortie;
}

/** La dernière version préparée dans le fil : celle qu'on essaie et met en service. */
export function derniereVersion(els: readonly Element[]): number | null {
  for (let i = els.length - 1; i >= 0; i--) {
    const e = els[i];
    if (e.genre === "carte" && e.carte.genre === "pret") return e.carte.version;
  }
  return null;
}
