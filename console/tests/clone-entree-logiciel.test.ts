import { isValidElement, type ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { Conversation } from "@/app/clone/(logiciel)/conversation";
import CoquilleLogiciel from "@/app/clone/(logiciel)/layout";
import EspaceClone from "@/app/clone/(logiciel)/page";
import { AvisArgent } from "@/app/clone/(logiciel)/avis-argent";
import { Bandeau } from "@/app/clone/(logiciel)/bandeau";
import { AvisPause, DireEtatClone } from "@/app/clone/(logiciel)/pause";
import { AvisHorsLigne, Panne } from "@/components/clone/etats";
import { OublierOffreVoulue } from "@/app/clone/inscription/offre-voulue";

// L'entrée du logiciel (lot 6 de l'audit) : la conversation tant que l'onboarding est fini à la porte, l'onboarding sinon ; la
// porte muette, la panne dite, jamais une redirection (pas d'aller-retour entre les deux pages).

const etat = vi.hoisted(() => ({ accueil: null as unknown, paiement: null as unknown, pause: null as unknown, entetes: new Headers(), lectures: 0 }));
vi.mock("next/headers", () => ({ headers: async () => etat.entetes }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
vi.mock("@/lib/clone-garde", () => ({
  gardeClone: async () => ({ etape: "pret", utilisateur: "u1", prenom: "Camille", lien: { titulaire: "t1", zone: "europe" }, deuxFacteurs: false }),
}));
vi.mock("@/lib/clone-profil", () => ({
  etatDuClone: async () => (etat.lectures++, etat.accueil),
  paiementDuClone: async () => (etat.lectures++, etat.paiement),
  pauseDuClone: async () => (etat.lectures++, etat.pause),
  profilDuClone: async () => ({ nom: "Zephi", mascotte: "Zephi", avatar: false }),
}));

/** Un enfant de la page, le bandeau déplié : ce qu'il choisit de montrer, après l'état qu'il dit à la barre (sans rien à l'écran). */
function deplie(x: unknown): unknown {
  if (!isValidElement(x) || x.type !== Bandeau) return x;
  const { pause } = x.props as Parameters<typeof Bandeau>[0];
  const [dit, montre, ...reste] = (Bandeau(x.props as Parameters<typeof Bandeau>[0]) as ReactElement<{ children: ReactElement[] }>).props.children;
  expect([dit.type, dit.props, reste]).toEqual([DireEtatClone, { etat: pause }, []]);
  return montre;
}
const ouvrir = (q: Record<string, string> = {}) => EspaceClone({ searchParams: Promise.resolve(q) } as never) as Promise<ReactElement<{ children: unknown[] }>>;
/** Le dernier enfant de la page : la conversation, ou la panne (l'avis de l'argent, s'il y en a un, la précède). */
const ecran = async (q?: Record<string, string>) => {
  const e = (await ouvrir(q)).props.children.at(-1);
  return isValidElement(e) ? (e as ReactElement<Record<string, unknown>>) : null;
};

describe("l'entrée du logiciel", () => {
  it("mène à l'onboarding tant qu'il n'est pas fini, y compris un accueil commencé", async () => {
    etat.accueil = { termine: false, comptes: [], autonomie: {} };
    await expect(ouvrir()).rejects.toThrow("redirect:/clone/premiers-pas");
    etat.accueil = { etape: "corvees", comptes: [], autonomie: {} };
    await expect(ouvrir()).rejects.toThrow("redirect:/clone/premiers-pas");
  });

  it("ouvre la conversation une fois l'onboarding (ou l'ancien accueil) fini, avec le retour d'une application", async () => {
    etat.accueil = { termine: true, comptes: [], autonomie: {} };
    const c = await ecran({ outils: "branche", service: "notion" });
    expect(c?.type).toBe(Conversation);
    expect(c?.props).toMatchObject({ retour: "branche", service: "notion" });
    // Un retour qui n'en est pas un ne passe pas.
    expect((await ecran({ outils: "piege", service: "../x" }))?.props).toMatchObject({ retour: null, service: null });
  });

  it("dit la panne quand la porte ne répond pas, sans rediriger", async () => {
    etat.accueil = null;
    expect((await ecran())?.type).toBe(Panne);
  });

  it("mène à « Votre essai » une fois l'onboarding fini, paiement ouvert, sans essai ni abonnement (lot O6)", async () => {
    etat.accueil = { termine: true, comptes: [], autonomie: {} };
    etat.paiement = { ouvert: true, etat: "sans" };
    await expect(ouvrir()).rejects.toThrow("redirect:/clone/essai");
    // Paiement coupé, ou déjà en essai : la conversation.
    etat.paiement = { ouvert: false, etat: "ancien" };
    expect((await ecran())?.type).toBe(Conversation);
    etat.paiement = { ouvert: true, etat: "essai" };
    expect((await ecran())?.type).toBe(Conversation);
    // L'onboarding pas fini passe avant l'essai ; la porte muette sur l'onboarding n'impose rien.
    etat.accueil = { termine: false, comptes: [], autonomie: {} };
    etat.paiement = { ouvert: true, etat: "sans" };
    await expect(ouvrir()).rejects.toThrow("redirect:/clone/premiers-pas");
    etat.accueil = null;
    expect((await ecran())?.type).toBe(Panne);
    etat.paiement = null;
  });

  it("le clone qui attend (lot 3 de l'audit, 3.5) : l'avis de l'argent en tête, la conversation sans saisie", async () => {
    etat.accueil = { termine: true, comptes: [], autonomie: {} };
    etat.paiement = { ouvert: true, etat: "actif", attente: "credits", periodeFin: Date.UTC(2026, 11, 16), usage: { actif: false, plafond: null } };
    const enfants = ((await ouvrir()).props.children as unknown[]).map(deplie);
    const avis = enfants.find((x) => isValidElement(x) && x.type === AvisArgent) as ReactElement<{ avis: unknown }> | undefined;
    expect(avis?.props.avis).toMatchObject({ genre: "credits", attend: true });
    expect((await ecran())?.props).toMatchObject({ cloneAttend: true });
    // Un paiement refusé : l'avis, et le clone continue.
    etat.paiement = { ouvert: true, etat: "impaye", attente: null, impayeLe: Date.UTC(2026, 10, 16), usage: { actif: false, plafond: null } };
    expect((await ecran())?.props).toMatchObject({ cloneAttend: false });
    etat.paiement = null;
  });

  it("n'a qu'un bandeau, après l'en-tête : arrêté par MEGGA, l'argent, la pause, sinon « Hors ligne » (issue #457)", async () => {
    etat.accueil = { termine: true, comptes: [], autonomie: {} };
    const types = async () => ((await ouvrir()).props.children as unknown[]).map(deplie).map((x) => (isValidElement(x) ? x.type : null));
    // Sans avis de l'argent : la place est à « Hors ligne », juste après l'en-tête.
    let t = await types();
    expect(t.indexOf(AvisHorsLigne)).toBe(1);
    expect(t).not.toContain(AvisArgent);
    // Avec un avis de l'argent : lui seul (il rend « Hors ligne » quand il est écarté).
    etat.paiement = { ouvert: true, etat: "actif", attente: "credits", periodeFin: Date.UTC(2026, 11, 16), usage: { actif: false, plafond: null } };
    t = await types();
    expect(t.indexOf(AvisArgent)).toBe(1);
    expect(t).not.toContain(AvisHorsLigne);
    // La coupure par MEGGA passe avant l'argent ; la pause du titulaire laisse la place à l'argent qui fait attendre le clone.
    etat.pause = "megga";
    expect((await types())[1]).toBe(AvisPause);
    etat.pause = "pause";
    expect((await types())[1]).toBe(AvisArgent);
    etat.paiement = null;
    expect((await types())[1]).toBe(AvisPause);
    etat.pause = "marche";
    expect((await types())[1]).toBe(AvisHorsLigne);
    etat.pause = null;
    // La porte muette : la panne, et « Hors ligne » à sa place.
    etat.accueil = null;
    t = await types();
    expect(t).toContain(AvisHorsLigne);
    expect(t).not.toContain(AvisArgent);
    etat.paiement = null;
  });
});

describe("la mise en page du logiciel", () => {
  const coquille = () => CoquilleLogiciel({ children: null, reglages: null } as never);

  it("décide l'onboarding pour la conversation, avant la page (l'en-tête posé par le proxy)", async () => {
    etat.entetes = new Headers({ "x-megga-conversation": "1" });
    etat.accueil = { termine: false, comptes: [], autonomie: {} };
    await expect(coquille()).rejects.toThrow("redirect:/clone/premiers-pas");
    etat.accueil = { termine: true, comptes: [], autonomie: {} };
    expect(isValidElement(await coquille())).toBe(true);
    // La porte muette : le logiciel s'ouvre, la page dira la panne.
    etat.accueil = null;
    expect(isValidElement(await coquille())).toBe(true);
    // L'onboarding passe avant « Votre essai » (lot O6) ; fini, l'essai.
    etat.accueil = { termine: false, comptes: [], autonomie: {} };
    etat.paiement = { ouvert: true, etat: "sans" };
    await expect(coquille()).rejects.toThrow("redirect:/clone/premiers-pas");
    etat.accueil = { termine: true, comptes: [], autonomie: {} };
    await expect(coquille()).rejects.toThrow("redirect:/clone/essai");
    etat.paiement = null;
  });

  it("ne lit pas l'état de la porte pour les autres écrans du logiciel", async () => {
    etat.entetes = new Headers();
    etat.accueil = { termine: false, comptes: [], autonomie: {} };
    etat.lectures = 0;
    expect(isValidElement(await coquille())).toBe(true);
    expect(etat.lectures).toBe(0);
  });

  it("n'oublie l'offre venue du site que sur la conversation, la place lue (lot O6, après relecture)", async () => {
    const oublie = async () => {
      const e = (await coquille()) as ReactElement<{ children: unknown[] }>;
      return [e.props.children].flat().some((x) => isValidElement(x) && x.type === OublierOffreVoulue);
    };
    // La conversation, l'onboarding fini, rien à choisir : l'offre part.
    etat.entetes = new Headers({ "x-megga-conversation": "1" });
    etat.accueil = { termine: true, comptes: [], autonomie: {} };
    expect(await oublie()).toBe(true);
    // La porte muette : rien n'est lu, l'offre reste pour l'écran 8.
    etat.accueil = null;
    expect(await oublie()).toBe(false);
    // Un autre écran du logiciel (Réglages ouverts pendant l'onboarding) : l'offre reste.
    etat.entetes = new Headers();
    etat.accueil = { termine: false, comptes: [], autonomie: {} };
    expect(await oublie()).toBe(false);
  });
});
