// Le lot G après ses deux relectures : l'arrêt relu de l'annonce de la demande jusqu'à sa reprise figée, jamais croisé avec
// un envoi en route ; une question désignée par son rang ; la reprise d'un choix qui dit aussi l'issue des propositions ; les
// points de contrôle d'avant « À valider », d'avant une lecture tierce et de la sortie de boucle.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { OUTILS_AGENT } from "../src/titulaire/agents";
import { cartesLues } from "../src/titulaire/lectures";
import { annuler, oublierTexte } from "../src/titulaire/mains";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { executerTache } from "../src/titulaire/moteur";
import { OUTILS_CLONE } from "../src/titulaire/outils";
import { carteGardee } from "../src/titulaire/question";
import * as reprise from "../src/titulaire/reprise";
import { appel, dans, inscrire, journal, jouer, viderJournaux } from "./c3-outils";
import { dejaFait } from "./deja-fait";

type Json = Record<string, any>;
type Instance = { m: VraiMagasin; arreterTache(t: string): Promise<unknown>; message(t: string, c: string): Promise<unknown> };

const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
const JULIE = { a: "julie@exemple.fr", sujet: "Devis", corps: "Bonjour Julie, voici le devis." };
const PAUL = { a: "paul (at) ailleurs.fr", sujet: "Relance", corps: "Bonjour Paul." };
const Q1 = { question: "Quel devis envoyer ?", options: ["Le devis de mars", "Le devis d'avril"] };
const Q2 = { question: "Quelle date ?", options: ["Lundi", "Mardi", "Jeudi"] };
const choix = (q: unknown = Q1) => ["demander_choix", q];
const COMPTABLE = "finance-bookkeeper-controller";

const lignes = (titulaire: string, requete: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(requete, ...p));
const utilises = async (titulaire: string) => Number((await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'credits_utilises'"))[0]?.valeur ?? 0);
/** Dans l'instance même : son magasin et ses méthodes (l'arrêt, un message), sans passer par la porte. */
const instance = async <T>(titulaire: string, f: (o: Instance) => Promise<T>) => runInDurableObject(await instanceDe(env, titulaire, "europe"), (o) => f(o as unknown as Instance));
const requetes = async () => (await journal()).filter((x) => (x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions")) && (JSON.parse(x.corps).tools ?? []).length > 0);
const offerte = async () => (await requetes()).map((x) => (JSON.parse(x.corps).tools as Json[]).some((o) => (o.name ?? o.function?.name) === "demander_choix"));
const racine = async (titulaire: string) => (await lignes(titulaire, "SELECT id FROM taches WHERE trace = id OR trace IS NULL ORDER BY cree_le DESC LIMIT 1"))[0].id as string;
const choisir = (jeton: string, tache: unknown, option: unknown, rang: unknown) => appel("/taches/choisir", jeton, { tache, option, rang });
const cartesChoix = async (jeton: string, tache: string, agent?: number) =>
  ((await appel(agent ? `/agents/${agent}/conversation` : "/conversation", jeton)).corps as Json[]).flatMap((e) => e.cartes ?? []).filter((c: Json) => c.genre === "choix" && c.tache === tache);
const arreter = (jeton: string, tache: unknown) => appel("/taches/arreter", jeton, { tache });

const retenue = async (corps: Json) => (await (await env.FAUX.fetch("https://x/__retenue", { method: "POST", body: JSON.stringify(corps) })).json()) as { retenues: number };
const relacher = () => retenue({ mot: null });
async function attendreRetenue(): Promise<void> {
  for (let i = 0; i < 1000; i++) {
    if (((await (await env.FAUX.fetch("https://x/__retenue")).json()) as { retenues: number }).retenues >= 1) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("aucune requête retenue");
}
function lancer(jeton: string, texte: string): Promise<{ statut: number; corps: Json }> {
  return SELF.fetch("https://clone.megga.ai/messages", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${jeton}` },
    body: JSON.stringify({ texte }),
  }).then(async (r) => ({ statut: r.status, corps: (await r.json()) as Json }));
}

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

/** Le chiffrement de l'instance, détourné le temps d'une demande : `quand` voit chaque contexte chiffré, avant le chiffrement. */
async function pendantChiffrement<T>(titulaire: string, quand: (o: Instance, contexte: string) => Promise<void>, f: () => Promise<T>): Promise<T> {
  await instance(titulaire, async (o) => {
    const c = o.m.c.bind(o.m);
    (o.m as unknown as { _c: typeof c })._c = c;
    o.m.c = async (t: string, k: string) => {
      await quand(o, k);
      return c(t, k);
    };
  });
  try {
    return await f();
  } finally {
    await instance(titulaire, async (o) => {
      o.m.c = (o.m as unknown as { _c: typeof o.m.c })._c;
    });
  }
}

beforeEach(async () => {
  await relacher();
  await viderJournaux();
});

describe("1. l'arrêt et un envoi en route", () => {
  it("un mail que l'alarme envoie déjà n'est pas dit annulé par l'arrêt d'une demande figée", async () => {
    const { jeton, titulaire } = await envoisSeuls("g2-envoi-en-route@exemple.fr");
    await appel("/messages", jeton, { texte: suite([["envoyer_mail", JULIE], ["envoyer_mail", PAUL]]) });
    const tache = await racine(titulaire);
    expect(await lignes(titulaire, "SELECT etat FROM reprises")).toEqual([{ etat: "attend" }]);
    await retenue({ mot: null, envoi: true, remettre: true });
    const jeu = jouer(titulaire, "envoi");
    await attendreRetenue();
    // Le mail est chez Gmail : l'arrêt ne peut plus l'annuler, et ne le compte pas.
    expect((await arreter(jeton, tache)).corps).toEqual({ etat: "abandonnee", annules: 0 });
    await relacher();
    await jeu;
    expect(await lignes(titulaire, "SELECT etat FROM sorties")).toEqual([{ etat: "parti" }]);
  });

  it("la carte ne compte que les envois que l'arrêt a annulés, jamais ceux que le titulaire avait annulés", async () => {
    const { jeton, titulaire } = await envoisSeuls("g2-bilan@exemple.fr");
    await retenue({ mots: ["zz-g2-bilan", "tool_result"], remettre: true });
    const p = lancer(jeton, suite([["envoyer_mail", JULIE], ["chercher_mails", { requete: "zz-g2-bilan" }]]));
    await attendreRetenue();
    // Le titulaire annule lui-même son mail pendant que la demande tourne.
    await instance(titulaire, async (o) => {
      const [s] = o.m.sql<{ episode: number }>("SELECT episode FROM sorties");
      expect(annuler(o.m, s.episode)).toBe(true);
      await oublierTexte(o.m, s.episode);
    });
    const tache = (await lignes(titulaire, "SELECT id FROM taches"))[0].id as string;
    expect((await arreter(jeton, tache)).corps).toEqual({ etat: "arretee", annules: 0 });
    await relacher();
    const r = await p;
    expect(r.corps.cartes).toEqual([{ genre: "arret", tache, faites: 0, attente: 0, incertaines: 0, annules: 0 }]);
  });
});

describe("2. l'arrêt de l'annonce à la fin", () => {
  it("demandé avant que la ligne de la tâche n'existe : la route répond « arretee », la boucle ne fait aucun tour", async () => {
    const { jeton, titulaire } = await inscrire("g2-avant-ligne@exemple.fr");
    const avant = await utilises(titulaire);
    const id = crypto.randomUUID();
    await instance(titulaire, async (o) => {
      o.m.enCours = { debut: Date.now(), tache: id, agent: 1, genre: "demande" };
    });
    expect((await arreter(jeton, id)).corps).toEqual({ etat: "arretee", annules: 0 });
    const r = await instance(titulaire, async (o) => {
      try {
        return await executerTache(o.m, { id, origine: "titulaire", gamme: "standard", cout: 1, systeme: "personal AI clone", outils: OUTILS_CLONE, nouveaux: [{ role: "titulaire", blocs: [{ type: "texte", texte: "Bonjour." }] }] });
      } finally {
        o.m.enCours = undefined;
      }
    });
    expect(r).toMatchObject({ arretee: true, credits: 0, actions: [] });
    expect(await requetes()).toHaveLength(0);
    expect(await utilises(titulaire)).toBe(avant);
    const [t] = await lignes(titulaire, "SELECT etat, arret_le FROM taches WHERE id = ?", id);
    expect(t.etat).toBe("arretee");
    expect(t.arret_le).toBeGreaterThan(0);
  });

  it("demandé après la boucle, avant la reprise figée : « arretee », rien n'est figé", async () => {
    const { jeton, titulaire } = await inscrire("g2-apres-boucle@exemple.fr");
    let reponse: unknown;
    const r = await pendantChiffrement(
      titulaire,
      async (o, k) => {
        // La demande est gardée dans la conversation (après sa boucle) : l'arrêt tombe là.
        if (k === "echanges:texte" && reponse === undefined) reponse = await o.arreterTache(o.m.sql<{ id: string }>("SELECT id FROM taches ORDER BY cree_le DESC LIMIT 1")[0].id);
      },
      () => appel("/messages", jeton, { texte: suite([["envoyer_mail", PAUL]]) }),
    );
    expect(r.statut).toBe(200);
    expect(reponse).toEqual({ etat: "arretee", annules: 0 });
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM reprises WHERE etat IN ('attend', 'prete')")).toEqual([{ n: 0 }]);
    expect(await lignes(titulaire, "SELECT etat, fil_c FROM taches")).toEqual([{ etat: "arretee", fil_c: null }]);
  });

  it("une reprise abandonnée pendant qu'elle se prépare ne part pas", async () => {
    const { jeton, titulaire } = await inscrire("g2-preparer@exemple.fr");
    const r = (await appel("/messages", jeton, { texte: suite([["envoyer_mail", PAUL], "FIN"]) })).corps as Json;
    expect((await appel(`/a-valider/${r.actions[0].aValider}`, jeton, { decision: "oui" })).statut).toBe(200);
    const tache = await racine(titulaire);
    const p = await instance(titulaire, async (o) => {
      const d = o.m.d.bind(o.m);
      o.m.d = async (t: string, k: string) => {
        // Pendant le déchiffrement de son état : abandonnée (un arrêt hors de la file).
        if (k.startsWith("reprises:etat:")) reprise.abandonner(o.m, tache, "arret");
        return d(t, k);
      };
      try {
        return await reprise.preparer(o.m, tache);
      } finally {
        o.m.d = d;
      }
    });
    expect(p).toBeNull();
    expect(await lignes(titulaire, "SELECT etat FROM reprises")).toEqual([{ etat: "abandonnee" }]);
  });
});

describe("3, 10. deux questions de la même demande", () => {
  it("chaque carte a son rang : l'ancienne se lit « choisie », ne répond jamais à la suivante", async () => {
    const { jeton, titulaire } = await inscrire("g2-deux-questions@exemple.fr");
    await appel("/messages", jeton, { texte: suite([choix(), choix(Q2), "FIN"]) });
    const tache = await racine(titulaire);
    expect((await choisir(jeton, tache, 2, 0)).statut).toBe(200);
    await jouer(titulaire, "reprise");
    expect(await cartesChoix(jeton, tache)).toEqual([
      { genre: "choix", tache, rang: 0, ...Q1, etat: "choisie", choisie: 2 },
      { genre: "choix", tache, rang: 1, ...Q2, etat: "attend" },
    ]);
    // Un clic sur l'ancienne carte : refusé, la seconde question attend toujours.
    expect((await choisir(jeton, tache, 2, 0)).statut).toBe(409);
    expect(await lignes(titulaire, "SELECT etat FROM reprises")).toEqual([{ etat: "attend" }]);
  });

  it("une question posée pendant une reprise reste dans le fil : un message écrit à sa place la voit", async () => {
    const { jeton, titulaire } = await inscrire("g2-question-fil@exemple.fr");
    await appel("/messages", jeton, { texte: suite([choix(), choix(Q2), "FIN"]) });
    expect((await choisir(jeton, await racine(titulaire), 2, 0)).statut).toBe(200);
    await jouer(titulaire, "reprise");
    await viderJournaux();
    await appel("/messages", jeton, { texte: "Ni l'un ni l'autre." });
    expect((await requetes())[0].corps).toContain("(Question: Quelle date ? 1. Lundi 2. Mardi 3. Jeudi)");
  });

  it("la seconde se choisit par son rang", async () => {
    const { jeton, titulaire } = await inscrire("g2-rang@exemple.fr");
    await appel("/messages", jeton, { texte: suite([choix(), choix(Q2), "FIN"]) });
    const tache = await racine(titulaire);
    expect((await choisir(jeton, tache, 1, 0)).statut).toBe(200);
    await jouer(titulaire, "reprise");
    expect((await choisir(jeton, tache, 3, 1)).statut).toBe(200);
    await jouer(titulaire, "reprise");
    expect((await cartesChoix(jeton, tache)).map((c) => [c.rang, c.etat, c.choisie])).toEqual([
      [0, "choisie", 1],
      [1, "choisie", 3],
    ]);
    expect((await choisir(jeton, tache, 1, "0")).statut).toBe(400);
  });

  it("une question qui ne peut pas reprendre (sans fil) se lit close, jamais ouverte ni choisie", async () => {
    const { titulaire } = await inscrire("g2-sans-fil@exemple.fr");
    const lues = await instance(titulaire, async (o) => {
      const m = o.m;
      const tache = "sans-fil-g2";
      m.sql("INSERT INTO taches (id, origine, gamme, etat, credits, cree_le, trace) VALUES (?, 'titulaire', 'standard', 'finie', 0, ?, ?)", tache, Date.now(), tache);
      // Une première question, choisie ; la reprise qui l'a suivie est faite.
      const attend = { items: [], services: [], question: { rang: 0, appel: "a1", autres: [], n: 2, choix: 2 } };
      m.sql(
        "INSERT INTO reprises (tache, attend_c, etat_c, etat, declencheur, nombre, cree_le, expire_le) VALUES (?, ?, ?, 'faite', 'question', 1, ?, ?)",
        tache, await m.c(JSON.stringify(attend), `reprises:attend:${tache}`), await m.c("{}", `reprises:etat:${tache}`), Date.now(), Date.now() + 3600_000,
      );
      // La seconde, posée pendant cette reprise : son fil n'est pas gardé, elle n'est pas figée.
      const r = { reponse: "", actions: [], credits: 0, etat: { tours: 1, depense: 0, ouverts: [] as string[], maison: false }, question: { appel: "a2", autres: [] as string[], ...Q2 } };
      expect(await reprise.figer(m, { tache, demande: "x", r, faites: 0, cartes: [] })).toBe(false);
      return cartesLues(m, [await carteGardee(m, tache, Q2)]);
    });
    expect(lues).toEqual([{ genre: "choix", tache: "sans-fil-g2", rang: 1, ...Q2, etat: "close" }]);
  });
});

describe("4. un « Oui » ou un « Non » pendant qu'une question attend", () => {
  it("le message de la reprise dit l'issue des propositions décidées, après le résultat de l'outil", async () => {
    const { jeton, titulaire } = await inscrire("g2-issue@exemple.fr");
    const r = (await appel("/messages", jeton, { texte: suite([["envoyer_mail", PAUL], choix(), "FIN"]) })).corps as Json;
    const item = r.actions[0].aValider as number;
    const tache = await racine(titulaire);
    expect((await appel(`/a-valider/${item}`, jeton, { decision: "non" })).statut).toBe(200);
    // La question attend toujours son choix.
    expect(await lignes(titulaire, "SELECT etat FROM reprises")).toEqual([{ etat: "attend" }]);
    expect((await choisir(jeton, tache, 1, 0)).statut).toBe(200);
    await viderJournaux();
    await jouer(titulaire, "reprise");
    const dernier = JSON.parse((await requetes())[0].corps).messages.at(-1).content as Json[];
    expect(dernier[0]).toMatchObject({ type: "tool_result", content: '{"choice":1}' });
    expect(dernier.at(-1)!.type).toBe("text");
    expect(dernier.at(-1)!.text).toContain(`MEGGA: the user decided on the actions of this request waiting in their approval queue. Item ${item}: declined by the user, not done.`);
  });

  it("une connexion faite pendant qu'une question attend est notée, et dite à la reprise", async () => {
    const { jeton, titulaire } = await inscrire("g2-connexion@exemple.fr");
    await appel("/messages", jeton, { texte: suite([choix(), "FIN"]) });
    const tache = await racine(titulaire);
    // La question attendait aussi l'application « essai », branchée depuis.
    await instance(titulaire, async (o) => {
      const [l] = o.m.sql<{ attend_c: string }>("SELECT attend_c FROM reprises WHERE tache = ?", tache);
      const a = JSON.parse(await o.m.d(l.attend_c, `reprises:attend:${tache}`));
      o.m.sql("UPDATE reprises SET attend_c = ? WHERE tache = ?", await o.m.c(JSON.stringify({ ...a, services: ["essai"] }), `reprises:attend:${tache}`), tache);
    });
    expect((await appel("/outils", jeton, { id: "essai" })).corps).toEqual({ outils: 4 });
    expect(await lignes(titulaire, "SELECT etat FROM reprises")).toEqual([{ etat: "attend" }]);
    expect((await choisir(jeton, tache, 2, 0)).statut).toBe(200);
    await viderJournaux();
    await jouer(titulaire, "reprise");
    const dernier = JSON.parse((await requetes())[0].corps).messages.at(-1).content as Json[];
    expect(dernier.at(-1)!.text).toContain("The user has now connected: essai.");
  });
});

describe("5. fermer une question", () => {
  it("un message WhatsApp ne ferme pas une question de l'app", async () => {
    const { jeton, titulaire } = await inscrire("g2-whatsapp@exemple.fr");
    await appel("/messages", jeton, { texte: suite([choix(), "FIN"]) });
    await instance(titulaire, (o) => o.message("Bonjour.", "whatsapp"));
    expect(await lignes(titulaire, "SELECT etat FROM reprises")).toEqual([{ etat: "attend" }]);
  });

  it("un choix accepté pendant que la question se ferme n'est pas jeté", async () => {
    const { jeton, titulaire } = await inscrire("g2-fermer@exemple.fr");
    await appel("/messages", jeton, { texte: suite([choix(), "FIN"]) });
    const tache = await racine(titulaire);
    await instance(titulaire, async (o) => {
      const d = o.m.d.bind(o.m);
      o.m.d = async (t: string, k: string) => {
        // Le choix arrive pendant que la question se déchiffre (hors de la file).
        if (k.startsWith("reprises:attend:")) o.m.sql("UPDATE reprises SET etat = 'prete', declencheur = 'question' WHERE tache = ?", tache);
        return d(t, k);
      };
      try {
        await reprise.fermerQuestions(o.m, 1);
      } finally {
        o.m.d = d;
      }
    });
    expect(await lignes(titulaire, "SELECT etat FROM reprises")).toEqual([{ etat: "prete" }]);
  });
});

describe("6. la question après une lecture tierce", () => {
  it("n'est plus offerte ; appelée quand même, elle est refusée", async () => {
    const { jeton, titulaire } = await inscrire("g2-tiers@exemple.fr");
    expect((await appel("/outils", jeton, { id: "essai" })).corps).toEqual({ outils: 4 });
    await viderJournaux();
    const r = (await appel("/messages", jeton, { texte: suite([["t_essai__lire_notes", { requete: "pain" }], choix(), "FIN"]) })).corps as Json;
    expect(r.actions.map((a: Json) => [a.outil, a.decision])).toEqual([
      ["t_essai__lire_notes", "lu"],
      ["demander_choix", "refuser"],
    ]);
    expect((await offerte()).slice(0, 2)).toEqual([true, false]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM reprises")).toEqual([{ n: 0 }]);
  });
});

describe("7. l'arrêt relu avant « À valider » et avant une lecture tierce", () => {
  it("arrêtée pendant que la proposition se prépare : rien n'entre dans « À valider »", async () => {
    const { jeton, titulaire } = await inscrire("g2-avant-file@exemple.fr");
    const r = await pendantChiffrement(
      titulaire,
      async (o, k) => {
        if (k === "a_valider:entree" && o.m.enCours) await o.arreterTache(o.m.enCours.tache);
      },
      () => appel("/messages", jeton, { texte: suite([["envoyer_mail", PAUL], "FIN"]) }),
    );
    expect(r.corps.arretee).toBe(true);
    expect(r.corps.actions).toEqual([{ outil: "envoyer_mail", decision: "refuser", raison: "arrêt" }]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM a_valider")).toEqual([{ n: 0 }]);
  });

  it("arrêtée pendant qu'une lecture tierce se prépare : ses arguments ne partent pas", async () => {
    const { jeton, titulaire } = await inscrire("g2-avant-tiers@exemple.fr");
    expect((await appel("/outils", jeton, { id: "essai" })).corps).toEqual({ outils: 4 });
    await viderJournaux();
    const r = await pendantChiffrement(
      titulaire,
      async (o, k) => {
        if (k === "episodes:resume" && o.m.enCours) await o.arreterTache(o.m.enCours.tache);
      },
      () => appel("/messages", jeton, { texte: suite([["t_essai__lire_notes", { requete: "pain" }], "FIN"]) }),
    );
    expect(r.corps.actions).toEqual([{ outil: "t_essai__lire_notes", decision: "refuser", raison: "arrêt" }]);
    expect((await journal()).filter((x) => x.hote === "outils.example" && JSON.parse(x.corps || "{}").method === "tools/call")).toEqual([]);
  });
});

describe("8. l'arrêt pendant le dernier tour", () => {
  it("la boucle sortie par ses tours relit l'arrêt : le mail envoyé seul pendant ce tour est annulé", async () => {
    const { jeton, titulaire } = await envoisSeuls("g2-dernier-tour@exemple.fr");
    let resumes = 0;
    const r = await pendantChiffrement(
      titulaire,
      async (o, k) => {
        // Le second envoi du dernier tour : le premier vient de partir dans sa fenêtre.
        if (k === "episodes:resume" && ++resumes === 2 && o.m.enCours) await o.arreterTache(o.m.enCours.tache);
      },
      () => appel("/messages", jeton, { texte: suite([...Array.from({ length: 7 }, () => ["outil_inconnu_g2", {}]), { ensemble: [["envoyer_mail", JULIE], ["envoyer_mail", JULIE]] }]) }),
    );
    expect(r.corps.arretee).toBe(true);
    expect(r.corps.actions.slice(-2).map((a: Json) => [a.outil, a.decision])).toEqual([
      ["envoyer_mail", "agir"],
      ["envoyer_mail", "refuser"],
    ]);
    expect(r.corps.actions.at(-1).raison).toBe("arrêt");
    expect(await lignes(titulaire, "SELECT etat FROM sorties")).toEqual([{ etat: "annule" }]);
  });
});

describe("9. l'étape « reprise » d'un agent", () => {
  it("porte l'agent de la tâche", async () => {
    const { jeton, titulaire } = await inscrire("g2-etape-agent@exemple.fr");
    expect((await appel("/agents", jeton, { prenom: "Margaux", specialite: { catalogue: COMPTABLE }, outils: [...OUTILS_AGENT] })).statut).toBe(201);
    expect((await appel("/agents/2/messages", jeton, { texte: suite([choix(), "FIN"]) })).statut).toBe(200);
    const tache = await racine(titulaire);
    expect((await choisir(jeton, tache, 1, 0)).statut).toBe(200);
    await jouer(titulaire, "reprise");
    expect(await lignes(titulaire, "SELECT agent FROM etapes WHERE trace = ? AND genre = 'reprise'", tache)).toEqual([{ agent: 2 }]);
  });
});

describe("le fil qui appelle déjà la question", () => {
  it("garde l'outil dans la liste d'une reprise de validation, même quand une question n'est plus permise", async () => {
    const { jeton, titulaire } = await inscrire("g2-fil-question@exemple.fr");
    await appel("/messages", jeton, { texte: suite([choix(), ["envoyer_mail", PAUL], "FIN"]) });
    const tache = await racine(titulaire);
    expect((await choisir(jeton, tache, 1, 0)).statut).toBe(200);
    await jouer(titulaire, "reprise");
    const [item] = await lignes(titulaire, "SELECT id FROM a_valider");
    // La prochaine reprise est la dernière : aucune question n'y est permise.
    await lignes(titulaire, "UPDATE reprises SET nombre = 2 WHERE tache = ?", tache);
    expect((await appel(`/a-valider/${item.id}`, jeton, { decision: "oui" })).statut).toBe(200);
    await viderJournaux();
    await jouer(titulaire, "reprise");
    expect((await offerte())[0]).toBe(true);
  });
});
