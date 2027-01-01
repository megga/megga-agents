// Les appels signés d'une entreprise (plan 26.E, E4) : la table de ses routes, et ce que l'instance en fait. Un seul chemin les reçoit
// tous. Il vérifie l'enveloppe et la note, relit la portée de la route et la coupure, lit le corps, puis agit. La coupure se relit
// encore là où l'on a attendu : avant d'écrire, et avant de rendre ce qui a été lu.
//
// La personne qu'une route vise est celle de l'enveloppe, jamais du corps. Une conversation se désigne par son rang, que seule cette
// entreprise a : chaque instance a les siens. Un refus se rend avec son motif et se compte ; ni lui ni le journal ne citent ce qui a été
// reçu.

import type { Enveloppe } from "../../../commun/enveloppe";
import type { Portee } from "../porte/routage";
import { epoqueDe, personneDe, type Rang } from "./arrivee";
import { type Arrivee, recevoirAppel } from "./enveloppe";
import type { Contexte } from "./envoi";
import { estTable, exporter } from "./export";
import { lireFiche, lireFile, lireMessages, type Suite } from "./lectures";
import { prendre, rendre, repondre, repriseDe } from "./main";
import { bloquer, debloquer, effacerPersonne } from "./personne";
import { compter } from "./plafonds";
import { lireSignaux } from "./signaux";

/** Chaque motif d'un refus, sous la sorte que la porte traduit en statut. */
export const MOTIFS = {
  // L'enveloppe (commun/enveloppe.ts), dans l'ordre où ses conditions se lisent.
  forme: "enveloppe", cle: "enveloppe", signature: "enveloppe", destinataire: "enveloppe", route: "enveloppe", heure: "enveloppe", portee: "enveloppe", deja_vu: "enveloppe",
  hors_portee: "portee",
  corps: "corps", champs: "corps", personne: "corps", rang: "corps", etat: "corps", auteur: "corps", texte: "corps", table: "corps", suite: "corps",
  personne_inconnue: "inconnu", conversation_inconnue: "inconnu", autre_epoque: "inconnu",
  coupee: "etat", close: "etat", deja_prise: "etat", pas_prise: "etat", jamais_ecrit: "etat", personne_bloquee: "etat", role_equipe: "etat", canal: "etat",
} as const;
export type Motif = keyof typeof MOTIFS;
export type Sorte = (typeof MOTIFS)[Motif];
/** `corps` : la réponse, en JSON. */
export type Issue = { corps: string } | { refus: Sorte; motif: Motif };

/** Ce qui arrête un appel ; il ne sort pas d'ici. */
class Refuse extends Error {
  constructor(readonly motif: Motif) {
    super(motif);
  }
}
const refuser = (motif: Motif): never => {
  throw new Refuse(motif);
};

// ---------- Le corps ----------

type Corps = Record<string, unknown>;
function lireCorps(octets: Uint8Array, champs: readonly string[]): Corps {
  let v: unknown;
  try {
    v = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(octets));
  } catch {
    return refuser("corps");
  }
  if (!v || typeof v !== "object" || Array.isArray(v)) return refuser("corps");
  if (Object.keys(v).some((k) => !champs.includes(k))) refuser("champs");
  return v as Corps;
}

const entier = (v: unknown, minimum: number): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= minimum;
/** Un rang, et rien d'autre ; `le` en plus pour la suite de la file. */
function rang(v: unknown, plus: readonly string[] = []): Rang & Corps {
  const r = v as (Rang & Corps) | null;
  const champs = ["epoque", "numero", ...plus];
  const bon = !!r && typeof r === "object" && Object.keys(r).length === champs.length && champs.every((k) => Object.hasOwn(r, k)) && entier(r.epoque, 1) && entier(r.numero, 0) && plus.every((k) => entier(r[k], 0));
  return bon ? r : refuser("rang");
}
const rangOuRien = (v: unknown): Rang | null => (v === undefined || v === null ? null : rang(v));

/** Qui agit, dans l'équipe : la référence que l'entreprise lui donne, jamais son nom ni son e-mail. */
const AUTEUR = /^[A-Za-z0-9_-]{1,64}$/;
const auteur = (v: unknown): string => (typeof v === "string" && AUTEUR.test(v) ? v : refuser("auteur"));
/** La suite d'un export, telle que sa dernière page l'a rendue. */
const suiteOuRien = (v: unknown): string | null => (v === undefined || v === null ? null : typeof v === "string" && v.length <= 64 ? v : refuser("suite"));
const texte = (v: unknown): string => (typeof v === "string" && v.trim() && v.isWellFormed() ? v : refuser("texte"));

/** Une conversation se lit et s'agit dans son époque : après un retour à un instant donné, son rang peut en désigner une autre. */
function conversation(x: Contexte, v: unknown): { id: number; etat: string } {
  const { epoque, numero } = rang(v);
  if (epoque !== epoqueDe(x.m)) refuser("autre_epoque");
  const c = x.m.sql<{ etat: string }>("SELECT personne, etat, mention_due FROM conversations WHERE id = ?", numero)[0];
  return c ? { id: numero, etat: c.etat } : refuser("conversation_inconnue");
}

/** La personne de l'enveloppe, relue après son empreinte, ou null. */
async function chercher({ m }: Contexte, e: Enveloppe) {
  const trouvee = await personneDe(m, e.canal, e.personne);
  const p = trouvee && m.sql<{ canal: string; role: string }>("SELECT canal, identifiant_e, identifiant_c, role FROM personnes WHERE id = ?", trouvee.id)[0];
  return p ? { ...trouvee, canal: p.canal, role: p.role } : null;
}
const personne = async (x: Contexte, e: Enveloppe) => (await chercher(x, e)) ?? refuser("personne_inconnue");

/** À relire juste avant d'écrire, sans rien attendre entre les deux. */
const nonCoupee = (x: Contexte): void => void (x.m.coupee() && refuser("coupee"));

// ---------- Les routes ----------

interface Appel {
  x: Contexte;
  e: Enveloppe;
  corps: Corps;
}
interface RouteSignee {
  portee: Portee;
  /** La route vise la personne de l'enveloppe ; les autres veulent une enveloppe qui n'en nomme aucune. */
  vise?: true;
  champs: readonly string[];
  /** La route lit : coupée entre-temps, l'entreprise n'en reçoit rien. */
  lit?: true;
  /** Ce qu'une lecture réussie compte dans le jour. */
  compte?: "lu_file" | "lu_personne" | "lu_messages" | "lu_signaux";
  faire(a: Appel): unknown;
}

export const ROUTES_SIGNEES: Record<string, RouteSignee> = {
  "/v1/equipe/file": {
    portee: "equipe", champs: ["etat", "suite"], lit: true, compte: "lu_file",
    faire({ x, corps }) {
      const { etat, suite } = corps;
      if (etat !== "a_repondre" && etat !== "humain") return refuser("etat");
      return lireFile(x, etat, suite === undefined || suite === null ? null : (rang(suite, ["le"]) as Rang & Corps & Suite));
    },
  },
  "/v1/equipe/personne": { portee: "equipe", vise: true, champs: [], lit: true, compte: "lu_personne", faire: async ({ x, e }) => lireFiche(x.m, await personne(x, e)) },
  "/v1/equipe/messages": {
    portee: "equipe", champs: ["conversation", "depuis"], lit: true, compte: "lu_messages",
    async faire({ x, corps }) {
      const depuis = rangOuRien(corps.depuis);
      const { id, etat } = conversation(x, corps.conversation);
      return { etat, ...(await lireMessages(x, id, depuis)) };
    },
  },
  "/v1/equipe/signaux": { portee: "equipe", champs: ["depuis"], lit: true, compte: "lu_signaux", faire: ({ x, corps }) => lireSignaux(x, rangOuRien(corps.depuis)) },
  "/v1/equipe/repondre": {
    portee: "equipe", champs: ["conversation", "auteur", "texte"],
    async faire({ x, corps }) {
      const [par, ecrit] = [auteur(corps.auteur), texte(corps.texte)];
      const r = await repondre(x, { conversation: conversation(x, corps.conversation).id, par, texte: ecrit });
      return "refus" in r ? refuser(r.refus) : { message: { epoque: epoqueDe(x.m), numero: r.message }, reprise_le: r.reprise_le };
    },
  },
  "/v1/equipe/prendre": {
    portee: "equipe", champs: ["conversation", "auteur"],
    async faire({ x, corps }) {
      const par = auteur(corps.auteur);
      const maintenant = x.horloge();
      const reprise_le = await repriseDe(x.m, maintenant);
      // Rien n'attend d'ici à l'écriture : de deux prises ensemble, la seconde lit la première.
      nonCoupee(x);
      const { id, etat } = conversation(x, corps.conversation);
      if (!prendre(x.m, { conversation: id, par, reprise_le, maintenant })) refuser(etat === "close" ? "close" : "deja_prise");
      return { etat: "humain", reprise_le };
    },
  },
  "/v1/equipe/rendre": {
    portee: "equipe", champs: ["conversation", "auteur"],
    faire({ x, corps }) {
      const par = auteur(corps.auteur);
      nonCoupee(x);
      const { id, etat } = conversation(x, corps.conversation);
      if (!rendre(x.m, { conversation: id, par, maintenant: x.horloge() })) refuser(etat === "close" ? "close" : "pas_prise");
      return { etat: "agent" };
    },
  },
  "/v1/equipe/bloquer": {
    portee: "equipe", vise: true, champs: [],
    async faire({ x, e }) {
      const p = await personne(x, e);
      nonCoupee(x);
      return bloquer(x.m, p, x.horloge()) ? { bloquee: true } : refuser("role_equipe");
    },
  },
  "/v1/equipe/debloquer": {
    portee: "equipe", vise: true, champs: [],
    async faire({ x, e }) {
      const p = await chercher(x, e);
      nonCoupee(x);
      // Débloquée, elle a pu partir : rejoué, le geste rend la même réponse.
      if (p) debloquer(x.m, p);
      return { bloquee: false };
    },
  },
  "/v1/administration/effacer": {
    portee: "administration", vise: true, champs: [],
    async faire({ x, e }) {
      const r = await effacerPersonne(x, e, { appel: e.id, cle: e.cle });
      return r === "effacee" ? { effacee: true } : refuser(r);
    },
  },
  "/v1/export": {
    portee: "export", champs: ["table", "rang", "suite"], lit: true,
    faire: ({ x, e, corps }) => (estTable(corps.table) ? exporter(x, { table: corps.table, rang: rangOuRien(corps.rang), suite: suiteOuRien(corps.suite), appel: e.id, cle: e.cle }) : refuser("table")),
  },
};

/** Recevoir un appel. Un refus attendu se rend, compté dans le jour sous son motif ; une panne remonte à la porte. */
export async function recevoirSigne(x: Contexte, a: Arrivee): Promise<Issue> {
  const { m, horloge } = x;
  try {
    const recu = await recevoirAppel(m, a, horloge());
    if ("refus" in recu) return refuser(recu.refus);
    const { enveloppe: e } = recu;
    const route = Object.hasOwn(ROUTES_SIGNEES, a.chemin) ? ROUTES_SIGNEES[a.chemin] : null;
    if (route?.portee !== e.portee) return refuser("hors_portee");
    if (m.coupee()) return refuser("coupee");
    const corps = lireCorps(a.corps, route.champs);
    if ((e.personne !== "") !== (route.vise === true)) return refuser("personne");
    const rendu = await route.faire({ x, e, corps });
    if (route.lit) nonCoupee(x);
    if (route.compte) compter(m, horloge(), route.compte, "");
    return { corps: JSON.stringify(rendu) };
  } catch (e) {
    if (!(e instanceof Refuse)) throw e;
    if (m.prete()) compter(m, horloge(), `appel_${e.motif}`, "");
    return { refus: MOTIFS[e.motif], motif: e.motif };
  }
}
