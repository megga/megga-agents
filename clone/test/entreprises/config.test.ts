// La configuration d'une entreprise (plan 26.E, E1) : lue sans rien convertir, refusée en nommant le champ, jamais sa valeur.

import { describe, expect, it } from "vitest";
import { definition } from "../../commun/specialistes";
import { ConfigInvalide, lireConfig, TAILLE_MAX, TEXTES } from "../../entreprises/src/entreprise/config";
import { CORPS_ADMIN_MAX } from "../../entreprises/src/porte/http";
import { CONFIG } from "./outils";

const lire = (plus: Record<string, unknown> = {}, zone = "europe") => lireConfig({ ...CONFIG, ...plus }, zone);
const refus = (plus: Record<string, unknown>, zone?: string) => {
  try {
    lire(plus, zone);
  } catch (e) {
    expect(e).toBeInstanceOf(ConfigInvalide);
    return (e as Error).message;
  }
  return null;
};

describe("la configuration d'une entreprise", () => {
  it("une configuration juste se relit telle quelle ; les durées absentes prennent leur valeur", () => {
    expect(lire()).toEqual(CONFIG);
    expect(lireConfig(JSON.parse(JSON.stringify(lire())), "europe")).toEqual(CONFIG);
    expect(lire({ durees: { conversations_jours: 90 } }).durees).toEqual({ conversations_jours: 90, fermeture_jours: 30, reprise_heures: 24, repli_heures: 2 });
    expect(lire({ textes: { mention: "Je suis l'assistant de l'atelier." }, plafonds: { argent_jour: 0 } })).toMatchObject({ textes: { mention: "Je suis l'assistant de l'atelier." }, plafonds: { argent_jour: 0 } });
  });

  it("l'ordre des champs et des rôles ne fait pas une autre configuration", () => {
    const melangee = Object.fromEntries(Object.entries({ ...CONFIG, roles: { visiteur: ["lire"], equipe: ["ecrire"] } }).reverse());
    expect(JSON.stringify(lireConfig(melangee, "europe"))).toBe(JSON.stringify(lire({ roles: { equipe: ["ecrire"], visiteur: ["lire"] } })));
  });

  it("aucun texte par défaut : un texte absent reste absent", () => {
    expect(lire().textes).toEqual({});
    for (const k of TEXTES) expect(Object.keys(lire({ textes: { [k]: "Texte de l'entreprise." } }).textes)).toEqual([k]);
  });

  it("un champ inconnu, absent ou d'un autre type est refusé, à chaque étage", () => {
    for (const brut of [null, undefined, [], "{}", 1]) expect(() => lireConfig(brut, "europe")).toThrow(ConfigInvalide);
    for (const k of Object.keys(CONFIG)) expect(() => lireConfig({ ...CONFIG, [k]: undefined }, "europe"), k).toThrow(ConfigInvalide);
    for (const k of Object.keys(CONFIG)) expect(() => lireConfig(Object.fromEntries(Object.entries(CONFIG).filter(([x]) => x !== k)), "europe"), k).toThrow(new RegExp(`config\\.${k} : attendu`));
    for (const k of ["coordonnees", "noms", "mots", "textes", "plafonds", "durees"] as const) expect(refus({ [k]: { ...CONFIG[k], autre: 1 } })).toBe(`${k}.autre : champ inconnu`);
    expect(refus({ version: "1" })).toBe("version : 1");
    expect(refus({ consignes: "   " })).toBe("consignes : un texte");
    expect(refus({ consignes: "x".repeat(20_001) })).toBe("consignes : trop long");
    for (const s of ["a\u0000b", "a\u001bb", "a\ud800"]) expect(refus({ consignes: s })).toBe("consignes : signe non admis");
    expect(lire({ consignes: "Une ligne.\n\tUne autre." }).consignes).toBe("Une ligne.\n\tUne autre.");
  });

  it("un garde-fou écrit dans la configuration est refusé, quel que soit l'endroit", () => {
    expect(refus({ garde_fous: [] })).toBe("config.garde_fous : champ inconnu");
    expect(refus({ garde_fou: "aucun" })).toBe("config.garde_fou : champ inconnu");
    expect(refus({ textes: { garde_fous: "x" } })).toBe("textes.garde_fous : champ inconnu");
  });

  it("le métier est au catalogue ; la santé n'est pas servie aux États-Unis, par le spécialiste ou par ses métiers", () => {
    for (const metier of ["", "inconnu", 3, null, "constructor"]) expect(refus({ metier })).toBe("metier : absent du catalogue");
    const d = definition();
    const sante = d.specialistes.filter((s) => s.garde_fous.includes("sante") || s.metiers.some((m) => d.metiers[m].garde_fous.includes("sante")));
    expect(sante.length).toBeGreaterThanOrEqual(7);
    for (const s of sante) {
      expect(refus({ metier: s.id }, "etats-unis")).toBe("metier : la santé n'est pas servie dans cette zone");
      expect(lire({ metier: s.id }).metier).toBe(s.id);
    }
    expect(lire({}, "etats-unis").metier).toBe(CONFIG.metier);
  });

  it("les rôles et leurs gestes ont la forme de `serveur_outils`", () => {
    for (const role of ["Equipe", "chef_equipe", "bloque", "", "a".repeat(41), "rôle"]) expect(refus({ roles: { [role]: [] } }), role).toBe("roles : nom de rôle non valable");
    for (const geste of ["", "a.b", "a b", "é", "a".repeat(65), 3]) expect(refus({ roles: { visiteur: [geste] } })).toBe("roles.visiteur.0 : forme non valable");
    expect(refus({ roles: { visiteur: ["a".repeat(53)] } })).toBe("roles.visiteur.0 : trop long avec son rôle");
    expect(lire({ roles: { visiteur: ["a".repeat(52)] } }).roles.visiteur[0]).toHaveLength(52);
    expect(refus({ roles: { visiteur: ["lire", "lire"] } })).toBe("roles.visiteur : un doublon");
    expect(refus({ roles: [] })).toBe("roles : un objet");
    expect(lire({ roles: {} }).roles).toEqual({});
  });

  it("les coordonnées déclarées ont leur forme, clé de l'IBAN comprise", () => {
    const c = (plus: Record<string, unknown>) => refus({ coordonnees: { ...CONFIG.coordonnees, ...plus } });
    for (const site of ["http://atelier.exemple", "atelier.exemple", "https://a:b@atelier.exemple", "javascript:alert(1)", "https://a b.exemple"]) expect(c({ sites: [site] }), site).toBe("coordonnees.sites.0 : une adresse en https");
    for (const t of ["0100000000", "+33 1 00 00 00 00", "+0123456789"]) expect(c({ telephones: [t] })).toBe("coordonnees.telephones.0 : forme non valable");
    for (const x of ["contact", "a@b", "a b@c.fr"]) expect(c({ courriels: [x] })).toBe("coordonnees.courriels.0 : forme non valable");
    expect(c({ ibans: ["FR76 3000 6000 0112 3456 7890 189"] })).toBe("coordonnees.ibans.0 : forme non valable");
    expect(c({ ibans: ["FR7630006000011234567890188"] })).toBe("coordonnees.ibans.0 : clé de contrôle fausse");
    expect(c({ ibans: ["CH9300762011623852957"] })).toBeNull();
    expect(c({ adresses: "1 rue de l'Essai" })).toBe("coordonnees.adresses : une liste");
  });

  it("les plafonds et les durées sont des entiers bornés, les conversations d'une liste fermée", () => {
    for (const n of [-1, 1.5, "10", null, Infinity, 1e15]) expect(refus({ plafonds: { tours_jour: n } })).toMatch(/^plafonds\.tours_jour : un entier de 0 à/);
    expect(refus({ plafonds: { reponses_heure: -1 } })).toMatch(/^plafonds\.reponses_heure : un entier de 0 à/);
    expect(refus({ plafonds: { alerte_lectures_jour: 0 } })).toMatch(/^plafonds\.alerte_lectures_jour : un entier de 1 à/);
    expect(refus({ plafonds: { messages_site_jour: -1 } })).toMatch(/^plafonds\.messages_site_jour : un entier de 0 à/);
    expect(refus({ plafonds: { alertes_site_jour: -1 } })).toMatch(/^plafonds\.alertes_site_jour : un entier de 0 à/);
    expect(lire({ plafonds: { reponses_heure: 0, alerte_lectures_jour: 1, messages_site_jour: 0, alertes_site_jour: 0 } }).plafonds).toEqual({ reponses_heure: 0, alerte_lectures_jour: 1, messages_site_jour: 0, alertes_site_jour: 0 });
    for (const n of [7, 31, "30", undefined, 0]) expect(refus({ durees: { conversations_jours: n } })).toBe("durees.conversations_jours : 30, 90, 180, 365, 730");
    expect(refus({ durees: {} })).toBe("durees.conversations_jours : attendu");
    for (const [k, attendu] of [["fermeture_jours", "7, 14, 30, 60, 90"], ["reprise_heures", "1, 4, 12, 24, 48, 72"], ["repli_heures", "un entier de 1 à 168"]])
      for (const n of [0, 5, 100_000, null].filter((x) => k !== "repli_heures" || x !== 5)) expect(refus({ durees: { conversations_jours: 30, [k]: n } })).toBe(`durees.${k} : ${attendu}`);
  });

  it("une configuration admise tient dans le corps de « creer » ; au-delà de sa taille, elle est refusée", () => {
    const mots = (n: number, signe: string) => ({ mots: { alerte: [], interdits: Array.from({ length: n }, (_, i) => `${i}`.padEnd(80, signe)) } });
    const grande = lire(mots(2_000, "x"));
    expect(JSON.stringify(grande).length).toBeGreaterThan(64 * 1024);
    expect(TAILLE_MAX).toBeLessThan(CORPS_ADMIN_MAX);
    expect(refus(mots(2_000, "é"))).toBe("config : trop longue");
  });

  it("un message nomme le champ, jamais sa valeur, même rangée à la place d'un nom", () => {
    const secret = "Patiente-Dupont-0612345678";
    for (const plus of [
      { [secret]: 1 }, { metier: secret }, { version: secret }, { roles: { [secret]: [] } }, { roles: { visiteur: [`${secret} é`] } }, { textes: { [secret]: "x" } }, { noms: { ...CONFIG.noms, equipe: [secret, secret] } },
      { coordonnees: { ...CONFIG.coordonnees, ibans: [secret] } }, { coordonnees: { ...CONFIG.coordonnees, sites: [secret] } }, { plafonds: { tours_jour: secret } }, { durees: { conversations_jours: secret } },
    ]) {
      const message = refus(plus);
      expect(message).toBeTruthy();
      expect(message).not.toContain("Dupont");
    }
  });
});
