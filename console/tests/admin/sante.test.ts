import { describe, expect, it } from "vitest";
import { filtrerLignes } from "@/app/admin/(espace)/_vue/tout-voir";
import { traceCourbe } from "@/app/admin/(espace)/_vue/pieces-vue";
import { initiales, teinte } from "@/app/admin/(espace)/sante/ecran";
import type { AlertesEnvoyees, ClientAtelier } from "@/lib/admin/atelier";
import type { ClientReleve, Releves } from "@/lib/admin/releves";
import { briqueOuverte, briques, instantCourt, santeAtelier, santeEntreprises, santeSauvegardes } from "@/lib/admin/sante";
import { duree, TV } from "@/lib/admin/textes-vue";
import { acces } from "./aides";

// Santé (toile, Sante.dc.html) en fonctions pures : les points des entreprises d'après le relevé du jour et l'état des
// alertes envoyées, l'atelier, les sauvegardes de la base de la console, l'ordre des briques ; et les petites pièces de la Vue
// d'ensemble (la courbe, la recherche de « Tout voir »).

// Le 6 décembre 2026 à 14:30 à Zurich (13:30 UTC).
const MAINTENANT = Date.UTC(2026, 11, 6, 13, 30);
/** Les durées s'écrivent avec une espace insécable entre le nombre et l'unité (textes-vue.ts, duree). */
const ins = (t: string) => t.replace(/(\d) /g, "$1\u00a0");
const a = (h: number, m: number, jour = 6) => Date.UTC(2026, 11, jour, h - 1, m) / 1000; // une heure de Zurich, en secondes

const client = (id: string, autres: Partial<ClientReleve> = {}): ClientReleve => ({
  id, entreprise: `Entreprise ${id}`, zone: "europe", actif: true, version_en_service: 3, ecart: false, releve_le: a(14, 25), silencieux: false,
  etat: null, jours: {}, totaux: { tours: 10, tours_api: 0, tours_en_echec: 0, secours: 0, cout: 0, sans_tarif: [] },
  ...autres,
});
const releve = (clients: ClientReleve[]): Releves => ({ depuis: "2026-12-06", periode_jours: 1, devise: "USD", clients });
const atelier = (id: string, autres: Partial<ClientAtelier> = {}): ClientAtelier => ({
  id, nom_agent: null, entreprise: `Entreprise ${id}`, version_en_service: 3, derniere_version: 3, gere_par_megga: true, annuaire: { version: 3 }, ...autres,
});

const R = releve([
  client("hotel", { etat: { pannes_en_cours: [{ quoi: "conteneur", quand: a(14, 5) * 1000 }, { quoi: "conteneur", quand: a(14, 20) * 1000 }] } }),
  client("vertigo", { silencieux: true, releve_le: a(13, 44) }),
  client("cabinet"),
  client("parti", { actif: false, silencieux: true }),
]);
const ALERTES: AlertesEnvoyees = {
  mesures: { reponses_lentes: { libelle: "Réponses lentes", unite: "" } },
  fenetre_max: 30,
  proposees: false,
  regles: [{ id: "lentes", nom: "Réponses lentes", mesure: "reponses_lentes", comparaison: ">=", alerte: 6, avertissement: 3, fenetre_jours: 1,
    sans_donnees: "ok", clients: [], destinations: ["slack"], rappel_heures: 2, en_pause: false }],
  destinations: [{ id: "slack", genre: "slack", adresse: "https://hooks.slack.com/…cret" }],
  etats: [
    { regle: "lentes", client: "cabinet", etat: "avertissement", depuis: a(12, 40), valeur: 4, envoye_le: a(12, 40) },
    { regle: "lentes", client: "hotel", etat: "ok", depuis: a(9, 0), valeur: 0, envoye_le: null },
  ],
};

describe("l'heure de Zurich, comme la toile", () => {
  it("l'heure le jour même, « Hier » la veille, la date au-delà", () => {
    expect(instantCourt(a(14, 5), MAINTENANT)).toBe("14:05");
    expect(instantCourt(a(16, 40, 5), MAINTENANT)).toBe(TV.hier);
    expect(instantCourt(a(16, 40, 5), MAINTENANT, true)).toBe(`${TV.hier} 16:40`);
    expect(instantCourt(a(9, 0, 3), MAINTENANT, true)).toBe("03.12 09:00");
  });

  it("une durée en minutes et secondes", () => {
    expect([duree(12), duree(260), duree(2760), duree(3900)]).toEqual(["12 s", "4 min 20 s", "46 min", "1 h 5 min"].map(ins));
  });
});

describe("les points des entreprises", () => {
  const tout = acces({ superadmin: true });
  const s = santeEntreprises(tout, { releve: R, clients: null, alertes: ALERTES, maintenant: MAINTENANT });

  it("en service : les clients actifs du relevé ; les points, le pire d'abord", () => {
    expect(s.enService).toBe(3);
    expect(s.points.map((p) => [p.nom, p.gravite])).toEqual([["Entreprise hotel", "panne"], ["Entreprise vertigo", "silence"], ["Entreprise cabinet", "souci"]]);
  });

  it("une panne : depuis la plus ancienne panne en cours, et le lien vers le dossier", () => {
    const p = s.points[0];
    expect([p.cause, p.quoi, p.lien, p.regle]).toEqual([
      `${TV.pannesDuConteneur} depuis 14:05`, TV.pannesEnCours(2), { href: "/admin/entreprises/hotel", texte: TV.ouvrirDossier }, null,
    ]);
  });

  it("un silence : depuis le dernier relevé", () => {
    expect([s.points[1].cause, s.points[1].quoi]).toEqual([`${TV.aucunReleve} depuis 13:44`, TV.aucunReleveDepuis(ins("46 min"))]);
  });

  it("une règle franchie : son seuil, ses envois, le rappel, l'alerte à venir, le message « Rétabli »", () => {
    const p = s.points[2];
    expect(p.cause).toBe("Réponses lentes depuis 12:40");
    expect(p.quoi).toBe(TV.detailRegle("Réponses lentes", "4", ">= 3"));
    expect(p.fait).toEqual([{ quand: "12:40", texte: TV.regleFranchie }, { quand: "12:40", texte: TV.envoye(true, ["sur Slack"]) }]);
    expect(p.ensuite).toEqual([
      { quand: "14:40", texte: TV.rappelSiRien },
      { quand: TV.aSeuil("6"), texte: TV.avertissementDevientAlerte },
      { quand: TV.auRetour, texte: TV.messageRetabli },
    ]);
    expect(p.regle).toEqual({ id: "lentes", nom: "Réponses lentes", enPause: false });
  });

  it("une règle en pause : ni rappel ni message « Rétabli »", () => {
    const pause = { ...ALERTES, regles: ALERTES.regles.map((r) => ({ ...r, en_pause: true })) };
    const p = santeEntreprises(tout, { releve: R, clients: null, alertes: pause, maintenant: MAINTENANT }).points[2];
    expect(p.ensuite).toEqual([{ quand: TV.aSeuil("6"), texte: TV.avertissementDevientAlerte }]);
    expect(p.regle?.enPause).toBe(true);
  });

  it("plusieurs règles franchies : la fiche suit celle qui mesure la cause du relevé ; « nombre » sans unité", () => {
    const base = ALERTES.regles[0];
    const deux: AlertesEnvoyees = {
      ...ALERTES,
      mesures: { taux_echec: { libelle: "Tours en échec", unite: "%" }, pannes_en_cours: { libelle: "Pannes du conteneur en cours", unite: "nombre" } },
      regles: [
        { ...base, id: "echecs", nom: "Tours en échec", mesure: "taux_echec", comparaison: ">", alerte: 10, avertissement: null, destinations: [] },
        { ...base, id: "pannes", nom: "Panne du conteneur", mesure: "pannes_en_cours", alerte: 1, avertissement: null, destinations: [] },
      ],
      etats: [
        { regle: "echecs", client: "hotel", etat: "alerte", depuis: a(14, 0), valeur: 11.1, envoye_le: null },
        { regle: "pannes", client: "hotel", etat: "alerte", depuis: a(14, 6), valeur: 2, envoye_le: null },
      ],
    };
    const p = santeEntreprises(tout, { releve: R, clients: null, alertes: deux, maintenant: MAINTENANT }).points[0];
    expect(p.regle?.id).toBe("pannes");
    expect(p.quoi).toBe(TV.detailRegle("Pannes du conteneur en cours", "2", ">= 1"));
    // sans destination : pas de rappel
    expect(p.ensuite.some((e) => e.texte === TV.rappelSiRien)).toBe(false);
  });

  it("un membre limité à un client ne voit que lui, alertes comprises", () => {
    const limite = acces({ externe: true, droits: ["clients.voir"], perimetre: ["cabinet"] });
    const v = santeEntreprises(limite, { releve: R, clients: null, alertes: ALERTES, maintenant: MAINTENANT });
    expect([v.enService, v.points.map((p) => p.nom)]).toEqual([1, ["Entreprise cabinet"]]);
  });

  it("un client en service que le relevé ne porte pas : un écart de version ; une installation silencieuse", () => {
    const v = santeEntreprises(tout, {
      releve: releve([client("cabinet")]),
      clients: [atelier("cabinet"), atelier("absent", { annuaire: null }), atelier("chez-lui", { installation: { silencieuse: true } }), atelier("eteint", { version_en_service: null })],
      alertes: null,
      maintenant: MAINTENANT,
    });
    expect(v.enService).toBe(3);
    expect(v.points.map((p) => [p.nom, p.gravite, p.cause])).toEqual([
      ["Entreprise chez-lui", "silence", expect.any(String)],
      ["Entreprise absent", "ecart", TV.ecartVersions(null, 3)],
    ]);
  });
});

describe("l'atelier, les sauvegardes, les briques", () => {
  it("l'atelier : rien s'il répond ; sinon en panne, le Journal pour qui le voit", () => {
    expect(santeAtelier(true, true)).toEqual([]);
    expect(santeAtelier(false, true)[0]).toMatchObject({ gravite: "panne", cause: TV.neRepondPlus, lien: { href: "/admin/journal" } });
    expect(santeAtelier(false, false)[0].lien).toBeNull();
  });

  it("les sauvegardes : rien sous le seuil ; au-delà un souci ; illisible, un souci aussi", () => {
    expect(santeSauvegardes({ ecart_s: 0.4 }, 10, MAINTENANT)).toEqual([]);
    expect(santeSauvegardes({ ecart_s: 260 }, 10, MAINTENANT)[0]).toMatchObject({
      gravite: "souci", cause: TV.recopieEnRetard(ins("4 min 20 s")), quoi: TV.ecartRecopie(ins("4 min 20 s"), ins("10 s")), fait: [{ quand: "14:30", texte: TV.ecartReleve }],
    });
    expect(santeSauvegardes({ erreur: "socket" }, 10, MAINTENANT)[0]).toMatchObject({ gravite: "souci", cause: TV.recopieIllisible });
    expect(santeSauvegardes({ ecart_s: null }, 10, MAINTENANT)[0].cause).toBe(TV.recopieIllisible);
  });

  it("dans l'ordre de la toile ; la plus mal en point s'ouvre, sinon la première", () => {
    const s = santeEntreprises(acces({ superadmin: true }), { releve: R, clients: null, alertes: null, maintenant: MAINTENANT });
    const l = briques({ sauvegardes: [], entreprises: s.points, atelier: [] });
    expect(l.map((b) => [b.nom, b.gravite, b.points.length])).toEqual([["atelier", null, 0], ["entreprises", "panne", 2], ["sauvegardes", null, 0]]);
    expect(briqueOuverte(l)).toBe("entreprises");
    expect(briqueOuverte(briques({ atelier: [], sauvegardes: [] }))).toBe("atelier");
    expect(briqueOuverte([])).toBeNull();
  });
});

describe("les pièces des écrans", () => {
  it("les initiales et la couleur d'un nom, comme la toile", () => {
    expect([initiales("Hôtel du Lac"), initiales("m.rossi@exemple.it"), initiales("Atelier"), initiales("")]).toEqual(["HL", "MR", "AT", "?"]);
    expect(teinte("Atelier")).toBe(teinte("Atelier"));
    expect(teinte("Atelier")).toMatch(/^var\(--/);
  });

  it("la courbe tient dans sa boîte, le plus bas en bas ; rien sous deux points", () => {
    expect(traceCourbe([1, 3])).toBe("M0.0,31.0 L100.0,7.0");
    expect(traceCourbe([2, 2, 2])).toBe("M0.0,31.0 L50.0,31.0 L100.0,31.0");
    expect(traceCourbe([5])).toBe("");
  });

  it("« Tout voir » cherche sans les accents ni les majuscules", () => {
    const l = [{ nom: "Suisse", nombre: "3" }, { nom: "Émirats arabes unis", nombre: "1" }];
    expect(filtrerLignes(l, "emi").map((x) => x.nom)).toEqual(["Émirats arabes unis"]);
    expect(filtrerLignes(l, "  ")).toHaveLength(2);
    expect(filtrerLignes(l, "zz")).toEqual([]);
  });
});
