// Les signaux d'une entreprise (plan 26.E, E4) : remis par l'alarme à travers le relais, ou lus par l'équipe ; la main à prendre que
// personne ne reçoit, son alerte et son texte.

import { describe, expect, it } from "vitest";
import { verifierEnveloppe } from "../../commun/enveloppe";
import { ESSAIS_SIGNAL } from "../../entreprises/src/entreprise/signaux";
import { empreintesDe } from "../../entreprises/src/porte/routage";
import { ADRESSE, HORAIRES, ouvrirPorteRelais, PRIX } from "./avec-gestes";
import { aRepondre, AVEC_REPLI, cle, type Equipe, equipe, HEURE_MS, rang, REPLI, servi } from "./equipe";
import { admin, type Json, MINUTE } from "./outils";
import { ouvrirPorte, SECONDE, TEXTES } from "./tours";

const etats = (q: Pick<Equipe, "sql">) => q.sql("SELECT genre, etat, essais FROM signaux ORDER BY id");
const attente = async (q: Pick<Equipe, "sql" | "heure">) => (await q.sql("SELECT prochain_le FROM signaux ORDER BY id")).map((x) => x.prochain_le && x.prochain_le - q.heure);
const JOUR = 24 * HEURE_MS;
/** Les délais d'un signal qui échoue toujours, avant qu'ils ne restent à une heure. */
const DOUBLES = [1, 2, 4, 8, 16, 32, 64].map((n) => n * 30 * SECONDE);
/** Chaque signal est remis un peu plus tard : autant de passages qu'il faut, à l'heure où l'alarme est posée. */
async function suivre(q: Equipe, jusqu_a: number, max = 400) {
  for (let n = 0; n < max; n++) {
    const quand = await q.i.essaiAlarme();
    if (quand === null || quand > jusqu_a) break;
    await q.passer(Math.max(0, quand - q.heure));
  }
  await q.passer(Math.max(0, jusqu_a - q.heure));
}

describe("la remise", () => {
  it("une main à prendre part une fois, signée pour la route des signaux, sans texte ; la personne est dans le corps", async () => {
    const q = await equipe();
    const { corps: cles } = await admin(q.e, "emettre", { entreprise: q.id, sens: "emis" });
    await admin(q.e, "retirer", { entreprise: q.id, sens: "emis", version: 1 });
    const { personne } = await aRepondre(q);
    const attendu = { rang: rang(1), genre: "main_a_prendre", le: q.heure, canal: "essai", personne, conversation: rang(1), message: rang(3), details: { raison: "alerte" } };
    expect(await q.remis()).toEqual([attendu]);
    const [a] = await q.parties("signal");
    const lue = await verifierEnveloppe({ enveloppe: a.enveloppe, signature: a.signature, corps: new TextEncoder().encode(a.corps), methode: "POST", chemin: "/mcp/signaux", destinataire: ADRESSE, maintenant: q.heure, secrets: new Map([[cles.version, cles.secret]]) });
    expect(lue).toMatchObject({ enveloppe: { portee: "", canal: "", personne: "" } });
    expect(a.cle).toBe(cles.cle);
    await q.passer(MINUTE);
    expect([(await q.remis()).length, await q.sql("SELECT etat, clos_le, prochain_le FROM signaux")]).toEqual([1, [{ etat: "remis", clos_le: attendu.le, prochain_le: null }]]);
  });

  it("la lecture rend le même signal que la remise, et présenter son rang le clôt", async () => {
    const q = await equipe();
    await q.relais({ remises: { refus: "injoignable" } });
    const { personne } = await aRepondre(q);
    await q.ecrire("stop", personne);
    const lire = async (depuis?: Json) => (await q.appeler("/v1/equipe/signaux", depuis ? { depuis } : {})).corps;
    const tout = await lire();
    expect(tout.rang).toEqual(rang(3));
    expect(tout.signaux).toMatchObject([{ genre: "main_a_prendre" }, { genre: "stop_pose", canal: "essai", personne, conversation: null, details: {} }, { genre: "message_recu", canal: "essai", personne, conversation: rang(1), message: rang(4), details: {} }]);
    expect(tout.signaux[0]).toEqual((await q.remis())[0]);
    // Lire n'a rien clos : une réponse perdue ne perd pas un signal.
    expect((await etats(q)).map((x) => x.etat)).toEqual(["a_remettre", "a_remettre", "a_remettre"]);
    // Un rang d'une autre époque relit du début, et n'accuse rien.
    expect([(await lire(rang(3, 2))).signaux.length, (await etats(q)).filter((x) => x.etat === "lu").length]).toEqual([3, 0]);
    expect((await lire(rang(2))).signaux).toMatchObject([{ genre: "message_recu" }]);
    expect((await etats(q)).map((x) => x.etat)).toEqual(["lu", "lu", "a_remettre"]);
    // Un rang d'avance ne clôt que ce qui a été rendu, pas ce qui viendra.
    expect(await lire(rang(99))).toEqual({ signaux: [], rang: rang(3) });
    await q.ecrire("Allô ?", personne);
    expect((await lire(rang(3))).signaux).toMatchObject([{ genre: "message_recu", rang: rang(4) }]);
    await q.passer(HEURE_MS);
    expect((await q.remis()).map((x) => x.rang.numero).filter((n) => n < 4)).toEqual([1]);
  });

  it("un échec repousse de 30 secondes, doublées, une heure au plus ; remis deux fois, il porte le même rang", async () => {
    const q = await equipe();
    await q.relais({ remises: [{ refus: "delai" }, { leve: "TypeError" }, { refus: "acces" }] });
    await aRepondre(q);
    expect([await attente(q), await q.i.essaiAlarme()]).toEqual([[30 * SECONDE], q.heure + 30 * SECONDE]);
    await q.passer(30 * SECONDE);
    expect(await attente(q)).toEqual([MINUTE]);
    await q.passer(MINUTE);
    expect(await attente(q)).toEqual([2 * MINUTE]);
    await q.passer(2 * MINUTE);
    expect([(await q.remis()).map((x) => x.rang), await etats(q)]).toEqual([[rang(1), rang(1), rang(1), rang(1)], [{ genre: "main_a_prendre", etat: "remis", essais: 3 }]]);
    // Un signal neuf repart de trente secondes.
    await q.relais({ remises: { refus: "injoignable" } });
    await q.ecrire("urgence");
    await q.passer();
    expect((await attente(q)).at(-1)).toBe(30 * SECONDE);
  });

  it("un serveur muet n'attend jamais plus d'une heure, quel que soit le nombre des échecs", async () => {
    const q = await equipe();
    await q.relais({ remises: { refus: "delai" } });
    await q.ecrire("stop");
    await q.passer(0);
    const ecarts: number[] = [];
    for (let n = 0; n < 9; n++) {
      ecarts.push(...(await attente(q)));
      await q.passer(ecarts.at(-1));
    }
    expect(ecarts).toEqual(DOUBLES.concat([HEURE_MS, HEURE_MS]));
  });

  it("après une panne courte, huit « stop » et un mot d'alerte sont remis dans les cinq minutes", async () => {
    const q = await equipe();
    const debut = q.heure;
    await q.relais({ remises: { refus: "injoignable" } });
    for (let n = 1; n <= 8; n++) {
      await q.ecrire("stop");
      await suivre(q, debut + n * 10 * SECONDE);
    }
    await q.ecrire("urgence");
    await q.relais({ remises: null });
    await suivre(q, q.heure + 5 * MINUTE);
    expect((await etats(q)).map((x) => `${x.genre} ${x.etat}`)).toEqual([...Array.from({ length: 8 }, () => "stop_pose remis"), "main_a_prendre remis"]);
  });

  it("après une panne de trois heures, une main à prendre née pendant la panne part dans la minute qui suit le retour", async () => {
    for (const avant of [20, 80]) {
      const q = await equipe();
      const retour = q.heure + 3 * HEURE_MS;
      await q.relais({ remises: { refus: "injoignable" } });
      for (let n = 0; n < 8; n++) await q.ecrire("stop");
      await suivre(q, retour - avant * SECONDE);
      await q.ecrire("urgence");
      await suivre(q, retour);
      expect((await etats(q)).at(-1)).toMatchObject({ genre: "main_a_prendre", etat: "a_remettre" });
      await q.relais({ remises: null });
      await suivre(q, retour + MINUTE);
      expect((await etats(q)).at(-1), String(avant)).toMatchObject({ genre: "main_a_prendre", etat: "remis" });
      // Les autres suivent, une heure plus tard au plus.
      await suivre(q, retour + HEURE_MS);
      expect((await etats(q)).filter((x) => x.etat !== "remis")).toEqual([]);
    }
  });

  it("un signal qui laisse toujours le serveur muet s'espace jusqu'à une heure pendant que les autres passent", async () => {
    const q = await equipe();
    await q.relais({ muets: [1] });
    await q.ecrire("stop");
    const debut = q.heure;
    const envois: number[] = [];
    let essais = 0;
    for (let n = 0; n <= 480; n++) {
      if (n) await q.sql("INSERT INTO signaux (genre, prochain_le, cree_le) VALUES ('stop_pose', ?1, ?1)", q.heure);
      await q.passer(0);
      const [un] = await q.sql("SELECT essais FROM signaux WHERE id = 1");
      if (un.essais > essais) envois.push(q.heure);
      essais = un.essais;
      q.heure += 30 * SECONDE;
    }
    expect(envois[0]).toBe(debut);
    expect(envois.slice(1).map((h, n) => h - envois[n])).toEqual(DOUBLES.concat([HEURE_MS, HEURE_MS, HEURE_MS]).slice(0, envois.length - 1));
    expect([envois.length, await q.sql("SELECT id, etat, essais FROM signaux WHERE etat <> 'remis'")]).toEqual([10, [{ id: 1, etat: "a_remettre", essais: 10 }]]);
  }, 30_000);

  it("des exports répétés ne rapprochent pas la remise de leur signal, envoyé ou non", async () => {
    for (const [relais, ecarts] of [[{ remises: { refus: "delai" } }, DOUBLES], [{ adresse: null }, [30 * SECONDE, ...DOUBLES.slice(0, 6)]]] as const) {
      const q = await equipe();
      await q.relais(relais);
      const vus: number[] = [];
      for (let n = 0; n < 7; n++) {
        await q.appeler("/v1/export", { table: "messages" });
        const [{ prochain_le }] = await q.sql("SELECT prochain_le FROM signaux");
        await q.passer(prochain_le - q.heure);
        vus.push(...(await attente(q)));
      }
      expect(vus, JSON.stringify(relais)).toEqual(ecarts);
    }
  });

  it("sans adresse déclarée, un signal de plus de sept jours est abandonné, reste lisible puis se purge ; l'alarme s'arrête", async () => {
    const q = await equipe();
    await q.relais({ adresse: null });
    const efface = (await servi(q)).personne;
    const debut = q.heure;
    await q.ecrire("stop");
    await q.appeler("/v1/export", { table: "messages" });
    await q.appeler("/v1/administration/effacer", {}, { personne: efface });
    const lire = async () => (await q.appeler("/v1/equipe/signaux")).corps.signaux.map((x: Json) => x.genre);
    const trois = ["stop_pose", "export_commence", "personne_effacee"];
    expect(await lire()).toEqual(trois);
    await suivre(q, debut + 7 * JOUR);
    expect((await etats(q)).map((x) => `${x.etat} ${x.essais}`)).toEqual(["a_remettre 0", "a_remettre 0", "a_remettre 0"]);
    await suivre(q, debut + 7 * JOUR + HEURE_MS);
    expect([(await etats(q)).map((x) => `${x.etat} ${x.essais}`), await lire(), await q.remis()]).toEqual([["abandonne 0", "abandonne 0", "abandonne 0"], trois, []]);
    expect(await q.i.essaiAlarme()).toBe((await q.sql("SELECT MIN(quand) AS quand FROM echeances"))[0].quand);
    await q.passer(91 * JOUR);
    expect(await etats(q)).toEqual([]);
  });

  it("une main à prendre de plus de sept jours attend toujours", async () => {
    const q = await equipe();
    await q.relais({ adresse: null });
    await aRepondre(q);
    await suivre(q, q.heure + 8 * JOUR);
    expect(await etats(q)).toEqual([{ genre: "main_a_prendre", etat: "a_remettre", essais: 0 }]);
    await q.relais({ adresse: ADRESSE });
    await suivre(q, q.heure + HEURE_MS);
    expect((await etats(q))[0].etat).toBe("remis");
  });

  it("jamais remis, un signal est abandonné après ses essais et reste lisible ; une main à prendre ne l'est jamais", async () => {
    const q = await equipe();
    await q.relais({ remises: { refus: "injoignable" } });
    const { personne } = await servi(q);
    await q.ecrire("stop", personne);
    await q.ecrire("urgence");
    await q.passer();
    await suivre(q, q.heure + 45 * HEURE_MS);
    expect((await etats(q))[0]).toEqual({ genre: "stop_pose", etat: "abandonne", essais: ESSAIS_SIGNAL });
    // Un essai est un envoi, ni plus ni moins.
    for (const [n, { essais }] of (await etats(q)).entries()) expect((await q.remis()).filter((x) => x.rang.numero === n + 1).length, String(n)).toBe(essais);
    expect((await etats(q))[1]).toMatchObject({ genre: "main_a_prendre", etat: "a_remettre" });
    expect((await etats(q))[1].essais).toBeGreaterThanOrEqual(ESSAIS_SIGNAL);
    expect(Math.max(...(await attente(q)))).toBeLessThanOrEqual(HEURE_MS);
    expect((await q.appeler("/v1/equipe/signaux")).corps.signaux).toMatchObject([{ genre: "stop_pose" }, { genre: "main_a_prendre" }]);
    await q.relais({ remises: null });
    await suivre(q, q.heure + HEURE_MS);
    expect((await etats(q)).map((x) => x.etat)).toEqual(["abandonne", "remis"]);
  });

  it("un signal que le serveur refuse ne bloque pas les autres ; un signal illisible non plus", async () => {
    const q = await equipe();
    const deux = [await servi(q), await servi(q)];
    for (const { personne } of deux) await q.ecrire("stop", personne);
    await q.relais({ remises: [{ refus: "statut" }] });
    await q.passer();
    expect([(await etats(q)).map((x) => x.etat), (await attente(q))[0]]).toEqual([["a_remettre", "remis"], 30 * SECONDE]);
    await q.sql("UPDATE signaux SET donnees_c = 'abîmé' WHERE id = 1");
    await aRepondre(q);
    await q.passer(MINUTE);
    expect([(await etats(q)).map((x) => `${x.etat} ${x.essais}`), (await attente(q))[0]]).toEqual([["a_remettre 2", "remis 0", "remis 0"], MINUTE + 6 * SECONDE]);
  });

  it("un serveur muet : un seul appel par passage, toute la file se repousse, et seul le signal envoyé compte un essai", async () => {
    const q = await equipe();
    await q.relais({ remises: { refus: "delai" } });
    for (let n = 0; n < 3; n++) await q.ecrire("urgence");
    await q.passer();
    expect([(await q.remis()).length, await attente(q)]).toEqual([1, [30 * SECONDE, 30 * SECONDE, 30 * SECONDE]]);
    expect((await etats(q)).map((x) => x.essais)).toEqual([1, 0, 0]);
    await q.passer(30 * SECONDE);
    expect([(await q.remis()).length, (await etats(q)).map((x) => x.essais), await attente(q)]).toEqual([2, [1, 1, 0], [30 * SECONDE, 30 * SECONDE, 30 * SECONDE]]);
    await q.passer(30 * SECONDE);
    expect([(await q.remis()).length, (await etats(q)).map((x) => x.essais), await attente(q)]).toEqual([3, [1, 1, 1], [MINUTE, MINUTE, MINUTE]]);
  });

  it("deux signaux qui laissent le serveur muet n'empêchent pas le troisième ; aucun n'est abandonné sans ses envois", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    const autre = await servi(q);
    const troisieme = await servi(q);
    await q.relais({ remises: [{ refus: "delai" }, { refus: "delai" }, { remis: true }, ...Array.from({ length: 60 }, () => ({ refus: "delai" }))] });
    for (const p of [personne, autre.personne, troisieme.personne]) await q.ecrire("stop", p);
    await q.passer();
    await q.passer(30 * SECONDE);
    await q.passer(MINUTE);
    expect([(await q.remis()).slice(0, 3).map((x) => x.rang.numero), (await etats(q)).map((x) => x.etat)]).toEqual([[1, 2, 3], ["a_remettre", "a_remettre", "remis"]]);
    await suivre(q, q.heure + 45 * HEURE_MS);
    const partis = await q.remis();
    expect((await etats(q)).map((x) => `${x.etat} ${x.essais}`)).toEqual([`abandonne ${ESSAIS_SIGNAL}`, `abandonne ${ESSAIS_SIGNAL}`, "remis 0"]);
    expect([1, 2, 3].map((n) => partis.filter((x) => x.rang.numero === n).length)).toEqual([ESSAIS_SIGNAL, ESSAIS_SIGNAL, 1]);
  });

  it("une main à prendre passe devant les signaux aussi peu essayés, même nés avant elle", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    await q.ecrire("stop", personne);
    await aRepondre(q);
    expect((await q.remis()).map((x) => x.genre)).toEqual(["main_a_prendre", "stop_pose"]);
  });

  it("une remise en panne repousse tout ce qui est dû, sans compter d'essai", async () => {
    const q = await equipe();
    await admin(q.e, "emettre", { entreprise: q.id, sens: "emis" });
    await q.sql("UPDATE cles_echange SET secret_c = 'abîmé' WHERE sens = 'emis' AND version = 1");
    await q.ecrire("urgence");
    await q.ecrire("urgence");
    await q.passer();
    expect([await attente(q), (await etats(q)).map((x) => x.essais)]).toEqual([[30 * SECONDE, 30 * SECONDE], [0, 0]]);
    await q.passer(30 * SECONDE);
    expect([await attente(q), (await etats(q)).map((x) => x.essais), await q.remis()]).toEqual([[30 * SECONDE, 30 * SECONDE], [0, 0], []]);
    await q.passer(30 * SECONDE);
    expect(await attente(q)).toEqual([MINUTE, MINUTE]);
    await admin(q.e, "retirer", { entreprise: q.id, sens: "emis", version: 1 });
    await q.passer(MINUTE);
    expect((await q.remis()).length).toBe(2);
  });

  it("un signal dont la remise reste sans réponse laisse passer les autres au passage suivant", async () => {
    const q = await equipe();
    await q.ecrire("urgence");
    await q.ecrire("urgence");
    await q.relais({ remises: [{ refus: "delai" }, { remis: true }, { refus: "delai" }] });
    await q.passer();
    await q.passer(30 * SECONDE);
    const [premier, ...suite] = (await q.remis()).map((s) => s.conversation.numero as number);
    expect([suite.length, suite[0] !== premier, suite[1]]).toEqual([2, true, premier]);
    expect((await etats(q)).map((x) => x.etat).sort()).toEqual(["a_remettre", "remis"]);
  });

  it("pendant une remise qui attend, les tours se mènent ; un nouveau signal part dans le même passage", async () => {
    const q = await equipe();
    await q.relais({ remises: [{ remis: true, porte: "muet" }] });
    await q.ecrire("urgence");
    const passage = q.passer();
    await expect.poll(async () => (await q.remis()).length).toBe(1);
    const autre = await q.i.essaiEcrire({ texte: "Bonjour", personne: null });
    if ("refus" in autre) throw new Error(autre.refus);
    q.heure += 3 * SECONDE;
    await q.regler({ heure: q.heure });
    await q.ecrire("stop");
    await expect.poll(() => q.lus(autre.personne)).toHaveLength(2);
    await ouvrirPorteRelais("muet");
    await passage;
    expect((await etats(q)).map((x) => `${x.genre} ${x.etat}`)).toEqual(["main_a_prendre remis", "stop_pose remis"]);
  });

  it("une remise n'attend pas la fin d'une composition", async () => {
    const q = await equipe();
    await q.ecrire("Bonjour");
    await q.prevoir({ texte: "Oui.", porte: "lente" });
    const passage = q.passer();
    await q.attendre(1);
    await q.ecrire("stop");
    await expect.poll(async () => (await q.remis()).length).toBe(1);
    await ouvrirPorte("lente");
    await passage;
  });

  it("sans adresse ou sans clé émise : repoussé comme un échec, sans compter d'essai", async () => {
    const q = await equipe();
    await q.relais({ adresse: null });
    await aRepondre(q);
    expect([await attente(q), await q.remis()]).toEqual([[30 * SECONDE], []]);
    await q.relais({ adresse: ADRESSE });
    await admin(q.e, "retirer", { entreprise: q.id, sens: "emis", version: 1 });
    await q.passer(30 * SECONDE);
    expect([await attente(q), await q.remis()]).toEqual([[30 * SECONDE], []]);
    await q.passer(30 * SECONDE);
    expect([await attente(q), await q.remis()]).toEqual([[MINUTE], []]);
    await admin(q.e, "emettre", { entreprise: q.id, sens: "emis" });
    // Le relais ne l'a plus dans sa liste : il le dit sans rien envoyer.
    await q.relais({ remises: [{ refus: "liste" }] });
    await q.passer(MINUTE);
    expect([await attente(q), (await etats(q)).map((x) => x.essais)]).toEqual([[2 * MINUTE], [0]]);
    await q.passer(2 * MINUTE);
    expect([(await q.remis()).length, (await etats(q))[0]]).toEqual([2, { genre: "main_a_prendre", etat: "remis", essais: 0 }]);
  });

  it("coupée, rien ne part et l'alarme ne tourne pas à vide ; la relance reprend", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    await q.ecrire("stop", personne);
    await q.passer(-1);
    await q.sql("UPDATE signaux SET etat = 'a_remettre', clos_le = NULL, prochain_le = ?", q.heure);
    const avant = (await q.remis()).length;
    await q.i.couper();
    await q.passer(0);
    const [{ quand }] = await q.sql("SELECT MIN(quand) AS quand FROM echeances");
    expect([(await q.remis()).length, await q.i.essaiAlarme(), (await etats(q))[0].etat]).toEqual([avant, quand, "a_remettre"]);
    await q.i.relancer();
    expect(await q.i.essaiAlarme()).toBeLessThanOrEqual(q.heure);
    await q.passer(0);
    expect([(await q.remis()).length, (await etats(q))[0].etat]).toEqual([avant + 1, "remis"]);
  });

  it("coupée, ou lu par l'équipe, pendant que le signal se signe : il ne part pas", async () => {
    for (const geste of ["UPDATE reglages SET valeur = '1' WHERE cle = 'coupe'", "UPDATE signaux SET etat = 'lu', prochain_le = NULL, clos_le = 1"]) {
      const q = await equipe();
      await q.ecrire("urgence");
      await q.i.essaiAuDechiffrement("cles_echange:emis::1:secret", [[geste]]);
      await q.passer();
      expect([await q.remis(), (await q.sql("SELECT essais FROM signaux"))[0].essais], geste).toEqual([[], 0]);
    }
  });

  it("coupée pendant une remise : le signal suivant ne part pas", async () => {
    const q = await equipe();
    await q.relais({ remises: [{ refus: "statut", porte: "coupe-signal" }] });
    await q.ecrire("urgence");
    await q.ecrire("urgence");
    const passage = q.passer();
    await expect.poll(async () => (await q.remis()).length).toBe(1);
    await q.i.couper();
    await ouvrirPorteRelais("coupe-signal");
    await passage;
    expect([(await q.remis()).length, (await etats(q)).map((x) => x.essais)]).toEqual([1, [1, 0]]);
  });

  it("lu par l'équipe pendant sa remise, il reste lu", async () => {
    const q = await equipe();
    await q.relais({ remises: [{ refus: "delai", porte: "lu-signal" }] });
    await q.ecrire("urgence");
    const passage = q.passer();
    await expect.poll(async () => (await q.remis()).length).toBe(1);
    const { rang: rendu } = (await q.appeler("/v1/equipe/signaux")).corps;
    await q.appeler("/v1/equipe/signaux", { depuis: rendu });
    await ouvrirPorteRelais("lu-signal");
    await passage;
    expect(await etats(q)).toEqual([{ genre: "main_a_prendre", etat: "lu", essais: 0 }]);
  });

  it("présenter un rang ne clôt que ce que cette route a rendu à la suite depuis le début", async () => {
    const q = await equipe();
    await q.relais({ remises: { refus: "injoignable" } });
    for (let n = 0; n < 4; n++) await aRepondre(q);
    const lire = async (depuis?: Json) => (await q.appeler("/v1/equipe/signaux", depuis ? { depuis } : {})).corps;
    const tous = async () => (await etats(q)).map((x) => x.etat);
    const attend = Array.from({ length: 4 }, () => "a_remettre");
    expect([(await lire(rang(3))).signaux.length, await tous()]).toEqual([1, attend]);
    expect([await lire(rang(4)), await tous()]).toEqual([{ signaux: [], rang: rang(4) }, attend]);
    const { rang: lu } = await lire();
    expect([lu, await tous()]).toEqual([rang(4), attend]);
    await lire(rang(2));
    expect(await tous()).toEqual(["lu", "lu", "a_remettre", "a_remettre"]);
    await lire(lu);
    expect(await tous()).toEqual(attend.map(() => "lu"));
  });

  it("relire du début ne fait pas oublier les pages déjà rendues", async () => {
    const q = await equipe();
    await q.sql("WITH RECURSIVE s(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM s WHERE i < 60) INSERT INTO signaux (genre, prochain_le, cree_le) SELECT 'stop_pose', 9000000000000, 1 FROM s");
    const lire = async (depuis?: Json) => (await q.appeler("/v1/equipe/signaux", depuis ? { depuis } : {})).corps.rang;
    const lus = async () => (await q.sql("SELECT COUNT(*) AS n FROM signaux WHERE etat = 'lu'"))[0].n;
    expect([await lire(), await lire(rang(50)), await lus()]).toEqual([rang(50), rang(60), 50]);
    expect([await lire(), await q.sql("SELECT valeur FROM reglages WHERE cle = 'signaux_rendus'")]).toEqual([rang(50), [{ valeur: "60" }]]);
    await lire(rang(60));
    expect(await lus()).toBe(60);
  });

  it("un export et un effacement ne s'accusent pas en lisant : ils restent lisibles et se remettent", async () => {
    const q = await equipe();
    const { personne } = await servi(q);
    await q.ecrire("stop", personne);
    await q.appeler("/v1/export", { table: "messages" });
    await q.appeler("/v1/administration/effacer", {}, { personne: (await servi(q)).personne });
    await q.sql("UPDATE signaux SET etat = 'a_remettre', clos_le = NULL, prochain_le = ?", q.heure + HEURE_MS);
    const { rang: lu } = (await q.appeler("/v1/equipe/signaux")).corps;
    await q.appeler("/v1/equipe/signaux", { depuis: lu });
    expect((await etats(q)).map((x) => `${x.genre} ${x.etat}`)).toEqual(["stop_pose lu", "export_commence a_remettre", "personne_effacee a_remettre"]);
    expect((await q.appeler("/v1/equipe/signaux")).corps.signaux.map((x: Json) => x.genre)).toEqual(["stop_pose", "export_commence", "personne_effacee"]);
    const avant = (await q.remis()).length;
    await q.passer(HEURE_MS);
    expect((await q.remis()).slice(avant).map((x) => x.genre)).toEqual(["export_commence", "personne_effacee"]);
  });

  it("un message arrivé pendant la remise du précédent, ou entre sa lecture et son accusé, garde un signal en attente", async () => {
    const q = await equipe();
    const { personne, conversation } = await servi(q);
    await q.appeler("/v1/equipe/prendre", { conversation, auteur: "camille" });
    await q.relais({ remises: [{ remis: true, porte: "en-route" }, { refus: "delai" }] });
    await q.ecrire("Un", personne);
    const passage = q.passer(0);
    await expect.poll(async () => (await q.remis()).length).toBe(1);
    await q.ecrire("Deux", personne);
    await ouvrirPorteRelais("en-route");
    await passage;
    expect((await q.remis()).map((x) => [x.genre, x.rang.numero, x.message.numero])).toEqual([["message_recu", 1, 4], ["message_recu", 2, 4]]);
    expect(await q.sql("SELECT id, etat, essais FROM signaux")).toEqual([{ id: 2, etat: "a_remettre", essais: 1 }]);

    const { rang: lu } = (await q.appeler("/v1/equipe/signaux")).corps;
    await q.ecrire("Trois", personne);
    // Le neuf garde les essais et l'heure de celui qu'il remplace : un serveur muet n'est pas rappelé à chaque message.
    expect(await q.sql("SELECT id, essais, prochain_le FROM signaux WHERE etat = 'a_remettre'")).toEqual([{ id: 3, essais: 1, prochain_le: q.heure + 30 * SECONDE }]);
    expect((await q.appeler("/v1/equipe/signaux", { depuis: lu })).corps.signaux).toMatchObject([{ genre: "message_recu", rang: rang(3) }]);
  });

  it("une liste de gestes qui change encore : un seul signal en attente par rôle, le dernier", async () => {
    const q = await equipe({ roles: { visiteur: ["lire_horaires", "lire_prix"] } });
    await q.i.couper();
    await q.i.relancer();
    await q.relais({ remises: { refus: "injoignable" }, gestes: [PRIX] });
    await q.accorder((await q.relever()).corps.attente, ["lire_prix"]);
    await q.relais({ gestes: [HORAIRES, PRIX] });
    await q.relever();
    await q.relais({ gestes: [{ ...PRIX, description: "Read a price." }] });
    const { corps } = await q.relever();
    const { signaux } = (await q.appeler("/v1/equipe/signaux")).corps;
    expect(signaux).toMatchObject([{ genre: "gestes_changes", rang: rang(2), personne: null, details: { role: "visiteur", empreinte: corps.attente, ajouts: false } }]);
  });
});

describe("une main à prendre que personne ne reçoit", () => {
  const sortants = (q: Equipe) => q.sql("SELECT regle FROM messages WHERE sens = 'sortant' ORDER BY id");
  async function oubliee(config = {}) {
    const q = await equipe({ textes: AVEC_REPLI, ...config });
    await q.relais({ remises: { refus: "injoignable" } });
    const r = await aRepondre(q);
    return { q, ...r, jusqua: q.heure + 2 * HEURE_MS };
  }

  it("au bout du délai, l'alerte et le texte de l'entreprise, une seule fois, à l'heure", async () => {
    const { q, personne, jusqua } = await oubliee();
    await suivre(q, jusqua - 1);
    expect([await q.sql("SELECT alerte_le FROM signaux"), await q.compteur("main_non_prise")]).toEqual([[{ alerte_le: null }], 0]);
    expect(await q.i.essaiAlarme()).toBe(jusqua);
    await q.passer(1);
    expect([await q.sql("SELECT alerte_le FROM signaux"), await q.compteur("main_non_prise")]).toEqual([[{ alerte_le: jusqua }], 1]);
    await suivre(q, jusqua + 5 * HEURE_MS);
    expect([await q.lus(personne), await q.compteur("main_non_prise")]).toEqual([[TEXTES.mention, TEXTES.alerte, REPLI], 1]);
    expect((await q.sql("SELECT etat FROM conversations"))[0].etat).toBe("a_repondre");
  });

  it("son alerte est une ligne du journal, et aucune ligne ne nomme la personne ni ne cite un texte", async () => {
    const { q, personne, jusqua } = await oubliee();
    await q.passer(jusqua - q.heure);
    await q.passer(0);
    const { passerelle } = await empreintesDe(q.e, q.id);
    const lignes = await q.i.essaiJournal(passerelle);
    expect(lignes.filter((l) => l.includes("alerte")).map((l) => JSON.parse(l))).toEqual([{ entreprises: "main-non-prise", entreprise: passerelle, alerte: 1 }]);
    expect(lignes.filter((l) => l.includes("signal-non-remis")).length).toBeGreaterThan(0);
    expect(lignes.filter((l) => [personne, q.id, ADRESSE, "urgence", REPLI].some((x) => l.includes(x)))).toEqual([]);
  });

  it("la mention passe devant si elle est due", async () => {
    const q = await equipe();
    await q.relais({ remises: { refus: "injoignable" } });
    await q.i.couper();
    const { personne } = await q.ecrire("Bonjour");
    await q.i.relancer();
    await q.passer(2 * HEURE_MS);
    await q.passer(0);
    expect([await q.lus(personne), (await q.sql("SELECT mention_due FROM conversations"))[0].mention_due]).toEqual([[TEXTES.mention, REPLI], 0]);
  });

  it("sans texte de repli, l'alerte seule", async () => {
    const { q, jusqua } = await oubliee({ textes: TEXTES });
    await q.passer(jusqua - q.heure);
    await q.passer(0);
    expect([await q.compteur("main_non_prise"), await sortants(q)]).toEqual([1, [{ regle: "mention" }, { regle: "alerte" }]]);
  });

  it("prise par un humain, elle est lue : ni alerte, ni texte, ni nouvel envoi, même rendue, ou rendue sans être prise ; la personne bloquée, l'alerte seule", async () => {
    for (const geste of ["prendre", "bloquer", "rendre", "rendre sans prendre"] as const) {
      const { q, personne, conversation, jusqua } = await oubliee();
      if (geste === "prendre" || geste === "rendre") await q.appeler("/v1/equipe/prendre", { conversation, auteur: "camille" });
      if (geste.startsWith("rendre")) await q.appeler("/v1/equipe/rendre", { conversation, auteur: "camille" });
      if (geste === "bloquer") await q.appeler("/v1/equipe/bloquer", {}, { personne });
      const avant = (await q.remis()).length;
      await q.passer(jusqua - q.heure);
      await q.passer(0);
      expect([await q.compteur("main_non_prise"), (await sortants(q)).length], geste).toEqual([geste === "bloquer" ? 1 : 0, 2]);
      expect([(await etats(q))[0].etat, (await q.remis()).length - avant], geste).toEqual(geste === "bloquer" ? ["a_remettre", 1] : ["lu", 0]);
    }
  });

  it("répondre, qui prend la main, la clôt aussi ; celle d'une autre conversation attend toujours", async () => {
    const { q, conversation } = await oubliee();
    await aRepondre(q);
    await q.appeler("/v1/equipe/repondre", { conversation, auteur: "camille", texte: "Bonjour", cle: cle() });
    expect((await etats(q)).map((x) => x.etat)).toEqual(["lu", "a_remettre"]);
  });

  it("quand la remise tombe en panne, l'alerte et le texte partent quand même, une seule fois", async () => {
    for (const repousse of [true, false]) {
      const q = await equipe({ textes: AVEC_REPLI });
      await q.sql("UPDATE cles_echange SET secret_c = 'abîmé' WHERE sens = 'emis'");
      // Le signal qui ne se repousse pas non plus n'y change rien.
      if (!repousse) await q.sql("CREATE TRIGGER panne_signaux BEFORE UPDATE OF prochain_le ON signaux BEGIN SELECT RAISE(ABORT, 'panne'); END");
      const { personne } = await aRepondre(q);
      const jusqua = q.heure + 2 * HEURE_MS;
      await suivre(q, jusqua - 1);
      expect(await q.compteur("main_non_prise"), String(repousse)).toBe(0);
      await suivre(q, jusqua + 5 * HEURE_MS, 1000);
      expect([await q.compteur("main_non_prise"), await q.lus(personne), await q.remis(), await etats(q)], String(repousse)).toEqual([1, [TEXTES.mention, TEXTES.alerte, REPLI], [], [{ genre: "main_a_prendre", etat: "a_remettre", essais: 0 }]]);
    }
  });

  it("l'alerte et la remise en panne ensemble se notent toutes deux", async () => {
    const q = await equipe({ textes: AVEC_REPLI });
    await q.sql("UPDATE cles_echange SET secret_c = 'abîmé' WHERE sens = 'emis'");
    await aRepondre(q);
    await q.sql("CREATE TRIGGER panne_alerte BEFORE UPDATE OF alerte_le ON signaux BEGIN SELECT RAISE(ABORT, 'panne'); END");
    await q.passer(2 * HEURE_MS);
    const { passerelle } = await empreintesDe(q.e, q.id);
    const lignes = (await q.i.essaiJournal(passerelle)).map((l) => JSON.parse(l).entreprises);
    expect(lignes.slice(-2)).toEqual(["remise-en-panne", "alerte-en-panne"]);
    expect(await q.i.essaiAlarme()).toBeGreaterThanOrEqual(q.heure + 30 * SECONDE);
  });

  it("coupée pendant que l'alerte se chiffre : rien ne s'écrit, et elle part après la relance", async () => {
    const { q, personne, jusqua } = await oubliee();
    const suivant = (await q.sql("SELECT MAX(id) + 1 AS id FROM messages"))[0].id;
    await q.i.essaiAuChiffrement(`messages:${suivant}:texte`, [["UPDATE reglages SET valeur = '1' WHERE cle = 'coupe'"]]);
    await q.passer(jusqua - q.heure);
    expect([await q.sql("SELECT alerte_le FROM signaux"), await q.compteur("main_non_prise"), (await sortants(q)).length]).toEqual([[{ alerte_le: null }], 0, 2]);
    await q.i.relancer();
    await suivre(q, q.heure + HEURE_MS + SECONDE);
    expect([await q.compteur("main_non_prise"), await q.lus(personne)]).toEqual([1, [TEXTES.mention, TEXTES.alerte, REPLI]]);
  });

  it("une alerte en panne n'arrête pas les suivantes ; notée, elle revient plus tard, sans tourner à vide", async () => {
    const { q, jusqua } = await oubliee();
    await aRepondre(q);
    await q.sql("CREATE TRIGGER panne_alerte BEFORE UPDATE OF alerte_le ON signaux WHEN OLD.id = 1 BEGIN SELECT RAISE(ABORT, 'panne'); END");
    await q.passer(jusqua + 3 * SECONDE - q.heure);
    await q.passer(0);
    const alertes = async () => (await q.sql("SELECT alerte_le IS NOT NULL AS dite FROM signaux ORDER BY id")).map((x) => x.dite);
    expect([await alertes(), await q.compteur("main_non_prise")]).toEqual([[0, 1], 1]);
    const { passerelle } = await empreintesDe(q.e, q.id);
    const lignes = (await q.i.essaiJournal(passerelle)).filter((l) => l.includes("alerte-en-panne"));
    expect(lignes.map((l) => JSON.parse(l))).toEqual([{ entreprises: "alerte-en-panne", entreprise: passerelle, erreur: "Error" }]);
    expect(await q.i.essaiAlarme()).toBeGreaterThanOrEqual(q.heure + 30 * SECONDE);
    await q.sql("DROP TRIGGER panne_alerte");
    await suivre(q, q.heure + HEURE_MS);
    expect([await alertes(), await q.compteur("main_non_prise")]).toEqual([[1, 1], 2]);
  });

  it("remise ou lue avant l'heure : ni alerte ni texte", async () => {
    for (const lue of [true, false]) {
      const { q, jusqua } = await oubliee();
      if (lue) await q.appeler("/v1/equipe/signaux", { depuis: (await q.appeler("/v1/equipe/signaux")).corps.rang });
      else await q.relais({ remises: null });
      await q.passer(jusqua - q.heure);
      await q.passer(HEURE_MS);
      expect([await q.compteur("main_non_prise"), (await sortants(q)).length], String(lue)).toEqual([0, 2]);
    }
  });

  it("passée deux fois, la conversation ne reçoit le texte que pour son passage en cours", async () => {
    const { q, personne, conversation, jusqua } = await oubliee();
    await q.passer(MINUTE);
    await q.appeler("/v1/equipe/rendre", { conversation, auteur: "camille" });
    // Rendre a clos le premier signal. Remis en attente, il ne vaut toujours pas pour le second passage.
    await q.sql("UPDATE signaux SET etat = 'a_remettre', prochain_le = ?, clos_le = NULL WHERE id = 1", q.heure);
    await q.ecrire("urgence", personne);
    await q.passer();
    await q.passer(jusqua - q.heure);
    await q.passer(0);
    expect([await q.compteur("main_non_prise"), (await sortants(q)).filter((x) => x.regle === "repli").length]).toEqual([1, 0]);
    await q.passer(2 * MINUTE);
    await q.passer(0);
    expect([await q.compteur("main_non_prise"), (await sortants(q)).filter((x) => x.regle === "repli").length]).toEqual([2, 1]);
  });
});
