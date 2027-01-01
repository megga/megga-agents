// Le routage (plan 26.E, section 5) : qui peut entrer, et vers quelle instance.
//
// La porte charge la base de routage entière, par deux lectures (les canaux, puis les clés actives), et la garde en mémoire une
// durée de garde au plus. Un canal ou une clé absents de la table sont refusés sans lecture : un flot de clés au hasard ne
// coûte rien à la base tant que la table est fraîche. La durée de garde est aussi le temps qu'une clé retirée ou une coupure met à prendre effet à la porte ;
// l'effacement d'une entreprise compte dessus (src/entreprise/effacement.ts).

import { ZONES } from "../../../src/porte/zones";
import { b64, hmac } from "../../../src/titulaire/chiffrement";
import type { Entreprise } from "../entreprise/instance";
import type { Env } from "../env";

export const DUREE_GARDE_MS = 60_000;

/** Ce qu'une clé d'entrée ouvre ; une clé n'a qu'une portée. */
export const PORTEES = ["site", "equipe", "administration", "export"] as const;
export type Portee = (typeof PORTEES)[number];

export type Etat = "essai" | "ouvert" | "coupe" | "efface";

export interface Entree {
  id: string;
  zone: string;
  etat: Etat;
}

/** Une ligne d'`entreprises`, telle que l'administration la lit. */
export interface LigneEntreprise {
  zone: string;
  etat: Etat;
  avant: "essai" | "ouvert" | null;
  epoque: number;
  efface_le: number | null;
  efface_etape: string | null;
}

/** L'instance d'une entreprise, dans la juridiction de sa zone ; son nom ne se devine pas. */
export async function instanceDe(env: Env, entreprise: string, zone: string): Promise<DurableObjectStub<Entreprise>> {
  const z = Object.hasOwn(ZONES, zone) ? ZONES[zone as keyof typeof ZONES] : null;
  if (!z) throw new Error("zone inconnue");
  const nom = await hmac(env.CLE_ANNUAIRE_ENTREPRISES, `instance:${entreprise}`);
  try {
    return env.ENTREPRISES.jurisdiction(z.juridiction).getByName(nom);
  } catch (e) {
    // Le moteur local ne connaît pas les juridictions. En essai seulement, on s'en passe ; en production, une instance hors de
    // sa juridiction n'est jamais créée.
    if (env.MODE === "essai" && /not implemented/i.test(String(e))) return env.ENTREPRISES.getByName(nom);
    throw e;
  }
}

const fermee = (l: LigneEntreprise) => l.etat === "coupe" || l.etat === "efface";

/**
 * Mettre la marque de l'instance d'accord avec la base de routage : coupée si l'entreprise l'est, ou s'efface ; levée sinon.
 * Deux gestes d'opérateurs peuvent se croiser entre leurs deux écritures. Chacun relit donc l'état après sa propre marque, et la
 * refait s'il a changé : celui qui finit le dernier laisse les deux magasins d'accord. Une panne en route recoupe l'instance : à
 * défaut d'accord, elle est coupée. Seul un Worker arrêté juste après avoir levé la marque la laisse levée ; la porte, elle, refuse.
 */
export async function accorder(env: Env, id: string, zone: string): Promise<LigneEntreprise> {
  const i = await instanceDe(env, id, zone);
  const lire = async () => {
    const l = await lireEntreprise(env, id);
    if (!l) throw new Error("entreprise absente");
    return l;
  };
  let l = await lire();
  for (let n = 0; n < 5; n++) {
    let relue: LigneEntreprise;
    try {
      await (fermee(l) ? i.couper() : i.relancer());
      relue = await lire();
    } catch (e) {
      await i.couper();
      throw e;
    }
    if (fermee(relue) === fermee(l)) return relue;
    l = relue;
  }
  await i.couper();
  throw new Error("gestes croisés");
}

/** Ce que la passerelle et le relais reçoivent à la place de l'identifiant : savoir l'une ne donne ni l'autre, ni l'instance. */
export async function empreintesDe(env: Env, entreprise: string): Promise<{ passerelle: string; relais: string }> {
  return {
    passerelle: await hmac(env.CLE_EMPREINTES_ENTREPRISES, `passerelle:${entreprise}`),
    relais: await hmac(env.CLE_EMPREINTES_ENTREPRISES, `relais:${entreprise}`),
  };
}

/** Une clé d'entrée : un préfixe qui la fait reconnaître, puis 32 octets tirés au hasard. */
const FORME_CLE = /^mge_[A-Za-z0-9_-]{43}$/;
export const formeCle = (cle: string) => FORME_CLE.test(cle);
export const tirerSecret = () => b64(crypto.getRandomValues(new Uint8Array(32)));
export const tirerCle = () => `mge_${tirerSecret()}`;

export async function sha256(texte: string): Promise<string> {
  const o = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texte)));
  return [...o].map((x) => x.toString(16).padStart(2, "0")).join("");
}

interface Table {
  lue_le: number;
  canaux: Map<string, Entree>;
  cles: Map<string, { entreprise: Entree; portee: string }>;
}

/** La table du routage, gardée par l'isolat. Une lecture qui échoue lève : une table trop vieille n'est jamais servie. */
export class Routage {
  #table: Table | null = null;

  async #lire(env: Env, horloge: () => number): Promise<Table> {
    const maintenant = horloge();
    const t = this.#table;
    if (t && t.lue_le <= maintenant && maintenant - t.lue_le < DUREE_GARDE_MS) return t;
    // Chaque requête fait sa propre lecture : le moteur interdit d'attendre la promesse d'une autre. L'âge se compte d'avant la
    // lecture, pour qu'un retrait fait pendant qu'elle court ne gagne pas de temps.
    const [canaux, cles] = await env.ROUTAGE.batch<Record<string, string>>([
      env.ROUTAGE.prepare("SELECT c.canal, c.identifiant, e.id, e.zone, e.etat FROM canaux c JOIN entreprises e ON e.id = c.entreprise"),
      env.ROUTAGE.prepare("SELECT k.empreinte, k.portee, e.id, e.zone, e.etat FROM cles k JOIN entreprises e ON e.id = k.entreprise WHERE k.retiree_le IS NULL"),
    ]);
    const vues = new Map<string, Entree>();
    const entree = (l: Record<string, string>): Entree => {
      let e = vues.get(l.id);
      if (!e) vues.set(l.id, (e = { id: l.id, zone: l.zone, etat: l.etat as Etat }));
      return e;
    };
    const neuve: Table = {
      lue_le: maintenant,
      canaux: new Map(canaux.results.map((l) => [`${l.canal}:${l.identifiant}`, entree(l)])),
      cles: new Map(cles.results.map((l) => [l.empreinte, { entreprise: entree(l), portee: l.portee }])),
    };
    // Deux lectures croisées : la plus récente reste.
    if (!this.#table || this.#table.lue_le <= maintenant) this.#table = neuve;
    return neuve;
  }

  /** L'entreprise et la portée d'une clé d'entrée, par son empreinte, quel que soit l'état de l'entreprise ; null si elle est inconnue. */
  async trouverCle(env: Env, empreinte: string, horloge: () => number = Date.now): Promise<{ entreprise: Entree; portee: string } | null> {
    return (await this.#lire(env, horloge)).cles.get(empreinte) ?? null;
  }

  /** L'entreprise d'un canal, si elle est ouverte : à l'essai ou coupée, elle ne se distingue pas d'une entreprise inconnue. */
  async trouverCanal(env: Env, canal: string, identifiant: string, horloge: () => number = Date.now): Promise<Entree | null> {
    const e = (await this.#lire(env, horloge)).canaux.get(`${canal}:${identifiant}`);
    return e?.etat === "ouvert" ? e : null;
  }
}

// ---------- Les écritures et les lectures de l'administration ----------

/** Les actes de l'administration, tels que le journal les nomme. Une étape de l'effacement a le sien. */
export const ACTES = ["creer", "configurer", "ouvrir", "couper", "relancer", "effacer", "effacer_instance", "effacer_listes", "emettre", "retirer", "empreintes", "gestes", "accorder", "essai_ecrire", "essai_lire"] as const;
export type Acte = (typeof ACTES)[number];

export const requeteEntreprise = (env: Env, id: string) =>
  env.ROUTAGE.prepare("SELECT zone, etat, avant, epoque, efface_le, efface_etape FROM entreprises WHERE id = ?").bind(id);

export const lireEntreprise = (env: Env, id: string) => requeteEntreprise(env, id).first<LigneEntreprise>();

/** La ligne du journal, à mettre dans le lot de l'écriture qu'elle raconte. */
export const acte = (env: Env, a: { entreprise: string; acte: Acte; operateur: string; portee?: string; le: number }) =>
  env.ROUTAGE.prepare("INSERT INTO actes (entreprise, acte, operateur, portee, le) VALUES (?, ?, ?, ?, ?)").bind(a.entreprise, a.acte, a.operateur, a.portee ?? null, a.le);
