// Les fichiers des applications (lot S2a du plan 29) : le dossier atelier/gabarits/catalogue/_applications lu en entier est
// la liste importée par commun/tables-applications.ts, chaque application de la table des gestes y a son fichier, et un
// fichier faux fait échouer le chargement, à son lieu, sans réparation. Les tables rebâties sont figées par
// test/applications-s2a.test.ts.
import { describe, expect, it } from "vitest";
import table from "../../atelier/gabarits/catalogue/_gestes.json";
import { cellulesDefValides, GESTES, lectureDeclaree, lecturesDeclareesValides, lireGeste, tableCellules, tableCoupesDites, tableDepassements } from "../commun/gestes";
import { COUPES_REPONSE } from "../commun/coupes";
import { ecrituresValides, tableChampsFermes, tableEcritures } from "../commun/ecritures";
import { APPLICATIONS_CLE, ecrituresCleFermees } from "../commun/applications";
import { depassementsValides, tableTextesLibres } from "../commun/gestes";
import { APPLICATIONS, ApplicationsInvalides, FICHIERS_APPLICATIONS, lireApplication, lireApplications } from "../commun/tables-applications";

// @ts-ignore : import.meta.glob est lu par vite au moment de l'essai.
const DOSSIER = import.meta.glob("../../atelier/gabarits/catalogue/_applications/*.json", { eager: true, import: "default" }) as Record<string, unknown>;
const NOM = (chemin: string) => chemin.slice(chemin.lastIndexOf("/") + 1, -".json".length);
const FICHIERS = new Map(FICHIERS_APPLICATIONS.map(([n, x]) => [n, x]));
/** Une copie profonde d'un fichier livré, à casser. */
const copie = (nom: string): Record<string, any> => structuredClone(FICHIERS.get(nom)) as Record<string, any>;
/** Les fichiers livrés, l'un remplacé. */
const avec = (nom: string, x: unknown) => FICHIERS_APPLICATIONS.map(([n, y]) => [n, n === nom ? x : y] as const);
const refuse = (f: () => unknown, motif: string) => expect(f).toThrow(new ApplicationsInvalides(motif));

describe("le dossier des applications", () => {
  it("lu en entier, il est la liste importée, fichier pour fichier", () => {
    const lus = Object.keys(DOSSIER).map(NOM).sort();
    // 35 depuis le lot A1 (Trello, Asana, ClickUp, Jira, monday et Microsoft Planner), 37 avec ses documents (Confluence et Coda),
    // 45 avec le lot A2 (cinq CRM, FreeAgent, Zoho Books et Zoho Invoice), 47 avec le lot A3 (Microsoft Teams et Freshservice),
    // 53 avec le lot A4, 54 avec le lot A5 (Chargebee), 56 avec le lot A6 (Bitbucket et Workable),
    // 58 avec le lot A7 (Formbricks et Ghost), 60 avec le lot A9 (Harvest et Toggl Track), 63 avec W19 (Instagram, Google
    // Business Profile et YouTube), 66 avec G (Google Sheets, Google Docs et Google Drive), 67 avec Google Super, 72 avec A8
    // (Excel, Word, OneDrive, Dropbox et Box), 73 avec le système de l'agence.
    expect(lus.length).toBe(73);
    expect([...FICHIERS.keys()].sort()).toEqual(lus);
    for (const [chemin, x] of Object.entries(DOSSIER)) expect(FICHIERS.get(NOM(chemin)), chemin).toEqual(x);
    expect(APPLICATIONS.map((f) => f.application)).toEqual(FICHIERS_APPLICATIONS.map(([n]) => n));
  });

  it("chaque application de la table des gestes a son fichier, l'application d'essai seule exceptée", () => {
    const applis = new Set(Object.values(table.gestes).flatMap((g) => Object.keys((g as { applications: object }).applications)));
    expect(applis.has("essai")).toBe(true);
    applis.delete("essai");
    for (const a of applis) expect(FICHIERS.has(a), a).toBe(true);
    // Invoice Ninja a son geste (rétabli le 13.12.2026), Klaviyo le sien depuis W19 (l'ajout d'un abonné). Clockify et DeepL
    // n'en ont pas : leur fichier ne porte que leur application à clé (lot S2e, section « cle »). Google Drive et Google Super
    // non plus (G), ni Excel, Word, OneDrive, Dropbox et Box (A8) : leur fichier ne porte que leurs outils au plancher.
    // Le système de l'agence non plus : son application à clé seule.
    expect([...FICHIERS.keys()].filter((a) => !applis.has(a))).toEqual(["clockify", "deepl", "googledrive", "googlesuper", "excel", "microsoft_word", "one_drive", "dropbox", "box", "agence"]);
    expect(Object.keys(copie("invoiceninja"))).toEqual(["version", "application", "coupes", "cle"]);
  });

  it("les tables rebâties sont gelées jusqu'au bout", () => {
    const gele = (v: unknown, chemin: string): void => {
      if (!v || typeof v !== "object") return;
      expect(Object.isFrozen(v), chemin).toBe(true);
      for (const [k, x] of Object.entries(v)) if (!(x instanceof RegExp) && typeof x !== "function") gele(x, `${chemin}.${k}`);
    };
    gele(APPLICATIONS, "APPLICATIONS");
    gele(COUPES_REPONSE, "COUPES_REPONSE");
  });
});

describe("un fichier faux fait échouer le chargement", () => {
  it("un fichier qui n'est pas un objet, ou mal nommé", () => {
    for (const x of [null, [], "pandadoc", 1]) refuse(() => lireApplication("pandadoc", x), "pandadoc.json : objet attendu");
    for (const n of ["Pandadoc", "panda doc", "__proto__", "constructor", "prototype", ""]) expect(() => lireApplication(n, {}), n).toThrow(ApplicationsInvalides);
    refuse(() => lireApplications([...FICHIERS_APPLICATIONS, ["pandadoc", copie("pandadoc")]]), "pandadoc.json : fichier repris");
  });

  it("une version, une application autre que le nom du fichier, une clé inconnue ou absente", () => {
    refuse(() => lireApplication("pandadoc", { ...copie("pandadoc"), version: 2 }), "pandadoc.json, version : version invalide");
    refuse(() => lireApplication("pandadoc", { ...copie("pandadoc"), application: "wordpress" }), "pandadoc.json, application : application autre que le nom du fichier");
    refuse(() => lireApplication("pandadoc", { version: 1 }), "pandadoc.json, application : clé absente");
    refuse(() => lireApplication("pandadoc", { ...copie("pandadoc"), relances: {} }), "pandadoc.json, relances : clé inconnue");
    const f = copie("github");
    f.liens_exiges.developpement__lire_pr.chemin = "x";
    refuse(() => lireApplication("github", f), "github.json, liens_exiges, developpement__lire_pr.chemin : clé inconnue");
    const g = copie("github");
    delete g.coupes.github_pr.exiges;
    refuse(() => lireApplication("github", g), "github.json, coupes, github_pr.exiges : clé absente");
    const h = copie("airtable");
    h.cellules.lecture.coupe = undefined;
    refuse(() => lireApplication("airtable", JSON.parse(JSON.stringify(h))), "airtable.json, cellules, lecture.coupe : clé absente");
  });

  it("un nom du prototype, à toute profondeur", () => {
    const sens = JSON.parse('{"version":1,"application":"hubspot","sens":{"__proto__":"x"}}');
    refuse(() => lireApplication("hubspot", sens), "hubspot.json, sens, __proto__ : nom invalide « __proto__ »");
    const outil = JSON.parse('{"version":1,"application":"hubspot","ecritures_controlees":{"constructor":{"a":"ligne"}}}');
    refuse(() => lireApplication("hubspot", outil), "hubspot.json, ecritures_controlees, constructor : nom invalide « constructor »");
    const champ = JSON.parse('{"version":1,"application":"hubspot","ecritures_controlees":{"X":{"prototype":"ligne"}}}');
    refuse(() => lireApplication("hubspot", champ), "hubspot.json, ecritures_controlees, X.prototype : nom invalide « prototype »");
    refuse(() => lireApplication("woocommerce", { ...copie("woocommerce"), lectures_declarees_cle: ["__proto__"] }), "woocommerce.json, lectures_declarees_cle, 0 : nom invalide « __proto__ »");
  });

  it("un type, une borne ou un nom hors de sa forme", () => {
    const f = copie("googleads");
    f.coupes_dites.publicite__rapport.plafond = 0;
    refuse(() => lireApplication("googleads", f), "googleads.json, coupes_dites, publicite__rapport.plafond : entier invalide");
    const g = copie("github");
    g.cles_refusees = { lire_ticket: { outil: "GITHUB_GET_AN_ISSUE", cles: ["pull_request"] } };
    refuse(() => lireApplication("github", g), "github.json, cles_refusees, lire_ticket : nom invalide « lire_ticket »");
    const h = copie("woocommerce");
    h.filtres.id_commande.comparaison = "texte";
    refuse(() => lireApplication("woocommerce", h), "woocommerce.json, filtres, id_commande.comparaison : comparaison inconnue");
    refuse(() => lireApplication("linear", { ...copie("linear"), textes_libres: ["title", "title"] }), "linear.json, textes_libres : nom repris");
    refuse(() => lireApplication("linear", { ...copie("linear"), textes_libres: [] }), "linear.json, textes_libres : liste invalide");
    const p = copie("wordpress");
    p.champs_fermes.create_blog_post.status = { choix: [] };
    refuse(() => lireApplication("wordpress", p), "wordpress.json, champs_fermes, create_blog_post.status.choix : liste invalide");
    const q = copie("wordpress");
    q.champs_fermes.create_blog_post.status = "^draft$";
    refuse(() => lireApplication("wordpress", q), "wordpress.json, champs_fermes, create_blog_post.status : nom invalide « ^draft$ »");
  });

  it("une même clé de table dans deux fichiers : une coupe, un filtre, un geste", () => {
    const n = copie("notion");
    n.coupes.github_pr = copie("github").coupes.github_pr;
    refuse(() => lireApplications(avec("notion", n)), "notion.json, coupes, github_pr : déjà dans github.json");
    const s = copie("slack");
    s.filtres = { id_commande: copie("woocommerce").filtres.id_commande };
    refuse(() => lireApplications(avec("slack", s)), "woocommerce.json, filtres, id_commande : déjà dans slack.json");
    const l = copie("linear");
    l.liens_exiges = { developpement__lire_pr: copie("github").liens_exiges.developpement__lire_pr };
    refuse(() => lireApplications(avec("linear", l)), "linear.json, liens_exiges, developpement__lire_pr : déjà dans github.json");
  });

  it("une forme, une conversion ou une colonne hors de sa liste, refusée par le module qui la possède", () => {
    const sans = (nom: string, x: unknown) => lireApplications(avec(nom, x));
    const w = copie("wordpress");
    w.champs_fermes.create_site_page.parent = "entier_positif";
    refuse(() => tableChampsFermes(sans("wordpress", w)), "wordpress.json, champs_fermes, create_site_page.parent : forme « entier_positif » inconnue");
    const e = copie("pandadoc");
    e.ecritures_controlees.send_document.message = "html";
    refuse(() => tableEcritures(sans("pandadoc", e)), "pandadoc.json, ecritures_controlees, send_document.message : conversion « html » inconnue");
    const d = copie("googleads");
    d.depassements.publicite__budget.conversion = "googleads_rest";
    refuse(() => tableDepassements(sans("googleads", d)), "googleads.json, depassements, publicite__budget.conversion : conversion « googleads_rest » inconnue");
    d.coupes_dites.publicite__rapport.conversion = "googleads_rest";
    refuse(() => tableCoupesDites(sans("googleads", d)), "googleads.json, coupes_dites, publicite__rapport.conversion : conversion « googleads_rest » inconnue");
    const a = copie("airtable");
    a.cellules.colonne = "notion";
    refuse(() => tableCellules(sans("airtable", a)), "airtable.json, cellules, colonne : colonne « notion » inconnue");
    const b = copie("airtable");
    b.cellules.formes.baseId = "bases_notion";
    refuse(() => tableCellules(sans("airtable", b)), "airtable.json, cellules, formes.baseId : forme « bases_notion » inconnue");
  });

  it("des sections d'écriture qui ne se tiennent pas", () => {
    const sans = (nom: string, x: unknown) => lireApplications(avec(nom, x));
    const p = copie("pipedrive");
    p.jours = { create_activity: ["subject"] };
    refuse(() => ecrituresValides(sans("pipedrive", p)), "pipedrive.json, jours, create_activity.subject : champ fermé de forme « jour » attendu");
    const q = copie("pipedrive");
    // create_deal est une écriture contrôlée depuis P2 : l'outil sans écriture est un autre.
    q.requis = { create_organization: ["name"] };
    refuse(() => ecrituresValides(sans("pipedrive", q)), "pipedrive.json, requis, create_organization : outil sans écriture contrôlée");
    // Lot A1 : une lecture à clé coupée par son fichier garde ses requis pour le lancement ; sans coupe à clé, ils sont
    // refusés ici.
    expect(() => ecrituresValides(APPLICATIONS)).not.toThrow();
    const d = copie("coda");
    delete d.coupes.coda_page.cle;
    refuse(() => ecrituresValides(sans("coda", d)), "coda.json, requis, get_page_content : outil sans écriture contrôlée");
    const w = copie("wordpress");
    w.poses.create_blog_post.status = "publish";
    refuse(() => ecrituresValides(sans("wordpress", w)), "wordpress.json, poses, create_blog_post.status : valeur hors de sa forme");
    const h = copie("hubspot");
    h.lus_controles.HUBSPOT_CREATE_CONTACT = ["firstname", "hs_task_body"];
    refuse(() => ecrituresValides(sans("hubspot", h)), "hubspot.json, lus_controles, HUBSPOT_CREATE_CONTACT.hs_task_body : champ contrôlé en « ligne » attendu");
    const s = copie("hubspot");
    s.sens.company = "The company.";
    refuse(() => ecrituresValides(sans("hubspot", s)), "hubspot.json, sens, company : champ contrôlé attendu");
    const m = copie("pandadoc");
    m.adresses_destinataires.create_contact = ["phone"];
    refuse(() => ecrituresValides(sans("pandadoc", m)), "pandadoc.json, adresses_destinataires, create_contact.phone : champ fermé de forme « courriel » attendu");
  });

  it("une règle qui croise la table des gestes : une coupe absente, une lecture déclarée sans geste", () => {
    // Chaque coupe que nomme une correspondance est dans les fichiers ; nommée et absente, le geste est refusé.
    const nommees = Object.values(table.gestes).flatMap((g) => Object.values((g as { applications: Record<string, { coupe?: string }> }).applications).flatMap((c) => (c.coupe ? [c.coupe] : [])));
    expect(nommees.length).toBeGreaterThan(0);
    for (const n of nommees) expect(Object.hasOwn(COUPES_REPONSE, n), n).toBe(true);
    const lire = (table.gestes as Record<string, unknown>)["tableurs_bases__lire_table"] as { applications: Record<string, Record<string, unknown>> };
    const geste = structuredClone(lire);
    geste.applications.airtable.coupe = "airtable_feuilles";
    expect(() => lireGeste("tableurs_bases__lire_table", geste)).toThrow(/coupe/);
    // La lecture des cellules nomme sa coupe : un fichier sans elle ne démarre pas.
    const sansCoupe = Object.fromEntries(Object.entries(COUPES_REPONSE).filter(([n]) => n !== "airtable_lignes"));
    expect(() => cellulesDefValides(tableCellules(APPLICATIONS), sansCoupe)).toThrow();
    // Une lecture déclarée qu'aucun geste « lire » n'appelle.
    expect(lectureDeclaree("google_analytics", "GOOGLE_ANALYTICS_RUN_REPORT")).toBe(true);
    const ga = copie("google_analytics");
    ga.lectures_declarees = ["GOOGLE_ANALYTICS_RUN_REPORT", "GOOGLE_ANALYTICS_LIST_ACCOUNTS"];
    const lues = lireApplications(avec("google_analytics", ga)).find((f) => f.application === "google_analytics")!;
    expect(() => lecturesDeclareesValides(GESTES, { google_analytics: lues.lectures_declarees! })).toThrow();
  });

  // Les constats des relectures de S2a (13.12.2026), chacun refusé au chargement.
  it("une dépense égale au budget, par son contenu, est refusée", () => {
    const g = copie("googleads");
    const d = g.depassements.publicite__budget;
    d.budget = [...d.depense];
    const lue = lireApplication("googleads", g);
    expect(() => depassementsValides(GESTES, tableDepassements([lue]))).toThrow("dépassement « publicite__budget » : invalide");
  });

  it("un texte libre nommé comme une méthode héritée reste une clé propre", () => {
    const s = copie("slack");
    s.textes_libres = ["toString", "valueOf"];
    const t = tableTextesLibres([lireApplication("slack", s)]);
    expect(t.toString).toEqual(["slack"]);
    expect(t.valueOf).toEqual(["slack"]);
  });

  it("une étiquette lue hors de sa forme : une adresse, une référence, un chemin imbriqué", () => {
    for (const e of ["BillEmail.Address", "CustomerRef.value", "Address", "docNumber", "Doc.Number"]) {
      const q = copie("quickbooks");
      q.etiquettes_lues = [e];
      expect(() => lireApplication("quickbooks", q), e).toThrow(ApplicationsInvalides);
    }
  });

  it("une écriture contrôlée d'une application à clé sans champs fermés", () => {
    const w = copie("wordpress");
    delete w.champs_fermes.create_blog_post;
    delete w.poses.create_blog_post;
    const lue = lireApplication("wordpress", w);
    ecrituresValides([lue]);
    expect(tableChampsFermes([lue]).wordpress.create_blog_post).toBeUndefined();
    const sans = avec("wordpress", w).map(([n, x]) => lireApplication(n, x));
    refuse(() => ecrituresCleFermees(APPLICATIONS_CLE, tableEcritures(sans), tableChampsFermes(sans)), "wordpress.json, ecritures_controlees, create_blog_post : application à clé sans champs fermés pour cet outil");
    // Sur les fichiers livrés, il passe ; HubSpot, de la voie du fournisseur de connexions, garde ses autres champs ouverts.
    expect(() => ecrituresCleFermees(APPLICATIONS_CLE)).not.toThrow();
    expect(APPLICATIONS_CLE.some((a) => a.id === "hubspot")).toBe(false);
  });
});
