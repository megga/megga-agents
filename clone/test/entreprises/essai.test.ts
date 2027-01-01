// La route d'essai (plan 26.E, E2) : écrire à l'agent d'une entreprise à l'essai, lire ses réponses depuis un rang.

import { describe, expect, it } from "vitest";
import { ATTENTE_MESSAGES, MESSAGE_MAX } from "../../entreprises/src/entreprise/arrivee";
import { FIL_SIGNES } from "../../entreprises/src/entreprise/plafonds";
import { LECTURE_MAX } from "../../entreprises/src/entreprise/lectures";
import { actesDe, admin, creee, dansInstance, enRoutage, environnement, instancesCassees, type Json } from "./outils";
import { CONFIG_TOUR, essai, PLAFONDS, servie, TEXTES } from "./tours";

const REPONSE = "Nous sommes ouverts du mardi au samedi.";
const INCONNU = "a".repeat(43);
const compter = async (s: { e: any; id: string }) => {
  const [n] = await dansInstance(s.e, s.id, "SELECT (SELECT COUNT(*) FROM personnes) AS personnes, (SELECT COUNT(*) FROM messages) AS messages, (SELECT COUNT(*) FROM echeances WHERE genre <> 'nuit') AS echeances");
  return [n.personnes, n.messages, n.echeances];
};

describe("écrire puis lire", () => {
  it("la plateforme tire la personne ; l'opérateur lit la réponse depuis un rang", async () => {
    const s = await servie();
    const ecrit = await essai(s, { texte: "Vous ouvrez quand ?" });
    expect(ecrit).toEqual({ statut: 200, corps: { entreprise: s.id, personne: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/), rang: { epoque: 1, numero: 1 } } });
    const { personne } = ecrit.corps;
    expect((await essai(s, { personne })).corps).toMatchObject({ messages: [], en_cours: true });
    await s.passer();
    const lu = (await essai(s, { personne })).corps;
    expect(lu).toMatchObject({ entreprise: s.id, messages: [{ auteur: "regle", genre: "texte", texte: TEXTES.mention, rang: { epoque: 1, numero: 2 } }, { auteur: "agent", texte: REPONSE }], rang: { epoque: 1, numero: 3 }, en_cours: false });
    // Lire n'accuse rien ; présenter le rang accuse ce qui le précède, et seule la suite revient.
    expect(await s.sql("SELECT etat FROM messages WHERE sens = 'sortant'")).toEqual([{ etat: "envoye" }, { etat: "envoye" }]);
    expect((await essai(s, { personne, rang: { epoque: 1, numero: 2 } })).corps.messages.map((m: Json) => m.texte)).toEqual([REPONSE]);
    expect(await s.sql("SELECT etat FROM messages WHERE sens = 'sortant'")).toEqual([{ etat: "remis" }, { etat: "envoye" }]);
    expect((await essai(s, { personne, rang: lu.rang })).corps.messages).toEqual([]);
    // Un rang plus ancien relit, sans défaire l'accusé.
    expect((await essai(s, { personne, rang: { epoque: 1, numero: 0 } })).corps.messages).toHaveLength(2);
    expect(await s.sql("SELECT lu_rang FROM personnes")).toEqual([{ lu_rang: 3 }]);
    // L'agent garde le fil d'une personne qui revient.
    expect((await essai(s, { texte: "Et le lundi ?", personne })).corps.personne).toBe(personne);
    expect(await compter(s)).toEqual([1, 4, 1]);
  });

  it("un rang d'une autre époque relit du début ; un rang d'avance n'accuse pas ce qui n'existe pas encore", async () => {
    const s = await servie();
    const { personne } = await s.ecrire("Bonjour");
    await s.passer();
    expect((await essai(s, { personne, rang: { epoque: 1, numero: 99_999 } })).corps).toMatchObject({ messages: [], rang: { epoque: 1, numero: 3 } });
    expect(await s.sql("SELECT lu_rang FROM personnes")).toEqual([{ lu_rang: 3 }]);
    await s.sql("UPDATE reglages SET valeur = '2' WHERE cle = 'epoque'");
    const lu = (await essai(s, { personne, rang: { epoque: 1, numero: 3 } })).corps;
    expect([lu.messages.length, lu.rang]).toEqual([2, { epoque: 2, numero: 3 }]);
  });

  it("une lecture est bornée, et la suite se lit depuis son rang", async () => {
    const s = await servie();
    const { personne } = await s.ecrire("Bonjour");
    const scelles = await Promise.all(Array.from({ length: LECTURE_MAX + 5 }, (_, n) => s.i.essaiSceller(`n${n}`, `messages:${n + 2}:texte`)));
    for (const c of scelles) await s.sql("INSERT INTO messages (conversation, personne, canal, sens, auteur, texte_c, etat, le) VALUES (1, 1, 'essai', 'sortant', 'agent', ?, 'envoye', 1)", c);
    const lu = (await essai(s, { personne })).corps;
    expect(lu.messages).toHaveLength(LECTURE_MAX);
    expect((await essai(s, { personne, rang: lu.rang })).corps.messages.map((m: Json) => m.texte)).toEqual(["n50", "n51", "n52", "n53", "n54"]);
  });

  it("une personne ne lit jamais ce qui a été dit à une autre, ni ce que le contrôle a retenu", async () => {
    const s = await servie();
    const a = await s.ecrire("Bonjour");
    const b = await s.ecrire("Bonjour");
    await s.prevoir({ texte: "Réponse pour l'une." }, { texte: "La révision coûte 90 francs." });
    await s.passer();
    const lus = await Promise.all([a, b].map(async ({ personne }) => (await essai(s, { personne })).corps.messages.map((m: Json) => m.texte)));
    expect(lus.sort()).toEqual([[TEXTES.mention, "Réponse pour l'une."], [TEXTES.mention, TEXTES.main]].sort());
  });
});

describe("ce qu'elle refuse", () => {
  it("un identifiant que la plateforme n'a pas tiré : 404, et rien ne naît", async () => {
    const s = await servie();
    for (const corps of [{ texte: "Bonjour", personne: INCONNU }, { personne: INCONNU }]) expect(await essai(s, corps)).toEqual({ statut: 404, corps: { erreur: "personne inconnue" } });
    expect(await compter(s)).toEqual([0, 0, 0]);
    // La personne d'une autre entreprise est une inconnue ici.
    const autre = await servie();
    const { personne } = await autre.ecrire("Bonjour");
    expect((await essai(s, { texte: "Bonjour", personne })).statut).toBe(404);
    expect((await essai(s, { personne })).statut).toBe(404);
  });

  it.each([
    [{}], [{ texte: "" }], [{ texte: "   " }], [{ texte: "a".repeat(MESSAGE_MAX + 1) }], [{ texte: 12 }], [{ texte: null }], [{ personne: "" }], [{ personne: "+33600000000" }], [{ personne: 1 }], [{ personne: null }],
    [{ texte: "Bonjour", personne: "camille" }], [{ texte: "Bonjour", canal: "site" }], [{ texte: "Bonjour", identifiant: INCONNU }], [{ texte: "Bonjour", role: "equipe" }], [{ texte: "Bonjour", rang: { epoque: 1, numero: 1 } }],
    [{ personne: INCONNU, rang: 1 }], [{ personne: INCONNU, rang: { epoque: 1 } }], [{ personne: INCONNU, rang: { epoque: 1, numero: -1 } }], [{ personne: INCONNU, rang: { epoque: 1, numero: 1.5 } }], [{ personne: INCONNU, rang: { epoque: 1, numero: 1, le: 0 } }],
  ])("%o : 400, et rien ne naît", async (corps) => {
    const s = await servie();
    expect((await essai(s, corps)).statut).toBe(400);
    expect([await compter(s), await s.recues()]).toEqual([[0, 0, 0], []]);
  });

  it("un texte coupé au milieu d'un signe, ou qui dépasse à lui seul ce qu'un tour peut lire : 400, et rien ne naît", async () => {
    const s = await servie();
    expect((await essai(s, { texte: "a\ud800" })).statut).toBe(400);
    expect((await essai(s, { texte: `a${"\u0001".repeat(MESSAGE_MAX - 1)}` })).statut).toBe(400);
    expect(await compter(s)).toEqual([0, 0, 0]);
  });

  it("une entreprise ouverte, coupée, effacée ou inconnue : 404, en écriture comme en lecture", async () => {
    const s = await servie();
    const { personne } = await s.ecrire("Bonjour");
    const deux = async () => [await essai(s, { texte: "Bonjour", personne }), await essai(s, { personne })];
    const refus = { statut: 404, corps: { erreur: "aucune entreprise à l'essai sous cet identifiant" } };
    for (const etat of ["ouvert", "coupe"]) {
      await enRoutage("UPDATE entreprises SET etat = ?, avant = ? WHERE id = ? RETURNING id", etat, etat === "coupe" ? "essai" : null, s.id);
      expect(await deux(), etat).toEqual([refus, refus]);
    }
    expect(await essai({ e: s.e, id: "jamais-vue" }, { texte: "Bonjour" })).toEqual(refus);
    expect(await compter(s)).toEqual([1, 1, 1]);
    // Aucun acte pour un refus.
    expect(await actesDe(s.id)).toEqual(["creer op-1"]);
  });

  it("trop de messages en attente dans une conversation, en nombre ou en signes : 429, et rien ne s'écrit", async () => {
    const trop = { statut: 429, corps: { erreur: `trop de messages en attente dans cette conversation (${ATTENTE_MESSAGES} messages ou ${FIL_SIGNES} signes) : lire, puis écrire de nouveau` } };
    const s = await servie();
    const { personne } = await s.ecrire("a");
    for (let n = 1; n < ATTENTE_MESSAGES; n++) await s.ecrire("a", personne);
    const avant = await s.sql("SELECT (SELECT COUNT(*) FROM messages) AS m, (SELECT COUNT(*) FROM signaux) AS s, (SELECT SUM(n) FROM compteurs) AS c, (SELECT quand FROM echeances WHERE genre = 'tour') AS q");
    for (const texte of ["a", "stop"]) expect(await essai(s, { texte, personne })).toEqual(trop);
    expect(await s.sql("SELECT (SELECT COUNT(*) FROM messages) AS m, (SELECT COUNT(*) FROM signaux) AS s, (SELECT SUM(n) FROM compteurs) AS c, (SELECT quand FROM echeances WHERE genre = 'tour') AS q")).toEqual(avant);
    // Aucun acte pour un refus. Une autre personne écrit toujours, et celle-ci de nouveau, son tour passé.
    expect(await actesDe(s.id)).toEqual(["creer op-1"]);
    expect((await essai(s, { texte: "a" })).statut).toBe(200);
    await s.passer(11_000);
    expect((await essai(s, { texte: "a", personne })).statut).toBe(200);

    const long = await servie();
    const p = (await long.ecrire("é".repeat(MESSAGE_MAX))).personne;
    for (let n = MESSAGE_MAX; n + MESSAGE_MAX < FIL_SIGNES; n += MESSAGE_MAX) await long.ecrire("é".repeat(MESSAGE_MAX), p);
    expect(await essai(long, { texte: "é".repeat(MESSAGE_MAX), personne: p })).toEqual(trop);
    expect((await essai(long, { texte: "é", personne: p })).statut).toBe(200);
  });

  it.each([["en écriture", { texte: "Bonjour" }, ["essai_ecrire op-1"]], ["en lecture", {}, []]])("ouverte pendant l'échange, %s, l'entreprise ne rend rien ; un message écrit garde son acte", async (_, corps, actes) => {
    const s = await servie();
    const { personne } = await s.ecrire("Bonjour");
    await s.passer();
    const vraie = s.e.ROUTAGE;
    let lectures = 0;
    // La seconde lecture de l'état la trouve ouverte.
    const ROUTAGE = new Proxy(vraie, {
      get: (d, cle) =>
        cle === "prepare"
          ? (q: string) => d.prepare(q.includes("FROM entreprises WHERE id") && ++lectures === 2 ? q.replace(/\betat\b/, "'ouvert' AS etat") : q)
          : typeof (d as any)[cle] === "function" ? (d as any)[cle].bind(d) : (d as any)[cle],
    });
    expect((await essai({ e: { ...s.e, ROUTAGE }, id: s.id }, { ...corps, personne })).statut).toBe(404);
    expect(lectures).toBe(2);
    expect(await actesDe(s.id)).toEqual(["creer op-1", ...actes]);
  });

  it("une configuration qui ne peut pas servir : 409 avant toute écriture, chaque champ nommé", async () => {
    const e = await environnement();
    const id = await creee(e, { config: { ...CONFIG_TOUR, textes: { mention: "Un assistant vous répond.", panne: "Plus tard." }, plafonds: { tours_jour: 5 } } });
    const champs = ["textes.alerte", "textes.main", "textes.identite", "textes.gestes", "plafonds.tours_personne_jour", "plafonds.argent_jour"];
    expect(await essai({ e, id }, { texte: "Bonjour" })).toEqual({ statut: 409, corps: { erreur: `configuration incomplète pour un tour : ${champs.join(", ")}`, champs } });
    expect(await compter({ e, id })).toEqual([0, 0, 0]);
    // Complétée, elle sert.
    expect((await admin(e, "configurer", { entreprise: id, config: { ...CONFIG_TOUR, plafonds: PLAFONDS } })).statut).toBe(200);
    expect((await essai({ e, id }, { texte: "Bonjour" })).statut).toBe(200);
  });

  it("chaque texte et chaque plafond qu'un tour exige manque pour de bon", async () => {
    const e = await environnement();
    for (const k of ["mention", "alerte", "panne", "main", "identite"] as const) {
      const id = await creee(e, { config: { ...CONFIG_TOUR, textes: { ...TEXTES, [k]: undefined } } });
      expect((await essai({ e, id }, { texte: "Bonjour" })).corps.champs).toEqual([`textes.${k}`]);
    }
    for (const k of ["tours_personne_jour", "tours_jour", "argent_jour"] as const) {
      const id = await creee(e, { config: { ...CONFIG_TOUR, plafonds: { ...PLAFONDS, [k]: undefined } } });
      expect((await essai({ e, id }, { texte: "Bonjour" })).corps.champs).toEqual([`plafonds.${k}`]);
    }
  });

  it("sans clé d'opérateur, ou l'administration fermée, elle n'existe pas pour l'appelant", async () => {
    const s = await servie();
    expect((await admin(s.e, "essai", { entreprise: s.id, texte: "Bonjour" }, { cle: null })).statut).toBe(401);
    expect((await admin({ ...s.e, ADMINISTRATION: "fermee" }, "essai", { entreprise: s.id, texte: "Bonjour" })).statut).toBe(404);
    expect(await compter(s)).toEqual([0, 0, 0]);
  });
});

describe("ce qu'elle laisse", () => {
  it("un acte par geste, sans texte ni personne", async () => {
    const s = await servie();
    const { personne } = (await essai(s, { texte: "Un mot très privé" })).corps;
    await essai(s, { personne });
    expect(await actesDe(s.id)).toEqual(["creer op-1", "essai_ecrire op-1", "essai_lire op-1"]);
    const tout = JSON.stringify(await enRoutage("SELECT * FROM actes WHERE entreprise = ?", s.id));
    expect(tout).not.toContain(personne);
    expect(tout).not.toContain("privé");
  });

  it("une instance en panne ne laisse ni acte ni détail", async () => {
    const s = await servie();
    const r = await essai({ e: { ...s.e, ENTREPRISES: instancesCassees("essaiEcrire") }, id: s.id }, { texte: "Bonjour" });
    expect(r.statut).toBeGreaterThanOrEqual(500);
    expect(JSON.stringify(r.corps)).not.toMatch(/essai/);
    expect(await actesDe(s.id)).toEqual(["creer op-1"]);
  });
});
