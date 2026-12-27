// Les longs textes nettoyés par morceaux (commun/formes-unicode.ts) : le résultat de `normalize` au signe près, une coupe
// toujours sûre, chaque lecture d'un long texte par morceaux, et une donnée ou un secret posés à cheval sur une coupe
// toujours trouvés.

import { env } from "cloudflare:test";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applicationCle, liaisonApplications } from "../commun/applications";
import { couperReponse } from "../commun/coupes";
import { coupeSure, enForme, type Forme, MORCEAU_FORME } from "../commun/formes-unicode";
import { sansFournisseur } from "../commun/fournisseur";
import { commentaireRefuse, texteControle } from "../commun/gestes";
import { porteUnCodeCourt, surUneLigne } from "../commun/html-restreint";
import { contientSecret, contientSecretLu, secretDansReponse } from "../commun/secrets";
import { PARTAGES, WORKFLOWS } from "../commun/workflows";
import { classer, contientAMetier } from "../passerelle/src/classes";
import { seNomme } from "../passerelle/src/identite";
import { composer, nouvelleTable, pseudonymiserLu } from "../passerelle/src/pseudonymes";
import { appelerApplication } from "../relais/src/applications";
import { appelerComposio } from "../relais/src/composio";
import { normaliser } from "../src/titulaire/autonomie";
import { liens } from "../src/titulaire/bornes";
import { motsDe } from "../src/titulaire/documents";
import { details, distance } from "../src/titulaire/ecart";
import { injonction, normal, normalCourriel } from "../src/titulaire/extraction";
import type { Magasin as VraiMagasin } from "../src/titulaire/magasin";
import { sorte } from "../src/titulaire/noms-vus";
import { deposerPieces } from "../src/titulaire/pieces";
import { relireLecture, relireLivrable } from "../src/titulaire/portrait/relecture";
import { horsDemande, texteNettoye } from "../src/titulaire/tiers";
import * as workflows from "../src/titulaire/workflows";
import { appel, dans, inscrire, type Json } from "./c3-outils";
import { commeLInstance } from "./coupe-comme-instance";

const FORMES: Forme[] = ["NFC", "NFD", "NFKC", "NFKD"];
const signe = (c: number) => String.fromCodePoint(c);
/** L'égalité, sans imprimer un long texte quand elle manque : la forme, la longueur et le premier signe qui diffère. */
function egales(t: string) {
  for (const f of FORMES) {
    const lu = enForme(t, f);
    const attendu = t.normalize(f);
    if (lu === attendu) continue;
    let i = 0;
    while (lu[i] === attendu[i]) i++;
    expect.fail(`${f}, ${t.length} signes, au rang ${i} : ${JSON.stringify(lu.slice(i, i + 8))} au lieu de ${JSON.stringify(attendu.slice(i, i + 8))}`);
  }
}

const FRANCAIS = "Le dossier de Zoé est prêt : l'œuvre complète, à relire dès demain. ";
const COREEN = "안녕하세요 오늘 회의는 세시에 시작합니다. ";
const ORDINAIRES: Record<string, string> = {
  français: FRANCAIS,
  "français décomposé": FRANCAIS.normalize("NFD"),
  chinois: "今天的会议在三点开始，请带上你的笔记。",
  coréen: COREEN,
  "coréen décomposé": COREEN.normalize("NFD"),
  japonais: "ｶﾞｲﾄﾞ ガイド がいど、会議は三時です。",
  hindi: "आज की बैठक तीन बजे शुरू होगी। क़लम लाइए। ",
  arabe: "يبدأ الاجتماع اليوم في الساعة الثالثة، مُحَمَّد. ",
  "pleine chasse": "Ｎｕｍéｒｏ ﬁｎａｌ ① ½ ㎏ ",
  émojis: "Merci 👩‍👩‍👧‍👦 👍🏽 🇨🇭 ❤️ ",
  "moitiés de paires": "a\ud83d b\ude00 \ud83d\ude00 \ude00\ud83d é",
};
/** Un tirage à graine fixe : le même à chaque passage. */
function tirage(graine: number) {
  let g = graine;
  return (n: number) => Math.floor(((g = (Math.imul(g, 1664525) + 1013904223) >>> 0) / 2 ** 32) * n);
}
const MARQUES = Array.from({ length: 0x20000 }, (_, c) => (c >= 0xd800 && c < 0xe000 ? "" : signe(c))).filter((s) => /\p{M}/u.test(s));
/** Un signe sans classe ne se range ni devant U+0345 (la plus grande classe) ni derrière U+0334 (la plus petite). */
const sansClasse = (s: string) => `\u0345${s}`.normalize("NFD") === `\u0345${s}` && `${s}\u0334`.normalize("NFD") === `${s}\u0334`;

afterEach(() => vi.restoreAllMocks());

describe("enForme : le résultat de normalize, au signe près", () => {
  it("un texte ordinaire, quel que soit l'endroit où tombe la coupe", () => {
    for (const t of Object.values(ORDINAIRES)) {
      const long = t.repeat(Math.ceil(1200 / t.length));
      for (let i = 0; i < t.length; i++) egales(long.slice(i));
    }
    egales("");
    expect(MORCEAU_FORME).toBe(256);
    for (const n of [MORCEAU_FORME - 1, MORCEAU_FORME, MORCEAU_FORME + 1]) egales("é".repeat(n));
  });

  it("des textes tirés à graine fixe, un court passage posé sur la coupe", () => {
    const n = tirage(20261224);
    const lots = [...Object.values(ORDINAIRES).map((t) => [...t]), MARQUES, [..."\u1100\u1161\u11a8\u11ff가각\u3131\uffc2\uff9e\u3099か"], [..."\u09c7\u09be\u09d7\u0dd9\u0dcf\u0dca\u{16d63}\u{16d67}\u{16d69}"], [..."aé\u0301\u0327\u0323\u0345\u0334\u0338="]];
    const ordinaire = FRANCAIS.repeat(5);
    for (let k = 0; k < 6000; k++) {
      let passage = "";
      for (let i = 1 + n(12); i > 0; i--) passage += lots[n(lots.length)][n(9)] ?? MARQUES[n(MARQUES.length)];
      egales(ordinaire.slice(0, MORCEAU_FORME - n(passage.length + 1)) + passage + ordinaire.slice(0, n(40)));
    }
  });

  it("un passage sans coupe sûre, rangé et composé signe à signe", () => {
    const n = tirage(7);
    const aClasse = MARQUES.filter((s) => s.normalize("NFD") === s && !sansClasse(s));
    // Toutes les marques du moteur, mêlées : le rang de chacune est celui de sa classe.
    for (const lot of [MARQUES, aClasse])
      for (const base of ["", "a", "\u0915", "\u05d0"]) egales(`${base}${lot.map((s) => [n(1 << 30), s] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]).join("")}é`);
    // Des lettres et des marques de toutes les classes : une marque ne rejoint sa lettre que si rien ne l'en sépare.
    for (let tour = 0; tour < 300; tour++) {
      let passage = "";
      while (passage.length <= MORCEAU_FORME) passage += n(60) ? aClasse[n(n(2) ? 80 : aClasse.length)] : "\u0344";
      egales([..."aeouAEωαかハا="][n(12)] + passage);
    }
    for (const motif of ["\u1161", "\u11a8", "\u1161\u11a8", "\u3161", "\u3160\u3133", "\u314b", "\uffc2", "\uff9e", "\u0378", "\u{16d67}", "\u0301\u0323", "\u0344\u0345\u0334", "\u093c\u094d"])
      for (const base of ["", "a", "\u1100", "가", "\u{16d63}", "क"]) egales(`${FRANCAIS}${base}${motif.repeat(300)}fin é`);
  });

  it("la coupe est sûre devant chaque point de code qu'elle accepte", () => {
    // Le second signe d'une composition : le dernier de la forme décomposée d'un signe que le moteur recompose.
    const seconds = new Set<string>();
    for (let c = 0; c < 0x110000; c++) {
      if (c >= 0xd800 && c < 0xe000) continue;
      const s = signe(c);
      const d = s.normalize("NFD");
      // Une syllabe du coréen se compose selon le signe d'avant : c'est l'essai suivant.
      if (d !== s && s.normalize("NFC") === s && !/[\uac00-\ud7a3]/.test(s)) seconds.add([...d].at(-1)!);
    }
    expect(seconds.size).toBeGreaterThan(60);
    const fautes: string[] = [];
    let acceptees = 0;
    for (let c = 0; c < 0x110000; c++) {
      const s = signe(c);
      if (!coupeSure(`a${s}`, 1)) continue;
      acceptees++;
      for (const f of ["NFD", "NFKD"] as const) {
        const premier = signe(s.normalize(f).codePointAt(0)!);
        if (seconds.has(premier) || !sansClasse(premier)) fautes.push(`${f} ${c.toString(16)}`);
      }
    }
    expect(fautes).toEqual([]);
    expect(acceptees).toBeGreaterThan(100_000);
    // Jamais au milieu d'une paire ; une moitié isolée ne se lie à rien.
    expect([coupeSure("\ud83d\ude00", 1), coupeSure("a\ude00", 1), coupeSure("a\ud83d", 1)]).toEqual([false, true, true]);
  });

  it("en coréen, la coupe est refusée devant un signe qui se lie, et là seulement", () => {
    const suite = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => signe(a + i));
    const jamos = [...suite(0x1100, 0x11ff), ...suite(0x3130, 0x318f), ...suite(0xa960, 0xa97f), ...suite(0xd7b0, 0xd7ff), ...suite(0xffa0, 0xffdc)];
    const fautes: string[] = [];
    for (const avant of [...jamos, ..."가각힣a\u0301"])
      for (const apres of jamos) {
        // Une finale peut se lier à une voyelle seule : la voyelle rejoint alors la consonne qui la précède.
        const lie = (["NFC", "NFKC"] as const).some((f) => ["", "\u1100"].some((x) => (x + avant + apres).normalize(f) !== (x + avant).normalize(f) + apres.normalize(f)));
        if (coupeSure(avant + apres, 1) === lie) fautes.push(`${avant.codePointAt(0)!.toString(16)} ${apres.codePointAt(0)!.toString(16)}`);
      }
    expect(fautes).toEqual([]);
  });

  it("un long texte sans marque se coupe partout", () => {
    for (const t of ["\u3160", "\u314b\u314e", "\u1161", "\uffc2", "\u0378"]) {
      const espion = vi.spyOn(String.prototype, "normalize");
      enForme(t.repeat(4000), "NFKC");
      const longueurs = espion.mock.contexts.map((x) => String(x).length);
      espion.mockRestore();
      // Des morceaux pleins, et deux signes au plus lus devant chaque coupe.
      expect(longueurs.length, JSON.stringify(t)).toBeLessThan((4 * 4000 * t.length) / MORCEAU_FORME);
    }
  });
});

/** Un long texte ordinaire, avec des accents. */
const LONG = FRANCAIS.repeat(20);
/** Un long mot, sans blanc ni ponctuation. */
const MOT = "déjàprêtenété".repeat(80);
/** Du coréen décomposé, sans blanc. */
const JAMOS = "안녕하세요오늘회의는세시에시작합니다".repeat(20).normalize("NFD");

/** La plus longue entrée donnée à `normalize` pendant l'appel, parmi celles qui portent `marque` ; 0 s'il n'y en a aucune. */
async function plusLongue(faire: () => unknown, marque = ""): Promise<number> {
  const espion = vi.spyOn(String.prototype, "normalize");
  await faire();
  const max = (espion.mock.contexts as unknown[]).map(String).reduce((n, x) => (x.includes(marque) ? Math.max(n, x.length) : n), 0);
  espion.mockRestore();
  return max;
}
const parMorceaux = (n: number) => n > 0 && n <= MORCEAU_FORME;

const WOO = { baseUrl: "https://boutique.exemple-client.ch", consumerKey: `ck_${"a1".repeat(20)}`, consumerSecret: `cs_${"b2".repeat(20)}` };
const ADRESSE = `https://exemple.fr/${MOT}`;

describe("un long texte est lu par morceaux", () => {
  const ENDROITS: [string, () => unknown][] = [
    ["classes.ts, lectureCommune et lectureDesSignes", () => classer([LONG], false)],
    ["classes.ts, contientAMetier", () => contientAMetier(LONG)],
    ["secrets.ts, chercher et sansInvisibles", () => contientSecret(LONG)],
    ["secrets.ts, secretLu", () => contientSecretLu([LONG])],
    ["secrets.ts, secretDansReponse", () => secretDansReponse(LONG, [])],
    ["coupes.ts, une valeur", () => couperReponse({ responses: [{ finished: true, data: { avis: LONG } }] }, "formbricks_reponses")],
    ["coupes.ts, une clé", () => couperReponse({ responses: [{ finished: true, data: { [LONG]: "oui" } }] }, "formbricks_reponses")],
    ["gestes.ts, texteControle", () => texteControle(LONG)],
    ["gestes.ts, motifJeton", () => commentaireRefuse(ADRESSE, "")],
    ["gestes.ts, estLien", () => commentaireRefuse(ADRESSE, ADRESSE)],
    ["html-restreint.ts, nettoyer", () => porteUnCodeCourt(LONG)],
    ["html-restreint.ts, profonde", () => surUneLigne(LONG)],
    ["fournisseur.ts, simple", () => sansFournisseur(LONG)],
    ["identite.ts, normaliser", () => seNomme(LONG)],
    ["pseudonymes.ts, composer", () => composer(JAMOS)],
    ["pseudonymes.ts, compose", () => pseudonymiserLu(JAMOS, nouvelleTable(), [])],
    ["tiers.ts, texteNettoye", () => texteNettoye(LONG, "fr")],
    ["tiers.ts, mots", () => horsDemande({ texte: "dossier" }, { properties: { texte: { type: "string" } } }, LONG)],
    ["extraction.ts, normal", () => normal(LONG)],
    ["extraction.ts, normalCourriel", () => normalCourriel(`${MOT}@exemple.fr`)],
    ["extraction.ts, injonction", () => injonction(LONG)],
    ["documents.ts, motsDe", () => motsDe(LONG)],
    ["autonomie.ts, normaliser", () => normaliser(LONG)],
    ["bornes.ts, lisible", () => liens(LONG)],
    ["noms-vus.ts, sorte", () => sorte(MOT)],
    ["workflows.ts, normal", () => workflows.tapeTelQuel("dossier", {}, LONG)],
    ["relecture.ts, court", () => relireLecture(JSON.stringify({ equipe: [], taches: [{ texte: LONG }] }), [])],
    ["relecture.ts, relireLivrable", () => relireLivrable(LONG)],
    ["ecart.ts, mots", () => distance(LONG, "un dossier")],
    ["ecart.ts, un détail", () => details(`Voici É${MOT} pour vous.`, "rien")],
    ["ecart.ts, le premier mot", () => details(`É${MOT} pour vous.`, "rien")],
  ];
  it.each(ENDROITS)("%s", async (_nom, faire) => {
    expect(await plusLongue(faire)).toSatisfy(parMorceaux);
  });

  it("relais, le fournisseur de connexions : la réponse coupée", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({ successful: true, data: { html_url: "https://github.com/megga/site/pull/42", body: LONG } }));
    const d = await commeLInstance({ outil: "GITHUB_GET_A_PULL_REQUEST", utilisateur: "u_essaiformes1", compte: "ca_essai", arguments: {}, coupeReponse: "github_pr" });
    let r: Json = {};
    const max = await plusLongue(async () => (r = await appelerComposio({ COMPOSIO_URL: "https://connexions.exemple", COMPOSIO_API_KEY: "cle-essai" } as never, d)));
    expect(JSON.parse(r.texte).body).toBe(LONG);
    expect(max).toSatisfy(parMorceaux);
  });

  it("relais, applications.ts : la réponse coupée", async () => {
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const executer = async () => ({ texte: JSON.stringify({ campaigns: [{ name: LONG }] }), erreur: false });
    const liaison = liaisonApplications(applicationCle("brevo")!.famille);
    const d = await commeLInstance({ application: "brevo", action: "list_email_campaigns", cle: { secret_text: "xkeysib-cle-essai-brevo1" }, arguments: {}, coupeReponse: "brevo_campagnes" });
    let r: Json = {};
    const max = await plusLongue(async () => (r = await appelerApplication({ [liaison]: { executer } } as never, d)));
    expect(JSON.parse(r.texte).campaigns[0].name).toBe(LONG);
    expect(max).toSatisfy(parMorceaux);
  });

  it("pieces.ts, le texte d'une pièce : le secret cherché, puis le bloc lu par le modèle", async () => {
    const { titulaire } = await inscrire("formes-piece@exemple.fr");
    let texte = "";
    const max = await plusLongue(() =>
      dans(titulaire, async (m) => {
        const r = await deposerPieces(m as unknown as VraiMagasin, 1, [{ nom: "note.txt", type: "text/plain", octets: new TextEncoder().encode(LONG) }]);
        if (!("blocs" in r)) throw new Error(r.erreur);
        texte = r.blocs[0].texte;
      }),
    );
    expect(texte).toContain("<attached_file");
    expect(texte).not.toContain("removed");
    expect(max).toSatisfy(parMorceaux);
  });

  it("workflows.ts, le filtre d'une réponse", async () => {
    const regler = (d: Json) => env.FAUX.fetch("https://x/__applications", { method: "POST", body: JSON.stringify(d) });
    const partage = (PARTAGES as Json[]).find((x) => x.nom === "retour-commande")!;
    const id = `${partage.specialistes[0]}.retour-commande`;
    expect(WORKFLOWS.has(id)).toBe(true);
    const { jeton, titulaire } = await inscrire("formes-filtre@exemple.fr");
    expect((await appel("/applications/cle", jeton, { application: "woocommerce", cle: WOO })).statut).toBe(201);
    // Une adresse de facturation longue, dans la réponse de la boutique : comparée à celle que le titulaire a tapée.
    await regler({ defaut: true });
    await regler({ facturation: `${MOT}@exemple.ch` });
    const entree = { courriel: "client@exemple.ch", commande: "1042", demande: "Le panier est arrivé abîmé.", sujet: "Votre demande de retour" };
    const cles = Object.keys(entree);
    try {
      const max = await plusLongue(() => dans(titulaire, async (m) => workflows.lancer(m as unknown as VraiMagasin, id, entree, { parLeTitulaire: true, tapes: cles, exacts: cles })), "déjàprêt");
      expect(max).toSatisfy(parMorceaux);
    } finally {
      await regler({ defaut: true });
    }
  });
});

describe("à cheval sur une coupe, une donnée sensible et un secret sont trouvés", () => {
  const SENSIBLE = "Zoé est séropositive";
  const SECRET = "code d'accès : Été#4821";
  /** Une coupe : celle d'un morceau, et celle de la lecture signe à signe (passerelle/src/classes.ts, MORCEAU). */
  const COUPES = [MORCEAU_FORME, 1 << 16];
  /** `n` signes ordinaires au plus près, finis par une phrase close. */
  const avant = (n: number, f: Forme) => `${FRANCAIS.repeat(Math.ceil(n / FRANCAIS.length)).normalize(f).slice(0, n - 2)}. `;

  for (const coupe of COUPES)
    for (const f of ["NFC", "NFD"] as const)
      it(`coupe à ${coupe}, ${f === "NFC" ? "composé" : "décomposé"}`, () => {
        const suite = ` ${FRANCAIS}`.normalize(f);
        for (const [donnee, trouve] of [
          [SENSIBLE.normalize(f), (t: string) => classer([t], false).classe === "A"],
          [SECRET.normalize(f), contientSecret],
        ] as const)
          for (let debut = coupe - donnee.length - 1; debut <= coupe + 1; debut++) {
            const t = avant(debut, f) + donnee + suite;
            expect(t.indexOf(donnee)).toBe(debut);
            expect(trouve(t), `${debut}`).toBe(true);
          }
        const sans = avant(coupe + 40, f) + suite;
        expect(classer([sans], false).classe).not.toBe("A");
        expect(contientSecret(sans)).toBe(false);
      });
});

describe("les lignes de la recherche de secret (commun/secrets.ts)", () => {
  /** Les signes qui finissent une ligne pour une expression au drapeau `m`. */
  const FINS = { "\\n": "\n", "\\r": "\r", "U+2028": "\u2028", "U+2029": "\u2029" };
  /** Ce que lisent les trois expressions de ligne : une puce, une ligne de tableau, une variable d'environnement. */
  const LIGNES = ["* Tournesol", "| Bonjour | Zoé |", "VILLE=Lausanne"];

  /** Les expressions au drapeau `m` que la recherche passe à `replace`. */
  function deLigne(t: string): RegExp[] {
    const espion = vi.spyOn(String.prototype, "replace");
    try {
      contientSecret(t);
      const vues = espion.mock.calls.map(([x]) => x as unknown).filter((x): x is RegExp => x instanceof RegExp && x.multiline);
      return [...new Map(vues.map((x) => [x.source, x])).values()];
    } finally {
      espion.mockRestore();
    }
  }

  for (const [nom, fin] of Object.entries(FINS))
    it(`après une longue suite de ${nom}, une ligne ne se lit que depuis ses derniers signes`, () => {
      const suite = fin.repeat(1000);
      const expressions = deLigne(LIGNES.join("\n"));
      expect(expressions).toHaveLength(LIGNES.length);
      for (const ligne of LIGNES) {
        const t = `${suite}  ${ligne}`;
        const departs = expressions.map((x) => {
          const ici = new RegExp(x.source, x.flags.replace("g", "y"));
          return Array.from({ length: t.length }, (_, i) => i).filter((i) => ((ici.lastIndex = i), ici.test(t)));
        });
        const lues = departs.filter((d) => d.length > 0);
        expect(lues, ligne).toHaveLength(1);
        expect(lues[0].at(-1), ligne).toBe(suite.length);
        expect(lues[0].length, ligne).toBeLessThanOrEqual(65);
      }
    });

  it("une ligne en retrait de plus de 64 espaces est lue", () => {
    for (const n of [64, 65, 300])
      for (const t of ["| Mot de passe | Tournesol-8841 |", "export DB_PASSWORD=Tournesol-8841"]) {
        const lues = deLigne(LIGNES.join("\n")).map((x) => new RegExp(x.source, x.flags).exec(`Bonjour\n${" ".repeat(n)}${t}`)?.index).filter((i) => i !== undefined);
        expect(lues, JSON.stringify([n, t])).toEqual([8]);
      }
  });

  it("un secret posé après une fin de ligne, quelle qu'elle soit, reste trouvé", () => {
    for (const fin of Object.values(FINS))
      for (const t of ["* **Mot de passe** : Tournesol-8841", "| Mot de passe | Tournesol-8841 |", "export DB_PASSWORD=Tournesol-8841"])
        for (const n of [1, 2, 300]) expect(contientSecret(`Bonjour${fin.repeat(n)}${t}\nÀ demain`), JSON.stringify([fin, n, t])).toBe(true);
    // Une donnée coupée entre deux lignes d'un tableau.
    for (const t of ["| Carte | 4111 1111 |\r\r| 1111 1111 |", "| Mot de passe : Tourne |\r\r| sol-8841 |", "| Mot de passe |\r\u2028Soleil"]) expect(contientSecret(t), JSON.stringify(t)).toBe(true);
  });
});
