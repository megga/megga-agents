import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AgentsContexte, FournirAgents } from "@/components/clone/agents";
import type { AgentVu } from "@/lib/clone-agents";
import { TC } from "@/lib/textes-clone";
import { remettreReact, rendre } from "./react-simule";

// Les écritures d'une voix (agents.tsx, reglerVoix), sans navigateur : le choix montré dans le geste, une écriture à la fois par
// agent, le dernier choix gagnant, le retour en arrière sur un refus. Chaque PUT attend la réponse que l'essai lui donne.

vi.mock("react", async (vrai) => (await import("./react-simule")).simuler(await vrai<object>()));

const VOIX = { cle: "douce", nom: "Douce", vitesse: 1, langue: "auto" };
const agent = (id: number, reste: object = {}) => ({ id, premier: id === 1, prenom: `A${id}`, specialite: null, couleur: null, image: null, pause: false, archive: false, voix: VOIX, ...reste });
const LISTE = {
  voix: ["douce", "grave", "claire"].map((cle) => ({ cle, nom: cle[0].toUpperCase() + cle.slice(1), caractere: "" })),
  langues: ["fr"],
  vitesse: { min: 0.75, max: 1.5, normale: 1 },
};

let lus: string[];
let lectures: Record<string, () => Response>;
let ecritures: { methode: string; chemin: string; corps: unknown; repondre: (corps: unknown, statut?: number) => Promise<void> }[];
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
      return new Promise<Response>((f) => {
        ecritures.push({ methode, chemin, corps: init.body ? JSON.parse(String(init.body)) : undefined, repondre: (corps, statut = 200) => (f(Response.json(corps, { status: statut })), tour() as Promise<void>) });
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
const voixDe = (v: Valeur, id = 2) => v.agents?.find((a) => a.id === id)?.voix;
const voixLues = () => lus.filter((c) => c === "/api/clone/voix").length;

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
    expect(voixDe(vue())).toEqual({ ...VOIX, cle: "grave", nom: "Grave" });
    expect(voixDe(vue(), 3)).toEqual(VOIX);
    expect(ecritures.map((e) => [e.methode, e.chemin, e.corps])).toEqual([["PUT", "/api/clone/agents/2", { voix: { cle: "grave" } }]]);
    await ecritures[0].repondre(agent(2, { voix: { ...VOIX, cle: "grave", nom: "Grave" } }));
    expect(await issue).toEqual({ ok: true });
    expect(voixDe(vue())).toEqual({ ...VOIX, cle: "grave", nom: "Grave" });
  });

  it("plusieurs choix rapides : le dernier gagne, rien n'est perdu, une réponse en retard n'y touche pas", async () => {
    const v = await monter();
    const issues = [v.reglerVoix(2, { cle: "grave" }), v.reglerVoix(2, { cle: "claire" }), v.reglerVoix(2, { vitesse: 1.25 }), v.reglerVoix(2, { langue: "fr" })];
    const voulue = { cle: "claire", nom: "Claire", vitesse: 1.25, langue: "fr" };
    expect(voixDe(vue())).toEqual(voulue);
    expect(ecritures).toHaveLength(1);
    await ecritures[0].repondre(agent(2, { voix: { ...VOIX, cle: "grave", nom: "Grave" } }));
    expect(voixDe(vue())).toEqual(voulue);
    expect(ecritures).toHaveLength(2);
    expect(ecritures[1].corps).toEqual({ voix: { cle: "claire", vitesse: 1.25, langue: "fr" } });
    await ecritures[1].repondre(agent(2, { voix: voulue }));
    expect(await Promise.all(issues)).toEqual(issues.map(() => ({ ok: true })));
    expect(voixDe(vue())).toEqual(voulue);
    expect(ecritures).toHaveLength(2);
  });

  it("un refus ramène la voix d'avant et se dit", async () => {
    const v = await monter();
    const issue = v.reglerVoix(2, { vitesse: 1.4 });
    expect(voixDe(vue())?.vitesse).toBe(1.4);
    await ecritures[0].repondre({ erreur: TC.erreurGenerale, champ: "voix" }, 400);
    expect(await issue).toEqual({ ok: false, erreur: TC.erreurGenerale, champ: "voix" });
    expect(voixDe(vue())).toEqual(VOIX);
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
    const image = v.modifier(2, { image: { mascotte: "Mimo" } });
    void v.reglerVoix(3, { vitesse: 0.9 });
    expect(ecritures.map((e) => e.chemin)).toEqual(["/api/clone/agents/2", "/api/clone/agents/3"]);
    const grave = { ...VOIX, cle: "grave", nom: "Grave" };
    await ecritures[0].repondre(agent(2, { voix: grave }));
    expect(ecritures[2].corps).toEqual({ image: { mascotte: "Mimo" } });
    await ecritures[2].repondre(agent(2, { voix: grave, image: { mascotte: "Mimo" } }));
    expect((await image).ok).toBe(true);
    const vu = vue().agents?.find((a) => a.id === 2) as AgentVu;
    expect([vu.image, vu.voix]).toEqual([{ mascotte: "Mimo" }, grave]);
  });
});
