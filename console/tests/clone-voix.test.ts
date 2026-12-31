import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PUT as modifier } from "@/app/api/clone/agents/[id]/route";
import { GET as lister } from "@/app/api/clone/voix/route";
import { oublierSessions } from "@/lib/clone";
import { agentDe, type AgentVu, modificationDe, voixDe } from "@/lib/clone-agents";
import { avecVoixVoulues, defilementVers, etirementA, partDe, remplace, texteVitesse, vitesseA, vitesseAuClavier, voixReglee } from "@/lib/clone-voix";
import { TC } from "@/lib/textes-clone";

// La voix d'un agent (la ligne Voix de sa fiche) : la relecture de la porte et de l'écriture, le calcul de la jauge, le choix
// montré avant la réponse, et les routes de la console. La porte est simulée ; ses voix sont inventées ici.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
vi.mock("@/lib/auth", () => ({
  sessionDe: async () => (etat.titulaire ? { user: { id: "u1" }, session: {} } : null),
  facteursDe: async () => ({}),
}));
vi.mock("@/lib/base", () => ({ pret: async () => ({}) }));
vi.mock("@/lib/clone", async (original) => ({
  ...(await original<typeof import("@/lib/clone")>()),
  cloneDe: async () => (etat.titulaire ? { titulaire: etat.titulaire, zone: "europe" } : undefined),
  facteurExige: async () => false,
}));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));

const VOIX = { cle: "energique", nom: "Énergique", vitesse: 1, langue: "auto" };
const CLONE = { id: 1, premier: true, prenom: "Zephi", voix: VOIX };
const NILO = { id: 2, premier: false, prenom: "Nilo", specialite: { libre: "Comptable" }, voix: VOIX };
const LISTE = {
  voix: [
    { cle: "energique", nom: "Énergique", caractere: "Enthousiaste" },
    { cle: "tres-grave", nom: "Très grave", caractere: "Posée" },
  ],
  langues: ["fr", "en"],
  vitesse: { min: 0.75, max: 1.2, normale: 1 },
};
const B = LISTE.vitesse;

describe("la relecture de la voix d'un agent", () => {
  it("quatre champs, rien d'autre ; absente ou illisible, la ligne n'existe pas", () => {
    expect(agentDe({ ...NILO, voix: { ...VOIX, vitesse: 1.15, langue: "fr", identifiant: "secret" } })?.voix).toEqual({ ...VOIX, vitesse: 1.15, langue: "fr" });
    for (const voix of [undefined, null, "energique", [], {}, { ...VOIX, cle: undefined }, { ...VOIX, cle: "../x" }, { ...VOIX, cle: "Energique" }, { ...VOIX, nom: " \n" }, { ...VOIX, nom: 3 }])
      expect(agentDe({ ...NILO, voix })?.voix, JSON.stringify(voix)).toBeNull();
  });

  it("une vitesse ou une langue illisible revient au départ, la voix reste", () => {
    for (const vitesse of [undefined, "1.2", 0, -1, NaN, Infinity]) expect(agentDe({ ...NILO, voix: { ...VOIX, vitesse } })?.voix, String(vitesse)).toEqual(VOIX);
    for (const langue of [undefined, 3, "français", "FR", ""]) expect(agentDe({ ...NILO, voix: { ...VOIX, langue } })?.voix, String(langue)).toEqual(VOIX);
  });
});

describe("la relecture de la liste des voix", () => {
  it("ne garde que ce que l'écran montre, une voix par clé, une langue une fois", () => {
    expect(voixDe({ voix: [{ ...LISTE.voix[0], identifiant: "secret" }, "bruit", { cle: "x y", nom: "Faux" }, { cle: "muette" }, LISTE.voix[1], { ...LISTE.voix[1], nom: "Double" }], langues: ["fr", "fr", 3, "auto", "en"], vitesse: { ...B, pas: 1 }, autre: 1 })).toEqual(LISTE);
    // Un caractère absent ne perd pas la voix.
    expect(voixDe({ ...LISTE, voix: [{ cle: "nue", nom: "Nue" }] })?.voix).toEqual([{ cle: "nue", nom: "Nue", caractere: "" }]);
    expect(voixDe({ ...LISTE, langues: "fr" })?.langues).toEqual([]);
  });

  it("illisible : sans voix, ou sans bornes de vitesse qui tiennent", () => {
    for (const v of [null, [], {}, { ...LISTE, voix: [] }, { ...LISTE, voix: "x" }, { ...LISTE, vitesse: undefined }, { ...LISTE, vitesse: { ...B, min: 0 } }, { ...LISTE, vitesse: { ...B, max: 0.5 } }, { ...LISTE, vitesse: { ...B, normale: 2 } }, { ...LISTE, vitesse: { ...B, max: "1.2" } }])
      expect(voixDe(v), JSON.stringify(v)).toBeNull();
  });
});

describe("l'écriture d'une voix", () => {
  it("un champ au moins, chacun relu, sans rien d'autre", () => {
    expect(modificationDe({ voix: { cle: "tres-grave" } })).toEqual({ voix: { cle: "tres-grave" } });
    expect(modificationDe({ voix: { cle: "energique", vitesse: 1.15, langue: "auto", nom: "Autre" } })).toEqual({ voix: { cle: "energique", vitesse: 1.15, langue: "auto" } });
    expect(modificationDe({ voix: { langue: "de" }, couleur: "#EF4444" })).toEqual({ couleur: "#ef4444", voix: { langue: "de" } });
  });

  it("une forme fausse est refusée ; la valeur, la porte la juge", () => {
    for (const voix of [null, "grave", [], {}, { nom: "Grave" }, { cle: "" }, { cle: "Grave" }, { cle: "a--b" }, { cle: "a".repeat(41) }, { cle: null }, { vitesse: "1" }, { vitesse: NaN }, { langue: "fra" }, { langue: null }, { cle: "grave", vitesse: null }])
      expect(modificationDe({ voix }), JSON.stringify(voix)).toEqual({ champ: "voix" });
    expect(modificationDe({ voix: { cle: "inconnue", vitesse: 9, langue: "zz" } })).toEqual({ voix: { cle: "inconnue", vitesse: 9, langue: "zz" } });
  });
});

describe("la jauge de vitesse", () => {
  it("se lit « Normale », sinon le facteur, à la virgule", () => {
    expect([1, 0.75, 0.8, 1.05, 1.15, 1.2].map((v) => texteVitesse(v, 1))).toEqual(["Normale", "×0,75", "×0,8", "×1,05", "×1,15", "×1,2"]);
  });

  it("va de cran en cran, s'aimante sur la normale et tient ses bornes", () => {
    expect(vitesseA(0, B)).toBe(0.75);
    expect(vitesseA(1, B)).toBe(1.2);
    expect(vitesseA(-3, B)).toBe(0.75);
    expect(vitesseA(4, B)).toBe(1.2);
    // 0,96 et 1,04 : la normale ; 1,06 : le cran d'après.
    expect([0.96, 1.04, 1.06].map((v) => vitesseA(partDe(v, B), B))).toEqual([1, 1, 1.05]);
    const lues = new Set(Array.from({ length: 401 }, (_, i) => vitesseA(i / 400, B)));
    expect([...lues]).toEqual([0.75, 0.8, 0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.2]);
  });

  it("la place d'une vitesse, même hors bornes ; l'étirement au-delà d'un bord, 7 % au plus", () => {
    expect([0.75, 1.2, 0.2, 9].map((v) => partDe(v, B))).toEqual([0, 1, 0, 1]);
    // La normale, cinq crans sur neuf.
    expect(partDe(1, B)).toBeCloseTo(5 / 9);
    expect([0, 0.4, 1].map(etirementA)).toEqual([0, 0, 0]);
    expect(etirementA(1.5)).toBeCloseTo(0.045);
    expect([etirementA(-9), etirementA(9)]).toEqual([-0.07, 0.07]);
  });

  it("au clavier : un cran par flèche, les bornes par Début et Fin, rien pour une autre touche", () => {
    expect(["ArrowRight", "ArrowUp", "ArrowLeft", "ArrowDown", "Home", "End"].map((t) => vitesseAuClavier(t, 1.1, B))).toEqual([1.15, 1.15, 1.05, 1.05, 0.75, 1.2]);
    expect([vitesseAuClavier("ArrowRight", 1.2, B), vitesseAuClavier("ArrowLeft", 0.75, B)]).toEqual([1.2, 0.75]);
    for (const t of ["Enter", " ", "Escape", "Tab", "a"]) expect(vitesseAuClavier(t, 1, B)).toBeNull();
    // Neuf crans d'un bout à l'autre, sans dérive des virgules.
    let v = 0.75;
    for (let i = 0; i < 9; i++) v = vitesseAuClavier("ArrowRight", v, B)!;
    expect(v).toBe(1.2);
  });
});

describe("le choix montré avant la réponse", () => {
  const agents = [CLONE, NILO, { ...NILO, id: 3, voix: undefined }].map((a) => agentDe(a)) as AgentVu[];

  it("couvre la voix de l'agent, avec le nom de la liste ; les autres ne bougent pas", () => {
    const vus = avecVoixVoulues(agents, { 2: { cle: "tres-grave", vitesse: 1.2 }, 3: { cle: "tres-grave" } }, LISTE)!;
    expect(vus[1].voix).toEqual({ cle: "tres-grave", nom: "Très grave", vitesse: 1.2, langue: "auto" });
    expect(vus[0]).toBe(agents[0]);
    expect(vus[2].voix).toBeNull();
    // Rien en attente : la liste même.
    expect(avecVoixVoulues(agents, { 2: null }, LISTE)).toBe(agents);
    expect(avecVoixVoulues(null, { 2: { vitesse: 1.2 } }, LISTE)).toBeNull();
  });

  it("de la voix rendue, seuls les champs envoyés comptent ; une clé amène son nom ; sans voix d'avant, la rendue", () => {
    const rendue = { cle: "tres-grave", nom: "Très grave", vitesse: 1.2, langue: "fr" };
    expect(voixReglee(VOIX, { cle: "tres-grave" }, rendue)).toEqual({ ...VOIX, cle: "tres-grave", nom: "Très grave" });
    expect(voixReglee(VOIX, { vitesse: 1.2 }, rendue)).toEqual({ ...VOIX, vitesse: 1.2 });
    expect(voixReglee(VOIX, { langue: "fr" }, rendue)).toEqual({ ...VOIX, langue: "fr" });
    expect(voixReglee(null, { vitesse: 1.2 }, rendue)).toEqual(rendue);
    expect(voixReglee(VOIX, { vitesse: 1.2 }, null)).toBeNull();
  });

  it("un choix est remplacé quand un plus récent porte tout ce qu'il portait", () => {
    expect(remplace({ cle: "a" }, { cle: "b", vitesse: 1 })).toBe(true);
    expect(remplace({ cle: "a", vitesse: 1 }, { cle: "b" })).toBe(false);
    expect(remplace({ cle: "a" }, null)).toBe(false);
  });
});

describe("la fiche défile jusqu'au panneau qui s'ouvre", () => {
  it("rien s'il se voit ; jusqu'à son bas ; jusqu'au haut de sa ligne s'il est plus haut que la vue", () => {
    expect(defilementVers({ ici: 100, vue: 500, haut: 200, bas: 560 })).toBe(100);
    expect(defilementVers({ ici: 0, vue: 500, haut: 300, bas: 640 })).toBe(140);
    expect(defilementVers({ ici: 0, vue: 500, haut: 300, bas: 1200 })).toBe(300);
    // La ligne passée au-dessus de la vue : on y remonte, jamais avant le début.
    expect(defilementVers({ ici: 400, vue: 500, haut: 250, bas: 600 })).toBe(250);
    expect(defilementVers({ ici: 40, vue: 500, haut: -8, bas: 300 })).toBe(0);
  });
});

describe("les routes", () => {
  const porte = { appels: [] as { methode: string; chemin: string; corps?: unknown }[], statut: 200, reponse: {} as unknown };
  beforeEach(() => {
    oublierSessions();
    etat.titulaire = "t_essai";
    Object.assign(porte, { appels: [], statut: 200, reponse: LISTE });
    vi.stubEnv("CLONE_URL", "http://porte.test");
    vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
    vi.stubEnv("APP_URL", "https://app.megga.ai");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit = {}) => {
        const { pathname } = new URL(url);
        if (pathname === "/interne/session") return Response.json({ jeton: "session-porte" });
        porte.appels.push({ methode: init.method ?? "GET", chemin: pathname, corps: init.body ? JSON.parse(String(init.body)) : undefined });
        return Response.json(porte.reponse, { status: porte.statut });
      }),
    );
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  const requete = (chemin: string, corps?: unknown, compte = "u1") =>
    new Request(`https://app.megga.ai${chemin}`, { method: corps ? "PUT" : "GET", headers: { "content-type": "application/json", origin: "https://app.megga.ai", "x-megga-compte": compte }, body: corps ? JSON.stringify(corps) : undefined });
  const regler = (id: string, voix: unknown) => modifier(requete(`/api/clone/agents/${id}`, { voix }), { params: Promise.resolve({ id }) });

  it("la liste vient de la porte, relue, sans rien garder en cache", async () => {
    porte.reponse = { ...LISTE, voix: LISTE.voix.map((v) => ({ ...v, identifiant: "secret" })) };
    const r = await lister(requete("/api/clone/voix"));
    expect([r.status, r.headers.get("cache-control")]).toEqual([200, "no-store"]);
    expect(await r.json()).toEqual(LISTE);
    expect(porte.appels).toEqual([{ methode: "GET", chemin: "/voix", corps: undefined }]);
  });

  it("fermée à la porte (404), illisible (502), sans session ou sous un autre compte (401)", async () => {
    porte.statut = 404;
    porte.reponse = { erreur: "introuvable" };
    expect((await lister(requete("/api/clone/voix"))).status).toBe(404);
    porte.statut = 200;
    porte.reponse = { voix: [] };
    expect((await lister(requete("/api/clone/voix"))).status).toBe(502);
    porte.appels.length = 0;
    expect((await lister(requete("/api/clone/voix", undefined, "u2"))).status).toBe(401);
    etat.titulaire = null;
    expect((await lister(requete("/api/clone/voix"))).status).toBe(401);
    expect(porte.appels).toEqual([]);
  });

  it("la voix du clone et celle d'un agent partent à la porte et reviennent relues", async () => {
    for (const agent of [CLONE, NILO]) {
      porte.reponse = { ...agent, voix: { ...VOIX, vitesse: 1.2 } };
      const r = await regler(String(agent.id), { vitesse: 1.2, nom: "Autre" });
      expect(r.status).toBe(200);
      expect((await r.json()).voix).toEqual({ ...VOIX, vitesse: 1.2 });
      expect(porte.appels.at(-1)).toEqual({ methode: "PUT", chemin: `/agents/${agent.id}`, corps: { voix: { vitesse: 1.2 } } });
    }
  });

  it("un refus se dit avec le texte de la console : avant la porte, ou d'elle", async () => {
    const refusee = { erreur: TC.erreurGenerale, champ: "voix" };
    const avant = await regler("2", { cle: "PAS UNE CLÉ" });
    expect([avant.status, await avant.json(), porte.appels.length]).toEqual([400, refusee, 0]);
    porte.statut = 400;
    porte.reponse = { erreur: "voix invalide", champ: "voix" };
    const apres = await regler("2", { cle: "inconnue" });
    expect([apres.status, await apres.json(), porte.appels.length]).toEqual([400, refusee, 1]);
  });
});

describe("la ligne à l'écran", async () => {
  const { AgentsContexte } = await import("@/components/clone/agents");
  const { LigneVoix } = await import("@/components/clone/voix-agent");
  const rien = async () => ({ ok: true as const });
  const contexte = { agents: null, relire: async () => {}, etatClone: null, direEtatClone: () => {}, versions: {}, fiche: null, ouvrirFiche: () => {}, fermerFiche: () => {}, creation: false, creationSpecialite: null, ouvrirCreation: () => {}, fermerCreation: () => {}, creer: rien, modifier: rien, lireVoix: async () => false, reglerVoix: rien, supprimer: rien, supprimes: new Set<number>() };
  const rendre = (ouvert: boolean, listeVoix: typeof LISTE | null, voix = VOIX) =>
    renderToStaticMarkup(createElement(AgentsContexte.Provider, { value: { ...contexte, listeVoix } }, createElement(LigneVoix, { agent: 2, voix, ouvert, basculer: () => {}, dire: () => {}, chevron: null })));
  const arrets = (h: string) => [...h.matchAll(/<button[^>]*role="radio"[^>]*tabindex="0"[^>]*>/g)].map((m) => m[0]);

  it("repliée, ou la liste pas encore lue : la ligne seule, et elle le dit", () => {
    for (const h of [rendre(false, LISTE), rendre(true, null)]) {
      expect(h).toContain('aria-expanded="false"');
      expect(h).toContain("Énergique");
      expect(h).not.toContain("radiogroup");
    }
  });

  it("ouverte : les voix de la porte, un seul arrêt de tabulation, la vitesse dite ; aucun bouton d'écoute", () => {
    const h = rendre(true, LISTE, { ...VOIX, cle: "tres-grave", nom: "Très grave", vitesse: 1.15, langue: "fr" });
    expect(h.match(/role="radio"/g)).toHaveLength(2);
    expect(arrets(h)).toHaveLength(1);
    expect(arrets(h)[0]).toContain('aria-checked="true"');
    expect(h).toMatch(/role="slider"[^>]*aria-valuemin="0.75" aria-valuemax="1.2" aria-valuenow="1.15" aria-valuetext="×1,15"/);
    expect(h).toContain('<span class="val">Français</span>');
    // La ligne, deux voix, la langue : pas un bouton de plus.
    expect(h.match(/<button/g)).toHaveLength(4);
  });

  it("une voix sortie de la liste : son nom reste sur la ligne, le premier choix prend l'arrêt", () => {
    const h = rendre(true, LISTE, { ...VOIX, cle: "ancienne", nom: "Ancienne" });
    expect(h).toContain('<span class="val">Ancienne</span>');
    expect(h).not.toContain('aria-checked="true"');
    expect(arrets(h)).toHaveLength(1);
  });
});
