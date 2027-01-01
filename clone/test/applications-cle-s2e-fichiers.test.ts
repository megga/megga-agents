// Le lot S2e du plan 29 : les applications à clé (APPLICATIONS_CLE) déclarées dans les fichiers des applications
// (atelier/gabarits/catalogue/_applications/<application>.json, section « cle »), leurs formes dites par les genres de S2b
// étendus pour les clés (commun/formes.ts), le plan de DeepL choisi par un nom de DEDUCTIONS. Ce qu'elles font est figé par
// test/applications-cle-s2e.test.ts ; ici, la table rebâtie depuis le dossier, et chaque faute d'un fichier, refusée à son
// lieu, sans réparation ni repli.
import { describe, expect, it } from "vitest";
import { APPLICATIONS_CLE, DEDUCTIONS, tableCle } from "../commun/applications";
import { batirForme } from "../commun/formes";
import { tableIdentifiants } from "../commun/identifiants";
import { APPLICATIONS, ApplicationsInvalides, FICHIERS_APPLICATIONS, lireApplication, lireApplications } from "../commun/tables-applications";

const FICHIERS = new Map(FICHIERS_APPLICATIONS.map(([n, x]) => [n, x]));
/** Une copie profonde d'un fichier livré, à casser. */
const copie = (nom: string): Record<string, any> => structuredClone(FICHIERS.get(nom)) as Record<string, any>;
/** Le fichier livré, sa section « cle » cassée par `f`. */
const casse = (nom: string, f: (cle: Record<string, any>) => void) => {
  const x = copie(nom);
  f(x.cle);
  return x;
};
/** Les fichiers livrés, l'un remplacé (ou plusieurs), lus. */
const avec = (...remplaces: [string, unknown][]) => {
  const r = new Map(remplaces);
  return lireApplications(FICHIERS_APPLICATIONS.map(([n, y]) => [n, r.has(n) ? r.get(n) : y] as const));
};
const refuse = (f: () => unknown, motif: string) => expect(f).toThrow(new ApplicationsInvalides(motif));
/** Une faute de structure : refusée à la lecture du fichier. */
const refuseLu = (nom: string, f: (cle: Record<string, any>) => void, motif: string) => refuse(() => lireApplication(nom, casse(nom, f)), motif);
/** Une faute de sens : refusée en rebâtissant la table. */
const refuseBati = (nom: string, f: (cle: Record<string, any>) => void, motif: string) => refuse(() => tableCle(avec([nom, casse(nom, f)])), motif);

describe("la section « cle » des fichiers livrés", () => {
  it("rebâtit APPLICATIONS_CLE : vingt-trois applications (Coda depuis le lot A1, Freshservice depuis le lot A3, Chargebee depuis le lot A5, Workable depuis le lot A6, Formbricks et Ghost depuis le lot A7, Toggl Track depuis le lot A9, le système de l'agence), dans l'ordre de leur rang, gelées jusqu'au bout", () => {
    expect(APPLICATIONS_CLE.map((a) => a.id)).toEqual([
      "stripe", "notion", "brevo", "mailerlite", "klaviyo", "close", "folk", "pipedrive", "clockify", "deepl", "pandadoc", "invoiceninja", "odoo", "woocommerce", "wordpress", "coda", "freshservice", "chargebee", "workable", "formbricks", "ghost", "toggl", "agence",
    ]);
    expect(tableCle(APPLICATIONS)).toEqual(APPLICATIONS_CLE);
    const rangs = APPLICATIONS.flatMap((f) => (f.cle ? [f.cle.rang] : []));
    expect(rangs.slice().sort((a, b) => a - b)).toEqual(Array.from({ length: 23 }, (_, i) => i + 1));
    const gele = (v: unknown, chemin: string): void => {
      if (!v || typeof v !== "object") return;
      expect(Object.isFrozen(v), chemin).toBe(true);
      for (const [k, x] of Object.entries(v)) if (!(x instanceof RegExp) && typeof x !== "function") gele(x, `${chemin}.${k}`);
    };
    gele(APPLICATIONS_CLE, "APPLICATIONS_CLE");
    expect(Object.keys(DEDUCTIONS)).toEqual(["plan_deepl"]);
    expect(APPLICATIONS_CLE.find((a) => a.id === "deepl")!.champs[1].deduit).toBe(DEDUCTIONS.plan_deepl);
    // Les descriptions d'Odoo sont des données de son fichier.
    expect(Object.keys(APPLICATIONS_CLE.find((a) => a.id === "odoo")!.descriptions!)).toEqual(["odoo_count_records", "odoo_search_records", "odoo_name_search", "odoo_call_method"]);
  });

  it("une clé inconnue, absente, ou du prototype : refusée à son lieu", () => {
    refuseLu("stripe", (c) => (c.inconnue = 1), "stripe.json, cle, inconnue : clé inconnue");
    refuseLu("agence", (c) => (c.controles.creer_annonce.signal = "autre"), "agence.json, cle, controles.creer_annonce.signal : signal inconnu");
    refuseLu("agence", (c) => (c.controles.masquer_annonce.sauf.masquer = "true"), "agence.json, cle, controles.masquer_annonce.sauf.masquer : booléen attendu");
    refuseLu("agence", (c) => (c.controles.creer_annonce.exige.prix = "monnaie"), "agence.json, cle, controles.creer_annonce.exige.prix : liste invalide");
    refuseLu("agence", (c) => (c.provenances.ajouter_note.dehors = "courtier"), "agence.json, cle, provenances.ajouter_note : deux valeurs attendues");
    refuseLu("agence", (c) => (c.exigeOui = false), "agence.json, cle, exigeOui : vrai attendu");
    refuseLu("stripe", (c) => delete c.sujet, "stripe.json, cle, sujet : clé absente");
    refuseLu("stripe", (c) => (c.champs[0].flags = "i"), "stripe.json, cle, champs.0.flags : clé inconnue");
    refuseLu("stripe", (c) => (c.champs[0].forme.source = "^.*$"), "stripe.json, cle, champs.0.forme.source : clé inconnue");
    refuseLu("deepl", (c) => (c.champs[0].forme.tirets = false), "deepl.json, cle, champs.0.forme.tirets : vrai attendu");
    refuseLu("woocommerce", (c) => (c.basic.mot = "x"), "woocommerce.json, cle, basic.mot : clé inconnue");
    refuseLu("odoo", (c) => (c.modeles.ecrits = []), "odoo.json, cle, modeles.ecrits : clé inconnue");
    const proto = JSON.parse(JSON.stringify(copie("stripe")).replace('"rang":', '"__proto__":{},"rang":'));
    refuse(() => lireApplication("stripe", proto), "stripe.json, cle, __proto__ : clé inconnue");
    refuseLu("stripe", (c) => (c.champs[0].nom = "__proto__"), "stripe.json, cle, champs.0.nom : nom invalide « __proto__ »");
    refuseLu("odoo", (c) => (c.relus.constructor = { domain: "domaine" }), "odoo.json, cle, relus.constructor : nom invalide « constructor »");
    refuseLu("deepl", (c) => (c.champs[1].deduit = "constructor"), "deepl.json, cle, champs.1.deduit : nom invalide « constructor »");
    refuseLu("stripe", (c) => (c.famille = "prototype"), "stripe.json, cle, famille : nom invalide « prototype »");
    refuseLu("stripe", (c) => (c.champs[0].forme = { genre: "nommee", nom: "table_airtable" }), "stripe.json, cle, champs.0.forme.genre : genre inconnu « nommee »");
    refuseLu("stripe", (c) => (c.genreCle = "OAUTH"), "stripe.json, cle, genreCle : genre de clé inconnu");
    refuseLu("stripe", (c) => (c.lectureSeule = false), "stripe.json, cle, lectureSeule : vrai attendu");
    refuseLu("stripe", (c) => (c.hotes = ["API.stripe.com"]), "stripe.json, cle, hotes.0 : nom invalide « API.stripe.com »");
    refuseLu("odoo", (c) => (c.descriptions.odoo_call_method.method = "x".repeat(101)), "odoo.json, cle, descriptions.odoo_call_method.method : texte invalide");
  });

  it("une longueur au-delà de 2 000, à l'envers, des morceaux ou une longueur totale à l'envers : refusés", () => {
    refuseLu("mailerlite", (c) => (c.champs[0].forme.longueur = [1, 2001]), "mailerlite.json, cle, champs.0.forme.longueur.1 : entier invalide");
    refuseLu("mailerlite", (c) => (c.champs[0].forme.total = [8, 2001]), "mailerlite.json, cle, champs.0.forme.total.1 : entier invalide");
    refuseLu("mailerlite", (c) => (c.champs[0].forme.morceaux.nombre = [1, 9]), "mailerlite.json, cle, champs.0.forme.morceaux.nombre.1 : entier invalide");
    refuseLu("mailerlite", (c) => (c.champs[0].forme.morceaux.nombre = [0, 3]), "mailerlite.json, cle, champs.0.forme.morceaux.nombre.0 : entier invalide");
    refuseBati("stripe", (c) => (c.champs[0].forme.longueur = [10, 9]), "stripe.json, cle, champs.0.forme.longueur : longueur à l'envers");
    refuseBati("mailerlite", (c) => (c.champs[0].forme.morceaux.nombre = [3, 1]), "mailerlite.json, cle, champs.0.forme.morceaux.nombre : nombre de morceaux à l'envers");
    refuseBati("close", (c) => (c.champs[0].forme.total = [500, 8]), "close.json, cle, champs.0.forme.total : longueur totale à l'envers");
    refuseBati("close", (c) => (c.champs[0].forme.signes = ["."]), "close.json, cle, champs.0.forme.morceaux.separateur : séparateur dans l'alphabet");
    refuseBati("close", (c) => (c.champs[0].forme.morceaux.separateur = "/"), "close.json, cle, champs.0.forme.morceaux.separateur : signe « / » inconnu");
    refuseBati("woocommerce", (c) => (c.champs[1].forme.alphabet = ["hexa"]), "woocommerce.json, cle, champs.1.forme.alphabet.0 : classe « hexa » inconnue");
  });

  it("une déduction inconnue, sans valeurs, ou qu'aucun fichier ne choisit : refusée", () => {
    refuseBati("deepl", (c) => (c.champs[1].deduit = "plan_deepl_x"), "deepl.json, cle, champs.1.deduit : déduction « plan_deepl_x » inconnue");
    refuseBati("deepl", (c) => (c.champs[1].deduit = "to_string"), "deepl.json, cle, champs.1.deduit : déduction « to_string » inconnue");
    refuseBati("deepl", (c) => delete c.champs[1].deduit, "déduction « plan_deepl » choisie par aucun fichier");
    refuseBati(
      "deepl",
      (c) => {
        delete c.champs[1].valeurs;
        c.champs[1].forme = { genre: "signes", alphabet: ["minuscules"], longueur: [1, 4] };
      },
      "deepl.json, cle, champs.1.deduit : une déduction a sa liste de valeurs",
    );
  });

  it("un rang repris, une famille ou une règle relue inconnues, des champs qui croisent mal leurs règles : refusés", () => {
    refuseBati("klaviyo", (c) => (c.rang = 1), "klaviyo.json, cle, rang : rang déjà pris par stripe.json");
    refuseBati("stripe", (c) => (c.famille = "c"), "stripe.json, cle, famille : famille « c » inconnue");
    refuseBati("odoo", (c) => (c.relus.odoo_get_records.fields = "colonnes"), "odoo.json, cle, relus.odoo_get_records.fields : règle « colonnes » inconnue");
    refuseBati("invoiceninja", (c) => (c.champs[0].secret = true), "invoiceninja.json, cle, champs.0 : une adresse ou un identifiant n'est ni secret, ni à forme, ni à choix");
    refuseBati("deepl", (c) => (c.champs[1].secret = true), "deepl.json, cle, champs.1 : un champ à choix n'est ni secret, ni à forme");
    refuseBati("wordpress", (c) => (c.champs[1].sorte = "adresse"), "wordpress.json, cle, champs.1.espaces : des espaces pour un identifiant seulement");
    refuseBati("invoiceninja", (c) => (c.champs[0].defaut = "http://invoicing.co"), "invoiceninja.json, cle, champs.0.defaut : valeur proposée hors d'une adresse sûre");
    refuseBati("odoo", (c) => (c.hoteDe = "database"), "odoo.json, cle, hoteDe : champ d'adresse absent");
    refuseBati("woocommerce", (c) => (c.basic.motDePasse = "secret"), "woocommerce.json, cle, basic.motDePasse : champ absent");
  });

  it("les paramètres des clés restent hors des identifiants, qui gardent leurs bornes et leur règle du point", () => {
    const litiges = (d: Record<string, unknown>) => {
      const x = copie("stripe");
      x.identifiants.litiges = { ...x.identifiants.litiges, ...d };
      return x;
    };
    refuse(() => lireApplication("stripe", litiges({ total: [8, 64] })), "stripe.json, identifiants, litiges.total : clé inconnue");
    refuse(() => lireApplication("stripe", litiges({ morceaux: { separateur: ".", nombre: [1, 2] } })), "stripe.json, identifiants, litiges.morceaux : clé inconnue");
    refuse(() => lireApplication("stripe", litiges({ longueur: [8, 257] })), "stripe.json, identifiants, litiges.longueur.1 : entier invalide");
    refuse(() => tableIdentifiants(avec(["stripe", litiges({ alphabet: ["hexadecimal"] })])), "stripe.json, identifiants, litiges.alphabet.0 : classe « hexadecimal » inconnue");
    // Un premier signe d'une classe ne lève la règle du point que pour une clé.
    const point = { debut: ["minuscules"], signes: ["."] };
    refuse(() => tableIdentifiants(avec(["stripe", litiges(point)])), "stripe.json, identifiants, litiges.refuses : un alphabet avec « . » refuse « . » et « .. »");
    const refus = (motif: string): never => {
      throw new Error(motif);
    };
    expect(batirForme({ genre: "signes", alphabet: ["minuscules"], longueur: [1, 8], ...point }, true, refus).test("a.b")).toBe(true);
    expect(() => batirForme({ genre: "signes", alphabet: ["minuscules"], longueur: [1, 8], signes: ["."] }, true, refus)).toThrow("un alphabet avec « . » refuse « . » et « .. »");
    expect(() => batirForme({ genre: "uuid", tirets: true }, false, refus)).toThrow("paramètre réservé aux clés");
    expect(() => batirForme({ genre: "signes", alphabet: ["minuscules"], longueur: [1, 8], total: [1, 8] }, false, refus)).toThrow("paramètre réservé aux clés");
  });
});

describe("la relecture de sécurité de S2e", () => {
  it("refuse un hôte fixe que adresseSure refuserait", () => {
    for (const h of ["metadata.google.internal", "x.workers.dev", "api.megga.ai", "xn--bcher-kva.com", "localhost.localdomain"])
      refuseBati("stripe", (c) => (c.hotes = [...c.hotes, h]), `stripe.json, cle, hotes.2 : hôte « ${h} » refusé`);
  });
  it("refuse une clé sans champ secret, et une clé SECRET_TEXT qui n'a pas un seul champ, secret", () => {
    refuseBati("notion", (c) => (c.champs[0].secret = false), "notion.json, cle, champs : aucun champ secret");
    refuseBati("brevo", (c) => c.champs.push({ nom: "autre", secret: true }), "brevo.json, cle, champs : une clé SECRET_TEXT a un seul champ, secret");
  });
});
