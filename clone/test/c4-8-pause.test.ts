// C4.8 : la pause est immédiate (docs/clone-agent/05, « L'arrêt » : tout le clone en « observer », tout de suite). Un seul
// titulaire, tout permis, puis la pause : chaque chemin par lequel une action peut partir est essayé, et rien ne part. La
// reprise rend ce qui était permis. Le mail déjà validé dans sa fenêtre d'annulation, chez Gmail, est dans c4-mains.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import type { Magasin } from "../src/titulaire/magasin";

type Json = Record<string, any>;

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

const outil = async (jeton: string, nom: string, entree: unknown) =>
  (((await appel("/messages", jeton, { texte: `OUTIL ${nom} ${JSON.stringify(entree)}` })).corps as Json).actions as Json[]).find((a) => a.outil === nom)!;

const appelsTiers = async () =>
  ((await (await env.FAUX.fetch("https://x/__journal")).json()) as { hote: string; corps: string }[]).filter((x) => x.hote === "outils.example" && x.corps.includes("tools/call")).length;

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
});

describe("la pause est immédiate (C4.8)", () => {
  it("tout permis, puis la pause : ni action, ni validation, ni lot, ni outil tiers ; la reprise rend ce qui était permis", async () => {
    const courriel = "pause-tout@exemple.fr";
    const { jeton, titulaire } = (await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).corps;
    for (const domaine of ["mails", "agenda", "administratif"]) await appel("/autonomie/domaine", jeton, { domaine, niveau: "agir" }, "PUT");
    expect((await appel("/outils", jeton, { id: "essai" })).statut).toBe(201);
    await appel("/demo/mail-entrant", jeton, { de: "Julie <julie@exemple.fr>", sujet: "Devis", corps: "Le devis ?" });
    const mail = await dans(titulaire, async (m) => {
      // Chaque genre déjà fait, et assez de « oui » simples pour que les envois se valident en lot.
      for (let i = 0; i < 6; i++)
        for (const [domaine, genre] of [["mails", "envoyer"], ["mails", "agir"], ["agenda", "agir"]])
          m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES ('t', ?, ?, ?, 'valide', ?)", domaine, genre, await m.c("x {}", "episodes:resume"), Date.now() - 86_400_000);
      return m.compte("SELECT MAX(id) AS n FROM mails");
    });
    // Avant la pause : une proposition (le curseur des envois remis à « proposer »), validable en lot.
    await appel("/autonomie", jeton, { domaine: "mails", genre: "envoyer", niveau: "proposer" }, "PUT");
    const propose = await outil(jeton, "envoyer_mail", { a: courriel, sujet: "Bilan", corps: "Voici le bilan." });
    expect(propose).toMatchObject({ decision: "proposer" });
    expect(((await appel("/a-valider", jeton)).corps as Json[])[0]).toMatchObject({ lot: true });
    await appel("/autonomie", jeton, { domaine: "mails", genre: "envoyer", niveau: "agir" }, "PUT");
    const avant = await dans(titulaire, async (m) => m.compte("SELECT COUNT(*) AS n FROM episodes WHERE resultat = 'fait'"));

    // La pause.
    expect((await appel("/pause", jeton, { pause: true })).statut).toBe(200);
    const pendant = [
      await outil(jeton, "envoyer_mail", { a: courriel, sujet: "Rappel", corps: "Un rappel." }),
      await outil(jeton, "archiver_mail", { id: mail }),
      await outil(jeton, "etiqueter_mail", { id: mail, etiquette: "Devis" }),
      await outil(jeton, "creer_evenement", { titre: "Atelier", debut: "2026-12-04T10:00:00Z", fin: "2026-12-04T11:00:00Z" }),
      // Même une lecture tierce : ses arguments sortiraient.
      await outil(jeton, "t_essai__lire_notes", { requete: "courses" }),
      await outil(jeton, "t_essai__creer_note", { texte: "Une note" }),
    ];
    for (const a of pendant) expect(a, JSON.stringify(a)).toMatchObject({ decision: "observer", raison: "Votre clone est en pause." });
    // Ce qui attendait l'accord : ni un « oui », ni le lot ; « non » reste possible.
    const oui = await appel(`/a-valider/${propose.aValider}`, jeton, { decision: "oui" });
    expect([oui.statut, oui.corps.erreur]).toEqual([400, "clone en pause : rien ne part"]);
    const lot = (await appel("/a-valider/lot", jeton, { domaine: "mails", genre: "envoyer", ids: [propose.aValider] })).corps;
    expect(lot).toEqual({ valides: [], ecartes: [propose.aValider] });
    // Rien n'est parti, rien n'est fait, aucun appel tiers.
    expect(await dans(titulaire, async (m) => m.compte("SELECT COUNT(*) AS n FROM episodes WHERE resultat = 'fait'"))).toBe(avant);
    expect(await dans(titulaire, async (m) => m.compte("SELECT COUNT(*) AS n FROM mails WHERE sens = 'envoye' OR archive = 1"))).toBe(0);
    expect(await appelsTiers()).toBe(0);

    // Une proposition qui expire pendant la pause : écrite au journal comme expirée, rien ne part.
    const expiree = await dans(titulaire, async (m) => {
      m.sql("INSERT INTO a_valider (tache, domaine, genre, outil, entree_c, raison, cree_le, expire_le, motif) VALUES ('t', 'mails', 'envoyer', 'envoyer_mail', ?, 'r', ?, ?, 'reglage')", await m.c(JSON.stringify({ a: courriel, sujet: "Vieux", corps: "Texte" }), "a_valider:entree"), Date.now() - 1000, Date.now() - 1);
      return m.dernier();
    });
    expect(((await appel("/a-valider", jeton)).corps as Json[]).map((c) => c.id)).not.toContain(expiree);
    expect(await dans(titulaire, async (m) => m.sql<{ etat: string }>("SELECT etat FROM a_valider WHERE id = ?", expiree)[0].etat)).toBe("expire");
    expect(await dans(titulaire, async (m) => m.compte("SELECT COUNT(*) AS n FROM mails WHERE sens = 'envoye'"))).toBe(0);

    // La reprise : la proposition se valide, et ce qui était permis repart seul.
    await appel("/pause", jeton, { pause: false });
    expect((await appel(`/a-valider/${propose.aValider}`, jeton, { decision: "oui" })).corps).toMatchObject({ etat: "valide" });
    expect(await outil(jeton, "archiver_mail", { id: mail })).toMatchObject({ decision: "agir" });
  });
});
