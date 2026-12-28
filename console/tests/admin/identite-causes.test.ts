import { describe, expect, it } from "vitest";
import { adresseJournal, adresseVue, lireParams } from "@/app/admin/(espace)/journal/adresse";
import type { Alerte, LigneMoteur } from "@/lib/admin/atelier";
import { enPlus, graviteDe, ligneOuverte, lignesAlertes, souciPrincipal } from "@/lib/admin/causes";
import {
  avecPays,
  changementsAgent,
  chiffres,
  corpsCreation,
  corpsFiche,
  estValide,
  modifies,
  siteComplet,
  valeursDe,
  valeursNouvelles,
  validite,
} from "@/lib/admin/identite";
import { paysDuNumero, paysTape } from "@/lib/admin/indicatifs";
import { borne, cadre, marges } from "@/lib/admin/logo-png";
import { causeMeta, causeMoteur, lignesMeta } from "@/lib/admin/meta-refus";
import { causeEnvoi, detailMoteur, etatMoteur, libelleMoteur, sousMoteur } from "@/lib/admin/moteur-vue";
import type { ClientReleve } from "@/lib/admin/releves";
import { TA } from "@/lib/admin/textes";

// La cause d'un souci (E-Cause, E-Plusieurs), l'onglet Identité et Nouvelle entreprise, l'onglet Moteur du journal : la
// logique pure des écrans (toile Console MEGGA, 06.12.2026).

describe("un refus de Meta", () => {
  it("lit le code en tête du détail, sinon garde tout le message", () => {
    expect(causeMeta("131047 Re-engagement message")).toEqual({ code: "131047", brut: "Re-engagement message" });
    expect(causeMeta("131026: Message undeliverable")).toEqual({ code: "131026", brut: "Message undeliverable" });
    expect(causeMeta("368")).toEqual({ code: "368", brut: "" });
    expect(causeMeta("Generic user error")).toEqual({ code: null, brut: "Generic user error" });
    expect(causeMeta(null)).toEqual({ code: null, brut: "" });
  });

  it("une ligne du moteur : ses champs d'abord, sa phrase sinon", () => {
    expect(causeMoteur({ code: "131050", message: "User has stopped marketing messages" }, null)).toEqual({ code: "131050", brut: "User has stopped marketing messages" });
    expect(causeMoteur({ code: 131049 }, "x")).toEqual({ code: "131049", brut: "" });
    expect(causeMoteur({ code: "abc" }, "135000 Generic user error")).toEqual({ code: "135000", brut: "Generic user error" });
  });

  it("un code connu dit sa raison et ce qu'on fait ; un inconnu montre le message de Meta", () => {
    expect(lignesMeta({ code: "131047", brut: "" }).map((l) => l.lib)).toEqual([TA.raison, TA.aFaire]);
    expect(lignesMeta({ code: "135000", brut: "Generic user error" })).toEqual([{ lib: TA.messageDeMeta, txt: "Generic user error" }]);
    expect(lignesMeta({ code: null, brut: "" })).toEqual([{ lib: TA.messageDeMeta, txt: TA.aucunMessage }]);
  });
});

describe("la gravité des soucis", () => {
  const jour = (journal: Record<string, number>, echecs = 0) => ({ tours_en_echec: echecs, journal: Object.fromEntries(Object.entries(journal).map(([g, n]) => [g, { nombre: n }])) });
  const releve = (jours: Record<string, ReturnType<typeof jour>>) => ({ jours, totaux: { tours_en_echec: 0 } }) as unknown as ClientReleve;

  it("un envoi refusé est une alerte ; un genre inconnu, un avertissement", () => {
    expect(graviteDe("envoi_refuse")).toBe("alerte");
    expect(graviteDe("conteneur_injoignable")).toBe("alerte");
    expect(graviteDe("conteneur_pont")).toBe("alerte");
    expect(graviteDe("genre_inconnu")).toBe("avert");
  });

  it("le badge dit le plus grave, puis le plus récent, puis le plus nombreux", () => {
    const r = releve({ "2026-12-01": jour({ envoi_refuse: 1 }, 9), "2026-12-05": jour({}, 2) });
    expect(souciPrincipal(r)?.genre).toBe("envoi_refuse");
    expect(souciPrincipal(releve({}))).toBeNull();
  });
});

describe("les alertes du Suivi", () => {
  const a = (genre: string, quand: number, detail = "", resolue?: number | null): Alerte => ({ genre, quand, detail, resolue });

  it("les refus de Meta se rangent par code, le plus récent donne la date ; les alertes avant les avertissements", () => {
    const l = lignesAlertes([
      a("envoi_refuse", 100, "131047 Re-engagement message"),
      a("genre_inconnu", 500),
      a("envoi_refuse", 300, "131047 Re-engagement message"),
      a("envoi_refuse", 200, "131026 Message undeliverable"),
      a("envoi_refuse", 400, "131047 x", 450),
    ]);
    expect(l.map((x) => x.cle).slice(0, 2)).toEqual(["meta:131047", "meta:131026"]);
    expect(l[0]).toMatchObject({ quand: 300, sous: TA.codeFois("131047", 2), niveau: "alerte" });
    expect(TA.codeFois("131047", 2)).toBe("Code 131047, 2 fois");
    expect(l.find((x) => x.genre === "genre_inconnu")?.niveau).toBe("avert");
    expect(l.at(-1)?.niveau).toBe("bon");
    expect(enPlus(l)).toBe(1);
  });

  it("?alerte=haut ouvre la première qui a une cause ; une clé inconnue n'ouvre rien", () => {
    const l = lignesAlertes([a("genre_inconnu", 9), a("envoi_refuse", 1, "131050 stop")]);
    expect(ligneOuverte(l, "haut")).toBe("meta:131050");
    expect(ligneOuverte(l, "meta:131050")).toBe("meta:131050");
    expect(ligneOuverte(l, "rien")).toBeNull();
    expect(ligneOuverte(lignesAlertes([a("genre_inconnu", 9)]), "haut")).toBeNull();
  });
});

describe("l'onglet Identité et Nouvelle entreprise", () => {
  const v0 = valeursDe("garage-essai", { entreprise: "Garage", nom_agent: "Alix", zone: "europe", langue: "fr", fuseau: "Europe/Zurich", whatsapp: { numero_id: "123" } },
    { responsable_email: "a@b.ch", devise: null }, "CH");

  it("lit la fiche, le pays et la configuration ; la devise suit le pays tant qu'elle n'est pas réglée", () => {
    expect(v0).toMatchObject({ entreprise: "Garage", prenom: "Alix", numero: "123", pays: "CH", devise: "CHF", parrain: "" });
  });

  it("la devise montrée : celle de la fiche, sinon celle que l'atelier lit (le catalogue d'avant), sinon celle du pays", () => {
    expect(valeursDe("x", null, { devise: null }, "CH", "EUR").devise).toBe("EUR");
    expect(valeursDe("x", null, { devise: "USD" }, "CH", "EUR").devise).toBe("USD");
    expect(valeursDe("x", null, null, "FR", undefined).devise).toBe("EUR");
  });

  it("la devise ne part que si elle change, ou dans une fiche qui n'en a pas encore (sa devise effective)", () => {
    expect(corpsFiche({ ...v0, tva: "CHE-2" }, v0)).toEqual({ tva: "CHE-2" });
    expect(corpsFiche({ ...v0, devise: "EUR" }, v0)).toEqual({ devise: "EUR" });
    expect(corpsFiche({ ...v0, tva: "CHE-2" }, v0, false)).toEqual({ tva: "CHE-2", devise: "CHF" });
    expect(corpsFiche({ ...v0, prenom: "Léa" }, v0, false)).toEqual({ devise: "CHF" });
    expect(corpsFiche(v0, v0, true)).toBeNull();
  });

  it("à la création, un nouveau pays fait suivre devise, langue et fuseau, sauf ceux déjà changés", () => {
    expect(avecPays(v0, "FR", new Set())).toMatchObject({ pays: "FR", devise: "EUR", langue: "fr", fuseau: "Europe/Paris" });
    expect(avecPays(v0, "DE", new Set(["langue", "devise"]))).toMatchObject({ devise: "CHF", langue: "fr", fuseau: "Europe/Berlin" });
  });

  it("une entreprise qui existe (réglée ou qui paie) garde sa devise quand son pays change ; rien d'elle ne part", () => {
    const paie = valeursDe("garage-essai", null, { devise: "CHF" }, "CH", "CHF");
    const v = avecPays(paie, "US", new Set(), false);
    expect(v).toMatchObject({ pays: "US", devise: "CHF", langue: "en", fuseau: "America/New_York" });
    expect(corpsFiche(v, paie)).toBeNull();
    // Sans devise dans sa fiche : sa devise effective (celle que l'atelier lit) part telle quelle, jamais celle du pays.
    const avant = valeursDe("garage-essai", null, { devise: null }, "FR", "USD");
    expect(corpsFiche(avecPays(avant, "CH", new Set(), false), avant, false)).toEqual({ devise: "USD" });
  });

  it("le WhatsApp n'est que des chiffres ; l'e-mail, le site et l'identifiant sont vérifiés", () => {
    expect(chiffres("+41 79 123-45")).toBe("417912345");
    expect(validite({ ...v0, responsable_email: "pas-un-mail", site: "exemple" })).toMatchObject({ responsable_email: false, site: false, id: true });
    expect(validite({ ...v0, site: "javascript:alert(1)" }).site).toBe(false);
    expect(validite({ ...v0, site: "garage.ch/contact" }).site).toBe(true);
  });

  it("un site tapé sans http(s):// part en https://, comme l'atelier l'attend ; les autres restent tels quels", () => {
    expect(siteComplet(" garage.ch ")).toBe("https://garage.ch");
    expect(siteComplet("http://garage.ch")).toBe("http://garage.ch");
    expect(siteComplet("")).toBe("");
    expect(corpsFiche({ ...v0, site: "garage.ch" }, v0)).toEqual({ site: "https://garage.ch" });
    const v = { ...valeursNouvelles(["europe"]), id: "quai", entreprise: "Quai", site: "quai.fr" };
    expect(corpsCreation(v, "modele", "generaliste", null)).toMatchObject({ fiche: { site: "https://quai.fr" } });
    expect(estValide({ ...v0, id: "Majuscules" })).toBe(false);
    expect(estValide(v0)).toBe(true);
  });

  it("la fiche ne porte que ce qui a changé, un champ vidé devient null ; l'agent passe par une version", () => {
    const v = { ...v0, responsable_email: "", tva: " CHE-1 ", devise: "EUR" as const, prenom: "Léa", numero: "" };
    expect(modifies(v, v0).sort()).toEqual(["devise", "numero", "prenom", "responsable_email", "tva"]);
    expect(corpsFiche(v, v0)).toEqual({ responsable_email: null, tva: "CHE-1", devise: "EUR" });
    expect(changementsAgent(v, v0)).toEqual({ nom_agent: "Léa", whatsapp: null });
    expect(corpsFiche(v0, v0)).toBeNull();
    expect(changementsAgent(v0, v0)).toBeNull();
  });

  it("la devise d'une nouvelle entreprise part toujours dans sa fiche : celle du pays, ou celle choisie", () => {
    const v = { ...valeursNouvelles(["europe"]), id: "quai", entreprise: "Quai", pays: "FR", devise: "EUR" as const };
    expect(corpsCreation(v, "modele", "generaliste", null)).toMatchObject({ fiche: { devise: "EUR" } });
    expect(corpsCreation({ ...v, devise: "USD" }, "modele", "generaliste", null)).toMatchObject({ fiche: { devise: "USD" } });
  });

  it("la création part en une fois : le client, le prénom, la fiche remplie, le pays, le parrain", () => {
    const v = { ...valeursNouvelles(["suisse", "europe"]), id: "chalet", entreprise: "Chalet", prenom: "Nora", numero: "99", pays: "CH", parrain: "ABCD2345", ville: "Sion" };
    expect(corpsCreation(v, "modele", "generaliste", null)).toEqual({
      gabarit: "generaliste",
      client: { id: "chalet", entreprise: "Chalet", zone: "europe", numero_id: "99", langue: "fr", fuseau: "Europe/Zurich" },
      nom_agent: "Nora",
      fiche: { ville: "Sion", devise: "CHF" },
      pays: "CH",
      parrain: "ABCD2345",
    });
    expect(corpsCreation(v, "config", "", { id: "x", whatsapp: { jeton: "t" } })).toMatchObject({
      config: { id: "chalet", entreprise: "Chalet", nom_agent: "Nora", whatsapp: { jeton: "t", numero_id: "99" } },
    });
    expect(corpsCreation(v, "config", "", null)).toBeNull();
  });

  it("Recadrer : à 100 %, l'image couvre le rond de 280 px et le carré gardé est celui du milieu", () => {
    expect(marges(1000, 500, 1)).toEqual({ s0: 280 / 500, mx: 140, my: 0 });
    const a = cadre(1000, 500, 1, 0, 0);
    expect([a.sx, a.sy, a.cote].map((n) => Math.round(n))).toEqual([250, 0, 500]);
    // À 200 %, la moitié du côté ; l'image poussée de 70 px vers la droite montre ce qui est plus à gauche.
    const c = cadre(1000, 1000, 2, 70, 0);
    expect([c.sx, c.sy, c.cote].map((n) => Math.round(n))).toEqual([125, 250, 500]);
  });

  it("Recadrer : le déplacement reste dans l'image, le rond ne montre jamais de vide", () => {
    expect(borne(1000, 500, 1, 500, 40)).toEqual({ x: 140, y: 0 });
    expect(borne(500, 500, 3, -1000, 1000)).toEqual({ x: -280, y: 280 });
  });

  it("le pays se tape : le premier nom qui commence ainsi, sinon un autre nom ; le téléphone prend le drapeau de son indicatif", () => {
    const pays = [{ code: "FR", nom: "France" }, { code: "CH", nom: "Suisse" }, { code: "US", nom: "États-Unis" }, { code: "CA", nom: "Canada" }];
    expect(paysTape("fra", pays)).toEqual({ pays: pays[0], reste: "nce" });
    expect(paysTape("etat", pays)?.pays.code).toBe("US");
    expect(paysTape("usa", pays)).toEqual({ pays: pays[2], reste: "" });
    expect(paysTape("zz", pays)).toBeNull();
    expect(paysDuNumero("+41 27 966 12 10", "")).toBe("CH");
    expect(paysDuNumero("+1 514 555 0100", "CA")).toBe("CA");
    expect(paysDuNumero("+1 212 555 0100", "FR")).toBe("US");
    expect(paysDuNumero("027 966 12 10", "CH")).toBeNull();
  });
});

describe("l'onglet Moteur du journal", () => {
  const ligne = (x: Partial<LigneMoteur>): LigneMoteur => ({
    id: "base:1", quand: "2026-12-06T10:14:00.000Z", client: "garage", genre: "base", action: "geler", resultat: "ok", raison: null, qui: null,
    detail: null, texte: null, numero: null, ordre: null, ...x,
  });
  const noms = new Map([["garage", "Garage des Alpes"]]);

  it("l'adresse garde l'onglet, la pilule, Expiré et l'événement ouvert ; l'Équipe les ignore", () => {
    const p = lireParams({ vue: "moteur", quoi: "envois", res: ["expire", "refuse"], m: "envois:42", g: "3" });
    expect(p).toMatchObject({ vue: "moteur", quoi: "envois", res: ["expire", "refuse"], m: "envois:42", g: null });
    expect(lireParams(new URLSearchParams(adresseJournal(p).split("?")[1]))).toEqual(p);
    expect(lireParams({ quoi: "envois", res: ["expire"], m: "envois:42" })).toMatchObject({ vue: "equipe", quoi: null, res: [], m: null });
    expect(lireParams({ vue: "moteur", m: "pas un id", quoi: "autre" })).toMatchObject({ m: null, quoi: null });
    expect(adresseVue("moteur")).toBe("/admin/journal?vue=moteur");
    expect(adresseVue("equipe")).toBe("/admin/journal");
  });

  it("le titre, la précision et le badge d'une ligne", () => {
    expect(libelleMoteur(ligne({ genre: "envois", action: "envoi_refuse" }))).toBe(TA.envoiRefuse);
    expect(libelleMoteur(ligne({ genre: "installations", action: "remis", numero: 14 }))).toBe("Ordre 14");
    expect(libelleMoteur(ligne({ genre: "installations", action: "cle_enregistree" }))).toBe(TA.etatsPilotage.cle_enregistree);
    expect(libelleMoteur(ligne({ action: "restauration finie" }))).toBe("Restauration finie");
    expect(sousMoteur(ligne({ genre: "installations", action: "remis", numero: 14,
      ordre: { numero: 14, genre: "image", version: null, image: "0.3.0", depose: null, par: null, role: null, remis: null, etat: null, etat_le: null } }), noms))
      .toBe("Garage des Alpes, image 0.3.0, remis");
    expect(sousMoteur(ligne({ client: ":atelier" }), noms)).toBe(TA.lAtelier);
    expect(etatMoteur("ok")).toBeNull();
    expect(etatMoteur("expire")).toMatchObject({ texte: TA.expireCourt, icone: "sablier" });
  });

  it("le dossier : la cause d'un envoi comme la fiche, la vie d'un ordre et les champs séparés", () => {
    const envoi = ligne({ genre: "envois", action: "envoi_refuse", resultat: "refuse", raison: "Re-engagement message", detail: { code: "131047", message: "Re-engagement message" } });
    expect(causeEnvoi(envoi)).toEqual({ code: "131047", brut: "Re-engagement message" });
    expect(detailMoteur(envoi, new Map(), new Date())).toEqual([]);
    expect(causeEnvoi(ligne({}))).toBeNull();
    const ordre = ligne({ genre: "installations", action: "remis", numero: 9, detail: { essai: "réussi" },
      ordre: { numero: 9, genre: "config", version: 2, image: null, depose: "2026-12-06T09:00:00.000Z", par: "u1", role: null, remis: null, etat: null, etat_le: null } });
    const d = detailMoteur(ordre, new Map([["u1", "Julien"]]), new Date("2026-12-06T12:00:00.000Z"));
    expect(d.slice(0, 3)).toEqual([
      { cle: TA.ordre, valeur: "9" },
      { cle: TA.genresOrdre.config, valeur: "2" },
      { cle: TA.etatsPilotage.depose, valeur: "Aujourd'hui à 10:00, par Julien" },
    ]);
    expect(d).toHaveLength(4);
    expect(detailMoteur(ligne({ texte: "dégelée" }), new Map(), new Date())).toEqual([{ cle: TA.detail, valeur: "dégelée" }]);
  });
});
