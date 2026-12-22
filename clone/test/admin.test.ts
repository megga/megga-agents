// La console de MEGGA côté Clones (lot C1.6) : des totaux et la fiche d'un titulaire, en nombres seulement, à la clé
// d'administration seule ; couper un clone (le titulaire ne peut pas le relancer, il est prévenu), puis le relancer.

import { env, runDurableObjectAlarm, runInDurableObject, SELF } from "cloudflare:test";
import { instanceDe } from "../src/porte/instances";
import { describe, expect, it } from "vitest";

const ADMIN = "admin-essai";
type Json = Record<string, any>;

async function appel(chemin: string, o: { jeton?: string; corps?: unknown } = {}) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: o.corps === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(o.jeton ? { authorization: `Bearer ${o.jeton}` } : {}) },
    body: o.corps === undefined ? undefined : JSON.stringify(o.corps),
  });
  return { statut: r.status, corps: (await r.json()) as Json };
}
const inscrire = async (courriel: string, pays = "FR") =>
  (await appel("/inscription", { corps: { courriel, prenom: "Camille", pays, consentements: { traitement: true, comptes: true } } })).corps;

describe("la console de MEGGA côté Clones", () => {
  it("à la clé d'administration seule : ni sans clé, ni avec le jeton de la console des titulaires", async () => {
    for (const jeton of [undefined, "mauvais", "jeton-de-la-console-des-essais-32-caracteres-au-moins"]) {
      expect((await appel("/interne/admin/totaux", { jeton })).statut).toBe(401);
      expect((await appel("/interne/admin/couper", { jeton, corps: { titulaire: "t_x" } })).statut).toBe(401);
    }
  });

  it("les totaux : par zone, pays et offre ; inscrits et actifs du jour ; jamais un identifiant ni un nom", async () => {
    const a = await inscrire("adm1@exemple.fr", "FR");
    await inscrire("adm2@exemple.de", "DE");
    await appel("/moi", { jeton: a.jeton }); // une visite : actif du jour
    const t = (await appel("/interne/admin/totaux", { jeton: ADMIN })).corps;
    expect(t).toMatchObject({ titulaires: 2, inscrits_jour: 2, inscrits_7j: 2, actifs_jour: 1, actifs_7j: 1, coupes: 0, par_zone: {}, par_pays: {}, par_offre: { free: 2 } });
    expect(JSON.stringify(t)).not.toMatch(/t_|Camille|@/);
    expect([t.par_offre, t.par_pays]).toEqual([{ free: 2 }, {}]);
  });

  it("la fiche : par identifiant opaque, des nombres et l'état ; jamais le portrait ni le journal", async () => {
    const a = await inscrire("adm3@exemple.fr");
    await appel("/messages", { jeton: a.jeton, corps: { texte: "Mon associé s'appelle Marc Dupont." } });
    const f = (await appel(`/interne/admin/titulaire?id=${a.titulaire}`, { jeton: ADMIN })).corps;
    expect(f).toMatchObject({ titulaire: a.titulaire, zone: "europe", pays: "FR", offre: "free", coupe: false });
    expect(f.releve.offre).toBe("free");
    expect(JSON.stringify(f)).not.toMatch(/Marc|Dupont|Camille|@|associé/);
    expect((await appel("/interne/admin/titulaire?id=t_inconnu", { jeton: ADMIN })).statut).toBe(404);
  });

  it("couper : le clone passe en pause, le titulaire est prévenu et ne peut pas le relancer ; MEGGA le relance", async () => {
    const a = await inscrire("adm4@exemple.fr");
    expect((await appel("/interne/admin/couper", { jeton: ADMIN, corps: { titulaire: a.titulaire } })).corps).toEqual({ coupe: true });
    expect((await appel("/moi", { jeton: a.jeton })).corps).toMatchObject({ pause: true, coupe: true });
    const relance = await appel("/pause", { jeton: a.jeton, corps: { pause: false } });
    expect(relance.statut).toBe(400);
    expect((await appel("/moi", { jeton: a.jeton })).corps.pause).toBe(true);
    expect(((await appel("/notifications", { jeton: a.jeton })).corps as unknown as Json[]).map((n) => n.texte)).toContain("MEGGA a mis votre clone en pause.");
    expect((await appel("/interne/admin/totaux", { jeton: ADMIN })).corps.coupes).toBeGreaterThanOrEqual(1);

    expect((await appel("/interne/admin/relancer", { jeton: ADMIN, corps: { titulaire: a.titulaire } })).corps).toEqual({ coupe: false });
    expect((await appel("/moi", { jeton: a.jeton })).corps).toMatchObject({ pause: false, coupe: false });
    expect(((await appel("/notifications", { jeton: a.jeton })).corps as unknown as Json[]).map((n) => n.texte)).toContain("MEGGA a relancé votre clone.");
    expect((await appel("/interne/admin/couper", { jeton: ADMIN, corps: { titulaire: "t_inconnu" } })).statut).toBe(404);
    expect((await appel("/interne/admin/couper", { jeton: ADMIN, corps: {} })).statut).toBe(400);
  });

  it("coupé : plus aucun modèle appelé, aucune proposition validée ; couper deux fois ne prévient qu'une fois", async () => {
    const a = await inscrire("adm5@exemple.fr");
    const stub = await instanceDe(env, a.titulaire, "europe");
    // Une proposition en attente (comme après une demande d'envoi).
    await runInDurableObject(stub, async (_o, etat) => {
      etat.storage.sql.exec("INSERT INTO a_valider (tache, domaine, genre, outil, entree_c, raison, cree_le, expire_le) VALUES ('t', 'mails', 'envoyer', 'envoyer_mail', 'x', 'r', ?, ?)", Date.now(), Date.now() + 3600_000);
      // (entree_c n'est pas chiffré ici : le refus de la coupure passe avant toute lecture.)
    });
    await appel("/interne/admin/couper", { jeton: ADMIN, corps: { titulaire: a.titulaire } });
    await appel("/interne/admin/couper", { jeton: ADMIN, corps: { titulaire: a.titulaire } });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const m = await appel("/messages", { jeton: a.jeton, corps: { texte: "Réponds à Julie." } });
    expect(m.corps.reponse).toBe("Votre clone est en pause.");
    expect(await (await env.FAUX.fetch("https://x/__journal")).json()).toEqual([]);
    const oui = await appel("/a-valider/1", { jeton: a.jeton, corps: { decision: "oui" } });
    expect([oui.statut, oui.corps.erreur]).toEqual([400, "clone coupé par MEGGA : rien ne part"]);
    const n = ((await appel("/notifications", { jeton: a.jeton })).corps as unknown as Json[]).filter((x) => x.texte === "MEGGA a mis votre clone en pause.");
    expect(n).toHaveLength(1);
  });

  it("la relance rend au titulaire la pause qu'il avait mise ; la fiche suit l'instance", async () => {
    const a = await inscrire("adm6@exemple.fr");
    await appel("/pause", { jeton: a.jeton, corps: { pause: true } });
    await appel("/interne/admin/couper", { jeton: ADMIN, corps: { titulaire: a.titulaire } });
    expect((await appel(`/interne/admin/titulaire?id=${a.titulaire}`, { jeton: ADMIN })).corps.coupe).toBe(true);
    await appel("/interne/admin/relancer", { jeton: ADMIN, corps: { titulaire: a.titulaire } });
    expect((await appel("/moi", { jeton: a.jeton })).corps).toMatchObject({ pause: true, coupe: false });
    expect((await appel(`/interne/admin/titulaire?id=${a.titulaire}`, { jeton: ADMIN })).corps.coupe).toBe(false);
  });

  it("la dernière visite n'est écrite qu'une fois par jour", async () => {
    const a = await inscrire("adm7@exemple.fr");
    await appel("/moi", { jeton: a.jeton });
    await env.ANNUAIRE.prepare("UPDATE titulaires SET vu_le = vu_le + 1 WHERE id = ?").bind(a.titulaire).run();
    const avant = await env.ANNUAIRE.prepare("SELECT vu_le FROM titulaires WHERE id = ?").bind(a.titulaire).first("vu_le");
    await appel("/moi", { jeton: a.jeton });
    expect(await env.ANNUAIRE.prepare("SELECT vu_le FROM titulaires WHERE id = ?").bind(a.titulaire).first("vu_le")).toBe(avant);
  });

  it("une pause mise pendant la coupure est celle que la relance rend", async () => {
    const a = await inscrire("adm8@exemple.fr");
    await appel("/interne/admin/couper", { jeton: ADMIN, corps: { titulaire: a.titulaire } });
    await appel("/pause", { jeton: a.jeton, corps: { pause: true } });
    await appel("/interne/admin/relancer", { jeton: ADMIN, corps: { titulaire: a.titulaire } });
    expect((await appel("/moi", { jeton: a.jeton })).corps).toMatchObject({ pause: true, coupe: false });
  });

  it("coupé : le point du jour est mis de côté sans réveil ; à la relance, lui seul reprend", async () => {
    const a = await inscrire("adm9@exemple.fr");
    const stub = await instanceDe(env, a.titulaire, "europe");
    const lire = () =>
      runInDurableObject(stub, async (_o, etat) => etat.storage.sql.exec("SELECT genre, quand, donnees FROM echeances ORDER BY id").toArray() as { genre: string; quand: number; donnees: string }[]);
    await appel("/interne/admin/couper", { jeton: ADMIN, corps: { titulaire: a.titulaire } });
    await runInDurableObject(stub, async (_o, etat) => {
      etat.storage.sql.exec("UPDATE echeances SET quand = ? WHERE genre = 'point_du_jour'", Date.now() - 1000);
      etat.storage.sql.exec("INSERT INTO echeances (genre, quand, donnees) VALUES ('point_du_jour', ?, '{}')", Date.now() + 1800_000); // pas encore dû
    });
    await runDurableObjectAlarm(stub);
    const mis = await lire();
    expect(mis.filter((e) => JSON.parse(e.donnees).coupee === 1)).toHaveLength(1);
    expect(mis.find((e) => JSON.parse(e.donnees).coupee === 1)!.quand).toBeGreaterThan(Date.now() + 300 * 86_400_000);
    expect(((await appel("/notifications", { jeton: a.jeton })).corps as unknown as Json[]).filter((n) => /Depuis hier/.test(n.texte))).toHaveLength(0);
    await appel("/interne/admin/relancer", { jeton: ADMIN, corps: { titulaire: a.titulaire } });
    const repris = await lire();
    expect(repris.filter((e) => JSON.parse(e.donnees).coupee === 1)).toHaveLength(0);
    // Celui qui n'était pas mis de côté garde son heure. L'alarme pose aussi la nuit, qui passe même coupé (mesures.ts).
    expect(repris.filter((e) => e.genre === "point_du_jour" && e.quand > Date.now() + 1000_000)).toHaveLength(1);
    expect(mis.filter((e) => e.genre === "mesures")).toHaveLength(1);
  });
});

describe("l'argent d'un titulaire pour l'équipe, paiement coupé (lot 3 de l'audit, 3.6)", () => {
  it("à la clé d'administration seule ; la jauge se lit, sans facture ni Stripe ; rembourser et le portail sont fermés", async () => {
    const a = await inscrire("adm-argent1@exemple.fr");
    for (const jeton of [undefined, "jeton-de-la-console-des-essais-32-caracteres-au-moins"]) {
      expect((await appel(`/interne/admin/argent?id=${a.titulaire}`, { jeton })).statut).toBe(401);
      expect((await appel("/interne/admin/credits", { jeton, corps: { titulaire: a.titulaire, credits: 50, cle: `don-${crypto.randomUUID()}` } })).statut).toBe(401);
    }
    const r = (await appel(`/interne/admin/argent?id=${a.titulaire}`, { jeton: ADMIN })).corps;
    expect(r).toMatchObject({ titulaire: a.titulaire, paiement: "coupe", stripe: false, factures: [], abonnement: { etat: "ancien" } });
    expect(r.abonnement.credits).toMatchObject({ offerts: 0, utilises: 0 });
    expect(JSON.stringify(r)).not.toMatch(/Camille|@/);
    expect((await appel("/interne/admin/argent?id=t_inconnu", { jeton: ADMIN })).statut).toBe(404);
    const remb = await appel("/interne/admin/rembourser", { jeton: ADMIN, corps: { titulaire: a.titulaire, facture: "in_x", montant: 100, motif: "Rétractation", cle: `remb-${crypto.randomUUID()}` } });
    expect(remb.statut).toBe(409);
    expect((await appel("/interne/admin/portail", { jeton: ADMIN, corps: { titulaire: a.titulaire } })).statut).toBe(409);
  });

  it("la grille des clones, de commun/offres.ts", async () => {
    expect((await appel("/interne/admin/grille")).statut).toBe(401);
    expect((await appel("/interne/admin/grille", { jeton: ADMIN })).corps).toEqual({
      prix: { plus: { mois: 2000, an: 19900 }, pro: { mois: 10000, an: 99000 }, ultra: { mois: 20000, an: 199000 } },
      credits: { plus: 400, pro: 2000, ultra: 4500 },
      essai: { jours: 14, credits: 50 },
      prixCredit: { plus: 60, pro: 55, ultra: 50 },
      paquets: [100, 500, 1000],
    });
  });

  it("une offre « aucune » (née en paiement ouvert, le paiement recoupé) : la clôture compte ses 25 crédits gratuits, les offerts restent", async () => {
    const a = await inscrire("adm-argent3@exemple.fr");
    const stub = await instanceDe(env, a.titulaire, "europe");
    await runInDurableObject(stub, async (_i, etat) => {
      etat.storage.sql.exec("UPDATE reglages SET valeur = 'aucune' WHERE cle = 'offre'");
    });
    await appel("/interne/admin/credits", { jeton: ADMIN, corps: { titulaire: a.titulaire, credits: 100, cle: `don-${crypto.randomUUID()}` } });
    await runInDurableObject(stub, async (_i, etat) => {
      etat.storage.sql.exec("INSERT INTO reglages (cle, valeur) VALUES ('credits_utilises', '25') ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur");
      etat.storage.sql.exec("UPDATE reglages SET valeur = '2000-01' WHERE cle = 'periode'");
    });
    expect((await appel(`/interne/admin/argent?id=${a.titulaire}`, { jeton: ADMIN })).corps.abonnement.credits.offerts).toBe(100);
  });

  it("offrir des crédits : 50, 100 ou 500, une fois par clé, qui ne périment pas ; un clone à court reprend", async () => {
    const a = await inscrire("adm-argent2@exemple.fr");
    const cle = `don-${crypto.randomUUID()}`;
    expect((await appel("/interne/admin/credits", { jeton: ADMIN, corps: { titulaire: a.titulaire, credits: 70, cle } })).statut).toBe(400);
    expect((await appel("/interne/admin/credits", { jeton: ADMIN, corps: { titulaire: a.titulaire, credits: 100 } })).corps).toMatchObject({ champ: "cle" });
    expect((await appel("/interne/admin/credits", { jeton: ADMIN, corps: { titulaire: "t_inconnu", credits: 100, cle } })).statut).toBe(404);
    const avant = (await appel(`/interne/admin/argent?id=${a.titulaire}`, { jeton: ADMIN })).corps.abonnement.credits;
    const r = await appel("/interne/admin/credits", { jeton: ADMIN, corps: { titulaire: a.titulaire, credits: 100, cle } });
    expect(r.statut).toBe(200);
    expect(r.corps).toMatchObject({ nouveau: true, credits: { offerts: 100, reste: avant.reste + 100 } });
    // Rejoué (un double clic, une réponse perdue) : rien de plus.
    const encore = await appel("/interne/admin/credits", { jeton: ADMIN, corps: { titulaire: a.titulaire, credits: 100, cle } });
    expect(encore.corps).toMatchObject({ nouveau: false, credits: { offerts: 100 } });
    // Une autre fenêtre, une autre clé : un autre don.
    await appel("/interne/admin/credits", { jeton: ADMIN, corps: { titulaire: a.titulaire, credits: 50, cle: `don-${crypto.randomUUID()}` } });
    const releve = (await appel(`/interne/admin/titulaire?id=${a.titulaire}`, { jeton: ADMIN })).corps.releve;
    expect(releve).toMatchObject({ offerts: 150, credits_offerts_equipe: 150 });
    // La nouvelle période (le mois suivant, paiement coupé) garde les offerts qui n'ont pas été pris.
    await runInDurableObject(await instanceDe(env, a.titulaire, "europe"), async (_i, etat) => {
      etat.storage.sql.exec("UPDATE reglages SET valeur = '2000-01' WHERE cle = 'periode'");
    });
    expect((await appel(`/interne/admin/argent?id=${a.titulaire}`, { jeton: ADMIN })).corps.abonnement.credits.offerts).toBe(150);
  });
});

