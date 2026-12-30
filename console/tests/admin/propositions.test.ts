import { cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AjouterProposition, LignesApplications, LignesVoix } from "@/app/admin/(espace)/reglages/propositions";
import PagePropositions from "@/app/admin/(espace)/reglages/propositions/page";
import { PUT } from "@/app/api/admin/propositions/route";
import { RefusChamps } from "@/lib/admin/atelier";
import { lireJournal } from "@/lib/admin/journal";
import {
  actionsDe, avecApplication, avecVoix, champsClairs, identifiantApplication, resumePropositions, sansApplication, sansVoix,
  type Propositions, type ReglagePropositions,
} from "@/lib/admin/propositions";
import { TA } from "@/lib/admin/textes";
import type { Base } from "@/lib/donnees/base";
import { acces, baseEssai, membre } from "./aides";

// Les voix et les applications proposées à tous les clients : lues sur un périmètre complet, réglées avec clients.piloter sur
// ce même périmètre ; les refus de l'atelier en mots de la console ; le journal sans aucune configuration.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, qui: null as string | null }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/base", async (original) => ({
  ...(await original<typeof import("@/lib/base")>()),
  pret: async () => etat.db,
  donnees: () => etat.db,
}));
vi.mock("@/lib/auth", async (original) => {
  const de = (qui: string | null) => (qui ? { user: { id: qui, email: `${qui}@megga.test`, name: qui } } : null);
  return { ...(await original<typeof import("@/lib/auth")>()), session: async () => de(etat.qui), sessionDe: async (r: Request) => de(r.headers.get("x-essai-qui")) };
});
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

const faux = vi.hoisted(() => ({ propositions: vi.fn(), reglerPropositions: vi.fn() }));
vi.mock("@/lib/admin/atelier", async (original) => {
  const vrai = await original<typeof import("@/lib/admin/atelier")>();
  return { ...vrai, atelier: { ...vrai.atelier, ...faux } };
});

const ELISE = { id: "voixelise0123456", nom: "Elise", description: "Posée" };
const HUGO = { id: "voixhugo01234567", nom: "Hugo", description: "" };
const AGENDA = { id: "agenda", titre: "Agenda", description: "Lire vos créneaux libres", auth_config: "ac_essai1234", boite: "googlecalendar", outils: ["GOOGLECALENDAR_FIND_FREE_SLOTS"] };
const REGLAGE: ReglagePropositions = { voix: [ELISE, HUGO], outils: [AGENDA] };
const LUES: Propositions = { voix: REGLAGE.voix, outils: [{ id: AGENDA.id, titre: AGENDA.titre, description: AGENDA.description }], reglage: REGLAGE };

const requete = (qui: string, corps: unknown) =>
  new Request("http://localhost/api/admin/propositions", { method: "PUT", headers: { origin: "http://localhost", "x-essai-qui": qui }, body: JSON.stringify(corps) });
const sans = { params: Promise.resolve({}) };
const journal = async () => (await lireJournal(etat.db, acces({ superadmin: true }), { page: 1 })).lignes;

beforeEach(async () => {
  faux.propositions.mockReset().mockResolvedValue(LUES);
  faux.reglerPropositions.mockReset().mockResolvedValue(LUES);
  etat.db = await baseEssai();
  await membre(etat.db, { utilisateur: "exploitation", role: "exploitation" });
  await membre(etat.db, { utilisateur: "limite", role: "exploitation", perimetre: ["garage-essai"] });
  await membre(etat.db, { utilisateur: "lecture", role: "lecture" });
  etat.qui = "exploitation";
});

describe("régler les propositions", () => {
  it("les deux listes partent, et rien d'autre ; le journal garde le nombre de voix et les identifiants, aucune configuration", async () => {
    const r = await PUT(requete("exploitation", { ...REGLAGE, autre: 1 }), sans);
    expect([r.status, await r.json()]).toEqual([200, LUES]);
    expect(faux.reglerPropositions.mock.calls).toEqual([[REGLAGE]]);
    const lignes = await journal();
    expect(lignes[0]).toMatchObject({ action: "propositions.regler", resultat: "ok", detail: { voix: 2, applications: ["agenda"] } });
    expect(JSON.stringify(lignes)).not.toMatch(/ac_essai1234|GOOGLECALENDAR/);
    expect(TA.actionsJournal).toHaveProperty(["propositions.regler"]);
  });

  it("l'empreinte de la lecture part avec les listes ; changées entre-temps : 409, et la phrase dit quoi faire", async () => {
    await PUT(requete("exploitation", { ...REGLAGE, empreinte: "abc" }), sans);
    expect(faux.reglerPropositions.mock.calls).toEqual([[{ ...REGLAGE, empreinte: "abc" }]]);
    expect(JSON.stringify(await journal())).not.toContain("abc");
    faux.reglerPropositions.mockRejectedValue(new RefusChamps(409, "les voix ou les outils proposés ont changé depuis cette lecture"));
    const r = await PUT(requete("exploitation", { ...REGLAGE, empreinte: "abc" }), sans);
    expect([r.status, (await r.json()).erreur]).toEqual([409, TA.propositionsChangees]);
  });

  it("refusé à un périmètre limité ou sans le droit, et un corps d'une autre forme : rien ne part à l'atelier", async () => {
    expect((await PUT(requete("limite", REGLAGE), sans)).status).toBe(403);
    expect((await PUT(requete("lecture", REGLAGE), sans)).status).toBe(403);
    for (const corps of [[], { voix: [ELISE] }, { voix: "x", outils: [] }]) expect((await PUT(requete("exploitation", corps), sans)).status).toBe(400);
    expect(faux.reglerPropositions).not.toHaveBeenCalled();
  });

  it("un refus de l'atelier : chaque champ en mots de la console, jamais le nom d'un service derrière MEGGA", async () => {
    faux.reglerPropositions.mockRejectedValue(new RefusChamps(400, "propositions refusées", [
      { champ: "outils.0.auth_config", message: "Value error, auth_config : l'identifiant d'une configuration d'authentification Composio (ac_...)" },
      { champ: "outils.0.outils", message: "Value error, des noms d'outils Composio en majuscules" },
      { champ: "voix.1.id", message: "String should match pattern" },
      { champ: "voix", message: "Value error, un identifiant en double" },
    ]));
    const r = await PUT(requete("exploitation", REGLAGE), sans);
    expect(r.status).toBe(400);
    const lu = (await r.json()) as { erreur: string; champs: { champ: string }[] };
    expect(lu.erreur).toBe(TA.propositionsRefusees);
    expect(lu.champs).toEqual([
      { champ: TA.champsPropositions.connexion, message: TA.regleConnexion },
      { champ: TA.champsPropositions.actions, message: TA.regleActions },
      { champ: TA.champsPropositions.identifiantVoix, message: TA.regleIdentifiantVoix },
      { champ: TA.champsPropositions.identifiantVoix, message: TA.voixEnDouble },
    ]);
    expect(JSON.stringify(lu)).not.toMatch(/composio|elevenlabs|should|error/i);
  });
});

describe("les listes que l'atelier attend", () => {
  it("une application neuve prend un identifiant libre tiré de son titre, admis par l'atelier", () => {
    expect(identifiantApplication("Agenda Google", [])).toBe("agenda-google");
    expect(identifiantApplication("  Étiquettes & réglages ", [])).toBe("etiquettes-reglages");
    expect(identifiantApplication("Agenda", ["agenda", "agenda-2"])).toBe("agenda-3");
    for (const titre of ["X", "日本", "Un titre vraiment très long pour une application", "é!"]) {
      expect(identifiantApplication(titre, ["application"]), titre).toMatch(/^[a-z0-9][a-z0-9-]{1,30}$/);
    }
  });

  it("changer garde la place et l'identifiant ; ajouter va à la fin ; retirer n'enlève que la ligne", () => {
    const { id, ...sansId } = AGENDA;
    expect(avecApplication(REGLAGE, id, { ...sansId, titre: "Rendez-vous" }).outils).toEqual([{ ...AGENDA, titre: "Rendez-vous" }]);
    expect(avecApplication(REGLAGE, null, sansId).outils.map((x) => x.id)).toEqual(["agenda", "agenda-2"]);
    expect(avecVoix(REGLAGE, ELISE.id, { ...ELISE, nom: "Élise" }).voix.map((x) => x.nom)).toEqual(["Élise", "Hugo"]);
    expect(avecVoix(REGLAGE, null, { ...HUGO, id: "voixneuve0123456" }).voix).toHaveLength(3);
    expect(sansVoix(REGLAGE, HUGO.id)).toEqual({ voix: [ELISE], outils: [AGENDA] });
    expect(sansApplication(REGLAGE, id)).toEqual({ voix: [ELISE, HUGO], outils: [] });
    const lu = { ...REGLAGE, empreinte: "abc" };
    for (const r of [avecVoix(lu, null, HUGO), avecApplication(lu, null, sansId), sansVoix(lu, HUGO.id), sansApplication(lu, id)]) expect(r.empreinte).toBe("abc");
  });

  it("les actions : une par ligne, en majuscules, chacune une fois", () => {
    expect(actionsDe(" gmail_fetch_emails\n\nGMAIL_FETCH_EMAILS, GOOGLECALENDAR_FIND_FREE_SLOTS\n")).toEqual(["GMAIL_FETCH_EMAILS", "GOOGLECALENDAR_FIND_FREE_SLOTS"]);
  });

  it("un même refus sur deux lignes ne se dit qu'une fois ; un corps illisible ne va pas au journal", () => {
    expect(champsClairs([{ champ: "voix.0.nom", message: "x" }, { champ: "voix.1.nom", message: "x" }])).toHaveLength(1);
    expect(champsClairs([{ champ: "autre", message: "x" }])).toEqual([{ champ: TA.champsPropositions.lesPropositions, message: TA.regleGenerale }]);
    expect(resumePropositions(null)).toBeNull();
    expect(resumePropositions({ voix: 3, outils: [{ id: "Pas Bon" }] })).toEqual({ voix: 0, applications: [null] });
  });
});

/** Les composants async du serveur se rendent d'abord (le dossier) ; le reste reste tel quel. */
async function resoudre(n: unknown): Promise<unknown> {
  if (Array.isArray(n)) return Promise.all(n.map(resoudre));
  if (!isValidElement(n)) return n;
  const el = n as ReactElement<{ children?: unknown }>;
  if (typeof el.type === "function" && el.type.constructor.name === "AsyncFunction") return resoudre(await (el.type as (p: unknown) => Promise<unknown>)(el.props));
  return el.props.children === undefined ? el : cloneElement(el, { children: await resoudre(el.props.children) } as never);
}
function elements(n: unknown, type: unknown): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(n)) return n.flatMap((x) => elements(x, type));
  if (!isValidElement(n)) return [];
  const el = n as ReactElement<Record<string, unknown>>;
  return [...(el.type === type ? [el] : []), ...Object.values(el.props).flatMap((v) => elements(v, type))];
}
const page = async () => resoudre(await PagePropositions());

describe("le dossier « Voix et applications »", () => {
  it("avec clients.piloter : les deux listes, chacune avec Ajouter et son réglage", async () => {
    const arbre = await page();
    expect(elements(arbre, LignesVoix)[0].props).toEqual({ voix: LUES.voix, reglage: REGLAGE });
    expect(elements(arbre, LignesApplications)[0].props).toEqual({ applications: LUES.outils, reglage: REGLAGE });
    expect(elements(arbre, AjouterProposition).map((x) => x.props.quoi)).toEqual(["voix", "application"]);
  });

  it("chaque geste part de la lecture que la page montre : son réglage porte l'empreinte", async () => {
    faux.propositions.mockResolvedValue({ ...LUES, empreinte: "abc" });
    const arbre = await page();
    for (const type of [LignesVoix, LignesApplications, AjouterProposition]) for (const x of elements(arbre, type)) expect(x.props.reglage).toEqual({ ...REGLAGE, empreinte: "abc" });
  });

  it("en lecture : ce que voit un client, sans geste ni configuration ; un périmètre limité : 404 sans lire l'atelier", async () => {
    etat.qui = "lecture";
    const arbre = await page();
    expect([elements(arbre, LignesVoix)[0].props.reglage, elements(arbre, LignesApplications)[0].props.reglage]).toEqual([null, null]);
    expect(elements(arbre, AjouterProposition)).toEqual([]);
    expect(JSON.stringify(elements(arbre, LignesApplications)[0].props)).not.toContain("ac_essai1234");
    faux.propositions.mockClear();
    etat.qui = "limite";
    await expect(page()).rejects.toThrow("404");
    expect(faux.propositions).not.toHaveBeenCalled();
  });

  it("rien de proposé : l'état vide ; l'atelier muet : sa phrase, sans liste", async () => {
    faux.propositions.mockResolvedValue({ ...LUES, outils: [], reglage: { ...REGLAGE, outils: [] } });
    expect(renderToStaticMarkup((await page()) as ReactNode)).toContain(TA.aucuneApplicationProposee);
    faux.propositions.mockRejectedValue(new RefusChamps(502, TA.atelierInjoignable));
    const arbre = await page();
    expect(elements(arbre, LignesVoix)).toEqual([]);
    expect(renderToStaticMarkup(arbre as ReactNode)).toContain(TA.atelierInjoignable.replaceAll("'", "&#x27;"));
  });
});
