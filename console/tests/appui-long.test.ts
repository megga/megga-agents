import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Codes } from "@/app/clone/securite/premiere/codes";
import { brancherAppui, DUREE_APPUI } from "@/lib/appui-long";

// « J'ai noté mes codes » se tient 3 secondes (Julien, 23.12.2026) : la conduite du bouton, au faux temps ; le vrai navigateur
// la rejoue dans e2e/clone-depuis-entreprise.spec.ts.

type Bouton = EventTarget & { dataset: Record<string, string | undefined>; dessins: string[]; offsetWidth: number; getBoundingClientRect: () => object };

function fauxBouton(): Bouton {
  const dessins: string[] = [];
  const dataset = new Proxy({} as Record<string, string | undefined>, {
    set: (o, k: string, v: string) => (dessins.push(v), (o[k] = v), true),
    deleteProperty: (o, k: string) => (dessins.push("repos"), delete o[k]),
  });
  return Object.assign(new EventTarget(), { dataset, dessins, offsetWidth: 0, getBoundingClientRect: () => ({ left: 0, right: 160, top: 0, bottom: 36 }) });
}

let bouton: Bouton;
let page: EventTarget & { hidden: boolean };
let pret: boolean;
let debrancher: () => void;
const faire = vi.fn();
const demander = vi.fn();

const envoyer = (cible: EventTarget, nom: string, champs: object = {}) => {
  const e = Object.assign(new Event(nom, { cancelable: true, bubbles: true }), champs);
  cible.dispatchEvent(e);
  return e;
};
const SOURIS = { pointerId: 1, isPrimary: true, button: 0, ctrlKey: false, width: 1, height: 1, pressure: 0.5, detail: 0, pointerType: "mouse" };
const DOIGT = { ...SOURIS, pointerId: 7, width: 22, height: 22, pointerType: "touch" };
const presser = (p: object = SOURIS) => envoyer(bouton, "pointerdown", p);
const lacher = (p: object = SOURIS) => (envoyer(bouton, "pointerup", p), envoyer(bouton, "click", { ...p, detail: 1 }));
const touche = (nom: "keydown" | "keyup", key: string, repeat = false) => envoyer(bouton, nom, { key, repeat, ctrlKey: false, metaKey: false, altKey: false });
const passer = (ms: number) => vi.advanceTimersByTime(ms);
const rienNePart = () => {
  passer(10_000);
  expect(faire).not.toHaveBeenCalled();
  expect(demander).not.toHaveBeenCalled();
  expect(bouton.dataset.appui).toBeUndefined();
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", new EventTarget());
  page = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal("document", page);
  faire.mockClear();
  demander.mockClear();
  pret = true;
  bouton = fauxBouton();
  debrancher = brancherAppui(bouton as unknown as HTMLElement, () => ({ pret, faire, demander }));
});
afterEach(() => {
  debrancher();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("l'appui de 3 secondes", () => {
  it.each([["la souris", SOURIS], ["le doigt", DOIGT]])("part à 3 s sans attendre le relâchement, une seule fois : %s", (_, p) => {
    expect(DUREE_APPUI).toBe(3000);
    presser(p);
    expect(bouton.dataset.appui).toBe("plein");
    passer(2999);
    expect(faire).not.toHaveBeenCalled();
    passer(1);
    expect(faire).toHaveBeenCalledTimes(1);
    expect(bouton.dataset.appui).toBe("fait");
    lacher(p);
    presser(p);
    passer(3000);
    envoyer(bouton, "click", { detail: 0 });
    expect(faire).toHaveBeenCalledTimes(1);
    expect(demander).not.toHaveBeenCalled();
  });

  it("un clic court, ou un appui relâché à 2 s, ne fait rien ; le suivant repart de zéro", () => {
    presser();
    lacher();
    rienNePart();
    presser();
    passer(2000);
    lacher();
    presser();
    passer(2999);
    expect(faire).not.toHaveBeenCalled();
    expect(bouton.dessins.slice(-2)).toEqual(["vide", "plein"]);
    passer(1);
    expect(faire).toHaveBeenCalledTimes(1);
  });

  it.each(["pointerleave", "pointercancel"])("s'arrête : %s", (nom) => {
    presser(DOIGT);
    passer(1000);
    envoyer(bouton, nom, DOIGT);
    rienNePart();
  });

  it("s'arrête quand le doigt sort du bouton, pas quand il y bouge", () => {
    presser(DOIGT);
    passer(1000);
    envoyer(bouton, "pointermove", { ...DOIGT, clientX: 150, clientY: 30 });
    expect(bouton.dataset.appui).toBe("plein");
    envoyer(bouton, "pointermove", { ...DOIGT, clientX: 150, clientY: 60 });
    rienNePart();
  });

  it("s'arrête quand le focus, la fenêtre ou la page s'en va, et quand le bouton disparaît", () => {
    for (const partir of [() => envoyer(bouton, "blur"), () => envoyer(window, "blur"), () => ((page.hidden = true), envoyer(page, "visibilitychange")), () => debrancher()]) {
      presser();
      passer(1000);
      partir();
      rienNePart();
    }
  });

  it("ignore le bouton droit, un second doigt, et le menu de l'appui long", () => {
    presser({ ...SOURIS, button: 2 });
    presser({ ...DOIGT, isPrimary: false });
    presser({ ...SOURIS, ctrlKey: true });
    rienNePart();
    expect(envoyer(bouton, "contextmenu").defaultPrevented).toBe(true);
    // Le second doigt relevé n'arrête pas le premier.
    presser(DOIGT);
    envoyer(bouton, "pointerup", { ...DOIGT, pointerId: 8 });
    passer(3000);
    expect(faire).toHaveBeenCalledTimes(1);
  });
});

describe("au clavier", () => {
  it.each([" ", "Enter"])("la touche tenue 3 s, malgré ses répétitions : « %s »", (key) => {
    expect(touche("keydown", key).defaultPrevented).toBe(true);
    for (let t = 0; t < 2900; t += 100) {
      passer(100);
      touche("keydown", key, true);
    }
    expect(faire).not.toHaveBeenCalled();
    passer(100);
    expect(faire).toHaveBeenCalledTimes(1);
  });

  it("une touche brève, ou relâchée à 2 s, ne fait rien ; une répétition seule ne lance rien", () => {
    touche("keydown", "Enter");
    expect(touche("keyup", "Enter").defaultPrevented).toBe(true);
    rienNePart();
    touche("keydown", " ");
    passer(2000);
    touche("keyup", " ");
    touche("keydown", " ", true);
    rienNePart();
  });

  it("la touche encore tenue après la suite ne presse rien d'autre, jusqu'à son relâchement", () => {
    touche("keydown", "Enter");
    passer(3000);
    const ailleurs = (nom: string, repeat: boolean) => envoyer(window, nom, { key: "Enter", repeat }).defaultPrevented;
    expect(ailleurs("keydown", true)).toBe(true);
    expect(ailleurs("keyup", false)).toBe(true);
    expect(ailleurs("keydown", false)).toBe(false);
    expect(ailleurs("keydown", true)).toBe(false);
  });
});

describe("un clic qui ne peut pas être tenu", () => {
  it("pose la question : un clic sans appui, ou l'appui simulé d'un lecteur d'écran", () => {
    envoyer(bouton, "click", { detail: 0, pointerType: "" });
    expect(demander).toHaveBeenCalledTimes(1);
    const simule = { ...DOIGT, width: 0, height: 0 };
    presser(simule);
    lacher(simule);
    expect(demander).toHaveBeenCalledTimes(2);
    expect(faire).not.toHaveBeenCalled();
  });

  it("puis un vrai clic court ne la pose pas", () => {
    envoyer(bouton, "click", { detail: 0, pointerType: "" });
    demander.mockClear();
    presser();
    lacher();
    rienNePart();
  });
});

it("éteint, le bouton ne fait rien ; éteint pendant l'appui, la suite ne part pas", () => {
  pret = false;
  presser();
  lacher();
  touche("keydown", "Enter");
  envoyer(bouton, "click", { detail: 0 });
  rienNePart();
  pret = true;
  presser();
  pret = false;
  rienNePart();
});

describe("l'écran des codes de secours", () => {
  const rien = () => {};
  const rendu = (p: object) => renderToStaticMarkup(createElement(Codes, { codes: null, enRoute: false, erreur: null, occupe: false, redemander: rien, noter: rien, demander: rien, ...p }));

  it("éteint tant que les codes arrivent, prêt ensuite ; la page qui s'en va garde l'écran, occupé, sans les codes", () => {
    expect(rendu({ enRoute: true })).toMatch(/<button type="button" aria-disabled="true" class="ob-btn ob-off appui"/);
    expect(rendu({ codes: ["AAAAA-BBBBB"] })).toMatch(/<button type="button" class="ob-btn appui"/);
    const parti = rendu({ occupe: true });
    expect(parti).toMatch(/aria-busy="true" class="ob-btn appui"/);
    expect(parti).not.toContain("Continuer");
  });
});
