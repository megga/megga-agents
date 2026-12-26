// Les workflows des spécialistes (plan 26, sous-lot W4, part de l'interprète) : la boucle « foreach » (un niveau, « max »
// déclaré, vingt au plus, une liste plus longue en échec, les crédits demandés pour « max », l'arrêt relu à chaque élément,
// la souillure de la liste sur chaque élément, plusieurs propositions attendues ensemble), le calcul à liste fermée (une date
// de l'horloge acceptée vers « debut », une date souillée refusée, deux devises refusées), le chevauchement branché dans F9
// (aucune double réservation), les pièces jointes d'un mail (jamais tirées d'un contenu lu, toujours proposées), et la porte
// unique des outils gardée aussi à l'exécution.

import { env, runDurableObjectAlarm } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { POIDS } from "../commun/offres";
import { adressesControlees, BOUCLE_MAX, besoinDuTitulaire, redactionsDe, utiliseLeTitulaire, verifier, WORKFLOWS } from "../commun/workflows";
import { instanceDe } from "../src/porte/instances";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import * as documents from "../src/titulaire/documents";
import { OUTILS_CLONE } from "../src/titulaire/outils";
import * as arret from "../src/titulaire/arret";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, jouer, journal, viderJournaux } from "./c3-outils";
import { pdf } from "./documents-fichiers";

type Json = Record<string, any>;

const ESSAI = "specialized-chief-of-staff.essai-w4";
const F9 = "specialized-chief-of-staff.fixer-rendez-vous";
const DEBUT = "2026-12-15T10:00:00Z";
const FIN = "2026-12-15T11:00:00Z";
const ENTREE_F9 = { courriel: "julie@exemple.fr", objet: "rendez-vous", debut: DEBUT, fin: FIN, sujet: "Notre rendez-vous", titre: "Rendez-vous avec Julie" };
/** Ce que le faux modèle d'extraction rend (faux-modeles.js, « EXTRAIT: »). */
const extrait = (o: unknown) => `EXTRAIT:${JSON.stringify(o)}`;

const vrai = (m: unknown) => m as VraiMagasin;
const lignes = (titulaire: string, q: string, ...p: unknown[]) => dans(titulaire, async (m) => m.sql(q, ...p));
const reglage = (titulaire: string, cle: string, valeur: string) =>
  lignes(titulaire, "INSERT INTO reglages (cle, valeur) VALUES (?, ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur", cle, valeur);
const compteur = async (titulaire: string, nom: string) => ((await lignes(titulaire, "SELECT valeur FROM compteurs WHERE nom = ?", nom))[0]?.valeur as number | undefined) ?? 0;
const utilises = async (titulaire: string) => Number((await lignes(titulaire, "SELECT valeur FROM reglages WHERE cle = 'credits_utilises'"))[0]?.valeur ?? 0);
const lancer = (titulaire: string, entree: unknown, parLeTitulaire = true, id = ESSAI) =>
  dans(titulaire, async (m) => workflows.lancer(vrai(m), id, entree, { parLeTitulaire })) as Promise<Json>;
const etat = async (titulaire: string, id: string) => (await lignes(titulaire, "SELECT etat, etape, attend FROM workflows WHERE id = ?", id))[0] as Json;
const propositions = (titulaire: string, id: string) => lignes(titulaire, "SELECT id, outil, motif, raison, etat FROM a_valider WHERE tache = ? ORDER BY id", id);
const entreeProposee = (titulaire: string, item: number) =>
  dans(titulaire, async (m) => JSON.parse(await m.d(m.sql("SELECT entree_c FROM a_valider WHERE id = ?", item)[0].entree_c, "a_valider:entree")) as Json);
const trace = async (titulaire: string, id: string) =>
  (await lignes(titulaire, "SELECT genre, nom, decision FROM etapes WHERE tache = ? ORDER BY id", id)).map((x) => `${x.genre}:${x.nom ?? ""}:${x.decision ?? ""}`);
const envoyes = async (titulaire: string) => (await lignes(titulaire, "SELECT COUNT(*) AS n FROM mails WHERE sens = 'envoye'"))[0].n as number;
const crees = (titulaire: string) => lignes(titulaire, "SELECT debut, fin FROM evenements WHERE externe IS NULL ORDER BY id");
/** Les appels aux modèles (extérieur et maison) : rédactions et extractions. */
const appelsModeles = async () => (await journal()).filter((x) => x.chemin === "/v1/messages" || x.chemin.endsWith("/chat/completions"));
/** Les écritures reçues par le faux Google (un mail parti). */
const ecrituresGmail = async () => (await journal()).filter((x) => x.methode === "POST" && /google\.example$/.test(x.hote) && /messages\/send/.test(x.chemin));
const redactions = async () => (await journal()).filter((x) => x.chemin === "/v1/messages" && x.corps.includes("You write short, clear messages"));

/** Un graphe d'essai sous le chef de cabinet, avec son entrée. */
function graphe(etapes: Json[], entree: Json = { type: "object", properties: { texte: { type: "string" } } }): Json {
  return { id: ESSAI, metadata: { specialiste: "specialized-chief-of-staff", version: 1, source: "MEGGA" }, inputSchema: structuredClone(entree), outputSchema: { type: "object" }, graph: etapes };
}
/** Le graphe ajouté aux workflows livrés le temps de l'essai (vérifié, ou tel quel). */
async function injecte<T>(g: Json, f: () => Promise<T>, verifie = true): Promise<T> {
  WORKFLOWS.set(g.id, (verifie ? verifier(g) : g) as never);
  try {
    return await f();
  } finally {
    WORKFLOWS.delete(g.id);
  }
}
const mapping = (id: string, cfg: Json) => ({ type: "mapping", id, mapConfig: JSON.stringify(cfg) });
const envoi = (id = "envoi") => ({ type: "tool", id, toolId: "clone_envoyer_mail" });
const calc = (id: string, op: string, args: Json) => ({ type: "calcul", id, op, args });
const k = (x: unknown) => ({ const: x });
/** Chaque état écrit dans la ligne, copié par un déclencheur posé pour l'essai, puis déchiffré. */
async function capturer(titulaire: string) {
  await lignes(titulaire, "CREATE TABLE IF NOT EXISTS capture (etat_c TEXT, id TEXT)");
  await lignes(titulaire, "CREATE TRIGGER IF NOT EXISTS capture_u AFTER UPDATE OF etat_c ON workflows BEGIN INSERT INTO capture VALUES (NEW.etat_c, NEW.id); END");
  return () =>
    dans(titulaire, async (m) =>
      Promise.all((m.sql("SELECT etat_c, id FROM capture WHERE etat_c <> ''") as { etat_c: string; id: string }[]).map(async (l) => JSON.parse(await m.d(l.etat_c, `workflows:etat:${l.id}`)) as Json)),
    );
}
/** Le dernier résultat écrit d'une étape. */
const dernier = (ecrits: Json[], etape: string) => [...ecrits].reverse().find((e) => e.resultats?.[etape])?.resultats[etape];
/** Une personne du portrait, confirmée ou non. */
const personne = (titulaire: string, courriel: string, confirme: 0 | 1) =>
  dans(titulaire, async (m) => {
    m.sql("INSERT INTO personnes (nom_c, courriel_c, source, confirme, cree_le) VALUES (?, ?, 'essai', ?, ?)", await m.c("Julie", "personnes:nom"), await m.c(courriel, "personnes:courriel"), confirme, Date.now());
  });
async function decider(jeton: string, titulaire: string, item: number, decision: "oui" | "non") {
  expect((await appel(`/a-valider/${item}`, jeton, { decision })).statut).toBe(200);
  await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
}

/** L'entrée d'une boucle : une liste de clients (un nom, une adresse), cinq au plus (le « max » des boucles qui la parcourent). */
const ENTREE_CLIENTS = {
  type: "object",
  properties: { clients: { type: "array", maxItems: 5, items: { type: "object", properties: { nom: { type: "string", maxLength: 40 }, courriel: { type: "string", format: "email" } }, required: ["nom", "courriel"] } } },
  required: ["clients"],
};
/** Une relance à chaque client de l'entrée : la boucle propose un mail par élément. */
const relances = (max = 5) =>
  graphe(
    [
      {
        type: "foreach",
        id: "chaque-client",
        max,
        items: { initData: true, path: "clients" },
        steps: [mapping("relance-prepare", { a: { element: true, path: "courriel" }, sujet: { template: "Bonjour ${element.nom}" }, corps: { const: "Petit rappel." } }), envoi("relance")],
      },
      mapping("bilan", { texte: { step: "chaque-client", path: "nombre" } }),
    ],
    ENTREE_CLIENTS,
  );
const clients = (n: number) => Array.from({ length: n }, (_, i) => ({ nom: `Client ${i + 1}`, courriel: `client${i + 1}@exemple.fr` }));
/** Un titulaire dont le clone envoie vraiment seul : Gmail branché en écriture, l'autonomie « agir », un envoi déjà validé. */
async function boiteQuiEnvoieSeule(courriel: string) {
  const t = await inscrire(courriel);
  for (const [code, ecriture] of [["code-gmail", false], ["code-ecriture", true]] as const) {
    const u = new URL((await appel("/comptes/lien", t.jeton, { service: "gmail", ...(ecriture ? { ecriture } : {}) })).corps.url);
    expect((await appel("/comptes/retour", t.jeton, { code, etat: u.searchParams.get("state") })).statut).toBe(200);
  }
  expect((await appel("/autonomie", t.jeton, { domaine: "mails", genre: "envoyer", niveau: "agir" }, "PUT")).statut).toBe(200);
  await dans(t.titulaire, async (m) => {
    m.sql("INSERT INTO episodes (domaine, genre, resume_c, resultat, le) VALUES ('mails', 'envoyer', ?, 'valide', ?)", await m.c("envoyer_mail {}", "episodes:resume"), Date.now());
    vrai(m).poser("envois_autonomes", "1");
  });
  return t;
}
/** Les mails écrits au journal : l'état de leur sortie et leur résumé déchiffré. */
const mailsEcrits = (titulaire: string) =>
  dans(titulaire, async (m) =>
    Promise.all(
      (m.sql("SELECT s.etat, s.entree_c, e.resume_c FROM sorties s JOIN episodes e ON e.id = s.episode WHERE s.genre = 'mail' ORDER BY s.id") as Json[]).map(async (l) => ({
        etat: l.etat, entree: l.entree_c, resume: await m.d(l.resume_c, "episodes:resume"),
      })),
    ),
  );
/** Attendre ce qui se fait juste après un appel synchrone (le retrait du texte du journal). */
async function bientot(f: () => Promise<boolean>) {
  for (let i = 0; i < 50 && !(await f()); i++) await new Promise((r) => setTimeout(r, 20));
  expect(await f()).toBe(true);
}

beforeEach(viderJournaux);

describe("la boucle, au chargement", () => {
  const corps = [mapping("prep", { texte: { element: true, path: "nom" } })];
  const boucle = (x: Json) => graphe([{ type: "foreach", id: "chaque", max: 5, items: { initData: true, path: "clients" }, steps: corps, ...x }], ENTREE_CLIENTS);

  it("un « max » de 1 à vingt ; au-delà, refusé", () => {
    expect(BOUCLE_MAX).toBe(20);
    expect(() => verifier(boucle({ max: 20 }))).not.toThrow();
    expect(() => verifier(boucle({ max: 21 }))).toThrow(/20 éléments au plus/);
    for (const max of [0, -1, 2.5, "5"]) expect(() => verifier(boucle({ max })), String(max)).toThrow(/boucle invalide/);
    expect(() => verifier(boucle({ max: undefined }))).toThrow(/boucle invalide/);
    // Une liste de l'entrée, ou d'une extraction, déclarée au plus à vingt éléments.
    const longue = structuredClone(ENTREE_CLIENTS);
    longue.properties.clients.maxItems = 21;
    expect(() => verifier({ ...boucle({}), inputSchema: longue })).toThrow(/entrée « clients » invalide/);
    // Une liste déclarée plus longue que la boucle qui la parcourt : refusée au chargement, avant toute étape.
    expect(() => verifier(boucle({ max: 4 }))).toThrow(/la liste parcourue peut dépasser les 4 éléments de la boucle/);
  });

  it("une boucle dans une boucle, ou une condition dans une boucle, est refusée", () => {
    const dedans = { type: "foreach", id: "dedans", max: 2, items: { initData: true, path: "clients" }, steps: corps };
    expect(() => verifier(boucle({ steps: [...corps, dedans] }))).toThrow(/une boucle dans une boucle/);
    const si = { type: "conditional", id: "si", steps: [{ type: "agent", id: "r", agentId: "redaction" }], predicates: [{ op: "exists", value: { path: "inputData.texte" } }] };
    expect(() => verifier(boucle({ steps: [...corps, si] }))).toThrow(/une condition dans une boucle/);
  });

  it("le corps : un outil suit une correspondance, une action en est la dernière étape ; ses étapes ne se lisent pas hors de la boucle", () => {
    expect(() => verifier(boucle({ steps: [envoi()] }))).toThrow(/ne suit pas une correspondance/);
    const action = [mapping("prep", { a: { element: true, path: "courriel" }, sujet: { template: "x" }, corps: { template: "y" } }), envoi(), mapping("apres", { texte: { template: "z" } })];
    expect(() => verifier(boucle({ steps: action }))).toThrow(/une action est la dernière étape/);
    expect(() => verifier(boucle({ steps: action.slice(0, 2) }))).not.toThrow();
    const g = boucle({});
    g.graph.push(mapping("apres", { texte: { step: "prep", path: "texte" } }));
    expect(() => verifier(g)).toThrow(/étape « prep » inconnue/);
    // L'élément ne se lit que dans le corps, et seulement un champ déclaré.
    expect(() => verifier(graphe([mapping("prep", { texte: { element: true, path: "nom" } })], ENTREE_CLIENTS))).toThrow(/hors d'une boucle/);
    expect(() => verifier(boucle({ steps: [mapping("prep", { texte: { element: true, path: "iban" } })] }))).toThrow(/hors d'une boucle ou inconnu/);
    // La liste : un champ liste déclaré, jamais un texte.
    expect(() => verifier(boucle({ items: { initData: true, path: "texte" } }))).toThrow(/ne parcourt pas une liste déclarée/);
  });

  it("une extraction rend une liste bornée (un seul champ liste, vingt éléments au plus) ; ses agents comptent « max » fois", () => {
    const schema = (lignes: Json, autre: Json = {}) => ({ type: "object", properties: { lignes, ...autre } });
    const liste = { type: "array", maxItems: 5, items: { type: "object", properties: { nom: { type: "string", maxLength: 40 } } } };
    const avec = (s: Json) =>
      graphe([
        mapping("consigne", { prompt: { template: "<texte>${initData.texte}</texte>" } }),
        { type: "agent", id: "extraire", agentId: "extraction", schema: s },
        { type: "foreach", id: "chaque", max: 5, items: { step: "extraire", path: "lignes" }, steps: [mapping("p", { prompt: { template: "<x>${element.nom}</x>" } }), { type: "agent", id: "r", agentId: "redaction" }] },
      ]);
    expect(redactionsDe(verifier(avec(schema(liste))) as never)).toBe(1 + 5);
    expect(() => verifier(avec(schema({ ...liste, maxItems: 21 })))).toThrow(/schéma d'extraction invalide/);
    // Une liste extraite plus longue que la boucle : refusée de même.
    expect(() => verifier(avec(schema({ ...liste, maxItems: 6 })))).toThrow(/peut dépasser les 5 éléments de la boucle/);
    expect(() => verifier(avec(schema(liste, { autres: liste })))).toThrow(/schéma d'extraction invalide/);
    // Pas de liste dans une liste.
    expect(() => verifier(avec(schema({ ...liste, items: { type: "object", properties: { sous: liste } } })))).toThrow(/schéma d'extraction invalide/);
  });
});

describe("la boucle, menée", () => {
  it("une liste plus longue que « max » : échec avant le premier élément, rien n'est tronqué ni proposé", async () => {
    const { titulaire } = await inscrire("w4-liste-longue@exemple.fr");
    // Refusé au chargement (la liste de l'entrée peut avoir cinq clients) ; l'interprète garde le même contrôle.
    expect(() => verifier(relances(3))).toThrow(/peut dépasser les 3 éléments/);
    const r = await injecte(relances(3), () => lancer(titulaire, { clients: clients(4) }), false);
    expect(r.etat).toBe("echec");
    expect(await propositions(titulaire, r.id)).toEqual([]);
    expect(await trace(titulaire, r.id)).toEqual(["fin::echec"]);
    expect(await compteur(titulaire, "workflows_echecs_liste_trop_longue")).toBe(1);
    // Une liste de l'entrée plus longue que son schéma est refusée au lancement.
    expect(await injecte(relances(), () => lancer(titulaire, { clients: clients(6) }))).toEqual({ refus: "entree" });
  });

  it("une proposition par élément, attendues ensemble : le workflow reprend à la dernière décision, chaque élément avec son issue", async () => {
    const { jeton, titulaire } = await inscrire("w4-plusieurs@exemple.fr");
    const lire = await capturer(titulaire);
    await injecte(relances(), async () => {
      const r = await lancer(titulaire, { clients: clients(2) });
      expect(r.etat).toBe("en_pause");
      const [p1, p2] = await propositions(titulaire, r.id);
      expect([p1.outil, p2.outil]).toEqual(["envoyer_mail", "envoyer_mail"]);
      expect((await entreeProposee(titulaire, p1.id)).a).toBe("client1@exemple.fr");
      expect((await entreeProposee(titulaire, p2.id)).a).toBe("client2@exemple.fr");
      // La colonne ne garde que la première ; l'état chiffré, les deux.
      expect(await etat(titulaire, r.id)).toEqual({ etat: "en_pause", etape: 0, attend: p1.id });
      // La seconde décidée d'abord : le workflow attend encore la première.
      await decider(jeton, titulaire, p2.id, "non");
      expect((await etat(titulaire, r.id)).etat).toBe("en_pause");
      await decider(jeton, titulaire, p1.id, "oui");
      expect((await etat(titulaire, r.id)).etat).toBe("finie");
      expect(await envoyes(titulaire)).toBe(1);
      expect(await trace(titulaire, r.id)).toEqual(["outil:envoyer_mail:proposer", "outil:envoyer_mail:proposer", "reprise:workflow:boucle", "fin::finie"]);
      const ecrits = await lire();
      expect(ecrits.find((e) => e.attente)?.attente).toEqual({ etape: "chaque-client", item: p1.id, items: [p1.id, p2.id], episodes: [], seuls: {} });
      expect(dernier(ecrits, "chaque-client")).toEqual({
        v: { elements: [{ issue: "valide", aValider: p1.id }, { issue: "refuse", aValider: p2.id }], nombre: 2 },
      });
      expect(dernier(ecrits, "bilan")).toEqual({ v: { texte: 2 } });
      // Les étapes du corps ne restent pas dans l'état.
      expect(ecrits.some((e) => e.resultats?.["relance-prepare"])).toBe(false);
    });
  });

  it("arrêtée au milieu de la boucle : l'élément suivant ne part pas, le workflow est abandonné", async () => {
    const { titulaire } = await inscrire("w4-arret@exemple.fr");
    // L'arrêt du titulaire tombe dès la première proposition.
    await lignes(titulaire, "CREATE TRIGGER arret_boucle AFTER INSERT ON a_valider BEGIN UPDATE taches SET arret_le = 1 WHERE id = NEW.tache; END");
    const r = await injecte(relances(), () => lancer(titulaire, { clients: clients(3) }));
    expect(r.etat).toBe("abandonnee");
    expect((await propositions(titulaire, r.id)).length).toBe(1);
    expect(await trace(titulaire, r.id)).toEqual(["outil:envoyer_mail:proposer", "fin::abandonnee"]);
    expect(await lignes(titulaire, "SELECT etat FROM taches WHERE id = ?", r.id)).toEqual([{ etat: "arretee" }]);
  });

  it("les crédits sont demandés pour « max » éléments, quelle que soit la liste reçue", async () => {
    const { titulaire } = await inscrire("w4-credits@exemple.fr");
    const g = graphe(
      [{ type: "foreach", id: "chaque", max: 5, items: { initData: true, path: "clients" }, steps: [mapping("p", { prompt: { template: "Write.\n<x>${element.nom}</x>" } }), { type: "agent", id: "r", agentId: "redaction" }] }],
      ENTREE_CLIENTS,
    );
    expect(redactionsDe(verifier(g) as never)).toBe(5);
    await reglage(titulaire, "periode", new Date().toISOString().slice(0, 7));
    const reste = await dans(titulaire, async (m) => vrai(m).jauge().reste);
    // Juste un crédit de moins que cinq rédactions : refusé avant tout appel, même pour une liste d'un élément.
    await reglage(titulaire, "credits_utilises", String((await utilises(titulaire)) + reste - (5 * POIDS.style - 1)));
    await viderJournaux();
    expect(await injecte(g, () => lancer(titulaire, { clients: clients(1) }))).toEqual({ refus: "credits" });
    expect(await appelsModeles()).toEqual([]);
    await reglage(titulaire, "credits_utilises", String((await utilises(titulaire)) - 1));
    const r = await injecte(g, () => lancer(titulaire, { clients: clients(1) }));
    expect(r.etat).toBe("finie");
    expect((await redactions()).length).toBe(1);
  });

  it("la souillure de la liste passe à chaque élément : sans le titulaire, une adresse inconnue arrête la boucle ; confirmée, proposée comme une routine", async () => {
    const { titulaire } = await inscrire("w4-souillure@exemple.fr");
    const lire = await capturer(titulaire);
    await injecte(relances(), async () => {
      const r = await lancer(titulaire, { clients: clients(1) }, false);
      expect(r.etat).toBe("echec");
      expect(await propositions(titulaire, r.id)).toEqual([]);
      expect(await compteur(titulaire, "workflows_echecs_adresse")).toBe(1);
      await personne(titulaire, "client1@exemple.fr", 1);
      const s = await lancer(titulaire, { clients: clients(1) }, false);
      expect(s.etat).toBe("en_pause");
      expect(await propositions(titulaire, s.id)).toEqual([expect.objectContaining({ outil: "envoyer_mail", motif: "routine" })]);
      // Le résultat de la boucle est souillé : il ne décide d'aucune condition.
      expect(dernier(await lire(), "chaque-client")).toMatchObject({ t: true });
    });
    // Une liste extraite d'un contenu reçu : chaque élément souillé, un nom ne remplit qu'une clé de texte libre.
    const extraction = (vers: string) =>
      graphe([
        mapping("consigne", { prompt: { template: "Extract the lines.\n<texte>${initData.texte}</texte>" } }),
        { type: "agent", id: "extraire", agentId: "extraction", schema: { type: "object", properties: { lignes: { type: "array", maxItems: 5, items: { type: "object", properties: { nom: { type: "string", maxLength: 40 } } } } } } },
        { type: "foreach", id: "chaque", max: 5, items: { step: "extraire", path: "lignes" }, steps: [mapping("prep", { [vers]: { element: true, path: "nom" } })] },
      ]);
    expect(() => verifier(extraction("a"))).not.toThrow();
    const texte = extrait({ lignes: [{ nom: "Julie" }, { nom: "Paul" }] });
    const ok = await injecte(extraction("texte"), () => lancer(titulaire, { texte }, false));
    expect(ok.etat).toBe("finie");
    expect(dernier(await lire(), "chaque")).toEqual({ v: { elements: [{ texte: "Julie" }, { texte: "Paul" }], nombre: 2 }, t: true });
    const non = await injecte(extraction("a"), () => lancer(titulaire, { texte }, false));
    expect(non.etat).toBe("echec");
    expect(await compteur(titulaire, "workflows_echecs_contenu_recu")).toBe(1);
    // Une liste extraite plus longue que son schéma : l'extraction est refusée, rien n'est tronqué.
    const longue = await injecte(extraction("texte"), () => lancer(titulaire, { texte: extrait({ lignes: clients(6).map((c) => ({ nom: c.nom })) }) }, false));
    expect(longue.etat).toBe("echec");
    expect(await compteur(titulaire, "workflows_extractions_refusees")).toBe(1);
  });

  it("les besoins du titulaire suivent la boucle : une liste de l'entrée vers une adresse déclarée passe, vers une date non", () => {
    const g = (vers: Json) =>
      verifier(graphe([{ type: "foreach", id: "chaque", max: 5, items: { initData: true, path: "clients" }, steps: [mapping("prep", { ...vers, sujet: { template: "x" }, corps: { template: "y" } }), envoi()] }], ENTREE_CLIENTS));
    expect(besoinDuTitulaire(g({ a: { element: true, path: "courriel" } }) as never)).toBe(false);
    expect(besoinDuTitulaire(g({ a: { element: true, path: "nom" } }) as never)).toBe(true);
  });
});

describe("le calcul", () => {
  /** Un graphe fait de calculs seulement : il finit tout de suite, ses valeurs lues dans l'état écrit. */
  async function calculs(titulaire: string, etapes: Json[], entree: Json = {}, parLeTitulaire = true, schema?: Json) {
    const lire = await capturer(titulaire);
    const r = await injecte(graphe(etapes, schema), () => lancer(titulaire, entree, parLeTitulaire));
    return { r, valeur: async (id: string) => dernier(await lire(), id) };
  }

  it("une liste fermée d'opérations : nombres, montants d'une même devise, dates, heures dans le fuseau du titulaire", async () => {
    const { titulaire } = await inscrire("w4-calculs@exemple.fr");
    const { r, valeur } = await calculs(titulaire, [
      calc("somme", "addition", { a: k(2), b: k(3.5) }),
      calc("plus", "superieur", { a: { step: "somme", path: "valeur" }, b: k(5) }),
      calc("total", "montant_addition", { a: { centimes: k(1250), devise: k("CHF") }, b: { centimes: k(-250), devise: k("CHF") } }),
      calc("triple", "montant_fois", { montant: { step: "total", path: "valeur" }, facteur: k(3) }),
      calc("echeance", "date_plus_jours", { date: k("2026-12-25"), jours: k(10) }),
      calc("ecart", "jours_entre", { du: k("2026-12-25"), au: { step: "echeance", path: "valeur" } }),
      // Le fuseau de départ (Europe/Paris) : 09:00 en hiver, 08:00 en UTC ; en été, 07:00.
      calc("hiver", "instant", { date: k("2026-12-15"), heure: k("09:00") }),
      calc("ete", "instant", { date: k("2026-07-15"), heure: k("09:00") }),
      calc("fin", "instant_plus_minutes", { instant: { step: "hiver", path: "valeur" }, minutes: k(90) }),
    ]);
    expect(r.etat).toBe("finie");
    expect(await valeur("somme")).toEqual({ v: { valeur: 5.5 } });
    expect(await valeur("plus")).toEqual({ v: { valeur: true } });
    expect(await valeur("total")).toEqual({ v: { valeur: { centimes: 1000, devise: "CHF" } } });
    expect(await valeur("triple")).toEqual({ v: { valeur: { centimes: 3000, devise: "CHF" } } });
    expect(await valeur("echeance")).toEqual({ v: { valeur: "2027-01-04" } });
    expect(await valeur("ecart")).toEqual({ v: { valeur: 10 } });
    expect(await valeur("hiver")).toEqual({ v: { valeur: "2026-12-15T08:00:00Z" } });
    expect(await valeur("ete")).toEqual({ v: { valeur: "2026-07-15T07:00:00Z" } });
    expect(await valeur("fin")).toEqual({ v: { valeur: "2026-12-15T09:30:00Z" } });
  });

  it("deux devises différentes, une date qui n'existe pas, une heure sautée par l'heure d'été : échec, rien n'est converti", async () => {
    const { titulaire } = await inscrire("w4-devises@exemple.fr");
    const devises = await calculs(titulaire, [calc("total", "montant_addition", { a: { centimes: k(1000), devise: k("CHF") }, b: { centimes: k(500), devise: k("EUR") } })]);
    expect(devises.r.etat).toBe("echec");
    expect(await compteur(titulaire, "workflows_echecs_devises")).toBe(1);
    // Une devise hors de la liste, des centimes non entiers.
    for (const a of [{ centimes: k(1000), devise: k("GBP") }, { centimes: k(10.5), devise: k("CHF") }])
      expect((await calculs(titulaire, [calc("total", "montant_addition", { a, b: { centimes: k(1), devise: k("CHF") } })])).r.etat).toBe("echec");
    expect(await compteur(titulaire, "workflows_echecs_montant")).toBe(2);
    expect((await calculs(titulaire, [calc("d", "date_plus_jours", { date: k("2026-02-30"), jours: k(1) })])).r.etat).toBe("echec");
    // Le 29 mars 2026, 02:30 n'existe pas à Paris.
    expect((await calculs(titulaire, [calc("h", "instant", { date: k("2026-03-29"), heure: k("02:30") })])).r.etat).toBe("echec");
    // Un instant qui n'est ni ISO avec son fuseau, ni une heure locale.
    expect((await calculs(titulaire, [calc("m", "instant_plus_minutes", { instant: k("15/12/2026 10:00"), minutes: k(5) })])).r.etat).toBe("echec");
    // Une heure locale sautée par l'heure d'été n'existe pas non plus.
    expect((await calculs(titulaire, [calc("m", "instant_plus_minutes", { instant: k("2026-03-29T02:30:00"), minutes: k(5) })])).r.etat).toBe("echec");
    expect(await compteur(titulaire, "workflows_echecs_calcul")).toBe(4);
  });

  it("une heure sans fuseau est l'heure locale du titulaire, comme pour creer_evenement", async () => {
    const { titulaire } = await inscrire("w4-heure-locale@exemple.fr");
    const { r, valeur } = await calculs(titulaire, [
      calc("hiver", "instant_plus_minutes", { instant: k("2026-12-15T10:00:00"), minutes: k(5) }),
      calc("ete", "instant_plus_minutes", { instant: k("2026-07-15T10:00"), minutes: k(0) }),
      calc("utc", "instant_plus_minutes", { instant: k("2026-12-15T10:00:00Z"), minutes: k(0) }),
    ]);
    expect(r.etat).toBe("finie");
    // Europe/Paris : UTC+1 en hiver, UTC+2 en été ; un instant qui dit son fuseau reste tel quel.
    expect(await valeur("hiver")).toEqual({ v: { valeur: "2026-12-15T09:05:00Z" } });
    expect(await valeur("ete")).toEqual({ v: { valeur: "2026-07-15T08:00:00Z" } });
    expect(await valeur("utc")).toEqual({ v: { valeur: "2026-12-15T10:00:00Z" } });
  });

  it("une opération ou un argument hors de la liste est refusé au chargement ; l'agenda d'un chevauchement est une lecture de voir_agenda", () => {
    const v = (etapes: Json[]) => () => verifier(graphe(etapes));
    expect(v([calc("x", "division", { a: k(1), b: k(2) })])).toThrow(/calcul invalide/);
    expect(v([calc("x", "addition", { a: k(1) })])).toThrow(/arguments du calcul invalides/);
    expect(v([calc("x", "addition", { a: k(1), b: k(2), c: k(3) })])).toThrow(/arguments du calcul invalides/);
    expect(v([calc("x", "addition", { a: { horloge: "demain" }, b: k(2) })])).toThrow(/argument « a » invalide/);
    expect(v([calc("x", "addition", { a: { code: "1+1" }, b: k(2) })])).toThrow(/argument « a » invalide/);
    const creneau = { debut: k(DEBUT), fin: k(FIN) };
    expect(v([calc("x", "chevauchement", { ...creneau, agenda: k("[]") })])).toThrow(/n'est pas une lecture de l'agenda/);
    const mails = [mapping("prep", { requete: { template: "x" } }), { type: "tool", id: "lu", toolId: "clone_chercher_mails" }];
    expect(v([...mails, calc("x", "chevauchement", { ...creneau, agenda: { step: "lu", path: "contenu" } })])).toThrow(/n'est pas une lecture de l'agenda/);
  });

  it("une date tirée de l'horloge et de constantes n'est pas souillée : sans le titulaire, elle remplit « debut » ; tirée de l'entrée ou d'un contenu lu, non", async () => {
    const { titulaire } = await inscrire("w4-horloge@exemple.fr");
    const rappel = (date: Json) =>
      graphe(
        [
          calc("jour", "date_plus_jours", { date, jours: k(1) }),
          calc("debut", "instant", { date: { step: "jour", path: "valeur" }, heure: k("09:00") }),
          calc("fin", "instant_plus_minutes", { instant: { step: "debut", path: "valeur" }, minutes: k(15) }),
          mapping("rappel-prepare", { titre: { template: "Rappel" }, debut: { step: "debut", path: "valeur" }, fin: { step: "fin", path: "valeur" } }),
          { type: "tool", id: "rappel", toolId: "clone_creer_evenement" },
        ],
        { type: "object", properties: { jour: { type: "string" } } },
      );
    // L'horloge : rien n'attend le titulaire, une routine peut le lancer.
    expect(besoinDuTitulaire(verifier(rappel({ horloge: "aujourdhui" })) as never)).toBe(false);
    expect(besoinDuTitulaire(verifier(rappel({ initData: true, path: "jour" })) as never)).toBe(true);
    const r = await injecte(rappel({ horloge: "aujourdhui" }), () => lancer(titulaire, {}, false));
    expect(r.etat).toBe("en_pause");
    const [p] = await propositions(titulaire, r.id);
    expect(p).toMatchObject({ outil: "creer_evenement", motif: "routine" });
    // Demain à 09:00 chez le titulaire (son fuseau), calculé ici de la même horloge.
    const attendu = await dans(titulaire, async (m) => {
      const jour = new Intl.DateTimeFormat("en-CA", { timeZone: vrai(m).config().fuseau, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
      const demain = new Date(Date.parse(`${jour}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
      return new Date(workflows.instantLocal(demain, "09:00", vrai(m).config().fuseau)!).toISOString().replace(".000Z", "Z");
    });
    expect(await entreeProposee(titulaire, p.id)).toMatchObject({ titre: "Rappel", debut: attendu });
    // La même date tirée de l'entrée d'un workflow que le titulaire n'a pas lancé : souillée, elle ne remplit pas « debut ».
    const s = await injecte(rappel({ initData: true, path: "jour" }), () => lancer(titulaire, { jour: "2026-12-20" }, false));
    expect(s.etat).toBe("echec");
    expect(await propositions(titulaire, s.id)).toEqual([]);
    expect(await compteur(titulaire, "workflows_echecs_contenu_recu")).toBe(1);
    // Lancée par le titulaire : sa date passe.
    expect((await injecte(rappel({ initData: true, path: "jour" }), () => lancer(titulaire, { jour: "2026-12-20" }))).etat).toBe("en_pause");
    // Tirée d'un contenu lu : refusée dès le chargement.
    const lu = rappel({ step: "lu", path: "contenu" });
    lu.graph.unshift(mapping("prep", { requete: { template: "facture" } }), { type: "tool", id: "lu", toolId: "clone_chercher_mails" });
    expect(() => verifier(lu)).toThrow(/un contenu lu ne remplit pas « debut »/);
  });
});

describe("le chevauchement dans F9 : aucune double réservation", () => {
  async function preparer(courriel: string) {
    const t = await inscrire(courriel);
    await dans(t.titulaire, async (m) => {
      m.sql(
        "INSERT INTO mails (sens, de_c, a_c, sujet_c, corps_c, le, lu) VALUES ('recu', ?, ?, ?, ?, ?, 0)",
        await m.c("Julie <julie@exemple.fr>", "mails:de"), await m.c(courriel, "mails:a"), await m.c("Demande de rendez-vous", "mails:sujet"), await m.c("Bonjour, pourrions-nous nous voir mardi ?", "mails:corps"), Date.now(),
      );
    });
    return t;
  }
  const occupe = (titulaire: string, debut: string, fin: string) =>
    dans(titulaire, async (m) => {
      m.sql("INSERT INTO evenements (titre_c, debut, fin, cree_le, externe) VALUES (?, ?, ?, 1, ?)", await m.c("Déjà pris", "evenements:titre"), debut, fin, `essai-${crypto.randomUUID()}`);
    });

  it("le créneau déjà pris : arrêté avant la rédaction, rien n'est proposé", async () => {
    const { titulaire } = await preparer("w4-f9-pris@exemple.fr");
    // Commencé la veille au soir, fini pendant le créneau : la fenêtre de lecture le voit.
    await occupe(titulaire, "2026-12-14T20:00:00Z", "2026-12-15T10:30:00Z");
    const r = await lancer(titulaire, ENTREE_F9, true, F9);
    expect(r.etat).toBe("echec");
    expect(await trace(titulaire, r.id)).toEqual(["outil:chercher_mails:lu", "outil:voir_agenda:lu", "fin::echec"]);
    expect(await redactions()).toEqual([]);
    expect(await propositions(titulaire, r.id)).toEqual([]);
    expect(await compteur(titulaire, "workflows_echecs_creneau_pris")).toBe(1);
  });

  it("le créneau pris pendant que la réponse attendait : au « oui », l'agenda est relu, l'événement n'est pas proposé", async () => {
    const { jeton, titulaire } = await preparer("w4-f9-double@exemple.fr");
    const r = await lancer(titulaire, ENTREE_F9, true, F9);
    expect(r.etat).toBe("en_pause");
    const [reponse] = await propositions(titulaire, r.id);
    expect(reponse.outil).toBe("envoyer_mail");
    await occupe(titulaire, "2026-12-15T10:30:00Z", "2026-12-15T11:30:00Z");
    await decider(jeton, titulaire, reponse.id, "oui");
    expect((await etat(titulaire, r.id)).etat).toBe("echec");
    expect(await trace(titulaire, r.id)).toEqual(["outil:chercher_mails:lu", "outil:voir_agenda:lu", "outil:envoyer_mail:proposer", "reprise:workflow:valide", "outil:voir_agenda:lu", "fin::echec"]);
    expect((await propositions(titulaire, r.id)).map((x) => x.outil)).toEqual(["envoyer_mail"]);
    expect(await crees(titulaire)).toEqual([]);
    expect(await compteur(titulaire, "workflows_echecs_creneau_pris")).toBe(1);
  });

  it("F9 avec une heure locale (sans fuseau) : lue dans le fuseau du titulaire pour la fenêtre et le chevauchement", async () => {
    const LOCAL = { ...ENTREE_F9, debut: "2026-12-15T10:00:00", fin: "2026-12-15T11:00:00" };
    // Libre : la réponse est proposée, au créneau tel que le titulaire l'a donné.
    const libre = await preparer("w4-f9-local@exemple.fr");
    const r = await lancer(libre.titulaire, LOCAL, true, F9);
    expect(r.etat).toBe("en_pause");
    expect(await trace(libre.titulaire, r.id)).toEqual(["outil:chercher_mails:lu", "outil:voir_agenda:lu", "outil:envoyer_mail:proposer"]);
    expect(JSON.stringify(JSON.parse((await redactions())[0].corps).messages)).toContain("<slot>2026-12-15T10:00:00 to 2026-12-15T11:00:00</slot>");
    // 10:00 à Paris, 09:00 UTC : un événement de 08:30 à 09:30 UTC le chevauche (lu en UTC, le créneau semblerait libre).
    const pris = await preparer("w4-f9-local-pris@exemple.fr");
    await occupe(pris.titulaire, "2026-12-15T08:30:00Z", "2026-12-15T09:30:00Z");
    const s = await lancer(pris.titulaire, LOCAL, true, F9);
    expect(s.etat).toBe("echec");
    expect(await trace(pris.titulaire, s.id)).toEqual(["outil:chercher_mails:lu", "outil:voir_agenda:lu", "fin::echec"]);
    expect(await compteur(pris.titulaire, "workflows_echecs_creneau_pris")).toBe(1);
  });

  it("F9 chez un titulaire à l'ouest d'UTC (America/New_York) : un rendez-vous dans le créneau local est vu, rien n'est proposé", async () => {
    const LOCAL = { ...ENTREE_F9, debut: "2026-12-15T10:00:00", fin: "2026-12-15T11:00:00" };
    const { titulaire } = await preparer("w4-f9-new-york@exemple.fr");
    await dans(titulaire, async (m) => {
      vrai(m).poserConfig({ ...vrai(m).config(), fuseau: "America/New_York" });
    });
    // 10:15 à 10:45 à New York, 15:15 à 15:45 UTC : après 11:00 lu sans fuseau, mais dans le créneau.
    await occupe(titulaire, "2026-12-15T15:15:00Z", "2026-12-15T15:45:00Z");
    const r = await lancer(titulaire, LOCAL, true, F9);
    expect(r.etat).toBe("echec");
    expect(await trace(titulaire, r.id)).toEqual(["outil:chercher_mails:lu", "outil:voir_agenda:lu", "fin::echec"]);
    expect(await propositions(titulaire, r.id)).toEqual([]);
    expect(await compteur(titulaire, "workflows_echecs_creneau_pris")).toBe(1);
  });

  it("un agenda illisible compte comme pris, jamais comme libre", async () => {
    const { titulaire } = await inscrire("w4-agenda-illisible@exemple.fr");
    // Un événement aux heures illisibles.
    await dans(titulaire, async (m) => {
      m.sql("INSERT INTO evenements (titre_c, debut, fin, cree_le, externe) VALUES (?, ?, ?, 1, ?)", await m.c("x", "evenements:titre"), "2026-12-15T09:00:00Z", "demain", "essai-illisible");
    });
    const g = graphe(
      [
        mapping("agenda-prepare", { du: { template: "2026-12-15T00:00:00Z" }, au: { template: "2026-12-15T23:00:00Z" } }),
        { type: "tool", id: "agenda", toolId: "clone_voir_agenda" },
        calc("libre", "chevauchement", { debut: { const: "2026-12-15T16:00:00Z" }, fin: { const: "2026-12-15T17:00:00Z" }, agenda: { step: "agenda", path: "contenu" } }),
      ],
    );
    const r = await injecte(g, () => lancer(titulaire, {}));
    expect(r.etat).toBe("echec");
    expect(await compteur(titulaire, "workflows_echecs_creneau_pris")).toBe(1);
  });
});

describe("les pièces jointes d'un mail", () => {
  const ENTREE_PIECES = { type: "object", properties: { pieces: { type: "array", maxItems: 3, items: { type: "integer" } }, texte: { type: "string" } } };
  const avecPieces = (source: Json) =>
    graphe([mapping("envoi-prepare", { a: { titulaire: "courriel" }, sujet: { template: "Vos documents" }, corps: { template: "Ci-joint." }, pieces: source }), envoi()], ENTREE_PIECES);

  it("au chargement : seulement une liste de numéros de l'entrée (trois au plus) ou une constante du graphe", () => {
    expect(() => verifier(avecPieces({ initData: true, path: "pieces" }))).not.toThrow();
    expect(() => verifier(avecPieces({ const: [12, 13] }))).not.toThrow();
    const lu = avecPieces({ step: "lu", path: "contenu" });
    lu.graph.unshift(mapping("prep", { requete: { template: "facture" } }), { type: "tool", id: "lu", toolId: "clone_chercher_mails" });
    expect(() => verifier(lu)).toThrow(/« pieces » ne vient que de l'entrée ou du graphe/);
    for (const source of [{ template: "${initData.texte}" }, { initData: true, path: "texte" }, { const: [1, 2, 3, 4] }, { const: [1, 1] }, { const: [0] }, { const: ["1"] }, { const: 5 }])
      expect(() => verifier(avecPieces(source)), JSON.stringify(source)).toThrow(/« pieces » ne vient que de l'entrée ou du graphe/);
    const large = avecPieces({ initData: true, path: "pieces" });
    large.inputSchema.properties.pieces.maxItems = 4;
    expect(() => verifier(large)).toThrow(/« pieces » ne vient que de l'entrée ou du graphe/);
    // Un élément de boucle ne les choisit pas non plus.
    const boucle = graphe(
      [{ type: "foreach", id: "chaque", max: 5, items: { initData: true, path: "clients" }, steps: [mapping("prep", { a: { element: true, path: "courriel" }, sujet: { template: "x" }, corps: { template: "y" }, pieces: { element: true, path: "nom" } }), envoi()] }],
      ENTREE_CLIENTS,
    );
    expect(() => verifier(boucle)).toThrow(/« pieces » ne vient que de l'entrée ou du graphe/);
    // Seulement dans la correspondance juste avant l'envoi d'un mail : devant un autre outil, une condition, ou rien, refusé.
    const ailleurs = (suite: Json[]) => graphe([mapping("prep", { titre: { template: "x" }, debut: { template: "y" }, fin: { template: "z" }, pieces: { const: [1] } }), ...suite], ENTREE_PIECES);
    expect(() => verifier(ailleurs([{ type: "tool", id: "evt", toolId: "clone_creer_evenement" }]))).toThrow(/« pieces » ne précède que l'envoi d'un mail/);
    expect(() => verifier(ailleurs([]))).toThrow(/« pieces » ne précède que l'envoi d'un mail/);
    expect(() => verifier(ailleurs([{ type: "conditional", id: "si", steps: [envoi()], predicates: [{ op: "exists", value: { path: "inputData.titre" } }] }]))).toThrow(
      /« pieces » ne précède que l'envoi d'un mail/,
    );
    // Sans le titulaire, des pièces de l'entrée : le graphe a besoin de lui.
    expect(besoinDuTitulaire(verifier(avecPieces({ initData: true, path: "pieces" })) as never)).toBe(true);
    expect(besoinDuTitulaire(verifier(avecPieces({ const: [1] })) as never)).toBe(false);
  });

  /** Un pdf gardé chez le premier agent, donné par le titulaire ; rend son numéro. */
  const deposer = (titulaire: string, nom: string) =>
    dans(titulaire, async (m) => {
      const v = vrai(m);
      const pret = await documents.preparer(v, 1, documents.prochainDocument(v), { nom, type: "application/pdf", octets: pdf([nom]), decoupe: { morceaux: [], longueur: 0 } });
      return (await documents.inscrire(v, [pret]))[0].id as number;
    });

  /** L'outil d'envoi qui déclare les pièces (l'autre part de W4), le temps de l'essai. */
  async function avecLOutil<T>(f: () => Promise<T>): Promise<T> {
    const def = OUTILS_CLONE.find((o) => o.nom === "envoyer_mail")!;
    const props = (def.schema as { properties: Record<string, unknown> }).properties;
    const deja = Object.hasOwn(props, "pieces");
    if (!deja) props.pieces = { type: "array", items: { type: "integer" } };
    try {
      return await f();
    } finally {
      if (!deja) delete props.pieces;
    }
  }
  /** Un titulaire dont le clone envoie seul au titulaire lui-même (autonomie « agir », un envoi déjà validé). */
  async function envoieSeul(courriel: string) {
    const t = await inscrire(courriel);
    expect((await appel("/autonomie", t.jeton, { domaine: "mails", genre: "envoyer", niveau: "agir" }, "PUT")).statut).toBe(200);
    await dans(t.titulaire, async (m) => {
      m.sql("INSERT INTO episodes (domaine, genre, resume_c, resultat, le) VALUES ('mails', 'envoyer', ?, 'valide', ?)", await m.c("envoyer_mail {}", "episodes:resume"), Date.now());
    });
    return t;
  }

  it("un mail qui porte des pièces est toujours proposé, même quand le même mail sans pièce partirait seul", async () => {
    const { titulaire } = await envoieSeul("w4-pieces-propose@exemple.fr");
    // De vrais documents du titulaire : le sas refuse un numéro qui ne désigne rien.
    const [a, b, c] = [await deposer(titulaire, "devis.pdf"), await deposer(titulaire, "plan.pdf"), await deposer(titulaire, "contrat.pdf")];
    await avecLOutil(async () => {
      const sans = await injecte(avecPieces({ const: [] }), () => lancer(titulaire, {}));
      expect(sans.etat).toBe("finie");
      expect(await envoyes(titulaire)).toBe(1);
      const avec = await injecte(avecPieces({ const: [a] }), () => lancer(titulaire, {}));
      expect(avec.etat).toBe("en_pause");
      const [p] = await propositions(titulaire, avec.id);
      // Le motif « pieces », jamais « routine » : hors lot l'un comme l'autre, mais c'est ce que l'écran doit dire.
      expect(p).toMatchObject({ outil: "envoyer_mail", raison: workflows.RAISON_PIECES, motif: "pieces", etat: "en_attente" });
      expect(await entreeProposee(titulaire, p.id)).toMatchObject({ pieces: [a] });
      expect(await envoyes(titulaire)).toBe(1);
      // De l'entrée du titulaire, de même.
      const entree = await injecte(avecPieces({ initData: true, path: "pieces" }), () => lancer(titulaire, { pieces: [b, c] }));
      expect(entree.etat).toBe("en_pause");
      expect(await entreeProposee(titulaire, (await propositions(titulaire, entree.id))[0].id)).toMatchObject({ pieces: [b, c] });
    });
  });

  it("des pièces de l'entrée d'un workflow que le titulaire n'a pas lancé : refusées à l'exécution, rien ne part", async () => {
    const { titulaire } = await envoieSeul("w4-pieces-recues@exemple.fr");
    await avecLOutil(async () => {
      const r = await injecte(avecPieces({ initData: true, path: "pieces" }), () => lancer(titulaire, { pieces: [3] }, false));
      expect(r.etat).toBe("echec");
      expect(await propositions(titulaire, r.id)).toEqual([]);
      expect(await compteur(titulaire, "workflows_echecs_pieces_recues")).toBe(1);
    });
    expect(await envoyes(titulaire)).toBe(0);
  });

  it("un outil d'envoi qui ne déclare pas les pièces : le mail ne part pas sans elles", async () => {
    const { titulaire } = await envoieSeul("w4-pieces-sans-outil@exemple.fr");
    const def = OUTILS_CLONE.find((o) => o.nom === "envoyer_mail")!;
    const props = (def.schema as { properties: Record<string, unknown> }).properties;
    const garde = props.pieces;
    delete props.pieces;
    try {
      const r = await injecte(avecPieces({ const: [7] }), () => lancer(titulaire, {}));
      expect(r.etat).toBe("echec");
      expect(await compteur(titulaire, "workflows_echecs_pieces_sans_outil")).toBe(1);
    } finally {
      if (garde !== undefined) props.pieces = garde;
    }
    expect(await envoyes(titulaire)).toBe(0);
  });
});

describe("la porte unique des outils, gardée aussi à l'exécution", () => {
  it("un outil sans correspondance devant lui (en tête, dans une branche, dans le corps d'une boucle) : échec, rien ne part", async () => {
    const { titulaire } = await inscrire("w4-porte@exemple.fr");
    const cas = [
      graphe([envoi()]),
      graphe([{ type: "calcul", id: "c", op: "addition", args: { a: { const: 1 }, b: { const: 1 } } }, { type: "conditional", id: "si", steps: [envoi()], predicates: [{ op: "exists", value: { path: "inputData.valeur" } }] }]),
      graphe([{ type: "foreach", id: "chaque", max: 5, items: { initData: true, path: "clients" }, steps: [envoi()] }], ENTREE_CLIENTS),
    ];
    for (const g of cas) expect(() => verifier(g)).toThrow(/ne suit pas une correspondance/);
    const entrees = [{ texte: "x" }, { texte: "x" }, { clients: clients(1) }];
    for (const [i, g] of cas.entries()) {
      const r = await injecte(g, () => lancer(titulaire, entrees[i]), false);
      expect(r.etat, String(i)).toBe("echec");
      expect(await trace(titulaire, r.id)).toEqual(["fin::echec"]);
    }
    expect(await compteur(titulaire, "workflows_echecs_sans_correspondance")).toBe(3);
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM a_valider")).toEqual([{ n: 0 }]);
    expect(await envoyes(titulaire)).toBe(0);
  });
});

describe("les contrôles du lancement descendent dans les boucles", () => {
  /** Une relance à chaque client, au titulaire lui-même ou à l'adresse de l'entrée. */
  const ENTREE = { ...structuredClone(ENTREE_CLIENTS), properties: { ...structuredClone(ENTREE_CLIENTS.properties), courriel: { type: "string", format: "email" } } };
  const corps = (a: Json) => graphe([{ type: "foreach", id: "chaque", max: 5, items: { initData: true, path: "clients" }, steps: [mapping("prep", { a, sujet: { template: "x" }, corps: { template: "y" } }), envoi()] }], ENTREE);

  it("l'adresse du titulaire et les adresses de l'entrée reprises dans le corps d'une boucle sont vues", () => {
    expect(utiliseLeTitulaire(verifier(corps({ titulaire: "courriel" })) as never)).toBe(true);
    expect(adressesControlees(verifier(corps({ initData: true, path: "courriel" })) as never)).toEqual(["courriel"]);
    expect(utiliseLeTitulaire(verifier(corps({ element: true, path: "courriel" })) as never)).toBe(false);
  });

  it("un outil du corps hors des droits de l'agent : le workflow est inconnu pour lui, rien n'est écrit", async () => {
    const { titulaire } = await inscrire("w4-droits-boucle@exemple.fr");
    const avec = (outils: string[]) =>
      injecte(relances(), () => dans(titulaire, async (m) => workflows.lancer(vrai(m), ESSAI, { clients: clients(1) }, { parLeTitulaire: true, droits: { outils, applications: [], lecture: false } }))) as Promise<Json>;
    expect(await avec(["chercher_mails"])).toEqual({ refus: "inconnu" });
    expect(await lignes(titulaire, "SELECT COUNT(*) AS n FROM workflows")).toEqual([{ n: 0 }]);
    expect(await avec(["envoyer_mail"])).toHaveProperty("id");
  });
});

describe("un élément qui échoue après une proposition", () => {
  /** Un rendez-vous par client, à la date donnée : un client à la date illisible fait échouer son élément. */
  const ENTREE_DATES = {
    type: "object",
    properties: {
      clients: {
        type: "array",
        maxItems: 5,
        items: { type: "object", properties: { nom: { type: "string", maxLength: 40 }, courriel: { type: "string", format: "email" }, quand: { type: "string", maxLength: 20 } }, required: ["nom", "courriel", "quand"] },
      },
    },
    required: ["clients"],
  };
  const parDate = graphe(
    [
      {
        type: "foreach",
        id: "chaque",
        max: 5,
        items: { initData: true, path: "clients" },
        steps: [
          calc("veille", "date_plus_jours", { date: { element: true, path: "quand" }, jours: k(-1) }),
          mapping("prep", { a: { element: true, path: "courriel" }, sujet: { template: "Demain" }, corps: { template: "À demain, ${element.nom}." } }),
          envoi(),
        ],
      },
    ],
    ENTREE_DATES,
  );

  it("le workflow en échec : la proposition d'un élément n'est plus validable, ni seule ni pour tout le workflow ; le mail parti seul est annulé, son texte retiré du journal", async () => {
    const courriel = "w4-echec-apres-proposition@exemple.fr";
    const { jeton, titulaire } = await boiteQuiEnvoieSeule(courriel);
    // Le premier élément écrit au titulaire lui-même : son mail part seul, dans sa fenêtre. Le deuxième propose (un destinataire
    // inconnu) ; le troisième échoue (une date illisible).
    const liste = [
      { nom: "Julie", courriel, quand: "2026-12-20" },
      { nom: "Paul", courriel: "client2@exemple.fr", quand: "2026-12-21" },
      { nom: "Zoé", courriel: "client3@exemple.fr", quand: "bientôt" },
    ];
    const r = await injecte(parDate, () => lancer(titulaire, { clients: liste }));
    expect(r.etat).toBe("echec");
    expect(await trace(titulaire, r.id)).toEqual(["outil:envoyer_mail:agir", "outil:envoyer_mail:proposer", "fin::echec"]);
    const [p] = await propositions(titulaire, r.id);
    expect(p).toMatchObject({ outil: "envoyer_mail", etat: "en_attente" });
    expect((await entreeProposee(titulaire, p.id)).a).toBe("client2@exemple.fr");
    // Le vrai mail parti seul : annulé dans sa fenêtre, son texte retiré du journal (le reste de son résumé gardé).
    const [mail] = await mailsEcrits(titulaire);
    expect(mail).toMatchObject({ etat: "annule", entree: null });
    expect(mail.resume).toMatch(/^envoyer_mail \{/);
    expect(mail.resume).not.toContain("À demain");
    expect(JSON.parse(mail.resume.slice(mail.resume.indexOf(" ") + 1))).not.toHaveProperty("corps");
    expect(await compteur(titulaire, "workflows_propositions_closes")).toBe(1);
    expect(await compteur(titulaire, "workflows_envois_annules")).toBe(1);
    // « Tout valider pour ce workflow » l'écarte ; un « oui » seul est refusé ; elle n'est plus dans « À valider ».
    expect((await appel("/a-valider/workflow", jeton, { workflow: r.id, ids: [p.id] })).corps).toEqual({ valides: [], ecartes: [p.id] });
    expect((await appel(`/a-valider/${p.id}`, jeton, { decision: "oui" })).statut).not.toBe(200);
    expect(((await appel("/a-valider", jeton)).corps as Json[]).some((x) => x.id === p.id)).toBe(false);
    expect((await propositions(titulaire, r.id)).map((x) => x.etat)).toEqual(["expire"]);
    expect(await envoyes(titulaire)).toBe(0);
    expect(await ecrituresGmail()).toEqual([]);
  });
});

describe("les clôtures d'un workflow et les mails envoyés seuls", () => {
  /** Un mail par client, envoyé seul quand il va au titulaire lui-même. */
  const parClient = graphe(
    [
      {
        type: "foreach",
        id: "chaque",
        max: 5,
        items: { initData: true, path: "clients" },
        steps: [mapping("prep", { a: { element: true, path: "courriel" }, sujet: { template: "Note" }, corps: { template: "Note privée pour ${element.nom}." } }), envoi()],
      },
    ],
    ENTREE_CLIENTS,
  );

  it("arrêté après le passage de l'arrêt de la demande : le mail écrit entre-temps est annulé, compté une fois sur la carte", async () => {
    const courriel = "w4-arret-apres@exemple.fr";
    const { titulaire } = await boiteQuiEnvoieSeule(courriel);
    const DEMANDE = "demande-w4-arret";
    await lignes(titulaire, "INSERT INTO taches (id, origine, gamme, etat, credits, cree_le, trace) VALUES (?, 'titulaire', 'standard', 'en_cours', 0, ?, ?)", DEMANDE, Date.now(), DEMANDE);
    // L'arrêt de la demande noté juste après le premier mail, comme si arret.annulerEnvois venait de passer sans le voir.
    await lignes(titulaire, `CREATE TRIGGER arret_apres AFTER INSERT ON sorties BEGIN UPDATE taches SET arret_le = 1 WHERE id = '${DEMANDE}'; END`);
    const liste = [{ nom: "Julie", courriel }, { nom: "Paul", courriel }];
    const bilan = await dans(titulaire, async (m) => {
      const v = vrai(m);
      v.enCours = { debut: Date.now(), tache: DEMANDE, agent: 1, genre: "demande" };
      try {
        const r = (await injecte(parClient, () => workflows.lancer(v, ESSAI, { clients: liste }, { parLeTitulaire: true, parent: DEMANDE }))) as Json;
        // L'arrêt de la demande, rejoué après : plus rien à annuler.
        const encore = await arret.annulerEnvois(v, DEMANDE);
        return { r, encore, carte: arret.bilanArret(v, DEMANDE) };
      } finally {
        vrai(m).enCours = undefined;
      }
    });
    expect(bilan.r.etat).toBe("abandonnee");
    expect(await trace(titulaire, bilan.r.id)).toEqual(["outil:envoyer_mail:agir", "fin::abandonnee"]);
    const [mail] = await mailsEcrits(titulaire);
    expect(mail).toMatchObject({ etat: "annule", entree: null });
    expect(mail.resume).not.toContain("Note privée");
    expect(bilan.encore).toBe(0);
    expect(bilan.carte.annules).toBe(1);
    expect(await compteur(titulaire, "arrets_envois_annules")).toBe(1);
    expect(await compteur(titulaire, "workflows_envois_annules")).toBe(0);
    expect(await ecrituresGmail()).toEqual([]);
  });

  it("arrêté par le titulaire en pause : ses mails sont annulés et comptés par l'arrêt de la route, une seule fois", async () => {
    const courriel = "w4-arret-route@exemple.fr";
    const { jeton, titulaire } = await boiteQuiEnvoieSeule(courriel);
    const r = await injecte(parClient, () => lancer(titulaire, { clients: [{ nom: "Julie", courriel }] }));
    expect(r.etat).toBe("en_pause");
    expect((await appel("/taches/arreter", jeton, { tache: r.id })).corps).toEqual({ etat: "abandonnee", annules: 1 });
    expect((await mailsEcrits(titulaire)).map((x) => x.etat)).toEqual(["annule"]);
    expect(await compteur(titulaire, "arrets_envois_annules")).toBe(1);
  });

  /** Un seul mail, dernière étape du workflow, envoyé seul au titulaire lui-même. */
  const noteSeule = graphe(
    [mapping("prep", { a: { initData: true, path: "courriel" }, sujet: { template: "Note" }, corps: { template: "Note privée seule." } }), envoi()],
    { type: "object", properties: { courriel: { type: "string", format: "email" } }, required: ["courriel"] },
  );
  const retenue = async (corps: Json) => (await (await env.FAUX.fetch("https://x/__retenue", { method: "POST", body: JSON.stringify(corps) })).json()) as { retenues: number };
  const retenues = async () => ((await (await env.FAUX.fetch("https://x/__retenue")).json()) as { retenues: number }).retenues;

  for (const [cas, g, entree] of [
    ["de la dernière étape", noteSeule, (c: string) => ({ courriel: c })],
    ["du dernier élément d'une boucle", parClient, (c: string) => ({ clients: [{ nom: "Julie", courriel: c }] })],
  ] as const)
    it(`arrêté par le titulaire pendant l'envoi seul ${cas} : le workflow est abandonné, le mail annulé, rien ne part chez Gmail`, async () => {
      const courriel = `w4-arret-dernier-${g === parClient ? "boucle" : "etape"}@exemple.fr`;
      const { jeton, titulaire } = await boiteQuiEnvoieSeule(courriel);
      // Le jeton d'accès échu : l'envoi attend chez Google son renouvellement, que l'essai retient le temps de l'arrêt.
      await dans(titulaire, async (m) => {
        const l = (m.sql("SELECT jetons_c FROM comptes WHERE fournisseur = 'google'") as { jetons_c: string }[])[0];
        const j = JSON.parse(await m.d(l.jetons_c, "comptes:google"));
        m.sql("UPDATE comptes SET jetons_c = ? WHERE fournisseur = 'google'", await m.c(JSON.stringify({ ...j, expire: 0 }), "comptes:google"));
      });
      await retenue({ jeton: true, remettre: true });
      let r: Promise<Json> | undefined;
      try {
        r = injecte(g, () => lancer(titulaire, entree(courriel)));
        for (let i = 0; i < 400 && (await retenues()) < 1; i++) await new Promise((x) => setTimeout(x, 5));
        expect(await retenues()).toBe(1);
        const [{ id }] = (await lignes(titulaire, "SELECT id FROM workflows WHERE etat = 'en_cours'")) as { id: string }[];
        // L'arrêt voit le workflow en cours, et pas encore son mail : rien à annuler de son côté.
        expect((await appel("/taches/arreter", jeton, { tache: id })).corps).toEqual({ etat: "arretee", annules: 0 });
      } finally {
        await retenue({ jeton: false });
      }
      const fin = await r!;
      expect(fin.etat).toBe("abandonnee");
      expect(await trace(titulaire, fin.id)).toEqual(["outil:envoyer_mail:agir", "fin::abandonnee"]);
      expect(await etat(titulaire, fin.id)).toMatchObject({ etat: "abandonnee" });
      expect(await lignes(titulaire, "SELECT etat FROM taches WHERE id = ?", fin.id)).toEqual([{ etat: "arretee" }]);
      const [mail] = await mailsEcrits(titulaire);
      expect(mail).toMatchObject({ etat: "annule", entree: null });
      expect(mail.resume).not.toContain("Note privée");
      // Compté une seule fois, à la clôture : l'arrêt de la route ne l'avait pas vu.
      expect(await compteur(titulaire, "arrets_envois_annules")).toBe(1);
      expect(await compteur(titulaire, "workflows_envois_annules")).toBe(0);
      expect((await lignes(titulaire, "SELECT COUNT(*) AS n FROM echeances WHERE genre = 'workflow'"))[0].n).toBe(0);
      // La fenêtre passée, l'alarme ne fait rien partir.
      await lignes(titulaire, "UPDATE echeances SET quand = 0 WHERE genre = 'envoi'");
      await runDurableObjectAlarm(await instanceDe(env, titulaire, "europe"));
      expect(await ecrituresGmail()).toEqual([]);
      expect(await envoyes(titulaire)).toBe(0);
    });

  it("clos par la nuit ou par un clone arrêté (appels synchrones) : le mail annulé, son texte retiré du journal juste après", async () => {
    const courriel = "w4-clotures-synchrones@exemple.fr";
    const { titulaire } = await boiteQuiEnvoieSeule(courriel);
    // Un clone arrêté : la reprise due du premier abandonnée.
    const a = await injecte(parClient, () => lancer(titulaire, { clients: [{ nom: "Julie", courriel }] }));
    expect((await etat(titulaire, a.id)).etat).toBe("prete");
    await dans(titulaire, async (m) => {
      const [{ id }] = m.sql("SELECT id FROM echeances WHERE genre = 'workflow' AND donnees LIKE ?", `%${a.id}%`) as { id: number }[];
      m.sql("UPDATE echeances SET quand = 0 WHERE id = ?", id);
      workflows.abandonnerDues(vrai(m), "coupure");
    });
    expect((await etat(titulaire, a.id)).etat).toBe("abandonnee");
    // La nuit : le second, en pause depuis trop longtemps.
    const b = await injecte(parClient, () => lancer(titulaire, { clients: [{ nom: "Paul", courriel }] }));
    expect((await etat(titulaire, b.id)).etat).toBe("prete");
    await dans(titulaire, async (m) => workflows.purger(vrai(m), Date.now() + 8 * 86_400_000));
    expect((await etat(titulaire, b.id)).etat).toBe("abandonnee");
    const ecrits = await mailsEcrits(titulaire);
    expect(ecrits.map((x) => x.etat)).toEqual(["annule", "annule"]);
    await bientot(async () => (await mailsEcrits(titulaire)).every((x) => !x.resume.includes("Note privée")));
    expect(await compteur(titulaire, "workflows_envois_annules")).toBe(2);
    expect(await ecrituresGmail()).toEqual([]);
  });

  it("une panne en notant le mail d'une proposition de la boucle : comptée, la reprise va jusqu'au bout avec la décision de la proposition", async () => {
    const { titulaire } = await inscrire("w4-noter-envoi-panne@exemple.fr");
    const lire = await capturer(titulaire);
    await injecte(relances(), async () => {
      const r = await lancer(titulaire, { clients: clients(1) });
      expect(r.etat).toBe("en_pause");
      const [p] = await propositions(titulaire, r.id);
      const pannes = await compteur(titulaire, "workflows_pannes");
      await dans(titulaire, async (m) => {
        const v = vrai(m);
        // L'état reste lisible pour la reprise : seule sa lecture pendant la note du mail tombe en panne.
        v.d = async () => {
          throw new Error("panne");
        };
        try {
          m.sql("UPDATE a_valider SET etat = 'valide' WHERE id = ?", p.id);
          await workflows.apresDecision(v, r.id!, { item: p.id, episode: 999_999 });
        } finally {
          delete (v as Partial<VraiMagasin>).d;
        }
      });
      expect(await compteur(titulaire, "workflows_pannes")).toBe(pannes + 1);
      expect((await etat(titulaire, r.id)).etat).toBe("prete");
      // La reprise lit la décision dans « À valider » : l'élément reçoit « valide », le workflow finit.
      await jouer(titulaire, "workflow");
      expect((await etat(titulaire, r.id)).etat).toBe("finie");
      expect(await compteur(titulaire, "workflows_pannes")).toBe(pannes + 1);
      expect(await trace(titulaire, r.id)).toEqual(["outil:envoyer_mail:proposer", "reprise:workflow:boucle", "fin::finie"]);
      expect(dernier(await lire(), "chaque-client")).toEqual({ v: { elements: [{ issue: "valide", aValider: p.id }], nombre: 1 } });
    });
  });
});

describe("l'issue d'un élément après la reprise", () => {
  it("un mail validé puis annulé dans sa fenêtre : l'élément reprend avec « annule », jamais « valide »", async () => {
    const { jeton, titulaire } = await inscrire("w4-issue-annule@exemple.fr");
    for (const [code, ecriture] of [["code-gmail", false], ["code-ecriture", true]] as const) {
      const u = new URL((await appel("/comptes/lien", jeton, { service: "gmail", ...(ecriture ? { ecriture } : {}) })).corps.url);
      expect((await appel("/comptes/retour", jeton, { code, etat: u.searchParams.get("state") })).statut).toBe(200);
    }
    const lire = await capturer(titulaire);
    await injecte(relances(), async () => {
      const r = await lancer(titulaire, { clients: clients(2) });
      expect(r.etat).toBe("en_pause");
      const [p1, p2] = await propositions(titulaire, r.id);
      const oui = await appel(`/a-valider/${p1.id}`, jeton, { decision: "oui" });
      expect(oui.corps, JSON.stringify(oui.corps)).toHaveProperty("envoi");
      await (await instanceDe(env, titulaire, "europe")).annulerEnvoi(oui.corps.envoi);
      expect((await appel(`/a-valider/${p2.id}`, jeton, { decision: "oui" })).statut).toBe(200);
      await jouer(titulaire, "envoi");
      await jouer(titulaire, "workflow");
      expect((await etat(titulaire, r.id)).etat).toBe("finie");
      expect(dernier(await lire(), "chaque-client")).toEqual({
        v: { elements: [{ issue: "annule", aValider: p1.id }, { issue: "valide", aValider: p2.id }], nombre: 2 },
      });
    });
  });
});
