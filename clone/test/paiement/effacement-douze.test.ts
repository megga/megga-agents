// L'effacement à douze mois face au faux Stripe (src/porte/effacement-douze.ts, conditions § 11), en paiement réel simulé : un
// abonné qui résilie, passe en veille, reçoit l'avis des onze mois et ne revient pas, effacé le jour annoncé passé, une seule
// fois ; à vide, rien ne bouge ; et tous les cas où il ne doit PAS l'être : trop tôt, une visite, une session ouverte par la
// console, une connexion que l'annuaire n'a pas vue, un accès offert que l'annuaire n'a pas vu, un abonnement vivant chez
// Stripe, un compte coupé. Puis un effacement interrompu, fini au passage suivant.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../../src/porte/instances";
import { passage as passageAvis } from "../../src/porte/effacement";
import { doitEffacer, effacesFinis, passage, passageDuJour } from "../../src/porte/effacement-douze";
import { arreterPourEffacement } from "../../src/porte/paiement";
import { passage as passageVeille } from "../../src/porte/veille";
import { hmac } from "../../src/titulaire/chiffrement";

type Json = Record<string, any>;
const JOUR = 86_400_000;
const ADMIN = "admin-essai";
const CONSOLE = "jeton-de-la-console-des-essais-32-caracteres-au-moins";
const debutDuJour = (t: number) => t - (t % JOUR);

async function appel(chemin: string, o: { jeton?: string; corps?: unknown; entetes?: Record<string, string> } = {}) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: o.corps === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(o.jeton ? { authorization: `Bearer ${o.jeton}` } : {}), ...o.entetes },
    body: o.corps === undefined ? undefined : typeof o.corps === "string" ? o.corps : JSON.stringify(o.corps),
  });
  return { statut: r.status, corps: (await r.json()) as Json };
}

let numero = 0;
async function inscrire() {
  const r = await appel("/inscription", { corps: { courriel: `effacement-douze${++numero}@exemple.ch`, prenom: "Camille", pays: "CH", accord_ue: true, consentements: { traitement: true, comptes: true } } });
  expect(r.statut).toBe(201);
  return r.corps as { titulaire: string; jeton: string };
}

const faux = (chemin: string, corps?: unknown) => env.STRIPE_API!.fetch(`https://api.stripe.com${chemin}`, corps === undefined ? {} : { method: "POST", body: JSON.stringify(corps) });
const etatStripe = async (): Promise<Json> => (await (await faux("/__etat")).json()) as Json;
const changer = async (sub: string, o: Json): Promise<Json> => (await (await faux(`/__abonnement/${sub}`, o)).json()) as Json;

async function evenement(type: string, object: Json) {
  const corps = JSON.stringify({ id: `evt_${crypto.randomUUID()}`, type, data: { object } });
  const t = Math.floor(Date.now() / 1000);
  return appel("/stripe", { corps, entetes: { "stripe-signature": `t=${t},v1=${await hmac("whsec_essai", `${t}.${corps}`)}` } });
}

/** Un abonné Plus au mois, payé, qui résilie : l'abonnement fini chez Stripe, la date posée dans l'annuaire par le vrai chemin. */
async function resilie() {
  const t = await inscrire();
  const c = await appel("/paiement/commencer", { jeton: t.jeton, corps: { offre: "plus", rythme: "mois" } });
  expect(c.statut).toBe(200);
  const session = Object.values((await etatStripe()).sessions as Record<string, Json>).find((s) => s.url === c.corps.url)!;
  const sub = (await (await faux("/__payer", { session: session.id })).json()) as Json;
  await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
  await appel("/paiement/maintenant", { jeton: t.jeton, corps: {} });
  await changer(sub.id, { status: "canceled", ended_at: Math.floor(Date.now() / 1000) });
  await evenement("customer.subscription.deleted", { id: sub.id, object: "subscription", customer: sub.customer });
  expect(await ligne(t.titulaire)).toMatchObject({ statut: "sans", stripe_mode: "reel" });
  return { t, sub };
}

const ligne = (t: string) =>
  env.ANNUAIRE.prepare("SELECT etat, efface_etape, empreinte_courriel, stripe_client, statut, stripe_mode, sans_le, vu_le, veille_le, avis_effacement_le, efface_le FROM titulaires WHERE id = ?")
    .bind(t)
    .first<Json>() as Promise<Json>;

/**
 * Un compte résilié il y a 400 jours, sans visite depuis, mis en veille par le vrai passage (la veille reculée de dix jours),
 * puis averti par le vrai passage des onze mois.
 */
async function averti() {
  const x = await resilie();
  const id = x.t.titulaire;
  await env.ANNUAIRE.prepare("UPDATE titulaires SET sans_le = ?, vu_le = ? WHERE id = ?").bind(Date.now() - 400 * JOUR, debutDuJour(Date.now() - 400 * JOUR), id).run();
  // La visite gardée par l'instance reculée de même (les requêtes de l'abonnement l'ont notée aujourd'hui).
  await runInDurableObject(await instanceDe(env, id, "europe"), async (_i, etat) =>
    etat.storage.sql.exec("UPDATE reglages SET valeur = ? WHERE cle = 'vu_le'", String(debutDuJour(Date.now() - 400 * JOUR))),
  );
  expect((await passageVeille(env, Date.now(), "ouverte")).veilles).toContain(id);
  await env.ANNUAIRE.prepare("UPDATE titulaires SET veille_le = veille_le - ? WHERE id = ?").bind(10 * JOUR, id).run();
  const avis = await passageAvis(env, Date.now(), "ouverte");
  const a = avis.avis.find((v) => v.id === id);
  expect(a).toBeDefined();
  return x;
}

const instanceVide = async (t: string) =>
  (await runInDurableObject(await instanceDe(env, t, "europe"), async (_i, etat) => etat.storage.sql.exec("SELECT name FROM sqlite_master WHERE type = 'table'").toArray().length)) === 0;

beforeEach(async () => {
  await faux("/__remettre", {});
  await env.FAUX.fetch("https://x/__courriels", { method: "DELETE" });
  // Chaque essai ne voit que ses comptes : ceux des essais d'avant sortent de la file.
  await env.ANNUAIRE.prepare("UPDATE titulaires SET coupe = 1 WHERE statut = 'sans'").run();
});

describe("l'effacement à douze mois, paiement réel simulé", () => {
  it("averti et absent : à vide rien ne bouge ; ouvert, tout est effacé une fois, et la session tombe", async () => {
    const { t, sub } = await averti();
    const id = t.titulaire;

    // Avant le jour annoncé passé : l'instance refuse, même si l'annuaire dit douze mois.
    const tot = await passage(env, (await averti_permis(id)) - 1, "ouverte");
    expect(tot.effaces).toEqual([]);
    expect(tot.refuses).toEqual([{ id, raison: "trop-tot" }]);

    const permis = await averti_permis(id);
    const vide = await passage(env, permis, "a-vide");
    expect(vide).toMatchObject({ mode: "a-vide", effaces: [id], vivants: [], refuses: [], echecs: [], aFinir: [] });
    expect((await ligne(id)).etat).toBe("actif");
    expect(await instanceVide(id)).toBe(false);
    // La route de l'administration joue toujours à vide, avec l'heure du moment : l'avis date d'aujourd'hui, trop tôt.
    const route = await appel("/interne/admin/effacement-douze-mois", { jeton: ADMIN });
    expect(route.statut).toBe(200);
    expect(route.corps).toMatchObject({ mode: "a-vide", examines: 0, effaces: [], refuses: [] });

    // Une dictée de l'onboarding (src/porte/dictee.ts) : l'effacement la détache, elle reste comptée pour son adresse.
    const adresseDictee = await hmac("cle-annuaire-essai", "adresse:198.51.100.77");
    await env.ANNUAIRE.prepare("INSERT INTO dictees (titulaire, adresse, le, secondes) VALUES (?, ?, ?, 60)").bind(id, adresseDictee, Date.now()).run();
    const r = await passage(env, permis, "ouverte");
    expect(r).toMatchObject({ effaces: [id], echecs: [], refuses: [], bouges: [] });
    expect(await env.ANNUAIRE.prepare("SELECT titulaire, secondes FROM dictees WHERE adresse = ?").bind(adresseDictee).all()).toMatchObject({ results: [{ titulaire: null, secondes: 60 }] });
    const apres = await ligne(id);
    expect(apres).toMatchObject({ etat: "efface", efface_etape: "decidee", efface_le: expect.any(Number), empreinte_courriel: `efface:${id}`, stripe_client: null });
    expect(await instanceVide(id)).toBe(true);
    const s = await etatStripe();
    expect(s.effaces).toContain(sub.customer);
    // La session du titulaire ne vaut plus rien.
    expect((await appel("/moi", { jeton: t.jeton })).statut).toBe(401);
    // Un second passage ne refait rien.
    const encore = await passage(env, permis + JOUR, "ouverte");
    expect(encore).toMatchObject({ examines: 0, effaces: [], aFinir: [] });
    // Fini : la console le retrouve par la route des effacements finis, avec l'instant de la décision, à la clé d'administration
    // seulement ; décidé avant `depuis`, il n'y est plus.
    const finis = await appel("/interne/admin/effaces", { jeton: ADMIN });
    expect(finis.statut).toBe(200);
    expect(finis.corps.effaces).toContainEqual({ titulaire: id, le: apres.efface_le });
    expect((await appel(`/interne/admin/effaces?depuis=${apres.efface_le + 1}`, { jeton: ADMIN })).corps.effaces).toEqual([]);
    expect((await appel("/interne/admin/effaces")).statut).toBe(401);
    expect((await appel("/interne/admin/effaces", { jeton: CONSOLE })).statut).toBe(401);
  });

  it("la route des effacements finis : jamais une ligne seulement fermée, décidée sans être finie, ou coupée ; par pages", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push((await inscrire()).titulaire);
    const [aRelire, decidee, bloquee, actif, fini] = ids;
    const poser = (id: string, champs: string) => env.ANNUAIRE.prepare(`UPDATE titulaires SET ${champs} WHERE id = ?`).bind(id).run();
    try {
      await poser(aRelire, "etat = 'efface', efface_etape = 'a-relire', efface_le = 1, stripe_client = NULL, empreinte_courriel = 'efface:' || id");
      await poser(decidee, "etat = 'efface', efface_etape = 'decidee', efface_le = 1, stripe_client = 'cus_x'");
      // Coupée par l'équipe après la décision : jamais finie (BLOQUEES), le client de Stripe reste.
      await poser(bloquee, "etat = 'efface', efface_etape = 'decidee', efface_le = 1, stripe_client = 'cus_y', coupe = 1");
      await poser(fini, "etat = 'efface', efface_etape = 'decidee', efface_le = 1, stripe_client = NULL, empreinte_courriel = 'efface:' || id");
      const tous: string[] = [];
      let apres = "";
      for (;;) {
        const p = await effacesFinis(env, apres, 0, 1);
        tous.push(...p.effaces.map((e) => e.titulaire));
        if (!p.suite) break;
        apres = p.suite;
      }
      expect(tous).toContain(fini);
      for (const non of [aRelire, decidee, bloquee, actif]) expect(tous).not.toContain(non);
      expect(tous).toEqual([...tous].sort());
      const route = await appel(`/interne/admin/effaces?apres=${encodeURIComponent(fini)}`, { jeton: ADMIN });
      expect(route.corps.effaces.map((e: Json) => e.titulaire)).not.toContain(fini);
    } finally {
      // Ces lignes posées à la main ne doivent rien laisser aux essais suivants (une ligne décidée serait reprise par un passage).
      for (const id of ids) await env.ANNUAIRE.prepare("DELETE FROM titulaires WHERE id = ?").bind(id).run();
    }
  });

  it("une visite après l'avis : plus candidat", async () => {
    const { t } = await averti();
    const permis = await averti_permis(t.titulaire);
    expect((await appel("/moi", { jeton: t.jeton })).statut).toBe(200);
    expect((await ligne(t.titulaire)).avis_effacement_le).toBeNull();
    expect((await passage(env, permis, "ouverte")).examines).toBe(0);
    expect((await ligne(t.titulaire)).etat).toBe("actif");
  });

  it("une session ouverte par la console compte comme un retour", async () => {
    const { t } = await averti();
    const permis = await averti_permis(t.titulaire);
    expect((await appel("/interne/session", { jeton: CONSOLE, corps: { titulaire: t.titulaire } })).statut).toBe(200);
    expect(await ligne(t.titulaire)).toMatchObject({ vu_le: debutDuJour(Date.now()), veille_le: null, avis_effacement_le: null });
    expect((await passage(env, permis, "ouverte")).examines).toBe(0);
  });

  it("une connexion notée par l'instance que l'annuaire n'a pas vue : refus", async () => {
    const { t } = await averti();
    const permis = await averti_permis(t.titulaire);
    // La connexion d'aujourd'hui, sans que `vu_le` ait pu s'écrire (une panne de l'annuaire, avalée).
    await (await instanceDe(env, t.titulaire, "europe")).noterConnexion();
    const r = await passage(env, permis, "ouverte");
    expect(r.refuses).toEqual([{ id: t.titulaire, raison: "retour" }]);
    expect((await ligne(t.titulaire)).etat).toBe("actif");
  });

  it("une visite gardée par l'instance que l'annuaire n'a pas vue : refus", async () => {
    const { t } = await averti();
    const permis = await averti_permis(t.titulaire);
    await (await instanceDe(env, t.titulaire, "europe")).noterVisite(debutDuJour(Date.now()));
    expect((await passage(env, permis, "ouverte")).refuses).toEqual([{ id: t.titulaire, raison: "retour" }]);
    expect((await ligne(t.titulaire)).etat).toBe("actif");
  });

  it("coupé dans l'instance seulement (l'annuaire en retard) : refus", async () => {
    const { t } = await averti();
    const permis = await averti_permis(t.titulaire);
    await runInDurableObject(await instanceDe(env, t.titulaire, "europe"), async (_i, etat) =>
      etat.storage.sql.exec("INSERT INTO reglages (cle, valeur) VALUES ('coupe_megga', '1') ON CONFLICT(cle) DO UPDATE SET valeur = '1'"),
    );
    expect((await passage(env, permis, "ouverte")).refuses).toEqual([{ id: t.titulaire, raison: "coupe" }]);
    expect((await ligne(t.titulaire)).etat).toBe("actif");
  });

  it("un accès offert puis retiré que l'annuaire n'a pas vu : refus", async () => {
    const { t } = await averti();
    const permis = await averti_permis(t.titulaire);
    const moi = await instanceDe(env, t.titulaire, "europe");
    await moi.offrirAcces("plus");
    await moi.offrirAcces(null);
    const r = await passage(env, permis, "ouverte");
    expect(r.refuses).toEqual([{ id: t.titulaire, raison: "offert" }]);
    // Un accès offert sans instant noté (avant cette pièce) : refus aussi, l'histoire est inconnue.
    await runInDurableObject(moi, async (_i, etat) => etat.storage.sql.exec("DELETE FROM reglages WHERE cle = 'abo_offert_le'"));
    expect((await passage(env, permis, "ouverte")).refuses).toEqual([{ id: t.titulaire, raison: "offert" }]);
    expect((await ligne(t.titulaire)).etat).toBe("actif");
  });

  it("un abonnement vivant chez Stripe alors que l'annuaire dit sans : laissé", async () => {
    const { t, sub } = await averti();
    const permis = await averti_permis(t.titulaire);
    await changer(sub.id, { status: "active", ended_at: null });
    const r = await passage(env, permis, "ouverte");
    expect(r.vivants).toEqual([t.titulaire]);
    expect((await ligne(t.titulaire)).etat).toBe("actif");
  });

  it("un compte coupé par l'équipe, ou sans avis des onze mois : jamais examiné", async () => {
    const { t } = await averti();
    const permis = await averti_permis(t.titulaire);
    await env.ANNUAIRE.prepare("UPDATE titulaires SET coupe = 1 WHERE id = ?").bind(t.titulaire).run();
    expect((await passage(env, permis, "ouverte")).examines).toBe(0);
    await env.ANNUAIRE.prepare("UPDATE titulaires SET coupe = 0, avis_effacement_le = NULL WHERE id = ?").bind(t.titulaire).run();
    expect((await passage(env, permis, "ouverte")).examines).toBe(0);
    expect((await ligne(t.titulaire)).etat).toBe("actif");
  });

  it("un effacement interrompu après la fermeture : fini au passage suivant", async () => {
    const { t, sub } = await averti();
    const id = t.titulaire;
    const permis = await averti_permis(id);
    // La première écriture faite, puis plus rien (le passage arrêté) : la ligne fermée, l'instance et Stripe intacts.
    await env.ANNUAIRE.prepare("UPDATE titulaires SET etat = 'efface', efface_le = ?, efface_etape = 'decidee' WHERE id = ?").bind(permis, id).run();
    expect((await appel("/moi", { jeton: t.jeton })).statut).toBe(401);
    const vide = await passage(env, permis, "a-vide");
    expect(vide).toMatchObject({ aFinir: [id], effaces: [] });
    expect(await instanceVide(id)).toBe(false);
    const r = await passage(env, permis, "ouverte");
    expect(r).toMatchObject({ aFinir: [id], finis: [id], effaces: [], echecs: [] });
    expect(await ligne(id)).toMatchObject({ etat: "efface", stripe_client: null });
    expect(await instanceVide(id)).toBe(true);
    expect((await etatStripe()).effaces).toContain(sub.customer);
    expect((await passage(env, permis + JOUR, "ouverte")).aFinir).toEqual([]);
  });

  it("un effacement interrompu après Stripe : l'instance en échec n'arrête pas le passage, le suivant finit", async () => {
    const { t, sub } = await averti();
    const id = t.titulaire;
    const permis = await averti_permis(id);
    const moi = await instanceDe(env, id, "europe");
    // Fermé, Stripe fait, puis un retour armé qui fait refuser l'effacement de l'instance.
    await env.ANNUAIRE.prepare("UPDATE titulaires SET etat = 'efface', efface_le = ?, efface_etape = 'decidee' WHERE id = ?").bind(permis, id).run();
    await arreterPourEffacement(env, id, "efface");
    expect((await etatStripe()).effaces).toContain(sub.customer);
    await runInDurableObject(moi, async (_i, etat) => etat.storage.sql.exec("INSERT INTO reglages (cle, valeur) VALUES ('restauration_temoin', 'x')"));
    const r = await passage(env, permis, "ouverte");
    expect(r).toMatchObject({ aFinir: [id], finis: [], echecs: [id], panneStripe: false });
    expect((await ligne(id)).stripe_client).not.toBeNull();
    // Le retour désarmé : Stripe rejoué sur un client déjà effacé, puis l'instance vidée.
    await runInDurableObject(moi, async (_i, etat) => etat.storage.sql.exec("DELETE FROM reglages WHERE cle = 'restauration_temoin'"));
    const r2 = await passage(env, permis, "ouverte");
    expect(r2).toMatchObject({ aFinir: [id], finis: [id], echecs: [] });
    expect(await instanceVide(id)).toBe(true);
    expect(await ligne(id)).toMatchObject({ etat: "efface", stripe_client: null, sans_le: null, vu_le: null });
  });

  it("fermé puis interrompu avant la seconde relecture : relu, puis rouvert sur un refus ou fini sur un accord", async () => {
    const { t } = await averti();
    const id = t.titulaire;
    const permis = await averti_permis(id);
    // Fermé il y a deux heures : plus récent, la ligne est peut-être encore relue par un autre passage.
    const fermer = () => env.ANNUAIRE.prepare("UPDATE titulaires SET etat = 'efface', efface_le = ?, efface_etape = 'a-relire' WHERE id = ?").bind(permis - 2 * 3_600_000, id).run();
    await fermer();
    // Un accès offert arrivé dans l'instance pendant la fermeture : la ligne est rouverte telle quelle, rien n'est effacé.
    const moi = await instanceDe(env, id, "europe");
    await moi.offrirAcces("plus");
    expect(await passage(env, permis, "a-vide")).toMatchObject({ aRelire: [id], effaces: [] });
    expect((await ligne(id)).etat).toBe("efface");
    const r = await passage(env, permis, "ouverte");
    expect(r).toMatchObject({ aRelire: [id], effaces: [], aFinir: [] });
    expect(r.refuses).toContainEqual({ id, raison: "abonnement" });
    expect(await ligne(id)).toMatchObject({ etat: "actif", efface_le: null });
    expect(await instanceVide(id)).toBe(false);
    // Sans rien de tel : relu, confirmé, fini.
    await runInDurableObject(moi, async (_i, etat) => etat.storage.sql.exec("DELETE FROM reglages WHERE cle IN ('abo_offert', 'abo_offert_le')"));
    await fermer();
    const r2 = await passage(env, permis, "ouverte");
    expect(r2).toMatchObject({ aRelire: [id], effaces: [id], echecs: [] });
    expect(await instanceVide(id)).toBe(true);
  });

  it("une ligne en attente de relecture, le drapeau repassé à vide : le cron la rouvre ; la route n'écrit rien", async () => {
    const { t } = await averti();
    const id = t.titulaire;
    await env.ANNUAIRE.prepare("UPDATE titulaires SET etat = 'efface', efface_le = ?, efface_etape = 'a-relire' WHERE id = ?").bind(Date.now() - 2 * 3_600_000, id).run();
    expect((await appel("/interne/admin/effacement-douze-mois", { jeton: ADMIN })).corps.aRelire).toEqual([id]);
    expect((await ligne(id)).etat).toBe("efface");
    await passageDuJour({ ...env, EFFACEMENT: "a-vide" });
    expect(await ligne(id)).toMatchObject({ etat: "actif", efface_etape: null, efface_le: null });
    expect(await instanceVide(id)).toBe(false);
  });

  it("une ligne décidée puis coupée par l'équipe : jamais finie, montrée", async () => {
    const { t } = await averti();
    const id = t.titulaire;
    const permis = await averti_permis(id);
    await env.ANNUAIRE.prepare("UPDATE titulaires SET etat = 'efface', efface_le = ?, efface_etape = 'decidee', coupe = 1 WHERE id = ?").bind(permis, id).run();
    const r = await passage(env, permis, "ouverte");
    expect(r).toMatchObject({ bloquees: [id], aFinir: [], finis: [] });
    expect(await instanceVide(id)).toBe(false);
  });

  it("un retour à un instant donné armé : refus avant de fermer", async () => {
    const { t } = await averti();
    const permis = await averti_permis(t.titulaire);
    await runInDurableObject(await instanceDe(env, t.titulaire, "europe"), async (_i, etat) =>
      etat.storage.sql.exec("INSERT INTO reglages (cle, valeur) VALUES ('restauration_temoin', 'x')"),
    );
    expect((await passage(env, permis, "ouverte")).refuses).toEqual([{ id: t.titulaire, raison: "retour-arme" }]);
    expect((await ligne(t.titulaire)).etat).toBe("actif");
  });

  it("un événement de sécurité noté par la console compte comme un retour", async () => {
    const { t } = await averti();
    const permis = await averti_permis(t.titulaire);
    expect((await appel("/interne/activite", { jeton: CONSOLE, corps: { titulaire: t.titulaire, genre: "connexion" } })).statut).toBe(200);
    expect(await ligne(t.titulaire)).toMatchObject({ vu_le: debutDuJour(Date.now()), avis_effacement_le: null });
    expect((await passage(env, permis, "ouverte")).examines).toBe(0);
  });

  it("fermé par défaut : rien", async () => {
    const { t } = await averti();
    const permis = await averti_permis(t.titulaire);
    expect(await passage(env, permis, "fermee")).toMatchObject({ examines: 0, effaces: [] });
    expect((await ligne(t.titulaire)).etat).toBe("actif");
  });
});

describe("doitEffacer, l'annuaire seul", () => {
  const base = {
    id: "t_1",
    zone: "europe",
    etat: "actif",
    coupe: 0,
    statut: "sans",
    stripe_mode: "reel",
    stripe_client: "cus_1",
    sans_le: Date.UTC(2026, 0, 10),
    vu_le: null,
    veille_le: Date.UTC(2026, 1, 15),
    avis_effacement_le: Date.UTC(2026, 11, 10),
  };
  it("douze mois après la fin de l'abonnement, un mois après l'avis, pas un instant avant", () => {
    expect(doitEffacer(base, Date.UTC(2027, 0, 10) - 1)).toBe(false);
    expect(doitEffacer(base, Date.UTC(2027, 0, 10))).toBe(true);
    expect(doitEffacer({ ...base, avis_effacement_le: Date.UTC(2026, 11, 20) }, Date.UTC(2027, 0, 19))).toBe(false);
    expect(doitEffacer({ ...base, avis_effacement_le: Date.UTC(2026, 11, 20) }, Date.UTC(2027, 0, 20))).toBe(true);
    // L'avis parti tôt (plus d'un mois avant) : seuls les douze mois décident.
    const tot = { ...base, avis_effacement_le: Date.UTC(2026, 10, 1) };
    expect(doitEffacer(tot, Date.UTC(2027, 0, 10) - 1)).toBe(false);
    expect(doitEffacer(tot, Date.UTC(2027, 0, 10))).toBe(true);
  });
  it("chaque condition manquante suffit à refuser", () => {
    const tard = Date.UTC(2028, 0, 1);
    for (const x of [
      { etat: "efface" },
      { coupe: 1 },
      { statut: "actif" },
      { statut: null },
      { stripe_mode: "test" },
      { stripe_client: null },
      { sans_le: null },
      { veille_le: null },
      { veille_le: Date.UTC(2026, 0, 1) },
      { vu_le: Date.UTC(2026, 2, 1) },
      { avis_effacement_le: null },
      { avis_effacement_le: Date.UTC(2026, 0, 5) },
      { avis_effacement_le: Date.UTC(2026, 1, 1) },
    ])
      expect(doitEffacer({ ...base, ...x }, tard)).toBe(false);
    expect(doitEffacer(base, tard)).toBe(true);
  });
});

/** L'instant permis, relu dans l'instance (la date que l'avis a annoncée, plus deux jours). */
async function averti_permis(t: string): Promise<number> {
  const [g] = (await runInDurableObject(await instanceDe(env, t, "europe"), async (_i, etat) =>
    etat.storage.sql.exec("SELECT valeur FROM reglages WHERE cle = 'effacement_avis'").toArray(),
  )) as { valeur: string }[];
  return Number(g.valeur.split(":")[2]) + 2 * JOUR;
}
