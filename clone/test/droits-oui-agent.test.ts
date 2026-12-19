// Le « oui » d'une action proposée par un agent, hors workflow : l'outil doit encore être dans les droits de l'agent au
// moment du « oui » (ses outils, ou les applications de sa spécialité pour un outil tiers). Sinon rien ne part, et la
// proposition est close comme une proposition échue, comme pour un workflow (workflows.droitsAuOui).

import { describe, expect, it } from "vitest";
import { OUTILS_AGENT } from "../src/titulaire/agents";
import { appel, dans, inscrire } from "./c3-outils";

type Json = Record<string, any>;

const COMPTABLE = "finance-bookkeeper-controller";
const MAIL = 'OUTIL envoyer_mail {"a":"julie@exemple.fr","sujet":"Facture de novembre","corps":"Bonjour Julie, voici la facture."}';
const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
const lignes = (titulaire: string, requete: string) => dans(titulaire, async (m) => m.sql(requete));

/** Un titulaire, son agent 2 (tous les outils), et un envoi que l'agent a proposé : le numéro de la proposition. */
async function proposition(courriel: string, parDelegation: boolean) {
  const t = await inscrire(courriel);
  expect((await appel("/agents", t.jeton, { prenom: "Margaux", specialite: { catalogue: COMPTABLE }, outils: [...OUTILS_AGENT] })).statut).toBe(201);
  const r = parDelegation
    ? ((await appel("/messages", t.jeton, { texte: suite([["confier", { agent: 2, demande: MAIL }]]) })).corps as Json)
    : ((await appel("/agents/2/messages", t.jeton, { texte: MAIL })).corps as Json);
  const id = r.actions.find((a: Json) => a.outil === "envoyer_mail")?.aValider as number;
  expect(id).toBeGreaterThan(0);
  return { ...t, id };
}

const sansEnvoi = OUTILS_AGENT.filter((o) => o !== "envoyer_mail");

describe("le « oui » d'une action proposée par un agent, hors workflow", () => {
  for (const parDelegation of [true, false])
    it(`l'outil retiré à l'agent depuis la proposition : rien ne part, la proposition est close (${parDelegation ? "confiée par le clone" : "sa conversation"})`, async () => {
      const { jeton, titulaire, id } = await proposition(`droits-oui-${parDelegation ? "confie" : "direct"}@exemple.fr`, parDelegation);
      expect((await appel("/agents/2", jeton, { outils: sansEnvoi }, "PUT")).statut).toBe(200);

      const r = await appel(`/a-valider/${id}`, jeton, { decision: "oui" });
      expect(r.statut).not.toBe(200);
      expect(r.corps.erreur).toBe("proposition déjà expirée");
      expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM sorties")).toEqual([{ n: 0 }]);
      expect(await lignes(titulaire, `SELECT etat, entree_c FROM a_valider WHERE id = ${id}`)).toEqual([{ etat: "expire", entree_c: "" }]);
      expect(await lignes(titulaire, "SELECT resultat FROM episodes WHERE resultat IN ('valide', 'expire')")).toEqual([{ resultat: "expire" }]);
      // Un second « oui » ne la rejoue pas.
      expect((await appel(`/a-valider/${id}`, jeton, { decision: "oui" })).statut).not.toBe(200);
      expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM sorties")).toEqual([{ n: 0 }]);
    });

  it("l'outil encore dans ses outils : le « oui » part, même si un autre outil lui a été retiré", async () => {
    const { jeton, titulaire, id } = await proposition("droits-oui-garde@exemple.fr", true);
    expect((await appel("/agents/2", jeton, { outils: OUTILS_AGENT.filter((o) => o !== "archiver_mail") }, "PUT")).statut).toBe(200);
    expect((await appel(`/a-valider/${id}`, jeton, { decision: "oui" })).statut).toBe(200);
    expect(await lignes(titulaire, `SELECT etat FROM a_valider WHERE id = ${id}`)).toEqual([{ etat: "valide" }]);
    expect(await lignes(titulaire, "SELECT resultat FROM episodes WHERE resultat IN ('valide', 'expire')")).toEqual([{ resultat: "valide" }]);
  });

  it("le « non » passe toujours, l'outil retiré ou non", async () => {
    const { jeton, titulaire, id } = await proposition("droits-oui-non@exemple.fr", true);
    expect((await appel("/agents/2", jeton, { outils: sansEnvoi }, "PUT")).statut).toBe(200);
    expect((await appel(`/a-valider/${id}`, jeton, { decision: "non" })).statut).toBe(200);
    expect(await lignes(titulaire, `SELECT etat FROM a_valider WHERE id = ${id}`)).toEqual([{ etat: "refuse" }]);
  });
});
