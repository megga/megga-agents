/// <reference types="vite/client" />
// Le lot S9 du plan 29 : chaque message d'erreur que le relais lève est classé exprès, pour que l'instance et le relais comptent
// un même appel pareil (commun/mesures.ts). Un message nouveau du relais casse cet essai tant qu'il n'est pas rangé : dans les
// refus, dans les réponses hors forme, ou dans la liste écrite ici des pannes connues. Puis un appel réel par tiers.appeler,
// classé par l'instance comme le relais classe le message reçu.

import { env } from "cloudflare:test";
import { afterEach, describe, expect, it } from "vitest";
import { TABLES_CHANGEES } from "../commun/empreinte";
import { MESSAGES_HORS_FORME, MESSAGES_REFUS, NON_CONFIGURE } from "../commun/mesures";
import { issueRelais } from "../relais/src/journal";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import * as tiers from "../src/titulaire/tiers";
import { appel, dans, inscrire } from "./c3-outils";

type Json = Record<string, any>;

/** Les sources du relais, lues telles quelles. */
const SOURCES = import.meta.glob("../relais/src/*.ts", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

/** Les pannes connues : l'application, le service qui la joint ou MEGGA ne répondent pas comme il faut. `${}` : une partie variable. */
const PANNES_CONNUES = [
  "application : service indisponible (${})", "application : service indisponible (versions mêlées)", "application : clé de MEGGA refusée",
  "application : échec de la vérification", "application : échec de l'appel", "serveur d'outils injoignable", "serveur d'outils : connexion illisible",
  "serveur d'outils indisponible (${})", "serveur d'outils indisponible", "serveur d'outils : pas de réponse", "serveur d'outils : demande refusée",
  "Google non disponible (${})", "Google non disponible (délai)", "Google non disponible", "Microsoft non disponible (${})", "Microsoft non disponible (délai)",
  "Microsoft non disponible", "introuvable chez Google (404)", "introuvable chez Microsoft (404)", "déjà fait chez Google (409)", "déjà fait chez Microsoft (409)",
  "demande refusée par Google (${})", "demande refusée par Microsoft (${})", "Google n'a pas confirmé l'événement", "Google n'a pas confirmé la réponse",
  "Google n'a pas confirmé l'envoi", "Gmail n'a pas confirmé l'étiquette", "Microsoft n'a pas confirmé l'événement", "Microsoft n'a pas confirmé le brouillon",
  "Microsoft n'a pas confirmé la pièce jointe", "Microsoft n'a pas confirmé la catégorie", "Microsoft n'a pas confirmé l'archivage",
];

/** Chaque message littéral d'un `throw new Error(…)` des sources du relais, ses parties variables ramenées à `${}`. */
function messagesDuRelais(): string[] {
  const vus = new Set<string>();
  for (const texte of Object.values(SOURCES))
    for (const m of texte.matchAll(/new Error\((["`])((?:(?!\1)[^\\]|\\.)*)\1/g)) vus.add(m[2].replace(/\$\{[^}]*\}/g, "${}"));
  return [...vus].sort();
}

afterEach(async () => {
  await env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify({ defaut: true }) });
});

describe("les messages du relais, classés exprès", () => {
  it("chaque message levé par le relais est un délai, la table changée, un refus, une réponse hors forme ou une panne connue", () => {
    const messages = messagesDuRelais();
    expect(Object.keys(SOURCES).length).toBeGreaterThan(5);
    expect(messages.length).toBeGreaterThan(40);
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
    const sources = Object.values(SOURCES).join("\n");
    expect(sources).not.toContain('new Error("application : fermée")');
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
