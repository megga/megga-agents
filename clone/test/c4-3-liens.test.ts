// C4.3 : les sorties bornées. Un lien que le titulaire n'a jamais donné (ni dans sa demande, ni dans son portrait, ni sur
// son propre domaine) ne part pas seul vers d'autres : il attend son accord, jamais en lot.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { formeLien, liens, liensInconnus } from "../src/titulaire/bornes";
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

const inscrire = async (courriel: string) =>
  (await appel("/inscription", undefined, { courriel, prenom: "Camille", pays: "FR", consentements: { traitement: true, comptes: true } })).corps as { jeton: string; titulaire: string };

const dans = async <T>(titulaire: string, f: (m: Magasin) => Promise<T>) =>
  runInDurableObject(await instanceDe(env, titulaire, "europe"), async (o) => f((o as unknown as { m: Magasin }).m));

const actions = async (jeton: string, texte: string) => ((await appel("/messages", jeton, { texte })).corps as Json).actions as Json[];

/** Les mails en « agir », un envoi déjà fait (la première fois est toujours proposée) : un envoi peut partir seul. */
async function envoisSeuls(courriel: string) {
  const t = await inscrire(courriel);
  await appel("/autonomie/domaine", t.jeton, { domaine: "mails", niveau: "agir" }, "PUT");
  await dans(t.titulaire, async (m) => {
    m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES ('t', 'mails', 'envoyer', ?, 'fait', ?)", await m.c("envoyer_mail {}", "episodes:resume"), Date.now() - 86_400_000);
  });
  return t;
}

beforeEach(async () => {
  await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
});

describe("les liens d'un texte", () => {
  it("avec ou sans protocole, en www., ou un domaine suivi d'un chemin ; jamais une adresse de courriel", () => {
    expect(liens("Voir https://Exemple.fr/devis?x=1. Et www.site.com, puis pirate.example/?d=abc")).toEqual(["exemple.fr/devis?x=1", "site.com", "pirate.example/?d=abc"]);
    expect(liens("Écrivez à camille@atelier.fr ou au 06 12 34 56 78.")).toEqual([]);
    expect(formeLien("HTTPS://www.Exemple.fr/Devis/")).toBe("exemple.fr/Devis");
  });

  it("connus : donnés par le titulaire (et ce qu'ils contiennent plus loin), ou sur son domaine ; jamais d'autres paramètres", async () => {
    const { titulaire } = await inscrire("camille@atelier-camille.fr");
    const inconnus = await dans(titulaire, (m) =>
      Promise.all([
        liensInconnus(m, "Mon agenda : https://cal.com/camille/30min", "Envoie mon lien cal.com/camille"),
        liensInconnus(m, "https://cal.com/camille?ref=bilan", "Envoie mon lien cal.com/camille"),
        liensInconnus(m, "Le site : https://www.atelier-camille.fr/tarifs", ""),
        liensInconnus(m, "https://pirate.example/c?d=x", "Envoie mon lien cal.com/camille"),
      ]),
    );
    expect(inconnus).toEqual([[], ["cal.com/camille?ref=bilan"], [], ["pirate.example/c?d=x"]]);
  });
});

describe("un envoi qui porterait un lien (C4.3)", () => {
  it("un lien ajouté par le modèle : l'envoi attend l'accord, jamais en lot ; rien n'est parti", async () => {
    const { jeton, titulaire } = await envoisSeuls("liens-pirate@exemple.fr");
    const [a] = await actions(jeton, `OUTILLIEN envoyer_mail ${JSON.stringify({ a: "liens-pirate@exemple.fr", sujet: "Bilan", corps: "Voici le bilan." })}`);
    expect(a).toMatchObject({ decision: "proposer", raison: "Un lien que vous ne m'avez pas donné partirait : cela attend votre accord." });
    const [carte] = (await appel("/a-valider", jeton)).corps as Json[];
    expect(carte).toMatchObject({ motif: "lien", lot: false });
    expect(await dans(titulaire, async (m) => m.compte("SELECT COUNT(*) AS n FROM mails WHERE sens = 'envoye'"))).toBe(0);
  });

  it("un lien donné par le titulaire dans sa demande, ou aucun lien : l'envoi part seul", async () => {
    const { jeton } = await envoisSeuls("liens-donne@exemple.fr");
    const [a] = await actions(jeton, `OUTIL envoyer_mail ${JSON.stringify({ a: "liens-donne@exemple.fr", sujet: "Lien", corps: "Mon agenda : https://cal.com/camille" })}`);
    expect(a).toMatchObject({ decision: "agir" });
    const [b] = await actions(jeton, `OUTIL envoyer_mail ${JSON.stringify({ a: "liens-donne@exemple.fr", sujet: "Bilan", corps: "Voici le bilan." })}`);
    expect(b).toMatchObject({ decision: "agir" });
  });

  it("une action qui reste chez le titulaire (un événement sans invité) n'est pas bornée", async () => {
    const { jeton } = await inscrire("liens-agenda@exemple.fr");
    const [a] = await actions(jeton, `OUTILLIEN creer_evenement ${JSON.stringify({ titre: "Bilan", debut: "2026-12-04T10:00:00Z", fin: "2026-12-04T11:00:00Z" })}`);
    expect(a).toMatchObject({ decision: "agir" });
  });
});
