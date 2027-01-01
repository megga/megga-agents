// Les appels signés de l'instance (plan 26.E, E3), dans les deux sens. Le format est celui de commun/enveloppe.ts ; ici, les clés de
// l'entreprise et les appels déjà vus.
//
// Au départ, la plus ancienne version active signe : pendant une rotation, l'entreprise tient la nouvelle avant que MEGGA retire
// l'ancienne. À l'arrivée, toutes les versions actives de la portée valent (appels.ts sert les routes).

import { type Enveloppe, FENETRE_MS, type RefusEnveloppe, signer, verifierEnveloppe } from "../../../commun/enveloppe";
import type { AppelSigne } from "../../../commun/relais";
import type { Env } from "../env";
import { empreintesDe, tirerSecret } from "../porte/routage";
import type { Magasin } from "./magasin";
import { purgerAppelsVus } from "./purges";

/** Ce qu'un appel vu se garde après son heure : la fenêtre où il serait encore admis, et une marge. */
export const GARDE_VUS_MS = FENETRE_MS + 60_000;

interface Cle extends Record<string, SqlStorageValue> {
  version: number;
  secret_c: string;
  cle_c: string | null;
}
const cles = (m: Magasin, sens: "recu" | "emis", portee: string) => m.sql<Cle>("SELECT version, secret_c, cle_c FROM cles_echange WHERE sens = ? AND portee = ? ORDER BY version DESC", sens, portee);

/** L'instance a-t-elle de quoi signer ? */
export const aUneCle = (m: Magasin): boolean => cles(m, "emis", "").length > 0;

/** À qui l'appel part, et pour qui. `adresse` : celle que le relais rend maintenant, jamais une autre. */
export interface Depart {
  adresse: string;
  /** Une route sous cette adresse ; le destinataire reste l'adresse. */
  route?: string;
  /** Le rôle de la personne ; vide quand l'appel n'en concerne aucune. */
  role: string;
  /** La personne de la conversation ; absente quand l'appel n'en concerne aucune. */
  personne?: { canal: string; identifiant: string };
  corps: string;
}

/** L'appel prêt pour le relais. Lève sans clé émise, ou si l'enveloppe ne peut pas prendre sa forme : rien ne part. */
export async function signerAppel({ m, env, horloge }: { m: Magasin; env: Env; horloge: () => number }, d: Depart): Promise<AppelSigne> {
  const cle = cles(m, "emis", "").at(-1);
  if (!cle?.cle_c) throw new Error("aucune clé émise");
  const ou = `cles_echange:emis::${cle.version}`;
  const [secret, entree, { relais }] = await Promise.all([m.d(cle.secret_c, `${ou}:secret`), m.d(cle.cle_c, `${ou}:cle`), empreintesDe(env, m.entreprise)]);
  const corps = new TextEncoder().encode(d.corps);
  const e: Enveloppe = {
    v: 1, methode: "POST", chemin: new URL(d.adresse).pathname + (d.route ?? ""), cle: cle.version, destinataire: d.adresse, id: tirerSecret(), heure: horloge(),
    portee: d.role, canal: d.personne?.canal ?? "", personne: d.personne?.identifiant ?? "",
  };
  return { entreprise: relais, cle: entree, ...(await signer(e, corps, secret)), corps };
}

export interface Arrivee {
  /** La portée de la clé d'entrée qui a ouvert la porte. */
  portee: string;
  enveloppe: string;
  signature: string;
  corps: Uint8Array;
  methode: string;
  chemin: string;
}

/** Vérifier un appel de l'entreprise, puis le noter : le même identifiant ne passe pas deux fois. */
export async function recevoirAppel(m: Magasin, a: Arrivee, maintenant: number): Promise<{ enveloppe: Enveloppe } | { refus: RefusEnveloppe | "portee" | "deja_vu" }> {
  const secrets = new Map(await Promise.all(cles(m, "recu", a.portee).map(async (c): Promise<[number, string]> => [c.version, await m.d(c.secret_c, `cles_echange:recu:${a.portee}:${c.version}:secret`)])));
  const v = await verifierEnveloppe({ enveloppe: a.enveloppe, signature: a.signature, corps: a.corps, methode: a.methode, chemin: a.chemin, destinataire: m.entreprise, maintenant, secrets });
  if ("refus" in v) return v;
  if (v.enveloppe.portee !== a.portee) return { refus: "portee" };
  // L'heure de l'enveloppe, pas celle de l'arrivée : un appel daté en avance reste admis plus longtemps, sa trace aussi.
  const neuf = m.ctx.storage.transactionSync(() => m.sql("INSERT INTO appels_vus (id, le) VALUES (?, ?) ON CONFLICT DO NOTHING RETURNING id", v.enveloppe.id, v.enveloppe.heure).length === 1);
  // Un lot, pas davantage : l'alarme fait le reste, et note une purge en panne.
  purgerAppelsVus(m.ctx.storage, maintenant, GARDE_VUS_MS, 1);
  return neuf ? v : { refus: "deja_vu" };
}
