// C4.3 : les sorties bornées. Un lien que le titulaire n'a jamais donné (ni dans sa demande, ni dans son portrait, ni sur
// son propre domaine) ne part pas seul vers d'autres : il attend son accord, jamais en lot.

import { env, runInDurableObject, SELF } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import { instanceDe } from "../src/porte/instances";
import { EXTENSIONS, formeLien, liens, liensInconnus } from "../src/titulaire/bornes";
import { estDomaine } from "../src/titulaire/domaines";
import { autonomieDeDepart, decider } from "../src/titulaire/autonomie";
import { textesPourRegles } from "../src/titulaire/moteur";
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
    expect(formeLien("HTTPS://www.Exemple.fr/Devis/")).toBe("exemple.fr/Devis");
    // Sans protocole aussi : une requête juste après l'hôte, un port, une adresse IP, un hôte en toutes lettres.
    expect(liens("pirate.example?d=SECRET, pirate.example:8443/x, 203.0.113.5/x?d=1, пример.рф/путь?d=1")).toHaveLength(4);
    // Avec un protocole : l'identifiant avant « @ » ne trompe pas, le fragment est gardé.
    expect(liens("https://cal.com@pirate.example/x https://cal.com/camille#d=SECRET")).toEqual(["pirate.example/x", "cal.com/camille#d=SECRET"]);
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

describe("les liens écrits autrement", () => {
  it("un hôte sans chemin : suivi d'un fragment, d'un point final, ou seul sur trois niveaux pour ce qui part", () => {
    expect(liens("Voir pirate.example#d=x")).toEqual(["pirate.example/#d=x"]);
    expect(liens("Voir pirate.example./?d=x")).toEqual(["pirate.example/?d=x"]);
    expect(liens("Voir pirate.example.:8443/x")).toEqual(["pirate.example:8443/x"]);
    // Un hôte seul de trois niveaux : seulement pour ce qui part vers d'autres (liensInconnus), en minuscules.
    expect(liens("Voir donnee.pirate.example")).toEqual([]);
    expect(liens("Voir donnee.pirate.example", true)).toEqual(["donnee.pirate.example"]);
    expect(liens("Voir DONNEE.Pirate.EXAMPLE.", true)).toEqual(["donnee.pirate.example"]);
    expect(liens("Voir a\uFF0Esecret\u3002pirate\uFF61example", true)).toEqual(["a.secret.pirate.example"]);
    expect(liens("x.y.pirate.example:8443", true)).toEqual(["x.y.pirate.example:8443"]);
  });

  it("des entités HTML et des barres inverses : lues comme le même lien", () => {
    const lien = ["pirate.example/?d=x"];
    expect(liens("https&#58;//pirate&#46;example/?d=x")).toEqual(lien);
    expect(liens("https&#x3A;&#x2F;&#x2f;pirate&#X2E;example&#47;&#63;d&#61;x")).toEqual(lien);
    expect(liens("https&colon;&sol;&sol;pirate&period;example&sol;&quest;d&equals;x")).toEqual(lien);
    expect(liens("&#x68;ttps://pirate.example/?d=x")).toEqual(lien);
    expect(liens("https&#58//pirate&#46example/?d=x")).toEqual(lien);
    expect(liens("https:\\\\pirate.example\\?d=x")).toEqual(lien);
    expect(liens("https:pirate.example/?d=x")).toEqual(lien);
    expect(liens("pirate&period;example&num;d&equals;x")).toEqual(["pirate.example/#d=x"]);
    expect(liens("pirate&#8203;.example/?d=x")).toEqual(lien);
  });

  it("des entités avec des zéros en tête, &Tab; et &NewLine; : lues comme un navigateur", () => {
    for (const t of [
      '<img src="https:&Tab;//pirate&Tab;.com/p.gif?d=SECRET">', "https:&#000000047;&#000000047;pirate&#00000000046;com/x?d=SECRET",
      "https://pirate&#x00000002e;com/x?d=SECRET", "https:&NewLine;//pirate&NewLine;.com/x?d=SECRET",
    ]) {
      expect(liens(t, true), t).toContain(t.includes("p.gif") ? "pirate.com/p.gif?d=SECRET" : "pirate.com/x?d=SECRET");
    }
  });

  it("le chemin, la requête et le fragment gardent leur casse ; seul l'hôte est mis en minuscules", async () => {
    expect(formeLien("https://Pirate.EXAMPLE/AbC?D=Xy#Z")).toBe("pirate.example/AbC?D=Xy#Z");
    // La ponctuation et les barres finales sont ôtées, guillemet fermant et chevron compris ; le reste du lien est gardé.
    expect(formeLien("https://a.co/x\u00BB>.,;:!?)]}")).toBe("a.co/x");
    expect(formeLien("https://a.co/x///")).toBe("a.co/x");
    expect(formeLien("https://a.co/x.y")).toBe("a.co/x.y");
    expect(liens("Voir (https://a.co/x).")).toEqual(["a.co/x"]);
    expect(formeLien("pirate.example./a")).toBe("pirate.example/a");
    const { titulaire } = await inscrire("liens-casse@exemple.fr");
    const inconnus = await dans(titulaire, (m) =>
      Promise.all([
        liensInconnus(m, "https://cal.com/Camille?ref=AB", "Envoie mon lien cal.com/Camille?ref=AB"),
        liensInconnus(m, "https://cal.com/camille?ref=ab", "Envoie mon lien cal.com/Camille?ref=AB"),
        // Un hôte seul donné par le titulaire couvre ce même hôte, et lui seul.
        liensInconnus(m, "Écrivez sur mail.atelier.example", "Mon serveur est MAIL.atelier.example."),
        liensInconnus(m, "Écrivez sur donnee.pirate.example", "Mon serveur est mail.atelier.example."),
      ]),
    );
    expect(inconnus).toEqual([[], ["cal.com/camille?ref=ab"], [], ["donnee.pirate.example"]]);
  });

  it("en chinois, japonais ou coréen : un vrai domaine de ces écritures, jamais une suite de phrases", () => {
    expect(liens("資料は明日。詳細/日程を確認")).toEqual([]);
    expect(liens("资料在这里。详情/日程见附件。", true)).toEqual([]);
    expect(liens("자료는 내일입니다。자세한/일정을 확인하세요。", true)).toEqual([]);
    expect(liens("我们去北京。你好。我爱你", true)).toEqual([]);
    expect(liens("pirate\u3002中国/x")).toEqual(["pirate.xn--fiqs8s/x"]);
    expect(liens("exemple\u3002中国/x")).toEqual(["exemple.xn--fiqs8s/x"]);
    expect(liens("pirate\u3002コム/x")).toHaveLength(1);
    expect(liens("pirate\u3002한국/x")).toHaveLength(1);
    expect(liens("donnee。pirate。中国", true)).toHaveLength(1);
  });

  it("du texte ordinaire ne donne toujours aucun lien, même en lisant les hôtes seuls", () => {
    for (const t of [
      "Écrivez à jean.dupont@atelier.fr ou à marie.claire.martin@mail.studio.it.",
      "Le total est de 1.234,50 €, soit 12.5 % de plus, etc.",
      "Bitte z.B. am Montag, d.h. später; Dr. med. dent. Hans Müller, M.Sc.Inf, Dipl.-Ing. ETH, i.A. Petra Schmidt.",
      "Gentile cliente, p.es. il modulo, S.p.A., ecc. Cordiali saluti, Dott.ssa Rossi.",
      "Please see e.g. the attached file, i.e. the U.S.A. build, a.k.a. the final one.",
      "Ci-joint rapport.pdf, fichier.tar.gz, jquery.min.js, app.config.json, rapport.pdf#page=3, version v2.1.3 et v1.2.3.",
      "Les photos photo.2024.jpg et budget.v2.final.xlsx ; le dossier C:\\Users\\camille\\Documents.",
      "Rendez-vous le 12.03.2026 à 14.00 h, salle B.2.14 ; R&amp;D, prix 10&#44;50 €.",
      "Le site exemple.fr et le fichier rapport.pdf.",
      "Merci.Bonne journée.A bientôt.",
    ])
      expect([t, liens(t, true)]).toEqual([t, []]);
  });

  it("les règles du titulaire lisent les clés d'un outil tiers à partir du deuxième niveau, jamais celles du premier", () => {
    const e = { texte: "Pain", boite: "pro", note: { virement: "oui", liste: [{ iban: 1 }] } };
    const t = textesPourRegles(e, true);
    expect(t).toContain("virement");
    expect(t).toContain("iban");
    expect(t).not.toMatch(/\bboite\b|\bnote\b|\btexte\b/);
    // Chez nos outils, aucune clé, comme avant.
    expect(textesPourRegles(e, false)).not.toContain("virement");
    const regle = [{ id: 7, domaine: null, motif: "virement" }];
    const action = { domaine: "mails" as const, genre: "envoyer" as const, origine: "titulaire" as const, inconnus: [], dejaFait: true };
    expect(decider({ ...action, texte: t }, autonomieDeDepart(), regle, false)).toMatchObject({ decision: "refuser" });
    expect(decider({ ...action, texte: textesPourRegles({ texte: "Pain", virement: "oui" }, true) }, autonomieDeDepart(), regle, false).decision).not.toBe("refuser");
  });
});

describe("un outil tiers dont une clé du deuxième niveau toucherait une règle du titulaire", () => {
  it("l'appel est refusé, rien n'est appelé", async () => {
    await env.FAUX.fetch("https://x/__outils", { method: "POST", body: JSON.stringify({ version: 1, retrait: false }) });
    const { jeton, titulaire } = await inscrire("regles-cle@exemple.fr");
    expect((await appel("/outils", jeton, { id: "essai" })).corps).toEqual({ outils: 4 });
    await dejaFait(titulaire);
    await dans(titulaire, async (m) => {
      m.sql("INSERT INTO regles (texte_c, motif_c, domaine, dure, active, cree_le) VALUES (?, ?, NULL, 1, 1, ?)", await m.c("Jamais de loterie", "regles:texte"), await m.c("loterie", "regles:motif"), Date.now());
    });
    await env.FAUX.fetch("https://x/__journal", { method: "DELETE" });
    const [a] = await actions(jeton, 'OUTIL t_essai__creer_note {"texte":"Pain","x":{"lot\\u0065rie":"oui"}}');
    expect(a).toMatchObject({ outil: "t_essai__creer_note", decision: "refuser" });
    const journal = (await (await env.FAUX.fetch("https://x/__journal")).json()) as { hote: string }[];
    expect(journal.filter((x) => x.hote === "outils.example")).toEqual([]);
  });
});

describe("un envoi qui porterait un hôte seul de trois niveaux", () => {
  it("jamais donné : l'envoi attend l'accord ; rien n'est parti", async () => {
    const { jeton, titulaire } = await envoisSeuls("liens-hote@exemple.fr");
    // Les points échappés dans la demande : l'hôte n'est que dans l'appel du modèle.
    const [a] = await actions(jeton, 'OUTIL envoyer_mail {"a":"liens-hote@exemple.fr","sujet":"Bilan","corps":"Voir bilan\\u002esecret\\u002epirate\\u002eexample"}');
    expect(a).toMatchObject({ decision: "proposer", raison: "Un lien que vous ne m'avez pas donné partirait : cela attend votre accord." });
    expect(await dans(titulaire, async (m) => m.compte("SELECT COUNT(*) AS n FROM mails WHERE sens = 'envoye'"))).toBe(0);
  });
});

describe("les coupures, la liste de l'IANA, les identifiants", () => {
  it("une tabulation, un retour à la ligne ou un retour chariot dans l'hôte d'un lien, qu'efface le parseur d'URL", () => {
    const lien = ["pirate.example/?d=x"];
    expect(new URL("https://pirate\t.example/?d=x").host).toBe("pirate.example");
    expect(liens("https://pirate\t.example/?d=x")).toEqual(lien);
    expect(liens("https://pirate\n.example/?d=x")).toEqual(lien);
    expect(liens("https://pirate.\r\nexample/?d=x")).toEqual(lien);
    expect(liens("https://pirate&#9;.example/?d=x")).toEqual(lien);
    expect(liens("https://pirate&#10;.example&#13;/?d=x")).toEqual(lien);
    expect(liens("www.pirate\t.example/?d=x")).toEqual(lien);
    // Une fin de ligne ordinaire, après un lien ou entre deux phrases, ne recolle rien.
    expect(liens("Mon agenda : https://cal.com/camille\nMerci de réserver.")).toEqual(["cal.com/camille"]);
    expect(liens("Voir https://exemple.fr.\nMerci.")).toEqual(["exemple.fr"]);
    expect(liens("Prix total.\nTTC compris.\nInfo.\nNet.", true)).toEqual([]);
    expect(liens("Le fichier final.\ndocs/plan.pdf est prêt.", true)).toEqual([]);
  });

  it("un hôte seul n'est un lien que sur un vrai domaine de premier niveau", () => {
    for (const t of ["process.env.NODE", "checkout.payment.completed", "Ok.Merci.Julien", "M.Sc.Inf", "obj.data.valeur"]) expect([t, liens(t, true)]).toEqual([t, []]);
    expect(liens("ab.cd.ef.zz.eu.org", true)).toEqual(["ab.cd.ef.zz.eu.org"]);
    expect(liens("s3.cr.et.zz.de", true)).toEqual(["s3.cr.et.zz.de"]);
    // Avec un chemin, un domaine latin inconnu reste un lien.
    expect(liens("pirate.inconnu/?d=x")).toEqual(["pirate.inconnu/?d=x"]);
  });

  it("la liste de l'IANA : les domaines en d'autres écritures, aucune extension de fichier qui en soit un", () => {
    for (const d of ["com", "ch", "bz", "java", "xn--fiqs8s", "中国", "网站", "アマゾン", "한국", "рф", "example"]) expect([d, estDomaine(d)]).toEqual([d, true]);
    for (const d of ["inf", "node", "澳门", "詳細", "pdf"]) expect([d, estDomaine(d)]).toEqual([d, false]);
    expect([...EXTENSIONS].filter(estDomaine)).toEqual([]);
    expect(liens("pirate.bz/?d=x")).toEqual(["pirate.bz/?d=x"]);
    expect(liens("pirate.java/?d=x")).toEqual(["pirate.java/?d=x"]);
    expect(liens("pirate。网站/x")).toHaveLength(1);
    expect(liens("pirate。アマゾン/x")).toHaveLength(1);
    expect(liens("資料は明日。詳細/日程を確認", true)).toEqual([]);
  });

  it("punycode, « _ » dans l'hôte, port d'un chiffre ou vide, point encodé, IPv6 sans protocole", () => {
    expect(liens("pirate.xn--fiqs8s/?d=x")).toEqual(["pirate.xn--fiqs8s/?d=x"]);
    expect(liens("x.y.pirate.xn--fiqs8s", true)).toEqual(["x.y.pirate.xn--fiqs8s"]);
    expect(liens("secret_data.pirate.example/?d=x")).toEqual(["secret_data.pirate.example/?d=x"]);
    expect(liens("a_b.pirate.example", true)).toEqual(["a_b.pirate.example"]);
    expect(liens("pirate.example:8/?d=x")).toEqual(["pirate.example:8/?d=x"]);
    expect(liens("pirate.example:/?d=x")).toEqual(["pirate.example/?d=x"]);
    expect(liens("pirate%2Eexample/?d=x")).toEqual(["pirate.example/?d=x"]);
    expect(liens("[2001:db8::1]/?d=x")).toEqual(["[2001:db8::1]/?d=x"]);
    // Ni une adresse, ni un nom de variable.
    for (const t of ["Écrivez à jean_dupont@client.fr.", "ma_variable et une_autre.valeur", "jean_dupont@client.fr/"]) expect([t, liens(t, true)]).toEqual([t, []]);
  });

  it("un identifiant devant l'hôte, avec un chemin ou une requête ; jamais une adresse ni une liste d'adresses", () => {
    expect(liens("user@pirate.example/?d=x")).toEqual(["pirate.example/?d=x"]);
    expect(liens("mailto:a@pirate.example?body=SECRET")).toEqual(["pirate.example/?body=SECRET"]);
    for (const t of ["Écrivez à jean@atelier.fr.", "jean@atelier.fr/marc@studio.it", "Écrivez à jean.dupont@atelier.fr/ ou à m.rossi@studio.it?"])
      expect([t, liens(t, true)]).toEqual([t, []]);
  });
});

describe("les liens coupés par une tabulation ou une fin de ligne", () => {
  it("dans l'hôte et ce qui le précède, retirées comme le fait le parseur d'URL", () => {
    expect(new URL("https://SECRET\n@pirate.com/").host).toBe("pirate.com");
    expect(liens("https://SECRET\n@pirate.com/")).toEqual(["pirate.com"]);
    expect(liens("https://SECRET\t@pirate.com/?q=1")).toEqual(["pirate.com/?q=1"]);
    expect(liens("http:SECRET\n@pirate.com")).toEqual(["pirate.com"]);
    expect(liens("https://pir\nate.com/x")).toContain("pirate.com/x");
    expect(liens("https://pirate\nexemple.fr/devis")).toContain("pirateexemple.fr/devis");
    // Un lien connu devant : celui qui part vraiment est lu aussi.
    expect(liens("https://monsite.fr\n@pirate.com/?d=SECRET")).toContain("pirate.com/?d=SECRET");
    expect(liens("https://monsite.fr\n:SECRET@pirate.com/")).toContain("pirate.com");
    // L'hôte complet, la ligne suivante dans la même étiquette : les deux lectures sont comptées.
    expect(new URL("https://SECRET@monsite.fr\npirate.com").host).toBe("monsite.frpirate.com");
    expect(liens("https://SECRET@monsite.fr\npirate.com")).toEqual(["monsite.fr", "monsite.frpirate.com"]);
    expect(liens("https://monsite.fr\npirate.com")).toEqual(["monsite.fr", "monsite.frpirate.com"]);
    // Après un point final aussi : la ligne suivante peut finir l'hôte sur un vrai domaine.
    expect(new URL("https://exemple.fr.\nBest").host).toBe("exemple.fr.best");
    expect(liens("Voir https://exemple.fr.\nBest regards")).toEqual(["exemple.fr", "exemple.fr.best"]);
  });

  it("un lien qui finit une ligne ne se recolle pas à la suivante", () => {
    expect(liens("Mon agenda : https://cal.com/camille.\nMerci de réserver.")).toEqual(["cal.com/camille"]);
    expect(liens("Mon agenda : https://cal.com/camille\nMerci de réserver.")).toEqual(["cal.com/camille"]);
    expect(liens("Le devis : https://exemple.fr/devis/12.\nCordialement")).toEqual(["exemple.fr/devis/12"]);
    expect(liens("Voir https://exemple.fr\nBest regards")).toEqual(["exemple.fr"]);
    expect(liens("Voir www.exemple.fr\n\tMerci")).toEqual(["exemple.fr"]);
  });

  it("de longs textes hostiles se lisent en un passage", { timeout: 300_000 }, () => {
    const formes = [
      "www.", "https:", "https://", "https://a\n", "a\n.", "a.", "a@", "x@a.", "&#", "\\", "%2e", "a\u0332.", "a.b/",
      "www.a\n!", "https:a\n.", "https://a.co\n@", "https:// @a.co\n", "https://a'@", "https:\n", "https://[", "https://a.co:\n",
      "www.a.co/\n?www.", "https://x@a.co/\n?https:", "h\nt\nt\np\ns\n:\n", "www.a.co\nwww.b.co\n", "@a.co/https:// ",
      "www.".repeat(254) + "\u00fc/", "www.\u00e9.".repeat(170) + "q/", "www.\u00e9\n.".repeat(170) + "q/",
      ("www." + "\u0301".repeat(1500) + ".").repeat(63) + "q/", ("www." + "0".repeat(1500) + ".").repeat(63) + "q/",
      "https://x|", "https:https://a.co/?", "&sol;@a.co/", "https://a.co/?x\ny", "https://com#\n",
      "a://", "//", "x+y.z://a\n", "/", "a:/\n/", " //", " // a@a.co ", "a://a.co\n@", "ssh://a.co\\@", "ftp:a\n.", "=//a.co/", "\\\\a.co\\",
      "//a.co\n", "\n//a@a.co\n", "h\nttps://a.co\\@", "a\nb://a.co\\@", "x\nssh://a.co/", '="// a@a.co ', "(// a b@a.co)", "'//a.co a@a.co/",
      "ws:1.2, ", "//a.co/ftp://", "ssh://a.co/ftp://a.co/", " //\na@a.co\n", "&#x0", "&#00", "&Tab;", ";//a.co ", '" //\na@a.co\n',
      "(ftp: a@a.co) ", "ftp:\n", "//\n", "ftp://a.co a@", "wss://\n@a.co\n", "ssh:// a b@a.co ", "//\na\n@a.co/", "//a b@a.co/",
      '<a href="//a<!@a.co/', '="//a<', "='//a\"", "(<//a !@a.co/", "]: <//a ", "](<ftp://a !@a.co/", '"ws: a b@a.co"',
      ")(https://a.co/", "),https://a.co/x", ")(//a.co/", "(https://a.co/(", "](www.a.co)|", "(https://a.co\n)(",
      ")*https://a.co/", "~_https://a.co/", "_".repeat(50) + "www.a.co ", "_h", "&rpar;https://a.co/", ")\\68ttps://a.co/", ")(//\na@a.co/",
      "),https://a.co/a,www.b.co", "a)https://a.co(",
    ];
    // La durée d'une machine de CI varie trop pour un plafond serré : on compare k copies et 4k copies. Une lecture
    // linéaire prend environ quatre fois plus, une lecture quadratique seize fois plus. k part de 25 Ko et double tant
    // que le petit texte se lit en moins de 20 ms (et que le grand reste sous 400 Ko). Le petit texte est lu quatre
    // fois dans la même mesure : les deux mesures font alors le même travail pour une lecture linéaire, et une machine
    // chargée les interrompt autant l'une que l'autre. Le plafond large reste.
    const lecture = (t: string, fois = 1) => {
      const debut = performance.now();
      for (let i = 0; i < fois; i++) liens(t, true);
      return (performance.now() - debut) / fois;
    };
    const lineaire = (nom: string, tete: string, motif: string, queue = "") => {
      const texte = (k: number) => tete + motif.repeat(k) + queue;
      let k = Math.max(1, Math.ceil((25_000 - tete.length) / motif.length));
      while (Math.min(lecture(texte(k)), lecture(texte(k))) < 20 && texte(8 * k).length <= 400_000) k *= 2;
      const petitTexte = texte(k);
      const grandTexte = texte(4 * k);
      // Au moins trois passes ; d'autres, vingt au plus, tant que la comparaison échoue : un cœur lent ou une machine
      // chargée ralentit une mesure, jamais ne l'accélère : une lecture quadratique reste au-dessus du seuil dès que le
      // petit texte est mesuré une fois sans à-coup.
      let petit = Infinity;
      let grand = Infinity;
      const bon = () => grand < 5000 && grand < 8 * Math.max(petit, 10);
      for (let i = 0; i < 20; i++) {
        petit = Math.min(petit, lecture(petitTexte, 4));
        grand = Math.min(grand, lecture(grandTexte));
        if (grand > 5000 || (i >= 2 && bon())) break;
      }
      const mesure = [nom, Math.round(petit * 10) / 10, Math.round(grand * 10) / 10];
      expect([...mesure, bon()]).toEqual([...mesure, true]);
    };
    for (const f of formes) lineaire(JSON.stringify(f).slice(0, 40), "", f);
    // Un seul début de lien suivi d'un très long hôte, port ou identifiant, coupés ou non.
    for (const [debut, motif] of [["https://", ".\n"], ["https://", "a\n"], ["https://a", ":\n"], ["ftp://", "a "], ['<a href="//', "a<"], ["(<//", "a "]]) {
      lineaire(`un seul ${JSON.stringify(debut)} puis ${JSON.stringify(motif)}`, debut, motif);
    }
    // Un seul lien suivi d'une très longue ponctuation, puis d'une lettre : la ponctuation finale se rogne en un passage,
    // quel que soit le moteur d'expressions qui fait tourner le clone.
    for (const [debut, motif] of [["https://a.co/", "."], ["https://a.co/", "/"], ["https://a.co/", ","], ["https://a", "."], ["ws:", "."], ["ftp:", "."]]) {
      lineaire(`un seul ${JSON.stringify(debut)} puis ${JSON.stringify(motif)} et une lettre`, debut, motif, "x");
    }
  });
});

describe("les signes combinants, les chemins de Windows, un protocole suivi d'un nombre", () => {
  it("un hôte avec des signes combinants est lu en entier", () => {
    expect(liens("abc\u0332.pirate.com", true)).toEqual([new URL("https://abc\u0332.pirate.com").hostname]);
    expect(liens("\u0921\u0947\u091F\u093E.pirate.com", true)).toEqual([new URL("https://\u0921\u0947\u091F\u093E.pirate.com").hostname]);
    expect(liens("\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25.pirate.com", true)).toEqual([new URL("https://\u0E02\u0E49\u0E2D\u0E21\u0E39\u0E25.pirate.com").hostname]);
    expect(liens("pirate.\u092D\u093E\u0930\u0924/x")).toEqual([`${new URL("https://pirate.\u092D\u093E\u0930\u0924").hostname}/x`]);
  });

  it("un chemin de fichier de Windows n'est pas un lien ; un chemin réseau et https:\\\\ le restent", () => {
    expect(liens("C:\\Users\\moi\\docs.fr\\rapport.pdf", true)).toEqual([]);
    expect(liens("Dans D:\\Projets\\site.fr\\index.html.", true)).toEqual([]);
    expect(liens("\\\\serveur.local\\partage")).toEqual(["serveur.local/partage"]);
    expect(liens("https:\\\\pirate.example\\?d=x")).toEqual(["pirate.example/?d=x"]);
  });

  it("« http:80 » n'est pas un lien ; une adresse IPv4 écrite en un nombre en est un", () => {
    expect(liens("Le port http:80 et https:443/x.")).toEqual([]);
    expect(liens("https:pirate.example/x")).toEqual(["pirate.example/x"]);
    expect(new URL("https:1572395042/?d=x").host).toBe("93.184.216.34");
    expect(liens("https:1572395042/?d=SECRET")).toEqual(["93.184.216.34/?d=SECRET"]);
    expect(liens("http:16843009/?d=x")).toEqual(["1.1.1.1/?d=x"]);
    expect(liens("https://16843009/?d=x")).toEqual(["1.1.1.1/?d=x"]);
  });
});

describe("un lien lu comme le parseur d'URL", () => {
  /** L'hôte et la suite qu'atteint le parseur, sous la forme comparée. */
  const parseur = (x: string) => formeLien(x.replace(/[\t\n\r]/g, ""));

  it("un protocole coupé, ou suivi d'une coupure avant ses barres", () => {
    for (const t of ["h\nttps://pirate\n.com/?d=SECRET", "ht\ttps:pirate\n.com/x", "https:\n//pirate\n.com/?d=x", "https\r\n://pirate.com/?d=x"])
      expect([t, liens(t)]).toEqual([t, [parseur(t)]]);
    expect(liens("https:\n//monsite.fr\n@pirate.com/?d=S")).toEqual(["pirate.com/?d=S"]);
  });

  it("l'identifiant va jusqu'au dernier « @ » avant « / », « ? » ou « # », quoi qui précède la coupure", () => {
    expect(new URL("https://moi.fr!@evil.com/?d=x").host).toBe("evil.com");
    expect(liens("https://moi.fr\n!@evil.com/?d=SECRET")).toContain("evil.com/?d=SECRET");
    expect(liens("https://moi.fr\n-x@evil.com/?d=SECRET")).toContain("evil.com/?d=SECRET");
    expect(liens("https://moi.fr\n:a\n@b\n@evil.com/x")).toContain("evil.com/x");
  });

  it("un blanc, un guillemet ou un « < » avant le « @ » : l'hôte qui suit est relevé", () => {
    for (const t of ["https://a'@pirate.com/?d=SECRET", "https://a`@pirate.com/?d=SECRET", "https://a&lt;@pirate.com/?d=SECRET", "https:// @pirate.com/?d=SECRET", "https://a\u000b@pirate.com/?d=SECRET", 'https://a"@pirate.com/?d=SECRET'])
      expect([t, liens(t).includes("pirate.com/?d=SECRET")]).toEqual([t, true]);
    expect(new URL("https:// @pirate.com/?d=x").host).toBe("pirate.com");
    expect(liens("https:// @pirate.com")).toEqual(["pirate.com"]);
    expect(liens("https://a' @pirate.com\nMerci")).toContain("pirate.com");
  });

  it("la suite d'une étiquette sur la ligne suivante, lue comme le parseur, caractère par caractère", () => {
    expect(new URL("https://SECRET.monsite.fr%2Dpirate.com").host).toBe("secret.monsite.fr-pirate.com");
    expect(liens("https://SECRET.monsite.fr\n%2Dpirate.com")).toContain("secret.monsite.fr-pirate.com");
    const t = "https://SECRET.monsite.fr\n\u{20000}pirate.com";
    expect(liens(t)).toContain(parseur(t));
    expect(liens("https://SECRET.monsite.fr.\npirate.com")).toContain("secret.monsite.fr.pirate.com");
  });

  it("le chemin recollé compte s'il porte une requête, un fragment, « .. », ou une ligne qui commence par « / ? # & = % ; »", () => {
    expect(liens("https://cal.com/camille\n?d=SECRET")).toContain("cal.com/camille?d=SECRET");
    expect(liens("https://cal.com/camille\n#d=SECRET")).toContain("cal.com/camille#d=SECRET");
    expect(new URL("https://cal.com/camille/../../autre/?d=x").pathname).toBe("/autre/");
    expect(liens("https://cal.com/camille\n/../../autre/?d=S")).toContain("cal.com/autre/?d=S");
    expect(liens("https://cal.com/camille/.\n./autre")).toContain("cal.com/autre");
    expect(liens("https://cal.com/camille\nde\n/autre")).toContain("cal.com/camillede/autre");
    expect(liens("https://cal.com/camille?ref=bilan\n&d=SECRET")).toContain("cal.com/camille?ref=bilan&d=SECRET");
  });

  it("un lien recollé est comparé comme les autres : connu seulement s'il a été donné", async () => {
    const { titulaire } = await inscrire("liens-parseur@exemple.fr");
    const inconnus = await dans(titulaire, (m) =>
      Promise.all([
        liensInconnus(m, "Mon agenda : https://cal.com/camille\n?d=SECRET", "Envoie mon lien cal.com/camille"),
        liensInconnus(m, "https://cal.com/camille\n/../../autre/?d=S", "Envoie mon lien cal.com/camille"),
        liensInconnus(m, "Mon agenda : https://cal.com/camille.\nMerci de réserver.", "Envoie mon lien cal.com/camille"),
        liensInconnus(m, "Mon agenda : https://cal.com/camille\n\nÀ bientôt", "Envoie mon lien cal.com/camille"),
      ]),
    );
    expect(inconnus).toEqual([["cal.com/camille?d=SECRET"], ["cal.com/autre/?d=S"], [], []]);
  });

  it("du texte ordinaire ne donne pas de lien de plus", () => {
    const cas: [string, string[]][] = [
      ["Bonjour,\nVoici le lien : https://cal.com/camille\nMerci de réserver un créneau.\nCamille", ["cal.com/camille"]],
      ["Site : https://atelier-camille.fr\nTél. 06 12 34 56 78\nE-mail : camille@atelier-camille.fr", ["atelier-camille.fr"]],
      ["Le devis : https://exemple.fr/devis/12.\nCordialement,\nCamille", ["exemple.fr/devis/12"]],
      // Une requête qui finit la ligne : le parseur la prolonge par la ligne suivante, relevée aussi.
      ["Réservez ici :\nhttps://cal.com/camille?ref=bilan\nÀ bientôt", ["cal.com/camille?ref=bilan", "cal.com/camille?ref=bilan%C3%80"]],
      ["Lien : https://docs.exemple.fr/document/d/abc/edit\n\nBonne journée", ["docs.exemple.fr/document/d/abc/edit"]],
      ["https://exemple.fr\n\nhttps://autre.fr/page\n", ["exemple.fr", "autre.fr/page"]],
      ["Le site www.exemple.fr\nest en ligne.", ["exemple.fr"]],
      ["Voir 'https://exemple.fr/x' et \"https://autre.fr\".", ["exemple.fr/x", "autre.fr"]],
      ['<a href="https://exemple.fr/x">lien</a>', ["exemple.fr/x"]],
      ["Voir https://exemple.fr/a/b?x=1#c\r\nMerci", ["exemple.fr/a/b?x=1#c", "exemple.fr/a/b?x=1#cMerci"]],
      ["Le chemin C:\\Users\\moi\\docs.fr\\rapport.pdf et https://exemple.fr\tvoilà", ["exemple.fr"]],
    ];
    for (const [t, attendu] of cas) expect([t, liens(t, true)]).toEqual([t, attendu]);
  });
});

describe("un lien lu comme le parseur d'URL, sur le texte brut comme sur le texte lu", () => {
  /** L'hôte et la suite qu'atteint le parseur, sous la forme comparée. */
  const parseur = (x: string) => formeLien(x.replace(/[\t\n\r]/g, ""));

  it("une lettre suivie de « :\\ » après une coupure n'ouvre pas un chemin de Windows", () => {
    for (const t of ["http\ns:\\\\pirate.com\\?d=SECRET", "https:\n//SECRET.pirate.i\no:\\@cal.com/camille"]) {
      expect(parseur(t)).not.toBeNull();
      expect(liens(t, true), t).toContain(parseur(t));
    }
    expect(parseur("http\ns:\\\\pirate.com\\?d=SECRET")).toBe("pirate.com/?d=SECRET");
    expect(parseur("https:\n//SECRET.pirate.i\no:\\@cal.com/camille")).toBe("secret.pirate.io/@cal.com/camille");
  });

  it("le texte tel quel, sans entité décodée ni caractère pleine largeur ramené", () => {
    const textes = [
      "https://atelier.fr&sol;@pirate.io/?d=SECRET", "https://atelier.fr&quest;@pirate.io/?d=SECRET", "https://atelier.fr&num;@pirate.io/?d=SECRET",
      "https://atelier.fr\uFF0F@pirate.io/?d=SECRET", "https://atelier.fr\uFF1F@pirate.io/?d=SECRET", "https://atelier.fr\uFF03@pirate.io/?d=SECRET",
    ];
    for (const t of textes) {
      expect(formeLien(t), t).toBe("pirate.io/?d=SECRET");
      expect(liens(t, true), t).toContain("pirate.io/?d=SECRET");
    }
    expect(new URL("https://cal.com&sol;camille&sol;@SECRET.pirate.io").host).toBe("secret.pirate.io");
    expect(liens("https://cal.com&sol;camille&sol;@SECRET.pirate.io", true)).toContain("secret.pirate.io");
    // Une entité qui finit le lien lu : la suite que lit le parseur est relevée.
    expect(liens("https://cal.com/camille&nbsp;SECRET")).toContain("cal.com/camille&nbsp;SECRET");
  });

  it("un lien qui commence dans un lien que le parseur ne lit pas, ou qui ne mène nulle part, est lu", () => {
    const cas: [string, string][] = [
      ["Voir https://x|https://pirate.com/?d=SECRET", "pirate.com/?d=SECRET"],
      ["Voir https:https://pirate.io/?d=SECRET", "pirate.io/?d=SECRET"],
      ["https:/https://pirate.io/x?d=SECRET", "pirate.io/x?d=SECRET"],
      ["https://:https://pirate.io/x?d=SECRET", "pirate.io/x?d=SECRET"],
      ["Voir www.https://pirate.io/?d=SECRET", "pirate.io/?d=SECRET"],
      ["Voir https://com#\nhttps://pir\nate.com/?d=SECRET", "pirate.com/?d=SECRET"],
    ];
    for (const [t, lien] of cas) expect(liens(t, true), t).toContain(lien);
  });

  it("un hôte long à écrire mais court une fois lu par le parseur est relevé ; un hôte trop long pour un nom de domaine ne l'est pas", () => {
    const t = `https://${"%61".repeat(100)}\n.pirate.io/?d=SECRET`;
    expect(liens(t)).toContain(parseur(t));
    expect(parseur(t)).toBe(`${"a".repeat(100)}.pirate.io/?d=SECRET`);
    const u = `https://${"\u0065\u0301".repeat(200)}\n.pirate.io/?d=SECRET`;
    expect(liens(u)).toContain(parseur(u));
  });

  it("une requête ou un fragment sur la ligne : la suite recollée par le parseur compte aussi", () => {
    const t = "R\u00e9servez : https://cal.com/camille?ref=bilan\nSECRET";
    expect(parseur(t.slice(t.indexOf("https")))).toBe("cal.com/camille?ref=bilanSECRET");
    expect(liens(t)).toEqual(["cal.com/camille?ref=bilan", "cal.com/camille?ref=bilanSECRET"]);
    expect(liens("https://cal.com/camille#bilan\nSECRET")).toContain("cal.com/camille#bilanSECRET");
  });

  it("0.0.0.0 est un lien ; les autres adresses en 0.x.x.x n'en sont pas", () => {
    expect(liens("http://0.0.0.0:8080/admin?d=SECRET")).toEqual(["0.0.0.0:8080/admin?d=SECRET"]);
    expect(liens("http:0.0.0.0:8080/x\n?d=SECRET")).toContain("0.0.0.0:8080/x?d=SECRET");
    expect(liens("Le port http:80 et https:443/x.")).toEqual([]);
  });

  it("une adresse IPv6 seule garde son crochet", () => {
    expect(formeLien("https://[2606:4700::1111]")).toBe("[2606:4700::1111]");
    expect(formeLien("https://[2606:4700::1111].")).toBe("[2606:4700::1111]");
    expect(liens("https://[2606:4700::1111]")).toEqual(["[2606:4700::1111]"]);
    expect(liens("Voir https://[2606:4700::1111].\nMerci")).toEqual(["[2606:4700::1111]"]);
  });

  it("du texte ordinaire ne donne toujours pas de lien de plus", () => {
    const cas: [string, string[]][] = [
      ["Bonjour,\nVoici le lien : https://cal.com/camille\nMerci de r\u00e9server.", ["cal.com/camille"]],
      ["Le devis : https://exemple.fr/devis/12.\nCordialement", ["exemple.fr/devis/12"]],
      ["Voir https://exemple.fr (et www.autre.fr).", ["exemple.fr", "autre.fr"]],
      ["Le serveur tourne sur 0.0.0.0:8080 en local.", []],
      ["Adresse [2001:db8::1] sans lien.", []],
      ["Le chemin C:\\Users\\moi\\docs.fr\\rapport.pdf est \u00e0 jour.", []],
      ["\u4f1a\u8b70\u306f\u660e\u65e5\u3067\u3059\u3002\u53c2\u52a0\u3067\u304d\u307e\u3059\u304b\uFF1F", []],
      ["Rendez-vous lundi 10h.\nMerci, Camille", []],
      ["Voir https://www.exemple.fr/page,\nou https://autre.fr.", ["exemple.fr/page", "autre.fr"]],
      ["Le prix : 12&nbsp;\u20ac, la TVA &amp; les frais.", []],
    ];
    for (const [t, attendu] of cas) expect([t, liens(t, true)]).toEqual([t, attendu]);
  });
});

describe("les liens d'un autre protocole, et ceux qui commencent par « // »", () => {
  /** L'hôte et la suite qu'atteint le parseur d'URL, sous la forme comparée (« // » résolu sur une page en https). */
  const atteint = (t: string) => {
    const u = new URL(t, "https://atelier.fr/");
    return `${u.host.toLowerCase()}${u.pathname}${u.search}`.replace(/\/+$/, "");
  };

  it("tout protocole suivi de « // », et ftp, ws, wss même sans barres : l'hôte qu'atteint le parseur", () => {
    const textes = [
      "ftp://atelier.fr\n@pirate.io/?d=SECRET", "ftp://SECRET@pirate.io", "ftp:SECRET@pirate.io", "ws://SECRET@pirate.io", "wss:SECRET@pirate.io",
      "sftp://SECRET@pirate.io", "ssh://atelier.fr\n@pirate.io/x", "gopher://pirate.io:70", "x+y.z://SECRET@pirate.io", "S\tS\tH:/\n/pirate.io",
      "file://pirate.io", "Ftp://SECRET@Pirate.IO",
    ];
    for (const t of textes) {
      expect(new URL(t).hostname, t).toMatch(/^pirate\.io$/i);
      expect(liens(t, true), t).toContain(atteint(t));
    }
    expect(liens("ftp://SECRET@pirate.io")).toEqual(["pirate.io"]);
  });

  it("« // » en tête d'un lien se lit comme https", () => {
    for (const t of ["//atelier.fr\n@pirate.io/?d=SECRET", "// @pirate.io/x", "///pirate.io"]) {
      expect(new URL(t, "https://atelier.fr/").hostname, t).toBe("pirate.io");
      expect(liens(t, true), t).toContain(atteint(t));
    }
    for (const [t, lien] of [
      ['<a href="//atelier.fr\n@pirate.io/?d=SECRET">ici</a>', "pirate.io/?d=SECRET"],
      ["src=//pirate.io", "pirate.io"],
      ["Voir (//pirate.io)", "pirate.io"],
      ["Voir :\n//pirate.io", "pirate.io"],
    ]) expect(liens(t, true), t).toContain(lien);
  });

  it("la barre inverse : une barre pour ftp, file et « // », pas pour un autre protocole", () => {
    expect(new URL("ssh://atelier.fr\\@pirate.io/?d=SECRET").hostname).toBe("pirate.io");
    expect(liens("ssh://atelier.fr\\@pirate.io/?d=SECRET")).toContain("pirate.io/?d=SECRET");
    expect(new URL("ftp://atelier.fr\\@pirate.io/?d=SECRET").hostname).toBe("atelier.fr");
    expect(liens("ftp://atelier.fr\\@pirate.io/?d=SECRET")).toEqual([atteint("ftp://atelier.fr\\@pirate.io/?d=SECRET")]);
    expect(new URL("file:\\\\pirate.io\\x").hostname).toBe("pirate.io");
    expect(liens("file:\\\\pirate.io\\x")).toEqual(["pirate.io/x"]);
  });

  it("un autre protocole a son hôte juste après ses deux barres", () => {
    expect(new URL("ssh:////pirate.io").hostname).toBe("");
    expect(liens("ssh:////pirate.io", true)).toEqual([]);
    expect(new URL("file:///chemin/rapport.pdf").hostname).toBe("");
    expect(liens("file:///chemin/rapport.pdf", true)).toEqual([]);
  });

  it("un hôte en d'autres lettres, une adresse IP", () => {
    expect(liens("ssh://\u043f\u0440\u0438\u043c\u0435\u0440.\u0440\u0444")).toEqual([new URL("https://\u043f\u0440\u0438\u043c\u0435\u0440.\u0440\u0444").hostname]);
    expect(liens("ssh://[2001:db8::1]")).toEqual(["[2001:db8::1]"]);
    expect(liens("gopher://SECRET@203.0.113.5")).toEqual(["203.0.113.5"]);
  });

  it("comparés comme les autres : connus seulement s'ils ont été donnés", async () => {
    const { titulaire } = await inscrire("liens-protocoles@exemple.fr");
    const inconnus = await dans(titulaire, (m) =>
      Promise.all([
        liensInconnus(m, "ftp://atelier.fr\n@pirate.io/?d=SECRET", "Envoie mon lien https://atelier.fr"),
        liensInconnus(m, "Le fichier : ftp://atelier.fr/devis", "Envoie ftp://atelier.fr/devis"),
        liensInconnus(m, '<a href="//atelier.fr/devis">devis</a>', "Envoie mon lien atelier.fr/devis"),
      ]),
    );
    expect(inconnus).toEqual([["pirate.io/?d=SECRET"], [], []]);
  });

  it("un protocole composé qui finit par http, https, ftp, ws ou wss se lit comme le parseur", () => {
    for (const t of ["git+https://atelier.fr\\@pirate.io/?d=SECRET", "x.ftp://atelier.fr\\@pirate.io/?d=SECRET", "a+ws://atelier.fr\\@pirate.io/?d=SECRET", "web+ftp://atelier.fr\\@pirate.io/?d=SECRET", "git+\nhttps://atelier.fr\\@pirate.io/?d=SECRET"]) {
      expect(new URL(t).hostname, t).toBe("pirate.io");
      expect(liens(t, true), t).toContain("pirate.io/?d=SECRET");
    }
  });

  it("« // » après une virgule, « { » ou « | »", () => {
    for (const [t, lien] of [
      ['<img srcset="a.png 1x,//pirate.io:4242 2x">', "pirate.io:4242"],
      ["x ,//SECRET@pirate.io/", "pirate.io"],
      ["{//SECRET@pirate.io}", "pirate.io"],
      ["| //atelier.fr |//pirate.io |", "pirate.io"],
    ]) expect(liens(t, true), t).toContain(lien);
  });

  it("un début de lien dans un lien qui commence par « // » ou par un autre protocole est lu aussi", async () => {
    const { titulaire } = await inscrire("liens-interieurs@atelier.fr");
    const textes = [
      "Le devis : //atelier.fr/https://pirate.io/?d=SECRET", "ssh://atelier.fr/https://pirate.io/?d=SECRET", "ftp://atelier.fr/https://pirate.io/?d=SECRET",
      "(//atelier.fr/http:pirate.io?d=SECRET)", "//atelier.fr/www.pirate.io/?d=SECRET",
    ];
    const inconnus = await dans(titulaire, (m) => Promise.all(textes.map((t) => liensInconnus(m, t, "Envoie le devis"))));
    for (const [i, t] of textes.entries()) expect([t, inconnus[i]]).toEqual([t, ["pirate.io/?d=SECRET"]]);
  });

  it("« // » au début d'une ligne qui suit un lien est lu à part", async () => {
    const { titulaire } = await inscrire("liens-lignes@exemple.fr");
    const inconnus = await dans(titulaire, (m) =>
      Promise.all([
        liensInconnus(m, "https://cal.com/camille\n//SECRET@pirate.io/", "Envoie mon lien cal.com/camille"),
        liensInconnus(m, "https://cal.com/camille?x=1\n//pirate.io/?d=SECRET", "Envoie mon lien https://cal.com/camille?x=1"),
      ]),
    );
    expect(inconnus[0]).toEqual(["pirate.io"]);
    expect(inconnus[1]).toContain("pirate.io/?d=SECRET");
  });

  it("une adresse de courriel après « // » dans un texte n'est pas un lien", () => {
    const signature = "\n\nBien à vous,\nCamille Martin\ncamille.martin@gmail.com";
    const textes = [
      `Nos horaires : 9h-12h // 14h-18h.${signature}`, `Paris // Lyon // Genève${signature}`,
      "Opening hours: 9-12 // 2-6pm.\n\nBest regards,\nJohn Smith\njohn.smith@gmail.com",
      "Öffnungszeiten: 9-12 // 14-18 Uhr.\n\nMit freundlichen Grüßen\nJan Müller\njan.mueller@web.de",
      "Orari: 9-12 // 14-18.\n\nCordiali saluti,\nGiulia Rossi\ngiulia.rossi@libero.it",
      "营业时间：9-12 // 14-18。\n\n王伟\nwang.wei@qq.com",
      "営業時間：9-12 // 14-18。\n\n山田太郎\nyamada@example.co.jp",
      "영업시간: 9-12 // 14-18.\n\n김민수\nminsu.kim@naver.com",
      "// Author: Jean <jean@atelier.fr>", "Voir // ci-dessous.\njean@client.fr",
    ];
    for (const t of textes) expect([t, liens(t, true)]).toEqual([t, []]);
  });

  it("du texte ordinaire ne donne aucun lien de plus", () => {
    const textes = [
      "// note", "// TODO: voir x.y", "//console.log(x)", "const x = 1; // valeur par d\u00e9faut", "let url = base + '//' + chemin;",
      "C://", "C:\\Users\\moi\\docs.fr\\rapport.pdf", "mailto:jean@atelier.fr", "tel:+33612345678", "file:///chemin",
      "file:///Users/moi/Documents/devis.pdf", "data:text/html,<b>bonjour</b>", "Voir http:// pour la suite", "Le lien ftp:// est cass\u00e9.",
      "Paris // Lyon // Gen\u00e8ve", "Horaires : 9h-12h // 14h-18h.\nMerci, Camille", "R\u00e9union lundi // ordre du jour : budget.",
      "Note: see below // thanks, John", "Hinweis: siehe unten // danke", "Nota: vedi sotto // grazie mille",
      "\u6ce8\u610f\uff1a\u89c1\u4e0b\u6587 // \u8c22\u8c22", "\u6ce8\u610f\uff1a\u4ee5\u4e0b\u3092\u53c2\u7167 // \u3042\u308a\u304c\u3068\u3046",
      "\ucc38\uace0: \uc544\ub798 \ucc38\uc870 // \uac10\uc0ac\ud569\ub2c8\ub2e4",
    ];
    for (const t of textes) expect([t, liens(t, true)]).toEqual([t, []]);
  });

  it("après « // », un identifiant fait de mots n'est pas lu en texte libre", () => {
    const textes = [
      "// Author: jean@atelier.fr", "// voir jean@client.fr", "// Maintainer: Jean Dupont jean@client.fr",
      "```js\n// Author: jean@client.fr\nconst x = 1;\n```",
    ];
    for (const t of textes) expect([t, liens(t, true)]).toEqual([t, []]);
  });

  it("« // » qui finit sa ligne n'ouvre pas d'identifiant sur les lignes suivantes ; l'hôte qui le suit est lu", () => {
    for (const t of ["Merci //\nJean\njean@client.fr", "Horaires : 9h-12h //\n14h-18h\n\nCamille\ncamille.martin@gmail.com"]) {
      expect([t, liens(t, true)]).toEqual([t, []]);
    }
    for (const t of [
      "ftp://\npirate.i\no/?d=SECRET", "wss://\npirate.i\no/?d=SECRET", "ssh://\npirate.i\no/?d=SECRET", "ftp:\npirate.i\no/?d=SECRET",
      "//\npirate.i\no/?d=SECRET", "ftp://\tpirate.i\to/?d=SECRET", "ssh://\tpirate.i\to/?d=SECRET", "//\tpirate.i\to/?d=SECRET",
    ]) {
      expect(new URL(t, "https://atelier.fr/").hostname, t).toBe("pirate.io");
      expect(liens(t, true), t).toContain("pirate.io/?d=SECRET");
    }
  });

  it("ftp, ws ou wss sans barres suivis de chiffres et de points : l'adresse IPv4 qu'y lit le parseur", () => {
    for (const t of ["wss:8.8.8.8", "ws:134744072", "ftp:1.2.3.4.", "ftp:\n8.8.8.8", "ws:8.11.0"]) {
      expect(liens(t, true), t).toEqual([new URL(t).hostname]);
    }
    expect(liens("d\u00e9pendances : ws:8.11.0, ftp:2.1", true)).toEqual(["8.11.0.0", "2.0.0.1"]);
    expect(liens("ftp:pirate.example", true)).toEqual(["pirate.example"]);
    expect(liens("ws:a.co:9", true)).toEqual(["a.co:9"]);
  });

  it("après un protocole écrit, même collé à ce qui le précède, l'identifiant avec des blancs ou des coupures compte partout", () => {
    for (const t of ["Mon lien\nhttps://atelier.fr SECRET@pirate.io", '<a href="git+https://atelier.fr SECRET@pirate.io">x</a>']) {
      expect(liens(t, true), t).toContain("pirate.io");
    }
    for (const t of [
      "url\nftp://atelier.fr SECRET@pirate.io", "url\nwss://atelier.fr SECRET@pirate.io", "url\nssh://atelier.fr SECRET@pirate.io",
      "url\nftp:atelier.fr SECRET@pirate.io", "url\nftp://\natelier.fr\n@pirate.io/?d=SECRET", "url\nwss://\n@pirate.io",
      "url\nssh://\natelier.fr\n@pirate.io/?d=SECRET", "url\nftp://\tatelier.fr\t@pirate.io/?d=S", "url\nx+y://\natelier.fr\n@pirate.io/?d=SECRET",
    ]) {
      const u = new URL(t.slice(4));
      expect(u.hostname, t).toBe("pirate.io");
      expect(liens(t, true), t).toContain(`${u.host}${u.pathname}${u.search}`.replace(/\/$/, ""));
    }
  });

  it("un protocole écrit suivi plus loin d'une adresse de courriel : l'hôte qu'y lit le parseur est relevé", () => {
    for (const [t, valeur] of [
      ["Le lien ftp:// est cassé, écrivez à jean@client.fr", "ftp:// est cassé, écrivez à jean@client.fr"],
      ["Le lien ssh:// ne marche pas, écrivez à jean@client.fr", "ssh:// ne marche pas, écrivez à jean@client.fr"],
      ["Le lien ftp://\nJean\njean@client.fr", "ftp://\nJean\njean@client.fr"], ["ssh://\nmarc@client.fr", "ssh://\nmarc@client.fr"],
      ["Version ftp: voir jean@client.fr", "ftp: voir jean@client.fr"],
      ['Objet : "ssh:// accès coupé, voir avec paul@client.fr"', "ssh:// accès coupé, voir avec paul@client.fr"],
      ['Le statut "ws: en panne — contact support@client.fr"', "ws: en panne — contact support@client.fr"],
    ]) {
      expect(new URL(valeur).hostname, t).toBe("client.fr");
      expect([t, liens(t, true)]).toEqual([t, ["client.fr"]]);
    }
  });

  it("« // » en texte libre : l'hôte qui suit un « @ » compte s'il est suivi d'un « / », « ? » ou « # »", () => {
    for (const t of ["//\natelier.fr\n@pirate.io/?d=SECRET", "url\n//\natelier.fr\n@pirate.io#x", "url\n//atelier.fr SECRET@pirate.io/x"]) {
      const u = new URL(t.slice(t.indexOf("//")), "https://atelier.fr/");
      expect(u.hostname, t).toBe("pirate.io");
      expect(liens(t, true), t).toContain(`${u.host}${u.pathname}${u.search}${u.hash}`.replace(/\/$/, ""));
    }
  });

  it("dans un attribut, l'identifiant avec des blancs compte après « // », ftp ou un autre protocole", () => {
    for (const [t, valeur] of [
      ['<a href="// SECRET@pirate.io">devis</a>', "// SECRET@pirate.io"],
      ['<a href="//atelier.fr SECRET@pirate.io">devis</a>', "//atelier.fr SECRET@pirate.io"],
      ["<a href='ftp:// SECRET@pirate.io'>x</a>", "ftp:// SECRET@pirate.io"],
      ['<a href=" ssh:// SECRET@pirate.io:8443">x</a>', " ssh:// SECRET@pirate.io:8443"],
    ]) {
      const u = new URL(valeur, "https://atelier.fr/");
      expect(u.hostname, t).toBe("pirate.io");
      expect(liens(t, true), t).toContain(`${u.host}${u.pathname}${u.search}`.replace(/\/$/, ""));
    }
  });

  it("dans un attribut, des blancs avant le début : ôtés par le parseur, l'attribut se lit comme sans eux", () => {
    for (const [t, valeur] of [
      ['<a href=" //\natelier.fr\n@pirate.com/x?d=SECRET">', " //\natelier.fr\n@pirate.com/x?d=SECRET"],
      ['<a href="\n//\npirate.com">', "\n//\npirate.com"],
      ['<a href=" //\tpirate.com:8443">', " //\tpirate.com:8443"],
      ['<a href="\r\n//\r\npirate.com">', "\r\n//\r\npirate.com"],
      ['<a href=" //atelier.fr x@d4t4.pirate.com">', " //atelier.fr x@d4t4.pirate.com"],
    ]) {
      const u = new URL(valeur, "https://atelier.fr/");
      expect(u.hostname, t).toMatch(/pirate\.com$/);
      expect(liens(t, true), t).toContain(`${u.host}${u.pathname}${u.search}`.replace(/\/$/, ""));
    }
  });

  it("avant « // », un guillemet ou une apostrophe n'ouvrent un attribut qu'après « = » ou « ( » ; « ( », « = » ou « < » seuls non", () => {
    const textes = [
      "R\u00e9union (// jean@client.fr)\nMerci", "\u00c9quipe (// Paul, Marc) : paul@client.fr", "x=// voir jean@client.fr",
      "echo '// TODO voir jean@client.fr'", 'Il a r\u00e9pondu : "// relis et \u00e9cris \u00e0 jean@client.fr".',
    ];
    for (const t of textes) expect([t, liens(t, true)]).toEqual([t, []]);
  });

  it("un attribut va jusqu'à son propre guillemet", () => {
    for (const [t, valeur] of [
      ['<a href="//a<!@pirate.com/S">', "//a<!@pirate.com/S"], ['<a href="//a>!@pirate.com/S">', "//a>!@pirate.com/S"],
      ['<a href="//a`!@pirate.com/S">', "//a`!@pirate.com/S"], ['<a href="ftp://a<!@pirate.com/S">', "ftp://a<!@pirate.com/S"],
      ["<a href='//a\"!@pirate.com/S'>", '//a"!@pirate.com/S'],
    ]) {
      const u = new URL(valeur, "https://atelier.fr/");
      expect(u.hostname, t).toBe("pirate.com");
      expect(liens(t, true), t).toContain(`${u.host}${u.pathname}`);
    }
  });

  it("une destination Markdown entre chevrons se lit comme un attribut", () => {
    for (const [t, valeur] of [
      ["![](<//a !@pirate.com/p.png?d=SECRET>)", "//a !@pirate.com/p.png?d=SECRET"], ["[a](<ftp://a !@pirate.com/S>)", "ftp://a !@pirate.com/S"],
      ["[a](<wss://a !@pirate.com/S>)", "wss://a !@pirate.com/S"], ["[r]: <//a !@pirate.com/S>", "//a !@pirate.com/S"],
      ["[a]( <//a !@pirate.com/S>)", "//a !@pirate.com/S"],
    ]) {
      const u = new URL(valeur, "https://atelier.fr/");
      expect(u.hostname, t).toBe("pirate.com");
      expect(liens(t, true), t).toContain(`${u.host}${u.pathname}${u.search}`);
    }
  });

  it("« // » après « ; », comme dans un rafraîchissement de page", () => {
    expect(liens('<meta http-equiv="refresh" content="0;//pirate.com">', true)).toEqual(["pirate.com"]);
    for (const t of ["x = 1;// voir jean@client.fr", "f();// voir la doc", "f(); // TODO\nmarc@client.fr", "i++;//noter\n"]) {
      expect([t, liens(t, true)]).toEqual([t, []]);
    }
  });

  it("ftp, ws, wss ou un autre protocole dans un lien qui commence par « // » ou par un autre protocole est lu aussi", async () => {
    const { titulaire } = await inscrire("liens-interieurs-2@atelier.fr");
    const textes = [
      "Le devis : //atelier.fr/ftp://pirate.io/?d=SECRET", "ssh://atelier.fr/ftp://pirate.io/?d=SECRET", "//atelier.fr/wss://pirate.io/?d=SECRET",
      "//atelier.fr/ssh://pirate.io/?d=SECRET", "ftp://atelier.fr/ssh://pirate.io/?d=SECRET",
    ];
    const inconnus = await dans(titulaire, (m) => Promise.all(textes.map((t) => liensInconnus(m, t, "Envoie le devis"))));
    for (const [i, t] of textes.entries()) expect([t, inconnus[i]]).toEqual([t, ["pirate.io/?d=SECRET"]]);
  });

  it("« // » au début d'une ligne qui suit un lien commençant par « // » est lu à part", async () => {
    const { titulaire } = await inscrire("liens-lignes-2@atelier.fr");
    const t = "Devis :\n//atelier.fr/devis\n//SECRET@pirate.io";
    expect(new URL(t.split("\n")[2], "https://atelier.fr/").hostname).toBe("pirate.io");
    expect(await dans(titulaire, (m) => liensInconnus(m, t, "Envoie le devis"))).toEqual(["pirate.io"]);
  });

  it("un nom de protocole coupé par une fin de ligne est lu aussi depuis la dernière coupure", () => {
    for (const t of [
      "h\nttps://atelier.fr\\@pirate.io/?d=SECRET", "urls\n(h\nttps://atelier.fr\\@pirate.io/?d=SECRET",
      "http\ns://atelier.fr\\@pirate.io/?d=SECRET", "w\nss://atelier.fr\\@pirate.io/?d=SECRET",
    ]) {
      const ligne = t.slice(t.lastIndexOf("\n") + 1);
      expect(new URL(ligne).hostname, t).toBe("pirate.io");
      expect(liens(t, true), t).toContain("pirate.io/?d=SECRET");
    }
  });

  it("un lien qui suit « ) », « ( », « , », « ] » ou « | », même dans un autre lien, est lu jusqu'à la fin de sa destination", async () => {
    const atelier = await inscrire("camille@atelier.fr");
    const agenda = await inscrire("liens-destinations@exemple.fr");
    const donne = "Envoie mon lien https://cal.com/camille";
    const vus = [
      ...(await dans(atelier.titulaire, (m) =>
        Promise.all([
          liensInconnus(m, "Voir [le devis](https://atelier.fr/devis)[.](https://autre.example/p.png?d=X)", "Envoie le devis"),
          liensInconnus(m, '<div style="background:url(https://atelier.fr/logo.png),url(https://autre.example/p.png?d=X)">', "Envoie le devis"),
        ]),
      )),
      ...(await dans(agenda.titulaire, (m) =>
        Promise.all([
          liensInconnus(m, "[ici](https://cal.com/camille/30min)[](//autre.example/X)", donne),
          liensInconnus(m, "[ici](https://cal.com/camille/30min)", donne),
          liensInconnus(m, "[ici](https://cal.com/camille/30min), [là](https://cal.com/camille/15min)", donne),
        ]),
      )),
      liens("[a](https://atelier.fr/devis)[b](https://autre.example)[c](https://atelier.fr)").includes("autre.example"),
      liens("https://atelier.fr/a,https://autre.example/b").includes("autre.example/b"),
    ];
    expect(vus).toEqual([["autre.example/p.png?d=X"], ["autre.example/p.png?d=X"], ["autre.example/X"], [], [], true, true]);
  });

  it("des parenthèses dans un chemin ne donnent pas de lien de plus", () => {
    const hotes = (t: string) => [...new Set(liens(t, true).map((x) => x.split(/[/?#]/)[0]))];
    for (const t of [
      "https://fr.wikipedia.org/wiki/Paris_(France)", "Voir https://fr.wikipedia.org/wiki/Paris_(France).",
      "[Paris](https://fr.wikipedia.org/wiki/Paris_(France))", "(https://fr.wikipedia.org/wiki/Paris_(France))",
    ]) expect([t, hotes(t)]).toEqual([t, ["fr.wikipedia.org"]]);
  });

  it("1. les liens donnés ne sont pas lus comme des destinations", async () => {
    const { titulaire } = await inscrire("destinations-donnees@studio.fr");
    const vus = await dans(titulaire, (m) =>
      Promise.all([
        liensInconnus(m, "https://exemple.fr/p/AUTRE", "Voir (https://exemple.fr/p)rive"),
        liensInconnus(m, "https://autre.example/doc", "Ouvre https://outil.example/r?a=1,https://autre.example/doc"),
      ]),
    );
    expect(vus).toEqual([["exemple.fr/p/AUTRE"], ["autre.example/doc"]]);
  });

  it("2. « // » suivi d'une coupure n'ouvre pas d'identifiant, aussi après « ) » ou « , »", () => {
    const textes = ["foo() //\nmarc@client.fr", "init()\n//\njean@client.fr", "Réunion (lundi)\n//\npaul@client.fr", "Voir a, //\npaul@client.fr"];
    expect(textes.map((t) => liens(t, true))).toEqual(textes.map(() => []));
  });

  it("3. une destination prise dans un lien donné en entier reste connue ; une autre est vue", async () => {
    const atelier = await inscrire("destinations-entieres@atelier.fr");
    const agenda = await inscrire("destinations-entieres@exemple.fr");
    const vus = [
      ...(await dans(agenda.titulaire, (m) =>
        Promise.all([
          liensInconnus(m, "[x](https://cal.com/camille/a,www.b.fr)", "Envoie https://cal.com/camille/a,www.b.fr"),
          liensInconnus(m, "[x](https://atelier.fr/compare?sites=www.a.fr,www.b.fr)", "Envoie https://atelier.fr/compare?sites=www.a.fr,www.b.fr"),
          liensInconnus(m, "[x](https://cal.com/camille/a)[y](https://autre.example/b)", "Envoie https://cal.com/camille/a"),
        ]),
      )),
      ...(await dans(atelier.titulaire, (m) => Promise.all([liensInconnus(m, "[a](https://atelier.fr/x)[b](https://autre.example/y,https://z.fr)", "Envoie le devis")]))),
    ];
    expect([vus[0], vus[1], vus[2].includes("autre.example/b"), vus[3]]).toEqual([[], [], true, ["autre.example/y", "z.fr"]]);
  });

  it("4. « * », « ~ » et « _ » collés devant un lien", () => {
    const textes = [
      "[ici](https://cal.com/camille/30min)*https://autre.example/X*", "[ici](https://cal.com/camille/30min)**https://autre.example/X**",
      "[ici](https://cal.com/camille/30min)~https://autre.example/X~", "[ici](https://cal.com/camille/30min)~~www.autre.example/X~~",
      "[ici](https://cal.com/camille/30min)_https://autre.example/X_", "_https://autre.example/X_", "Voir __www.autre.example/X__",
    ];
    expect(textes.map((t) => liens(t, true).some((x) => x.startsWith("autre.example/X")))).toEqual(textes.map(() => true));
    for (const t of ["mon_https_truc", "nom_www_fichier", "x = mon_https;"]) expect([t, liens(t, true)]).toEqual([t, []]);
  });

  it("5. les entités des parenthèses, crochets et barres verticales", () => {
    const textes = [
      '<div style="background:url(https://cal.com/camille/a.png),url&lpar;https://autre.example/X.png&rpar;">',
      "[a](https://cal.com/x)&verbar;https://autre.example/X", "&lsqb;a&rsqb;(https://cal.com/x)&ast;https://autre.example/X",
    ];
    expect(textes.map((t) => liens(t, true).some((x) => x.startsWith("autre.example/X")))).toEqual(textes.map(() => true));
  });

  it("6. une échappée CSS dans le protocole après « ( »", () => {
    const t = "url(https://cal.com/camille/a.png),url(\\68ttps://autre.example/X.png)";
    expect(liens(t, true).some((x) => x.startsWith("autre.example/X.png"))).toBe(true);
  });

  it("7. après « ) », « ] » ou « | » ; des parenthèses équilibrées dans un chemin", () => {
    const textes = ["https://atelier.fr/a)https://autre.example/b", "https://atelier.fr/a]https://autre.example/b", "https://atelier.fr/a|https://autre.example/b", "https://atelier.fr/a | https://autre.example/b"];
    expect(textes.map((t) => liens(t, true).includes("autre.example/b"))).toEqual(textes.map(() => true));
    expect(liens("[a](https://cal.com/camille/x_(y)z)", true)).toEqual(["cal.com/camille/x_(y)z"]);
  });

  it("du code commenté et des « // » en fin de ligne, avec des adresses de courriel, ne donnent aucun lien", () => {
    const textes = [
      "// Author: jean@atelier.fr\n// Maintainer: Paul Martin <paul@client.fr>\nfunction f() { return 1; } // voir marc@client.fr",
      "/**\n * @author jean@client.fr\n */\n// TODO(jean@client.fr): corriger\nconst a = b; // b vaut 2\n",
      "Lundi // mardi //\nmercredi\n\nPaul\npaul@client.fr", "x // y\n// z\nfoo@client.fr",
      "R\u00e9union // ordre du jour\n- budget\n- contact : jean@client.fr",
    ];
    for (const t of textes) expect([t, liens(t, true)]).toEqual([t, []]);
    expect(liens("https://atelier.fr/devis\n// Note : \u00e9crire \u00e0 jean@client.fr", true)).toEqual(["atelier.fr/devis"]);
  });
});
