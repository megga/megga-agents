import { describe, expect, it } from "vitest";
import type { EtatAlerte, RegleAlerte } from "@/lib/admin/atelier";
import { dateMotDePasse, descriptionRegle, doubleDe, etatRegle, genreDestination, genresDe, idLibre, ilYa, nomDestination, reglesVers } from "@/lib/admin/reglages-vue";
import { TA } from "@/lib/admin/textes";

// Les Réglages et le dossier d'un client tels que l'écran les dit (lot D5) : le temps écoulé, une règle d'alerte en mots et
// son état (un mot de couleur, jamais un point), les destinations, la double authentification, la date du mot de passe.

const MAINTENANT = new Date("2026-11-27T12:00:00Z");
const MESURES = {
  taux_echec: { libelle: "Tours en échec", unite: "%" },
  silencieux: { libelle: "Agent silencieux, sans relevé depuis 40 minutes", unite: "oui ou non" },
  cout: { libelle: "Coût des modèles et de la voix", unite: "devise" },
};
const regle = (r: Partial<RegleAlerte> = {}): RegleAlerte => ({ id: "echecs", nom: "Tours en échec", mesure: "taux_echec", comparaison: ">", alerte: 10,
  avertissement: null, fenetre_jours: 1, sans_donnees: "ok", clients: [], destinations: [], rappel_heures: 0, en_pause: false, ...r });
const etat = (regle: string, e: EtatAlerte["etat"], client = "garage-essai"): EtatAlerte => ({ regle, client, etat: e, depuis: 0, valeur: null, envoye_le: null });

describe("le temps écoulé", () => {
  it("à l'instant, en minutes, en heures, en jours ; au-delà d'un mois, son jour ; illisible, le tiret", () => {
    const il = (ms: number) => ilYa(new Date(MAINTENANT.getTime() - ms).toISOString(), MAINTENANT);
    expect(il(20_000)).toBe(TA.aLInstant);
    expect(il(5 * 60_000)).toBe(TA.ilYaMinutes(5));
    expect(il(2 * 3600_000 + 59 * 60_000)).toBe(TA.ilYaHeures(2));
    expect(il(86_400_000)).toBe(TA.ilYaJours(1));
    expect(il(6 * 86_400_000)).toBe(TA.ilYaJours(6));
    expect(il(40 * 86_400_000)).toBe(TA.leJour("18.10.2026"));
    expect(ilYa(MAINTENANT.getTime() / 1000 - 240, MAINTENANT)).toBe(TA.ilYaMinutes(4)); // secondes de l'atelier
    expect(ilYa(new Date(MAINTENANT.getTime() - 3600_000), MAINTENANT)).toBe(TA.ilYaHeures(1)); // une date de Postgres
    expect(ilYa("pas une date", MAINTENANT)).toBe(TA.inconnu);
  });

  it("la date du mot de passe : choisi à l'inscription, ou changé depuis", () => {
    expect(dateMotDePasse("2026-09-02T08:00:00.000Z", "2026-09-02T08:00:00.200Z")).toBe(TA.motDePasseChoisiLe("02.09.2026"));
    expect(dateMotDePasse("2026-09-02T08:00:00.000Z", "2026-11-25T09:00:00.000Z")).toBe(TA.motDePasseChangeLe("25.11.2026"));
    expect(dateMotDePasse("?", "?")).toBe("");
  });
});

describe("une règle d'alerte en mots", () => {
  it("la mesure et son seuil, l'avertissement, la fenêtre de plus d'un jour, le rappel", () => {
    expect(descriptionRegle(regle(), MESURES, null)).toBe(`Tours en échec ${TA.comparaisons[">"]} 10 %`);
    expect(descriptionRegle(regle({ comparaison: ">=", alerte: 10, avertissement: 5, fenetre_jours: 2, rappel_heures: 12 }), MESURES, null)).toBe(
      [`Tours en échec ${TA.comparaisons[">="]} 10 %`, TA.avertissementA("5 %"), TA.surJours(2), TA.rappelToutes(12)].join(", "));
    // oui ou non : le libellé seul ; la devise des tarifs pour un coût ; une mesure inconnue garde son nom
    expect(descriptionRegle(regle({ mesure: "silencieux", alerte: 1, rappel_heures: 4 }), MESURES, null)).toBe(`${MESURES.silencieux.libelle}, ${TA.rappelToutes(4)}`);
    expect(descriptionRegle(regle({ mesure: "cout", alerte: 200 }), MESURES, "CHF")).toBe(`${MESURES.cout.libelle} ${TA.comparaisons[">"]} 200 CHF`);
    expect(descriptionRegle(regle({ mesure: "nouvelle", alerte: 3 }), MESURES, null)).toBe(`nouvelle ${TA.comparaisons[">"]} 3`);
  });

  it("son état : le pire de ses clients, en pause d'abord ; un mot de couleur", () => {
    expect(etatRegle(regle(), [])).toEqual({ texte: TA.etatsAlerte.ok, classe: "text-ok", ton: "bon" });
    expect(etatRegle(regle(), [etat("echecs", "ok"), etat("echecs", "avertissement", "b"), etat("autre", "alerte")])).toEqual({ texte: TA.etatsAlerte.avertissement, classe: "text-warn", ton: "souci" });
    expect(etatRegle(regle(), [etat("echecs", "sans_donnees"), etat("echecs", "alerte", "b")])).toEqual({ texte: TA.etatsAlerte.alerte, classe: "text-rouge", ton: "panne" });
    expect(etatRegle(regle({ en_pause: true }), [etat("echecs", "alerte")])).toEqual({ texte: TA.enPause, classe: "text-faint", ton: "silence" });
  });
});

describe("les destinations", () => {
  const d = (id: string, genre: "courriel" | "slack" | "web", adresse = "x") => ({ id, genre, adresse });
  it("le genre et l'adresse ; les règles qui y envoient ; les genres de la liste, chacun une fois", () => {
    expect(nomDestination(d("courriel", "courriel", "alertes@megga.ai"))).toBe(TA.genreEtAdresse("E-mail", "alertes@megga.ai"));
    expect(genreDestination(d("slack", "slack", "https://hooks.slack.com/…cret"))).toBe("Slack");
    const regles = [regle({ id: "a", nom: "A", destinations: ["courriel"] }), regle({ id: "b", nom: "B", destinations: ["courriel", "slack"] })];
    expect(reglesVers("courriel", regles)).toBe(TA.toutesLesRegles);
    expect(reglesVers("slack", regles)).toBe("B");
    expect(reglesVers("web", regles)).toBe(TA.aucuneRegle);
    expect(genresDe([d("a", "courriel"), d("b", "slack"), d("c", "web"), d("d", "courriel")])).toBe("E-mail, Slack, adresse web");
    expect(genresDe([d("b", "slack"), d("a", "courriel")])).toBe("Slack, e-mail");
    expect(genresDe([])).toBe(TA.sansDestination);
  });

  it("un identifiant libre, tiré du genre ou de la mesure", () => {
    expect(idLibre("courriel", [])).toBe("courriel");
    expect(idLibre("courriel", ["courriel", "courriel-2"])).toBe("courriel-3");
    expect(idLibre("taux_echec", [])).toBe("taux-echec");
  });
});

describe("la double authentification d'un compte", () => {
  it("par application, par clé d'accès, les deux, ou aucune", () => {
    expect(doubleDe({ cle: false, code: true })).toBe(TA.doubleParApplication);
    // Une clé d'accès seule n'est pas une double authentification : le mot de passe seul ouvre encore le compte.
    expect(doubleDe({ cle: true, code: false })).toBe("sans double authentification, avec une clé d'accès");
    expect(doubleDe({ cle: true, code: true })).toBe("double authentification par application, avec une clé d'accès");
    expect(doubleDe({ cle: false, code: false })).toBe(TA.sansDoubleAuthentification);
  });
});
