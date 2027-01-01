// Une entreprise ouverte dont l'équipe appelle la plateforme : ses clés par portée, émises par les routes de l'administration, et ses
// appels signés, qui passent par la vraie porte. Ses signaux partent vers le faux relais.

import { type Enveloppe, signer } from "../../commun/enveloppe";
import type { ConfigEntreprise } from "../../entreprises/src/entreprise/config";
import { Memoire, ROUTES } from "../../entreprises/src/porte/entree";
import { type AvecGestes, avecGestes } from "./avec-gestes";
import { admin, appeler, type Json } from "./outils";
import { TEXTES } from "./tours";

export const HEURE_MS = 3_600_000;
export const REPLI = "Vous pouvez aussi nous appeler.";
export const AVEC_REPLI = { ...TEXTES, repli: REPLI };
const PORTEES = ["site", "equipe", "administration", "export"] as const;
type Portee = (typeof PORTEES)[number];

interface Cles {
  cle: string;
  secret: string;
  version: number;
}
export interface Plus {
  /** La personne de l'enveloppe. */
  personne?: string;
  /** Son canal ; sans lui, celui du site pour une route du site, celui d'essai pour les autres. */
  canal?: string;
  /** La portée dont la clé et le secret servent ; sans elle, celle du chemin. */
  portee?: Portee;
  cles?: Partial<Cles>;
  enveloppe?: Partial<Enveloppe>;
  /** Ce que le corps signé devient en route. */
  recu?: string;
  sansEnveloppe?: boolean;
}
export interface Signe {
  chemin: string;
  cle: string;
  corps: string;
  entetes: Record<string, string>;
}
export interface Equipe extends AvecGestes {
  cles: Record<Portee, Cles>;
  memoire: Memoire;
  signer(chemin: string, corps?: Json | string, o?: Plus): Promise<Signe>;
  /** La réponse de la porte, telle quelle. */
  brut(a: Signe): Promise<Response>;
  envoyer(a: Signe): Promise<{ statut: number; corps: Json }>;
  appeler(chemin: string, corps?: Json | string, o?: Plus): Promise<{ statut: number; corps: Json }>;
  /** Les corps des signaux que le relais a reçus. */
  remis(): Promise<Json[]>;
  compteur(issue: string): Promise<number>;
}

let suivant = 0;
export async function equipe(config: Partial<ConfigEntreprise> = {}): Promise<Equipe> {
  const s = await avecGestes({ lectures: null, config: { roles: { visiteur: [] }, textes: AVEC_REPLI, ...config } });
  const cles = Object.fromEntries(await Promise.all(PORTEES.map(async (portee) => [portee, (await admin(s.e, "emettre", { entreprise: s.id, sens: "recu", portee })).corps as Cles]))) as Record<Portee, Cles>;
  await admin(s.e, "ouvrir", { entreprise: s.id });
  const q: Equipe = Object.assign(s, {
    cles,
    memoire: new Memoire(),
    async signer(chemin: string, corps: Json | string = {}, o: Plus = {}): Promise<Signe> {
      const portee = o.portee ?? (PORTEES.find((p) => chemin.startsWith(`/v1/${p}`)) as Portee);
      const c = { ...cles[portee], ...o.cles };
      const texte = typeof corps === "string" ? corps : JSON.stringify(corps);
      const e: Enveloppe = {
        v: 1, methode: "POST", chemin, cle: c.version, destinataire: s.id, id: `equipe-${String(++suivant).padStart(12, "0")}`, heure: s.heure, portee,
        canal: o.personne === undefined ? "" : (o.canal ?? (chemin.startsWith("/v1/site") ? "site" : "essai")), personne: o.personne ?? "", ...o.enveloppe,
      };
      const signe = await signer(e, new TextEncoder().encode(texte), c.secret);
      return { chemin, cle: c.cle, corps: o.recu ?? texte, entetes: o.sansEnveloppe ? {} : { "megga-enveloppe": signe.enveloppe, "megga-signature": signe.signature } };
    },
    async brut(a: Signe) {
      await s.regler({ heure: s.heure });
      return appeler(s.e, ROUTES, q.memoire, { ...a, heure: () => s.heure });
    },
    async envoyer(a: Signe) {
      const r = await q.brut(a);
      return { statut: r.status, corps: (await r.json()) as Json };
    },
    appeler: async (chemin: string, corps?: Json | string, o?: Plus) => q.envoyer(await q.signer(chemin, corps, o)),
    remis: async () => (await s.parties("signal")).map((x) => JSON.parse(x.corps) as Json),
    compteur: async (issue: string) => (await s.sql("SELECT COALESCE(SUM(n), 0) AS n FROM compteurs WHERE issue = ?", issue))[0].n as number,
  });
  return q;
}

/** Une conversation à répondre après un mot d'alerte : la mention et le texte d'alerte sont partis, son signal aussi. */
export async function aRepondre(q: Equipe, texte = "urgence"): Promise<{ personne: string; conversation: { epoque: number; numero: number } }> {
  const { personne } = await q.ecrire(texte);
  await q.passer();
  const [{ id, etat }] = await q.sql("SELECT id, etat FROM conversations ORDER BY id DESC LIMIT 1");
  if (etat !== "a_repondre") throw new Error(`état inattendu : ${etat}`);
  return { personne, conversation: { epoque: 1, numero: id } };
}
/** Une conversation où l'agent a répondu. */
export async function servi(q: Equipe, texte = "Bonjour"): Promise<{ personne: string; conversation: { epoque: number; numero: number } }> {
  const { personne } = await q.ecrire(texte);
  await q.passer();
  const [{ id }] = await q.sql("SELECT id FROM conversations ORDER BY id DESC LIMIT 1");
  return { personne, conversation: { epoque: 1, numero: id } };
}
/** La clé de rejeu d'une réponse de l'équipe, neuve à chaque fois. */
export const cle = () => `reponse-${String(++suivant).padStart(12, "0")}`;
export const rang = (numero: number, epoque = 1) => ({ epoque, numero });
