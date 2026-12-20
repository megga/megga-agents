import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as avatarClone } from "@/app/api/clone/avatar/route";
import { GET as lireEtat, POST as envoyer } from "@/app/api/clone/premiers-pas/route";
import { POST as reprendre } from "@/app/api/clone/premiers-pas/reprendre/route";
import { POST as terminer } from "@/app/api/clone/premiers-pas/terminer/route";
import { oublierSessions } from "@/lib/clone";
import { vides } from "@/lib/clone-premiers-pas";
import { etatDuClone, profilDeLaPorte, profilDuClone } from "@/lib/clone-profil";
import { TC } from "@/lib/textes-clone";

// L'onboarding du clone et la porte (lot 6, contrat du 30.11.2026) : les routes de la console, au nom du titulaire seul, contre
// une porte simulée qui répond chemin par chemin.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/clone-session", () => {
  const titulaireDe = async () => (etat.titulaire ? { utilisateur: "u1", lien: { titulaire: etat.titulaire, zone: "europe" } } : null);
  // Comme la vraie : le compte que l'écran dit doit être celui de la session.
  const titulaireDuCompte = async (r: Request, exige = false) => {
    const compte = r.headers.get("x-megga-compte");
    if (exige && compte === null) return null;
    const t = await titulaireDe();
    return t && (compte === null || compte === t.utilisateur) ? t : null;
  };
  return { titulaireDe, titulaireDuCompte };
});

type Appel = { methode: string; chemin: string; corps?: unknown };
const porte = { appels: [] as Appel[], reponses: {} as Record<string, () => Response> };

beforeEach(() => {
  oublierSessions();
  etat.titulaire = "t_essai";
  porte.appels.length = 0;
  porte.reponses = {};
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.ai");
  vi.stubEnv("APP_URL", "https://app.megga.ai");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    const u = new URL(url);
    if (u.pathname === "/interne/session") return Response.json({ jeton: "session-porte" });
    const methode = init.method ?? "GET";
    porte.appels.push({ methode, chemin: u.pathname, corps: init.body ? JSON.parse(String(init.body)) : undefined });
    const r = porte.reponses[`${methode} ${u.pathname}`];
    return r ? r() : Response.json({ erreur: "introuvable" }, { status: 404 });
  }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** Un envoi de l'onboarding, au nom du compte u1 (l'en-tête de l'onglet) ; compte null : sans en-tête. */
const ecrit = (chemin: string, corps: unknown, origine = "https://app.megga.ai", compte: string | null = "u1") =>
  new Request(`https://app.megga.ai${chemin}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: origine, ...(compte === null ? {} : { "x-megga-compte": compte }) },
    body: JSON.stringify(corps),
  });
const accueil = (x: Record<string, unknown>) => () => Response.json({ etape: "fin", termine: false, comptes: [], autonomie: {}, ...x });
const AVATAR = "data:image/webp;base64,UklGRg==";

describe("l'envoi des réponses (« Créer mon clone »)", () => {
  it("au titulaire de la session seul, depuis la console, avec des réponses", async () => {
    expect((await envoyer(ecrit("/api/clone/premiers-pas", { reponses: vides() }, "https://pirate.example"))).status).toBe(403);
    etat.titulaire = null;
    expect((await envoyer(ecrit("/api/clone/premiers-pas", { reponses: vides() }))).status).toBe(401);
    expect((await lireEtat(new Request("https://app.megga.ai/api/clone/premiers-pas"))).status).toBe(401);
    etat.titulaire = "t_essai";
    expect((await envoyer(ecrit("/api/clone/premiers-pas", { autre: 1 }))).status).toBe(400);
    // Un envoi trop lourd n'est pas lu.
    expect((await envoyer(ecrit("/api/clone/premiers-pas", { reponses: vides(), avatar: "x".repeat(700_000) }))).status).toBe(413);
    // L'onglet d'un autre compte (ou sans compte dit) : rien ne part.
    expect((await envoyer(ecrit("/api/clone/premiers-pas", { reponses: vides() }, undefined, "u2"))).status).toBe(401);
    expect((await envoyer(ecrit("/api/clone/premiers-pas", { reponses: vides() }, undefined, null))).status).toBe(401);
    // Les autres gestes de l'onboarding aussi : jamais sur un autre compte.
    expect((await reprendre(ecrit("/api/clone/premiers-pas/reprendre", {}, undefined, "u2"))).status).toBe(401);
    expect((await terminer(ecrit("/api/clone/premiers-pas/terminer", {}, undefined, "u2"))).status).toBe(401);
    expect((await lireEtat(new Request("https://app.megga.ai/api/clone/premiers-pas", { headers: { "x-megga-compte": "u2" } }))).status).toBe(401);
    expect(porte.appels).toEqual([]);
  });

  it("envoie à la porte les réponses relues, sans rien d'une question passée, puis rend la construction relue", async () => {
    let construite = false;
    porte.reponses["GET /accueil"] = () =>
      accueil({
        construction: construite ? { etapes: [{ cle: "reponses", etat: "fait", nombre: 4, sur: 6 }, { cle: "magie", etat: "en_cours" }], finie: false } : null,
        missions: [{ id: 1, description: "Relancer les factures", avecAccord: true, secret: "x" }],
      })();
    porte.reponses["POST /accueil/reponses"] = () => ((construite = true), Response.json({ construction: null }, { status: 202 }));
    const r = await envoyer(
      ecrit("/api/clone/premiers-pas", {
        reponses: { ...vides(), clone: { mascotte: "Kumo" }, travail: "Graphiste", corvees: ["envoyer_devis", "voler"], outils: ["notion"], passees: [4] },
      }),
    );
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({
      termine: false,
      construction: { etapes: [{ cle: "reponses", etat: "fait", nombre: 4, sur: 4 }], finie: false, echec: false },
      missions: [{ id: 1, description: "Relancer les factures", avecAccord: true }],
      pris: true,
    });
    const envoi = porte.appels.find((a) => a.chemin === "/accueil/reponses")!;
    // Les corvées et l'écriture, plus posées, ne partent pas, même si le navigateur les envoie : le serveur les passe.
    expect(envoi.corps).toMatchObject({ clone: { mascotte: "Kumo" }, travail: "Graphiste", regles: ["envoyer_message", "payer", "supprimer"], passees: [3, 4, 5] });
    expect(envoi.corps).not.toHaveProperty("outils");
    expect(envoi.corps).not.toHaveProperty("corvees");
    expect(envoi.corps).not.toHaveProperty("ecriture");
    expect(porte.appels.some((a) => a.chemin === "/profil/avatar")).toBe(false);
  });

  it("n'ajoute pas les outils cochés d'avance à des réponses qui n'en portent pas", async () => {
    porte.reponses["GET /accueil"] = accueil({ construction: null });
    porte.reponses["POST /accueil/reponses"] = () => Response.json({ construction: null }, { status: 202 });
    const sansOutils: Partial<ReturnType<typeof vides>> = vides();
    delete sansOutils.outils;
    expect((await envoyer(ecrit("/api/clone/premiers-pas", { reponses: sansOutils }))).status).toBe(200);
    expect(porte.appels.find((a) => a.chemin === "/accueil/reponses")!.corps).toMatchObject({ outils: [] });
    porte.appels.length = 0;
    expect((await envoyer(ecrit("/api/clone/premiers-pas", { reponses: vides() }))).status).toBe(200);
    expect(porte.appels.find((a) => a.chemin === "/accueil/reponses")!.corps).toMatchObject({ outils: ["gmail", "googlecalendar", "notion", "stripe"] });
    // L'écriture n'est plus posée : rien n'en part, ni un message du titulaire ni l'exemple de la toile.
    for (const exemple of ["Bonjour Paul,\nÀ lundi.\nLou", TC.premiersPas.exempleEcriture]) {
      porte.appels.length = 0;
      expect((await envoyer(ecrit("/api/clone/premiers-pas", { reponses: { ...vides(), exemple, corvees: ["envoyer_devis"] } }))).status).toBe(200);
      const corps = porte.appels.find((a) => a.chemin === "/accueil/reponses")!.corps as Record<string, unknown>;
      expect(corps.ecriture).toBeUndefined();
      expect(corps.corvees).toBeUndefined();
      expect(corps.passees).toEqual([3, 5]);
    }
  });

  it("envoie l'avatar avant les réponses, et le refuse s'il manque", async () => {
    porte.reponses["GET /accueil"] = accueil({ construction: null });
    porte.reponses["PUT /profil/avatar"] = () => Response.json({ ok: true });
    porte.reponses["POST /accueil/reponses"] = () => Response.json({}, { status: 202 });
    const avecAvatar = { ...vides(), clone: { avatar: true, nom: "Lou" } };
    const sans = await envoyer(ecrit("/api/clone/premiers-pas", { reponses: avecAvatar }));
    expect(sans.status).toBe(400);
    // Le refus ramène à son écran : l’avatar.
    expect(await sans.json()).toEqual({ erreur: TC.premiersPas.formatRefuse, etape: "avatar" });
    expect((await envoyer(ecrit("/api/clone/premiers-pas", { reponses: avecAvatar, avatar: "data:image/svg+xml;base64,PHN2Zz4=" }))).status).toBe(400);
    expect((await envoyer(ecrit("/api/clone/premiers-pas", { reponses: avecAvatar, avatar: AVATAR }))).status).toBe(200);
    const chemins = porte.appels.map((a) => `${a.methode} ${a.chemin}`);
    expect(chemins.indexOf("PUT /profil/avatar")).toBeLessThan(chemins.indexOf("POST /accueil/reponses"));
    expect(porte.appels.find((a) => a.chemin === "/profil/avatar")!.corps).toEqual({ image: "UklGRg==", type: "image/webp" });
  });

  it("ne renvoie rien à un clone déjà construit, et dit le refus de la porte avec sa question", async () => {
    porte.reponses["GET /accueil"] = accueil({ construction: { etapes: [], finie: false } });
    const deja = await envoyer(ecrit("/api/clone/premiers-pas", { reponses: { ...vides(), clone: { avatar: true, nom: "Lou" } }, avatar: AVATAR }));
    expect(deja.status).toBe(200);
    // Ces réponses-ci ne sont pas parties : l'écran montrera le clone de la porte.
    expect(await deja.json()).toMatchObject({ pris: false });
    expect(porte.appels.map((a) => a.chemin)).toEqual(["/accueil"]);

    porte.appels.length = 0;
    porte.reponses["GET /accueil"] = accueil({ construction: null });
    porte.reponses["POST /accueil/reponses"] = () => Response.json({ erreur: "un secret dans le texte", champ: "exemple" }, { status: 400 });
    const r = await envoyer(ecrit("/api/clone/premiers-pas", { reponses: vides() }));
    expect(r.status).toBe(400);
    expect(await r.json()).toEqual({ erreur: TC.erreurSecret, etape: "limites" });
    // Un champ que la console ne connaît pas : le dernier écran, les limites.
    porte.reponses["POST /accueil/reponses"] = () => Response.json({ erreur: "invalide", champ: "__proto__" }, { status: 400 });
    expect(await (await envoyer(ecrit("/api/clone/premiers-pas", { reponses: vides() }))).json()).toEqual({ erreur: TC.erreurChamps, etape: "limites" });
    // Le clone refusé, quand c'est un avatar : son écran, où sont l'image et le prénom.
    porte.reponses["PUT /profil/avatar"] = () => Response.json({ ok: true });
    porte.reponses["POST /accueil/reponses"] = () => Response.json({ erreur: "nom invalide", champ: "clone" }, { status: 400 });
    expect(await (await envoyer(ecrit("/api/clone/premiers-pas", { reponses: { ...vides(), clone: { avatar: true, nom: "Lou" } }, avatar: AVATAR }))).json()).toMatchObject({ etape: "avatar" });
    // Un refus de la lecture d'état n'est pas celui d'une réponse : une panne.
    porte.reponses["GET /accueil"] = () => Response.json({ erreur: "?" }, { status: 400 });
    expect((await envoyer(ecrit("/api/clone/premiers-pas", { reponses: vides() }))).status).toBe(503);
    porte.reponses["GET /accueil"] = accueil({ construction: null });
    // L'image refusée par la porte : la question de l'avatar.
    porte.reponses["PUT /profil/avatar"] = () => Response.json({ erreur: "image invalide" }, { status: 400 });
    const image = await envoyer(ecrit("/api/clone/premiers-pas", { reponses: { ...vides(), clone: { avatar: true, nom: "Lou" } }, avatar: AVATAR }));
    expect(await image.json()).toEqual({ erreur: TC.premiersPas.formatRefuse, etape: "avatar" });
    porte.reponses["POST /accueil/reponses"] = () => Response.json({ erreur: "construction en cours" }, { status: 409 });
    expect((await envoyer(ecrit("/api/clone/premiers-pas", { reponses: vides() }))).status).toBe(200);
    porte.reponses["POST /accueil/reponses"] = () => Response.json({}, { status: 500 });
    expect((await envoyer(ecrit("/api/clone/premiers-pas", { reponses: vides() }))).status).toBe(503);
  });
});

describe("« Réessayer » et « Entrer »", () => {
  it("depuis la console seulement ; un 409 de la reprise se relit, celui de la fin se dit", async () => {
    expect((await reprendre(ecrit("/api/clone/premiers-pas/reprendre", {}, "https://pirate.example"))).status).toBe(403);
    expect((await terminer(ecrit("/api/clone/premiers-pas/terminer", {}, "https://pirate.example"))).status).toBe(403);
    porte.reponses["POST /accueil/reprendre"] = () => Response.json({ erreur: "rien en échec" }, { status: 409 });
    expect((await reprendre(ecrit("/api/clone/premiers-pas/reprendre", {}))).status).toBe(200);
    porte.reponses["POST /accueil/terminer"] = () => Response.json({ erreur: "construction en cours" }, { status: 409 });
    expect((await terminer(ecrit("/api/clone/premiers-pas/terminer", {}))).status).toBe(409);
    porte.reponses["POST /accueil/terminer"] = () => Response.json({ ok: true });
    expect((await terminer(ecrit("/api/clone/premiers-pas/terminer", {}))).status).toBe(200);
  });
});

describe("l'avatar et le profil du clone", () => {
  const image = (type: string, octets: Uint8Array<ArrayBuffer>) => () => new Response(octets, { headers: { "content-type": type } });
  const lire = (etag?: string) => avatarClone(new Request("https://app.megga.ai/api/clone/avatar", { headers: etag ? { "if-none-match": etag } : {} }));

  it("au titulaire seul, une image toujours revalidée, et rien qui ne soit une image permise", async () => {
    etat.titulaire = null;
    expect((await lire()).status).toBe(401);
    etat.titulaire = "t_essai";
    expect((await lire()).status).toBe(404);
    porte.reponses["GET /profil/avatar"] = image("image/png", new Uint8Array([1, 2, 3]));
    const r = await lire();
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/png");
    expect(r.headers.get("cache-control")).toBe("private, no-cache");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    const etag = r.headers.get("etag")!;
    expect((await lire(etag)).status).toBe(304);
    // Un autre compte, la même image : une autre empreinte, jamais la copie d'un autre.
    etat.titulaire = "t_autre";
    expect((await lire(etag)).status).toBe(200);
    porte.reponses["GET /profil/avatar"] = image("image/svg+xml", new Uint8Array([1]));
    expect((await lire()).status).toBe(404);
    porte.reponses["GET /profil/avatar"] = image("image/webp", new Uint8Array(400_001));
    expect((await lire()).status).toBe(404);
  });

  it("le profil : celui de la porte, Zephi à défaut dans le logiciel, rien dans l'onboarding", async () => {
    expect(await profilDuClone("t_sans")).toEqual({ nom: "Zephi", mascotte: "Zephi", avatar: false });
    expect(await profilDeLaPorte("t_sans")).toBeNull();
    porte.reponses["GET /profil"] = () => Response.json({ nom: "", mascotte: "Licorne", avatar: false });
    expect(await profilDeLaPorte("t_drole")).toBeNull();
    porte.reponses["GET /profil"] = () => Response.json({ nom: "Lou", mascotte: null, avatar: true });
    expect(await profilDuClone("t_lou")).toEqual({ nom: "Lou", mascotte: null, avatar: true });
    expect(await profilDeLaPorte("t_lou2")).toEqual({ nom: "Lou", mascotte: null, avatar: true });
  });

  it("une porte qui ne répond pas : Zephi et la panne, en quelques secondes, jamais un logiciel blanc", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      porte.reponses["GET /profil"] = () => new Promise<Response>(() => {}) as never;
      porte.reponses["GET /accueil"] = () => new Promise<Response>(() => {}) as never;
      const profil = profilDuClone("t_lent");
      const etat = etatDuClone("t_lent");
      await vi.advanceTimersByTimeAsync(5_000);
      expect(await profil).toEqual({ nom: "Zephi", mascotte: "Zephi", avatar: false });
      expect(await etat).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
