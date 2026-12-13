// Le lot S2c du plan 29 : les identités du compte connecté, les commentaires contrôlés et les conversions des micros déclarés
// dans les fichiers des applications (atelier/gabarits/catalogue/_applications/<application>.json, « identites »,
// « commentaires_controles », « conversions_micros »), chacun avec le nom de sa fonction, prise d'une liste fermée de
// commun/gestes.ts. Ce qu'ils font est figé par test/comportements-s2c.test.ts ; ici, les tables rebâties depuis le dossier, et
// chaque faute d'un fichier, refusée à son lieu, sans réparation ni repli.
import { describe, expect, it } from "vitest";
import {
  COMMENTAIRES_CONTROLES,
  commentairesValides,
  COMPORTEMENTS_COMMENTAIRE,
  COMPORTEMENTS_MICROS,
  conversionsValides,
  CONVERSIONS_MICROS,
  COUPES_DITES,
  DEPASSEMENTS,
  GESTES,
  GestesInvalides,
  IDENTITES,
  identitesValides,
  tableCommentaires,
  tableConversionsMicros,
  tableCoupesDites,
  tableDepassements,
  tableIdentites,
  VALEURS_IDENTITE,
} from "../commun/gestes";
import { APPLICATIONS, ApplicationsInvalides, FICHIERS_APPLICATIONS, lireApplication, lireApplications } from "../commun/tables-applications";

const FICHIERS = new Map(FICHIERS_APPLICATIONS.map(([n, x]) => [n, x]));
/** Une copie profonde d'un fichier livré, à casser. */
const copie = (nom: string): Record<string, any> => structuredClone(FICHIERS.get(nom)) as Record<string, any>;
/** Les fichiers livrés, l'un remplacé (ou plusieurs), lus. */
const avec = (...remplaces: [string, unknown][]) => {
  const r = new Map(remplaces);
  return lireApplications(FICHIERS_APPLICATIONS.map(([n, y]) => [n, r.has(n) ? r.get(n) : y] as const));
};
const refuse = (f: () => unknown, motif: string) => expect(f).toThrow(new ApplicationsInvalides(motif));

/** Les trois sections, leur fichier livré, leur définition et leur table. */
const SECTIONS = [
  { section: "identites", fichier: "linkedin", nom: "linkedin_personne", cle: "valeur", choisi: "personne_linkedin", table: tableIdentites },
  { section: "conversions_micros", fichier: "googleads", nom: "googleads_gaql", cle: "comportement", choisi: "micros_en_unites", table: tableConversionsMicros },
  { section: "commentaires_controles", fichier: "github", nom: "developpement__commenter_ticket", cle: "comportement", choisi: "texte_simple", table: tableCommentaires },
] as const;

describe("les comportements des fichiers des applications", () => {
  it("chaque table est rebâtie depuis les fichiers, dans l'ordre des fichiers puis de leurs clés, avec l'application du fichier", () => {
    const definitions = (s: string) => FICHIERS_APPLICATIONS.flatMap(([n]) => Object.keys(copie(n)[s] ?? {}).map((k) => [k, n]));
    expect(Object.entries(IDENTITES).map(([k, d]) => [k, d.application])).toEqual(definitions("identites"));
    expect(Object.entries(CONVERSIONS_MICROS).map(([k, d]) => [k, d.application])).toEqual(definitions("conversions_micros"));
    expect(Object.entries(COMMENTAIRES_CONTROLES).map(([k, d]) => [k, d.application])).toEqual(definitions("commentaires_controles"));
    // La fonction est celle de la liste fermée, la même ; le nom du comportement n'entre pas dans la définition rebâtie.
    expect(IDENTITES.linkedin_personne.valeur).toBe(VALEURS_IDENTITE.personne_linkedin);
    expect(Object.keys(IDENTITES.linkedin_personne)).toEqual(["application", "outil", "valeur"]);
    expect(Object.keys(CONVERSIONS_MICROS.googleads_gaql)).toEqual(["application", "outil", "lignes", "chemins", "vide", "videAvec"]);
    expect(Object.keys(COMMENTAIRES_CONTROLES.developpement__commenter_ticket)).toEqual(["application", "outil", "champ", "mentions", "numero", "compte", "depot"]);
    // Les listes fermées : chacune, un nom, gelée.
    expect(Object.keys(VALEURS_IDENTITE)).toEqual(["personne_linkedin"]);
    expect(COMPORTEMENTS_MICROS).toEqual(["micros_en_unites"]);
    expect(COMPORTEMENTS_COMMENTAIRE).toEqual(["texte_simple"]);
    for (const l of [VALEURS_IDENTITE, COMPORTEMENTS_MICROS, COMPORTEMENTS_COMMENTAIRE]) expect(Object.isFrozen(l)).toBe(true);
    // Rebâties de nouveau, les tables disent la même chose ; les dépassements et les limites dites nomment l'objet même.
    expect(tableConversionsMicros(APPLICATIONS)).toEqual(CONVERSIONS_MICROS);
    expect(tableCommentaires(APPLICATIONS)).toEqual(COMMENTAIRES_CONTROLES);
    expect(tableIdentites(APPLICATIONS).linkedin_personne.valeur).toBe(IDENTITES.linkedin_personne.valeur);
    expect(DEPASSEMENTS.publicite__budget.conversion).toBe(CONVERSIONS_MICROS.googleads_gaql);
    expect(COUPES_DITES.publicite__rapport.conversion).toBe(CONVERSIONS_MICROS.googleads_gaql);
  });

  it("le gel : chaque table gelée ; chaque conversion et chaque commentaire jusqu'au bout ; chaque identité non, comme avant", () => {
    expect(Object.isFrozen(IDENTITES)).toBe(true);
    expect(Object.isFrozen(IDENTITES.linkedin_personne)).toBe(false);
    const g = CONVERSIONS_MICROS.googleads_gaql;
    expect([CONVERSIONS_MICROS, g, g.chemins, ...g.chemins, g.vide].every((x) => Object.isFrozen(x))).toBe(true);
    expect(Object.isFrozen(COMMENTAIRES_CONTROLES) && Object.isFrozen(COMMENTAIRES_CONTROLES.developpement__commenter_ticket)).toBe(true);
    // Le fichier lu, lui, est gelé jusqu'au bout.
    const lu = APPLICATIONS.find((f) => f.application === "linkedin")!;
    expect(Object.isFrozen(lu.identites) && Object.isFrozen(lu.identites!.linkedin_personne)).toBe(true);
  });
});

describe("une faute dans un comportement fait échouer le chargement, à son lieu", () => {
  it("un nom de comportement hors de la liste fermée", () => {
    for (const { section, fichier, nom, cle, table } of SECTIONS)
      for (const n of ["inconnu", "personne_linkedin_x", "micros_en_unite", "texte", "value_of", "has_own_property", ...SECTIONS.filter((x) => x.section !== section).map((x) => x.choisi)]) {
        const f = copie(fichier);
        f[section][nom][cle] = n;
        const motif = cle === "valeur" ? `valeur « ${n} » inconnue` : `comportement « ${n} » inconnu`;
        refuse(() => table(avec([fichier, f])), `${fichier}.json, ${section}, ${nom}.${cle} : ${motif}`);
      }
  });

  it("un nom de comportement mal formé ou du prototype, refusé à la lecture du fichier", () => {
    for (const { section, fichier, nom, cle } of SECTIONS)
      for (const n of ["Personne_linkedin", "toString", "a-b", "a b", "", "constructor", "prototype", "__proto__", 1, null, ["texte_simple"]]) {
        const f = copie(fichier);
        f[section][nom][cle] = n;
        refuse(() => lireApplication(fichier, f), `${fichier}.json, ${section}, ${nom}.${cle} : nom invalide « ${String(n)} »`);
      }
  });

  it("une fonction de la liste qu'aucun fichier ne choisit", () => {
    for (const { section, fichier, table, cle, choisi } of SECTIONS) {
      const f = copie(fichier);
      delete f[section];
      const quoi = cle === "valeur" ? `valeur « ${choisi} » choisie` : `comportement « ${choisi} » choisi`;
      refuse(() => table(avec([fichier, f])), `${section} : ${quoi} par aucun fichier`);
      refuse(() => table([]), `${section} : ${quoi} par aucun fichier`);
    }
  });

  it("une même définition dans deux fichiers, ou deux fois", () => {
    for (const { section, fichier, nom, table } of SECTIONS) {
      const autre = "linear";
      const a = copie(autre);
      a[section] = { [nom]: copie(fichier)[section][nom] };
      // Le fichier lu le premier garde la définition ; le suivant est refusé, à la lecture des fichiers.
      const [premier, second] = FICHIERS_APPLICATIONS.findIndex(([n]) => n === autre) < FICHIERS_APPLICATIONS.findIndex(([n]) => n === fichier) ? [autre, fichier] : [fichier, autre];
      refuse(() => avec([autre, a]), `${second}.json, ${section}, ${nom} : déjà dans ${premier}.json`);
      // Le même fichier passé deux fois à la table : refusé par la table elle-même.
      const lu = APPLICATIONS.find((f) => f.application === fichier)!;
      refuse(() => table([lu, lu]), `${fichier}.json, ${section}, ${nom} : déjà dans ${fichier}.json`);
    }
    // Deux fois la même clé dans un fichier : le chargeur ne le voit pas, JSON.parse n'en garde qu'une, la dernière, avant toute
    // lecture. Constaté ici, non refusé : vrai de toutes les sections depuis S2a.
    const texte = '{"version":1,"application":"linkedin","identites":{"linkedin_personne":{"outil":"X","valeur":"inconnue"},"linkedin_personne":{"outil":"LINKEDIN_GET_MY_INFO","valeur":"personne_linkedin"}}}';
    expect(Object.keys(JSON.parse(texte).identites)).toEqual(["linkedin_personne"]);
  });

  it("une fonction d'identité choisie par le fichier d'une autre application", () => {
    const h = copie("hubspot");
    const l = copie("linkedin");
    delete l.identites;
    h.identites = { linkedin_personne: { outil: "LINKEDIN_GET_MY_INFO", valeur: "personne_linkedin" } };
    refuse(() => tableIdentites(avec(["hubspot", h], ["linkedin", l])), "hubspot.json, identites, linkedin_personne.valeur : valeur « personne_linkedin » d'une autre application");
  });

  it("deux conversions des micros sur la même lecture", () => {
    const g = copie("googleads");
    g.conversions_micros.googleads_bis = { ...g.conversions_micros.googleads_gaql };
    const t = tableConversionsMicros(avec(["googleads", g]));
    expect(() => conversionsValides(GESTES, t)).toThrow(new GestesInvalides("conversion des micros « googleads_bis » : une autre vise déjà googleads : GOOGLEADS_SEARCH_GAQL"));
  });

  it("une clé manquante ou en trop", () => {
    const requises: Record<string, string[]> = {
      identites: ["outil", "valeur"],
      conversions_micros: ["comportement", "outil", "lignes", "chemins", "vide", "vide_avec"],
      commentaires_controles: ["comportement", "outil", "champ", "mentions", "numero", "compte", "depot"],
    };
    for (const { section, fichier, nom } of SECTIONS) {
      expect(Object.keys(copie(fichier)[section][nom])).toEqual(requises[section]);
      for (const k of requises[section]) {
        const f = copie(fichier);
        delete f[section][nom][k];
        refuse(() => lireApplication(fichier, f), `${fichier}.json, ${section}, ${nom}.${k} : clé absente`);
      }
      for (const k of ["application", "videAvec", "nom", "fonction", "version"]) {
        const f = copie(fichier);
        f[section][nom][k] = "x";
        refuse(() => lireApplication(fichier, f), `${fichier}.json, ${section}, ${nom}.${k} : clé inconnue`);
      }
      for (const x of [null, [], "x", 1]) {
        const f = copie(fichier);
        f[section][nom] = x;
        refuse(() => lireApplication(fichier, f), `${fichier}.json, ${section}, ${nom} : objet attendu`);
      }
      for (const x of [null, [], "x", 1]) refuse(() => lireApplication(fichier, { ...copie(fichier), [section]: x }), `${fichier}.json, ${section} : objet attendu`);
      refuse(() => lireApplication(fichier, { ...copie(fichier), [section]: {} }), `${fichier}.json, ${section} : nombre de clés invalide`);
    }
  });

  it("un nom de définition mal formé ou du prototype", () => {
    for (const { section, fichier, nom } of SECTIONS) {
      const def = copie(fichier)[section][nom];
      const noms = section === "commentaires_controles" ? ["commenter_ticket", "Developpement__commenter_ticket", "developpement__", "a__b__c", "developpement__commenter-ticket"] : ["Linkedin_personne", "1abc", "a-b", "a b", "a".repeat(49), "_a"];
      for (const n of [...noms, "constructor", "prototype"]) refuse(() => lireApplication(fichier, { ...copie(fichier), [section]: { [n]: def } }), `${fichier}.json, ${section}, ${n} : nom invalide « ${n} »`);
      const proto = JSON.parse(JSON.stringify({ ...copie(fichier), [section]: {} }).replace(`"${section}":{}`, `"${section}":{"__proto__":${JSON.stringify(def)}}`));
      refuse(() => lireApplication(fichier, proto), `${fichier}.json, ${section}, __proto__ : nom invalide « __proto__ »`);
    }
    // Une définition au nom d'une forme d'identifiant (même règle que S2b) passe : 48 signes au plus.
    const f = copie("linkedin");
    f.identites = { ["a".repeat(48)]: f.identites.linkedin_personne };
    expect(() => lireApplication("linkedin", f)).not.toThrow();
  });

  it("une valeur hors de sa forme", () => {
    const f = (fichier: string, change: (d: Record<string, any>) => void) => {
      const x = copie(fichier);
      const s = SECTIONS.find((y) => y.fichier === fichier)!;
      change(x[s.section][s.nom]);
      return () => lireApplication(fichier, x);
    };
    refuse(f("linkedin", (d) => (d.outil = "LINKEDIN GET")), "linkedin.json, identites, linkedin_personne.outil : nom invalide « LINKEDIN GET »");
    refuse(f("linkedin", (d) => (d.outil = "constructor")), "linkedin.json, identites, linkedin_personne.outil : nom invalide « constructor »");
    refuse(f("googleads", (d) => (d.chemins = [])), "googleads.json, conversions_micros, googleads_gaql.chemins : liste invalide");
    refuse(f("googleads", (d) => (d.chemins = "metrics.costMicros")), "googleads.json, conversions_micros, googleads_gaql.chemins : liste invalide");
    refuse(f("googleads", (d) => (d.chemins = [[]])), "googleads.json, conversions_micros, googleads_gaql.chemins.0 : liste invalide");
    refuse(f("googleads", (d) => (d.chemins = [["a", "b", "c", "d", "e", "f"]])), "googleads.json, conversions_micros, googleads_gaql.chemins.0 : liste invalide");
    refuse(f("googleads", (d) => (d.chemins = [["metrics", "cost.Micros"]])), "googleads.json, conversions_micros, googleads_gaql.chemins.0.1 : nom invalide « cost.Micros »");
    refuse(f("googleads", (d) => (d.chemins = [["metrics", "__proto__"]])), "googleads.json, conversions_micros, googleads_gaql.chemins.0.1 : nom invalide « __proto__ »");
    refuse(f("googleads", (d) => (d.lignes = "a.b")), "googleads.json, conversions_micros, googleads_gaql.lignes : nom invalide « a.b »");
    refuse(f("googleads", (d) => (d.vide = [])), "googleads.json, conversions_micros, googleads_gaql.vide : liste invalide");
    refuse(f("googleads", (d) => (d.vide = ["fieldMask", "fieldMask"])), "googleads.json, conversions_micros, googleads_gaql.vide : nom repris");
    refuse(f("googleads", (d) => (d.vide_avec = 1)), "googleads.json, conversions_micros, googleads_gaql.vide_avec : nom invalide « 1 »");
    refuse(f("github", (d) => (d.numero = "issue..number")), "github.json, commentaires_controles, developpement__commenter_ticket.numero : chemin invalide « issue..number »");
    refuse(f("github", (d) => (d.compte = "constructor")), "github.json, commentaires_controles, developpement__commenter_ticket.compte : chemin invalide « constructor »");
    refuse(f("github", (d) => (d.mentions = "a-b")), "github.json, commentaires_controles, developpement__commenter_ticket.mentions : nom invalide « a-b »");
    refuse(f("github", (d) => (d.champ = "")), "github.json, commentaires_controles, developpement__commenter_ticket.champ : nom invalide «  »");
  });

  it("les vérifications d'avant tournent toujours sur les tables rebâties, avec leurs messages", () => {
    // Une conversion qui vise un outil qu'aucun geste « lire » n'appelle, ou dont un chemin ne finit pas par « micros ».
    const g = copie("googleads");
    g.conversions_micros.googleads_gaql.outil = "GOOGLEADS_AUTRE";
    expect(() => conversionsValides(GESTES, tableConversionsMicros(avec(["googleads", g])))).toThrow(new GestesInvalides("conversion des micros « googleads_gaql » : invalide"));
    const h = copie("googleads");
    h.conversions_micros.googleads_gaql.chemins = [["metrics", "cost"]];
    expect(() => conversionsValides(GESTES, tableConversionsMicros(avec(["googleads", h])))).toThrow(new GestesInvalides("conversion des micros « googleads_gaql » : invalide"));
    // Un commentaire sur un champ qui n'est pas de texte libre.
    const c = copie("github");
    c.commentaires_controles.developpement__commenter_ticket.champ = "proprietaire";
    expect(() => commentairesValides(GESTES, tableCommentaires(avec(["github", c])))).toThrow(new GestesInvalides("commentaire contrôlé « developpement__commenter_ticket » : invalide"));
    // Une identité déclarée par un autre fichier : refusée depuis la relecture de S2c, la fonction est liée à son application.
    const l = copie("linkedin");
    const w = copie("wordpress");
    w.identites = l.identites;
    delete l.identites;
    refuse(() => tableIdentites(avec(["linkedin", l], ["wordpress", w])), "wordpress.json, identites, linkedin_personne.valeur : valeur « personne_linkedin » d'une autre application");
    expect(() => identitesValides(IDENTITES)).not.toThrow();
    // Un dépassement et une limite dite nomment leur conversion dans CONVERSIONS_MICROS, la table chargée, comme avant S2c :
    // jamais dans les fichiers passés à tableDepassements ou tableCoupesDites. Un nom hors de la table, le refus d'avant.
    const d = copie("googleads");
    d.conversions_micros = { googleads_rest: d.conversions_micros.googleads_gaql };
    const apps = avec(["googleads", d]);
    expect(Object.keys(tableConversionsMicros(apps))).toEqual(["googleads_rest"]);
    expect(tableDepassements(apps).publicite__budget.conversion).toBe(CONVERSIONS_MICROS.googleads_gaql);
    expect(tableCoupesDites(apps).publicite__rapport.conversion).toBe(CONVERSIONS_MICROS.googleads_gaql);
    const e = copie("googleads");
    e.depassements.publicite__budget.conversion = "googleads_rest";
    e.coupes_dites.publicite__rapport.conversion = "googleads_rest";
    refuse(() => tableDepassements(avec(["googleads", e])), "googleads.json, depassements, publicite__budget.conversion : conversion « googleads_rest » inconnue");
    refuse(() => tableCoupesDites(avec(["googleads", e])), "googleads.json, coupes_dites, publicite__rapport.conversion : conversion « googleads_rest » inconnue");
  });
});
