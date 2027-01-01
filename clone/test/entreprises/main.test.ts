// La main d'une conversation (plan 26.E, E2) : chaque passage sous condition, avec sa ligne du journal et ce qu'il entraîne. Ici
// par le Worker d'essai, pour une entreprise à l'essai ; par les routes de l'équipe dans equipe.test.ts.

import { describe, expect, it } from "vitest";
import { CONFIG_TOUR, servie, TEXTES } from "./tours";

const HEURE_MS = 3_600_000;
const REPONSE = "Nous sommes ouverts du mardi au samedi.";

/** Un texte que la main a retenu. */
const reponses = [{ etat: "retenu", motif: "main_prise" }];

describe("prendre et rendre la main", () => {
  it("les messages reçus sous la main d'un humain n'ouvrent aucun tour, même après la remise ; le suivant, si, avec la mention", async () => {
    const s = await servie();
    const { personne } = await s.ecrire("Bonjour");
    await s.passer();
    expect(await s.i.essaiPrendre(1, s.heure + HEURE_MS)).toBe(true);
    expect(await s.sql("SELECT etat, main_raison, main_par, main_le, reprise_le FROM conversations")).toEqual([{ etat: "humain", main_raison: "equipe", main_par: "camille", main_le: s.heure, reprise_le: s.heure + HEURE_MS }]);
    await s.ecrire("Vous êtes là ?", personne);
    await s.passer();
    expect(await s.i.essaiRendre(1)).toBe(true);
    await s.passer();
    expect([await s.tours(), await s.sql("SELECT marque FROM messages WHERE sens = 'entrant'")]).toEqual([["repondu"], [{ marque: null }, { marque: "main" }]]);
    expect(await s.sql("SELECT etat, main_raison, main_par, main_le, reprise_le, mention_due FROM conversations")).toEqual([{ etat: "agent", main_raison: null, main_par: null, main_le: null, reprise_le: null, mention_due: 1 }]);
    await s.ecrire("Et demain ?", personne);
    await s.passer();
    expect(await s.lus(personne)).toEqual([TEXTES.mention, REPONSE, TEXTES.mention, REPONSE]);
    expect(await s.sql("SELECT de, vers, raison, par FROM passages ORDER BY id")).toEqual([
      { de: "agent", vers: "humain", raison: "equipe", par: "camille" },
      { de: "humain", vers: "agent", raison: "remise", par: "camille" },
    ]);
  });

  it("un message qui attendait son tour n'en aura pas, même si la main revient aussitôt", async () => {
    for (const attendre of [true, false]) {
      const s = await servie();
      await s.ecrire("Bonjour");
      await s.i.essaiPrendre(1);
      if (attendre) await s.passer();
      await s.i.essaiRendre(1);
      await s.passer();
      expect([await s.tours(), await s.recues(), await s.sql("SELECT marque FROM messages")]).toEqual([[], [], [{ marque: "main" }]]);
    }
  });

  it("retient ce que l'agent avait à envoyer, avec la mention qui le précédait : elle redevient due", async () => {
    const s = await servie();
    const { personne } = await s.ecrire("Bonjour");
    await s.passer();
    await s.sql("UPDATE messages SET etat = 'a_envoyer' WHERE sens = 'sortant'");
    await s.sql("INSERT INTO echeances (conversation, genre, quand, depuis) VALUES (1, 'envoi', 1, 1)");
    await s.i.essaiPrendre(1);
    await s.passer();
    expect(await s.lus(personne)).toEqual([]);
    expect(await s.sql("SELECT regle, etat, motif FROM messages WHERE sens = 'sortant'")).toEqual([{ regle: "mention", ...reponses[0] }, { regle: null, ...reponses[0] }]);
    expect(await s.sql("SELECT mention_due FROM conversations")).toEqual([{ mention_due: 1 }]);
  });

  it.each([["une panne", "Bonjour", TEXTES.panne], ["un mot d'alerte", "urgence", TEXTES.alerte]])("le texte fixe qui a clos un tour est retenu, sa mention redevient due : %s", async (_, ecrit, texte) => {
    const s = await servie();
    const { personne } = await s.ecrire(ecrit);
    if (texte === TEXTES.panne) await s.prevoir({ arret: "erreur" });
    await s.panneEnvoi(true);
    await s.passer();
    await s.panneEnvoi(false);
    await s.i.essaiPrendre(1);
    await s.passer(60_000);
    expect(await s.lus(personne)).toEqual([]);
    expect(await s.sql("SELECT etat, motif FROM messages WHERE sens = 'sortant'")).toEqual([...reponses, ...reponses]);
    expect(await s.sql("SELECT mention_due FROM conversations")).toEqual([{ mention_due: 1 }]);
  });

  it("une mention déjà partie n'est pas due une seconde fois", async () => {
    for (const couper of [false, true]) {
      const s = await servie();
      const { personne } = await s.ecrire("Bonjour");
      await s.passer();
      await s.panneEnvoi(true);
      await s.ecrire("Et le lundi ?", personne);
      await s.passer();
      await s.panneEnvoi(false);
      if (couper) await s.i.couper();
      else await s.i.essaiPrendre(1);
      await s.passer(60_000);
      expect(await s.lus(personne)).toEqual([TEXTES.mention, REPONSE]);
      expect(await s.sql("SELECT mention_due FROM conversations")).toEqual([{ mention_due: 0 }]);
    }
  });

  it("à répondre, une mention que rien ne suit ne part pas non plus ; le texte d'alerte la dira", async () => {
    const s = await servie();
    const { personne } = await s.ecrire("Bonjour");
    await s.panneEnvoi(true);
    await s.passer();
    await s.panneEnvoi(false);
    await s.ecrire("Et le lundi ?", personne);
    await s.sql("INSERT INTO config (version, contenu_c, posee_le) VALUES (2, ?, 1)", await s.i.essaiSceller(JSON.stringify({ ...CONFIG_TOUR, textes: { ...TEXTES, panne: undefined } }), "config:2"));
    await s.passer();
    await s.passer(60_000);
    expect([await s.tours(), await s.lus(personne)]).toEqual([["repondu", "config_incomplete"], []]);
    await s.sql("DELETE FROM config WHERE version = 2");
    await s.ecrire("urgence", personne);
    await s.passer();
    expect(await s.lus(personne)).toEqual([TEXTES.mention, TEXTES.alerte]);
  });

  /** Une réponse écrite dont le premier envoi est tombé en panne, puis un mot d'alerte. */
  async function panneePuisAlerte() {
    const s = await servie();
    const { personne } = await s.ecrire("Bonjour");
    await s.panneEnvoi(true);
    await s.passer();
    expect(await s.sql("SELECT etat FROM messages WHERE sens = 'sortant'")).toEqual([{ etat: "a_envoyer" }, { etat: "a_envoyer" }]);
    await s.panneEnvoi(false);
    await s.ecrire("urgence", personne);
    await s.passer();
    return { s, personne };
  }
  it("un premier envoi en panne, puis un mot d'alerte : le texte d'alerte part, la réponse d'avant est retenue", async () => {
    const { s, personne } = await panneePuisAlerte();
    expect(await s.lus(personne)).toEqual([TEXTES.mention, TEXTES.alerte]);
    expect(await s.sql("SELECT etat, motif FROM messages WHERE auteur = 'agent'")).toEqual(reponses);
    expect(await s.sql("SELECT genre FROM echeances")).toEqual([{ genre: "nuit" }]);
  });

  it("un premier envoi en panne, puis la main passée et rendue : la réponse d'avant ne part plus", async () => {
    const { s, personne } = await panneePuisAlerte();
    expect(await s.i.essaiRendre(1)).toBe(true);
    await s.passer(60_000);
    expect(await s.lus(personne)).toEqual([TEXTES.mention, TEXTES.alerte]);
    expect(await s.sql("SELECT etat, motif FROM messages WHERE auteur = 'agent'")).toEqual(reponses);
  });

  it("la réponse d'avant est retenue dès que la main passe : rendue avant tout nouvel envoi, elle ne part pas non plus", async () => {
    const s = await servie();
    const { personne } = await s.ecrire("Bonjour");
    await s.panneEnvoi(true);
    await s.passer();
    await s.ecrire("urgence", personne);
    await s.passer();
    expect(await s.sql("SELECT etat, motif FROM messages WHERE auteur = 'agent'")).toEqual(reponses);
    await s.i.essaiRendre(1);
    await s.panneEnvoi(false);
    await s.passer(3_600_000);
    expect(await s.lus(personne)).toEqual([TEXTES.mention, TEXTES.alerte]);
  });

  it("une réponse que la main ne permet plus est retenue à l'envoi, sans arrêter les autres textes", async () => {
    const s = await servie();
    const { personne } = await s.ecrire("Bonjour");
    await s.panneEnvoi(true);
    await s.passer();
    await s.panneEnvoi(false);
    // La main a changé après l'écriture de la réponse, sans passer par une prise.
    await s.sql("UPDATE conversations SET etat = 'humain', main_raison = 'equipe', main_le = ?", s.heure + 1);
    await s.passer(60_000);
    expect(await s.lus(personne)).toEqual([]);
    expect(await s.sql("SELECT etat, motif FROM messages WHERE sens = 'sortant'")).toEqual([...reponses, ...reponses]);
    expect(await s.sql("SELECT mention_due FROM conversations")).toEqual([{ mention_due: 1 }]);
    expect(await s.sql("SELECT genre FROM echeances")).toEqual([{ genre: "nuit" }]);
  });

  it("deux fois, ou sur une conversation close, ne change rien", async () => {
    const s = await servie();
    await s.ecrire("Bonjour");
    expect(await s.i.essaiRendre(1)).toBe(false);
    expect(await s.i.essaiPrendre(1)).toBe(true);
    expect(await s.i.essaiPrendre(1)).toBe(false);
    await s.sql("UPDATE conversations SET etat = 'close', close_le = 1, main_raison = NULL, main_par = NULL, main_le = NULL, reprise_le = NULL");
    expect([await s.i.essaiPrendre(1), await s.i.essaiRendre(1), await s.i.essaiPrendre(99)]).toEqual([false, false, false]);
    expect(await s.sql("SELECT COUNT(*) AS n FROM passages")).toEqual([{ n: 1 }]);
  });

  it("une conversation à répondre se prend aussi, et garde ses signaux", async () => {
    const s = await servie();
    await s.ecrire("urgence");
    await s.passer();
    expect(await s.i.essaiPrendre(1)).toBe(true);
    expect(await s.sql("SELECT de, vers, raison FROM passages ORDER BY id")).toEqual([{ de: "agent", vers: "a_repondre", raison: "alerte" }, { de: "a_repondre", vers: "humain", raison: "equipe" }]);
    expect(await s.sql("SELECT genre FROM signaux")).toEqual([{ genre: "main_a_prendre" }]);
  });
});
