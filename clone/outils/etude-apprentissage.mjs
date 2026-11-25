// L'étude du learning score (docs/clone-agent/20-learning.md) : six profils de titulaires simulés jour après jour pendant
// un an, avec le calcul même de l'instance (commun/apprentissage.ts). Rien n'est lu ni écrit ailleurs.
//
//   node outils/etude-apprentissage.mjs           le tableau en Markdown
//   node outils/etude-apprentissage.mjs --json    les courbes jour par jour

import { calculer, RIEN } from "../commun/apprentissage.ts";


/** Ce que l'accueil apprend le premier jour (docs/clone-agent/03) : quelques faits, personnes, une règle, deux missions. */
const accueil = (a) => ({ ...a, faitsConfirmes: 8, personnesConfirmees: 3, regles: 1, missions: 2 });

/** L'ingestion de Gmail et de l'agenda (C3) : 12 mois d'envoyés, 6 mois d'agenda, lus en un jour ou deux. */
const ingestion = (a) => ({
  ...a,
  styles: a.styles + 3,
  exemples: a.exemples + 12,
  decisions: a.decisions + 15,
  decisionsSures: a.decisionsSures + 5,
  faitsDeduits: a.faitsDeduits + 25,
  personnesDeduites: a.personnesDeduites + 40,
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
        if (j % 7 === 3) {
          a.exemples += 1;
          a.decisions += 2;
          a.faitsDeduits += 0.5;
          a.personnesDeduites += 0.6;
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

function simuler(profil) {
  let a = accueil({ ...RIEN });
  const e = { faites: 0, habitudes: 0 };
  let jours = 0;
  let dernier = null;
  const courbe = [];
  for (let j = 0; j <= 365; j++) {
    if (j > 0 && profil.jour(j, a, e)) {
      jours++;
      dernier = j;
    }
    courbe.push({ jour: j, ...calculer(a, { joursApprentissage: jours, joursSansApprendre: dernier === null ? null : j - dernier }) });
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
