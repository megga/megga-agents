import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreerCle, InviterEntreprise } from "@/app/admin/(espace)/entreprises/[id]/acces/acces";
import { AjouterDestination } from "@/app/admin/(espace)/reglages/destinations";
import { AjouterProposition, LignesVoix } from "@/app/admin/(espace)/reglages/propositions";
import { EcranCles } from "@/app/accueil/[client]/(pages)/cles/cles";
import { Confirmation } from "@/components/admin/confirmation";
import { ErreursChamps } from "@/components/admin/erreurs";
import { useBranchements } from "@/components/console/accueil-offre";
import { SecretUnique } from "@/components/admin/secret";
import { TA } from "@/lib/admin/textes";
import { T } from "@/lib/textes";

// Les gestes de trois écrans, joués sans navigateur : les états de React sont tenus ici, une question se confirme aussitôt, et la
// réponse des routes est simulée derrière fetch.

const react = vi.hoisted(() => ({ etats: [] as unknown[], rang: 0 }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useState: (depart: unknown) => {
    const n = react.rang++;
    if (!(n in react.etats)) react.etats[n] = typeof depart === "function" ? (depart as () => unknown)() : depart;
    return [react.etats[n], (v: unknown) => (react.etats[n] = typeof v === "function" ? (v as (x: unknown) => unknown)(react.etats[n]) : v)];
  },
  useEffect: () => {},
}));
const relire = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: relire }) }));
vi.mock("@/components/admin/note", () => ({ useNote: () => () => {} }));
vi.mock("@/components/admin/demande", () => ({
  useDemande: () => ({ demander: (_q: string, _b: string, faire: () => void) => faire(), avant: (_q: string, _b: string, faire: () => unknown) => faire, fenetre: null }),
}));

const ID = "d15a76f57ee4";
const envois = [] as { url: string; methode?: string; corps: unknown }[];
const repondre = vi.fn<() => Promise<Response>>();

beforeEach(() => {
  Object.assign(react, { etats: [], rang: 0 });
  envois.length = 0;
  relire.mockReset();
  repondre.mockReset();
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    envois.push({ url, methode: init?.method, corps: init?.body ? JSON.parse(String(init.body)) : undefined });
    return repondre();
  }));
});
afterEach(() => vi.unstubAllGlobals());

const refus = (statut: number, erreur: string) => () => Promise.resolve(Response.json({ erreur }, { status: statut }));
function elements(n: unknown, type: unknown): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(n)) return n.flatMap((x) => elements(x, type));
  if (!isValidElement(n)) return [];
  const el = n as ReactElement<Record<string, unknown>>;
  return [...(el.type === type ? [el] : []), ...Object.values(el.props).flatMap((v) => elements(v, type))];
}

describe("les clés d'API", () => {
  const ecran = () => {
    react.rang = 0;
    return EcranCles({ client: "agence-essai", adresse: "https://api.test", cles: [{ id: ID, logiciel: "caisse", creeLe: null }] });
  };
  const phrases = (n: unknown) => elements(n, "p").map((x) => renderToStaticMarkup(x.props.children as ReactNode).replaceAll("&#x27;", "'"));
  const erreurs = () => elements(ecran(), "form").flatMap((f) => (f.props.children as unknown[]).flatMap((x) => (isValidElement<{ erreur?: string }>(x) && x.props.erreur ? [x.props.erreur] : [])));
  const creer = () => (elements(ecran(), "form")[0].props.onSubmit as () => Promise<void>)();
  const retirer = () => (elements(ecran(), Confirmation)[0].props.onConfirmer as () => Promise<void>)();
  const effet = () => elements(ecran(), Confirmation)[0].props.effet;

  it("pendant l'attente, l'écran dit que l'agent se réveille ; ensuite, il ne le dit plus", async () => {
    let finir!: (r: Response) => void;
    repondre.mockImplementation(() => new Promise((ok) => (finir = ok)));
    expect(phrases(ecran())).not.toContain(T.agentSeReveille);
    const creation = creer();
    expect(phrases(ecran())).toContain(T.agentSeReveille);
    finir(Response.json({ cle: "mga_x" }, { status: 201 }));
    await creation;
    expect(phrases(ecran())).not.toContain(T.agentSeReveille);
    const retrait = retirer();
    expect(effet()).toBe(T.agentSeReveille);
    finir(new Response(null, { status: 204 }));
    await retrait;
    expect(effet()).toBe(T.retirerCleEffet);
    expect(relire).toHaveBeenCalledTimes(1);
  });

  it("une clé créée reste montrée sans que rien se relise ; la liste se relit à la fermeture de sa fenêtre", async () => {
    repondre.mockImplementation(() => Promise.resolve(Response.json({ cle: "mga_x" }, { status: 201 })));
    await creer();
    const secret = () => elements(ecran(), SecretUnique)[0].props as { valeur: string | null; onFermer: () => void };
    expect([secret().valeur, relire.mock.calls.length]).toEqual(["mga_x", 0]);
    secret().onFermer();
    expect([secret().valeur, relire.mock.calls.length]).toEqual([null, 1]);
  });

  it("une création sans réponse à temps : la liste se relit, et la phrase dit quoi faire d'une clé restée là", async () => {
    repondre.mockImplementation(refus(504, T.serviceIndisponible));
    await creer();
    expect(erreurs()).toEqual([T.cleIncertaine]);
    expect(relire).toHaveBeenCalledTimes(1);
  });

  it("un refus net garde sa raison ; la liste se relit aussi", async () => {
    repondre.mockImplementation(refus(409, "5 clés en service au plus"));
    await creer();
    expect(erreurs()).toEqual(["5 clés en service au plus"]);
    expect(relire).toHaveBeenCalledTimes(1);
  });

  it("un retrait refusé (une clé déjà retirée ailleurs) : sa raison dans la fenêtre, et la liste se relit", async () => {
    repondre.mockImplementation(refus(404, TA.cleHorsService));
    await expect(retirer()).rejects.toThrow(TA.cleHorsService);
    expect(envois).toEqual([{ url: `/api/accueil/agence-essai/cles/${ID}`, methode: "DELETE", corps: undefined }]);
    expect([relire.mock.calls.length, effet()]).toEqual([1, T.retirerCleEffet]);
  });
});

describe("connecter une application", () => {
  const fenetre = { opener: {} as unknown, location: { assign: vi.fn() }, close: vi.fn() };
  const outils = [{ id: "agenda", branche: false }];
  beforeEach(() => {
    fenetre.location.assign.mockReset();
    vi.stubGlobal("window", { open: () => fenetre });
    repondre.mockImplementation(() => Promise.resolve(Response.json({ lien: "https://connexion.test/l/abc" })));
  });

  it("depuis l'écran Applications, le nom de l'écran part : le service y ramène le client", async () => {
    await useBranchements({ outils, client: "agence-essai", active: true, ecran: "applications" }).brancher("agenda");
    expect(envois).toEqual([{ url: "/api/accueil/agence-essai/outils/agenda", methode: "POST", corps: { ecran: "applications" } }]);
    expect(fenetre.location.assign).toHaveBeenCalledWith("https://connexion.test/l/abc");
  });

  it("depuis l'accueil, rien de plus ne part", async () => {
    await useBranchements({ outils, client: "agence-essai", active: true }).brancher("agenda");
    expect(envois).toEqual([{ url: "/api/accueil/agence-essai/outils/agenda", methode: "POST", corps: undefined }]);
  });
});

describe("déconnecter une application", () => {
  const outils = [{ id: "agenda", branche: true }];
  const ecran = { outils, client: "agence-essai", active: true, ecran: "applications" } as const;

  it("le compte part, puis la liste se relit (une autre application du même service a pu partir avec)", async () => {
    repondre.mockImplementation(() => Promise.resolve(Response.json({ branche: false })));
    await useBranchements(ecran).debrancher("agenda");
    expect(envois.map((e) => [e.url, e.methode ?? "GET"])).toEqual([["/api/accueil/agence-essai/outils/agenda", "DELETE"], ["/api/accueil/agence-essai/outils", "GET"]]);
  });

  it("un refus garde sa phrase dans la fenêtre, et la liste se relit aussi", async () => {
    repondre.mockImplementation(refus(502, "réessayez"));
    await expect(useBranchements(ecran).debrancher("agenda")).rejects.toThrow("réessayez");
    expect(envois).toHaveLength(2);
  });
});

describe("les voix proposées", () => {
  const voix = [{ id: "voixelise0123456", nom: "Elise", description: "" }, { id: "voixhugo01234567", nom: "Hugo", description: "" }];
  const lignes = () => {
    react.rang = 0;
    return LignesVoix({ voix, reglage: { voix, outils: [], empreinte: "abc" } });
  };

  it("un ajout refusé parce que les listes ont changé : la fenêtre garde ce qui est tapé, et la page se relit derrière elle", async () => {
    repondre.mockImplementation(refus(409, TA.propositionsChangees));
    const neuve = { id: "voixneuve0123456", nom: "Neuve", description: "" };
    react.etats = [true, neuve];
    const [, ouverte] = AjouterProposition({ reglage: { voix, outils: [], empreinte: "abc" }, quoi: "voix" }).props.children as ReactElement<unknown>[];
    const fenetre = () => {
      react.rang = 1;
      return (ouverte.type as (p: unknown) => ReactElement<{ onFermer: () => void }>)(ouverte.props);
    };
    (elements(fenetre(), "form")[0].props.onSubmit as (e: unknown) => void)({ preventDefault: () => {} });
    await vi.waitFor(() => expect(relire).toHaveBeenCalledTimes(1));
    expect(envois[0].corps).toEqual({ voix: [...voix, neuve], outils: [], empreinte: "abc" });
    expect(react.etats.slice(0, 2)).toEqual([true, neuve]);
    expect(elements(fenetre(), ErreursChamps)[0].props.erreur).toBe(TA.propositionsChangees);
  });

  it("un retrait refusé parce que les listes ont changé : sa phrase, et la page se relit", async () => {
    repondre.mockImplementation(refus(409, TA.propositionsChangees));
    const ligne = (lignes().props.children[0] as ReactElement<{ retirer: () => void }>[])[1];
    ligne.props.retirer();
    await vi.waitFor(() => expect(relire).toHaveBeenCalledTimes(1));
    expect(envois[0].corps).toEqual({ voix: [voix[0]], outils: [], empreinte: "abc" });
    expect(elements(lignes(), "p").map((x) => x.props.children)).toEqual([TA.propositionsChangees]);
  });
});

describe("ce que l'équipe crée pour une entreprise, montré une seule fois", () => {
  const jouer = async (rendre: () => unknown) => {
    const ecran = () => {
      react.rang = 0;
      return rendre();
    };
    const secret = () => elements(ecran(), SecretUnique)[0].props as { valeur: string | null; onFermer: () => void };
    await (elements(ecran(), "form")[0].props as { onSubmit: (e: unknown) => Promise<void> }).onSubmit({ preventDefault: () => {} });
    await new Promise((f) => setTimeout(f, 0));
    return secret;
  };

  it("une clé, le lien d'une invitation, la clé de signature d'une destination : rien ne se relit tant que la fenêtre est ouverte", async () => {
    vi.stubGlobal("window", { location: { origin: "https://console.test" } });
    for (const [rendre, corps, montre] of [
      [() => CreerCle({ id: "agence-essai" }), { cle: "mga_x" }, "mga_x"],
      [() => InviterEntreprise({ id: "agence-essai", nom: "Agence", role: "exploitation", jours: 7 }), { lien: "/admin/invitation/x" }, "https://console.test/admin/invitation/x"],
      [() => AjouterDestination({ pris: [] }), { secret: "sig_x" }, "sig_x"],
    ] as const) {
      Object.assign(react, { etats: [], rang: 0 });
      relire.mockReset();
      repondre.mockImplementation(() => Promise.resolve(Response.json(corps, { status: 201 })));
      if (!("cle" in corps)) {
        rendre();
        react.etats[react.etats.indexOf("")] = "camille@agence.test"; // l'adresse saisie
      }
      const secret = await jouer(rendre);
      expect([secret().valeur, relire.mock.calls.length]).toEqual([montre, 0]);
      secret().onFermer();
      expect([secret().valeur, relire.mock.calls.length]).toEqual([null, 1]);
    }
  });

  it("une clé dont la réponse s'est perdue : la liste se relit tout de suite", async () => {
    repondre.mockImplementation(refus(504, "trop lent"));
    const secret = await jouer(() => CreerCle({ id: "agence-essai" }));
    expect([secret().valeur, relire.mock.calls.length]).toEqual([null, 1]);
  });
});
