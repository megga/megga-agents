// Un mot d'alerte quand l'agent n'a pas la main : la conversation attend une réponse, ou un humain la tient (Julien, 31.12.2026 et
// 01.01.2027). Le texte d'alerte de l'entreprise part, une fois par passage de main, sans modèle ni dépense, et la main reste où elle est.

import { describe, expect, it } from "vitest";
import { ATTENTE_MESSAGES } from "../../entreprises/src/entreprise/arrivee";
import type { ConfigEntreprise } from "../../entreprises/src/entreprise/config";
import { CONFIG_TOUR, essai, ouvrirPorte, PLAFONDS, SECONDE, type Servie, servie, TEXTES } from "./tours";

const REPONSE = "Nous sommes ouverts du mardi au samedi.";
const conversation = async (s: Servie) => (await s.sql("SELECT etat, main_raison, main_le FROM conversations"))[0];
const passages = (s: Servie) => s.sql("SELECT de, vers, raison FROM passages ORDER BY id");
const signaux = async (s: Servie) => (await s.sql("SELECT genre FROM signaux ORDER BY id")).map((x) => x.genre);
const echeances = async (s: Servie) => (await s.sql("SELECT genre FROM echeances ORDER BY genre")).map((x) => x.genre);
const alertes = (s: Servie) => s.sql("SELECT etat, motif, tour FROM messages WHERE regle = 'alerte' ORDER BY id");
const depense = async (s: Servie) => [(await s.recues()).length, await s.sql("SELECT issue, cout FROM tours ORDER BY id"), await s.sql("SELECT n FROM compteurs WHERE issue = 'argent'")];

/** À répondre après une panne du modèle : la mention et le texte de panne sont partis. */
async function apresPanne(plus: Partial<ConfigEntreprise> = {}): Promise<{ s: Servie; personne: string }> {
  const s = await servie(plus);
  const { personne } = await s.ecrire("Bonjour");
  await s.prevoir({ arret: "erreur" });
  await s.passer();
  expect([await s.lus(personne), (await conversation(s)).main_raison]).toEqual([[TEXTES.mention, TEXTES.panne], "panne"]);
  await s.passer();
  return { s, personne };
}

/** À répondre après une coupure, levée depuis : rien n'est parti, la mention est due. */
async function apresCoupure(...sous: string[]): Promise<{ s: Servie; personne: string }> {
  const s = await servie();
  await s.i.couper();
  const { personne } = await s.ecrire(sous[0] ?? "Bonjour");
  for (const texte of sous.slice(1)) await s.ecrire(texte, personne);
  await s.passer();
  await s.i.relancer();
  expect([await s.lus(personne), (await conversation(s)).main_raison]).toEqual([[], "coupure"]);
  await s.passer();
  return { s, personne };
}

const dire = async (s: Servie, personne: string, ...textes: string[]) => {
  for (const t of textes) await s.ecrire(t, personne);
  await s.passer();
  return s.lus(personne);
};

describe("un mot d'alerte, la conversation à répondre", () => {
  it("fait partir le texte d'alerte, sans modèle ni dépense ; la main, sa raison, la file et les signaux restent", async () => {
    const { s, personne } = await apresPanne();
    const avant = [await depense(s), await conversation(s), await passages(s)];
    expect(await dire(s, personne, "C'est une urgence")).toEqual([TEXTES.mention, TEXTES.panne, TEXTES.alerte]);
    expect([await depense(s), await conversation(s), await passages(s)]).toEqual(avant);
    expect(await signaux(s)).toEqual(["main_a_prendre", "message_recu"]);
    expect(await s.sql("SELECT sens, auteur, regle, etat, motif, tour, marque FROM messages ORDER BY id DESC LIMIT 2")).toEqual([
      { sens: "sortant", auteur: "regle", regle: "alerte", etat: "envoye", motif: null, tour: null, marque: null },
      { sens: "entrant", auteur: "personne", regle: null, etat: "recu", motif: null, tour: null, marque: "main" },
    ]);
  });

  it("la mention passe devant si elle est due, une seule fois", async () => {
    const { s, personne } = await apresCoupure();
    expect(await dire(s, personne, "urgence")).toEqual([TEXTES.mention, TEXTES.alerte]);
    expect(await s.sql("SELECT mention_due FROM conversations")).toEqual([{ mention_due: 0 }]);
  });

  it("les plafonds atteints n'y peuvent rien", async () => {
    const s = await servie({ plafonds: { ...PLAFONDS, tours_personne_jour: 1, tours_jour: 1 } });
    const { personne } = await s.ecrire("Un");
    await s.passer();
    await dire(s, personne, "Deux");
    expect((await conversation(s)).main_raison).toBe("plafond_personne");
    expect(await dire(s, personne, "urgence")).toEqual([TEXTES.mention, REPONSE, TEXTES.panne, TEXTES.alerte]);
  });

  it("la personne le lit par la route d'essai, qui dit en cours tant qu'il n'est pas parti", async () => {
    const { s, personne } = await apresPanne();
    expect((await essai(s, { texte: "urgence", personne })).statut).toBe(200);
    const lire = async () => (await essai(s, { personne, rang: { epoque: 1, numero: 3 } })).corps;
    expect(await lire()).toMatchObject({ messages: [], en_cours: true });
    expect(await echeances(s)).toEqual(["envoi", "nuit"]);
    await s.passer(0);
    expect(await lire()).toMatchObject({ messages: [{ auteur: "regle", genre: "texte", texte: TEXTES.alerte }], en_cours: false });
  });

  it("un envoi en panne revient par l'alarme", async () => {
    const { s, personne } = await apresPanne();
    await s.panneEnvoi(true);
    expect(await dire(s, personne, "urgence")).toEqual([TEXTES.mention, TEXTES.panne]);
    await s.panneEnvoi(false);
    await s.passer(60 * SECONDE);
    expect(await s.lus(personne)).toEqual([TEXTES.mention, TEXTES.panne, TEXTES.alerte]);
  });

  it("un « stop » n'y change rien", async () => {
    const { s, personne } = await apresPanne();
    expect(await dire(s, personne, "stop", "urgence")).toEqual([TEXTES.mention, TEXTES.panne, TEXTES.alerte]);
    expect([(await s.sql("SELECT id FROM stops")).length, await signaux(s)]).toEqual([1, ["main_a_prendre", "stop_pose", "message_recu"]]);
  });
});

describe("une seule fois par passage de main", () => {
  it("un second mot d'alerte ne dit rien de plus, si loin soit le premier", async () => {
    const { s, personne } = await apresPanne();
    const attendu = [TEXTES.mention, TEXTES.panne, TEXTES.alerte];
    // Deux d'un coup, avant tout envoi.
    expect(await dire(s, personne, "urgence", "urgence")).toEqual(attendu);
    expect(await dire(s, personne, ...Array.from({ length: ATTENTE_MESSAGES + 5 }, (_, n) => `suite ${n}`), "urgence")).toEqual(attendu);
  });

  it("ni quand le passage vient d'un mot d'alerte, ou d'une route refusée qui a envoyé ce texte", async () => {
    const s = await servie();
    const { personne } = await s.ecrire("urgence");
    await s.passer();
    expect(await dire(s, personne, "urgence")).toEqual([TEXTES.mention, TEXTES.alerte]);

    const r = await servie();
    const p = await r.ecrire("Bonjour");
    await r.prevoir({ route: "exterieur", porte: "alerte" });
    const passage = r.passer();
    await r.attendre(1);
    await r.ecrire("urgence", p.personne);
    await ouvrirPorte("alerte");
    await passage;
    expect([await r.tours(), await r.lus(p.personne)]).toEqual([["route_refusee"], [TEXTES.mention, TEXTES.alerte]]);
    expect(await dire(r, p.personne, "urgence")).toEqual([TEXTES.mention, TEXTES.alerte]);
  });

  it("après une remise, un nouveau passage peut le dire encore", async () => {
    const { s, personne } = await apresPanne();
    await dire(s, personne, "urgence");
    await s.i.essaiRendre(1);
    await s.passer();
    await s.prevoir({ arret: "erreur" });
    const lus = await dire(s, personne, "Bonjour");
    expect((await conversation(s)).etat).toBe("a_repondre");
    await s.passer();
    expect(await dire(s, personne, "urgence")).toEqual([...lus, TEXTES.alerte]);
  });
});

describe("la main d'un humain", () => {
  /** Prise une seconde après ce qui précède. */
  const prise = async (s: Servie) => {
    s.heure += SECONDE;
    await s.regler({ heure: s.heure });
    await s.i.essaiPrendre(1, s.heure + 3600 * SECONDE);
  };

  it("le texte d'alerte part une seule fois par prise, sans modèle ni dépense ; la main et sa reprise ne bougent pas, le signal s'écrit", async () => {
    const { s, personne } = await apresPanne();
    await prise(s);
    const main = () => s.sql("SELECT etat, main_raison, main_par, main_le, reprise_le FROM conversations");
    const avant = [await depense(s), await main(), await passages(s)];
    const attendu = [TEXTES.mention, TEXTES.panne, TEXTES.alerte];
    expect(await dire(s, personne, "C'est une urgence")).toEqual(attendu);
    expect(await dire(s, personne, "urgence", "urgence")).toEqual(attendu);
    expect([await depense(s), await main(), await passages(s)]).toEqual(avant);
    expect([await signaux(s), await echeances(s), await s.sql("SELECT mention_due FROM conversations")]).toEqual([["main_a_prendre", "message_recu"], ["nuit"], [{ mention_due: 0 }]]);
  });

  it("deux mots d'alerte avant tout envoi : un seul texte", async () => {
    const { s, personne } = await apresPanne();
    await prise(s);
    expect(await dire(s, personne, "urgence", "urgence")).toEqual([TEXTES.mention, TEXTES.panne, TEXTES.alerte]);
  });

  it("dit dans la conversation à répondre, il se redit sous la prise, puis après une autre prise", async () => {
    const { s, personne } = await apresPanne();
    const lus = await dire(s, personne, "urgence");
    await prise(s);
    expect(await dire(s, personne, "urgence")).toEqual([...lus, TEXTES.alerte]);
    s.heure += SECONDE;
    await s.i.essaiRendre(1);
    await prise(s);
    expect(await dire(s, personne, "urgence")).toEqual([...lus, TEXTES.alerte, TEXTES.mention, TEXTES.alerte]);
  });

  it("la mention passe devant si elle est due", async () => {
    const { s, personne } = await apresCoupure();
    await prise(s);
    expect(await dire(s, personne, "urgence")).toEqual([TEXTES.mention, TEXTES.alerte]);
    expect(await s.sql("SELECT mention_due FROM conversations")).toEqual([{ mention_due: 0 }]);
  });

  it("le mot coupé en deux messages se lit ; déjà jugé, il ne le fait pas dire à lui seul", async () => {
    const { s, personne } = await apresPanne();
    await prise(s);
    expect(await dire(s, personne, "urg")).toEqual([TEXTES.mention, TEXTES.panne]);
    expect(await dire(s, personne, "ence")).toEqual([TEXTES.mention, TEXTES.panne, TEXTES.alerte]);

    const t = await apresPanne();
    await prise(t.s);
    await dire(t.s, t.personne, "Il y a le feu");
    const plus = { ...CONFIG_TOUR, mots: { ...CONFIG_TOUR.mots, alerte: ["urgence", "feu"] } };
    await t.s.sql("INSERT INTO config (version, contenu_c, posee_le) VALUES (2, ?, 1)", await t.s.i.essaiSceller(JSON.stringify(plus), "config:2"));
    expect(await dire(t.s, t.personne, "merci")).toEqual([TEXTES.mention, TEXTES.panne]);
  });

  it("sans texte d'alerte ou sans mention, rien ne part", async () => {
    for (const vide of ["alerte", "mention"] as const) {
      const { s, personne } = await apresPanne();
      await prise(s);
      const { [vide]: _, ...textes } = CONFIG_TOUR.textes;
      await s.sql("INSERT INTO config (version, contenu_c, posee_le) VALUES (2, ?, 1)", await s.i.essaiSceller(JSON.stringify({ ...CONFIG_TOUR, textes }), "config:2"));
      // La route d'essai refuse une configuration incomplète : le message arrive comme par un canal.
      await s.i.essaiArriver({ texte: "urgence", personne, canal_le: s.heure });
      await s.passer();
      expect([await s.lus(personne), (await alertes(s)).length], vide).toEqual([[TEXTES.mention, TEXTES.panne], 0]);
    }
  });

  it("un envoi en panne revient par l'alarme, sous la main comme une fois rendue", async () => {
    for (const rendue of [false, true]) {
      const { s, personne } = await apresPanne();
      await prise(s);
      await s.panneEnvoi(true);
      expect(await dire(s, personne, "urgence")).toEqual([TEXTES.mention, TEXTES.panne]);
      await s.panneEnvoi(false);
      if (rendue) await s.i.essaiRendre(1);
      await s.passer(60 * SECONDE);
      expect(await s.lus(personne)).toEqual([TEXTES.mention, TEXTES.panne, TEXTES.alerte]);
    }
  });

  it("repris par un autre avant l'envoi, le texte écrit sous la première prise est retenu", async () => {
    const { s, personne } = await apresPanne();
    await prise(s);
    await s.ecrire("urgence", personne);
    await s.i.essaiRendre(1);
    await prise(s);
    await s.passer();
    expect([await s.lus(personne), await alertes(s)]).toEqual([[TEXTES.mention, TEXTES.panne], [{ etat: "retenu", motif: "main_prise", tour: null }]]);
  });

  it("coupée avant l'écriture, rien ne s'écrit ; coupée avant l'envoi, le texte et sa mention sont retenus ; relancée, un nouveau mot les fait partir", async () => {
    const { s, personne } = await apresCoupure();
    await prise(s);
    await s.i.couper();
    expect([await dire(s, personne, "urgence"), await alertes(s)]).toEqual([[], []]);
    await s.i.relancer();
    // Écrit pendant la coupure, le mot n'avait pas été jugé.
    await s.ecrire("allô ?", personne);
    await s.i.couper();
    await s.passer();
    expect([await s.lus(personne), await s.sql("SELECT regle, etat, motif FROM messages WHERE sens = 'sortant'")]).toEqual([[], ["mention", "alerte"].map((regle) => ({ regle, etat: "retenu", motif: "coupure" }))]);
    await s.i.relancer();
    expect(await dire(s, personne, "urgence")).toEqual([TEXTES.mention, TEXTES.alerte]);
    expect((await conversation(s)).etat).toBe("humain");
  });

  it("prise entre la lecture et l'écriture du message : il s'écrit sous la main, et le texte part une fois", async () => {
    const { s, personne } = await apresPanne();
    // Les rangs 1 à 3 sont pris : le message a le 4, le texte d'alerte aurait le 5.
    await s.i.essaiAuChiffrement("messages:5:texte", [["UPDATE conversations SET etat = 'humain', main_raison = 'equipe', main_le = 1"], ["INSERT INTO passages (conversation, de, vers, raison, le) VALUES (1, 'a_repondre', 'humain', 'equipe', ?)", s.heure]]);
    expect(await dire(s, personne, "urgence")).toEqual([TEXTES.mention, TEXTES.panne, TEXTES.alerte]);
    expect([(await alertes(s)).length, (await conversation(s)).etat, await echeances(s)]).toEqual([1, "humain", ["nuit"]]);
  });

  it("prise entre l'écriture et l'envoi, elle retient le texte et sa mention, même rendue aussitôt", async () => {
    for (const rendue of [false, true]) {
      const { s, personne } = await apresCoupure();
      await s.ecrire("urgence", personne);
      await s.i.essaiPrendre(1);
      if (rendue) await s.i.essaiRendre(1);
      await s.passer();
      expect(await s.lus(personne)).toEqual([]);
      expect(await s.sql("SELECT regle, etat, motif FROM messages WHERE sens = 'sortant'")).toEqual([{ regle: "mention", etat: "retenu", motif: "main_prise" }, { regle: "alerte", etat: "retenu", motif: "main_prise" }]);
      expect(await echeances(s)).toEqual(["nuit"]);
    }
  });

  it("l'envoi relit la main lui-même", async () => {
    const { s, personne } = await apresPanne();
    await s.ecrire("urgence", personne);
    // La main a changé après l'écriture du texte, sans passer par une prise.
    await s.sql("UPDATE conversations SET etat = 'humain', main_raison = 'equipe', main_le = ?", s.heure + 1);
    await s.passer();
    expect([await s.lus(personne), await alertes(s)]).toEqual([[TEXTES.mention, TEXTES.panne], [{ etat: "retenu", motif: "main_prise", tour: null }]]);
  });

  it("rendue à l'agent avant l'envoi, sans qu'un humain l'ait prise, le texte part", async () => {
    const { s, personne } = await apresPanne();
    await s.ecrire("urgence", personne);
    await s.i.essaiRendre(1);
    await s.passer();
    expect(await s.lus(personne)).toEqual([TEXTES.mention, TEXTES.panne, TEXTES.alerte]);
  });
});

describe("l'entreprise coupée", () => {
  it("rien ne s'écrit pendant la coupure, même décidée entre la lecture et l'écriture", async () => {
    const { s, personne } = await apresPanne();
    await s.i.essaiAuChiffrement("messages:5:texte", [["UPDATE reglages SET valeur = '1' WHERE cle = 'coupe'"]]);
    await s.ecrire("urgence", personne);
    expect(await dire(s, personne, "urgence")).toEqual([TEXTES.mention, TEXTES.panne]);
    expect([await alertes(s), await s.sql("SELECT marque FROM messages WHERE sens = 'entrant'")]).toEqual([[], [{ marque: null }, { marque: "coupure" }, { marque: "coupure" }]]);
  });

  it("coupée avant l'envoi, le texte est retenu ; relancée, un nouveau mot d'alerte, même coupé en deux, le fait dire, avec la mention restée due", async () => {
    const { s, personne } = await apresCoupure();
    await s.ecrire("urgence", personne);
    await s.i.couper();
    await s.passer();
    expect([await s.lus(personne), await alertes(s)]).toEqual([[], [{ etat: "retenu", motif: "coupure", tour: null }]]);
    await s.i.relancer();
    // Déjà jugé : le message d'avant ne le fait pas repartir seul.
    expect(await dire(s, personne, "merci")).toEqual([]);
    expect(await dire(s, personne, "urg", "ence")).toEqual([TEXTES.mention, TEXTES.alerte]);
  });

  it("celui d'un tour, retenu lui aussi, n'a rien dit : relancée, un nouveau mot d'alerte le fait partir", async () => {
    const s = await servie();
    const { personne } = await s.ecrire("urgence");
    await s.panneEnvoi(true);
    await s.passer();
    await s.panneEnvoi(false);
    await s.i.couper();
    await s.passer(60 * SECONDE);
    await s.i.relancer();
    expect([await s.lus(personne), (await conversation(s)).main_raison, (await alertes(s))[0].etat]).toEqual([[], "alerte", "retenu"]);
    expect(await dire(s, personne, "urgence")).toEqual([TEXTES.mention, TEXTES.alerte]);
  });

  it("un tour dont la mention a été retenue par la coupure la laisse due", async () => {
    const s = await servie();
    const { personne } = await s.ecrire("Bonjour");
    await s.panneEnvoi(true);
    await s.passer();
    await s.panneEnvoi(false);
    await s.i.couper();
    await s.passer(60 * SECONDE);
    await s.i.relancer();
    expect(await s.sql("SELECT etat, main_raison, mention_due FROM conversations")).toEqual([{ etat: "a_repondre", main_raison: "coupure", mention_due: 1 }]);
    expect(await dire(s, personne, "urgence")).toEqual([TEXTES.mention, TEXTES.alerte]);
  });
});

describe("les messages lus", () => {
  it("le mot coupé en deux messages se lit, avant comme après le passage de main", async () => {
    const { s, personne } = await apresPanne();
    expect(await dire(s, personne, "urg", "ence")).toEqual([TEXTES.mention, TEXTES.panne, TEXTES.alerte]);
    const c = await apresCoupure("urg");
    expect(await dire(c.s, c.personne, "ence")).toEqual([TEXTES.mention, TEXTES.alerte]);
  });

  it("un mot d'alerte écrit pendant la coupure n'a pas été jugé : le message suivant le fait dire", async () => {
    const { s, personne } = await apresCoupure("urgence", "allô");
    expect(await dire(s, personne, "Vous êtes là ?")).toEqual([TEXTES.mention, TEXTES.alerte]);
  });

  it("un message déjà jugé ne le fait pas dire à lui seul, même si l'entreprise ajoute son mot depuis", async () => {
    const { s, personne } = await apresPanne();
    await dire(s, personne, "Il y a le feu");
    const plus = { ...CONFIG_TOUR, mots: { ...CONFIG_TOUR.mots, alerte: ["urgence", "feu"] } };
    await s.sql("INSERT INTO config (version, contenu_c, posee_le) VALUES (2, ?, 1)", await s.i.essaiSceller(JSON.stringify(plus), "config:2"));
    expect(await dire(s, personne, "merci")).toEqual([TEXTES.mention, TEXTES.panne]);
    expect(await dire(s, personne, "Le feu gagne")).toEqual([TEXTES.mention, TEXTES.panne, TEXTES.alerte]);
  });

  it("un mot d'alerte d'avant la dernière remise ne compte plus", async () => {
    const { s, personne } = await apresPanne();
    await s.i.essaiPrendre(1);
    await s.i.couper();
    await dire(s, personne, "urgence");
    await s.i.essaiRendre(1);
    await s.passer();
    await dire(s, personne, "Bonjour");
    await s.i.relancer();
    expect((await conversation(s)).main_raison).toBe("coupure");
    expect(await dire(s, personne, "merci")).toEqual([TEXTES.mention, TEXTES.panne]);
  });

  it("ni celui auquel une réponse est arrivée depuis", async () => {
    const { s, personne } = await apresCoupure("urgence");
    // Une réponse de l'équipe, que E4 écrira.
    const c = await s.i.essaiSceller("Nous arrivons.", "messages:2:texte");
    await s.sql("INSERT INTO messages (conversation, personne, canal, sens, auteur, texte_c, etat, le) VALUES (1, 1, 'essai', 'sortant', 'humain', ?, 'envoye', ?)", c, s.heure);
    expect(await dire(s, personne, "merci")).toEqual(["Nous arrivons."]);
  });

  it("la lecture est bornée aux derniers messages, le nouveau compris", async () => {
    const suite = Array.from({ length: ATTENTE_MESSAGES - 2 }, (_, n) => `suite ${n}`);
    const dedans = await apresCoupure("urgence", ...suite);
    expect(await dire(dedans.s, dedans.personne, "merci")).toEqual([TEXTES.mention, TEXTES.alerte]);
    const dehors = await apresCoupure("urgence", ...suite, "une de plus");
    expect(await dire(dehors.s, dehors.personne, "merci")).toEqual([]);
  });
});
