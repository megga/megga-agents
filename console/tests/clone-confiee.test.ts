import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { lireConversation } from "@/app/api/clone/conversation/lecture";
import { envoyerAuClone } from "@/app/api/clone/messages/envoi";
import { AgentsContexte } from "@/components/clone/agents";
import { ConfieeEnCours, LigneConfiee } from "@/components/clone/confiee";
import { oublierSessions } from "@/lib/clone";
import type { AgentVu } from "@/lib/clone-agents";
import { agentConfie, annonceDesConfiees, type CarteConfiee, cartesConfiees, confieeDe } from "@/lib/clone-confiee";
import { cartesDuFil } from "@/lib/clone-routines";
import { RELIRE_CONFIEE_MS, suivreConfiee, type TacheConfiee, tacheConfieeDe, tacheEnCoursDe, tacheRelue } from "@/lib/clone-taches";
import { TC } from "@/lib/textes-clone";

// La tâche confiée à un agent, dans le fil : le contrat du moteur relu champ par champ, ses phrases, ses états, et le suivi
// pendant que le clone répond. La porte est simulée.

vi.mock("@/lib/clone-session", () => ({ titulaireDe: async () => ({ utilisateur: "u1", lien: { titulaire: "t_essai", zone: "europe" } }) }));

const OBJET = "la relance des factures impayées";
const FINIE = { genre: "confiee", agent: 3, etat: "finie", objet: OBJET, demande: "Liste les factures.", reponse: "Rossi, 1 200 CHF." };
const agent = (id: number, prenom: string): AgentVu => ({ id, premier: id === 1, prenom, specialite: null, couleur: null, image: { mascotte: "Kumo" }, pause: false, archive: false });
const AGENTS = [agent(1, "Zephi"), agent(3, "Kumo")];

describe("les cartes relues", () => {
  it("garde les champs du contrat, et rien d'autre", () => {
    expect(cartesConfiees([{ ...FINIE, jeton: "x" }])).toEqual([FINIE]);
    expect(cartesConfiees([{ ...FINIE, objet: undefined, etat: "interrompue", reponse: "" }])).toEqual([{ genre: "confiee", agent: 3, etat: "interrompue", demande: "Liste les factures.", reponse: "" }]);
  });

  it("mal formée : laissée, sans perdre les autres", () => {
    for (const v of [null, [], "confiee", { ...FINIE, genre: "autre" }, { ...FINIE, etat: "en_cours" }, { ...FINIE, etat: undefined }, { ...FINIE, agent: 1 }, { ...FINIE, agent: 0 }, { ...FINIE, agent: "3" }, { ...FINIE, agent: 3.5 }, { ...FINIE, agent: 2 ** 31 + 1 }])
      expect(cartesConfiees([v, FINIE]), JSON.stringify(v)).toEqual([FINIE]);
    for (const v of [null, undefined, {}, "x", 3]) expect(cartesConfiees(v)).toEqual([]);
  });

  it("un objet ou un texte mal formé ne se montre pas ; les bornes du contrat tiennent", () => {
    for (const objet of [3, null, "", " \n ", {}]) expect(confieeDe({ agent: 3, objet })).toEqual({ agent: 3 });
    expect(confieeDe({ agent: 3, objet: "la relance\n des\u202e factures" })).toEqual({ agent: 3, objet: "la relance des factures" });
    expect([...(confieeDe({ agent: 3, objet: "é".repeat(200) })?.objet ?? "")]).toHaveLength(80);
    const [c] = cartesConfiees([{ ...FINIE, demande: 4, reponse: "a\r\nb" + "x".repeat(9000) }]);
    expect(c.demande).toBe("");
    expect(c.reponse.startsWith("a\nb")).toBe(true);
    expect(c.reponse).toHaveLength(4000);
  });

  it("trois au plus, dans l'ordre ; le fil les garde avec les autres cartes", () => {
    expect(cartesConfiees([3, 4, 5, 6].map((a) => ({ ...FINIE, agent: a }))).map((c) => c.agent)).toEqual([3, 4, 5]);
    expect(cartesDuFil([FINIE, { genre: "connexion", service: "notion", nom: "Notion" }]).map((c) => c.genre)).toEqual(["confiee", "connexion"]);
  });
});

describe("la tâche en cours", () => {
  const brute = { tache: "t-1", agent: 1, genre: "demande", confiee: { agent: 3, objet: OBJET } };

  it("celle du clone qui attend un agent, avec ou sans `quoi`", () => {
    expect(tacheConfieeDe(brute)).toEqual({ tache: "t-1", confiee: { agent: 3, objet: OBJET } });
    for (const v of [null, [], { ...brute, agent: 3 }, { ...brute, genre: "reprise" }, { ...brute, genre: undefined }, { ...brute, tache: "a/b" }, { ...brute, confiee: undefined }, { ...brute, confiee: { agent: 1 } }, { ...brute, confiee: [3] }]) expect(tacheConfieeDe(v), JSON.stringify(v)).toBeNull();
  });

  it("la route rend les deux ; le Journal garde sa règle : sans `quoi`, rien", () => {
    expect(tacheRelue({ ...brute, quoi: "Relancer", autre: 1 })).toEqual({ tache: "t-1", agent: 1, genre: "demande", quoi: "Relancer", confiee: { agent: 3, objet: OBJET } });
    expect(tacheRelue({ tache: "t-2", agent: 4, quoi: "Trier" })).toEqual({ tache: "t-2", agent: 4, quoi: "Trier" });
    expect(tacheRelue({ tache: "t-2", agent: 4 })).toBeNull();
    // Ce que l'écran relit de la réponse de la route.
    const rendue = tacheRelue(brute);
    expect(tacheConfieeDe(rendue)).toEqual({ tache: "t-1", confiee: { agent: 3, objet: OBJET } });
    expect(tacheEnCoursDe(rendue)).toBeNull();
    expect(tacheEnCoursDe({ ...brute, quoi: "Relancer" })).toEqual({ tache: "t-1", agent: 1, quoi: "Relancer" });
  });
});

describe("les routes", () => {
  let reponse: unknown;
  beforeEach(() => {
    oublierSessions();
    vi.stubEnv("CLONE_URL", "http://porte.test");
    vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => Response.json(new URL(url).pathname === "/interne/session" ? { jeton: "session-porte" } : reponse)),
    );
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("la réponse d'un message et la conversation portent la carte relue, même sans texte", async () => {
    reponse = { reponse: "", cartes: [{ ...FINIE, secret: 1 }] };
    expect(await (await envoyerAuClone("t_essai", "/messages", { texte: "Relance" })).json()).toEqual({ reponse: "", cartes: [FINIE] });
    reponse = [{ id: 8, auteur: "clone", canal: "app", texte: "", cartes: [{ ...FINIE, secret: 1 }] }];
    expect(await (await lireConversation(new Request("https://app.megga.ai/api/clone/conversation"), "/conversation")).json()).toEqual({ echanges: [{ id: 8, auteur: "clone", canal: "app", texte: "", cartes: [FINIE] }] });
  });
});

describe("les phrases", () => {
  it("en cours, puis au passé ; sans objet, « une tâche »", () => {
    expect(TC.confiee.enCours("Zephi", "Kumo", OBJET)).toBe("Zephi confie à Kumo la relance des factures impayées");
    expect(TC.confiee.enCours("Zephi", "Kumo")).toBe("Zephi confie une tâche à Kumo");
    expect(TC.confiee.faite("Zephi", "Kumo", OBJET)).toBe("Zephi a confié à Kumo la relance des factures impayées");
    expect(TC.confiee.faite("Zephi", "Kumo")).toBe("Zephi a confié une tâche à Kumo");
  });

  it("l'annonce dit chaque ligne montrée et son état ; un agent absent n'y est pas", () => {
    const l = cartesConfiees([FINIE, { ...FINIE, etat: "arretee", objet: undefined }, { ...FINIE, agent: 9 }]);
    expect(annonceDesConfiees(l, "Zephi", AGENTS)).toEqual([`Zephi a confié à Kumo ${OBJET}`, "Zephi a confié une tâche à Kumo, Arrêtée"]);
    expect(annonceDesConfiees(l, "Zephi", null)).toEqual([]);
    expect(agentConfie({ agent: 1 }, AGENTS)).toBeUndefined();
  });
});

describe("la ligne", () => {
  const rien = async () => ({ ok: false as const, erreur: "" });
  const contexte = (agents: AgentVu[] | null) => ({ agents, relire: async () => {}, versions: {}, fiche: null, ouvrirFiche: () => {}, fermerFiche: () => {}, creation: false, creationSpecialite: null, ouvrirCreation: () => {}, fermerCreation: () => {}, creer: rien, modifier: rien, supprimer: rien, supprimes: new Set<number>() });
  const rendre = (carte: Partial<CarteConfiee>, ouverteAuDepart = false, agents: AgentVu[] | null = AGENTS) =>
    renderToStaticMarkup(createElement(AgentsContexte.Provider, { value: contexte(agents) }, createElement(LigneConfiee, { carte: { ...(FINIE as CarteConfiee), ...carte }, ouverteAuDepart })));

  it("finie : fermée au départ, elle s'ouvre sur la demande puis la réponse", () => {
    const ferme = rendre({});
    expect(ferme).toContain('aria-expanded="false"');
    expect(ferme).not.toContain("Liste les factures.");
    const ouvert = rendre({}, true);
    expect(ouvert).toContain('aria-expanded="true"');
    expect(ouvert.indexOf("Liste les factures.")).toBeGreaterThan(0);
    expect(ouvert.indexOf("Rossi")).toBeGreaterThan(ouvert.indexOf("Liste les factures."));
    expect(rendre({ reponse: "" }, true).match(/<b /g)).toHaveLength(1);
    // Rien à lire : rien à ouvrir.
    expect(rendre({ demande: "", reponse: "" })).not.toContain("<button");
  });

  it("le HTML d'un texte reste du texte", () => {
    const h = rendre({ reponse: "<img src=x onerror=alert(1)>", objet: "<b>x</b>" }, true);
    expect(h).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(h).toContain("&lt;b&gt;x&lt;/b&gt;");
  });

  it("arrêtée ou interrompue : son mot, et rien à ouvrir", () => {
    for (const [etat, mot] of [["arretee", "Arrêtée"], ["interrompue", "Interrompue"]] as const) {
      const h = rendre({ etat }, true);
      expect(h).toContain(`>${mot}</span>`);
      expect(h).not.toContain("<button");
      expect(h).not.toContain("Rossi");
    }
  });

  it("un agent absent de la liste, ou la liste pas encore lue : rien", () => {
    expect(rendre({ agent: 9 })).toBe("");
    expect(rendre({}, false, null)).toBe("");
  });

  it("en cours : « Arrêter » nommé ; demandé, il s'éteint sans perdre le focus", () => {
    const h = (occupe: boolean) =>
      renderToStaticMarkup(createElement(AgentsContexte.Provider, { value: contexte(AGENTS) }, createElement(ConfieeEnCours, { confiee: { agent: 3 }, agent: AGENTS[1], occupe, arreter: () => {}, rendreFocus: () => {} })));
    expect(h(false)).toContain("Zephi confie une tâche à Kumo");
    expect(h(false)).toContain('aria-label="Arrêter" aria-disabled="false"');
    expect(h(true)).toContain('aria-disabled="true"');
    expect(h(true)).not.toContain(" disabled");
  });
});

describe("le suivi pendant la réponse", () => {
  const T: TacheConfiee = { tache: "t-1", confiee: { agent: 3 } };
  let page: EventTarget & { visibilityState: DocumentVisibilityState };
  const suivre = (lire: () => Promise<TacheConfiee | null | undefined>, recevoir: (t: TacheConfiee | null) => void) => suivreConfiee(lire, recevoir, page as unknown as Document);
  beforeEach(() => {
    vi.useFakeTimers();
    page = Object.assign(new EventTarget(), { visibilityState: "visible" as DocumentVisibilityState });
  });
  afterEach(() => vi.useRealTimers());

  it("relit toutes les 2 s, ne dit que les changements, garde la ligne sur une panne", async () => {
    const suite = [T, { ...T }, undefined, null];
    const lire = vi.fn(async () => suite.shift());
    const recevoir = vi.fn();
    const arreter = suivre(lire, recevoir);
    expect(lire).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(RELIRE_CONFIEE_MS * 3);
    expect(lire).toHaveBeenCalledTimes(3);
    expect(recevoir.mock.calls).toEqual([[T]]);
    await vi.advanceTimersByTimeAsync(RELIRE_CONFIEE_MS);
    expect(recevoir.mock.calls).toEqual([[T], [null]]);
    arreter();
  });

  it("une lecture lente n'est jamais doublée, même au retour sur l'onglet", async () => {
    let rendre: (t: TacheConfiee | null) => void = () => {};
    const lire = vi.fn(() => new Promise<TacheConfiee | null>((f) => (rendre = f)));
    const arreter = suivre(lire, () => {});
    await vi.advanceTimersByTimeAsync(RELIRE_CONFIEE_MS * 10);
    page.dispatchEvent(new Event("visibilitychange"));
    expect(lire).toHaveBeenCalledTimes(1);
    rendre(null);
    await vi.advanceTimersByTimeAsync(RELIRE_CONFIEE_MS);
    expect(lire).toHaveBeenCalledTimes(2);
    arreter();
  });

  it("onglet caché : rien n'est lu ; au retour, une lecture tout de suite, puis le même rythme", async () => {
    const lire = vi.fn(async () => null);
    const arreter = suivre(lire, () => {});
    page.visibilityState = "hidden";
    await vi.advanceTimersByTimeAsync(RELIRE_CONFIEE_MS * 5);
    expect(lire).not.toHaveBeenCalled();
    page.visibilityState = "visible";
    page.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
    expect(lire).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(RELIRE_CONFIEE_MS);
    expect(lire).toHaveBeenCalledTimes(2);
    arreter();
  });

  it("arrêté : plus aucune lecture, et celle en route ne dit plus rien", async () => {
    let rendre: (t: TacheConfiee | null) => void = () => {};
    const lire = vi.fn(() => new Promise<TacheConfiee | null>((f) => (rendre = f)));
    const recevoir = vi.fn();
    const arreter = suivre(lire, recevoir);
    await vi.advanceTimersByTimeAsync(RELIRE_CONFIEE_MS);
    arreter();
    rendre(T);
    await vi.advanceTimersByTimeAsync(RELIRE_CONFIEE_MS * 5);
    page.dispatchEvent(new Event("visibilitychange"));
    expect(lire).toHaveBeenCalledTimes(1);
    expect(recevoir).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
