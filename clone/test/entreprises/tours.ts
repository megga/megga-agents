// Ce que partagent les essais du tour : une entreprise à l'essai, qui sert, avec son heure, ses personnes et la fausse passerelle.

import { env } from "cloudflare:test";
import { expect, vi } from "vitest";
import type { ConfigEntreprise } from "../../entreprises/src/entreprise/config";
import { reserveTour } from "../../entreprises/src/entreprise/plafonds";
import type { Env } from "../../entreprises/src/env";
import { empreintesDe } from "../../entreprises/src/porte/routage";
import { admin, CONFIG, creee, dansInstance, environnement, HEURE, instance, type Json } from "./outils";

/** Loin devant : l'alarme du moteur, posée à ces heures, ne part jamais d'elle-même. */
export const DEBUT = Date.parse("2030-03-05T09:00:00Z");
export const SECONDE = 1000;

export const TEXTES = {
  mention: "Un assistant automatique vous répond.",
  alerte: "Appelez tout de suite le numéro d'urgence.",
  panne: "Nous vous répondrons dès que possible.",
  main: "Une personne de l'atelier va vous répondre.",
  identite: "Je suis l'assistant de l'atelier.",
  gestes: "Consultez notre site, ou écrivez-nous.",
};
export const PLAFONDS = { tours_personne_jour: 50, tours_jour: 500, argent_jour: 1_000_000 };
export const CONFIG_TOUR: ConfigEntreprise = { ...CONFIG, textes: TEXTES, plafonds: PLAFONDS };
/** Ce que cette configuration réserve par tour. */
export const RESERVE = reserveTour(CONFIG_TOUR);

const commander = async (chemin: string, corps: unknown) => {
  const r = await env.PASSERELLE_ENTREPRISES.fetch(`https://passerelle.essai${chemin}`, { method: "POST", body: JSON.stringify(corps) });
  if (!r.ok) throw new Error(`fausse passerelle : ${r.status}`);
};
export const ouvrirPorte = (porte: string) => commander("/ouvrir", { porte });

export interface Servie {
  e: Env;
  id: string;
  heure: number;
  /** L'instance, à redemander après une chute. */
  i: Awaited<ReturnType<typeof instance>>;
  ecrire(texte: string, personne?: string): Promise<{ personne: string; rang: { epoque: number; numero: number } }>;
  /** Les textes que la personne lit depuis le début, sans rien accuser. */
  lus(personne: string): Promise<string[]>;
  /** Attendre `ms`, puis jouer l'alarme. */
  passer(ms?: number): Promise<void>;
  regler(r: { delai?: number; attente?: number; heure?: number }): Promise<void>;
  prevoir(...reponses: Json[]): Promise<void>;
  recues(): Promise<Json[]>;
  /** Attendre que la passerelle ait reçu `n` requêtes. */
  attendre(n: number): Promise<void>;
  sql(requete: string, ...p: (string | number | null)[]): Promise<Json[]>;
  tours(): Promise<string[]>;
  /** Tant que dure la panne, la base refuse qu'un message se mette en route. */
  panneEnvoi(enPanne: boolean): Promise<unknown>;
  tomber(): Promise<void>;
}

/** Une entreprise à l'essai, à l'heure de DEBUT, prête à servir un tour. */
export async function servie(plus: Partial<ConfigEntreprise> = {}): Promise<Servie> {
  const e = await environnement();
  const id = await creee(e, { config: { ...CONFIG_TOUR, ...plus } });
  const { passerelle: titulaire } = await empreintesDe(e, id);
  const s: Servie = {
    e,
    id,
    heure: DEBUT,
    i: await instance(e, id),
    async ecrire(texte, personne) {
      const r = await s.i.essaiEcrire({ texte, personne: personne ?? null });
      if ("refus" in r) throw new Error(`refusé : ${JSON.stringify(r)}`);
      return r;
    },
    async lus(personne) {
      const r = await s.i.essaiLire({ personne, rang: null });
      if ("refus" in r) throw new Error(`refusé : ${r.refus}`);
      return r.messages.map((m) => m.texte ?? "");
    },
    async passer(ms = 3 * SECONDE) {
      s.heure += ms;
      await s.i.essaiReveil(s.heure);
    },
    regler: (r) => s.i.essaiRegler(r),
    prevoir: (...reponses) => commander("/reponses", { titulaire, reponses }),
    recues: async () => (await env.PASSERELLE_ENTREPRISES.fetch(`https://passerelle.essai/recues?titulaire=${titulaire}`)).json(),
    async attendre(n) {
      await vi.waitFor(async () => expect((await s.recues()).length).toBeGreaterThanOrEqual(n), { timeout: 8000, interval: 15 });
    },
    sql: (requete, ...p) => dansInstance(e, id, requete, ...p),
    tours: async () => (await s.sql("SELECT issue FROM tours ORDER BY id")).map((t) => t.issue),
    panneEnvoi: (enPanne) => s.sql(enPanne ? "CREATE TRIGGER panne_envoi BEFORE UPDATE OF etat ON messages WHEN NEW.etat = 'en_cours' BEGIN SELECT RAISE(ABORT, 'panne'); END" : "DROP TRIGGER panne_envoi"),
    async tomber() {
      await s.i.essaiTomber().catch(() => undefined);
      s.i = await instance(e, id);
      await s.i.essaiRegler({ heure: s.heure });
    },
  };
  await s.i.essaiRegler({ heure: DEBUT });
  // Née à l'heure de l'administration, sa première nuit serait passée depuis des années : elle vient le lendemain de DEBUT.
  await s.sql("UPDATE echeances SET quand = ? WHERE genre = 'nuit'", DEBUT + 24 * 3600 * SECONDE);
  await s.i.essaiPerdreAlarme();
  await s.i.etat();
  return s;
}

/** La route d'essai, telle que l'opérateur l'appelle. */
export const essai = (s: Pick<Servie, "e" | "id">, corps: Json) => admin(s.e, "essai", { entreprise: s.id, ...corps }, { heure: HEURE });
