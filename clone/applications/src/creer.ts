// Un Worker d'applications, pour une famille d'intégrations (sous-lot 26.4) : sans adresse publique, appelé par le relais
// seul, par RPC. Il ne garde rien entre deux appels.

import { WorkerEntrypoint } from "cloudflare:workers";
import { adresseJumelle, adresseSure, applicationCle, cleValide, depotPermis, hotesDeLaCle, type ApplicationsRpc, type Cle, type DepotFichier, type FamilleApplications } from "../../commun/applications";
import { ARGUMENTS_MAX } from "../../commun/ecritures";
import { budgetEnVol } from "../../commun/en-vol";
import { LICENCES } from "./licences";
import { DELAI_ACTION, DELAI_VERIFICATION, deposer, executer, outils, verifier, type Integration } from "./moteur";
import { sortieFiltree, type Appel } from "./sortie";
import { PAGES_ACCORD } from "./sondes";

/**
 * Rien d'une intégration n'est écrit au journal : leur client HTTP y met l'erreur de l'éditeur, qui peut reprendre un bout de
 * la clé (« Invalid API Key provided: rk_test_abcd**** »). Le relais écrit seul, et seulement l'application et l'issue.
 */
const muet = () => {};
for (const k of ["log", "info", "warn", "error", "debug", "trace"] as const) console[k] = muet;

/**
 * Le filtre de sortie (src/sortie.ts) : le code d'une intégration ne joint que les hôtes de son application, pour l'appel en
 * cours (hotesDeLaCle sur la clé de cet appel : ses hôtes fixes, et pour la famille « b » celui de la clé) ; hors d'un
 * appel, rien ne sort. Dans la famille « a » aussi, une intégration ne joint jamais l'hôte d'une autre application de la
 * famille.
 *
 * Tout passe par ce `globalThis.fetch` : le client HTTP des intégrations (pieces-common, qui y passe aussi l'option
 * `dispatcher` d'undici, sans effet ici), celui de Notion (src/fetch-natif.ts), et `node:http` et `node:https` de
 * nodejs_compat, que workerd envoie par ce même `globalThis.fetch` (vérifié le 07.12.2026 sur workerd 2026-11-19 : un hôte
 * hors liste est refusé, rien ne sort ; Odoo, en XML-RPC par `node:https`, y passe). Le SDK de Stripe passe par
 * `node:https`, mais n'y envoie rien : il attend un événement « socket » que workerd n'émet pas. Ses trois actions sont des
 * écritures, refusées en lecture seule (src/moteur.ts).
 *
 * Posé une fois, il ne se remplace plus : `fetch` devient non modifiable et non reconfigurable sur `globalThis`. Une
 * intégration qui y remettrait un autre `fetch` lève une erreur (en code strict) ou ne change rien, et le filtre reste.
 */
let pose: ReturnType<typeof sortieFiltree>["appel"] | null = null;
function filtrerSortie() {
  // Un seul filtre par isolat, le même pour toutes les familles : il ne dépend que de l'appel en cours.
  if (pose) return pose;
  const s = sortieFiltree(globalThis.fetch);
  Object.defineProperty(globalThis, "fetch", { value: s.fetch, writable: false, configurable: false, enumerable: true });
  pose = s.appel;
  return pose;
}

/** Une redirection reçue par la vérification : la sortie ne la suit pas ; l'éditeur n'a pas dit si la clé vaut. */
const redirection = (statut?: number) => statut !== undefined && statut >= 300 && statut < 400;

/** Les délais d'un appel ; les essais seuls en donnent d'autres (test/applications-sortie.ts). */
export type Delais = { action: number; verification: number };

/**
 * Chaque intégration s'évalue à la demande, au premier appel qui la vise. Son code est tout de même dans le fichier unique
 * du Worker (wrangler y intègre les `import()`), chargé au démarrage.
 */
export function creerApplications(famille: FamilleApplications, integrations: Record<string, () => Promise<Integration>>, delais: Delais = { action: DELAI_ACTION, verification: DELAI_VERIFICATION }) {
  const appel = filtrerSortie();
  /**
   * Un appel, dans son contexte : ses hôtes, et sa fin, au délai donné ou à son retour. Toute requête encore en route est
   * alors annulée, et plus rien ne part en son nom.
   */
  const dansUnAppel = async <T>(hotes: ReadonlySet<string>, ms: number, f: (v: Appel) => Promise<T>): Promise<T> => {
    const fin = new AbortController();
    const t = setTimeout(() => fin.abort(new Error("délai")), ms);
    const v: Appel = { panne: false, hotes, fin: fin.signal };
    try {
      return await appel.run(v, () => f(v));
    } finally {
      clearTimeout(t);
      fin.abort(new Error("appel fini"));
    }
  };
  const chargees = new Map<string, Promise<Integration>>();
  const trouver = async (id: string) => {
    const a = applicationCle(id);
    const charger = Object.hasOwn(integrations, id) ? integrations[id] : undefined;
    if (!a || a.famille !== famille || !charger) throw new Error("application inconnue");
    let i = chargees.get(id);
    if (!i) {
      // Un import manqué ne reste pas en mémoire : l'appel suivant le retente.
      i = charger();
      chargees.set(id, i);
      i.catch(() => {
        if (chargees.get(id) === i) chargees.delete(id);
      });
    }
    return { a, i: await i };
  };
  /** L'application et sa clé, contrôlée une seconde fois ici (cleValide, adresseSure), et les hôtes permis pour cet appel. */
  const cle = async (id: string, c: Cle) => {
    const t = await trouver(id);
    const hotes = cleValide(t.a, c) ? hotesDeLaCle(t.a, c) : null;
    if (!hotes) throw new Error("clé invalide");
    return { ...t, hotes };
  };
  /** Les fichiers que cet isolat tient en même temps. */
  const reserverEnVol = budgetEnVol();
  return class Applications extends WorkerEntrypoint implements ApplicationsRpc {
    async outils(d: { application: string }) {
      // Aucune sortie : l'appel n'a aucun hôte permis.
      return dansUnAppel(new Set(), delais.verification, async () => {
        const { a, i } = await trouver(d.application);
        return { outils: outils(i, a) };
      });
    }
    async verifier(d: { application: string; cle: Cle }): Promise<{ valide: boolean; adresse?: string }> {
      const { a, i, hotes } = await cle(d.application, d.cle);
      // L'adresse jumelle (26.8) : pour une application à page d'accord (WordPress, WooCommerce), la redirection de la sonde
      // vers la même adresse à « www. » près. Aucune autre redirection n'est suivie.
      const jumelle = (c: Cle, v: Appel) =>
        a.accord && a.hoteDe && !v.panne && redirection(v.statut) && v.url ? adresseJumelle(c[a.hoteDe], v.url, v.lieu) : null;
      // Les intégrations avalent l'erreur de leur vérification (Stripe et Notion rendent « non valide » sur toute erreur) : la
      // sortie, elle, voit une panne ou une redirection. Une clé « refusée » pendant une panne, ou sur une redirection, n'est
      // pas un refus.
      const essai = (c: Cle, h: ReadonlySet<string>, suivre: boolean) =>
        dansUnAppel(h, delais.verification, async (v): Promise<{ valide: boolean } | { jumelle: string }> => {
          let valide: boolean;
          try {
            valide = await verifier(i, a, c, v.fin);
          } catch (x) {
            const j = suivre ? jumelle(c, v) : null;
            if (j) return { jumelle: j };
            throw x;
          }
          if (!valide && (v.panne || redirection(v.statut))) {
            const j = suivre ? jumelle(c, v) : null;
            if (j) return { jumelle: j };
            throw new Error("application : injoignable");
          }
          return { valide };
        });
      const r = await essai(d.cle, hotes, true);
      if ("valide" in r) return r;
      // Une seule redirection suivie : la clé refaite sur l'adresse adoptée, contrôlée de nouveau, dans un second appel dont
      // les hôtes sont ceux de cette clé ; le filtre de sortie reste le même.
      const adoptee: Cle = { ...d.cle, [a.hoteDe!]: r.jumelle };
      const h = cleValide(a, adoptee) ? hotesDeLaCle(a, adoptee) : null;
      if (!h) throw new Error("application : injoignable");
      const s = await essai(adoptee, h, false);
      if (!("valide" in s)) throw new Error("application : injoignable");
      return s.valide ? { valide: true, adresse: r.jumelle } : { valide: false };
    }
    async executer(d: { application: string; action: string; cle: Cle; arguments: Record<string, unknown>; oui?: string }) {
      const { a, i, hotes } = await cle(d.application, d.cle);
      if (!d.arguments || typeof d.arguments !== "object" || Array.isArray(d.arguments) || JSON.stringify(d.arguments).length > ARGUMENTS_MAX) throw new Error("demande invalide");
      return dansUnAppel(hotes, delais.action, (v) => executer(i, a, d.action, d.cle, d.arguments, v, d.oui));
    }
    async deposer(d: DepotFichier) {
      const { a, i, hotes } = await cle(d.application, d.cle);
      if (!depotPermis(a, d)) throw new Error("demande invalide");
      // Trop de fichiers à la fois dans cet isolat : rien ne part, il se redépose plus tard.
      const rendre = reserverEnVol(d.octets.length);
      if (!rendre) throw new Error("application : injoignable");
      try {
        return await dansUnAppel(hotes, delais.action, (v) => deposer(i, a, d, v.fin));
      } finally {
        rendre();
      }
    }
    async accord(d: { application: string; adresse: string }) {
      // Une application de la famille qui a sa page d'accord (26.8) ; l'adresse déjà sûre, telle qu'adresseSure la rend.
      const a = applicationCle(d.application);
      const page = a && a.famille === famille && a.accord && Object.hasOwn(PAGES_ACCORD, a.id) ? PAGES_ACCORD[a.id] : undefined;
      if (!page) throw new Error("application inconnue");
      const adresse = adresseSure(d.adresse);
      if (adresse === null || adresse !== d.adresse) throw new Error("adresse refusée");
      // Le seul hôte du site. Une panne (pas de réponse, une erreur de serveur) n'est pas une page absente : « injoignable ».
      const lire = (site: string) =>
        dansUnAppel(new Set([new URL(site).hostname]), delais.verification, async (v) => {
          let point: string | null;
          try {
            point = await page(site);
          } catch {
            throw new Error("application : injoignable");
          }
          if (v.panne) throw new Error("application : injoignable");
          return { point, jumelle: point === null && redirection(v.statut) && v.url ? adresseJumelle(site, v.url, v.lieu) : null };
        });
      const r = await lire(adresse);
      if (r.point !== null || !r.jumelle) return { point: r.point };
      // Une seule redirection suivie, vers la même adresse à « www. » près : un second appel, à ce seul hôte. Une autre
      // redirection, là, n'est plus suivie.
      const s = await lire(r.jumelle);
      return s.point === null ? { point: null } : { point: s.point, adresse: r.jumelle };
    }
    async licences() {
      return LICENCES;
    }
  };
}
