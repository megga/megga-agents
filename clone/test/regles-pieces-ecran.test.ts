import { env, runDurableObjectAlarm } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";
import { instanceDe } from "../src/porte/instances";
import * as documents from "../src/titulaire/documents";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { appel, dans, inscrire, type Json } from "./c3-outils";

vi.setConfig({ testTimeout: 30_000 });

// Ce que les écrans disent des règles et des pièces jointes (console/src/lib/textes-clone.ts, regles et pieces) : ici, le moteur le
// fait. Un essai qui tombe demande de relire ces textes.

const outil = async (jeton: string, nom: string, entree: unknown) => ((await appel("/messages", jeton, { texte: `OUTIL ${nom} ${JSON.stringify(entree)}` })).corps as Json).actions as Json[];
const decisions = async (jeton: string, nom: string, entree: unknown) => (await outil(jeton, nom, entree)).map((a) => a.decision);
const regle = async (jeton: string, id: number) => ((await appel("/portrait", jeton)).corps as Json).regles.find((r: Json) => r.id === id);
const MAIL = { a: "julie@exemple.fr", sujet: "Pour la banque", corps: "Bonjour" };
const NOTE = { texte: "Message à la banque" };

describe("ce que les écrans disent des règles", () => {
  it("une règle « Mails » refuse l'e-mail, pas une application connectée ; « Administratif » et « Partout », si", async () => {
    for (const [domaine, mail, application] of [
      ["mails", true, false],
      ["administratif", false, true],
      [undefined, true, true],
    ] as const) {
      const { jeton } = await inscrire(`regle-lieu-${domaine ?? "partout"}@exemple.fr`);
      expect((await appel("/outils", jeton, { id: "essai" })).statut).toBeLessThan(300);
      await appel("/regles", jeton, { texte: "Ne jamais écrire à ma banque", motif: "banque", ...(domaine ? { domaine } : {}) });
      expect((await decisions(jeton, "envoyer_mail", MAIL)).includes("refuser"), `${domaine} : l'e-mail`).toBe(mail);
      expect((await decisions(jeton, "t_essai__creer_note", NOTE)).includes("refuser"), `${domaine} : l'application`).toBe(application);
    }
  });

  it("confirmer avec les mots lus garde ceux-là, même si la proposition a changé entre-temps", async () => {
    const { jeton, titulaire } = await inscrire("regle-mots-lus@exemple.fr");
    const { id } = (await appel("/regles", jeton, { texte: "Pas de « virement » par mail" })).corps as Json;
    await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
    expect((await regle(jeton, id)).traduction).toMatchObject({ etat: "proposee", termes: ["virement"], domaine: "mails" });
    // Le texte corrigé ailleurs : une autre proposition, que cet écran n'a pas montrée.
    await appel("/portrait/corriger", jeton, { genre: "regle", id, valeur: "Pas de « facture » par mail" });
    await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
    expect((await regle(jeton, id)).traduction).toMatchObject({ termes: ["facture"] });
    expect((await appel(`/regles/${id}`, jeton, { decision: "accepter", motif: "virement", domaine: "mails" })).statut).toBe(200);
    expect(await regle(jeton, id)).toMatchObject({ motif: "virement", domaine: "mails" });
  });

  it("corriger une règle confirmée la désarme jusqu'aux nouveaux mots", async () => {
    const { jeton, titulaire } = await inscrire("regle-corrigee@exemple.fr");
    const { id } = (await appel("/regles", jeton, { texte: "Pas de « virement » par mail" })).corps as Json;
    await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
    await appel(`/regles/${id}`, jeton, { decision: "accepter" });
    const mail = { ...MAIL, sujet: "Le virement" };
    expect(await decisions(jeton, "envoyer_mail", mail)).toEqual(["refuser"]);
    await appel("/portrait/corriger", jeton, { genre: "regle", id, valeur: "Pas de « virement » par mail." });
    expect((await regle(jeton, id)).motif).toBeNull();
    expect(await decisions(jeton, "envoyer_mail", mail)).not.toContain("refuser");
  });

  it("des mots donnés à l'ajout restent quand le texte change", async () => {
    const { jeton } = await inscrire("regle-mots-donnes@exemple.fr");
    const { id } = (await appel("/regles", jeton, { texte: "Ne jamais écrire à ma banque", motif: "banque", domaine: "mails" })).corps as Json;
    await appel("/portrait/corriger", jeton, { genre: "regle", id, valeur: "Rien à ma banque" });
    expect(await decisions(jeton, "envoyer_mail", MAIL)).toEqual(["refuser"]);
  });
});

describe("ce qu'À valider dit des pièces jointes", () => {
  it("un document supprimé quitte l'aperçu, et l'action garde le nombre de pièces demandées", async () => {
    const { jeton, titulaire } = await inscrire("pieces-supprimees@exemple.fr");
    const deposer = (nom: string) =>
      dans(titulaire, async (m) => {
        const v = m as unknown as VraiMagasin;
        const pret = await documents.preparer(v, 1, documents.prochainDocument(v), { nom, type: "application/pdf", octets: new Uint8Array([37, 80, 68, 70]), decoupe: { morceaux: [], longueur: 0 } });
        return (await documents.inscrire(v, [pret]))[0].id;
      });
    const [devis, plan] = [await deposer("devis.pdf"), await deposer("plan.pdf")];
    await outil(jeton, "envoyer_mail", { ...MAIL, pieces: [devis, plan] });
    const lue = async () => ((await appel("/a-valider", jeton)).corps as Json[]).map((c) => [(c.apercu.pieces ?? []).map((p: Json) => p.nom), c.entree.pieces.length]);
    expect(await lue()).toEqual([[["devis.pdf", "plan.pdf"], 2]]);
    await dans(titulaire, async (m) => documents.supprimer(m as unknown as VraiMagasin, plan));
    expect(await lue()).toEqual([[["devis.pdf"], 2]]);
    await dans(titulaire, async (m) => documents.supprimer(m as unknown as VraiMagasin, devis));
    expect(await lue()).toEqual([[[], 2]]);
  });
});
