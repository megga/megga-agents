import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as lireEtat } from "@/app/api/clone/pause/route";
import { PUT as poserEtat } from "@/app/api/clone/agents/[id]/etat/route";
import { AvisPause, LignePause } from "@/app/clone/(logiciel)/pause";
import { oublierSessions } from "@/lib/clone";
import { bandeauDe, enPauseDansLaBarre, type EtatPause, pauseDe } from "@/lib/clone-pause";
import { TC } from "@/lib/textes-clone";

// La pause du clone par son titulaire, et la coupure par MEGGA qu'il ne lève pas : l'état relu, la route qui le rend, la ligne
// des Réglages, qui dit ce que la pause change, le bandeau et la barre. La porte est simulée ; les clics : clone-clics.test.ts.

const etat = vi.hoisted(() => ({ titulaire: "t_essai" as string | null }));
vi.mock("@/lib/clone-session", () => ({ titulaireDe: async () => (etat.titulaire ? { utilisateur: "u1", lien: { titulaire: etat.titulaire, zone: "europe" } } : null) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("next/server", () => ({ connection: async () => {} }));

const porte = { appels: [] as { methode: string; chemin: string; corps?: unknown }[], statut: 200, reponse: {} as unknown };
beforeEach(() => {
  oublierSessions();
  etat.titulaire = "t_essai";
  porte.appels.length = 0;
  porte.statut = 200;
  porte.reponse = { pause: false, coupe: false };
  vi.stubEnv("CLONE_URL", "http://porte.test");
  vi.stubEnv("CLONE_JETON", "jeton-de-la-console-des-essais-32-caracteres-au-moins");
  vi.stubEnv("BETTER_AUTH_URL", "https://console.megga.ai");
  vi.stubEnv("APP_URL", "https://app.megga.ai");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const u = new URL(url);
      if (u.pathname === "/interne/session") return Response.json({ jeton: "session-porte" });
      porte.appels.push({ methode: init.method ?? "GET", chemin: u.pathname, corps: init.body ? JSON.parse(String(init.body)) : undefined });
      return Response.json(porte.reponse, { status: porte.statut });
    }),
  );
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const REPRENDRE = `>${TC.pause.reprendre}</button>`;
const METTRE = `>${TC.pause.mettre}</button>`;

describe("l'état relu", () => {
  it("dit la coupure avant la pause : la porte met aussi en pause un clone coupé", () => {
    expect(pauseDe({ pause: false, coupe: false })).toBe("marche");
    expect(pauseDe({ pause: true, coupe: false })).toBe("pause");
    expect(pauseDe({ pause: true, coupe: true })).toBe("megga");
    expect(pauseDe({ pause: false, coupe: true })).toBe("megga");
  });

  it("ne dit rien d'une réponse d'une autre forme, jamais « en marche »", () => {
    for (const v of [null, undefined, [], "x", {}, { pause: false }, { coupe: false }, { pause: 0, coupe: false }, { pause: true, coupe: "non" }]) expect(pauseDe(v), JSON.stringify(v)).toBeNull();
  });
});

describe("api/clone/pause", () => {
  const lire = () => lireEtat(new Request("https://app.megga.ai/api/clone/pause"));

  it("rend l'état, et rien d'autre de la porte", async () => {
    porte.reponse = { pause: true, coupe: true, credits: { reste: 3 }, motif: "secret" };
    const r = await lire();
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual({ etat: "megga" });
    expect(porte.appels).toEqual([{ methode: "GET", chemin: "/moi", corps: undefined }]);
  });

  it("refuse sans session (401), dit la panne (503) et une réponse illisible (502)", async () => {
    etat.titulaire = null;
    expect((await lire()).status).toBe(401);
    expect(porte.appels).toHaveLength(0);
    etat.titulaire = "t_essai";
    porte.reponse = { pause: "oui" };
    expect((await lire()).status).toBe(502);
    porte.statut = 500;
    porte.reponse = { erreur: "détail interne" };
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await lire();
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ erreur: TC.erreurGenerale });
  });

  it("une reprise pendant la coupure est refusée, et se dit comme telle (409)", async () => {
    porte.statut = 409;
    porte.reponse = { erreur: "clone coupé par MEGGA : relance impossible", champ: "pause" };
    const requete = new Request("https://app.megga.ai/api/clone/agents/1/etat", {
      method: "PUT",
      headers: { "content-type": "application/json", origin: "https://app.megga.ai" },
      body: JSON.stringify({ pause: false }),
    });
    const r = await poserEtat(requete, { params: Promise.resolve({ id: "1" }) });
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ erreur: TC.cloneCoupe, champ: "pause" });
  });
});

describe("la ligne des Réglages", () => {
  const ligne = (initial: EtatPause | null) => renderToStaticMarkup(createElement(LignePause, { initial })).replaceAll("&#x27;", "'");

  it("en marche : « Mettre en pause » ; en pause : « Reprendre » ; jamais les deux", () => {
    expect(ligne("marche")).toContain(METTRE);
    expect(ligne("marche")).not.toContain(REPRENDRE);
    expect(ligne("pause")).toContain(REPRENDRE);
    expect(ligne("pause")).not.toContain(METTRE);
    expect(ligne("pause")).toContain(TC.pause.etats.pause);
  });

  it("arrêté par MEGGA : dit par qui, sans aucun geste, seulement le chemin de l'aide", () => {
    const l = ligne("megga");
    expect(l).toContain(TC.pause.etats.megga);
    expect(l).not.toContain("<button");
    expect(l).toContain('href="/clone/reglages/aide"');
    // Ce que fait une pause du titulaire ne s'y lit pas : rien ne se met en pause d'ici.
    expect(l).not.toContain("Ce qui est perdu");
  });

  it("pas lu : le dit, et ne propose pas de reprendre", () => {
    expect(ligne(null)).toContain(TC.pause.inconnu);
    expect(ligne(null)).not.toContain(REPRENDRE);
  });
});

describe("ce que la pause change, sur la ligne", () => {
  // Écrit ici, et pas relu de textes-clone.ts : chaque phrase est une promesse sur ce que fait le moteur. En changer une demande
  // de relire autonomie.ts, mains.ts, arret.ts, routines.ts, reprise.ts, question.ts et validation.ts.
  const DIT = [
    "Ce qui s'arrête",
    "Les e-mails, les routines, l'usage de vos applications connectées et toute autre action, de votre clone comme de vos agents. Vous pouvez écarter une action à valider, mais ni la valider, ni répondre à une question à choix.",
    "Ce qui est perdu",
    "La demande en cours, une demande prête à reprendre, les e-mails qui devaient partir pendant la pause et les routines manquées. Une action à valider expire à sa date, une question à choix au bout de 48 heures.",
    "Ce qui continue",
    "Votre clone et vos agents répondent à vos messages, avec vos crédits. Vos e-mails et votre agenda sont encore lus, et votre clone apprend de ce que vous lui donnez. Votre abonnement court toujours.",
  ];

  it("ce qui s'arrête, ce qui est perdu, ce qui continue : lisible avant le geste comme en pause", () => {
    for (const e of ["marche", "pause", null] as const) {
      const h = renderToStaticMarkup(createElement(LignePause, { initial: e })).replaceAll("&#x27;", "'");
      expect(DIT.map((t) => h.indexOf(t)).every((x, i, l) => x > (i ? l[i - 1] : 0)), String(e)).toBe(true);
    }
  });

  it("le bouton « Mettre en pause » y renvoie, pour qui ne voit pas l'écran", () => {
    const h = renderToStaticMarkup(createElement(LignePause, { initial: "marche" }));
    const id = h.match(/<button[^>]*aria-describedby="([^"]+)"/)?.[1];
    expect(id && h.includes(`<div id="${id}"`)).toBe(true);
  });

  it("une question à choix expire bien au bout du délai annoncé", () => {
    // Lu dans le texte du moteur : importer question.ts ferait entrer tout le Worker dans les types de la console.
    expect(readFileSync(join(__dirname, "../../clone/src/titulaire/question.ts"), "utf8")).toContain("export const QUESTION_MS = 48 * 3600 * 1000;");
  });
});

describe("la barre", () => {
  const clone = (pause: boolean) => [{ id: 1, pause }, { id: 2, pause: true }];

  it("dit « En pause » avec le bandeau, la coupure générale comprise", () => {
    // La coupure générale n'est pas dans la liste des agents : seul l'état du clone la porte.
    expect(enPauseDansLaBarre("megga", clone(false))).toBe(true);
    expect(enPauseDansLaBarre("pause", clone(false))).toBe(true);
    // L'état lu fait foi sur une liste plus ancienne.
    expect(enPauseDansLaBarre("marche", clone(true))).toBe(false);
  });

  it("l'état pas lu : la pause que porte la liste, celle du clone et pas d'un agent", () => {
    expect(enPauseDansLaBarre(null, clone(true))).toBe(true);
    expect(enPauseDansLaBarre(null, clone(false))).toBe(false);
    expect(enPauseDansLaBarre(null, null)).toBe(false);
  });
});

describe("le bandeau des conversations", () => {
  it("un seul, dans l'ordre : MEGGA, l'argent qui fait attendre, la pause, l'argent qui prévient", () => {
    const attend = { attend: true };
    const previent = { attend: false };
    expect(bandeauDe("megga", attend)).toBe("megga");
    expect(bandeauDe("pause", attend)).toBe("argent");
    expect(bandeauDe("pause", previent)).toBe("pause");
    expect(bandeauDe("marche", previent)).toBe("argent");
    expect(bandeauDe("marche", null)).toBeNull();
    // L'état pas lu ne dit rien, et ne cache pas l'argent.
    expect(bandeauDe(null, null)).toBeNull();
    expect(bandeauDe(null, attend)).toBe("argent");
  });

  it("en pause : « Reprendre » ; arrêté par MEGGA : aucun geste de reprise", () => {
    const avis = (e: "pause" | "megga") => renderToStaticMarkup(createElement(AvisPause, { etat: e }));
    expect(avis("pause")).toContain(REPRENDRE);
    expect(avis("pause")).toContain(TC.pause.avis.pause);
    expect(avis("megga")).not.toContain("<button");
    expect(avis("megga")).toContain(TC.pause.avis.megga);
  });
});
