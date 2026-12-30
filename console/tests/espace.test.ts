import { createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AlertesEspace from "@/app/accueil/[client]/(pages)/alertes/page";
import ConversationsEspace from "@/app/accueil/[client]/(pages)/conversations/page";
import VersionsEspace from "@/app/accueil/[client]/(pages)/versions/page";
import { Revenir } from "@/app/accueil/[client]/(pages)/versions/revenir";
import { EnLigne } from "@/app/accueil/[client]/en-ligne";
import EspaceClient from "@/app/accueil/[client]/layout";
import PageAccueil from "@/app/accueil/[client]/page";
import { POST as activerAccueil } from "@/app/api/accueil/[client]/activer/route";
import { POST as copilotkit } from "@/app/api/accueil/[client]/copilotkit/[[...chemin]]/route";
import { POST as essai } from "@/app/api/accueil/[client]/essai/route";
import { DELETE as debrancher, POST as brancher } from "@/app/api/accueil/[client]/outils/[outil]/route";
import { GET as lireOutils } from "@/app/api/accueil/[client]/outils/route";
import { GET as lireEtat } from "@/app/api/accueil/[client]/route";
import { POST as revenir } from "@/app/api/accueil/[client]/versions/[numero]/activer/route";
import { POST as extrait } from "@/app/api/accueil/[client]/voix/[voix]/route";
import { RailEspace } from "@/components/console/rail-espace";
import { TA } from "@/lib/admin/textes";
import type { Base } from "@/lib/donnees/base";
import { alerteClient, chiffresDe, enLigneDe, entreeActive, entreesEspace, revenirPossible } from "@/lib/espace";
import { T } from "@/lib/textes";
import { baseEssai, membre, roleVide } from "./admin/aides";

// L'espace du client (lot E4.1) : son menu, l'accueil d'un agent en service, ses alertes et ses versions, et la route qui revient
// à une version d'avant. L'atelier est simulé derrière fetch : chaque appel part au nom du client (X-Megga-Client).

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, qui: null as string | null, chemin: "/" }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
vi.mock("@/lib/base", async (original) => ({ ...(await original<typeof import("@/lib/base")>()), pret: async () => etat.db, donnees: () => etat.db }));
vi.mock("@/lib/auth", async (original) => ({
  ...(await original<typeof import("@/lib/auth")>()),
  session: async () => (etat.qui ? { user: { id: etat.qui, email: `${etat.qui}@megga.test`, name: etat.qui } } : null),
  sessionDe: async (r: Request) => {
    const qui = r.headers.get("x-essai-qui");
    return qui ? { user: { id: qui, email: `${qui}@megga.test`, name: qui } } : null;
  },
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`redirect:${url}`);
  },
  notFound: () => {
    throw new Error("404");
  },
  useRouter: () => ({ refresh: () => {}, push: () => {} }),
  usePathname: () => etat.chemin,
}));
// La conversation (CopilotKit et ses feuilles de style) n'est pas l'objet de ces essais : la page lui passe ses props.
vi.mock("@/components/console/accueil", () => ({ Accueil: () => null }));
vi.mock("next/link", async () => {
  const { createElement } = await import("react");
  return { useLinkStatus: () => ({ pending: false }), default: (p: { href: string; className?: string; "aria-current"?: string; children?: ReactNode }) =>
    createElement("a", { href: p.href, className: p.className, "aria-current": p["aria-current"] }, p.children) };
});

const CLIENT = "agence-essai";
const CONFIG = { id: CLIENT, zone: "europe", ton: "posé", nom_agent: "Léa" };
const VERSIONS = [
  { version: 3, etat: "brouillon", auteur: "client", base: 2, essais: 1, cree_le: 1_800_000_200 },
  { version: 2, etat: "publiee", auteur: "megga", base: 1, essais: 1, cree_le: 1_800_000_100 },
  { version: 1, etat: "publiee", auteur: "megga", base: null, essais: 0, cree_le: 1_800_000_000 },
];
const ALERTES = [
  { quand: 1_800_000_000, genre: "tour_echec", detail: "RuntimeError" },
  { quand: 1_800_000_500, genre: "conteneur_transmission", detail: "conteneur arrêté", resolue: null },
];

type Appel = { methode: string; chemin: string; entetes: Record<string, string> };
const simule = vi.hoisted(() => ({ appels: [] as Appel[], fiche: {} as Record<string, unknown>, suivi: null as unknown,
  refus: {} as Record<string, [number, string]>, activer: {} as Record<string, unknown>, panne: false }));

function atelier(url: string, init: RequestInit): Response {
  if (simule.panne) throw new TypeError("fetch failed"); // l'atelier injoignable
  const u = new URL(url);
  const chemin = u.pathname.replace(`/atelier/clients/${CLIENT}`, "") + u.search;
  simule.appels.push({ methode: String(init.method), chemin, entetes: init.headers as Record<string, string> });
  const refus = simule.refus[chemin];
  if (refus) return Response.json({ erreur: refus[1] }, { status: refus[0] });
  if (!u.pathname.startsWith(`/atelier/clients/${CLIENT}`)) return Response.json({ erreur: "client inconnu" }, { status: 404 });
  if (chemin === "") return Response.json({ id: CLIENT, entreprise: "Agence des Essais", nom_agent: "Léa", version_en_service: 2, derniere_version: 3,
    gere_par_megga: false, config: CONFIG, ...simule.fiche });
  if (chemin === "/accueil") {
    return Response.json({ notes: {}, modele: null, prenom: "Léa", version: null, presentation: "", voix: "AbCdEfGhIj0123456789", voix_a_poser: true, outils: ["agenda"] });
  }
  if (chemin === "/outils/agenda/compte") return Response.json({ client: CLIENT, outil: "agenda", comptes: 1 });
  if (chemin.startsWith("/suivi")) return Response.json(simule.suivi);
  if (chemin.startsWith("/alertes")) return Response.json({ periode_jours: 7, alertes: ALERTES });
  if (chemin === "/versions") return Response.json({ versions: VERSIONS });
  if (chemin.startsWith("/conversations?")) return Response.json({ conversations: [{ personne: "+41790000001", messages: 4, derniere: 1_800_000_000 }] });
  if (chemin.startsWith("/conversations/")) return Response.json({ personne: decodeURIComponent(chemin.split("/")[2].split("?")[0]),
    messages: [{ quand: 1_800_000_000, sens: "recu", genre: "texte", texte: "Avez-vous une table ce soir ?" },
      { quand: 1_800_000_010, sens: "envoye", genre: "texte", texte: "Oui, à 20 h." }] });
  const n = /^\/versions\/(\d+)(\/activer)?$/.exec(chemin);
  if (n && n[2]) return Response.json({ client: CLIENT, version_en_service: Number(n[1]), retour: true, annuaire: { ok: true, redemarre: true }, ...simule.activer });
  const v = n && VERSIONS.find((x) => x.version === Number(n[1]));
  if (v) return Response.json({ ...v, config: { ...CONFIG, ton: `ton ${v.version}` } });
  return Response.json({ erreur: "version inconnue" }, { status: 404 });
}

const SUIVI = { id: CLIENT, version_en_service: 2, periode_jours: 7, couts: { devise: "USD", postes: { modele: 12.34 }, total: 12.34, sans_tarif: [] },
  activite: { personnes: 3, tours: 42, tours_en_echec: 1, delais: { lecture: { nombre: 42, moyenne: 2 }, reponse: { nombre: 42, moyenne: 7.5 } } } };

beforeEach(async () => {
  vi.stubEnv("ATELIER_URL", "http://atelier.test");
  vi.stubEnv("ATELIER_JETON", "jeton-megga");
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => atelier(url, init)));
  simule.appels = [];
  simule.fiche = {};
  simule.suivi = SUIVI;
  simule.refus = {};
  simule.activer = {};
  simule.panne = false;
  etat.db = await baseEssai();
  await membre(etat.db, { utilisateur: "client", role: "administration", externe: true, perimetre: [CLIENT] });
  await membre(etat.db, { utilisateur: "chef", role: "superadmin" });
  await membre(etat.db, { utilisateur: "preparateur", role: "administration" });
  await membre(etat.db, { utilisateur: "lecteur", role: "lecture" });
  await etat.db.ecrire("UPDATE admin_role SET droits = ? WHERE id = 'administration'", JSON.stringify(["clients.voir", "versions.preparer"]));
  // Préparer sans voir les clients : l'admin ne lui ouvre aucune fiche, l'espace non plus.
  await membre(etat.db, { utilisateur: "sansvoir", role: await roleVide(etat.db) });
  await etat.db.ecrire("UPDATE admin_role SET droits = ? WHERE id = 'vide'", JSON.stringify(["versions.preparer"]));
  etat.qui = "client";
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const html = (n: unknown) => renderToStaticMarkup(n as ReactNode);
const enHtml = (t: string) => t.replaceAll("'", "&#x27;");
const params = (client = CLIENT) => Promise.resolve({ client });
const lectures = () => simule.appels.map((a) => `${a.methode} ${a.chemin}`);
const auNomDuClient = () => {
  for (const a of simule.appels) expect(a.entetes).toMatchObject({ authorization: "Bearer jeton-megga", "x-megga-client": CLIENT });
};

/** Les éléments d'un type dans un arbre rendu, sans rien dessiner. */
function elements(n: unknown, type: unknown): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(n)) return n.flatMap((x) => elements(x, type));
  if (!isValidElement(n)) return [];
  const el = n as ReactElement<Record<string, unknown>>;
  return [...(el.type === type ? [el] : []), ...Object.values(el.props).flatMap((v) => elements(v, type))];
}

describe("le menu de l'espace", () => {
  it("seulement les écrans livrés ; Conversations au client seul, jamais à l'équipe de MEGGA", () => {
    expect(entreesEspace(CLIENT).map((e) => [e.texte, e.href])).toEqual([
      [T.menuAccueil, "/accueil/agence-essai"],
      [T.menuConversations, "/accueil/agence-essai/conversations"],
      [T.menuAlertes, "/accueil/agence-essai/alertes"],
      [T.menuReglages, "/accueil/agence-essai/reglages"],
      [T.menuApplications, "/accueil/agence-essai/applications"],
      [T.menuVersions, "/accueil/agence-essai/versions"],
      [T.menuAbonnement, "/accueil/agence-essai/abonnement"],
      [T.menuParrainage, "/accueil/agence-essai/parrainage"],
      [T.menuCles, "/accueil/agence-essai/cles"],
    ]);
    expect(entreesEspace(CLIENT, true).map((e) => e.ecran)).toEqual(["accueil", "alertes", "reglages", "versions"]);
    expect(entreeActive("/accueil/agence-essai", "accueil", "/accueil/agence-essai")).toBe(true);
    expect(entreeActive("/accueil/agence-essai/versions", "accueil", "/accueil/agence-essai")).toBe(false);
    expect(entreeActive("/accueil/agence-essai/versions", "versions", "/accueil/agence-essai/versions")).toBe(true);
  });

  it("l'entreprise en titre, l'écran actif ; l'administration pour l'équipe de MEGGA seulement", async () => {
    etat.chemin = "/accueil/agence-essai/versions";
    const rail = RailEspace({ client: CLIENT, entreprise: "Agence des Essais", nom: "Client", image: null, megga: false });
    const h = html(rail);
    expect(h).toContain("Agence des Essais");
    expect(h).toMatch(/<a href="\/accueil\/agence-essai\/versions"[^>]*aria-current="page"/);
    expect(h).not.toMatch(/<a href="\/accueil\/agence-essai"[^>]*aria-current/);
    const compte = (r: ReactElement) => (r.props as { compte: ReactElement<{ lien?: unknown; monCompte?: unknown; aide?: unknown }> }).compte.props;
    // Son compte et l'aide, dans l'espace.
    expect([compte(rail).lien, compte(rail).monCompte, compte(rail).aide]).toEqual([undefined, `/accueil/${CLIENT}/compte`, `/accueil/${CLIENT}/aide`]);
    const chef = compte(RailEspace({ client: CLIENT, entreprise: "x", nom: "Chef", image: null, megga: true }));
    expect([chef.lien, chef.monCompte, chef.aide]).toEqual([{ href: "/admin", texte: TA.administration }, undefined, undefined]);
  });

  it("la mise en page : 404 hors du périmètre, sans voir le client ou sans pouvoir préparer, sans appel à l'atelier", async () => {
    const mise = (client = CLIENT) => EspaceClient({ children: null, params: params(client) } as never);
    const [r] = elements(await mise(), RailEspace);
    expect(r.props).toMatchObject({ client: CLIENT, entreprise: "Agence des Essais", megga: false });
    simule.appels = [];
    await expect(mise("autre-client")).rejects.toThrow("404");
    for (const qui of ["lecteur", "sansvoir"]) {
      etat.qui = qui;
      await expect(mise(), qui).rejects.toThrow("404");
    }
    expect(simule.appels).toEqual([]);
    etat.qui = "chef";
    expect(elements(await mise(), RailEspace)[0].props.megga).toBe(true);
  });
});

describe("l'accueil d'un agent en service", () => {
  it("son prénom, en ligne, trois chiffres des 7 derniers jours ; jamais les coûts", async () => {
    const h = html(await EnLigne({ client: CLIENT, prenom: "Léa" }));
    for (const t of ["Léa", T.enLigne, T.septJours, T.personnesServies, T.messagesRepondus, T.delaiReponse, ">3<", ">42<", ">7,5 s<"]) expect(h, t).toContain(t);
    expect(h).not.toContain("12,34");
    expect(lectures()).toEqual(["GET /suivi?jours=7"]);
    auNomDuClient();
  });

  it("un chiffre que le suivi ne donne pas reste inconnu ; le suivi injoignable dit sa phrase, sans « en ligne »", async () => {
    expect(chiffresDe({ personnes: 2, tours: -1, delais: { reponse: { moyenne: null } } })).toEqual({ personnes: 2, messages: null, delai: null });
    expect(chiffresDe(null)).toEqual({ personnes: null, messages: null, delai: null });
    simule.suivi = { activite: { personnes: 1, tours: 4 } };
    expect(html(await EnLigne({ client: CLIENT, prenom: "Léa" }))).toContain(`>${TA.inconnu}<`);
    // Un refus, même une phrase de l'atelier (hors Cloudflare : 409), ou l'atelier injoignable : la phrase simple.
    for (const [quoi, regler] of [["502", () => (simule.refus = { "/suivi?jours=7": [502, "suivi indisponible : le conteneur ne répond pas"] })],
      ["409", () => (simule.refus = { "/suivi?jours=7": [409, "suivi indisponible : pas encore de suivi"] })],
      ["injoignable", () => (simule.panne = true)]] as const) {
      regler();
      const h = html(await EnLigne({ client: CLIENT, prenom: "Léa" }));
      expect(h, quoi).toContain(enHtml(T.serviceIndisponible));
      expect(h, quoi).not.toContain(T.enLigne);
      expect(h, quoi).not.toMatch(/suivi|atelier|conteneur/i);
    }
  });

  it("hors Cloudflare, une installation muette, révoquée ou son agent en panne : ni « en ligne » ni chiffres anciens", async () => {
    const installation = { silencieuse: false, revoquee: null, agent: { ok: true } };
    expect(enLigneDe({ activite: {}, installation })).toBe(true);
    expect(enLigneDe({ activite: {} })).toBe(true);
    for (const autre of [{ silencieuse: true }, { revoquee: 1_800_000_000 }, { agent: { ok: false } }]) {
      expect(enLigneDe({ installation: { ...installation, ...autre } }), JSON.stringify(autre)).toBe(false);
      simule.suivi = { ...SUIVI, installation: { ...installation, ...autre } };
      const h = html(await EnLigne({ client: CLIENT, prenom: "Léa" }));
      expect(h).toContain(enHtml(T.serviceIndisponible));
      for (const t of [T.enLigne, T.septJours, ">42<"]) expect(h, t).not.toContain(t);
    }
  });

  it("la page : l'en-tête seulement pour un agent en service, la conversation toujours ; l'atelier injoignable, une phrase", async () => {
    const page = async () => (await PageAccueil({ params: params() } as never)) as ReactElement<{ enTete: ReactNode; entreprise: string; etatInitial: unknown }>;
    const enService = await page();
    // Au navigateur : ni l'identifiant de la voix, ni les outils, ni la présentation.
    expect(enService.props.etatInitial).toEqual({ notes: {}, modele: null, prenom: "Léa", version: null });
    expect(elements(enService.props.enTete, EnLigne)[0].props).toEqual({ client: CLIENT, prenom: "Léa" });
    simule.fiche = { version_en_service: null };
    expect((await page()).props.enTete).toBeNull();
    expect(lectures().filter((l) => l.includes("suivi"))).toEqual([]);
    simule.refus = { "/accueil": [500, "porte non réglée (PORTE_URL)"] };
    expect(html(await page())).toContain(enHtml(T.serviceIndisponible));
    simule.refus = {};
    simule.panne = true;
    expect(html(await page())).toContain(enHtml(T.serviceIndisponible));
    etat.qui = "sansvoir";
    await expect(page()).rejects.toThrow("404");
  });
});

describe("les alertes de l'espace", () => {
  const page = (jours?: string, client = CLIENT) => AlertesEspace({ params: params(client), searchParams: Promise.resolve(jours ? { jours } : {}) } as never);

  it("celles de la période, les soucis en cours d'abord ; la période garde l'adresse de l'espace", async () => {
    const h = html(await page("30"));
    expect(h.indexOf(enHtml(T.alertes.conteneur_transmission))).toBeLessThan(h.indexOf(T.alertes.tour_echec));
    // Les mots du client, jamais ceux de l'admin ; un genre inconnu sans son code.
    for (const t of [TA.genres.conteneur_transmission, TA.genres.tour_echec]) expect(h, t).not.toContain(t);
    expect(alerteClient("xyz_interne")).toBe(T.autreAlerte);
    for (const g of Object.keys(TA.genres)) expect(Object.hasOwn(T.alertes, g), g).toBe(true);
    expect(h).toContain(TA.enCours);
    expect(h).toContain('href="/accueil/agence-essai/alertes?jours=1"');
    expect(lectures()).toEqual(["GET ", "GET /alertes?jours=30"]);
    auNomDuClient();
    // Le détail est technique (l'annuaire, les jetons, les codes de Meta) : à MEGGA seulement.
    for (const t of [TA.detail, "RuntimeError", "conteneur arrêté"]) expect(h, t).not.toContain(t);
  });

  it("une lecture refusée : la phrase simple ; sans voir le client : 404", async () => {
    simule.refus = { "/alertes?jours=7": [502, "suivi indisponible : la porte n'a pas répondu"] };
    const h = html(await page());
    expect(h).toContain(enHtml(T.serviceIndisponible));
    expect(h).not.toContain("porte");
    etat.qui = "sansvoir";
    await expect(page()).rejects.toThrow("404");
  });

  it("jamais mis en service : aucune alerte lue ; hors du périmètre : 404, sans appel", async () => {
    simule.fiche = { version_en_service: null };
    expect(html(await page())).toContain(enHtml(T.alertesAvantService));
    expect(lectures()).toEqual(["GET "]);
    simule.appels = [];
    await expect(page(undefined, "autre-client")).rejects.toThrow("404");
    expect(simule.appels).toEqual([]);
  });
});

describe("les versions de l'espace", () => {
  const page = (v?: string) => VersionsEspace({ params: params(), searchParams: Promise.resolve(v ? { v } : {}) } as never);
  const revenirDe = async (v: string) => elements(await page(v), Revenir)[0]?.props;

  it("l'historique : chaque version s'ouvre dans l'espace, préparée par MEGGA ou par vous", async () => {
    const h = html(await page());
    expect([...h.matchAll(/href="([^"]*\?v=\d+)"/g)].map((m) => m[1])).toEqual([3, 2, 1].map((n) => `/accueil/agence-essai/versions?v=${n}`));
    expect(h).toContain(`>${T.parVous}<`);
    expect(h).not.toContain(TA.parLeClient);
    expect(lectures()).toEqual(["GET ", "GET /versions"]);
    auNomDuClient();
    etat.qui = "chef";
    expect(html(await page())).toContain(TA.parLeClient);
  });

  it("un brouillon ouvert : ni préparer, ni essayer, ni forcer, ni mettre en service", async () => {
    const h = html(await page("3"));
    expect(h).toContain(TA.versionNumero(3));
    for (const t of [TA.preparerBrouillon, TA.essaiTitre(3), TA.forcer, TA.mettreEnService, TA.revenirVersion]) expect(h, t).not.toContain(enHtml(t));
  });

  it("revenir : une version publiée autre que celle en service ; ce qui change par rapport à elle", async () => {
    expect(await revenirDe("1")).toMatchObject({ client: CLIENT, numero: 1, possible: true });
    expect(html(await page("1"))).toContain(enHtml(TA.changeParRapport(2)));
    expect((await revenirDe("2"))?.possible).toBe(false);
    expect((await revenirDe("3"))?.possible).toBe(false);
    expect(html(await page("3"))).not.toContain(enHtml(TA.revenirVersion));
  });

  it("le geste pour le client, ou un membre de MEGGA avec clients.piloter ; sans ce droit, aucun bouton qui ne fait rien", async () => {
    etat.qui = "preparateur";
    expect((await revenirDe("1"))?.possible).toBe(false);
    expect(html(await page("1"))).not.toContain(enHtml(TA.revenirVersion));
    etat.qui = "chef";
    expect((await revenirDe("1"))?.possible).toBe(true);
  });

  it("MEGGA a repris la main : pas de geste, la raison ; une version inconnue n'ouvre rien ; une lecture refusée, la phrase", async () => {
    simule.fiche = { gere_par_megga: true };
    expect((await revenirDe("1"))?.possible).toBe(false);
    expect(html(await page("1"))).toContain(enHtml(T.revenirParMegga));
    const inconnue = html(await page("9"));
    expect(inconnue).not.toContain("version inconnue");
    expect(inconnue).not.toContain(enHtml(T.serviceIndisponible));
    simule.refus = { "/versions": [502, "base injoignable"] };
    expect(html(await page())).toContain(enHtml(T.serviceIndisponible));
  });

  it("le geste : le bouton seulement s'il est possible", () => {
    const geste = (possible: boolean) => html(createElement(Revenir, { client: CLIENT, numero: 1, possible, enService: 2 }));
    expect(geste(false)).toBe("");
    expect(geste(true)).toContain(enHtml(TA.revenirVersion));
    expect(revenirPossible({ version: 1, etat: "publiee" }, null)).toBe(false);
  });
});

describe("revenir à une version d'avant (la route)", () => {
  function requete(qui: string | null, origine = "http://localhost") {
    return new Request("http://localhost/api/accueil/agence-essai/versions/1/activer", {
      method: "POST",
      headers: { origin: origine, ...(qui ? { "x-essai-qui": qui } : {}) },
      body: "{}",
    });
  }
  const cible = (numero: string, client = CLIENT) => ({ params: Promise.resolve({ client, numero }) });

  it("au nom du client, la version publiée remise en service ; rien d'autre ne revient au navigateur", async () => {
    const r = await revenir(requete("client"), cible("1"));
    expect([r.status, await r.json()]).toEqual([200, { version_en_service: 1, ordre: false, accord: false }]);
    expect(lectures()).toEqual(["GET ", "GET /versions/1", "POST /versions/1/activer"]);
    auNomDuClient();
    const j = await etat.db.un<{ action: string; detail: string; resultat: string }>("SELECT action, detail, resultat FROM admin_journal WHERE qui = ?", "client");
    expect(j).toMatchObject({ action: "accueil.revenir", resultat: "ok" });
    expect(JSON.parse(j!.detail)).toEqual({ version: 1 });
  });

  it("hors Cloudflare : un ordre part à l'installation ; la réponse dit s'il attend l'accord du client", async () => {
    simule.activer = { annuaire: { zone: "client", porte: false }, pilotage: { ordre: 7, installation: true } };
    const reponse = async () => (await revenir(requete("client"), cible("1"))).json();
    simule.fiche = { installation: { accord: false } };
    expect(await reponse()).toEqual({ version_en_service: 1, ordre: true, accord: false });
    // L'accord du client demandé (PILOTAGE_ACCORD, oui par défaut), inconnu (aucun relevé), ou l'installation pas encore branchée.
    for (const [fiche, installation] of [[{ accord: true }, true], [{}, true], [{ accord: false }, false]] as const) {
      simule.fiche = { installation: fiche };
      simule.activer = { pilotage: { ordre: 7, installation } };
      expect(await reponse(), JSON.stringify([fiche, installation])).toMatchObject({ ordre: true, accord: true });
    }
  });

  it("ni un brouillon, ni celle en service : 409, rien n'est mis en service", async () => {
    for (const n of ["3", "2"]) {
      const r = await revenir(requete("client"), cible(n));
      expect([r.status, (await r.json()).erreur]).toEqual([409, T.revenirImpossible]);
    }
    expect(simule.appels.filter((a) => a.methode === "POST")).toEqual([]);
  });

  it("refuse qui n'y a pas droit, avant tout appel ; un membre de MEGGA avec clients.piloter", async () => {
    expect((await revenir(requete(null), cible("1"))).status).toBe(401);
    expect((await revenir(requete("client", "https://ailleurs.test"), cible("1"))).status).toBe(403);
    expect((await revenir(requete("client"), cible("1", "autre-client"))).status).toBe(404);
    expect((await revenir(requete("lecteur"), cible("1"))).status).toBe(403);
    expect((await revenir(requete("preparateur"), cible("1"))).status).toBe(403);
    expect((await revenir(requete("sansvoir"), cible("1"))).status).toBe(403);
    expect((await revenir(requete("sansvoir"), cible("abc"))).status).toBe(403);
    expect((await revenir(requete("client"), cible("abc"))).status).toBe(400);
    expect(simule.appels).toEqual([]);
    expect((await revenir(requete("chef"), cible("1"))).status).toBe(200);
    auNomDuClient();
  });

  it("un refus de l'atelier dit sa raison", async () => {
    const raison = "cette version change des réglages de MEGGA (numéro WhatsApp, modèles Meta, gestion du site, consignes…) : sa mise en service passe par MEGGA";
    simule.refus = { "/versions/1/activer": [403, raison] };
    const r = await revenir(requete("client"), cible("1"));
    expect([r.status, (await r.json()).erreur]).toEqual([403, raison]);
  });
});

describe("déconnecter une application : la route", () => {
  const geste = (qui: string, client = CLIENT, outil = "agenda", origin = "http://localhost") =>
    debrancher(new Request(`http://localhost/api/accueil/${client}/outils/${outil}`, { method: "DELETE", headers: { origin, "x-essai-qui": qui } }), { params: Promise.resolve({ client, outil }) });

  it("au client seul, dans son entreprise, en son nom", async () => {
    expect((await geste("client")).status).toBe(200);
    expect(simule.appels.map((a) => `${a.methode} ${a.chemin}`)).toEqual(["DELETE /outils/agenda/compte"]);
    auNomDuClient();
  });

  it("refusée sans appel à l'atelier : l'équipe MEGGA, une autre entreprise, une autre origine, un outil mal formé", async () => {
    for (const r of [geste("chef"), geste("sansvoir"), geste("client", "autre-client"), geste("client", CLIENT, "agenda", "https://ailleurs.test"), geste("client", CLIENT, "../x")])
      expect((await r).status).toBeGreaterThanOrEqual(400);
    expect(simule.appels).toEqual([]);
  });

  it("un refus de l'atelier dit sa raison", async () => {
    simule.refus = { "/outils/agenda/compte": [404, "outil inconnu"] };
    expect((await geste("client")).status).toBe(404);
  });
});

describe("la règle de l'espace, aussi pour les routes de l'Accueil", () => {
  it("préparer sans voir le client : refusé avant tout appel à l'atelier", async () => {
    const corps = (c: unknown) => new Request("http://localhost/api/accueil/agence-essai", {
      method: "POST", headers: { origin: "http://localhost", "x-essai-qui": "sansvoir" }, body: JSON.stringify(c) });
    const lecture = new Request("http://localhost/api/accueil/agence-essai", { headers: { "x-essai-qui": "sansvoir" } });
    const p = () => ({ params: Promise.resolve({ client: CLIENT }) });
    expect((await lireEtat(lecture, p())).status).toBe(403);
    expect((await lireOutils(lecture, p())).status).toBe(403);
    expect((await essai(corps({ version: 2, message: "x" }), p())).status).toBe(403);
    expect((await activerAccueil(corps({ version: 2 }), p())).status).toBe(403);
    expect((await brancher(corps({}), { params: Promise.resolve({ client: CLIENT, outil: "agenda" }) })).status).toBe(403);
    expect((await extrait(corps({}), { params: Promise.resolve({ client: CLIENT, voix: "EST9Ui6982FZPSi7gCHi" }) })).status).toBe(403);
    expect((await copilotkit(corps({}), p())).status).toBe(404);
    expect(simule.appels).toEqual([]);
    const client = new Request("http://localhost/api/accueil/agence-essai", { headers: { "x-essai-qui": "client" } });
    expect((await lireEtat(client, p())).status).toBe(200);
  });
});

describe("les conversations de l'espace", () => {
  const page = (p?: string) => ConversationsEspace({ params: params(), searchParams: Promise.resolve(p ? { p } : {}) } as never);

  it("au client : les personnes, puis les échanges de celle qu'il ouvre, lus en son nom", async () => {
    const h = html(await page("+41790000001"));
    for (const t of ['href="/accueil/agence-essai/conversations?p=%2B41790000001"', "Avez-vous une table ce soir", "Oui, à 20 h.", T.recu, T.envoye]) expect(h, t).toContain(t);
    expect(lectures()).toEqual(["GET ", "GET /conversations?limite=100", "GET /conversations/%2B41790000001?limite=100"]);
    auNomDuClient();
    // Un échange qui ne s'ouvre pas : rien (personne inconnue) ou la phrase simple (une panne).
    simule.refus = { "/conversations/%2B41790000001?limite=100": [404, "personne inconnue"] };
    expect(html(await page("+41790000001"))).not.toContain(enHtml(T.serviceIndisponible));
    simule.refus = { "/conversations/%2B41790000001?limite=100": [502, "panne"] };
    expect(html(await page("+41790000001"))).toContain(enHtml(T.serviceIndisponible));
    simule.refus = {};
  });

  it("jamais à l'équipe de MEGGA, même superadmin : 404, sans appel à l'atelier", async () => {
    for (const qui of ["chef", "preparateur"]) {
      etat.qui = qui;
      await expect(page(), qui).rejects.toThrow("404");
      await expect(page("+41790000001"), qui).rejects.toThrow("404");
    }
    expect(simule.appels).toEqual([]);
    etat.chemin = "/accueil/agence-essai/alertes";
    const menu = html(RailEspace({ client: CLIENT, entreprise: "x", nom: "Chef", image: null, megga: true }));
    expect(menu).toContain("/accueil/agence-essai/alertes");
    expect(menu).not.toContain("/conversations");
  });

  it("jamais mis en service, hors Cloudflare, une panne, une personne mal formée", async () => {
    simule.fiche = { version_en_service: null };
    expect(html(await page())).toContain(enHtml(T.conversationsAvantService));
    simule.fiche = {};
    simule.refus = { "/conversations?limite=100": [409, "les conversations d'une installation hors Cloudflare ne la quittent jamais"] };
    expect(html(await page())).toContain(enHtml(T.conversationsChezVous));
    simule.refus = { "/conversations?limite=100": [502, "suivi indisponible"] };
    expect(html(await page())).toContain(enHtml(T.serviceIndisponible));
    simule.refus = {};
    simule.appels = [];
    await page("../jetons");
    expect(lectures().filter((l) => l.includes("jetons"))).toEqual([]);
  });
});
