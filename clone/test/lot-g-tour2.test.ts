// Le lot G après ses deux nouvelles relectures : un « Oui » qui n'écrase jamais un choix, un mail déjà tenté jamais dit annulé,
// l'arrêt relu jusqu'à l'écriture de la réponse, la carte d'une question abandonnée après son choix, l'arrêt avant toute
// tranche de l'usage, un document lu qui retire la question, la demande en cours sans ses champs internes, et la carte d'une
// nouvelle question ouverte dès qu'elle paraît.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { OUTILS_AGENT } from "../src/titulaire/agents";
import { CHERCHER_DOCUMENTS } from "../src/titulaire/documents";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { executerTache } from "../src/titulaire/moteur";
import { OUTILS_CLONE } from "../src/titulaire/outils";
import * as reprise from "../src/titulaire/reprise";
import { appel, dans, inscrire, journal, jouer, viderJournaux } from "./c3-outils";
import { dejaFait } from "./deja-fait";
import { pdf } from "./documents-fichiers";

type Json = Record<string, any>;
type Instance = { m: VraiMagasin; arreterTache(t: string): Promise<unknown>; tacheEnCours(): Promise<unknown> };

const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
const JULIE = { a: "julie@exemple.fr", sujet: "Devis", corps: "Bonjour Julie, voici le devis." };
const PAUL = { a: "paul (at) ailleurs.fr", sujet: "Relance", corps: "Bonjour Paul." };
const Q1 = { question: "Quel devis envoyer ?", options: ["Le devis de mars", "Le devis d'avril"] };
const Q2 = { question: "Quelle date ?", options: ["Lundi", "Mardi", "Jeudi"] };
const choix = (q: unknown = Q1) => ["demander_choix", q];

const lignes = (titulaire: string, requete: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(requete, ...p));
const instance = async <T>(titulaire: string, f: (o: Instance) => Promise<T>) => runInDurableObject(await instanceDe(env, titulaire, "europe"), (o) => f(o as unknown as Instance));
const racine = async (titulaire: string) => (await lignes(titulaire, "SELECT id FROM taches WHERE trace = id OR trace IS NULL ORDER BY cree_le DESC LIMIT 1"))[0].id as string;
const choisir = (jeton: string, tache: unknown, option: unknown, rang: unknown) => appel("/taches/choisir", jeton, { tache, option, rang });
const arreter = (jeton: string, tache: unknown) => appel("/taches/arreter", jeton, { tache });
const cartesChoix = async (jeton: string, tache: string) =>
  ((await appel("/conversation", jeton)).corps as Json[]).flatMap((e) => e.cartes ?? []).filter((c: Json) => c.genre === "choix" && c.tache === tache);
const requetes = async () => (await journal()).filter((x) => (x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions")) && (JSON.parse(x.corps).tools ?? []).length > 0);
const offerte = async () => (await requetes()).map((x) => (JSON.parse(x.corps).tools as Json[]).some((o) => (o.name ?? o.function?.name) === "demander_choix"));
const attendDe = (titulaire: string, tache: string) =>
  instance(titulaire, async (o) => {
    const [l] = o.m.sql<{ attend_c: string; etat: string }>("SELECT attend_c, etat FROM reprises WHERE tache = ?", tache);
    return { etat: l.etat, attend: JSON.parse(await o.m.d(l.attend_c, `reprises:attend:${tache}`)) as Json };
  });

/** Un titulaire dont le clone envoie seul un mail à Julie (Gmail en écriture, autonomie « agir », envois ouverts par MEGGA). */
async function envoisSeuls(courriel: string) {
  const t = await inscrire(courriel);
  await dejaFait(t.titulaire);
  const u = new URL((await appel("/comptes/lien", t.jeton, { service: "gmail" })).corps.url);
  await appel("/comptes/retour", t.jeton, { code: "code-gmail", etat: u.searchParams.get("state") });
  const e = new URL((await appel("/comptes/lien", t.jeton, { service: "gmail", ecriture: true })).corps.url);
  expect((await appel("/comptes/retour", t.jeton, { code: "code-ecriture", etat: e.searchParams.get("state") })).statut).toBe(200);
  expect((await appel("/autonomie", t.jeton, { domaine: "mails", genre: "envoyer", niveau: "agir" }, "PUT")).statut).toBe(200);
  await dans(t.titulaire, async (m) => m.sql("INSERT INTO reglages (cle, valeur) VALUES ('envois_autonomes', '1') ON CONFLICT(cle) DO UPDATE SET valeur = '1'"));
  return t;
}

/** Le chiffrement ou le déchiffrement de l'instance, détourné le temps de `f` : `quand` voit chaque contexte, avant. */
async function detourner<T>(titulaire: string, sens: "c" | "d", quand: (o: Instance, contexte: string) => Promise<void>, f: () => Promise<T>): Promise<T> {
  await instance(titulaire, async (o) => {
    const vraie = o.m[sens].bind(o.m);
    (o.m as unknown as Record<string, unknown>)[`_${sens}`] = vraie;
    o.m[sens] = async (t: string, k: string) => {
      await quand(o, k);
      return vraie(t, k);
    };
  });
  try {
    return await f();
  } finally {
    await instance(titulaire, async (o) => {
      o.m[sens] = (o.m as unknown as Record<string, typeof o.m.c>)[`_${sens}`];
    });
  }
}

beforeEach(async () => {
  await viderJournaux();
});

describe("1. un « Oui » pendant qu'un choix est accepté", () => {
  it("n'écrase pas le choix : la reprise part avec le résultat de la question", async () => {
    const { jeton, titulaire } = await inscrire("g3-oui-choix@exemple.fr");
    const r = (await appel("/messages", jeton, { texte: suite([["envoyer_mail", PAUL], choix(), "FIN"]) })).corps as Json;
    const item = r.actions[0].aValider as number;
    const tache = await racine(titulaire);
    let dedans = false;
    await detourner(
      titulaire,
      "d",
      async (o, k) => {
        // Le choix arrive pendant que apresDecision déchiffre la reprise (hors de la file).
        if (!k.startsWith("reprises:attend:") || dedans) return;
        dedans = true;
        expect(await reprise.choisir(o.m, tache, 0, 1)).toEqual({ ok: true });
      },
      () => instance(titulaire, (o) => reprise.apresDecision(o.m, tache, { item, episode: 4242 })),
    );
    expect(dedans).toBe(true);
    const { etat, attend } = await attendDe(titulaire, tache);
    expect(etat).toBe("prete");
    expect(attend.question.choix).toBe(1);
    await viderJournaux();
    await jouer(titulaire, "reprise");
    const dernier = JSON.parse((await requetes())[0].corps).messages.at(-1).content as Json[];
    expect(dernier[0]).toMatchObject({ type: "tool_result", content: '{"choice":1}' });
  });
});

describe("2. un mail déjà tenté n'est jamais dit annulé", () => {
  it("l'arrêt ne l'annule pas et ne le compte pas : il suit son cours", async () => {
    const { jeton, titulaire } = await envoisSeuls("g3-deja-tente@exemple.fr");
    await appel("/messages", jeton, { texte: suite([["envoyer_mail", JULIE], ["envoyer_mail", PAUL]]) });
    const tache = await racine(titulaire);
    // Un premier essai dont la réponse s'est perdue (ou relancerPerdus) : essais > 0.
    await lignes(titulaire, "UPDATE sorties SET essais = 1");
    expect((await arreter(jeton, tache)).corps).toEqual({ etat: "abandonnee", annules: 0 });
    const [s] = await lignes(titulaire, "SELECT etat, entree_c FROM sorties");
    expect(s.etat).toBe("en_attente");
    expect(s.entree_c).not.toBeNull();
  });
});

describe("3. l'arrêt en fin de demande", () => {
  it("après la reprise figée, pendant la lecture des cartes : la reprise est abandonnée", async () => {
    const { jeton, titulaire } = await inscrire("g3-apres-figer@exemple.fr");
    let reponse: unknown;
    const r = await detourner(
      titulaire,
      "d",
      async (o, k) => {
        if (k === "echanges:choix" && reponse === undefined && o.m.enCours) reponse = await o.arreterTache(o.m.enCours.tache);
      },
      () => appel("/messages", jeton, { texte: suite([choix(), "FIN"]) }),
    );
    expect(r.statut).toBe(200);
    expect(reponse).toEqual({ etat: "arretee", annules: 0 });
    const tache = await racine(titulaire);
    expect(await lignes(titulaire, "SELECT etat FROM reprises")).toEqual([{ etat: "abandonnee" }]);
    expect(await lignes(titulaire, "SELECT etat, fil_c FROM taches")).toEqual([{ etat: "arretee", fil_c: null }]);
    expect((await choisir(jeton, tache, 1, 0)).statut).toBe(409);
  });

  it("pareil pour une demande directe à un agent", async () => {
    const { jeton, titulaire } = await inscrire("g3-apres-figer-agent@exemple.fr");
    expect((await appel("/agents", jeton, { prenom: "Margaux", specialite: { catalogue: "finance-bookkeeper-controller" }, outils: [...OUTILS_AGENT] })).statut).toBe(201);
    let reponse: unknown;
    await detourner(
      titulaire,
      "d",
      async (o, k) => {
        if (k === "echanges:choix" && reponse === undefined && o.m.enCours) reponse = await o.arreterTache(o.m.enCours.tache);
      },
      () => appel("/agents/2/messages", jeton, { texte: suite([choix(), "FIN"]) }),
    );
    expect(reponse).toEqual({ etat: "arretee", annules: 0 });
    expect(await lignes(titulaire, "SELECT etat FROM reprises")).toEqual([{ etat: "abandonnee" }]);
  });

  it("pendant l'écriture de la réponse : la carte d'arrêt la remplace, le mail annulé n'est pas annoncé", async () => {
    const { jeton, titulaire } = await envoisSeuls("g3-pendant-garder@exemple.fr");
    let reponse: unknown;
    const r = await detourner(
      titulaire,
      "c",
      async (o, k) => {
        if (k === "echanges:texte" && reponse === undefined && o.m.enCours) reponse = await o.arreterTache(o.m.enCours.tache);
      },
      () => appel("/messages", jeton, { texte: suite([["envoyer_mail", JULIE]]) }),
    );
    expect(reponse).toEqual({ etat: "arretee", annules: 1 });
    const tache = await racine(titulaire);
    expect(r.corps.arretee).toBe(true);
    expect(r.corps.reponse).toBe("");
    expect(r.corps.cartes).toEqual([{ genre: "arret", tache, faites: 0, attente: 0, incertaines: 0, annules: 1 }]);
    const conversation = (await appel("/conversation", jeton)).corps as Json[];
    expect(conversation.some((e) => e.texte === "Fini.")).toBe(false);
    expect(conversation.flatMap((e) => e.cartes ?? []).map((c: Json) => c.genre)).toEqual(["arret"]);
    expect(await lignes(titulaire, "SELECT etat FROM sorties")).toEqual([{ etat: "annule" }]);
  });
});

describe("4. la carte d'une question choisie, puis abandonnée", () => {
  it("se lit « close », jamais « choisie » : le choix n'est jamais parti", async () => {
    const { jeton, titulaire } = await inscrire("g3-choisie-abandonnee@exemple.fr");
    await appel("/messages", jeton, { texte: suite([choix(), "FIN"]) });
    const tache = await racine(titulaire);
    expect((await choisir(jeton, tache, 2, 0)).statut).toBe(200);
    // Le clone mis en pause avant que la reprise ne parte : elle est abandonnée.
    await lignes(titulaire, "INSERT INTO reglages (cle, valeur) VALUES ('pause', '1') ON CONFLICT(cle) DO UPDATE SET valeur = '1'");
    await jouer(titulaire, "reprise");
    expect(await lignes(titulaire, "SELECT etat FROM reprises")).toEqual([{ etat: "abandonnee" }]);
    expect(await cartesChoix(jeton, tache)).toEqual([{ genre: "choix", tache, rang: 0, ...Q1, etat: "close" }]);
  });
});

describe("5. l'arrêt avant toute tranche de l'usage", () => {
  it("un abonné à l'usage sans crédits : rien n'est acheté, la demande est dite arrêtée", async () => {
    const { titulaire } = await inscrire("g3-usage@exemple.fr");
    const id = crypto.randomUUID();
    const r = await instance(titulaire, async (o) => {
      const m = o.m as unknown as VraiMagasin & { env: Record<string, unknown> };
      const vrai = m.env;
      m.env = new Proxy(vrai, { get: (x, k) => ({ PAIEMENT: "test", STRIPE_CLE: "rk_test_g3", PAIEMENT_TEST_TITULAIRES: titulaire } as Record<string | symbol, unknown>)[k] ?? x[k as string] });
      try {
        m.poser("abo_mode", "test");
        m.poser("abo_etat", "actif");
        m.poser("abo_offre", "pro");
        m.poser("abo_paye", 1);
        m.poser("abo_client", "cus_g3");
        m.poser("usage_actif", 1);
        const j = m.jauge();
        m.poser("credits_utilises", j.utilises + j.reste);
        // L'arrêt noté avant que la tâche ne commence.
        m.enCours = { debut: Date.now(), tache: id, agent: 1, genre: "demande", arret: true };
        return await executerTache(m, { id, origine: "titulaire", gamme: "standard", cout: 1, systeme: "personal AI clone", outils: OUTILS_CLONE, nouveaux: [{ role: "titulaire", blocs: [{ type: "texte", texte: "Bonjour." }] }] });
      } finally {
        m.enCours = undefined;
        m.env = vrai;
      }
    });
    expect(r).toMatchObject({ arretee: true, credits: 0, actions: [] });
    expect(r.attente).toBeUndefined();
    expect((await journal()).filter((x) => x.hote?.includes("stripe"))).toEqual([]);
    expect(await lignes(titulaire, "SELECT cle, valeur FROM reglages WHERE cle IN ('usage_credits', 'usage_montant') AND valeur NOT IN ('', '0')")).toEqual([]);
    expect(await lignes(titulaire, "SELECT etat FROM taches WHERE id = ?", id)).toEqual([{ etat: "arretee" }]);
  });
});

describe("6. un document lu retire la question", () => {
  it("n'est plus offerte après chercher_documents ; appelée quand même, elle est refusée", async () => {
    const { jeton, titulaire } = await inscrire("g3-document@exemple.fr");
    const d = await SELF.fetch("https://clone.megga.ai/agents/1/documents", {
      method: "POST",
      headers: { authorization: `Bearer ${jeton}`, "content-type": "application/pdf", "x-nom": encodeURIComponent("Contrat.pdf") },
      body: pdf(["Contrat fournisseur Samarcande", "Le fournisseur Samarcande livre chaque lundi."]),
    });
    expect(d.status).toBe(201);
    await viderJournaux();
    const r = (await appel("/messages", jeton, { texte: suite([[CHERCHER_DOCUMENTS, { requete: "contrat fournisseur" }], choix(), "FIN"]) })).corps as Json;
    expect(r.actions.map((a: Json) => [a.outil, a.decision])).toEqual([
      [CHERCHER_DOCUMENTS, "lu"],
      ["demander_choix", "refuser"],
    ]);
    expect((await offerte()).slice(0, 2)).toEqual([true, false]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM reprises")).toEqual([{ n: 0 }]);
  });
});

describe("7. la demande en cours", () => {
  it("ne rend ni l'arrêt noté ni les envois annulés", async () => {
    const { titulaire } = await inscrire("g3-en-cours@exemple.fr");
    const t = await instance(titulaire, async (o) => {
      o.m.enCours = { debut: Date.now(), tache: "t-g3", agent: 2, genre: "routine", arret: true, annules: 3 };
      try {
        return await o.tacheEnCours();
      } finally {
        o.m.enCours = undefined;
      }
    });
    expect(t).toEqual({ depuis: expect.any(Number), tache: "t-g3", agent: 2, genre: "routine" });
  });
});

describe("la carte d'une nouvelle question posée par une reprise", () => {
  it("se lit ouverte dès qu'elle est écrite dans la conversation", async () => {
    const { jeton, titulaire } = await inscrire("g3-carte-ouverte@exemple.fr");
    await appel("/messages", jeton, { texte: suite([choix(), choix(Q2), "FIN"]) });
    const tache = await racine(titulaire);
    expect((await choisir(jeton, tache, 1, 0)).statut).toBe(200);
    let vue: unknown;
    await detourner(
      titulaire,
      "c",
      async (o, k) => {
        // La réponse de la reprise s'écrit, avec la carte de la seconde question.
        if (k === "echanges:texte" && vue === undefined) vue = await reprise.etatQuestion(o.m, tache, 1);
      },
      () => jouer(titulaire, "reprise"),
    );
    expect(vue).toEqual({ etat: "attend" });
  });
});
