# 29. Le plan : 80 workflows, 100 à 120 applications

Plan du 13.12.2026, à relire par Julien avant tout code. Rien n'est écrit ni déployé avant son accord.

Il est tiré de cinq études du même jour, en lecture seule, sur `main` (e5754bc3) : quatre par groupe de familles, avec les définitions des spécialistes, et une sur le coût mesuré d'un ajout dans l'historique du dépôt. Chaque constat de code cité ici a été relu dans le fichier. Ce qui reste supposé est dit supposé.

## 1. Le point de départ, compté

| | Aujourd'hui | Cible |
|---|---|---|
| Workflows partagés | 44, plus un propre au comptable | 80 à 86, et une réserve de 16 |
| Spécialistes avec un workflow | 194 sur 283 | environ 235 ; 47 restent des conseillers |
| Spécialistes avec un workflow offert aux agents | 87 | à recompter après le bloc R |
| Gestes | 41, sur 19 familles | environ 70, sur 21 familles ; 90 sur 24 avec la réserve |
| Applications qui portent un geste | 20 | 100 à 120 |
| Gestes portés par une seule application | 37 sur 41 | aucun |

Les deux voies de connexion sont fermées en production (leurs deux interrupteurs sont à `ferme` dans `clone/wrangler.jsonc`). Aucun geste n'a encore tourné pour un vrai titulaire, et W11, W12 et W13 sont déployés sans un seul appel réel.

## 2. Ce que les études ont trouvé

Cinq constats commandent l'ordre du plan.

**L'application est écrite en dur dans 23 workflows.** Leur graphe pose `application` comme une constante, et le chargement refuse toute autre source (`clone/commun/workflows.ts:506`). Seuls les quatre workflows du CRM la laissent choisir au lancement (`choixAuLancement`, ligne 250). Brancher Brevo sur les gestes de l'e-mailing ne change donc rien : `resultats-campagnes` appelle toujours Mailchimp.

**La donnée fait 6 à 10 % d'un lot.** W11 a pris 38 fichiers et 5 574 lignes pour deux applications, Pipedrive 28 fichiers et 2 524 lignes, avec trois à quatre relectures chacun. Le reste est du code de sas écrit pour une application, et ses essais. Treize tables fermées vivent dans `clone/commun/gestes.ts` (lignes 67 à 982), une entrée par application. Pipedrive a dû retoucher les essais de six lots antérieurs, parce qu'ils figent des listes.

**Rien ne surveille les outils du fournisseur de connexions.** La garde des gestes (`clone/outils/garde-gestes.mjs`) se lance à la main, hors de la CI. W13 a existé parce que l'outil de W12 était déprécié : `ajouter-ligne` échouait toujours et aucun essai ne le voyait.

**Les rattachements sont incomplets.** `relancer-prospect` sert 2 spécialistes sur les 26 du CRM, `point-avancement` 3 sur les 78 de la gestion de projet, `retour-commande` un seul. `sales-outreach` n'a ni `repondre-prospect` ni `relancer-prospect`, son métier même. Douze spécialistes techniques ont été oubliés par W9. Corriger cela est de la donnée seule.

**Trois règles du sas ferment des workflows utiles**, et le plan ne les desserre pas : un contenu lu ne remplit jamais un identifiant, il ne décide jamais d'une condition, et une seconde lecture chez un tiers est proposée au titulaire. « Lister puis détailler », « chercher puis écrire » restent donc des workflows où le titulaire tape l'identifiant. La voie A de 26.7 (une lecture sûre après une autre) appartient à Thomas ; ce plan n'en dépend pas, et y gagnera si elle passe.

## 3. Ce qui ne bouge pas

- Le sas, le plancher (payer, signer, supprimer) et la preuve d'identité.
- Un workflow est de la donnée, écrite et relue par MEGGA. Un workflow par famille, jamais par application.
- Le moteur unique en TypeScript : rien de neuf dans le noyau Python.
- Le dépôt est public : ni le nom du fournisseur de connexions, ni un résultat d'essai de sécurité.
- Les textes visibles restent ceux de Julien. Les noms des workflows et leurs descriptions passent par lui à la fin de chaque vague.
- Les décisions de W1 à W13 tiennent, sauf deux que ce plan rouvre : « une application par famille » (W3) et « Shopify, doublon de WooCommerce » (W10).

## 4. Les lots

Chaque lot a sa branche, sa PR, une relecture du code à l'aveugle, et une relecture de sécurité dès qu'il touche le sas. Les heures sont des heures de sessions de Claude, estimées d'après les lots mesurés ; elles ne comptent ni la CI ni les validations de Julien.

### Bloc S, le socle (avant toute application nouvelle)

| Lot | Contenu | Heures |
|---|---|---|
| S1 | L'application choisie au lancement pour les 23 workflows qui la portent en dur, sur le modèle des quatre du CRM. Une seule application branchée dans la famille : elle est prise sans rien demander. Deux : le titulaire la nomme. | 5 à 7 |
| S2 | Les treize tables fermées de `gestes.ts` passent en donnée, à côté de `_gestes.json`. Le code garde un jeu fermé de genres (forme, coupe, filtre, lecture déclarée) et les vérifications au chargement. Les formes d'identifiants deviennent génériques (`entier`, `uuid`, `slug`, préfixe et longueur), paramétrées dans la correspondance. Aucune règle n'est desserrée : relecture de sécurité obligatoire. | 10 à 14 |
| S3 | Les essais qui figent une liste deviennent des invariants sur chaque entrée (neuf fichiers relevés). Les faux outils de `clone/test/faux-modeles.js` (2 856 lignes) sont remplacés par le schéma vivant de chaque outil épinglé, enregistré dans un fichier par application. | 6 à 8 |
| S4 | `_partages.json` (122 Ko, un seul fichier) découpé en un fichier par famille, chargés par une liste générée. Des sessions parallèles ne se heurtent plus. | 2 à 3 |
| S5 | La garde des gestes en tâche planifiée et avant `deployer-clone.yml`. Un contrôle en CI que `specialistes.json` suit `_familles.yaml`. | 2 à 3 |
| S6 | Une liste d'applications « en essai » : ouvertes aux seuls titulaires d'essai pendant que la voie est ouverte aux autres. Aujourd'hui `APPLICATIONS_FERMEES` vaut pour tous. | 2 à 3 |
| S7 | Le script de relevé : sur un compte d'essai, il appelle chaque outil d'une application et enregistre la réponse anonymisée comme jeu d'essai. Il sert à tous les lots A. | 3 à 4 |
| S8 | Mesurer le démarrage à froid du Worker des applications à clé (11,5 Mo bruts aujourd'hui), puis décider des Workers par lot de 12 à 15 intégrations. Ce qu'une famille de plus touche (dix endroits) se déduit de `FAMILLES`. | 3 à 5 |

S1 passe en premier. S2, S3 et S4 se suivent dans cet ordre, parce qu'ils touchent les mêmes fichiers. S5 à S8 sont indépendants.

### Bloc N, les neuf applications déjà intégrées (pour la bêta)

Brevo, MailerLite, Klaviyo, Close, folk, Clockify, DeepL, Invoice Ninja, Odoo : intégrées par clé, sans aucun geste. Après S1 seulement.

| Application | Gestes existants à porter | Point d'attention |
|---|---|---|
| Brevo, MailerLite, Klaviyo | `emailing__rapports_campagnes`, `emailing__brouillon_campagne` | les actions de liste retenues par le plancher ; les actions « both » hors des outils (doc 27) |
| Close, folk | les quatre du CRM ; `affaires` incertain pour folk | même relecture que Pipedrive |
| Invoice Ninja | `facturation_paiement__factures_ouvertes` | lecture à déclarer (`LECTURES_DECLAREES_CLE`) |
| Odoo | les trois de la comptabilité, par ses actions génériques | une clé retirée n'est pas effacée (doc 27) |
| Clockify | aucun existant : attend la famille `suivi_temps` (vague W17) | rapports retenus par le plancher |
| DeepL | aucun : un outil de traduction, pas une famille | reste hors des gestes |

Sept applications reçoivent des gestes, deux attendent. Les noms d'actions se lisent dans les paquets déjà installés, sans compte ; la forme des réponses demande un compte d'essai par application. 12 à 18 heures.

### Bloc R, les rattachements (donnée seule)

Rattacher les workflows existants aux spécialistes qui auraient dû les avoir : les douze techniques oubliés par W9, les métiers de la vente, du support, de la finance, du produit et de la publicité relevés par l'étude (liste en annexe B). Environ 120 rattachements, aucun code. À faire tout de suite, sans attendre le socle. 2 à 3 heures, relues par Julien parce qu'elles décident de ce que chaque agent propose.

### Bloc E, les 44 existants enrichis

Des entrées facultatives et des variantes, dans les limites du format : `relancer-impaye` (la facture jointe, un niveau de relance, un rappel dans l'agenda), `repondre-prospect` (une branche qui crée l'affaire), `rediger-post` et `brouillon-campagne` (éléments, ton, langue), `rapport-positions` (période calculée), `taches-compte-rendu` (échéance, vingt tâches au lieu de dix), `compte-rendu` (copie dans un canal), `fixer-rendez-vous` (une réunion en visio), `accueil-salarie` (une tâche par étape). Après S1. 6 à 9 heures.

### Bloc G, Google par l'adresse

Docs, Sheets et Drive sont sortis parce que leur identifiant de 44 signes est pris pour un secret. La piste : le titulaire donne l'adresse du fichier, jamais l'identifiant nu. Le détecteur retire déjà les adresses avant de chercher un jeton (`clone/commun/secrets.ts:361`), et le pont laisse déjà passer un lien de forme fermée tapé par le titulaire (`liensDonnes`, écrit pour Search Console). Il faut une forme fermée « adresse d'un fichier Google », l'extraction de l'identifiant dans le relais après le sas, et une coupe par outil qui retire l'identifiant répété dans la réponse.

Le parcours n'est pas prouvé de bout en bout. Le lot commence par une étude écrite et une relecture de sécurité ; le code ne suit que si elle tient. Il croise le détecteur de secrets que la boucle de Thomas déplace (G2 de son plan) : à faire après sa fusion. 8 à 12 heures. C'est le lot qui rapporte le plus : Sheets et Docs sont dans presque toutes les petites entreprises.

### Bloc A, les applications, par vagues

Chaque vague porte des gestes existants vers dix à quinze applications, par le relevé de S7. Une application dont le relevé montre une connexion impossible sort de la vague et se note en annexe A.

| Vague | Applications | Voie |
|---|---|---|
| A1, gestion de projet et notes | Trello, Asana, ClickUp, Jira, monday, Microsoft Planner, Confluence, OneNote, Coda | bouton, sauf Coda |
| A2, ventes | Salesforce, Zoho CRM, Attio, Capsule, Dynamics 365, Zoho Books, FreshBooks, Square, Zoho Invoice | bouton |
| A3, support et équipe | Intercom, Zoho Desk, Gorgias, Freshdesk, Help Scout, Microsoft Teams, Discord, Webex | bouton, sauf Freshdesk et Help Scout |
| A4, marketing | Facebook, Instagram, YouTube, Pinterest, Reddit, Google Business Profile, Meta Ads, TikTok Ads, Kit, Omnisend, ActiveCampaign | bouton, sauf ActiveCampaign |
| A5, commerce et signature | Shopify, BigCommerce, Zoho Inventory, Gumroad, BoldSign, Zoho Sign, Chargebee, Mollie | les deux |
| A6, développement et RH | GitLab, Bitbucket, Sentry, PagerDuty, Workable, Lever, Ashby, BambooHR | les deux |
| A7, sites, formulaires, mesure | Ghost, Contentful, Drupal, Jotform, Fillout, Tally, Matomo, Plausible, PostHog, Mixpanel | clé surtout |
| A8, Google et Microsoft | Docs, Sheets, Drive (après G), Excel, Word, OneDrive, SharePoint, Dropbox, Box | bouton |
| A9, rendez-vous, design, temps | Calendly, Cal.com, Zoom, Microsoft Bookings, Figma, Canva, Miro, Harvest, Toggl | bouton surtout |

Cela fait 81 applications nouvelles, plus les 20 branchées et les 7 du bloc N : 108 candidates, dont une trentaine par paquet à clé. Le mode de connexion de ces paquets reste à vérifier, et une partie tombera (OAuth seul, connexion absente) : c'est arrivé à Pipedrive, Xero et DocuSign. Les trente applications de l'annexe A comblent cette perte et mènent la cible entre 100 et 120.

Chaque vague : 10 à 15 heures après le socle. Facebook attend la correction du numéro de page pris pour un numéro de sécurité sociale (W7), Instagram et Pinterest le dépôt d'une image, qui n'existe pas (une pièce ne part que dans un mail).

### Bloc W, les workflows nouveaux

42 workflows en six vagues, pour arriver à 86. Chacun est décrit en annexe C avec ses étapes, ses gestes et ses spécialistes.

| Vague | Workflows | Gestes nouveaux | Heures |
|---|---|---|---|
| W14, les métiers, sans geste nouveau | rappel-rendez-vous, suivi-apres-rendez-vous, pieces-manquantes, echeances-table, ordre-du-jour, retours-vers-backlog, budget-reel, decliner-contenu, rediger-annonces, calendrier-editorial | 0 | 8 à 11 |
| W15, le bureau | creer-tache, tache-depuis-mail, taches-en-retard, retrouver-document, completer-page, chercher-ligne, mettre-a-jour-ligne | 4 | 9 à 12 |
| W16, les ventes | noter-echange, creer-affaire, affaires-dormantes, taches-du-jour, avancer-affaire | 4 | 8 à 10 |
| W17, la finance | echeancier-fournisseurs, point-creances, cloture-mois, paiements-echoues, point-abonnements, temps-a-facturer | 6 | 10 à 13 |
| W18, le support et le recrutement | tickets-en-attente, noter-ticket, ticket-depuis-mail, historique-client, postes-ouverts, fiche-avant-entretien, candidat-depuis-mail | 7 | 10 à 13 |
| W19, le marketing | ajouter-abonne, resultats-publications, termes-de-recherche, point-acquisition, pages-a-retravailler, creer-page, avis-a-traiter | 7 | 10 à 13 |

W14 ne demande aucun geste nouveau : elle peut partir dès S1, avant toutes les autres, et sert les métiers de secteur (juridique, immobilier, santé, hôtellerie, prêt, éducation) que les 44 couvrent le moins.

La réserve, au-delà de 86 : le commerce et la signature (suivi-commande, commandes-a-expedier, reassort, signatures-en-attente), l'équipe et les fichiers (reservations-semaine, proposer-creneaux, reunion-visio, retrouver-fichier, dossier-client, resume-canal, annoncer-equipe, retours-maquette), le développement (point-depot, creer-ticket, notes-de-version, erreurs-semaine). Seize workflows, qui mènent à 102.

### L'ordre

1. R, tout de suite, puis S1.
2. N (la bêta), W14 et E, en parallèle : ils ne touchent pas les mêmes fichiers une fois S4 fait ; avant S4, l'un après l'autre.
3. S2 à S8.
4. Les vagues A et W, deux sessions à la fois au plus, une vague A avec la vague W de la même famille.
5. G, après la fusion du G2 de Thomas, puis A8.

Avec la boucle de Thomas, deux croisements seulement : le détecteur de secrets (son G2, notre bloc G) et le filtre des données personnelles (son G1 ; le masquage des nombres de sept chiffres, annexe D, y touche). Tout le reste de ce plan vit dans `atelier/gabarits/catalogue/`, `clone/commun/gestes.ts`, `clone/commun/workflows.ts` et `clone/applications/`, hors de ses tâches.

### Le total

Socle 33 à 47 heures, N 12 à 18, R et E 8 à 12, G 8 à 12, neuf vagues A 90 à 135, six vagues W 55 à 72 : 206 à 296 heures de sessions. À deux sessions de front, six à neuf semaines de calendrier. La bêta n'attend que R, S1 et N : 19 à 28 heures.

## 5. Ce qui reste dehors

- Sans aucune voie de connexion aujourd'hui : Sage, PayPal, Xero, DocuSign, Webflow, Semrush, Ahrefs, TikTok, X, Microsoft Ads, Amplitude, Wix, Squarespace, Google Chat, kDrive, Nextcloud. Ils sortent de `_familles.yaml` ou y restent marqués « sans voie ».
- Les logiciels suisses et européens sans intégration libre : bexio (paquet à vérifier), Personio, Factorial, PayFit, Lucca, Recruitee, Teamtailor. Chacun demande une intégration écrite par MEGGA, comme Pipedrive (2 524 lignes). Décision 5.
- Les 36 spécialistes sans famille (jeu vidéo, sciences humaines, réalité étendue) et les 11 des plateformes chinoises : des conseillers, sans workflow.
- Tout ce que le plancher retient : payer un fournisseur, rembourser, signer, fusionner, supprimer. Envoyer une campagne en masse, programmer une publication, répondre à un avis ou à un commentaire lu.
- Le rapprochement bancaire : il relève de 26.7.

## 6. Les décisions pour Julien

1. La cible : 86 workflows d'abord, la réserve de 16 ensuite, ou les 102 d'un trait.
2. Deux familles nouvelles : `suivi_temps` (Clockify, Harvest, Toggl) pour `temps-a-facturer`, et `avis_clients` (Google Business Profile) pour `avis-a-traiter`. Une troisième, les transcriptions de réunions (Fathom, Gong), peut suivre plus tard.
3. Shopify rouvert, par jeton d'administration, à côté de WooCommerce.
4. Le bloc G : l'étude de Google par l'adresse, avec sa relecture de sécurité.
5. Les intégrations maison pour la Suisse et l'Europe : lesquelles, parmi bexio, Personio, Factorial et PayFit, valent le coût d'un Pipedrive chacune.
6. Les comptes d'essai : un par application, créés par Julien. Sans eux, la forme réelle des réponses reste inconnue, et le plan repose sur des schémas jamais confrontés à un vrai appel.
7. L'ouverture des deux voies en `essai` pour nos comptes. La voie à bouton attend l'offre payante du fournisseur avec l'option sans conservation (26.0, décision du 08.12.2026).
8. Les lectures que le plancher retient chez les applications à clé (`list_posts` de WordPress, les rapports de Clockify, les listes de Brevo) : les déclarer une à une, ou les laisser proposées.

## Annexe A. Les applications de remplacement

Présentes dans la liste des applications à connexion gérée, hors des vagues : Basecamp, Wrike, Todoist, Zoho Bigin, Moneybird, FreeAgent, Mural, Zeplin, Timely, Google Meet, Pinterest Ads, Reddit Ads, Eventbrite, Productboard. Par paquet à clé, connexion à vérifier : Smartsheet, Baserow, NocoDB, Slite, Mattermost, Acuity, Crisp, Front, Freshservice, Serpstat, SignRequest, eSignatures, Vercel, Mailjet, Constant Contact, Formbricks.

## Annexe B. Les rattachements du bloc R

- `trier-ticket`, `commenter-ticket`, `resume-pr` : les douze techniques oubliés, plus `project-management-jira-workflow-steward` et `specialized-developer-advocate`.
- `repondre-prospect`, `relancer-prospect` : `sales-outreach`, `real-estate-buyer-seller`, `legal-client-intake`, `loan-officer-assistant`, et les autres métiers de la vente du CRM.
- `revue-pipeline` : `sales-coach`. `fiche-avant-rendez-vous` : `sales-deal-strategist`. `rediger-document` : `sales-proposal-strategist`.
- Les trois workflows de ticket : `healthcare-customer-service`, `hospitality-guest-services`, `retail-customer-returns`, `engineering-it-service-manager`. `synthese-demandes` : `support-support-responder`.
- `saisir-facture-fournisseur` : `finance-bookkeeper-controller`. `relancer-impaye`, `point-paiements` : `legal-billing-time-tracking`, `medical-billing-coding-specialist`. `point-mensuel` : `finance-tax-strategist`.
- `tableau-publicite-semaine`, `alerte-budget-publicite` : `paid-media-search-query-analyst`, `paid-media-tracking-specialist`.
- `resume-page`, `rediger-document` : `product-manager`, `project-manager-senior`, `engineering-technical-writer`, `marketing-content-creator`, `hr-onboarding`, `corporate-training-designer`, `specialized-chief-of-staff`, `resume-tailor`, `testing-workflow-optimizer`.
- `point-avancement` : `product-manager`, `product-sprint-prioritizer`, `project-management-studio-producer`, `project-management-jira-workflow-steward`, `specialized-chief-of-staff`.
- `resultats-campagnes` : `sales-outreach`, `customer-success-manager`. `synthese-enquete` : `legal-client-intake`. `taches-compte-rendu` : `design-ui-designer`, `design-ui-finish-gate-reviewer`.

## Annexe C. Les 42 workflows

« T » : lancé par le titulaire. « A » : offert aux agents. Les gestes en italique sont nouveaux.

| Vague | Nom | Étapes | Gestes | Qui |
|---|---|---|---|---|
| W14 | rappel-rendez-vous | agenda de demain, un rappel proposé par rendez-vous, sans le motif | outils du clone, boucle | T |
| W14 | suivi-apres-rendez-vous | agenda d'hier, mail de suivi proposé, tâche | `crm__creer_tache` | T |
| W14 | pieces-manquantes | liste attendue donnée, recherche des mails, relance proposée | outils du clone | A |
| W14 | echeances-table | lire la table, tirer les échéances proches, mail | `tableurs_bases__lire_table` | T |
| W14 | ordre-du-jour | agenda, tâches et dernière page, ordre du jour | `gestion_projet__tickets`, `documents_notes__lire_page` | T |
| W14 | retours-vers-backlog | tickets et enquête, thèmes, une tâche proposée par thème | `support_client__demandes_semaine`, `formulaires_enquetes__reponses`, `gestion_projet__creer_tache` | T |
| W14 | budget-reel | compte de résultat et table du budget, écarts calculés, mail | `comptabilite__compte_resultat`, `tableurs_bases__lire_table` | T |
| W14 | decliner-contenu | texte donné, variantes par format, mail | aucun | A |
| W14 | rediger-annonces | titres de 30 signes et descriptions de 90, par extraction bornée | aucun | A |
| W14 | calendrier-editorial | liste de posts extraite, une ligne par post | `tableurs_bases__ajouter_ligne` | A |
| W15 | creer-tache | tâche proposée, échéance calculée | `gestion_projet__creer_tache` | A |
| W15 | tache-depuis-mail | mail lu, extraction, jusqu'à dix tâches | `gestion_projet__creer_tache` | A |
| W15 | taches-en-retard | lecture, résumé, mail | *gestion_projet__taches_en_retard* | T |
| W15 | retrouver-document | recherche, résumé, mail | `documents_notes__chercher`, enfin sur de vraies applications | T |
| W15 | completer-page | rédaction, ajout proposé | *documents_notes__completer_page* | A |
| W15 | chercher-ligne | lecture, résumé, mail | *tableurs_bases__chercher_ligne* | T |
| W15 | mettre-a-jour-ligne | écriture proposée, huit cellules au plus | *tableurs_bases__modifier_ligne* | A |
| W16 | noter-echange | mails cherchés, note proposée, tâche de suivi | *crm__noter_contact*, `crm__creer_tache` | A |
| W16 | creer-affaire | mail lu, titre et montant extraits, affaire proposée | *crm__creer_affaire* | A |
| W16 | affaires-dormantes | lecture, extraction, une tâche proposée par affaire | `crm__affaires`, `crm__creer_tache` | T |
| W16 | taches-du-jour | lecture, mail | *crm__taches_ouvertes* | T |
| W16 | avancer-affaire | étape proposée, puis une note | *crm__modifier_etape*, *crm__noter_contact* | A |
| W17 | echeancier-fournisseurs | factures à payer par échéance, mail ; aucun paiement | *comptabilite__factures_a_payer* | T |
| W17 | point-creances | créances par ancienneté, mail | *comptabilite__creances_agees* | T |
| W17 | cloture-mois | quatre lectures, une note, mail | *comptabilite__bilan* et trois existants | T |
| W17 | paiements-echoues | lecture, une relance proposée par client | *facturation_paiement__paiements_echoues* | T |
| W17 | point-abonnements | lecture, résumé, mail | *facturation_paiement__abonnements* | T |
| W17 | temps-a-facturer | temps de la semaine par client, mail | *suivi_temps__entrees_semaine* | T |
| W18 | tickets-en-attente | lecture, résumé, mail ; rien si vide | *support_client__tickets_en_attente* | T |
| W18 | noter-ticket | ticket lu, note interne proposée | *support_client__noter_ticket* | T |
| W18 | ticket-depuis-mail | mail lu, extraction, ticket proposé | *support_client__creer_ticket* | A |
| W18 | historique-client | tickets, fiche du CRM et mails, fiche au titulaire | *support_client__tickets_client*, `crm__chercher_contact` | T |
| W18 | postes-ouverts | postes et candidatures par étape, mail | *rh_recrutement__postes_ouverts* | T |
| W18 | fiche-avant-entretien | candidat, agenda et mails, fiche | *rh_recrutement__lire_candidat* | T |
| W18 | candidat-depuis-mail | mail lu, extraction, fiche proposée | *rh_recrutement__creer_candidat* | A |
| W19 | ajouter-abonne | contact extrait, ajout proposé | *emailing__ajouter_contact* | A |
| W19 | resultats-publications | période calculée, lecture, résumé, mail | *reseaux_sociaux__resultats* | T |
| W19 | termes-de-recherche | lecture, tri du gaspillage, mail | *publicite__termes_recherche* | T |
| W19 | point-acquisition | sources lues, résumé, mail | *analytique__sources* | T |
| W19 | pages-a-retravailler | pages à fort affichage et faible clic, mail | *referencement__pages* | T |
| W19 | creer-page | rédaction, page proposée en brouillon | *site_web__creer_page* | A |
| W19 | avis-a-traiter | avis lus, brouillons de réponses par mail | *avis_clients__avis_recents* | T |

15 de ces 42 sont offerts aux agents ; 18 des 44 existants le sont.

## Annexe D. Les limites relevées, à traiter au fil des vagues

| Limite | Où | Ce qu'elle gêne | Dans le plan |
|---|---|---|---|
| Tout nombre de sept chiffres ou plus est masqué avant le modèle | `clone/passerelle/src/pseudonymes.ts:207` | des vues ou des impressions au-delà de 999 999 arrivent illisibles | une conversion par régie, comme les micros de la publicité ; à coordonner avec le G1 de Thomas |
| Une boucle prend vingt éléments au plus, et deux lectures en rendent vingt-cinq | `BOUCLE_MAX`, `_gestes.json` (`limit: 25`) | une boucle sur ces lectures échoue au-delà de vingt | ramener ces deux lectures à vingt, dans S1 |
| Une seule `application` pour tous les gestes d'un workflow | `clone/src/titulaire/workflows.ts:309` | un workflow sur deux familles, quand l'une a deux applications branchées | une application par famille au lancement, dans S1 |
| Une pièce ne part que dans un mail | en-tête de `workflows.ts` | publier une image, classer un document reçu | hors plan ; à rouvrir avec Instagram |
| Les cellules d'un tableur ont une règle par application | `CELLULES`, `gestes.ts:247` | chaque tableur ajouté demande du code | passe en donnée dans S2 |
| `modifier_evenement` et `repondre_invitation` hors des outils d'un workflow | `OUTILS_WORKFLOW` | déplacer ou décliner un rendez-vous | à ouvrir dans E, avec relecture de sécurité |
| Ni attente datée ni workflow imbriqué | en-tête de `workflows.ts` | une suite de relances à J+7 puis J+15 | reste aux routines |
