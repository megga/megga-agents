import { beforeEach, describe, expect, it } from "vitest";
import { auteursDuJournal, LIGNES_PAR_PAGE, lireGeste, lireGestes, lireJournal, nettoyer, noter } from "@/lib/admin/journal";
import { issue, lignesDetail, parJour, quandRelatif, surQuoi, titreJour } from "@/lib/admin/journal-vue";
import { TA } from "@/lib/admin/textes";
import type { Base } from "@/lib/donnees/base";
import { acces, baseEssai, compte, T0 } from "./aides";

let db: Base;
beforeEach(async () => {
  db = await baseEssai();
});

const geste = (qui: string, action: string, cible: string | null, detail: unknown = null) =>
  ({ qui, courriel: `${qui}@megga.test`, action, cible, resultat: "ok", detail });

const minute = (n: number) => new Date(T0.getTime() + n * 60_000);

describe("le journal", () => {
  it("ne garde aucun secret, et réduit un numéro à ses quatre derniers chiffres", async () => {
    expect(nettoyer({ jeton: "j", cle: "mk_1", cle_publique: "p", motDePasse: "x", password: "y", Authorization: "Bearer z",
      changements: { ton: "chaleureux" }, personne: "+41791234567", liste: [{ token: "t" }] }))
      .toEqual({ jeton: "[masqué]", cle: "[masqué]", cle_publique: "[masqué]", motDePasse: "[masqué]", password: "[masqué]",
        Authorization: "[masqué]", changements: { ton: "chaleureux" }, personne: "…4567", liste: [{ token: "[masqué]" }] });
    expect(nettoyer({ secret_client: { a: 1 }, CLE: 3, n: "12345", m: "123456", tel: "+12345678901234567890", long: "123456789012345678901" }))
      .toEqual({ secret_client: "[masqué]", CLE: "[masqué]", n: "12345", m: "123456", tel: "…7890", long: "123456789012345678901" });
    expect([nettoyer("+41791234567"), nettoyer(null), nettoyer(undefined), nettoyer(7)]).toEqual(["…4567", null, undefined, 7]);
  });

  it("ne réduit un numéro que sous la clé personne, ou sous sa forme internationale : un client tout en chiffres reste entier", async () => {
    expect(nettoyer({ perimetre: ["1234567"], client: "1234567", n: "0041791234567", personne: "0041791234567",
      liste: [{ personne: ["0041791234567"] }], tel: "+41791234567" }))
      .toEqual({ perimetre: ["1234567"], client: "1234567", n: "0041791234567", personne: "…4567", liste: [{ personne: ["…4567"] }], tel: "…4567" });
    expect([nettoyer("0041791234567"), nettoyer("1234567")]).toEqual(["0041791234567", "1234567"]);
  });

  it("rend le plus récent d'abord, avec un détail nettoyé même si l'appelant ne l'a pas fait", async () => {
    const s = acces({ utilisateur: "s", superadmin: true });
    await noter(db, geste("s", "acces.jeton_cree", "client:a1", { jeton: "secret", personne: "+41791234567" }), minute(0));
    await noter(db, { qui: null, courriel: null, action: "invitations.accepter", cible: "membre:x", resultat: "refuse 404", detail: undefined }, minute(1));
    const { lignes, pages } = await lireJournal(db, s, { page: 1 });
    expect(pages).toBe(1);
    expect(lignes.map((l) => l.action)).toEqual(["invitations.accepter", "acces.jeton_cree"]);
    expect(lignes[1]).toMatchObject({ quand: minute(0).toISOString(), qui: "s", courriel: "s@megga.test", cible: "client:a1", resultat: "ok",
      detail: { jeton: "[masqué]", personne: "…4567" } });
    expect(lignes[0]).toMatchObject({ qui: null, courriel: null, resultat: "refuse 404", detail: null });
    expect(JSON.stringify((await db.tous("SELECT * FROM admin_journal")))).not.toContain("secret");
  });

  it("rend la photo de qui a agi quand son compte en a une, null sinon et pour le serveur", async () => {
    const s = acces({ utilisateur: "s", superadmin: true });
    await compte(db, { id: "s", courriel: "s@megga.test" });
    await compte(db, { id: "t", courriel: "t@megga.test" });
    await db.ecrire('UPDATE "user" SET image = ? WHERE id = ?', "/api/compte/photo/s?v=0123456789ab", "s");
    await noter(db, geste("s", "essai", null), minute(0));
    await noter(db, geste("t", "essai", null), minute(1));
    await noter(db, { qui: null, courriel: null, action: "essai", cible: null, resultat: "ok", detail: null }, minute(2));
    const { lignes } = await lireJournal(db, s, { page: 1 });
    expect(lignes.map((l) => [l.qui, l.image])).toEqual([[null, null], ["t", null], ["s", "/api/compte/photo/s?v=0123456789ab"]]);
    expect((await lireJournal(db, s, { page: 1, membre: "s" })).lignes.map((l) => l.image)).toEqual(["/api/compte/photo/s?v=0123456789ab"]);
  });

  it("nettoie aussi la cible : un numéro réduit, un secret masqué", async () => {
    const s = acces({ utilisateur: "s", superadmin: true });
    for (const cible of ["personne:+41791234567", "cle:mk_1", "jeton:abc", "client:a1", "+41791234567", "role:ro_1:2", null]) {
      await noter(db, geste("s", "essai", cible), T0);
    }
    expect((await lireJournal(db, s, { page: 1 })).lignes.map((l) => l.cible).reverse())
      .toEqual(["personne:…4567", "cle:[masqué]", "jeton:[masqué]", "client:a1", "…4567", "role:ro_1:2", null]);
    expect(JSON.stringify((await db.tous("SELECT cible FROM admin_journal")))).not.toMatch(/41791234567|mk_1|abc/);
  });

  it("ne réduit le numéro d'une cible que pour une personne : un client tout en chiffres reste entier", async () => {
    const s = acces({ utilisateur: "s", superadmin: true });
    for (const cible of ["client:1234567", "compte:00123456", "membre:9876543", "personne:0041791234567"]) (await noter(db, geste("s", "essai", cible), T0));
    expect((await lireJournal(db, s, { page: 1 })).lignes.map((l) => l.cible).reverse())
      .toEqual(["client:1234567", "compte:00123456", "membre:9876543", "personne:…4567"]);
  });

  it("borne un détail à 2048 caractères, rendu alors tel quel", async () => {
    const s = acces({ utilisateur: "s", superadmin: true });
    const gros = { liste: Array.from({ length: 500 }, (_, i) => `élément ${i}`) };
    await noter(db, geste("s", "essai", null, gros), T0);
    expect(((await db.un("SELECT length(detail) AS n FROM admin_journal")) as { n: number }).n).toBe(2048);
    expect((await lireJournal(db, s, { page: 1 })).lignes[0].detail).toBe(JSON.stringify(gros).slice(0, 2048));
    await noter(db, geste("s", "essai", null, { court: "oui" }), minute(1));
    expect((await lireJournal(db, s, { page: 1 })).lignes[0].detail).toEqual({ court: "oui" });
  });

  it("se lit par pages de cinquante", async () => {
    const s = acces({ utilisateur: "s", superadmin: true });
    for (let i = 0; i < 120; i++) (await noter(db, geste("s", `geste.${i}`, null), minute(i)));
    expect(LIGNES_PAR_PAGE).toBe(50);
    expect(await lireJournal(db, s, { page: 1 })).toMatchObject({ pages: 3 });
    expect((await lireJournal(db, s, { page: 1 })).lignes[0].action).toBe("geste.119");
    const p3 = await lireJournal(db, s, { page: 3 });
    expect(p3.lignes).toHaveLength(20);
    expect(p3.lignes.at(-1)!.action).toBe("geste.0");
    expect((await lireJournal(db, s, { page: 1 })).lignes).toHaveLength(50);
  });

  it("ramène une page demandée trop loin à la dernière", async () => {
    const s = acces({ utilisateur: "s", superadmin: true });
    expect(await lireJournal(db, s, { page: 4 })).toEqual({ lignes: [], pages: 1, page: 1, total: 0 });
    for (let i = 0; i < 120; i++) (await noter(db, geste("s", `geste.${i}`, null), minute(i)));
    const loin = await lireJournal(db, s, { page: 9 });
    expect([loin.page, loin.pages, loin.lignes.length, loin.lignes.at(-1)!.action]).toEqual([3, 3, 20, "geste.0"]);
    expect((await lireJournal(db, s, { page: 2 })).page).toBe(2);
  });

  it("un membre limité à une liste ne voit que ses gestes et ceux qui touchent ses clients", async () => {
    const m = acces({ utilisateur: "m", droits: ["journal.voir"], perimetre: ["a1"] });
    await noter(db, geste("m", "roles.creer", "role:r1"), minute(0));
    await noter(db, geste("x", "clients.activer", "client:a1"), minute(1));
    await noter(db, geste("x", "clients.activer", "client:b2"), minute(2));
    await noter(db, geste("x", "roles.modifier", "role:x"), minute(3));
    await noter(db, geste("x", "comptes.suspendu", "compte:c1"), minute(4));
    expect((await lireJournal(db, m, { page: 1 })).lignes.map((l) => `${l.qui} ${l.cible}`)).toEqual(["x client:a1", "m role:r1"]);
    expect((await lireJournal(db, m, { client: "b2", page: 1 })).lignes).toEqual([]);
    expect((await lireJournal(db, acces({ utilisateur: "t", droits: ["journal.voir"] }), { page: 1 })).lignes).toHaveLength(5);
  });

  it("se trie par membre, action, client et période (jours de Zurich, inclus)", async () => {
    const s = acces({ utilisateur: "s", superadmin: true });
    await noter(db, geste("a", "clients.activer", "client:a1"), new Date("2026-11-16T22:59:59Z")); // le 16 à 23:59:59 à Zurich
    await noter(db, geste("b", "clients.activer", "client:b2"), new Date("2026-11-16T23:00:00Z")); // le 17 à 00:00
    await noter(db, geste("a", "clients.reprise", "client:b2"), new Date("2026-11-18T22:59:59.999Z")); // le 18 à 23:59:59.999
    await noter(db, geste("b", "roles.creer", "role:r"), new Date("2026-11-18T23:00:00Z")); // le 19 à 00:00
    const actions = async (f: Parameters<typeof lireJournal>[2]) => (await lireJournal(db, s, f)).lignes.map((l) => `${l.qui} ${l.action} ${l.cible}`);
    expect(await actions({ membre: "a", page: 1 })).toEqual(["a clients.reprise client:b2", "a clients.activer client:a1"]);
    expect(await actions({ action: "clients.activer", page: 1 })).toEqual(["b clients.activer client:b2", "a clients.activer client:a1"]);
    expect(await actions({ client: "b2", page: 1 })).toEqual(["a clients.reprise client:b2", "b clients.activer client:b2"]);
    expect(await actions({ depuis: "2026-11-17", jusqua: "2026-11-18", page: 1 })).toEqual(["a clients.reprise client:b2", "b clients.activer client:b2"]);
    expect(await actions({ membre: "b", depuis: "2026-11-18", page: 1 })).toEqual(["b roles.creer role:r"]);
  });

  it("garde un geste dans le jour où l'écran le montre, à Zurich, en hiver comme en été", async () => {
    const s = acces({ utilisateur: "s", superadmin: true });
    const instants = {
      "hiver.veille": "2027-01-04T22:59:59.999Z", "hiver.nuit": "2027-01-04T23:30:00Z", "hiver.soir": "2027-01-05T22:59:59.999Z",
      "hiver.lendemain": "2027-01-05T23:00:00Z", "ete.veille": "2027-07-04T21:59:59.999Z", "ete.nuit": "2027-07-04T22:30:00Z",
      "ete.soir": "2027-07-05T21:59:59.999Z", "ete.lendemain": "2027-07-05T22:00:00Z",
    };
    for (const [action, quand] of Object.entries(instants)) (await noter(db, geste("a", action, null), new Date(quand)));
    expect([TA.instant(instants["hiver.nuit"]), TA.instant(instants["ete.nuit"])]).toEqual(["05.01.2027 00:30", "05.07.2027 00:30"]);
    const jour = async (j: string) => (await lireJournal(db, s, { depuis: j, jusqua: j, page: 1 })).lignes.map((l) => l.action).reverse();
    expect(await jour("2027-01-05")).toEqual(["hiver.nuit", "hiver.soir"]);
    expect(await jour("2027-07-05")).toEqual(["ete.nuit", "ete.soir"]);
    expect((await lireJournal(db, s, { depuis: "2027-01-05", page: 1 })).lignes.at(-1)!.action).toBe("hiver.nuit");
    expect((await lireJournal(db, s, { jusqua: "2027-01-04", page: 1 })).lignes.map((l) => l.action)).toEqual(["hiver.veille"]);
  });



  it("en Dossiers : les combien premiers et s'il en reste, la recherche (libellé, client, e-mail, à la lettre), un geste seul", async () => {
    const s = acces({ utilisateur: "s", superadmin: true });
    for (let i = 0; i < 3; i++) await noter(db, geste("a", "clients.activer", "client:a1"), minute(i));
    await noter(db, geste("b", "tarifs.regler", null), minute(3));
    await noter(db, geste("b", "roles.creer", "role:50%_x"), minute(4));
    expect(await lireGestes(db, s, { combien: 2 })).toMatchObject({ encore: true, lignes: [{ action: "roles.creer" }, { action: "tarifs.regler" }] });
    expect((await lireGestes(db, s, { combien: 5 })).encore).toBe(false);
    expect((await lireGestes(db, s, { membre: "b", combien: 50 })).lignes).toHaveLength(2);
    const cherche = async (texte: string, actions: string[] = [], clients: string[] = []) =>
      (await lireGestes(db, s, { recherche: { texte, actions, clients }, combien: 50 })).lignes.map((l) => l.action);
    expect(await cherche("tarif", ["tarifs.regler"])).toEqual(["tarifs.regler"]);
    expect(await cherche("boulangerie", [], ["a1"])).toEqual(["clients.activer", "clients.activer", "clients.activer"]);
    expect(await cherche("b@megga")).toEqual(["roles.creer", "tarifs.regler"]);
    expect(await cherche("50%_")).toEqual(["roles.creer"]);
    expect(await cherche("%")).toEqual(["roles.creer"]);
    const premier = (await lireGestes(db, s, { combien: 50 })).lignes.at(-1)!;
    expect((await lireGeste(db, s, premier.id))?.action).toBe("clients.activer");
    expect(await lireGeste(db, s, 999)).toBeUndefined();
    expect(await lireGeste(db, s, 0)).toBeUndefined();
    expect(await auteursDuJournal(db, s)).toEqual([{ id: "b", nom: "b@megga.test" }, { id: "a", nom: "a@megga.test" }]);
  });

  it("en Dossiers, limité à une liste : ni la liste, ni un geste seul, ni la pilule ne montrent ce qui est hors de son périmètre", async () => {
    const m = acces({ utilisateur: "m", droits: ["journal.voir"], perimetre: ["a1"] });
    await noter(db, geste("x", "clients.activer", "client:a1"), minute(0));
    await noter(db, geste("y", "clients.activer", "client:b2"), minute(1));
    expect((await lireGestes(db, m, { combien: 50 })).lignes.map((l) => l.cible)).toEqual(["client:a1"]);
    const tous = (await lireGestes(db, acces({ utilisateur: "s", superadmin: true }), { combien: 50 })).lignes;
    expect(await lireGeste(db, m, tous.find((l) => l.cible === "client:b2")!.id)).toBeUndefined();
    expect((await auteursDuJournal(db, m)).map((x) => x.id)).toEqual(["x"]);
  });
});

describe("le journal à l'écran", () => {
  const ici = new Date("2026-11-27T09:00:00Z");
  it("range les gestes par jour de Zurich : Aujourd'hui, Hier, puis le jour de la semaine", () => {
    expect(titreJour("2026-11-27T08:00:00Z", ici)).toBe(TA.aujourdhui);
    expect(titreJour("2026-11-26T23:30:00Z", ici)).toBe(TA.aujourdhui); // le 27 à 00:30 à Zurich
    expect(titreJour("2026-11-26T10:00:00Z", ici)).toBe(TA.hier);
    expect(titreJour("2026-11-25T17:30:00Z", ici)).toBe("Mercredi 25.11");
    expect(quandRelatif("2026-11-27T09:42:00Z", ici)).toBe(TA.aujourdhuiA("10:42"));
    expect(quandRelatif("2026-11-25T17:30:00Z", ici)).toBe(TA.leA("25.11.2026", "18:30"));
    expect(parJour([{ quand: "2026-11-27T08:00:00Z" }, { quand: "2026-11-27T07:00:00Z" }, { quand: "2026-11-26T07:00:00Z" }], ici).map((j) => [j.jour, j.lignes.length]))
      .toEqual([[TA.aujourdhui, 2], [TA.hier, 1]]);
  });

  it("dit le résultat, ce sur quoi porte le geste et son détail en mots", () => {
    expect(issue("ok")).toEqual({ genre: "ok", texte: TA.reussi, raison: null });
    expect(issue("refuse 403")).toEqual({ genre: "refuse", texte: TA.refuseCourt, raison: TA.raisons["403"] });
    expect(issue("refuse 418").raison).toBe(TA.codeRefus("418"));
    expect(issue("erreur").genre).toBe("erreur");
    const noms = { clients: new Map([["a1", "Boulangerie"]]), roles: new Map([["r1", "Finance"]]), membres: new Map([["u1", "Thomas"]]), comptes: new Map([["c1", "Garage du Lac"]]) };
    expect(surQuoi({ cible: "client:a1", detail: { version: 9 } }, noms)).toBe("Boulangerie, version 9");
    expect(surQuoi({ cible: "role:r1", detail: null }, noms)).toBe("Finance");
    expect(surQuoi({ cible: "membre:u1", detail: null }, noms)).toBe("Thomas");
    expect(surQuoi({ cible: "client:zz", detail: null }, noms)).toBe("zz");
    expect(surQuoi({ cible: "compte:c1", detail: null }, noms)).toBe("Garage du Lac");
    expect(surQuoi({ cible: null, detail: { courriel: "lea@megga.test" } }, noms)).toBe("lea@megga.test");
    expect(lignesDetail({ gere_par_megga: true, droits: ["clients.voir"], perimetre: ["a1", "b2"], finAcces: null }))
      .toEqual([
        { cle: "Tenu par MEGGA", valeur: TA.oui },
        { cle: "Droits", valeur: TA.nomsDroits["clients.voir"] },
        { cle: "Périmètre", valeur: "a1, b2" },
        { cle: "Fin d'accès", valeur: "-" },
      ]);
    expect(lignesDetail({ pays: "FR" })).toEqual([{ cle: "Pays", valeur: "France" }]);
    expect(lignesDetail("{\"coupe")).toEqual([{ cle: TA.detail, valeur: "{\"coupe" }]);
    expect(lignesDetail(null)).toEqual([]);
  });
});
