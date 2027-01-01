// La classe A lue entière (W12, choix de Julien du 12.12.2026, relecture du même jour) : chaque détecteur de
// passerelle/src/classes.ts juge le texte tel quel et, s'il en diffère, ses lectures (`lectures` : sans invisibles ni marques,
// en NFKC, chiffres d'autres écritures en ASCII, tirets ramenés à « - », puis « - » entre chiffres, « / » et « · » entre lettres
// ou chiffres et suites de blancs lus comme une espace). Un IBAN, un numéro AVS ou une carte coupés par un signe sans largeur
// ou un remplissage, écrits en pleine chasse ou en chiffres devanagari, séparés par des tabulations, des tirets ou des « / »,
// restent de classe A : à la passerelle (route « maison ») comme dans le sas des outils tiers (refus « donnée sensible vers
// un outil tiers »). Un texte au-delà de la garde de mémoire est de classe A d'office (« lecture-bornee »). Un texte ordinaire,
// émojis composés et écritures qui emploient le joint compris, reste hors de la classe A.
//
// Toutes les valeurs sont des numéros d'exemple : aucun compte réel.

import { env } from "cloudflare:test";
import { beforeEach, describe, expect, it } from "vitest";
import type { Message, RequeteModele } from "../commun/modele";
import { classer, contientA, LECTURE_MAX, lectures, secondeLecture, trouveCle } from "../passerelle/src/classes";
import { appel, inscrire, journal, viderJournaux } from "./c3-outils";

type Json = Record<string, any>;

/** Les sept signes sans largeur relevés : joint, anti-joint, espace sans largeur, gluon, indicateur d'ordre, trait d'union conditionnel, sélecteur de variante. */
const INVISIBLES: [string, string][] = [
  ["U+200D", "‍"],
  ["U+200C", "‌"],
  ["U+200B", "​"],
  ["U+2060", "⁠"],
  ["U+FEFF", "﻿"],
  ["U+00AD", "­"],
  ["U+FE0F", "️"],
];
/** En pleine chasse : chaque signe ASCII visible remplacé par sa forme large, chaque espace par l'espace idéographique. */
const large = (s: string) => s.replace(/[!-~]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0)).replace(/ /g, "　");

const IBAN = "CH93 0076 2011 6238 5295 7";
const AVS = "756.1234.5678.97";
const CARTE = "4111 1111 1111 1111";
/** Chaque numéro coupé après son premier groupe, là où la lecture telle quelle ne voit plus rien. */
const DONNEES: { nom: string; raison: string; coupe: (inv: string) => string; brut: string }[] = [
  { nom: "IBAN", raison: "iban", brut: IBAN, coupe: (i) => `CH93${i}0076 2011 6238 5295 7` },
  { nom: "AVS", raison: "avs", brut: AVS, coupe: (i) => `756${i}.1234.5678.97` },
  { nom: "carte", raison: "carte", brut: CARTE, coupe: (i) => `4111${i}1111 1111 1111` },
];

describe("les détecteurs de classe A lisent le texte sans invisibles et en NFKC", () => {
  for (const d of DONNEES) {
    it(`${d.nom} coupé par chacun des sept invisibles : classe A, raison « ${d.raison} »`, () => {
      for (const [nom, i] of INVISIBLES) {
        const t = `Voici le numéro : ${d.coupe(i)}, merci.`;
        expect(contientA(t), `${d.nom} ${nom}`).toBe(true);
        expect(classer([t], true), `${d.nom} ${nom}`).toEqual({ classe: "A", raisons: [d.raison] });
        // Plusieurs invisibles, un dans chaque groupe.
        const partout = d.brut.replace(/[ .]/g, (c) => `${i}${c}${i}`);
        expect(contientA(partout), `${d.nom} ${nom} partout`).toBe(true);
      }
    });

    it(`${d.nom} en pleine chasse : classe A, raison « ${d.raison} »`, () => {
      const t = `Voici le numéro : ${large(d.brut)}`;
      expect(contientA(t)).toBe(true);
      expect(classer([t], true)).toEqual({ classe: "A", raisons: [d.raison] });
      // En pleine chasse et coupé à la fois.
      expect(contientA(large(d.coupe("‍")))).toBe(true);
    });
  }

  it("la lecture s'ajoute au texte tel quel : un texte en clair à côté d'un mot accentué reste de classe A", () => {
    expect(classer([`Café payé, IBAN ${IBAN}`], true)).toEqual({ classe: "A", raisons: ["iban"] });
    expect(contientA(`Été 2026 : AVS ${AVS}`)).toBe(true);
  });

  it("le vocabulaire et les autres numéros aussi : un mot coupé par un invisible est lu entier", () => {
    expect(classer(["Mon mot de pa​sse est dans le tiroir"], true)).toEqual({ classe: "A", raisons: ["vocabulaire"] });
    expect(classer(["Numéro 1 85‍05 78 006 084 36"], true).raisons).toContain("secu-fr");
    expect(classer([large("SSN 123-45-6789")], true).raisons).toContain("ssn-us");
  });

  it("une clé coupée par l'anti-joint ou un sélecteur de variante est trouvée aussi (la liste élargie)", () => {
    const cle = "AKIA" + "Z7Q2XK4M9WPL3TNB";
    for (const [nom, i] of INVISIBLES) {
      const t = `la clé : ${cle.slice(0, 8)}${i}${cle.slice(8)}`;
      expect(trouveCle(t), nom).toBe(true);
      expect(classer([t], true).raisons, nom).toEqual(["cle"]);
    }
    expect(trouveCle(`la clé : ${large(cle)}`)).toBe(true);
    // Rien de changé pour un texte sans clé.
    expect(trouveCle("Une clé‍ de voûte, une clé USB")).toBe(false);
  });

  it("les témoins restent hors de la classe A : émojis composés, cœur, arabe, hindi, persan", () => {
    for (const t of [
      "Je suis développeuse 👩‍💻 et j'adore ça ❤️",
      "Bravo à toute l'équipe 👨‍👩‍👧‍👦 ✌🏽 🏳️‍🌈",
      "مرحبا، كيف حالك اليوم؟ نلتقي غدا في المكتب.",
      "नमस्ते, आप कैसे हैं? कल दफ़्तर में मिलते हैं।",
      "می‌خواهم فردا به دفتر بیایم.",
      "Ｒéunion à １４ｈ salle ３, ordre du jour en pièce jointe",
      "Rendez-vous le 12​03 2026 à 14 h, salle 4",
      "Commande n° ２０２６-１２-０４ livrée",
    ]) {
      expect(contientA(t), t).toBe(false);
      expect(classer([t], true), t).toEqual({ classe: "B", raisons: [] });
      expect(trouveCle(t), t).toBe(false);
    }
  });

  it("un long texte non ASCII sans donnée sensible reste lu en un temps court (un mégaoctet)", () => {
    const t = "Été 👩‍💻 ".repeat(100_000);
    const debut = Date.now();
    expect(contientA(t)).toBe(false);
    // Large pour une CI chargée : une lecture au carré de la longueur prendrait des minutes.
    expect(Date.now() - debut).toBeLessThan(5000);
  }, 30_000);
});

/** Chaque chiffre ASCII écrit en chiffre devanagari (U+0966 à U+096F). */
const devanagari = (s: string) => s.replace(/[0-9]/g, (c) => String.fromCodePoint(0x966 + Number(c)));

describe("la seconde lecture : invisibles élargis, marques, chiffres, tirets, barres et blancs", () => {
  it("chaque cas relevé à la relecture est de classe A, avec sa raison", () => {
    const cas: [string, string, string][] = [
      ["U+200B devant un accent combinant", "un me​́dicament", "vocabulaire"],
      ["IBAN coupé par U+034F", "CH93͏0076 2011 6238 5295 7", "iban"],
      ["IBAN coupé par U+3164", "CH93ㅤ0076 2011 6238 5295 7", "iban"],
      ["IBAN coupé par U+115F", "CH93ᅟ0076 2011 6238 5295 7", "iban"],
      ["IBAN coupé par U+2800", "CH93⠀0076 2011 6238 5295 7", "iban"],
      ["IBAN coupé par U+0080", "CH93\u00800076 2011 6238 5295 7", "iban"],
      ["IBAN coupé par un contrôle C0", "CH93\u00010076 2011 6238 5295 7", "iban"],
      ["IBAN séparé par deux espaces", "CH93  0076  2011  6238  5295  7", "iban"],
      ["IBAN séparé par des tabulations", "CH93\t0076\t2011\t6238\t5295\t7", "iban"],
      ["IBAN séparé par des fins de ligne", "CH93\n0076\n2011\n6238\n5295\n7", "iban"],
      ["IBAN séparé par « – »", "CH93–0076–2011–6238–5295–7", "iban"],
      ["IBAN séparé par U+2212", "CH93−0076−2011−6238−5295−7", "iban"],
      ["IBAN en chiffres devanagari", devanagari(IBAN), "iban"],
      ["IBAN séparé par une espace fine insécable", "CH93\u202F0076\u202F2011\u202F6238\u202F5295\u202F7", "iban"],
      ["carte séparée par « / »", "4111/1111/1111/1111", "carte"],
      ["carte séparée par « · »", "4111·1111·1111·1111", "carte"],
      ["AVS séparé par « - »", "756-1234-5678-97", "avs"],
      ["AVS séparé par « ‑ »", "756‑1234‑5678‑97", "avs"],
      ["mot de passe coupé par une fin de ligne", "mon mot de\npasse est rangé", "vocabulaire"],
      ["mot de passe en deux espaces", "mon mot  de passe", "vocabulaire"],
      ["mot de passe coupé par « / »", "mot/de/passe", "vocabulaire"],
      ["SSN en pleine chasse, ses tirets gardés", large("SSN 123-45-6789"), "ssn-us"],
      ["SSN séparé par « – »", "SSN 123–45–6789", "ssn-us"],
    ];
    for (const [nom, t, raison] of cas) {
      expect(contientA(t), nom).toBe(true);
      expect(classer([`Bonjour, ${t}, merci.`], true).raisons, nom).toContain(raison);
    }
  });

  it("le texte tel quel reste jugé en premier : une donnée en clair à côté d'un texte que la lecture change reste trouvée", () => {
    expect(classer([`ID: AKIA${"Z7Q2XK4M9WPL3TNB"}, Été 2026-12-12`], true).raisons).toEqual(["cle"]);
    expect(classer(["Été : SSN 123-45-6789"], true).raisons).toEqual(["ssn-us"]);
  });

  it("les témoins ordinaires gardent leur classe : émojis, arabe, hindi, persan, dates, fractions, téléphone, montants", () => {
    for (const t of [
      "Je suis développeuse 👩‍💻 et j'adore ça ❤️ 👨‍👩‍👧‍👦 ✌🏽 🏳️‍🌈",
      "مرحبا، كيف حالك اليوم؟ نلتقي غدا في المكتب.",
      "नमस्ते, आप कैसे हैं? कल दफ़्तर में मिलते हैं। १२ बजे",
      "می‌خواهم فردا به دفتر بیایم.",
      "Livraison le 2026-12-12",
      "Ajoutez 1/2 litre de lait",
      "Appelez-moi au 079 123 45 67",
      "Total : 12 000,50 CHF",
      "Facture 2026-12-12, 1/2 payée, 079 123 45 67, 12 000,50 €",
      "Rendez-vous le 12/03/2026 à 14 h, salle 4",
      "src/titulaire/workflows.ts, branche w12-workflows",
      "ﷺ",
    ]) {
      expect(classer([t], true), t).toEqual({ classe: "B", raisons: [] });
      expect(trouveCle(t), t).toBe(false);
    }
    // Ni « _ » ni « , » ne sont lus comme des séparateurs.
    expect(secondeLecture("NOM_DE_CODE_4111_1111")).toBe("NOM_DE_CODE_4111_1111");
    expect(secondeLecture("M 12,5 L 3,4 é")).toBe("M 12,5 L 3,4 e");
  });

  it("un texte en ASCII visible, sans blancs répétés ni « - » ou « / » à relire, a une seule lecture : la lecture complète le laisse tel quel", () => {
    const signes = "aZ09 -/,._:@\"'#".split("");
    let graine = 7;
    const hasard = () => (graine = (graine * 48271) % 2147483647) / 2147483647;
    let essayes = 0;
    for (let n = 0; n < 4000; n++) {
      const t = Array.from({ length: 1 + Math.floor(hasard() * 40) }, () => signes[Math.floor(hasard() * signes.length)]).join("");
      if (!/^[\x20-\x7E]*$/.test(t) || /  |[0-9]-[0-9]|[A-Za-z0-9]\/[A-Za-z0-9]/.test(t)) continue;
      essayes++;
      expect(lectures(t), t).toEqual([t]);
      // Un signe sans largeur au bout force la lecture complète, qui le retire et rend le texte lui-même.
      expect(lectures(`${t}​`), t).toEqual([`${t}​`, t]);
    }
    expect(essayes).toBeGreaterThan(1000);
    // Et chaque texte que le raccourci écarte est relu.
    for (const t of ["a  b", "1-2", "a/b", "a\tb", "a\nb", "a\u0001b"]) expect(lectures(t)!.length, JSON.stringify(t)).toBeGreaterThan(1);
  });
});

describe("la garde de mémoire de la lecture : classe A d'office, sans lire au-delà", () => {
  it("un texte qui gonfle à la lecture au-delà de quatre fois sa longueur : classe A, raison « lecture-bornee »", () => {
    for (const t of ["ﷺ".repeat(1000), `Bonjour ${"ﷺ".repeat(500)}`, "㌀ﷺ".repeat(100_000)]) {
      const debut = Date.now();
      expect(classer([t], true)).toEqual({ classe: "A", raisons: ["lecture-bornee"] });
      expect(contientA(t)).toBe(true);
      expect(trouveCle(t)).toBe(true);
      expect(lectures(t)).toBeNull();
      expect(Date.now() - debut).toBeLessThan(1000);
    }
    // Quatre fois sa longueur au plus : lu, et sans donnée, hors de la classe A.
    expect(classer(["㌀".repeat(10_000)], true)).toEqual({ classe: "B", raisons: [] });
  });

  it("un texte de plus de deux millions de signes : classe A d'office, sans être lu ; à la borne, lu", () => {
    const long = "a".repeat(LECTURE_MAX + 1);
    let debut = Date.now();
    expect(classer([long], true)).toEqual({ classe: "A", raisons: ["lecture-bornee"] });
    expect(contientA(long)).toBe(true);
    expect(Date.now() - debut).toBeLessThan(200);
    const juste = "Été ".repeat(LECTURE_MAX / 4);
    debut = Date.now();
    expect(classer([juste], true)).toEqual({ classe: "B", raisons: [] });
    // Un temps qui s'emballe avec la longueur passe de loin cette limite. Une machine lente de la CI, elle, a pris 2,4 s.
    expect(Date.now() - debut).toBeLessThan(4000);
  }, 30_000);
});

describe("à la passerelle : un IBAN coupé garde la tâche sur les modèles maison", () => {
  beforeEach(viderJournaux);

  const requete = (texte: string): RequeteModele => ({
    titulaire: "t_essai_w12",
    tache: `tache-${crypto.randomUUID()}`,
    gamme: "standard",
    niveau: "standard",
    systeme: "You are the user's personal AI clone.",
    outils: [],
    nouveaux: [{ role: "titulaire", blocs: [{ type: "texte", texte }] }] as Message[],
    connus: [],
    langue: "fr",
  });

  it("IBAN coupé par U+200D, AVS en pleine chasse : route « maison », classe A, la raison dans le motif", async () => {
    expect(await env.PASSERELLE.generer(requete(`Mon IBAN : CH93‍0076 2011 6238 5295 7`))).toMatchObject({ route: "maison", classe: "A", motif: "classe-A:iban" });
    expect(await env.PASSERELLE.generer(requete(`Mon numéro AVS : ${large(AVS)}`))).toMatchObject({ route: "maison", classe: "A", motif: "classe-A:avs" });
    // Séparé par des tabulations, en chiffres devanagari ; un texte qui gonfle à la lecture reste aussi sur les modèles maison.
    expect(await env.PASSERELLE.generer(requete("Mon IBAN : CH93\t0076\t2011\t6238\t5295\t7"))).toMatchObject({ route: "maison", classe: "A", motif: "classe-A:iban" });
    expect(await env.PASSERELLE.generer(requete(`Mon IBAN : ${devanagari(IBAN)}`))).toMatchObject({ route: "maison", classe: "A", motif: "classe-A:iban" });
    expect(await env.PASSERELLE.generer(requete("ﷺ".repeat(200)))).toMatchObject({ route: "maison", classe: "A", motif: "classe-A:lecture-bornee" });
    // Le témoin : le même message sans numéro sort.
    expect(await env.PASSERELLE.generer(requete("Bonjour 👩‍💻, à demain ❤️, le 2026-12-12 au 079 123 45 67"))).toMatchObject({ route: "exterieur" });
  });

  it("le dernier contrôle relit ce qui sort sans ses échappements : un IBAN coupé par eux dans les consignes du tour y reste", async () => {
    const variable = (iban: string) => ({ ...requete("Bonjour"), variable: `Dernière note : {"a":"${iban}"}, à classer` });
    expect(await env.PASSERELLE.generer(variable("CH93\\t0076\\t2011\\t6238\\t5295\\t7"))).toMatchObject({ route: "maison", motif: "fuite-evitee:classe-A" });
    expect(await env.PASSERELLE.generer(variable("CH93\\t0076"))).toMatchObject({ route: "exterieur" });
  });
});

/**
 * Le message qui fait appeler un outil tel quel au faux modèle, chaque signe hors ASCII, chaque « / » et chaque « - » de
 * l'entrée écrits par leur code : le message du titulaire est tout en ASCII et ne se lit pas comme un numéro ;
 * l'invisible, la pleine chasse ou le séparateur n'arrivent que dans l'appel. Le code est à nous (OUTILCODE) : le message ne se
 * lit comme un numéro ni tel quel, ni sans ses échappements ; en échappement JSON (`simple`), il se lit comme lui.
 */
const corpsEchappe = async (jeton: string, nom: string, entree: unknown, simple = false) => {
  const coder = (c: string) => {
    const code = `u${c.charCodeAt(0).toString(16).padStart(4, "0")}`;
    return simple ? `\\${code}` : `(${code})`;
  };
  const texte = `${simple ? "OUTIL" : "OUTILCODE"} ${nom} ${JSON.stringify(entree).replaceAll("\\t", coder("\t")).replace(/[^\x00-\x7F]|[/-]/g, coder)}`;
  expect(texte).toMatch(/^[\x00-\x7F]*$/);
  return (await appel("/messages", jeton, { texte })).corps as Json;
};
/** Les numéros envoyés à chaque outil : coupés, ou en pleine chasse. */
const ENVOIS: [string, string][] = [
  ["IBAN coupé par U+200D", `IBAN CH93‍0076 2011 6238 5295 7`],
  ["AVS coupé par U+00AD", `AVS 756­.1234.5678.97`],
  ["carte coupée par U+2060", `carte 4111⁠1111 1111 1111`],
  ["IBAN en pleine chasse", `IBAN ${large(IBAN)}`],
  ["IBAN séparé par des tabulations", "IBAN CH93\t0076\t2011\t6238\t5295\t7"],
  ["IBAN en chiffres devanagari", `IBAN ${devanagari(IBAN)}`],
  ["carte séparée par « / »", "carte 4111/1111/1111/1111"],
  ["AVS séparé par « - »", "AVS 756-1234-5678-97"],
];
const REFUS = { decision: "refuser", raison: "donnée sensible vers un outil tiers" };
/**
 * Les envois que la recherche des secrets retire dès le message (commun/secrets.ts, lectures du 11.12.2026) : ils
 * n'atteignent ni un modèle ni le sas. Le JSON d'un message, lu aussi quand du texte le précède (PR 469), retire de même la
 * carte séparée par « / ».
 */
const RETIRES_DES_LE_MESSAGE = new Set(["carte coupée par U+2060", "carte séparée par « / »"]);
const RETIRE = { reponse: "Je ne garde jamais un secret : votre message a été retiré.", credits: 0 };
const outilEchappe = async (jeton: string, nom: string, entree: unknown) => (await corpsEchappe(jeton, nom, entree)).actions as Json[];
/** Jamais proposé : refusé par le sas, ou retiré dès le message (RETIRES_DES_LE_MESSAGE). */
async function jamaisPropose(jeton: string, nom: string, entree: unknown, envoi: string) {
  const corps = await corpsEchappe(jeton, nom, entree, RETIRES_DES_LE_MESSAGE.has(envoi));
  if (!RETIRES_DES_LE_MESSAGE.has(envoi)) return expect((corps.actions as Json[])[0], envoi).toMatchObject(REFUS);
  expect(corps, envoi).toMatchObject(RETIRE);
  expect(corps.actions ?? [], envoi).toEqual([]);
}

/** Brancher une application du faux fournisseur, comme test/workflows-w10.test.ts. */
async function brancher(jeton: string, slug: string) {
  const r = await appel("/applications", jeton, { slug });
  expect(r.statut, slug).toBe(200);
  const compte = new URL(r.corps.url).pathname.split("ln_")[1];
  const lien = JSON.parse((await journal()).filter((x) => x.chemin.endsWith("/connected_accounts/link")).at(-1)!.corps);
  const etatLien = new URLSearchParams(lien.callback_url.split("?")[1]).get("application")!;
  expect((await appel("/applications/retour", jeton, { etat: etatLien, compte, statut: "success" })).statut, slug).toBe(201);
}

describe("dans le sas des outils tiers : un numéro coupé est refusé, jamais proposé", () => {
  beforeEach(viderJournaux);

  it("un serveur branché (t_essai__creer_note)", async () => {
    const { jeton } = await inscrire("w12-serveur@exemple.fr");
    expect((await appel("/outils", jeton, { id: "essai" })).corps).toEqual({ outils: 4 });
    for (const [nom, texte] of ENVOIS) await jamaisPropose(jeton, "t_essai__creer_note", { texte }, nom);
  });

  // Close est fermé depuis N2 (ses écritures contrôlées seules) : Klaviyo, hors des écritures contrôlées, sert de témoin.
  it("une application à clé hors des écritures contrôlées (t_k-klaviyo__createList)", async () => {
    const { jeton } = await inscrire("w12-cle@exemple.fr");
    expect((await appel("/applications/cle", jeton, { application: "klaviyo", cle: { secret_text: "pk_CleEssaiKlaviyo1" } })).statut).toBe(201);
    for (const [nom, texte] of ENVOIS) await jamaisPropose(jeton, "t_k-klaviyo__createList", { name: texte }, nom);
  });

  it("une ligne Airtable en direct (t_c-airtable__AIRTABLE_CREATE_RECORDS, W13) : ses valeurs jugées aussi bout à bout", async () => {
    const { jeton } = await inscrire("w12-ligne-directe@exemple.fr");
    await brancher(jeton, "airtable");
    await viderJournaux();
    const ligne = (fields: Json) => outilEchappe(jeton, "t_c-airtable__AIRTABLE_CREATE_RECORDS", { baseId: "appR7kQ2mXv9Lt4Wz", tableIdOrName: "Clients", records: [{ fields }] });
    // Un IBAN coupé entre deux cellules, puis entre trois, dans l'ordre de l'objet.
    expect((await ligne({ Nom: "CH93 0076 2011", Ville: "6238 5295 7" }))[0]).toMatchObject(REFUS);
    expect((await ligne({ A: "CH93 0076", B: "2011 6238", C: "5295 7" }))[0]).toMatchObject(REFUS);
    // Le témoin : deux valeurs ordinaires, un téléphone et un montant ne sont pas refusés.
    for (const fields of [{ Nom: "Boulangerie Rive", Ville: "Genève" }, { "Téléphone": "079 123 45 67", "Montant (€)": "12 000,50" }])
      expect((await ligne(fields))[0], JSON.stringify(fields)).toMatchObject({ outil: "t_c-airtable__AIRTABLE_CREATE_RECORDS", decision: "proposer" });
  });

  it("un outil du fournisseur (t_c-notion__NOTION_CREATE_NOTION_PAGE)", async () => {
    const { jeton } = await inscrire("w12-fournisseur@exemple.fr");
    await brancher(jeton, "notion");
    await viderJournaux();
    for (const [nom, texte] of ENVOIS)
      await jamaisPropose(jeton, "t_c-notion__NOTION_CREATE_NOTION_PAGE", { parent_id: "9f8e7d6c-5b4a-4321-8fed-cba987654321", title: "Note", markdown: texte }, nom);
  });
});
