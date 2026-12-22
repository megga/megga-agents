// L'avis des onze mois face au faux Stripe (src/porte/effacement.ts, conditions § 11), en paiement réel simulé : un abonné qui
// résilie, passe en veille et ne revient pas, averti une seule fois avec la date de l'effacement ; à vide, rien n'est écrit ; la
// visite qui lève l'avis, et l'avis suivant qui annonce la nouvelle date ; et les comptes que le passage laisse : pas en veille,
// un abonnement encore vivant chez Stripe, un accès offert, l'envoi en panne. Puis le compte né en paiement réel et jamais
// abonné. RIEN N'EST EFFACÉ par cette pièce.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../../src/porte/instances";
import { avisLe, passage } from "../../src/porte/effacement";
import { annonceLe, effacementLe, passage as passageVeille } from "../../src/porte/veille";
import { moisApres } from "../../src/porte/stripe";
import { hmac } from "../../src/titulaire/chiffrement";
import { dateFr, francais } from "../../commun/courriels";
import { lireConfig } from "../../commun/config";
import type { Magasin } from "../../src/titulaire/magasin";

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
  const r = await appel("/inscription", { corps: { courriel: `avis-effacement${++numero}@exemple.ch`, prenom: "Camille", pays: "CH", accord_ue: true, consentements: { traitement: true, comptes: true } } });
  expect(r.statut).toBe(201);
  return r.corps as { titulaire: string; jeton: string };
}

const faux = (chemin: string, corps?: unknown) => env.STRIPE_API!.fetch(`https://api.stripe.com${chemin}`, corps === undefined ? {} : { method: "POST", body: JSON.stringify(corps) });
const etatStripe = async (): Promise<Json> => (await (await faux("/__etat")).json()) as Json;
const changer = async (sub: string, o: Json): Promise<Json> => (await (await faux(`/__abonnement/${sub}`, o)).json()) as Json;
const courriels = async (): Promise<Json[]> => (await (await env.FAUX.fetch("https://x/__courriels")).json()) as Json[];
const veilles = async () => (await courriels()).filter((c) => c.sujet === "Votre compte est en veille");
const avisEnvoyes = async () => (await courriels()).filter((c) => String(c.sujet).replace(/\u00A0/g, " ").startsWith("Votre compte sera effacé le "));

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

const ligne = (t: string) => env.ANNUAIRE.prepare("SELECT statut, stripe_mode, sans_le, vu_le, veille_le, avis_effacement_le FROM titulaires WHERE id = ?").bind(t).first<Json>() as Promise<Json>;
/** Le compte reculé dans le temps : la fin de l'abonnement et la dernière visite il y a `jours` jours. */
const reculer = (t: string, jours: number) =>
  env.ANNUAIRE.prepare("UPDATE titulaires SET sans_le = ?, vu_le = ? WHERE id = ?").bind(Date.now() - jours * JOUR, debutDuJour(Date.now() - jours * JOUR), t).run();

/** Le réglage de l'instance qui garde la date annoncée. */
const annonceGardee = async (t: string) =>
  (await runInDurableObject(await instanceDe(env, t, "europe"), async (_i, etat) =>
    etat.storage.sql.exec("SELECT valeur FROM reglages WHERE cle = 'effacement_avis'").toArray(),
  )) as { valeur: string }[];

/** Un compte résilié il y a `jours` jours, sans visite depuis, mis en veille par le vrai passage, la veille reculée de dix jours. */
async function enVeille(jours: number) {
  const x = await resilie();
  await reculer(x.t.titulaire, jours);
  expect((await passageVeille(env, Date.now(), "ouverte")).veilles).toContain(x.t.titulaire);
  await env.ANNUAIRE.prepare("UPDATE titulaires SET veille_le = veille_le - ? WHERE id = ?").bind(10 * JOUR, x.t.titulaire).run();
  return x;
}

/** La valeur gardée par l'instance, découpée. */
const gardee = async (t: string) => {
  const [g] = await annonceGardee(t);
  const [sans, du, annonce, fuseau, etat] = (g?.valeur ?? "").split(":");
  return { sans: Number(sans), du: Number(du), annonce: Number(annonce), fuseau, etat };
};

const panne = (oui: boolean) => env.FAUX.fetch("https://x/__courriels", { method: "POST", body: JSON.stringify({ panne: oui }) });

/** Une page de paiement ouverte puis quittée : un client chez Stripe, aucun abonnement. Rend le client. */
async function pageQuittee(t: { titulaire: string; jeton: string }): Promise<string> {
  expect((await appel("/paiement/commencer", { jeton: t.jeton, corps: { offre: "plus", rythme: "mois" } })).statut).toBe(200);
  const l = await env.ANNUAIRE.prepare("SELECT stripe_client, stripe_mode, abonnement, statut, sans_le FROM titulaires WHERE id = ?").bind(t.titulaire).first<Json>();
  expect(l).toEqual({ stripe_client: expect.any(String), stripe_mode: "reel", abonnement: null, statut: "sans", sans_le: null });
  return l!.stripe_client;
}

/** Le même client, avec un abonnement chez Stripe que l'annuaire n'a jamais vu (ses événements perdus), dans l'état donné. */
async function abonnementPerdu(client: string, status: string): Promise<void> {
  const session = Object.values((await etatStripe()).sessions as Record<string, Json>).find((s) => s.customer === client)!;
  const sub = (await (await faux("/__payer", { session: session.id })).json()) as Json;
  await changer(sub.id, { status });
}

/**
 * Un compte né en paiement réel il y a `jours` jours et jamais abonné, sans client chez Stripe ou (`client`) avec une page de
 * paiement ouverte puis quittée, sans visite depuis autant, mis en veille par le vrai passage, la veille reculée de dix jours.
 */
async function jamaisEnVeille(jours: number, client = false) {
  const t = await inscrire();
  const cus = client ? await pageQuittee(t) : null;
  const jour = client ? debutDuJour(Date.now() - jours * JOUR) : null;
  await env.ANNUAIRE.prepare("UPDATE titulaires SET cree_le = ?, vu_le = ? WHERE id = ?").bind(Date.now() - jours * JOUR, jour, t.titulaire).run();
  // La visite gardée par l'instance reculée de même (l'ouverture de la page l'a notée aujourd'hui).
  if (client) await runInDurableObject(await instanceDe(env, t.titulaire, "europe"), async (_i, etat) => etat.storage.sql.exec("UPDATE reglages SET valeur = ? WHERE cle = 'vu_le'", String(jour)));
  expect((await passageVeille(env, Date.now(), "ouverte")).veilles).toContain(t.titulaire);
  await env.ANNUAIRE.prepare("UPDATE titulaires SET veille_le = veille_le - ? WHERE id = ?").bind(10 * JOUR, t.titulaire).run();
  const { cree_le } = (await env.ANNUAIRE.prepare("SELECT cree_le FROM titulaires WHERE id = ?").bind(t.titulaire).first<Json>())!;
  return { t, id: t.titulaire, cus, cree_le: cree_le as number, vu_le: jour };
}

/**
 * L'annuaire, avec un geste joué une fois, juste après la lecture des candidats : ce qui arrive entre la lecture et l'écriture.
 */
function entreLectureEtEcriture(geste: () => Promise<unknown>): typeof env {
  let fait = false;
  const base = env.ANNUAIRE;
  const annuaire = new Proxy(base, {
    get(o, c) {
      if (c !== "prepare") {
        const v = Reflect.get(o, c);
        return typeof v === "function" ? v.bind(o) : v;
      }
      return (sql: string) => {
        if (!/^SELECT .* WHERE etat = 'actif' .* ORDER BY id LIMIT/.test(sql)) return base.prepare(sql);
        return {
          bind: (...valeurs: unknown[]) => ({
            all: async () => {
              const r = await base.prepare(sql).bind(...valeurs).all();
              if (r.results.length && !fait) {
                fait = true;
                await geste();
              }
              return r;
            },
          }),
        };
      };
    },
  });
  return { ...env, ANNUAIRE: annuaire };
}

beforeEach(async () => {
  await faux("/__remettre", {});
  await env.FAUX.fetch("https://x/__courriels", { method: "DELETE" });
  // Chaque essai ne voit que ses comptes : ceux des essais d'avant sortent de la file.
  await env.ANNUAIRE.prepare("UPDATE titulaires SET coupe = 1 WHERE statut = 'sans'").run();
});

describe("l'avis des onze mois, paiement réel simulé", () => {
  it("en veille et absent 345 jours : à vide rien ne bouge, ouvert un seul avis avec la date ; la visite le lève", async () => {
    const { t } = await enVeille(345);
    const l0 = await ligne(t.titulaire);

    const vide = await appel("/interne/admin/effacement", { jeton: ADMIN });
    expect(vide.statut).toBe(200);
    expect(vide.corps).toMatchObject({ mode: "a-vide", vivants: [], refuses: [], echecs: [] });
    expect(vide.corps.avis.map((a: Json) => a.id)).toEqual([t.titulaire]);
    expect((await ligne(t.titulaire)).avis_effacement_le).toBeNull();
    expect(await avisEnvoyes()).toHaveLength(0);

    const maintenant = Date.now();
    const r = await passage(env, maintenant, "ouverte");
    const annonce = annonceLe({ sans_le: l0.sans_le, vu_le: l0.vu_le }, maintenant);
    expect(r.avis).toEqual([{ id: t.titulaire, effacementLe: annonce }]);
    // Absent depuis 345 jours : les douze mois tombent avant un mois d'ici, la date annoncée est un mois après l'avis.
    expect(annonce).toBeGreaterThanOrEqual(moisApres(maintenant, 1));
    expect((await ligne(t.titulaire)).avis_effacement_le).toBe(maintenant);
    const envoyes = await avisEnvoyes();
    expect(envoyes).toHaveLength(1);
    expect(envoyes[0].sujet).toBe(francais(`Votre compte sera effacé le ${dateFr(new Date(annonce), "Europe/Zurich")}`));
    expect(await gardee(t.titulaire)).toEqual({
      sans: l0.sans_le,
      du: effacementLe({ sans_le: l0.sans_le, vu_le: l0.vu_le }),
      annonce,
      // Le fuseau de l'instance, gardé avec l'instant : la fin du jour annoncé se lira dans ce fuseau.
      fuseau: expect.stringMatching(/^[A-Za-z_]+\/[A-Za-z_]+$/),
      etat: "envoye",
    });
    // Le compte n'est pas effacé : cette pièce ne fait que prévenir.
    expect((await env.ANNUAIRE.prepare("SELECT etat FROM titulaires WHERE id = ?").bind(t.titulaire).first<Json>())?.etat).toBe("actif");

    // Un second passage ne refait rien, ni la marque perdue dans l'annuaire dix jours plus tard : l'instance répond « déjà »,
    // et le rapport donne la date de l'e-mail, pas une date recalculée.
    expect((await passage(env, Date.now(), "ouverte")).avis).toEqual([]);
    await env.ANNUAIRE.prepare("UPDATE titulaires SET avis_effacement_le = NULL WHERE id = ?").bind(t.titulaire).run();
    expect((await passage(env, Date.now() + 10 * JOUR, "ouverte")).avis).toEqual([{ id: t.titulaire, effacementLe: annonce }]);
    expect(await avisEnvoyes()).toHaveLength(1);

    // La visite lève l'avis et la veille.
    expect((await appel("/moi", { jeton: t.jeton })).statut).toBe(200);
    expect(await ligne(t.titulaire)).toMatchObject({ veille_le: null, avis_effacement_le: null });
    expect((await passage(env, Date.now(), "ouverte")).examines).toBe(0);
  });

  it("une visite après l'avis recule l'effacement : la veille reposée, un nouvel avis avec la nouvelle date", async () => {
    const { t } = await enVeille(345);
    await passage(env, Date.now(), "ouverte");
    expect(await avisEnvoyes()).toHaveLength(1);
    const premier = await gardee(t.titulaire);
    // Le titulaire revient aujourd'hui, puis plus jamais : la veille repasse 40 jours plus tard (son avis de la même
    // résiliation est déjà parti), et l'avis onze mois après cette visite, avec la nouvelle date.
    expect((await appel("/moi", { jeton: t.jeton })).statut).toBe(200);
    expect((await passage(env, Date.now(), "ouverte")).examines).toBe(0);
    expect((await passageVeille(env, Date.now() + 40 * JOUR, "ouverte")).veilles).toEqual([t.titulaire]);
    // Une semaine après la veille reposée, pas avant.
    expect((await passage(env, Date.now() + 46 * JOUR, "ouverte")).examines).toBe(0);
    const l = await ligne(t.titulaire);
    // Dix mois après la visite : trop tôt.
    expect((await passage(env, Date.now() + 305 * JOUR, "ouverte")).avis).toEqual([]);
    const plusTard = Date.now() + 340 * JOUR;
    expect((await passage(env, plusTard, "ouverte")).avis).toEqual([{ id: t.titulaire, effacementLe: annonceLe({ sans_le: l.sans_le, vu_le: l.vu_le }, plusTard) }]);
    expect(await avisEnvoyes()).toHaveLength(2);
    const second = await gardee(t.titulaire);
    expect(second.etat).toBe("envoye");
    expect(second.du).toBeGreaterThan(premier.annonce + 300 * JOUR);
    expect(second.annonce).toBeGreaterThan(premier.annonce + 300 * JOUR);
  });

  it("à l'heure : l'avis le jour des onze mois, pas un instant avant, et la date annoncée est celle des douze mois", async () => {
    const { t } = await enVeille(300);
    const l = await ligne(t.titulaire);
    const signe = { sans_le: l.sans_le, vu_le: l.vu_le };
    // Après le tri de l'annuaire (330 jours), mais avant les onze mois : c'est la règle qui refuse, pas la requête.
    const avant = await passage(env, avisLe(signe) - 1, "ouverte");
    expect(avant.examines).toBe(1);
    expect(avant.avis).toEqual([]);
    const r = await passage(env, avisLe(signe), "ouverte");
    expect(r.avis).toEqual([{ id: t.titulaire, effacementLe: effacementLe(signe) }]);
    expect(annonceLe(signe, avisLe(signe))).toBe(effacementLe(signe));
    expect(await gardee(t.titulaire)).toMatchObject({ du: effacementLe(signe), annonce: effacementLe(signe), etat: "envoye" });
    // La marque perdue : « déjà » à égalité, aucun second e-mail.
    await env.ANNUAIRE.prepare("UPDATE titulaires SET avis_effacement_le = NULL WHERE id = ?").bind(t.titulaire).run();
    expect((await passage(env, avisLe(signe) + JOUR, "ouverte")).avis).toEqual([{ id: t.titulaire, effacementLe: effacementLe(signe) }]);
    expect(await avisEnvoyes()).toHaveLength(1);
  });

  it("une veille posée il y a moins d'une semaine : pas encore d'avis", async () => {
    const { t } = await enVeille(400);
    await env.ANNUAIRE.prepare("UPDATE titulaires SET veille_le = ? WHERE id = ?").bind(Date.now() - 6 * JOUR, t.titulaire).run();
    expect((await passage(env, Date.now(), "ouverte")).examines).toBe(0);
    expect((await passage(env, Date.now() + 2 * JOUR, "ouverte")).avis.map((a) => a.id)).toEqual([t.titulaire]);
  });

  it("un envoi interrompu (« en-cours » retrouvé) : l'avis repart, un doublon plutôt qu'une perte", async () => {
    const { t } = await enVeille(345);
    const l = await ligne(t.titulaire);
    await runInDurableObject(await instanceDe(env, t.titulaire, "europe"), async (_i, etat) => {
      etat.storage.sql.exec(
        "INSERT OR REPLACE INTO reglages (cle, valeur) VALUES ('effacement_avis', ?)",
        `${l.sans_le}:${effacementLe({ sans_le: l.sans_le, vu_le: l.vu_le })}:${Date.now() + 30 * JOUR}:Europe/Zurich:en-cours`,
      );
    });
    expect((await passage(env, Date.now(), "ouverte")).avis.map((a) => a.id)).toEqual([t.titulaire]);
    expect(await avisEnvoyes()).toHaveLength(1);
    expect((await gardee(t.titulaire)).etat).toBe("envoye");
  });

  it("une visite après la lecture de la porte : l'instance relit l'annuaire et n'écrit rien", async () => {
    const { t } = await enVeille(345);
    const l = await ligne(t.titulaire);
    const signe = { sans_le: l.sans_le, vu_le: l.vu_le };
    const demande = { sansLe: l.sans_le, effacementLe: effacementLe(signe), annonce: annonceLe(signe, Date.now()), vuLe: l.vu_le, veilleLe: l.veille_le, jamais: false };
    // Le titulaire revient entre la lecture de la porte et la demande à l'instance.
    expect((await appel("/moi", { jeton: t.jeton })).statut).toBe(200);
    const moi = await instanceDe(env, t.titulaire, "europe");
    expect(await moi.avisEffacement(demande)).toEqual({ issue: "refuse" });
    expect(await avisEnvoyes()).toHaveLength(0);
    expect(await annonceGardee(t.titulaire)).toEqual([]);
    // Le témoin : un autre compte, la même demande faite sur sa ligne telle qu'elle est, part.
    const autre = await enVeille(345);
    const la = await ligne(autre.t.titulaire);
    const sa = { sans_le: la.sans_le, vu_le: la.vu_le };
    const rendu = await (await instanceDe(env, autre.t.titulaire, "europe")).avisEffacement({
      sansLe: la.sans_le,
      effacementLe: effacementLe(sa),
      annonce: annonceLe(sa, Date.now()),
      vuLe: la.vu_le,
      veilleLe: la.veille_le,
      jamais: false,
    });
    expect(rendu.issue).toBe("envoye");
    expect(await avisEnvoyes()).toHaveLength(1);
  });

  it("le fuseau du titulaire sert à la date de l'e-mail, et il est gardé avec elle", async () => {
    const { t } = await enVeille(345);
    await runInDurableObject(await instanceDe(env, t.titulaire, "europe"), async (o) => {
      const m = (o as unknown as { m: Magasin }).m;
      m.poserConfig(lireConfig({ ...m.config(), fuseau: "Pacific/Kiritimati" }));
    });
    const maintenant = Date.now();
    const [a] = (await passage(env, maintenant, "ouverte")).avis;
    expect(a.id).toBe(t.titulaire);
    expect(await gardee(t.titulaire)).toMatchObject({ annonce: a.effacementLe, fuseau: "Pacific/Kiritimati", etat: "envoye" });
    const [envoye] = await avisEnvoyes();
    expect(envoye.sujet).toBe(francais(`Votre compte sera effacé le ${dateFr(new Date(a.effacementLe), "Pacific/Kiritimati")}`));
  });

  it("une coupure après la lecture de la porte : l'instance relit l'annuaire et n'écrit rien", async () => {
    const { t } = await enVeille(345);
    const l = await ligne(t.titulaire);
    const signe = { sans_le: l.sans_le, vu_le: l.vu_le };
    await env.ANNUAIRE.prepare("UPDATE titulaires SET coupe = 1 WHERE id = ?").bind(t.titulaire).run();
    const rendu = await (await instanceDe(env, t.titulaire, "europe")).avisEffacement({
      sansLe: l.sans_le,
      effacementLe: effacementLe(signe),
      annonce: annonceLe(signe, Date.now()),
      vuLe: l.vu_le,
      veilleLe: l.veille_le,
      jamais: false,
    });
    expect(rendu).toEqual({ issue: "refuse" });
    expect(await avisEnvoyes()).toHaveLength(0);
    expect(await annonceGardee(t.titulaire)).toEqual([]);
    expect((await ligne(t.titulaire)).avis_effacement_le).toBeNull();
  });

  it("deux passages en même temps : un seul e-mail, la marque posée", async () => {
    const { t } = await enVeille(345);
    const maintenant = Date.now();
    const [a, b] = await Promise.all([passage(env, maintenant, "ouverte", ""), passage(env, maintenant + 1, "ouverte", "")]);
    expect([...a.avis, ...b.avis].map((x) => x.id)).toEqual([t.titulaire, t.titulaire]);
    expect(await avisEnvoyes()).toHaveLength(1);
    expect([maintenant, maintenant + 1]).toContain((await ligne(t.titulaire)).avis_effacement_le);
  });

  // L'écriture conditionnelle de la marque (même `vu_le`, même `veille_le`) n'est pas jouée au bon instant ici : l'essai montre
  // seulement qu'après un avis parti, une visite laisse le compte sans marque et hors de la file.
  it("un avis parti puis une visite avant tout passage : aucune marque, le compte sort de la file", async () => {
    const { t } = await enVeille(345);
    const l = await ligne(t.titulaire);
    const signe = { sans_le: l.sans_le, vu_le: l.vu_le };
    const rendu = await (await instanceDe(env, t.titulaire, "europe")).avisEffacement({
      sansLe: l.sans_le,
      effacementLe: effacementLe(signe),
      annonce: annonceLe(signe, Date.now()),
      vuLe: l.vu_le,
      veilleLe: l.veille_le,
      jamais: false,
    });
    expect(rendu.issue).toBe("envoye");
    expect((await appel("/moi", { jeton: t.jeton })).statut).toBe(200);
    expect((await passage(env, Date.now(), "ouverte")).examines).toBe(0);
    expect((await ligne(t.titulaire)).avis_effacement_le).toBeNull();
  });

  it("trop tôt, ou jamais mis en veille : rien", async () => {
    const { t } = await enVeille(300);
    expect((await passage(env, Date.now(), "ouverte")).avis).toEqual([]);
    // Absent depuis un an, mais la veille n'a jamais été posée (VEILLE fermée) : pas d'avis d'effacement.
    const x = await resilie();
    await reculer(x.t.titulaire, 400);
    const r = await passage(env, Date.now(), "ouverte");
    expect(r.examines).toBe(0);
    expect((await ligne(t.titulaire)).avis_effacement_le).toBeNull();
    expect((await ligne(x.t.titulaire)).avis_effacement_le).toBeNull();
    expect(await avisEnvoyes()).toHaveLength(0);
  });

  it("une veille posée dans l'annuaire sans que son avis soit parti : l'instance refuse, aucune marque posée", async () => {
    const { t } = await resilie();
    await reculer(t.titulaire, 345);
    await env.ANNUAIRE.prepare("UPDATE titulaires SET veille_le = ? WHERE id = ?").bind(Date.now() - 10 * JOUR, t.titulaire).run();
    expect(await passage(env, Date.now(), "ouverte")).toMatchObject({ avis: [], refuses: [t.titulaire] });
    expect((await ligne(t.titulaire)).avis_effacement_le).toBeNull();
    expect(await avisEnvoyes()).toHaveLength(0);
  });

  it("un abonnement encore vivant chez Stripe, l'annuaire en retard : rien n'est écrit", async () => {
    const { t, sub } = await enVeille(345);
    // Un événement perdu : réabonné chez Stripe, l'annuaire dit encore « sans ».
    await changer(sub.id, { status: "active" });
    expect(await passage(env, Date.now(), "ouverte")).toMatchObject({ avis: [], vivants: [t.titulaire] });
    expect((await ligne(t.titulaire)).avis_effacement_le).toBeNull();
    expect(await avisEnvoyes()).toHaveLength(0);
  });

  it("l'instance n'est pas sans abonnement (un accès offert) : aucune marque posée, aucun avis", async () => {
    const { t } = await enVeille(345);
    expect((await appel("/interne/admin/offert", { jeton: ADMIN, corps: { titulaire: t.titulaire, offre: "pro" } })).statut).toBe(200);
    // L'annuaire relu de travers (« sans » alors que l'instance est offerte) : l'instance a le dernier mot.
    await env.ANNUAIRE.prepare("UPDATE titulaires SET statut = 'sans' WHERE id = ?").bind(t.titulaire).run();
    expect(await passage(env, Date.now(), "ouverte")).toMatchObject({ avis: [], refuses: [t.titulaire] });
    expect((await ligne(t.titulaire)).avis_effacement_le).toBeNull();
    expect(await avisEnvoyes()).toHaveLength(0);
  });

  it("l'envoi en panne : aucune marque posée, la date oubliée ; le passage suivant envoie", async () => {
    const { t } = await enVeille(345);
    await panne(true);
    try {
      expect(await passage(env, Date.now(), "ouverte")).toMatchObject({ avis: [], echecs: [t.titulaire] });
    } finally {
      await panne(false);
    }
    expect((await ligne(t.titulaire)).avis_effacement_le).toBeNull();
    expect(await annonceGardee(t.titulaire)).toEqual([{ valeur: "" }]);
    expect((await passage(env, Date.now(), "ouverte")).avis.map((a) => a.id)).toEqual([t.titulaire]);
    expect(await avisEnvoyes()).toHaveLength(1);
  });

  it("un avis en retard (le passage resté fermé) annonce une date un mois plus tard, jamais une date passée", async () => {
    const { t } = await enVeille(420);
    const maintenant = Date.now();
    const r = await passage(env, maintenant, "ouverte");
    expect(r.avis).toEqual([{ id: t.titulaire, effacementLe: moisApres(maintenant, 1) }]);
    const [envoye] = await avisEnvoyes();
    expect(envoye.sujet).toBe(francais(`Votre compte sera effacé le ${dateFr(new Date(moisApres(maintenant, 1)), "Europe/Zurich")}`));
  });
});

describe("l'avis des onze mois d'un compte né en paiement réel et jamais abonné", () => {
  /** Laissé : aucune marque, aucun e-mail. */
  const laisse = async (id: string) => {
    expect((await ligne(id)).avis_effacement_le).toBeNull();
    expect(await avisEnvoyes()).toHaveLength(0);
  };

  it.each([["sans client chez Stripe", false], ["avec un client sans abonnement", true]])("%s : à vide rien ne bouge, ouvert un seul avis, compté depuis la naissance ou la visite ; la visite le lève", async (_nom, client) => {
    const { t, id, cree_le, vu_le } = await jamaisEnVeille(345, client);
    const repere = { sans_le: null, cree_le, vu_le };
    expect((await appel("/interne/admin/effacement", { jeton: ADMIN })).corps.avis.map((a: Json) => a.id)).toEqual([id]);
    await laisse(id);

    const maintenant = Date.now();
    const annonce = annonceLe(repere, maintenant);
    expect((await passage(env, maintenant, "ouverte")).avis).toEqual([{ id, effacementLe: annonce }]);
    expect(await ligne(id)).toMatchObject({ statut: "sans", sans_le: null, avis_effacement_le: maintenant });
    const envoyes = await avisEnvoyes();
    expect(envoyes.map((c) => c.sujet)).toEqual([francais(`Votre compte sera effacé le ${dateFr(new Date(annonce), "Europe/Zurich")}`)]);
    expect(await gardee(id)).toMatchObject({ sans: cree_le, du: effacementLe(repere), annonce, etat: "envoye" });
    if (!client) expect(await (await faux("/__journal")).json()).toEqual([]);

    expect((await passage(env, Date.now(), "ouverte")).avis).toEqual([]);
    expect((await appel("/moi", { jeton: t.jeton })).statut).toBe(200);
    expect(await ligne(id)).toMatchObject({ veille_le: null, avis_effacement_le: null });
    expect((await passage(env, Date.now(), "ouverte")).examines).toBe(0);
    expect(await avisEnvoyes()).toHaveLength(1);
  });

  it("à l'heure : le jour des onze mois depuis la naissance, pas un instant avant", async () => {
    const { id, cree_le } = await jamaisEnVeille(300);
    const repere = { sans_le: null, cree_le, vu_le: null };
    expect(await passage(env, avisLe(repere) - 1, "ouverte")).toMatchObject({ examines: 1, avis: [] });
    await laisse(id);
    expect((await passage(env, avisLe(repere), "ouverte")).avis).toEqual([{ id, effacementLe: effacementLe(repere) }]);
  });

  it("un abonnement trouvé chez Stripe depuis la veille, vivant ou fini : laissé", async () => {
    for (const [status, place] of [["active", "vivants"], ["canceled", "refuses"]] as const) {
      const { id, cus } = await jamaisEnVeille(345, true);
      await abonnementPerdu(cus!, status);
      for (const mode of ["a-vide", "ouverte"] as const) {
        const r = await passage(env, Date.now(), mode);
        expect(r.avis).toEqual([]);
        expect(r[place]).toEqual([id]);
      }
      await laisse(id);
      await env.ANNUAIRE.prepare("UPDATE titulaires SET coupe = 1 WHERE id = ?").bind(id).run();
    }
  });

  it("un accès offert puis retiré depuis la veille : l'instance refuse", async () => {
    const { id } = await jamaisEnVeille(345);
    for (const offre of ["pro", null]) expect((await appel("/interne/admin/offert", { jeton: ADMIN, corps: { titulaire: id, offre } })).statut).toBe(200);
    expect(await ligne(id)).toMatchObject({ statut: "sans", sans_le: null });
    expect((await passage(env, Date.now(), "ouverte")).avis).toEqual([]);
    // L'annuaire dirait-il encore la même veille, l'instance a le dernier mot.
    await env.ANNUAIRE.prepare("UPDATE titulaires SET veille_le = ? WHERE id = ?").bind(Date.now() - 10 * JOUR, id).run();
    expect(await passage(env, Date.now(), "ouverte")).toMatchObject({ avis: [], refuses: [id] });
    await laisse(id);
  });

  it("l'instance relit l'annuaire avant d'écrire : une date, un abonnement ou une autre naissance, et rien ne part", async () => {
    const { id, cree_le } = await jamaisEnVeille(345);
    const l = await ligne(id);
    const repere = { sans_le: null, cree_le, vu_le: null };
    const moi = await instanceDe(env, id, "europe");
    const demande = { sansLe: cree_le, effacementLe: effacementLe(repere), annonce: annonceLe(repere, Date.now()), vuLe: null, veilleLe: l.veille_le, jamais: true };
    for (const champs of ["sans_le = cree_le", "abonnement = 'sub_1'", "cree_le = cree_le - 1"]) {
      await env.ANNUAIRE.prepare(`UPDATE titulaires SET ${champs} WHERE id = ?`).bind(id).run();
      expect((await moi.avisEffacement(demande)).issue).toBe("refuse");
      await env.ANNUAIRE.prepare("UPDATE titulaires SET sans_le = NULL, abonnement = NULL, cree_le = ? WHERE id = ?").bind(cree_le, id).run();
    }
    // Une naissance donnée pour une fin d'abonnement : refusée aussi, l'annuaire n'a pas de date.
    expect((await moi.avisEffacement({ ...demande, jamais: false })).issue).toBe("refuse");
    await laisse(id);
    expect((await moi.avisEffacement(demande)).issue).toBe("envoye");
  });

  it("le compte bouge entre la lecture et l'écriture : aucune marque, aucun e-mail", async () => {
    for (const champs of ["stripe_client = 'cus_neuf', stripe_mode = 'reel', abonnement = 'sub_neuf'", `vu_le = ${debutDuJour(Date.now())}, veille_le = NULL`, "coupe = 1"]) {
      const { id } = await jamaisEnVeille(345);
      const e = entreLectureEtEcriture(() => env.ANNUAIRE.prepare(`UPDATE titulaires SET ${champs} WHERE id = ?`).bind(id).run());
      expect(await passage(e, Date.now(), "ouverte", "")).toMatchObject({ examines: 1, avis: [] });
      await laisse(id);
      await env.ANNUAIRE.prepare("UPDATE titulaires SET coupe = 1 WHERE id = ?").bind(id).run();
    }
  });
});
