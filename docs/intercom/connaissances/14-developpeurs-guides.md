# Plateforme développeur d'Intercom : authentification, API, Fin Agent API, MCP, installation web, guides

Relevé le 01.12.2026 d'après la documentation officielle d'Intercom.

Ce lot couvre le côté développeur : comment créer une app, s'authentifier, appeler l'API REST, brancher Fin depuis un système externe (Fin Agent API, Fin Custom Helpdesk), exposer Intercom à un agent IA (serveur MCP), installer et sécuriser le Messenger sur un site, et les guides pratiques (tickets, Help Center, rapports, contacts). Tout ce qui suit vient des pages officielles de la plateforme développeur. L'adresse publique d'une page est `https://developers.intercom.com/` suivi du chemin de la page sans l'extension.

## 1. Espace de travail et apps (Developer Hub)

**Ce que c'est.** Dans Intercom, tout passe par une app : un conteneur de fonctions (appels API, webhooks, apps de Messenger ou d'Inbox) qui s'installe sur un ou plusieurs workspaces de la même région. On crée et gère les apps dans le Developer Hub (`Your apps`, bouton `New app`). À la création, l'app est préinstallée sur le workspace choisi et un Access Token est fourni dans la page `Authentication`.

**Deux situations :**
- App privée (pour son propre workspace payant) : on se connecte à l'app Intercom, on ouvre le Developer Hub et on crée l'app pour ce workspace.
- App publique (partagée avec plusieurs clients) : il faut obligatoirement créer un workspace de développement gratuit, distinct, pour développer et publier.

**Limites d'un workspace de développement :** il ne peut pas devenir un workspace de production, il n'existe qu'en région US, il n'envoie ni e-mails sortants ni notifications push, son Help Center ne peut jamais être mis en ligne, son Messenger porte un filigrane, et il est limité à 20 utilisateurs ou leads (les plus anciens en trop sont archivés régulièrement). On peut en créer autant qu'on veut. Piège : pour un workspace payant hébergé en Europe ou en Australie, on ne peut pas installer une app de workspace de développement (US) ; Intercom recommande alors de développer directement dans le workspace payant, ou de recopier réglages et endpoints à la main.

**Workspace ID et App ID** désignent la même valeur : la chaîne qui suit `apps/` dans l'URL de l'app Intercom (par exemple `ecahpwf5`).

**Bonnes pratiques pour une app publique** (guide Building Successful Apps) : partir d'un problème client, ne pas reconstruire Intercom, utiliser OAuth comme seule méthode d'autorisation, demander le minimum de scopes, utiliser la dernière version stable de l'API, utiliser Canvas Kit pour tout ce qui doit vivre dans le Messenger ou l'Inbox, créer deux apps (une de développement nommée avec `[Dev]` ou `[Staging]`, une de production), prévoir 7 à 14 jours de revue par Intercom (rejet possible, notamment pour scopes excessifs), ne pas promouvoir d'achats externes dans les apps Canvas Kit (règles des magasins d'applications mobiles), ne pas laisser croire à un partenariat avec Intercom, et assurer le support client de l'app.

Sources : https://developers.intercom.com/docs/build-an-integration/getting-started, https://developers.intercom.com/docs/build-an-integration/learn-more/building-successful-apps

## 2. Authentification : Access Token et OAuth

### Access Token (apps privées)
- À utiliser pour accéder aux données de son propre workspace : scripts, automatisations, app privée.
- Fourni dès la création de l'app, visible dans `Configure > Authentication` et dans `Test & Publish > Your Workspaces` (Developer Hub).
- Il est émis au nom d'un teammate : celui qui a installé l'app ou celui qui a régénéré le token en dernier. Son accès aux conversations est donc limité par l'accès de ce teammate, en plus des scopes de l'app (voir plus bas).
- À traiter comme un mot de passe, ne jamais le donner à un tiers. Un éditeur d'app qui demande le token à ses clients viole les conditions d'Intercom et risque la révocation de son accès API.
- Rotation : Developer Hub, `Test and Publish`, choisir le workspace, `Regenerate token` (nouveau token) ou `Uninstall app` (révocation totale). Désinstaller est destructif : l'app perd tout accès et les workflows ou apps Canvas Kit qui en dépendent cessent de marcher.
- Utilisation : en-tête `Authorization: Bearer <token>`, avec `Accept: application/json`.

### OAuth (apps publiques)
À utiliser dès qu'on accède aux données d'autres workspaces, ou si on demandait jusque-là des clés API aux clients.
1. Dans l'onglet `Authentication`, cocher `Use OAuth`. Renseigner les Redirect URLs (HTTPS obligatoire ; on peut en mettre plusieurs, la première est la défaut, on choisit avec le paramètre `redirect_uri` après approbation, ce qui permet d'y mettre test et production) et les scopes.
2. Récupérer `client_id` et `client_secret` dans `Basic information`.
3. Rediriger l'utilisateur vers l'hôte d'autorisation de sa région avec `client_id` et `state` (chaîne aléatoire anti-CSRF) : US `https://app.intercom.com/oauth`, EU `https://app.eu.intercom.com/oauth`, Australie `https://app.au.intercom.com/oauth`. Avec le mauvais hôte, l'utilisateur doit choisir sa région dans un menu, sauf s'il se connecte avec un compte Google : dans ce cas le mauvais hôte échoue.
4. Après accord, Intercom redirige vers l'URL de rappel avec `code` et `state` (vérifier `state`). Le `code` peut se terminer par `=`, à conserver ; un `401 Unauthorized Code` vient souvent de là.
5. Échanger le code par un POST sur `https://api.intercom.io/auth/eagle/token` avec `code`, `client_id`, `client_secret`. Réponse : `token_type` (`Bearer`), `token` et `access_token` (même valeur).
6. Tester avec `GET https://api.intercom.io/me` (renvoie l'admin et l'app, dont la région, `identity_verification`, `has_inbox_seat`).
- Des bibliothèques OAuth existent pour plusieurs langages. Pour Go, vérifier que `email_verified` est vrai pour éviter l'usurpation.
- Le token OAuth utilise la version d'API choisie dans les réglages de l'app, même pour les tokens déjà émis.

### Scopes OAuth
Choisis via cases à cocher (page d'autorisation). Il faut le strict nécessaire : les scopes excessifs sont la première cause de rejet à la revue. Si l'app utilise Canvas Kit, quatre scopes sont imposés : lire et lister utilisateurs et sociétés, lire les conversations, lire les admins, collecter les données d'app.

Données de personnes et de conversations : lire et lister utilisateurs et sociétés ; lire et écrire les utilisateurs (liste, actions en masse, rattachement aux sociétés) ; écrire utilisateurs et sociétés (créer, modifier, supprimer, y compris tags) ; lire un seul utilisateur et une seule société ; lire les tags ; écrire les tags ; lire les conversations ; écrire les conversations (répondre, marquer comme lu, clore) ; supprimer des conversations et leurs métriques (irrécupérable) ; lire et écrire des événements ; lire les compteurs ; écrire les attributs de données ; exporter les données de messages ; exporter les données de contenu ; lire et écrire les tickets (lire = voir, écrire = créer) ; lire et écrire des instances d'objets personnalisés ; lire le statut des jobs.

Données de workspace : lire les admins (tous ou un seul) ; mettre à jour les admins (mode absent) ; lire le journal d'activité des admins ; lire les données saisies dans l'app ; lire et lister, ou lire et écrire, les news items et newsfeeds ; lire et lister les articles ; lire, créer, modifier et supprimer articles, collections, sections, articles internes et dossiers (`read_write_articles_scope`) ; créer et mettre à jour des articles sans pouvoir supprimer (`create_update_articles`, nouveau en novembre 2026, voir section 4) ; créer des redirections d'appel téléphonique ; lire et écrire le contenu IA ; lire, ou lire et écrire, les data connectors (configuration, résultats d'exécution, webhooks d'exécution).

**Les scopes s'additionnent** : une app qui a à la fois `create_update_articles` et `read_write_articles_scope` peut supprimer. Un token garde les scopes avec lesquels il a été émis : en régénérer un après toute modification. Élargir les scopes d'une app installée ailleurs impose à chaque workspace de réautoriser l'app.

**Limitation par le teammate installateur (toutes versions d'API, depuis juillet 2026).** L'accès aux conversations dépend du teammate qui a autorisé l'app (OAuth) ou installé/régénéré le token (app privée). S'il n'a pas accès à `All conversations` (réglage `Settings > Workspace > Teammates`), alors : toute requête sur une conversation hors de son accès renvoie `403` avec le code `token_unauthorized` ; liste et recherche ne renvoient que ses conversations ; les webhooks `conversation.*` ne sont livrés que pour elles. L'effet est immédiat, sans réinstallation. Les requêtes d'une app Canvas Kit sont jugées sur le teammate installateur, pas sur celui qui regarde l'Inbox. Pour couvrir toutes les conversations, faire installer l'app par un teammate à accès complet.

**Webhooks et scopes** : chaque topic de webhook exige le scope correspondant (par exemple créer un utilisateur ou lead demande `Read and write users`).

### Installation et désinstallation
- App privée : `Test & Publish > Your Workspaces`, `Install app` à côté du workspace voulu (un Access Token est alors fourni).
- App publique : OAuth obligatoire dans tous les cas. Deux modes d'installation : directement depuis l'App Store d'Intercom (renseigner une `Direct installation URL` qui lance le flux OAuth, obligatoire dès que l'app utilise Canvas Kit) ou depuis son propre produit (renseigner une `Learn more URL`). Après installation réussie, rediriger vers `https://app.intercom.com/appstore/redirect?install_success=true`, en cas d'échec `install_success=false&error_message=...`.
- Désinstallation : on peut fournir une URL qui reçoit un POST avec `{"app_id": "..."}` à chaque désinstallation ou révocation, et on peut révoquer un token par `POST https://api.intercom.io/auth/uninstall`.

### Contrôle de santé d'installation (Installation Health Check)
Intercom appelle au moins une fois par jour et par workspace l'URL déclarée dans `Installation status` (POST avec `workspace_id`, requête signée par `X-Body-Signature`). L'app répond un état : `OK`, `UNHEALTHY` (message obligatoire, 2 084 caractères max, avec bouton facultatif `URL_CTA` ou `REINSTALL_CTA`) ou `UNKNOWN`. Un état `UNHEALTHY` déclenche un e-mail aux admins du workspace (une seule fois par changement, jusqu'à 24 heures de délai) et une bannière sur la fiche App Store. On peut prévenir Intercom plus vite par `POST https://api.intercom.io/app_install/status` (version 2.2 ou plus).

Sources : https://developers.intercom.com/docs/build-an-integration/learn-more/authentication, https://developers.intercom.com/docs/build-an-integration/learn-more/authentication/setting-up-oauth, https://developers.intercom.com/docs/build-an-integration/learn-more/authentication/oauth-scopes, https://developers.intercom.com/docs/build-an-integration/learn-more/authentication/installing-uninstalling-apps, https://developers.intercom.com/docs/build-an-integration/learn-more/installation-health-check

## 3. API REST : régions, versions, formats, pagination, limites

### Régions
Trois régions d'hébergement. `api.intercom.io` route vers la bonne région, mais on peut fixer la région : US `https://api.intercom.io`, Europe `https://api.eu.intercom.io`, Australie `https://api.au.intercom.io`. Pour le Messenger web, la base d'API est différente (voir section 12).

### Conventions
- JSON encodé en UTF-8, listes ou objets seuls. Erreurs 4xx et 5xx avec corps JSON listant les erreurs. HTTPS obligatoire.
- GET lit, POST crée ou met à jour, DELETE supprime ; pas de modification par GET. L'en-tête `Accept: application/json` est requis (sinon 404 ou 406 possibles) ; `Content-Type` pour POST et PUT.
- Modèle "must ignore" : un client doit ignorer les champs qu'il ne connaît pas et ne pas supposer la présence des champs optionnels. Une requête invalide ou incomplète peut recevoir `422 Unprocessable Entity`.
- Dates : toujours timestamps Unix en secondes, en UTC (`created_at`, `updated_at`). Valeurs optionnelles vides : `null` ou `[]`/`{}`.
- Identifiants : chaîne opaque de 128 caractères au plus. Hors `workspace_id`, un `id` n'est unique que dans un workspace : toujours stocker `workspace_id` avec l'`id` (la règle s'applique aux conversations, et depuis avril 2023 aux parties de conversation). Le `id` d'un contact est parfois nommé `intercom_user_id`. Contacts et sociétés acceptent aussi des identifiants externes définis par le client.
- Encodage HTML : `name`, `user_id`, `company_id` et `email` sont échappés (guillemets, apostrophes, `&`, `<`, `>`) dans les réponses. Encoder en URL les paramètres comme `email`.
- Quand un POST /messages part d'un `from` de type user ou lead, il crée en fait une conversation initiée par ce contact (`to`, `cc`, `bcc` ignorés) ; pour cela, préférer `POST /conversations`.

### Versions de l'API
- Versionnée, numéro qui monte de 0,1 à chaque sortie (de 1 si fonctionnalité majeure), sans semver. Dernières versions au relevé : 2.18 (2026-11-09), 2.17 (2026-10-12), 2.16 (2026-07-15), 2.15 (2026-02-10), 2.14 (2025-08-15), puis la série 2.x jusqu'à 2.0 (2020-01-30) et 1.x ; plus une version `Preview` (changements expérimentaux, pas pour la production).
- Changements cassants (livrés seulement dans une nouvelle version) : suppression d'une opération, d'un paramètre ou d'un champ, renommage, nouveau paramètre obligatoire, type modifié, valeur d'énumération retirée, nouvelle règle de validation, changement d'authentification.
- Choisir la version : soit dans le Developer Hub (menu `API Version`, `Change version` ; un tableau signale les topics de webhooks non disponibles dans la nouvelle version, à supprimer avant de continuer), soit par l'en-tête `Intercom-Version` à chaque appel. L'en-tête l'emporte sur le réglage de l'app. On peut revenir en arrière. Pour tester une version : en-tête, ou une app privée créée sur la version cible. Procédure de bascule sûre : envoyer l'en-tête depuis le code de production, puis changer la version de l'app, puis retirer les en-têtes. Intercom peut imposer des changements de sécurité sur d'anciennes versions.
- Le SDK de génération OpenAPI n'est pas officiellement supporté. SDK serveur existants : PHP, Node, Ruby, Go, Java, .NET (plus un plugin Rails). SDK Messenger pour web et mobile dans la section Installation.

### Pagination
- Curseur, sur les API de liste (GET) et de recherche (POST `.../search`). `per_page` : 20 par défaut, 150 au maximum (certaines API ont leur propre défaut).
- Liste : `per_page` en paramètre de requête. Recherche : `per_page` dans l'objet `pagination` du corps.
- La réponse contient `pages` : `page`, `per_page`, `total_pages` et, tant qu'il reste des résultats, `next.starting_after` (le curseur) ; `total_count` pour le total. On envoie `starting_after` avec la même requête pour avancer, jusqu'à disparition de `next`. On ne peut pas sauter à la page X.
- Piège : le curseur de recherche est sans état. Si des éléments changent entre deux pages, on peut voir des doublons ou manquer des éléments.
- Tri des recherches : objet `sort` avec `field` (champ cherchable) et `order` (`ascending` ou `descending`, défaut `descending`). Tri par défaut `last_request_at` décroissant.
- Les API de comptes (`counts`) paginent aussi (50 par page par défaut).
- Un point : le serveur MCP utilise la pagination à curseur pour certains outils et par pages pour d'autres (section 8).

### Limites de débit
- Débit par défaut cité dans les guides : 10 000 appels API par minute et par app. Au dépassement : `429`. Pour les imports en masse, découper en lots. Depuis septembre 2026, un plafond côté moteur de recherche renvoie `429 Too Many Requests` avec un en-tête `Retry-After` (nombre de secondes), au lieu d'une `500` : attendre la durée indiquée. Les API de recherche peuvent être plus lentes que la moyenne (paginer, optimiser les requêtes).
- Plafonds de volume : suppression en masse de contacts (`POST /contacts/bulk/delete`) jusqu'à 1 000 par requête depuis octobre 2026 (versions 2.17 et plus), et des sociétés en Preview ; création et mise à jour en masse restent à 100 par requête. Une requête trop grosse renvoie `422`. Un contact peut avoir au plus 1 000 sociétés associées (au-delà : `400` avec code `contact_company_limit_exceeded`, depuis février 2026).
- Workspace de développement : 20 contacts maximum.
- Mise à jour du Messenger web : 20 appels `update` par 30 minutes avant limitation (section 12).

Sources : https://developers.intercom.com/docs/build-an-integration/learn-more/rest-apis, https://developers.intercom.com/docs/build-an-integration/learn-more/rest-apis/api-changelog, https://developers.intercom.com/docs/build-an-integration/learn-more/rest-apis/update-your-api-version, https://developers.intercom.com/docs/build-an-integration/learn-more/rest-apis/pagination, https://developers.intercom.com/docs/build-an-integration/learn-more/rest-apis/pagination-cursor, https://developers.intercom.com/docs/build-an-integration/learn-more/rest-apis/pagination-sorting-search, https://developers.intercom.com/docs/build-an-integration/learn-more/rest-apis/use-of-http, https://developers.intercom.com/docs/build-an-integration/learn-more/rest-apis/compatibility, https://developers.intercom.com/docs/build-an-integration/learn-more/rest-apis/encoding, https://developers.intercom.com/docs/build-an-integration/learn-more/rest-apis/identifiers-and-urls, https://developers.intercom.com/docs/build-an-integration/learn-more/rest-apis/make-an-api-call, https://developers.intercom.com/docs/build-an-integration/learn-more/rest-apis/sdks-plugins, https://developers.intercom.com/docs/build-an-integration/learn-more/object-model

## 4. Changements hors version récents (à connaître)

Ces changements s'appliquent à plusieurs versions et sont listés dans la page "Unversioned changes" (le signe de danger marque une rupture possible) :
- **Décembre 2026** : `POST /messages` renvoie `400` avec le code `whatsapp_monthly_limit_reached` quand le workspace a atteint sa limite mensuelle d'envois WhatsApp ; l'envoi reprend le 1er du mois suivant.
- **Novembre 2026** : le webhook `admin.away_mode_updated` ne part plus si seuls les canaux de disponibilité changent. Les résultats QA (`scorecards`, `monitor_evaluations`) demandés avec `include_scorecards` ou `include_monitors` sont limités aux permissions Quality du teammate installateur (versions 2.16 et plus). `GET /contacts/{id}/banners` exige désormais le scope `read_write_users` (sinon `401 token_unauthorized`) car lister les bannières enregistre une impression. À partir du 16 novembre 2026, les résultats d'exécution de data connectors ne renvoient `request_body`, `response_body` et `raw_response_body` qu'aux apps créées dans le Developer Hub du workspace lui-même (ni apps d'un autre workspace, ni apps de l'App Store), sauf via le serveur MCP d'Intercom. Nouveau scope `create_update_articles`.
- **Octobre 2026** : suppression en masse jusqu'à 1 000 éléments ; `ticket.state.updated` n'est plus envoyé à la création d'un ticket à partir du 23 novembre 2026 (seul `ticket.created` part, avec l'état initial, donc s'abonner à `ticket.created`) ; les erreurs de validation de la Fin Agent API nomment `conversation_id` ; Fin Agent API : paramètre `environment`, jusqu'à 20 attributs de conversation, `sources` dans `fin_replied` ; les requêtes que le serveur MCP fait au nom d'un teammate sont limitées à ce que ce teammate peut faire dans Intercom, avec `403 action_forbidden` et `data.required_permissions` en cas de refus.
- **Septembre 2026** : `intercom_conversation_id` renvoyé par les endpoints Fin Agent API ; répondre à un ticket avec `message_type: comment` est refusé (`400 parameter_mismatch`) sur les tickets tracker et sur les tickets back-office non partagés avec le client (utiliser `note`) ; les topics de webhooks "en masse" sur contacts, sociétés et visiteurs n'acceptent plus le scope `read_single_user`, mais `read_users_companies` ou `read_write_users` (43 topics ; abonnements existants conservés jusqu'à la prochaine reconstruction de la définition de webhook ; réautorisation par workspace nécessaire).
- **Juillet 2026** : limitation par le teammate installateur (voir section 2) ; endpoint `POST /fin/csat` et événement `csat_requested`.
- **Août 2026** : réponses Fin Voice avec `attributes` classifiés et `data` (métadonnées d'enregistrement), versions 2.15 et plus.
- **Mai 2026** : `PUT /conversations/{id}` avec `custom_attributes` renvoie `400 INVALID_PARAMETER` si le workspace a plusieurs attributs de conversation non archivés de même nom (renommer ou archiver les doublons).
- **Avril 2026** : `message.id` sur `fin_replied` ; paramètre `cross_post` sur la réponse de ticket back-office (note recopiée dans les conversations liées).
- Plus ancien : métadonnées `ai_agent` dans l'API des conversations (mai 2024, voir section 13) ; `created_at` définissable à la création ou la réponse d'une conversation (utile pour importer) ; `company_id` à la création de ticket ; états de ticket `ticket_state_internal_label` et `ticket_state_external_label` ; `email_domain` sur les contacts ; articles de liste sans `statistics` (à récupérer article par article) ; données Twitter masquées.

Source : https://developers.intercom.com/docs/build-an-integration/learn-more/rest-apis/unversioned-changes

## 5. Fin Agent API

**À quoi ça sert.** Piloter Fin depuis son propre agent ou produit. Vous appelez Fin, Fin vous notifie de ses statuts et réponses par événements envoyés à un webhook. Disponible à partir de la version d'API 2.14 (2.16 pour certaines fonctions).

**Accès et installation.** Demander l'accès dans `Settings > Integrations > Fin Agent API` en décrivant l'usage. Une fois accordé, `Fin Agent API` apparaît sous `Fin AI Agent > Deploy`. Là : `Generate API key`, puis `Manage API key` pour copier la clé (utilisée comme Bearer token). Le token a deux scopes par défaut : `write_conversations` et `read_write_users`, suffisants pour tout. Il doit rester côté serveur uniquement (jamais dans du code client, ni dépôt public). Il ne peut pas servir pour les autres API d'Intercom (créer une autre clé ou app pour cela). Pour ajuster les scopes : `Settings > Developer Hub > App Packages`, app `Fin Agent API`, section OAuth, puis régénérer le token.

**Webhook de notifications.** On saisit une URL de rappel dans les réglages ; une fois enregistrée, un secret de signature est généré. Chaque requête porte l'en-tête `X-Fin-Agent-API-Webhook-Signature` : une signature HMAC-SHA256 (hexadécimale) du corps avec ce secret, à recalculer et comparer.

**Deux manières de s'en servir :**
- Fin comme outil : votre agent garde la main du tour et appelle `ask`, `escalate` ou lance une procédure ; adapté à une orchestration propre.
- Démarrer une conversation avec Fin : vous lui passez tout le tour (contenu, consignes, escalades, procédures), il résout de bout en bout et rend la main.

**Endpoints.**

| Endpoint | Usage |
| --- | --- |
| `POST /fin/capabilities` | Liste, pour un utilisateur donné, les procédures et actions disponibles (définitions d'outils : `name`, `description`, `inputSchema`, `endpoint`, `method`). Les procédures s'appellent `run_procedure_<slug>_<id>` ; leur description est enveloppée dans des balises `untrusted-content`. Actions statiques : `reply`, `ask`, `escalate`. Ne crée pas de conversation. |
| `POST /fin/ask` | Une réponse autonome à une question. Pas de questions de suivi, pas de procédure, Fin ne décide pas d'escalader seul (une règle d'escalade peut quand même s'appliquer). Conversation close après la réponse, fin sur le statut `complete`. |
| `POST /fin/start` | Démarre une conversation : message, utilisateur, historique (10 messages au plus) et attributs de conversation (20 au plus). |
| `POST /fin/reply` | Suite d'une conversation existante, quand Fin attend l'utilisateur. |
| `POST /fin/procedures/{procedure_id}/run` | Exécute une procédure donnée de façon déterministe, sur une nouvelle conversation ; échoue en `422` si la procédure n'existe pas, n'est pas en ligne, n'est pas disponible sur le canal Fin Agent API, ne correspond pas à l'audience, si aucun profil Fin ne gère la conversation ou si `conversation_id` est déjà utilisé. |
| `POST /fin/escalate` | Passe la main à un humain. Soit `conversation_id` (conversation existante), soit `user` (sans conversation préalable), pas les deux ; `context` facultatif (10 000 caractères au plus, visible de tout teammate ayant accès, donc pas d'identifiants ni de données personnelles inutiles). |
| `POST /fin/csat` | Enregistre la note de satisfaction. |

**Champs communs.** `conversation_id` est votre identifiant externe. `user.id` (obligatoire) correspond au `user_id` Intercom ; l'utilisateur est créé s'il n'existe pas, son e-mail est mis à jour s'il diffère, ses `attributes` (10 au plus) sont fusionnés. Seul le rôle `user` est pris en charge (ni leads, ni visiteurs) ; attention, ces mises à jour touchent la fiche sur tous les canaux. `message` : `author` (`user`, `agent` ou `fin`), `body`, et `timestamp` ou `timestamp_ms` (obligatoire, sinon `422` ; sert à dédupliquer sur 5 minutes ; `timestamp_ms` l'emporte si les deux sont envoyés). `attachments` : 10 au plus. `response_format` : `html` (défaut) ou `markdown` (`403` si non activé sur le workspace ; à répéter à chaque requête ; Fin peut retomber en `html`, lire `message.format`). `environment` : seulement pour les workspaces Fin for Platforms (même valeur que `messenger_environment`), sinon ignoré ; un identifiant inconnu donne `422 Invalid environment`. La réponse immédiate renvoie `status: thinking` ; la suite arrive par événements. Des erreurs non fatales (attribut inexistant ou de type invalide) sont rendues dans `errors`.

**Statuts de Fin.** `thinking` (démarrage d'une procédure, pas à chaque tour), `replying` (une partie de réponse), `awaiting_user_reply` (Fin attend l'utilisateur), `escalated`, `resolved` (l'utilisateur a indiqué que c'est résolu), `complete` (flux terminé : résolu, escaladé, procédure finie, conversation close après inactivité ou spam). Un `ask` finit toujours en `complete`.

**Événements.**
- `fin_status_updated` : `status`, avec `reason` quand `escalated`.
- `fin_replied` : `message` (`id`, `author`, `body`, `timestamp_ms`, `sources`, `format`) et `status`. Avec la version 2.16 ou plus, les réponses intermédiaires ont `replying` et un `fin_status_updated` `awaiting_user_reply` est envoyé quand Fin a fini ; avant 2.16, chaque `fin_replied` porte `awaiting_user_reply` et aucun `fin_status_updated` correspondant n'est émis. Il faut attendre ce dernier signal avant d'inviter l'utilisateur à répondre. `message.sources` (2.14 et plus) liste les contenus cités, dans l'ordre des marqueurs `[n]` du corps, avec `title`, `type` (`article` ou `external`) et `url`.
- `csat_requested` : options de notation `terrible`, `bad`, `ok`, `good`, `amazing` (avec `emoji` et `label` localisé ; afficher le `label`, renvoyer la `key`).

**CSAT.** La collecte se règle côté Intercom (réglages CSAT du workflow Fin), pas par l'API. Renvoi de la même note : sans effet et accepté, même fenêtre fermée ; autre note : prise en compte seulement fenêtre ouverte ; une première remarque peut être ajoutée même après fermeture, mais une fois une remarque enregistrée la note est verrouillée. Erreurs `422` : conversation inconnue, aucune note demandée, fenêtre fermée, note invalide, note verrouillée.

**Raisons d'escalade** (`reason`) : `Escalation requested via API` (appel à `/fin/escalate`), `Escalation requested by user`, `Escalation rule: {rule_name}`, `Escalation rule matched`, `Routed to team`, `Conversation finished without resolution`. Le champ est facultatif.

**Escalade et Helpdesk.** Avec le Helpdesk d'Intercom, Fin résume la conversation et ouvre une nouvelle conversation Helpdesk (le résumé et le `context` en note interne) vers la boîte de l'équipe, et ferme la conversation d'agent d'origine. On peut changer ce comportement avec un Operator Workflow déclenché par les escalades Fin Agent API : le workflow remplace alors le comportement par défaut. Sur Fin for Platforms (pas de Helpdesk), `conversation_id` est obligatoire, `user` est rejeté, `context` n'est pas transmis : on reçoit le statut `escalated` et on passe la main sur sa propre plateforme. L'escalade fixe `ai_agent.resolution_state` à `escalated` (un état, pas une résolution facturable).

**Prix.** Facturation aux résultats (outcomes) : au plus une fois par conversation, uniquement si Fin atteint un résultat facturable ; une conversation que Fin répond via l'API compte comme une résolution. Une escalade sans résolution et `/fin/capabilities` ne sont pas facturés. Intercom précise que le tarif de la Fin Agent API est en cours de finalisation et peut changer (à revérifier). Détail dans l'article Intercom "Understanding Fin outcomes".

**HTML des réponses.** Par défaut `message.body` est du HTML rendu côté serveur : `p`, `h1` à `h4`, `b`/`strong`/`i`/`em`, `a` (avec `href`, `target`, et citations en ligne), `ol`/`ul`/`li` imbriquables, `pre`/`code`, `img` (`src`, `alt`, `width`, `height`, dans un `div`), `table` et ses cellules (`colspan`, `rowspan`, dans un `div`), `div`, `br`, `hr`. De nouveaux éléments peuvent apparaître sans changement cassant : le rendu doit tolérer l'inconnu. Utiliser une version stable (2.14 ou 2.15 ou plus récente stable) en production, pas `Preview`.

Sources : https://developers.intercom.com/docs/guides/fin-agent-api, https://developers.intercom.com/docs/guides/fin-agent-api/setup

## 6. Fin Custom Helpdesk (brancher Fin sur un helpdesk maison)

**À quoi ça sert.** Faire travailler Fin sur les conversations d'un système de support que l'on a développé soi-même. Architecture "pull" : Fin vient lire les données sur des endpoints que vous fournissez, y renvoie ses réponses, et vous le prévenez des changements par webhook.

**Objets.** Conversation (un seul utilisateur final), Message (de l'utilisateur ou d'un agent ; Fin compte comme un agent), End User (le client), Agent (employé du helpdesk).

**Endpoints à fournir** (les noms sont libres, seuls les formats comptent ; toutes les routes acceptent POST, clés en snake_case obligatoire) : utilisateurs (`get_user`, `update_user`, `create_user`), agents (`get_agents`, utilisé seulement à la configuration pour choisir quel agent de votre système représente Fin, on peut renvoyer un agent fixe), conversations (`get_conversation`, `update_conversation`, `create_conversation` qui reçoit le premier message), messages (`get_messages`, `create_message`). L'`object_id` présent sur les créations (message, conversation, utilisateur) est l'identifiant côté Intercom, utile pour l'idempotence. Un message doit avoir un corps ou au moins une pièce jointe (corps nul ou vide permis s'il y a une pièce jointe). HTML accepté dans les messages : `p`, `h1`, `h2` (h3 à h6 deviennent h2), `b`, `i`, `a`, `img`, `br`, `code`, `ul`, `ol`. Attributs de conversation et de l'utilisateur sont séparés ; l'état est resynchronisé à chaque événement entrant ou sortant (nouveau message, mise à jour par workflow comme un collecteur d'e-mail).

**Webhook entrant.** Vous prévenez Fin avec `POST /custom_helpdesk_conversation_event/{integration_id}` (ID donné dans l'interface). Sans `event_type`, c'est une synchronisation de conversation. URL selon la région : US `https://api.intercom.io/hooks/standalone/custom_helpdesk_conversation_event`, EU `https://api.eu.intercom.io/hooks/standalone/...`, AU `https://api.au.intercom.io/hooks/standalone/...`. Le secret de webhook généré à la configuration se passe dans l'en-tête `X-Webhook-Key`.

**Remise à un humain.** Fin appelle `update_conversation` avec `assignee_id` nul : Fin n'est plus impliqué, un humain reprend.

**Authentification.** Fin vers vous : OAuth 2.0 à deux jambes (client credentials), configuré dans l'interface de déploiement (`OAuth token settings`) ; chaque appel porte `Authorization: Bearer`. Sur `401` ou `403`, Fin redemande un token et rejoue la requête une fois. Sécurité supplémentaire : en-têtes `X-Fin-Request-Timestamp` (secondes, pour refuser les requêtes trop anciennes) et `X-Fin-Signature` (HMAC SHA-256 de `timestamp:corps`, ou, pour les GET sans corps, des paramètres triés alphabétiquement ; la clé est dans les réglages de déploiement). Liste blanche d'adresses IP possible (section 7).

**Mise en route.** `Deploy > Fin Messenger` dans le workspace Fin : nommer l'intégration, noter l'identifiant (à utiliser dans vos webhooks), saisir les URL des endpoints, régler l'authentification, noter le secret de webhook, choisir l'agent qui représente Fin, puis activer Fin une fois le workflow configuré et le Messenger installé. Le type de canal est pour l'instant fixe (Fin Messenger).

**Erreurs et reprises.** Les synchronisations échouées sont rejouées jusqu'à 5 fois, avec 1 minute d'écart ; les erreurs sont visibles dans `Error logs` des réglages de l'intégration. Si `create_conversation` échoue, Fin répond dans la conversation Intercom "Something went wrong, please try again later" puis ferme la conversation.

Sources : https://developers.intercom.com/docs/guides/fin-custom-helpdesk, https://developers.intercom.com/docs/guides/fin-custom-helpdesk/api-posts-only, https://developers.intercom.com/docs/guides/fin-custom-helpdesk/api, https://developers.intercom.com/docs/guides/fin-custom-helpdesk/authentication

## 7. Adresses IP d'Intercom et connecteurs MCP de Fin

**Adresses IP sortantes.** Tout le trafic qui sort d'Intercom (notifications de webhooks, requêtes Canvas Kit, appels des data connectors, y compris Fin Custom Helpdesk, appels des connecteurs MCP de Fin) vient du même ensemble d'adresses par région. Les plages sont publiées en JSON, mises à jour chaque jour à 9 h heure de Dublin : `https://static.intercomcdn.com/intercom-ips/{us|eu|au}/intercom-ip-ranges.json`. Ne retenir que le service `INTERCOM-OUTBOUND` (les autres étiquettes concernent l'infrastructure propre d'Intercom). Notation CIDR. De nouvelles plages sont publiées avant leur mise en service sans délai garanti : relire le fichier régulièrement. Une IP autorisée prouve l'origine Intercom mais pas l'intention : vérifier aussi `X-Body-Signature` ou les signatures propres à chaque produit.

**Fin MCP connectors (Fin appelle votre serveur MCP).** Fin peut appeler des outils sur un serveur MCP personnalisé ou sur des applications courantes (ajout par un connecteur MCP dans Intercom). Si le serveur MCP utilise OAuth, Intercom agit comme client OAuth public avec le flux par code d'autorisation et PKCE (`S256`), sans secret client, et s'identifie de deux façons : par un Client ID Metadata Document (un `client_id` fixe par région, activé par workspace sur demande à Intercom, à condition que le serveur d'autorisation l'annonce avec `client_id_metadata_document_supported: true`, un `issuer` cohérent et la méthode `none` permise), sinon par Dynamic Client Registration à chaque connexion ou réautorisation. Identifiants par région : US `https://app.intercom.com/mcp/oauth/client-metadata` avec rappel `https://app.intercom.com/auth/mcp/callback`, EU `app.eu.intercom.com`, AU `app.au.intercom.com` (mêmes chemins). Attentes côté serveur : métadonnées de ressource protégée (RFC 9728) et de serveur d'autorisation (RFC 8414), un refresh token si la connexion doit durer, le paramètre `resource` (RFC 8707, l'URL MCP saisie) envoyé aux deux requêtes, portées demandées selon le défi `401 WWW-Authenticate`, sinon `scopes_supported`, et contrôle du paramètre `iss` (RFC 9207, rejet en cas de désaccord quand l'identification passe par le document de métadonnées).

Sources : https://developers.intercom.com/docs/build-an-integration/learn-more/ip-allowlisting, https://developers.intercom.com/docs/build-an-integration/learn-more/fin-mcp-connectors

## 8. Serveur MCP d'Intercom (agents IA qui lisent et agissent sur Intercom)

**Ce que c'est.** Un serveur MCP distant hébergé par Intercom, qui donne à un outil d'IA un accès authentifié aux données du workspace. Disponible pour les workspaces US et EU, pas pour l'Australie. Points d'entrée : US `https://mcp.intercom.com/mcp` (flux HTTP recommandé) ou `/sse` (hérité, obsolète) ; EU `https://mcp.eu.intercom.com/mcp` ou `/sse`. Les requêtes EU sont traitées dans l'UE. Se connecter au mauvais point d'entrée donne l'erreur "We're having technical difficulties".

**Authentification, deux modes.**
- OAuth (recommandé) : l'utilisateur voit d'abord la page de consentement d'Intercom MCP (nom de l'application, permissions, `Client ID`, adresse de redirection : à vérifier, `Cancel` si inconnue), puis l'écran d'autorisation d'Intercom. La page de consentement expire au bout de 15 minutes ; une seule connexion en attente par navigateur. Un client personnalisé s'enregistre par Dynamic Client Registration, mais toute URL de rappel autre que `localhost` ou `127.0.0.1` doit être ajoutée à une liste d'autorisation par le support d'Intercom (indiquer nom du client, usage, URI exactes, environnement, ID du workspace, besoin de caractère générique) ; la revue App Store n'en tient pas lieu. Une entrée couvre les deux régions.
- Bearer token : un token d'API d'une app Intercom, sans redirection. Les outils Fin Operator ne marchent pas avec un token Bearer.

**16 outils.**
- `search` (recherche universelle conversations ou contacts, avec un langage de requête `object_type:conversations state:open ...`, `limit` de 1 à 150, défaut 5, curseur `starting_after`) et `fetch` (détail complet d'une ressource par identifiant préfixé `conversation_`, `contact_` ou `company_`).
- Conversations : `search_conversations` (filtres sur type de source, auteur, état, assignation, statistiques de délais), `get_conversation` (accepte aussi l'identifiant d'un ticket, ou l'URL de l'Inbox ; le numéro affiché `#123` n'est pas un identifiant).
- Contacts et sociétés : `search_contacts`, `get_contact`, `list_companies` (par pages, 15 par défaut, 60 au plus), `get_company`.
- Articles : `list_articles` (par pages, 1 à 150, défaut 25), `search_articles` (au moins un paramètre : `phrase`, `state`, `help_center_id`, `highlight`), `get_article` (avec `locale`), `create_article` (titre obligatoire ; état brouillon par défaut ; trois indicateurs `ai_chatbot_availability`, `ai_copilot_availability`, `ai_sales_agent_availability` pour dire si Fin AI Agent, Copilot et l'AI Sales Agent peuvent s'en servir ; `audience_ids` pour cibler les audiences Fin sans changer qui voit l'article dans le Help Center ; traductions par un second appel `update_article` avec `locale`), `update_article`.
- `list_audiences` : audiences de contenu de Fin (pas des audiences Help Center, ni des segments) ; permission `Read audiences`.
- `add_internal_note` : note interne seulement (rien n'est envoyé au client, l'outil ne peut pas répondre au client) ; une note sur une conversation en pause attribuée à un autre teammate la rouvre (`part_type` `note_and_unsnooze`). Attribuée au teammate de la connexion.
- `submit_mcp_feedback` : retour sur le serveur MCP, sans rien écrire dans le workspace.
- Outils Fin Operator (OAuth seulement, si le workspace a Fin Operator) : `send_operator_message` (seul à consommer des crédits Operator), `get_operator_response`, `get_proposal_details`, `apply_proposals`, `reject_proposals` (les quatre derniers gratuits). Operator est l'agent IA interne de Fin ; ses propositions ne s'appliquent jamais seules.

**Auteur et permissions.** Les écritures sont attribuées au teammate de la connexion (celui qui a autorisé OAuth, ou le propriétaire du token), l'auteur ne se choisit pas. Depuis octobre 2026, les requêtes sont limitées à ce que ce teammate peut faire dans l'app (par exemple chercher des conversations demande un siège Inbox complet) ; refus en `403 action_forbidden`.

**Permissions requises (Bearer).** Lire et lister utilisateurs et sociétés ; lire les conversations ; écrire les conversations (notes) ; lire et écrire les articles ; lire les audiences ; lire les admins (Bearer, pour les outils qui agissent "en tant que vous") ; utiliser Fin Operator (OAuth uniquement). Une connexion OAuth ancienne doit être déconnectée puis reconnectée pour obtenir les nouvelles permissions.

**Dépannage cité.** Effacer le cache d'authentification du client, vérifier la région, un port de rappel non enregistré donne "Invalid redirect URI", les limites de débit de l'API s'appliquent.

Source : https://developers.intercom.com/docs/guides/mcp

## 9. Contacts, compteurs et comptes

- Un contact est un `lead` ou un `user`. Un visiteur est un inconnu sans connexion ni conversation ; il devient lead dès qu'il écrit ou répond à un message sortant, et user quand il s'inscrit ou se connecte. Visiteurs : API Visitors (mise à jour, conversion, suppression).
- Deux identifiants : l'`external_id` défini par l'entreprise et l'`id` fourni par Intercom (seul accepté pour lire, mettre à jour ou supprimer). On peut fusionner un lead dans un user par API si l'on a les deux `id`.
- Attributs : standards collectés par Intercom, plus attributs personnalisés créés avec `POST /data_attributes` (`name`, `model`, `data_type` requis). Les segments se modifient dans l'interface, l'API ne fait que les lister (y compris par contact).
- Import de contacts par API : `POST /contacts` ne demande que `email` ; un contact déjà présent renvoie `409 Conflict`. Autres voies : app de l'App Store, CSV via l'interface, export de l'ancien outil. Pour lier tickets ou sociétés il faut l'`id` Intercom (le retrouver par recherche sur `external_id`).
- Comptes (`GET /counts`, ancienne méthode) : totaux de société, utilisateurs, leads, tags, segments ; `type=conversation` (ouvertes, closes, assignées, non assignées), `count=admin` (par teammate), `type=user|company` avec `count=segment|tag|user`. Tags et segments archivés sont inclus. Les tags de sociétés se paginent (50 par défaut, `per_page`).
- Un contact est lié au plus à 1 000 sociétés.

Sources : https://developers.intercom.com/docs/guides/contacts, https://developers.intercom.com/docs/guides/tickets/import-contacts, https://developers.intercom.com/docs/build-an-integration/counts/admin-conversations, https://developers.intercom.com/docs/build-an-integration/counts/company-tag-counts, https://developers.intercom.com/docs/build-an-integration/counts/company-user-counts, https://developers.intercom.com/docs/build-an-integration/counts/conversation-counts, https://developers.intercom.com/docs/build-an-integration/counts/user-tag-counts

## 10. Tickets : guides d'API

**À quoi servent les tickets.** Suivre une demande complexe qui ne se résout pas dans une conversation (un bug, une escalade, une tâche opérationnelle, un suivi commercial). API de première classe : créer, mettre à jour, webhooks (création, mise à jour, assignation).

**Types de ticket.** Un ticket doit avoir un type (`ticket_type_id`), créé une fois par `POST /ticket_types` (`name`, `icon`, `description`, catégorie `Customer`, `Back-office` ou `Tracker`, ou `is_internal`) avec ses attributs par `POST /ticket_types/{id}/attributes` (par exemple `data_type`, `required_to_create`, `required_to_create_for_contacts`, `visible_on_create`, `visible_to_contacts`, `list_items`).

**Créer un ticket.** `POST /tickets` avec `ticket_type_id`, `contacts` (par `id` Intercom, ou e-mail), `ticket_attributes`, éventuellement `company_id` et, en Preview, `created_at` pour les imports. On assigne ensuite par mise à jour, ou par une règle d'Inbox selon le type.

**États.** `ticket_state` : `submitted`, `in_progress`, `waiting_on_customer`, `on_hold`, `resolved`. Libellés interne et externe via `ticket_state_internal_label` et `ticket_state_external_label` (versions 2.9 et plus).

**Formulaire web.** Une page sur votre site peut appeler `POST /tickets` depuis votre serveur ; il faut les types "Bug", "Feature request", "Other" au préalable et rechercher les `id` des types via l'API.

**Lien avec un outil externe (exemple : un outil de suivi de tickets de développement).** Abonner l'app au webhook `ticket.created` (Developer Hub, `Configure > Webhooks`, URL publique, bouton "Send a test request"), créer l'élément externe depuis la notification, puis écrire l'URL en retour dans un attribut du ticket. Fermer l'élément externe peut fermer le ticket Intercom par un second webhook venu de l'extérieur. Type "Bug" de catégorie back-office pour rester invisible aux clients.

**Importer des tickets.** Créer les types, retrouver chaque contact par recherche sur `external_id`, faire correspondre les états de l'ancien système aux cinq états Intercom, définir `created_at` (Preview) pour garder les dates, désactiver les notifications e-mail de contact pendant l'import (`Settings > Email > Email notifications`) puis les rétablir, traiter par lots à cause des limites de débit (`429`).

**Réponses.** `POST /tickets/{id}/reply` : `message_type: comment` refusé sur tickets tracker et back-office non partagés ; `note` à la place ; `cross_post: true` sur une note de ticket back-office la recopie dans les conversations liées.

Sources : https://developers.intercom.com/docs/guides/tickets, https://developers.intercom.com/docs/guides/tickets/create-a-ticket, https://developers.intercom.com/docs/guides/tickets/build-a-ticket-form, https://developers.intercom.com/docs/guides/tickets/build-a-ticketing-app, https://developers.intercom.com/docs/guides/tickets/import-tickets

## 11. Help Center, News Center et domaines personnalisés

### Articles et collections par API
Créer, lire, mettre à jour, supprimer articles et collections. Les collections peuvent contenir des collections jusqu'à trois niveaux. Création : `POST /help_center/collections` (`name`, `description`), `GET /me` pour obtenir l'`id` d'un auteur (un admin autorisé à créer des articles, sinon `401`), `POST /articles` avec `title`, `body`, `author_id`, `state` (`draft` ou `published`), `parent_type` et `parent_id`. Publier : `PUT /articles/{id}` avec `state: published`. Traduction : `PUT /articles/{id}` avec `translated_content` par code de langue (`de`, etc., avec `title`, `body`, `state` ; repasser en `draft` masque la langue sans effacer) ; le Help Center doit déjà gérer plusieurs langues.

### HTML accepté dans les articles
Balises supportées : `p` (tout texte doit y être), `br`, `hr`, `h1` et `h2` (les autres titres h3 à h6 deviennent `h2`), `a`, `img` (téléversée chez Intercom ; échec de téléversement = `400`), `ul`/`ol`/`li` (au moins un `li` non vide, pas de table dans un `li`, pas de listes imbriquées sinon `400`), `table` (au moins une ligne et une cellule, pas de table imbriquée), `iframe` vidéo (YouTube, Wistia, Vimeo, Loom, Vidyard, StreamIO seulement, sinon `400`), `pre`/`code`, `b`/`strong`, `i`/`em`. CSS : `intercom-align-center` (titres, paragraphes, ou `div` d'image ou de bouton), `intercom-h2b-button` (lien en bouton). Remplacés par `p` : `div`, `span`. Supprimés : `form`, `input`, `textarea`, `script` et autres balises structurelles. Les ajouts d'éléments ne sont pas des changements cassants : lire le HTML des articles en tolérant l'inconnu.

### Domaine personnalisé du Help Center
- Par défaut le contenu est sur `intercom.help/<nom>`. Pour un domaine perso : saisir le domaine dans `Articles > Settings > General > Domains`, créer un enregistrement CNAME chez le fournisseur DNS, `Save and set live`.
- Trois modes : HTTPS rapide (quick setup, recommandé quand disponible : CNAME vers `us.intercomhelpcenter.com`, `eu.intercomhelpcenter.com` ou `au.intercomhelpcenter.com`, SSL et cookies gérés), HTTPS manuel et HTTP. Cibles CNAME pour les modes manuels : US `custom.intercom.help`, Europe `custom.eu.intercom.help`, Australie `custom.au.intercom.help` (pour une distribution CDN en Europe, l'origine citée est `custom.intercom-help.eu`).
- Pour reconnaître les utilisateurs connectés ou cibler des audiences, l'app et le Help Center doivent partager le même domaine de premier niveau (par exemple `app.exemple.com` et `help.exemple.com`).
- Avec un fournisseur DNS à proxy : le proxy doit être désactivé (DNS seul) pour le CNAME du Help Center, sinon l'aplatissement du CNAME empêche la vérification. Mode SSL "Flexible" ou "Full", jamais "Full (Strict)". Règle de redirection HTTP vers HTTPS en 301 avec chaîne de requête conservée ; désactiver les optimisations de page qui injectent du JavaScript.
- Avec un CDN en mode manuel : transmettre à l'origine tous les en-têtes, toutes les chaînes de requête et tous les cookies (paramètres de cache "legacy"). Sinon la recherche d'articles ne renvoie rien, les articles privés ou ciblés ne s'affichent pas, des erreurs peuvent apparaître. Certificat qui correspond au domaine. Les DNS peuvent mettre jusqu'à 72 heures.
- Sous-chemin (`www.exemple.com/support`) : possible via un CDN (deux comportements `/support` et `/support*`) ou un script de bord avec résolution forcée ; le domaine racine doit déjà avoir son SSL.
- SSL propre : proxy de terminaison TLS (Apache ou Nginx) ; si `robots.txt` renvoie 502, augmenter la taille de tampon du proxy à 8 ko ; Intercom ne garantit pas de supporter tous les montages.

### News Center
Un news item annonce des nouveautés ; un newsfeed est un ensemble de news items pour une audience. L'API crée, liste et lit les news items et newsfeeds, mais ne peut pas modifier les newsfeeds (à régler dans l'app). `published_at` dans `newsfeed_assignments` permet des dates passées. Contenu par défaut sur `intercom.news/<nom>` ; domaine perso dans `Settings > Proactive Support > Newsfeeds`, CNAME vers `intercom.news`, même contrainte de domaine de premier niveau commun, non pris en charge en Europe ni en Australie. Mêmes consignes SSL et CDN que ci-dessus.

Sources : https://developers.intercom.com/docs/guides/help-center, https://developers.intercom.com/docs/guides/help-center/create-an-article, https://developers.intercom.com/docs/guides/help-center/localize-your-help-center, https://developers.intercom.com/docs/guides/help-center/supported-html, https://developers.intercom.com/docs/guides/help-center/custom-domains, https://developers.intercom.com/docs/guides/news-center, https://developers.intercom.com/docs/guides/news-center/custom-domains

## 12. Installation et sécurité du Messenger sur un site web

### Préalable
Activer le Messenger pour le web dans les réglages Intercom (sans cela toutes les requêtes échouent), choisir la méthode d'installation, puis activer `enable user traffic for messenger` avant d'installer (sinon requêtes en échec).

### Méthodes d'installation
JavaScript de base (snippet avant `</body>` sur chaque page ; `intercomSettings` avec `app_id` et, pour un utilisateur connecté, `user_id`, `name`, `email`, `created_at`), paquet NPM `@intercom/messenger-js-sdk`, application monopage (snippet puis `boot`/`update` à chaque changement de vue), gem Rails, plugin WordPress (version 4.2.0 ou plus), Google Tag Manager, Shopify (app et comptes clients activés), Segment. Piège classique : oublier l'`app_id` ne produit aucune erreur visible, le Messenger n'apparaît pas.

Base d'API par région : US `https://api-iam.intercom.io`, EU `https://api-iam.eu.intercom.io`, Australie `https://api-iam.au.intercom.io` (option `region` en NPM : `us`, `eu`, `au`). Sans informations utilisateur, le visiteur est anonyme et ses conversations sont gardées dans le navigateur par un cookie ; recommandé : utilisateurs connectés, pour retrouver l'historique entre appareils.

### Sessions et appareils partagés
Un cookie dure une semaine. À la déconnexion appeler `Intercom('shutdown')` (ou `shutdown()` en NPM), puis `Intercom('boot', {app_id})` pour une session propre. Piège : certains cookies (notamment `intercom-id-` avec l'identifiant anonyme) survivent à `shutdown` ; sur appareil partagé, supprimer tous les cookies de votre domaine préfixés `intercom-`, sinon l'historique du précédent utilisateur peut apparaître ou son lead anonyme être fusionné dans le contact du suivant.

### Messenger Security (JWT) et Identity Verification
JWT est la méthode recommandée pour empêcher l'usurpation d'un utilisateur (voir ses conversations, modifier ses données). Un jeton signé côté serveur avec le `user_id`, des données facultatives et la clé secrète de l'API Messenger (réglages `Channels > Messenger > Security`). Conseils : durée d'expiration alignée sur la session, fournir des jetons frais au SDK, ne jamais exposer la clé côté client (si fuite, la faire tourner dans `Workspace > Security > Messenger`), sécuriser web, iOS et Android (un seul canal non sécurisé suffit à exposer les données), générer le JWT à partir du bon `user_id`. Couper la sécurité pour le développement expose les données du workspace. L'ancienne vérification d'identité par HMAC (`user_hash`) reste prise en charge ; migration vers JWT recommandée.

### Attributs de réglage du Messenger
`app_id`, `custom_launcher_selector`, `alignment` (`left` ou `right`), `vertical_padding` et `horizontal_padding` (minimum 20, pas sur mobile), `z_index`, `hide_default_launcher`, `launcher_text` (court, non traduit, texte tronqué si trop long, sans effet avec un lanceur perso ou masqué), `hide_notifications`, `theme_mode` (`light`, `dark`, `system`), `messenger_style_id` (plusieurs styles de marque, bascule dynamique ; ID dans `Settings > Messenger > Appearance > Manage Style`), `session_duration` (millisecondes, entier littéral, inférieur à la durée du réglage Messenger), `action_color`, `background_color`, `link_color`. Limites : les product tours et la version mobile web gardent un `z-index` élevé, les confettis aussi.

### Attributs de données
`email`, `user_id`, `created_at`, `name`, `phone`, `unsubscribed_from_emails`, `language_override`, `avatar` (https), `user_hash`, `company`, `companies`, `page_title`, UTM automatiques. Avec `user_id` ou `email` : un user ; sans : un visiteur, qui devient lead quand il écrit. Toute clé inconnue devient un attribut personnalisé ; valeur vide, "undefined" ou "null" apparaît "Unknown" ; un attribut configuré pour refuser les mises à jour du Messenger est ignoré. Pour une société : `id` et `name` minimum ; champs `plan`, `monthly_spend`, `size`, `website`, `industry`, `remote_created_at`.

### Méthodes JavaScript
`boot`, `ready` (une fois par session, n'est pas appelée si le boot échoue ; pas encore exportée du paquet NPM), `shutdown`, `update` (20 appels par 30 minutes sans limitation, remis à zéro toutes les 30 minutes ou à un rechargement ; crée l'utilisateur s'il n'existe pas ; modifie aussi `theme_mode`, `messenger_style_id`), `hide`, `hideNotifications`, `show`, `showSpace` (`home`, `messages`, `help`, `news`, `tasks`, `tickets`), `showMessages`, `showNewMessage` (préremplit le champ), `startConversation` (envoie immédiatement), `showArticle`, `showNews`, `showTicket`, `showConversation`, `startTour` (tour publié et "Use tour everywhere" activé, pas sur mobile web), `startSurvey` (enquête en ligne), `startChecklist` (liste en ligne), `trackEvent` (avec métadonnées), `getVisitorId`, et des rappels : `onHide`, `onShow`, `onUnreadCountChange`, `onConversationChange`, `onConversationStart`, `onConversationEnd`, `onCalendarDisplayed`, `onMeetingBooked`, `onUserEmailSupplied`. Ces rappels tournent dans le navigateur, sur la page où le Messenger est chargé : ils ne remontent rien au serveur et manquent les événements d'un autre onglet, d'un autre appareil ou d'avant leur enregistrement. Pour un suivi serveur, utiliser les webhooks. Après `shutdown`, il faut réenregistrer les rappels.

### Domaine personnalisé pour les e-mails
Les ressources des e-mails (images, liens, désinscription, pièces jointes) sont servies par défaut depuis un sous-domaine d'`intercom-mail.com`. Un domaine propre améliore la délivrabilité : CNAME vers l'hôte indiqué dans `Link Branding Settings` (US `...intercom-mail.com`, EU `...intercom-mail.eu`, AU `...au.intercom-mail.com`), SSL à régler (certaines fonctions de proxy exigent un forfait entreprise chez le fournisseur DNS), puis saisie du domaine dans la page Link branding.

Sources : https://developers.intercom.com/installing-intercom/web/installation, https://developers.intercom.com/installing-intercom/web/identity-verification, https://developers.intercom.com/installing-intercom/web/attributes-objects, https://developers.intercom.com/installing-intercom/web/customization, https://developers.intercom.com/installing-intercom/web/methods, https://developers.intercom.com/installing-intercom/web/custom-domain-for-email

## 13. Rapports : construire les siens et rapports sur Fin

- Toutes les métriques de l'interface ne sont pas disponibles directement (certaines sont calculées). La page "Build your own reports" explique comment les recalculer à partir de l'API de recherche des conversations : conversations assignées par équipe (`team_assignee_id`), délai médian de première réponse (`statistics.first_admin_reply_at`, `time_to_admin_reply`), délai médian de réponse, délai médian de clôture (`time_to_last_close`), nombre de réponses (parties de conversation `comment` ou `part_type.author = admin`), conversations closes (`part_type = close`, une conversation peut être close plusieurs fois), notes, réassignations (`statistics.count_assignments > 1`), réouvertures (`statistics.count_reopens`), notes de satisfaction (`conversation_rating.score`, `replied_at`, `remark`), conversations par tag (`tag_ids`), nouvelles conversations entrantes (`source.delivered_as = customer_initiated`).
- Autres voies : API Reporting Data Export (toutes les données du reporting), Data Export (messages envoyés et vus), export des tickets, webhooks.
- **Conversations avec Fin.** L'API des conversations expose un objet `ai_agent`, rempli quand `ai_agent_participated` est vrai : `source_type` (par exemple `workflow` ou `fin_preview`), `source_title`, `last_answer_type` (`ai_answer`, `custom_answer`), `resolution_state` (par exemple `confirmed_resolution`, `assumed_resolution`, `routed_to_team`, `escalated`), `rating` (de 1 à 5, nécessite d'activer le CSAT de Fin), `rating_remark`, `content_sources`. À exclure des rapports : les sources `fin_preview` et `workflow_preview` (tests dans l'interface). CSAT de Fin : part des conversations notées 4 ou 5 parmi les conversations de Fin notées. Définitions de l'interface : article d'aide "Fin AI Agent report".
- **Tutoriel de rapport sur Fin.** Récupérer les conversations de Fin, les exporter vers un tableur, puis bâtir un tableau de bord : nombre de conversations avec Fin, part d'implication de Fin (`ai_agent_participated` divisé par le nombre d'enregistrements), CSAT, taux de routage vers une équipe, taux de résolution de réponses IA (`confirmed_resolution` ou `assumed_resolution` divisé par les conversations dont la dernière réponse est `ai_answer`), remarques, sources de contenu. En production, utiliser OAuth plutôt qu'un script de tableur et soigner les droits de partage.

Sources : https://developers.intercom.com/docs/guides/reporting, https://developers.intercom.com/docs/guides/reporting/ai-agent-report, https://developers.intercom.com/docs/build-an-integration/learn-more/rest-apis/build-your-own-reports

## 14. Apps de Messenger et d'Inbox (Canvas Kit)

**Principe.** Canvas Kit est la boîte à outils pour des morceaux d'interface affichés dans le Messenger (aux utilisateurs, leads et visiteurs) ou dans l'Inbox (aux teammates). Exemples Messenger : recueillir un avis, réserver une réunion, partager une vidéo, afficher un statut. Exemples Inbox : synchroniser un CRM, voir des paiements, relier une conversation ou un ticket à un outil de suivi. Un constructeur visuel (`Canvas Kit builder`) existe. Un Canvas est un objet JSON décrivant les composants affichés.

**Où une app Messenger peut être placée** : accueil du Messenger (`Messenger & Omnichannel > Messenger manage settings > Customize Home with apps`), conversations (insérée par un teammate, raccourci commande K), Workflows (action de suite), messages automatiques in-app. Une app d'Inbox se configure avec `Add to conversation details` et se fixe par `Edit Apps` dans le panneau latéral d'une conversation.

**Configuration.** Developer Hub, page `Canvas Kit` : `For users, leads, and visitors` (Messenger) ou `For teammates` (Inbox). On renseigne des URL publiques HTTPS (initialisation, soumission, configuration facultative, soumission de feuille) puis on active le commutateur. Tester avec un tunnel public.

**Les flux de requêtes** (POST d'Intercom vers votre service, réponse en JSON valide) :
- Configure : facultatif, un teammate configure l'app avant de l'envoyer ; la réponse est un canvas ou un objet `results` qui, une fois renvoyé, est transmis à l'URL d'initialisation.
- Initialize : demande à quoi ressemble la carte à l'ajout (ou à l'ouverture d'une conversation pour une app d'Inbox) ; la réponse est un `canvas`.
- Submit : à chaque clic ou saisie avec action de soumission ; le corps contient `component_id`, `input_values`, `current_canvas`, `user`, `context` (emplacement `conversation` ou `home`). Vous renvoyez un nouveau canvas et, facultativement, un événement `{"type": "completed"}` (suivi d'achèvement : permet aux bots de savoir quand continuer). Utile pour agir dans votre système (enregistrer un e-mail, créer un événement).
- Live canvas : si un canvas renvoie `content_url`, un POST est envoyé à chaque fois que la carte est affichée (sans interaction), pour des données à jour (par exemple un statut de service), y compris dans l'Inbox.
- Sheets (Messenger seulement, pas l'Inbox) : une feuille est une iframe pleine surface dans le Messenger, ouverte par l'action `open-sheet` (POST vers l'URL de l'action) et fermée par l'utilisateur ou par `INTERCOM_MESSENGER_SHEET_LIBRARY.submitSheet({...})`, ce qui déclenche le flux `submit-sheet` (corps avec `sheet_values`, puis nouveau canvas en réponse). Le script de la bibliothèque se charge depuis `https://js.intercomcdn.com/messenger-sheet-library.latest.js`. Règles : page en HTTPS sans redirection, pas d'en-tête `X-Frame-Options`, pas de `frame-ancestors` dans une éventuelle CSP, `https://js.intercomcdn.com/` autorisé dans `script-src`, CORS ouvert ; si le site hôte envoie une CSP, y ajouter `intercom-sheets.com` dans `frame-src`.

**Signature.** Sauf indication contraire, chaque requête Canvas Kit porte `X-Body-Signature` : HMAC-SHA256 hexadécimal du corps avec le `client_secret` de l'app (page Basic information). La requête d'ouverture de feuille n'est pas signée : le champ `user` est chiffré et doit être déchiffré avec le client secret pour vérifier qu'il vient d'un vrai utilisateur Intercom.

**Pièges.** Les données des utilisateurs et clients ne sont pas vérifiées par Intercom : elles peuvent être n'importe quoi. Les URL doivent inclure les chemins (`/initialize`, `/submit`), sinon "Cannot POST /". Les apps Canvas Kit exigent l'installation par l'App Store pour les apps publiques et les quatre scopes imposés (section 2). Les apps Messenger et Inbox peuvent travailler ensemble.

Sources : https://developers.intercom.com/docs/guides/messenger/about-messenger, https://developers.intercom.com/docs/guides/inbox/about-inbox, https://developers.intercom.com/docs/build-an-integration/getting-started/build-an-app-for-your-messenger, https://developers.intercom.com/docs/build-an-integration/getting-started/build-an-app-for-your-inbox, https://developers.intercom.com/docs/build-an-integration/getting-started/build-an-app-for-your-messenger/messenger-apps-lifecycle, https://developers.intercom.com/docs/build-an-integration/getting-started/build-an-app-for-your-messenger/request-flows, https://developers.intercom.com/docs/build-an-integration/getting-started/build-an-app-for-your-messenger/sheets-flow, https://developers.intercom.com/docs/build-an-integration/getting-started/build-an-app-for-your-messenger/sheets-app

## Pour MEGGA

**Ce que MEGGA pourrait confier à Intercom (déjà couvert par cette documentation).**
- Le support par e-mail et Messenger sur support@megga.ai, avec Fin en première ligne, alimenté par des articles de Help Center. L'API des articles (création, mise à jour, traductions par `locale`, états `draft` et `published`) et les outils MCP `create_article` et `update_article` permettent de maintenir la base d'aide en français, anglais, etc., sans écrire d'interface. Le scope `create_update_articles` permet d'écrire sans pouvoir supprimer.
- La reconnaissance du titulaire : installer le Messenger dans app.megga.ai avec un `user_id` stable, l'e-mail et `created_at`, et le sécuriser par JWT (secret côté serveur de la porte, jamais dans le navigateur). Il est recommandé de n'envoyer que des champs utiles et non sensibles. L'identifiant de support `MG-XXXX-XXXX` peut être un attribut personnalisé du contact, pour retrouver un titulaire des deux côtés.
- La remontée d'un cas à un humain : `POST /fin/escalate` (avec `context` jusqu'à 10 000 caractères) ou la règle d'escalade côté Intercom.
- Un lien console vers Intercom par application Canvas Kit dans l'Inbox (par exemple afficher état, offre et factures d'un titulaire), seulement avec des chiffres, jamais le contenu de l'agent.

**Ce qu'il ne faut pas lui confier, ou seulement avec précaution.**
- Le contenu de l'agent d'un titulaire (ce qu'il lit, écrit, retient). Tout ce qui est envoyé à Intercom (attributs, `conversation_metadata`, `context` d'escalade, notes) est visible de tout teammate qui a accès à la conversation et est conservé chez Intercom ; la documentation de `/fin/escalate` rappelle d'éviter identifiants et données personnelles inutiles. Les corps de requêtes et de réponses d'exécution des data connectors peuvent contenir des données de clients finaux : depuis le 16 novembre 2026 ils ne sont rendus qu'aux apps du workspace lui-même.
- Un Access Token ou une clé de la Fin Agent API dans du code client : serveur à serveur uniquement. Un token d'accès hérite de l'accès aux conversations de son teammate installateur ; faire installer par un teammate à accès `All conversations` si l'on veut un accès complet, ou volontairement limité si l'on veut un périmètre réduit.
- Les opérations de facturation de Stripe : la documentation ne donne aucune fonction d'Intercom pour rembourser, créer un avoir ou couper un agent. Ces actions restent dans la porte et la console MEGGA. Seules des données (par exemple un lien de portail) pourraient être affichées dans une app d'Inbox.

**Risques et points d'attention.**
- Région et nLPD/RGPD : un workspace est hébergé en US, EU ou AU, avec des API et un serveur MCP régionaux (EU `https://api.eu.intercom.io`, `https://mcp.eu.intercom.com/mcp`). Le serveur MCP n'existe ni pour l'Australie ni autrement qu'en US et EU. Les workspaces de développement n'existent qu'en US. La documentation lue ne détaille pas la suppression de données ni les engagements d'hébergement au-delà de cette distinction régionale (renvoyée vers les articles "Regional Data Hosting" du centre d'aide).
- Fin Agent API : l'accès se demande à Intercom (pas disponible d'office), la version doit être 2.14 ou plus (2.16 pour les statuts intermédiaires), la tarification est annoncée comme en cours de finalisation et facturée aux résultats (une réponse de Fin donnée par l'API compte comme une résolution facturable). À revérifier avant tout engagement de coûts.
- Webhooks et événements : prévoir la vérification de signature (`X-Fin-Agent-API-Webhook-Signature`, `X-Body-Signature`, `X-Fin-Signature`), l'attente d'`awaiting_user_reply` avant de relancer, la dédoublonnage par `timestamp_ms` sur 5 minutes, et le réessai en cas de `429` avec `Retry-After`.
- Limites utiles pour dimensionner : 150 éléments par page, 10 000 appels par minute et par app, 20 appels `update` du Messenger par 30 minutes, 20 attributs de conversation et 10 attributs d'utilisateur par appel Fin, 10 pièces jointes, 100 éléments par création ou mise à jour en masse de contacts, 1 000 par suppression en masse.
- Changements cassants fréquents (2026) : `ticket.state.updated` n'est plus envoyé à la création d'un ticket dès le 23 novembre 2026 ; les scopes de plusieurs topics de webhooks ont changé ; les réponses de tickets de type `comment` sont refusées sur tickets internes. Fixer une version d'API explicite par `Intercom-Version` et la tester avant de la changer.
- Limite WhatsApp : l'envoi de messages WhatsApp est plafonné par mois par workspace, l'API renvoie `whatsapp_monthly_limit_reached`.
- Domaines personnalisés : un Help Center sur un sous-domaine de megga.ai demande un CNAME vers l'hôte régional d'Intercom, sans proxy sur cet enregistrement, et un domaine de premier niveau commun avec app.megga.ai pour reconnaître les titulaires connectés. L'e-mail de support peut aussi servir ses ressources depuis un domaine propre (domaine d'e-mail personnalisé) pour la délivrabilité.
- Aucun prix de forfait Intercom n'apparaît dans les pages de ce lot, hors la mention que la Fin Agent API se facture comme les autres conversations de Fin, aux résultats.

**Coûts et charge de maintenance.** Rien dans ce lot n'oblige à écrire du code pour un support de base : le Messenger, le Help Center et Fin se règlent dans l'app Intercom. Le code n'est nécessaire que pour l'identification sécurisée du titulaire (JWT), pour un éventuel Canvas Kit dans l'Inbox, ou pour piloter Fin depuis la porte (Fin Agent API, avec accord préalable d'Intercom). L'option MCP ou API REST sert surtout à des automatisations internes (lecture de conversations, notes internes, articles) au nom d'un teammate, avec ses permissions.
