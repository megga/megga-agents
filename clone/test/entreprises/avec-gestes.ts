// Une entreprise à l'essai dont un rôle a des gestes : son serveur est le faux relais, et MEGGA a donné son accord par les routes.

import { env } from "cloudflare:test";
import type { ConfigEntreprise } from "../../entreprises/src/entreprise/config";
import { empreintesDe } from "../../entreprises/src/porte/routage";
import { admin, HEURE, type Json } from "./outils";
import { PLAFONDS, type Servie, servie } from "./tours";

export const ADRESSE = "https://gestes.exemple.test/mcp";
const objet = (properties: Json, required?: string[]) => ({ type: "object", properties, ...(required && { required }) });
export const PRIX: Json = {
  nom: "lire_prix",
  description: "Read the price of a repair.",
  schema: objet({ prestation: { type: "string" } }, ["prestation"]),
  sortie: objet({ prestation: { type: "string" }, prix: { type: "number" }, monnaie: { type: "string" } }, ["prix", "monnaie"]),
};
export const HORAIRES: Json = {
  nom: "lire_horaires",
  description: "Read the opening hours for a day.",
  schema: objet({ jour: { type: "string" } }),
  sortie: objet({ ouvert: { type: "string" }, note: { type: "string" } }),
};
export const M_PRIX = "t_visiteur__lire_prix";
export const M_HORAIRES = "t_visiteur__lire_horaires";

/** Une demande du modèle : un ou plusieurs gestes d'un coup. */
export const demande = (...l: [nom: string, entree: Json][]): Json => ({ arret: "outils", blocs: l.map(([nom, entree], i) => ({ type: "outil", id: `o${i}`, nom, entree })), fil: `fil-${l.length}` });
export const rendu = (v: unknown): Json => ({ contenu: JSON.stringify(v) });

const commander = async (chemin: string, corps: Json) => {
  const r = await env.FAUX_RELAIS_ENTREPRISES.fetch(`https://relais.essai${chemin}`, { method: "POST", body: JSON.stringify(corps) });
  if (!r.ok) throw new Error(`faux relais : ${r.status}`);
};
export const ouvrirPorteRelais = (porte: string) => commander("/ouvrir", { porte });

export interface AvecGestes extends Servie {
  relais(r: { adresse?: string | null; gestes?: Json[] | Json; reponses?: Json[]; remises?: Json[] | Json | null; muets?: number[] }): Promise<void>;
  /** Ce que le relais a reçu : tout, ou les appels d'une sorte. */
  parties(quoi?: "destination" | "liste" | "geste" | "signal"): Promise<Json[]>;
  relever(role?: string): Promise<{ statut: number; corps: Json }>;
  accorder(empreinte: string, lectures: string[], role?: string): Promise<{ statut: number; corps: Json }>;
  /** Un message, puis l'alarme : ce que la personne lit de neuf après la mention. */
  demander(texte: string, personne?: string): Promise<{ personne: string; lus: string[] }>;
  serveur(role?: string): Promise<Json>;
  issues(): Promise<string[]>;
}

export async function avecGestes(o: { config?: Partial<ConfigEntreprise>; gestes?: Json[]; lectures?: string[] | null } = {}): Promise<AvecGestes> {
  const s = await servie({ roles: { visiteur: ["lire_horaires", "lire_prix"] }, plafonds: { ...PLAFONDS, argent_jour: 10_000_000 }, ...o.config });
  const { relais: entreprise } = await empreintesDe(s.e, s.id);
  const g: AvecGestes = Object.assign(s, {
    relais: (r: Json) => commander("/regler", { entreprise, ...r }),
    async parties(quoi?: string) {
      const l = (await (await env.FAUX_RELAIS_ENTREPRISES.fetch(`https://relais.essai/recus?entreprise=${entreprise}`)).json()) as Json[];
      return quoi ? l.filter((x) => x.quoi === quoi) : l;
    },
    relever: (role = "visiteur") => admin(s.e, "gestes", { entreprise: s.id, role }, { heure: HEURE }),
    accorder: (empreinte: string, lectures: string[], role = "visiteur") => admin(s.e, "accorder", { entreprise: s.id, role, empreinte, lectures }, { heure: HEURE }),
    async demander(texte: string, personne?: string) {
      const avant = personne ? (await s.lus(personne)).length : 0;
      const r = await s.ecrire(texte, personne);
      await s.passer();
      const lus = (await s.lus(r.personne)).slice(avant);
      return { personne: r.personne, lus: avant ? lus : lus.slice(1) };
    },
    serveur: async (role = "visiteur") => (await s.sql("SELECT etat, empreinte, attente, ajouts, echecs, repos_jusqu_a FROM serveurs WHERE role = ?", role))[0],
    issues: async () => (await s.sql("SELECT geste, issue FROM appels_gestes ORDER BY id")).map((x) => `${x.geste} ${x.issue}`),
  });
  const cle = await admin(s.e, "emettre", { entreprise: s.id, sens: "emis" });
  if (cle.statut !== 200) throw new Error(`émission : ${JSON.stringify(cle)}`);
  await g.relais({ adresse: ADRESSE, gestes: o.gestes ?? [HORAIRES, PRIX] });
  if (o.lectures !== null) {
    const { corps } = await g.relever();
    const a = await g.accorder(corps.attente, o.lectures ?? ["lire_horaires", "lire_prix"]);
    if (a.statut !== 200) throw new Error(`accord : ${JSON.stringify([corps, a])}`);
  }
  return g;
}
