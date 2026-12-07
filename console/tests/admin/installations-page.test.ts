import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GesteCle, ProposerImage } from "@/app/admin/(espace)/entreprises/[id]/installation/installation";
import PageInstallation from "@/app/admin/(espace)/entreprises/[id]/installation/page";
import { NouvelleEntreprise } from "@/app/admin/(espace)/entreprises/nouvelle-a-la-demande";
import PageEntreprises from "@/app/admin/(espace)/entreprises/page";
import PageInstallations from "@/app/admin/(espace)/installations/page";
import { RefusChamps } from "@/lib/admin/atelier";
import { TA } from "@/lib/admin/textes";
import { TE } from "@/lib/admin/textes-entreprises";
import type { Base } from "@/lib/donnees/base";
import { baseEssai, membre } from "./aides";

// L'onglet Installation (où l'écran Installations est fondu, lot D5) et le nouveau client, appelés comme Next.js les rend
// (session, base et atelier simulés, un lien est un simple <a>) : le périmètre borne l'onglet, les gestes suivent
// installations.gerer, « Nouveau client » suit peutCreerClient.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, qui: null as string | null }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/base", async (original) => ({
  ...(await original<typeof import("@/lib/base")>()),
  pret: async () => etat.db,
  donnees: () => etat.db,
}));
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
  return { useLinkStatus: () => ({ pending: false }), default: (p: { href: string; className?: string; children?: ReactNode }) => createElement("a", { href: p.href, className: p.className }, p.children) };
});

const BREF = { cle: "263dfa8b264b31a1", enregistree: 1_800_000_000, revoquee: null, releve: 1_800_000_100, silencieuse: false, pilotage: "complet",
  accord: true, mises_a_jour: false, agent: { ok: true, version: "0.2.0", licence: { etat: "valide", jusqu_au: "2027-12-31" } },
  configuration: { source: "pilotage", version: 2 }, ecart: false };
const simule = vi.hoisted(() => ({ appels: [] as string[], installations: {} as unknown, installation: {} as unknown, gabarits: null as unknown }));
vi.mock("@/lib/admin/atelier", async (original) => {
  const vrai = await original<typeof import("@/lib/admin/atelier")>();
  const noter = (quoi: string) => simule.appels.push(quoi);
  const repondre = (r: unknown) => {
    if (r instanceof Error) throw r;
    return r;
  };
  return {
    ...vrai,
    atelier: {
      ...vrai.atelier,
      clients: async () => (noter("clients"), { clients: [{ id: "chalet-essai", nom_agent: "Noé", entreprise: "Chalet des Essais", version_en_service: 2,
        derniere_version: 2, gere_par_megga: false, installation: BREF }], porte: true }),
      installations: async () => (noter("installations"), repondre(simule.installations)),
      installation: async (id: string) => (noter(`installation ${id}`), repondre(simule.installation)),
      gabarits: async () => (noter("gabarits"), repondre(simule.gabarits ?? { gabarits: [{ id: "generaliste", titre: "Généraliste", description: "",
        metier: "general", reglages: {} }] })),
      catalogue: async () => (noter("catalogue"), { metiers: {}, champs_client: [], zones: ["suisse", "europe", "client"], zones_porte: ["europe"], modeles: [] }),
    },
  };
});

const html = (n: unknown) => renderToStaticMarkup(n as ReactNode);
const enHtml = (t: string) => t.replaceAll("'", "&#x27;");
const onglet = (id = "chalet-essai") => PageInstallation({ params: Promise.resolve({ id }) } as never);

function elements(n: unknown, type: unknown): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(n)) return n.flatMap((x) => elements(x, type));
  if (!isValidElement(n)) return [];
  const el = n as ReactElement<Record<string, unknown>>;
  return [...(el.type === type ? [el] : []), ...Object.values(el.props).flatMap((v) => elements(v, type))];
}

beforeEach(async () => {
  etat.db = await baseEssai();
  simule.appels = [];
  simule.gabarits = null;
  simule.installations = { installations: [{ client: "chalet-essai", ...BREF }], cle_pilotage: true };
  simule.installation = { client: "chalet-essai", version_en_service: 2, installation: BREF,
    ordres: [{ numero: 2, genre: "config", version: 2, etat: "applique", detail: "", cree: 1_800_000_000, expire: 1_800_600_000, maj: 1_800_000_100 }],
    journal: [{ quand: 1_800_000_100, numero: 2, evenement: "applique", detail: "selon l'installation" }] };
  await membre(etat.db, { utilisateur: "chef", role: "superadmin" });
  await membre(etat.db, { utilisateur: "limite", role: "administration", perimetre: ["garage-essai"] });
  await membre(etat.db, { utilisateur: "lecteur", role: "lecture" });
  etat.qui = "chef";
});

describe("l'écran Installations d'avant", () => {
  it("mène aux Clients : chaque installation est dans le dossier de son client", () => {
    expect(() => PageInstallations()).toThrow("redirect:/admin/entreprises");
  });
});

describe("l'onglet Installation", () => {
  it("la clé, le dernier relevé et l'image en tête, puis l'état, les ordres et le journal ; les gestes avec installations.gerer", async () => {
    const arbre = await onglet();
    const h = html(arbre);
    for (const t of [TA.cleInstallation, TA.enregistreeLeJour(TA.moment(1_800_000_000).slice(0, 10)), TA.versionInstallee("0.2.0"), TA.repond, TA.versionNumero(2),
      TA.modesPilotage.complet, TA.etatsPilotage.applique, "263dfa8b264b31a1", TA.licenceJusqua("Valide", "31.12.2027"), TA.ordreNumero("2")]) {
      expect(h, t).toContain(enHtml(t));
    }
    // la version de l'image se dit une fois, sur sa ligne : l'agent dit seulement qu'il répond
    expect(h).not.toContain(enHtml(TA.agentRepond("0.2.0")));
    expect(h).not.toContain(enHtml(TA.sansClePilotage));
    expect(elements(arbre, GesteCle).map((e) => e.props)).toEqual([{ id: "chalet-essai", revocable: true }]);
    expect(elements(arbre, ProposerImage).map((e) => e.props)).toEqual([{ id: "chalet-essai" }]);
  });

  it("sans clé de pilotage à l'atelier, un bandeau le dit", async () => {
    simule.installations = { installations: [], cle_pilotage: false };
    expect(html(await onglet())).toContain(enHtml(TA.sansClePilotage));
  });

  it("une clé révoquée ne se révoque plus ; en lecture (clients.voir seul), aucun geste", async () => {
    simule.installation = { ...(simule.installation as object), installation: { ...BREF, revoquee: 1_800_000_200 } };
    const arbre = await onglet();
    expect(elements(arbre, GesteCle)[0].props.revocable).toBe(false);
    expect(html(arbre)).toContain(TA.revoqueeLeJour(TA.moment(1_800_000_200).slice(0, 10)));
    etat.qui = "lecteur";
    const lecture = await onglet();
    expect([elements(lecture, GesteCle).length, elements(lecture, ProposerImage).length]).toEqual([0, 0]);
  });

  it("un client servi par la porte : la phrase de l'atelier ; hors du périmètre : 404 sans appel", async () => {
    const phrase = "ce client est servi par la porte de Cloudflare : il n'a pas d'installation à piloter";
    simule.installation = new RefusChamps(409, phrase);
    expect(html(await onglet("boulangerie-essai"))).toContain(enHtml(phrase));
    simule.appels = [];
    etat.qui = "limite";
    await expect(onglet()).rejects.toThrow("404");
    expect(simule.appels).toEqual([]);
  });
});

describe("la nouvelle entreprise", () => {
  // Il s'ouvre à la place du dossier, par le « + » de la liste (?nouveau=1) ; la liste elle-même est dans entreprises/layout.tsx.
  // La page rend son préchargeur, puis la partie gardée (gardePage), appelée ici comme React le ferait.
  const page = (nouveau?: string) => {
    const [, gardee] = (PageEntreprises({ searchParams: Promise.resolve(nouveau ? { nouveau } : {}) } as never) as ReactElement<{ children: ReactElement<Record<string, unknown>>[] }>).props.children;
    return (gardee.type as (p: unknown) => Promise<unknown>)(gardee.props);
  };

  it("proposé à qui peut créer (clients.creer et tous les clients), avec les modèles et les zones", async () => {
    expect(elements(await page("1"), NouvelleEntreprise)[0].props.creation).toEqual({ gabarits: [{ id: "generaliste", titre: "Généraliste" }],
      zones: ["suisse", "europe", "client"], pays: expect.any(Array), avertissement: null });
  });

  it("les modèles illisibles : toujours proposé, la configuration collée seule, avec l'avertissement qui dit pourquoi", async () => {
    simule.gabarits = new RefusChamps(502, TA.atelierInjoignable);
    expect(elements(await page("1"), NouvelleEntreprise)[0].props.creation).toEqual({ gabarits: [], zones: [], pays: expect.any(Array), avertissement: TA.modelesIllisibles });
  });

  it("sans ?nouveau=1, la place reste calme et rien n'est lu", async () => {
    simule.appels = [];
    expect(elements(await page(), NouvelleEntreprise)).toEqual([]);
    expect(simule.appels).toEqual([]);
  });

  it("un membre limité à une liste, ou sans clients.creer : ni le formulaire, ni les modèles lus", async () => {
    for (const qui of ["limite", "lecteur"]) {
      etat.qui = qui;
      simule.appels = [];
      const arbre = await page("1");
      expect(elements(arbre, NouvelleEntreprise), qui).toEqual([]);
      expect(html(arbre)).not.toContain(TE.nouvelleEntreprise);
      expect(simule.appels).toEqual([]);
    }
  });
});
