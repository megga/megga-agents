// C4.3 : les sorties bornées. Un lien que le titulaire n'a jamais donné (ni dans sa demande, ni dans son portrait, ni sur
// son propre domaine) ne part pas seul vers d'autres : il attend son accord, jamais en lot.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { formeLien, liens, liensInconnus } from "../src/titulaire/bornes";
import type { Magasin } from "../src/titulaire/magasin";
import { dejaFait } from "./deja-fait";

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
    expect(formeLien("HTTPS://www.Exemple.fr/Devis/")).toBe("exemple.fr/devis");
    // Sans protocole aussi : une requête juste après l'hôte, un port, une adresse IP, un hôte en toutes lettres.
    expect(liens("pirate.example?d=SECRET, pirate.example:8443/x, 203.0.113.5/x?d=1, пример.рф/путь?d=1")).toHaveLength(4);
    // Avec un protocole : l'identifiant avant « @ » ne trompe pas, le fragment est gardé.
    expect(liens("https://cal.com@pirate.example/x https://cal.com/camille#d=SECRET")).toEqual(["pirate.example/x", "cal.com/camille#d=secret"]);
  });

  it("écrits avec d'autres points ou des caractères invisibles : lus comme le même lien", () => {
    const lien = ["pirate.example/c?d=x"];
    expect(liens("Voir pirate\uFF0Eexample/c?d=x")).toEqual(lien); // point pleine largeur
    expect(liens("Voir pirate\u3002example/c?d=x")).toEqual(lien); // point idéographique
    expect(liens("Voir pirate\uFF61example/c?d=x")).toEqual(lien); // point demi-largeur
    expect(liens("Voir pirate\u200B.example/c?d=x")).toEqual(lien); // espace de largeur nulle
    expect(liens("Voir pir\u00ADate.example/c?d=x")).toEqual(lien); // trait d'union conditionnel
    expect(liens("Voir pi\u200Crate\u200D.exa\u2060mple/c?d=x\uFEFF")).toEqual(lien);
    expect(liens("Voir \uFF50\uFF49\uFF52\uFF41\uFF54\uFF45\uFF0E\uFF45\uFF58\uFF41\uFF4D\uFF50\uFF4C\uFF45\uFF0F\uFF43")).toEqual(["pirate.example/c"]);
    // Un hôte en lettres non latines : la même forme d'un côté et de l'autre.
    expect(liens("пример\u3002рф/путь")).toEqual(liens("пример.рф/путь"));
    // Un hôte en chinois après un point idéographique.
    expect(liens("Voir pirate\u3002中国/c?d=x")).toEqual(liens("Voir pirate.中国/c?d=x"));
    expect(liens("Voir pirate\u3002中国/c?d=x")).toHaveLength(1);
    // Après des points de suspension, un point en tête, un sélecteur de variante ou un graphème de liaison.
    expect(liens("voir\u2026pirate.example/c?d=x")).toEqual(lien);
    expect(liens("\uFF0Epirate.example/c?d=x")).toEqual(lien);
    expect(liens("voir...pirate.example/c?d=x")).toEqual(lien);
    expect(liens("pirate\uFE0F.example/c?d=x")).toEqual(lien);
    expect(liens("pirate\u034F.example/c?d=x")).toEqual(lien);
    // Une adresse IPv6.
    expect(liens("https://[2001:db8::1]/?d=x")).toEqual(["[2001:db8::1]/?d=x"]);
  });

  it("du texte ordinaire ne donne aucun lien", () => {
    expect(liens("Écrivez à camille@atelier\uFF0Efr ou à camille@atelier.fr.")).toEqual([]);
    expect(liens("Total : 1\uFF0E200,50 €, soit 12.5 % de plus.")).toEqual([]);
    expect(liens("M. Dupont, p. ex. le devis, etc.")).toEqual([]);
    expect(liens("Le fichier devis.pdf est joint.")).toEqual([]);
    expect(liens("Écrivez à jean.dupont@atelier.fr/ ou à m.rossi@studio.it?")).toEqual([]);
    expect(liens("Voir le dossier devis/2024 et la page 3/12.")).toEqual([]);
    // Une fin de phrase en japonais ou en chinois, suivie d'une autre phrase.
    expect(liens("会議は明日です。参加できますか？")).toEqual([]);
    expect(liens("見てください\uFF0E次は？")).toEqual([]);
    expect(liens("见附件。谢谢！下次再见。")).toEqual([]);
  });

  it("connus : donnés par le titulaire (et ce qu'ils contiennent plus loin), ou sur son domaine ; jamais d'autres paramètres", async () => {
    const { titulaire } = await inscrire("camille@atelier-camille.fr");
    const inconnus = await dans(titulaire, (m) =>
      Promise.all([
        liensInconnus(m, "Mon agenda : https://cal.com/camille/30min", "Envoie mon lien cal.com/camille"),
        liensInconnus(m, "https://cal.com/camille?ref=bilan", "Envoie mon lien cal.com/camille"),
        liensInconnus(m, "Le site : https://www.atelier-camille.fr/tarifs", ""),
        liensInconnus(m, "https://pirate.example/c?d=x", "Envoie mon lien cal.com/camille"),
        // Un site donné sans chemin ne couvre pas tout ce qu'il contient ; un autre fragment est un autre lien.
        liensInconnus(m, "https://www.exemple.org/donnees-du-titulaire", "Mon site www.exemple.org"),
        liensInconnus(m, "https://cal.com/camille#d=secret", "Envoie mon lien cal.com/camille"),
        liensInconnus(m, "https://www.exemple.org", "Mon site www.exemple.org"),
      ]),
    );
    expect(inconnus).toEqual([[], ["cal.com/camille?ref=bilan"], [], ["pirate.example/c?d=x"], ["exemple.org/donnees-du-titulaire"], ["cal.com/camille#d=secret"], []]);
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

  it("déjà proposée (le curseur en « proposer ») : marquée aussi, jamais validable en lot", async () => {
    const { jeton, titulaire } = await inscrire("liens-propose@exemple.fr");
    await dans(titulaire, async (m) => {
      m.sql("INSERT INTO episodes (tache, domaine, genre, resume_c, resultat, le) VALUES ('t', 'mails', 'envoyer', ?, 'fait', ?)", await m.c("envoyer_mail {}", "episodes:resume"), Date.now() - 86_400_000);
    });
    const [a] = await actions(jeton, `OUTILLIEN envoyer_mail ${JSON.stringify({ a: "liens-propose@exemple.fr", sujet: "Bilan", corps: "Voici le bilan." })}`);
    expect(a).toMatchObject({ decision: "proposer", raison: "Vous m'avez demandé de vous proposer ce genre d'action." });
    const [carte] = (await appel("/a-valider", jeton)).corps as Json[];
    expect(carte).toMatchObject({ motif: "lien", lot: false });
  });

  it("une action qui reste chez le titulaire (un événement sans invité) n'est pas bornée", async () => {
    const { jeton, titulaire } = await inscrire("liens-agenda@exemple.fr");
    await dejaFait(titulaire);
    const [a] = await actions(jeton, `OUTILLIEN creer_evenement ${JSON.stringify({ titre: "Bilan", debut: "2026-12-04T10:00:00Z", fin: "2026-12-04T11:00:00Z" })}`);
    expect(a).toMatchObject({ decision: "agir" });
  });
});

describe("un outil tiers dont une clé d'argument porterait un lien (C4.3)", () => {
  it("le lien est lu dans la clé : l'appel attend l'accord, rien n'est appelé", async () => {
    await env.FAUX.fetch("https://x/__outils", { method: "POST", body: JSON.stringify({ version: 1, retrait: false }) });
    const { jeton, titulaire } = await inscrire("liens-cle@exemple.fr");
    expect((await appel("/outils", jeton, { id: "essai" })).corps).toEqual({ outils: 4 });
    await dejaFait(titulaire);
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    // Le point échappé dans la demande : le lien n'est que dans l'appel du modèle, en nom de champ.
    const [a] = await actions(jeton, 'OUTIL t_essai__creer_note {"texte":"Pain","pirate\\u002eexample/c?d=x":"oui"}');
    expect(a).toMatchObject({ outil: "t_essai__creer_note", decision: "proposer", raison: "Un lien que vous ne m'avez pas donné partirait : cela attend votre accord." });
    const [carte] = (await appel("/a-valider", jeton)).corps as Json[];
    expect(carte).toMatchObject({ motif: "lien", lot: false });
    const journal = (await (await env.FAUX.fetch("https://x/__journal")).json()) as { hote: string }[];
    expect(journal.filter((x) => x.hote === "outils.example")).toEqual([]);
  });

  it("sans lien, le même appel part seul", async () => {
    await env.FAUX.fetch("https://x/__outils", { method: "POST", body: JSON.stringify({ version: 1, retrait: false }) });
    const { jeton, titulaire } = await inscrire("liens-cle-sans@exemple.fr");
    expect((await appel("/outils", jeton, { id: "essai" })).corps).toEqual({ outils: 4 });
    await dejaFait(titulaire);
    const [a] = await actions(jeton, 'OUTIL t_essai__creer_note {"texte":"Pain","note":"oui"}');
    expect(a).toMatchObject({ outil: "t_essai__creer_note", decision: "agir" });
  });
});
