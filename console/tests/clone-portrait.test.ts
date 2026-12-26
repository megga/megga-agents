import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as envoyer } from "@/app/api/clone/premiers-pas/route";
import { GET as lirePortraitRoute, POST as lancer } from "@/app/api/clone/premiers-pas/portrait/route";
import { POST as corriger } from "@/app/api/clone/premiers-pas/portrait/corriger/route";
import { ENTETE_ADRESSE_CLIENT, ENTETE_ADRESSE_SIGNATURE, oublierSessions } from "@/lib/clone";
import { choixPourLaPorte, entreesPortrait, lireChoixPortrait, lireConstruction, lirePortrait, portraitVide, VERSION, vides } from "@/lib/clone-premiers-pas";
import { specialiste } from "@/lib/clone-specialistes";

// Le Portrait de l'onboarding K (écran 7, lot O5b ; contrat « B2 → D ») : la relecture de ce que la porte rend, les choix qui
// repartent, et les routes de la console contre une porte simulée.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/clone-session", () => {
  const titulaireDe = async () => (etat.titulaire ? { utilisateur: "u1", lien: { titulaire: etat.titulaire, zone: "europe" } } : null);
  const titulaireDuCompte = async (r: Request, exige = false) => {
    const compte = r.headers.get("x-megga-compte");
    if (exige && compte === null) return null;
    const t = await titulaireDe();
    return t && (compte === null || compte === t.utilisateur) ? t : null;
  };
  return { titulaireDe, titulaireDuCompte };
});

type Appel = { methode: string; chemin: string; corps?: unknown; entetes: Headers };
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
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const u = new URL(url);
      if (u.pathname === "/interne/session") return Response.json({ jeton: "session-porte" });
      const methode = init.method ?? "GET";
      porte.appels.push({ methode, chemin: u.pathname, corps: init.body ? JSON.parse(String(init.body)) : undefined, entetes: new Headers(init.headers) });
      const r = porte.reponses[`${methode} ${u.pathname}`];
      return r ? r() : Response.json({ erreur: "introuvable" }, { status: 404 });
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const ecrit = (chemin: string, corps: unknown, o: { origine?: string; compte?: string | null; adresse?: string } = {}) =>
  new Request(`https://app.megga.ai${chemin}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: o.origine ?? "https://app.megga.ai",
      ...(o.compte === null ? {} : { "x-megga-compte": o.compte ?? "u1" }),
      ...(o.adresse ? { "x-forwarded-for": o.adresse } : {}),
    },
    body: JSON.stringify(corps),
  });

const CLE = `p2_${"a".repeat(64)}`;
const UN = "design-brand-guardian";
const DEUX = "lsp-index-engineer";
/** Un Portrait de la forme du contrat. */
const portrait = (x: Record<string, unknown> = {}) => ({
  cle: CLE,
  etapes: [
    { cle: "analyse", etat: "fait" },
    { cle: "equipe", etat: "fait" },
    { cle: "livrable", etat: "en_cours" },
  ],
  equipe: [{ specialiste: UN, tache: "Garder vos visuels cohérents" }],
  taches: [
    { rang: 0, texte: "Relancer les devis" },
    { rang: 2, texte: "Préparer les factures" },
  ],
  livrable: { etat: "en_cours", texte: "", specialistes: [UN] },
  restantes: 1,
  ...x,
});

describe("la relecture du Portrait (lirePortrait)", () => {
  it("garde la forme du contrat, champ par champ", () => {
    expect(lirePortrait(portrait())).toEqual({ vide: false, ...portrait() });
    expect(lirePortrait({ vide: true, cle: "x" })).toEqual({ vide: true });
  });

  it("refuse ce qui n'a pas la forme, et retire ce qui sort du contrat", () => {
    for (const v of [null, "x", [], {}, { cle: "abc" }, { cle: "p2_<script>" }, { cle: `p2_${"A".repeat(64)}` }]) expect(lirePortrait(v)).toBeNull();
    const p = lirePortrait(
      portrait({
        etapes: [{ cle: "analyse", etat: "fait" }, { cle: "analyse", etat: "echec" }, { cle: "autre", etat: "fait" }, { cle: "equipe", etat: "fini" }],
        equipe: [
          { specialiste: UN, tache: "a" },
          { specialiste: UN, tache: "doublon" },
          { specialiste: "../porte", tache: "b" },
          { specialiste: DEUX, tache: "x\u0000y\n" + "z".repeat(300) },
          { specialiste: "c", tache: "" },
          { specialiste: "d", tache: "" },
        ],
        taches: [{ rang: -1, texte: "a" }, { rang: 1.5, texte: "b" }, { rang: 3, texte: "" }, { rang: 4, texte: "ok" }, { rang: 4, texte: "doublon" }],
        livrable: { etat: "inconnu", texte: 3, specialistes: [UN, UN, "<b>"] },
        restantes: -2,
      }),
    );
    if (!p || p.vide) throw new Error("illisible");
    expect(p.etapes).toEqual([{ cle: "analyse", etat: "fait" }]);
    // Trois spécialistes au plus, sans doublon ni identifiant étranger ; la tâche sur une ligne, bornée.
    expect(p.equipe.map((e) => e.specialiste)).toEqual([UN, DEUX, "c"]);
    expect(p.equipe[1].tache.startsWith("x y z")).toBe(true);
    expect(p.equipe[1].tache.length).toBeLessThanOrEqual(120);
    expect(p.taches).toEqual([{ rang: 4, texte: "ok" }]);
    expect(p.livrable).toEqual({ etat: "absent", texte: "", specialistes: [UN] });
    expect(p.restantes).toBe(0);
  });

  it("garde les lignes du livrable, et ne dit jamais fait un livrable sans texte", () => {
    const p = lirePortrait(portrait({ livrable: { etat: "fait", texte: "Bonjour,\r\n\r\n\r\n\r\nVoici.\u0007", specialistes: [] } }));
    expect(p && !p.vide && p.livrable).toEqual({ etat: "fait", texte: "Bonjour,\n\nVoici.", specialistes: [] });
    const q = lirePortrait(portrait({ livrable: { etat: "fait", texte: "  ", specialistes: [] } }));
    expect(q && !q.vide && q.livrable.etat).toBe("echec");
  });
});

describe("les choix du Portrait", () => {
  const catalogue = (id: string) => !!specialiste(id);
  it("ne gardent que des rangs, des spécialistes du catalogue et « Autre chose »", () => {
    expect(lireChoixPortrait({ cle: CLE, specialistes: [UN, UN, "inconnu-du-catalogue", 3], taches: [2, 0, 2, -1, 1.5, "0"], autre: "  Les relances  ", livrable: true }, catalogue)).toEqual({
      cle: CLE,
      specialistes: [UN],
      taches: [0, 2],
      autre: "Les relances",
      livrable: true,
    });
    expect(lireChoixPortrait({ cle: "pas-une-cle" }, catalogue)).toBeNull();
    expect(lireChoixPortrait([], catalogue)).toBeNull();
    // « Autre chose » vide ne part pas ; aucun texte de tâche, jamais.
    expect(choixPourLaPorte({ cle: CLE, specialistes: [], taches: [1], autre: "", livrable: false })).toEqual({ cle: CLE, specialistes: [], taches: [1], livrable: false });
  });

  it("le Portrait lit le métier et les outils, rien d'un écran passé", () => {
    const r = { ...vides(), travail: " Graphiste ", outils: ["gmail"] };
    expect(entreesPortrait(r)).toEqual({ travail: "Graphiste", outils: ["gmail"] });
    expect(portraitVide(r)).toBe(false);
    expect(portraitVide({ ...r, passees: [3, 4] })).toBe(true);
    expect(entreesPortrait({ ...r, passees: [3] })).toEqual({ travail: "", outils: ["gmail"] });
  });

  it("la construction sait dire l'étape des agents, avec son nombre", () => {
    expect(lireConstruction({ etapes: [{ cle: "agents", etat: "en_cours", nombre: 1, sur: 3 }], finie: false })?.etapes).toEqual([{ cle: "agents", etat: "en_cours", nombre: 1, sur: 3 }]);
  });
});

describe("les routes du Portrait", () => {
  it("au titulaire de l'onglet seul, depuis la console", async () => {
    expect((await lancer(ecrit("/api/clone/premiers-pas/portrait", { travail: "x", outils: [] }, { origine: "https://pirate.example" }))).status).toBe(403);
    expect((await lancer(ecrit("/api/clone/premiers-pas/portrait", { travail: "x", outils: [] }, { compte: null }))).status).toBe(401);
    expect((await lancer(ecrit("/api/clone/premiers-pas/portrait", { travail: "x", outils: [] }, { compte: "u2" }))).status).toBe(401);
    expect((await corriger(ecrit("/api/clone/premiers-pas/portrait/corriger", { correction: "x" }, { compte: null }))).status).toBe(401);
    expect((await corriger(ecrit("/api/clone/premiers-pas/portrait/corriger", { correction: "x" }, { origine: "https://pirate.example" }))).status).toBe(403);
    etat.titulaire = null;
    expect((await lirePortraitRoute(new Request("https://app.megga.ai/api/clone/premiers-pas/portrait"))).status).toBe(401);
    expect(porte.appels).toEqual([]);
  });

  it("lance le calcul avec l'adresse signée, des entrées relues, et rend le Portrait relu, sans cache", async () => {
    porte.reponses["POST /accueil/portrait"] = () => Response.json(portrait({ secret: "jamais" }), { status: 202 });
    const r = await lancer(ecrit("/api/clone/premiers-pas/portrait", { travail: "  Graphiste  ".padEnd(3000, "x"), outils: ["gmail", "gmail", "pas bien", 4] }, { adresse: "203.0.113.7" }));
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    const corps = (await r.json()) as Record<string, unknown>;
    expect(corps.secret).toBeUndefined();
    expect(corps.cle).toBe(CLE);
    const a = porte.appels[0];
    expect(a.chemin).toBe("/accueil/portrait");
    expect((a.corps as { travail: string }).travail.length).toBe(2000);
    expect((a.corps as { outils: string[] }).outils).toEqual(["gmail"]);
    expect(a.entetes.get(ENTETE_ADRESSE_CLIENT)).toBe("203.0.113.7");
    expect(a.entetes.get(ENTETE_ADRESSE_SIGNATURE)).toMatch(/^[0-9a-f]{64}$/);
    expect((await lancer(ecrit("/api/clone/premiers-pas/portrait", { travail: 1 }))).status).toBe(400);
  });

  it("relit l'état ; « rien » et les refus du contrat gardent leur code, le reste est une panne", async () => {
    porte.reponses["GET /accueil/portrait"] = () => Response.json({ vide: true });
    expect(await (await lirePortraitRoute(new Request("https://app.megga.ai/api/clone/premiers-pas/portrait"))).json()).toEqual({ vide: true });
    porte.reponses["GET /accueil/portrait"] = () => Response.json({ code: "aucun" }, { status: 404 });
    const r = await lirePortraitRoute(new Request("https://app.megga.ai/api/clone/premiers-pas/portrait"));
    expect(r.status).toBe(404);
    expect(((await r.json()) as { code: string }).code).toBe("aucun");
    porte.reponses["POST /accueil/portrait"] = () => Response.json({ code: "coupe" }, { status: 403 });
    expect((await (await lancer(ecrit("/api/clone/premiers-pas/portrait", { travail: "x", outils: [] }))).json()) as { code: string }).toMatchObject({ code: "coupe" });
    porte.reponses["POST /accueil/portrait"] = () => Response.json({ erreur: "x" }, { status: 500 });
    expect((await lancer(ecrit("/api/clone/premiers-pas/portrait", { travail: "x", outils: [] }))).status).toBe(503);
    porte.reponses["POST /accueil/portrait"] = () => Response.json({ cle: "pas une clé" });
    expect((await lancer(ecrit("/api/clone/premiers-pas/portrait", { travail: "x", outils: [] }))).status).toBe(502);
  });

  it("« Corriger » du livrable : 500 signes au plus, l'adresse signée", async () => {
    porte.reponses["POST /accueil/portrait/corriger"] = () => Response.json(portrait(), { status: 202 });
    expect((await corriger(ecrit("/api/clone/premiers-pas/portrait/corriger", { correction: "   " }))).status).toBe(400);
    expect((await corriger(ecrit("/api/clone/premiers-pas/portrait/corriger", { correction: "x".repeat(501) }))).status).toBe(400);
    const r = await corriger(ecrit("/api/clone/premiers-pas/portrait/corriger", { correction: " Plus court " }, { adresse: "2001:db8::1" }));
    expect(r.status).toBe(200);
    expect(porte.appels[0].corps).toEqual({ correction: "Plus court" });
    expect(porte.appels[0].entetes.get(ENTETE_ADRESSE_CLIENT)).toBe("2001:db8::1");
    porte.reponses["POST /accueil/portrait/corriger"] = () => Response.json({ code: "corriger" }, { status: 409 });
    expect(((await (await corriger(ecrit("/api/clone/premiers-pas/portrait/corriger", { correction: "x" }))).json()) as { code: string }).code).toBe("corriger");
    porte.reponses["POST /accueil/portrait/corriger"] = () => Response.json({ code: "sans_adresse" }, { status: 400 });
    expect(((await (await corriger(ecrit("/api/clone/premiers-pas/portrait/corriger", { correction: "x" }))).json()) as { code: string }).code).toBe("sans_adresse");
  });
});

describe("« Continuer » avec les choix du Portrait", () => {
  const reponses = { ...vides(), clone: { mascotte: "Nilo" }, version: VERSION };
  const sansConstruction = () => Response.json({ etape: "fin", termine: false });

  it("envoie le champ portrait relu à la porte, jamais le texte d'une tâche", async () => {
    porte.reponses["GET /accueil"] = sansConstruction;
    porte.reponses["POST /accueil/reponses"] = () => Response.json({ ok: true });
    const r = await envoyer(
      ecrit("/api/clone/premiers-pas", { reponses, portrait: { cle: CLE, specialistes: [UN, "faux"], taches: [2], autre: "", livrable: true, texte: "Relancer les devis" } }),
    );
    expect(r.status).toBe(200);
    const envoi = porte.appels.find((a) => a.chemin === "/accueil/reponses")!.corps as { portrait: unknown };
    expect(envoi.portrait).toEqual({ cle: CLE, specialistes: [UN], taches: [2], livrable: true });
  });

  it("sans Portrait, rien de plus ne part ; un Portrait périmé se dit 409 portrait_perime", async () => {
    porte.reponses["GET /accueil"] = sansConstruction;
    porte.reponses["POST /accueil/reponses"] = () => Response.json({ ok: true });
    await envoyer(ecrit("/api/clone/premiers-pas", { reponses }));
    expect((porte.appels.find((a) => a.chemin === "/accueil/reponses")!.corps as Record<string, unknown>).portrait).toBeUndefined();
    porte.reponses["POST /accueil/reponses"] = () => Response.json({ erreur: "périmé", code: "portrait_perime" }, { status: 409 });
    const r = await envoyer(ecrit("/api/clone/premiers-pas", { reponses, portrait: { cle: CLE, specialistes: [], taches: [], livrable: false } }));
    expect(r.status).toBe(409);
    expect(((await r.json()) as { code: string }).code).toBe("portrait_perime");
    // Un rang ou un spécialiste refusé par la porte : le Portrait se relance aussi.
    porte.reponses["POST /accueil/reponses"] = () => Response.json({ erreur: "rang", champ: "portrait" }, { status: 400 });
    expect((await envoyer(ecrit("/api/clone/premiers-pas", { reponses, portrait: { cle: CLE, specialistes: [], taches: [9], livrable: false } }))).status).toBe(409);
    // Un 409 sans code reste « déjà envoyées » : la construction se relit.
    porte.reponses["POST /accueil/reponses"] = () => Response.json({ erreur: "déjà" }, { status: 409 });
    expect((await envoyer(ecrit("/api/clone/premiers-pas", { reponses }))).status).toBe(200);
  });
});
