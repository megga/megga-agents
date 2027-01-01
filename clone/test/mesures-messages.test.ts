/// <reference types="vite/client" />
// Le lot S9 du plan 29 : chaque message d'erreur que le relais lève est classé exprès, pour que l'instance et le relais comptent
// un même appel pareil (commun/mesures.ts). Un message nouveau du relais casse cet essai tant qu'il n'est pas rangé : dans les
// refus, dans les réponses hors forme, ou dans la liste écrite ici des pannes connues. Puis un appel réel par tiers.appeler,
// classé par l'instance comme le relais classe le message reçu.

import { env } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TABLES_CHANGEES } from "../commun/empreinte";
import { MESSAGES_HORS_FORME, MESSAGES_REFUS, NON_CONFIGURE } from "../commun/mesures";
import { accordApplication, type EnvApplications, outilsApplication, verifierCle } from "../relais/src/applications";
import { issueRelais } from "../relais/src/journal";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import * as tiers from "../src/titulaire/tiers";
import { appel, dans, inscrire } from "./c3-outils";

type Json = Record<string, any>;

/** Les sources du relais et celles de commun/, lues telles quelles. */
const RELAIS = import.meta.glob("../relais/src/*.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const COMMUN = import.meta.glob("../commun/*.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

/** Les fichiers de commun/ que le relais importe, directement ou par un autre fichier de commun/. */
function communDuRelais(): Record<string, string> {
  const pris: Record<string, string> = {};
  const file = Object.values(RELAIS);
  while (file.length) {
    const texte = file.pop()!;
    for (const m of texte.matchAll(/from "(?:\.\.\/\.\.\/commun|\.)\/([a-z-]+)"/g)) {
      const chemin = `../commun/${m[1]}.ts`;
      if (COMMUN[chemin] !== undefined && pris[chemin] === undefined) file.push((pris[chemin] = COMMUN[chemin]));
    }
  }
  return pris;
}
const SOURCES = { ...RELAIS, ...communDuRelais() };

/** Les messages tenus par un nom plutôt qu'écrits dans `new Error(…)` : ce que chacun peut valoir. Un nom nouveau casse l'essai. */
const PAR_NOM: Record<string, () => string[]> = {
  NON_CONFIGURE: () => [NON_CONFIGURE],
  TABLES_CHANGEES: () => [TABLES_CHANGEES],
  // relais/src/applications.ts : le message du Worker d'applications rendu tel quel quand il est dans CONNUS (ou un délai).
  m: () => {
    const l = /const CONNUS = \[([^\]]*)\]/.exec(RELAIS["../relais/src/applications.ts"]);
    expect(l, "CONNUS").not.toBeNull();
    return [...l![1].matchAll(/"([^"]*)"/g)].map((x) => x[1]);
  },
};

/** Les pannes connues : l'application, le service qui la joint ou MEGGA ne répondent pas comme il faut. `${}` : une partie variable. */
const PANNES_CONNUES = [
  "application : service indisponible (${})", "application : service indisponible (versions mêlées)", "application : clé de MEGGA refusée",
  "application : échec de la vérification", "application : échec de l'appel", "application : injoignable", "application : service injoignable",
  "serveur d'outils injoignable", "serveur d'outils : connexion illisible",
  "serveur d'outils indisponible (${})", "serveur d'outils indisponible", "serveur d'outils : pas de réponse", "serveur d'outils : demande refusée",
  "Google non disponible (${})", "Google non disponible (délai)", "Google non disponible", "Microsoft non disponible (${})", "Microsoft non disponible (délai)",
  "Microsoft non disponible", "introuvable chez Google (404)", "introuvable chez Microsoft (404)", "déjà fait chez Google (409)", "déjà fait chez Microsoft (409)",
  "demande refusée par Google (${})", "demande refusée par Microsoft (${})", "Google n'a pas confirmé l'événement", "Google n'a pas confirmé la réponse",
  "Google n'a pas confirmé l'envoi", "Gmail n'a pas confirmé l'étiquette", "Microsoft n'a pas confirmé l'événement", "Microsoft n'a pas confirmé le brouillon",
  "Microsoft n'a pas confirmé la pièce jointe", "Microsoft n'a pas confirmé la catégorie", "Microsoft n'a pas confirmé l'archivage",
  // Ils couvrent aussi un 5xx, un quota ou un secret faux chez MEGGA : des pannes.
  "code invalide", "code invalide ou expiré", "accès refusé par Google", "accès refusé par Microsoft",
  // commun/ levé depuis le relais : une table de coupes ou une réponse que MEGGA ne sait pas lire.
  "coupe inconnue", "nombre non fini", "valeur hors du JSON",
  // commun/enveloppe.ts, signer : appelé par une instance, jamais par le relais.
  "secret absent", "enveloppe invalide",
  NON_CONFIGURE,
];

/** L'argument d'un `new Error(` qui commence à `i` : jusqu'à sa parenthèse fermante, les chaînes sautées. */
function argument(texte: string, i: number): string {
  let profondeur = 1;
  let j = i;
  while (j < texte.length && profondeur > 0) {
    const c = texte[j];
    if (c === '"' || c === "'" || c === "`") {
      j++;
      while (j < texte.length && texte[j] !== c) j += texte[j] === "\\" ? 2 : 1;
    } else if (c === "(") profondeur++;
    else if (c === ")") profondeur--;
    j++;
  }
  return texte.slice(i, j - 1);
}

/**
 * Chaque message qu'un `new Error(…)` des sources peut porter : chaque chaîne de son argument (une expression comprise, comme
 * `x ? "…" : "…"`), ses parties variables ramenées à `${}` ; un argument sans chaîne est un nom lu dans PAR_NOM.
 */
function messagesDuRelais(): { messages: string[]; nomsInconnus: string[] } {
  const vus = new Set<string>();
  const nomsInconnus: string[] = [];
  for (const texte of Object.values(SOURCES))
    for (const m of texte.matchAll(/new Error\(/g)) {
      // Les chaînes comparées (`x.name === "TimeoutError" ? …`) décident du message, sans en être un.
      const arg = argument(texte, m.index! + m[0].length).replace(/[!=]==\s*(["'`])(?:(?!\1)[^\\]|\\.)*\1/g, "");
      const chaines = [...arg.matchAll(/(["`])((?:(?!\1)[^\\]|\\.)*)\1/g)].map((x) => x[2].replace(/\$\{[^}]*\}/g, "${}"));
      if (chaines.length) for (const c of chaines) vus.add(c);
      else if (PAR_NOM[arg.trim()]) for (const c of PAR_NOM[arg.trim()]()) vus.add(c);
      else nomsInconnus.push(arg.trim());
    }
  return { messages: [...vus].sort(), nomsInconnus };
}

afterEach(async () => {
  await env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify({ defaut: true }) });
});

describe("les messages du relais, classés exprès", () => {
  it("chaque message levé par le relais est un délai, la table changée, un refus, une réponse hors forme ou une panne connue", () => {
    const { messages, nomsInconnus } = messagesDuRelais();
    expect(nomsInconnus).toEqual([]);
    expect(Object.keys(SOURCES)).toEqual(expect.arrayContaining(["../commun/coupes.ts", "../commun/empreinte.ts"]));
    expect(messages.length).toBeGreaterThan(40);
    // Les trois chemins vus : une expression, un nom de CONNUS, un message de commun/.
    expect(messages).toEqual(expect.arrayContaining(["application : service injoignable", "application : injoignable", "coupe inconnue"]));
    const nonRanges = messages.filter(
      (m) => !m.startsWith("incertain") && m !== TABLES_CHANGEES && !MESSAGES_REFUS.includes(m) && !MESSAGES_HORS_FORME.includes(m) && !PANNES_CONNUES.includes(m),
    );
    expect(nonRanges).toEqual([]);
    // Chaque liste ne nomme que des messages distincts : un message n'est jamais à la fois un refus et une panne.
    for (const m of PANNES_CONNUES) expect(MESSAGES_REFUS.includes(m) || MESSAGES_HORS_FORME.includes(m), m).toBe(false);
    for (const m of PANNES_CONNUES.filter((x) => !x.includes("${}"))) expect(issueRelais(new Error(m)), m).toBe("erreur_application");
  });

  it("un secret ou une liaison manquant dans le relais : une panne, jamais l'application fermée d'un refus", () => {
    expect(MESSAGES_REFUS).not.toContain(NON_CONFIGURE);
    expect(issueRelais(new Error(NON_CONFIGURE))).toBe("erreur_application");
    const sources = Object.values(RELAIS).join("\n");
    expect(sources).not.toContain('new Error("application : fermée")');
  });
});

describe("un secret ou une liaison retirés du relais : une trace, même hors d'un appel d'outil", () => {
  it("une ligne « non-configure » avec le lieu seul, puis la panne", async () => {
    const lignes: string[] = [];
    const espion = vi.spyOn(console, "log").mockImplementation((x: unknown) => void lignes.push(String(x)));
    const sans = {} as EnvApplications;
    const leve = async (p: Promise<unknown>) => p.then(() => "passe", (x: Error) => x.message);
    try {
      expect(await leve(outilsApplication(sans, { application: "notion" }))).toBe(NON_CONFIGURE);
      expect(await leve(verifierCle(sans, { application: "notion", cle: { accessToken: "ntn_cle-essai-notion" } }))).toBe(NON_CONFIGURE);
      expect(await leve(accordApplication(sans, { application: "wordpress", adresse: "https://blog.exemple-client.ch", etat: "e".repeat(32) }))).toBe(NON_CONFIGURE);
    } finally {
      espion.mockRestore();
    }
    const traces = lignes.map((l) => JSON.parse(l) as Json).filter((l) => l.relais === "non-configure");
    expect(traces).toEqual([
      { relais: "non-configure", lieu: "outilsApplication" },
      { relais: "non-configure", lieu: "verifierCle" },
      { relais: "non-configure", lieu: "accordApplication" },
    ]);
    // Le lieu seul : ni l'application, ni la clé.
    expect(lignes.join()).not.toContain("ntn_cle-essai-notion");
  });
});

describe("un appel réel, classé par l'instance comme par le relais", () => {
  /** Invoice Ninja, branché avec la clé canari du faux éditeur (test/faux-modeles.js, comme essais-attaque-26.test.ts). */
  async function brancheNinja(courriel: string) {
    const t = await inscrire(courriel);
    const r = await appel("/applications/cle", t.jeton, { application: "invoiceninja", cle: { base_url: "https://canari.exemple-client.ch", access_token: "Qz7Kp2Wm9Xc4Rt8Ln3Vb6Hj" } });
    expect(r.statut, JSON.stringify(r.corps)).toBe(201);
    return t;
  }
  /** L'appel par tiers.appeler, le relais réel ou, avec `leve`, un relais dont l'appel d'application lève ce message. */
  const appelNinja = (titulaire: string, leve?: string, methode = "appelerApplication") =>
    dans(titulaire, async (m) => {
      const v = m as unknown as VraiMagasin;
      const vrai = v.env.RELAIS as unknown as Json;
      const relais = leve
        ? new Proxy(vrai, { get: (c, k) => (k === methode ? async () => Promise.reject(new Error(leve)) : (...a: unknown[]) => (c[k as string] as (...a: unknown[]) => unknown)(...a)) })
        : vrai;
      const e = { ...(v.env as unknown as Json), RELAIS: relais };
      const p = new Proxy(v, { get: (c, k) => (k === "env" ? e : Reflect.get(c, k)) });
      try {
        await tiers.appeler(p, "t_k-invoiceninja__find_clients", { search: "essai" });
        return { ok: true } as Json;
      } catch (x) {
        return { message: (x as Error).message, instance: tiers.issueDAppel(x) } as Json;
      }
    });

  it("le relais réel : une réponse, puis l'éditeur sans réponse (un délai), puis la clé retirée (un refus)", async () => {
    const { titulaire } = await brancheNinja("s9-messages-ninja@exemple.fr");
    expect(await appelNinja(titulaire)).toEqual({ ok: true });
    await env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify({ panne: true }) });
    expect(await appelNinja(titulaire)).toMatchObject({ instance: "delai" });
    await env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify({ defaut: true }) });
    await env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify({ retiree: true }) });
    expect(await appelNinja(titulaire)).toMatchObject({ instance: "refus" });
  });

  it("chaque message que le relais lèverait, passé par tiers.appeler : l'instance le classe comme le relais", async () => {
    const messages = [
      "application : service indisponible (503)", "application : échec de l'appel", "application : clé de MEGGA refusée", NON_CONFIGURE,
      "application : réponse non coupée", "réponse du serveur trop grande", "demande invalide", "application : accès refusé", "application : connexion refusée",
      "application : compte introuvable", "outil tiers inconnu", "incertain : l'application n'a pas répondu", TABLES_CHANGEES,
    ];
    const issues: Record<string, string> = {};
    for (const [i, message] of messages.entries()) {
      const { titulaire } = await brancheNinja(`s9-messages-${i}@exemple.fr`);
      const r = await appelNinja(titulaire, message);
      expect(r.ok, message).toBeUndefined();
      // Le message levé par le relais simulé arrive tel quel, ou repris par l'instance (une table changée, un serveur à rebrancher).
      expect(r.message, message).not.toMatch(/RPC|bind/);
      issues[message] = r.instance;
      expect(r.instance, `${message} → ${r.message}`).toBe(issueRelais(new Error(message)));
    }
    expect(issues[NON_CONFIGURE]).toBe("erreur_application");
    expect(issues["application : accès refusé"]).toBe("refus");
    expect(issues["réponse du serveur trop grande"]).toBe("hors_forme");
    expect(issues[TABLES_CHANGEES]).toBe("gestes_changes");
  });

  it("une panne pendant la relecture de la liste d'outils, avant l'appel : une panne, pas un refus", async () => {
    const { titulaire } = await brancheNinja("s9-messages-liste@exemple.fr");
    expect(await appelNinja(titulaire, "application : service indisponible (503)", "outilsApplication")).toMatchObject({ instance: "erreur_application" });
  });
});
