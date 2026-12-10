# Apps et intégrations d'Intercom (App Store, Stripe, Slack, Jira, Salesforce, HubSpot, Shopify, data connectors, custom objects)

Relevé le 01.12.2026 d'après la documentation officielle d'Intercom.

Lot de 64 pages. Ordre de la fiche : le cadre général (App Store, apps maison, apps tierces, développeurs), puis Stripe en détail, puis les data connectors et custom objects (le vrai moyen d'agir dans un système externe), puis chaque intégration, puis les petites apps, puis la section Pour MEGGA.

---

## 1. Le cadre : App Store et trois familles d'apps

### Ce que c'est
L'App Store d'Intercom (Settings > Integrations > App Store) liste des apps publiques. On filtre par équipe (For sales teams, For marketing teams, For support admins, For support agents), par catégorie (Analytics, Automation, Lead capture, Customer feedback, Data and automation, Screen capture), par produit Intercom compatible (filtre Works with : Messages, Inbox, Messenger) ou par recherche. Installer une app : cliquer l'app, suivre les étapes, **Install now**. Les coéquipiers sont prévenus automatiquement. La fiche de chaque app indique Free, Trial for free, Some features free ou Paid. Pour les prix, il faut s'adresser à l'éditeur.

### Trois types d'apps (côté développeur)
1. Apps produit qui se connectent à Intercom, sans écran propre (Google Analytics, Slack). Elles échangent des données et agissent via l'API.
2. Apps dans le Messenger : petits widgets affichables dans l'accueil du Messenger, partageables dans une conversation, ou insérés dans un message sortant (Statuspage, Shopify Order Status). Certaines n'existent que dans un de ces trois endroits.
3. Apps dans l'Inbox : widgets de la barre latérale de conversation, visibles de l'équipe seulement. Exemple : l'app Stripe de l'Inbox. Certaines peuvent aussi envoyer une app Messenger dans la conversation.

Pour épingler une app Inbox : dans la barre latérale droite d'une conversation, **Edit apps**, puis l'icône d'épingle à côté de l'app.

Public ou privé : une app publique est faite pour d'autres entreprises et apparaît dans l'App Store sous le nom de son éditeur. Une app privée reste dans le seul espace de travail de son créateur. Une app privée ne devient publique que par soumission et validation.

### Qui supporte quoi
- Apps first-party (construites par Intercom) : le support Intercom aide pour l'installation, la configuration dans Intercom, le dépannage des fonctions et les problèmes techniques de l'app. Il n'aide pas pour la configuration du système externe (par exemple régler Salesforce, des workflows HubSpot ou un espace Slack), ni pour des questions générales sur les plateformes tierces, ni pour comparer des outils concurrents.
- Apps tierces : support exclusivement chez l'éditeur. Intercom ne traite ni installation, ni configuration, ni synchronisation, ni facturation, ni performance, ni compatibilité d'une app tierce. Les liens de documentation et de support de l'éditeur ne s'affichent que si on est connecté à Intercom et que l'app est installée.
- Plus de 200 apps tierces sont citées. Les prix varient (certaines gratuites, d'autres payantes). Exemple de limite : l'app Interchat.io ne transmet pas les messages envoyés par Fin ni par les Workflows (limite de l'app, pas réglable côté Intercom). L'app Trustpilot demande le plan Expert, plus un abonnement séparé chez Trustpilot.
- Désinstaller : Settings > Integrations > App Store, choisir l'app, **Uninstall**.

### Apps first-party listées
Article Inserter, Ask a Question, Campaign Monitor Subscribe, Clearbit Reveal, Content Showcase, Facebook, Get a Demo, GitHub, Google Analytics, Google Calendar, HubSpot, Instagram, Jira for Tickets, Mailchimp (Import, Subscribe, Sync), Marketo, Marketo Unsubscribe, Mixpanel, Outlook Calendar, Pipedrive, Quick Links, Salesforce, Shopify, Slack, Statuspage, Stripe, Subscription Type Opt-in Form, Trello, WhatsApp, WordPress, Zendesk Support. La plupart sont incluses dans l'abonnement Intercom, mais certaines exigent un abonnement chez le service externe.

### Droits nécessaires
Pour accéder au Developer Hub (où sont les jetons) il faut deux permissions dans l'onglet Apps and Integrations des droits du coéquipier : Can access Developer Hub, et Can install, configure and delete apps. Pour installer Salesforce, il faut au minimum Apps and Integrations Access (toutes les permissions). Voir aussi Auditing events de Shopify (permission Manage apps and integrations).

### Pas d'intégration native (cités dans les FAQ)
Magento (aucune), Webex (à construire avec l'API et les webhooks), transfert direct de tickets depuis CloudTalk (dépend de CloudTalk). Les outils de traduction sont des apps tierces payantes. Chargebee : se configure côté Chargebee (app Chargebee Subscription Billing). FullStory : fonctionne avec le code du Messenger sans code FullStory en plus.

Sources : https://www.intercom.com/help/en/articles/1827294-apps-and-integrations-explained.md, https://www.intercom.com/help/en/articles/11070195-apps-built-by-intercom-first-party-apps.md, https://www.intercom.com/help/en/articles/11070907-apps-built-by-third-parties-third-party-apps.md, https://www.intercom.com/help/en/articles/307-apps-built-by-our-partners.md, https://www.intercom.com/help/en/articles/8922207-apps-and-integrations-faqs.md

---

## 2. L'app Stripe (en détail)

### Ce que c'est
Une app first-party pour l'Inbox, avec synchronisation de données vers Intercom et accès pour Fin. Objectifs affichés : aider au support de paiement, résoudre automatiquement des conversations en donnant à Fin l'accès aux données client Stripe, afficher les données de paiement dans l'Inbox, segmenter et contacter les clients selon leur facturation.

### Prérequis, offres, limites générales
- Compte Stripe **payant** requis.
- Disponible sur les plans Intercom Essential, Advanced et Expert.
- Il faut être **admin** dans Stripe pour connecter. Un compte développeur Stripe ne peut pas se connecter aux apps tierces.
- La possibilité d'envoyer des abonnements via le Messenger n'est plus prise en charge par cette app depuis décembre 2025. Attention : la FAQ générale sur les apps décrit encore l'app Stripe comme capable de "démarrer de nouveaux abonnements ou en upgrader" depuis l'Inbox. Les deux pages divergent, la page Stripe elle-même (la plus spécifique et la plus récente sur ce point) prime : pas d'envoi d'abonnement via le Messenger depuis décembre 2025. Rien dans la page Stripe ne décrit un bouton de création ou de modification d'abonnement dans l'Inbox.
- Seules les données **live mode** de Stripe sont synchronisées. Les événements et clients du mode test ne sont pas pris en charge et n'apparaissent pas.

### Installation
1. App Store > Stripe > **Install now**.
2. Connecter le ou les bons comptes Stripe. Pour en ajouter d'autres après coup : App Store > Stripe > Settings > **Add new account**.
3. Activer la **sync** pour importer les clients Stripe dans Intercom (on peut ensuite filtrer et segmenter).
4. Ajouter l'app à l'Inbox : **Edit apps** dans la barre latérale droite, puis épingler Stripe.

Limite sur plusieurs comptes Stripe : l'app de l'Inbox n'affiche que le compte principal. Les comptes supplémentaires ne servent qu'à synchroniser des Custom Data Attributes vers Intercom.

Désinstaller : App Store > Stripe > Settings > **Uninstall**.

### Ce que l'app montre dans l'Inbox
- Les détails Stripe du client, ses abonnements actifs et ses **trois paiements les plus récents**, sans quitter la conversation.
- Un clic sur le nom, un abonnement ou un paiement ouvre une vue détaillée, pour traiter les questions courantes de paiement ou de solde.
- Si la personne n'existe pas dans Stripe : bouton **Create new customer** (crée le client côté Stripe). Bouton **Lookup in Stripe** pour chercher.
- La correspondance se fait par e-mail. Si l'e-mail n'existe pas dans Stripe, il faut soit créer le client, soit aligner l'e-mail côté Intercom ou côté Stripe.

### Ce que l'app permet comme actions
D'après la page, les actions décrites sont : créer un client dans Stripe depuis l'Inbox, chercher un client dans Stripe, consulter abonnements et paiements, ouvrir la vue détaillée. **La page ne documente aucun remboursement, avoir, annulation ou modification d'abonnement, ni création de facture depuis l'Inbox.** Ne pas affirmer que l'app Stripe d'Intercom rembourse. Si un remboursement doit être lancé depuis Intercom, il passe par un data connector (section 3) appelant l'API de Stripe, c'est à construire et à protéger soi-même (voir plus bas).

### Ce que Fin peut faire avec Stripe
- La page indique que Fin peut accéder aux données client Stripe (par exemple le plan d'abonnement, les paiements récents) pour résoudre des conversations. C'est de la **lecture** : la page ne décrit aucune action d'écriture de Fin dans Stripe via l'app.
- Pour toute action de Fin dans Stripe (remboursement par exemple), la voie documentée est le data connector utilisé par Fin directement ou dans une Procedure (section 3). Dans la documentation de ce lot, seule la boutique Shopify annonce des "Fin Tasks prêts à l'emploi pour annuler ou rembourser", marqués "Coming soon". Rien de tel n'est annoncé pour Stripe dans ce lot.

### Données importées dans Intercom (attributs personnalisés des utilisateurs)
`stripe_id` (identifiant client), `stripe_account_balance`, `stripe_delinquent` (vrai ou faux, impayé), `stripe_plan_interval`, `stripe_plan_interval_count`, `stripe_plan_price`, `stripe_plan` (nom du plan), `stripe_subscription_period_start_at`, `stripe_subscription_status`, `stripe_card_expires_at`, `stripe_card_brand`.

Événements envoyés à Intercom : `invoice_created`, `created_subscription`, `charged`, `charge_refunded`, `charge_failed`, `deleted_subscription` (entre autres : la page dit "plusieurs événements tels que"). Les factures elles-mêmes ne sont pas listées comme objet importé : seul l'événement de création de facture l'est.

Ces attributs permettent de filtrer, segmenter et envoyer des messages ciblés (solde du compte, plan, prix mensuel, état impayé, etc.).

### Création d'utilisateurs Intercom depuis Stripe
Par défaut, un utilisateur n'est créé dans Intercom depuis un client Stripe que si l'**e-mail ET un identifiant utilisateur** (lu dans le champ metadata du client Stripe) existent. L'option **Allow user creation with email only** autorise la création avec le seul e-mail. On peut nommer le champ metadata Stripe qui sert d'identifiant utilisateur. Cette valeur n'est utilisée qu'à la création : un changement ultérieur du metadata dans Stripe ne met pas à jour l'utilisateur.

### Authentification Stripe et data connectors
Les data connectors peuvent utiliser un **jeton Stripe généré automatiquement** par l'app. Conséquences notées dans la page d'authentification : ces connecteurs ne supportent pas plusieurs jetons (les en-têtes sont verrouillés en lecture seule) et, une fois un jeton Stripe choisi, on ne peut plus ajouter de paires clé-valeur aux en-têtes HTTP. Pour modifier, retirer ou remplacer d'abord le jeton Stripe. La page ne précise pas l'étendue des droits de ce jeton : ne pas supposer qu'il autorise l'écriture. Le jeton Stripe d'un data connector n'est pas une clé de restriction fine : à vérifier dans le produit avant de s'en servir.

### Permissions et sécurité (ce que la doc établit)
- Admin Stripe pour connecter, compte payant, plans Essential, Advanced ou Expert côté Intercom.
- L'accès de Fin aux données est contrôlable via la transformation de données d'un data connector (voir section 3), mais pour l'app Stripe en elle-même la page ne décrit pas de réglage d'accès de Fin. Ne pas inventer de bouton.
- La vérification d'identité du client avant l'exécution d'un connecteur (customer authentication, Email OTP ou JWT du Messenger) est décrite à la section 3. La page Stripe n'en parle pas.

### Pièges
- Le mode test de Stripe n'alimente pas Intercom : on ne peut pas valider le flux avec des paiements de test.
- Un client Stripe sans e-mail ou avec un autre e-mail que celui de la conversation ne s'affichera pas.
- Comptes multiples : seul le premier s'affiche dans l'Inbox.
- Les montants affichés viennent de Stripe, sans conversion de devise annoncée dans la page.

Sources : https://www.intercom.com/help/en/articles/1829591-stripe-app.md, https://www.intercom.com/help/en/articles/8922207-apps-and-integrations-faqs.md, https://www.intercom.com/help/en/articles/6615543-setting-up-data-connectors-authentication.md, https://www.intercom.com/help/en/articles/6298278-data-connectors-and-custom-objects-explained.md, https://www.intercom.com/help/en/articles/11070195-apps-built-by-intercom-first-party-apps.md

---

## 3. Data connectors (agir dans un système externe, pour Fin, Workflows, Inbox)

### Ce que c'est
Des intégrations sans code qui appellent l'API d'un système externe (toute API HTTPS) pour lire des données en direct ou agir. Elles alimentent Fin, les Workflows, les Macros, la palette CMD+K (**Trigger Data connector**), les actions sur un message (menu trois points, **Trigger Data connector**), les Custom Answers et les Procedures de Fin. Fin AI Copilot ne peut **pas** utiliser les data connectors (seulement Fin pour Service, Sales et Ecommerce). Cas cités : statut de commande, replanifier une livraison, traiter un remboursement, relevés de compteur.

### Création
Settings > Integrations > Data connectors > **New**. Trois points de départ : un modèle (template d'une app tierce), une recommandation par IA, ou un connecteur sur mesure.
1. Nom et description : nom unique, description qui dit quand l'utiliser. L'onglet **Fin** règle "How should Fin use this connector?" : **Enabled (direct trigger)** laisse Fin l'appeler seul, **Disabled (manual trigger)** le réserve aux Workflows, Tasks, Procedures et Macros.
2. Requête API : méthodes GET (lire), POST (créer), PUT et PATCH (modifier), DELETE (supprimer). L'URL doit être en **HTTPS**. On insère des attributs (User, Conversation, Company, événements) comme valeurs modèles dans l'URL et le corps (POST, PUT). En-têtes HTTP libres. Si le corps est en JSON, l'en-tête `Content-Type: application/json` doit être posé explicitement, sinon l'API rejette les champs.
3. Authentification (voir plus bas).
4. Test de la réponse : **le test exécute réellement la requête**. Un DELETE testé supprime vraiment la donnée. Tester avec un GET.
5. Transformation des données : par défaut Fin voit toute la réponse. **Manually restrict access** permet de limiter les champs que Fin lit. On peut donner un nom lisible au client à chaque champ et transformer la valeur (par exemple dire "aucun solde impayé" plutôt que 0). Des blocs de code Python permettent de filtrer ou transformer la réponse.
6. Mappage d'objets (facultatif pour Fin : Fin lit la réponse JSON directement). Pour les Workflows, toute réponse GET à réutiliser doit être stockée dans des attributs personnalisés de People ou Conversation, ou dans des Custom Objects. Les attributs de Company ne sont pas disponibles pour stocker une réponse (contournement : un second connecteur POST vers l'API Companies). Les données externes ne s'écrivent que dans des attributs personnalisés, pas dans les attributs standard.
7. **Set live** : versionnement brouillon et live. Toute modification (y compris le réglage Fin) reste en brouillon jusqu'à Set live.

XML : les réponses XML sont converties automatiquement en JSON.

### Limites
- 3 secondes pour se connecter à l'API, 30 secondes pour recevoir la réponse complète. Non configurable, partout (y compris dans les Procedures de Fin).
- Mappage JSON : racine, objets imbriqués et tableaux de premier niveau ou imbriqués dans un objet sont mappables. Un tableau imbriqué dans les éléments d'un autre tableau ne l'est pas. Les dates vers un attribut Datetime d'un Custom Object doivent être en ISO 8601.
- Un connecteur par type de ticket quand on utilise les attributs de ticket (Ticket Title, Description, Status, Assignee ID, Assignee Firstname, Ticket Type ID, et les attributs du type). Aucun message n'est envoyé au ticket quand un connecteur est déclenché depuis l'Inbox.
- Renommer un connecteur déjà utilisé dans un workflow peut le désynchroniser : le workflow semble réussir sans rien faire. Ne pas renommer.
- Les attributs personnalisés mis à jour par une macro ou CMD+K peuvent ne pas apparaître dans l'Inbox avant rafraîchissement.
- Fin ne peut pas interroger les attributs personnalisés ni les événements pour répondre : il faut un data connector pour lui donner une donnée vivante.
- Passer un connecteur en brouillon est bloqué tant qu'il a des dépendances, y compris dans une Procedure en pause. La colonne **Used by** (menu en haut à droite du tableau, case à cocher) liste Workflows, Procedures et Tasks, Custom Answers, Macros.

### Santé et journaux
Colonne **Health** : Healthy (succès au-dessus de 95 % et latence normale), Degraded (succès entre 80 et 95 %, ou latence au double de la référence), Unhealthy (80 % ou moins). Détail au survol : taux de succès, latence externe et interne, répartition des codes HTTP, types d'échec, nombre d'exécutions. Filtre de temps 1 h, 6 h, 24 h, 7 j, 14 j. Onglet **Logs** : une ligne par exécution, canal, réussite ou échec, filtres par identifiant d'exécution, conversation, statut, type d'échec. Conservation des journaux : jusqu'à 14 jours (7 jours sur demande au support). Un webhook d'exécution (Data Connector Execution Webhook) permet d'alimenter ses propres tableaux de bord. Un disjoncteur (circuit breaker) coupe un connecteur qui échoue de façon répétée.

### Authentification des appels (Settings > Integrations > Authentication, bouton Add token)
- Fournisseurs préconfigurés en OAuth à trois jambes (Salesforce, HubSpot, Attio) : seuls Name et Description sont modifiables, bouton **Reauthenticate** si le jeton casse.
- Jeton **Text** : valeur statique, préfixe, clé d'en-tête.
- Jeton **HTTP Request** : dynamique, rafraîchi par un appel à votre point d'authentification si une requête reçoit 400, 401 ou 403 (un serveur qui répond 200 pour un refus n'est pas rafraîchi). Une seule relance pour éviter une boucle. Rafraîchissements automatiques signés "System" ou "Fin".
- Jeton **OAuth Request** (client credentials) : champs url, client_id, client_secret, scope facultatif, JSON ou formulaire, jeton lu au chemin `access_token`.
- Jeton **User** : jeton défini par un système tiers (typiquement un JWT), transmis via `auth_tokens` dans `Intercom('boot')`, `Intercom('update')` ou `setAuthTokens` (Web, Swift, Kotlin).
- Plusieurs jetons par connecteur, avec une clé d'en-tête différente pour chacun.
- Limites : pas de flux OAuth par client final pour les types Text et HTTP Request, **un jeton créé ne peut plus être supprimé**, le jeton Stripe automatique verrouille les en-têtes (voir section 2). Settings > Integrations > Credentials : vue centralisée (nom, type, créateur, dernier modificateur).

### Vérifier l'identité du client avant d'exécuter (customer authentication)
Settings > Workspace > Security > Customer authentication. Règles par canal et par audience, avec une règle de repli. Pour un nouvel espace de travail, le repli est **Email OTP** (code à usage unique envoyé par e-mail). Défaut d'une nouvelle règle : Messenger (web, iOS, Android) en JWT ("Messenger security"), autres canaux sans vérification (le repli s'applique). Méthodes : Email OTP ou Messenger security (JWT, recommandé pour la garantie d'identité). À activer **connecteur par connecteur** : onglet **Security** du connecteur, bascule **Customer authentication**, puis Set live. Un connecteur sans cette option s'exécute sans vérification.

L'onglet Security affiche aussi des avertissements à la sauvegarde : attributs client non vérifiés, données collectées par Fin à valider côté serveur, workflows pouvant exposer des données sensibles, en-têtes qui transportent des données client (par exemple `X-Intercom-Verified-Email`) à ne pas croire sur parole. Le badge "Insecure" sur un attribut collecté par Fin est permanent : seule l'activation de la customer authentication le supprime. Règle de fond : le serveur appelé doit valider lui-même toute entrée reçue de Fin.

### Exemples documentés
- Créer un ticket Zendesk depuis une conversation : POST vers l'API de tickets de Zendesk, jeton Text (identifiants e-mail et jeton API encodés en Base64, en-tête `Authorization`, préfixe `Basic`), corps JSON avec `comment`, `requester`, `external_id`, `status`, `subject`. Champs personnalisés possibles uniquement pour les formats Text, Number et Boolean. Pour mettre à jour un ticket, un second connecteur.
- Réponse automatique hors horaires : connecteur POST vers l'endpoint de réponse de conversation de l'API Intercom, déclenché par un Workflow ("Teammate has been unresponsive", par exemple après 5 minutes), avec des branches sur l'équipe et les horaires.
- Créer une issue Jira quand une conversation est étiquetée "Feature Request", ou une tâche dans un outil de gestion de projet depuis une macro.

Sources : https://www.intercom.com/help/en/articles/6298282-how-to-set-up-data-connectors-for-workflows-and-inbox.md, https://www.intercom.com/help/en/articles/6298278-data-connectors-and-custom-objects-explained.md, https://www.intercom.com/help/en/articles/6615543-setting-up-data-connectors-authentication.md, https://www.intercom.com/help/en/articles/6298284-json-objects-and-arrays-supported-for-data-connectors-response-mapping.md, https://www.intercom.com/help/en/articles/6298285-using-data-connectors-for-automation.md, https://www.intercom.com/help/en/articles/6995640-use-ticket-attributes-in-data-connectors.md, https://www.intercom.com/help/en/articles/6298279-6-great-ways-to-use-data-connectors-and-custom-objects.md, https://www.intercom.com/help/en/articles/7434861-how-to-create-tickets-in-zendesk-from-a-conversation-in-intercom-with-data-connectors.md, https://www.intercom.com/help/en/articles/7733797-how-to-create-authentication-with-zendesk-for-data-connectors.md, https://www.intercom.com/help/en/articles/7166322-automate-responses-to-customers-when-you-re-offline.md

---

## 4. Custom Objects

### Ce que c'est
Un moyen de modéliser ses propres données dans Intercom (commandes, transactions, abonnements, passeports) et de les relier à People et Conversation par des références. Les données sont stockées **dans Intercom**.

### Mise en place
Settings > Data > Custom Objects > **Create new object**. Le nom est unique et **ne peut pas être renommé**. Attributs par défaut : `external_id`, `external_created_at`, `external_updated_at`. Formats d'attribut : Text, Number, Decimal number, List, Boolean, Date, Reference. Le nom d'un attribut est définitif, seule la description se modifie. Pour changer autre chose : archiver puis recréer. Archiver (objet ou attribut) bloque l'usage mais garde les données ; on ne peut archiver que si plus aucun workflow ne l'utilise ; les archivés se restaurent depuis l'onglet Archived.

### Références
- Plusieurs ("has many", activé par défaut) : une personne a plusieurs commandes.
- Une seule : un passeport par personne (bascule "Allow referencing multiple" désactivée des deux côtés).
- Les références s'ajoutent aussi dans les objets People et Conversation. Modifier la bascule peut supprimer les associations existantes et faire échouer bots et connecteurs.
- Pour des boutons dans un workflow : deux attributs de conversation vers l'objet, un "reference many" pour afficher les options, un "reference one" pour stocker le choix.

### Alimenter les objets
Deux voies : un data connector (GET renvoyant un tableau, mappé vers l'objet, avec **l'identifiant mappé sur `external_id`** sinon des doublons à chaque appel) ou l'API REST Custom Object Instances (création, lecture, suppression, à partir de la version 2.13). Pas d'alimentation via le snippet JS du Messenger. Les objets imbriqués ne sont pas pris en charge : d'abord récupérer les commandes, puis les articles d'une commande par un second appel.

### Utilisation
- Workflows : étape **Buttons from Custom Objects** (champs From, Where, nombre de boutons maximum 25, ce que montrent les boutons, Save selection to). Les boutons sont triés par `external_updated_at` décroissant, la plus récente en haut. L'aperçu de workflow ne voit pas les Custom Objects : tester dans un Messenger live.
- Inbox : dans la barre latérale, les références de People (section User data, épinglables) et de Conversation (non épinglables), clic pour voir les attributs.
- Les attributs posés par workflow ou connecteur peuvent apparaître dans l'interface mais ne pas sortir par l'API si le mappage n'écrit pas dans le bon attribut de référence.

### Quotas
15 objets personnalisés et 100 000 enregistrements sur tous les plans, sans coût supplémentaire "actuellement" (plus selon les plans et prix). Prix au 01.12.2026, à revérifier.

Sources : https://www.intercom.com/help/en/articles/6298280-setting-up-a-custom-object.md, https://www.intercom.com/help/en/articles/6298283-setting-up-references-with-custom-objects.md, https://www.intercom.com/help/en/articles/6298287-using-custom-objects-in-workflows.md, https://www.intercom.com/help/en/articles/6298292-how-to-manage-custom-objects.md, https://www.intercom.com/help/en/articles/6717853-view-custom-object-data-from-the-inbox.md, https://www.intercom.com/help/en/articles/6298293-custom-objects-faqs.md

---

## 5. Slack

### L'ancienne app "Intercom app for Slack" (dépréciée)
- Statut : app **dépréciée**. À remplacer par l'intégration native "Slack as a Channel" (Settings > Channels > Slack), qui gère les conversations dans les deux sens, Fin et les tickets. On reconnaît l'ancienne app à son nom "Slack" dans l'App Store.
- Fonction : notifications à sens unique d'Intercom vers un canal Slack, via l'étape **Notify Slack channel** d'un Workflow (AI & Automation > Workflows). Ne sert **pas** de canal de support entrant.
- Offres : app gratuite pour certaines fonctions, un Slack payant peut être nécessaire. Disponible sur les plans Advanced et Expert.
- Permissions Intercom demandées : lire les conversations, lire les admins (liste et un seul), lire un utilisateur et une entreprise. Permissions Slack : `chat:write`, `groups:read`, `groups:history`, `channels:read`, `channels:history`.
- Installation : App Store > Slack > Install now, autoriser des deux côtés, inviter l'app dans le canal (`/invite`, app nommée "Intercom Notifications" ; Intercom EU ou Intercom AU pour les espaces hébergés en UE ou en Australie), puis construire le Workflow. Les canaux privés et publics apparaissent seulement si l'app y est invitée.
- Contenu des notifications : pour un ticket créé, les 3 premiers attributs non vides (seulement pour le déclencheur "A ticket is created", pas pour un changement d'état). Pour une conversation, aucun attribut. La première notification d'un ticket est un message, les suivantes des réponses en fil.
- Limites : un seul compte Slack par espace Intercom ; plusieurs espaces Intercom vers un Slack passent par un outil tiers ; pas de notification sur une réponse à une enquête ; les réponses de Fin ne sont pas incluses ; erreur "This Slack team is already integrated with another workspace" : retirer ce Slack de l'autre espace d'abord.
- Désinstaller : taper UNINSTALL en majuscules ; retirer à la main l'action Notify Slack Channel des workflows.
- Les deux intégrations (ancienne et native) peuvent coexister.

### Slack comme canal de support
Deux options pour que des clients écrivent sur Slack et arrivent dans l'Inbox : l'intégration native, ou l'app tierce **Channeled** (voir section 8). Les messages postés par des bots ou workflows Slack ne créent pas de conversation (voulu, anti-bruit) : passer par l'API REST pour cela. Si un workflow avec action Jira ne tourne pas sur une conversation d'origine Slack : activer **Data Connectors** dans Settings > Channels > Slack > Manage Workspace Settings. Cela autorise Fin à utiliser, dans le canal Slack, tout data connector dont l'accès Fin est activé.

Sources : https://www.intercom.com/help/en/articles/6891484-intercom-app-for-slack-deprecated.md, https://www.intercom.com/help/en/articles/10551073-channeled-app.md, https://www.intercom.com/help/en/articles/7918909-jira-for-tickets-app.md

---

## 6. Jira for Tickets

### Ce que c'est
App first-party qui synchronise les tickets Intercom avec des issues Jira. Jira Cloud uniquement (Jira Server n'est pas pris en charge, arrêté par Atlassian en février 2024).

### Prérequis
Admin Intercom, compte Atlassian admin sur les projets Jira concernés. Custom automation : plan Intercom avec Workflows. L'admin qui configure devient le reporter par défaut.

### Installation et deux modes d'automatisation
Installer, **Authorize access**, accepter côté Atlassian. Réglages de l'app (pas le menu "Add integration action" du Workflow Builder) :
- **Basic automation** : crée automatiquement des issues Jira depuis les tickets, synchronise **titre et description** seulement. Les types d'issue Jira avec champs obligatoires autres que Summary et Description ne sont pas pris en charge. Correspondance type de ticket Intercom vers type d'issue Jira (plusieurs possibles). Option de synchro en temps réel des notes Intercom et des commentaires Jira, qui ajoute aussi une note quand le statut change côté Jira. Actif dès l'enregistrement.
- **Custom automation** : cinq modèles de Workflow (section Connect to apps) : Create Jira issue, Comment on Jira issue, Jira issue status is updated, Change ticket status from Jira updates, Jira issue comment is added. Les champs marqués d'une astérisque sont obligatoires. Les champs de contact comme `{{email}}` peuvent sortir vides pour les tickets tracker et back-office : utiliser des attributs de ticket ou de conversation. Le corps JSON de la requête se modifie dans le data connector (Settings > Integrations > Data Connectors), pas dans l'étape de workflow.
- Test : créer un ticket, afficher les événements de ticket (⌘ ou Ctrl + E), ouvrir le journal de l'action (onglet logs, statut 200 attendu).

### Dans l'Inbox
Épingler Jira for Tickets : **Create a new issue** (projet, type, champs) ou **Link an existing issue** (plusieurs liens possibles). Les statuts reviennent sur le ticket si la synchro de notes est active. Plusieurs tickets clients vers une issue : par un ticket **tracker** ; un ticket vers plusieurs issues : par des tickets **back-office**. Un changement Jira met à jour seulement le ticket directement lié (souvent le tracker) : le passage du tracker aux tickets clients est manuel (mise à jour en masse).

### Limites et pièges
- Pas de création d'issue directement depuis une conversation (convertir en ticket d'abord, ou utiliser l'app tierce Jira Cloud de Tools Plus). Pas depuis un e-mail non converti en ticket.
- Les attributs fichier de ticket ne se synchronisent pas. Les pièces jointes de notes ne sont pas transférées (anomalie connue) ; les liens de fichiers Intercom sont temporaires.
- Les commentaires Jira arrivent comme notes internes, jamais comme réponses client.
- Les attributs Jira et GitHub sont toujours sous View all dans la barre latérale.
- Issue déplacée vers un autre projet Jira : plus suivie.
- Priorité toujours "Medium" : aligner exactement les noms de priorité entre Intercom et Jira et vérifier les validateurs Jira.
- Champ Reporter absent : dépend de l'écran de création du projet Jira et de la permission Modify Reporter.
- Attribut Jira Issue Key vide : à remplir par un workflow, un connecteur ou l'API.
- Notes en double "[jira for intercom tickets]" quand l'app Jira Cloud de Tools Plus est aussi installée.
- **Réautorisation tous les 365 jours** : un admin doit réinstaller l'app ; la synchro est suspendue pendant ce temps, les workflows sont conservés, les jetons seuls sont rafraîchis, vérifier le lien d'authentification pour éviter des 401. "No longer available in Jira" peut vouloir dire permission manquante, pas suppression : ne pas utiliser Unlink avant d'avoir confirmé.

Source : https://www.intercom.com/help/en/articles/7918909-jira-for-tickets-app.md

---

## 7. Shopify

### Ce que l'app fait
- Installe le Messenger sur la boutique (snippet JS), importe les clients Shopify, permet aux clients de chercher une commande par e-mail ou numéro dans le Messenger (app Order Status), synchronise clients et événements, et donne à Fin l'accès aux détails de commande (statut, adresse de facturation).
- Disponible sur Essential, Advanced, Expert. Gratuite pour un essai limité, puis compte Shopify payant.
- Prérequis : la permission Shopify "Manage and install apps and channels". Régions : espaces US, UE et AU (sélecteur de région à l'installation depuis la boutique Shopify ; recherche "Intercom: AI Customer Service").
- Installation : App Store > Shopify > Install now > **Connect Shopify Store** > Install côté Shopify > **Authorize access**. Puis, dans Shopify, Online Store > Edit theme > App embeds > activer "Intercom Messenger". Par défaut le Messenger est actif pour les visiteurs ; pour les clients connectés : Channels > Messenger > Install > Shopify > "For users with logins" et "Enable connection to messenger".
- Plusieurs boutiques : **+ Add Shopify store** (non pris en charge sur les espaces Fin standalone). Dans l'Inbox, un champ de boutique par conversation (menu déroulant si plusieurs), par défaut la boutique visitée en dernier. Attributs `shopify_domain` (utilisateur et conversation).
- Les changements faits dans Intercom ne modifient jamais les données Shopify, hors actions de l'Inbox décrites ci-dessous.

### Données synchronisées
Attributs de client : `shopify_id`, `shopify_accepts_marketing`, `shopify_orders_count`, `shopify_total_spent`, `shopify_note` (tronqué à 255 caractères), `shopify_last_order_name`, `shopify_last_order_id`, `shopify_verified_email`, `shopify_tax_exempt`, `shopify_state`, adresse par défaut. Correspondance par identifiant client Shopify (pas par e-mail). Événements : étapes de checkout (`checkout-start` et suivants) et `order-create`, `order-paid`, `order-cancelled`, `order-partially-fulfilled`, `order-fulfilled`. Pas de metadata. Le Messenger n'apparaît pas sur la page de paiement (autre domaine).

### Dans l'Inbox (actions sur les commandes)
Vue client et commandes (statut de paiement, d'expédition, suivi, lignes, totaux, lien de confirmation), modification de l'adresse de livraison d'une commande existante, création d'une commande, duplication en brouillon (draft order), annulation par le bouton remboursement avec type de restock Cancel, recherche de produit.

La page "Manage Shopify orders" (la plus récente) décrit une fonction de compensation configurable dans App Store > Shopify > Settings :
- Six bascules : Partial refunds, Replacement orders, Gift card compensation, Replacement items, Per-item refund reasons, Discount codes. Une bascule désactivée masque l'action pour tous.
- Motifs de remboursement par défaut : Item damaged or defective, Wrong item received, Customer changed mind, Item not as described (modifiables, réordonnables). Le motif est **obligatoire**.
- Remboursement par ligne : le montant est **calculé automatiquement** (pas de saisie libre, voulu), taxes proportionnelles, remise en stock automatique. Possible : un article, une quantité partielle, livraison seule, livraison plus lignes. Une fois la livraison remboursée, l'option se désactive.
- Commande de remplacement : nouvelle commande à 0 $ liée à l'originale, créée Paid et Unfulfilled, motif obligatoire, adresse modifiable (même pays seulement, Shopify envoie alors sa confirmation de commande standard).
- Article de remplacement : un article par action, motif obligatoire, notification client facultative.
- Carte cadeau : valeur modifiable mais plafonnée à **150 % du total de la commande** (cumulé, et plafond par boutique réglable), motif obligatoire, date d'expiration obligatoire (un an par défaut), envoi du code au client coché par défaut.
- **Auditing events** (admins avec la permission Manage apps and integrations) : quatre types d'événements (remboursements, remplacements, cartes cadeaux, articles de remplacement), aperçu des 10 derniers, filtre de dates (30 jours par défaut), export CSV de 23 colonnes (horodatage, nom et e-mail du coéquipier, adresse IP, commande, motif, etc.), limité à 90 jours et 50 000 événements par export.
- Pas disponibles dans l'Inbox : annulation de commande (aller dans Shopify), gestion d'expédition, retours et échanges. Édition d'une commande seulement par remplacement ou brouillon.

### Contradiction entre pages
La page d'installation (plus ancienne) dit que l'app de l'Inbox ne traite que les remboursements **complets** et renvoie au back-office Shopify pour un partiel. La page "Manage Shopify orders" décrit des remboursements partiels par ligne, quantité ou livraison. Retenir la page la plus récente (compensation) en notant que l'activation passe par la bascule Partial refunds.

### Annoncé, pas livré
"Out-of-the-box Fin Tasks to cancel or refund orders in Shopify" : marqué Coming soon (pages UE et multi-boutiques). Aujourd'hui Fin lit les commandes ; agir passe par un data connector.

### FAQ pratiques
Proxy du Messenger à ne pas modifier (`intercom-proxy`) sinon le widget disparaît ; boutique "pas encore ouverte" : le widget ne charge pas ; "page not found" à la réinstallation : essayer en navigation privée ; trop d'utilisateurs importés : supprimer les inactifs ; personnalisation directe du Messenger installé par l'app : non (réglages du Messenger seulement).

Sources : https://www.intercom.com/help/en/articles/16188-install-the-shopify-app.md, https://www.intercom.com/help/en/articles/14738005-manage-shopify-orders-from-the-intercom-inbox.md, https://www.intercom.com/help/en/articles/11791121-connect-shopify-to-your-eu-intercom-workspace.md, https://www.intercom.com/help/en/articles/11395280-connect-multiple-shopify-stores-to-a-single-workspace.md

---

## 8. Salesforce

### Vue d'ensemble
App bidirectionnelle (plans Advanced et Expert), gratuite pour un essai limité puis compte Salesforce payant. Elle fait quatre choses : synchroniser des attributs (personnes et entreprises), afficher les données Salesforce dans l'Inbox, créer des leads, cases et tâches Salesforce, router les conversations vers le bon propriétaire.

### Prérequis
- Intercom : permissions complètes d'administration, au minimum Apps and Integrations Access.
- Salesforce : utilisateur régulier (pas API-only) avec API Enabled, View All Data, lecture et écriture sur Leads, Contacts, Accounts et Tasks. Un non-administrateur système doit aussi installer l'app dans Setup > Connected Apps OAuth Usage.
- Édition avec accès API (Enterprise, Unlimited). Sans API : Contact, Group et Professional (Professional peut acheter l'API en option).
- Les permissions de la personne qui a installé ou réauthentifié servent à tout le monde : si elle perd ses droits ou devient inactive, les créations de cases échouent. Si elle quitte l'espace Intercom, "Installation wasn't completed" s'affiche : réinstaller avec un admin complet.
- Changer d'utilisateur Salesforce : déconnecter puis reconnecter (surtout pas désinstaller, qui efface les mappages).
- Bac à sable (sandbox) : Install using sandbox, réservé au plan Expert.

### Synchronisation
- Correspondance : par identifiant unique (recommandé : champ texte ou e-mail Salesforce contenant le user_id Intercom ; les identifiants d'enregistrement Salesforce ne sont pas sélectionnables) ou par e-mail. Les leads se mappent par e-mail uniquement. Doublons : les utilisateurs Intercom priment sur les leads, les Contacts Salesforce priment sur les Leads, le plus récent gagne. Changer le champ de correspondance dissout les liens existants.
- Objets : Leads et Contacts avec les personnes Intercom ; Accounts avec les entreprises Intercom (comptes professionnels seulement, pas les comptes personnels). Opportunités, objets personnalisés et autres objets : non synchronisables. Contournements : API REST, data connector (avec Custom Objects), outil d'automatisation tiers.
- Sens par attribut (Intercom vers Salesforce, ou Salesforce vers Intercom), avec options "ne pas synchroniser si la source est vide" et "si la destination a déjà une valeur". Types compatibles par tableau (texte, nombre, booléen, date). Pas de champs composés, pas d'attributs à forte fréquence de changement (last_seen), champs en lecture seule exclus, champs formule seulement quand autre chose déclenche. Les UTM ne se synchronisent que vers les Leads. Tags et événements ne sont pas synchronisables par l'app (contournement par webhooks et développement). Pour les références Salesforce vers Intercom, c'est l'identifiant de référence qui est copié.
- Délais : Intercom vers Salesforce immédiat ; Salesforce vers Intercom toutes les 5 minutes (jusqu'à 10 minutes si l'e-mail de rapprochement change). Rien d'historique n'est resynchronisé : la synchro part de l'enregistrement des réglages et ne couvre que les changements suivants. Une **synchronisation manuelle en masse** existe pour Leads et Contacts (pas les Accounts ni les Cases), bouton "Start manual bulk sync", arrêt possible mais non reprenable, e-mail à la fin.
- Comptes et entreprises : activer "enable company related features" (Settings > Workspace > General), avoir déjà les entreprises dans Intercom avec un `company_id` égal à l'identifiant de compte Salesforce (Account Number recommandé). L'intégration ne crée jamais de compte ni d'entreprise, elle ne fait que lier. Les entreprises créées automatiquement par qualification ne sont pas synchronisables. L'appartenance d'une personne à une entreprise ne se synchronise pas.
- Propriétaires : les utilisateurs Salesforce sont mappés aux coéquipiers ; priorité compte, puis contact, puis lead, puis l'installateur. Avec cette option, on ne change plus le propriétaire à la main dans Intercom.

### Dans l'Inbox
App épinglée : données Salesforce en direct (contact : nom, e-mail, propriétaire du compte ; compte : nom, domaine, propriétaire, pays ; opportunité : propriétaire, étape, date de clôture, montant), **Create Lead** (e-mail obligatoire, un espace réservé si des champs manquent), nombre de cases ouverts et **New Case**. Contact Salesforce obligatoire pour créer un case. Seule la création de leads est prise en charge, pas celle de contacts. Une note avec lien est ajoutée à la conversation après la création d'un case. Les conversations peuvent être envoyées comme tâches Salesforce (une tâche par conversation, mise à jour avec la transcription à la clôture, images en liens, nouvelle tâche manuelle via le menu du message). Les conversations se rattachent à une opportunité ouverte unique (ignorées s'il y en a plusieurs).
- Création automatique de cases : Settings > Set up cases > Create cases automatically (déclencheurs globaux), ou étape de Workflow "Create case in Salesforce". Sens unique Intercom vers Salesforce : l'identifiant du case ne revient pas dans la conversation (passer par l'API REST). À la clôture, la transcription du case est mise à jour mais pas son statut. Chat Transcript est toujours mappé sur Case Description.
- Propriétaire du case : "Use my Salesforce configuration" (règles Salesforce) ou "Automatically assign Intercom teammate" (utilisateur Salesforce avec le même e-mail et la permission Edit case).
- Case Record Types : formulaire adapté par type, mais configuration de l'installateur partagée par tous, sans validation des champs, formules par défaut non prises en charge, échecs parfois silencieux (types de données incompatibles), message d'erreur générique.

### Limite d'appels API Salesforce
Réglage "Manage Salesforce API usage" : limite sur 24 heures que l'on fixe pour Intercom. À 40 % consommés la synchro en masse se met en pause ; l'avertissement apparaît à 80 %. Les pages divergent sur le seuil de pause de la synchro événementielle (80 % dans une page, 60 % dans une autre) : ne pas citer un chiffre précis sans vérifier. Les réglages de l'app et l'app de l'Inbox restent disponibles dans la limite. Si la limite totale Salesforce est dépassée, toutes les intégrations Salesforce, Intercom comprise, s'arrêtent jusqu'à la période suivante.

### Dépannage
Onglet **Sync Errors** (erreurs d'Intercom vers Salesforce seulement, avec Retry). Contrôle de santé horaire, alerte par e-mail à l'installateur. Champs obligatoires listés (Lead : Email, LastName, FirstName, Company, Phone, Status, LeadSource, OwnerId ; Contact : Email ; Account : OwnerId ; Task : Description, CreatedById, ActivityDate, Subject, Type, Status, Priority, OwnerId). Le champ Type de Task est caché par défaut en édition Professional. Erreur FIELD_FILTER_VALIDATION_EXCEPTION : ajouter les champs obligatoires du Case via Add Fields. Quatre jetons OAuth maximum par utilisateur Salesforce. Désinstaller efface les mappages et Intercom ne garde aucun historique des réglages : faire des captures d'écran.

Sources : https://www.intercom.com/help/en/articles/4497943-install-salesforce-integration.md, https://www.intercom.com/help/en/articles/5203865-using-the-salesforce-app-in-intercom.md, https://www.intercom.com/help/en/articles/5269071-syncing-data-between-salesforce-accounts-and-intercom-companies.md, https://www.intercom.com/help/en/articles/5490680-salesforce-account-sync-setup.md, https://www.intercom.com/help/en/articles/5481036-create-cases-from-inbox-conversations-using-salesforce-crts.md, https://www.intercom.com/help/en/articles/4998377-manage-intercom-s-usage-of-the-salesforce-api.md, https://www.intercom.com/help/en/articles/6721636-manually-sync-people-data-in-bulk-using-intercom-s-salesforce-app.md, https://www.intercom.com/help/en/articles/1047665-salesforce-integration-troubleshooting-and-faqs.md

---

## 9. HubSpot et Pipedrive

### HubSpot
- Plans Essential, Advanced, Expert ; gratuite pour certaines fonctions. Admin HubSpot requis.
- **Sens unique : Intercom vers HubSpot.** Pour une synchro bidirectionnelle, utiliser l'app tierce Data Sync by HubSpot.
- Installation : Install now, Authorize access, choisir le compte HubSpot, accepter les permissions et les conditions, **Connect app**.
- Création de contacts : automatique (option "Automatic contact creation" : leads et utilisateurs avec e-mail créés après l'installation) ou manuelle (bouton **Create contact** dans l'Inbox). Cycle de vie fixé à "Lead", non modifiable. Les enregistrements antérieurs à l'installation ne sont pas envoyés (export et import à la main). Propriétaire synchronisé seulement à la création du contact.
- Transcriptions : chaque réponse du client en temps réel, réponses des coéquipiers seulement à la clôture. Seules les conversations commencées après la connexion et comportant une réponse client sont envoyées. Les séries d'e-mails (messages sortants de masse) ne sont pas des conversations.
- Champs synchronisés : e-mail, téléphone, prénom et nom, nom d'entreprise ; autres attributs de qualification mappables (attributs de personnes seulement, pas d'entreprise sauf son nom). Seules les modifications manuelles dans l'Inbox ou le profil sont synchronisées, pas celles du snippet ni de l'API. Changer l'e-mail dans HubSpot déconnecte le lead, le changer dans Intercom crée un nouveau contact HubSpot.
- La carte HubSpot de l'Inbox est fixe : six champs (Name, Email, Company Name, Lifecycle Stage, Lead Status, Owner). Pour afficher un autre champ (par exemple CSM) : créer un attribut personnalisé et le synchroniser avec Data Sync by HubSpot.
- Cookie de suivi : option pour enrichir avec Intercom comme point de conversion (attribut texte `hubspot_tracking_cookie` à créer, mise à jour via Messenger à désactiver pour cet attribut) ; sans consentement aux cookies, la source apparaît comme "Offline Sources from Integration". Do Not Track : contact créé sans les détails du cookie.
- Déclencheurs : une conversation Intercom peut déclencher un workflow HubSpot (date, mots de la transcription, URL).
- Désinstaller : aussi déautoriser Intercom dans HubSpot (Settings > Integrations > Connected Apps). Rien n'est supprimé des deux côtés. Les imports volumineux depuis HubSpot peuvent prendre plusieurs heures à apparaître.
- Pas de synchro de champs de conversation (par exemple la note d'évaluation) ; solution : le webhook `conversation.rating.added` plus l'API HubSpot, ou un outil d'automatisation.

### Pipedrive
Plan non précisé dans la page. Connecter son compte Pipedrive. Ajouter le module "External profiles" à l'Inbox pour **Create Deal**. Seuls nom et e-mail du lead sont envoyés. Le deal est toujours créé dans la **première étape du pipeline par défaut** (non configurable). Les conversations se synchronisent comme activités terminées ("Done") sur la Person (et sur le Deal seulement pour la conversation d'où il a été créé), mises à jour à chaque réponse et à la clôture, assignées à la personne qui a installé l'app. Il faut un contact Pipedrive avec le même e-mail ; pas d'historique antérieur.

Sources : https://www.intercom.com/help/en/articles/2128216-hubspot-app.md, https://www.intercom.com/help/en/articles/2535853-pipedrive-app.md

---

## 10. GitHub, Trello, Statuspage et autres apps support

### GitHub (first-party)
Créer des issues depuis une conversation ou un ticket (menu trois points du message, **New GitHub issue**, ouverture de GitHub dans un nouvel onglet, autoriser les pop-ups). Admin Intercom et droits GitHub nécessaires. Un seul **dépôt principal** sert à créer des issues (réglage valable pour tous les coéquipiers, chacun ne voit que ses dépôts). Fin ajoute une note avec le lien, signale la fermeture de l'issue et **rouvre** les conversations ou tickets liés en pause ou fermés. Autres liens : coller l'URL de la conversation dans l'issue ou y coller l'URL de l'issue dans une note. Bêta : trois modèles de Workflow (Create GitHub Issue, Add GitHub Issue comment, Update GitHub Issue), nécessitent un plan avec Workflows et au moins un dépôt ajouté. Un modèle d'issue du dépôt est conservé, les infos Intercom sont ajoutées en bas. Si l'organisation GitHub restreint les apps OAuth, un propriétaire doit approuver Intercom. À la désinstallation, le webhook Intercom du dépôt n'est retiré que si l'app était connectée.

### Trello (first-party) et Power-Up Trello
App Inbox : jeton Trello personnel (Create my token), chercher ou créer des cartes, y attacher conversation et utilisateur. Connecter son compte Trello personnel ne donne pas accès à ses boards aux coéquipiers : chacun ne voit que les boards qu'il a le droit de voir. Latence : jusqu'à 60 secondes avant qu'une carte neuve soit trouvée. Le Power-Up Trello (à activer par board) attache utilisateurs, entreprises et conversations Intercom aux cartes.

### Statuspage (first-party)
Affiche l'état d'incident dans l'accueil du Messenger (visiteurs et utilisateurs), dans l'Inbox (app épinglée) et en partage dans une conversation (CMD+K, "Use Statuspage"). Donne à Fin les incidents via un data connector (modèle "Statuspage unresolved incidents"). Prérequis : compte Statuspage, son identifiant. Si le site envoie une politique CSP : ajouter `intercom-sheets.com` à `frame-src`, et `*.statuspage.io` à `form-action` en cas d'erreur.

### Autres CRM, tickets et support
- Freshdesk : domaine et clé API ; voir les tickets récents d'un client dans l'Inbox, créer des tickets depuis une conversation, chercher dans la base de connaissances. L'historique de tickets Freshdesk ne s'importe pas comme conversations via l'interface.
- Zendesk : voir la section 3 (data connector). App Zendesk Support citée comme first-party.
- Aircall (app tierce Aircall Now V2) : abonnement Aircall payant ; les conversations créées par l'intégration sont des "chats" dans l'Inbox (important pour les rapports et déclencheurs).
- Unbabel (traduction) : compte et abonnement payants. Lokalise : Messages for the Inbox (certaines fonctions gratuites) et Articles (plan Pro et plus chez Lokalise). Ce sont des apps tierces.

Sources : https://www.intercom.com/help/en/articles/297-github-app.md, https://www.intercom.com/help/en/articles/3024320-trello-app.md, https://www.intercom.com/help/en/articles/2568-trello-s-intercom-power-up.md, https://www.intercom.com/help/en/articles/1827049-statuspage-app.md, https://www.intercom.com/help/en/articles/8340572-freshdesk-app.md, https://www.intercom.com/help/en/articles/9966306-aircall-app.md, https://www.intercom.com/help/en/articles/9966227-unbabel-for-intercom-app.md, https://www.intercom.com/help/en/articles/9965954-lokalise-app.md

---

## 11. Channeled (Slack comme canal, app tierce)

Application tierce **payante** (abonnement direct chez l'éditeur, disponible sur tous les plans Intercom). Elle achemine les messages de canaux Slack vers l'Inbox, distincte de l'intégration native Slack. Escalade automatique (chaque message client crée une conversation) ou manuelle (emoji, mention, mot-clé), formulaires Slack, notes bidirectionnelles, CSAT dans Slack (non relié aux évaluations de conversation d'Intercom car l'API ne permet pas de modifier `conversation_rating`), rappels, vues d'équipe. Fin peut répondre sur Slack (à demander à un responsable de compte, mêmes règles d'audience, de transfert et de Guidance que pour le chat) ; les résolutions de Fin sont facturées par Intercom à la date de facturation habituelle. Installation : App Store > Channeled > Install now, s'authentifier à Slack, créer une première règle, connecter au moins un canal (`/invite-channeled`), connecter Intercom. Tester avec une personne extérieure à son domaine (Intercom exige un contact externe). Si les notifications n'arrivent pas, vérifier que le workflow couvre les Users et les Leads.

Source : https://www.intercom.com/help/en/articles/10551073-channeled-app.md

---

## 12. Automatisation et outils tiers

- **Zapier** : déclencheurs Intercom (new user, new company, lead added email, new tag on a user, new lead, lead converted to user, new conversation, new unsubscription, new closed conversation ; "Reply and close" ne déclenche pas, il faut répondre puis fermer séparément). Actions : create/update user, update company, add user tag, new incoming message (plan valide requis), create user, add note, add event. Recherches : find user, find company, find lead. Espaces hébergés en UE ou en Australie : adapter le lien d'authentification (`app.eu.intercom`, `app.au.intercom`). Une Zap "tag depuis Google Sheets" tourne toutes les 15 minutes. Support : Zapier.
- **Facebook Lead Ads** : via Zapier uniquement (compte Zapier payant ou en essai, admin du compte publicitaire).
- **ApiX-Drive** (tierce) : Intercom source ou destination (Get Users/Leads, Create Users/Leads), sans code.
- **Segment** : installe aussi le Messenger sur les sites avec Segment ; activer "Enable connection to messenger" ; Identity Verification via `user_hash` ; pour GTM en région : paramètre `api_base`.
- **Mailchimp** : Subscribe (collecte d'e-mails dans le Messenger, liste sans champs de fusion obligatoires, plan payant), Sync (désabonnements dans les deux sens, par webhook Mailchimp ; ne crée pas d'enregistrement absent). **Campaign Monitor Subscribe** : même principe, compte Campaign Monitor payant. **Marketo** : leads, activités de conversation, déclenchement de campagnes, synchro des désabonnements dans les deux sens (webhook Marketo, Smart Campaign) ; ne peut pas être installée si Mailchimp Sync l'est (désinstaller d'abord) ; désabonnements historiques à mettre à jour via l'API.
- **Clearbit Reveal** : enrichissement par adresse IP du visiteur, uniquement lanceur de Messenger standard, enrichi à la première visite seulement, consomme du quota Clearbit.
- **Google Analytics (GA4)** : événements du Messenger (Opened Messenger, Closed Messenger, Triggered Message, Viewed Message, Started New Conversation, Sent a Reply, Provided Email Address, Interacted with App, Completed App Flow). Aucune donnée personnelle envoyée. Les chiffres peuvent différer des rapports Intercom (navigateurs bloquant GA). Fonctionne avec GTM en détection automatique, pas si l'identifiant est saisi à la main. Dimensions personnalisées à créer (custom_bot_id, eventCategory, eventLabel, message_id, page_title). Content Showcase ne déclenche pas Interacted with App ni Completed App Flow. Désinstaller puis réinstaller ne perd pas de données.
- **Google Calendar, Outlook Calendar** : créneaux dès 2 heures dans le futur, disponibilités réglables (Google par défaut semaine 9h à 12h et 14h à 17h, Outlook 10h à 12h et 14h à 17h), description limitée à 255 caractères, partage en conversation, par Qualify Leads (round robin) ou par message. L'app Outlook n'est pas envoyable par e-mail. **Google Meet** : tout plan payant, non disponible pour WhatsApp.
- **Content Showcase, Ask a Question, Get a Demo** : widgets Messenger (Content Showcase : modèles Announcement, Top articles jusqu'à 3, Job listing jusqu'à 3, Flexible list ; Ask a Question : stocke la réponse dans un attribut de personne ; Get a Demo : interface en anglais seulement, notification par e-mail, pas dans l'Inbox).
- **Typeform** : formulaire intégré au Messenger, notification à la soumission.

Sources : https://www.intercom.com/help/en/articles/304-zapier-app.md, https://www.intercom.com/help/en/articles/759189-facebook-lead-ads-app.md, https://www.intercom.com/help/en/articles/9740222-apix-drive-app.md, https://www.intercom.com/help/en/articles/2047-install-intercom-with-segment.md, https://www.intercom.com/help/en/articles/1829462-mailchimp-subscribe-app-capture-new-subscribers.md, https://www.intercom.com/help/en/articles/255-sync-unsubscribed-users-with-the-mailchimp-app.md, https://www.intercom.com/help/en/articles/1829519-campaign-monitor-subscribe-app-capture-new-subscribers.md, https://www.intercom.com/help/en/articles/2131398-marketo-app-send-leads-to-marketo-and-trigger-campaigns-automatically.md, https://www.intercom.com/help/en/articles/256-how-to-sync-unsubscribed-users-with-the-marketo-app.md, https://www.intercom.com/help/en/articles/1155850-clearbit-reveal-app.md, https://www.intercom.com/help/en/articles/2454807-google-analytics-app.md, https://www.intercom.com/help/en/articles/6990698-setting-up-the-ga4-integration-with-google-tag-manager.md, https://www.intercom.com/help/en/articles/1827330-google-calendar-app.md, https://www.intercom.com/help/en/articles/2688205-outlook-calendar-app.md, https://www.intercom.com/help/en/articles/1827276-google-meet-app.md, https://www.intercom.com/help/en/articles/1829568-content-showcase-app-promote-relevant-content-to-customers.md, https://www.intercom.com/help/en/articles/2108379-ask-a-question-app-learn-more-about-your-customers.md, https://www.intercom.com/help/en/articles/1827256-get-a-demo-app.md, https://www.intercom.com/help/en/articles/8340599-typeform-app.md

---

## 13. Construire sur Intercom (API, webhooks, jetons)

### Cadre
Developer Hub (https://app.intercom.com/a/apps/{workspace-id}/developer-hub/) pour créer des apps et récupérer les jetons. Espaces de développement gratuits, réservés au développement. Version courante de l'API : **2.18** (modifiable dans le Developer Hub ou par en-tête HTTP). Les pages de l'ancienne API 1.x (`/users`, `/leads`) ne s'appliquent plus : tout est **contact** (`/contacts`). Un contact a besoin d'un e-mail ou d'un `external_id` (pas `user_id`). Points d'accès listés : Admins, Articles, Companies, Contacts, Conversations, Data Attributes, Data Events, Data Export, Help Center, Messages, News, Notes, Segments, Subscription Types, Switch, Tags, Teams, Ticket Type Attributes, Ticket Types, Tickets, Visitors, Models (et Folders, Dynamic Content, Roles, Auth Tokens, Granted Companies).

### Authentification
- Jeton d'accès : pour lire et écrire dans **son propre** espace de travail. Se traite comme un mot de passe. Le régénérer invalide l'ancien tout de suite ; le nouveau jeton hérite de l'accès aux conversations du coéquipier qui l'a régénéré.
- **OAuth obligatoire** pour toute app qui accède aux données d'autres personnes (apps publiques, apps installées depuis un site) et pour les apps Canvas Kit. Ne jamais demander leur jeton aux clients. Un seul Client Secret actif ; rotation uniquement par le support (l'ancien est invalidé immédiatement, les jetons déjà émis continuent de fonctionner).
- Limites de débit : apps privées 10 000 appels par minute et par espace, partagés entre toutes les apps privées ; apps publiques 10 000 par minute et par app, 25 000 par minute par espace. Erreurs fréquentes : 403 "API Plan restricted" (API non incluse dans le plan), 409 (conflit, par exemple e-mail déjà existant : utiliser la mise à jour), 429 (limite atteinte).
- Création en masse de contacts : endpoint Bulk create contacts. Pas d'export de conversations en masse (utiliser Data Export), pas de suppression de notes en masse. Un contact archivé ne se désarchive que par l'API. Les attributs personnalisés doivent exister avant (Settings > Data > People). Une conversation créée par l'API n'apparaît dans l'Inbox qu'après une réponse du contact, sauf `create_conversation_without_contact_reply: true` ; un corps vide crée une coquille irrécupérable.
- Les tickets "back-office" comptent dans les conversations retournées par l'API (champ `ticket` renseigné) mais pas dans les rapports de l'interface.

### Webhooks
Notifications en temps réel (contact créé, conversation entrante, reçu de message sortant, changement du mode absent d'un admin, etc.). Réception : relance en cas de réponse non 2xx (rendre le point d'arrivée idempotent), délai de réponse court, ordre non garanti (utiliser les horodatages), aucun historique de livraisons dans le Developer Hub (journaliser de son côté). L'enregistrement des réglages envoie une requête de test. Exemples de sujets : `conversation.admin.assigned`, `contact.user.tag.created`, `granular.unsubscribe`, `conversation.rating.added`.

### Apps Inbox et Messenger
Construites avec **Canvas Kit** ; pas de re-habillage du Messenger. Installation sur un espace via Test & Publish > Your Workspaces ; publication dans l'App Store via le Developer Hub. SDK pour iOS, Android et React Native. Un lien peut ouvrir un article dans le Messenger via la méthode `showArticle`.

### Autres éléments du FAQ développeur (hors apps)
Domaine personnalisé du Help Center : CNAME vers `us.intercomhelpcenter.com` (ou `eu.intercomhelpcenter.com`) pour le HTTPS rapide, qui n'est pas activé par défaut (le support l'active) ; propagation DNS jusqu'à 72 heures ; avec un CDN (Cloudflare) en mode "DNS only" et SSL Flexible ou Full, pas Full (Strict). Un Help Center non en statut Live donne "not found". Les `linked_objects` d'une conversation ou d'un ticket ne sont pas paginés (1 000 maximum, `has_more`).

Sources : https://www.intercom.com/help/en/articles/9071694-intercom-developer-faqs.md, https://www.intercom.com/help/en/articles/305-webhooks.md, https://www.intercom.com/help/en/articles/308-get-started-building-on-intercom.md, https://www.intercom.com/help/en/articles/8922207-apps-and-integrations-faqs.md

---

## Pour MEGGA

### Stripe dans Intercom : ce que cela couvre et ne couvre pas
- L'app Stripe d'Intercom est surtout un **écran de lecture** : client, abonnements actifs, trois derniers paiements, détail au clic, plus la création d'un client Stripe. Aucun remboursement, avoir ou changement d'abonnement n'est documenté. Les remboursements, avoirs, factures et la pause pour impayé de MEGGA resteront donc dans la console interne et la porte de MEGGA, pas dans Intercom, sauf à construire un data connector.
- Les données importées (plan, prix, statut d'abonnement, impayé `stripe_delinquent`, carte, événements `charged`, `charge_failed`, `charge_refunded`, `deleted_subscription`, `invoice_created`) permettent à un conseiller (humain ou Fin) de voir l'état de facturation d'un titulaire dans la conversation. Elles ne contiennent pas les crédits consommés, les crédits achetés, le plafond d'usage, l'essai unique ni la pause de service, qui n'existent que dans le moteur de MEGGA. Un titulaire qui demande "combien de crédits me reste-t-il ?" ne peut pas être servi par l'app Stripe seule.
- Prérequis bloquants à anticiper : plan Intercom Essential au minimum, compte Stripe en production, admin Stripe pour connecter, correspondance par **e-mail** (le titulaire doit écrire avec l'adresse de son compte Stripe), synchro du **mode live uniquement** (impossible de rejouer des essais avec des clients de test). La sync crée des utilisateurs Intercom depuis Stripe (avec ou sans identifiant utilisateur) : décider de la clé (par exemple l'identifiant de support `MG-XXXX-XXXX`) avant d'activer, car la valeur choisie ne se met plus à jour.
- Le jeton Stripe automatique des data connectors a des en-têtes verrouillés ; la documentation ne dit pas s'il autorise l'écriture. Avant d'envisager un remboursement par Fin ou par un coéquipier via data connector, vérifier l'étendue réelle du jeton. Dans tous les cas, la règle des deux associés (accord au-delà de 50) et le motif obligatoire de la console n'existent pas dans Intercom : un connecteur de remboursement les contournerait. La page Shopify montre le modèle que fait Intercom pour ses propres remboursements (montant calculé, motif obligatoire en liste, plafonds, journal d'audit exportable) : c'est une référence de garde-fous, absente de l'app Stripe.
- Fin lit Stripe, il ne l'écrit pas via l'app. Aucune "tâche Fin" de remboursement Stripe n'est annoncée dans ce lot.

### Ce que MEGGA pourrait confier à Intercom
- Lecture de l'état de facturation par un humain ou Fin (statut, impayé, prochaine échéance) pour répondre aux questions de paiement, avec le support déjà reçu sur support@megga.ai.
- Réponses automatiques hors horaires et routage par un Workflow, via un data connector vers l'API Intercom elle-même (exemple documenté).
- Notifications d'équipe : l'intégration native Slack (l'ancienne app est dépréciée) ou, plus lourd, une app tierce payante.
- Liaison de tickets vers un outil de suivi de bugs (Jira for Tickets, GitHub) pour le produit : synchro limitée au titre et à la description en mode Basic.
- Création d'enregistrements dans un CRM depuis l'Inbox, si MEGGA en adopte un.
- Webhooks et API 2.18 pour relier Intercom aux outils de MEGGA sans code d'app Messenger.

### Ce qu'il ne faut pas lui confier
- Le **contenu** de l'agent d'un titulaire (ce qu'il lit, écrit, retient) : aucune app ni data connector ne doit le recopier dans Intercom. Les custom objects et attributs sont stockés **dans Intercom**, tout comme les transcriptions envoyées à un CRM. Ne mettre dans Intercom que des chiffres et l'identifiant de support.
- Les remboursements sans garde-fous, les offres de crédits, la pause ou la coupure d'un agent : ces actions exigent l'accord d'un associé, le motif et l'audit de la console. Les actions de Fin dans un système externe ne sont limitées que par ce que le serveur appelé vérifie (la documentation rappelle que le serveur doit valider lui-même les entrées de Fin).
- Un connecteur sensible sans **customer authentication** : par défaut un connecteur s'exécute sans vérifier l'identité de la personne qui écrit. Pour un titulaire, activer l'option du connecteur (onglet Security) et au minimum Email OTP, ou JWT pour le Messenger.

### Risques et points de vigilance
- Dérive entre documents : la FAQ générale évoque encore la création et l'upgrade d'abonnements par l'app Stripe, la page Stripe dit que l'envoi d'abonnements via le Messenger n'est plus pris en charge depuis décembre 2025. Vérifier dans le produit avant de promettre une fonction au support.
- Apps tierces : aucun support Intercom ; un incident sur une app tierce reste chez l'éditeur. Les apps first-party n'ont pas de support sur le système externe.
- Pièges de maintenance qui coûtent du temps à une petite équipe : réautorisation Jira tous les 365 jours, jetons de connecteur non supprimables, renommer un connecteur désynchronise les workflows, plafonds de temps (3 secondes de connexion, 30 secondes de réponse) qui interdisent les opérations lentes, journaux conservés 14 jours seulement.
- Résidence des données et nLPD ou RGPD : Shopify et d'autres intégrations signalent la région de l'espace (US, UE, AU). Les jetons et les données de clients transitent par les apps connectées. La documentation de ce lot n'indique pas où sont hébergées les données d'un data connector. Vérifier l'hébergement de l'espace Intercom avant de synchroniser des données de facturation de titulaires suisses ou européens, et prévoir la suppression (la désinstallation d'une app ne supprime pas les données déjà synchronisées dans Intercom, et Intercom ne conserve aucun historique de réglages).
- Coûts : l'app Stripe est incluse dans les plans Essential, Advanced, Expert (pas de prix dans ces pages). Le plan peut conditionner Workflows, Fin et plusieurs apps (Jira Custom automation, GitHub Workflows, Salesforce Advanced). Les résolutions de Fin sur Slack via Channeled sont facturées par Intercom, en plus de l'abonnement Channeled. Custom objects : 15 objets et 100 000 enregistrements inclus aujourd'hui (prix au 01.12.2026, à revérifier).
