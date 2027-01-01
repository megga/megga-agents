import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AideEspace from "@/app/accueil/[client]/(compte)/aide/page";
import { ListeApplications } from "@/app/accueil/[client]/(pages)/applications/applications";
import ApplicationsEspace from "@/app/accueil/[client]/(pages)/applications/page";
import type { Base } from "@/lib/donnees/base";
import { LIENS_LEGAUX } from "@/lib/liens-legaux";
import { T } from "@/lib/textes";
import { baseEssai, membre } from "./admin/aides";

// Deux écrans de l'espace du client : l'aide (écrire à MEGGA, les textes légaux) et les applications que MEGGA lui propose.
// L'atelier est simulé derrière fetch, lu au nom du client.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, qui: null as string | null }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  session: async () => (etat.qui ? { user: { id: etat.qui, email: `${etat.qui}@megga.test`, name: etat.qui } } : null),
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  notFound: () => {
    throw new Error("404");
  },
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
}));
vi.mock("next/link", async () => {
  const { createElement } = await import("react");
  return { default: (p: { href: string; children?: ReactNode }) => createElement("a", { href: p.href }, p.children) };
});

const CLIENT = "agence-essai";
const AGENDA = { id: "agenda", titre: "Agenda", description: "Lire vos créneaux libres", branche: true };
const BOITE = { id: "boite-mail", titre: "Boîte mail", description: "Chercher un message", branche: false };
const simule = { appels: [] as { chemin: string; client: string | null }[], outils: [] as unknown[], statut: 200 };

beforeEach(async () => {
  vi.stubEnv("ATELIER_URL", "http://atelier.test");
  vi.stubEnv("ATELIER_JETON", "jeton-megga");
  vi.stubEnv("CONTACT_SECURITE", "aide@megga.test");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    simule.appels.push({ chemin: new URL(url).pathname, client: new Headers(init.headers).get("x-megga-client") });
    return simule.statut === 200 ? Response.json({ client: CLIENT, outils: simule.outils }) : Response.json({ erreur: "Composio injoignable" }, { status: simule.statut });
  }));
  Object.assign(simule, { appels: [], outils: [AGENDA, BOITE], statut: 200 });
  etat.db = await baseEssai();
  await membre(etat.db, { utilisateur: "client", role: "exploitation", externe: true, perimetre: [CLIENT] });
  await membre(etat.db, { utilisateur: "chef", role: "superadmin" });
  etat.qui = "client";
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const html = (n: unknown) => renderToStaticMarkup(n as ReactNode);
const enHtml = (t: string) => t.replaceAll("'", "&#x27;");
const params = (client = CLIENT) => ({ params: Promise.resolve({ client }) }) as never;
function elements(n: unknown, type: unknown): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(n)) return n.flatMap((x) => elements(x, type));
  if (!isValidElement(n)) return [];
  const el = n as ReactElement<Record<string, unknown>>;
  return [...(el.type === type ? [el] : []), ...Object.values(el.props).flatMap((v) => elements(v, type))];
}

describe("l'aide", () => {
  it("l'adresse de la configuration, écrite et en lien ; les deux textes légaux dans un nouvel onglet", async () => {
    const h = html(await AideEspace(params()));
    expect(h).toContain('href="mailto:aide@megga.test"');
    expect(h).toContain(">aide@megga.test<");
    for (const href of [LIENS_LEGAUX.conditions, LIENS_LEGAUX.confidentialite]) expect(h).toMatch(new RegExp(`href="${href}" target="_blank" rel="noopener noreferrer"`));
    expect(simule.appels).toEqual([]);
  });

  it("sans adresse dans la configuration, ou mal formée : aucune n'est inventée, les textes légaux restent", async () => {
    for (const v of ["", "pas une adresse"]) {
      vi.stubEnv("CONTACT_SECURITE", v);
      const h = html(await AideEspace(params()));
      expect(h, v).not.toMatch(/mailto|@/);
      expect(h, v).toContain(LIENS_LEGAUX.conditions);
    }
  });

  it("hors de son entreprise : 404", async () => {
    await expect(AideEspace(params("autre-client"))).rejects.toThrow("404");
  });
});

describe("les applications du client", () => {
  it("celles que MEGGA propose, lues en son nom : connectée, ou le bouton pour connecter ; où en parler à l'agent", async () => {
    const page = await ApplicationsEspace(params());
    expect(elements(page, ListeApplications)[0].props).toEqual({ client: CLIENT, applications: [AGENDA, BOITE] });
    const h = html(page);
    expect(h).toContain(`>${T.branche}<`);
    expect(h).toContain(`aria-label="${T.brancherNommee("Boîte mail")}"`);
    expect(h).not.toContain(`aria-label="${T.brancherNommee("Agenda")}"`);
    expect(h).toContain(`aria-label="${T.debrancherNommee("Agenda")}"`);
    expect(h).not.toContain(`aria-label="${T.debrancherNommee("Boîte mail")}"`);
    expect(h).toContain(`href="/accueil/${CLIENT}"`);
    expect(simule.appels).toEqual([{ chemin: `/atelier/clients/${CLIENT}/outils`, client: CLIENT }]);
  });

  it("rien de proposé : l'état vide, sans liste", async () => {
    simule.outils = [];
    const page = await ApplicationsEspace(params());
    expect(html(page)).toContain(enHtml(T.aucuneApplicationProposee));
    expect(elements(page, ListeApplications)).toEqual([]);
  });

  it("une panne : la phrase simple, jamais le nom du service derrière", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const statut of [502, 503]) {
      simule.statut = statut;
      const h = html(await ApplicationsEspace(params()));
      expect(h).toContain(enHtml(T.serviceIndisponible));
      expect(h).not.toMatch(/composio/i);
    }
  });

  it("au client seul, et dans son entreprise : 404 sans appel à l'atelier", async () => {
    await expect(ApplicationsEspace(params("autre-client"))).rejects.toThrow("404");
    etat.qui = "chef";
    await expect(ApplicationsEspace(params())).rejects.toThrow("404");
    expect(simule.appels).toEqual([]);
  });
});
