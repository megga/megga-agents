// La veille d'un compte sans abonnement (src/porte/veille.ts, conditions § 11) : la règle seule, sans base, puis ce que la
// porte en fait avec le paiement coupé (rien), et la visite qui lève la veille. Le passage face à Stripe est dans
// test/paiement/veille.test.ts (PAIEMENT_ESSAI=1).

import { env, SELF } from "cloudflare:test";
import { describe, expect, it, vi } from "vitest";
import { concerne, CONCERNE, depuisLe, dernierSigne, effacementLe, entreEnVeille, type LigneVeille, modeVeille, passage, passageDuJour } from "../src/porte/veille";
import type { Env } from "../src/env";

const JOUR = 86_400_000;
const T0 = Date.UTC(2027, 0, 10, 9, 30);
const debutDuJour = (t: number) => t - (t % JOUR);

/** Un compte résilié à `fin`, venu pour la dernière fois le jour de `vu` (ou jamais). */
const ligne = (x: Partial<LigneVeille> = {}): LigneVeille => ({
  id: "t_1",
  zone: "europe",
  etat: "actif",
  coupe: 0,
  statut: "sans",
  stripe_mode: "reel",
  stripe_client: "cus_1",
  abonnement: "sub_1",
  offre: "aucune",
  cree_le: T0 - 200 * JOUR,
  sans_le: T0,
  vu_le: debutDuJour(T0),
  veille_le: null,
  ...x,
});

/** Un compte né en paiement réel à T0, jamais abonné, jamais revenu : ni date, ni abonnement, ni client chez Stripe. */
const jamais = (x: Partial<LigneVeille> = {}): LigneVeille => ligne({ stripe_mode: null, stripe_client: null, abonnement: null, cree_le: T0, sans_le: null, vu_le: null, ...x });

describe("la règle de la veille", () => {
  it("trente jours sans visite après la fin de l'abonnement : pas un instant plus tôt", () => {
    const l = ligne();
    // La visite du jour de la résiliation compte jusqu'à la fin de ce jour.
    expect(dernierSigne(l)).toBe(debutDuJour(T0) + JOUR);
    expect(entreEnVeille(l, dernierSigne(l) + 30 * JOUR - 1)).toBe(false);
    expect(entreEnVeille(l, dernierSigne(l) + 30 * JOUR)).toBe(true);
    // Jamais venu depuis l'inscription : la fin de l'abonnement seule.
    const absent = ligne({ vu_le: null });
    expect(entreEnVeille(absent, T0 + 30 * JOUR - 1)).toBe(false);
    expect(entreEnVeille(absent, T0 + 30 * JOUR)).toBe(true);
  });

  it("une visite après la résiliation repousse la veille de trente jours", () => {
    const l = ligne({ vu_le: debutDuJour(T0 + 20 * JOUR) });
    expect(entreEnVeille(l, T0 + 40 * JOUR)).toBe(false);
    expect(entreEnVeille(l, debutDuJour(T0 + 20 * JOUR) + 31 * JOUR)).toBe(true);
  });

  it("seulement un compte actif, non coupé, sans abonnement réel, avec une date de fin et un client chez Stripe", () => {
    const tard = T0 + 400 * JOUR;
    expect(entreEnVeille(ligne(), tard)).toBe(true);
    expect(entreEnVeille(ligne({ etat: "efface" }), tard)).toBe(false);
    expect(entreEnVeille(ligne({ coupe: 1 }), tard)).toBe(false);
    for (const statut of ["actif", "essai", "impaye", "pause", "offert", null]) expect(entreEnVeille(ligne({ statut }), tard)).toBe(false);
    expect(entreEnVeille(ligne({ stripe_mode: "test" }), tard)).toBe(false);
    expect(entreEnVeille(ligne({ stripe_mode: null }), tard)).toBe(false);
    expect(entreEnVeille(ligne({ stripe_client: null }), tard)).toBe(false);
    // Sans date, mais avec un abonnement connu : le jour de sa fin n'est pas connu, jamais en veille (0008).
    expect(entreEnVeille(ligne({ sans_le: null }), tard)).toBe(false);
    // Une date dans le futur ne vaut rien.
    expect(entreEnVeille(ligne({ sans_le: tard + JOUR }), tard)).toBe(false);
  });

  it("une seule veille par résiliation : celle d'une résiliation passée ne compte plus", () => {
    const tard = T0 + 400 * JOUR;
    expect(entreEnVeille(ligne({ veille_le: T0 + 31 * JOUR }), tard)).toBe(false);
    expect(entreEnVeille(ligne({ veille_le: T0 }), tard)).toBe(false);
    expect(entreEnVeille(ligne({ veille_le: T0 - JOUR }), tard)).toBe(true);
  });

  it("l'effacement annoncé : douze mois après le dernier signe de vie, que les visites reculent", () => {
    expect(effacementLe(ligne({ vu_le: null }))).toBe(Date.UTC(2028, 0, 10, 9, 30));
    // Venu le 1er février : douze mois après la fin de ce jour.
    expect(effacementLe(ligne({ vu_le: Date.UTC(2027, 1, 1) }))).toBe(Date.UTC(2028, 1, 2));
    // Le jour ramené à la fin d'un mois plus court, comme Stripe.
    expect(effacementLe({ sans_le: Date.UTC(2027, 1, 28, 12), vu_le: null })).toBe(Date.UTC(2028, 1, 28, 12));
    expect(effacementLe({ sans_le: Date.UTC(2028, 1, 29, 12), vu_le: null })).toBe(Date.UTC(2029, 1, 28, 12));
  });

  it("jamais abonné : trente jours depuis la naissance, que les visites reculent", () => {
    const l = jamais();
    expect(depuisLe(l)).toBe(T0);
    expect(entreEnVeille(l, T0 + 30 * JOUR - 1)).toBe(false);
    expect(entreEnVeille(l, T0 + 30 * JOUR)).toBe(true);
    // Une page de paiement ouverte puis quittée : un client réel chez Stripe, aucun abonnement.
    expect(entreEnVeille(jamais({ stripe_mode: "reel", stripe_client: "cus_1" }), T0 + 30 * JOUR)).toBe(true);
    // Venu vingt jours après sa naissance : trente jours après la fin de ce jour.
    const venu = jamais({ vu_le: debutDuJour(T0 + 20 * JOUR) });
    expect(entreEnVeille(venu, debutDuJour(T0 + 20 * JOUR) + 31 * JOUR - 1)).toBe(false);
    expect(entreEnVeille(venu, debutDuJour(T0 + 20 * JOUR) + 31 * JOUR)).toBe(true);
    // Une seule veille par absence, et une naissance datée du futur ne vaut rien.
    expect(entreEnVeille(jamais({ veille_le: T0 + 31 * JOUR }), T0 + 400 * JOUR)).toBe(false);
    expect(entreEnVeille(jamais({ cree_le: T0 + 500 * JOUR }), T0 + 400 * JOUR)).toBe(false);
    // Les douze mois de même : depuis la naissance, ou la dernière visite.
    expect(effacementLe(l)).toBe(Date.UTC(2028, 0, 10, 9, 30));
    expect(effacementLe(jamais({ vu_le: Date.UTC(2027, 1, 1) }))).toBe(Date.UTC(2028, 1, 2));
  });

  it("un abonnement qui a pris fin compte depuis sa fin, jamais depuis la naissance", () => {
    expect(depuisLe(ligne())).toBe(T0);
    expect(entreEnVeille(ligne({ vu_le: null }), T0 + 30 * JOUR - 1)).toBe(false);
  });

  it("une naissance ou une date absente de la lecture : rien, plutôt qu'un délai compté depuis zéro", () => {
    const sans = (x: LigneVeille, c: keyof LigneVeille) => ({ ...x, [c]: undefined }) as unknown as LigneVeille;
    expect(entreEnVeille(sans(jamais(), "cree_le"), T0 + 4000 * JOUR)).toBe(false);
    for (const c of ["sans_le", "abonnement", "stripe_client", "offre", "statut"] as const) expect(entreEnVeille(sans(jamais(), c), T0 + 4000 * JOUR)).toBe(false);
  });

  it("fermée par défaut : seuls « a-vide » et « ouverte » écrits tels quels ouvrent quelque chose", () => {
    expect(modeVeille({} as Env)).toBe("fermee");
    expect(modeVeille({ VEILLE: "ouvert" } as Env)).toBe("fermee");
    expect(modeVeille({ VEILLE: "OUVERTE" } as Env)).toBe("fermee");
    expect(modeVeille({ VEILLE: "a-vide" } as Env)).toBe("a-vide");
    expect(modeVeille({ VEILLE: "ouverte" } as Env)).toBe("ouverte");
  });
});

async function inscrire() {
  const r = await SELF.fetch("https://clone.megga.ai/inscription", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ courriel: `veille${crypto.randomUUID().slice(0, 8)}@exemple.ch`, prenom: "Camille", pays: "CH", accord_ue: true, consentements: { traitement: true, comptes: true } }),
  });
  expect(r.status).toBe(201);
  return (await r.json()) as { titulaire: string; jeton: string };
}

describe("les comptes concernés : la règle et la requête disent la même chose", () => {
  const reel = { stripe_mode: "reel", stripe_client: "cus_1" };
  const cas: [string, LigneVeille, boolean][] = [
    ["un abonnement réel fini, daté", ligne(), true],
    ["jamais abonné, sans client chez Stripe", jamais(), true],
    ["jamais abonné, avec un client réel", jamais(reel), true],
    ["né avant le paiement", jamais({ statut: null, offre: "free" }), false],
    ["né avant le paiement, l'offre seule passée à aucune", jamais({ statut: null }), false],
    ["une offre gratuite restée", jamais({ offre: "free" }), false],
    ["un abonnement connu, sans date", jamais({ ...reel, abonnement: "sub_1" }), false],
    ["un abonnement connu, sans date ni client", jamais({ abonnement: "sub_1" }), false],
    ["un client de test", jamais({ stripe_mode: "test", stripe_client: "cus_1" }), false],
    ["le mode test sans client", jamais({ stripe_mode: "test" }), false],
    ["un client sans mode (payé avant le lot 3)", jamais({ stripe_client: "cus_1" }), false],
    ["le mode réel sans client", jamais({ stripe_mode: "reel" }), false],
    ["une date sans client réel", ligne({ stripe_mode: null, stripe_client: null }), false],
    ["une date du mode test", ligne({ stripe_mode: "test" }), false],
    ["coupé", jamais({ coupe: 1 }), false],
    ["effacé", jamais({ etat: "efface" }), false],
    ...["essai", "actif", "impaye", "pause", "offert"].map((statut) => [`statut ${statut}`, jamais({ statut }), false] as [string, LigneVeille, boolean]),
  ];
  it.each(cas)("%s", async (_nom, l, attendu) => {
    expect(concerne(l)).toBe(attendu);
    const id = `t_concerne-${crypto.randomUUID()}`;
    await env.ANNUAIRE.prepare(
      "INSERT INTO titulaires (id, empreinte_courriel, pays, zone, offre, etat, coupe, statut, stripe_mode, stripe_client, abonnement, cree_le, sans_le, vu_le, veille_le) VALUES (?, ?, 'CH', 'europe', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
      .bind(id, `e-${id}`, l.offre, l.etat, l.coupe, l.statut, l.stripe_mode, l.stripe_client, l.abonnement, l.cree_le, l.sans_le, l.vu_le, l.veille_le)
      .run();
    const lu = async () => !!(await env.ANNUAIRE.prepare(`SELECT 1 AS x FROM titulaires WHERE id = ? AND ${CONCERNE}`).bind(id).first());
    expect(await lu()).toBe(attendu);
    // Un essai noté pour ce compte (de test compris) est la trace d'un abonnement : un compte sans date est laissé, un compte daté
    // ne change pas. Un essai de la même adresse pris par un compte d'avant, effacé depuis, ne dit rien de celui-ci.
    await env.ANNUAIRE.prepare("INSERT INTO essais (empreinte, genre, titulaire, mode, le) VALUES (?, 'courriel', 't_un-autre', 'reel', 1)").bind(`e-${id}`).run();
    expect(await lu()).toBe(attendu);
    await env.ANNUAIRE.prepare("INSERT INTO essais (empreinte, genre, titulaire, mode, le) VALUES (?, 'courriel', ?, 'test', 1)").bind(`e-${id}`, id).run();
    expect(await lu()).toBe(attendu && l.sans_le !== null);
    await env.ANNUAIRE.prepare("DELETE FROM titulaires WHERE id = ?").bind(id).run();
  });
});

describe("la veille dans la porte, paiement coupé", () => {
  it("le passage ne touche rien, même ouvert : seul le paiement réel est concerné", async () => {
    const t = await inscrire();
    await env.ANNUAIRE.prepare("UPDATE titulaires SET statut = 'sans', stripe_mode = 'reel', stripe_client = 'cus_x', sans_le = ?, vu_le = NULL WHERE id = ?")
      .bind(Date.now() - 400 * JOUR, t.titulaire)
      .run();
    // Un compte jamais abonné, né en paiement réel recoupé depuis : pareil.
    const u = await inscrire();
    await env.ANNUAIRE.prepare("UPDATE titulaires SET statut = 'sans', offre = 'aucune', cree_le = ? WHERE id = ?").bind(Date.now() - 400 * JOUR, u.titulaire).run();
    for (const mode of ["ouverte", "a-vide", "fermee"] as const) expect((await passage(env, Date.now(), mode)).examines).toBe(0);
    const v = await env.ANNUAIRE.prepare("SELECT veille_le FROM titulaires WHERE id = ?").bind(t.titulaire).first<{ veille_le: number | null }>();
    expect(v?.veille_le).toBeNull();
  });

  it("à vide, le passage du jour ne lit rien : ni annuaire, ni Stripe, ni instance ; une ligne de journal, à zéro", async () => {
    const interdit = new Proxy({}, { get: (_o, c) => { throw new Error(`lu : ${String(c)}`); } });
    const lignes: string[] = [];
    const journal = vi.spyOn(console, "log").mockImplementation((l) => void lignes.push(String(l)));
    try {
      await passageDuJour({ ...env, VEILLE: "a-vide", ANNUAIRE: interdit, TITULAIRES: interdit, STRIPE_API: interdit } as unknown as Env);
    } finally {
      journal.mockRestore();
    }
    expect(lignes.map((l) => JSON.parse(l))).toEqual([{ porte: "veille", mode: "a-vide", examines: 0, veilles: 0, vivants: 0, refuses: 0, echecs: 0, lotPlein: false, panneStripe: false }]);
  });

  it("la route de l'administration : la clé d'abord, puis toujours à vide", async () => {
    expect((await SELF.fetch("https://clone.megga.ai/interne/admin/veille")).status).toBe(401);
    const r = await SELF.fetch("https://clone.megga.ai/interne/admin/veille", { headers: { authorization: "Bearer admin-essai" } });
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ mode: "a-vide", examines: 0, veilles: [] });
  });

  it("une visite lève la veille", async () => {
    const t = await inscrire();
    await env.ANNUAIRE.prepare("UPDATE titulaires SET vu_le = ?, veille_le = ? WHERE id = ?").bind(debutDuJour(Date.now() - 40 * JOUR), Date.now() - 5 * JOUR, t.titulaire).run();
    expect((await SELF.fetch("https://clone.megga.ai/moi", { headers: { authorization: `Bearer ${t.jeton}` } })).status).toBe(200);
    const v = await env.ANNUAIRE.prepare("SELECT vu_le, veille_le FROM titulaires WHERE id = ?").bind(t.titulaire).first<{ vu_le: number; veille_le: number | null }>();
    expect(v).toEqual({ vu_le: debutDuJour(Date.now()), veille_le: null });
  });
});
