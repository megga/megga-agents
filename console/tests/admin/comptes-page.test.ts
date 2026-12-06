import { cloneElement, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GestesCompte } from "@/app/admin/(espace)/clones/compte";
import PageCompte from "@/app/admin/(espace)/comptes/[id]/page";
import PageComptes from "@/app/admin/(espace)/comptes/page";
import { GestesFicheMembre } from "@/app/admin/(espace)/equipe/gestes";
import { FicheMembre } from "@/app/admin/(espace)/equipe/dossiers";
import VueEnsemble from "@/app/admin/(espace)/page";
import PageJournal from "@/app/admin/(espace)/journal/page";
import { Barres } from "@/components/admin/barres";
import { gestesDuClone, maisonDuCompte } from "@/lib/admin/comptes";
import { noter } from "@/lib/admin/journal";
import { creerRole } from "@/lib/admin/roles";
import { TA } from "@/lib/admin/textes";
import { TS } from "@/lib/admin/textes-securite";
import { compterTour } from "@/lib/admin/usage";
import { creer } from "@/lib/agents";
import { creerTableClone, lier } from "@/lib/clone";
import type { Base } from "@/lib/donnees/base";
import { acces, baseEssai, compte, membre } from "./aides";

// Les comptes depuis que leur écran est fondu (lot D5) : les adresses d'avant mènent au dossier qui tient chaque compte ; les
// gestes d'un membre de l'équipe dans son dossier, ceux d'un titulaire de clone dans sa fiche. Puis le bloc Console de la vue
// d'ensemble et le Journal, appelés comme Next.js les rend (session, base et atelier simulés, un lien est un simple <a>). Sans
// comptes.voir, ni courriel de client ni total ; les gestes seulement là où la bibliothèque les laissera passer.

const etat = vi.hoisted(() => ({ db: undefined as unknown as Base, qui: null as string | null, appels: [] as string[] }));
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
  useRouter: () => ({ refresh: () => {} }),
}));
vi.mock("next/link", async () => {
  const { createElement } = await import("react");
  return { useLinkStatus: () => ({ pending: false }), default: (p: { href: string; className?: string; children?: ReactNode }) => createElement("a", { href: p.href, className: p.className }, p.children) };
});
vi.mock("@/lib/admin/atelier", async (original) => {
  const vrai = await original<typeof import("@/lib/admin/atelier")>();
  return { ...vrai, atelier: { ...vrai.atelier, clients: async () => (etat.appels.push("clients"), { clients: [], porte: true }) } };
});

/** Les composants async du serveur se rendent d'abord ; le reste se dessine en HTML. */
async function resoudre(n: unknown): Promise<unknown> {
  if (Array.isArray(n)) return Promise.all(n.map(resoudre));
  if (!isValidElement(n)) return n;
  const el = n as ReactElement<{ children?: unknown }>;
  if (typeof el.type === "function" && el.type.constructor.name === "AsyncFunction") {
    return resoudre(await (el.type as (p: unknown) => Promise<unknown>)(el.props));
  }
  return el.props.children === undefined ? el : cloneElement(el, { children: await resoudre(el.props.children) } as never);
}
const html = async (n: unknown) => renderToStaticMarkup((await resoudre(n)) as ReactNode);
const enHtml = (t: string) => t.replaceAll("'", "&#x27;");

function elements(n: unknown, type: unknown): ReactElement<Record<string, unknown>>[] {
  if (Array.isArray(n)) return n.flatMap((x) => elements(x, type));
  if (!isValidElement(n)) return [];
  const el = n as ReactElement<Record<string, unknown>>;
  return [...(el.type === type ? [el] : []), ...Object.values(el.props).flatMap((v) => elements(v, type))];
}


const fiche = (id: string) => PageCompte({ params: Promise.resolve({ id }) } as never);
const vue = () => VueEnsemble({ searchParams: Promise.resolve({ jours: "7" }) } as never);

beforeEach(async () => {
  etat.db = await baseEssai();
  etat.appels = [];
  const s = acces({ superadmin: true });
  const clientsSeuls = await creerRole(etat.db, s, { nom: "Clients seuls", droits: ["clients.voir"] });
  const comptesSeuls = await creerRole(etat.db, s, { nom: "Comptes seuls", droits: ["comptes.voir"] });
  await membre(etat.db, { utilisateur: "exploitant", role: "exploitation" });
  await membre(etat.db, { utilisateur: "lecteur", role: "lecture" });
  await membre(etat.db, { utilisateur: "chef", role: "superadmin" });
  await membre(etat.db, { utilisateur: "suiveur", role: clientsSeuls.id });
  await membre(etat.db, { utilisateur: "compteur", role: comptesSeuls.id });
  await membre(etat.db, { utilisateur: "invite", role: "administration", externe: true, perimetre: ["garage-essai"] });
  await compte(etat.db, { id: "c", courriel: "garage@exemple.test", nom: "Garage du Lac" });
  const a = await creer(etat.db, "c", { prenom: "Lou", metier: "garage" });
  await compterTour(etat.db, a.id);
  await compterTour(etat.db, a.id);
  (await etat.db.ecrire("INSERT INTO session (id, \"expiresAt\", token, \"createdAt\", \"updatedAt\", \"ipAddress\", \"userAgent\", \"userId\") VALUES (?, ?, ?, ?, ?, ?, ?, ?)", "s1", new Date(Date.now() + 86_400_000).toISOString(), "jeton-de-session", new Date().toISOString(), new Date().toISOString(),
      "203.0.113.42", "Mozilla/5.0 Essai", "c"));
});

/** Un titulaire de clone : son compte, lié à son identifiant opaque. */
async function titulaireClone() {
  await creerTableClone(etat.db);
  await compte(etat.db, { id: "clone", courriel: "camille@exemple.test", nom: "Camille" });
  await lier(etat.db, "clone", { titulaire: "t_abc123", zone: "europe" });
}

describe("les adresses d'avant des Comptes", () => {
  it("la liste mène aux Clients ; un compte, au dossier qui le tient", async () => {
    await titulaireClone();
    etat.qui = "chef";
    await expect(PageComptes()).rejects.toThrow("redirect:/admin/clients");
    await expect(fiche("invite")).rejects.toThrow("redirect:/admin/clients/garage-essai/acces"); // un externe : l'onglet Accès de son client
    await expect(fiche("exploitant")).rejects.toThrow("redirect:/admin/equipe/membres/exploitant"); // l'équipe : son dossier
    await expect(fiche("clone")).rejects.toThrow("redirect:/admin/clones?id=t_abc123"); // un clone : sa fiche
    await expect(fiche("c")).rejects.toThrow("redirect:/admin/clients"); // sans dossier : les Clients
  });

  it("sans comptes.voir : 404 ; sans le droit du dossier qui le tient, les Clients", async () => {
    await titulaireClone();
    // L'adresse de la liste suit la même règle que celle d'un compte : sans comptes.voir, refusée ; sans clients.voir, la vue d'ensemble.
    etat.qui = "suiveur";
    await expect(PageComptes()).rejects.toThrow("404");
    etat.qui = "compteur";
    await expect(PageComptes()).rejects.toThrow(/^redirect:\/admin$/);
    for (const qui of ["invite", "suiveur"]) {
      etat.qui = qui;
      await expect(fiche("c"), qui).rejects.toThrow("404");
    }
    const lecteur = acces({ droits: ["clients.voir", "comptes.voir"] });
    expect(await maisonDuCompte(etat.db, lecteur, "exploitant")).toBe("/admin/clients"); // sans equipe.gerer
    expect(await maisonDuCompte(etat.db, lecteur, "clone")).toBe("/admin/clients"); // sans clones.voir
    expect(await maisonDuCompte(etat.db, acces({ droits: ["clients.voir", "comptes.voir"], perimetre: ["boulangerie-essai"] }), "invite")).toBe("/admin/clients");
    // Sans clients.voir, ni la liste ni les dossiers des clients : la vue d'ensemble.
    for (const id of ["invite", "exploitant", "c"]) expect(await maisonDuCompte(etat.db, acces({ droits: ["comptes.voir"] }), id), id).toBe("/admin");
  });
});

describe("les gestes d'un compte, dans le dossier qui le tient", () => {
  it("un membre de l'équipe : le « … » de son dossier, à qui en a la main (un superadmin, jamais pour soi)", async () => {
    // Les gestes du compte passent à la fiche (le même « … » que Retirer de l'équipe) : ceux que le membre a la main de faire.
    const menu = async (cible: string) => elements(await FicheMembre({ a: acces({ superadmin: true, utilisateur: "chef" }), id: cible }), GestesFicheMembre).map((e) => ({ props: { c: e.props.compte } })).filter((e) => e.props.c);
    expect((await menu("exploitant"))[0].props.c).toMatchObject({ id: "exploitant", main: true, deuxFacteurs: false });
    expect(await menu("chef")).toEqual([]); // le sien
    expect(await menu("invite")).toEqual([]); // un externe : ses gestes sont dans l'onglet Accès de son client
    // un autre superadmin : seulement retirer sa double authentification, s'il l'a posée
    await membre(etat.db, { utilisateur: "chef2", role: "superadmin" });
    expect(await menu("chef2")).toEqual([]);
    await etat.db.ecrire('UPDATE "user" SET "twoFactorEnabled" = ? WHERE id = ?', true, "chef2");
    expect((await menu("chef2"))[0].props.c).toMatchObject({ main: false, deuxFacteurs: true });
  });

  it("un titulaire de clone : son identifiant opaque pour nom, jamais son nom ni son e-mail", async () => {
    await titulaireClone();
    expect(await gestesDuClone(etat.db, acces({ superadmin: true, utilisateur: "chef" }), "t_abc123")).toEqual({ id: "clone", nom: "t_abc123", suspendu: false, sessions: 0,
      deuxFacteurs: false, main: true });
    expect(await gestesDuClone(etat.db, acces({ superadmin: true, utilisateur: "chef" }), "t_inconnu")).toBeNull();
  });
});

describe("les gestes sur un compte", () => {
  /** Le bouton qui porte ce libellé, tel que le navigateur le reçoit. */
  const bouton = (h: string, texte: string) => new RegExp(`<button[^>]*>${texte}</button>`).exec(h)?.[0] ?? "";

  it("« Suspendre » est inactif tant que le motif est vide ; « Déconnecter partout » ne l'est pas", async () => {
    const h = renderToStaticMarkup(createElement(GestesCompte, { id: "c", nom: "Garage du Lac", suspendu: false, sessions: 1, deuxFacteurs: true }));
    expect(bouton(h, TA.suspendre)).toMatch(/\sdisabled=""/);
    expect(bouton(h, TA.deconnecterPartout)).not.toMatch(/\sdisabled=""/);
    expect(h).toContain(TS.retirerDoubleAuthentification);
  });

  it("un compte suspendu : « Réactiver », actif, sans motif", async () => {
    const h = renderToStaticMarkup(createElement(GestesCompte, { id: "c", nom: "Garage du Lac", suspendu: true, sessions: 0, deuxFacteurs: false }));
    expect(bouton(h, TA.reactiver)).not.toMatch(/\sdisabled=""/);
    expect(h).not.toContain(TA.motif + "<");
    expect(h).not.toContain(TS.retirerDoubleAuthentification);
  });
});

describe("la carte Console de la vue d'ensemble", () => {
  /** Un chiffre de la carte Console, d'après son nom (le chiffre, puis son nom dessous). */
  const chiffre = (h: string, nom: string) => new RegExp(`<b[^>]*>([^<]*)</b><span[^>]*>${nom}</span>`).exec(h)?.[1];
  /** Les barres des messages, jour par jour. */
  const messages = (h: string) => new RegExp(`<ul aria-label="${TA.messages}"[^>]*>(.*?)</ul>`).exec(h)?.[1];

  it("avec comptes.voir : comptes, agents, messages de la période, inscriptions, et les messages jour par jour", async () => {
    etat.qui = "lecteur";
    const h = await html(await vue());
    expect(chiffre(h, TA.comptes)).toBe("7");
    expect(chiffre(h, TA.agents)).toBe("1");
    expect(chiffre(h, TA.messages)).toBe("2");
    expect(h).toContain(`aria-label="${TA.console}"`);
    expect(h).toMatch(/\d+ inscriptions?</);
    // Sept jours (?jours=7) ; aujourd'hui, deux messages, au jour de Zurich comme la page : entre minuit à Zurich et minuit UTC, le jour
    // UTC serait celui de la veille.
    const barres = messages(h) ?? "";
    expect(barres.match(/<li[ >]/g)).toHaveLength(7);
    const aujourdhui = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich" }).format(new Date());
    expect(barres).toContain(TA.jourBarre(TA.jour(aujourdhui), "2"));
  });

  it("comptes.voir sans clients.voir : la période et la carte Console, sans lire l'atelier", async () => {
    etat.qui = "compteur";
    const h = await html(await vue());
    expect(chiffre(h, TA.comptes)).toBe("7");
    expect(h).toContain(`aria-label="${TA.periode}"`);
    expect(etat.appels).toEqual([]);
  });

  it("sans comptes.voir (un membre limité aux clients) : ni carte, ni total, ni barres des messages", async () => {
    etat.qui = "suiveur";
    const h = await html(await vue());
    expect(chiffre(h, TA.comptes)).toBeUndefined();
    expect(chiffre(h, TA.agents)).toBeUndefined();
    expect(h).not.toContain(`aria-label="${TA.console}"`);
    expect(h).not.toMatch(/\d+ inscriptions?</);
    expect(messages(h)).toBeUndefined();
  });
});

describe("le Journal, qui note les gestes sur les comptes", () => {
  it("chaque geste en ligne, rangé par jour ; le plus récent ouvert à côté, avec son détail en clé, valeur", async () => {
    etat.qui = "chef";
    await noter(etat.db, { qui: "chef", courriel: "chef@megga.test", action: "comptes.suspendu", cible: "compte:c", resultat: "ok",
      detail: { motif: "Un motif assez long pour remplir la colonne du détail du journal" } });
    const h = await html(await PageJournal({ searchParams: Promise.resolve({}) } as never));
    expect(h).toContain(`<h1>${TA.journal}</h1>`);
    expect(h).toContain(enHtml(TA.aujourdhui));
    expect(h).toContain(enHtml(TA.actionsJournal["comptes.suspendu"]));
    expect(h).not.toContain(TA.reussi); // le résultat ne se dit que pour un refus (toile, Journal.dc.html)
    expect(h).toContain("Un motif assez long pour remplir la colonne du détail du journal");
    expect(h).toContain('href="/admin/journal?g=1"');
    expect(h).not.toMatch(/[\s"]w-\[340px\]/);
  });

  it("le compte d'un titulaire de clone s'y lit par son titulaire opaque, jamais par son nom ni son e-mail", async () => {
    await titulaireClone();
    etat.qui = "chef";
    await noter(etat.db, { qui: "chef", courriel: "chef@megga.test", action: "comptes.suspendu", cible: "compte:clone", resultat: "ok", detail: { motif: "Essai" } });
    await noter(etat.db, { qui: "chef", courriel: "chef@megga.test", action: "comptes.suspendu", cible: "compte:c", resultat: "ok", detail: { motif: "Essai" } });
    const h = await html(await PageJournal({ searchParams: Promise.resolve({ g: "1" }) } as never));
    expect(h).toContain("t_abc123");
    expect(h).not.toContain("Camille");
    expect(h).not.toContain("camille@exemple.test");
  });

  it("un geste refusé dit sa raison ; le geste de l'adresse (?g=) prend le h1, hors de ce que le membre voit il n'est pas montré", async () => {
    etat.qui = "chef";
    await noter(etat.db, { qui: "chef", courriel: "chef@megga.test", action: "comptes.suspendu", cible: "compte:c", resultat: "refuse 403", detail: null });
    const h = await html(await PageJournal({ searchParams: Promise.resolve({ g: "1" }) } as never));
    expect(h).toContain(TA.refuseCourt);
    expect(h).toContain(enHtml(TA.raisons["403"]));
    expect(h).toMatch(/<h1[^>]*>Suspendre un compte<\/h1>/);
    expect(await html(await PageJournal({ searchParams: Promise.resolve({ g: "99" }) } as never))).not.toMatch(/<h1[^>]*>Suspendre/);
  });
});

describe("les barres", () => {
  it("une barre par jour et par légende, à l'échelle de sa légende, le nombre exact lisible", async () => {
    const h = renderToStaticMarkup(createElement(Barres, {
      jours: [{ jour: "2026-11-17", valeurs: [0, 4] }, { jour: "2026-11-18", valeurs: [2, 8] }],
      legendes: ["Inscriptions", "Messages"],
    }));
    expect(h).toContain("Inscriptions");
    const texte = enHtml(TA.barre(TA.jour("2026-11-18"), 8));
    expect(h).toContain(texte);
    // Le nombre n'est annoncé qu'une fois : le texte caché pour un lecteur d'écran, le title sur un élément aria-hidden.
    expect(h.split(texte)).toHaveLength(3);
    expect(h).toContain(`<span class="sr-only">${texte}</span><span aria-hidden="true" title="${texte}"`);
    expect(h).not.toMatch(/<li[^>]*title=/);
    expect(h).toContain("height:100%");
    expect(h).toContain("height:50%");
    expect(h).not.toMatch(/#[0-9a-f]{3,8}\b|rgb/i);
  });
});
