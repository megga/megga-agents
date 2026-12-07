// Un Worker d'applications, pour une famille d'intégrations (sous-lot 26.4) : sans adresse publique, appelé par le relais
// seul, par RPC. Il ne garde rien entre deux appels.

import { AsyncLocalStorage } from "node:async_hooks";
import { WorkerEntrypoint } from "cloudflare:workers";
import { APPLICATIONS_CLE, applicationCle, cleValide, type ApplicationsRpc, type Cle, type FamilleApplications } from "../../commun/applications";
import { LICENCES } from "./licences";
import { executer, outils, verifier, type Integration } from "./moteur";

/**
 * Rien d'une intégration n'est écrit au journal : leur client HTTP y met l'erreur de l'éditeur, qui peut reprendre un bout de
 * la clé (« Invalid API Key provided: rk_test_abcd**** »). Le relais écrit seul, et seulement l'application et l'issue.
 */
const muet = () => {};
for (const k of ["log", "info", "warn", "error", "debug", "trace"] as const) console[k] = muet;

/** Ce que la sortie a vu pendant une vérification : une panne (pas de réponse, ou une erreur de serveur chez l'éditeur). */
const vu = new AsyncLocalStorage<{ panne: boolean }>();

/**
 * Le filtre de sortie : le code d'une intégration ne joint que les hôtes de sa famille (ApplicationCle.hotes), en https, sur
 * le port par défaut. Tout passe par ce `globalThis.fetch` : le client HTTP des intégrations (pieces-common), celui de Notion
 * (src/fetch-natif.ts), et `node:http` et `node:https` de nodejs_compat, que workerd envoie par ce même `globalThis.fetch`
 * (vérifié le 07.12.2026 sur workerd 2026-11-19 : un hôte hors liste est refusé, rien ne sort). Le SDK de Stripe passe par
 * `node:https`, mais n'y envoie rien : il attend un événement « socket » que workerd n'émet pas. Ses trois actions sont des
 * écritures, refusées en lecture seule (src/moteur.ts). Une redirection n'est pas suivie en douce : elle revient au client
 * HTTP de l'intégration, dont la requête suivante repasse par ce filtre. Les options de la requête passent telles quelles.
 */
function filtrerSortie(hotes: Set<string>): void {
  const natif = globalThis.fetch;
  globalThis.fetch = async function fetchFiltre(entree: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = new URL(entree instanceof Request ? entree.url : String(entree));
    if (url.protocol !== "https:" || url.port !== "" || url.username || url.password || !hotes.has(url.hostname)) throw new Error("sortie refusée");
    try {
      const r = await natif(entree, { ...init, redirect: "manual" });
      if (r.status >= 500) {
        const v = vu.getStore();
        if (v) v.panne = true;
      }
      return r;
    } catch (x) {
      const v = vu.getStore();
      if (v) v.panne = true;
      throw x;
    }
  } as typeof fetch;
}

/**
 * Chaque intégration se charge à la demande, au premier appel qui la vise : le démarrage du Worker ne lit que le code, et
 * une famille de plusieurs intégrations ne coûte au réveil que celle qui sert.
 */
export function creerApplications(famille: FamilleApplications, integrations: Record<string, () => Promise<Integration>>) {
  filtrerSortie(new Set(APPLICATIONS_CLE.filter((a) => a.famille === famille).flatMap((a) => a.hotes)));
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
  const cle = async (id: string, c: Cle) => {
    const t = await trouver(id);
    if (!cleValide(t.a, c)) throw new Error("clé invalide");
    return t;
  };
  return class Applications extends WorkerEntrypoint implements ApplicationsRpc {
    async outils(d: { application: string }) {
      return { outils: outils((await trouver(d.application)).i) };
    }
    async verifier(d: { application: string; cle: Cle }) {
      const { a, i } = await cle(d.application, d.cle);
      // Les intégrations avalent l'erreur de leur vérification (Stripe et Notion rendent « non valide » sur toute erreur) : la
      // sortie, elle, voit une panne. Une clé « refusée » pendant une panne n'est pas un refus.
      const v = { panne: false };
      const valide = await vu.run(v, () => verifier(i, a, d.cle));
      if (!valide && v.panne) throw new Error("application : injoignable");
      return { valide };
    }
    async executer(d: { application: string; action: string; cle: Cle; arguments: Record<string, unknown> }) {
      const { a, i } = await cle(d.application, d.cle);
      if (!d.arguments || typeof d.arguments !== "object" || Array.isArray(d.arguments) || JSON.stringify(d.arguments).length > 50_000) throw new Error("demande invalide");
      return executer(i, a, d.action, d.cle, d.arguments);
    }
    async licences() {
      return LICENCES;
    }
  };
}
