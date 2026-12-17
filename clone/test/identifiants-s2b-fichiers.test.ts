// Le lot S2b du plan 29 : les formes des identifiants tapés déclarées dans les fichiers des applications
// (atelier/gabarits/catalogue/_applications/<application>.json, « identifiants »), résolues par commun/identifiants.ts. Ce
// qu'elles acceptent est figé par test/identifiants-s2b.test.ts ; ici, le dossier (chaque forme nommée par une correspondance
// livrée est déclarée dans le fichier de son application), la forme des expressions bâties, et chaque faute d'un fichier,
// refusée à son lieu, sans réparation.
import { describe, expect, it } from "vitest";
import { CELLULES, type Correspondance, FICHES_LUES, FORMES_FERMEES, GESTES } from "../commun/gestes";
import { CLES_FACULTATIVES, CLES_REQUISES, FORMES_IDENTIFIANTS, FORMES_NOMMEES, tableIdentifiants } from "../commun/identifiants";
import { ApplicationsInvalides, FICHIERS_APPLICATIONS, lireApplication, lireApplications } from "../commun/tables-applications";

const FICHIERS = new Map(FICHIERS_APPLICATIONS.map(([n, x]) => [n, x]));
/** Une copie profonde d'un fichier livré, à casser. */
const copie = (nom: string): Record<string, any> => structuredClone(FICHIERS.get(nom)) as Record<string, any>;
/** Les fichiers livrés, l'un remplacé, lus puis résolus. */
const resolus = (nom: string, x: unknown) => tableIdentifiants(lireApplications(FICHIERS_APPLICATIONS.map(([n, y]) => [n, n === nom ? x : y] as const)));
const refuse = (f: () => unknown, motif: string) => expect(f).toThrow(new ApplicationsInvalides(motif));
/** Le fichier de Stripe, sa forme « litiges » remplacée par `d`. */
const stripe = (d: unknown) => ({ ...copie("stripe"), identifiants: { litiges: d } });
const LITIGES = { genre: "signes", prefixes: ["du_", "dp_"], alphabet: ["majuscules", "minuscules", "chiffres"], longueur: [8, 64] };

describe("les formes des fichiers des applications", () => {
  it("chaque forme nommée par une correspondance livrée ou par des cellules est déclarée dans le fichier de son application", () => {
    const nommees: [string, string][] = [];
    for (const [, g] of GESTES)
      for (const [app, c] of Object.entries(g.applications))
        for (const f of Object.keys(FORMES_FERMEES)) if ((c as Correspondance)[f] !== undefined) nommees.push([app, f]);
    for (const [app, d] of Object.entries(CELLULES)) for (const f of Object.values(d.formes)) nommees.push([app, f]);
    // Ou par une fiche lue (W16) : celle de Pipedrive attend le geste qui la recevra (bloc P du plan 29, lot P2).
    for (const [app, o] of Object.entries(FICHES_LUES)) for (const d of Object.values(o)) nommees.push([app, d.forme]);
    expect(new Set(nommees.map(([, f]) => f)).size).toBe(Object.keys(FORMES_FERMEES).length);
    for (const [app, f] of nommees) expect(Object.hasOwn(copie(app).identifiants ?? {}, f), `${app} · ${f}`).toBe(true);
  });

  it("FORMES_FERMEES : chaque forme des fichiers, dans l'ordre des fichiers puis de leurs clés, gelée ; ni fichier Google, ni page Facebook", () => {
    const attendu = [...new Set(FICHIERS_APPLICATIONS.flatMap(([n]) => Object.keys(copie(n).identifiants ?? {})))];
    expect(Object.keys(FORMES_FERMEES)).toEqual(attendu);
    expect(Object.isFrozen(FORMES_FERMEES)).toBe(true);
    expect(Object.isFrozen(FORMES_IDENTIFIANTS)).toBe(true);
    for (const f of ["fichiers_google", "pages_facebook"]) expect(Object.hasOwn(FORMES_FERMEES, f), f).toBe(false);
    // Les formes nommées sont celles du code, la même expression.
    expect(FORMES_FERMEES.tables_airtable).toBe(FORMES_NOMMEES.table_airtable);
    expect(FORMES_FERMEES.proprietes_search_console).toBe(FORMES_NOMMEES.propriete_search_console);
    expect(FORMES_FERMEES.documents_pandadoc).toBe(FORMES_NOMMEES.document_pandadoc);
  });

  it("chaque expression bâtie est ancrée, bornée, sans drapeau ni quantificateur ouvert", () => {
    const baties = Object.entries(FORMES_IDENTIFIANTS).filter(([, d]) => d.genre !== "nommee");
    // groupes_mailerlite et listes_brevo : le lot N2. listes_clickup, listes_trello, plans_planner, projets_asana, projets_jira et
    // tableaux_monday : le lot A1 ; documents_coda, pages_coda et pages_confluence : ses documents ; organisations_zoho : le lot A2 ;
    // lignes_airtable, lignes_coda et tables_coda : W15 ; les fiches, les affaires et les étapes des CRM : W16 ;
    // annonceurs_tiktok, communautes_reddit, comptes_meta_ads et tableaux_pinterest : le lot A4 ; depots_bitbucket,
    // espaces_bitbucket et shortcodes_workable : le lot A6 ; enquetes_formbricks : le lot A7 ; personnes_pipedrive : le bloc P ; affaires_pipedrive : P2.
    expect(baties.map(([f]) => f).sort()).toEqual([
      "affaires_dynamics", "affaires_hubspot", "affaires_pipedrive", "affaires_salesforce", "annonceurs_tiktok", "audiences_mailchimp", "bases_airtable", "communautes_reddit", "comptes_meta_ads", "contacts_hubspot", "depots_bitbucket", "depots_github", "documents_coda", "enquetes_formbricks", "espaces_bitbucket", "etapes_hubspot", "fiches_capsule", "fiches_salesforce", "formulaires_typeform", "groupes_mailerlite", "lignes_airtable", "lignes_coda", "listes_brevo", "listes_clickup",
      "listes_trello", "litiges", "organisations_zoho", "pages_coda", "pages_confluence", "personnes_pipedrive", "plans_planner", "projets_asana", "projets_jira", "proprietaires_github", "shortcodes_workable", "tableaux_monday", "tableaux_pinterest", "tables_coda", "uuids",
    ]);
    for (const [f, { re }] of baties) {
      const s = re.source;
      expect(re.flags, f).toBe("");
      expect(s.startsWith("^") && s.endsWith("$"), f).toBe(true);
      // Hors des signes échappés : aucun « * », « + » ni « ? » quantificateur, et chaque accolade bornée ; pour un genre
      // « signes », chaque accolade porte ses deux bornes.
      const nu = s.replace(/\\./g, "");
      expect(nu.replace(/\(\?[:!]/g, ""), f).not.toMatch(/[*+?]/);
      const accolades = [...nu.matchAll(/\{[^}]*\}/g)].map((m) => m[0]);
      expect(accolades.length, f).toBeGreaterThan(0);
      for (const a of accolades) expect(a, f).toMatch(FORMES_IDENTIFIANTS[f].genre === "signes" ? /^\{\d{1,3},\d{1,3}\}$/ : /^\{\d{1,3}(?:,\d{1,3})?\}$/);
    }
    expect(FORMES_FERMEES.litiges.source).toBe("^(?:du_|dp_)[A-Za-z0-9]{8,64}$");
    expect(FORMES_FERMEES.depots_github.source).toBe("^(?!(?:\\.|\\.\\.)$)[A-Za-z0-9\\._\\-]{1,100}$");
    expect(FORMES_FERMEES.proprietaires_github.source).toBe("^[A-Za-z0-9][A-Za-z0-9\\-]{0,38}$");
  });

  it("un nom de forme ne reprend aucune clé d'une correspondance", () => {
    for (const k of [...CLES_REQUISES, ...CLES_FACULTATIVES]) {
      const f = { ...copie("stripe"), identifiants: { [k]: LITIGES } };
      refuse(() => resolus("stripe", f), `stripe.json, identifiants, ${k} : nom déjà pris par une correspondance`);
    }
  });
});

describe("une faute dans « identifiants » fait échouer le chargement, à son lieu", () => {
  it("un genre inconnu, ou une déclaration qui n'est pas un objet", () => {
    for (const g of ["regex", "UUID", "", 1, null]) refuse(() => lireApplication("stripe", stripe({ ...LITIGES, genre: g })), `stripe.json, identifiants, litiges.genre : genre inconnu « ${String(g)} »`);
    for (const x of [null, [], "uuid"]) refuse(() => lireApplication("stripe", stripe(x)), "stripe.json, identifiants, litiges : objet attendu");
    refuse(() => lireApplication("stripe", { ...copie("stripe"), identifiants: {} }), "stripe.json, identifiants : nombre de clés invalide");
  });

  it("une clé en trop ou manquante, selon le genre", () => {
    refuse(() => lireApplication("linear", { ...copie("linear"), identifiants: { uuids: { genre: "uuid", longueur: [1, 2] } } }), "linear.json, identifiants, uuids.longueur : clé inconnue");
    refuse(() => lireApplication("airtable", { ...copie("airtable"), identifiants: { tables_airtable: { genre: "nommee" } } }), "airtable.json, identifiants, tables_airtable.nom : clé absente");
    refuse(() => lireApplication("airtable", { ...copie("airtable"), identifiants: { tables_airtable: { genre: "nommee", nom: "table_airtable", alphabet: ["chiffres"] } } }), "airtable.json, identifiants, tables_airtable.alphabet : clé inconnue");
    for (const k of ["alphabet", "longueur"]) {
      const d: Record<string, unknown> = { ...LITIGES };
      delete d[k];
      refuse(() => lireApplication("stripe", stripe(d)), `stripe.json, identifiants, litiges.${k} : clé absente`);
    }
    refuse(() => lireApplication("stripe", stripe({ ...LITIGES, regex: "^du_" })), "stripe.json, identifiants, litiges.regex : clé inconnue");
    refuse(() => lireApplication("stripe", stripe({ ...LITIGES, nom: "table_airtable" })), "stripe.json, identifiants, litiges.nom : clé inconnue");
  });

  it("une classe, un signe, un préfixe ou une forme nommée hors de sa liste", () => {
    refuse(() => resolus("stripe", stripe({ ...LITIGES, alphabet: ["chiffres", "grec"] })), "stripe.json, identifiants, litiges.alphabet.1 : classe « grec » inconnue");
    refuse(() => resolus("stripe", stripe({ ...LITIGES, debut: ["ponctuation"] })), "stripe.json, identifiants, litiges.debut.0 : classe « ponctuation » inconnue");
    refuse(() => resolus("stripe", stripe({ ...LITIGES, signes: ["/"] })), "stripe.json, identifiants, litiges.signes.0 : signe « / » inconnu");
    for (const s of ["ab", "", " ", "é", 1]) expect(() => lireApplication("stripe", stripe({ ...LITIGES, signes: [s] })), String(s)).toThrow(ApplicationsInvalides);
    for (const p of ["du/", "", "a".repeat(17), "d u", "dé", 1]) expect(() => lireApplication("stripe", stripe({ ...LITIGES, prefixes: [p] })), String(p)).toThrow(ApplicationsInvalides);
    refuse(() => lireApplication("stripe", stripe({ ...LITIGES, prefixes: ["du_", "du_"] })), "stripe.json, identifiants, litiges.prefixes : nom repris");
    refuse(() => lireApplication("stripe", stripe({ ...LITIGES, prefixes: Array.from({ length: 9 }, (_, i) => `p${i}`) })), "stripe.json, identifiants, litiges.prefixes : liste invalide");
    refuse(() => lireApplication("stripe", stripe({ ...LITIGES, prefixes: [] })), "stripe.json, identifiants, litiges.prefixes : liste invalide");
    const airtable = (nom: unknown) => ({ ...copie("airtable"), identifiants: { ...copie("airtable").identifiants, tables_airtable: { genre: "nommee", nom } } });
    refuse(() => resolus("airtable", airtable("colonne_airtable")), "airtable.json, identifiants, tables_airtable.nom : forme « colonne_airtable » inconnue");
    for (const n of ["__proto__", "constructor", "TABLE_AIRTABLE", ""]) expect(() => resolus("airtable", airtable(n)), n).toThrow(ApplicationsInvalides);
  });

  it("une longueur hors de ses bornes, décimale ou à l'envers", () => {
    for (const [l, i] of [[[0, 8], 0], [[8, 257], 1], [[8.5, 64], 0], [[8, "64"], 1], [[-1, 8], 0]] as const)
      refuse(() => lireApplication("stripe", stripe({ ...LITIGES, longueur: l })), `stripe.json, identifiants, litiges.longueur.${i} : entier invalide`);
    for (const l of [[8], [8, 9, 10], "8,64", {}]) refuse(() => lireApplication("stripe", stripe({ ...LITIGES, longueur: l })), "stripe.json, identifiants, litiges.longueur : deux bornes attendues");
    refuse(() => resolus("stripe", stripe({ ...LITIGES, longueur: [64, 8] })), "stripe.json, identifiants, litiges.longueur : longueur à l'envers");
    expect(() => resolus("stripe", stripe({ ...LITIGES, longueur: [1, 256] }))).not.toThrow();
  });

  it("une valeur refusée hors de l'alphabet ou de la longueur, reprise, ou trop de valeurs", () => {
    const github = (refuses: unknown) => {
      const f = copie("github");
      f.identifiants.depots_github.refuses = refuses;
      return f;
    };
    refuse(() => resolus("github", github([".", "a/b"])), "github.json, identifiants, depots_github.refuses.1 : valeur « a/b » hors de l'alphabet ou de la longueur");
    refuse(() => resolus("github", github(["a".repeat(101)])), `github.json, identifiants, depots_github.refuses.0 : valeur « ${"a".repeat(101)} » hors de l'alphabet ou de la longueur`);
    refuse(() => lireApplication("github", github([".", "."])), "github.json, identifiants, depots_github.refuses : valeur reprise");
    refuse(() => lireApplication("github", github([])), "github.json, identifiants, depots_github.refuses : liste invalide");
    refuse(() => lireApplication("github", github(Array.from({ length: 9 }, (_, i) => `a${i}`))), "github.json, identifiants, depots_github.refuses : liste invalide");
    refuse(() => lireApplication("github", github([""])), "github.json, identifiants, depots_github.refuses.0 : valeur invalide");
  });

  it("un alphabet avec le point refuse toujours « . » et « .. », écrits dans le fichier (relecture de S2b)", () => {
    const github = (d: Record<string, unknown>) => {
      const f = copie("github");
      f.identifiants.depots_github = { ...f.identifiants.depots_github, ...d };
      if ("refuses" in d && d.refuses === undefined) delete f.identifiants.depots_github.refuses;
      return f;
    };
    const motif = "github.json, identifiants, depots_github.refuses : un alphabet avec « . » refuse « . » et « .. »";
    refuse(() => resolus("github", github({ refuses: undefined })), motif);
    refuse(() => resolus("github", github({ refuses: ["."] })), motif);
    refuse(() => resolus("github", github({ refuses: [".."] })), motif);
    // Sans le point, aucun refus n'est exigé ; avec les deux, la forme livrée.
    expect(() => resolus("github", github({ signes: ["_", "-"], refuses: undefined }))).not.toThrow();
    expect(resolus("github", github({})).depots_github.re.source).toBe(FORMES_FERMEES.depots_github.source);
  });

  it("une valeur refusée que le premier signe ne prendrait jamais est refusée", () => {
    const d = { genre: "signes", debut: ["majuscules"], alphabet: ["minuscules"], longueur: [1, 3], refuses: ["a"] };
    refuse(() => resolus("stripe", stripe(d)), "stripe.json, identifiants, litiges.refuses.0 : valeur « a » hors de l'alphabet ou de la longueur");
    expect(resolus("stripe", stripe({ ...d, refuses: ["A"] })).litiges.re.test("A")).toBe(false);
  });

  it("un nom de forme mal formé ou du prototype", () => {
    for (const n of ["Litiges", "1litiges", "litiges-x", "_litiges", "a".repeat(49), "__proto__", "constructor", "prototype"]) {
      const f = JSON.parse(JSON.stringify({ ...copie("stripe"), identifiants: {} }));
      f.identifiants = JSON.parse(`{${JSON.stringify(n)}: ${JSON.stringify(LITIGES)}}`);
      refuse(() => lireApplication("stripe", f), `stripe.json, identifiants, ${n} : nom invalide « ${n} »`);
    }
  });

  it("un même nom dans deux fichiers : à l'identique seulement", () => {
    expect(Object.keys(copie("linear").identifiants)).toEqual(["uuids"]);
    expect(copie("notion").identifiants).toEqual(copie("linear").identifiants);
    refuse(() => resolus("notion", { ...copie("notion"), identifiants: { uuids: { genre: "nommee", nom: "table_airtable" } } }), "notion.json, identifiants, uuids : déclarée autrement dans linear.json");
    refuse(() => resolus("typeform", { ...copie("typeform"), identifiants: { litiges: { ...LITIGES, longueur: [8, 63] } } }), "typeform.json, identifiants, litiges : déclarée autrement dans stripe.json");
    // Clé à clé : l'ordre des clés n'y fait rien, celui des listes si.
    const { genre, prefixes, alphabet, longueur } = LITIGES;
    expect(() => resolus("typeform", { ...copie("typeform"), identifiants: { ...copie("typeform").identifiants, litiges: { longueur, alphabet, prefixes, genre } } })).not.toThrow();
    refuse(
      () => resolus("typeform", { ...copie("typeform"), identifiants: { litiges: { ...LITIGES, prefixes: ["dp_", "du_"] } } }),
      "typeform.json, identifiants, litiges : déclarée autrement dans stripe.json",
    );
  });
});
