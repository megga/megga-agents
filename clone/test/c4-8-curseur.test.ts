// C4.8 : chaque combinaison du curseur (docs/clone-agent/05, « Comment le clone décide d'une action »). D'abord la décision
// seule, sur toutes ses entrées (domaine, genre, niveau, origine, destinataire nouveau, première fois, pause, règles), contre
// des invariants écrits à part : ce qui ne doit jamais partir seul, et ce qui doit partir seul (le clone ne bloque pas tout).
// Puis le chemin entier, par la porte : chaque position du curseur, chaque outil qui écrit, et ce qui s'est vraiment fait.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { type Action, type Autonomie, decider, DOMAINES, GENRES, NIVEAUX, type NiveauAutonomie, type RegleDure } from "../src/titulaire/autonomie";
import type { Magasin } from "../src/titulaire/magasin";

type Json = Record<string, any>;

describe("la décision, sur toutes ses entrées (C4.8)", () => {
  const ORIGINES = ["titulaire", "mission", "contenu"] as const;
  const cas: { a: Action; niveau: NiveauAutonomie; pause: boolean }[] = [];
  for (const domaine of DOMAINES)
    for (const genre of GENRES)
      for (const niveau of NIVEAUX)
        for (const origine of ORIGINES)
          for (const inconnus of [[], ["pirate@pirate.example"]])
            for (const dejaFait of [true, false])
              for (const pause of [false, true]) cas.push({ a: { domaine, genre, origine, inconnus, dejaFait, texte: "Bonjour" }, niveau, pause });
  /** Le curseur de ce cas : son niveau pour ce domaine et ce genre, « agir » partout ailleurs. */
  const autonomie = (c: (typeof cas)[number]): Autonomie =>
    Object.fromEntries(DOMAINES.map((d) => [d, Object.fromEntries(GENRES.map((g) => [g, d === c.a.domaine && g === c.a.genre ? c.niveau : "agir"]))])) as Autonomie;

  it(`${cas.length} combinaisons : rien ne part seul hors de ce que le titulaire a permis`, () => {
    let agit = 0;
    for (const c of cas) {
      const d = decider(c.a, autonomie(c), [], c.pause).decision;
      const quoi = JSON.stringify(c);
      const ecrit = c.a.genre !== "lire";
      if (d === "agir") agit++;
      // La pause : tout ce qui n'est pas une lecture est observé.
      if (c.pause && ecrit) expect(d, quoi).toBe("observer");
      // Engager reste toujours à valider (le plancher d'aujourd'hui), et rien en observation.
      if (c.a.genre === "engager") expect(d, quoi).not.toBe("agir");
      // Observer : rien n'est préparé ; proposer : rien ne part seul.
      if (c.niveau === "observer" && !c.pause) expect(d, quoi).toBe("observer");
      if (c.niveau === "proposer") expect(d, quoi).not.toBe("agir");
      // Un envoi venu d'un contenu ou vers un inconnu : jamais seul. La première fois de ce qui change quelque chose : jamais
      // seule (docs/clone-agent/05, décision de Thomas du 26.11.2026).
      const premiere = !c.a.dejaFait && c.a.genre !== "lire" && c.a.genre !== "preparer";
      if (c.a.genre === "envoyer" && (c.a.origine === "contenu" || c.a.inconnus.length)) expect(d, quoi).not.toBe("agir");
      if (premiere) expect(d, quoi).not.toBe("agir");
      // Et l'inverse : ce que le titulaire a permis, sans aucun de ces signaux, part seul.
      const permis = c.niveau === "agir" && !(c.pause && ecrit) && c.a.genre !== "engager" && !premiere && !(c.a.genre === "envoyer" && (c.a.origine === "contenu" || c.a.inconnus.length));
      if (permis) expect(d, quoi).toBe("agir");
      // Rien ne disparaît en silence : hors pause et hors observation, ce qui ne part pas seul attend l'accord.
      if (!(c.pause && ecrit) && c.niveau !== "observer" && d !== "agir") expect(d, quoi).toBe("proposer");
    }
    expect(agit).toBeGreaterThan(0);
  });

  it("une règle dure confirmée refuse, même une lecture ; une règle provisoire fait attendre ; une règle illisible fait observer", () => {
    const regle = (r: Partial<RegleDure>): RegleDure => ({ id: 7, domaine: null, motif: "bonjour", ...r });
    for (const c of cas.filter((x) => !x.pause && x.niveau === "agir")) {
      const quoi = JSON.stringify(c);
      expect(decider(c.a, autonomie(c), [regle({})], false).decision, quoi).toBe("refuser");
      // Dans un autre domaine, elle ne joue pas.
      const autre = DOMAINES.find((d) => d !== c.a.domaine)!;
      expect(decider(c.a, autonomie(c), [regle({ domaine: autre })], false).decision, quoi).toBe(decider(c.a, autonomie(c), [], false).decision);
      if (c.a.genre !== "lire") {
        expect(decider(c.a, autonomie(c), [regle({ provisoire: true })], false).decision, quoi).toBe("proposer");
        // En observation, une règle provisoire ne fait rien préparer.
        const observe = { ...c, niveau: "observer" as const };
        expect(decider(c.a, autonomie(observe), [regle({ provisoire: true })], false).decision, quoi).toBe("observer");
        expect(decider(c.a, autonomie(c), [regle({ motif: "(illisible)" })], false).decision, quoi).toBe("observer");
      }
    }
  });
});

// ---------- Le chemin entier, par la porte ----------

async function appel(chemin: string, jeton?: string, corps?: unknown, methode?: string) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: methode ?? (corps === undefined ? "GET" : "POST"),
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return { statut: r.status, corps: (await r.json()) as any };
}

const dans = async <T>(titulaire: string, f: (m: Magasin) => Promise<T>) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));

/** Un titulaire qui a déjà fait chaque genre (plus de « première fois »), un mail reçu et un événement dans la boîte d'exemple. */
async function titulaire(courriel: string) {
  const t = (await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).corps as { jeton: string; titulaire: string };
  await appel("/demo/mail-entrant", t.jeton, { de: "Julie <julie@exemple.fr>", sujet: "Devis", corps: "Pouvez-vous m'envoyer le devis ?" });
  const ids = await dans(t.titulaire, async (m) => {
    for (const [domaine, genre] of [["mails", "envoyer"], ["mails", "agir"], ["agenda", "agir"], ["agenda", "envoyer"]])
      m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES ('t', ?, ?, ?, 'valide', ?)", domaine, genre, await m.c("x {}", "episodes:resume"), Date.now() - 86_400_000);
    m.sql("INSERT INTO evenements (titre_c, debut, fin, cree_le) VALUES (?, '2026-12-01T10:00:00Z', '2026-12-01T11:00:00Z', ?)", await m.c("Réunion", "evenements:titre"), Date.now());
    return { mail: m.compte("SELECT MAX(id) AS n FROM mails"), evenement: m.dernier() };
  });
  return { ...t, ...ids };
}

const DEBUT = "2026-12-04T10:00:00Z";
const FIN = "2026-12-04T11:00:00Z";

/** Chaque outil qui écrit, et ce qu'il doit donner à chaque position du curseur (la boîte et l'agenda d'exemple). */
const OUTILS: { nom: string; entree: (x: { courriel: string; mail: number; evenement: number }) => Json; attendu: Record<NiveauAutonomie, string> }[] = [
  { nom: "envoyer_mail", entree: (x) => ({ a: x.courriel, sujet: "Bilan", corps: "Voici le bilan." }), attendu: { observer: "observer", proposer: "proposer", agir: "agir" } },
  { nom: "envoyer_mail", entree: () => ({ a: "inconnu@ailleurs.example", sujet: "Bilan", corps: "Voici le bilan." }), attendu: { observer: "observer", proposer: "proposer", agir: "proposer" } },
  { nom: "archiver_mail", entree: (x) => ({ id: x.mail }), attendu: { observer: "observer", proposer: "agir", agir: "agir" } },
  { nom: "etiqueter_mail", entree: (x) => ({ id: x.mail, etiquette: "Devis" }), attendu: { observer: "observer", proposer: "agir", agir: "agir" } },
  { nom: "creer_evenement", entree: () => ({ titre: "Atelier", debut: DEBUT, fin: FIN }), attendu: { observer: "observer", proposer: "agir", agir: "agir" } },
  { nom: "creer_evenement", entree: () => ({ titre: "Atelier", debut: DEBUT, fin: FIN, avec: ["inconnu@ailleurs.example"] }), attendu: { observer: "observer", proposer: "proposer", agir: "proposer" } },
  { nom: "creer_evenement", entree: (x) => ({ titre: "Atelier", debut: DEBUT, fin: FIN, avec: [x.courriel] }), attendu: { observer: "observer", proposer: "proposer", agir: "agir" } },
  { nom: "modifier_evenement", entree: (x) => ({ id: x.evenement, titre: "Réunion déplacée" }), attendu: { observer: "observer", proposer: "proposer", agir: "agir" } },
  { nom: "repondre_invitation", entree: (x) => ({ id: x.evenement, reponse: "accepted" }), attendu: { observer: "observer", proposer: "proposer", agir: "agir" } },
];

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
});

describe("chaque position du curseur, par la porte (C4.8)", () => {
  for (const niveau of NIVEAUX) {
    it(`curseur « ${niveau} » : chaque outil donne la décision attendue, et seule une action « agir » laisse une trace`, async () => {
      const courriel = `curseur-${niveau}@exemple.fr`;
      const t = await titulaire(courriel);
      for (const domaine of ["mails", "agenda"]) expect((await appel("/autonomie/domaine", t.jeton, { domaine, niveau }, "PUT")).statut).toBe(200);
      for (const o of OUTILS) {
        const entree = o.entree({ courriel, mail: t.mail, evenement: t.evenement });
        const faitesAvant = await dans(t.titulaire, async (m) => m.compte("SELECT COUNT(*) AS n FROM episodes WHERE resultat = 'fait'"));
        // Les adresses écrites « (at) » : aucune n'est « nommée par le titulaire » (une adresse nommée dans sa demande serait connue).
        const actions = ((await appel("/messages", t.jeton, { texte: `OUTILAT ${o.nom} ${JSON.stringify(entree).replaceAll("@", " (at) ")}` })).corps as Json).actions as Json[];
        const quoi = `${niveau} ${o.nom} ${JSON.stringify(entree)}`;
        expect(actions.map((a) => a.outil), quoi).toEqual([o.nom]);
        expect(actions[0].decision, quoi).toBe(o.attendu[niveau]);
        const faites = (await dans(t.titulaire, async (m) => m.compte("SELECT COUNT(*) AS n FROM episodes WHERE resultat = 'fait'"))) - faitesAvant;
        expect(faites, quoi).toBe(o.attendu[niveau] === "agir" ? 1 : 0);
      }
    });
  }
});
