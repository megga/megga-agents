# Présentation d'Intercom et de Fin (produits, offres, prix, facturation) et Operator

Relevé le 01.12.2026 d'après la documentation officielle d'Intercom.

Tous les prix sont en dollars américains (USD), hors taxes, et valent « prix au 01.12.2026, à revérifier ». Intercom ne facture dans aucune autre devise.

---

## 1. Les produits et le vocabulaire

### Fin et Intercom, deux choses distinctes

- **Intercom** : le helpdesk (poste de travail du support). Il contient `Inbox` (où l'équipe répond), `Messenger` (où le client écrit), `Copilot`, `Tickets`, `Workflows`, omnicanal, `Help center`, apps et intégrations (plus de 450), `Reporting`, `Knowledge hub`, `Outbound`.
- **Fin** : l'agent IA d'Intercom, intégré nativement au helpdesk. « Fin » désigne aussi l'entreprise (anciennement Intercom). Dans la documentation, « Fin (the company) » et « Fin (the AI Agent) » coexistent, et « Intercom » reste le nom du helpdesk.
- Plus de 30 000 entreprises utilisent le helpdesk, de la startup à l'ETI.
- Fin peut aussi s'utiliser sans Intercom, branché sur un autre helpdesk (Zendesk, Salesforce, HubSpot, Freshdesk et autres). La tarification est alors différente (section 3).

### Ce que Fin sait faire

- Fin est présenté comme un agent unique qui joue trois rôles, activés seulement s'ils sont configurés et enchaînés selon le contexte de la conversation :
  - **Service** : résoudre les demandes, 24 h sur 24, sur tous les canaux ;
  - **Sales** : conversations entrantes de bout en bout (engager, qualifier, réserver un rendez-vous) ;
  - **Ecommerce** : assistant d'achat, recommandations et accompagnement jusqu'à l'achat.
- Chiffre de communication d'Intercom : Fin résout en moyenne 76 % des demandes. C'est une moyenne annoncée par l'éditeur, pas un engagement.
- Quatre temps de travail : Train (comportement, ton, actions), Test (évaluer avant mise en ligne), Deploy (canaux et audiences), Analyze (insights). Sans code.
- Fin gère plusieurs langues et plusieurs canaux. Les emplacements dans l'app : `Fin AI Agent > Service > Analyze > Performance`, `Fin AI Agent > Ecommerce > Analyze > Performance`, `Fin AI Agent > Train > Procedures`, `Train > Escalation`, `Fin AI Agent > Workflows`.

### Glossaire utile (termes qui reviennent dans les pages)

| Terme | Sens |
|---|---|
| Contact | Un client : `user` (inscrit et connecté), `lead` (pas encore inscrit, ou non connecté), `visitor` (inconnu, devient lead dès qu'il écrit dans le Messenger) |
| Active people | Lead ou user ayant reçu ou envoyé un message, ou s'étant connecté, dans les 90 derniers jours |
| Conversation | Un échange de messages ; les réponses aux e-mails sortants retombent dans l'Inbox |
| Ticket | Demande complexe, asynchrone, qui demande enquête ou collaboration ; autonome ou lié à une conversation, géré dans l'Inbox |
| Macro | Réponse enregistrée insérée par un teammate depuis l'Inbox, avec actions facultatives (tag, assignation, clôture) ; Fin n'utilise pas les macros |
| Workflow | Automatisation (messages de bot côté client, actions internes : assigner, taguer, snoozer) |
| Segment, Tag, Attribute, Event | Groupes dynamiques, étiquettes manuelles, données sur la personne, actions de la personne dans le produit |
| Workspace admin | Quiconque a la permission « Can access Billing settings » ou « Can manage workspace data » |
| Teammate | Un membre de l'équipe qui a un siège |
| Messages Sent | Métrique des canaux Posts, Mobile Push, Product Tours, Mobile Carousels, Surveys (section 6) |

Sources : https://www.intercom.com/help/en/articles/591233-our-products-explained, https://www.intercom.com/help/en/articles/9515824-what-is-fin, https://www.intercom.com/help/en/articles/294-what-is-intercom, https://www.intercom.com/help/en/articles/410-helpdesk-glossary

---

## 2. Les offres et les sièges (seats)

### Les trois plans « Fin et Intercom »

Essential, Advanced, Expert. Le plan fixe le prix du siège. Chaque plan donne accès à Fin et à Intercom. Pas de plan gratuit (sauf le programme Early Stage, section 8). On ne peut ni ajouter à un plan une fonction d'un autre, ni en retirer une. On choisit : le plan, le nombre de sièges, les options, et l'usage ou non de Fin, e-mail, WhatsApp, téléphone, SMS.

| Plan | Siège complet par mois | Siège annuel (par mois) | Sièges lite inclus |
|---|---|---|---|
| Essential | 39 $ | 29 $ (seul prix annuel donné) | 0 |
| Advanced | 99 $ | remise annuelle, taux non indiqué | 20 |
| Expert | 139 $ | remise annuelle, taux non indiqué | 50 |

Les pages se recoupent : le prix « à partir de 29 $/siège/mois » est le tarif annuel d'Essential, le « 39 $ » est le tarif mensuel. Expert apporte notamment : Messenger et Help Center multimarques, SLAs, HIPAA, SSO (liste donnée par la page Early Stage, qui les exclut). La liste exacte des fonctions de chaque plan se trouve dans l'app (`Settings > Subscription > Billing > Subscription`, lien « See included features »).

### Règles des sièges

- Tout accès à l'espace de travail exige un siège, un seul par personne. Minimum 1 siège, pas de maximum.
- Tous les sièges d'un espace sont du même plan (pas de 3 Essential et 4 Advanced).
- Un siège est compté (et facturé s'il est complet) seulement quand l'invité accepte l'invitation ; avant, il reste « pending ».
- Une seule session active par siège. Se connecter sur plusieurs appareils en même temps n'est pas pris en charge, et partager ses identifiants est interdit par les conditions d'Intercom.
- Pas de facturation des sièges complets pendant l'essai.
- Les sièges sont facturés d'avance pour la période suivante. Les changements en cours de période sont calculés au prorata, au jour près.
- Où gérer : `Settings > Workspace > Teammates` (colonne Seat, bouton Edit au survol du nom). Ajouter un teammate ajoute un siège, en retirer un le retire. Quand on retire un teammate, on peut réassigner ses conversations (sinon elles vont dans l'Inbox « Unassigned ») ; l'historique reste.
- Réassigner un siège à une autre personne ne coûte rien tant qu'on reste dans le nombre de sièges payés. Retirer puis ajouter un siège redonne le même total.
- Avec le plan Essential, le nombre de sièges au démarrage est calé sur le nombre de teammates déjà présents ; pour en avoir moins, supprimer d'abord des teammates (exemple de la page : 3 teammates donnent 3 × 39 = 117 $).

### Sièges lite

- Inclus (non facturés) sur Advanced (20) et Expert (50), pour la collaboration transversale (finance, juridique, ingénieurs, designers).
- Ils voient une Inbox simplifiée. Ils **peuvent** : voir les conversations où on leur a envoyé un lien ou où ils sont @mentionnés (pas de recherche dans l'Inbox), lire le statut, ajouter des notes et @mentionner, accéder aux Reports (y compris export CSV, rapports personnalisés), gérer les réglages généraux, de sécurité, de facturation, les équipes, les teammates et permissions, les apps et le Developer Hub, installer et configurer des apps.
- Ils **ne peuvent pas** : répondre, se faire assigner une conversation, clore, snoozer, créer une conversation ou un ticket, modifier les attributs ou le statut d'un ticket, taguer, utiliser les macros, utiliser Copilot, voir les contacts, importer ou exporter des contacts, éditer les articles du Help Center ou du Knowledge hub, éditer Workflows et la configuration de Fin, publier News, mettre en ligne Product Tours ou Surveys, être ajoutés aux Team Inboxes, voir les side conversations, être propriétaires de compte. Ils n'ont pas Proactive Support Plus au-delà des réglages (pas de création ni de mise en ligne).
- Passer un teammate de siège complet à lite supprime définitivement ses macros personnelles (non restaurables, même s'il repasse en complet).
- Astuce documentée : inviter un nouveau teammate en lite pendant sa formation (Advanced ou Expert), puis le passer en complet.
- Un downgrade mensuel d'un plan avec lite (Advanced) vers un plan sans (Essential) convertit tous les sièges lite en sièges complets.
- Operator reste accessible aux sièges lite par défaut (section 9).

### Copilot (assistant des teammates dans l'Inbox)

- Description : assistant personnel qui génère des réponses expertes à partir du contenu de support interne et externe. Réservé aux sièges complets. Le `Knowledge hub` est inclus partout, sans achat de Copilot.
- **Usage inclus** : 10 conversations ou tickets par mois et par teammate, activé par défaut, sans coût. Une conversation compte quand le teammate pose une question à Copilot et qu'une réponse est donnée ; jusqu'à 3 questions de suivi dans la même conversation comptent pour une.
- **Usage illimité** (option par siège) : 35 $ par mois et par teammate (29 $ par mois en annuel, facturé d'avance pour l'année et non retirable avant le renouvellement). Soumis à des limites d'usage raisonnable (Additional Product Terms, rubrique « usage limits »). On ne paie que pour les teammates activés.
- Gestion : `Settings > Workspace > Teammates`, colonne « Copilot access » : `Unlimited usage`, `Included usage`, `Off`. Si un rôle (`Roles`) est utilisé, il doit autoriser Copilot ; l'illimité ne se range pas dans un rôle, on le donne teammate par teammate.
- Retirer l'add-on (mensuel) désactive l'illimité immédiatement et rend un crédit pour la part prépayée. En annuel, effet à la fin de la période. En contrat, un minimum d'un siège Copilot est exigé et la modification passe par l'Account Manager.
- Essai : pendant l'essai de 14 jours sans carte, l'illimité est activé gratuitement (y compris pour d'autres teammates) ; pas d'essai pour qui a déjà un abonnement.

Sources : https://www.intercom.com/help/en/articles/8205716-seats, https://www.intercom.com/help/en/articles/9121384-copilot-included-and-unlimited-usage, https://www.intercom.com/help/en/articles/8344190-pricing-faqs

---

## 3. Fin : les résultats (outcomes) et leur prix

Fin est inclus dans tous les plans, mais ne coûte que s'il livre un résultat. Il ne se facture qu'**un résultat par conversation**, quel que soit le nombre d'actions.

| Type | Prix par résultat | Définition |
|---|---|---|
| Resolution | 0,99 $ | Aucune aide supplémentaire demandée après la dernière réponse IA |
| Procedure handoff | 0,99 $ | Fin exécute une `Procedure` configurée pour finir par une passation à un humain ou à un workflow |
| Disqualification | 0,99 $ | Fin juge que le prospect ne correspond pas aux critères de qualification |
| Qualification | 9,99 $ | Fin rattache un prospect à vos critères et le route (réserver un appel, démarrer un essai) |
| Self-serve routing | 0,99 $ | Fin route vers une issue marquée « Self-serve » (par exemple s'inscrire à un essai), via le bouton `Outcome type` dans le playbook |
| Fin Voice (téléphone) | 1,99 $ | Résolution ou Procedure handoff sur un appel, un seul résultat par appel |

Ces prix valent pour chat et e-mail avec Intercom. Volumes élevés : contacter les ventes.

### Ce qui est une résolution

- Résolution confirmée (le client dit « merci, ça m'a aidé ») ou supposée (le client part sans demander plus). Un client qui part frustré après une réponse sans escalade compte comme résolution supposée et est facturé. Fin escalade par défaut quand il détecte de la frustration, et cette escalade n'est pas facturée ; on peut renforcer avec des règles d'escalade.
- Seule une vraie réponse compte (répondre à un bonjour ne compte pas). Pour les ventes, répondre à des questions de découverte produit (prix, plans) est une résolution. Pour l'e-commerce, les recommandations de produit sont une résolution, et les clics, paniers et paiements qui suivent ne coûtent rien de plus.
- Si le client revient dans la même conversation pour redemander de l'aide (même sur une autre période de facturation), la résolution est retirée et non facturée.
- Question de clarification sans réponse : la conversation se ferme par inactivité, pas de résultat, pas de facturation. Avec Fin conversationnel, Fin peut relancer après 4 minutes d'inactivité ; la relance n'est pas une réponse.
- Si un teammate s'attribue ou clôt une conversation que Fin avait déjà résolue sans escalade, elle reste une résolution. Si Fin dit explicitement qu'il n'a pas la réponse et qu'un teammate répond, pas de résolution.
- Les « Custom Answers » et les « AI Answers » sont facturés comme résultats sur les plans actuels.

### Ce qui n'est pas facturé

Client qui demande un humain, Fin qui ne sait pas répondre et escalade, frustration détectée, règles d'escalade du niveau espace de travail (`Train > Escalation`), échec d'une Procedure, spam envoyé dans la vue Spam, message sortant ouvert sans réponse, conversation abandonnée, appels dans l'aperçu Fin Voice.

### Distinguer escalade et passation

- Une **Procedure handoff** (facturée) vient d'une consigne explicite d'une Procedure (par exemple `@handoff` vers une équipe, un teammate ou un workflow).
- Une **escalation** (non facturée) vient du comportement par défaut ou des règles de l'espace.

### Self-serve routing

Mode à tarif bas : pas de prise de rendez-vous, suites limitées au tag et au branchement, liens de prise de rendez-vous (Calendly, Chili Piper, HubSpot Meetings, Revenue Hero, Google Meetings, Outlook) interdits dans le texte, autres liens (inscription) autorisés. Les anciens résultats ne sont pas rebasculés tout seuls.

### Où voir et contrôler

- Conversations facturées : `Fin AI Agent > Service > Analyze > Performance` (« Performance funnel »), même chose en `Ecommerce`.
- Éteindre Fin : le retirer des workflows actifs ou le mettre en pause dans `Simple deploy`.
- Plafonds : section 7 (alertes et limites strictes).
- Fin sur un autre helpdesk (Zendesk, Salesforce...) : paiement par résultat, engagements minimaux, teammates illimités sans prix de siège, aucun frais d'intégration ni de mise en place. Essai direct possible pour Freshdesk et Freshchat, HubSpot, Zendesk ; pas en libre-service pour Salesforce et autres (contacter les ventes).
- Si l'API Agent de Fin est utilisée avec une escalade par webhook, les conversations abandonnées après une clarification ne déclenchent ni webhook de résolution ni d'escalade : on les repère par l'absence d'état de résolution après le délai d'inactivité.

Sources : https://www.intercom.com/help/en/articles/8205718-fin-ai-agent-outcomes, https://www.intercom.com/help/en/articles/8344190-pricing-faqs

---

## 4. Options (add-ons)

### Pro (qualité et pilotage)

Contenu du bundle : `CX Score` (note IA de chaque conversation, couverture bien plus large qu'un sondage CSAT ; les rapports qui l'utilisent exigent Pro), `Topics Explorer` (sujets et sous-sujets automatiques), `Trends` (rapport hebdomadaire des plus fortes variations), `Recommendations` (où Fin échoue, contenu proposé à relire avant mise en ligne), détection d'incidents en temps réel (alertes Slack, e-mail ou webhook, sans configuration), `Monitors` (quelles conversations contrôler, Fin ou humains), `Custom Scorecards`, **Operator**, `Workforce Management` (prévisions hors conversations résolues par Fin, plannings, synchronisation Google Calendar, respect des horaires).

**Vérifié en ligne le 02.12.2026** (intercom.com/pricing) : Pro coûte 100 $ par mois, avec 500 conversations analysées et 6 000 crédits Operator ; les deux grilles ci-dessous sont périmées. Les sièges : 39, 99 et 139 $ au mois (29, 85 et 132 $ affichés en annuel). Voir aussi [decision-support.md](../decision-support.md).

Prix : les pages se contredisent.
- Page « Pro add-on » : 0,20 $ par conversation, minimum de 500 conversations, ni siège ni frais cachés (exemple : 6 000 conversations = 1 200 $).
- Page « Usage-based channels » : 99 $ forfaitaires par mois incluant 1 000 conversations, puis 0,12 $ de 1 000 à 5 000, 0,10 $ de 5 000 à 50 000, 0,06 $ de 50 000 à 100 000, au-delà contacter les ventes (exemple : 6 000 conversations = 679 $).
- La page des crédits Operator parle d'un minimum de 500 conversations. À vérifier dans l'app avant d'annoncer un prix. Les deux pages s'accordent sur le principe : prix au volume de conversations, pas aux sièges ni aux résultats Fin ; tout le monde de l'équipe y a accès.

Comptage d'une conversation (une fois) : chat, SMS, Messenger, e-mail, comptés quand l'équipe, un workflow ou Fin répond (le spam ou le bruit sans réponse ne compte pas) ; téléphone compté à la fin de l'appel s'il a été décroché ; messages sortants comptés seulement si le client répond. Indépendant des résultats Fin (facturés à part).

Activation : `Settings > Subscription > Billing > Add-ons > Pro > Add to plan`. Pro n'existe que sur le modèle tarifaire récent (les plans « Legacy » doivent passer par leur équipe de compte). Essai de 14 jours pour les espaces payants, hors Early Stage, pas déjà abonnés : Pro est ajouté à l'abonnement et facturé automatiquement à la fin du jour 14 si on ne résilie pas avant ; rappel par e-mail 2 jours avant ; essai Operator avec crédits illimités mais limites d'usage raisonnable ; à la fin sans conversion, accès Operator perdu.

### Proactive Support Plus (messages proactifs)

- 99 $ par mois, 500 « Messages Sent » inclus. Disponible sur tout plan, ajoutable à tout moment hors contrat (au prorata, facturé d'avance). Aucun accès à Operator (c'est Pro qui l'apporte).
- Inclus sans limite : `Checklists`, `News`, `A/B Testing`, `Webhooks`, `Versioning`, messagerie par événements.
- Facturés au volume « Messages Sent » : `Posts`, `Mobile Push`, `Product Tours`, `Mobile Carousels`, `Surveys`, `Series`.
- Non requis pour e-mail, SMS, WhatsApp, téléphone : ces canaux existent sur tout plan et se paient à l'usage. Chats, Banners, Tooltips sont gratuits sur tous les plans. Les messages envoyés par Workflows ne sont pas facturés (seul l'envoi groupé depuis `Outbound` l'est).
- Un siège lite peut ouvrir les réglages mais pas créer ni mettre en ligne le contenu (il faut un siège complet).
- Essai de 14 jours (à demander au support) : non gradué (rien ne bascule seul en payant). Sous contrat, une fois ajouté, impossible à retirer avant le renouvellement.
- Retrait en mensuel : accès gardé jusqu'à la fin de la période, aucun prorata. En annuel (ajout en début d'abonnement) : 99 × 12 = 1 188 $ facturés d'avance.

### Premier niveau de support payant (contrat obligatoire)

- `Premier Support` : réponse d'un humain en moins d'une heure (urgent) et moins de deux heures (le reste), 24 h sur 24, continuité jusqu'à résolution, équipe dédiée.
- `Premier Support Rapid Response` : responsable dédié, moins d'une heure, jusqu'à 10 minutes pour le palier le plus rapide, voies d'escalade d'urgence, visio sur demande.
- Ce sont des services payants, sur contrat, à demander aux ventes. Idem pour les limites d'API personnalisées (`Custom API rate limits`).

Sources : https://www.intercom.com/help/en/articles/17217972-pro-add-on, https://www.intercom.com/help/en/articles/9061648-proactive-support-plus-add-on, https://www.intercom.com/help/en/articles/5952022-premier-support, https://www.intercom.com/help/en/articles/9061703-usage-based-channels, https://www.intercom.com/help/en/articles/9121384-copilot-included-and-unlimited-usage

---

## 5. Messagerie par canal : ce qui se paie à l'usage

Tous les canaux sont accessibles sur tous les plans, leur usage est facultatif. Tarification par paliers : le prix unitaire baisse à chaque palier, le total est la somme palier par palier (jamais le tarif final appliqué à tout le volume).

### SMS (par segment, envoyé ou reçu)

Aucun segment inclus : on paie dès le premier. Pas de frais d'activation du numéro. Limite d'envoi par défaut : 10 000 segments par mois (confirmable avec un Relationship Manager, sinon à débloquer via le support). Pour les alertes d'usage SMS, choisir une région précise dans le filtre (pas « All »). Les SMS Australie ne se vendent que sous contrat.

| Palier | Segments | États-Unis et Canada | Royaume-Uni et Australie |
|---|---|---|---|
| 1 | 1 à 500 | 0,06 $ | 0,09 $ |
| 2 | 501 à 1 000 | 0,03 $ | 0,0875 $ |
| 3 | 1 001 à 4 000 | 0,025 $ | 0,085 $ |
| 4 | 4 001 à 7 000 | 0,02 $ | 0,08 $ |
| 5 | 7 001 à 10 000 | 0,0175 $ | 0,075 $ |
| 6 | 10 001 à 100 000 | 0,015 $ | 0,07 $ |
| 7 | plus de 100 000 | 0,01 $ | 0,065 $ |

Exemple de la page : 1 500 segments aux États-Unis = 30 + 15 + 12,50 = 57,50 $. Le tableau ne donne pas de colonne pour la Suisse ni l'Europe continentale.

### E-mails groupés (Bulk Emails Sent)

Comptent : e-mails envoyés via `Outbound`, `Series`, listes de contacts, API Intercom, déclencheurs de règles. Un e-mail par destinataire, même si l'adresse rebondit ou est invalide ; un alias qui couvre 50 adresses compte 50 ; les doublons dans une liste comptent chacun. Les e-mails entrants et les réponses envoyées depuis l'Inbox sont gratuits.

Paliers (prix par e-mail) : 1 à 100 : 0,045 $ ; 101 à 500 : 0,03 $ ; 501 à 1 000 : 0,015 $ ; 1 001 à 5 000 : 0,0075 $ ; 5 001 à 10 000 : 0,005 $ ; 10 001 à 50 000 : 0,003 $ ; 50 001 à 100 000 : 0,0025 $ ; 100 001 à 500 000 : 0,002 $ ; 500 001 à 1 000 000 : 0,001 $ ; 1 000 001 à 2 000 000 : 0,0005 $ ; plus : 0,00025 $. Exemple : 3 000 e-mails = 39 $.

### Messages Sent (Proactive Support Plus)

Paliers au-delà des 500 inclus : 501 à 1 000 : 0,07 $ ; 1 001 à 2 000 : 0,06 $ ; 2 001 à 3 000 : 0,05 $ ; 3 001 à 5 000 : 0,04 $ ; 5 001 à 10 000 : 0,03 $ ; 10 001 à 100 000 : 0,025 $ ; 100 001 à 250 000 : 0,02 $ ; plus : 0,0175 $. Ce qui compte : un Post à chaque présentation (web et mobile comptent deux fois), un Mobile Push par appareil de l'utilisateur, un Product Tour ou Mobile Carousel à chaque présentation même répétée, un Survey envoyé qu'il soit rempli ou non. Exemple : un carrousel montré à 3 000 utilisateurs = 145 $. E-mails, SMS et WhatsApp n'entrent pas dans cette métrique.

### WhatsApp

- Facturé par message sorti, selon la catégorie (décidée par Meta) et le pays du destinataire, y compris les réponses d'un teammate ou de Fin. Les messages entrants sont gratuits.
- Catégories : `Utility` (transaction convenue, suivi d'achat), `Authentication` (codes à usage unique), `Marketing` (promotions, infos, invitations, et tout ce qui n'est ni utility ni authentication), `Service` (réponse libre à une demande, par un teammate ou Fin, dans la fenêtre de service client).
- Fenêtre de service client : 24 heures depuis le dernier message du client. Dans cette fenêtre tout type de message est possible, chacun facturé à sa catégorie. Les 1 000 premiers messages `Service` par numéro d'entreprise et par mois calendaire sont gratuits (palier partagé par numéro, remis à zéro chaque mois, sans report, indépendant du cycle de facturation).
- Les modèles (templates) pré-approuvés sont obligatoires pour marketing, utility, authentication.
- Tarifs en cents par message, extraits (marketing / utility, authentication et service identiques entre eux) :

| Pays | Marketing | Utility, Authentication, Service |
|---|---|---|
| Suisse | 6,91 | 2,00 |
| France | 10,02 | 3,50 |
| Allemagne | 15,93 | 6,42 |
| Autriche | 6,91 | 2,00 |
| Italie | 9,28 | 3,50 |
| Pays-Bas | 18,63 | 5,83 |
| Belgique | 6,91 | 2,00 |
| Espagne | 8,25 | 2,33 |
| Royaume-Uni | 7,41 | 2,57 |
| États-Unis et Canada | 2,92 | 0,40 |
| Autre pays non listé | 7,05 | 0,90 |

- Calendrier : les clients sur plan mensuel passent à ces tarifs le 01.12.2026 ; les contrats avec « Bulk WhatsApp Sent » gardent leurs conditions jusqu'au premier renouvellement après le 01.12.2026 ; les plans « legacy » gardent leur tarification jusqu'au renouvellement (jusqu'à 100 000 messages par mois), et WhatsApp ne se renouvelle pas sur legacy (il faut passer sur un plan actuel). Préavis minimal de 30 jours avant tout changement de tarif. Usage consultable par pays et type dans `Settings > Subscription > Usage`.
- Les résultats Fin sur WhatsApp restent facturés à part, au tarif des résultats.

### Téléphone

Facturation par région : numéros, minutes entrantes, sortantes, enregistrement (et pour les appels dans le Messenger : minutes d'appel et enregistrement). Numéro facturé au mois, appels à la minute. Les résultats Fin Voice sont facturés à part des frais de téléphonie.

Sources : https://www.intercom.com/help/en/articles/9061703-usage-based-channels, https://www.intercom.com/help/en/articles/17664641-whatsapp-messaging-rates, https://www.intercom.com/help/en/articles/9061648-proactive-support-plus-add-on, https://www.intercom.com/help/en/articles/8205718-fin-ai-agent-outcomes

---

## 6. Essai gratuit, abonnement, facturation

### Essai

- 14 jours, sans carte bancaire, sans frais de mise en place, toutes les fonctions du plan choisi plus Fin, Pro, Proactive Support Plus et Copilot illimité, et autant de sièges que voulu. Démarrage : page de prix, « Start a free trial », e-mail professionnel, e-mail de vérification, mot de passe, profil de l'entreprise.
- Un espace peut être placé sous une courte revue de sécurité automatique avant l'essai ; sinon passer par le Messenger.
- À la fin, l'espace est conservé mais pas en ligne : écran de choix de plan. Fin, Messenger, Outbound et Help Center sont mis en pause dès que l'abonnement est inactif ; après réabonnement il suffit de les remettre en ligne. Après un abonnement lapsé, les Workflows restent en pause et doivent être remis en ligne à la main, et les permissions des teammates sont remises à zéro.
- Un essai monté par les ventes (Sales-led) ne se convertit pas seul en abonnement quand on ajoute une carte : il faut passer par l'Account Manager.
- Essai de Fin seul : possible à tout moment pour tout client du helpdesk (même après l'essai initial), sans frais de résolutions pendant l'essai ; pour prolonger ou refaire un essai, écrire au Messenger. Le bandeau d'essai d'un produit ne peut pas être masqué tant que l'essai court. Le bonus de parrainage (2 mois offerts) est réservé aux nouveaux clients, un par entreprise.
- Pendant l'essai de Fin, les limites d'usage ne peuvent pas être réglées.

### Paiement mensuel, annuel, contrat

| | Mensuel | Annuel (sans contrat) | Contrat |
|---|---|---|---|
| Plans | Essential, Advanced | Les trois | Négocié avec les ventes |
| Sièges et options | Facturés d'avance, usage en fin de période suivante | Facturés d'avance pour 12 mois, remise sur les sièges selon le plan | Facturés d'avance selon la fréquence contractuelle |
| Réduire sièges ou plan | Possible, crédit au prorata | Impossible en cours d'année (seulement au renouvellement), ajouts possibles | Seulement via l'Account Manager |
| Usage (e-mails, résultats, SMS, téléphone) | En fin de mois suivant, au tarif catalogue | Mensuel, au tarif catalogue (la remise annuelle ne s'applique pas à l'usage ni aux sièges ajoutés) | Au-delà du contrat, au prix du bon de commande (souvent avec la même remise) |
| Moyen de paiement | Carte, Apple Pay, Google Pay, Stripe Link | Idem | Carte, ACH, virement international (SWIFT) selon le contrat |

- Intercom n'accepte que la carte de crédit en ligne (pas de carte de débit, prépayée ni PayPal pour régler les factures) ; l'exception est l'annuel ou le trimestriel payé d'avance sous contrat. Pas de paiement échelonné. Pas d'IBAN : les virements vont en USD vers une banque américaine.
- Une retenue temporaire sur la carte est faite au démarrage de l'abonnement, puis libérée aussitôt.
- Le prorata d'un changement figure sur la facture sous « {Produit} - Prorated Changes » avec les lignes `Remaining Time` (nouvelle configuration jusqu'à la prochaine échéance) et `Unused Time` (crédit pour ce qui avait déjà été payé). Les lignes à zéro sont masquées sauf les allocations gratuites (par exemple le palier « First 500 » de Messages Sent à 0 $).
- Annuel : les sièges au-delà du nombre engagé ne sont pas proratisés sur l'année, ils sont facturés chaque mois en dépassement (`Additional Seats`) au prix catalogue, à terme échu.
- Contrat : on paie le nombre de sièges convenu même s'il n'est pas utilisé ; les sièges au-delà sont proratisés et facturés d'avance au mois. Les changements (sièges, plan, options) ne se font pas dans l'interface, il faut passer par l'Account Manager. Après expiration, la facturation suit le nombre de sièges réellement en service. Préavis écrit de résiliation d'au moins 30 jours avant le renouvellement, faute de quoi le contrat se renouvelle 12 mois.
- Les crédits de prorata d'un plan sans contrat s'appliquent à la prochaine facture, ne sont pas remboursables. Les avoirs (credit notes) sont liés à une facture précise et ne se déduisent pas d'une autre (ne pas régler une facture en soustrayant un avoir : elle serait impayée). Pas de reçu pour les remboursements (le relevé bancaire fait foi). Pas d'avoir compensatoire pour une facture « pardonnée ».
- Plusieurs espaces : les sièges sont facturés tous espaces confondus. Les factures peuvent dépendre de la région d'hébergement (UE ou États-Unis) : choisir la bonne région pour les voir.
- Deux factures lors d'un changement de grille tarifaire sont normales (ancienne grille soldée, nouvelle grille pour le mois à venir). Deux paiements le même mois peuvent venir de relances automatiques d'une facture du mois précédent.

### Changer de plan, résilier

- Hausse de plan : immédiate, au prorata. Baisse mensuelle : en général avant la prochaine échéance, avec un crédit sur la facture suivante (jamais de remboursement direct) ; certaines fonctions disparaissent (Workflows dans les plans plus bas) ; les remises de l'ancien plan peuvent être perdues. Annuel : la baisse se programme pour le renouvellement. On peut passer du mensuel à l'annuel depuis l'onglet Subscription.
- Résiliation : `Settings > Subscription > Billing > Payment details > Cancel subscription`. L'accès continue jusqu'à la fin de la période, rien n'est facturé ensuite, les données ne sont pas supprimées mais invisibles tant qu'on ne se réabonne pas (seuls les réglages et l'option d'abonnement restent accessibles). Pas de pause d'abonnement. L'annuel résilié n'est pas remboursé au prorata. Bannière jaune « Your subscription ends on [date] » : `Restart subscription` (impossible sous contrat). Les factures reçues après résiliation peuvent être valables (prorata final).
- Remboursement : on doit d'abord résilier, puis demander au support un examen au cas par cas, sans garantie. Impossible de rembourser puis de prélever une autre carte.
- Paiement refusé : jusqu'à 4 tentatives sur 28 jours ; si les 4 échouent, le compte est gelé le 28e jour ; on le rétablit en payant toutes les factures ouvertes (`Settings > Subscription > Billing > Invoices > Pay Now`), parfois avec un rafraîchissement forcé du navigateur. Mettre la carte à jour avant la prochaine tentative suffit.
- Litige ouvert auprès de l'émetteur de la carte : l'abonnement est annulé et l'accès perdu ; pendant le litige Intercom ne peut ni rétablir, ni rembourser, ni encaisser à nouveau ; il faut faire retirer le litige et envoyer la preuve à l'équipe de facturation.

### Contacts de facturation, factures

- `Settings > Subscription > Billing > Payment details` : moyen de paiement, adresse de l'entreprise, nom de l'entreprise, `Billing contacts` (au moins un en permanence ; reçoivent factures, annulations, échecs de paiement, carte expirée, alertes de dépassement, rappel de renouvellement ; il suffit d'avoir l'accès à la section Billing pour les modifier).
- Pour que la nouvelle adresse figure sur les futures factures, il faut ressaisir la carte. Les factures déjà émises ne se modifient pas.
- Factures : `Settings > Subscription > Billing > Invoices` (PDF via `Download Invoice`). Elles exigent un accès Billing complet. Sans cet accès, un admin transmet les copies. Le support ne donne aucune information de compte à un non-admin.
- Pages d'état : `This billing period` (ce qui sera sur la prochaine facture), `Subscription` (plan, options, durée d'essai restante), `Usage`. Les chiffres du tableau de bord Billing se rafraîchissent toutes les 30 minutes ; sur l'ancien système de facturation, l'usage de la facture peut avoir jusqu'à 24 heures de retard (le surplus passe à la facture suivante).

### Taxes (TVA et autres)

- Les prix affichés sont hors taxes. L'adresse de l'entreprise (siège) détermine la taxe ; l'adresse de facturation (celle de la carte) peut différer.
- Vendeur : Intercom R&D Unlimited Company (Irlande). Elle perçoit des taxes de transaction en Australie, Canada, Union européenne, Malaisie, Nouvelle-Zélande, Nigéria et **Suisse** (pas au Royaume-Uni). États-Unis : taxes de vente par État listés.
- Numéro de TVA à saisir dans `Payment details` (« Add tax ID number », après avoir saisi l'adresse de l'entreprise). Hors cas particuliers (Colombie-Britannique et Saskatchewan, Malaisie, Nigéria, **Suisse**), Intercom ne perçoit pas de taxe sur le B2B si le numéro est valide. Pas de remboursement ni d'avoir si une taxe est facturée à cause d'un numéro non saisi ou rejeté. Format suisse : « CHE-123.456.789 MWST ». UE : numéro intracommunautaire valide au contrôle VIES (les numéros fiscaux nationaux non reconnus de VIES sont refusés). Exonération américaine : certificat à envoyer à l'équipe des comptes clients.
- Intercom publie des formulaires fiscaux (W-9, W-8BEN-E), un certificat de résidence fiscale irlandaise et une attestation sans établissement permanent en Inde.

### Fiabilité

- Deux SLAs : `Fin SLA` (réponses texte de Fin) et `Intercom SLA` (Inbox et Messenger), mesurés par des « heartbeat metrics » (messages créés, réponses de teammates, réponses de Fin). La mesure retient le pire cas. RPO 0 (aucune perte de données), RTO 8 heures. Maintenance sans interruption, sinon préavis d'au moins 24 heures.
- Page d'état par région : `app.intercom.com` pour les États-Unis, `app.eu.intercom.com` pour l'UE, `app.au.intercom.com` pour l'Australie. La page d'état peut ne pas refléter un incident pendant 5 à 10 minutes. Intercom ne publie que les incidents à impact réel.

Sources : https://www.intercom.com/help/en/articles/891-how-to-start-a-free-trial-of-fin-and-intercom, https://www.intercom.com/help/en/articles/8367468-understand-how-billing-works-for-a-monthly-or-annual-subscription, https://www.intercom.com/help/en/articles/9271870-understand-how-billing-works-on-contract, https://www.intercom.com/help/en/articles/8344189-how-to-manage-your-subscription, https://www.intercom.com/help/en/articles/9088378-how-to-cancel-your-subscription, https://www.intercom.com/help/en/articles/1608857-how-to-update-billing-details, https://www.intercom.com/help/en/articles/8582954-how-to-view-and-download-your-invoice, https://www.intercom.com/help/en/articles/4457721-sales-tax-and-vat, https://www.intercom.com/help/en/articles/10065179-tax-forms-and-tax-residency-certificates, https://www.intercom.com/help/en/articles/11878305-how-we-measure-sla-adherence-at-fin, https://www.intercom.com/help/en/articles/11712454-statuspage-posting-policy, https://www.intercom.com/help/en/articles/8344190-pricing-faqs

---

## 7. Suivre et plafonner l'usage

- Où : `Settings > Subscription > Usage` (cartes par métrique, filtres par période de facturation sur plus d'un an et par fréquence). Sous contrat, une ligne bleue marque le montant contractuel ; sans ligne, la métrique est à l'usage pur.
- Permissions séparées : `Can manage usage alerts` et `Can manage hard limits` (sans elles, la fenêtre « This feature is restricted » apparaît). Les contacts de facturation reçoivent les e-mails d'alerte.
- Alertes possibles pour : Messages Sent, canaux (téléphone, SMS, WhatsApp, e-mails), conversations (Pro), résultats Fin, qualifications, crédits Operator, résultats Fin Voice. Bouton `Set usage alerts and limits`, activer `Alerts`, saisir le seuil, `Save changes`. Une alerte ne coupe rien.
- **Limite stricte Fin** (`Limit` sur la carte « Fin outcomes ») : une fois atteinte, Fin est désactivé pour toute la fin de la période, pour les nouvelles conversations comme pour celles en cours (la passation se déclenche à la prochaine interaction du client) ; elles ne comptent pas dans le taux de résolution. E-mail et notification dans l'app. Précision non garantie à l'unité (Fin peut s'arrêter un peu avant ou après). Une limite sous l'usage actuel arrête Fin tout de suite. Une limite ne peut pas passer sous le minimum contractuel. Les limites sont recalculées toutes les heures à la demi-heure. Sous contrat, les résultats sont mutualisés entre espaces.
- Plan B : dans un workflow, brancher « Let Fin answer » d'un côté et l'action « Fin outcome limit reached » (prédicat d'audience) de l'autre, pour router ailleurs une fois la limite atteinte (nécessite Workflows). Sans ce prédicat, les messages au-delà de la limite arrivent dans l'Inbox.
- Fin Voice : alerte (avec option de notifications à 50 % et 80 %) et limite mensuelle. La limite ne touche que les résultats, pas la téléphonie facturée par le fournisseur.
- Pro Conversations : alertes à 50 %, 80 %, 100 % ; limite stricte après laquelle les conversations ne sont plus comptées pour le reste du cycle.
- Operator (carte « Credits ») : voir section 9.
- Les alertes et limites se règlent par espace de travail. Sous contrat multi-espaces, un sélecteur d'espace apparaît dans Usage (espace principal uniquement).
- Les changements d'alerte ou de limite prennent effet dans l'heure (un seuil abaissé sous l'usage courant ne vaut qu'au cycle suivant).

Source : https://www.intercom.com/help/en/articles/8991894-how-to-see-and-manage-your-usage, https://www.intercom.com/help/en/articles/17218663-how-operator-credits-work-with-your-pro-add-on

---

## 8. Programme Early Stage

- Pour les startups : jusqu'à 10 millions levés, moins de 15 employés, nouveau client (pas d'abonnement actif ni annuel). Candidature en ligne, validation en 1 à 2 jours ouvrés, puis 7 jours pour démarrer l'abonnement, sinon la demande expire. Une organisation à but non lucratif américaine peut avoir une remise propre.
- Contenu (plan Advanced, abonnement mensuel, pour les entrées depuis le 16 novembre 2026) : 6 sièges complets, 6 sièges Copilot, 20 sièges lite, Proactive Support Plus, Pro (2 000 crédits Operator par mois), jusqu'à 300 résultats Fin et 100 résultats Fin Voice gratuits par mois la première année.
- Prix : prix catalogue 903 $ par mois (6 × 99 + 6 × 35 + 99). Année 1 : 30 $ (remise 96 %, offre testée périodiquement : le prix affiché au paiement fait foi). Année 2 : 451,50 $ (remise 50 %). Année 3 : 677,25 $ (remise 25 %). Ensuite, prix catalogue sur le plan choisi.
- Résultats Fin gratuits selon la date d'entrée : après le 3 avril 2025, 300 par mois (150 en année 2, 75 en année 3, selon passage après le 4 janvier 2026) ; avant, 10 par mois. Fin Voice : 100, 50, 25 en années 1, 2, 3.
- Remise sur : sièges ajoutés, e-mails groupés, Messages Sent. Pas de remise sur : résultats Fin et Fin Voice au-delà du quota, SMS, WhatsApp sortant, téléphone, dépassement des crédits Operator.
- Limites : on ne peut pas réduire les 6 sièges ni retirer les options incluses ; pas d'Expert (multimarque, SLAs, HIPAA, SSO) ni d'hébergement régional ; pas de surclassement temporaire vers Expert ; un seul passage par startup.
- Sortie vers Essential, Advanced ou Expert : irréversible. Étapes : `Settings > Subscription > Billing > Payment details > Cancel subscription`, prévenir le support qui traite aussitôt côté serveur (crédit des jours non utilisés si fait en cours de période), puis choisir le plan dans l'onglet Subscription. Sous contrat, passer par l'Account Manager. Avantages perdus, Essential facturé au tarif catalogue.
- Avantages annexes : Early Stage Academy, AI Startup Pack (plus de 500 000 $ de crédits et remises chez des partenaires).
- La date de fin du programme ne correspond pas à l'expiration d'éventuels crédits de compte.

Source : https://www.intercom.com/help/en/articles/18297256-early-stage-program-30-per-month-in-year-1-96-off

---

## 9. Operator (agent des opérations de support)

### Ce que c'est

- Agent d'Intercom destiné aux équipes qui exploitent et améliorent Fin, pas aux clients : « Fin est l'agent des clients, Operator l'agent de l'équipe ». Il joue les rôles d'analyste de données, de gestionnaire de connaissances, de bâtisseur d'agents et de responsable des opérations.
- Inclus dans l'add-on `Pro`. Disponible en disponibilité générale depuis le 6 août 2026, pour les espaces hébergés aux États-Unis, dans l'UE et en Australie.
- Accès : menu `Operator`, mais aussi en contexte (rapports, conversations, Knowledge hub, Guidance, éditeur de Procedures, invite « Ask Operator » dans l'Inbox).
- Permission `Operator access` (libellé « Can access Fin Operator »), activée par défaut pour sièges complets et lite ; gérée dans `Settings > Workspace > Teammates` (individuel ou en masse via `Edit permissions`), incluable dans des rôles personnalisés ; on ne peut pas modifier son propre accès. Operator respecte les autres permissions de la personne : il ne peut rien faire que celle-ci ne puisse faire à la main (par exemple pas d'édition de workflows sans la permission `Fin AI Agent & Automation`).

### La boucle « proposition, relecture, approbation »

1. Décrire l'objectif en langage naturel (ou joindre un document : notes de version, brief, PDF).
2. Operator choisit ses outils (requêtes, lecture de transcriptions, navigation dans la base de connaissances).
3. Toute modification arrive en proposition (un diff coloré, vert pour l'ajouté, rouge pour le retiré, avec les ajouts éditables dans le panneau). Option de sauvegarde en brouillon.
4. Approuver, éditer ou rejeter. Rien n'est publié, supprimé ni modifié sans approbation explicite ; pas de mode « fais-le sans demander ». À l'approbation on peut verser la proposition dans une `release` (déploiement progressif, test A/B, publication vers Fin Main), sauf pour les Data Connectors.
- Les nouveaux articles créés par Operator sont enregistrés en brouillon et désactivés pour Fin tant qu'ils ne sont pas publiés à la main dans le Knowledge hub.
- L'historique est visible : « Thought for X seconds » (réflexion, sans outil) ou « Worked for X seconds » (actions, liste de ce qui a été fait).
- Le champ de saisie est verrouillé pendant que l'agent travaille. Chaque message est plafonné à 10 000 caractères.

### Capacités

| Domaine | Ce qu'Operator fait |
|---|---|
| Analyse et rapports | Questions en langage naturel sur résolution, CSAT, volumes, performance de Fin, monitors, scorecards ; graphiques (types : Counter, Line, Bar, Horizontal Bar, Area, Donut, Table ; export PNG) ; analyse d'échantillons de conversations ; inspection d'une conversation |
| Contenu | Recherche sémantique dans articles, snippets, articles internes (toutes langues) ; audit (obsolète, contradictoire, doublon) ; création, mise à jour, suppression ; rechercher-remplacer d'un terme ; contrôle qualité contre un guide de style ; plan de contenu |
| Guidance | Lister, créer, modifier, auditer (conflits, recouvrements), supprimer les règles de comportement de Fin |
| Procedures | Créer à partir d'une description, éditer, auditer (étapes inatteignables, conditions impossibles), déboguer à partir de la trace d'exécution d'une conversation |
| Débogage de conversation | Lit la transcription complète, les raisonnements de Fin, les sources utilisées et les appels d'outils ; trouve la cause (contenu, guidance, procédure) et propose un correctif. Peut aussi expliquer pourquoi une conversation a attendu ou a été assignée (assignation équilibrée : raisons d'attente gardées 30 jours, raisons d'assignation 90 jours). Analyse aussi les appels Fin Voice |
| Test | Envoyer un message de test et voir la réponse de Fin avec raisonnement et sources |
| Data Connectors | Rédiger ou réparer (voir plus bas) |
| Audiences | Créer, modifier, auditer, supprimer ; cibler du contenu et de la Guidance ; estimer la portée (voir plus bas) |
| Macros | Trouver, créer, mettre à jour, supprimer, auditer, nettoyer (voir plus bas) |
| QA monitors | Résultats des monitors, taux de réussite par monitor, évaluateur ou sujet, schémas des échecs, correctifs suggérés |
| Incidents | Détecte les pics de volume par sujet, canal ou segment, lit un échantillon, rédige une réponse groupée à valider (rien n'est envoyé sans confirmation) |
| Équipe | Métriques par teammate (temps de traitement, CSAT, résolution, première réponse), valeurs aberrantes, exemples de conversations pour des entretiens individuels ; Workforce Management (plannings, flux de travail, types d'activité, propositions à valider) |
| Actions groupées | Taguer, répondre, snoozer ou clore tout un ensemble de conversations défini par un terme ou un tag, en tâche de fond |
| Releases | Enregistrer des changements dans une release, vérifier les conflits, préparer test A/B, déploiement progressif ou publication vers Fin Main, avec approbation à chaque étape (ne peut pas annuler une release publiée : utiliser `Roll back changes`) |

### Limites connues

- Analyse de conversations en direct plafonnée à 250 échantillons par session (les plus récentes qui correspondent aux filtres).
- Ne modifie pas les workflows (sauf le message ou les réglages d'une étape existante), ni les métadonnées, ni les réglages de Fin ou des canaux ; ne crée pas de workflow et ne change pas déclencheur ni audience ni ne met en ligne.
- Ne répond pas aux clients, n'agit pas sur une conversation isolée depuis l'Inbox (assigner, clore, répondre) ; travaille sur des données agrégées, pas sur des fiches clients individuelles, dans le périmètre de l'espace.
- Ne modifie pas le contenu externe synchronisé, les PDF, les pages aspirées ; ne crée pas de nouvelle traduction d'un article existant (langue par défaut seulement) ; ne modifie pas les Procedures contenant une étape « Loop in teammate ».
- Les conversations avec Operator sont gardées 90 jours (puis supprimées), privées à chaque teammate (le lien d'un fil peut être partagé), non exportables.
- Un aperçu de mise à jour d'article peut s'afficher vide (problème connu).
- Limites d'usage raisonnable par minute et par jour (24 heures glissantes), pour tout l'espace ensemble, y compris pendant l'essai ; chiffres non publiés. Erreur « too many requests » : attendre quelques minutes, puis consulter la page d'état.
- Le défaut d'accès vient en général de l'un de trois points : pas de Pro, permission `Operator access` éteinte, ou espace en essai sans conversion.

### Crédits Operator

- Un crédit est l'unité de mesure de tout ce qu'Operator fait (analyse, débogage de Fin, rédaction de procédures, amélioration du contenu) ; les actions lourdes en consomment plus. Les crédits ne servent qu'à Operator, ne se reportent pas, et se remettent à zéro au début de chaque période de facturation.
- Inclusion mensuelle : les pages se contredisent. La page des crédits et la FAQ Pro parlent de 6 000 crédits gratuits par mois pour les plans mensuels. Les pages Pro add-on, usage-based channels, Early Stage et usage indiquent 2 000 crédits (par espace, indépendamment), avec une allocation qui s'adapte au volume de conversations et est mutualisée sous contrat. La page Pro précise que l'inclusion dépend du type de plan et du contrat. Conclusion prudente : 6 000 pour un plan mensuel actuel, 2 000 ailleurs, à vérifier dans l'app (`Settings > Subscription > Usage > Credits`).
- Au-delà : 0,01 $ par crédit, ligne distincte sur la facture, en fin de période. Exemple : 6 408 crédits sur 6 000 inclus = 4,08 $. Impossible d'acheter des crédits d'avance.
- Défaut selon le plan : pour un plan mensuel il n'y a pas de limite par défaut (Operator continue au tarif payant) ; pour un contrat, la limite par défaut est l'inclusion mensuelle (Operator s'arrête). L'un et l'autre se changent dans `Settings > Subscription > Usage > Set usage alerts and limits > Credits`.
- Alertes : e-mail aux contacts de facturation à 50 %, 80 %, 100 % du seuil saisi. Limite d'espace : coupe Operator pour tous, immédiatement, même s'il reste des crédits ; 10 000 crédits plafonnent à 100 $ de dépassement. Limite par teammate (case « Can use Operator », jusqu'à 100 teammates par requête) : coupe Operator pour cette personne seulement. Si Pro est résilié, l'accès Operator est retiré quel que soit le solde.
- La consommation d'un fil se voit dans le menu `...` du fil. Seul l'envoi d'un message à Operator consomme des crédits ; lire ses réponses et relire, appliquer ou rejeter les propositions est gratuit.
- Les dépassements ne profitent pas de la remise Early Stage.

### Instructions, Mémoire, Routines, Artifacts, Connexions

- `Instructions` (`Operator > Customize > Instructions`) : règles de comportement partagées pour tout l'espace (impératifs courts : « Always », « Never », « When X, do Y »), une règle par instruction, pas de limite annoncée ; ne pas y mettre des faits produit, qui vont dans le centre d'aide. On peut aussi les enregistrer en disant à Operator de les retenir (guide de style, cadre de qualité, conventions de nommage).
- `Memories` (`Customize > Memories`) : contexte personnel stable (rôle, projet, préférences), invisible aux autres teammates, supprimable.
- `Routines` (`Operator > Routines`) : tâches récurrentes ou ponctuelles, ou déclenchées par un événement (incident créé, mis à jour ou clos ; nouveau sujet ou tendance ; santé d'un Data Connector qui change ; fin d'une synchronisation de contenu), avec filtre sur les détails. Résultat renvoyé dans la conversation Operator, pause et reprise par interrupteur, édition par la conversation, suppression définitive. Personnelles, non partageables. Demander explicitement un retour pour validation avant toute modification.
- `Artifacts` (`Operator > Artifacts`) : documents enregistrés (rapports, plans, analyses), privés par défaut, partageables en lecture à des teammates ou à tout l'espace (pas à un autre espace), modifiables seulement par leur propriétaire en le demandant à Operator (pas d'édition manuelle), survivent aux 90 jours des chats, recherche par titre, propriétaire, métadonnées (pas dans le contenu). Les informations sensibles deviennent visibles à qui reçoit le partage.
- `Connections` (`Operator > Customize > Connections`) : connecteurs par teammate (pas partagés), avec la permission `Can access Fin Operator` (droits d'administrateur non requis ; selon l'outil, il peut falloir être administrateur de l'outil). Liste : Stripe, Linear, Notion, GitHub, Atlassian (Jira et Confluence), Snowflake, Pendo, Glean, Slite, Sentry, Fullview, Guru, Braze, PostHog, incident.io, Attio, Hex, Dovetail, FullStory, Airtable, Close, Paddle, Honeycomb, HubSpot, Datadog, Zapier, et `MCP Server` pour tout serveur MCP compatible (URL, nom facultatif, authentification OAuth par défaut). Operator n'a accès qu'à ce que le teammate a autorisé.
- Operator depuis un client externe : ses outils sont dans le serveur MCP d'Intercom. Il faut Operator dans l'espace, une connexion par OAuth (les jetons bearer ne donnent pas les outils Operator), la permission `Use Fin Operator`, et les outils agissent sous l'identité du teammate (mêmes permissions et limites). Seul l'envoi d'un message coûte des crédits ; lire les réponses, relire, appliquer ou rejeter des propositions est gratuit. Si l'on s'est connecté avant l'ajout des outils, se déconnecter et se reconnecter.

### Data Connectors avec Operator

- Operator rédige ou répare un connecteur (nom, description, requête : URL en HTTPS obligatoire, méthode, en-têtes, corps ; entrées demandées au client, avec type, description, obligatoire ou facultatif, valeur par défaut ; jetons d'authentification existants à rattacher, chacun envoyé en en-tête ; champs de réponse ; bloc de code Python ; données de réponse simulées (mock) ; correspondances vers attributs de conversation, d'utilisateur ou d'objet ; invite que Fin lit ; écriture autorisée ou non ; audience ; vérification d'identité du client).
- Il enquête d'abord (lit les connecteurs, les réponses de test, les workflows, procédures et macros qui les utilisent, le taux de succès et l'historique d'exécution, sans les contenus échangés ; voit les noms et types de jetons, jamais leur valeur ; ne voit que 4 caractères des valeurs d'en-tête ; les secrets renvoyés par une API sont masqués).
- Chaque test réel exige une approbation (`Run test`), envoie une vraie requête et peut donc créer, modifier ou supprimer des données chez le tiers : utiliser des enregistrements de test. Un test échoue en 401 pour les connecteurs qui vérifient l'identité du client (le test n'a pas d'utilisateur final).
- Application : `Publish` (désactivé tant qu'aucun test n'a réussi, sauf avec mock), `Save as draft`, `Apply all`. Il faut les permissions `Fin AI Agent & Automation` et `Can access Developer Hub`. Un connecteur publié est utilisé par Fin aussitôt. Appliquer remplace les brouillons édités entre-temps. Mettre les clés d'API dans des jetons, pas dans l'URL ou le corps.
- Limites : ne crée ni ne modifie les jetons, ne supprime pas un connecteur en ligne (le mettre d'abord en pause), ne met pas en pause ni ne duplique, ne restaure pas une version antérieure, ne touche pas aux connecteurs provenant d'un serveur MCP, n'installe pas de modèle, ne gère ni valeurs statiques ni types liste ou objet, ne verse pas dans une release.

### Audiences avec Operator

- Une audience est un groupe enregistré (par exemple « clients Enterprise en Allemagne ») qui décide dans quelles conversations Fin et Copilot utilisent un contenu, et à qui une règle de Guidance s'applique. Gestion à la main : `Settings > AI & Automation > Audiences`.
- Chaque création, changement, suppression est une proposition avec diff ligne à ligne et décompte de correspondances en direct (un décompte de 0 est traité comme une erreur probable). Un rôle peut être user, lead, visitor ou une combinaison ; sans précision, les trois. Une audience sans règle est valide.
- Plusieurs audiences sur un contenu se combinent en OU (ajouter élargit, jamais ne restreint). Pas d'audience signifie tout le monde. Une audience de contenu ne change pas qui voit l'article dans le Help Center. Pour « masquer à X », il faut une audience qui exclut X.
- Suppression bloquée si quelque chose l'utilise ; Operator peut détacher des articles, snippets, articles internes, procédures et règles de Guidance, mais pas des workflows, Series, Messenger et fichiers (à faire à la main).
- Il refuse les tags archivés et les règles qui visent un objet supprimé, utilise seulement les comparaisons de l'éditeur d'audiences. Le décompte est ponctuel.

### Macros avec Operator

- Gestion à la main : `Settings > Inbox > Macros`. Operator trouve par sujet (« refund » trouve « Money back request »), crée (vérifie les recouvrements, demande toujours qui verra la macro, écrit le corps seulement à partir de sources lues et liste les lacunes sous `Gaps`), met à jour (garde variables et actions, texte seulement si demandé), supprime (définitif), audite (indique combien de macros lues sur combien), analyse l'usage, nettoie par lots de 10 suppressions.
- Permissions d'approbation : `Manage saved replies` plus `Create`, `Edit` ou `Delete macros` pour une macro partagée ; `Use personal macros` pour une macro personnelle neuve. Usage compté seulement par insertion depuis le composeur de l'Inbox, par macro (pas par teammate), si bien qu'une macro appliquée autrement peut paraître inutilisée. Il ne voit que les macros visibles par l'utilisateur. Contenu : texte, titres, listes, code, boutons, liens, liens vidéo ; pas d'images, pièces jointes, cartes ni tableaux. Actions prises en charge : tags, assignation à équipe ou teammate, attributs de conversation. Indisponible dans Fin Standalone.

### Guides pratiques d'Operator

- Revue hebdomadaire du support en sept étapes, dans un seul fil : volume par boîte, temps de traitement et temps de clôture (un écart fort signale des conversations qui dorment), CX score avec taille d'échantillon (un score sur 3 conversations n'est que du bruit), synthèse des deux ou trois boîtes prioritaires, ventilation par sujet et sous-sujet (labels attribués par IA, plusieurs par conversation), lecture de conversations individuelles, vérification des conversations encore ouvertes. Le CX score d'Operator est prédit par IA, pas une note client collectée.
- Gestion des connaissances : un cadre de qualité de contenu en 14 facteurs enregistré dans les Instructions (désambiguïsation, texte des visuels, termes définis, énumérations structurées, titres en forme de question, sections autonomes, public visé, répétition des entités, découpage sémantique, tableaux contextualisés, énoncé de l'objectif, instructions complètes, limites et contournements, chiffres exacts). Utile pour tout contenu que Fin doit retrouver. Invites types : contrôle de préparation du contenu, analyse d'impact d'un changement, repérage de lacunes, vérification de cohérence, clarté pour un novice, enquête sur un échec de Fin. Demander à Operator de poser des questions avant de rédiger améliore le résultat.

Sources : https://www.intercom.com/help/en/articles/14707198-fin-operator-explained, https://www.intercom.com/help/en/articles/14707475-how-to-use-fin-operator, https://www.intercom.com/help/en/articles/14786093-fin-operator-faqs, https://www.intercom.com/help/en/articles/17218663-how-operator-credits-work-with-your-pro-add-on, https://www.intercom.com/help/en/articles/16942252-getting-started-with-operator-routines-artifacts-and-customization, https://www.intercom.com/help/en/articles/16944317-how-to-use-routines-in-operator, https://www.intercom.com/help/en/articles/16943930-how-to-use-artifacts-in-operator, https://www.intercom.com/help/en/articles/16944315-how-to-use-instructions-and-memory-in-operator, https://www.intercom.com/help/en/articles/16944316-how-to-use-connections-in-operator, https://www.intercom.com/help/en/articles/17888179-build-and-fix-data-connectors-with-operator, https://www.intercom.com/help/en/articles/17888219-manage-audiences-with-operator, https://www.intercom.com/help/en/articles/17889190-manage-macros-with-operator, https://www.intercom.com/help/en/articles/14707477-use-fin-operator-for-knowledge-base-management, https://www.intercom.com/help/en/articles/14707476-use-fin-operator-for-reporting-and-analysis, https://www.intercom.com/help/en/articles/14707474-use-fin-operator-for-guidance-rules, https://www.intercom.com/help/en/articles/14707479-use-fin-operator-for-procedures, https://www.intercom.com/help/en/articles/14707480-use-fin-operator-for-conversation-debugging, https://www.intercom.com/help/en/articles/14804318-use-fin-operator-for-incident-detection-and-response, https://www.intercom.com/help/en/articles/14804323-use-fin-operator-for-teammate-performance-and-coaching, https://www.intercom.com/help/en/articles/15461132-ai-knowledge-management-workflow-from-setup-to-content-readiness, https://www.intercom.com/help/en/articles/16736503-run-a-weekly-support-performance-review-with-fin-operator

---

## 10. Pièges et erreurs fréquentes (récapitulatif)

- Prix annoncés « à partir de 29 $ » : c'est Essential en annuel ; le mensuel est 39 $. Les tarifs hors taxes et en USD seulement.
- Pro : 100 $ par mois, 500 conversations analysées et 6 000 crédits Operator (vérifié en ligne le 02.12.2026) ; la documentation donnait deux grilles contradictoires dans la documentation (0,20 $ par conversation avec minimum de 500, ou 99 $ forfaitaires pour 1 000 conversations puis des paliers). Operator : 2 000 ou 6 000 crédits inclus selon la page.
- Operator sans Pro n'existe pas ; Proactive Support Plus ne donne pas Operator.
- Un client frustré qui quitte la conversation après une réponse de Fin sans escalade est une résolution supposée, donc facturée.
- La limite stricte de résultats Fin coupe Fin pour tout le reste de la période, y compris pour les conversations en cours ; la précision n'est pas à l'unité près.
- Résilier ne supprime rien mais cache les données ; il n'y a pas de pause ; les Workflows restent en pause après réabonnement.
- Annuel : aucune réduction possible en cours d'année ; l'usage et les sièges ajoutés restent au tarif catalogue.
- Contrat : préavis écrit de 30 jours avant le renouvellement, sinon 12 mois de plus ; les changements passent par l'Account Manager.
- Changer l'adresse de facturation sans ressaisir la carte ne met pas à jour les futures factures.
- Un avoir ne se déduit que de la facture à laquelle il se rattache.
- Les tests de Data Connectors envoient de vraies requêtes ; les alertes d'usage ne coupent rien, seules les limites coupent.
- Passer un siège complet en lite efface définitivement les macros personnelles.
- Les audiences de contenu ne règlent pas la visibilité dans le Help Center, et s'additionnent en OU.

---

## Pour MEGGA

Contexte : l'adresse support@megga.ai arrive déjà dans un espace Intercom. Les faits ci-dessous servent à décider ce qu'on y confie.

**Ce que MEGGA pourrait confier à Intercom (support des titulaires)**
- Fin pour répondre aux questions de support à partir d'un centre d'aide : coût 0,99 $ par résolution, rien à payer quand Fin escalade ou que le client demande un humain. Plafond possible avec une limite stricte de résultats (`Settings > Subscription > Usage`), avec un workflow de repli (« Fin outcome limit reached ») pour que les demandes arrivent à l'équipe. Un seul siège suffit pour démarrer (Essential : 39 $ par mois, 29 $ en annuel). Un pic de demandes en limite stricte coupe Fin pour le reste de la période.
- Procedures de Fin avec Data Connectors (lecture seule d'abord) pour chercher une information, et passation à un humain facturée 0,99 $ quand elle est configurée. Un connecteur exige HTTPS, des jetons d'authentification rangés dans les réglages (jamais dans l'URL ou le corps), et peut être limité aux clients passés par une vérification d'identité. Les tests envoient de vraies requêtes : à ne jamais faire pointer sur une opération qui écrit ou rembourse sans enregistrements de test.
- Operator (inclus dans Pro) pour tenir le centre d'aide à jour, déboguer les réponses de Fin, auditer le contenu, suivre les métriques de support : tout passe par des propositions à approuver, ce qui convient à une équipe de deux associés. Il s'ouvre aussi depuis un client MCP externe (OAuth, permission `Use Fin Operator`). Le coût d'entrée est le plancher de Pro (au moins 500 conversations par mois, tarif exact à vérifier : 0,20 $ par conversation ou 99 $ forfaitaires) plus 0,01 $ par crédit au-delà de l'inclusion.
- La connexion Stripe d'Operator (page des Connections) et les Data Connectors permettent de faire lire des données de facturation à Fin ou à Operator, mais le moteur de MEGGA (« la porte ») garde la main sur crédits, pause pour impayé, essai unique et remboursements : rien dans la documentation ne montre qu'Intercom puisse remplacer ces logiques.
- Messages groupés : e-mails sortants facturés au volume (un e-mail par destinataire, doublons comptés) ; WhatsApp facturé par message selon le pays (Suisse : 6,91 cents en marketing, 2,00 cents en utility, authentication et service) avec 1 000 messages de service gratuits par mois et par numéro ; SMS payés dès le premier segment, plafonnés par défaut à 10 000 par mois. Les e-mails de transaction de MEGGA (fin d'essai, renouvellement, paiement refusé) n'ont pas à passer par Intercom : les workflows n'ajoutent pas de frais, mais les envois groupés depuis `Outbound` sont facturés.

**Ce qu'il ne faut pas lui confier (d'après les pages)**
- Le contenu des agents des titulaires (ce qu'ils lisent, écrivent, retiennent) : Fin et Operator lisent les transcriptions des conversations de l'espace Intercom, y compris l'échantillon de 250 conversations d'une analyse, les sources et raisonnements de Fin ; ces conversations sont les messages de support que le titulaire écrit à MEGGA, pas le contenu de son agent. Pour respecter la règle de confidentialité de MEGGA, garder un accès au contenu de l'agent hors d'Intercom (le titulaire le colle volontairement s'il le souhaite) et ne pas envoyer d'extraits de son agent dans des Artifacts ou Instructions : un Artifact se partage en clair à qui reçoit le lien, et une mémoire ou une instruction n'est pas une zone confidentielle.
- Les chiffres de facturation et de crédits : Intercom ne connaît ni les plans Plus, Pro, Ultra de MEGGA, ni ses crédits. Si Fin doit répondre « combien me reste-t-il de crédits ? », la réponse doit venir de la porte via un Data Connector, pas d'un texte écrit à la main dans le centre d'aide (les prix changent, et une consigne de plafonds sous forme d'article se périme).

**Risques et points de vigilance**
- Devise et paiement : Intercom facture en USD uniquement et n'accepte que la carte de crédit en ligne (pas de carte de débit, prépayée, PayPal), avec virement possible seulement sous contrat. La charge est donc en dollars, alors que MEGGA encaisse en francs suisses et en euros.
- Taxes : le vendeur est irlandais ; la Suisse et l'UE sont dans les territoires où il perçoit une taxe. Pour la Suisse, la taxe est perçue même en B2B (numéro `CHE-123.456.789 MWST`) : prévoir le numéro de TVA dans `Payment details` et vérifier si la facture affiche une taxe. Les factures peuvent dépendre de la région d'hébergement.
- Hébergement des données : trois régions (États-Unis, UE `app.eu.intercom.com`, Australie). Operator est disponible dans les trois. La région se lit dans l'adresse de connexion ; la page d'état correspondante est par région. Le choix de la région au moment de la création de l'espace conditionne la conformité nLPD et RGPD, la documentation de ce lot ne décrit pas comment la changer après coup ni les règles de suppression des données (une résiliation ne supprime rien, voir « delete your workspace data », hors lot).
- Coupure en cas de paiement refusé : 4 tentatives sur 28 jours, puis gel du compte, avec Fin, Messenger, Outbound et Help Center suspendus ; après réabonnement, les Workflows restent en pause jusqu'à remise en ligne manuelle. Un litige bancaire ouvert annule l'abonnement et bloque tout remboursement.
- Dépassements imprévus : l'usage (résultats Fin, Pro, e-mails, SMS, WhatsApp, Operator) est facturé en fin de période ; seules des limites strictes coupent le service. Les alertes préviennent seulement les contacts de facturation, il faut donc renseigner ceux-ci (au moins un est obligatoire). Plafonner Operator (limite d'espace ou par teammate) est utile, car il n'y a pas de limite par défaut pour un plan mensuel.
- Sièges : un siège par personne, une seule session active par siège, pas de partage d'identifiants ; les deux associés suffisent à 2 sièges. Le support lite ne permet pas de répondre.
- Early Stage : si MEGGA répondait aux critères (moins de 15 employés, moins de 10 millions levés, nouveau client), l'offre de 30 $ par mois en année 1 donnerait 6 sièges, Pro et Operator, mais le passage vers un plan standard est irréversible, et elle ne s'applique qu'aux nouveaux clients (pas à un espace Intercom déjà abonné).
- Documentation : plusieurs pages se contredisent (prix de Pro, crédits Operator inclus) ; les prix et quotas des sections 3 à 5 sont à revérifier dans l'app avant toute promesse à un titulaire.
