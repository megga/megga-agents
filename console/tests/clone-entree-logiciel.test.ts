import { isValidElement, type ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { Conversation } from "@/app/clone/(logiciel)/conversation";
import EspaceClone from "@/app/clone/(logiciel)/page";
import { Panne } from "@/components/clone/etats";

// L'entrée du logiciel (lot 6 de l'audit) : la conversation tant que l'onboarding est fini à la porte, l'onboarding sinon ; la
// porte muette, la panne dite, jamais une redirection (pas d'aller-retour entre les deux pages).

const etat = vi.hoisted(() => ({ accueil: null as unknown }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
}));
vi.mock("@/lib/clone-garde", () => ({
  gardeClone: async () => ({ etape: "pret", utilisateur: "u1", prenom: "Camille", lien: { titulaire: "t1", zone: "europe" }, deuxFacteurs: false }),
}));
vi.mock("@/lib/clone-profil", () => ({
  etatDuClone: async () => etat.accueil,
  profilDuClone: async () => ({ nom: "Zephi", mascotte: "Zephi", avatar: false }),
}));

const ouvrir = (q: Record<string, string> = {}) => EspaceClone({ searchParams: Promise.resolve(q) } as never) as Promise<ReactElement<{ children: unknown[] }>>;
/** Le second enfant de la page : la conversation, ou la panne. */
const ecran = async (q?: Record<string, string>) => {
  const e = (await ouvrir(q)).props.children[1];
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
});
