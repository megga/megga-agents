// Ce que partagent les essais du serveur d'exemple d'un site : ce serveur, devant la vraie porte et la vraie instance d'une entreprise, et
// des navigateurs qui gardent leur cookie.

import { env } from "cloudflare:test";
import { expect, vi } from "vitest";
import { Biens } from "../../entreprises/site-exemple/biens";
import { BIENS_EXEMPLE } from "../../entreprises/site-exemple/biens-exemple";
import type { Config } from "../../entreprises/site-exemple/config";
import { type Comptes, creerServeur, type Delais } from "../../entreprises/site-exemple/serveur";
import { recevoir, ROUTES } from "../../entreprises/src/porte/entree";
import { type Equipe, equipe } from "./equipe";
import { contexte, type Json, MINUTE } from "./outils";
import { VerificationFictive } from "./preuve-fictive";
import { REGLAGES_SITE_EXEMPLE } from "./reglages";

export const { ORIGINE, CONTACT } = REGLAGES_SITE_EXEMPLE;
export const HOTE = new URL(ORIGINE).host;
export const ALERTE = "J'ai une urgence";
const COOKIE = "__Host-visiteur";

export interface Recu {
  statut: number;
  corps: Json;
  texte: string;
  entetes: Headers;
}
export interface Demande {
  adresse?: string | null;
  cookie?: string | null;
  origine?: string | null;
  type?: string | null;
  entetes?: Record<string, string>;
  methode?: string;
}
let suivant = 0;
export const nommer = () => `message-${String(++suivant).padStart(12, "0")}`;
/** Une adresse IPv4 jamais vue. */
export const adresseNeuve = () => `198.18.${Math.floor(++suivant / 250)}.${(suivant % 250) + 1}`;

export class Navigateur {
  cookie: string | null = null;
  constructor(readonly s: Site, public adresse = adresseNeuve()) {}

  async envoyer(chemin: string, corps: unknown, o: Demande = {}): Promise<Recu> {
    const r = await this.s.demander(chemin, corps, { adresse: this.adresse, cookie: this.cookie, ...o });
    const pose = r.entetes.get("set-cookie");
    if (pose) this.cookie = pose.split(";")[0];
    return r;
  }
  ouvrir = (o: Demande & { preuve?: unknown } = {}) => this.envoyer("/conversation/ouvrir", { preuve: "preuve" in o ? o.preuve : this.s.preuveNeuve() }, { ...o });
  ecrire = (texte: string, plus: Json = {}, o: Demande = {}) => this.envoyer("/conversation/ecrire", { message: nommer(), texte, ...plus }, o);
  lire = (plus: Json = {}, o: Demande = {}) => this.envoyer("/conversation/lire", plus, o);
  /** L'identifiant que porte son cookie : le navigateur d'une personne ne sait pas le lire, l'essai si. */
  get id(): string {
    return this.cookie!.split(".")[3];
  }
}

export interface Site {
  q: Equipe;
  config: Config;
  preuve: VerificationFictive;
  /** Les compteurs, que l'essai peut suivre ou casser. */
  comptes: Comptes;
  /** Les appels partis vers la plateforme. */
  sorties: { chemin: string; entetes: Headers; corps: Json }[];
  /** Ce qui répond à la place de la plateforme, s'il y a lieu. */
  aLaPlace: ((r: Request) => Promise<Response> | Response) | null;
  demander(chemin: string, corps: unknown, o?: Demande): Promise<Recu>;
  preuveNeuve(hote?: string): string;
  navigateur(adresse?: string): Navigateur;
  /** Un navigateur dont la conversation est ouverte, sans message. */
  ouvert(adresse?: string): Promise<Navigateur>;
  /** Un visiteur qui a écrit il y a longtemps, à une minute neuve. */
  ancien(): Promise<Navigateur>;
  entrants(): Promise<number>;
}

/** Le serveur d'exemple, devant une entreprise ouverte. `attente` : ce que la plateforme attend au plus, sans réponse de l'agent. */
export async function site(o: { config?: Partial<Config>; delais?: Partial<Delais>; attente?: number; equipe?: Parameters<typeof equipe>[0] } = {}): Promise<Site> {
  const q = await equipe(o.equipe);
  await q.regler({ attente: o.attente ?? 1 });
  const { cle, secret, version } = q.cles.site;
  const s: Site = {
    q,
    config: {
      origine: ORIGINE,
      contact: CONTACT,
      plateforme: { adresse: "https://entreprises.exemple", entreprise: q.id, cle, secret, version },
      secretsVisiteur: new Map([[1, `secret-visiteur-un-${crypto.randomUUID()}`]]),
      secretComptes: `secret-comptes-${crypto.randomUUID()}`,
      ...o.config,
    },
    preuve: new VerificationFictive(),
    comptes: env.COMPTEURS_SITE_ESSAI,
    sorties: [],
    aLaPlace: null,
    async demander(chemin, corps, d = {}) {
      const entetes = new Headers(d.entetes);
      const poser = (nom: string, v: string | null) => void (v !== null && entetes.set(nom, v));
      poser("cf-connecting-ip", d.adresse === undefined ? adresseNeuve() : d.adresse);
      poser("origin", d.origine === undefined ? ORIGINE : d.origine);
      poser("content-type", d.type === undefined ? "application/json" : d.type);
      poser("cookie", d.cookie ?? null);
      const methode = d.methode ?? "POST";
      const body = methode === "GET" ? undefined : typeof corps === "string" || corps instanceof ReadableStream ? corps : JSON.stringify(corps);
      // Bâti à chaque appel : un Worker ne garde rien d'une requête à l'autre.
      const servir = creerServeur({
        config: s.config, biens: new Biens(BIENS_EXEMPLE), preuve: s.preuve, comptes: s.comptes, horloge: () => q.heure, delais: o.delais,
        async appeler(r) {
          s.sorties.push({ chemin: new URL(r.url).pathname, entetes: r.headers, corps: JSON.parse(await r.clone().text()) as Json });
          if (s.aLaPlace) return s.aLaPlace(r);
          await q.regler({ heure: q.heure });
          return recevoir(q.e, contexte().ctx, r, ROUTES, q.memoire, () => q.heure);
        },
      });
      const r = await servir(new Request(`${ORIGINE}${chemin}`, { method: methode, headers: entetes, body }));
      const texte = await r.text();
      const json = r.headers.get("content-type")?.startsWith("application/json");
      return { statut: r.status, corps: json ? (JSON.parse(texte) as Json) : {}, texte, entetes: r.headers };
    },
    preuveNeuve: (hote = HOTE) => s.preuve.emettre(hote, q.heure + 5 * MINUTE),
    navigateur: (adresse) => new Navigateur(s, adresse),
    async ouvert(adresse) {
      const n = s.navigateur(adresse);
      const r = await n.ouvrir();
      if (r.statut !== 200) throw new Error(`ouverture : ${JSON.stringify(r.corps)}`);
      return n;
    },
    async ancien() {
      const n = await s.ouvert();
      const r = await n.ecrire("Bonjour");
      if (r.statut !== 200) throw new Error(`premier message : ${JSON.stringify(r.corps)}`);
      q.heure += 11 * MINUTE;
      return n;
    },
    entrants: async () => (await q.sql("SELECT COUNT(*) AS n FROM messages WHERE sens = 'entrant'"))[0].n as number,
  };
  return s;
}

export const refuse = (statut: number, motif: string) => ({ statut, corps: { refus: motif, contact: CONTACT } });
export const dit = ({ statut, corps }: Recu) => ({ statut, corps });
export const textes = (r: Recu) => r.corps.messages.map((m: Json) => (m.morceaux as Json[] | null)?.map((x) => x.texte).join("") ?? null) as (string | null)[];
/** Attendre que la plateforme ait gardé `n` messages de visiteurs. */
export const gardes = (s: Site, n: number) => vi.waitFor(async () => expect(await s.entrants()).toBe(n), { timeout: 5000, interval: 10 });
/** Écrire, faire passer l'agent, et rendre ce que le visiteur reçoit. */
export async function converser(s: Site, n: Navigateur, texte: string, plus: Json = {}): Promise<Recu> {
  const avant = await s.entrants();
  const p = n.ecrire(texte, plus);
  await gardes(s, avant + 1);
  await s.q.passer(0);
  return p;
}
export const nomCookie = COOKIE;
