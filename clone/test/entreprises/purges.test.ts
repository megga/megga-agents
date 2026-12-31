// Les purges d'une entreprise et de la base de routage (entreprises/src/entreprise/purges.ts) : ce qui a l'âge part jusqu'au
// dernier lot, rien d'ouvert ne part, une purge en panne n'arrête pas les autres et ne laisse rien à moitié.

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { GARDE, MARGE_RELIVRAISON, purgerRoutage, RELIVRAISON } from "../../entreprises/src/entreprise/purges";
import { empreinte } from "./cas";

const JOUR = 86_400_000;
const MAINTENANT = 20_000 * JOUR + 5 * 3_600_000;
/** Le réglage d'une entreprise d'essai pour ses conversations, et la fenêtre de l'enveloppe avec sa marge. */
const CONVERSATIONS = 30 * JOUR;
const FENETRE = 360_000;
const ilYA = (jours: number) => MAINTENANT - jours * JOUR;
/** L'en-tête d'une insertion en nombre : `s.i` va de 1 à `n`. */
const suite = (n: number) => `WITH RECURSIVE s(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM s WHERE i < ${n})`;

/** Une instance neuve : ses écritures, sa purge, et le compte d'une table. */
function instance(nom: string) {
  const i = env.INSTANCES_ENTREPRISES_ESSAI.getByName(`purge : ${nom}`);
  const sql = async (requete: string, ...p: (string | number | null)[]) => {
    const r = await i.essaiSql(requete, ...p);
    if ("erreur" in r) throw new Error(`${r.erreur} : ${requete}`);
    return r.lignes.map((l) => Object.values(l));
  };
  return {
    sql,
    ids: async (table: string) => (await sql(`SELECT id FROM ${table} ORDER BY id`)).flat(),
    nombre: async (table: string) => (await sql(`SELECT COUNT(*) FROM ${table}`))[0][0],
    purger: (maintenant = MAINTENANT) => i.essaiPurger(maintenant, CONVERSATIONS, FENETRE),
    personne: (id: number, role = "visiteur") =>
      sql("INSERT INTO personnes (id, canal, identifiant_e, identifiant_c, role, cree_le) VALUES (?, 'whatsapp', ?, 'c', ?, 1)", id, id.toString(16).padStart(64, "0"), role),
    close: (id: number, personne: number, le: number) =>
      sql("INSERT INTO conversations (id, personne, etat, ouverte_le, dernier_le, close_le) VALUES (?, ?, 'close', 1, 1, ?)", id, personne, le),
    messages: (conversation: number, n: number) =>
      sql(`${suite(n)} INSERT INTO messages (conversation, personne, canal, sens, auteur, texte_c, etat, le) SELECT ?, 1, 'whatsapp', 'sortant', 'agent', 'c', 'envoye', 1 FROM s`, conversation),
    envoi: (id: number, personne: number, clos: number | null, jusquA: number) =>
      sql(
        `INSERT INTO envois_programmes (id, cle, empreinte, personne, compte, modele, langue, variables_c, quand, jusqu_a, etat, recu_le, clos_le)
         VALUES (?1, 'rappel-' || ?1, ?2, ?3, '1001', 'rappel', 'fr', 'c', 1, ?4, iif(?5 IS NULL, 'attend', 'parti'), 1, ?5)`,
        id, empreinte("a"), personne, jusquA, clos,
      ),
  };
}

describe("la nuit d'une instance", () => {
  it("une conversation close depuis plus que la durée part avec ses messages, ses échéances, et sa personne si plus rien ne la tient", async () => {
    const i = instance("conversations");
    // 1 : plus rien. 2 : une conversation récente. 3 : bloquée. 4 : de l'équipe. 5 : un envoi qui attend. 6 : une main à prendre.
    for (const [id, role] of [[1, "visiteur"], [2, "visiteur"], [3, "bloque"], [4, "direction"], [5, "visiteur"], [6, "visiteur"]] as const) await i.personne(id, role);
    for (const id of [1, 2, 3, 4, 5]) await i.close(id, id, ilYA(30) - 1);
    await i.close(7, 2, ilYA(30));
    await i.sql("INSERT INTO conversations (id, personne, etat, main_raison, main_le, ouverte_le, dernier_le) VALUES (6, 6, 'a_repondre', 'demande', 1, 1, 1)");
    await i.messages(1, 1200);
    await i.messages(6, 3);
    await i.messages(7, 2);
    await i.sql("INSERT INTO echeances (conversation, genre, quand, depuis) VALUES (1, 'tour', 1, 1), (6, 'tour', 1, 1), (0, 'nuit', 1, 1)");
    await i.sql("INSERT INTO signaux (genre, personne, conversation, prochain_le, cree_le) VALUES ('message_recu', 1, 1, 1, 1), ('message_recu', 2, 2, 1, 1)");
    await i.sql("INSERT INTO passages (conversation, de, vers, raison, le) VALUES (1, 'agent', 'close', 'inactivite', ?)", ilYA(31));
    await i.envoi(1, 5, null, 1);

    const { nuit } = await i.purger();
    expect(nuit).toEqual({ lignes: { conversations: 5, messages: 1200, echeances: 1, personnes: 1, signaux: 1, envois_programmes: 0, appels_gestes: 0, tours: 0, passages: 0, effacements: 0, compteurs: 0 }, pannes: [] });
    expect(await i.ids("conversations")).toEqual([6, 7]);
    expect(await i.ids("personnes")).toEqual([2, 3, 4, 5, 6]);
    expect(await i.nombre("messages")).toBe(5);
    expect(await i.nombre("echeances")).toBe(2);
    // Le passage de la conversation partie attend ses 400 jours.
    expect(await i.nombre("passages")).toBe(1);
  });

  it("plus de 500 conversations closes partent la même nuit, avec leurs personnes", async () => {
    const i = instance("conversations en nombre");
    await i.sql(`${suite(1100)} INSERT INTO personnes (id, canal, identifiant_e, identifiant_c, cree_le) SELECT i, 'site', printf('%064x', i), 'c', 1 FROM s`);
    await i.sql(`${suite(1100)} INSERT INTO conversations (personne, etat, ouverte_le, dernier_le, close_le) SELECT i, 'close', 1, 1, i FROM s`);
    expect((await i.purger()).nuit.lignes).toMatchObject({ conversations: 1100, personnes: 1100 });
    expect([await i.nombre("conversations"), await i.nombre("personnes")]).toEqual([0, 0]);
  });

  it("un envoi programmé part quand sa clôture et sa péremption ont leurs 90 jours, et rend sa personne", async () => {
    const i = instance("envois");
    for (const id of [1, 2, 3, 4]) await i.personne(id);
    await i.envoi(1, 1, ilYA(91), ilYA(91));
    await i.envoi(2, 2, ilYA(91), ilYA(-30)); // annulé longtemps avant son heure
    await i.envoi(3, 3, ilYA(89), ilYA(91));
    await i.envoi(4, 4, null, ilYA(91));
    expect((await i.purger()).nuit.lignes).toMatchObject({ envois_programmes: 1, personnes: 1 });
    expect(await i.ids("envois_programmes")).toEqual([2, 3, 4]);
    expect(await i.ids("personnes")).toEqual([2, 3, 4]);
  });

  it("les tours de plus de 400 jours partent avec leurs appels de gestes ; un tour ouvert reste, et aucun appel ne reste seul", async () => {
    const i = instance("tours");
    // 1 200 vieux tours, dont le septième est resté ouvert, puis dix récents ; deux appels chacun.
    await i.sql(
      `${suite(1210)} INSERT INTO tours (ref, conversation, personne, vu, ouvert_le, clos_le, issue)
       SELECT printf('%016d', i), i, 1, 0, iif(i <= 1200, ?1, ?2), iif(i = 7, NULL, ?2), iif(i = 7, NULL, 'repondu') FROM s`,
      ilYA(401), ilYA(399),
    );
    await i.sql(`${suite(2420)} INSERT INTO appels_gestes (tour, geste, le, duree_ms, issue) SELECT (i + 1) / 2, 'lire_rdv', 1, 1, 'fait' FROM s`);
    expect((await i.purger()).nuit.lignes).toMatchObject({ tours: 1199, appels_gestes: 2398 });
    expect((await i.ids("tours")).slice(0, 2)).toEqual([7, 1201]);
    expect(await i.nombre("appels_gestes")).toBe(22);
    expect(await i.sql("SELECT COUNT(*) FROM appels_gestes WHERE tour NOT IN (SELECT id FROM tours)")).toEqual([[0]]);
  });

  it("passages, signaux, traces et compteurs partent chacun à son âge", async () => {
    const i = instance("le reste");
    await i.sql(`${suite(1001)} INSERT INTO passages (conversation, de, vers, raison, le) SELECT 1, 'agent', 'humain', 'prise', iif(i <= 1000, ?, ?) FROM s`, ilYA(400) - 1, ilYA(400));
    await i.sql(`${suite(700)} INSERT INTO signaux (genre, etat, cree_le, clos_le) SELECT 'stop_pose', 'remis', 1, ? FROM s`, ilYA(90) - 1);
    await i.sql("INSERT INTO signaux (genre, etat, cree_le, clos_le) VALUES ('stop_pose', 'abandonne', 1, ?)", ilYA(90));
    await i.sql("INSERT INTO signaux (genre, cree_le, prochain_le) VALUES ('main_a_prendre', 1, 1)");
    for (const [canal, duree] of Object.entries(RELIVRAISON))
      for (const [c, ecart] of [["a", 1], ["b", 0]] as const)
        await i.sql("INSERT INTO effacements (canal, identifiant_e, le) VALUES (?, ?, ?)", canal, empreinte(c), MAINTENANT - duree - MARGE_RELIVRAISON - ecart);
    await i.sql(`${suite(40)} INSERT INTO compteurs (jour, issue, n) SELECT (20000 - i) * 86400000, 'repondu', 1 FROM s`);

    expect((await i.purger()).nuit.lignes).toMatchObject({ passages: 1000, signaux: 700, effacements: 4, compteurs: 6 });
    expect(await i.sql("SELECT etat FROM signaux ORDER BY id")).toEqual([["abandonne"], ["a_remettre"]]);
    expect(await i.sql("SELECT DISTINCT identifiant_e FROM effacements")).toEqual([[empreinte("b")]]);
    expect(await i.sql("SELECT MIN(jour) FROM compteurs")).toEqual([[(20_000 - 34) * JOUR]]);
    // Rejouée à la même heure, la nuit n'a plus rien à prendre.
    expect(Object.values((await i.purger()).nuit.lignes).every((n) => n === 0)).toBe(true);
  });

  it("une purge en panne se compte, n'arrête pas les autres, et reprend une fois réparée", async () => {
    const i = instance("panne");
    await i.personne(1);
    await i.close(1, 1, ilYA(31));
    await i.messages(1, 600);
    await i.sql("INSERT INTO passages (conversation, de, vers, raison, le) VALUES (1, 'agent', 'close', 'inactivite', ?)", ilYA(401));
    await i.sql("CREATE TRIGGER panne BEFORE DELETE ON personnes BEGIN SELECT RAISE(ABORT, 'panne'); END");
    // Les messages sont partis par lots ; la conversation, que la panne de sa personne ramène, reste pour y mener.
    const { nuit } = await i.purger();
    expect(nuit.pannes).toEqual(["conversations"]);
    expect(nuit.lignes).toMatchObject({ messages: 600, passages: 1 });
    expect(nuit.lignes.conversations).toBeUndefined();
    expect([await i.ids("conversations"), await i.ids("personnes")]).toEqual([[1], [1]]);
    await i.sql("DROP TRIGGER panne");
    expect((await i.purger()).nuit).toMatchObject({ lignes: { conversations: 1, personnes: 1 }, pannes: [] });
  });

  it("un envoi dont la personne ne peut pas partir reste avec elle", async () => {
    const i = instance("panne d'un envoi");
    await i.personne(1);
    await i.envoi(1, 1, ilYA(91), ilYA(91));
    await i.sql("CREATE TRIGGER panne BEFORE DELETE ON personnes BEGIN SELECT RAISE(ABORT, 'panne'); END");
    expect((await i.purger()).nuit.pannes).toEqual(["envois"]);
    expect([await i.ids("envois_programmes"), await i.ids("personnes")]).toEqual([[1], [1]]);
  });
});

describe("les appels signés déjà vus", () => {
  it("partent une fenêtre après l'heure de leur enveloppe, tous lots compris ; celle qui est datée en avance reste", async () => {
    const i = instance("appels vus");
    await i.sql(`${suite(1100)} INSERT INTO appels_vus (id, le) SELECT printf('appel-%016d', i), ? FROM s`, MAINTENANT - FENETRE - 1);
    await i.sql("INSERT INTO appels_vus (id, le) VALUES ('appel-a-la-borne', ?), ('appel-date-en-avance', ?)", MAINTENANT - FENETRE, MAINTENANT + 299_000);
    expect((await i.purger()).appels).toEqual({ lignes: { appels_vus: 1100 }, pannes: [] });
    expect(await i.ids("appels_vus")).toEqual(["appel-a-la-borne", "appel-date-en-avance"]);
  });
});

describe("la nuit de la base de routage", () => {
  const db = env.ROUTAGE_ESSAI;
  const nombre = async (table: string) => (await db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).first<number>("n"))!;

  beforeEach(async () => {
    await db.batch(["mesures", "refus_porte", "actes", "cles", "canaux", "entreprises"].map((x) => db.prepare(`DELETE FROM ${x}`)));
    await db.batch([
      db.prepare("INSERT INTO entreprises (id, zone, cree_le) VALUES ('acme', 'europe', 1)"),
      // 1 200 mesures et trois refus d'un jour passé, puis le premier jour gardé.
      db.prepare(`${suite(1200)} INSERT INTO mesures (jour, entreprise, issue, n) SELECT ?, 'acme', 'i_' || char(97 + i / 676, 97 + i / 26 % 26, 97 + i % 26), 1 FROM s`).bind(ilYA(401) - (ilYA(401) % JOUR)),
      db.prepare("INSERT INTO mesures (jour, entreprise, issue, n) VALUES (?, 'acme', 'repondu', 1)").bind((20_000 - 399) * JOUR),
      db.prepare("INSERT INTO refus_porte (jour, motif, n) VALUES (?1, 'signature', 1), (?1, 'debit', 1), (?2, 'signature', 1)").bind((20_000 - 401) * JOUR, (20_000 - 399) * JOUR),
      db.prepare(`${suite(1001)} INSERT INTO actes (entreprise, acte, operateur, le) SELECT 'acme', 'couper', 'op-1', iif(i <= 1000, ?, ?) FROM s`).bind(MAINTENANT - GARDE.actes - 1, MAINTENANT - GARDE.actes),
    ]);
  });

  it("mesures, refus et actes de plus de 400 jours partent jusqu'au dernier lot", async () => {
    expect(await purgerRoutage(db, MAINTENANT)).toEqual({ lignes: { mesures: 1200, refus_porte: 2, actes: 1000 }, pannes: [] });
    expect([await nombre("mesures"), await nombre("refus_porte"), await nombre("actes"), await nombre("entreprises")]).toEqual([1, 1, 1, 1]);
  });

  it("une purge en panne se compte et n'arrête pas les autres", async () => {
    const enPanne = { prepare: (q: string) => db.prepare(q.replace("refus_porte", "table_absente")) } as unknown as D1Database;
    expect(await purgerRoutage(enPanne, MAINTENANT)).toEqual({ lignes: { mesures: 1200, actes: 1000 }, pannes: ["refus_porte"] });
    expect(await nombre("refus_porte")).toBe(3);
  });
});
