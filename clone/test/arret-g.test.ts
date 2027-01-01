// Arrêter une demande (lot G du multi-agents, src/titulaire/arret.ts) : la route répond tout de suite, pendant qu'un tour
// attend le modèle ; le tour va jusqu'au bout, payé, et aucun de ses outils ne part ; aucun tour ne le suit. Le faux
// fournisseur retient un tour (test/faux-modeles.js, « /__retenue ») pour que l'arrêt tombe pendant l'appel.

import { env, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { OUTILS_AGENT } from "../src/titulaire/agents";
import type { Fournisseur } from "../passerelle/src/tresorerie";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { executerTache } from "../src/titulaire/moteur";
import { OUTILS_CLONE } from "../src/titulaire/outils";
import { couperTitre } from "../src/titulaire/routines";
import { appel, dans, inscrire, journal, jouer, viderJournaux } from "./c3-outils";
import { dejaFait } from "./deja-fait";

type Json = Record<string, any>;

const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
const JULIE = { a: "julie@exemple.fr", sujet: "Devis", corps: "Bonjour Julie, voici le devis." };
/** Une adresse que la demande ne nomme pas (le faux modèle écrit « @ ») : l'envoi est proposé. */
const PAUL = { a: "paul (at) ailleurs.fr", sujet: "Relance", corps: "Bonjour Paul." };
const COMPTABLE = "finance-bookkeeper-controller";

const lignes = (titulaire: string, requete: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(requete, ...p));
const vrai = <T>(titulaire: string, f: (m: VraiMagasin) => Promise<T>) => dans(titulaire, async (m) => f(m as unknown as VraiMagasin));
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
const utilises = async (titulaire: string) => Number((await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'credits_utilises'"))[0]?.valeur ?? 0);
/** Les tours d'une tâche chez un modèle (avec ses outils), sans les appels de la passerelle pour elle-même ni la cohérence. */
const tours = async () => (await journal()).filter((x) => (x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions")) && (JSON.parse(x.corps).tools ?? []).length > 0);
/** Les tours menés, par la trace (une montée de palier fait deux appels pour un tour). */
const toursMenes = async (titulaire: string) => ((await lignes(titulaire, "SELECT COUNT(*) AS n FROM etapes WHERE genre = 'tour'"))[0].n as number);
/** Les échanges d'une demande dans l'app (l'ouverture de l'accueil, posée à la première lecture, n'en est pas). */
const echangesApp = async (jeton: string) => ((await appel("/conversation", jeton)).corps as Json[]).filter((x) => x.canal === "app");
/** La caisse des tours partis vers l'extérieur (passerelle/src/tresorerie.ts), et sa part des gratuits. */
const EXTERIEURE: Fournisseur = "anthropic";
const caisse = (gratuit = false) => env.TRESORERIE_ESSAI.get(env.TRESORERIE_ESSAI.idFromName(gratuit ? `${EXTERIEURE}:gratuit` : EXTERIEURE));

/** La retenue du faux fournisseur : les requêtes de modèle qui portent tous ces mots attendent. */
const retenue = async (corps: Json) => (await (await env.FAUX.fetch("https://x/__retenue", { method: "POST", body: JSON.stringify(corps) })).json()) as { retenues: number };
const retenir = (...mots: string[]) => retenue({ mots, remettre: true });
const relacher = () => retenue({ mot: null });
/** Combien de requêtes ont été retenues depuis la dernière retenue posée. */
const retenues = async () => ((await (await env.FAUX.fetch("https://x/__retenue")).json()) as { retenues: number }).retenues;
async function attendreRetenue(n = 1): Promise<void> {
  for (let i = 0; i < 1000; i++) {
    if ((await retenues()) >= n) return;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("aucune requête retenue");
}

/** Une demande lancée sans l'attendre : sa réponse arrivera quand le tour retenu sera relâché. */
function lancer(jeton: string, texte: string, chemin = "/messages"): Promise<{ statut: number; corps: Json }> {
  return SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${jeton}` },
    body: JSON.stringify({ texte }),
  }).then(async (r) => ({ statut: r.status, corps: (await r.json()) as Json }));
}
const enCours = (jeton: string) =>
  SELF.fetch("https://clone.megga.ai/taches/en-cours", { headers: { authorization: `Bearer ${jeton}` } }).then(async (r) => ({ statut: r.status, corps: r.status === 204 ? null : ((await r.json()) as Json) }));
const arreter = (jeton: string, tache: unknown) => appel("/taches/arreter", jeton, { tache });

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

beforeEach(async () => {
  await relacher();
  await viderJournaux();
});

describe("l'arrêt pendant un appel de modèle", () => {
  it("la route répond pendant que le tour attend ; le tour revient payé, sans outil ni autre tour ; la demande finit arrêtée", async () => {
    const { jeton, titulaire } = await inscrire("arret-pendant@exemple.fr");
    const avant = await utilises(titulaire);
    const reserve = { exterieure: (await caisse().etat()).reserve, gratuit: (await caisse(true).etat()).reserve };
    await retenir("zz-arret-1");
    const demande = suite([["chercher_mails", { requete: "zz-arret-1" }], ["chercher_mails", { requete: "deux" }]]);
    const p = lancer(jeton, demande);
    await attendreRetenue();

    const e = await enCours(jeton);
    expect(e.statut).toBe(200);
    // Ce qu'elle fait, pour la ligne du Journal : la demande, sur une ligne et coupée comme le titre d'une routine.
    expect(e.corps).toEqual({ depuis: expect.any(Number), tache: expect.any(String), agent: 1, genre: "demande", quoi: couperTitre(demande) });
    expect((e.corps!.quoi as string).length).toBeLessThanOrEqual(49);
    const tache = e.corps!.tache as string;
    const a = await arreter(jeton, tache);
    expect(a).toEqual({ statut: 200, corps: { etat: "arretee", annules: 0 } });
    // La route a répondu pendant l'appel : le tour est toujours retenu, aucun autre n'est parti.
    expect(await retenues()).toBe(1);
    await relacher();

    const r = await p;
    expect(r.statut).toBe(200);
    expect(r.corps).toMatchObject({ reponse: "", arretee: true, actions: [] });
    expect(r.corps.cartes).toEqual([{ genre: "arret", tache, faites: 0, attente: 0, incertaines: 0, annules: 0 }]);
    expect(await tours()).toHaveLength(1);
    const [t] = await lignes(titulaire, "SELECT etat, fil_c, cout, credits, arret_le FROM taches WHERE id = ?", tache);
    expect(t).toMatchObject({ etat: "arretee", fil_c: null, credits: 1 });
    expect(t.cout).toBeGreaterThan(0);
    expect(t.arret_le).toBeGreaterThan(0);
    // Le tour payé : le crédit de la demande est gardé.
    expect(await utilises(titulaire)).toBe(avant + 1);
    expect(await compteur(titulaire, "taches_arretees")).toBe(1);
    // La trace : un tour, puis la fin « arret » ; aucun outil.
    expect((await appel(`/trace?tache=${tache}`, jeton)).corps.map((x: Json) => [x.genre, x.decision])).toEqual([
      ["tour", "outils"],
      ["fin", "arret"],
    ]);
    // La conversation : la demande, puis le clone sans texte avec la carte ; rien n'est redonné au modèle.
    const conv = (await echangesApp(jeton)).slice(-2);
    expect(conv.map((x) => [x.auteur, x.texte, x.cartes?.[0]?.genre ?? null])).toEqual([
      ["titulaire", suite([["chercher_mails", { requete: "zz-arret-1" }], ["chercher_mails", { requete: "deux" }]]), null],
      ["clone", "", "arret"],
    ]);
    expect(await lignes(titulaire, "SELECT fil FROM echanges WHERE tache = ?", tache)).toEqual([{ fil: 0 }, { fil: 0 }]);
    expect((await enCours(jeton)).statut).toBe(204);
    // La trésorerie : la réservation du tour est réglée, rien ne reste réservé.
    expect((await caisse().etat()).reserve).toBe(reserve.exterieure);
    expect((await caisse(true).etat()).reserve).toBe(reserve.gratuit);
  });

  it("arrêtée avant son premier tour : aucun appel, le crédit est rendu", async () => {
    const { titulaire } = await inscrire("arret-avant@exemple.fr");
    const avant = await utilises(titulaire);
    const r = await vrai(titulaire, async (m) => {
      // La tâche de départ, déjà arrêtée : la tâche qui suit sa trace (un agent à qui elle confie) ne part pas.
      m.sql("INSERT INTO taches (id, origine, gamme, etat, credits, cree_le, trace, arret_le) VALUES ('racine-g', 'titulaire', 'standard', 'en_cours', 0, ?, 'racine-g', ?)", Date.now(), Date.now());
      return executerTache(m, { id: "fille-g", trace: "racine-g", parent: "racine-g", origine: "titulaire", gamme: "standard", cout: 1, systeme: "personal AI clone", outils: OUTILS_CLONE, nouveaux: [{ role: "titulaire", blocs: [{ type: "texte", texte: "Bonjour." }] }] });
    });
    expect(r).toMatchObject({ reponse: "", arretee: true, credits: 0, actions: [] });
    expect(await tours()).toHaveLength(0);
    expect(await utilises(titulaire)).toBe(avant);
    expect(await lignes(titulaire, "SELECT etat, credits FROM taches WHERE id = 'fille-g'")).toEqual([{ etat: "arretee", credits: 0 }]);
  });

  it("arrêtée pendant le contrôle de cohérence : l'action ne part pas, ni l'outil suivant du même tour", async () => {
    const { jeton, titulaire } = await envoisSeuls("arret-coherence@exemple.fr");
    await retenir("zz-arret-3", "You check one action");
    const p = lancer(jeton, suite([{ ensemble: [["envoyer_mail", { ...JULIE, sujet: "zz-arret-3" }], ["chercher_mails", {}]] }]));
    await attendreRetenue();
    expect((await arreter(jeton, (await enCours(jeton)).corps!.tache)).statut).toBe(200);
    await relacher();
    const r = await p;
    expect(r.corps.arretee).toBe(true);
    expect(r.corps.actions).toEqual([{ outil: "envoyer_mail", decision: "refuser", raison: "arrêt" }]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM sorties")).toEqual([{ n: 0 }]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM a_valider")).toEqual([{ n: 0 }]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM episodes WHERE tache <> 'deja'")).toEqual([{ n: 0 }]);
    expect(await toursMenes(titulaire)).toBe(1);
  });

  it("une délégation : l'agent s'arrête pendant son tour, puis le clone, sans tour de plus", async () => {
    const { jeton, titulaire } = await inscrire("arret-delegation@exemple.fr");
    expect((await appel("/agents", jeton, { prenom: "Margaux", specialite: { catalogue: COMPTABLE }, outils: [...OUTILS_AGENT] })).statut).toBe(201);
    await retenir("zz-arret-4", "handed to you by the user's clone");
    const demande = suite([["chercher_mails", { requete: "zz-arret-4" }]]);
    const p = lancer(jeton, suite([["confier", { agent: 2, objet: "le tri des devis", demande }], ["chercher_mails", {}]]));
    await attendreRetenue();
    const e = (await enCours(jeton)).corps!;
    expect(e.agent).toBe(1);
    // L'agent qui travaille et l'objet de sa tâche, pour la ligne du fil.
    expect(e.confiee).toEqual({ agent: 2, objet: "le tri des devis" });
    expect((await arreter(jeton, e.tache)).statut).toBe(200);
    await relacher();
    const r = await p;
    expect(r.corps).toMatchObject({ reponse: "", arretee: true });
    // La demande arrêtée garde la carte de la tâche confiée, avant son bilan.
    const cartes = [{ genre: "confiee", agent: 2, etat: "arretee", objet: "le tri des devis", demande, reponse: "" }, { genre: "arret", tache: e.tache, faites: 0, attente: 0, incertaines: 0, annules: 0 }];
    expect(r.corps.cartes).toEqual(cartes);
    expect((await echangesApp(jeton)).at(-1)).toMatchObject({ auteur: "clone", texte: "", cartes });
    expect((await enCours(jeton)).statut).toBe(204);
    // Le tour du clone et celui de l'agent ; aucun autre.
    expect(await toursMenes(titulaire)).toBe(2);
    expect(await lignes(titulaire, "SELECT agent, etat FROM taches ORDER BY cree_le")).toEqual([
      { agent: null, etat: "arretee" },
      { agent: 2, etat: "arretee" },
    ]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM etapes WHERE genre = 'outil' AND nom = 'chercher_mails'")).toEqual([{ n: 0 }]);
  });

  it("l'agent mis en pause pendant qu'il travaille : sa carte est arrêtée, la demande continue sans lui", async () => {
    const { jeton } = await inscrire("arret-confiee-pause@exemple.fr");
    expect((await appel("/agents", jeton, { prenom: "Margaux", specialite: { catalogue: COMPTABLE }, outils: [...OUTILS_AGENT] })).statut).toBe(201);
    await retenir("zz-arret-10", "handed to you by the user's clone");
    const p = lancer(jeton, suite([["confier", { agent: 2, demande: suite([["chercher_mails", { requete: "zz-arret-10" }]]) }]]));
    await attendreRetenue();
    expect((await appel("/agents/2/etat", jeton, { pause: true }, "PUT")).statut).toBe(200);
    await relacher();
    const r = await p;
    expect(r.corps.reponse).toBe("Fini.");
    expect(r.corps).not.toHaveProperty("arretee");
    expect(r.corps.cartes).toMatchObject([{ genre: "confiee", agent: 2, etat: "arretee", reponse: "" }]);
  });

  it("la pause du titulaire arrête la demande en cours", async () => {
    const { jeton } = await inscrire("arret-pause@exemple.fr");
    await retenir("zz-arret-5");
    const p = lancer(jeton, suite([["chercher_mails", { requete: "zz-arret-5" }], ["chercher_mails", {}]]));
    await attendreRetenue();
    expect((await appel("/pause", jeton, { pause: true })).statut).toBe(200);
    await relacher();
    expect((await p).corps).toMatchObject({ reponse: "", arretee: true, actions: [] });
    expect(await tours()).toHaveLength(1);
  });
});

describe("une reprise, une routine, une demande figée", () => {
  it("une reprise en cours s'arrête : abandonnée « arret », jamais comptée faite", async () => {
    const { jeton, titulaire } = await inscrire("arret-reprise@exemple.fr");
    const texte = suite([["envoyer_mail", PAUL], ["chercher_mails", { requete: "zz-arret-6" }]]);
    const r2 = (await appel("/messages", jeton, { texte })).corps as Json;
    await retenir("zz-arret-6", "MEGGA: the user decided");
    expect((await appel(`/a-valider/${r2.actions[0].aValider}`, jeton, { decision: "oui" })).statut).toBe(200);
    const jeu = jouer(titulaire, "reprise");
    await attendreRetenue();
    const e = (await enCours(jeton)).corps!;
    expect(e.genre).toBe("reprise");
    // La reprise relit la demande gardée dans la conversation.
    expect(e.quoi).toBe(couperTitre(texte));
    expect((await arreter(jeton, e.tache)).corps).toEqual({ etat: "arretee", annules: 0 });
    await relacher();
    await jeu;
    expect(await lignes(titulaire, "SELECT etat, nombre FROM reprises WHERE tache = ?", e.tache)).toEqual([{ etat: "abandonnee", nombre: 0 }]);
    expect(await compteur(titulaire, "reprises_abandonnees_arret")).toBe(1);
    expect(await compteur(titulaire, "reprises_faites")).toBe(0);
    const derniere = (await echangesApp(jeton)).at(-1)!;
    expect([derniere.auteur, derniere.texte, derniere.cartes[0].genre]).toEqual(["clone", "", "arret"]);
  });

  it("une routine en cours s'arrête : son occurrence est « arretee », la suivante reste planifiée", async () => {
    const { jeton, titulaire } = await inscrire("arret-routine@exemple.fr");
    const c = await appel("/routines", jeton, { agent: 1, titre: "Trier les devis", consigne: suite([["chercher_mails", { requete: "zz-arret-7" }], ["chercher_mails", {}]]), frequence: { jour: "07:30" } });
    expect(c.statut).toBe(201);
    const id = c.corps.id as number;
    await retenir("zz-arret-7");
    const jeu = jouer(titulaire, "routine", 1);
    await attendreRetenue();
    const e = (await enCours(jeton)).corps!;
    expect(e.genre).toBe("routine");
    expect(e.quoi).toBe("Trier les devis");
    expect((await arreter(jeton, e.tache)).statut).toBe(200);
    await relacher();
    await jeu;
    const [routine] = await lignes(titulaire, "SELECT dernier_etat, active, prochaine FROM routines WHERE id = ?", id);
    expect(routine).toMatchObject({ dernier_etat: "arretee", active: 1 });
    expect(routine.prochaine).toBeGreaterThan(Date.now());
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM echeances WHERE genre = 'routine'")).toEqual([{ n: 1 }]);
    expect(await tours()).toHaveLength(1);
  });

  it("une demande figée : sa reprise est abandonnée « arret » ; le « oui » qui suit ne la reprend pas", async () => {
    const { jeton, titulaire } = await inscrire("arret-figee@exemple.fr");
    const r = (await appel("/messages", jeton, { texte: suite([["envoyer_mail", PAUL]]) })).corps as Json;
    const [racine] = await lignes(titulaire, "SELECT id FROM taches");
    expect(await lignes(titulaire, "SELECT etat FROM reprises")).toEqual([{ etat: "attend" }]);
    expect((await arreter(jeton, racine.id)).corps).toEqual({ etat: "abandonnee", annules: 0 });
    expect(await lignes(titulaire, "SELECT etat FROM reprises")).toEqual([{ etat: "abandonnee" }]);
    // La proposition reste dans « À valider » ; la décider ne reprend rien.
    expect((await appel("/a-valider", jeton)).corps).toHaveLength(1);
    expect((await appel(`/a-valider/${r.actions[0].aValider}`, jeton, { decision: "non" })).statut).toBe(200);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM echeances WHERE genre = 'reprise'")).toEqual([{ n: 0 }]);
  });
});

describe("ce qui est fait, ce qui attend", () => {
  it("un mail envoyé seul, encore dans sa fenêtre, est annulé par l'arrêt ; un mail parti après un « Oui », jamais", async () => {
    const { jeton, titulaire } = await envoisSeuls("arret-envois@exemple.fr");
    // Le second tour seulement (il porte le résultat du premier) est retenu.
    await retenir("zz-arret-8", "tool_result");
    const p = lancer(jeton, suite([["envoyer_mail", JULIE], ["chercher_mails", { requete: "zz-arret-8" }]]));
    await attendreRetenue();
    const tache = (await enCours(jeton)).corps!.tache;
    expect((await arreter(jeton, tache)).corps).toEqual({ etat: "arretee", annules: 1 });
    await relacher();
    const r = await p;
    expect(r.corps.actions.map((a: Json) => [a.outil, a.decision])).toEqual([["envoyer_mail", "agir"]]);
    expect(r.corps.cartes).toEqual([{ genre: "arret", tache, faites: 0, attente: 0, incertaines: 0, annules: 1 }]);
    expect(await lignes(titulaire, "SELECT etat, entree_c FROM sorties")).toEqual([{ etat: "annule", entree_c: null }]);

    // Un « Oui » à une proposition d'une demande figée : arrêter la demande n'annule pas ce mail.
    const r2 = (await appel("/messages", jeton, { texte: suite([["envoyer_mail", PAUL]]) })).corps as Json;
    expect((await appel(`/a-valider/${r2.actions[0].aValider}`, jeton, { decision: "oui" })).statut).toBe(200);
    const [racine] = await lignes(titulaire, "SELECT id FROM taches ORDER BY cree_le DESC LIMIT 1");
    expect((await arreter(jeton, racine.id)).corps).toEqual({ etat: "abandonnee", annules: 0 });
    expect(await lignes(titulaire, "SELECT etat FROM sorties ORDER BY id")).toEqual([{ etat: "annule" }, { etat: "en_attente" }]);
  });

  it("l'agent a envoyé seul, puis l'arrêt annule son mail : aucune carte confiée de la demande ne garde de réponse", async () => {
    const { jeton, titulaire } = await envoisSeuls("arret-confiee-envoi@exemple.fr");
    expect((await appel("/agents", jeton, { prenom: "Margaux", specialite: { catalogue: COMPTABLE }, outils: [...OUTILS_AGENT] })).statut).toBe(201);
    // Un agent n'envoie plus rien seul (lot A3.1). Un mail parti seul avant ce lot peut encore être dans sa fenêtre : la garde
    // reste, jouée ici en cachant à la décision que la tâche est celle d'un agent, le temps qu'elle travaille.
    await lignes(titulaire, "CREATE TRIGGER sans_agent AFTER INSERT ON taches WHEN NEW.agent IS NOT NULL BEGIN UPDATE taches SET agent = NULL WHERE id = NEW.id; END");
    // Le tour du clone qui suit ses deux tâches confiées est retenu : l'agent a déjà répondu.
    await retenir("zz-arret-11", "zz-arret-12", "tool_result", "D'accord");
    const envoi = suite([["envoyer_mail", JULIE]]);
    const p = lancer(jeton, suite([["confier", { agent: 2, objet: "zz-arret-11", demande: envoi }], ["confier", { agent: 2, objet: "zz-arret-12", demande: "Bonjour." }]]));
    await attendreRetenue();
    await lignes(titulaire, "DROP TRIGGER sans_agent");
    await lignes(titulaire, "UPDATE taches SET agent = 2 WHERE parent IS NOT NULL");
    expect(await lignes(titulaire, "SELECT etat FROM sorties")).toEqual([{ etat: "en_attente" }]);
    const tache = (await enCours(jeton)).corps!.tache;
    expect((await arreter(jeton, tache)).corps).toEqual({ etat: "arretee", annules: 1 });
    await relacher();
    const cartes = [
      { genre: "confiee", agent: 2, etat: "finie", objet: "zz-arret-11", demande: envoi, reponse: "" },
      { genre: "confiee", agent: 2, etat: "arretee", objet: "zz-arret-12", demande: "Bonjour.", reponse: "" },
      { genre: "arret", tache, faites: 0, attente: 0, incertaines: 0, annules: 1 },
    ];
    expect((await p).corps.cartes).toEqual(cartes);
    expect((await echangesApp(jeton)).at(-1)!.cartes).toEqual(cartes);
  });

  it("une proposition reste dans « À valider » ; sa décision ne reprend pas la demande arrêtée", async () => {
    const { jeton, titulaire } = await inscrire("arret-propositions@exemple.fr");
    await retenir("zz-arret-9", "tool_result");
    const p = lancer(jeton, suite([["envoyer_mail", PAUL], ["chercher_mails", { requete: "zz-arret-9" }]]));
    await attendreRetenue();
    expect((await arreter(jeton, (await enCours(jeton)).corps!.tache)).statut).toBe(200);
    await relacher();
    const r = await p;
    expect(r.corps.cartes[0]).toMatchObject({ genre: "arret", attente: 1, faites: 0 });
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM reprises")).toEqual([{ n: 0 }]);
    expect((await appel(`/a-valider/${r.corps.actions[0].aValider}`, jeton, { decision: "non" })).statut).toBe(200);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM echeances WHERE genre = 'reprise'")).toEqual([{ n: 0 }]);
  });

  it("une tâche finie ou inconnue : 404 ; une tâche illisible : 400 ; la route n'use pas le débit des messages", async () => {
    const { jeton, titulaire } = await inscrire("arret-routes@exemple.fr");
    await appel("/messages", jeton, { texte: "Bonjour." });
    const [finie] = await lignes(titulaire, "SELECT id FROM taches");
    expect((await arreter(jeton, finie.id)).statut).toBe(404);
    expect((await arreter(jeton, crypto.randomUUID())).statut).toBe(404);
    expect((await arreter(jeton, "../x")).statut).toBe(400);
    expect((await arreter(jeton, 12)).statut).toBe(400);
    for (let i = 0; i < 35; i++) expect((await arreter(jeton, finie.id)).statut).toBe(404);
    expect((await appel("/messages", jeton, { texte: "Encore là ?" })).statut).toBe(200);
    expect((await enCours(jeton)).statut).toBe(204);
  });
});
