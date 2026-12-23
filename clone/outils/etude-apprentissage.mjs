// L'étude du learning score (docs/clone-agent/20-learning.md) : six profils de titulaires simulés jour après jour pendant
// un an, avec le calcul même de l'instance (commun/apprentissage.ts). Rien n'est lu ni écrit ailleurs. Comme l'instance
// (src/titulaire/apprentissage.ts, acquis), la fidélité ne lit que les 30 jours qui finissent à la dernière mesure de son
// genre, et seul compte ce que le clone peut servir dans ses réponses : ni fait déduit, ni décision vue moins de trois fois.
//
//   node outils/etude-apprentissage.mjs           le tableau en Markdown
//   node outils/etude-apprentissage.mjs --json    les courbes jour par jour

import { calculer, RIEN } from "../commun/apprentissage.ts";


/** Ce que l'accueil apprend le premier jour (docs/clone-agent/03) : quelques faits, personnes, une règle, deux missions. */
const accueil = (a) => ({ ...a, faitsConfirmes: 8, personnesConfirmees: 3, regles: 1, missions: 2 });

/**
 * L'ingestion de Gmail et de l'agenda (C3) : 12 mois d'envoyés, 6 mois d'agenda, lus en un jour ou deux. Des 15 décisions
 * lues, 8 vues trois fois au moins (hypothèse), dont 5 sûres ; les personnes déduites, 20 au plus comptent (le dossier n'en
 * nomme pas plus), à 0,7 de certitude en moyenne (hypothèse).
 */
const ingestion = (a) => ({
  ...a,
  styles: a.styles + 3,
  exemples: a.exemples + 12,
  decisions: a.decisions + 8,
  decisionsSures: a.decisionsSures + 5,
  personnesDeduites: Math.min(14, a.personnesDeduites + 40),
  evenements: a.evenements + 250,
});

/**
 * Une séance de questions : cinq réponses, réparties sur les quatre dimensions que les questions nourrissent. La banque se
 * renouvelle (src/titulaire/banque.ts) : elle ne s'épuise pas. Une réponse compte comme un jour d'apprentissage, mode
 * Learning allumé ou non.
 */
function seance(a, faites) {
  const n = 5;
  for (let i = 0; i < n; i++) {
    const k = (faites + i) % 4;
    if (k === 0) a.exemples++;
    else if (k === 1) {
      a.decisions++;
      a.decisionsSures++;
    } else if (k === 2) a.faitsConfirmes++;
    else a.habitudes++;
  }
  return n;
}

/**
 * Un profil : ce qu'il fait chaque jour (jour, acquis, état) ; rend true si ce jour compte comme un jour d'apprentissage.
 * Les rythmes sont des hypothèses, à recaler sur les vrais titulaires (relevé : apprentissage_jours, apprentissage_score).
 */
const PROFILS = {
  decouverte: {
    nom: "Découverte : l'accueil, jamais le mode Learning",
    jour: () => false,
  },
  questions: {
    nom: "Questions seules : une séance par jour ouvré, mode Learning éteint, sans compte branché",
    jour: (j, a, e) => {
      const semaine = j % 7;
      if (semaine === 0 || semaine === 6) return false;
      e.faites += seance(a, e.faites);
      return true;
    },
  },
  occasionnel: {
    nom: "Occasionnel : une séance par semaine, mode éteint, sans compte branché",
    jour: (j, a, e) => {
      if (j % 7 !== 1) return false;
      e.faites += seance(a, e.faites);
      return true;
    },
  },
  regulier: {
    nom: "Régulier : Gmail et agenda, comptes en direct, trois séances par semaine, le jeu toutes les deux semaines",
    jour: (j, a, e) => {
      if (j === 1) Object.assign(a, ingestion(a));
      const semaine = j % 7;
      // Les comptes en direct : chaque jour ouvré, ses mails envoyés lus au fil de l'eau.
      const ouvre = semaine >= 1 && semaine <= 5;
      if (ouvre) {
        a.evenements += 1;
        // Une décision de plus vue trois fois chaque semaine (hypothèse) ; les personnes déduites, bornées comme au dossier.
        if (j % 7 === 3) {
          a.exemples += 1;
          a.decisions += 1;
          a.personnesDeduites = Math.min(14, a.personnesDeduites + 0.6);
        }
      }
      if ([1, 3, 5].includes(semaine)) e.faites += seance(a, e.faites);
      // Dix propositions par semaine ; la part validée sans retouche monte de 40 % à 85 % en trois mois.
      if (ouvre) {
        a.validations += 2;
        a.sansRetouche += 2 * Math.min(0.85, 0.4 + (0.45 * j) / 90);
      }
      if (j % 14 === 6) {
        a.jeuTours += 5;
        a.jeuTrompes += Math.min(2.4, 0.8 + (1.6 * j) / 180);
      }
      // Quelques réponses à confirmer, chaque semaine.
      if (semaine === 6) {
        a.personnesConfirmees += 0.5;
        a.faitsConfirmes += 0.5;
      }
      return ouvre;
    },
  },
  assidu: {
    nom: "Assidu : tout le régulier, plus l'observation de l'écran, chaque jour, le jeu chaque semaine",
    jour: (j, a, e) => {
      PROFILS.regulier.jour(j, a, e);
      if (j % 7 !== 0) {
        a.validations += 3;
        a.sansRetouche += 3 * Math.min(0.9, 0.45 + (0.45 * j) / 90);
      }
      // Une habitude nouvelle tous les trois jours, jusqu'à une trentaine.
      if (j % 3 === 0 && e.habitudes < 30) {
        a.habitudes++;
        e.habitudes++;
      }
      if (j % 7 === 2) {
        a.jeuTours += 5;
        a.jeuTrompes += Math.min(2.5, 1 + (1.5 * j) / 120);
      }
      return j % 7 !== 0;
    },
  },
  pause: {
    nom: "Régulier qui éteint le mode Learning au 90e jour",
    jour: (j, a, e) => (j <= 90 ? PROFILS.regulier.jour(j, a, e) : false),
  },
};

const JOURS = [0, 1, 7, 14, 30, 60, 90, 120, 180, 365];
/**
 * La fidélité sur 30 jours (src/titulaire/apprentissage.ts, FIDELITE_JOURS) : les profils cumulent, l'étude lit la fenêtre.
 * Chaque compte a sa mesure, les propositions ou le jeu : sa fenêtre finit au dernier jour où cette mesure a bougé.
 */
const FENETRE = 30;
const FIDELITE = { validations: "validations", sansRetouche: "validations", jeuTours: "jeuTours", jeuTrompes: "jeuTours" };

function simuler(profil) {
  let a = accueil({ ...RIEN });
  const e = { faites: 0, habitudes: 0 };
  let jours = 0;
  let dernier = null;
  const courbe = [];
  const cumuls = [];
  for (let j = 0; j <= 365; j++) {
    if (j > 0 && profil.jour(j, a, e)) {
      jours++;
      dernier = j;
    }
    cumuls.push(Object.fromEntries(Object.keys(FIDELITE).map((k) => [k, a[k]])));
    const vu = { ...a };
    for (const [k, g] of Object.entries(FIDELITE)) {
      // Le dernier jour où la mesure a bougé : le premier où son cumul a déjà sa valeur d'aujourd'hui.
      const fin = cumuls.findIndex((c) => c[g] === a[g]);
      vu[k] = a[k] - (fin >= FENETRE ? cumuls[fin - FENETRE][k] : 0);
    }
    courbe.push({ jour: j, ...calculer(vu, { joursApprentissage: jours, joursSansApprendre: dernier === null ? null : j - dernier }) });
  }
  return courbe;
}

const resultats = Object.fromEntries(Object.entries(PROFILS).map(([k, p]) => [k, simuler(p)]));

if (process.argv.includes("--json")) {
  console.log(JSON.stringify(resultats));
} else {
  console.log(`| Profil | ${JOURS.map((j) => `J${j}`).join(" | ")} |`);
  console.log(`|---|${JOURS.map(() => "---:").join("|")}|`);
  for (const [k, courbe] of Object.entries(resultats))
    console.log(`| ${PROFILS[k].nom} | ${JOURS.map((j) => `${courbe[j].score.toFixed(1).replace(".", ",")}`).join(" | ")} |`);
  console.log();
  for (const k of ["regulier", "assidu"]) {
    const fin = resultats[k][365];
    console.log(`${k}, J365 : ${Object.entries(fin.dimensions).map(([d, v]) => `${d} ${v} %`).join(", ")}, maturité ${fin.maturite} %`);
  }
  const p = resultats.pause;
  console.log(`pause : brut J365 ${p[365].brut}, érosion ${p[365].erosion} points`);
}
