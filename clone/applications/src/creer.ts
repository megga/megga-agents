// Un Worker d'applications, pour une famille d'intégrations (sous-lot 26.4) : sans adresse publique, appelé par le relais
// seul, par RPC. Il ne garde rien entre deux appels.

import { WorkerEntrypoint } from "cloudflare:workers";
import { applicationCle, cleValide, type ApplicationsRpc, type Cle, type FamilleApplications } from "../../commun/applications";
import { LICENCES } from "./licences";
import { executer, outils, verifier, type Integration } from "./moteur";

/**
 * Rien d'une intégration n'est écrit au journal : leur client HTTP y met l'erreur de l'éditeur, qui peut reprendre un bout de
 * la clé (« Invalid API Key provided: rk_test_abcd**** »). Le relais écrit seul, et seulement l'application et l'issue.
 */
const muet = () => {};
for (const k of ["log", "info", "warn", "error", "debug", "trace"] as const) console[k] = muet;

/**
 * Chaque intégration se charge à la demande, au premier appel qui la vise : le démarrage du Worker ne lit que le code, et
 * une famille de plusieurs intégrations ne coûte au réveil que celle qui sert.
 */
export function creerApplications(famille: FamilleApplications, integrations: Record<string, () => Promise<Integration>>) {
  const chargees = new Map<string, Promise<Integration>>();
  const trouver = async (id: string) => {
    const a = applicationCle(id);
    const charger = Object.hasOwn(integrations, id) ? integrations[id] : undefined;
    if (!a || a.famille !== famille || !charger) throw new Error("application inconnue");
    let i = chargees.get(id);
    if (!i) chargees.set(id, (i = charger()));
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
      return { valide: await verifier(i, a, d.cle) };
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
