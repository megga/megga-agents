import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CarteBrouillon } from "@/app/clone/(logiciel)/a-valider/brouillons";
import { MailRecu } from "@/app/clone/(logiciel)/apprendre/partie";
import { GET as lireBrouillons, POST as brouillons } from "@/app/api/clone/brouillons/route";
import { GET as lireJeu, POST as jeu } from "@/app/api/clone/jeu/route";
import { GET as lireQuestions, POST as questions } from "@/app/api/clone/questions/route";
import { GET as lireSources, POST as sources } from "@/app/api/clone/sources/route";
import { oublierSessions } from "@/lib/clone";
import { expediteur, tourJeu } from "@/lib/clone-accueil";
import { TC } from "@/lib/textes-clone";

// Mes sources, les brouillons du premier service et les questions (lot C3.4) : des routes qui parlent à la porte au nom du
// titulaire seul, depuis la console seule, avec des gestes connus. La porte est simulée.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
vi.mock("@/lib/clone-session", () => ({
  titulaireDe: async () => (etat.titulaire ? { utilisateur: "u1", lien: { titulaire: etat.titulaire, zone: "europe" } } : null),
}));

const porte = {
  appels: [] as { methode: string; chemin: string; corps?: unknown }[],
  sessions: [] as unknown[],
  statut: 200,
  reponse: {} as unknown,
  /** Un statut pour une route seulement (la relecture qui suit un geste, par exemple). */
  statuts: {} as Record<string, number>,
};

beforeEach(() => {
  oublierSessions();
  etat.titulaire = "t_essai";
  porte.appels.length = 0;
  porte.sessions.length = 0;
  porte.statut = 200;
  porte.reponse = {};
  porte.statuts = {};
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.ai");
  vi.stubEnv("APP_URL", "https://app.megga.ai");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const u = new URL(url);
      if (u.pathname === "/interne/session") {
        porte.sessions.push(JSON.parse(String(init.body)));
        return Response.json({ jeton: "session-porte" });
      }
      porte.appels.push({ methode: init.method ?? "GET", chemin: u.pathname, corps: init.body ? JSON.parse(String(init.body)) : undefined });
      return Response.json(porte.reponse, { status: porte.statuts[u.pathname] ?? porte.statut });
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const lu = (chemin: string) => new Request(`https://app.megga.ai${chemin}`);
const ecrit = (chemin: string, corps: unknown, origine = "https://app.megga.ai") =>
  new Request(`https://app.megga.ai${chemin}`, { method: "POST", headers: { "content-type": "application/json", origin: origine }, body: JSON.stringify(corps) });

describe("les routes des sources, des brouillons et des questions", () => {
  it("au titulaire de la session seul, et une écriture seulement depuis la console", async () => {
    etat.titulaire = null;
    for (const r of [await lireSources(lu("/api/clone/sources")), await lireBrouillons(lu("/api/clone/brouillons")), await lireQuestions(lu("/api/clone/questions"))]) expect(r.status).toBe(401);
    etat.titulaire = "t_essai";
    expect((await sources(ecrit("/api/clone/sources", { geste: "lire", genre: "gmail_envoyes", mois: 12 }, "https://pirate.example"))).status).toBe(403);
    expect((await brouillons(ecrit("/api/clone/brouillons", { geste: "preparer" }, "https://pirate.example"))).status).toBe(403);
    expect((await questions(ecrit("/api/clone/questions", { id: 1, oui: true }, "https://pirate.example"))).status).toBe(403);
    // Avec la bonne origine mais sans session : refusé, sans appel.
    etat.titulaire = null;
    expect((await sources(ecrit("/api/clone/sources", { geste: "lire", genre: "gmail_envoyes", mois: 12 }))).status).toBe(401);
    expect(porte.appels).toEqual([]);
    // Une lecture se fait avec la session du titulaire de la console, et de lui seul.
    etat.titulaire = "t_essai";
    porte.reponse = [];
    await lireQuestions(lu("/api/clone/questions"));
    expect(porte.sessions).toEqual([expect.objectContaining({ titulaire: "t_essai" })]);
  });

  it("une source : lire sur une période connue, arrêter, effacer ; rien d'autre ; un geste fait reste fait", async () => {
    porte.reponse = { sources: [], appris: {} };
    const r = await sources(ecrit("/api/clone/sources", { geste: "lire", genre: "gmail_envoyes", mois: 12 }));
    expect(r.status).toBe(200);
    expect(porte.appels).toEqual([
      { methode: "PUT", chemin: "/sources", corps: { genre: "gmail_envoyes", mois: 12 } },
      { methode: "GET", chemin: "/ingestion", corps: undefined },
    ]);
    porte.appels.length = 0;
    expect((await sources(ecrit("/api/clone/sources", { geste: "arreter", genre: "agenda" }))).status).toBe(200);
    expect((await sources(ecrit("/api/clone/sources", { geste: "effacer", genre: "gmail_recus" }))).status).toBe(200);
    expect(porte.appels.filter((a) => a.chemin === "/sources/arreter").map((a) => a.corps)).toEqual([
      { genre: "agenda", effacer: false },
      { genre: "gmail_recus", effacer: true },
    ]);
    // La relecture en panne après un geste réussi : le geste n'est pas dit en échec.
    porte.statuts = { "/ingestion": 500 };
    const apres = await sources(ecrit("/api/clone/sources", { geste: "arreter", genre: "agenda" }));
    expect(apres.status).toBe(200);
    expect(await apres.json()).toEqual({ ok: true });
    // Le geste lui-même en panne : 503 ; refusé : 400 ; jamais le texte de la porte.
    porte.statuts = { "/sources/arreter": 500 };
    expect((await sources(ecrit("/api/clone/sources", { geste: "arreter", genre: "agenda" }))).status).toBe(503);
    porte.statuts = { "/sources/arreter": 400 };
    porte.reponse = { erreur: "source introuvable" };
    const refus = await sources(ecrit("/api/clone/sources", { geste: "arreter", genre: "agenda" }));
    expect([refus.status, await refus.json()]).toEqual([400, { erreur: TC.erreurGenerale }]);
    porte.appels.length = 0;
    for (const c of [{ geste: "lire", genre: "gmail_envoyes", mois: 7 }, { geste: "lire", genre: "drive", mois: 12 }, { geste: "vider", genre: "agenda" }, null])
      expect((await sources(ecrit("/api/clone/sources", c))).status).toBe(400);
    expect(porte.appels).toEqual([]);
  });

  it("un brouillon : préparer, garder avec sa correction, écarter ; jamais un autre geste", async () => {
    // Seulement le nombre et une raison connue : rien d'autre de la porte ne passe.
    porte.reponse = { prepares: 2, raison: "<b>inconnue</b>", autre: "x" };
    expect(await (await brouillons(ecrit("/api/clone/brouillons", { geste: "preparer" }))).json()).toEqual({ prepares: 2 });
    expect(porte.appels[0]).toMatchObject({ methode: "POST", chemin: "/brouillons" });
    porte.appels.length = 0;
    porte.reponse = { ok: true };
    await brouillons(ecrit("/api/clone/brouillons", { geste: "garde", id: 3, texte: "  Salut Julie  " }));
    await brouillons(ecrit("/api/clone/brouillons", { geste: "ecarte", id: 4, texte: "ignoré" }));
    expect(porte.appels).toEqual([
      { methode: "POST", chemin: "/brouillons/3", corps: { etat: "garde", texte: "Salut Julie" } },
      { methode: "POST", chemin: "/brouillons/4", corps: { etat: "ecarte" } },
    ]);
    expect((await brouillons(ecrit("/api/clone/brouillons", { geste: "envoyer", id: 3 }))).status).toBe(400);
    expect((await brouillons(ecrit("/api/clone/brouillons", { geste: "garde", id: -1 }))).status).toBe(400);
    porte.statut = 400;
    porte.reponse = { erreur: "valeur invalide : un secret n'est jamais retenu" };
    expect(await (await brouillons(ecrit("/api/clone/brouillons", { geste: "garde", id: 3, texte: "mdp" }))).json()).toEqual({ erreur: TC.erreurSecret });
    porte.reponse = { erreur: "brouillon introuvable" };
    expect(await (await brouillons(ecrit("/api/clone/brouillons", { geste: "garde", id: 3 }))).json()).toEqual({ erreur: TC.erreurGenerale });
    porte.statut = 500;
    expect((await brouillons(ecrit("/api/clone/brouillons", { geste: "ecarte", id: 3 }))).status).toBe(503);
  });

  it("une question : oui ou non, rien d'autre", async () => {
    porte.reponse = { ok: true };
    await questions(ecrit("/api/clone/questions", { id: 5, oui: false }));
    expect(porte.appels).toEqual([{ methode: "POST", chemin: "/questions/repondre", corps: { id: 5, oui: false } }]);
    for (const c of [{ id: 5, oui: "oui" }, { id: 0, oui: true }, { id: 1.5, oui: false }, {}])
      expect((await questions(ecrit("/api/clone/questions", c))).status).toBe(400);
    expect(porte.appels).toHaveLength(1);
  });

  it("le jeu : commencer, préparer un tour, répondre a ou b ; rien d'autre de la porte ne passe", async () => {
    etat.titulaire = null;
    expect((await lireJeu(lu("/api/clone/jeu"))).status).toBe(401);
    etat.titulaire = "t_essai";
    expect((await jeu(ecrit("/api/clone/jeu", { geste: "commencer" }, "https://pirate.example"))).status).toBe(403);
    porte.reponse = { tours: 5, raison: "<script>", x: 1 };
    expect(await (await jeu(ecrit("/api/clone/jeu", { geste: "commencer" }))).json()).toEqual({ tours: 5 });
    // Le tour, champ par champ : jamais la bonne réponse, même si la porte l'envoyait.
    porte.reponse = { tour: { id: 3, numero: 2, de: "paul@x.fr", nom: "Paul", sujet: "Devis", recu: "?", a: "x", b: "y", vrai: "a" } };
    expect(await (await jeu(ecrit("/api/clone/jeu", { geste: "tour" }))).json()).toEqual({ tour: { id: 3, numero: 2, de: "paul@x.fr", nom: "Paul", sujet: "Devis", recu: "?", a: "x", b: "y" } });
    porte.reponse = { juste: true, vrai: "b", finie: false, texte: "secret" };
    expect(await (await jeu(ecrit("/api/clone/jeu", { geste: "repondre", tour: 3, choix: "b", remarque: "  trop long  " }))).json()).toEqual({ juste: true, vrai: "b", finie: false });
    porte.reponse = { partie: { tours: 1, trompes: 0, finie: false, total: 5, vrai: "a" }, tour: { id: 4, a: "x", b: "y", vrai: "b" }, historique: [{ le: "2026-11-23", tours: 5, trompes: 2, x: 1 }] };
    expect(await (await lireJeu(lu("/api/clone/jeu"))).json()).toEqual({
      partie: { tours: 1, trompes: 0, finie: false, total: 5 },
      tour: { id: 4, numero: 1, de: "", sujet: "", recu: "", a: "x", b: "y" },
      historique: [{ le: "2026-11-23", tours: 5, trompes: 2 }],
    });
    porte.appels.splice(-1);
    expect(porte.appels.map((a) => [a.chemin, a.corps])).toEqual([
      ["/jeu", {}],
      ["/jeu/tour", {}],
      ["/jeu/repondre", { tour: 3, choix: "b", remarque: "trop long" }],
    ]);
    for (const c of [{ geste: "repondre", tour: 3, choix: "c" }, { geste: "repondre", tour: 0, choix: "a" }, { geste: "tricher" }, null])
      expect((await jeu(ecrit("/api/clone/jeu", c))).status).toBe(400);
    // Un tour déjà répondu : 409, l'écran relit ; une remarque avec un secret : son message.
    porte.statut = 400;
    porte.reponse = { erreur: "tour introuvable" };
    expect((await jeu(ecrit("/api/clone/jeu", { geste: "repondre", tour: 3, choix: "a" }))).status).toBe(409);
    porte.reponse = { erreur: "valeur invalide : un secret n'est jamais retenu" };
    expect(await (await jeu(ecrit("/api/clone/jeu", { geste: "repondre", tour: 3, choix: "a", remarque: "mdp" }))).json()).toEqual({ erreur: TC.erreurSecret });
  });
});

describe("l'expéditeur d'un brouillon et d'un tour du jeu", () => {
  const brouillon = { id: 1, sujet: "Votre compte", texte: "Bonjour,", etat: "propose" as const, lien: null };
  type Lu = { de: string; nom?: string | null };
  const carte = (x: Lu) => renderToStaticMarkup(createElement(CarteBrouillon, { brouillon: { ...brouillon, ...x }, relire: async () => {} }));
  // Le tour, relu champ par champ par la route.
  const tour = (x: Lu) => renderToStaticMarkup(createElement(MailRecu, { tour: tourJeu({ id: 1, sujet: "Votre compte", recu: "Bonjour,", ...x })! }));
  const ligne = (html: string) => html.match(/<span class="([^"]*)" data-testid="expediteur"[^>]*>([^<]*)</);

  it.each([
    ["le nom confirmé", { de: "julie@x.fr", nom: "Julie Martin" }, "Julie Martin"],
    ["sinon l'adresse", { de: "julie@x.fr", nom: null }, "julie@x.fr"],
    ["rien, quand l'adresse ne se lit pas", { de: "", nom: null }, ""],
    ["rien d'un clone d'avant, dont « de » est l'en-tête écrit par l'expéditeur", { de: "Votre banque <x@pirate.example>" }, ""],
  ])("%s", (_cas, x, vu) => {
    expect(expediteur(x)).toBe(vu);
    for (const html of [carte(x), tour(x)]) {
      expect(html).toContain("Votre compte");
      expect(ligne(html)?.[2]).toBe(vu || undefined);
    }
  });

  it("une adresse longue passe à la ligne : elle se lit entière", () => {
    for (const html of [carte({ de: "julie@x.fr", nom: null }), tour({ de: "julie@x.fr", nom: null })]) {
      const classes = ligne(html)![1].split(" ");
      expect(classes).toContain("[overflow-wrap:anywhere]");
      expect(classes.filter((c) => /^(truncate|overflow-|whitespace-nowrap|line-clamp)/.test(c))).toEqual([]);
    }
  });

  it("un nom d'une autre forme ne se montre pas", () => {
    expect(tourJeu({ id: 1, de: "julie@x.fr", nom: { x: 1 } })).not.toHaveProperty("nom");
  });
});
