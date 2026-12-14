// Le lot S2c du plan 29 (docs/clone-agent/29-plan-80-workflows.md, sections 4 et 6) : le choix de trois comportements nommés
// (IDENTITES, COMMENTAIRES_CONTROLES, CONVERSIONS_MICROS) passe de commun/gestes.ts aux fichiers
// atelier/gabarits/catalogue/_applications/<application>.json ; le code de chaque comportement reste en code. Le déplacement
// ne doit rien changer à ce que le clone fait. Cet essai fige, avant le déplacement, sur des jeux fixes de sondes :
// - IDENTITES : les noms dans l'ordre, l'application et l'outil de chacun, ce que rend `valeur` ; les identités posées par
//   les correspondances livrées ; les refus de chargement d'une identité (lireGeste, lireGestes), message exact ;
// - COMMENTAIRES_CONTROLES : la table, commentaireDe sur les triplets livrés et voisins, commentaireRefuse et
//   refusDesLectures sur un jeu large de textes ;
// - CONVERSIONS_MICROS : la table, conversionMicros sur les paires livrées et voisines, enUnites, convertirMicros,
//   nombreDeLignes et garderDepassements sur un jeu large de réponses ; DEPASSEMENTS et COUPES_DITES, qui nomment la
//   conversion, depassementDe et coupeDe, et le refus d'une conversion inconnue nommée par un fichier ;
// - les vérifications au chargement (identitesValides, conversionsValides, commentairesValides, depassementsValides,
//   coupesValides) : sur les tables livrées, et leurs messages sur des tables fausses ;
// - le gel (Object.isFrozen) de chaque table et de ses sous-objets.
// Les grands jeux s'écrivent en nombre et en empreinte ; les noms, les applications, les outils, les tables et un jeu court
// de sondes nommées restent lisibles.
//
// L'attendu (test/comportements-s2c-avant.json) sort de l'exécution de ce code, jamais écrit à la main :
//   npx vitest run test/comportements-s2c.test.ts -u
// Sans « -u », un écart fait échouer l'essai ; en CI, un attendu absent aussi.

import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import table from "../../atelier/gabarits/catalogue/_gestes.json";
import {
  commentaireDe,
  commentaireRefuse,
  COMMENTAIRES_CONTROLES,
  commentairesValides,
  conversionMicros,
  conversionsValides,
  CONVERSIONS_MICROS,
  convertirMicros,
  coupeDe,
  COUPES_DITES,
  coupesValides,
  DEPASSEMENTS,
  depassementDe,
  depassementsValides,
  enUnites,
  garderDepassements,
  GESTES,
  IDENTITES,
  identitesValides,
  lecturesControle,
  lireGeste,
  lireGestes,
  nombreDeLignes,
  RAMENES_A_GUILLEMET,
  refusDesLectures,
  tableCoupesDites,
  tableDepassements,
  type CommentaireDef,
  type Geste,
  type Identite,
  type MicrosDef,
  type TicketCommente,
} from "../commun/gestes";
import { FICHIERS_APPLICATIONS, lireApplications } from "../commun/tables-applications";

type Json = Record<string, unknown>;
const empreinte = (x: unknown): string => createHash("sha256").update(typeof x === "string" ? x : JSON.stringify(x)).digest("hex");
const courte = (x: unknown): string => empreinte(x).slice(0, 16);

/** Une valeur décrite sans perte pour l'attendu : JSON ne sait écrire ni undefined, ni NaN, ni un bigint. */
function decrire(v: unknown): string {
  if (v === undefined) return "undefined";
  if (typeof v === "number") return Object.is(v, -0) ? "-0" : String(v);
  if (typeof v === "bigint") return `${v}n`;
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "function" || typeof v === "symbol") return typeof v;
  return JSON.stringify(v);
}

/** Le message d'une erreur levée, avec sa classe ; « passe » si rien n'est levé. */
function refus(f: () => unknown): string {
  try {
    f();
    return "passe";
  } catch (e) {
    return `${(e as Error).constructor.name} : ${(e as Error).message}`;
  }
}

/** Le gel d'une table : chaque objet atteint par ses propriétés propres, avec son chemin. */
function gel(o: unknown, chemin = "", vus = new Set<unknown>()): [string, string, boolean][] {
  if ((typeof o !== "object" && typeof o !== "function") || o === null || vus.has(o)) return [];
  vus.add(o);
  const l: [string, string, boolean][] = [[chemin || "(racine)", Array.isArray(o) ? "liste" : typeof o, Object.isFrozen(o)]];
  if (typeof o === "function") return l;
  for (const k of Object.getOwnPropertyNames(o)) if (!(Array.isArray(o) && k === "length")) l.push(...gel((o as Json)[k], chemin ? `${chemin}.${k}` : k, vus));
  return l;
}

/** Des rangs croissants écrits en plages : [début, fin] pour une suite, le rang seul sinon. */
const plages = (r: number[]): (number | [number, number])[] => {
  const p: (number | [number, number])[] = [];
  for (let i = 0; i < r.length; ) {
    let j = i;
    while (j + 1 < r.length && r[j + 1] === r[j] + 1) j++;
    p.push(j > i ? [r[i], r[j]] : r[i]);
    i = j + 1;
  }
  return p;
};

// ---------- Les triplets (geste, application, outil) et les paires (application, outil) ----------

/** Les paires livrées, puis les voisines : une autre casse, un blanc, les clés du prototype, rien. */
function paires(): [string, string][] {
  const livrees: [string, string][] = [];
  for (const g of GESTES.values()) for (const [app, c] of Object.entries(g.applications)) livrees.push([app, c.outil]);
  const apps = [...new Set(livrees.map((p) => p[0]))].sort();
  const outils = [...new Set(livrees.map((p) => p[1]))].sort();
  const voisinsApps = ["", "Googleads", "GOOGLEADS", "googleads ", "google_ads", "GitHub", "github ", "Linkedin", "linkedin_", "essai", "__proto__", "constructor", "toString", "hasOwnProperty", "valueOf"];
  const voisinsOutils = ["", "googleads_search_gaql", "GOOGLEADS_SEARCH_GAQL ", "GOOGLEADS_SEARCH", "GITHUB_CREATE_AN_ISSUE_COMMENT ", "github_create_an_issue_comment", "LINKEDIN_GET_MY_INFO", "linkedin_get_my_info", "__proto__", "constructor", "toString"];
  const l = new Map<string, [string, string]>();
  const mettre = (a: string, o: string) => l.set(JSON.stringify([a, o]), [a, o]);
  for (const [a, o] of livrees) mettre(a, o);
  // Chaque application avec chaque outil livré et voisin ; chaque voisine avec les mêmes.
  for (const a of [...apps, ...voisinsApps]) for (const o of [...outils, ...voisinsOutils]) mettre(a, o);
  return [...l.values()];
}
const PAIRES = paires();
const NOMS_GESTES = [
  ...GESTES.keys(),
  "", "inconnu__geste", "developpement__commenter_ticket ", "Developpement__commenter_ticket", "developpement__commenter", "publicite__budget_", "Publicite__rapport",
  "__proto__", "constructor", "toString", "hasOwnProperty", "valueOf", "isPrototypeOf",
];

// ---------- IDENTITES ----------

/** Les identifiants essayés dans `{ id }` : chaînes de toutes formes, puis valeurs d'autres types. */
function idsEssayes(): [string, unknown][] {
  const l: [string, unknown][] = [];
  const signes = ["a", "Z", "0", "_", "-", ".", " ", "~", "/", ":", "@", "é", "а", "ａ", "０", "١", "\u200b", "\u00ad", "\u202e", "\n", "\r", "\t", "\u0000", "😀", "\u0301", "%", "+", "=", "<"];
  for (const c of signes) for (const n of [0, 1, 2, 10, 63, 64, 65, 100]) l.push([`${decrire(c)}×${n}`, c.repeat(n)]);
  const bons = ["abc", "ABC", "aBc-123_XYZ", "Z9x_-", "a".repeat(64), "-", "_", "0", "id", "urn:li:person:abc"];
  for (const b of bons) {
    for (const v of [b, `${b}\n`, `\n${b}`, ` ${b}`, `${b} `, `${b}\u200b`, `\u200b${b}`, `${b}.`, `${b}/x`, b.normalize("NFD"), b.toUpperCase(), `${b}é`, `${b}а`, `${b}ａ`, `${b}\u0000`])
      l.push([decrire(v), v]);
  }
  const autres: unknown[] = [undefined, null, true, false, 0, 1, -1, 1.5, -0, NaN, Infinity, 2 ** 53, 12345678901234567890n, [], ["abc"], {}, { id: "abc" }, new String("abc"), () => "abc"];
  for (const v of autres) l.push([`(${typeof v}) ${decrire(v)}`, v]);
  return l;
}

/** Les réponses essayées : chaque identifiant dans plusieurs enveloppes, puis des réponses sans objet. */
function reponsesIdentite(): [string, unknown][] {
  const l: [string, unknown][] = [];
  for (const [d, id] of idsEssayes()) {
    l.push([`{id:${d}}`, { id }]);
    l.push([`{id:${d},autre}`, { id, autre: 1, firstName: "Léa" }]);
    l.push([`{sub:${d}}`, { sub: id }]);
    l.push([`{data:{id:${d}}}`, { data: { id } }]);
    l.push([`[{id:${d}}]`, [{ id }]]);
    l.push([`proto{id:${d}}`, Object.create({ id })]);
    l.push([`sansProto{id:${d}}`, Object.assign(Object.create(null), { id })]);
    l.push([`liste+id:${d}`, Object.assign([], { id })]);
    l.push([`lecteur{id:${d}}`, Object.defineProperty({}, "id", { get: () => id, enumerable: true })]);
    l.push([`gele{id:${d}}`, Object.freeze({ id })]);
  }
  const sans: [string, unknown][] = [
    ["undefined", undefined], ["null", null], ["0", 0], ["1", 1], ["\"abc\"", "abc"], ["\"id\"", "id"], ["true", true], ["[]", []], ["{}", {}],
    ["fonction+id", Object.assign(() => 1, { id: "abc" })], ["String+id", Object.assign(new String("x"), { id: "abc" })],
    ["Map", new Map([["id", "abc"]])], ["Date+id", Object.assign(new Date(0), { id: "abc" })], ["{ID}", { ID: "abc" }], ["{Id}", { Id: "abc" }], ["{\"id \"}", { "id ": "abc" }],
    ["JSON __proto__", JSON.parse('{"__proto__":{"id":"abc"}}')], ["JSON id puis __proto__", JSON.parse('{"id":"abc","__proto__":{"id":"x"}}')],
  ];
  return [...l, ...sans];
}

/** Ce que chaque essai relève, écrit dans l'attendu par le dernier. */
const resultats: Record<string, unknown> = {};

describe("S2c : les comportements nommés figés avant le déplacement", () => {
  it("IDENTITES : noms, application, outil, valeur, identités posées, refus de chargement", () => {
    const noms = Object.keys(IDENTITES);
    const fiches = noms.map((n) => {
      const i = (IDENTITES as Readonly<Record<string, Identite>>)[n];
      return { nom: n, application: i.application, outil: i.outil, cles: Object.keys(i), valeur: typeof i.valeur, arite: i.valeur.length };
    });
    const reponses = reponsesIdentite();
    const parIdentite: Record<string, unknown> = {};
    for (const n of noms) {
      const i = (IDENTITES as Readonly<Record<string, Identite>>)[n];
      const sorties = reponses.map(([, r]) => i.valeur(r));
      const acceptees = sorties.flatMap((s, k) => (s === null ? [] : [k]));
      // Chaque sortie est une chaîne ou null, jamais autre chose.
      for (const s of sorties) expect(s === null || typeof s === "string").toBe(true);
      parIdentite[n] = {
        acceptees: plages(acceptees),
        nombreAcceptees: acceptees.length,
        sorties: empreinte(sorties),
        // Les sorties acceptées, lisibles, avec la sonde qui les donne.
        lisibles: acceptees.map((k) => [reponses[k][0], sorties[k]]),
      };
    }

    // Les identités posées par les correspondances livrées.
    const posees: [string, string, string, string][] = [];
    for (const [geste, g] of GESTES)
      for (const [app, c] of Object.entries(g.applications)) for (const [ch, n] of Object.entries(c.identite ?? {})) posees.push([geste, app, ch, n]);
    expect(posees.length).toBeGreaterThan(0);

    // Les refus de chargement : la correspondance livrée de chaque identité posée, son identité remplacée.
    const t = table as unknown as { version: number; gestes: Record<string, Json> };
    const chargements: [string, string, string, string][] = [];
    const essais: [string, (c: Json, app: string) => [string, Json]][] = [
      ["livrée", (c, app) => [app, c]],
      ["inconnue", (c, app) => [app, { ...c, identite: { author: "inconnue" } }]],
      ["autre casse", (c, app) => [app, { ...c, identite: { author: "Linkedin_personne" } }]],
      ["avec blanc", (c, app) => [app, { ...c, identite: { author: "linkedin_personne " } }]],
      ["du prototype toString", (c, app) => [app, { ...c, identite: { author: "toString" } }]],
      ["du prototype constructor", (c, app) => [app, { ...c, identite: { author: "constructor" } }]],
      ["du prototype __proto__", (c, app) => [app, { ...c, identite: { author: "__proto__" } }]],
      ["d'une autre application (essai)", (c) => ["essai", c]],
      ["d'une autre application (wordpress)", (c) => ["wordpress", c]],
      ["d'une autre application (linkedin_)", (c) => ["linkedin_x", c]],
      ["nombre", (c, app) => [app, { ...c, identite: { author: 1 } }]],
      ["null", (c, app) => [app, { ...c, identite: { author: null } }]],
      ["liste", (c, app) => [app, { ...c, identite: { author: ["linkedin_personne"] } }]],
      ["objet", (c, app) => [app, { ...c, identite: { author: { nom: "linkedin_personne" } } }]],
      ["vide (objet)", (c, app) => [app, { ...c, identite: {} }]],
      ["vide (chaîne)", (c, app) => [app, { ...c, identite: { author: "" } }]],
      ["identite chaîne", (c, app) => [app, { ...c, identite: "linkedin_personne" }]],
      ["identite liste", (c, app) => [app, { ...c, identite: ["linkedin_personne"] }]],
      ["identite null", (c, app) => [app, { ...c, identite: null }]],
      ["identite nombre", (c, app) => [app, { ...c, identite: 0 }]],
      ["chemin d'un champ", (c, app) => [app, { ...c, identite: { commentary: "linkedin_personne" } }]],
      ["chemin d'une constante", (c, app) => [app, { ...c, identite: { visibility: "linkedin_personne" } }]],
      ["chemin imbriqué", (c, app) => [app, { ...c, identite: { "author.id": "linkedin_personne" } }]],
      ["chemin parent d'un champ", (c, app) => [app, { ...c, identite: { "commentary.x": "linkedin_personne" } }]],
      ["chemin vide", (c, app) => [app, { ...c, identite: { "": "linkedin_personne" } }]],
      ["chemin a..b", (c, app) => [app, { ...c, identite: { "a..b": "linkedin_personne" } }]],
      ["chemin __proto__", (c, app) => [app, { ...c, identite: JSON.parse('{"__proto__":"linkedin_personne"}') }]],
      ["chemin constructor", (c, app) => [app, { ...c, identite: { constructor: "linkedin_personne" } }]],
      ["deux chemins", (c, app) => [app, { ...c, identite: { author: "linkedin_personne", owner: "linkedin_personne" } }]],
      ["deux fois le même chemin (JSON)", (c, app) => [app, { ...c, identite: JSON.parse('{"author":"inconnue","author":"linkedin_personne"}') }]],
      ["identité puis inconnue", (c, app) => [app, { ...c, identite: { author: "linkedin_personne", owner: "inconnue" } }]],
    ];
    for (const [geste, app] of new Set(posees.map(([g, a]) => `${g}\u0000${a}`).map((x) => x.split("\u0000") as [string, string])))
      for (const [quoi, f] of essais) {
        const def = structuredClone(t.gestes[geste]);
        const c = (def.applications as Record<string, Json>)[app];
        const [vers, nouvelle] = f(c, app);
        def.applications = { [vers]: nouvelle };
        const seul = refus(() => lireGeste(geste, def));
        const toute = refus(() => lireGestes({ version: t.version, gestes: { ...t.gestes, [geste]: def } }));
        chargements.push([`${geste} / ${app}`, quoi, seul, toute]);
      }
    // La table livrée passe telle quelle.
    expect(refus(() => lireGestes(t))).toBe("passe");

    const o = { noms, fiches, reponses: { nombre: reponses.length, empreinte: empreinte(reponses.map((r) => r[0])) }, parIdentite, posees, chargements };
    resultats.identites = o;
  });

  it("COMMENTAIRES_CONTROLES : table, commentaireDe, commentaireRefuse, refusDesLectures", () => {
    const triplets: [string, string, string, string | null][] = [];
    let essayes = 0;
    for (const g of NOMS_GESTES)
      for (const [a, o] of PAIRES) {
        essayes++;
        const d = commentaireDe(g, a, o);
        if (d !== undefined) {
          expect(d).toBe((COMMENTAIRES_CONTROLES as Readonly<Record<string, CommentaireDef>>)[g]);
          triplets.push([g, a, o, g]);
        }
      }

    const textes = textesCommentaires();
    const titulaires = (t: string): unknown[] => [undefined, 42, "", t, `Note : ${t}`, MESSAGE];
    const tickets: (TicketCommente | undefined)[] = [undefined, { compte: "megga", depot: "site.web", numero: 12 }, { compte: "MEGGA", depot: "Site.web", numero: 13 }];
    const code = (m: string | null) => (m === null ? "-" : m[0]);
    const comptes: Record<string, number> = {};
    const parFragment: [string, string, string, string][] = [];
    for (const f of FRAGMENTS) {
      const nus: string[] = [];
      const lectures: string[] = [];
      const tous: string[] = [];
      for (const [p, s] of AUTOUR) {
        const t = p + f + s;
        let ligne = "";
        for (const lui of titulaires(t)) for (const k of tickets) ligne += code(commentaireRefuse(t, lui, k));
        let ligneL = "";
        const [d, n, b] = lecturesControle(t);
        const [ld, ln, lb] = lecturesControle(`Note : ${t}`);
        for (const [l, siennes] of [[[n], [ln]], [[d], [ld]], [[b], [lb]], [[n, d, b], [ln, ld, lb]], [[b, d, n], [lb, ld, ln]], [[n, d, b], []]] as [string[], string[]][])
          for (const k of tickets) ligneL += code(refusDesLectures(l, siennes, k));
        for (const c of ligne + ligneL) comptes[c] = (comptes[c] ?? 0) + 1;
        if (p === "" && s === "") {
          nus.push(ligne);
          lectures.push(ligneL);
        }
        tous.push(ligne, ligneL, JSON.stringify(lecturesControle(t)));
      }
      parFragment.push([f, nus[0], lectures[0], courte(tous)]);
    }
    // Le jeu entier : chaque fragment entouré, ses deux lignes de codes et ses trois lectures.
    expect(textes.length).toBe(FRAGMENTS.length * AUTOUR.length);
    resultats.commentaires = {
      table: COMMENTAIRES_CONTROLES,
      triplets: { essayes, empreinte: empreinte([NOMS_GESTES, PAIRES]), trouves: triplets },
      codes: "- : passe, c : commande, r : reference, m : mention ; titulaire (undefined, 42, \"\", le texte, « Note : » + le texte, MESSAGE) × ticket (aucun, megga/site.web#12, MEGGA/Site.web#13)",
      lectures: "refusDesLectures : [n] [d] [b] [n,d,b] [b,d,n] avec les lectures de « Note : » + le texte au même rang, puis [n,d,b] sans ; × ticket",
      autour: AUTOUR,
      textes: { nombre: textes.length, empreinte: empreinte(textes.join("\u0000")) },
      comptes,
      parFragment,
    };
  });

  it("CONVERSIONS_MICROS : table, conversionMicros, enUnites, convertirMicros, nombreDeLignes, DEPASSEMENTS, COUPES_DITES", () => {
    const conv = CONVERSIONS_MICROS as Readonly<Record<string, MicrosDef>>;
    const paires: [string, string, string][] = [];
    for (const [a, o] of PAIRES) {
      const d = conversionMicros(a, o);
      if (d !== undefined) {
        const nom = Object.keys(conv).find((k) => conv[k] === d)!;
        expect(d).toBe(conv[nom]);
        paires.push([a, o, nom]);
      }
    }
    // DEPASSEMENTS et COUPES_DITES : leur conversion est l'objet même de CONVERSIONS_MICROS.
    const nommees = (t: Readonly<Record<string, { conversion: MicrosDef }>>) =>
      Object.entries(t).map(([g, d]) => {
        const nom = Object.keys(conv).find((k) => conv[k] === d.conversion);
        expect(nom, g).toBeDefined();
        expect(d.conversion).toBe(conv[nom!]);
        return [g, nom, { ...d, conversion: `(CONVERSIONS_MICROS.${nom})` }];
      });
    const triplets: Record<string, [string, string, string][]> = { depassementDe: [], coupeDe: [] };
    for (const g of NOMS_GESTES)
      for (const [a, o] of PAIRES) {
        const d = depassementDe(g, a, o);
        if (d !== undefined) {
          expect(d).toBe(DEPASSEMENTS[g]);
          triplets.depassementDe.push([g, a, o]);
        }
        const c = coupeDe(g, a, o);
        if (c !== undefined) {
          expect(c).toBe(COUPES_DITES[g]);
          triplets.coupeDe.push([g, a, o]);
        }
      }

    const unites = MONTANTS.map((m) => [decrire(m), enUnites(m)]);
    const reponses = reponsesMicros();
    const defs = Object.entries(conv);
    const instants = [Date.UTC(2026, 11, 13, 12), Date.UTC(2026, 11, 1, 3), Date.UTC(2026, 10, 30, 23, 30), NaN];
    const sorties = reponses.map((t) =>
      defs.map(([, d]) => [
        convertirMicros(t, d),
        nombreDeLignes(t, d),
        ...Object.values(DEPASSEMENTS).filter((x) => x.conversion === d).flatMap((x) => instants.map((i) => garderDepassements(t, x, i))),
      ]),
    );
    const convertis = sorties.filter((s) => s[0][0] !== null).length;
    const lignes: Record<string, number> = {};
    for (const s of sorties) lignes[String(s[0][1])] = (lignes[String(s[0][1])] ?? 0) + 1;
    resultats.conversions = {
      table: CONVERSIONS_MICROS,
      paires: { essayees: PAIRES.length, trouvees: paires },
      depassements: nommees(DEPASSEMENTS),
      coupesDites: nommees(COUPES_DITES),
      triplets: { essayes: NOMS_GESTES.length * PAIRES.length, ...triplets },
      ramenes: Array.from({ length: 0x110000 }, (_, c) => c).filter((c) => (c < 0xd800 || c > 0xdfff) && RAMENES_A_GUILLEMET.test(String.fromCodePoint(c))).map((c) => c.toString(16)),
      enUnites: unites,
      reponses: { nombre: reponses.length, empreinte: empreinte(reponses.join("\u0000")), convertis, lignes, sorties: empreinte(sorties) },
      lisibles: REPONSES_LISIBLES.map((t) => [t, ...sorties[reponses.indexOf(t)][0]]),
    };
  });

  it("les vérifications au chargement : les tables livrées passent, les fausses sont refusées", () => {
    const g = GESTES as ReadonlyMap<string, Geste>;
    const id = (i: Partial<Identite>) => ({ x: { application: "linkedin", outil: "LINKEDIN_GET_MY_INFO", valeur: () => null, ...i } as Identite });
    const identites: [string, string][] = [
      ["livrées", refus(() => identitesValides(IDENTITES))],
      ["vide", refus(() => identitesValides({}))],
      ["application en majuscules", refus(() => identitesValides(id({ application: "Linkedin" })))],
      ["application vide", refus(() => identitesValides(id({ application: "" })))],
      ["application __proto__", refus(() => identitesValides(id({ application: "__proto__" })))],
      ["application de 41 signes", refus(() => identitesValides(id({ application: "a".repeat(41) })))],
      ["application de 40 signes", refus(() => identitesValides(id({ application: "a".repeat(40) })))],
      ["application nombre", refus(() => identitesValides(id({ application: 1 as unknown as string })))],
      ["outil avec blanc", refus(() => identitesValides(id({ outil: "A B" })))],
      ["outil de 101 signes", refus(() => identitesValides(id({ outil: "A".repeat(101) })))],
      ["outil de 100 signes", refus(() => identitesValides(id({ outil: "A".repeat(100) })))],
      ["outil constructor", refus(() => identitesValides(id({ outil: "constructor" })))],
      ["outil inconnu, bien formé", refus(() => identitesValides(id({ outil: "LINKEDIN_AUTRE" })))],
    ];
    const gaql = (CONVERSIONS_MICROS as Readonly<Record<string, MicrosDef>>).googleads_gaql;
    const cv = (d: Partial<MicrosDef>) => refus(() => conversionsValides(g, { x: { ...gaql, ...d } }));
    const conversions: [string, string][] = [
      ["livrées", refus(() => conversionsValides(g, CONVERSIONS_MICROS))],
      ["vide", refus(() => conversionsValides(g, {}))],
      ["copie", cv({})],
      ["autre application", cv({ application: "github" })],
      ["autre outil", cv({ outil: "GOOGLEADS_AUTRE" })],
      ["outil d'une écriture", cv({ application: "github", outil: "GITHUB_CREATE_AN_ISSUE_COMMENT" })],
      ["lignes __proto__", cv({ lignes: "__proto__" })],
      ["lignes a.b", cv({ lignes: "a.b" })],
      ["chemins vides", cv({ chemins: [] })],
      ["un chemin vide", cv({ chemins: [[]] })],
      ["un chemin sans micros", cv({ chemins: [["metrics", "cost"]] })],
      ["un chemin en Micros majuscule", cv({ chemins: [["metrics", "COSTMICROS"]] })],
      ["un chemin constructor", cv({ chemins: [["constructor", "costMicros"]] })],
      ["vide avec les lignes", cv({ vide: ["fieldMask", "results"] })],
      ["vide avec des micros", cv({ vide: ["fieldMask", "totalMicros"] })],
      ["videAvec hors de vide", cv({ videAvec: "autre" })],
      ["vide sans rien", cv({ vide: [], videAvec: "fieldMask" })],
    ];
    const cc = COMMENTAIRES_CONTROLES.developpement__commenter_ticket as CommentaireDef;
    const cm = (n: string, d: Partial<CommentaireDef>) => refus(() => commentairesValides(g, { [n]: { ...cc, ...d } }));
    const commentaires: [string, string][] = [
      ["livrés", refus(() => commentairesValides(g, COMMENTAIRES_CONTROLES))],
      ["vide", refus(() => commentairesValides(g, {}))],
      ["copie", cm("developpement__commenter_ticket", {})],
      ["geste inconnu", cm("developpement__inconnu", {})],
      ["geste lire", cm("developpement__lire_ticket", {})],
      ["autre application", cm("developpement__commenter_ticket", { application: "linear" })],
      ["autre outil", cm("developpement__commenter_ticket", { outil: "GITHUB_AUTRE" })],
      ["champ non libre", cm("developpement__commenter_ticket", { champ: "proprietaire" })],
      ["champ inconnu", cm("developpement__commenter_ticket", { champ: "inconnu" })],
      ["mentions a-b", cm("developpement__commenter_ticket", { mentions: "a-b" })],
      ["mentions __proto__", cm("developpement__commenter_ticket", { mentions: "__proto__" })],
      ["numero non entier", cm("developpement__commenter_ticket", { numero: "owner" })],
      ["numero inconnu", cm("developpement__commenter_ticket", { numero: "inconnu" })],
      ["compte du dépôt", cm("developpement__commenter_ticket", { compte: "repo" })],
      ["dépôt du compte", cm("developpement__commenter_ticket", { depot: "owner" })],
      ["dépôt du corps", cm("developpement__commenter_ticket", { depot: "body" })],
    ];
    const dp = DEPASSEMENTS.publicite__budget;
    const depassements: [string, string][] = [
      ["livrés", refus(() => depassementsValides(g, DEPASSEMENTS))],
      ["autre conversion", refus(() => depassementsValides(g, { publicite__budget: { ...dp, conversion: { ...gaql, outil: "GOOGLEADS_AUTRE" } } }))],
      ["autre geste", refus(() => depassementsValides(g, { publicite__rapport: dp }))],
    ];
    const coupes: [string, string][] = [
      ["livrées", refus(() => coupesValides(g, COUPES_DITES))],
      ["autre conversion", refus(() => coupesValides(g, { publicite__rapport: { ...COUPES_DITES.publicite__rapport, conversion: { ...gaql, application: "github" } } }))],
      ["plafond 49", refus(() => coupesValides(g, { publicite__rapport: { ...COUPES_DITES.publicite__rapport, plafond: 49 } }))],
    ];
    // Un fichier d'application qui nomme une conversion : lu, puis rebâti (tableDepassements, tableCoupesDites).
    const fichiers = (conversion: string) =>
      FICHIERS_APPLICATIONS.map(([n, x]): readonly [string, unknown] => {
        if (n !== "googleads") return [n, x];
        const f = structuredClone(x) as { depassements: Record<string, Json>; coupes_dites: Record<string, Json> };
        for (const d of Object.values(f.depassements)) d.conversion = conversion;
        for (const d of Object.values(f.coupes_dites)) d.conversion = conversion;
        return [n, f];
      });
    const nomsFichier: [string, string, string, string][] = ["googleads_gaql", "inconnue", "Googleads_gaql", "googleads_gaql_", "toString", "constructor", "__proto__", "hasOwnProperty", "", "a b"].map((c) => {
      let apps: ReturnType<typeof lireApplications> | undefined;
      const lu = refus(() => (apps = lireApplications(fichiers(c))));
      const dep = apps ? refus(() => tableDepassements(apps!)) : "(non lu)";
      const cou = apps ? refus(() => tableCoupesDites(apps!)) : "(non lu)";
      return [c, lu, dep, cou];
    });
    // Rebâtie depuis les fichiers livrés, la conversion est encore l'objet même de CONVERSIONS_MICROS.
    expect(tableDepassements(lireApplications(FICHIERS_APPLICATIONS)).publicite__budget.conversion).toBe(gaql);
    expect(tableCoupesDites(lireApplications(FICHIERS_APPLICATIONS)).publicite__rapport.conversion).toBe(gaql);
    resultats.verifications = { identites, conversions, commentaires, depassements, coupes, conversionNommeeParUnFichier: nomsFichier };
  });

  it("le gel de chaque table et de ses sous-objets", () => {
    resultats.gel = {
      IDENTITES: gel(IDENTITES),
      COMMENTAIRES_CONTROLES: gel(COMMENTAIRES_CONTROLES),
      CONVERSIONS_MICROS: gel(CONVERSIONS_MICROS),
      DEPASSEMENTS: gel(DEPASSEMENTS),
      COUPES_DITES: gel(COUPES_DITES),
    };
  });

  it("l'attendu figé avant le déplacement", async () => {
    expect(Object.keys(resultats)).toEqual(["identites", "commentaires", "conversions", "verifications", "gel"]);
    await expect(`${JSON.stringify(resultats, null, 1)}\n`).toMatchFileSnapshot("./comportements-s2c-avant.json");
  });
});

// ---------- Les textes des commentaires ----------

const MESSAGE = "Merci @lea-dev, voir https://exemple.fr/a et #12.";
/** Ce qui entoure chaque fragment : un début et une fin. */
const AUTOUR: [string, string][] = (() => {
  const debuts = ["", "Merci. ", "\n", "- ", "Bonjour\r\n", "\u00a0", "(", "Voir\u2028"];
  const fins = ["", ".", " merci", "\u00a0/x", ")", "\u2028suite", "\r", ",\n@x"];
  return debuts.flatMap((d) => fins.map((f): [string, string] => [d, f]));
})();
const FRAGMENTS = [
  // Texte simple.
  "", "Bonjour", "C'est fait, merci !", "La version 2.4, page 1/2.", "Le n° 12.", "et/ou", "km/h", "1/2", "20 %", "«\u00a0Oui\u00a0»", "¿Qué? ¡Sí!", "Prix : 12 €", "l’été", "— fin —", "a+b", "…",
  "2024", "123456", "décade", "high-5", "Ça va ?", "日本語のテキスト", "Привет", "مرحبا", "x·y",
  // Commandes.
  "/ok-to-test", "/merge", " /retest", "(/close)", "\"/close\"", "« /close »", "–/close", "- /close", "/éditer", "Merci.\n/lgtm", "Merci.\u000b/lgtm", "Merci.\u000c/lgtm", "Merci.\u001c/lgtm",
  "Merci.\u0085/lgtm", "Merci.\u2028/lgtm", "Merci.\u2029/lgtm", "Merci.\r/lgtm", "bors r+", "bors try", "Bors merge", "bors", "bors single on", "bors p=1", "&#47;ok-to-test", "&sol;merge", "&SOL;merge", "／lgtm", "&#x2F;retest",
  // Mentions.
  "@lea-dev", "Merci @lea-dev", "@rustbot claim", "- @rustbot label", "* @bot x", "@bot", "＠lea", "&#64;lea", "&commat;lea", "&#64lea", "lea@exemple.fr", "(lea@exemple.fr)", "lea@exemple.fr).", "@megga/maintainers",
  "™@victime．x", "TM@victime.x", "20 @ 3 %", "\u200b@lea",
  // Références.
  "#12", "#13", "Voir #12.", "megga/site.web#12", "MEGGA/Site.web#12", "megga/autre#12", "GH-12", "gh-12", "C# et F#", "&num;12", "#1&#8203;2", "deadbeef", "1234567", "abcdef0123456789abcdef0123456789abcdef01",
  "deadbee", "Commit a1b2c3d.",
  // Liens.
  "https://exemple.fr/a", "https://exemple.fr/a\u00a0/../evil", "www.exemple.fr", "WWW.exemple.fr", "exemple.fr", "github.com", "api.github.com", "notgithub.com", "github.community", "exemple.invalid/github",
  "https://github.com/megga/site.web/issues/7", "%41", "a%2fb", "hxxps://x", "https&#58;//x", "https：//x",
  // Markdown et HTML.
  "**gras**", "_italique_", "`code`", "```\nbloc\n```", "[lien](x)", "![img](x)", "> citation", "# Titre", "<b>x</b>", "<!-- x -->", "&amp;", "&lt;b&gt;", "a | b", "~~barré~~", "{x}", "$x$", "a=b", "a^b", "\\x", "[^1]",
  // Invisibles et signes à part.
  "a\u200bb", "a\u00adb", "a\u202eb", "a\ufe0fb", "a\u180bb", "a\u{e0100}b", "a\tb", "a\u2003b", "a\u3000b", "é", "e\u0301", "😀", "a\u0000b", "ﬁ", "①", "Ⅻ",
];
const textesCommentaires = (): string[] => FRAGMENTS.flatMap((f) => AUTOUR.map(([p, s]) => p + f + s));

// ---------- Les montants et les réponses des conversions ----------

const MONTANTS: unknown[] = [
  "0", "1", "4999", "5000", "9999", "10000", "14999", "15000", "994999", "995000", "1000000", "1234567", "12345678", "999999999999999999", "1000000000000000000", "000000000000000001", "01", "",
  "-1", "+1", "1.5", "1e3", " 1", "1 ", "1\n", "١", "０", "12.34", "0x10", "1_000", 0, 1, 5000, 14999, 15000, 1234567, 9007199254740991, 9007199254740992, -1, -0, 1.5, 1e21, NaN, Infinity,
  12n, null, undefined, true, [], ["1"], {}, "abc",
];

/** Les montants qu'une réponse JSON peut porter : ceux de MONTANTS que JSON sait écrire tels quels. */
const MONTANTS_JSON = MONTANTS.filter((m) => m !== undefined && typeof m !== "bigint" && !(typeof m === "number" && !Number.isFinite(m)));

const REPONSES_LISIBLES = [
  "{}", '{"fieldMask":"a"}', '{"fieldMask":"a","requestId":"b"}', '{"requestId":"b"}', '{"fieldMask":1}', '{"fieldMask":"a","autre":"x"}', '{"fieldMask":"a","requestId":1}', '{"fieldMask":"a","results":null}',
  '{"results":[]}', '{"results":[],"fieldMask":"a"}', '{"results":{}}', '{"results":"x"}', '{"results":[5]}', '{"results":[null]}', '{"results":[[]]}', '{"results":[{}]}', "[]", '"x"', "5", "null", "", "{",
  '{"results":[{"metrics":{"costMicros":"1234567"}}]}', '{"results":[{"metrics":{"costMicros":1234567}}]}', '{"results":[{"metrics":{"costMicros":"12.34"}}]}', '{"results":[{"metrics":{"costMicros":"-1"}}]}',
  '{"results":[{"metrics":{"costMicros":"1"},"campaignBudget":{"amountMicros":"5000"}}]}', '{"results":[{"metrics":{"cost_micros":"1"}}]}', '{"results":[{"metrics":{"COSTMICROS":"1"}}]}',
  '{"results":[{"metrics":5}]}', '{"results":[{"metrics":null}]}', '{"results":[{"metrics":[]}]}', '{"results":[{"metrics":{}}]}', '{"results":[{"metrics":{"autre":1}}]}',
  '{"results":[{"metrics":{"costMicros":"1"}}],"totalMicros":"5"}', '{"results":[{"metrics":{"costMicros":"1"},"extraMicros":"1"}]}', '{"data":{"results":[{"metrics":{"costMicros":"1"}}]}}',
  '{"results":[{"metrics":{"costMicros":"1"}}],"fieldMask":"a","requestId":"b"}', '{"results":[{"metrics":{"costMicros":"1"}}],"results":[]}', '{"results": []}', '{"results":[]}\n', ' {"results":[]}',
  '{"results":[{"metrics":{"cost\\u004dicros":"1"}}]}', '{"results":[{"campaign":{"name":"\\u0041"}}]}', '{"results":[{"campaign":{"name":"a＂b"}}]}', '{"results":[{"campaign":{"na﹨me":"a"}}]}',
  '{"__proto__":{"costMicros":"1"},"results":[]}', '{"results":[{"__proto__":{"costMicros":"1"}}]}', '{"results":[{"metrics":{"__proto__":{},"costMicros":"1"}}]}', '{"results":[{"metrics":{"costMicros":"1"}}],"__proto__":[]}',
  '{"results":[{"metrics":{"costMicros":"1"},"customer":{"timeZone":"Europe/Zurich"},"campaignBudget":{"amountMicros":"0"}}]}',
  '{"results":[{"metrics":{"costMicros":"1000000"},"customer":{"timeZone":"America/Los_Angeles"},"campaignBudget":{"amountMicros":"100000"}},{"metrics":{"costMicros":"1"},"customer":{"timeZone":"America/Los_Angeles"},"campaignBudget":{"amountMicros":"100000"}}]}',
  '{"results":[{"metrics":{"costMicros":"1"},"customer":{"timeZone":"Europe/Zurich"},"campaignBudget":{"amountMicros":"0"}},{"metrics":{"costMicros":"1"},"customer":{"timeZone":"UTC"},"campaignBudget":{"amountMicros":"0"}}]}',
  '{"results":[{"metrics":{"costMicros":"1"},"customer":{"timeZone":"+05:00"},"campaignBudget":{"amountMicros":"0"}}]}', '{"results":[{"metrics":{"costMicros":"1"},"customer":{"timeZone":"Mars/Olympus"},"campaignBudget":{"amountMicros":"0"}}]}',
  '{"results":[{"metrics":{"costMicros":"1"},"campaignBudget":{"amountMicros":"0"}}]}',
];

function reponsesMicros(): string[] {
  const l = new Set<string>(REPONSES_LISIBLES);
  const lignes = (m: unknown): unknown[] => [
    { metrics: { costMicros: m } },
    { campaignBudget: { amountMicros: m } },
    { metrics: { costMicros: m }, campaignBudget: { amountMicros: "1000000" } },
    { metrics: { costMicros: "1000000" }, campaignBudget: { amountMicros: m } },
    { metrics: { costMicros: m }, campaign: { name: "x", id: "1" } },
    { metrics: { costMicros: m, cost_micros: "1" } },
    { metrics: { costmicros: m } },
    { metrics: { costMicros: m }, extraMicros: "1" },
    { metrics: { costMicros: m, clicks: m } },
    { metrics: m },
    { campaignBudget: m },
    { metrics: { costMicros: m }, customer: { timeZone: "Europe/Zurich" }, campaignBudget: { amountMicros: "100000" } },
    { metrics: { costMicros: m }, customer: { timeZone: m }, campaignBudget: { amountMicros: m } },
  ];
  const enveloppes = (L: unknown): unknown[] => [
    { results: [L] }, { results: [L, L] }, { results: [L, {}] }, { results: [L], fieldMask: "a", requestId: "b" }, { results: L }, { results: [L], totalMicros: "5" },
    { results: [L], profond: { a: { b: { costMicros: "1" } } } }, { data: { results: [L] } }, { results: [[L]] }, { fieldMask: "a", requestId: "b", autre: L },
  ];
  for (const m of MONTANTS_JSON) for (const L of lignes(m)) for (const e of enveloppes(L)) l.add(JSON.stringify(e));
  // La profondeur : une ligne qui porte un objet imbriqué, avec ou sans micros tout au fond, et la même chose hors des lignes.
  for (let n = 26; n <= 36; n++) {
    let o: unknown = { fin: "x" };
    let p: unknown = { costMicros: "1" };
    let a: unknown = ["x"];
    for (let i = 0; i < n; i++) {
      o = { a: o };
      p = { a: p };
      a = [a];
    }
    for (const x of [o, p, a]) {
      l.add(JSON.stringify({ results: [{ metrics: { costMicros: "1" }, x }] }));
      l.add(JSON.stringify({ results: [], x }));
      l.add(JSON.stringify({ fieldMask: "a", requestId: "b", x }));
    }
  }
  // Le même texte, abîmé : des blancs, une clé en double, un échappement, un signe ramené à un guillemet.
  const bases = [...l].slice(0, 400);
  for (const t of bases) {
    l.add(t.replace(":", ": "));
    l.add(`${t}\n`);
    l.add(` ${t}`);
    l.add(t.replace('{"', '{"results":[],"'));
    l.add(t.replace(/"x"/, '"\\u0078"'));
    l.add(t.replace(/"a"/, '"a＂"'));
    l.add(t.replace(/"a"/, '"a＼"'));
    l.add(t.replace(/"a"/, '"a﹨"'));
  }
  return [...l];
}
