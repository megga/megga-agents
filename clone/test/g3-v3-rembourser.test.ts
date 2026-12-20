// V3 (G3 du plan de Thomas) : une tâche qui n'a pas pu se faire est rendue au titulaire, sauf si une écriture y est restée
// sans réponse (« incertain ») ou si un appel tiers refusé a fait partir ses arguments (« echec ») : elle a pu se faire. Le
// moteur la disait « refuser » dans ses actions, et la rendait quand le tour suivant échouait.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { RequeteModele } from "../commun/modele";
import { instanceDe } from "../src/porte/instances";
import type { Magasin } from "../src/titulaire/magasin";
import { dejaFait } from "./deja-fait";

type Json = Record<string, any>;

async function appel(chemin: string, jeton?: string, corps?: unknown) {
  const r = await SELF.fetch(`https://clone.megga.ai${chemin}`, {
    method: corps === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", ...(jeton ? { authorization: `Bearer ${jeton}` } : {}) },
    body: corps === undefined ? undefined : JSON.stringify(corps),
  });
  return { statut: r.status, corps: (await r.json()) as any };
}

async function brancheEssai(courriel: string) {
  const t = (await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).corps as {
    jeton: string;
    titulaire: string;
  };
  expect((await appel("/outils", t.jeton, { id: "essai" })).corps).toEqual({ outils: 4 });
  await dejaFait(t.titulaire);
  return t;
}

/**
 * Une demande dont le premier tour appelle l'outil demandé, puis dont la passerelle tombe en panne au tour suivant : la tâche
 * échoue, et le moteur rend ou garde son crédit. Rend ce que la demande a coûté en crédits, et les résultats du journal.
 */
async function demandeQuiEchoue(titulaire: string, texte: string, avantPanne?: (m: Magasin, tache: string) => Promise<void>) {
  return runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => {
    const inst = o as unknown as { m: Magasin; message(t: string): Promise<Json> };
    const m = inst.m;
    const vraiEnv = m.env;
    let tours = 0;
    Object.defineProperty(m, "env", {
      configurable: true,
      value: {
        ...vraiEnv,
        PASSERELLE: {
          generer: async (r: RequeteModele) => {
            // Le premier tour de la demande passe ; le suivant, en panne. Les appels de contrôle (cohérence) passent aussi.
            if (r.tache.startsWith("coherence-")) return vraiEnv.PASSERELLE.generer(r);
            if (tours++ === 0) return vraiEnv.PASSERELLE.generer(r);
            await avantPanne?.(m, r.tache);
            throw new Error("passerelle en panne");
          },
        },
      },
    });
    const avant = Number(m.reglage("credits_utilises") ?? 0);
    try {
      const r = await inst.message(texte);
      const episodes = m.sql<{ resultat: string }>("SELECT resultat FROM episodes WHERE tache IS NOT 'deja' ORDER BY id").map((e) => e.resultat);
      return { echec: r.echec === true, credits: Number(m.reglage("credits_utilises") ?? 0) - avant, episodes };
    } finally {
      Object.defineProperty(m, "env", { configurable: true, value: vraiEnv });
    }
  });
}

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
});

describe("V3 : une écriture incertaine n'est jamais rendue", () => {
  /** Une tâche fille (une délégation, un workflow) dont le journal porte `resultat`, sur une action du genre donné. */
  const fille = (resultat: string, genre: string) => async (m: Magasin, mere: string) => {
    const id = crypto.randomUUID();
    m.sql("INSERT INTO taches (id, origine, gamme, etat, credits, cree_le, parent, trace) VALUES (?, 'titulaire', 'standard', 'finie', 0, ?, ?, ?)", id, Date.now(), mere, mere);
    m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES (?, 'administratif', ?, ?, ?, ?)", id, genre, await m.c("t_essai__creer_note {}", "episodes:resume"), resultat, Date.now());
  };

  it("une écriture incertaine dans une tâche lancée par la demande, puis une panne de la demande : le crédit reste dû", async () => {
    const { titulaire } = await brancheEssai("v3-fille@exemple.fr");
    const r = await demandeQuiEchoue(titulaire, 'OUTIL t_essai__lire_notes {"requete":"pain"}', fille("incertain", "agir"));
    expect(r.echec).toBe(true);
    expect(r.credits).toBeGreaterThan(0);
  });

  it("une lecture tierce refusée (« echec » sur une lecture), puis une panne : rien n'a pu se faire, la tâche est rendue", async () => {
    const { titulaire } = await brancheEssai("v3-lecture-refusee@exemple.fr");
    const r = await demandeQuiEchoue(titulaire, 'OUTIL t_essai__lire_notes {"requete":"pain"}', fille("echec", "lire"));
    expect(r.echec).toBe(true);
    expect(r.credits).toBe(0);
  });

  it("une écriture restée sans réponse, puis une panne : la tâche échoue, son crédit reste dû", async () => {
    const { titulaire } = await brancheEssai("v3-incertain@exemple.fr");
    const r = await demandeQuiEchoue(titulaire, 'OUTIL t_essai__creer_note {"texte":"note PANNE502"}');
    expect(r.episodes).toEqual(["incertain"]);
    expect(r.echec).toBe(true);
    expect(r.credits).toBeGreaterThan(0);
  });

  it("un appel tiers refusé par son serveur (ses arguments sont partis), puis une panne : le crédit reste dû", async () => {
    const { titulaire } = await brancheEssai("v3-echec@exemple.fr");
    const r = await demandeQuiEchoue(titulaire, 'OUTIL t_essai__creer_note {"texte":"REFUS liste"}');
    expect(r.episodes).toEqual(["echec"]);
    expect(r.echec).toBe(true);
    expect(r.credits).toBeGreaterThan(0);
  });

  it("une lecture seule, puis une panne : rien n'a pu se faire, la tâche est rendue comme avant", async () => {
    const { titulaire } = await brancheEssai("v3-lecture@exemple.fr");
    const r = await demandeQuiEchoue(titulaire, 'OUTIL t_essai__lire_notes {"requete":"pain"}');
    expect(r.episodes).toEqual(["fait"]);
    expect(r.echec).toBe(true);
    expect(r.credits).toBe(0);
  });
});
