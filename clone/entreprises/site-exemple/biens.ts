// Les biens publiés : leur page, et leurs références dans un message. L'agent dit « VT-301 » et n'écrit jamais de lien ; c'est cette liste
// qui en fait un, et elle seule. Une adresse trouvée dans un texte reste du texte.

export interface Bien {
  ref: string;
  etat: "publie" | "retire" | "prive";
  titre: string;
  description: string;
}
/** Un bout de message. `lien` est un chemin de ce site. */
export interface Morceau {
  texte: string;
  lien?: string;
}

const REF = /^VT-\d{1,6}$/;
/** Une référence seule, pas un bout d'adresse, de courriel ou d'un mot plus long. */
const DANS_UN_TEXTE = /(?<![\p{L}\p{N}_/.@=-])VT-\d{1,6}(?![\p{L}\p{N}_/@=-]|\.[\p{L}\p{N}])/gu;
const CHEMIN = "/biens/";

const ECHAPPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const echapper = (t: string) => t.replace(/[&<>"']/g, (c) => ECHAPPES[c]);

/** Une page nue : ni script, ni style, ni image, ni cadre, et rien ne peut l'encadrer. */
const page = (titre: string, corps: string, statut: number) =>
  new Response(`<!doctype html>\n<html lang="fr">\n<head><meta charset="utf-8"><title>${titre}</title></head>\n<body>\n${corps}\n</body>\n</html>\n`, {
    status: statut,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "cache-control": "no-store",
    },
  });

/** Tout ce qui n'est pas là : une référence inconnue, retirée, privée ou mal écrite, et toute autre adresse. */
export const absente = () => page("Page introuvable", "<h1>Page introuvable</h1>", 404);

export class Biens {
  /** Les publiés seuls : rien d'un autre bien ne peut sortir d'ici. */
  readonly #publies: ReadonlyMap<string, Bien>;

  constructor(liste: readonly Bien[]) {
    const vus = new Set<string>();
    for (const { ref } of liste) {
      if (!REF.test(ref) || vus.has(ref)) throw new Error(`référence mal formée ou en double : ${ref}`);
      vus.add(ref);
    }
    this.#publies = new Map(liste.filter((b) => b.etat === "publie").map((b) => [b.ref, b]));
  }

  /** La page d'une référence, telle que l'adresse l'écrit. */
  page(ref: string): Response {
    const b = this.#publies.get(ref);
    if (!b) return absente();
    const titre = `${b.ref} : ${echapper(b.titre)}`;
    return page(titre, `<h1>${titre}</h1>\n<p>${echapper(b.description)}</p>`, 200);
  }

  /** Le texte d'un message en morceaux, à poser comme du texte ; ceux qui sont une référence publiée portent leur lien. */
  morceaux(texte: string): Morceau[] {
    const m: Morceau[] = [];
    let fin = 0;
    for (const { 0: ref, index } of texte.matchAll(DANS_UN_TEXTE)) {
      if (!this.#publies.has(ref)) continue;
      if (index > fin) m.push({ texte: texte.slice(fin, index) });
      m.push({ texte: ref, lien: CHEMIN + ref });
      fin = index + ref.length;
    }
    if (fin < texte.length) m.push({ texte: texte.slice(fin) });
    return m;
  }
}
