// Un exemple par e-mail (les valeurs de la maquette v55, les dates écrites comme la toile) : les essais du gabarit et
// l'aperçu (outils/apercu-courriels.mjs) les rendent ; courriels-textes.json dit ce que chacun doit afficher.
// Seul un import de type : Node le retire, le fichier se lit sans compilation.
import type { DonneesCourriel } from "../commun/courriels";

const APP = "https://app.megga.ai";
const ACTIVITE = `${APP}/clone/securite/activite`;
const ABONNEMENT = `${APP}/clone/abonnement`;
const CREDITS = `${APP}/clone/credits`;
const PARRAINAGE = `${APP}/clone/parrainage`;
const MOMENT = { date: "1er décembre 2026", heure: "22:41" };
const VISA = { marque: "Visa", fin: "4242" };

export const EXEMPLES: DonneesCourriel[] = [
  { id: "c-inscription", code: "482913" },
  { id: "c-oubli", code: "731058" },
  { id: "c-adresse", code: "219664", sansMotDePasse: false },
  { id: "c-nouvelle", code: "905377" },
  { id: "c-preuve", code: "648120", sansMotDePasse: false },
  { id: "c-equipe", code: "377402" },
  { id: "s-connexion", appareil: "Safari sur Mac", ville: "Lausanne", ...MOMENT, lien: ACTIVITE },
  { id: "s-modif", geste: "Double authentification activée", appareil: "Chrome sur Windows", ville: "Genève", ...MOMENT, lien: ACTIVITE },
  { id: "s-pasmoi", appareil: "Safari sur Mac", ...MOMENT, lien: `${APP}/clone/securite` },
  { id: "s-mdp", ...MOMENT },
  { id: "s-adresse", adresse: "j•••@exemple.ch", ...MOMENT },
  { id: "s-nouvelle", ...MOMENT, lien: APP },
  {
    id: "reponse",
    agent: { prenom: "Nilo", couleur: "#2F6FDE" },
    message: "J'ai trouvé trois créneaux pour le rendez-vous avec Hélène : mardi à 10 h, mercredi à 14 h ou jeudi à 9 h. Lequel je lui propose ?",
    lien: `${APP}/clone`,
  },
  {
    id: "valider",
    agent: { prenom: "Brio", couleur: "#F08A24" },
    action: "Envoyer une facture",
    lignes: [["À", "Atelier Morel"], ["Facture", "F-2026-114"], ["Montant", "1 280 CHF"]],
    lien: `${APP}/clone/a-valider`,
  },
  { id: "a-refus", agent: { prenom: "Nilo", mascotte: "Nilo" }, montant: "199 CHF", date: "1er décembre", datePause: "15 décembre", lien: ABONNEMENT },
  { id: "a-pause", agent: { prenom: "Nilo", mascotte: "Nilo" }, montant: "199 CHF", date: "1er décembre", lien: ABONNEMENT },
  { id: "a-essai", offre: "Plus", rythme: "mois", date: "4 décembre", prix: "199 CHF", jours: 3, lien: ABONNEMENT },
  { id: "a-renouvellement", offre: "Pro", rythme: "an", date: "31 décembre 2026", prix: "9 900 CHF", jours: 30, lien: ABONNEMENT },
  { id: "a-plafond", agent: { prenom: "Nilo", mascotte: "Nilo" }, plafond: "300 CHF", fin: "1er janvier", lien: ABONNEMENT },
  { id: "a-usage", agent: { prenom: "Nilo", mascotte: "Nilo" }, montant: "42 CHF", date: "1er décembre 2026", lien: ABONNEMENT },
  { id: "a-epuises", agent: { prenom: "Nilo", mascotte: "Nilo" }, fin: "1er janvier", lien: CREDITS },
  { id: "a-reste", reste: 1200, total: 6000, lien: CREDITS },
  { id: "a-veille", agent: { prenom: "Nilo", mascotte: "Nilo" }, date: "15 novembre 2027", lien: ABONNEMENT },
  { id: "a-effacement", date: "15 novembre 2027", lien: `${APP}/clone` },
  { id: "p-inscrit", credits: 100, lien: PARRAINAGE },
  { id: "p-filleul", credits: 100, lien: `${APP}/clone`, lienParrainer: PARRAINAGE },
  { id: "p-parrain", credits: 100, recompenses: 3, plafond: 10, lien: CREDITS },
  { id: "p-plafond", plafond: 10, lien: PARRAINAGE },
  { id: "e-inscrit", conversations: 200, lien: APP },
  { id: "e-filleul", conversations: 200, code: "MEGGA-4F2K", lien: APP },
  { id: "e-parrain", conversations: 200, recompenses: 6, plafond: 10, lien: APP },
  { id: "e-plafond", plafond: 10, lien: APP },
  {
    id: "i-regle",
    etat: "Alerte",
    regle: "Coût du jour",
    entreprise: "Atelier Morel",
    mesure: "Coût",
    valeur: "84 CHF",
    seuil: "Plus de 50 CHF",
    periode: "Le jour en cours",
    apercu: "Coût 84 CHF, seuil plus de 50 CHF, jour en cours",
    lien: "https://console.megga.ai/alertes",
  },
  {
    id: "i-relais",
    lignes: [["Recopie", "12 minutes de retard, 21 h 40 UTC"], ["Sauvegarde", "Celle de 21 h n'est pas arrivée"]],
    apercu: "Recopie : 12 minutes de retard. Sauvegarde de 21 h manquante",
    lien: "https://console.megga.ai/atelier/base",
  },
  { id: "n-bienvenue", prenom: "Julie", agent: { prenom: "Nilo", mascotte: "Nilo" }, finEssai: "15 décembre", lien: `${APP}/clone` },
  { id: "n-achat", credits: 2000, montant: "60 CHF", date: "1er décembre 2026", carte: VISA, lien: CREDITS, lienRecu: `${CREDITS}/recus` },
  { id: "n-offerts", credits: 500, lien: `${APP}/clone` },
  { id: "n-remboursement", montant: "199 CHF", date: "1er décembre 2026", carte: VISA, lien: ABONNEMENT },
  { id: "n-suppression", ...MOMENT },
  { id: "n-suppression-clone", ...MOMENT },
];
