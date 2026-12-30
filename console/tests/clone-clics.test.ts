import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CarteQuestion } from "@/app/clone/(logiciel)/choix";
import { AvisPause, LignePause } from "@/app/clone/(logiciel)/pause";
import { FenetreRegle, SuiteRegle } from "@/app/clone/(logiciel)/regles";
import { AgentsContexte, FournirAgents } from "@/components/clone/agents";
import type { Portrait } from "@/lib/clone-accueil";
import type { CarteChoix } from "@/lib/clone-choix";
import { enPauseDansLaBarre, type EtatPause } from "@/lib/clone-pause";
import { boutons, element, remettreReact, rendre, texteDe } from "./react-simule";

// Ce qui part au clic, sans navigateur (react-simule.ts) : l'option choisie, une seule fois ; la pause et la reprise ; les mots
// lus d'une règle confirmée ; et l'état du clone que la barre lit. Le réseau est simulé.

vi.mock("react", async (vrai) => (await import("./react-simule")).simuler(await vrai<object>()));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }), usePathname: () => "/clone" }));

let postes: { chemin: string; methode: string; corps: unknown }[];
let reponses: Record<string, unknown>;
beforeEach(() => {
  remettreReact();
  postes = [];
  reponses = {};
  vi.stubGlobal("document", { activeElement: null, visibilityState: "visible" });
  vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => true });
  vi.stubGlobal("requestAnimationFrame", () => 0);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal(
    "fetch",
    vi.fn(async (chemin: string, init: RequestInit = {}) => {
      if (init.method && init.method !== "GET") postes.push({ chemin, methode: init.method, corps: JSON.parse(String(init.body)) });
      return Response.json(reponses[chemin] ?? {});
    }),
  );
});
afterEach(() => void vi.unstubAllGlobals());

const attendre = () => new Promise((f) => setTimeout(f, 0));
const bouton = (x: unknown, texte: string) => {
  const b = boutons(x).find((b) => b.texte === texte);
  if (!b) throw new Error(`pas de bouton « ${texte} » parmi ${boutons(x).map((b) => b.texte).join(", ")}`);
  return b;
};

describe("la question à choix", () => {
  const CARTE: CarteChoix = { genre: "choix", tache: "t1", rang: 0, question: "Quel devis ?", options: ["Mars", "Avril", "Mai"], etat: "attend" };
  /** La carte, et ce qu'elle envoie ; chaque envoi reste en route jusqu'à `repondre`. */
  const poser = (occupe = false) => {
    const envois: number[] = [];
    let repondre: (souci: string | null) => void = () => {};
    const props = { carte: CARTE, occupe, rendreFocus: () => {}, choisir: (n: number) => (envois.push(n), new Promise<string | null>((f) => (repondre = f))) };
    return { envois, vue: () => rendre(CarteQuestion, props), repondre: async (s: string | null) => (repondre(s), await attendre()) };
  };

  it("chaque option envoie son numéro, dès 1", async () => {
    for (const [texte, n] of [["Mars", 1], ["Avril", 2], ["Mai", 3]] as const) {
      remettreReact();
      const q = poser();
      bouton(q.vue(), texte).cliquer();
      expect(q.envois, texte).toEqual([n]);
    }
  });

  it("un double clic, ou un clic sur une autre option pendant l'envoi, n'envoie rien de plus", async () => {
    const q = poser();
    const v = q.vue();
    bouton(v, "Avril").cliquer();
    bouton(v, "Avril").cliquer();
    bouton(v, "Mars").cliquer();
    // De même après un nouveau rendu : les options se disent éteintes.
    expect(boutons(q.vue()).every((b) => b.props["aria-disabled"] === true)).toBe(true);
    bouton(q.vue(), "Mai").cliquer();
    expect(q.envois).toEqual([2]);
    // Refusé : la question se répond de nouveau.
    await q.repondre("Une erreur.");
    bouton(q.vue(), "Mars").cliquer();
    expect(q.envois).toEqual([2, 1]);
  });

  it("pendant qu'un message part, un clic n'envoie rien", () => {
    const q = poser(true);
    bouton(q.vue(), "Mars").cliquer();
    expect(q.envois).toEqual([]);
  });
});

describe("la pause", () => {
  const ligne = (initial: EtatPause | null) => () => rendre(LignePause, { initial });

  it("« Mettre en pause » la pose au premier clic, sans autre question", async () => {
    const vue = ligne("marche");
    bouton(vue(), "Mettre en pause").cliquer();
    await attendre();
    expect(postes).toEqual([{ chemin: "/api/clone/agents/1/etat", methode: "PUT", corps: { pause: true } }]);
    expect(boutons(vue()).map((b) => b.texte)).toEqual(["Reprendre"]);
  });

  it("« Reprendre » la lève, dans les Réglages et sur le bandeau : jamais une pause", async () => {
    bouton(ligne("pause")(), "Reprendre").cliquer();
    await attendre();
    remettreReact();
    bouton(rendre(AvisPause, { etat: "pause" as const }), "Reprendre").cliquer();
    await attendre();
    const REPRISE = { chemin: "/api/clone/agents/1/etat", methode: "PUT", corps: { pause: false } };
    expect(postes).toEqual([REPRISE, REPRISE]);
  });

  it("repris, le bandeau s'en va ; remis en pause depuis les Réglages ouverts par-dessus, il revient", async () => {
    const contexte = AgentsContexte as unknown as { _currentValue: { etatClone: EtatPause | null; direEtatClone: (e: EtatPause) => void } };
    const avant = contexte._currentValue;
    const dit = { ...avant, etatClone: "pause" as EtatPause, direEtatClone: (e: EtatPause) => void (dit.etatClone = e) };
    contexte._currentValue = dit;
    try {
      const vue = () => rendre(AvisPause, { etat: "pause" as const });
      bouton(vue(), "Reprendre").cliquer();
      await attendre();
      expect(boutons(vue())).toEqual([]);
      dit.direEtatClone("pause");
      expect(boutons(vue()).map((b) => b.texte)).toEqual(["Reprendre"]);
    } finally {
      contexte._currentValue = avant;
    }
  });
});

describe("confirmer une règle", () => {
  const regle = (x: Partial<Portrait["regles"][number]>): Portrait["regles"][number] => ({ id: 4, texte: "Jamais de virement", domaine: null, active: true, motif: null, dure: true, traduction: null, ...x });
  const confirmer = async (r: Portrait["regles"][number]) => {
    remettreReact();
    postes = [];
    bouton(rendre(SuiteRegle, { regle: r, relire: async () => {} }), "Confirmer").cliquer();
    await attendre();
    return postes;
  };

  it("envoie les mots et le domaine lus à l'écran", async () => {
    expect(await confirmer(regle({ traduction: { etat: "proposee", termes: ["virement", "Dupont, Jean"], domaine: "mails" } }))).toEqual([
      { chemin: "/api/clone/regles/4", methode: "POST", corps: { decision: "accepter", mots: "virement, Dupont Jean", domaine: "mails" } },
    ]);
    expect((await confirmer(regle({ traduction: { etat: "proposee", termes: ["iban"], domaine: null } })))[0].corps).toEqual({ decision: "accepter", mots: "iban", domaine: null });
  });
});

describe("la fenêtre d'une règle", () => {
  const AIDE = "Vos applications connectées, hors boîte mail et agenda, relèvent d'«\u00A0Administratif\u00A0» ou de «\u00A0Partout\u00A0».";
  const ouvrir = (termes: string[]) => () => rendre(FenetreRegle, { regle: { id: 4, texte: "Jamais de virement", domaine: null, active: true, motif: null, dure: true, traduction: { etat: "proposee", termes, domaine: null } }, fermer: () => {}, relire: async () => {} });

  it("dit, là où la règle s'applique, ce que ses mots bloqueront", () => {
    const vue = ouvrir(["iban"]);
    for (const [puce, sera] of [
      ["Partout", "Votre clone refusera toute action qui en contient un."],
      ["Mails", "Votre clone refusera tout e-mail qui en contient un."],
      ["Agenda", "Votre clone refusera tout événement qui en contient un."],
      ["Administratif", "Dans vos applications connectées, hors boîte mail et agenda, votre clone refusera toute action qui en contient un."],
    ]) {
      bouton(vue(), puce).cliquer();
      const v = vue();
      expect(boutons(v).filter((b) => b.props["aria-checked"] === true).map((b) => b.texte)).toEqual([puce]);
      expect(texteDe(v), puce).toContain(`Séparez-les par des virgules. ${sera}`);
      expect(texteDe(v), puce).toContain(AIDE);
      // L'aide se lit avec le choix du lieu.
      expect(texteDe(element(v, (p) => p.id === element(v, (q) => q.role === "radiogroup")?.props["aria-describedby"]))).toBe(AIDE);
    }
  });

  it("une virgule dans un terme trouvé ne le coupe pas en deux", async () => {
    const vue = ouvrir(["Dupont, Jean", "iban"]);
    expect(element(vue(), (p) => p.id === "id-simule-mots")?.props.value).toBe("Dupont Jean, iban");
    (element(vue(), (p) => typeof p.onSubmit === "function")?.props.onSubmit as (e: object) => void)({ preventDefault: () => {} });
    await attendre();
    expect(postes).toEqual([{ chemin: "/api/clone/regles/4", methode: "POST", corps: { decision: "accepter", mots: "Dupont Jean, iban", domaine: null } }]);
  });
});

describe("la barre", () => {
  const CLONE = { id: 1, premier: true, prenom: "Zephi", pause: false, archive: false };
  const etatLu = async () => {
    const vue = () => rendre(FournirAgents, { children: null, avantFiche: () => {} }).props.value as { agents: never; etatClone: EtatPause | null; direEtatClone: (e: EtatPause) => void };
    vue();
    await attendre();
    return vue;
  };

  it("dit une coupure générale, que la liste des agents ne connaît pas", async () => {
    reponses = { "/api/clone/agents": [CLONE], "/api/clone/pause": { etat: "megga" } };
    const v = (await etatLu())();
    expect(v.etatClone).toBe("megga");
    expect(enPauseDansLaBarre(v.etatClone, v.agents)).toBe(true);
    expect(enPauseDansLaBarre(null, v.agents)).toBe(false);
  });

  it("suit ce que l'écran vient de lire ; un état illisible ne change rien", async () => {
    reponses = { "/api/clone/agents": [CLONE], "/api/clone/pause": { etat: "autre" } };
    const vue = await etatLu();
    expect(vue().etatClone).toBeNull();
    vue().direEtatClone("pause");
    expect(vue().etatClone).toBe("pause");
  });
});
