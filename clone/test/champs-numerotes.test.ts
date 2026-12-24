// Un mail avec des champs numérotés (« [COMMANDE_1] ») : le modèle les prend pour des jetons du sas et les recopie sans le dire.
// Un tel mail ne part jamais seul, et la réponse à la proposition nomme les champs (src/titulaire/champs.ts) : le modèle peut le
// dire au titulaire avant son accord.

import { beforeEach, describe, expect, it } from "vitest";
import { champsNumerotes, rappelDesChamps } from "../src/titulaire/champs";
import { RAISONS } from "../src/titulaire/coherence";
import { appel, inscrire, journal, type Json, viderJournaux } from "./c3-outils";
import { dejaFait } from "./deja-fait";

/** Ce que le modèle lit après avoir proposé ce mail. */
async function apresProposition(courriel: string, corps: string, sujet = "Votre commande") {
  const { jeton } = await inscrire(courriel);
  await viderJournaux();
  const r = (await appel("/messages", jeton, { texte: `OUTIL envoyer_mail ${JSON.stringify({ a: "client@exemple.fr", sujet, corps })}` })).corps as Json;
  expect(r.actions).toMatchObject([{ outil: "envoyer_mail", decision: "proposer" }]);
  const envois = (await journal()).filter((x) => x.chemin === "/v1/messages").map((x) => JSON.parse(x.corps) as Json);
  const [rendu] = (envois.at(-1)!.messages.at(-1).content as Json[]).filter((b) => b.type === "tool_result");
  return { rendu: rendu.content as string, file: (await appel("/a-valider", jeton)).corps as Json[] };
}

beforeEach(viderJournaux);

describe("les champs numérotés d'un mail", () => {
  it("un mot en capitales et un petit numéro, chacun une fois ; ni une référence, ni un autre crochet", () => {
    expect(champsNumerotes("Commande [COMMANDE_1] le [DATE_1], [SHIP_DATE_2], [ÉCHÉANCE_1], [LOT 1], encore [DATE_1].")).toEqual(["[COMMANDE_1]", "[DATE_1]", "[SHIP_DATE_2]", "[ÉCHÉANCE_1]", "[LOT 1]"]);
    expect(champsNumerotes("Demande [TICKET_4521], [Nom du client], [DATE LIMITE], [1], [x], [A1], [COMMANDE_1")).toEqual([]);
  });

  it("cinq au plus, et rien à dire d'un corps sans champ", () => {
    expect(champsNumerotes(Array.from({ length: 9 }, (_, i) => `[LIGNE_${i + 1}]`).join(" "))).toHaveLength(5);
    expect(rappelDesChamps("Bonjour Paul, à demain.")).toBe("");
    expect(rappelDesChamps(undefined)).toBe("");
  });

  it("la réponse à la proposition les nomme ; le mail attend toujours, tel que le titulaire l'a écrit", async () => {
    const corps = "Bonjour, votre commande [COMMANDE_1] part le [DATE_1].";
    const { rendu, file } = await apresProposition("champs-oui@exemple.fr", corps);
    expect(rendu).toMatch(/^Not done yet: waiting in the user's approval queue \(item \d+\)\. Reason: /);
    expect(rendu.endsWith(rappelDesChamps(corps))).toBe(true);
    expect(rendu).toContain("[COMMANDE_1], [DATE_1]");
    expect(file).toMatchObject([{ apercu: { corps } }]);
  });

  it("sans champ numéroté dans le corps, la réponse ne change pas", async () => {
    const { rendu } = await apresProposition("champs-non@exemple.fr", "Bonjour, votre demande [TICKET_4521] est close.", "[LOT_1] Votre demande");
    expect(rendu).toMatch(/^Not done yet: waiting in the user's approval queue \(item \d+\)\. Reason: [^[\n]*$/);
  });

  it("permis d'envoyer seul, le clone attend l'accord pour ce mail ; sans champ, il part", async () => {
    const { jeton, titulaire } = await inscrire("champs-seul@exemple.fr");
    await appel("/autonomie/domaine", jeton, { domaine: "mails", niveau: "agir" }, "PUT");
    await dejaFait(titulaire);
    const envoyer = async (corps: string) =>
      ((await appel("/messages", jeton, { texte: `OUTIL envoyer_mail ${JSON.stringify({ a: "client@exemple.fr", sujet: "Suite", corps })}` })).corps as Json).actions as Json[];
    // L'adresse, nommée dans la demande, est celle d'un destinataire que le titulaire a choisi.
    expect(await envoyer("Bonjour, votre lot est prêt.")).toMatchObject([{ decision: "agir" }]);
    expect(await envoyer("Bonjour, votre lot [LOT_2] est prêt.")).toMatchObject([{ decision: "proposer", raison: RAISONS.doute }]);
  });
});
