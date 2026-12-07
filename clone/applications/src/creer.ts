// Un Worker d'applications, pour une famille d'intégrations (sous-lot 26.4) : sans adresse publique, appelé par le relais
// seul, par RPC. Il ne garde rien entre deux appels.

import { WorkerEntrypoint } from "cloudflare:workers";
import { APPLICATIONS_CLE, applicationCle, cleValide, hotesDeLaCle, type ApplicationsRpc, type Cle, type FamilleApplications } from "../../commun/applications";
import { LICENCES } from "./licences";
import { executer, outils, verifier, type Integration } from "./moteur";
import { sortieFiltree, type Appel } from "./sortie";

/**
 * Rien d'une intégration n'est écrit au journal : leur client HTTP y met l'erreur de l'éditeur, qui peut reprendre un bout de
 * la clé (« Invalid API Key provided: rk_test_abcd**** »). Le relais écrit seul, et seulement l'application et l'issue.
 */
const muet = () => {};
for (const k of ["log", "info", "warn", "error", "debug", "trace"] as const) console[k] = muet;

/**
 * Le filtre de sortie (src/sortie.ts) : le code d'une intégration ne joint que les hôtes permis. Famille à hôtes fixes
 * (« a ») : les hôtes de la famille, pour tout l'isolat. Famille dont l'hôte vient de la clé (« b ») : ceux de l'appel en
 * cours (hotesDeLaCle sur la clé de cet appel) ; hors d'un appel, rien ne sort.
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
function filtrerSortie(fixes: ReadonlySet<string> | null) {
  const s = sortieFiltree(globalThis.fetch, fixes);
  Object.defineProperty(globalThis, "fetch", { value: s.fetch, writable: false, configurable: false, enumerable: true });
  return s.appel;
}

/** Une redirection reçue par la vérification : la sortie ne la suit pas ; l'éditeur n'a pas dit si la clé vaut. */
const redirection = (statut?: number) => statut !== undefined && statut >= 300 && statut < 400;

/**
 * Chaque intégration s'évalue à la demande, au premier appel qui la vise. Son code est tout de même dans le fichier unique
 * du Worker (wrangler y intègre les `import()`), chargé au démarrage.
 */
export function creerApplications(famille: FamilleApplications, integrations: Record<string, () => Promise<Integration>>) {
  const membres = APPLICATIONS_CLE.filter((a) => a.famille === famille);
  // Une famille dont une application lit son hôte dans la clé : le filtre par appel pour toute la famille.
  const parAppel = membres.some((a) => a.hoteDe);
  const appel = filtrerSortie(parAppel ? null : new Set(membres.flatMap((a) => a.hotes)));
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
  return class Applications extends WorkerEntrypoint implements ApplicationsRpc {
    async outils(d: { application: string }) {
      // Aucune sortie : l'appel n'a aucun hôte permis.
      return appel.run({ panne: false, hotes: new Set() }, async () => ({ outils: outils((await trouver(d.application)).i) }));
    }
    async verifier(d: { application: string; cle: Cle }) {
      const { a, i, hotes } = await cle(d.application, d.cle);
      // Les intégrations avalent l'erreur de leur vérification (Stripe et Notion rendent « non valide » sur toute erreur) : la
      // sortie, elle, voit une panne ou une redirection. Une clé « refusée » pendant une panne, ou sur une redirection, n'est
      // pas un refus.
      const v: Appel = { panne: false, hotes };
      const valide = await appel.run(v, () => verifier(i, a, d.cle));
      if (!valide && (v.panne || redirection(v.statut))) throw new Error("application : injoignable");
      return { valide };
    }
    async executer(d: { application: string; action: string; cle: Cle; arguments: Record<string, unknown> }) {
      const { a, i, hotes } = await cle(d.application, d.cle);
      if (!d.arguments || typeof d.arguments !== "object" || Array.isArray(d.arguments) || JSON.stringify(d.arguments).length > 50_000) throw new Error("demande invalide");
      const v: Appel = { panne: false, hotes };
      return appel.run(v, () => executer(i, a, d.action, d.cle, d.arguments, v));
    }
    async licences() {
      return LICENCES;
    }
  };
}
