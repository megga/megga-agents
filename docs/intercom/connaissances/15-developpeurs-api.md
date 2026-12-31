# API REST 2.17, webhooks, Canvas Kit et journal des changements d'Intercom

Relevé le 01.12.2026 d'après la documentation officielle d'Intercom.

## 0. Ce que contient (et ne contient pas) ce lot

Lot de 39 fichiers, tous sous `dev/docs/references/` du site développeurs d'Intercom (adresse publique : https://developers.intercom.com/ suivi du chemin).

- Version 2.17 : introduction, journal des changements, erreurs (codes, objets, réponses HTTP, limites de débit), un seul fichier de sujets de webhooks, 26 pages Canvas Kit (composants et objets), et l'index de l'API REST.
- Version non numérotée (`references/rest-api/...`) : c'est en fait la version 2.18 (l'en-tête du fichier dit « Version: 2.18 »). Les quatre pages d'erreurs sont identiques à celles de 2.17.

**La référence par point d'accès n'est pas dans ce lot.** Le fichier `rest-api/api.intercom.io.md` est un sommaire : pour chaque point d'accès il donne la méthode, le chemin et environ 200 premiers caractères de la description (souvent coupée en plein mot), puis renvoie vers une page dédiée du type `/docs/references/2.17/rest-api/api.intercom.io/<ressource>/<operationId>.md` (par exemple `conversations/retrieveconversation`, `conversations/manageconversation`, `tickets/replyticket`, `contacts/searchcontacts`). Ces pages dédiées (paramètres, corps de requête, schémas de réponse, exemples) sont dans un autre lot ou non téléchargées. Le sommaire renvoie aussi à un fichier OpenAPI téléchargeable : `/_bundle/docs/references/@2.17/rest-api/api.intercom.io.yaml` (dépôt public Intercom-OpenAPI cité dans l'introduction). Les champs clés ci-dessous ne viennent donc que du journal des changements, de l'introduction et des fragments de description : ils sont partiels et signalés comme tels.

Pages absentes du lot et citées comme renvois : guide Fin Agent API (`/docs/guides/fin-agent-api`), HTML autorisé dans les réponses (`/docs/guides/conversations/supported-html`), changements non versionnés (`/docs/build-an-integration/learn-more/rest-apis/unversioned-changes`), changement de version (`.../update-your-api-version`), Canvas Kit général (`/docs/canvas-kit`, avec requêtes Initialize, Configure, Submit, Live canvas, Sheets), liste des portées OAuth, modèle d'objets.

Sources : https://developers.intercom.com/docs/references/2.17/introduction, https://developers.intercom.com/docs/references/2.17/rest-api/api.intercom.io, https://developers.intercom.com/docs/references/rest-api/api.intercom.io

## 1. Bases de l'API REST

- Serveurs : production `https://api.intercom.io`, Europe `https://api.eu.intercom.io`, Australie `https://api.au.intercom.io`. La région dépend de l'hébergement du workspace (point utile pour la nLPD et le RGPD).
- Authentification : jeton porteur (`Authorization: Bearer <jeton>`). Les droits se règlent par portées OAuth (scopes) : les descriptions citent par exemple `read_conversations`, `read_users_companies`, `read_write_users`, `write_users_companies`, `read_admins`, `update_admins`, `remove_admins`, `read_articles_scope`, `read_write_articles_scope`, `create_update_articles`, `read_tags`, `write_tags`, `read_write_ai_content`, `read_content_snippets`, `read_write_content_snippets`, `read_write_data_connectors`, `read_data_connector_versions`, `read_write_data_connector_versions`, `read_dynamic_content`, `read_write_dynamic_content`, `read_audiences`, `read_write_audiences`, `read_brands`, `read_emails`, `read_news_scope`, `read_write_news_scope`, `export_content_data`, `export_reporting_data`, `read_reporting_datasets`, `manage_ip_allowlist`, `write_attributes`, `read_write_custom_object_instances`, `realtime_monitor...` (nom coupé dans la source). Certaines opérations demandent en plus une permission de teammate (par exemple `manage_knowledge_base_content` pour étiqueter du contenu de la base de connaissances).
- Version : l'en-tête de requête `Intercom-Version` choisit la version ; sans lui, la version par défaut de l'app s'applique. La réponse renvoie `Intercom-Version` (absent sur les erreurs d'authentification, sur les 429 `rate_limit_exceeded` et si la valeur envoyée est invalide). Une version invalide ou une ressource absente de cette version donne l'erreur `intercom_version_invalid`.
- Format : en-tête `Accept` obligatoire, en pratique `application/json` (absent ou non accepté, l'API répond 406). Un corps non JSON donne 400 (souvent `parameter_invalid`). Une méthode HTTP non prise en charge par un chemin peut donner 404.
- Pagination (selon les descriptions) : la plupart des listes sont à curseur (`per_page`, `starting_after`, sortie `pages.next`). Exceptions citées : `GET /contacts/deleted` et `GET /conversations/deleted` utilisent `page` et `per_page` (pour les contacts supprimés, défaut 10, maximum 150, valeur non positive = 400). `GET /companies/scroll` sert aux très gros volumes (la liste classique des sociétés se dégrade en pagination profonde). `GET /events` ne liste que les événements de moins de 90 jours (les compteurs et résumés comptent les plus anciens).
- Travaux asynchrones : plusieurs écritures renvoient 202 avec un job (`POST /contacts/bulk`, `PUT /contacts/bulk`, `POST /contacts/bulk/delete`, `POST /tickets/enqueue`, `POST /content/bulk_actions`, exports). Statut par `GET /jobs/status/{job_id}` (`resource_id` et `resource_url` seulement quand `status` vaut `success`) ou par le webhook `job.completed`.

### Erreurs

Corps d'erreur : objet `error.list` avec `type`, `request_id` (à donner au support Intercom, présent sur la plupart des erreurs) et `errors[]` (chacune avec `code`, `message` facultatif, `data` facultatif, par exemple `required_permissions` sur un 403 `action_forbidden`).

| HTTP | Sens |
| --- | --- |
| 400 | Requête mal formée |
| 401 | Jeton refusé ou absent |
| 403 | Interdit ; `api_plan_restricted` si l'API ou la fonction n'existe pas sur l'offre ou le workspace |
| 404 | Ressource introuvable (ou méthode non prise en charge) |
| 405 | Action non permise pour ce type d'admin |
| 406 | Type de contenu demandé non servi |
| 408 | Délai dépassé |
| 409 | Conflit (plusieurs utilisateurs avec cet e-mail : préciser par `user_id`) |
| 422 | Données bien formées mais invalides |
| 429 | Limite de débit dépassée ou serveur surchargé |
| 500, 502, 503, 504 | Erreurs serveur, souvent passagères : réessayer une fois |

Codes d'erreur (champ `code`) : `server_error`, `client_error`, `bad_request`, `type_mismatch`, `parameter_not_found`, `parameter_missing`, `missing_parameter`, `parameter_invalid`, `data_invalid`, `unprocessable_entity`, `not_found`, `action_forbidden`, `forbidden`, `conflict`, `resource_conflict`, `api_plan_restricted`, `rate_limit_exceeded`, `too_many_requests`, `request_timeout`, `service_unavailable`, `unsupported`, `unauthorized`, `token_not_found`, `token_unauthorized`, `token_suspended`, `missing_authorization`, `media_type_not_acceptable`, `intercom_version_invalid`, `not_restorable` (contact bloqué, ne peut pas être recréé), `team_not_found`, `admin_not_found`. D'autres peuvent s'ajouter : le code client doit tolérer l'inconnu.

### Limites de débit

- Fenêtres de 10 secondes : la limite par minute est répartie en six fenêtres (1000 par minute donne 167 par fenêtre, arrondi).
- Valeurs par défaut : applications privées, 10 000 appels par minute et par workspace (partagés entre toutes les apps privées du workspace) ; applications publiques, 10 000 par minute pour chaque app ; dans les deux cas plafond de 25 000 par minute et par workspace toutes apps confondues. Des limites plus hautes se demandent à Intercom par la messagerie.
- En-têtes de réponse (requêtes authentifiées seulement) : `X-RateLimit-Limit`, `X-RateLimit-Remaining` (0 dès que la limite de l'app ou du workspace est atteinte), `X-RateLimit-Reset` (horodatage Unix de fin de fenêtre). Certains 429 n'ont pas ces en-têtes ; d'autres (par exemple conversation qui reçoit trop de parties trop vite) ajoutent `Retry-After` en secondes. Message type : « Exceeded rate limit of 167 in 10_seconds ».
- Les requêtes Canvas Kit envoyées par Intercom à votre serveur ne comptent pas dans cette limite.
- Bonnes pratiques de la page : lire les en-têtes et attendre la réinitialisation, ou reculer de façon exponentielle avec un peu d'aléa, ou utiliser une bibliothèque de reprise.

Sources : https://developers.intercom.com/docs/references/2.17/rest-api/errors/error-codes, https://developers.intercom.com/docs/references/2.17/rest-api/errors/error-objects, https://developers.intercom.com/docs/references/2.17/rest-api/errors/http-responses, https://developers.intercom.com/docs/references/2.17/rest-api/errors/rate-limiting

## 2. Carte des ressources de l'API 2.17

Légende : méthode et chemin, puis rôle. Les portées exactes de chaque point d'accès sont dans les pages dédiées (non incluses) ; seules celles citées dans les descriptions sont reprises plus haut.

### Conversations (cœur du support)

| Point d'accès | Rôle |
| --- | --- |
| `GET /conversations` | Liste paginée (curseur) |
| `POST /conversations` | Créer une conversation initiée par un contact (message in-app seulement) |
| `GET /conversations/{id}` | Détail avec les parties (conversation parts). Limite dure : 500 parties |
| `PUT /conversations/{id}` | Mettre à jour (attributs ; pour répondre, assigner, ouvrir, fermer, mettre en attente, voir reply et parts) |
| `DELETE /conversations/{id}` | Supprimer ; avec `retain_metrics=false` c'est définitif, avec la valeur par défaut `true` les données sont conservées pendant une fenêtre de récupération |
| `POST /conversations/search` | Recherche par attributs (filtres simples ou multiples) |
| `POST /conversations/{id}/reply` | Réponse d'un admin, d'un contact ou note interne (`message_type` `comment` ou `note`) ; réponses de bot à un e-mail entrant : comportement par défaut décrit dans la page dédiée |
| `POST /conversations/{id}/parts` | Gérer : fermer, mettre en attente (snooze), rouvrir, assigner (admin ou équipe), avec `skip_reopen` en 2.17 |
| `POST /conversations/{id}/customers`, `DELETE /conversations/{id}/customers/{contact_id}` | Ajouter ou retirer un contact participant (impossible de retirer le dernier) |
| `POST /conversations/{id}/tags`, `DELETE /conversations/{id}/tags/{tag_id}` | Étiqueter, retirer l'étiquette |
| `POST /conversations/{id}/convert` | Convertir en ticket |
| `POST /conversations/{id}/rating` | Enregistrer une note CSAT et une remarque |
| `POST /conversations/{id}/merge` | Fusionner une conversation secondaire dans une principale (la secondaire est fermée et liée) |
| `POST /conversations/redact` | Caviarder une partie ou le message source (la partie doit avoir un `body`) |
| `GET /conversations/deleted` | IDs des conversations supprimées (pagination par page) |
| `GET /conversations/{id}/handling_events` | Événements de pause et de reprise par les teammates |
| `GET /conversations/{id}/hitl_events` | Événements « humain dans la boucle » de Fin (voir section 5) |
| `GET /conversations/{id}/side_conversations` | Conversations latérales internes avec leurs messages |
| `POST` et `DELETE /conversations/stream/token` | Jeton pour le flux temps réel par Server-Sent Events (fonction à activer par workspace en contactant Intercom) |
| `GET /conversations/attributes`, `POST`, `GET/PUT/DELETE /{id}` ; `POST /{id}/options`, `PUT` et `DELETE /{id}/options/{option_id}` | Attributs de conversation (types : string, integer, list, decimal, boolean, datetime, relationship, files). Suppression = archivage (l'attribut reste visible comme archivé) |

Éléments d'objet cités par le journal : `custom_attributes` (dont `AI Topic and Subtopic` et `CX Score reasons`), `ai_agent.content_sources`, `conversation_rating`, parties avec `admin_assignee_id` et `team_assignee_id`, `statistics` (dates en timestamps Unix), `drop_reason`, `scorecards` et `monitors` avec `include_scorecards=true` et `include_monitors=true`.

### Tickets

| Point d'accès | Rôle |
| --- | --- |
| `POST /tickets` | Créer un ticket |
| `POST /tickets/enqueue` | Créer en asynchrone (validation au mieux avant mise en file) |
| `GET /tickets/{id}`, `PUT /tickets/{id}` | Lire, mettre à jour |
| `DELETE /tickets/{id}` | Définitif : retire le ticket de l'inbox et efface les données sensibles (réponses admin et utilisateur comprises) |
| `POST /tickets/search` | Recherche par attributs |
| `POST /tickets/{id}/reply` | Répondre ou noter (`comment` refusé sur les tickets tracker et sur les tickets de back-office non partagés avec le client : `note` seulement) |
| `POST /tickets/{id}/tags`, `DELETE /tickets/{id}/tags/{tag_id}` | Étiqueter |
| `POST /tickets/{id}/linked_conversations`, `DELETE .../{id}` | Lier ou délier une conversation (ou ticket client) à un ticket tracker |
| `POST /tickets/{id}/change_type` | Changer le type (même catégorie ; les attributs de même nom et type sont repris) |
| `GET /ticket_types`, `POST`, `GET/PUT /ticket_types/{id}` | Types de ticket (créés avec deux attributs par défaut, titre et description ; l'icône est un emoji Twemoji ; la liste inclut types archivés et types créés par Intercom) |
| `POST /ticket_types/{id}/attributes`, `PUT .../attributes/{attribute_id}` | Attributs d'un type de ticket |
| `GET /ticket_states` | États de ticket (archivés inclus, voir `archived`) |

### Contacts, sociétés, visiteurs, segments

| Point d'accès | Rôle |
| --- | --- |
| `GET /contacts`, `POST /contacts` | Lister, créer (rôle `user` ou `lead`) |
| `GET/PUT/DELETE /contacts/{id}` | Lire (410 Gone si fusionné), mettre à jour (gère aussi les associations à des objets personnalisés), supprimer |
| `GET /contacts/find_by_external_id/{external_id}` | Par ID externe (utilisateurs seulement) |
| `POST /contacts/search` | Recherche par attributs |
| `POST /contacts/{id}/archive`, `.../unarchive`, `.../block` | Archiver, désarchiver, bloquer (archive aussi ses conversations) |
| `POST /contacts/merge`, `POST /contacts/merge/preview`, `GET /contacts/{id}/merge_histories` | Fusion lead vers user, simulation sans effet, historique (les contacts fusionnés ne sont plus lisibles) |
| `GET /contacts/deleted`, `GET /contacts/activities` | Contacts inactifs (statuts `archived`, `blocked`, `merged`, `pending_deletion`, `permanently_deleted`), flux d'événements de cycle de vie (plus ancien d'abord) |
| `POST /contacts/bulk`, `PUT /contacts/bulk`, `POST /contacts/bulk/delete`, `GET /contacts/bulk/{id}` | Créer (strict, jamais de mise à jour), mettre à jour (par `id`), supprimer en masse ; suivi du job (`running`, `completed`, `completed_with_errors`) |
| `GET/POST /contacts/{id}/notes`, `GET /notes/{id}`, `DELETE /notes/{id}` | Notes de contact ou de société (suppression : notes de contact et de société seulement) |
| `GET/POST /contacts/{id}/tags`, `DELETE .../tags/{tag_id}` | Étiquettes du contact |
| `GET /contacts/{id}/segments`, `GET /contacts/{id}/companies` et rattachement ou détachement de sociétés | Liens contact, société, segment |
| `GET/POST /contacts/{id}/subscriptions`, `DELETE .../{subscription_id}` | Abonnements e-mail (types « opt-in » ou « opt-out ») |
| `GET /companies`, `POST /companies`, `GET/PUT/DELETE /companies/{id}`, `POST /companies/search`, `POST /companies/list`, `GET /companies/scroll`, `GET /companies/{id}/contacts`, `.../segments`, `.../notes` | Sociétés (créées ou mises à jour par `company_id` ; visibles seulement avec au moins un utilisateur ; suppression : le dossier reste, les contacts sont détachés de façon définitive) |
| `PUT/GET /visitors`, `POST /visitors/convert` | Visiteurs, conversion en lead ou user |
| `GET /segments`, `GET /segments/{id}` | Segments (noms échappés en HTML) |
| `GET/POST /data_attributes`, `PUT /data_attributes/{id}` | Attributs de contact ou de société (créer exige `write_attributes` ; changer le type par l'API est risqué) |
| `POST /custom_object_instances/{type}`, `GET`, `DELETE` (par `external_id` ou id Intercom) | Instances d'objets personnalisés |
| `GET /contacts/{id}/banners`, `POST .../banners/{view_id}/dismiss` | Bannières correspondant à un contact (surfaces hors Messenger) |

### Messages, événements, exports

| Point d'accès | Rôle |
| --- | --- |
| `POST /messages` | Message initié par un admin : in-app, e-mail ou WhatsApp |
| `GET /messages/whatsapp/status`, `GET /messages/status` | Statut de livraison WhatsApp (le second ne couvre que les messages sortants WhatsApp du module Outbound) |
| `POST /events`, `GET /events`, `POST /events/summaries` | Envoyer, lister (moins de 90 jours), résumer des événements d'un utilisateur |
| `POST /export/content/data` + `GET /export/content/data/{job}` + `POST /export/cancel/{job}` + `GET /download/content/data/{job}` | Export des données de diffusion et d'engagement des messages |
| `POST /export/reporting_data/enqueue`, `GET /export/reporting_data/{job}`, `GET /export/reporting_data/get_datasets`, `GET /download/reporting_data/{job}` | Export de données de reporting (le téléchargement exige `Accept: application/octet-stream`). Dès 2.16, le jeu `conversation` contient toutes les conversations, y compris sans réponse utilisateur |
| `GET /export/workflows/{id}` | Exporter la configuration d'un workflow (étapes, ciblage, attributs ; `id` = identifiant du ruleset) |

### Fin et automatisation

| Point d'accès | Rôle |
| --- | --- |
| `POST /fin/start` | Démarrer Fin avec le message de l'utilisateur, l'historique et les infos utilisateur |
| `POST /fin/reply` | Envoyer la réponse de l'utilisateur quand le statut est `awaiting_user_reply` (la description mentionne une demande d'accès à l'API Fin Agent, texte coupé dans la source) |
| `POST /fin/csat` | Enregistrer la satisfaction (le moment de la demande reste décidé par les réglages CSAT du workflow Fin) |
| `POST /fin/capabilities` | Liste lisible par machine de ce que Fin peut faire pour un utilisateur donné |
| `POST /fin/ask` | Question unique, réponse informative unique : non conversationnel, pas de questions de suivi, pas de procédures |
| `POST /fin/procedures/{procedure_id}/run` | Exécuter de façon déterministe une procédure précise sur une nouvelle conversation |
| `POST /fin/escalate` | Passer la main à un humain (par `conversation_id` ou par `user`) |
| `POST /fin_voice/register`, `GET /fin_voice/collect/{id}`, `.../external_id/{external_id}`, `.../phone_number/{phone_number}`, `.../conversation/{conversation_id}` | Fin Voice : lier un appel externe à une conversation Intercom, retrouver les appels |
| `GET /data_connectors`, `POST`, `GET/PATCH/DELETE /{id}` | Data connectors (requêtes HTTP vers des API externes pour workflows et agents IA). Création en état `draft`, passage à `live` par PATCH ; suppression seulement en `draft` et hors usage |
| `GET /data_connectors/{id}/execution_results`, `.../{id}` | Journaux d'exécution (dernière heure par défaut, `start_ts`, `end_ts`) |
| `GET /data_connectors/{id}/versions`, `GET` et `PATCH .../{version_id}` | Historique de versions (nouveau en 2.17) et note de version |
| `GET /macros`, `GET /macros/{id}` | Macros (réponses enregistrées), selon la visibilité de l'appelant |

### Base de connaissances et contenu

| Point d'accès | Rôle |
| --- | --- |
| `GET/POST /articles`, `GET/PUT/DELETE /articles/{id}`, `GET /articles/search` | Articles du Help Center |
| `GET/PUT /articles/{id}/draft`, `POST /articles/{id}/draft/publish` | Brouillon d'un article publié, puis publication |
| `GET /articles/{id}/versions`, `.../{version}` | Historique (plus récent d'abord) |
| `GET/POST /internal_articles`, `GET/PUT/DELETE /{id}`, `GET /internal_articles/search` | Articles internes |
| `GET/POST /content_snippets`, `GET/PUT/DELETE /{id}` | Extraits de contenu (snippets) |
| `GET/POST /ai/content_import_sources`, `GET/PUT/DELETE /{source_id}` ; `GET/POST /ai/external_pages`, `GET/PUT/DELETE /{page_id}` | Sources et pages externes importées pour les réponses IA (supprimer une source supprime ses pages ; supprimer une page la retire des réponses IA ; `POST` met à jour si `source_id` et `external_id` existent déjà) |
| `GET /content/search`, `POST /content/bulk_actions` | Recherche dans tout le Knowledge Hub ; actions en masse jusqu'à 1 000 éléments (publier et dépublier pour les articles, supprimer définitivement, etc.) |
| `GET/POST/PUT/DELETE /folders` | Dossiers hiérarchiques (suppression si vide) ; `folder_id` ajouté aux articles |
| `GET/POST/PUT/DELETE /help_center/collections`, `GET /help_center/help_centers`, redirections `/help_center/help_centers/{id}/redirects` | Collections, Help Centers, redirections d'URL |
| `GET/POST/PUT/DELETE /dynamic_contents` | Contenu dynamique (variantes par langue et par marque, nouveau en 2.17) |
| tags : `POST /ai/external_pages/{id}/tags`, `/articles/{id}/tags`, `/internal_articles/{id}/tags`, `/content_snippets/{id}/tags` et `DELETE` | L'étiquette doit déjà exister (création par `/tags`) ; permission `manage_knowledge_base_content` |
| `GET/POST /tags`, `GET/DELETE /tags/{id}` | Étiquettes du workspace |
| `GET/POST /audiences`, `GET/PUT/DELETE /audiences/{id}` | Audiences (suppression refusée si utilisée, par exemple par un workflow) |
| `GET/POST/PUT/DELETE /news/news_items`, `GET /news/newsfeeds`, `.../{id}/items` | News et fils de news |

### Équipe et réglages du workspace

| Point d'accès | Rôle |
| --- | --- |
| `GET /me` | Admin autorisé et app (workspace) ; pas d'usage SSO « Log in with Intercom » sans lire la mise en garde de la page dédiée |
| `GET /admins`, `GET /admins/{id}`, `DELETE /admins/remove` | Teammates ; retrait = fin d'accès, le travail est en général réassigné |
| `PUT /admins/{id}/away` | Mode absent (avec `away_mode_reassign=true`, 403 possible si pas d'accès Inbox) |
| `GET /admins/activity_logs`, `POST /admins/activity_logs/search`, `GET /admins/activity_log_event_types` | Journal d'activité des admins et types d'événements filtrables |
| `GET /teams`, `GET /teams/{id}`, `GET /teams/{id}/metrics` | Équipes ; métriques temps réel par admin (conversations ouvertes, inactives, en attente), portée dont le nom est coupé dans la source (commence par `realtime_monitor`) |
| `GET /away_status_reasons`, `GET /brands`, `GET /emails` | Motifs d'absence, marques (la marque par défaut a l'identifiant du workspace), adresses d'expédition |
| `GET/POST /office_hours_schedules`, `GET/PUT/DELETE /{id}`, exceptions `/{id}/office_hours_exceptions` | Horaires d'ouverture et exceptions (`closed` ou `custom_hours`) ; l'horaire par défaut ne se supprime pas |
| `GET/PUT /ip_allowlist` | Liste d'adresses IP autorisées du workspace |
| `GET /subscription_types`, `GET /subscription_types/{id}` | Types d'abonnement |
| `GET /calls`, `GET /calls/{id}`, `.../recording`, `.../transcript`, `POST /calls/search` | Appels Intercom Phone (recherche : 20 `conversation_ids` au plus, sinon 400) |
| `POST /phone_call_redirects` | Détourner un appel vers le Messenger par SMS |
| `GET /jobs/status/{job_id}` | Statut d'un job |

Sources : https://developers.intercom.com/docs/references/2.17/rest-api/api.intercom.io, https://developers.intercom.com/docs/references/2.17/introduction

## 3. Sujets de webhooks

### Fonctionnement

- Chaque sujet (topic) exige une ou plusieurs permissions à cocher à la création de l'abonnement ; quand plusieurs sont listées, une seule suffit.
- Les sujets `*.deleted` n'envoient qu'une charge minimale (identifiants), pas l'objet complet.
- `conversation.admin.replied.translated` et `ticket.admin.replied.translated` ne partent que si tout le texte de la réponse est dans des blocs HTML (par exemple `<p>`) : envoyer les réponses en HTML.
- Enveloppe d'une notification : `type` (`notification_event`), `id`, `app_id`, `topic`, `created_at`, `delivery_attempts`, `first_sent_at`, `self` (facultatif), `data.item` (l'objet, dont le champ `type` définit la nature ; quelques objets n'en ont pas, comme l'article interne).
- Livraison : réponse attendue en 5 secondes. Échec (délai ou 4xx hors 429 ou 5xx) : une seule nouvelle tentative après 1 minute ; si trop d'erreurs, les notifications sont abandonnées pendant 15 minutes. 410 : l'abonnement est désactivé. 429 : l'abonnement est ralenti entre 1 minute et 2 heures, et une notification retardée de plus de 2 heures est abandonnée. Un 2xx vaut succès.
- Signature : en-tête `X-Hub-Signature` de la forme `sha1=<40 caractères hexadécimaux>`, HMAC SHA-1 (RFC 2104) du corps JSON avec le `client_secret` de l'app (page Basic Info). À vérifier avant de traiter.
- Sujet `ping` : toujours abonné. `messenger.deployment_completed` : seulement pour une app installée dont les réglages webhook du Developer Hub s'y abonnent (pas via l'API d'abonnements).
- Depuis 2.15, les charges de conversation s'alignent sur les réponses d'API : dates de statistiques en entiers Unix (et non ISO 8601), `body` et `subject` en texte brut (et non HTML). Les versions antérieures gardent l'ancien format.
- Les attributs de QA (`Review status`, `Reviewer`, `Has QA Notes`, `QA Notes Count` et tout attribut créé par un moniteur ou une fiche d'évaluation) n'apparaissent plus dans `custom_attributes` des charges de conversation en 2.17 : il faut relire la conversation par l'API avec `include_monitors=true` et `include_scorecards=true`.

### Sujets utiles au support

| Sujet | Déclencheur | Permission |
| --- | --- | --- |
| `conversation.user.created` | Un contact (visiteur, lead, user) ouvre une conversation | Read conversations |
| `conversation.user.replied` | Un contact répond | Read conversations |
| `conversation.admin.replied` | Un teammate répond | Read conversations |
| `conversation.operator.replied` | Fin ou un bot répond | Read conversations |
| `conversation.admin.assigned`, `conversation.admin.open.assigned` | Assignation, assignation d'une conversation ouverte | Read conversations |
| `conversation.admin.closed`, `.opened`, `.snoozed`, `.unsnoozed`, `.noted` | Fermeture, ouverture, mise en attente, reprise, note interne | Read conversations |
| `conversation.admin.single.created` | Conversation 1 à 1 initiée par un admin | Read conversations |
| `conversation.priority.updated` | Changement de priorité | Read conversations |
| `conversation.rating.added` | Une note CSAT est donnée | Read conversations |
| `conversation.read` | Un contact lit une conversation | aucune permission listée |
| `conversation.contact.attached`, `.detached`, `conversation.company.updated` | Contact ou société associés à la conversation | Read conversations |
| `conversation.deleted`, `conversation_part.redacted`, `conversation_part.tag.created` | Suppression, caviardage d'une partie, étiquette sur une partie | Read conversations |
| `ticket.created`, `ticket.state.updated`, `ticket.note.created`, `ticket.attribute.updated` | Cycle de vie du ticket | Read tickets |
| `ticket.admin.assigned`, `ticket.team.assigned`, `ticket.contact.attached`, `ticket.contact.detached` | Assignations et contacts | Read tickets |
| `ticket.admin.replied`, `ticket.contact.replied`, `ticket.admin.snoozed`, `ticket.admin.unsnoozed` | Échanges et mise en attente | Read tickets |
| `ticket.resolved` | L'état du ticket passe à résolu (événement d'état) | Read tickets |
| `ticket.closed` | La conversation du ticket est fermée (événement distinct) | Read tickets |
| `ticket.rating.provided` | Note sur un ticket | Read tickets |
| `data_connector.execution.completed` | Une action Data Connector se termine | Read data connectors |
| `contact.user.created`, `contact.lead.created`, `contact.user.updated`, `contact.lead.updated`, `contact.email.updated`, `contact.lead.signed_up`, `contact.merged`, `contact.archived`, `contact.unarchived`, `contact.deleted` | Cycle de vie des contacts | Read users and companies (certains aussi Read and write users) |
| `contact.user.tag.created`, `.deleted`, `contact.lead.tag.created`, `.deleted` | Étiquettes de contact (objet Contact Tag) | idem |
| `contact.subscribed`, `contact.unsubscribed`, `granular.subscribe`, `granular.unsubscribe` | Abonnements e-mail | idem |
| `company.created`, `.updated`, `.deleted`, `company.contact.attached`, `.detached` | Sociétés | Read users and companies |
| `article.created`, `.updated`, `.published`, `.unpublished`, `.deleted` ; `internal_article.created`, `.updated`, `.deleted` | Base de connaissances | Read and list articles ; Read content |
| `content_import_source.created`, `.updated`, `.deleted` | Sources de contenu pour l'IA | Read content |
| `call.started`, `call.ended`, `call.recording_available`, `call.transcription_available` | Appels Intercom Phone seulement (`call.ended` pas pour les appels abandonnés pendant le routage) | Read conversations |
| `admin.added_to_workspace`, `.removed_from_workspace`, `.logged_in`, `.logged_out`, `admin.away_mode_updated`, `admin.activity_log_event.created` | Équipe et audit | Read admins |
| `event.created`, `api.request.completed`, `job.completed` | Événements, appels d'API v3 réussis, jobs | Read events ; Read API activity logs ; Read jobs |
| `dynamic_content.created`, `.updated`, `.deleted` | Disponibles dès 2.17 | Read dynamic content |
| `audience.created`, `.updated`, `.deleted`, `audience.member_added`, `.member_removed` | Audiences | Read audiences |
| `visitor.signed_up` | Visiteur converti en user | Read users and companies |
| `content_stat.*` (banner, carousel, chat, checklist, custom_bot, email, news_item, post, push, series, series.webhook, sms, survey, tooltip_group, tour) | Statistiques de messages sortants (réception, ouverture, clic, rebond, plainte spam, désabonnement, etc.) | Read content data |

Détails de charges notables :

- `ticket.resolved` : le ticket est l'élément racine (`data.item.ticket_id`, `data.item.ticket_state`). `ticket.closed` : le ticket est imbriqué (`data.item.ticket.ticket_id`). Un consommateur qui traite les deux doit brancher selon le sujet. Avec d'anciennes versions d'API, `ticket.closed` partait aussi à la résolution et les deux peuvent partir ensemble.
- `contact.merged` : `data.item` est le contact survivant, plus `merged_from` (`type` `contact` et `id` du contact absorbé).
- `data_connector.execution.completed` : `id`, `app_id`, `action_id`, `action_name`, `success`, `http_status` (0 si inconnu), `error_type`, `execution_time_ms`, `completed_at`, `source_type`, `source_id`, `conversation_id`, `user_id`, `admin_id`. Types d'erreur : `request_configuration_error`, `faraday_error` (réseau), `third_party_error` (réponse 4xx ou 5xx de l'API externe), `response_mapping_error`, `token_refresh_error`, `fin_action_response_formatting_error`, `fin_action_identity_verification_error`, `non_fin_standalone_action_identity_verification_error`, `email_verification_error`. Sources : `workflow`, `custom_bot`, `answer` (Fin via une réponse personnalisée), `inbox`, `other`. Le webhook évite d'exposer les corps de requête et de réponse.
- `content_stat.*` : `id`, `content_type`, `content_id`, `stat_type`, `content_title`, `ruleset_id`, `ruleset_version_id`, éventuellement `series_id`, `series_title`, `node_id`, `contact`, `company`. Pour `content_stat.survey`, les types `answer` et `completion` ajoutent `answered_at`, `question_id`, `question_text`, `response`.
- Article interne : pas de champ `type` ; contient `id`, `title`, `body`, `body_markdown`, `owner_id`, `author_id`, `locale`, `folder_id`, `audience_ids`, indicateurs de disponibilité pour Fin AI Agent, AI Copilot et AI Sales Agent, `tags`, dates en ISO 8601.
- Admin : objet proche de celui de l'API (nom, e-mail, titre, `away_mode_enabled`, `away_mode_reassign`, `away_status_reason`).

Source : https://developers.intercom.com/docs/references/2.17/webhooks/webhook-models

## 4. Canvas Kit (applications du Messenger et de l'Inbox)

Canvas Kit permet de dessiner l'interface d'une app Intercom (dans le Messenger du client, dans l'Inbox côté teammate, ou dans le cadre de configuration) à partir de JSON renvoyé par votre serveur. Les pages du lot décrivent les objets et composants ; le déroulé complet (requêtes Initialize, Configure, Submit, Live canvas, Sheets) est dans la page `/docs/canvas-kit` hors lot.

### Objets de réponse

- `canvas` : réponse à la plupart des requêtes. Statique : `content` (objet content, 64 Ko au plus), Intercom n'envoie la requête suivante qu'après une action. Vivante (live) : `content_url` (64 Ko au plus), Intercom l'appelle à chaque affichage, seulement pour les apps vues ou utilisées dans le Messenger ; votre réponse est alors l'objet `content` seul. `stored_data` (64 Ko au plus) : paires clé-valeur renvoyées dans la requête suivante, pratique pour garder les saisies d'un parcours à plusieurs écrans.
- `content` : tableau `components`.
- `event` : seule valeur acceptée `{ "type": "completed" }`, pour signaler la fin du parcours.
- `results` : à envoyer pour terminer la configuration et déclencher la requête Initialize ; les paires sont renvoyées dans `card_creation_options`.

### Objets de requête (envoyés par Intercom)

- `admin` : teammate (id, nom, e-mail, titre, mode absent, avatar, `team_ids`).
- `contact` : le contact (id, `workspace_id`, `external_id`, rôle, e-mail, téléphone, nom, localisation, navigateur, appareils, `custom_attributes`, listes de tags, notes, sociétés, dates de dernière activité).
- `context` : `location` (`conversation`, `home`, `message`, `operator`), `conversation_id` (si `conversation`, à relire par l'API des conversations pour les détails), `locale`, couleurs d'action et de fond du Messenger, `referrer` (page courante). Les exemples de la page écrivent `messenger_action_color` avec « color », le tableau écrit « colour » : incohérence de la documentation.
- `current_canvas` : le canvas affiché juste avant la requête.
- `input_values` : valeurs saisies, clé = `id` du composant.
- `card_creation_options` : paires envoyées dans `results` (Configure) ou dans `card_creation_options` (Submit).

### Composants

| Composant | Rôle et limites |
| --- | --- |
| `text` | Texte ; Markdown pour liens et gras ; `align` (`left`, `center`, `right`), `style` (`header`, `paragraph`, `muted`, `error`), `bottom_margin: none` |
| `image` | `url` HTTPS (obligatoire, y compris si la page est en HTTPS), `width` et `height` exacts en pixels (obligatoires), `align` (dont `full_width`), `rounded`, action `url` seulement |
| `divider`, `spacer` | Séparateur ; espace de taille `xs`, `s` (défaut), `m`, `l`, `xl` |
| `data-table` | Éléments `field-value` ; dans le Messenger le texte passe à la ligne, dans l'Inbox et le cadre de configuration il est tronqué avec infobulle |
| `button` | `label`, `action` (obligatoires), `style` `primary` (défaut), `secondary` ou `link`, `disabled` |
| `input` | Texte ; `placeholder`, `value`, `action` (bouton en ligne), `save_state` (`unsaved`, `saved`, `failed`), `disabled` |
| `textarea` | Texte multiligne ; `error`, `disabled` ; se soumet par un bouton |
| `single-select` | 2 à 10 options ; `value` par défaut, `action` possible ; renvoie l'`id` de l'option choisie |
| `dropdown` | 2 à 10 options ; renvoie l'`id` de l'option ; se soumet par un bouton |
| `checkbox` | Au moins 1 option ; renvoie un tableau d'`id` ; se soumet par un bouton |
| `list` | Éléments `item` (`title`, `subtitle`, `tertiary_text`, image avec largeur et hauteur obligatoires, `disabled`, `action`) |

Actions : `submit` (envoie toutes les valeurs des composants interactifs de l'écran ; Inbox et Messenger), `url` (nouvel onglet, HTTPS ; Inbox et Messenger), `sheet` (iframe dans le Messenger, URL HTTPS ; Messenger seulement). Les requêtes Canvas Kit ne comptent pas dans les limites de débit de l'API.

Sources : https://developers.intercom.com/docs/references/2.17/canvas-kit/responseobjects/canvas, https://developers.intercom.com/docs/references/2.17/canvas-kit/requestobjects/context, https://developers.intercom.com/docs/references/2.17/canvas-kit/interactivecomponents/button, https://developers.intercom.com/docs/references/2.17/canvas-kit/presentationcomponents/text

## 5. Ce qui a changé récemment

### Version 2.17 (journal des changements)

Changements cassants (nécessitent de migrer vers 2.17) :

- `conversation_rating.teammate` renvoie `type: "workflow"` (avec l'id du workflow) quand un workflow a demandé la note sans teammate. Les versions antérieures renvoient une référence `admin` ou `team` dont l'id ne désigne aucun teammate. Touche Retrieve, List, Search des conversations et le webhook `conversation.rating.added`.
- `POST /contacts/search` : les filtres de date sont ancrés sur UTC et non plus sur le fuseau du workspace. Les attributs de date standard (`created_at`, `updated_at`, `signed_up_at`, `last_seen_at`, `last_contacted_at`, `last_replied_at`, `last_email_opened_at`, `last_email_clicked_at`, `ios_last_seen_at`, `android_last_seen_at`) se filtrent à la seconde exacte ; `=` ne couvre plus la journée entière (encadrer avec `>` et `<`, tous deux exclusifs). Ces attributs sont décrits `datetime` par `GET /data_attributes`. Les attributs de date définis par le client gardent la journée entière, mais en jours UTC. 2.16 et avant ne changent pas.

Autres changements :

- Tableaux HTML dans les réponses et notes (`POST /conversations/{id}/reply` et `POST /tickets/{id}/reply`) conservés comme vrais tableaux, activé par workspace et en cours de déploiement. Limites : 200 lignes et 50 colonnes par tableau, 20 tableaux et 10 000 cellules par message, pas de tableaux imbriqués ; dépassement = 400. Un corps avec tableau suit un autre chemin de conversion, d'autres balises peuvent sortir différemment.
- Attributs de QA retirés de `custom_attributes` (voir section 3).
- Nouveaux types d'événements du journal d'activité : `fin_procedure_teammate_input_submitted`, `fin_skill_teammate_input_submitted`.
- `drop_reason` : nouvelles valeurs `user_marked_as_spam` (plainte spam) et `user_mailbox_full_suppressed` (boîte pleine). `user_suppressed` ne couvre plus que les suppressions manuelles et les anciens cas.
- Articles : le `body` garde les références de contenu dynamique (éléments `intercom-dynamic-content` avec `data-intercom-dynamic-content-key`) si la fonction est active ; sur d'anciennes versions, le contenu en bloc est perdu à la mise à jour du corps.

Nouveautés :

- `custom_attributes` des conversations : `AI Topic and Subtopic` (tableau `topic_name`, `subtopic_name`, `id` ; exige l'option IA) et `CX Score reasons` (tableau `name`, `value`), en lecture seule.
- API de contenu dynamique (`/dynamic_contents`), `intentionally_empty: true` pour une variante volontairement vide ; lecture `read_dynamic_content`, écriture `read_write_dynamic_content` ; 403 si la fonction n'est pas activée.
- Data connectors : historique de versions et notes.
- API Folders et `folder_id` sur articles et articles internes ; la recherche d'articles internes par dossier est récursive.
- `admin_assignee_id` et `team_assignee_id` sur les parties de conversation et de ticket (utile avec la répartition Round Robin, où `assigned_to` ne montrait que le teammate ; un bot apparaît dans `admin_assignee_id`).
- `event_details.call_id` sur les parties `call_summary`.
- `POST /companies/search`, `GET /contacts/activities`, contacts en masse (créer, mettre à jour, supprimer), `POST /contacts/merge/preview`, `GET /contacts/deleted`, `email_verified` relu sur l'objet contact (posé depuis 2.16), `DELETE /notes/{id}`.
- `GET /conversations/{id}/hitl_events` : événements de consultation de Fin. Types : `fin_consultation_started`, `fin_draft_proposed`, `fin_teammate_input_received`, `fin_draft_revised`, `fin_consultation_finished` (issues `approved`, `taken_over`, `timed_out_sent`, `timed_out_escalated`, `superseded`). Seules les consultations terminées apparaissent ; `hitl_cycle_id` regroupe les événements d'une consultation ; dix tours de retour au plus renvoyés alors que `rounds_count` compte tout ; un caviardage efface ou vide ces données.
- `ai_agent.content_sources` inclut les articles internes utilisés par Fin (`content_type: internal_article`).
- Scorecards (`include_scorecards=true`) : `reviewer`, `review_status` (`unreviewed`, `submitted`, `passed_review`, `needs_fix`, `wont_fix`, `fix_complete`), `submitted_by`, `revised_by`, `notes`, et pour chaque évaluateur `name`, `result.value_label`, `result.reasons`.
- Échec de vérification par code à usage unique : partie `ai_agent_event` de type `otp_email_verification_failed` avec `reason` (valeur actuelle `no_email` : le workspace exige la vérification de l'e-mail avant une action authentifiée de Fin et le contact n'a pas d'e-mail).
- `skip_reopen: true` sur `POST /conversations/{id}/parts` en assignation : assigner une conversation fermée sans la rouvrir, sans nouvelle clôture dans les rapports.

### Écarts de la version 2.18 (fichier sans numéro du lot)

Par rapport au sommaire 2.17, le sommaire 2.18 ajoute : `GET/POST /auth_tokens`, `GET/PATCH /auth_tokens/{id}` (identifiants tiers stockés pour qu'un data connector s'authentifie ; la valeur n'est jamais renvoyée ni modifiable), `GET /roles` et `GET /roles/{id}` (rôles des teammates, avec description), `GET/PUT /contacts/{id}/granted_companies` et `DELETE .../{company_id}` (sociétés dont un contact peut lire les tickets dans le portail client ; le PUT remplace tout l'ensemble), `GET /conversations/{id}/team_handling_segments` (temps de travail actif des teammates et équipe assignée), `POST /ecommerce/connectors/{id}/catalog` (catalogue produits en tableau JSON) et `POST /ecommerce/connectors/{id}/events` (changement de produit unitaire pour garder la connaissance de Fin à jour). Leur statut (préversion ou stable) n'est pas indiqué dans ces pages.

Sources : https://developers.intercom.com/docs/references/2.17/changelog, https://developers.intercom.com/docs/references/rest-api/api.intercom.io

## Pour MEGGA

Ce que ce lot établit, sans le généraliser :

- **Intégration par API possible côté support.** Un agent externe peut lire une conversation (`GET /conversations/{id}`), la chercher (`POST /conversations/search`), répondre ou poser une note interne (`POST /conversations/{id}/reply`, `message_type` `note` pour un brouillon visible des seuls teammates), assigner, fermer, mettre en attente, étiqueter, convertir en ticket, et recevoir les événements par webhook. Les webhooks les plus directs pour un agent de support sur `support@megga.ai` : `conversation.user.created`, `conversation.user.replied`, `conversation.admin.replied`, `conversation.operator.replied`, `conversation.rating.added`, `ticket.created`, `ticket.state.updated`.
- **Webhooks à bien tenir.** Réponse en moins de 5 secondes (donc accepter et traiter en file), une seule reprise après 1 minute, suspension des notifications 15 minutes si trop d'erreurs, désactivation sur 410. Vérifier `X-Hub-Signature` (HMAC SHA-1 avec le `client_secret`). Les charges de conversation ne contiennent plus les attributs de QA, et en 2.15 et plus `body` est en texte brut : relire la conversation par l'API quand on a besoin de plus.
- **Données personnelles et hébergement.** Trois serveurs (production, Europe, Australie) : le choix du serveur suit la région du workspace. Pour les demandes de suppression ou d'effacement (nLPD, RGPD) l'API offre `DELETE /contacts/{id}` et `POST /contacts/bulk/delete`, `POST /conversations/redact` (caviarder un message ou une partie), `DELETE /conversations/{id}` (définitif avec `retain_metrics=false`, sinon conservation pendant une fenêtre de récupération), `DELETE /tickets/{id}` (définitif, efface aussi les réponses), `GET /contacts/deleted` (retrouver un contact inactif pour le supprimer pour de bon). Le caviardage efface aussi les données de consultation de Fin. Les durées de la fenêtre de récupération ne figurent pas dans le lot.
- **Lien avec la console MEGGA.** Un identifiant de support `MG-XXXX-XXXX` peut se porter dans un attribut de contact personnalisé (`custom_attributes`, attribut créé d'abord par `POST /data_attributes` : envoyer un attribut inexistant donne 400) ou dans l'`external_id`, puis se retrouver par `POST /contacts/search` ou `GET /contacts/find_by_external_id/{external_id}` (utilisateurs seulement). Attention : en 2.17 la recherche par date est à la seconde UTC.
- **Ne pas confier à Intercom** ce que la règle de confidentialité de MEGGA réserve : le contenu de l'agent d'un titulaire n'a pas à passer par des champs de contact ou des messages. Les data connectors envoient des requêtes HTTP vers des API externes depuis Intercom : toute donnée renvoyée à Intercom devient visible dans ses produits ; les corps de requête et de réponse sont consultables par `execution_results` (avec des cas d'omission), le webhook `data_connector.execution.completed` n'en transporte pas.
- **Actions sensibles par Fin.** Les actions authentifiées de Fin peuvent exiger la vérification de l'e-mail par code (échec tracé `otp_email_verification_failed`, raison `no_email`). Un remboursement ou une coupure d'agent via un data connector serait une action de Fin : le journal d'exécution et le webhook donnent la trace (type d'erreur, source `answer`, `workflow`, `inbox`), mais la consultation humaine préalable de Fin (HITL, règle avec seuil de confiance) est décrite seulement comme lecture par `hitl_events`, sans le réglage lui-même (page hors lot).
- **Limites de débit.** 10 000 appels par minute pour une app privée (25 000 par workspace toutes apps confondues) : très au-delà du volume d'une petite équipe. Les erreurs 429 sans en-têtes existent, donc prévoir une reprise avec recul. Un 403 `api_plan_restricted` signale qu'une API n'existe pas sur l'offre du workspace (plusieurs fonctions sont décrites comme conditionnelles : flux temps réel, contenu dynamique, option IA pour `AI Topic and Subtopic`, accès à l'API Fin Agent).
- **API Fin Agent.** `POST /fin/start`, `/fin/reply`, `/fin/ask`, `/fin/escalate`, `/fin/procedures/{id}/run`, `/fin/capabilities`, `/fin/csat` permettent de piloter Fin depuis un autre produit. Le guide (`/docs/guides/fin-agent-api`) et les conditions d'accès et de prix ne sont pas dans ce lot ; la description de `/fin/reply` évoque une demande d'accès.
- **Coûts.** Aucun prix n'apparaît dans ce lot. Ce qui peut en générer, selon les descriptions : option IA (AI Topic and Subtopic), Fin (API Fin Agent, Fin Voice), WhatsApp via `POST /messages`. Les montants sont dans d'autres lots.
- **Maintenance.** Choisir explicitement une version d'API par l'en-tête `Intercom-Version` évite qu'un changement cassant (2.17 : recherche de contacts en UTC, note de workflow) n'arrive par la version par défaut de l'app. Les noms de sujets de webhooks sont stables dans cette page, mais les charges évoluent avec la version de l'app. Canvas Kit sert à des apps affichées dans le Messenger ou l'Inbox : pas nécessaire pour un agent qui répond par l'API.
- **Ce qui manque pour coder.** Les schémas de requête et de réponse par point d'accès (pages dédiées ou fichier OpenAPI), la liste des portées par opération, la page d'authentification et d'OAuth, la création des abonnements webhooks (Developer Hub ou API d'abonnements) et le guide Fin Agent sont à lire dans les lots ou pages correspondants avant tout développement.
