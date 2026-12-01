import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as geste } from "@/app/api/clone/paiement/[geste]/route";
import { oublierSessions } from "@/lib/clone";
import { TC } from "@/lib/textes-clone";

// Les gestes du paiement (lot 3 de l'audit) : ce que la console relaie de la porte, et comment elle traduit ses refus. La
// porte est simulée.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null, preuve: undefined as number | undefined }));
vi.mock("@/lib/clone-session", () => ({
  titulaireDe: async () => (etat.titulaire ? { utilisateur: "u1", lien: { titulaire: etat.titulaire, zone: "europe" } } : null),
  facteursDuTitulaire: async () => ({ cle: false, code: true }),
  preuvePlancher: async () => etat.preuve,
}));

const porte = { appels: [] as { chemin: string; corps?: unknown; methode?: string }[], statut: 200, reponse: {} as unknown, preuves: [] as unknown[] };

beforeEach(() => {
  oublierSessions();
  etat.titulaire = "t_essai";
  etat.preuve = undefined;
  porte.appels.length = 0;
  porte.statut = 200;
  porte.reponse = {};
  porte.preuves.length = 0;
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.ai");
  vi.stubEnv("APP_URL", "https://app.megga.ai");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const u = new URL(url);
    if (u.pathname === "/interne/session") {
      // La preuve que la console dit à la porte (forte_le), pour les gestes qui en demandent une.
      const s = JSON.parse(String(init.body)) as { forte_le?: unknown };
      if (s.forte_le !== undefined) porte.preuves.push(s.forte_le);
      return Response.json({ jeton: "session-porte" });
    }
    porte.appels.push({ chemin: u.pathname, corps: init.body ? JSON.parse(String(init.body)) : undefined, ...(init.method && init.method !== "POST" ? { methode: init.method } : {}) });
    return Response.json(porte.reponse, { status: porte.statut });
  }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const envoyer = (nom: string, corps: unknown, origine = "https://app.megga.ai") =>
  geste(new Request(`https://app.megga.ai/api/clone/paiement/${nom}`, { method: "POST", headers: { "content-type": "application/json", origin: origine }, body: JSON.stringify(corps) }), {
    params: Promise.resolve({ geste: nom }),
  });

describe("les gestes du paiement", () => {
  it("au titulaire de la session seul, depuis la console seulement", async () => {
    expect((await envoyer("commencer", { offre: "plus", rythme: "mois" }, "https://pirate.example")).status).toBe(403);
    etat.titulaire = null;
    expect((await envoyer("commencer", { offre: "plus", rythme: "mois" })).status).toBe(401);
    expect(porte.appels).toHaveLength(0);
  });

  it("commencer : l'adresse de Stripe et l'essai vraiment ouvert, rien d'autre ; une adresse hors de Stripe est refusée", async () => {
    porte.reponse = { url: "https://checkout.stripe.com/c/pay/cs_test_1#x", essai: false, autre: "rien" };
    const r = await envoyer("commencer", { offre: "pro", rythme: "an", tout_de_suite: true });
    expect(await r.json()).toEqual({ url: "https://checkout.stripe.com/c/pay/cs_test_1#x", essai: false });
    expect(porte.appels[0]).toEqual({ chemin: "/paiement/commencer", corps: { offre: "pro", rythme: "an", tout_de_suite: true, depuis: "essai" } });
    porte.reponse = { url: "https://pirate.example/pay", essai: true };
    expect((await envoyer("commencer", { offre: "pro", rythme: "an" })).status).toBe(502);
    expect((await envoyer("commencer", { offre: "gratuite", rythme: "an" })).status).toBe(400);
  });

  it("les refus de la porte : la demande de commencer tout de suite nommée, un autre 400 reste un 400, 404 et 409 font relire l'écran", async () => {
    porte.statut = 400;
    porte.reponse = { erreur: "demande manquante", champ: "tout_de_suite" };
    let r = await envoyer("commencer", { offre: "plus", rythme: "mois" });
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ champ: "tout_de_suite" });
    porte.reponse = { erreur: "offre inconnue", champ: "offre" };
    r = await envoyer("commencer", { offre: "plus", rythme: "mois" });
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ erreur: TC.erreurChamps });
    for (const statut of [404, 409]) {
      porte.statut = statut;
      porte.reponse = { erreur: "déjà" };
      expect((await envoyer("commencer", { offre: "plus", rythme: "mois" })).status).toBe(409);
    }
  });

  it("un achat en panne sans rien de prélevé : la route le dit, pour une autre clé ; une panne à l'issue inconnue, non", async () => {
    porte.statut = 502;
    porte.reponse = { erreur: "paiement indisponible", rien_preleve: true };
    let r = await envoyer("credits", { credits: 100, cle: "achat-0123456789abcdef", tout_de_suite: true });
    expect(r.status).toBe(502);
    expect(await r.json()).toMatchObject({ rien_preleve: true });
    porte.reponse = { erreur: "paiement indisponible" };
    r = await envoyer("credits", { credits: 100, cle: "achat-0123456789abcdef", tout_de_suite: true });
    expect(await r.json()).not.toHaveProperty("rien_preleve");
  });

  it("le retour de Stripe : l'état relu ; un état inconnu devient « sans »", async () => {
    porte.reponse = { etat: "essai" };
    expect(await (await envoyer("retour", { session: "cs_test_1" })).json()).toEqual({ etat: "essai" });
    porte.reponse = { etat: "<script>" };
    expect(await (await envoyer("retour", { session: "cs_test_1" })).json()).toEqual({ etat: "sans" });
    expect((await envoyer("retour", { session: "pas-une-session" })).status).toBe(400);
  });

  it("« maintenant » sans preuve récente : la preuve demandée, avec les moyens du compte", async () => {
    porte.statut = 403;
    porte.reponse = { erreur: "preuve d'identité attendue" };
    const r = await envoyer("maintenant", {});
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ preuve: true, facteurs: { code: true } });
  });

  it("credits : le paquet, la clé de la fenêtre et la demande relayés avec la preuve ; une clé ou un nombre illisible refusés avant la porte", async () => {
    etat.preuve = 1_764_000_000_000;
    porte.reponse = { etat: "actif", achetes: 500, usage: {} };
    const cle = "8f14e45f-ceea-467a-9575-6b2c0d3f1a2b";
    const r = await envoyer("credits", { credits: 500, cle, tout_de_suite: true, autre: "x" });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ fait: true });
    expect(porte.appels).toEqual([{ chemin: "/paiement/credits", corps: { credits: 500, cle, tout_de_suite: true } }]);
    expect(porte.preuves).toEqual([1_764_000_000_000]);
    for (const corps of [{ credits: 500, cle: "courte" }, { credits: 500, cle: "a b".repeat(10) }, { credits: -100, cle }, { credits: "500", cle }, { cle }])
      expect((await envoyer("credits", corps)).status).toBe(400);
    expect(porte.appels).toHaveLength(1);
  });

  it("credits : la carte refusée le dit ; sans preuve, la preuve demandée ; sans abonnement payé, l'écran se relit", async () => {
    const cle = "cle-de-la-fenetre-0001";
    porte.statut = 402;
    porte.reponse = { erreur: "paiement refusé" };
    let r = await envoyer("credits", { credits: 100, cle });
    expect(r.status).toBe(402);
    expect(await r.json()).toEqual({ erreur: TC.forfait.paiementRefuse });
    porte.statut = 403;
    porte.reponse = { erreur: "preuve d'identité attendue", preuve: true };
    r = await envoyer("credits", { credits: 100, cle });
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ preuve: true, facteurs: { cle: false, code: true } });
    porte.statut = 409;
    porte.reponse = { erreur: "aucun abonnement" };
    expect((await envoyer("credits", { credits: 100, cle })).status).toBe(409);
    porte.statut = 400;
    porte.reponse = { erreur: "accord attendu", champ: "tout_de_suite" };
    r = await envoyer("credits", { credits: 100, cle });
    expect(await r.json()).toMatchObject({ champ: "tout_de_suite" });
  });

  it("usage : allumer, éteindre, le plafond (null : aucun) par PUT ; l'usage rendu relu ; rien d'illisible", async () => {
    porte.reponse = { etat: "actif", usage: { actif: true, plafond: 5000, credits: 20, montant: 120, autre: "<script>" } };
    let r = await envoyer("usage", { actif: true });
    expect(await r.json()).toEqual({ usage: { actif: true, plafond: 5000, credits: 20, montant: 120 } });
    await envoyer("usage", { plafond: 50 });
    await envoyer("usage", { plafond: null });
    await envoyer("usage", { actif: false, plafond: 20 });
    expect(porte.appels).toEqual([
      { chemin: "/paiement/usage", corps: { actif: true }, methode: "PUT" },
      { chemin: "/paiement/usage", corps: { plafond: 50 }, methode: "PUT" },
      { chemin: "/paiement/usage", corps: { plafond: null }, methode: "PUT" },
      { chemin: "/paiement/usage", corps: { actif: false, plafond: 20 }, methode: "PUT" },
    ]);
    for (const corps of [{}, { actif: "oui" }, { plafond: -20 }, { plafond: "50" }, { actif: true, plafond: 1.5 }]) expect((await envoyer("usage", corps)).status).toBe(400);
    expect(porte.appels).toHaveLength(4);
    // Relever le plafond sans preuve récente : la preuve demandée ; un plafond hors de la liste de l'offre : l'écran se relit.
    porte.statut = 403;
    porte.reponse = { erreur: "preuve d'identité attendue", preuve: true };
    r = await envoyer("usage", { plafond: 100 });
    expect(await r.json()).toMatchObject({ preuve: true });
    porte.statut = 409;
    porte.reponse = { erreur: "plafond invalide" };
    expect((await envoyer("usage", { plafond: 30 })).status).toBe(409);
  });
});
