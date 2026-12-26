// Le parrainage des titulaires (docs/parrainage.md, « Les essais / Clone ») : la naissance avec un code bon, inconnu,
// suspendu ; l'autoparrainage ; la récompense au premier paiement d'une offre et pas d'une recharge ; l'événement relivré ;
// la remise reprise après un échec ; le plafond ; le même client Stripe ; la jauge et les crédits offerts d'un mois à
// l'autre ; l'effacement ; les routes d'administration.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { PARRAINAGE } from "../commun/offres";
import { lireCode, paiementReel } from "../src/porte/parrainage";
import { instanceDe } from "../src/porte/instances";
import { hmac } from "../src/titulaire/chiffrement";

type Json = Record<string, any>;
const ADMIN = "admin-essai";
const CONSOLE = "jeton-de-la-console-des-essais-32-caracteres-au-moins";

async function appel(chemin: string, o: { jeton?: string; corps?: unknown; methode?: string; entetes?: Record<string, string> } = {}) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: o.methode ?? (o.corps === undefined ? "GET" : "POST"),
    headers: { "content-type": "application/json", ...(o.jeton ? { authorization: `Bearer ${o.jeton}` } : {}), ...o.entetes },
    body: o.corps === undefined ? undefined : typeof o.corps === "string" ? o.corps : JSON.stringify(o.corps),
  });
  return { statut: r.status, corps: (await r.json()) as Json };
}

const inscrire = async (courriel: string, extra: Json = {}) =>
  (await appel("/inscription", { corps: { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true }, ...extra } })).corps;

async function stripe(evt: Json) {
  const corps = JSON.stringify({ livemode: true, ...(evt as object) });
  const t = Math.floor(Date.now() / 1000);
  return appel("/stripe", { corps, entetes: { "stripe-signature": `t=${t},v1=${await hmac("whsec_essai", `${t}.${corps}`)}` } });
}
const abonner = (titulaire: string, id: string, client = `cus_${titulaire}`, offre = "plus", extra: Json = {}) =>
  stripe({ id, type: "checkout.session.completed", data: { object: { customer: client, payment_status: "paid", amount_total: 900, metadata: { titulaire, offre }, ...extra } } });

const courriels = async (): Promise<Json[]> => (await (await env.FAUX.fetch("https://x/__courriels")).json()) as Json[];
const vers = async (a: string) => (await courriels()).filter((c) => c.a === a);
const notifications = async (jeton: string) => ((await appel("/notifications", { jeton })).corps as unknown as Json[]).map((n) => n.texte as string);
const moi = async (jeton: string) => (await appel("/moi", { jeton })).corps;
const ligne = (filleul: string) => env.ANNUAIRE.prepare("SELECT * FROM parrainages WHERE filleul = ?").bind(filleul).first<Json>();
const stub = (titulaire: string) => instanceDe(env, titulaire, "europe");

/** Un parrain et son code. */
async function parrain(courriel: string): Promise<{ titulaire: string; jeton: string; code: string }> {
  const p = await inscrire(courriel);
  const etat = (await appel("/parrainage", { jeton: p.jeton })).corps;
  return { titulaire: p.titulaire, jeton: p.jeton, code: etat.code };
}

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__courriels", { method: "DELETE" });
  await env.FAUX.fetch("https://x/__courriels", { method: "POST", body: JSON.stringify({ panne: false }) });
});

describe("le code", () => {
  it("lu sans casse ni blancs, 8 caractères de l'alphabet sans confusion ; mal formé, il sera ignoré", () => {
    expect(lireCode(" abcd2345 ")).toBe("ABCD2345");
    expect(lireCode(undefined)).toBeUndefined();
    expect(lireCode("  ")).toBeUndefined();
    for (const v of ["ABCD234", "ABCD23456", "ABCDI234", "ABCD0123", 12345678]) expect(lireCode(v)).toBeNull();
  });

  it("créé à la première demande, toujours le même ensuite ; le changer rend l'ancien sans valeur", async () => {
    const p = await parrain("code1@exemple.fr");
    expect(p.code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
    const e = (await appel("/parrainage", { jeton: p.jeton })).corps;
    expect(e).toEqual({
      code: p.code,
      lien_chemin: `/clone/inscription?parrain=${p.code}`,
      credits: { parrain: 100, filleul: 100 },
      plafond: 10,
      annee: { recompenses: 0, restants: 10 },
      inscrits: 0,
      recompenses: 0,
      suspendu: false,
    });
    expect((await appel("/parrainage", { jeton: p.jeton })).corps.code).toBe(p.code);
    // Sans session : rien.
    expect((await appel("/parrainage")).statut).toBe(401);

    const avant = await inscrire("code1-f1@exemple.fr", { parrain: p.code });
    expect(avant.parrainage).toBe("rattache");
    const nouveau = (await appel("/parrainage/code", { jeton: p.jeton, corps: {} })).corps;
    expect(nouveau.code).not.toBe(p.code);
    expect(nouveau.lien_chemin).toBe(`/clone/inscription?parrain=${nouveau.code}`);
    // L'ancien ne vaut plus ; le filleul déjà rattaché reste.
    expect((await inscrire("code1-f2@exemple.fr", { parrain: p.code })).parrainage).toBe("ignore");
    expect((await inscrire("code1-f3@exemple.fr", { parrain: nouveau.code.toLowerCase() })).parrainage).toBe("rattache");
    expect((await appel("/parrainage", { jeton: p.jeton })).corps.inscrits).toBe(2);
  });
});

describe("la naissance avec un code", () => {
  it("l'e-mail du parrain part dans le thème qu'il a choisi dans l'app : Graphite pour le sombre", async () => {
    const p = await parrain("theme-p@exemple.fr");
    expect((await appel("/reglages/theme", { jeton: p.jeton, methode: "PUT", corps: { theme: "sombre" } })).statut).toBe(200);
    await inscrire("theme-p-f@exemple.fr", { parrain: p.code });
    const [c] = await vers("theme-p@exemple.fr");
    expect(c.html).toContain('name="supported-color-schemes" content="dark only"');
    expect(c.html).toContain("#121416");
    expect(c.html).toContain("https://megga-ai.api-963.workers.dev/courriels/logo-bandeau.png");
    expect(c.html).not.toContain("-clair.png");
    expect(`${c.texte}${c.html}`).not.toMatch(/megga\.ch/);
  });

  it("un code bon : rattaché, le parrain prévenu (notification et courriel) sans le nom de personne", async () => {
    const p = await parrain("nai1@exemple.fr");
    const f = await inscrire("nai1-f@exemple.fr", { parrain: p.code, prenom: "Dominique" });
    expect(f.parrainage).toBe("rattache");
    expect(await ligne(f.titulaire)).toMatchObject({ parrain: p.titulaire, code: p.code, etat: "inscrit", verse_filleul: 0, verse_parrain: 0, paye_le: null });
    expect(await notifications(p.jeton)).toContain("Une personne s'est inscrite avec votre lien de parrainage. Vous recevrez 100 crédits quand elle s'abonnera.");
    const [c] = await vers("nai1@exemple.fr");
    expect(c).toMatchObject({ de: "parrainage@notifications.megga.ai", sujet: "Quelqu'un a rejoint MEGGA grâce à vous" });
    expect(c.texte).toContain("Vous recevrez 100\u00A0crédits quand elle s'abonnera.");
    expect(c.html).toContain("Quelqu&#39;un a rejoint MEGGA grâce à vous");
    // Le bouton mène à Parrainage ; le gabarit commun, dans le thème clair par défaut, sans les images de megga.ch.
    expect(c.html).toContain('href="https://app.megga.ai/clone/parrainage"');
    expect(c.html).toContain('name="supported-color-schemes" content="light only"');
    expect(`${c.texte}${c.html}`).not.toMatch(/megga\.ch/);
    expect(`${c.texte}${c.html}`).not.toMatch(/Dominique|nai1-f/);
    // Le filleul, lui, ne reçoit rien à l'inscription.
    expect(await vers("nai1-f@exemple.fr")).toHaveLength(0);
    // Pas de crédits à l'inscription.
    expect((await moi(p.jeton)).credits.offerts).toBe(0);
    // L'annuaire ne garde que des identifiants opaques.
    expect(JSON.stringify(await ligne(f.titulaire))).not.toMatch(/@|Camille|Dominique/);
  });

  it("un code inconnu, mal formé ou désactivé : ignoré, la naissance se fait quand même ; sans code, rien n'est dit", async () => {
    for (const [i, code] of ["ZZZZZZZZ", "pas-un-code", 42].entries()) {
      const f = await inscrire(`nai2-${i}@exemple.fr`, { parrain: code });
      expect(f.titulaire).toMatch(/^t_/);
      expect(f.parrainage).toBe("ignore");
      expect(await ligne(f.titulaire)).toBeNull();
    }
    const sans = await inscrire("nai2-sans@exemple.fr");
    expect(sans.titulaire).toMatch(/^t_/);
    expect(sans).not.toHaveProperty("parrainage");
  });

  it("un code suspendu par MEGGA : ignoré", async () => {
    const p = await parrain("nai3@exemple.fr");
    expect((await appel("/interne/admin/parrainages/code", { jeton: ADMIN, corps: { titulaire: p.titulaire, suspendu: true } })).corps).toEqual({ suspendu: true });
    const f = await inscrire("nai3-f@exemple.fr", { parrain: p.code });
    expect(f.parrainage).toBe("ignore");
    expect(await vers("nai3@exemple.fr")).toHaveLength(0);
  });

  it("par la console : rattaché ; la naissance rejouée ne rattache pas une seconde fois et ne prévient pas deux fois", async () => {
    const p = await parrain("nai4@exemple.fr");
    const corps = { courriel: "nai4-f@exemple.fr", prenom: "Ana", pays: "FR", consentements: { traitement: true, comptes: true }, parrain: p.code };
    const n = await appel("/interne/titulaires", { jeton: CONSOLE, corps });
    expect(n.statut).toBe(201);
    expect(n.corps.parrainage).toBe("rattache");
    const r = await appel("/interne/titulaires", { jeton: CONSOLE, corps });
    expect(r.corps).toMatchObject({ titulaire: n.corps.titulaire, deja: true, parrainage: "rattache" });
    expect(await vers("nai4@exemple.fr")).toHaveLength(1);
    expect((await env.ANNUAIRE.prepare("SELECT COUNT(*) AS n FROM parrainages WHERE parrain = ?").bind(p.titulaire).first<{ n: number }>())?.n).toBe(1);
  });

  it("l'autoparrainage : un titulaire ne peut pas se rattacher à son propre code, même en rejouant sa naissance", async () => {
    const corps = { courriel: "auto@exemple.fr", prenom: "Ana", pays: "FR", consentements: { traitement: true, comptes: true } };
    const n = (await appel("/interne/titulaires", { jeton: CONSOLE, corps })).corps;
    const jeton = (await appel("/interne/session", { jeton: CONSOLE, corps: { titulaire: n.titulaire } })).corps.jeton;
    const code = (await appel("/parrainage", { jeton })).corps.code;
    const r = (await appel("/interne/titulaires", { jeton: CONSOLE, corps: { ...corps, parrain: code } })).corps;
    expect(r).toMatchObject({ titulaire: n.titulaire, deja: true, parrainage: "ignore" });
    expect(await ligne(n.titulaire)).toBeNull();
  });
});

describe("la récompense", () => {
  it("pas à une recharge, pas à un essai gratuit ; au premier abonnement payé : 100 crédits chacun, qui ne périment pas", async () => {
    const p = await parrain("rec1@exemple.fr");
    const f = await inscrire("rec1-f@exemple.fr", { parrain: p.code });
    await env.FAUX.fetch("https://x/__courriels", { method: "DELETE" });

    // Une recharge, un essai gratuit, une facture à zéro, une résiliation : rien.
    expect((await stripe({ id: "evt_r1", type: "invoice.paid", data: { object: { customer: "cus_f", metadata: { titulaire: f.titulaire, recharge: "1" } } } })).statut).toBe(200);
    expect((await abonner(f.titulaire, "evt_r2", "cus_f", "plus", { payment_status: "no_payment_required", amount_total: 0 })).statut).toBe(200);
    expect((await stripe({ id: "evt_r3", type: "invoice.paid", data: { object: { customer: "cus_f", amount_paid: 0, metadata: { titulaire: f.titulaire, offre: "plus" } } } })).statut).toBe(200);
    expect((await stripe({ id: "evt_r4", type: "customer.subscription.deleted", data: { object: { metadata: { titulaire: f.titulaire, offre: "plus" } } } })).statut).toBe(200);
    expect((await ligne(f.titulaire))?.etat).toBe("inscrit");
    expect((await moi(f.jeton)).credits.offerts).toBe(0);
    expect(await courriels()).toHaveLength(0);

    // Le premier abonnement payé.
    expect((await abonner(f.titulaire, "evt_r5", "cus_f")).statut).toBe(200);
    const l = await ligne(f.titulaire);
    expect(l).toMatchObject({ etat: "recompense", verse_filleul: 1, verse_parrain: 1, motif: null });
    expect(l?.paye_le).toBeGreaterThan(0);
    const cf = (await moi(f.jeton)).credits;
    expect(cf).toMatchObject({ inclus: 400, recharges: 100, offerts: 100, reste: 600 });
    expect((await moi(p.jeton)).credits).toMatchObject({ inclus: 25, offerts: 100, reste: 125 });

    expect(await notifications(f.jeton)).toContain("Merci pour votre abonnement : 100 crédits offerts sont ajoutés à votre compte. Ils ne périment pas.");
    expect(await notifications(p.jeton)).toContain("Votre parrainage vous rapporte 100 crédits : la personne que vous avez invitée s'est abonnée.");
    const [cf1] = await vers("rec1-f@exemple.fr");
    expect(cf1.sujet).toBe("100\u00A0crédits offerts pour votre premier abonnement");
    expect(cf1.texte).toMatch(/ne périment pas/);
    // « Ouvrir MEGGA » mène au logiciel, « Parrainer à mon tour » à Parrainage.
    expect(cf1.html).toContain('href="https://app.megga.ai/clone"');
    expect(cf1.html).toContain('href="https://app.megga.ai/clone/parrainage"');
    const [cp1] = await vers("rec1@exemple.fr");
    expect(cp1.sujet).toBe("Votre parrainage vous rapporte 100\u00A0crédits");
    expect(cp1.texte).toContain("1 sur 10 cette année");

    const e = (await appel("/parrainage", { jeton: p.jeton })).corps;
    expect(e).toMatchObject({ inscrits: 1, recompenses: 1, annee: { recompenses: 1, restants: 9 } });
  });

  it("l'événement relivré, puis les paiements des mois suivants : rien de plus", async () => {
    const p = await parrain("rec2@exemple.fr");
    const f = await inscrire("rec2-f@exemple.fr", { parrain: p.code });
    for (let i = 0; i < 3; i++) expect((await abonner(f.titulaire, "evt_rel", "cus_rel")).statut).toBe(200);
    expect((await stripe({ id: "evt_rel2", type: "invoice.paid", data: { object: { customer: "cus_rel", amount_paid: 900, metadata: { titulaire: f.titulaire, offre: "plus" } } } })).statut).toBe(200);
    expect((await moi(f.jeton)).credits.offerts).toBe(100);
    expect((await moi(p.jeton)).credits.offerts).toBe(100);
    expect(await vers("rec2-f@exemple.fr")).toHaveLength(1);
    // Le courriel d'inscription, puis celui de la récompense.
    expect(await vers("rec2@exemple.fr")).toHaveLength(2);
    // Même rejoué directement, un don déjà fait ne compte plus.
    expect(await (await stub(f.titulaire)).offrirCredits(`parrainage:${f.titulaire}:filleul`, 100, "filleul")).toBe(false);
    expect((await moi(f.jeton)).credits.offerts).toBe(100);
  });

  it("la remise reprise après un échec : le webhook rend 503, Stripe relivre, seul le don manquant est fait", async () => {
    const p = await parrain("rec3@exemple.fr");
    const f = await inscrire("rec3-f@exemple.fr", { parrain: p.code });
    // L'instance du parrain ne répond plus (comme une instance injoignable).
    let titulaire = "";
    await runInDurableObject(await stub(p.titulaire), (_i, state: DurableObjectState) => {
      titulaire = String(state.storage.sql.exec("SELECT valeur FROM reglages WHERE cle = 'titulaire'").one().valeur);
      state.storage.sql.exec("DELETE FROM reglages WHERE cle = 'titulaire'");
    });
    expect((await abonner(f.titulaire, "evt_ech", "cus_ech")).statut).toBe(503);
    expect(await ligne(f.titulaire)).toMatchObject({ etat: "recompense", verse_filleul: 1, verse_parrain: 0 });
    await runInDurableObject(await stub(p.titulaire), (_i, state: DurableObjectState) => {
      state.storage.sql.exec("INSERT INTO reglages (cle, valeur) VALUES ('titulaire', ?)", titulaire);
    });
    // Stripe relivre le même événement : le parrain reçoit ses crédits, le filleul rien de plus.
    expect((await abonner(f.titulaire, "evt_ech", "cus_ech")).statut).toBe(200);
    expect(await ligne(f.titulaire)).toMatchObject({ etat: "recompense", verse_filleul: 1, verse_parrain: 1 });
    expect((await moi(f.jeton)).credits.offerts).toBe(100);
    expect((await moi(p.jeton)).credits.offerts).toBe(100);
  });

  it("un courriel en échec n'empêche rien : les crédits et la notification sont là", async () => {
    const p = await parrain("rec4@exemple.fr");
    const f = await inscrire("rec4-f@exemple.fr", { parrain: p.code });
    await env.FAUX.fetch("https://x/__courriels", { method: "POST", body: JSON.stringify({ panne: true }) });
    expect((await abonner(f.titulaire, "evt_pan", "cus_pan")).statut).toBe(200);
    expect((await moi(f.jeton)).credits.offerts).toBe(100);
    expect((await moi(p.jeton)).credits.offerts).toBe(100);
    expect(await notifications(p.jeton)).toContain("Votre parrainage vous rapporte 100 crédits : la personne que vous avez invitée s'est abonnée.");
  });

  it("le plafond : au-delà de 10 récompensés dans l'année, le filleul reçoit ses crédits, le parrain un mot seulement", async () => {
    const p = await parrain("plaf@exemple.fr");
    const maintenant = Date.now();
    const anDernier = Date.UTC(new Date().getUTCFullYear() - 1, 5, 1);
    // 10 parrainages récompensés l'an dernier ne comptent pas pour cette année.
    for (let i = 0; i < 10; i++)
      await env.ANNUAIRE.prepare("INSERT INTO parrainages (filleul, parrain, code, etat, cree_le, paye_le, verse_filleul, verse_parrain) VALUES (?, ?, ?, 'recompense', ?, ?, 1, 1)")
        .bind(`t_ancien_${i}`, p.titulaire, p.code, anDernier, anDernier)
        .run();
    const f1 = await inscrire("plaf-f1@exemple.fr", { parrain: p.code });
    await abonner(f1.titulaire, "evt_pl1", "cus_pl1");
    expect((await ligne(f1.titulaire))?.etat).toBe("recompense");
    // 9 de plus cette année : 10 en tout.
    for (let i = 0; i < 9; i++)
      await env.ANNUAIRE.prepare("INSERT INTO parrainages (filleul, parrain, code, etat, cree_le, paye_le, verse_filleul, verse_parrain) VALUES (?, ?, ?, 'recompense', ?, ?, 1, 1)")
        .bind(`t_cette_annee_${i}`, p.titulaire, p.code, maintenant, maintenant)
        .run();
    expect((await appel("/parrainage", { jeton: p.jeton })).corps.annee).toEqual({ recompenses: 10, restants: 0 });
    await env.FAUX.fetch("https://x/__courriels", { method: "DELETE" });

    const f2 = await inscrire("plaf-f2@exemple.fr", { parrain: p.code });
    expect((await abonner(f2.titulaire, "evt_pl2", "cus_pl2")).statut).toBe(200);
    expect(await ligne(f2.titulaire)).toMatchObject({ etat: "plafond", verse_filleul: 1, verse_parrain: 1 });
    expect((await moi(f2.jeton)).credits.offerts).toBe(100);
    expect((await moi(p.jeton)).credits.offerts).toBe(100);
    const mots = (await vers("plaf@exemple.fr")).map((c) => c.sujet);
    expect(mots).toEqual(["Quelqu'un a rejoint MEGGA grâce à vous", "Plafond de parrainages atteint"]);
    // Inscrit alors que le plafond est atteint : ni la notification ni l'e-mail ne promettent de crédits.
    expect(await notifications(p.jeton)).toContain("Une personne s'est inscrite avec votre lien de parrainage. Vos parrainages rapportent de nouveau des crédits dès le 1er janvier.");
    // Une seule promesse de crédits : celle du premier filleul, inscrit sous le plafond.
    expect((await notifications(p.jeton)).filter((t) => t.includes("Vous recevrez"))).toHaveLength(1);
    expect((await vers("plaf@exemple.fr"))[0].texte).toContain("rapportent de nouveau");
    expect((await vers("plaf@exemple.fr"))[0].texte).not.toContain("Vous recevrez");
    expect((await vers("plaf@exemple.fr"))[1].texte).toMatch(/le\u00A01er\u00A0janvier/);
    expect(await notifications(p.jeton)).toContain("Votre parrainage a bien compté. Le plafond de 10 parrainages récompensés de l'année est atteint : il revient le 1er janvier.");
    // Relivré : ni crédit ni mot de plus.
    await abonner(f2.titulaire, "evt_pl2", "cus_pl2");
    expect(await vers("plaf@exemple.fr")).toHaveLength(2);
  });

  it("le même client Stripe que le parrain : refusé, personne n'est crédité", async () => {
    const p = await parrain("meme@exemple.fr");
    expect((await abonner(p.titulaire, "evt_mp", "cus_commun")).statut).toBe(200);
    const f = await inscrire("meme-f@exemple.fr", { parrain: p.code });
    expect((await abonner(f.titulaire, "evt_mf", "cus_commun")).statut).toBe(200);
    expect(await ligne(f.titulaire)).toMatchObject({ etat: "refuse", motif: "meme_client", verse_filleul: 0, verse_parrain: 0, paye_le: null });
    expect((await moi(f.jeton)).credits.offerts).toBe(0);
    expect((await moi(p.jeton)).credits.offerts).toBe(0);
    // Un autre paiement plus tard ne change rien.
    await abonner(f.titulaire, "evt_mf2", "cus_commun", "pro");
    expect((await ligne(f.titulaire))?.etat).toBe("refuse");
  });

  it("un paiement réel : ni « rien à payer », ni un montant nul", () => {
    expect(paiementReel({ payment_status: "paid", amount_total: 900 })).toBe(true);
    expect(paiementReel({})).toBe(true);
    expect(paiementReel({ payment_status: "no_payment_required" })).toBe(false);
    expect(paiementReel({ amount_paid: 0 })).toBe(false);
  });
});

describe("la jauge et les crédits offerts", () => {
  it("ils servent après ceux du mois et les recharges, et restent d'un mois à l'autre, moins ce qui en a été pris", async () => {
    const t = await inscrire("jauge@exemple.fr");
    const s = await stub(t.titulaire);
    expect(await s.offrirCredits("parrainage:t_x:filleul", PARRAINAGE.creditsFilleul, "filleul")).toBe(true);
    // Les 25 crédits du mois sont pris : la tâche passe quand même, sur les crédits offerts.
    await runInDurableObject(s, (_i, state: DurableObjectState) => {
      state.storage.sql.exec("UPDATE reglages SET valeur = '25' WHERE cle = 'credits_utilises'");
    });
    expect((await moi(t.jeton)).credits).toMatchObject({ inclus: 25, recharges: 0, offerts: 100, utilises: 25, reste: 100, alerte: false });
    const r = (await appel("/messages", { jeton: t.jeton, corps: { texte: "Réponds à Julie." } })).corps;
    expect(r.reponse).not.toMatch(/jauge de crédits du mois est vide/);
    // 65 utilisés ce mois : 40 pris dans les offerts. Le mois suivant, il en reste 60, et la jauge du mois repart à zéro.
    await runInDurableObject(s, (_i, state: DurableObjectState) => {
      state.storage.sql.exec("UPDATE reglages SET valeur = '65' WHERE cle = 'credits_utilises'");
      state.storage.sql.exec("UPDATE reglages SET valeur = '2000-01' WHERE cle = 'periode'");
    });
    expect((await moi(t.jeton)).credits).toMatchObject({ inclus: 25, recharges: 0, offerts: 60, utilises: 0, reste: 85 });
    // Un mois où les offerts n'ont pas servi : ils restent entiers.
    await runInDurableObject(s, (_i, state: DurableObjectState) => {
      state.storage.sql.exec("UPDATE reglages SET valeur = '20' WHERE cle = 'credits_utilises'");
      state.storage.sql.exec("UPDATE reglages SET valeur = '2000-02' WHERE cle = 'periode'");
    });
    expect((await moi(t.jeton)).credits.offerts).toBe(60);
    // Tout pris, et plus : jamais au-dessous de zéro.
    await runInDurableObject(s, (_i, state: DurableObjectState) => {
      state.storage.sql.exec("UPDATE reglages SET valeur = '500' WHERE cle = 'credits_utilises'");
      state.storage.sql.exec("UPDATE reglages SET valeur = '2000-03' WHERE cle = 'periode'");
    });
    expect((await moi(t.jeton)).credits).toMatchObject({ offerts: 0, reste: 25 });
  });
});

describe("l'effacement", () => {
  it("le parrain effacé : son code disparaît, ses parrainages restent sans lui ; le filleul effacé : son parrainage disparaît", async () => {
    const p = await parrain("eff@exemple.fr");
    const f1 = await inscrire("eff-f1@exemple.fr", { parrain: p.code });
    const f2 = await inscrire("eff-f2@exemple.fr", { parrain: p.code });
    await abonner(f1.titulaire, "evt_eff1", "cus_eff1");

    expect((await appel("/compte", { jeton: p.jeton, methode: "DELETE" })).statut).toBe(200);
    expect(await env.ANNUAIRE.prepare("SELECT 1 FROM parrainage_codes WHERE titulaire = ?").bind(p.titulaire).first()).toBeNull();
    expect(await ligne(f1.titulaire)).toMatchObject({ parrain: null, etat: "recompense" });
    expect(await ligne(f2.titulaire)).toMatchObject({ parrain: null, etat: "inscrit" });
    // Son code ne vaut plus rien.
    expect((await inscrire("eff-f3@exemple.fr", { parrain: p.code })).parrainage).toBe("ignore");
    // Un filleul dont le parrain est effacé reçoit encore ses crédits à son premier paiement.
    expect((await abonner(f2.titulaire, "evt_eff2", "cus_eff2")).statut).toBe(200);
    expect((await moi(f2.jeton)).credits.offerts).toBe(100);

    // Le filleul effacé par la console : son parrainage disparaît.
    expect((await appel("/interne/effacer", { jeton: CONSOLE, corps: { titulaire: f1.titulaire } })).statut).toBe(200);
    expect(await ligne(f1.titulaire)).toBeNull();
  });
});

describe("les routes de MEGGA", () => {
  it("à la clé d'administration seule", async () => {
    for (const jeton of [undefined, "mauvais", CONSOLE]) {
      expect((await appel("/interne/admin/parrainages", { jeton })).statut).toBe(401);
      expect((await appel("/interne/admin/parrainages/code", { jeton, corps: { titulaire: "t_x", suspendu: true } })).statut).toBe(401);
      expect((await appel("/interne/admin/parrainages/refuser", { jeton, corps: { filleul: "t_x" } })).statut).toBe(401);
    }
  });

  it("les totaux et la liste, en identifiants opaques ; refuser un parrainage encore inscrit, et seulement lui", async () => {
    const avant = (await appel("/interne/admin/parrainages", { jeton: ADMIN })).corps.totaux;
    const p = await parrain("adm@exemple.fr");
    const f1 = await inscrire("adm-f1@exemple.fr", { parrain: p.code });
    const f2 = await inscrire("adm-f2@exemple.fr", { parrain: p.code });
    await abonner(f1.titulaire, "evt_adm1", "cus_adm1");

    const r = (await appel("/interne/admin/parrainages", { jeton: ADMIN })).corps;
    expect(r.totaux).toEqual({
      codes: avant.codes + 1,
      inscrits: avant.inscrits + 1,
      recompenses: avant.recompenses + 1,
      plafond: avant.plafond,
      refuses: avant.refuses,
      credits_donnes: avant.credits_donnes + 200,
    });
    const l = r.parrainages.find((x: Json) => x.filleul === f1.titulaire);
    expect(l).toMatchObject({ parrain: p.titulaire, etat: "recompense", motif: null });
    expect(l.cree_le).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(l.paye_le).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(Object.keys(l).sort()).toEqual(["cree_le", "etat", "filleul", "motif", "parrain", "paye_le"]);
    expect(JSON.stringify(r)).not.toMatch(/@|Camille/);

    // Refuser : depuis « inscrit » seulement.
    expect((await appel("/interne/admin/parrainages/refuser", { jeton: ADMIN, corps: { filleul: f2.titulaire } })).corps).toEqual({ refuse: true });
    expect(await ligne(f2.titulaire)).toMatchObject({ etat: "refuse", motif: "megga" });
    expect((await appel("/interne/admin/parrainages/refuser", { jeton: ADMIN, corps: { filleul: f2.titulaire } })).statut).toBe(409);
    expect((await appel("/interne/admin/parrainages/refuser", { jeton: ADMIN, corps: { filleul: f1.titulaire } })).statut).toBe(409);
    expect((await appel("/interne/admin/parrainages/refuser", { jeton: ADMIN, corps: { filleul: "t_inconnu" } })).statut).toBe(404);
    // Refusé, le paiement ne donne rien.
    await abonner(f2.titulaire, "evt_adm2", "cus_adm2");
    expect((await moi(f2.jeton)).credits.offerts).toBe(0);
  });

  it("suspendre un code : il ne vaut plus, le titulaire ne peut pas en créer un autre ; rétabli, son code revaut", async () => {
    const p = await parrain("susp@exemple.fr");
    expect((await appel("/interne/admin/parrainages/code", { jeton: ADMIN, corps: { titulaire: p.titulaire, suspendu: true } })).corps).toEqual({ suspendu: true });
    expect((await appel("/parrainage", { jeton: p.jeton })).corps).toMatchObject({ code: null, lien_chemin: null, suspendu: true });
    const change = await appel("/parrainage/code", { jeton: p.jeton, corps: {} });
    expect(change.statut).toBe(409);
    expect(change.corps.erreur).toMatch(/suspendu/);
    expect((await inscrire("susp-f1@exemple.fr", { parrain: p.code })).parrainage).toBe("ignore");

    expect((await appel("/interne/admin/parrainages/code", { jeton: ADMIN, corps: { titulaire: p.titulaire, suspendu: false } })).corps).toEqual({ suspendu: false });
    expect((await appel("/parrainage", { jeton: p.jeton })).corps).toMatchObject({ code: p.code, suspendu: false });
    expect((await inscrire("susp-f2@exemple.fr", { parrain: p.code })).parrainage).toBe("rattache");

    // Un titulaire qui n'a pas encore de code : la suspension tient quand même.
    const q = await inscrire("susp2@exemple.fr");
    await appel("/interne/admin/parrainages/code", { jeton: ADMIN, corps: { titulaire: q.titulaire, suspendu: true } });
    expect((await appel("/parrainage", { jeton: q.jeton })).corps).toMatchObject({ code: null, suspendu: true });
    expect((await appel("/parrainage/code", { jeton: q.jeton, corps: {} })).statut).toBe(409);

    expect((await appel("/interne/admin/parrainages/code", { jeton: ADMIN, corps: { titulaire: "t_inconnu", suspendu: true } })).statut).toBe(404);
    expect((await appel("/interne/admin/parrainages/code", { jeton: ADMIN, corps: { titulaire: p.titulaire } })).statut).toBe(400);
  });
});
