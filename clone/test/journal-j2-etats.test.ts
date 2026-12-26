// Le lot J2 du Journal, le moteur (src/titulaire/moteur.ts, autonomie.ts, mains.ts, workflows.ts, routines.ts) : une tâche qui
// n'a pas réussi finit « echec », avec la clé de sa fin (taches.raison) ; un blocage, un échec ou un doute garde sa cause sur
// sa ligne du journal (episodes.raison_c, chiffrée) : une clé d'une liste fermée, jamais le message d'un service ; pour une
// règle, son numéro et son texte relu au moment du blocage, qui reste après la règle supprimée.

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { executerTache, texteDe } from "../src/titulaire/moteur";
import { OUTILS_CLONE } from "../src/titulaire/outils";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, jouer, viderJournaux } from "./c3-outils";
import { dejaFait } from "./deja-fait";

type Json = Record<string, any>;
type Generer = (req: unknown) => Promise<Json>;

const suite = (l: unknown[]) => `SUITE ${JSON.stringify(l)}`;
const vrai = <T>(titulaire: string, f: (m: VraiMagasin) => Promise<T>) => dans(titulaire, async (m) => f(m as unknown as VraiMagasin));
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p) as Json[]);
const outil = async (jeton: string, nom: string, entree: unknown) =>
  (((await appel("/messages", jeton, { texte: `OUTIL ${nom} ${JSON.stringify(entree)}` })).corps as Json).actions as Json[]).find((a) => a.outil === nom)!;
const evenement = (titre: string) => ({ titre, debut: "2026-12-04T10:00:00Z", fin: "2026-12-04T11:00:00Z" });

async function brancher(jeton: string, service: string, code: string, ecriture = false) {
  const u = new URL((await appel("/comptes/lien", jeton, { service, ...(ecriture ? { ecriture: true } : {}) })).corps.url);
  expect((await appel("/comptes/retour", jeton, { code, etat: u.searchParams.get("state") })).statut).toBe(200);
}

/** La cause d'une ligne du journal, déchiffrée ; null sans cause. */
const cause = (titulaire: string, episode: number) =>
  dans(titulaire, async (m) => {
    const [e] = m.sql("SELECT raison_c FROM episodes WHERE id = ?", episode);
    return e?.raison_c ? JSON.parse(await m.d(e.raison_c, "episodes:raison")) : null;
  });
/** Les lignes du journal d'un résultat (sans celles que dejaFait sème), dans l'ordre. */
const episodes = async (titulaire: string, resultat: string) =>
  (await lignes(titulaire, "SELECT id FROM episodes WHERE resultat = ? AND tache <> 'deja' ORDER BY id", resultat)).map((e) => e.id as number);
const etatsDes = (titulaire: string, ...ids: string[]) =>
  lignes(titulaire, `SELECT id, etat, raison FROM taches WHERE id IN (${ids.map(() => "?").join(", ")}) ORDER BY id`, ...ids);

/** Une tâche du titulaire menée directement par le moteur (comme arret-g.test.ts). */
const tache = (id: string, texte = "Bonjour.") => ({
  id, origine: "titulaire" as const, gamme: "standard" as const, cout: 1, systeme: "personal AI clone", outils: OUTILS_CLONE, nouveaux: [texteDe(texte)],
});

/**
 * La passerelle de l'instance détournée le temps de `f` : `generer` remplacé, le reste passe tel quel (comme routines.test.ts,
 * qui remplace toute la liaison de l'instance).
 */
async function avecPasserelle<T>(m: VraiMagasin, generer: (vraie: Generer) => Generer, f: () => Promise<T>): Promise<T> {
  const o = m as unknown as { env: Record<string | symbol, any> };
  const avant = o.env;
  const vraie = avant.PASSERELLE;
  const passerelle = new Proxy({}, { get: (_x, k) => (k === "generer" ? generer((req) => vraie.generer(req)) : (...a: unknown[]) => vraie[k](...a)) });
  o.env = new Proxy(avant, { get: (x, k) => (k === "PASSERELLE" ? passerelle : x[k]) });
  try {
    return await f();
  } finally {
    o.env = avant;
  }
}

beforeEach(viderJournaux);

describe("une tâche qui n'a pas réussi : « echec », et la clé de sa fin (taches.raison)", () => {
  it("le modèle refuse, le modèle échoue, la passerelle ne répond pas : une clé par cas ; une tâche réussie n'en a pas", async () => {
    const { titulaire } = await inscrire("j2-boucle@exemple.fr");
    await vrai(titulaire, async (m) => {
      // Le léger puis le standard refusent (test/faux-modeles.js, « ÉCHOUE-TOUT »).
      expect(await executerTache(m, tache("j2-refus", "ÉCHOUE-TOUT Bonjour."))).toMatchObject({ echec: true, reponse: "Je ne peux pas faire cela." });
      expect(await avecPasserelle(m, (vraie) => async (req) => ({ ...(await vraie(req)), arret: "erreur" }), () => executerTache(m, tache("j2-erreur")))).toMatchObject({
        echec: true,
        reponse: "Je n'ai pas pu terminer pour le moment.",
      });
      const injoignable = () => async () => {
        throw new Error("passerelle injoignable");
      };
      expect(await avecPasserelle(m, injoignable, () => executerTache(m, tache("j2-passerelle")))).toMatchObject({ echec: true, credits: 0 });
      expect(await executerTache(m, tache("j2-reussie"))).not.toHaveProperty("echec");
    });
    expect(await etatsDes(titulaire, "j2-refus", "j2-erreur", "j2-passerelle", "j2-reussie")).toEqual([
      { id: "j2-erreur", etat: "echec", raison: "modele_erreur" },
      { id: "j2-passerelle", etat: "echec", raison: "passerelle" },
      { id: "j2-refus", etat: "echec", raison: "modele_refus" },
      { id: "j2-reussie", etat: "finie", raison: null },
    ]);
  });

  it("le plafond du jour atteint : limite_jour ; coupé par MEGGA pendant la tâche : coupe_megga", async () => {
    const { titulaire } = await inscrire("j2-plafond@exemple.fr");
    await vrai(titulaire, async (m) => {
      m.poser("depense_jour", new Date().toISOString().slice(0, 10));
      m.poser("depense_micro", m.depenseDuJour().plafond);
      expect(await executerTache(m, tache("j2-jour"))).toMatchObject({ echec: true, coupure: "jour", reponse: "J'ai atteint ma limite du jour." });
      m.poser("depense_micro", 0);
      // La coupure tombe pendant le premier tour (une lecture) : le tour suivant ne part pas.
      const coupe = (vraie: Generer) => async (req: unknown) => {
        const r = await vraie(req);
        m.poser("coupe_megga", "1");
        return r;
      };
      expect(await avecPasserelle(m, coupe, () => executerTache(m, tache("j2-coupe", suite([["chercher_mails", { requete: "devis" }]]))))).toMatchObject({
        echec: true,
        reponse: "Votre clone est en pause.",
      });
      m.poser("coupe_megga", "0");
    });
    expect(await etatsDes(titulaire, "j2-jour", "j2-coupe")).toEqual([
      { id: "j2-coupe", etat: "echec", raison: "coupe_megga" },
      { id: "j2-jour", etat: "echec", raison: "limite_jour" },
    ]);
  });

  it("un workflow perdu en pleine étape : sa tâche en échec, avec son motif ; une pause trop longue : abandonné, sa tâche en échec et sa clé", async () => {
    const ID = "finance-bookkeeper-controller.relance-facture";
    const ENTREE = { facture: "F-2026-12", client: "Julie", courriel: "julie@exemple.fr", sujet: "Facture F-2026-12", titre_rappel: "Relancer Julie", rappel_debut: "2026-12-14T09:00:00Z", rappel_fin: "2026-12-14T09:15:00Z" };
    const { titulaire } = await inscrire("j2-workflow@exemple.fr");
    await dans(titulaire, async (m) => {
      m.sql(
        "INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le, lu) VALUES ('recu', ?, ?, ?, ?, ?, 0)",
        await m.c("Julie <julie@exemple.fr>", "mails:de"), await m.c("j2-workflow@exemple.fr", "mails:a"), await m.c("Facture F-2026-12", "mails:sujet"),
        await m.c("Bonjour, j'ai bien reçu la facture F-2026-12.", "mails:corps"), Date.now(),
      );
    });
    const lancer = () => vrai(titulaire, async (m) => workflows.lancer(m, ID, ENTREE, { parLeTitulaire: true }) as Promise<Json>);
    const perdu = await lancer();
    const pause = await lancer();
    expect([perdu.etat, pause.etat]).toEqual(["en_pause", "en_pause"]);
    await lignes(titulaire, "UPDATE workflows SET etat = 'en_cours', maj_le = ? WHERE id = ?", Date.now() - workflows.PERDU_MS - 1, perdu.id);
    await lignes(titulaire, "UPDATE workflows SET maj_le = ? WHERE id = ?", Date.now() - 7 * 86_400_000 - 1, pause.id);
    await vrai(titulaire, async (m) => workflows.purger(m));
    expect(await lignes(titulaire, "SELECT id, etat FROM workflows WHERE id IN (?, ?) ORDER BY id = ? DESC", perdu.id, pause.id, perdu.id)).toEqual([
      { id: perdu.id, etat: "echec" },
      { id: pause.id, etat: "abandonnee" },
    ]);
    expect(await etatsDes(titulaire, perdu.id)).toEqual([{ id: perdu.id, etat: "echec", raison: "perdu" }]);
    expect(await etatsDes(titulaire, pause.id)).toEqual([{ id: pause.id, etat: "echec", raison: "pause_max" }]);
  });

  it("une routine en panne (executerTache lève) : sa tâche en échec, routine_panne", async () => {
    const { jeton, titulaire } = await inscrire("j2-routine@exemple.fr");
    const r = await appel("/routines", jeton, { agent: 1, consigne: "Bonjour.", frequence: { jour: "07:30" } });
    expect(r.statut).toBe(201);
    const id = r.corps.id as number;
    // Une réponse illisible de la passerelle : la boucle du moteur lève, hors de son propre filet (comme routines.test.ts).
    const ENV = Symbol("env");
    await vrai(titulaire, async (m) => {
      const o = m as unknown as { env: Record<string | symbol, any>; [ENV]?: unknown };
      o[ENV] = o.env;
      o.env = new Proxy(o.env, { get: (x, k) => (k === "PASSERELLE" ? { generer: async () => ({}), vecteurs: (...a: unknown[]) => x.PASSERELLE.vecteurs(...a) } : x[k]) });
    });
    try {
      await dans(titulaire, async (m) => {
        // Une seule heure pour l'échéance et la routine : deux lectures de l'horloge peuvent tomber sur deux millisecondes, et
        // l'échéance passe alors pour périmée (routines.executer), sans que la routine tourne.
        const prevue = Date.now();
        m.sql("UPDATE echeances SET quand = 0, donnees = json_set(donnees, '$.prevue', ?) WHERE genre = 'routine' AND json_extract(donnees, '$.id') = ?", prevue, id);
        m.sql("UPDATE routines SET prochaine = ? WHERE id = ?", prevue, id);
      });
      await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
    } finally {
      await vrai(titulaire, async (m) => {
        const o = m as unknown as { env: unknown; [ENV]?: unknown };
        o.env = o[ENV];
      });
    }
    const [routine] = await lignes(titulaire, "SELECT dernier_etat, derniere_tache FROM routines WHERE id = ?", id);
    expect(routine.dernier_etat).toBe("panne");
    expect(await etatsDes(titulaire, routine.derniere_tache)).toEqual([{ id: routine.derniere_tache, etat: "echec", raison: "routine_panne" }]);
  });
});

describe("la cause d'un blocage, gardée sur sa ligne du journal (episodes.raison_c)", () => {
  it("une règle bloque : sa clé, son numéro et son texte, chiffrés ; la règle oubliée ensuite, son texte et son numéro quittent la cause", async () => {
    const { jeton, titulaire } = await inscrire("j2-regle@exemple.fr");
    await dejaFait(titulaire);
    const { id } = (await appel("/regles", jeton, { texte: "Jamais de virement", motif: "virement" })).corps;
    expect(await outil(jeton, "creer_evenement", evenement("Virement Paul"))).toMatchObject({ decision: "refuser", raison: `Une de vos règles l'interdit (règle ${id}).` });
    const [ligne] = await episodes(titulaire, "refuser");
    const attendue = { cle: "regle", regle: { id, texte: "Jamais de virement" } };
    expect(await cause(titulaire, ligne)).toEqual(attendue);
    // Jamais en clair dans l'instance.
    const [brut] = await lignes(titulaire, "SELECT raison_c FROM episodes WHERE id = ?", ligne);
    expect(brut.raison_c).not.toContain("virement");
    expect((await appel("/portrait/corriger", jeton, { genre: "regle", id, supprimer: true })).statut).toBe(200);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM regles WHERE id = ?", id)).toEqual([{ n: 0 }]);
    expect(await cause(titulaire, ligne)).toEqual({ cle: "regle" });
    const page = JSON.stringify((await appel("/journal/taches", jeton)).corps);
    expect(page).not.toContain("Jamais de virement");
    // Plus de 30 jours : la cause que la purge n'a pas encore vidée ne se lit plus, ni dans le Journal ni dans l'export.
    await lignes(titulaire, "UPDATE episodes SET raison_c = (SELECT raison_c FROM episodes WHERE id = ?), le = ? WHERE id = ?", ligne, Date.now() - 31 * 86_400_000, ligne);
    expect((await appel("/export", jeton)).corps.causes).toEqual([]);
  });

  it("observer, la pause : la clé de la décision, sans règle ; une action faite n'a pas de cause", async () => {
    const { jeton, titulaire } = await inscrire("j2-observer@exemple.fr");
    await dejaFait(titulaire);
    expect((await appel("/autonomie", jeton, { domaine: "agenda", genre: "agir", niveau: "observer" }, "PUT")).statut).toBe(200);
    expect(await outil(jeton, "creer_evenement", evenement("Point"))).toMatchObject({ decision: "observer", raison: "Vous m'avez demandé de seulement observer ici." });
    expect((await appel("/pause", jeton, { pause: true })).statut).toBe(200);
    expect(await outil(jeton, "creer_evenement", evenement("Point bis"))).toMatchObject({ decision: "observer", raison: "Votre clone est en pause." });
    const [observe, enPause] = await episodes(titulaire, "observer");
    expect([await cause(titulaire, observe), await cause(titulaire, enPause)]).toEqual([{ cle: "observation" }, { cle: "pause" }]);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM episodes WHERE raison_c IS NOT NULL AND resultat NOT IN ('observer')")).toEqual([{ n: 0 }]);
  });

  it("un mail en échec, un outil tiers refusé ou sans réponse : la clé de la cause, jamais le message du service", async () => {
    const { jeton, titulaire } = await inscrire("j2-tiers@exemple.fr");
    await dejaFait(titulaire);
    await brancher(jeton, "gmail", "code-gmail");
    await brancher(jeton, "gmail", "code-ecriture", true);
    expect((await appel("/outils", jeton, { id: "essai" })).statut).toBe(201);
    // Gmail en panne trois fois (503) : le mail n'est pas parti.
    const panne = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "PANNE prevue", corps: "Bonjour" });
    const oui = (await appel(`/a-valider/${panne.aValider}`, jeton, { decision: "oui" })).corps;
    await jouer(titulaire, "envoi");
    expect(await lignes(titulaire, "SELECT etat, reste FROM sorties WHERE episode = ?", oui.envoi)).toEqual([{ etat: "echec", reste: null }]);
    expect(await cause(titulaire, oui.envoi)).toEqual({ cle: "envoi_en_panne" });
    // Un outil tiers qui dit avoir échoué, un autre resté sans réponse claire (502).
    expect(await outil(jeton, "t_essai__creer_note", { texte: "REFUS liste" })).toMatchObject({ decision: "refuser", raison: "refusé par l'outil tiers" });
    expect(await outil(jeton, "t_essai__creer_note", { texte: "note PANNE502" })).toMatchObject({ decision: "refuser", raison: "échec" });
    const [refus] = await episodes(titulaire, "echec");
    const [incertain] = await episodes(titulaire, "incertain");
    expect([await cause(titulaire, refus), await cause(titulaire, incertain)]).toEqual([{ cle: "erreur_application" }, { cle: "sans_reponse" }]);
  });

  it("un mail resté sans réponse de Gmail à chaque essai : incertain, sans_reponse", async () => {
    const { jeton, titulaire } = await inscrire("j2-incertain@exemple.fr");
    await brancher(jeton, "gmail", "code-gmail");
    await brancher(jeton, "gmail", "code-ecriture", true);
    const a = await outil(jeton, "envoyer_mail", { a: "julie@exemple.fr", sujet: "Devis", corps: "Bonjour" });
    const oui = (await appel(`/a-valider/${a.aValider}`, jeton, { decision: "oui" })).corps;
    // La réponse de Gmail perdue à chaque envoi (relais/src/index.ts, le délai dépassé) ; le reste du relais tel quel.
    const ENV = Symbol("env");
    await vrai(titulaire, async (m) => {
      const o = m as unknown as { env: Record<string | symbol, any>; [ENV]?: unknown };
      o[ENV] = o.env;
      const relais = o.env.RELAIS;
      const perdu = new Proxy({}, {
        get: (_x, k) =>
          k === "envoyerGmail"
            ? async () => {
                throw new Error("incertain : réponse de Google perdue");
              }
            : (...p: unknown[]) => relais[k](...p),
      });
      o.env = new Proxy(o.env, { get: (x, k) => (k === "RELAIS" ? perdu : x[k]) });
    });
    try {
      await jouer(titulaire, "envoi");
    } finally {
      await vrai(titulaire, async (m) => {
        const o = m as unknown as { env: unknown; [ENV]?: unknown };
        o.env = o[ENV];
      });
    }
    expect(await lignes(titulaire, "SELECT etat, essais, reste FROM sorties WHERE episode = ?", oui.envoi)).toEqual([{ etat: "incertain", essais: 2, reste: null }]);
    expect(await cause(titulaire, oui.envoi)).toEqual({ cle: "sans_reponse" });
  });
});
