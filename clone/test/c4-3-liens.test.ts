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

  it("le chemin, la requête et le fragment gardent leur casse ; seul l'hôte est mis en minuscules", async () => {
    expect(formeLien("https://Pirate.EXAMPLE/AbC?D=Xy#Z")).toBe("pirate.example/AbC?D=Xy#Z");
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
  });

  it("un lien qui finit une ligne ne se recolle pas à la suivante", () => {
    expect(liens("Mon agenda : https://cal.com/camille.\nMerci de réserver.")).toEqual(["cal.com/camille"]);
    expect(liens("Mon agenda : https://cal.com/camille\nMerci de réserver.")).toEqual(["cal.com/camille"]);
    expect(liens("Le devis : https://exemple.fr/devis/12.\nCordialement")).toEqual(["exemple.fr/devis/12"]);
    expect(liens("Voir https://exemple.fr.\nBest regards")).toEqual(["exemple.fr"]);
    expect(liens("Voir https://exemple.fr\nBest regards")).toEqual(["exemple.fr"]);
    expect(liens("Voir www.exemple.fr\n\tMerci")).toEqual(["exemple.fr"]);
  });

  it("de longs textes hostiles se lisent en un passage", () => {
    const formes = ["www.", "https:", "https://", "https://a\n", "a\n.", "a.", "a@", "x@a.", "&#", "\\", "%2e", "a\u0332.", "a.b/"];
    for (const f of formes) {
      const t = f.repeat(Math.ceil(100_000 / f.length));
      const debut = performance.now();
      liens(t, true);
      expect([f, performance.now() - debut < 250]).toEqual([f, true]);
    }
  });
});

describe("les signes combinants, les chemins de Windows, un protocole suivi d'un nombre", () => {
  it("un hôte avec des signes combinants est lu en entier", () => {
    expect(liens("abc\u0332.pirate.com", true)).toEqual([new URL("https://abc\u0332.pirate.com").hostname]);
    expect(liens("डेटा.pirate.com", true)).toEqual([new URL("https://डेटा.pirate.com").hostname]);
    expect(liens("ข้อมูล.pirate.com", true)).toEqual([new URL("https://ข้อมูล.pirate.com").hostname]);
    expect(liens("pirate.भारत/x")).toEqual([`${new URL("https://pirate.भारत").hostname}/x`]);
  });

  it("un chemin de fichier de Windows n'est pas un lien ; un chemin réseau et https:\\\\ le restent", () => {
    expect(liens("C:\\Users\\moi\\docs.fr\\rapport.pdf", true)).toEqual([]);
    expect(liens("Dans D:\\Projets\\site.fr\\index.html.", true)).toEqual([]);
    expect(liens("\\\\serveur.local\\partage")).toEqual(["serveur.local/partage"]);
    expect(liens("https:\\\\pirate.example\\?d=x")).toEqual(["pirate.example/?d=x"]);
  });

  it("« http:80 » n'est pas un lien", () => {
    expect(liens("Le port http:80 et https:443/x.")).toEqual([]);
    expect(liens("https:pirate.example/x")).toEqual(["pirate.example/x"]);
  });
});
