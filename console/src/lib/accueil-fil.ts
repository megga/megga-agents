// Le fil de l'accueil tel qu'il s'affiche : les bulles de la conversation, et les cartes tirées des outils de l'agent
// d'accueil (atelier/accueil.py). Une fonction pure, sans React : l'écran la suit, les essais la vérifient.

export type ModeleVu = { id: string; titre: string; description: string };

export type Carte =
  | { genre: "modeles"; modeles: ModeleVu[] }
  | { genre: "choisi"; titre: string }
  | { genre: "prenom"; prenom: string }
  | { genre: "pret"; version: number; manques: string[] };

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
  if (outil === "preparer_agent" && Number.isInteger(r.version)) {
    const manques = Array.isArray(r.manques) ? r.manques.filter((m): m is string => typeof m === "string") : [];
    return { genre: "pret", version: r.version as number, manques };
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

/** La dernière version préparée dans le fil : celle qu'on essaie et met en service. */
export function derniereVersion(els: readonly Element[]): number | null {
  for (let i = els.length - 1; i >= 0; i--) {
    const e = els[i];
    if (e.genre === "carte" && e.carte.genre === "pret") return e.carte.version;
  }
  return null;
}
