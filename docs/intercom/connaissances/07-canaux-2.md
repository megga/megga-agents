# Canaux, deuxième partie : téléphone, Switch, Slack, WhatsApp, SMS, Facebook, Instagram, Discord, Telegram

Relevé le 01.12.2026 d'après la documentation officielle d'Intercom.

Lot de 46 pages. Les prix sont ceux affichés à la date du relevé, à revérifier avant tout engagement. Les montants sont en dollars américains, hors taxes.

---

## 1. Intercom Phone (téléphone)

### Ce que c'est
Canal de téléphonie intégré à l'Inbox : appels entrants et sortants sur des numéros achetés ou portés chez Intercom, appels Messenger (voix ou vidéo sur le web, avec partage d'écran), enregistrements et transcriptions. Fin Voice (l'agent IA pour le téléphone) a ses propres pages, hors de ce lot.

### Disponibilité et prérequis
- Réservé aux clients des nouvelles offres arrivés depuis le 15 novembre 2023. Les clients sur anciennes offres (hors programme bêta) n'y ont pas accès.
- Disponible sur espaces hébergés aux États-Unis, en UE et en Australie (activation dans les réglages).
- Pas disponible dans l'application mobile Intercom Conversations ni dans les SDK mobiles : les appels se prennent et se passent uniquement dans l'Inbox web. Les appels Messenger ne marchent pas non plus sur mobile.
- Aucune permission spéciale : tous les teammates peuvent appeler une fois Phone activé. Aucune permission ne permet d'empêcher la suppression d'enregistrements ou de transcriptions.
- Sur l'offre Essential, les appels ne peuvent être affectés qu'à l'espace entier (tous les teammates disponibles), pas à une équipe précise.

### Numéros et pays
- Numéros provisionnés (achat ou portage) uniquement dans ces pays : Argentine, Australie, Autriche, Belgique, Bulgarie, Canada, Chili, Colombie, Tchéquie, Danemark, Finlande, France, Allemagne, Grèce, Hongrie, Irlande, Italie, Luxembourg, Mexique, Pays-Bas, Nouvelle-Zélande, Norvège, Pérou, Pologne, Porto Rico, Roumanie, Espagne, Suède, Suisse, Royaume-Uni, États-Unis. La Suisse figure donc dans la liste. Les appels sortants et Messenger n'ont pas de restriction géographique de provisionnement.
- Impossible d'utiliser un opérateur tiers ou un numéro acheté ailleurs : tout numéro doit être provisionné ou porté via Intercom, dans un pays pris en charge. Le Japon n'est pas pris en charge (ni achat, ni portage).
- On ne choisit pas son numéro. Plusieurs numéros par espace, sans limite annoncée.
- Types : local, gratuit (toll free) et mobile selon le pays. Les numéros gratuits US et Canada ne sont gratuits que pour les appelants des États-Unis, du Canada et de certains territoires américains ; ailleurs l'appel peut échouer ou être facturé.
- Un même numéro ne peut pas servir à la fois à WhatsApp et à Phone. Il peut en revanche servir en SMS et en Phone (types SMS admis : US gratuit et local avec enregistrement 10DLC, UK et Australie mobile, Canada local).
- Numéro mobile US : portage possible après vérification par Intercom (devient un numéro local), achat impossible. Si le numéro est enregistré sur iMessage, le désactiver avant portage.
- Chili depuis août 2025 : appels demandés par le client sur la plage +56 600, appels non sollicités ou marketing sur +56 809 ; c'est au teammate de choisir le bon type de numéro.
- Retirer un numéro : l'historique (appels, enregistrements, transcriptions) reste accessible ; le numéro est libéré chez le fournisseur, marqué deleted, et peut être porté ailleurs. Un numéro supprimé mais pas totalement effacé peut bloquer un nouveau portage : demander à Fin Support de l'effacer.

### Portage
- Entrant : délais US de 3 à 10 jours ouvrés, international de 4 à 6 semaines ou plus ; certains pays exigent des documents ou un traitement manuel. Garder le service actif chez l'ancien opérateur jusqu'à la fin, sinon échec. Causes de rejet fréquentes : nom de compte, adresse, format du numéro (indicatif manquant ou chiffre en trop), code PIN, numéro désactivé. Annuler ou changer la date est difficile une fois la date fixée (prévenir au moins 3 jours ouvrés).
- Sortant : on ne fait rien dans Intercom, c'est le nouvel opérateur qui lance la demande. Un PIN de portage sortant n'est exigé que pour certains numéros US et se demande au support.
- Numéros australiens : exigent un dossier réglementaire (regulatory bundle) dont les justificatifs doivent correspondre au représentant autorisé. Numéros locaux GB : adresse britannique requise à l'achat. Un dossier réutilisé d'un achat précédent dont l'adresse ne correspond pas provoque l'erreur « unable to provision a phone number ».

### Prix (au 01.12.2026, à revérifier)
Facturation à l'usage : numéros (mensuel), minutes entrantes, minutes sortantes, minutes Messenger, minutes d'enregistrement. Toute minute commencée est facturée (2 min 35 s = 3 min). Les minutes comptent depuis le début de l'appel, donc l'IVR, la file d'attente et la mise en attente sont facturés. Un rappel demandé n'est pas facturé pendant l'attente.
Exemples utiles :

| Pays | Numéro local / mois | Minute entrante locale | Messenger / min | Enregistrement / min |
| --- | --- | --- | --- | --- |
| Suisse | 1,15 $ | 0,0160 $ | 0,03 $ | 0,0035 $ |
| Allemagne | 1,00 $ | 0,0120 $ | 0,03 $ | 0,0035 $ |
| France | 1,15 $ | 0,0120 $ | 0,03 $ | 0,0035 $ |
| Italie | 1,25 $ | 0,0160 $ | 0,03 $ | 0,0035 $ |
| Royaume-Uni | 1,00 $ | 0,0120 $ | 0,03 $ | 0,0035 $ |
| États-Unis | 1,00 $ | 0,0120 $ | 0,03 $ | 0,0035 $ |

En Suisse, pas de numéro gratuit ni mobile. Les minutes sortantes dépendent du pays appelé (calculateur de prix d'Intercom). Les mobiles « Mobile Other » (petits opérateurs virtuels) coûtent plus cher que les grands opérateurs. Une page indique que certains numéros peuvent manquer de stock. Le détail par pays se voit dans Settings > Billing > Subscription, l'usage en cours dans Settings > Subscription > Usage (alertes possibles, pas d'export).

### Essai
14 jours gratuits, plafonnés à 10 $ d'usage ; appels limités à 2 minutes pendant l'essai. Une fois le plafond atteint, accès coupé sauf passage en payant. Pour arrêter, supprimer tous les numéros. Le numéro d'essai ne peut pas être réutilisé après l'essai. Les clients de la bêta gardent un accès gratuit pour une durée limitée.

### Appels sortants
- Création : Create new > Phone call, ou icône téléphone dans une conversation, ou icône téléphone dans la liste Contacts (pas depuis la fiche utilisateur). Le numéro vient de la fiche du contact ; pas de clavier autonome sans contact. Numéros en format E.164 complet (+ puis indicatif puis numéro, 15 chiffres maximum), sinon échec.
- Un numéro non reconnu crée un nouveau lead. L'appel crée une conversation, on peut y ajouter des notes pendant l'appel.
- Annonce « cet appel est enregistré » diffusée au client à la connexion. On ne peut pas raccrocher pendant la phase de sonnerie.
- Plusieurs lignes : on peut épingler un numéro par défaut (icône épingle dans le sélecteur) ; sinon le défaut de l'espace fixé par l'admin, ou le premier par ordre alphabétique. Pas de défaut par équipe. Identifiant d'appelant personnalisé (Settings > Channels > Phone > Caller ID) : ajouter et vérifier un numéro d'entreprise puis le relier à une ligne, disponible sur toutes les offres, pas pour Fin Standalone, les statistiques restent sur le numéro attribué par Intercom. Pour afficher le nom de l'entreprise, enregistrement CNAM (Caller ID Name) réservé aux numéros locaux US, délai jusqu'à 72 h de propagation, affichage dépendant de l'opérateur du destinataire ; pas pour les gratuits.
- Appel à trois : menu Add participant, teammate, contact enregistré ou numéro externe (si l'admin a désactivé Allow transferring calls to contacts, les contacts n'apparaissent plus mais la saisie d'un numéro reste possible).
- Transfert d'un appel sortant : vers un numéro externe ou vers un workflow réutilisable live pour le canal Phone (le teammate qui transfère est retiré). Pas de transfert direct vers un autre teammate sur un appel sortant. Piège : un workflow réutilisable sans étape terminale claire (file d'équipe, messagerie vocale, rappel), ou contenant Hang up, peut couper l'appel du client.
- Un appel sortant vers un client qui a aussi un appel entrant en file peut voir fusionner les deux au niveau opérateur (la messagerie de l'appel en file se joue dans l'appel sortant) : terminer l'appel en file avant.
- Pas de restriction de pays à l'appel entrant, mais appels sortants bloqués par défaut vers de nombreuses destinations (liste de près de 100 pays et territoires dont Albanie, Estonie, Lituanie, Lettonie, Serbie, Géorgie, Maroc, Moldavie, plus les plages +900 et +800). Utile pour l'Europe : Estonie, Lettonie, Lituanie, Serbie, Albanie, Moldavie et Monténégro sont bloqués par défaut. Levée possible au cas par cas via Fin Support avec cas d'usage. Erreur typique : 13225 « region not permitted ». Appels depuis un numéro australien vers des gratuits : restreints.
- Message d'échec « Outbound call not delivered » avec raisons : numéro invalide, ligne occupée, rejeté, bloqué par l'opérateur, région non autorisée, pas de réponse. Contrôles préalables : destination restreinte, restriction système, pas de numéro enregistré, appel déjà en cours. Les résultats suivent l'attribut Last outbound call state.
- Les appels depuis un numéro gratuit qui s'arrêtent sans sonner viennent d'un filtrage opérateur : utiliser un numéro local, et établir la réputation du numéro.

### Appels Messenger et partage d'écran
- Seul un teammate peut initier ; le client doit être en ligne dans le Messenger sur le web. Voix (vidéo activable ensuite) ou vidéo. Le client reçoit un message pour rejoindre, accepte micro et caméra. Un indicateur rouge signale l'enregistrement. Mode navigation privée : échec.
- Partage d'écran possible côté client et côté teammate pendant la vidéo.
- Si le site hôte envoie des en-têtes CSP, ajouter `intercom-sheets.com` à la directive frame-src.

### CSAT des appels sortants
Après un appel sortant répondu, le client note de 1 à 5 au clavier. Réglage par défaut de l'espace (Settings > Channels > Phone, icône crayon, CSAT for outbound calls) et surcharge par numéro (Settings > Phone, section Outbound calls, Outbound CSAT, message personnalisé, langue de la voix de synthèse). Dès qu'on modifie manuellement un numéro, il ne suit plus le défaut de l'espace (piège fréquent). Pas de CSAT sur appel non répondu ni messagerie vocale. Notes visibles dans Call Details et dans le reporting CSAT existant.

### Routage et file d'attente
- Attribution équilibrée (Balanced Assignment) uniquement ; pas de round robin. Ordre de priorité des appels en attente : position d'équipe, niveau de priorité, délai avant rupture du SLA, ancienneté. Limite connue : avec plusieurs équipes secondaires, un appel récent peut passer avant un plus ancien.
- Routage par langue : seulement via des boîtes d'équipe distinctes et un choix IVR.
- Musique d'attente personnalisable (Settings > Phone Calls, fichiers MP3, ordre, lecture aléatoire, boucle) ou par étape Hold & Assign ; repli sur la playlist puis sur le défaut ; pas disponible sur Fin standalone.
- Dans les réglages du numéro, Routing doit être sur « Configure with a workflow » pour que le workflow gouverne le routage (cause fréquente d'appels hors horaires).
- Appel manqué : sonnerie de 30 secondes par défaut sans réponse ; appel refusé : refus actif.
- Appels depuis un numéro masqué acceptés : un nouveau lead à chaque appel, pas de rappel possible (Request a callback inopérant), impossible de les bloquer sauf en refusant. On ne sait pas quel numéro de l'espace le client a composé à l'origine.
- Perte de connexion Internet du teammate : l'appel reste actif 1 à 2 minutes pour se reconnecter, puis se termine ; fermer l'onglet coupe tout de suite.
- Sécurité des cartes bancaires : Intercom ne gère pas de façon sécurisée la saisie de cartes par téléphone ; on peut arrêter et reprendre l'enregistrement, et la règle de rédaction Credit Card (PAN) masque les numéros dans les transcriptions (pas dans l'audio en direct).
- Les clients peuvent par défaut répondre dans le Messenger à une conversation d'appel (Settings > Channels > Messenger > General, Let users reply to calls with a message). Désactivé : s'il existe un e-mail, la réponse du teammate part par e-mail, sinon le client ne la voit pas.
- Pas de masquage de numéro. Rapports historiques : appels terminés seulement, pas d'exploration par conversation. Le temps de wrap-up n'est pas un état d'appel : se contourner avec la métrique Teammate time away filtrée sur Away Reason = Call wrap up.
- Qualité audio : réseau filaire, éviter VPN, fermer extensions de navigateur, Chrome ou Edge ; Safari peut devenir silencieux avec plusieurs onglets Intercom (garder un seul onglet ou utiliser Chrome). Réputation du numéro (« Scam Likely ») : enregistrer le numéro auprès des fournisseurs d'analytique des opérateurs.

### Écoute des appels (Expert seulement)
Settings > Channels > Phone, activer l'écoute, puis donner la permission Can listen on calls à un rôle (Settings > Workspace > Teammates > Roles). Trois modes : Listen (personne ne l'entend, réversible), Coach (seul le teammate l'entend, réversible), Join call (tout le monde l'entend, irréversible). Statut du superviseur : coaching. Créer une vue Inbox avec Last inbound call state et Last outbound call state sur In progress. Si le bouton Listen in ne répond pas : autorisation du micro dans le navigateur et le système.

### Automatisations téléphoniques
- Déclencheur When a phone call ends (entrants et sortants, aussi sur tickets liés, pas déclenché si un teammate raccroche en cours d'appel, ni sur les fins d'IVR). Branchement par Last inbound call state (12 états : Answered, Answered by Fin, Ended by workflow, Voicemail left, Abandoned in voicemail, Abandoned on hold, Abandoned in queue, Abandoned routing, No answer, Abandoned in CSAT rating, Awaiting callback, Transferred to workflow) ou Last outbound call state (deux états : Answered, No answer). Exemples : trier les appels abandonnés en file, fermer automatiquement les appels répondus, rappeler les sans-réponse. Création : Fin AI Agent > Workflows > New workflow > Create from scratch.
- Pendant un appel : déclencheurs possibles Teammate changes the conversation state, Conversation is reassigned to another team, Teammate sends a message, Teammate adds a note, Conversation attribute changes. Seules les actions de fond sont permises (tag, règles, réassigner, snooze, note interne). Aucun message au client ni formulaire. Conversion en ticket seulement après la fin de l'appel ; les déclencheurs de ticket (A ticket is created, Teammate changes the state of a ticket) marchent sur les tickets issus d'appels.

### Tableau de bord Phone
Dashboard > onglet Phone, rafraîchi toutes les 60 secondes, filtrable sur 10 équipes au plus. Permission : Can view the phone dashboard, including callers outside their conversation access. Trois onglets : Live (file, appels actifs, wrap-up par défaut 30 s, fenêtre de rappel de 4 h par défaut, conformité SLA sur 30 minutes glissantes), Today (réinitialisé à minuit, histogramme de vitesse de réponse, courbe d'abandon), Weekly (comparaisons semaine sur semaine, carte de chaleur sur 28 jours, performance des agents). Onglets personnalisés : 20 personnels par teammate, 20 partagés par espace, 50 éléments par onglet, nom de 64 caractères maximum, sans historique d'audit pour les onglets partagés. Réglages : agrégation (médiane par défaut), seuil d'inactivité (30 minutes par défaut), Bot time (temps de Fin inclus dans le premier temps de réponse, activé par défaut). Équipes personnalisées en bêta ouverte : 50 par espace, 1 à 200 membres, nom de 60 caractères, composition évaluée en direct (modifier la composition modifie l'historique). Certaines mesures affichent un tiret sous filtre d'équipe. Épinglage d'un appel en attente sur un teammate (bouton Pin) : l'appel ne sonne que chez lui, pas d'expiration, tracé dans le journal d'activité de l'équipe. SLA de téléphone : créer une règle SLA avec cible Speed of Answer (Settings > Inbox > SLAs) et ajouter l'étape Apply SLA dans un workflow When customer calls ; sans cette étape, aucun minuteur ne tourne.

Sources : https://www.intercom.com/help/en/articles/8488920-make-outbound-calls, https://www.intercom.com/help/en/articles/9821308-monitor-live-calls, https://www.intercom.com/help/en/articles/15643922-automate-actions-when-a-phone-call-ends, https://www.intercom.com/help/en/articles/15643801-automate-actions-during-live-phone-calls, https://www.intercom.com/help/en/articles/16528347-what-is-the-phone-dashboard, https://www.intercom.com/help/en/articles/8488925-intercom-phone-faqs, https://www.intercom.com/help/en/articles/8488934-phone-pricing

---

## 2. Switch (passer du téléphone au chat)

### Ce que c'est
Quand un client appelle et que la ligne est saturée, il appuie sur une touche et reçoit un SMS avec un lien vers le Messenger, où la conversation continue. Objectif : réduire l'attente au téléphone. Réglage : Settings > Channels > Switch.

### Installation (deux méthodes)
- Renvoi d'appel : demander un numéro de renvoi (numéro US fourni par Intercom, invisible pour les clients, pas de vérification toll free, gratuit côté Intercom mais l'opérateur téléphonique de l'entreprise peut facturer le renvoi, surtout à l'international). Ajouter une option dans le serveur vocal interactif (IVR) du système téléphonique pour renvoyer vers ce numéro en transmettant l'identifiant de l'appelant d'origine (obligatoire pour envoyer le SMS). Message de remerciement en MP3 possible. Un guide existe pour configurer le renvoi depuis un flux Studio Twilio.
- API : un jeton Switch API et une requête HTTP POST avec le numéro en E.164 et d'éventuelles variables personnalisées qui deviennent des attributs de données client (CDA). Permet de router selon ce que le client a choisi dans l'IVR. Non compatible avec certains systèmes (cités : Aircall, Zendesk, TalkDesk).
- Bonne pratique : mettre Switch en option silencieuse d'abord (sans message audible), tester, puis ajouter l'annonce.

### Fonctionnement
- Le SMS vient d'un numéro US ; nom de l'entreprise affiché là où l'expéditeur alphanumérique est accepté. Texte modifiable dans toutes les langues (Customize the experience > Switch SMS). Langue déduite du navigateur, sinon de l'indicatif.
- La conversation n'est créée que quand le client envoie un message, pas à l'envoi du SMS ni au clic. Note interne « Inbound call from [numéro] switched to chat ». Lien court différent à chaque SMS (suivi du clic).
- Par défaut, un nouveau lead est créé. Option d'identifier les utilisateurs existants par numéro de téléphone ; fusion tentée seulement à l'arrivée de la conversation ; en cas de doublons, utilisateur vu en dernier. Les numéros collectés automatiquement exigent une vérification d'identité avant sujet sensible.
- Landline : Switch vérifie que le numéro reçoit les SMS, sinon demande un mobile (impossible au Canada où on ne détecte pas fixe ou mobile, ni pour numéros privés ou 0800).
- CSAT envoyé à la fermeture si activé.

### Automatisation
Workflow avec règle de page « Current page URL contains via.intercom.io », placé en priorité haute. Attribut From Phone Switch (invisible dans l'interface) pour router, combinable avec le téléphone (commence par un indicatif) et les CDA (installation API). Switch est un canal web : les workflows réutilisables avec étapes propres au téléphone (Hold and assign call, Send to voicemail, Ask for call rating, Pass to a phone reusable workflow, Forward call, Hang up, Request callback) ne sont pas utilisables.

### Suivi et coût
Settings > Channels > Switch > Monitor : Switched (a choisi de basculer) et Conversation Started (a écrit). Reporting : canal Phone switch.
Inclus dans l'offre Expert, pas de facturation par appel. Anciennes offres : facturation par palier selon les appels déviés, comptés dès que le client choisit de basculer, même s'il n'écrit jamais.
Seuls des numéros US de renvoi sont proposés. Pas de migration depuis un autre outil. Pas d'attribut permettant de repérer a posteriori un utilisateur arrivé par Switch (seule la conversation porte l'attribut).
Pays où le SMS Switch ne fonctionne pas : Cuba, Eswatini, Iran, Namibie, île Norfolk, Philippines, Qatar, Russie, Arabie saoudite, Syrie, Thaïlande, Tuvalu, Émirats arabes unis, Vietnam. Enregistrement d'identifiant d'expéditeur requis : Autriche (SMS non enregistrés bloqués depuis le 1er octobre 2026), Espagne (sinon SMS depuis un numéro US). Bloqué sur certains réseaux, dont la Tchéquie et la Roumanie. Irlande : étiquette « Likely Scam » possible. Taïwan et Inde : les liens raccourcis peuvent être filtrés.

Sources : https://www.intercom.com/help/en/articles/5997892-install-and-set-up-switch, https://www.intercom.com/help/en/articles/6065361-customize-the-switch-experience, https://www.intercom.com/help/en/articles/6065502-automate-switch-using-workflows, https://www.intercom.com/help/en/articles/6065515-monitor-switch-conversations-and-see-reports, https://www.intercom.com/help/en/articles/6065298-switch-faqs, https://www.intercom.com/help/en/articles/6960599-how-to-configure-call-forwarding-from-twilio-to-intercom-for-switch

---

## 3. Slack

### Deux usages distincts
1. Canal conversationnel : les messages clients dans des canaux Slack (communautés ou canaux partagés Slack Connect) créent des conversations Intercom ; Fin et les teammates répondent depuis l'Inbox et les réponses reviennent dans le même fil Slack avec nom et avatar.
2. Notifications à sens unique : l'étape Notify Slack d'un workflow poste dans un canal.
Un même canal ne peut pas être les deux à la fois.

### Connexion
Settings > Channels > Slack, authentifier l'espace Slack. Pas d'installation dans l'espace principal d'un compte Slack Enterprise Grid (utiliser un espace secondaire). Plusieurs espaces Slack peuvent se connecter à un même espace Intercom. Ajouter des canaux depuis Intercom (Add channels) ou depuis Slack (Members > Integrations > Add an app > Fin, ou `@fin`). Canaux privés : ajouter l'app dans le canal. Le forfait gratuit de Slack n'autorise que 10 apps. Slack n'existe pas dans Fin for platforms (par ex. Fin for Salesforce) : il faut un espace Intercom Suite. Disponible sur toutes les offres helpdesk, mais les Workflows (donc les notifications automatiques) seulement en Advanced et Expert, pas en Essential.

### Réglages de l'espace (Manage workspace)
- Data connectors : désactivés par défaut pour éviter de divulguer des données privées dans des canaux publics.
- Déclencheurs de conversation : chaque message (défaut), ou seulement sur mention d'un utilisateur ou d'un bot, sur réaction emoji (Unicode seulement, pas les emojis personnalisés), ou sur mot-clé (insensible à la casse). Les déclencheurs valent pour les messages et réponses dans un fil mais pas pour les anciens fils antérieurs à la connexion. Option pour autoriser certains bots à ouvrir des conversations.
- Excluded senders : jusqu'à 100 personnes et domaines par liste, au niveau espace ou canal. Les deux listes ne se cumulent pas (la liste du canal remplace celle de l'espace). Les domaines correspondent exactement (eu.example.com doit être ajouté à part) et dépendent de l'e-mail du profil Slack (souvent absent pour les invités Slack Connect). Un exclu qui répond dans un fil déjà lié reste synchronisé. Supprimer un canal efface sa liste.
- Création de lead ou rapprochement par e-mail avec un utilisateur existant.

### Fin sur Slack
Ajouter Fin au canal puis Fin AI Agent > Deploy > Chat, canal Slack, ou utiliser le modèle de workflow « Use Fin AI Agent over Slack » (permet de se passer du Messenger). Fin affiche des messages de chargement génériques. Tarification à la résolution identique pour tous les canaux (une réponse de Fin non escaladée compte comme résolution).

### Plusieurs espaces Intercom pour un Slack
Par défaut un espace Slack n'est conversationnel que pour un espace Intercom (les autres passent en notification seule). Mode multi-espaces activable en self-service (bascule Let this workspace handle Slack conversations alongside other Intercom workspaces) dans chaque espace Intercom concerné. Ensuite chaque canal doit être revendiqué (Claim channel, administrateurs seulement ; le premier espace gagne). Les messages privés (DM) sont désactivés dans ce mode, et une ré-authentification depuis un espace rafraîchit l'autorisation pour tous. Contradiction dans la documentation : la FAQ des notifications dit qu'un espace Slack ne peut pas se connecter à plusieurs espaces Intercom, alors que l'article de connexion décrit le mode multi-espaces ; c'est l'article de connexion, plus détaillé, qui reflète l'état actuel.

### Réponses, DM, tickets, diffusions
- Un teammate peut authentifier son propre compte Slack (permission Can manage workspace data) pour répondre sous sa propre identité. Les pièces jointes autres qu'images d'un teammate non authentifié apparaissent au nom du bot.
- Synchronisation des réponses de bots : désactivée par défaut, activable par le support.
- DM : démarrés uniquement par un teammate depuis l'Inbox, un client ne peut pas en initier ; impossible de déplacer une conversation de canal vers un DM.
- Tickets : pas de création depuis Slack ; un teammate envoie un formulaire de ticket (⌘K ou Ctrl K, Send a ticket form) ou crée le ticket depuis l'Inbox, ou un workflow envoie le formulaire. Les changements d'état sont publiés dans le fil. Un workflow Convert to ticket ne génère pas de titre ni de description.
- Broadcasts : Outbound > Messages > New message > Broadcast, un ou plusieurs canaux, envoi immédiat ou programmé ; texte seulement (pas d'images ni de pièces jointes) ; rapports Sent et Replied ; les non administrateurs ont besoin de la permission Can bulk message visitors, leads and users (sièges Full) pour envoyer.

### Notifications (Notify Slack)
Choisir le canal, régler son but sur Post Slack notifications only (Settings > Channels > Slack, Channel settings), puis ajouter l'étape Notify Slack dans Fin AI Agent > Workflows. Modèle de message fixe, mais choix des attributs de conversation personnalisés à inclure (les attributs standard sont inclus d'office, les valeurs vides affichent « (not set) »). Les notifications suivantes pour la même conversation tombent dans le fil. Une réponse dans le fil n'est pas renvoyée dans Intercom. Exemples : compte clé, sentiment négatif, demande de fonction, VIP. Étape aussi disponible dans les Inbox Rules (ancien système). Piège : chaque branche du workflow, y compris Else, doit contenir l'étape ; après migration vers un nouvel espace Slack, retirer et rajouter l'étape.

### Limites et sécurité
Pas de réaction aux messages Slack depuis l'Inbox ; mise en forme partielle ; pas de traduction IA ni de collecte d'attributs ; boutons de réponse de workflow non cliquables par un humain (réponses libres acceptées) ; pas d'e-mail de relance comme au Messenger ; pas de reçus de lecture. Dans un canal public, les CDA partagés sont visibles de tous, et le message d'attente (expected reply time) révèle l'e-mail du client à tout le canal, sans moyen de restreindre : désactiver ces automatisations pour Slack.

Sources : https://www.intercom.com/help/en/articles/11534476-connect-your-slack-channel, https://www.intercom.com/help/en/articles/12556780-set-up-slack-notifications, https://www.intercom.com/help/en/articles/12556775-broadcast-messages-on-slack

---

## 4. WhatsApp

### Ce que c'est et plan
Canal payant disponible sur Essential, Advanced et Expert. Fonctionne uniquement avec la WhatsApp Business Platform (API), pas avec l'application WhatsApp ni WhatsApp Business. Facturation par message selon la catégorie et le pays du destinataire (tarifs de Meta), via la ligne de crédit d'Intercom : impossible d'ajouter son propre moyen de paiement tant que le numéro est connecté à Intercom. Un numéro connecté à Intercom ne peut pas servir en même temps à l'API Meta en direct. Anciennes offres : module WhatsApp requis ; à partir du 1er décembre 2026, les anciennes offres incluent jusqu'à 100 000 messages WhatsApp par mois, services compris. Essais gratuits : 100 messages sur 30 jours glissants. L'usage se suit dans Settings > Subscription > Usage.

### Prérequis
- Compte Meta Business vérifié (sans vérification, on peut connecter un profil mais pas utiliser le numéro), profil WhatsApp Business, numéro valide non lié à un autre profil WhatsApp, raison sociale, adresse et nom d'affichage correspondant à la raison sociale, double authentification désactivée en cas de migration. Compte Facebook existant avec accès administrateur au Business Manager (un compte tout neuf ne peut pas créer de Business Manager).
- Devise : le compte WhatsApp Business (WABA) doit être en dollars américains (USD), exigence d'Intercom ; Meta ne permet pas de changer la devise après création, et impose en général la devise de la région. Un WABA en autre devise oblige à en créer un nouveau en USD et y migrer le numéro. Pour des clients suisses ou européens, c'est un point d'attention.
- Un numéro utilisé dans l'application mobile doit d'abord être supprimé de l'application (historique perdu, retour à l'application impossible ensuite). Un numéro chez un autre fournisseur d'API peut être migré. La nouvelle option de Meta de partager un numéro entre fournisseurs n'est pas prise en charge. Un même numéro ne peut pas servir à la fois à WhatsApp et à Intercom Phone.
- Certains secteurs sont refusés par WhatsApp.

### Connexion
Settings > Channels > WhatsApp > Connect WhatsApp business number : parcours Meta (compte Business, compte WhatsApp Business, profil avec description, secteur, numéro). Statut Pending puis Approved. Vérification de l'entreprise : jusqu'à 48 heures ou plus. En attendant : 250 conversations initiées par l'entreprise sur 24 heures glissantes et 2 numéros maximum (la FAQ parle de 10 numéros de test : écart entre pages). Les paliers d'envoi de WhatsApp (trois niveaux, en clients uniques par 24 h glissantes) démarrent bas et montent avec la qualité. Le nom d'affichage doit être soumis à Meta (Edit puis Save dans WhatsApp Manager) ; tant qu'il n'est pas approuvé, l'envoi sortant reste bloqué ; revue en quelques heures à quelques jours. Un changement de nom d'affichage ne se reflète dans Intercom qu'après déconnexion et reconnexion. Profil d'entreprise (photo, statut, e-mail, adresse, site) dans Set your business profile.
Plusieurs numéros possibles (Add WhatsApp business number), à condition d'être sous deux comptes WhatsApp Business distincts pour la bascule Messenger vers WhatsApp (un seul compte cible par espace). Test : Get a link or QR code, Message links.
Partage : lien de message ou code QR avec texte prérempli.

### Utilisation
- Réception : texte, images, pièces jointes, GIF et vidéos, audio et notes vocales, localisations. Envoi : texte et emojis, images, pièces jointes, macros texte (les macros perdent images, mise en forme, listes ; liens entre parenthèses). Pas de conversations de groupe ni d'appels WhatsApp. Pas de tickets ni de formulaires depuis WhatsApp (créer le ticket depuis l'Inbox et le lier). CSAT possible mais sans commentaire. Impossible de désactiver la zone de saisie, donc un bouton de réponse peut être contourné par un texte tapé (prévoir une branche).
- Notes vocales du client : transcrites automatiquement, lisibles par l'équipe, utilisables par Fin et recherchables. Réponse en note vocale (bêta ouverte) : bouton dans l'éditeur, 15 minutes et 16 Mo maximum, pas de texte combiné, transcription en arrière-plan (sinon le texte « Sent an audio clip » reste), disponible sur sièges collaborateurs aussi ; navigateurs Chrome, Firefox, Edge, Safari 17 et plus ; l'admin peut désactiver l'insert.
- Bascule depuis le Messenger : Switch from Messenger to WhatsApp (code QR), uniquement si les heures de réponse sont affichées en horaires d'ouverture ; pas dans les Workflows ; raccourci ⌘/Ctrl K, Use Continue on WhatsApp.
- Nouvelle conversation : seuil réglable (minutes, heures, jours) avant de traiter un message comme nouvelle conversation. Fusion de leads : par numéro WhatsApp si Identify existing users est activé (désactivé par défaut) ; fusion aussi via l'API REST.
- Fenêtre de 24 heures (customer care window) : au-delà de 24 heures après le dernier message du client, seuls des modèles approuvés peuvent être envoyés ; le client qui répond rouvre 24 heures. Fin respecte les mêmes règles.
- Workflows : déclencheur « Customer sends their first message » avec condition WhatsApp Business number.
- API : on peut répondre via l'API REST à une conversation WhatsApp, mais ni démarrer une conversation WhatsApp ni envoyer de modèle ; hors fenêtre de 24 h, le message n'est pas livré. Impossible d'écrire à un contact absent d'Intercom.
- Latence : quasi temps réel.

### Modèles de messages
- Création : Settings > Channels > WhatsApp > Create and manage message templates, ou WhatsApp Manager. Catégories Utility, Authentication, Marketing (Marketing doit être activé explicitement pour l'espace ; la FAQ ne cite que Utility et Authentication, écart entre pages). Revue en général de quelques minutes.
- Contenu : texte seul (en-tête facultatif) et boutons de réponse rapide ; pas d'images ni de médias riches ; un seul lien statique, pas de liens dynamiques. Variables numériques `{{1}}` seulement (les noms descriptifs échouent) ; variables dans les modèles utilisées seulement depuis Outbound > Messages par défaut, à activer par le support pour l'Inbox. Caractères spéciaux limités dans les paramètres. Un modèle par langue : filtrer par langue pour les voir. Un modèle absent d'Intercom : vérifier approbation, absence de médias, langue, rafraîchir, ou rééditer et resoumettre.
- Éviter la reclassification en Marketing : pas de langage promotionnel, pas de personnalisation excessive, pas de média, objectif de support ou transactionnel explicite.

### Messages sortants (Outbound)
Outbound > New message > WhatsApp ; choisir l'expéditeur, à qui attribuer les réponses, le numéro, le modèle et la langue. Fonctionne en envoi ponctuel, événementiel et dans les Series. Utilise l'attribut Phone en E.164. Marketing : plafonnement possible par WhatsApp, messages vers numéros US bloqués, frais même en cas d'échec, opt-in obligatoire. Suivi : stats Sent et Issues. Problèmes connus : intégration absente, module non disponible, erreur API WhatsApp, numéros invalides, plafond mensuel dépassé, limites imposées par Meta. Autres langues : il faut une version approuvée du modèle dans cette langue.
Échecs types : plafond de fréquence marketing par destinataire (erreur 131049, attendre au moins 24 h ou passer à un modèle utilitaire ou un autre canal), refus des messages marketing par le destinataire, expérience de plateforme WhatsApp qui bloque les modèles marketing, destinataire incapable de recevoir (131026 : numéro non enregistré, conditions non acceptées, application trop ancienne), 133010 (numéro non enregistré sur l'API Cloud), média non pris en charge, compte verrouillé, action en attente chez Meta.

### Dépannage et retrait
Erreurs de configuration fréquentes : numéro déjà enregistré ailleurs (migration, code non envoyé, WABA non partagé, 2FA, nom d'affichage refusé, devise, problèmes de paramètres Meta, code 23881 « votre entreprise ne respecte pas la politique de WhatsApp », erreur 100 sur image sans URL HTTPS publique). Les erreurs de vérification de l'entreprise Meta se règlent auprès du support de Meta. Retrait : supprimer le numéro dans WhatsApp Manager ne le libère pas du WABA ; pour l'utiliser ailleurs il faut créer un nouveau WABA et migrer le numéro.

Sources : https://www.intercom.com/help/en/articles/5454490-connect-your-whatsapp-channel, https://www.intercom.com/help/en/articles/9881518-connect-multiple-whatsapp-business-numbers, https://www.intercom.com/help/en/articles/9881302-create-whatsapp-message-templates, https://www.intercom.com/help/en/articles/9881269-open-whatsapp-from-your-product, https://www.intercom.com/help/en/articles/9881312-using-whatsapp-as-a-channel, https://www.intercom.com/help/en/articles/9881317-use-your-whatsapp-business-number-in-workflows, https://www.intercom.com/help/en/articles/8632040-outbound-whatsapp-messages, https://www.intercom.com/help/en/articles/15082244-reply-with-voice-notes-on-whatsapp, https://www.intercom.com/help/en/articles/9230920-troubleshooting-whatsapp-errors, https://www.intercom.com/help/en/articles/9067468-whatsapp-faqs, https://www.intercom.com/help/en/articles/15921482-whatsapp-message-failure-troubleshooting

---

## 5. SMS

### Ce que c'est
SMS bidirectionnel natif (pas de fournisseur SMS séparé) : campagnes et messages transactionnels via Outbound et Series, conversations dans l'Inbox, gestion du consentement et conformité. Un module SMS est requis (facture selon les numéros actifs et les segments envoyés ou reçus). Pas disponible dans un espace de test. Pas d'API SMS, pas de code court (short code), pas de RCS, pas de groupes, pas de reçus de lecture ni de taux d'ouverture (seulement l'état Delivered).

### Pays et numéros (point critique pour l'Europe)
Seulement quatre pays : États-Unis (gratuit ou local 10DLC), Canada (local), Royaume-Uni (mobile local), Australie (mobile local). Un numéro n'envoie que vers son propre pays (un numéro US vers un mobile canadien échoue, et l'échec est facturé). Des demandes pour d'autres pays peuvent être faites pendant la configuration. Il n'existe donc pas de numéro SMS suisse ou de l'UE dans ce canal. UK et Australie : documents légaux et passage par le support ; réservés aux clients sur facturation annuelle d'une offre standard (Essential, Advanced, Expert), pas à l'Early Stage. L'activation d'un pays achète un numéro aléatoire.
Portage d'un numéro existant (par exemple depuis un autre fournisseur) : US gratuit et local, UK et Australie mobile, Canada local ; délai de 1 à 6 semaines ou plus ; irréversible en pratique ; le renvoi depuis un autre fournisseur n'est pas pris en charge.

### Configuration (Settings > Channels > SMS)
1. Ajouter un pays (Add new country, Activate), choisir le numéro, Confirm activation.
2. Facultatif : capacités téléphone du numéro (Settings > Channels > Phone).
3. 2-way SMS (activé par défaut) : tout message sans mot-clé reconnu crée une conversation Inbox ; nécessite des sièges Inbox ; réglage global tout ou rien.
4. Réponses automatiques par mot-clé (non créables sur mesure ; on édite les réponses par défaut, texte seul sans emoji ni attribut, moins de 160 caractères conseillé). Pour des mots-clés personnalisés, utiliser un workflow par canal.
5. Aperçu : aux US, premier SMS depuis Outbound ; ailleurs, SMS d'aperçu de bienvenue.
- Un appel vers le numéro SMS joue un message vocal « numéro SMS seulement » non modifiable.

### Conformité aux États-Unis
- Numéros gratuits : vérification obligatoire depuis le 15 mai 2022, soumise par Intercom pendant l'activation, 8 à 10 jours ouvrés. Un numéro gratuit par entreprise est cité comme vérifié. Exige politique de confidentialité, conditions, consentement (cases décochées par défaut, consentement séparé du marketing, mentions « Msg & data rates may apply », HELP, STOP). Causes de refus : site incohérent, consentement insuffisant, nom d'entreprise ne correspondant pas, secteur restreint. Resoumission possible.
- Numéros locaux (10DLC) : enregistrer une marque (Brand) et une campagne par espace (Settings > Channels > SMS > US local (10DLC) registration, cinq étapes). Type de marque : Low volume standard (moins de 6 000 segments par jour, plafonné à 2 000 segments par jour chez T-Mobile) ou Standard (6 000 et plus, vérification jusqu'à 7 jours, plafond T-Mobile de 2 000 à 200 000 par jour), non modifiable ensuite. Prérequis : raison sociale exactement comme sur la lettre fiscale IRS, EIN, site public, représentant autorisé, e-mail de marque sur le domaine de l'entreprise, politique de confidentialité, conditions, page d'opt-in, 2 à 5 exemples de messages. Campagne : relue par Intercom sous 2 jours ouvrés, puis par les opérateurs 5 à 7 jours ouvrés ou plus (7 à 9 au total) ; débit d'environ 225 messages par minute en Low volume mixed. Les messages depuis un numéro local échouent tant que la campagne n'est pas approuvée. Un seul enregistrement par espace (toutes marques Intercom confondues). Certains espaces exigent une migration préalable (coupure d'environ 1 heure possible). Secteurs non enregistrables : cannabis, jeux d'argent, prêts, recouvrement, cryptomonnaie, armes, tabac, contenu adulte.
- STOP est final aux US : plus aucun SMS vers ce destinataire depuis ce numéro, y compris le support.
- Règles générales : TCPA (dommages de 500 $ par SMS, 1 500 $ en cas d'infraction connue), consentement implicite, exprès, exprès écrit (requis pour le promotionnel), RGPD, ePrivacy et CASL mentionnés ; pas d'envoi promotionnel entre 21 h et 8 h ; contenus interdits aux US (SHAFT, cannabis, etc.). Intercom donne de l'information générale, pas de conseil juridique.

### Envoi
- Outbound > New message > SMS : éditeur avec liens complets (non raccourcis automatiquement), emojis, attributs ; compteur de segments (160 caractères en GSM-7 pour un segment simple, 153 par segment au-delà ; 69 caractères avec emoji, 67 par segment au-delà ; limite de 1 600 caractères vus, erreur au-delà de 1 800). Le nom de l'espace est ajouté en tête par défaut. Opt-out obligatoire pour le marketing.
- Filtrage géographique automatique de l'audience selon les pays activés. Plusieurs numéros par pays possibles (choix du numéro dans l'Inbox ou « 2-Way Phone Number » en campagne, un numéro par pays par message ; Brands pour choisir par marque ; chaque numéro supplémentaire se vérifie séparément). Routage entrant par l'attribut Workspace SMS phone number.
- Heures calmes (Quiet Hours) : réglage d'espace, non désactivable globalement ; un SMS déclenché pendant les heures calmes est abandonné, pas mis en file ; désactivable message par message ; sans fuseau, le fuseau de l'espace s'applique. Elles touchent aussi les réponses de Fin. Series : vérification environ toutes les 30 minutes, nouveaux utilisateurs vérifiés plus souvent pendant 2 heures.
- Plafond mensuel d'envoi par défaut : 10 000 messages, après quoi l'envoi sortant est bloqué (augmentation par le support).
- Depuis l'Inbox : Create new > Conversation > SMS, contact existant obligatoire (pas de saisie de numéro libre). Contenu : texte et liens (envoi), images en réception seulement, pas de GIF ni de vidéo ni d'apps ; macros réduites au texte.

### Réception et conversations
- Une seule conversation SMS ouverte par client. Réponse à un SMS sortant : l'ancienne conversation est fermée et une nouvelle est créée, sauf si Outbound SMS in open conversations (bêta ouverte, défaut pour les espaces créés à partir du 28 octobre 2026) est activé : le SMS rejoint la conversation ouverte ou en snooze, sans changer d'assigné ni compter comme réponse ; ne s'applique pas aux envois par API, aux conversations fermées ou aux conversations de 10 000 parties et plus. Autres messages entrants : ajoutés à la conversation si fermée depuis moins de 5 jours, sinon nouvelle conversation.
- Tapbacks (réactions iPhone et Google Messages) affichés comme réactions (Beta, anglais, espagnol, portugais, inbound seulement), sans rouvrir la conversation ni déclencher workflow ou Fin ; les workflows qui agissent sur le texte d'un tapback cessent de s'exécuter.
- Entrant depuis un autre pays : réception possible, réponse seulement si un numéro est activé dans ce pays.
- Mots-clés par défaut : désabonnement (STOP et variantes), réabonnement (START et variantes), aide (HELP, INFO), mot-clé inconnu.
- Consentement : abonnements SMS (Settings > Outbound > Subscriptions), type Opt-In (conseillé, requis pour le marketing) ou Opt-Out non modifiable après création, centre de préférences SMS, app de formulaire d'opt-in dans les messages in-app (pas dans l'Inbox ni l'e-mail sortant), mise à jour manuelle, en masse ou par API des abonnements, filtre Subscription opt-ins.
- Rapports : liste Outbound filtrée sur SMS, rapports Sent, problèmes de livraison (landline, trop long, trop de messages planifiés, numéro injoignable, désabonné chez l'opérateur, opérateur surchargé, pays non pris en charge) et réponses par groupe de mots-clés ; données dans le rapport d'engagement et l'export CSV.
- Plusieurs marques sur un seul numéro : déconseillé (blocage possible, amendes) ; numéros dédiés par marque via Settings > Workspace > Brands.

Sources : https://www.intercom.com/help/en/articles/6311168-2-way-sms-explained, https://www.intercom.com/help/en/articles/17885914-us-local-10dlc-registration, https://www.intercom.com/help/en/articles/6311176-connect-your-sms-channel, https://www.intercom.com/help/en/articles/6311183-us-toll-free-verification, https://www.intercom.com/help/en/articles/6311186-creating-and-sending-sms, https://www.intercom.com/help/en/articles/6311193-handling-inbound-sms-and-responses, https://www.intercom.com/help/en/articles/6311194-sms-in-the-inbox, https://www.intercom.com/help/en/articles/15888057-use-multiple-sms-phone-numbers-per-country, https://www.intercom.com/help/en/articles/6311178-staying-compliant-with-sms, https://www.intercom.com/help/en/articles/6311202-sms-consent-management, https://www.intercom.com/help/en/articles/6311197-outbound-sms-reporting, https://www.intercom.com/help/en/articles/6311204-country-and-phone-number-management-for-sms, https://www.intercom.com/help/en/articles/6311206-sms-faqs

---

## 6. Facebook

Messages privés de pages Facebook dans l'Inbox. Gratuit, application de l'App Store d'Intercom, offres Advanced ou Expert. Prérequis : accès administrateur à la page ; pour reconnecter ou connecter, rôle administrateur, éditeur ou modérateur sur la page et double authentification activée sur le compte Facebook.

- Seuls les messages privés arrivent (pas les publications sur le mur). L'expéditeur devient un lead avec nom et photo ; pas d'e-mail (identifiant de la forme `ID@facebook.com`) ; fusion en utilisateur Intercom impossible. Une page ne se connecte qu'à un seul espace Intercom (sinon échecs de livraison).
- Pris en charge : images, pièces jointes, audio, vidéos, localisation, stickers, GIF et messages de bots reçus. À l'envoi : texte et images seulement. Pas d'apps Messenger. CSAT collecté par réponse textuelle. Macros, Workflows (After a customer sends their first message), règle de page par URL de la page.
- Synchronisation pouvant avoir jusqu'à 10 minutes de retard. Après plus de 5 jours depuis la fermeture, une réponse du client ouvre une nouvelle conversation ; seule la plus récente accepte une réponse.
- Fenêtre de réponse : 7 jours après le dernier message du client pour les teammates, 24 heures pour les messages automatiques (Fin, workflows). Passé ce délai, on peut répondre depuis Facebook directement.
- Dépannage : cliquer sur Reconnect to Facebook plutôt que désinstaller ; accorder toutes les permissions ; reconnecter les pages une par une ; jeton invalidé par un changement de mot de passe ; essayer une fenêtre privée ; l'administrateur qui a connecté doit garder rôle et 2FA. Erreurs côté Facebook : « This person cannot receive messages right now » (erreur 551, utilisateur bloquant la page ou compte désactivé), « Permissions disallow messaging this user », « another app is controlling this thread » (désactiver les autres intégrations), « Could not link Intercom to Facebook ». Les diffusions Facebook rouvrent les conversations. L'intégration n'apparaît « connectée » que pour le teammate qui l'a installée (simple affichage, rebuild prévu). Depuis le 15 septembre 2026, des images en double peuvent apparaître (anomalie en cours d'enquête). Primary receiver : définir Intercom comme récepteur principal.

## 7. Instagram

Messages privés Instagram dans l'Inbox. Gratuit, offres Advanced ou Expert. Prérequis : compte professionnel Instagram lié à une page Facebook dont on est administrateur ou modérateur ; autoriser l'accès aux messages pour les outils connectés dans Instagram et activer Allow access to Instagram messages in Inbox sur la page. Un compte Instagram ne s'attache qu'à un espace à la fois (la nouvelle connexion déconnecte l'ancienne). Plusieurs comptes possibles. Réglages : recevoir ou non les réponses aux stories et les mentions de stories ; pas de messages pour commentaires de publications ; réponses d'attente activables.
- Un lead est créé au premier message ; ne pas fusionner avec des utilisateurs existants (erreurs). Envoi : texte, emojis, macros, 1 000 caractères maximum ; pas de démarrage de conversation depuis l'Inbox ; pas d'images ni de fichiers (envoyer un lien). Fenêtre de 7 jours pour les teammates, 24 heures pour bots et automatisations. Nouvelle conversation après 5 jours depuis la fermeture. Une réponse faite directement sur Instagram apparaît comme venant du bot ou du workflow.
- Workflows : déclencheur Customer sends any message avec canal Instagram, attributs From Instagram et Instagram Business account. Reporting : Channel is Instagram.
- Dépannage : jetons invalides, permissions Meta (rôles Moderator, Editor ou Admin, permissions `instagram_basic` et `instagram_manage_messages`, Advanced messaging), connexions résiduelles ; le plus important est de déconnecter puis reconnecter le compte. Synchronisation jusqu'à 10 minutes.

## 8. Discord

Connecter un serveur Discord : Settings > Channels > Discord, authentifier et ajouter à un serveur, Add channels. Les messages clients créent des conversations avec une icône Discord ; réponses de teammates et de Fin dans le même fil avec nom et avatar, pièces jointes et mise en forme. Fils privés : clic droit > Apps > Intercom > Create Private Conversation. Limites : si le seuil de vérification du bot Discord est atteint, Fin ne peut plus être ajouté à de nouveaux serveurs ; listes imbriquées non prises en charge ; 10 webhooks maximum par canal Discord. Canaux privés : donner au rôle et au membre Intercom la permission View Channel.

## 9. Telegram

- Connexion (admin) : créer un bot via @BotFather, copier le jeton, Settings > Channels > Telegram > Connect ; webhook enregistré, tracé dans le Teammate Activity Log. Plusieurs bots possibles ; un bot ne se connecte qu'à un seul espace. Déconnecter supprime définitivement jeton et secret de webhook (il faudra régénérer le jeton). Marque (multibrand) assignable par bot. Attribut en lecture seule Telegram bot (conversations créées à partir du 12 août 2026, pas d'historique, pas dans l'API publique) pour le routage ; un seul workflow visible par conversation à la fois.
- Client : texte riche, photos, vidéos, documents, audio, notes vocales, notes vidéo, animations ; une modification de message arrive comme note d'opérateur. Teammates et Fin : texte, photos, documents ; réponses rapides et CSAT en claviers intégrés ; formulaires de ticket via Telegram Login Widget (domaine à définir par bot avec `/setdomain` : app.intercom.com, app.eu.intercom.com ou app.au.intercom.com selon la région). Limites : 4 096 caractères par message, 1 024 pour les légendes, 64 octets pour les options. Pas de notes vocales ni vidéo en sortie, stickers ignorés en sortie, pas de reçus de lecture, environ 30 messages par seconde au total et 1 par seconde par conversation. Les réponses faites directement dans Telegram ne se synchronisent pas.
- Contacts : créés comme leads (identifiant numérique et nom seulement) ; un contact ne se lie qu'à un compte Telegram par bot, et fusionner deux contacts liés nécessite le support. Une conversation par utilisateur. Diffusions : sélecteur From bot si plusieurs bots.

Sources (Facebook, Instagram, Discord, Telegram) : https://www.intercom.com/help/en/articles/326-connect-your-facebook-channel, https://www.intercom.com/help/en/articles/16920675-troubleshoot-facebook-integration-issues, https://www.intercom.com/help/en/articles/6139045-connect-your-instagram-channel, https://www.intercom.com/help/en/articles/14136689-connect-your-discord-channel, https://www.intercom.com/help/en/articles/15690843-how-telegram-conversations-work-in-intercom, https://www.intercom.com/help/en/articles/15690842-setting-up-telegram-in-intercom

---

## Pour MEGGA

### Ce qui pourrait servir
- Slack et réseaux sociaux : MEGGA a déjà support@megga.ai dans Intercom ; ajouter un canal communautaire (Slack, Discord, Telegram) ou Instagram, Facebook est possible sans coût d'application (Facebook et Instagram sont gratuits sur Advanced ou Expert). Telegram et Discord n'ont pas de plan indiqué dans les pages lues. Telegram s'installe en trois champs (jeton de bot) et limite les contacts à des leads sans e-mail : l'identification du titulaire par son identifiant de support `MG-XXXX-XXXX` devrait être demandée dans le fil.
- Téléphone : numéro suisse local à 1,15 $ par mois et 0,016 $ la minute entrante (au 01.12.2026) ; Switch n'apporte rien si MEGGA n'a pas de ligne téléphonique à décharger. Phone exige l'Inbox web, pas d'application mobile, et les offres récentes.
- Notifications internes : l'étape Notify Slack permet d'alerter l'équipe (refus de paiement, demande de remboursement) sans lire le contenu des agents des titulaires, à condition de ne mettre que des attributs chiffrés ou d'état dans le message.
- Appel sortant CSAT, écoute des appels et tableaux de bord téléphone : utiles seulement si MEGGA ouvre un support téléphonique ; l'écoute et le coaching exigent l'offre Expert.

### Ce qu'il ne faut pas confier à Intercom
- Le contenu des agents des titulaires : les canaux Slack, Telegram et WhatsApp stockent le texte des échanges chez Intercom et chez la plateforme du canal (Meta, Slack). Ne jamais y router ce que l'agent lit ou écrit pour le titulaire.
- Carte bancaire par téléphone : Intercom ne gère pas de saisie ou de stockage sécurisés de cartes par appel (arrêt de l'enregistrement possible, mais le teammate entend tout). MEGGA passe par Stripe Checkout et le portail client : ne jamais prendre de carte par appel.
- Canaux publics Slack : les CDA et l'e-mail du client (message d'attente) deviennent visibles de tout le canal. Garder Data connectors désactivés et couper les messages d'attente pour Slack.

### Risques et limites propres à MEGGA (Suisse et Europe, CHF et EUR)
- SMS : quatre pays seulement (États-Unis, Canada, Royaume-Uni, Australie). Aucun numéro SMS suisse ou de l'UE ; un SMS d'Intercom ne peut donc pas desservir la base suisse ou européenne de MEGGA. Inscription US 10DLC de 7 à 9 jours ouvrés, avec EIN américain : sans entité américaine, inutilisable. Plafond de 10 000 SMS par mois, heures calmes qui abandonnent les messages (pas de mise en file), pas d'API SMS.
- WhatsApp : WABA obligatoirement en dollars (USD) alors que Meta impose en général la devise de la région : un client suisse ou européen doit créer un compte dédié en USD ; vérification d'entreprise Meta de 48 heures et plus ; facturation par message selon catégorie et pays, sur la ligne de crédit d'Intercom ; modèles uniquement en texte, un seul lien statique, pas de média ; fenêtre de 24 heures ; Marketing bloqué vers les numéros US ; un numéro WhatsApp ne peut pas être aussi un numéro Intercom Phone ni être utilisé sur l'API Meta en direct. Connecter un numéro que MEGGA utilise déjà ailleurs à WhatsApp d'Intercom l'en retire (un seul enregistrement actif par numéro) : décision à prendre explicitement.
- Téléphone : impossible d'utiliser un numéro ou un opérateur extérieur ; tout numéro doit être acheté ou porté chez Intercom (portage 4 à 6 semaines hors US) ; appels sortants bloqués par défaut vers plusieurs pays d'Europe de l'Est et des Balkans (Estonie, Lettonie, Lituanie, Serbie, Albanie, Moldavie, Monténégro), levée sur demande ; enregistrements facturés par minute (0,0035 $) et soumis à la confidentialité des titulaires.
- Hébergement et données : Phone, Intercom en général sont disponibles sur espaces US, UE et Australie ; la page Telegram indique des domaines app.eu.intercom.com pour l'Europe. Les pages lues n'abordent ni la nLPD, ni la durée de conservation, ni la suppression des messages : à vérifier dans les pages légales et de sécurité d'Intercom avant de router des échanges de titulaires.
- Transmission de l'identité : Facebook, Instagram, Telegram et WhatsApp créent des leads sans e-mail (ou avec un numéro) ; pour relier un échange à un titulaire, l'agent de support devra demander l'identifiant `MG-XXXX-XXXX` ou l'adresse et ne rien divulguer avant vérification (Switch rappelle de vérifier l'identité avant de parler de sujets sensibles quand le numéro a été collecté automatiquement).

### Coûts à garder en tête (prix au 01.12.2026, à revérifier)
- Gratuits : Facebook, Instagram (Advanced ou Expert), Slack (toutes offres helpdesk, notifications automatiques en Advanced ou Expert).
- À l'usage : Phone (numéro à 1 $ à 1,25 $ par mois pour les pays européens courants, minutes entrantes de 0,012 $ à 0,016 $, minute Messenger 0,03 $, enregistrement 0,0035 $, sortant selon destination), WhatsApp (par message selon catégorie et pays, 100 000 messages par mois inclus sur anciennes offres à partir du 1er décembre 2026), SMS (module, numéros et segments).
- Offre Expert : écoute des appels, Switch inclus.

### Contradictions et écarts relevés entre pages
- Slack : FAQ des notifications (un espace Slack ne se connecte pas à plusieurs espaces Intercom) contre article de connexion (mode multi-espaces possible).
- WhatsApp : 2 numéros et 250 conversations en attente de vérification (page de connexion) contre test avec 10 numéros (FAQ) ; modèles Utility, Authentication et Marketing (pages de modèles et d'envoi) contre Utility et Authentication seulement (FAQ).
- SMS : deux pages de numéros SMS (« Local Mobile » au Canada et en UK selon le tableau de la FAQ, « Local » selon la page de gestion) ; sans conséquence pour MEGGA.
