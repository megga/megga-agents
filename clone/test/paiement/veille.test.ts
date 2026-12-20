// La veille face au faux Stripe (src/porte/veille.ts, conditions § 11), en paiement réel simulé : un abonné qui résilie et
// ne revient pas, mis en veille une seule fois avec son avis ; à vide, rien n'est écrit ; la visite qui la lève ; et les
// comptes que le passage laisse : un abonnement encore vivant chez Stripe, un accès offert, trop tôt, déjà prévenu.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../../src/porte/instances";
import { effacementLe, passage } from "../../src/porte/veille";
import { hmac } from "../../src/titulaire/chiffrement";
import { dateFr, francais } from "../../commun/courriels";

type Json = Record<string, any>;
const JOUR = 86_400_000;
const ADMIN = "admin-essai";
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
  const r = await appel("/inscription", { corps: { courriel: `veille${++numero}@exemple.ch`, prenom: "Camille", pays: "CH", accord_ue: true, consentements: { traitement: true, comptes: true } } });
  expect(r.statut).toBe(201);
  return r.corps as { titulaire: string; jeton: string };
}

const faux = (chemin: string, corps?: unknown) => env.STRIPE_API!.fetch(`https://api.stripe.com${chemin}`, corps === undefined ? {} : { method: "POST", body: JSON.stringify(corps) });
const etatStripe = async (): Promise<Json> => (await (await faux("/__etat")).json()) as Json;
const changer = async (sub: string, o: Json): Promise<Json> => (await (await faux(`/__abonnement/${sub}`, o)).json()) as Json;
const courriels = async (): Promise<Json[]> => (await (await env.FAUX.fetch("https://x/__courriels")).json()) as Json[];
const veilles = async () => (await courriels()).filter((c) => c.sujet === "Votre compte est en veille");

async function evenement(type: string, object: Json) {
  const corps = JSON.stringify({ id: `evt_${crypto.randomUUID()}`, type, data: { object } });
  const t = Math.floor(Date.now() / 1000);
  return appel("/stripe", { corps, entetes: { "stripe-signature": `t=${t},v1=${await hmac("whsec_essai", `${t}.${corps}`)}` } });
}

/** Un abonné Plus au mois, payé. */
async function abonne() {
  const t = await inscrire();
  const c = await appel("/paiement/commencer", { jeton: t.jeton, corps: { offre: "plus", rythme: "mois" } });
  expect(c.statut).toBe(200);
  const session = Object.values((await etatStripe()).sessions as Record<string, Json>).find((s) => s.url === c.corps.url)!;
  const sub = (await (await faux("/__payer", { session: session.id })).json()) as Json;
  await evenement("customer.subscription.created", { id: sub.id, object: "subscription", customer: sub.customer, metadata: { titulaire: t.titulaire } });
  await appel("/paiement/maintenant", { jeton: t.jeton, corps: {} });
  return { t, sub };
}

/** Un abonné qui résilie : l'abonnement fini chez Stripe, la date posée dans l'annuaire par le vrai chemin. */
async function resilie() {
  const x = await abonne();
  await changer(x.sub.id, { status: "canceled", ended_at: Math.floor(Date.now() / 1000) });
  await evenement("customer.subscription.deleted", { id: x.sub.id, object: "subscription", customer: x.sub.customer });
  const l = await ligne(x.t.titulaire);
  expect(l).toMatchObject({ statut: "sans", stripe_mode: "reel" });
  expect(l.sans_le).toBeGreaterThan(0);
  return x;
}

const ligne = (t: string) => env.ANNUAIRE.prepare("SELECT statut, stripe_mode, sans_le, vu_le, veille_le FROM titulaires WHERE id = ?").bind(t).first<Json>() as Promise<Json>;
/** Le compte reculé dans le temps : la fin de l'abonnement et la dernière visite il y a `jours` jours. */
const reculer = (t: string, jours: number) =>
  env.ANNUAIRE.prepare("UPDATE titulaires SET sans_le = ?, vu_le = ? WHERE id = ?").bind(Date.now() - jours * JOUR, debutDuJour(Date.now() - jours * JOUR), t).run();

beforeEach(async () => {
  await faux("/__remettre", {});
  await env.FAUX.fetch("https://x/__courriels", { method: "DELETE" });
  // Chaque essai ne voit que ses comptes : ceux des essais d'avant sortent de la file.
  await env.ANNUAIRE.prepare("UPDATE titulaires SET coupe = 1 WHERE statut = 'sans'").run();
});

describe("la veille, paiement réel simulé", () => {
  it("résilié et absent 31 jours : à vide rien ne bouge, ouverte la veille et un seul avis ; la visite la lève", async () => {
    const { t } = await resilie();
    await reculer(t.titulaire, 31);
    const avant = await ligne(t.titulaire);

    // À vide (la route de l'administration) : le compte est listé, rien n'est écrit ni envoyé.
    const vide = await appel("/interne/admin/veille", { jeton: ADMIN });
    expect(vide.corps).toMatchObject({ mode: "a-vide", veilles: [t.titulaire], vivants: [], refuses: [] });
    expect((await ligne(t.titulaire)).veille_le).toBeNull();
    expect(await veilles()).toHaveLength(0);

    const maintenant = Date.now();
    const r = await passage(env, maintenant, "ouverte");
    expect(r.veilles).toEqual([t.titulaire]);
    expect((await ligne(t.titulaire)).veille_le).toBe(maintenant);
    const [avis] = await veilles();
    expect(avis).toBeDefined();
    expect(await veilles()).toHaveLength(1);
    // « Camille garde tout jusqu'au … » : douze mois après le dernier signe de vie, dans le fuseau du titulaire.
    const date = dateFr(new Date(effacementLe({ sans_le: avant.sans_le, vu_le: avant.vu_le })), "Europe/Zurich");
    expect(JSON.stringify(avis)).toContain(JSON.stringify(francais(`garde tout jusqu'au ${date}.`)).slice(1, -1));

    // Un second passage ne refait rien.
    expect((await passage(env, Date.now(), "ouverte")).veilles).toEqual([]);
    expect(await veilles()).toHaveLength(1);

    // La visite lève la veille ; trente jours plus tard, une nouvelle veille ne renvoie pas l'avis de la même résiliation.
    expect((await appel("/moi", { jeton: t.jeton })).statut).toBe(200);
    expect(await ligne(t.titulaire)).toMatchObject({ veille_le: null, vu_le: debutDuJour(Date.now()) });
    await env.ANNUAIRE.prepare("UPDATE titulaires SET vu_le = ? WHERE id = ?").bind(debutDuJour(Date.now() - 31 * JOUR), t.titulaire).run();
    expect((await passage(env, Date.now(), "ouverte")).veilles).toEqual([t.titulaire]);
    expect(await veilles()).toHaveLength(1);
  });

  it("trop tôt : 29 jours sans visite, ou une visite récente", async () => {
    const { t } = await resilie();
    await reculer(t.titulaire, 29);
    expect((await passage(env, Date.now(), "ouverte")).examines).toBe(0);
    await env.ANNUAIRE.prepare("UPDATE titulaires SET sans_le = ?, vu_le = ? WHERE id = ?").bind(Date.now() - 60 * JOUR, debutDuJour(Date.now() - 10 * JOUR), t.titulaire).run();
    expect((await passage(env, Date.now(), "ouverte")).examines).toBe(0);
    expect((await ligne(t.titulaire)).veille_le).toBeNull();
    expect(await veilles()).toHaveLength(0);
  });

  it("un abonnement encore vivant chez Stripe, l'annuaire en retard : rien n'est écrit", async () => {
    const { t } = await abonne();
    // Un événement perdu : l'annuaire dit « sans » alors que Stripe a un abonnement actif.
    await env.ANNUAIRE.prepare("UPDATE titulaires SET statut = 'sans' WHERE id = ?").bind(t.titulaire).run();
    await reculer(t.titulaire, 40);
    const r = await passage(env, Date.now(), "ouverte");
    expect(r).toMatchObject({ veilles: [], vivants: [t.titulaire] });
    expect((await ligne(t.titulaire)).veille_le).toBeNull();
    expect(await veilles()).toHaveLength(0);
  });

  it("un premier paiement en attente ou une pause chez Stripe empêchent aussi la veille", async () => {
    for (const status of ["incomplete", "paused"]) {
      const { t, sub } = await abonne();
      await changer(sub.id, { status });
      await env.ANNUAIRE.prepare("UPDATE titulaires SET statut = 'sans' WHERE id = ?").bind(t.titulaire).run();
      await reculer(t.titulaire, 40);
      // Seul ce qui prouve le blocage côté Stripe : sans lui, l'instance refuserait encore, et rien ne se verrait ailleurs.
      expect((await passage(env, Date.now(), "ouverte")).vivants).toContain(t.titulaire);
      expect((await ligne(t.titulaire)).veille_le).toBeNull();
      await env.ANNUAIRE.prepare("UPDATE titulaires SET coupe = 1 WHERE id = ?").bind(t.titulaire).run();
    }
    expect(await veilles()).toHaveLength(0);
  });

  it("l'instance n'est pas sans abonnement (un accès offert) : la veille posée est retirée, aucun avis", async () => {
    const { t } = await resilie();
    expect((await appel("/interne/admin/offert", { jeton: ADMIN, corps: { titulaire: t.titulaire, offre: "pro" } })).statut).toBe(200);
    // L'annuaire relu de travers (« sans » alors que l'instance est offerte) : l'instance a le dernier mot.
    await env.ANNUAIRE.prepare("UPDATE titulaires SET statut = 'sans' WHERE id = ?").bind(t.titulaire).run();
    await reculer(t.titulaire, 40);
    const r = await passage(env, Date.now(), "ouverte");
    expect(r).toMatchObject({ veilles: [], refuses: [t.titulaire] });
    expect((await ligne(t.titulaire)).veille_le).toBeNull();
    expect(await veilles()).toHaveLength(0);
  });

  it("l'avis déjà parti pour cette résiliation (une veille perdue dans l'annuaire) : la veille reposée, pas de second avis", async () => {
    const { t } = await resilie();
    await reculer(t.titulaire, 40);
    await passage(env, Date.now(), "ouverte");
    expect(await veilles()).toHaveLength(1);
    await env.ANNUAIRE.prepare("UPDATE titulaires SET veille_le = NULL WHERE id = ?").bind(t.titulaire).run();
    expect((await passage(env, Date.now(), "ouverte")).veilles).toEqual([t.titulaire]);
    expect((await ligne(t.titulaire)).veille_le).not.toBeNull();
    expect(await veilles()).toHaveLength(1);
    const avis = await runInDurableObject(await instanceDe(env, t.titulaire, "europe"), async (_i, etat) =>
      etat.storage.sql.exec("SELECT valeur FROM reglages WHERE cle = 'veille_avis'").toArray(),
    );
    const l = await ligne(t.titulaire);
    expect(avis).toEqual([{ valeur: `${l.sans_le}:${effacementLe({ sans_le: l.sans_le, vu_le: l.vu_le })}` }]);
  });

  it("l'envoi en panne : la veille retirée, l'avis oublié ; le passage suivant le renvoie", async () => {
    const { t } = await resilie();
    await reculer(t.titulaire, 40);
    await env.FAUX.fetch("https://x/__courriels", { method: "POST", body: JSON.stringify({ panne: true }) });
    try {
      expect(await passage(env, Date.now(), "ouverte")).toMatchObject({ veilles: [], echecs: [t.titulaire] });
    } finally {
      await env.FAUX.fetch("https://x/__courriels", { method: "POST", body: JSON.stringify({ panne: false }) });
    }
    expect((await ligne(t.titulaire)).veille_le).toBeNull();
    expect((await passage(env, Date.now(), "ouverte")).veilles).toEqual([t.titulaire]);
    expect(await veilles()).toHaveLength(1);
  });

  it("l'envoi en panne pour tous : le passage s'arrête au cinquième échec de suite, même avec des refus entre eux", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 7; i++) {
      const { t } = await resilie();
      await reculer(t.titulaire, 40);
      ids.push(t.titulaire);
    }
    // Le passage les parcourt par identifiant : l'accès offert au troisième, un refus au milieu des échecs, qui ne remet pas
    // leur compte à zéro (sans quoi le passage irait au bout des sept).
    ids.sort();
    expect((await appel("/interne/admin/offert", { jeton: ADMIN, corps: { titulaire: ids[2], offre: "pro" } })).statut).toBe(200);
    await env.ANNUAIRE.prepare("UPDATE titulaires SET statut = 'sans' WHERE id = ?").bind(ids[2]).run();
    await env.FAUX.fetch("https://x/__courriels", { method: "POST", body: JSON.stringify({ panne: true }) });
    try {
      const r = await passage(env, Date.now(), "ouverte", "");
      expect(r.echecs).toEqual([ids[0], ids[1], ids[3], ids[4], ids[5]]);
      expect(r.examines).toBe(6);
      expect(r.refuses).toEqual([ids[2]]);
      // Le septième n'a pas été vu.
      expect(r.veilles).toEqual([]);
    } finally {
      await env.FAUX.fetch("https://x/__courriels", { method: "POST", body: JSON.stringify({ panne: false }) });
    }
    for (const id of ids) expect((await ligne(id)).veille_le).toBeNull();
  });

  it("une nouvelle résiliation après une veille : un nouvel avis, avec sa date", async () => {
    const { t } = await resilie();
    await reculer(t.titulaire, 100);
    await passage(env, Date.now(), "ouverte");
    expect(await veilles()).toHaveLength(1);
    // Réabonné puis résilié de nouveau il y a 40 jours, sans visite depuis (la date posée comme le ferait l'annuaire).
    // La première veille date de 70 jours, le temps mis en arrière comme le reste.
    await env.ANNUAIRE.prepare("UPDATE titulaires SET veille_le = ?, sans_le = ?, vu_le = ? WHERE id = ?")
      .bind(Date.now() - 70 * JOUR, Date.now() - 40 * JOUR, debutDuJour(Date.now() - 50 * JOUR), t.titulaire)
      .run();
    expect((await passage(env, Date.now(), "ouverte")).veilles).toEqual([t.titulaire]);
    expect(await veilles()).toHaveLength(2);
  });

  it("la file : chaque candidat vu une fois, quel que soit le départ, et pas plus de 200 par passage", async () => {
    const ids: string[] = [];
    const inserer = async (n: number) => {
      for (let i = 0; i < n; i++) {
        const id = `t_${crypto.randomUUID().replace(/-/g, "")}`;
        ids.push(id);
        // Des clients inconnus du faux Stripe (aucun abonnement) : listés à vide, jamais touchés.
        await env.ANNUAIRE.prepare(
          "INSERT INTO titulaires (id, empreinte_courriel, pays, zone, offre, etat, stripe_client, cree_le, statut, stripe_mode, sans_le, vu_le) VALUES (?, ?, 'CH', 'europe', 'aucune', 'actif', ?, 0, 'sans', 'reel', ?, NULL)",
        )
          .bind(id, `e-${id}`, `cus_${id}`, Date.now() - 60 * JOUR)
          .run();
      }
    };
    await inserer(120);
    const tries = [...ids].sort();
    for (const depart of ["", tries[0], tries[57], tries[119], "t_ffff"]) {
      const r = await passage(env, Date.now(), "a-vide", depart);
      expect(r.examines).toBe(120);
      expect(r.lotPlein).toBe(false);
      expect([...r.veilles].sort()).toEqual(tries);
    }
    await inserer(130);
    const r = await passage(env, Date.now(), "a-vide", tries[57]);
    expect(r).toMatchObject({ examines: 200, lotPlein: true });
    expect(new Set(r.veilles).size).toBe(200);
    expect(await veilles()).toHaveLength(0);
  });
});
