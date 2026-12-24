// Un mail avec des champs numérotés (« [COMMANDE_1] ») : le modèle les prend pour des jetons du sas et les recopie sans le dire.
// Un tel mail ne part jamais seul ni en lot, et la réponse à la proposition nomme les champs (src/titulaire/champs.ts) : le modèle
// peut le dire au titulaire avant son accord.

import { beforeEach, describe, expect, it } from "vitest";
import { champsDuMail, champsNumerotes, rappelDesChamps } from "../src/titulaire/champs";
import { RAISONS } from "../src/titulaire/coherence";
import { appel, dans, inscrire, journal, type Json, viderJournaux } from "./c3-outils";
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

  it("le numéro collé ou après un trait d'union aussi ; un sigle court reste une référence", () => {
    expect(champsNumerotes("[COMMANDE1], [COMMANDE-1], [SOUS-TOTAL_1], [LOT\u00a02]")).toEqual(["[COMMANDE1]", "[COMMANDE-1]", "[SOUS-TOTAL_1]", "[LOT\u00a02]"]);
    expect(champsNumerotes("[A4], [MP3], [TICKET-4521], [TICKET4521], (LOT 2), (COMMANDE_1)")).toEqual([]);
  });

  it("un jeton du sas que rien n'a remplacé, quel que soit son numéro, et entre parenthèses comme le sas l'écrit", () => {
    expect(champsNumerotes("(NUMERO_1), [NUMERO_120], [TITULAIRE], (PRENOM_TITULAIRE), [PERSONNE_7]")).toEqual(["(NUMERO_1)", "[NUMERO_120]", "[TITULAIRE]", "(PRENOM_TITULAIRE)", "[PERSONNE_7]"]);
  });

  it("ceux du sujet, puis ceux du corps, cinq au plus ; rien à dire d'un mail sans champ", () => {
    expect(champsDuMail({ sujet: "Commande [COMMANDE_1]", corps: "[COMMANDE_1] part le [DATE_1]." })).toEqual(["[COMMANDE_1]", "[DATE_1]"]);
    expect(champsDuMail({ sujet: "[LOT_1]", corps: Array.from({ length: 9 }, (_, i) => `[LIGNE_${i + 1}]`).join(" ") })).toEqual(["[LOT_1]", "[LIGNE_1]", "[LIGNE_2]", "[LIGNE_3]", "[LIGNE_4]"]);
    expect(champsDuMail({ corps: 12 })).toEqual([]);
    expect(rappelDesChamps(champsDuMail({ sujet: "Demain", corps: "Bonjour Paul, à demain." }))).toBe("");
  });

  it("la réponse à la proposition les nomme ; le mail attend toujours, tel que le titulaire l'a écrit", async () => {
    const corps = "Bonjour, votre commande [COMMANDE_1] part le [DATE_1].";
    const { rendu, file } = await apresProposition("champs-oui@exemple.fr", corps);
    expect(rendu).toMatch(/^Not done yet: waiting in the user's approval queue \(item \d+\)\. Reason: /);
    expect(rendu.endsWith(rappelDesChamps(["[COMMANDE_1]", "[DATE_1]"]))).toBe(true);
    expect(rendu).toContain("[COMMANDE_1], [DATE_1]");
    expect(file).toMatchObject([{ apercu: { corps } }]);
  });

  it("sans champ numéroté, la réponse ne change pas", async () => {
    const { rendu } = await apresProposition("champs-non@exemple.fr", "Bonjour, votre demande [TICKET_4521] est close.");
    expect(rendu).toMatch(/^Not done yet: waiting in the user's approval queue \(item \d+\)\. Reason: [^[\n]*$/);
  });

  it("permis d'envoyer seul, le clone attend l'accord pour ce mail ; sans champ, il part", async () => {
    const { jeton, titulaire } = await inscrire("champs-seul@exemple.fr");
    await appel("/autonomie/domaine", jeton, { domaine: "mails", niveau: "agir" }, "PUT");
    await dejaFait(titulaire);
    const envoyer = async (corps: string, sujet = "Suite") =>
      ((await appel("/messages", jeton, { texte: `OUTIL envoyer_mail ${JSON.stringify({ a: "client@exemple.fr", sujet, corps })}` })).corps as Json).actions as Json[];
    // L'adresse, nommée dans la demande, est celle d'un destinataire que le titulaire a choisi.
    expect(await envoyer("Bonjour, votre lot est prêt.")).toMatchObject([{ decision: "agir" }]);
    expect(await envoyer("Bonjour, votre lot [LOT_2] est prêt.")).toMatchObject([{ decision: "proposer", raison: RAISONS.doute }]);
    expect(await envoyer("Bonjour, il est prêt.", "Votre lot [LOT_2]")).toMatchObject([{ decision: "proposer", raison: RAISONS.doute }]);
  });

  it("déjà proposé par le réglage du titulaire, ce mail ne part pas avec « Tout valider » ; le même avec sa valeur, oui", async () => {
    const { jeton, titulaire } = await inscrire("champs-lot@exemple.fr");
    // Un genre sûr (cinq « oui » de suite) et un destinataire connu : tout ce que le lot demande.
    for (let i = 0; i < 5; i++) await dejaFait(titulaire, [["mails", "envoyer"]]);
    await dans(titulaire, async (m) => {
      m.sql("INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le) VALUES (?, ?, 'titulaire', 1, ?)", await m.c("Client", "personnes:nom"), await m.c("client@exemple.fr", "personnes:courriel"), Date.now());
    });
    for (const numero of ["[COMMANDE_1]", "4521"])
      await appel("/messages", jeton, { texte: `OUTIL envoyer_mail ${JSON.stringify({ a: "client@exemple.fr", sujet: "Suite", corps: `Votre commande ${numero} est prête.` })}` });
    const [champ, valeur] = (await appel("/a-valider", jeton)).corps as Json[];
    expect(champ).toMatchObject({ motif: "coherence", lot: false });
    expect(valeur).toMatchObject({ motif: "reglage", lot: true });
    expect((await appel("/a-valider/lot", jeton, { domaine: "mails", genre: "envoyer", ids: [champ.id, valeur.id] })).corps).toEqual({ valides: [valeur.id], ecartes: [champ.id] });
  });
});
