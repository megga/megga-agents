// Le registre d'effacements d'une cellule (plan de la base chez Cloudflare, docs/base-cloudflare/README.md, 5.9 ; ADR-014).
//
// Une demande d'effacement d'une personne entre ici avant d'être faite dans la base (noyau/effacement.py) : sous une
// empreinte HMAC-SHA256 de son identifiant, à clé, jamais sous le numéro. La clé, tirée au premier effacement, vit dans le
// stockage de l'objet (un jeton d'administration changé ne rend pas le registre illisible). Le registre est rejoué par
// l'amorce après chaque restauration (au démarrage, à un instant donné, depuis un export) et après un retour arrière, et
// joint à chaque export, chiffré avec lui : une personne effacée ne revient jamais par une copie.
//
// Une entrée par clé du stockage (« effacement:<empreinte> ») : le registre grandit sans peser sur l'état de la recopie,
// relu à chaque écriture de la réserve.

const PREFIXE = "effacement:";
const CLE = "effacements_cle";
// Au-delà, une alerte : un registre aussi long dit un abus ou une erreur, et l'amorce le relit à chaque démarrage.
export const EFFACEMENTS_ALERTE = 10_000;

const hexa = (o) => [...new Uint8Array(o)].map((x) => x.toString(16).padStart(2, "0")).join("");
const deHexa = (h) => Uint8Array.from(h.match(/../g), (x) => parseInt(x, 16));

/** L'empreinte d'une personne : HMAC-SHA256 de son identifiant (UTF-8) sous la clé (hexadécimal), comme noyau/effacement.py. */
export async function empreinte(cle, personne) {
  const k = await crypto.subtle.importKey("raw", deHexa(cle), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hexa(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(personne)));
}

export class Registre {
  /** `stockage` : celui de l'objet (get, put, list). */
  constructor(stockage, { maintenant = () => Date.now() } = {}) {
    this.stockage = stockage;
    this.maintenant = maintenant;
  }

  /** La clé du registre, tirée au premier usage. */
  async cle() {
    let cle = await this.stockage.get(CLE);
    if (!cle) {
      cle = hexa(crypto.getRandomValues(new Uint8Array(32)));
      await this.stockage.put(CLE, cle);
    }
    return cle;
  }

  /** Inscrit une personne ; rend { empreinte, nouvelle } (jamais le numéro). */
  async inscrire(personne) {
    const e = await empreinte(await this.cle(), personne);
    const deja = await this.stockage.get(PREFIXE + e);
    if (!deja) await this.stockage.put(PREFIXE + e, { quand: this.maintenant() });
    return { empreinte: e, nouvelle: !deja };
  }

  /** Tout le registre, pour l'amorce et les exports : { cle, empreintes }. Sans entrée, la clé n'est pas tirée. */
  async tout() {
    const entrees = await this.stockage.list({ prefix: PREFIXE });
    const empreintes = [...entrees.keys()].map((k) => k.slice(PREFIXE.length));
    return { cle: empreintes.length ? await this.cle() : null, empreintes };
  }

  async nombre() {
    return (await this.stockage.list({ prefix: PREFIXE })).size;
  }
}
