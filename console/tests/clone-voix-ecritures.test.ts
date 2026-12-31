import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentsContexte, FournirAgents } from "@/components/clone/agents";
import { FicheAgent } from "@/components/clone/fiche-agent";
import { LigneVoix } from "@/components/clone/voix-agent";
import type { AgentVu } from "@/lib/clone-agents";
import { TC } from "@/lib/textes-clone";
import { boutons, element, remettreReact, rendre } from "./react-simule";

// Les écritures d'une voix (agents.tsx, reglerVoix), sans navigateur : le choix montré dans le geste, une voix à la fois par
// agent, le dernier choix gagnant, le retour en arrière sur un refus, et les autres écritures de l'agent qui la croisent. Chaque
// écriture attend la réponse que l'essai lui donne.

vi.mock("react", async (vrai) => (await import("./react-simule")).simuler(await vrai<object>()));
vi.mock("next/navigation", () => ({ useRouter: () => ({}), usePathname: () => "/clone" }));

const VOIX = { cle: "douce", nom: "Douce", vitesse: 1, langue: "auto" };
const GRAVE = { ...VOIX, cle: "grave", nom: "Grave" };
const MIMO = { mascotte: "Mimo" };
const agent = (id: number, reste: object = {}) => ({ id, premier: id === 1, prenom: `A${id}`, specialite: null, couleur: null, image: null, pause: false, archive: false, voix: VOIX, ...reste });
const LISTE = {
  voix: ["douce", "grave", "claire"].map((cle) => ({ cle, nom: cle[0].toUpperCase() + cle.slice(1), caractere: "" })),
  langues: ["fr"],
  vitesse: { min: 0.75, max: 1.2, normale: 1 },
};

let lus: string[];
let lectures: Record<string, () => Response | Promise<Response>>;
let ecritures: { methode: string; chemin: string; corps: unknown; repondre: (corps: unknown, statut?: number) => Promise<void>; couper: () => Promise<void> }[];
const tour = () => new Promise((f) => setTimeout(f, 0));
beforeEach(() => {
  remettreReact();
  lus = [];
  ecritures = [];
  lectures = { "/api/clone/agents": () => Response.json([agent(1), agent(2), agent(3)]), "/api/clone/voix": () => Response.json(LISTE) };
  vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {} });
  vi.stubGlobal(
    "fetch",
    vi.fn((chemin: string, init: RequestInit = {}) => {
      const methode = init.method ?? "GET";
      if (methode === "GET") {
        lus.push(chemin);
        return Promise.resolve(lectures[chemin]?.() ?? Response.json({}));
      }
      return new Promise<Response>((f, rejeter) => {
        ecritures.push({
          methode,
          chemin,
          corps: init.body ? JSON.parse(String(init.body)) : undefined,
          repondre: (corps, statut = 200) => (f(Response.json(corps, { status: statut })), tour() as Promise<void>),
          couper: () => (rejeter(new TypeError("réseau coupé")), tour() as Promise<void>),
        });
      });
    }),
  );
});
afterEach(() => void vi.unstubAllGlobals());

type Valeur = React.ContextType<typeof AgentsContexte>;
const props = { children: null, avantFiche: () => {} };
const vue = () => rendre(FournirAgents, props).props.value as Valeur;
/** La coquille montée, sa liste d'agents lue, puis celle des voix. */
const monter = async () => {
  for (let i = 0; i < 3; i++) {
    vue();
    await tour();
  }
  return vue();
};
const agentVu = (v: Valeur, id = 2) => v.agents?.find((a) => a.id === id) as AgentVu;
const voixDe = (v: Valeur, id = 2) => agentVu(v, id)?.voix;
const voixLues = () => lus.filter((c) => c === "/api/clone/voix").length;
const listesLues = () => lus.filter((c) => c === "/api/clone/agents").length;
/** Les listes d'agents demandées ensuite attendent la réponse que l'essai leur donne. */
const retenirListes = () => {
  const listes: ((l: unknown[]) => Promise<void>)[] = [];
  lectures["/api/clone/agents"] = () => new Promise((f) => listes.push((l) => (f(Response.json(l)), tour() as Promise<void>)));
  return listes;
};
const parties = () => ecritures.map((e) => `${e.methode} ${e.chemin.split("/").at(-1)}`);

describe("la liste des voix", () => {
  it("se lit une fois, avant toute fiche, dès qu'un agent a une voix", async () => {
    const v = await monter();
    expect(v.listeVoix).toEqual(LISTE);
    await v.lireVoix();
    await v.relire();
    await monter();
    expect(voixLues()).toBe(1);
  });

  it("la fonction fermée à la porte : aucune demande", async () => {
    lectures["/api/clone/agents"] = () => Response.json([agent(1, { voix: null }), agent(2, { voix: null })]);
    const v = await monter();
    expect([v.agents?.length, v.listeVoix, voixLues()]).toEqual([2, null, 0]);
  });

  it("en panne : relue à la demande suivante", async () => {
    lectures["/api/clone/voix"] = () => Response.json({ erreur: "x" }, { status: 503 });
    const v = await monter();
    expect(v.listeVoix).toBeNull();
    expect(await v.lireVoix()).toBe(false);
    lectures["/api/clone/voix"] = () => Response.json(LISTE);
    expect(await Promise.all([v.lireVoix(), v.lireVoix()])).toEqual([true, true]);
    expect(vue().listeVoix).toEqual(LISTE);
    expect(voixLues()).toBe(3);
  });
});

describe("régler la voix", () => {
  it("se voit avant la réponse, puis devient ce que la porte rend", async () => {
    const v = await monter();
    const issue = v.reglerVoix(2, { cle: "grave" });
    expect(voixDe(vue())).toEqual(GRAVE);
    expect(voixDe(vue(), 3)).toEqual(VOIX);
    expect(ecritures.map((e) => [e.methode, e.chemin, e.corps])).toEqual([["PUT", "/api/clone/agents/2", { voix: { cle: "grave" } }]]);
    await ecritures[0].repondre(agent(2, { voix: GRAVE }));
    expect(await issue).toEqual({ ok: true });
    expect(voixDe(vue())).toEqual(GRAVE);
  });

  it("plusieurs choix rapides : le dernier gagne, rien n'est perdu, une réponse en retard n'y touche pas", async () => {
    const v = await monter();
    const issues = [v.reglerVoix(2, { cle: "grave" }), v.reglerVoix(2, { cle: "claire" }), v.reglerVoix(2, { vitesse: 1.15 }), v.reglerVoix(2, { langue: "fr" })];
    const voulue = { cle: "claire", nom: "Claire", vitesse: 1.15, langue: "fr" };
    expect(voixDe(vue())).toEqual(voulue);
    expect(ecritures).toHaveLength(1);
    await ecritures[0].repondre(agent(2, { voix: GRAVE }));
    expect(voixDe(vue())).toEqual(voulue);
    expect(ecritures).toHaveLength(2);
    expect(ecritures[1].corps).toEqual({ voix: { cle: "claire", vitesse: 1.15, langue: "fr" } });
    await ecritures[1].repondre(agent(2, { voix: voulue }));
    expect(await Promise.all(issues)).toEqual(issues.map(() => ({ ok: true })));
    expect(voixDe(vue())).toEqual(voulue);
    expect(ecritures).toHaveLength(2);
  });

  it("un refus ramène la voix d'avant et se dit", async () => {
    const v = await monter();
    const issue = v.reglerVoix(2, { vitesse: 1.2 });
    expect(voixDe(vue())?.vitesse).toBe(1.2);
    await ecritures[0].repondre({ erreur: TC.erreurGenerale, champ: "voix" }, 400);
    expect(await issue).toEqual({ ok: false, erreur: TC.erreurGenerale, champ: "voix" });
    expect(voixDe(vue())).toEqual(VOIX);
  });

  it("une panne du réseau ramène la voix d'avant, se dit, relit la liste ; le réglage suivant part", async () => {
    const v = await monter();
    const lues = listesLues();
    const issue = v.reglerVoix(2, { cle: "grave" });
    await ecritures[0].couper();
    expect(await issue).toEqual({ ok: false, erreur: TC.erreurGenerale });
    expect(voixDe(vue())).toEqual(VOIX);
    expect(listesLues()).toBe(lues + 1);
    void v.reglerVoix(2, { vitesse: 1.2 });
    expect(ecritures[1].corps).toEqual({ voix: { vitesse: 1.2 } });
  });

  it("le refus d'un choix déjà remplacé ne se dit pas ; le suivant part", async () => {
    const v = await monter();
    const premier = v.reglerVoix(2, { cle: "grave" });
    const second = v.reglerVoix(2, { cle: "claire" });
    await ecritures[0].repondre({ erreur: "x" }, 400);
    expect(await premier).toEqual({ ok: true });
    expect(voixDe(vue())?.cle).toBe("claire");
    await ecritures[1].repondre(agent(2, { voix: { ...VOIX, cle: "claire", nom: "Claire" } }));
    expect(await second).toEqual({ ok: true });
    expect(voixDe(vue())?.nom).toBe("Claire");
  });

  it("l'image attend la voix du même agent, et ne la perd pas ; un autre agent n'attend pas", async () => {
    const v = await monter();
    void v.reglerVoix(2, { cle: "grave" });
    const image = v.modifier(2, { image: MIMO });
    void v.reglerVoix(3, { vitesse: 0.9 });
    expect(parties()).toEqual(["PUT 2", "PUT 3"]);
    await ecritures[0].repondre(agent(2, { voix: GRAVE }));
    expect(ecritures[2].corps).toEqual({ image: MIMO });
    await ecritures[2].repondre(agent(2, { voix: GRAVE, image: MIMO }));
    expect((await image).ok).toBe(true);
    expect(agentVu(vue())).toMatchObject({ image: MIMO, voix: GRAVE });
  });
});

describe("la voix et les autres écritures du même agent", () => {
  it("une autre mascotte, sans voix choisie : la voix montrée est celle que la porte rend avec elle", async () => {
    const v = await monter();
    const issue = v.modifier(2, { image: MIMO });
    await ecritures[0].repondre(agent(2, { image: MIMO, voix: GRAVE }));
    expect((await issue).ok).toBe(true);
    expect(agentVu(vue())).toMatchObject({ image: MIMO, voix: GRAVE });
  });

  it("sans voix en route, modifier et supprimer partent dans le geste, sans s'attendre", async () => {
    const v = await monter();
    void v.modifier(2, { prenom: "Lea" });
    void v.supprimer(2);
    expect(parties()).toEqual(["PUT 2", "DELETE 2"]);
  });

  it("supprimer attend la voix en route, puis part", async () => {
    const v = await monter();
    void v.reglerVoix(2, { cle: "grave" });
    const issue = v.supprimer(2);
    expect(parties()).toEqual(["PUT 2"]);
    await ecritures[0].repondre(agent(2, { voix: GRAVE }));
    expect(parties()).toEqual(["PUT 2", "DELETE 2"]);
    lectures["/api/clone/agents"] = () => Response.json([agent(1), agent(3)]);
    await ecritures[1].repondre({ ok: true });
    expect(await issue).toEqual({ ok: true });
    expect(vue().agents?.map((a) => a.id)).toEqual([1, 3]);
  });

  it("la voix part pendant une modification ; la réponse tardive de celle-ci ne ramène pas l'ancienne", async () => {
    const v = await monter();
    void v.modifier(2, { image: MIMO });
    void v.reglerVoix(2, { cle: "grave" });
    expect(parties()).toEqual(["PUT 2", "PUT 2"]);
    await ecritures[1].repondre(agent(2, { voix: GRAVE }));
    await ecritures[0].repondre(agent(2, { image: MIMO }));
    expect(agentVu(vue())).toMatchObject({ image: MIMO, voix: GRAVE });
  });

  // Sans voix choisie, la vitesse et la mascotte croisées ; GRAVE est la voix de départ de la nouvelle.
  for (const ecrite of ["l'image", "la vitesse"])
    for (const repondue of ["l'image", "la vitesse"])
      it(`${ecrite} écrite d'abord, ${repondue} répondue d'abord : la vitesse réglée, sur la voix de la nouvelle mascotte`, async () => {
        const v = await monter();
        const lues = listesLues();
        void v.modifier(2, { image: MIMO });
        void v.reglerVoix(2, { vitesse: 1.2 });
        const image = () => ecritures[0].repondre(agent(2, { image: MIMO, voix: ecrite === "l'image" ? GRAVE : { ...GRAVE, vitesse: 1.2 } }));
        const vitesse = () => ecritures[1].repondre(agent(2, ecrite === "l'image" ? { image: MIMO, voix: { ...GRAVE, vitesse: 1.2 } } : { voix: { ...VOIX, vitesse: 1.2 } }));
        for (const repondre of repondue === "l'image" ? [image, vitesse] : [vitesse, image]) await repondre();
        expect(agentVu(vue())).toMatchObject({ image: MIMO, voix: { ...GRAVE, vitesse: 1.2 } });
        expect(listesLues()).toBe(lues);
      });

  it("la réponse tardive de la voix ne ramène pas l'ancienne image", async () => {
    const v = await monter();
    void v.modifier(2, { image: MIMO });
    void v.reglerVoix(2, { cle: "grave" });
    await ecritures[0].repondre(agent(2, { image: MIMO }));
    await ecritures[1].repondre(agent(2, { voix: GRAVE }));
    expect(agentVu(vue())).toMatchObject({ image: MIMO, voix: GRAVE });
  });

  it("la réponse de la voix, après la suppression, ne ramène pas l'agent", async () => {
    const v = await monter();
    void v.supprimer(2);
    void v.reglerVoix(2, { cle: "grave" });
    expect(parties()).toEqual(["DELETE 2", "PUT 2"]);
    lectures["/api/clone/agents"] = () => Response.json([agent(1), agent(3)]);
    await ecritures[0].repondre({ ok: true });
    await ecritures[1].repondre(agent(2, { voix: GRAVE }));
    expect(vue().agents?.map((a) => a.id)).toEqual([1, 3]);
  });
});

describe("une relecture de la liste et la voix", () => {
  it("la liste d'avant, reçue après la voix, ne ramène pas l'ancienne", async () => {
    const v = await monter();
    const listes = retenirListes();
    void v.relire();
    void v.reglerVoix(2, { cle: "grave" });
    await ecritures[0].repondre(agent(2, { voix: GRAVE }));
    await listes[0]([agent(1), agent(2), agent(3)]);
    expect(voixDe(vue())).toEqual(GRAVE);
  });

  it("en vol à la réponse de la voix, elle repart : une pause et une suppression faites ailleurs se voient", async () => {
    const v = await monter();
    const listes = retenirListes();
    void v.relire();
    void v.reglerVoix(2, { cle: "grave" });
    await ecritures[0].repondre(agent(2, { voix: GRAVE }));
    expect(listes).toHaveLength(2);
    const relue = [agent(1), agent(2, { voix: GRAVE, pause: true })];
    await listes[0](relue);
    await listes[1](relue);
    expect(vue().agents).toEqual(relue);
  });

  it("aucune en vol : aucune lecture de plus, même après une en panne", async () => {
    const v = await monter();
    lectures["/api/clone/agents"] = () => Response.json({}, { status: 503 });
    await v.relire();
    const lues = listesLues();
    void v.reglerVoix(2, { cle: "grave" });
    await ecritures[0].repondre(agent(2, { voix: GRAVE }));
    expect(voixDe(vue())).toEqual(GRAVE);
    expect(listesLues()).toBe(lues);
  });
});

describe("un clic sur une voix de la liste", () => {
  it("envoie sa clé, même celle déjà montrée", () => {
    const contexte = AgentsContexte as unknown as { _currentValue: Valeur };
    const avant = contexte._currentValue;
    const regles: unknown[] = [];
    contexte._currentValue = { ...avant, listeVoix: LISTE, reglerVoix: async (id, choix) => (regles.push([id, choix]), { ok: true }) };
    try {
      const ligne = rendre(LigneVoix, { agent: 2, voix: VOIX, ouvert: true, basculer: () => {}, dire: () => {}, chevron: null });
      const choix = element(ligne, (p) => p.className === "ag-voix-liste")!;
      remettreReact();
      const voix = boutons(rendre(choix.type as (p: object) => unknown, choix.props));
      expect(voix.map((b) => [b.texte, b.props["aria-checked"]])).toEqual([["Douce", true], ["Grave", false], ["Claire", false]]);
      voix[0].cliquer();
      voix[1].cliquer();
      expect(regles).toEqual([[2, { cle: "douce" }], [2, { cle: "grave" }]]);
    } finally {
      contexte._currentValue = avant;
    }
  });
});

describe("la fiche", () => {
  it("un réglage qui répond ne referme que son panneau, pas celui ouvert entre-temps", async () => {
    const contexte = AgentsContexte as unknown as { _currentValue: Valeur };
    const avant = contexte._currentValue;
    let repondre = () => {};
    contexte._currentValue = { ...avant, agents: [agent(2) as AgentVu], fiche: { id: 2, depart: { bw: 0, bh: 0, by: 0 }, n: 1 }, modifier: () => new Promise((f) => (repondre = () => f({ ok: true }))) };
    try {
      const fiche = rendre(FicheAgent, {});
      for (const entreTemps of [false, true]) {
        remettreReact();
        const vus = () => boutons(rendre(fiche.type as (p: object) => unknown, fiche.props));
        const ligne = (nom: string) => vus().find((b) => b.texte.startsWith(nom))!;
        ligne("Image").cliquer();
        vus().find((b) => b.props["aria-label"] === "Mimo")!.cliquer();
        if (entreTemps) ligne("Couleur").cliquer();
        repondre();
        await tour();
        expect([ligne("Image"), ligne("Couleur")].map((b) => b.props["aria-expanded"])).toEqual([false, entreTemps]);
      }
    } finally {
      contexte._currentValue = avant;
    }
  });
});
