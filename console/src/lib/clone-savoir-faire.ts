// Ce qu'un agent sait faire (docs/clone-agent/30-workflows-a-l-ecran.md) : la porte en donne la liste (GET /agents/:id/workflows), par
// des noms ; leurs mots sont ici, un titre à l'infinitif et une phrase. Le titre ouvre la demande posée dans la saisie, que le
// titulaire complète et envoie lui-même. Un nom sans mots ici n'est pas montré : un essai vérifie que chacun en a
// (tests/clone-savoir-faire.test.ts). Des fonctions pures, sans React.

import { objet } from "./clone-agents";

/** Un savoir-faire tel que l'écran le lit. `variable` : le prix est un plafond ; `manque` : ce qu'il faut connecter d'abord. */
export type SavoirFaire = { nom: string; titre: string; phrase: string; credits: number; variable: boolean; manque: string[] };

/** Titre, puis phrase. Aucune ne promet un envoi : ce qui part suit l'autonomie du titulaire. */
const MOTS: Record<string, readonly [string, string]> = {
  // Sans application à connecter
  "relance-facture": ["Relancer une facture impayée", "Retrouve vos échanges, écrit la relance et note un rappel dans votre agenda."],
  "fixer-rendez-vous": ["Fixer un rendez-vous", "Vérifie que le créneau est libre, le propose par e-mail et le réserve."],
  "preparer-rendez-vous": ["Préparer un rendez-vous", "Réunit vos échanges avec la personne dans une fiche que vous recevez par e-mail."],
  "rappel-rendez-vous": ["Rappeler les rendez-vous de demain", "Prépare un e-mail de rappel pour chaque personne, dix au plus."],
  "compte-rendu": ["Envoyer un compte rendu de réunion", "Le rédige d'après vos notes et prépare l'e-mail."],
  "accueil-salarie": ["Accueillir un nouveau salarié", "Écrit l'e-mail de bienvenue et vous envoie la liste de ce qu'il faut préparer."],
  "pieces-manquantes": ["Réclamer des pièces manquantes", "Compare votre liste aux e-mails reçus et réclame ce qui manque."],
  "decliner-contenu": ["Décliner un texte en plusieurs formats", "Écrit une version par format, sans rien ajouter au texte."],
  "rediger-annonces": ["Rédiger des annonces de recherche", "Quinze titres et quatre descriptions, aux longueurs demandées."],
  // Publicité
  "tableau-publicite-semaine": ["Résumer la publicité de la semaine", "Les résultats de vos campagnes sur sept jours, par e-mail."],
  "alerte-budget-publicite": ["Surveiller le budget publicitaire", "Vous signale les campagnes qui dépensent plus vite que prévu."],
  "termes-de-recherche": ["Relever les recherches qui coûtent sans rapporter", "Les termes payés depuis 30 jours sans conversion."],
  // Service client
  "repondre-ticket": ["Répondre à une demande du service client", "Lit les échanges et prépare la réponse."],
  "synthese-demandes": ["Résumer les demandes de la semaine", "Ce que vos clients ont demandé en sept jours, par e-mail."],
  "relancer-ticket": ["Relancer un client du service client", "Lit les échanges et prépare la relance."],
  "retours-vers-backlog": ["Transformer les retours clients en tâches", "Repère les thèmes qui reviennent et propose une tâche pour chacun."],
  "tickets-en-attente": ["Lister les demandes en attente", "Celles qui attendent votre équipe, par e-mail."],
  "noter-ticket": ["Ajouter une note interne à une demande", "Met vos points en forme et propose la note."],
  "ticket-depuis-mail": ["Créer une demande depuis un e-mail", "En tire le titre et la question, puis propose la demande."],
  // Réseaux sociaux
  "rediger-post": ["Rédiger une publication", "L'écrit d'après votre sujet et vous propose de la publier."],
  "resultats-publications": ["Résumer les résultats de vos publications", "Les chiffres du dernier mois, par e-mail."],
  // Relation client
  "repondre-prospect": ["Répondre à un prospect", "Propose sa fiche dans votre CRM et prépare la réponse."],
  "relancer-prospect": ["Relancer un prospect", "Lit sa fiche et vos échanges, prépare la relance et une tâche de suivi."],
  "revue-pipeline": ["Faire le point sur les affaires en cours", "Un résumé de vos affaires, par e-mail."],
  "fiche-avant-rendez-vous": ["Préparer une fiche client avant un rendez-vous", "Sa fiche, votre agenda et vos échanges, réunis dans un e-mail."],
  "suivi-apres-rendez-vous": ["Suivre les rendez-vous d'hier", "Prépare un e-mail de suivi par personne et une tâche à sept jours."],
  "noter-echange": ["Noter un échange sur une fiche client", "Résume vos derniers e-mails en une note, avec une tâche de suivi."],
  "creer-affaire": ["Créer une affaire depuis un e-mail", "En tire le titre et le montant, puis propose l'affaire."],
  "affaires-dormantes": ["Relancer les affaires qui dorment", "Repère celles qui n'ont pas bougé depuis 30 jours et propose une tâche."],
  "taches-du-jour": ["Lister vos tâches du jour", "Celles du jour et celles en retard, par e-mail."],
  "avancer-affaire": ["Faire avancer une affaire", "Propose sa nouvelle étape et une note."],
  "compte-rendu-visite": ["Noter le compte rendu d'une visite", "L'ajoute à l'affaire et propose une tâche de suivi."],
  "echeances-mandats": ["Suivre les échéances des mandats", "Propose une tâche pour chaque mandat qui arrive à son terme."],
  // Comptabilité
  "saisir-facture-fournisseur": ["Saisir une facture fournisseur", "Lit l'e-mail, en tire le montant, la date et le numéro, et propose la saisie."],
  "point-mensuel": ["Faire le point du mois", "Votre compte de résultat, mois par mois, résumé par e-mail."],
  "relancer-impaye": ["Relancer une facture en retard", "La retrouve dans votre comptabilité et prépare la relance."],
  "budget-reel": ["Comparer le budget au réel", "Calcule l'écart de chaque poste et vous l'envoie par e-mail."],
  "echeancier-fournisseurs": ["Lister les factures à payer", "Vos factures fournisseurs, rangées par échéance."],
  "point-creances": ["Faire le point des créances", "Vos factures clients impayées, rangées par ancienneté."],
  "cloture-mois": ["Résumer le bilan du mois dernier", "Votre bilan à la fin du mois, résumé par e-mail."],
  // Paiements
  "point-paiements": ["Lister les factures ouvertes", "Celles qui attendent un paiement, résumées par e-mail."],
  "repondre-litige": ["Répondre à un litige de paiement", "Réunit vos échanges et prépare les preuves, sans les soumettre."],
  "paiements-echoues": ["Traiter les paiements échoués", "Les résume et vous envoie un brouillon de relance par client."],
  "point-abonnements": ["Faire le point des abonnements", "Vos abonnements en cours, résumés par e-mail."],
  // Audience
  "tableau-visites-semaine": ["Résumer les visites de la semaine", "L'audience de votre site sur sept jours, par e-mail."],
  "point-acquisition": ["Voir d'où viennent vos visiteurs", "Vos visites sur 28 jours, par source."],
  // Campagnes d'e-mails
  "resultats-campagnes": ["Résumer les résultats de vos campagnes", "Les dernières campagnes d'e-mails, en un message."],
  "brouillon-campagne": ["Préparer une campagne d'e-mails", "Écrit l'objet et le texte, et propose le brouillon sans l'envoyer."],
  "ajouter-abonne": ["Ajouter un abonné depuis un e-mail", "En tire son nom et propose de l'ajouter à votre liste."],
  // Gestion de projet
  "point-avancement": ["Faire le point d'avancement", "Les tâches de votre projet, résumées par e-mail."],
  "taches-compte-rendu": ["Créer les tâches d'un compte rendu", "Les tire du texte et propose chacune."],
  "ordre-du-jour": ["Préparer un ordre du jour", "D'après vos tâches et votre agenda, par e-mail."],
  "creer-tache": ["Créer une tâche", "La propose dans votre outil, avec son échéance."],
  "taches-en-retard": ["Lister les tâches en retard", "Celles dont l'échéance est passée, par e-mail."],
  "tache-depuis-mail": ["Créer les tâches d'un e-mail", "Les tire du message, dix au plus, et propose chacune."],
  // Messagerie d'équipe
  "resume-canaux": ["Résumer les messages d'hier", "Ce qui s'est dit dans votre messagerie d'équipe, par e-mail."],
  // Documents
  "compte-rendu-document": ["Écrire un compte rendu dans vos documents", "Le rédige d'après vos notes et propose la page."],
  "resume-page": ["Résumer une page", "Lit la page que vous indiquez et vous envoie l'essentiel."],
  "rediger-document": ["Rédiger un document", "L'écrit d'après votre demande et propose de le créer."],
  "retrouver-document": ["Retrouver un document", "Cherche dans vos documents et résume ce qu'il trouve."],
  "completer-page": ["Compléter une page", "Écrit la suite et propose de l'ajouter à la fin."],
  // Référencement
  "rapport-positions": ["Suivre vos positions sur Google", "Les recherches qui mènent à votre site, sur un mois."],
  "pages-a-retravailler": ["Trouver les pages à retravailler", "Celles qui s'affichent souvent mais que l'on ouvre peu."],
  // Enquêtes
  "synthese-enquete": ["Résumer les réponses d'une enquête", "Regroupe les réponses par thème, les urgentes d'abord."],
  // Recrutement
  "candidatures-poste": ["Faire le point sur les candidatures d'un poste", "Par étape, sans note ni classement."],
  "relancer-candidat": ["Relancer un candidat", "Prépare l'e-mail, puis propose de le noter sur sa fiche."],
  "postes-ouverts": ["Lister les postes ouverts", "Vos recrutements en cours, par e-mail."],
  "fiche-avant-entretien": ["Préparer un entretien", "La fiche du candidat, votre agenda et vos échanges, réunis dans un e-mail."],
  "candidat-depuis-mail": ["Ajouter un candidat depuis un e-mail", "En tire son nom et propose sa fiche."],
  // Boutique
  "retour-commande": ["Répondre à une demande de retour", "Retrouve la commande et prépare la réponse au client."],
  "point-ventes": ["Résumer les ventes de la semaine", "Le rapport de votre boutique, par e-mail."],
  "ruptures-stock": ["Lister les ruptures de stock", "Les produits épuisés, par e-mail."],
  // Développement
  "trier-ticket": ["Trier un ticket de développement", "Son type, sa gravité et ce qu'il manque pour le reproduire."],
  "commenter-ticket": ["Commenter un ticket de développement", "Écrit le commentaire et vous propose de le publier."],
  "resume-pr": ["Résumer une demande de fusion", "Ce qu'elle change, son état et sa taille."],
  // Signature
  "preparer-signature": ["Préparer un document à signer", "Le crée en brouillon depuis votre modèle, sans l'envoyer."],
  "envoyer-a-signer": ["Envoyer un document à signer", "Écrit le message et propose l'envoi."],
  "relancer-signature": ["Relancer une signature", "Propose un rappel à ceux qui n'ont pas encore signé."],
  // Site
  "rediger-article": ["Rédiger un article", "L'écrit et propose le brouillon sur votre site, sans le publier."],
  "creer-page": ["Créer une page de votre site", "L'écrit et propose le brouillon, sans la publier."],
  // Tables
  "ajouter-ligne": ["Ajouter une ligne à un tableau", "Propose la ligne avec vos valeurs."],
  "rapport-table": ["Faire le rapport d'un tableau", "Lit ses cent premières lignes et les résume."],
  "echeances-table": ["Suivre les échéances d'un tableau", "Les dates qui approchent, par e-mail."],
  "calendrier-editorial": ["Remplir un calendrier éditorial", "Tire les publications de votre texte et propose une ligne pour chacune."],
  "chercher-ligne": ["Chercher dans un tableau", "Lit les lignes qui correspondent et les résume."],
  "mettre-a-jour-ligne": ["Mettre à jour une ligne", "Propose le changement avec vos valeurs."],
  // Temps, avis
  "temps-a-facturer": ["Calculer le temps à facturer", "Le temps passé par client sur sept jours."],
  "avis-a-traiter": ["Répondre aux avis en attente", "Un brouillon de réponse pour chaque avis, par e-mail."],
};

/** L'application à connecter, par famille : « Il faut connecter… ». */
const FAMILLES: Record<string, string> = {
  comptabilite: "votre comptabilité",
  facturation_paiement: "votre outil de paiement",
  crm: "votre CRM",
  gestion_projet: "votre gestion de projet",
  documents_notes: "vos documents",
  tableurs_bases: "vos tableaux",
  messagerie_equipe: "votre messagerie d'équipe",
  emailing: "votre outil de campagnes",
  reseaux_sociaux: "votre réseau social",
  publicite: "votre régie publicitaire",
  analytique: "votre mesure d'audience",
  referencement: "votre outil de référencement",
  support_client: "votre service client",
  developpement: "votre outil de développement",
  ecommerce: "votre boutique en ligne",
  rh_recrutement: "votre outil de recrutement",
  signature_contrats: "votre outil de signature",
  formulaires_enquetes: "votre outil de formulaires",
  site_web: "votre site",
  suivi_temps: "votre suivi du temps",
  avis_clients: "votre fiche d'établissement",
};

export const TSF = {
  titre: "Ce qu'il sait faire",
  credits: (n: number, plafond: boolean) => `${plafond ? "jusqu'à " : ""}${n}\u00A0crédit${n > 1 ? "s" : ""}`,
  aConnecter: (n: number) => `Avec une application à connecter (${n})`,
  connecter: (quoi: string) => `À connecter\u00A0: ${quoi}`,
  prix: "Le prix comprend votre demande. Rien ne part sans votre accord, sauf ce que vous avez autorisé.",
  demander: (titre: string, prix: string) => `${titre}, ${prix}. Écrire la demande`,
  brouillon: "Votre message en cours est resté dans la saisie. Envoyez-le ou effacez-le, puis choisissez de nouveau.",
  lancement: (titre: string, n: number) => `${titre}, lancement ${n}`,
  chargement: "Chargement",
  souci: "La liste ne s'affiche pas.",
  reessayer: "Réessayer",
};

export const motsDe = (nom: string): { titre: string; phrase: string } | null => (Object.hasOwn(MOTS, nom) ? { titre: MOTS[nom][0], phrase: MOTS[nom][1] } : null);
export const familleEnMots = (f: string): string | null => (Object.hasOwn(FAMILLES, f) ? FAMILLES[f] : null);

/** Le début de la demande posée dans la saisie : le titre, que le titulaire complète. */
export const demandeDe = (titre: string) => `${titre}\u00A0: `;
/** Une demande posée et laissée telle quelle : une autre peut la remplacer sans rien perdre. */
export const demandeIntacte = (t: string) => Object.values(MOTS).some(([titre]) => t.trim() === demandeDe(titre).trim());
/** L'écran que vise une demande (lib/clone-cible.ts) : la conversation de cet agent. */
export const ecranDemande = (agent: number) => `demande-${agent}`;

/** La liste rendue par la porte, champ par champ : un nom inconnu, un prix ou une famille illisible sont écartés. Les prêts d'abord. */
export function savoirFaireDe(v: unknown): SavoirFaire[] {
  if (!Array.isArray(v)) return [];
  const vus = new Set<string>();
  const l: SavoirFaire[] = [];
  for (const x of v.slice(0, 200)) {
    const o = objet(x);
    if (!o || typeof o.nom !== "string" || vus.has(o.nom)) continue;
    const mots = motsDe(o.nom);
    if (!mots || !Number.isInteger(o.credits) || (o.credits as number) < 1 || (o.credits as number) > 1000 || !Array.isArray(o.manque)) continue;
    const manque = o.manque.map((f) => (typeof f === "string" ? familleEnMots(f) : null));
    if (manque.some((f) => f === null)) continue;
    vus.add(o.nom);
    l.push({ nom: o.nom, ...mots, credits: o.credits as number, variable: o.variable === true, manque: manque as string[] });
  }
  return [...l.filter((x) => !x.manque.length), ...l.filter((x) => x.manque.length)];
}
