# Knowledge (Knowledge Hub, Help Center, articles, sources, contenu pour Fin)

Relevé le 01.12.2026 d'après la documentation officielle d'Intercom.

Adresse de base des sources : https://www.intercom.com/help/en/articles/ suivie de l'identifiant indiqué (par exemple 9357912-knowledge-explained). Dans les fiches ci-dessous, chaque source est citée par son identifiant et son nom court.

## 1. Vue d'ensemble de Knowledge

Knowledge est le système central où Intercom range tout le contenu qui sert aux teammates, aux agents IA (Fin) et au self-service. On y accède par le menu de gauche, rubrique Knowledge. Les deux pages principales sont `Knowledge > Sources` (d'où vient le contenu, et pour qui il est activé) et `Knowledge > Content` (la liste de tous les contenus, avec recherche, filtres, actions groupées, dossiers). Certaines pages de la documentation parlent aussi de `Fin AI Agent > Train > Content` : c'est le même contenu vu depuis l'espace de Fin (les menus ont été renommés au fil du temps, les deux chemins coexistent dans la documentation).

Ce que Knowledge permet :
- créer du contenu natif : articles publics, articles internes, snippets, contenu dynamique (open beta, voir plus bas) ;
- synchroniser ou importer du contenu externe : Zendesk, Confluence, Guru, Notion, sites web, PDF et DOCX, Salesforce Knowledge, Freshdesk, Box, GitHub, Amazon S3 ;
- décider, contenu par contenu, quelle surface l'utilise : Fin (service, sales, ecommerce), Copilot (l'assistant des teammates dans l'Inbox) et le Help Center (la base publique) ;
- cibler des audiences (qui voit quoi) ;
- organiser en dossiers, étiqueter, chercher et agir en lot.

Un nouveau Help Center ou un ancien contenu de Fin AI Agent apparaît automatiquement dans `Knowledge > Content`. Un type de contenu (Dynamic content) est réservé aux plans Suite selon la page de présentation.

Offre : la FAQ indique que Knowledge est disponible sur tous les plans. Tous les teammates (sièges complets et sièges lite) peuvent voir le contenu, mais seuls les sièges complets peuvent le gérer, si la permission Knowledge est donnée.

Sources : 9357912-knowledge-explained, 9357957-knowledge-faqs

## 2. Les types de contenu et ce que chacun permet

| Source | Type | Synchro | Import | Fin | Copilot | Help Center |
|---|---|---|---|---|---|---|
| Natif Intercom | Article public | non applicable | non applicable | oui | oui | oui |
| Natif Intercom | Article interne | non applicable | non applicable | oui | oui | non |
| Natif Intercom | Snippet | non applicable | non applicable | oui | oui | non |
| Natif Intercom | Macro | non applicable | non applicable | non | oui | non |
| Site web | Page web | oui | non | oui | oui | non |
| PDF | PDF | non | oui | oui | oui | non |
| Importeur Zendesk | Article public | oui | oui | oui | oui | non (sauf import) |
| Confluence, Guru, Notion | Article interne | oui | oui | oui | oui | non |
| Amazon S3 (open beta) | Article public, interne, snippet, document | oui | oui | oui | oui | oui (articles publics seulement) |
| Historique de conversations | non applicable | non applicable | non | non | oui | non |

Quand utiliser quoi :
- Article public : pour les clients, avec des guides, FAQ et bonnes pratiques. Il peut aller dans le Help Center, et Fin et Copilot l'utilisent. C'est le type le plus facile à entretenir et il pèse autant que les autres dans les réponses de Fin.
- Article interne : pour les teammates, Copilot et Fin. Procédures, dépannage, escalade, informations confidentielles. Il ne peut pas être ajouté au Help Center. Il est désactivé pour Fin par défaut (activé pour Copilot par défaut). À n'activer pour Fin que s'il n'est pas confidentiel.
- Snippet : texte court non public, pour compléter les réponses de Fin et Copilot : réponse brève, bug en cours, information datée (webinaire). Utile pour une info qui ne doit pas être cherchable dans le Help Center, ou temporaire. La documentation recommande un article public quand l'information peut être publique, car c'est plus facile à maintenir et pesé de façon égale.
- Macro : réponses toutes faites utilisées par les teammates et recommandées par Copilot. Elles ne se créent pas dans Knowledge. Fin n'utilise jamais les macros pour répondre aux clients. Copilot ne peut recommander que les macros disponibles pour tout le monde et pour démarrer des conversations ou répondre.
- Conversations (Copilot seulement) : l'historique des conversations Messenger et des tickets de teammates choisis sert de base à Copilot. Seuls les 4 derniers mois sont pris, les nouvelles données arrivent chaque jour, les e-mails ne sont pas utilisés, et on ne peut pas exclure une conversation précise.
- Données privées via API (pour Copilot) : `POST https://api.intercom.io/ai/content_import_sources` avec `sync_behavior: "api"` et une `url` (pas besoin qu'elle soit accessible sur le web), puis `POST https://api.intercom.io/ai/external_pages` avec `source_id`, `external_id`, `locale`, `title`, `html`, `url`. Le champ `html` est obligatoire, sinon la page est vide.

Le tableau de la page des sources est la référence pour savoir quel contenu est utilisable par quelle surface. Les articles publics synchronisés depuis Zendesk sont "unlisted" dans Intercom (voir section Zendesk).

Sources : 9440354-knowledge-sources-to-power-ai-agents-and-self-serve-support, 9357928-overview-of-content-types-and-when-to-use-them

## 3. Fraîcheur du contenu, alertes de synchronisation

Délais de mise à jour jusqu'à Fin :
- contenu natif (articles, snippets) : immédiat pour Fin et Copilot (les snippets, une fois enregistrés, sont en général disponibles sous 10 minutes) ;
- Confluence, Guru, Notion : en général quelques minutes après un changement à la source (Confluence seulement si les mises à jour en temps réel sont activées, sinon une fois par jour), plus une synchro complète toutes les 24 heures en secours ;
- Zendesk : en général quelques minutes, et une synchro chaque heure ;
- pages web (URL publiques) : chaque semaine, même si le contenu externe change entre-temps, ou à la demande ; certains très gros sites passent à tous les 14 jours ;
- PDF : les changements ne sont pas synchronisés, il faut retirer et ré-ajouter le PDF.

Conseil de la documentation : pour Fin, créer et maintenir le contenu directement dans Intercom plutôt que de le synchroniser depuis une base externe, car le contenu natif est pris en compte presque aussitôt, et corriger une mauvaise réponse de Fin consiste à ouvrir la source et à la modifier.

Après suppression, un contenu disparaît des systèmes d'Intercom à la fin de la prochaine ingestion de l'espace de travail.

Alertes de synchro (Knowledge sync alerts) :
- e-mail envoyé à 9 h UTC, seulement les jours où une source a un nouveau problème, un seul envoi par problème ;
- destinataires : tous les teammates qui ont la permission Knowledge au niveau "propose changes in a draft release" ou "publish changes directly to main" ;
- chaque teammate peut le couper dans `Settings > Personal > Notifications > Knowledge sync alerts` ;
- bannière dans Knowledge pour les sources Salesforce, Zendesk, Notion et Confluence, avec les boutons Reconnect, Re-authenticate ou Sync again ;
- possibilité de poster dans un canal Slack (icône d'engrenage dans l'en-tête de Knowledge) ;
- webhook `knowledge_source.sync_failed` (en preview), pour PagerDuty, Splunk, etc. ;
- on peut demander à Operator "which knowledge sources are failing?" et il peut relancer une synchro après accord d'un teammate ;
- une synchro qui affiche "Syncing" n'est pas une erreur, mais si cela dure plus d'un jour, il faut contacter le support.

Sources : 9357957-knowledge-faqs, 9440354-knowledge-sources-to-power-ai-agents-and-self-serve-support

## 4. Articles publics

Création : `Knowledge > + New content > Public article`. L'éditeur est riche (voir section formatage). Le panneau Details à droite contient : Data (type, langue, dates, créé par, écrit par), Reports (vues, conversations, réactions), Tags, Folder, et la section Help Center (quel Help Center, quelle collection, quelle audience).

Disponibilité pour l'IA : en haut de l'article, à côté du statut, un bouton de disponibilité (par exemple "Enabled for Service, Copilot and 2 more") ouvre un menu avec les interrupteurs Service agent, Sales agent, Ecommerce agent et Copilot. L'Ecommerce suit toujours le Service (les deux ne se règlent pas séparément). Rien n'est appliqué tant qu'on ne clique pas sur Publish to Fin Main.

Publication :
- "Fin Main" est la version live de Fin vue par les clients. Le bouton est `Publish to Fin Main` quand l'article est activé pour au moins un agent, `Save to Fin Main` quand tout est désactivé.
- Pour qu'un article public soit activé pour Fin ou Copilot, il doit être publié (en collection du Help Center ou en "unlisted"), et le Help Center doit être mis Live. Une collection n'est pas obligatoire.
- Interrupteur `Publish to help center` : s'il est éteint, l'article reste "Not published" et est désactivé pour Fin.
- Publication "unlisted" (non listé) : l'article a une adresse unique, accessible à Fin, aux teammates et par lien direct, mais n'est pas cherchable ni indexé. Fin l'utilise pour répondre mais ne le cite pas (aucun lien source). Pour qu'il soit cité, il doit être dans une collection. L'option "As an unlisted public article" n'apparaît que si l'article n'est pas dans une collection et n'a jamais été publié.
- Même un article publié en unlisted est disponible pour Fin et Copilot par défaut. Pour partager un lien de relecture sans que Fin s'en serve, couper la disponibilité (bouton Fin availability) pour chaque agent. Pour tester l'effet sur Fin avant les clients, utiliser une release.
- Programmation : `Schedule for later` (date, heure, fuseau), pour publier ou dépublier, à l'unité ou en lot. Les modifications faites après la programmation ne partent pas à l'heure prévue (c'est la version programmée qui sort). Une action groupée annule toujours les programmations en cours. On ne peut pas programmer dans le passé.
- URL : forme `domaine/articles/{id}-{titre-slug}`. Changer le titre change l'URL, mais les anciennes redirigent. Ne jamais construire l'URL à la main, la copier depuis le panneau Details.

Brouillons et releases :
- Un article publié ne s'enregistre pas tout seul. Les modifications restent dans l'éditeur jusqu'à Publish to Fin Main, Save as draft (garde un brouillon de l'article live sur Fin Main) ou Save to release draft.
- Une release draft regroupe des changements séparément de Fin Main, qui n'atteignent les clients qu'à la publication ou au déploiement de la release. Le contenu d'une release n'est utilisé que dans des prévisualisations ou dans des conversations affectées par une expérience.
- Historique des versions : `Show version history` dans Details, les versions n'expirent pas, `Highlight changes` montre les différences en vert, `Restore this version` crée un nouveau brouillon (on ne peut pas modifier depuis l'historique).

Champs d'auteur : Created by (non modifiable, interne), Written by (nom public, modifiable, doit être un vrai teammate), Last updated by. Si l'auteur d'origine a quitté l'espace de travail, la publication échoue ("An error occurred while trying to publish your article") tant que Written by n'est pas remplacé.

Dépublier et supprimer :
- Dépublier : désactiver Publish to help center puis Save to Fin Main, choix Unpublish now ou Schedule for later. L'article quitte le Help Center et est désactivé pour Fin et Copilot, mais reste dans Knowledge.
- Supprimer : l'article disparaît partout. Impossible à restaurer soi-même. Le support peut parfois restaurer, sur une courte période seulement, avec le même identifiant et la même adresse.
- Retirer de la collection (Remove from this Help Center) ne dépublie pas : l'article devient unlisted et reste activé pour Fin.
- Un article venant d'un site web synchronisé est en lecture seule : on ne peut ni le dépublier ni le supprimer, il faut exclure la page de la synchro.

Audience (deux notions distinctes, à ne pas confondre) :
- Help Center audience : qui peut voir l'article dans le Help Center (rôles Users, Visitors, Leads, ou règles personnalisées). Un client hors audience ne le voit pas même avec le lien direct.
- Fin audience : quels clients Fin peut servir avec cet article (liste déroulante Audience en haut, par défaut Everyone, publier pour appliquer). Il faut la permission "publish changes directly to main" pour régler l'audience Fin.
- Fin n'utilise un article que si les deux conditions sont vraies. Exemple de la documentation : article réservé "Pro plan" au Help Center, Fin audience "Everyone" : un client "Basic" ne verra pas l'article utilisé par Fin.
- Dans la vue liste, on voit les rôles d'audience (et "Custom" pour les règles personnalisées) et on peut filtrer ou changer en lot via `More > Change Help Center audience` (visible seulement si l'espace a l'option d'audience et qu'au moins un Help Center a un lien de connexion défini dans Privacy). Les articles qui perdraient leur dernier rôle et les non publics sont ignorés.

Traçabilité : les créations, modifications et suppressions d'articles figurent dans `Settings > Workspace > Teammates > Activity logs`. Les rapports se voient dans le panneau Reports de l'article.

Un article public ne peut être que dans une collection d'un même Help Center via l'éditeur (une via l'API, voir plus bas).

Sources : 9357931-create-and-manage-public-articles, 2982784-control-who-can-see-your-public-articles, 9357957-knowledge-faqs, 9459957-enable-or-disable-content-for-fin-and-copilot

## 5. Articles internes

- Création : `+ New content > Internal article`. On peut aussi les synchroniser depuis Confluence, Guru ou Notion.
- Enregistrement : bouton `Publish to Fin Main` (ou `Save to Fin Main` si tout est désactivé). Sauvegarde automatique toutes les 5 secondes d'inactivité de frappe. Pas de Save as draft pour les articles internes : pour préparer sans publier, utiliser `Save to release draft` (flèche à côté du bouton).
- Par défaut, un nouvel article interne est activé pour Copilot et désactivé pour Fin. Les interrupteurs sont : Fin for service (parfois étiqueté "Fin for service & ecommerce" ou "Service agent"), Fin for sales, Copilot. Il n'y a pas d'interrupteur intitulé "Fin AI Agent".
- Partage : on copie l'adresse de l'espace de travail en haut de l'article.
- Un article interne synchronisé n'est pas modifiable dans Intercom.
- Il existe une API (version unstable) pour créer, lire, lister, mettre à jour et supprimer des articles internes.
- Piège : Fin ne montre pas les articles internes comme sources, mais il peut reprendre leur titre dans le corps d'une réponse (par exemple si un client demande d'où vient l'information). Un titre contenant un nom d'équipe interne ou une structure non publique peut donc être répété à un client. Renommer l'article sans structure interne. Les consignes (guidance) ne sont pas un moyen fiable d'empêcher cela. Sinon, couper sa disponibilité pour Fin.

Sources : 9357937-create-and-manage-internal-articles, 7860255-optimizing-content-for-fin, 7269326-optimize-your-help-center-for-fin-ai-agent

## 6. Snippets

- Création : `+ New content > Snippet`. Il faut la permission "Can view content and publish changes directly to main (individually or in a release)".
- Titre et corps en texte. Pas de sauvegarde automatique, pas de Save as draft. À l'enregistrement, un nouveau snippet est activé par défaut pour l'audience IA de Fin : il est donc immédiatement disponible aux clients via Fin et aux teammates via Copilot (si activé). Pour une relecture avant mise en ligne, utiliser `Save to release draft` (flèche à côté du bouton).
- Disponible pour Fin et Copilot en général sous 10 minutes.
- Réglages : disponibilité (Service agent, Copilot), audience (par défaut Everyone), dossier, langue (modifiable dans Details sans cliquer sur Edit). La langue doit faire partie des langues prises en charge par le Messenger, sinon les interrupteurs d'agent sont grisés.
- Pour éteindre un snippet : couper chaque agent et enregistrer ; il reste dans Knowledge.
- Rapports : les compteurs "Fin resolutions" et "Fin involvements" couvrent toujours une fenêtre glissante de 2 ans (fondée sur le début de la conversation), sans choix de période. Pour une période précise, utiliser le rapport Fin AI Agent.
- Comportement : quand Fin utilise un snippet, le client ne voit pas de lien, mais un message indiquant que les réponses IA se fondent sur des sources publiques et privées fournies par l'entreprise. Copilot montre un aperçu du snippet dans la barre latérale.
- Les snippets supprimés ne peuvent pas être restaurés.
- Bonnes pratiques : titre qui nomme précisément le produit ou la fonction ; ne pas mettre de données personnelles (noms de clients, adresses) car Fin peut les redire à plusieurs clients ; reformuler la question du titre dans le corps ; snippets de plus de 200 mots divisés en sections H1 ou H2 ; listes plutôt que paragraphes ; plusieurs variantes de la question dans le titre (séparées par `/`, `?`, `,`), le titre n'étant pas visible par les clients ; auditer et fusionner régulièrement les doublons.

Sources : 8074407-create-and-manage-snippets

## 7. Documents (PDF et DOCX) et contenu externe en général

Téléversement : `Fin AI Agent > Train > Content > Other syncs & imports > Upload a document`. Le texte est extrait et rendu disponible à Fin et Copilot en général sous 10 minutes.
- Limites : 2 500 documents par espace de travail, 100 Mo maximum par document, nom unique et contenu unique, texte sélectionnable seulement (pas de scan sans texte), tableaux lisibles, pas de documents chiffrés ou protégés par mot de passe, pas de documents à plusieurs colonnes.
- Le téléversement en lot envoie un seul e-mail récapitulatif.
- Les documents sont en lecture seule. Pour mettre à jour : Re-upload (ou Delete). On peut filtrer par "Document" dans Content.
- Disponibilité : Service agent et Copilot. Pour arrêter Fin sans supprimer, couper tous les agents et Save to Fin Main.
- Images : les images des PDF importés sont reprises (les PDF déjà importés doivent être réimportés). Si les clients voient un cadre vide alors que les teammates voient l'image, c'est souvent une politique de sécurité de contenu (CSP) du site client qui n'autorise pas les hôtes `https://*.intercom-attachments-N.com` dans `img-src`.
- Comportement : comme pour les snippets, le client ne voit pas de lien vers un document, seulement le message "sources publiques et privées".

Sources : 8124534-upload-and-manage-documents

## 8. Contenu dynamique (open beta)

Contenu réutilisable : on écrit une valeur une fois (heures de support, prix, numéros, dates de politique) et on la référence dans tout article. Un changement se propage au Help Center, au Messenger et aux réponses de Fin, sans republier chaque article. Cette fonction est en open beta et peut ne pas être disponible partout (accès à demander via le Messenger). La page de présentation de Knowledge la réserve aux plans Suite.
- Création : `Knowledge > Create content > Dynamic content`. Champs : nom (unique), type (Inline pour du texte dans une phrase, Block pour un bloc complet ; le type est fixé à la création), valeur.
- Variantes par marque et par langue. Obligation : une valeur par défaut (sans marque, langue par défaut). Ordre de recherche pour un lecteur : sa marque dans sa langue, sa marque dans la langue par défaut, la valeur par défaut dans sa langue, la valeur par défaut dans la langue par défaut. Un Help Center de la marque par défaut montre toujours la valeur par défaut.
- Insertion : icône éclair dans la barre d'outils de l'éditeur. L'article ne stocke qu'une référence.
- Modification : met à jour tous les articles qui l'utilisent. Renommer ne casse rien. Suppression : impossible tant que des articles y font référence (balises inline et blocs, y compris dans les traductions) ; irréversible, les articles concernés s'affichent sans la valeur.
- Operator voit le texte rendu, ne peut pas modifier la valeur (il renvoie vers Knowledge Hub > Dynamic content), peut retirer une référence d'un article, et utilise la valeur par défaut dans la langue de l'article.

Sources : 16738650-use-dynamic-content-in-your-articles, 9357912-knowledge-explained

## 9. Dossiers, recherche, filtres et actions en lot

Dossiers (Knowledge Hub) :
- Ils s'affichent par ordre alphabétique dans la barre latérale et ne peuvent pas être réordonnés. Création via `New folder` (nom et émoji facultatif), sous-dossiers jusqu'à 10 niveaux (la page de présentation parle de "10 sub-folders", la page des dossiers de "10 levels"), renommage, déplacement, suppression. Mélange de types possible. Un contenu ne vit que dans un seul dossier.
- Supprimer un dossier supprime son contenu, sans possibilité de restauration.
- Les dossiers synchronisés (Confluence, Guru, Notion) reflètent la source et ne se modifient pas dans Intercom. Les contenus Zendesk apparaissent en liste sous un seul dossier synchronisé (pas de hiérarchie).
- Déplacer un article dans un dossier ne change pas sa place dans le Help Center (c'est le rôle des collections).

Recherche et filtres (`Knowledge > Content`) :
- barre de recherche en haut, filtre par type. Par défaut, la recherche renvoie les contenus qui contiennent n'importe lequel des mots ; mettre des guillemets pour une expression exacte.
- filtres pour tous types : AI Agent state, Copilot state, Created by, Date, Language, Last updated by, Tag, Type. Filtres pour articles publics : Help Center collection, Help Center name, Status, Written by. Filtre "scheduled availability" pour voir les changements de disponibilité programmés. Chercher dans un dossier précis en l'ouvrant d'abord.
- Le filtre par audience "Everyone" ou "Untitled audience" montre tout, avec ou sans restriction.

Actions en lot : Change AI Agent state, Change Copilot state, (Change Sales state, Change Ecommerce state), Update tags, Change Fin audience, Change language, Move to folder, Delete, Change article status (Draft ou Published ; passer en Draft équivaut à dépublier), Change written by, Move Help Center collection.

Disponibilité des actions par type (tableau de la documentation) : tous les types gèrent AI Agent state, Copilot state, tags, Fin audience, Move to folder. Change article status et Move Help Center collection : articles publics seulement. Change written by : articles publics, internes et snippets. Change language : tout sauf articles publics. Delete : non disponible pour les pages web (à supprimer via la source). Les dossiers ne gèrent que Move to folder et Delete.

Limites : une action sur un mélange de types ne s'applique qu'aux contenus éligibles (bannière avec le nombre). Les actions en lot peuvent prendre plusieurs minutes. Le contenu synchronisé n'est pas supprimé en lot, il faut retirer la source dans `Knowledge > Sources`.

Contradiction dans la documentation : la FAQ Knowledge dit qu'on ne peut pas supprimer en lot, alors que la page des actions en lot liste Delete comme disponible (sauf pages web, qui passent par la source). Considérer que Delete en lot existe pour les contenus natifs, et que les contenus synchronisés se retirent via leur source.

Étiquettes (tags) : visibles seulement par l'équipe, pas par les clients. S'ajoutent via le "+" sous Tags dans Details. Utiles pour la propriété par équipe, le produit, le type, l'audit, la performance. Renommer ou supprimer un tag dans `Settings > Data > Tags` met à jour tout le contenu. Limites : pas d'accès aux tags par l'API Articles, pas d'import des tags depuis Zendesk (voir toutefois la section Zendesk : labels et catégories deviennent des tags à l'import ou à la synchro de la nouvelle version).

Sources : 9357924-organize-folders-in-the-knowledge-hub, 9459991-search-filter-and-find-content-and-take-bulk-actions, 6040998-content-tagging-in-the-knowledge-hub, 9357912-knowledge-explained

## 10. Activer ou désactiver le contenu pour Fin et Copilot

Critères : un article public doit être publié et le Help Center doit être Live. Les autres types n'ont qu'à être ajoutés à Knowledge.

Réglage groupé : Change AI Agent state (Fin for Service), Change Copilot state, Change Sales state, Change Ecommerce state. Réglage individuel : bouton de disponibilité dans l'éditeur.

Piège de l'abonnement : si l'abonnement change (changement de plan, paiement refusé, fin d'essai, résiliation), le Help Center peut être désactivé temporairement. Tant qu'il l'est, les articles publics ne sont plus disponibles pour Fin, ce qui peut l'empêcher de répondre. Il faut remettre le Help Center en Live après la réactivation.

Programmation de la disponibilité (snippets, articles internes, documents et contenu externe) : à l'unité (`Fin AI Agent > Train > Content`, bouton de disponibilité, section Scheduling, `Schedule availability`) ou en lot (`More actions > Schedule availability`). On choisit le produit IA (Service pour Fin ; Copilot seul n'affecte pas Fin), Enable ou Disable, date, heure, fuseau, et option `Set end date` pour une fenêtre limitée (l'action s'inverse à la fin).
- Un changement manuel n'annule pas une programmation en attente : elle s'exécute et prend le dessus.
- Un seul changement programmé par contenu et par agent (le nouveau remplace l'ancien).
- La tâche de fond tourne environ une fois par heure : l'effet peut survenir jusqu'à une heure après l'heure choisie. Pour une heure exacte, basculer à la main.
- Un contenu non publié reste indisponible pour Fin même avec une programmation "Enable".

Sources : 9459957-enable-or-disable-content-for-fin-and-copilot

## 11. Permissions Knowledge

Deux permissions indépendantes, chacune à trois niveaux :
- contenu (snippets, articles internes, synchronisations) : Can view content ; Can view content and propose changes in a draft release ; Can view content and publish changes directly to main (individually or in a release) ;
- articles du Help Center : mêmes trois niveaux ("help center articles"), plus la case "Can manage saved views for Help Center articles".

Se règlent par teammate ou par rôle personnalisé (voir la page des permissions des teammates). Seuls les sièges complets gèrent le contenu. Pour régler l'audience de Fin, il faut le niveau "publish changes directly to main". Accès aux réglages du Help Center : permission distincte (`Settings > Help Center`).

Sources : 9357957-knowledge-faqs, 9357912-knowledge-explained, 8074407-create-and-manage-snippets, 56644-customize-your-help-center

## 12. Performance du contenu

- Rapport de performance du contenu de Fin AI Agent (dans Reports) : trie par "Fin AI Agent involved and resolved conversations" pour comparer l'implication et la résolution. Beaucoup d'implication avec peu de résolution signale une information manquante, inexacte ou mal rédigée. Avec l'option Pro, on peut le demander à Operator.
- Pour jauger une rédaction, les vues et clics ne suffisent pas : la mesure utile est le taux de résolution et le CX Score quand Fin utilise le contenu.
- Rapport Articles : réactions, recherches sans résultat, mots les plus cherchés, conversations déclenchées par un article.
- Les panneaux Reports de chaque contenu donnent les conversations impliquées et résolues par Fin.

Sources : 9357957-knowledge-faqs, 11782981-mastering-knowledge-management-for-great-ai-support, 56654-use-conversation-data-to-improve-articles

## 13. Rédiger pour que Fin retrouve la bonne réponse (cadre en 14 facteurs)

Fin découpe le contenu en passages, note chaque passage séparément par rapport à la question, et réécrit en ses propres mots. Un passage doit donc se comprendre seul. Les règles valent pour tous les contenus activés pour l'IA (articles publics et internes, snippets, sources externes).

Les 14 facteurs de "content readiness" :
1. Jobs to be done : le premier paragraphe dit ce que le lecteur va accomplir.
2. Désambiguïsation : chaque référence est explicite (répéter le sujet, ne pas écrire "c'est plus simple si on invite").
3. Sections autonomes : chaque section a du sens récupérée seule (comme "une interview radio" : pas de citation hors contexte).
4. Frontières sémantiques : titres H1, H2, H3, un seul sujet par section, et reprendre une partie du titre dans le paragraphe suivant (Fin peut ne pas capter tous les titres du HTML).
5. Symétrie question-réponse : les titres reprennent la façon dont le client demande ; reformuler la question dans la réponse, éviter les "oui" ou "non" secs.
6. Énumération structurée : listes numérotées pour les étapes, à puces pour les options ; "ce qui suit" doit être suivi d'une vraie liste.
7. Complétude des instructions : inclure ce qui se passe à la fin (boîte de confirmation, résultat attendu, que faire sinon).
8. Clarté numérique : chiffres, seuils, durées exacts, pas de "quelques minutes" ; ne pas demander à Fin de calculer, donner des exemples chiffrés.
9. Termes définis : spécifier les sigles à la première occurrence.
10. Audience : dire à qui s'adresse le contenu et quels droits sont requis ; étiqueter les coordonnées par public (Sales, Support).
11. Limites et contournements : documenter précisément quelles configurations sont touchées, et mettre la limite dans la même phrase ou le même élément de liste que la valeur qu'elle limite (sinon Fin peut ne jamais la voir). Si Fin doit toujours énoncer une limite, ajouter une règle de guidance.
12. Distribution des entités : répéter le nom du produit ou de la fonction dans chaque section.
13. Contexte des tableaux : une phrase d'introduction avant tout tableau ou bloc isolé.
14. Contenu visuel et texte alternatif : texte alt descriptif ; toujours accompagner une image d'instructions écrites.

Autres consignes :
- Petits fragments d'information (FAQ) : regrouper en une liste de FAQ dans un article, avec des titres, ou en snippets.
- Images : Fin peut envoyer jusqu'à 3 images ou GIF par réponse. Mettre une légende précise à chacune, un titre propre à chaque flux, et ne pas réutiliser une image dans plusieurs sections.
- Si des incohérences persistent malgré un contenu clair, ajouter une règle de guidance (par exemple dans la catégorie Other).
- Priorisation : trier par "Last updated", traiter d'abord les articles très vus, puis les sujets à fort volume avec un CX Score faible dans le tableau Optimize. Les changements fonctionnels passent avant les changements esthétiques mineurs.
- Combler les lacunes : Topics Explorer, tableau Fin Optimize (suggestions de création et de mise à jour), réutilisation des macros en articles ou snippets.
- Titres et descriptions : titre descriptif, description de 140 caractères maximum, étapes en liste numérotée, mots "Note" ou "Important" en gras pour signaler ce que Fin doit inclure, callouts de couleur.
- Collections : structure logique (aperçu, démarrage, fonctions de base, sécurité, intégrations), test de la structure avec un tri de cartes.
- Operator (option Pro) peut convertir des documents internes en articles, retrouver les articles touchés par un changement de produit, reformuler. On y joint un guide de style (ton, terminologie, structure, mise en forme) en PDF ou collé dans la conversation.

Routine de gestion (page "mastering knowledge management", chiffres tirés de l'expérience d'Intercom, à prendre comme repères) :
- aligner le contenu sur les sorties produit (hebdomadaire) ; relire chaque semaine les recommandations de contenu de Fin (accepter, modifier, rejeter) ; laisser l'équipe signaler les écarts ; chaque mois, optimiser les contenus très impliqués mais peu résolus (cibler les 20 % les plus impliqués, candidats sous 90 % de résolution) ; capturer les comportements attendus du produit via une étiquette de conversation (par exemple `expected-product-behavior`) puis les documenter ; suivre le tout dans un outil de tâches.
- La page annonce 96 % d'automatisation sur les questions informatives pour Intercom lui-même (chiffre de l'éditeur, à prendre comme indication).

Sources : 7860255-optimizing-content-for-fin, 7269326-optimize-your-help-center-for-fin-ai-agent, 11782981-mastering-knowledge-management-for-great-ai-support, 8074407-create-and-manage-snippets

## 14. Synchronisations et imports externes

Règles générales : un contenu synchronisé est en lecture seule dans Intercom (modification à la source) ; un contenu importé devient natif et se gère dans Intercom (la liaison à la source est coupée, irréversible). Les nouveaux contenus synchronisés sont souvent désactivés pour l'IA par défaut, à activer manuellement.

### 14.1 Pages web (Website sync)

- Chemin : `Fin AI Agent > Train > Content > Website sync`. URLs publiques seulement (pas derrière une connexion). On saisit de préférence le domaine de plus haut niveau (page d'accueil du centre d'aide, pas un sous-chemin). On passe en revue les pages à synchroniser ; les sous-pages liées des sections choisies sont incluses.
- Réglages avancés : URLs additionnelles ; URLs à exclure (globs) ; sélecteurs CSS à exclure (navigation, en-têtes, pieds de page, modales et scripts sont déjà retirés) ; sélecteur CSS cliquable (pour déplier des sections) ; sélecteur "wait to load" ; sitemap XML ; région de proxy (rotatifs : États-Unis, Allemagne, France, Royaume-Uni, Tchéquie, Hongrie ; statiques : États-Unis, Europe, Australie, avec listes d'adresses IP dans la documentation) ; type de crawler (Fast, Auto par défaut, Full pour le contenu rendu par JavaScript ; Full est plus lourd) ; Ignore canonical URLs ; Respect robots.txt ; Exclude query parameters (tous désactivés par défaut).
- Images ingérées par défaut. Le contrôle de leur usage dans les réponses se fait dans la page des images de Fin.
- Étape Target : activer Fin et/ou Copilot ; audience par défaut (Everyone si rien) et règles d'audience par motif d'URL (starts with, ends with, contains), 10 règles par source au maximum. L'aperçu du nombre de pages touchées exige un sitemap. Les règles sont additives (elles ajoutent des audiences, n'en retirent pas ; supprimer une règle n'annule pas ses effets) et s'appliquent aussi au contenu déjà synchronisé. Passer l'audience par défaut à Everyone ne modifie pas les pages déjà synchronisées sous une autre audience : il faut les changer à la main.
- Limites : 100 domaines de premier niveau au maximum (une page parle de "100 websites") ; 4 000 pages par source (diviser en plusieurs sources au-delà) ; une page très volumineuse peut faire échouer la synchro.
- Fréquence : hebdomadaire en général ; les très gros sites ou le mode Full passent à tous les 14 jours (réduire avec exclusions ou sous-pages). Une nouvelle source se synchronise 90 jours dans tous les cas ; ensuite, la synchro continue seulement si une page a servi dans une réponse de Fin dans les 90 derniers jours, sinon elle se met en pause (les pages restent disponibles, seul le nouveau crawl s'arrête ; "Sync now" rafraîchit une fois sans relancer le calendrier). Les synchros manuelles sont possibles à tout moment.
- Statuts : Syncing (première synchro de quelques minutes à plus d'une heure), Live, Failed, Excluded. Échecs courants : erreur inconnue, session bloquée ou limitée, délai réseau (souvent un pare-feu ou une protection anti-bot ; liste blanche des IP statiques et choix de la région de proxy), doublon (une seule copie gardée), filtrage par mot-clé (URL contenant category, collection, tag exclues par défaut), code 400, domaine bloqué.
- Pièges : un domaine déjà défini comme domaine personnalisé du Help Center d'Intercom fait échouer la synchro (Fin le traite comme du contenu natif) : retirer le domaine personnalisé ou le remplacer par un domaine avec chemin (par exemple support.exemple.com/help) ; les URL avec caractères non ASCII peuvent manquer, relancer à la main ; le crawler n'a pas d'identifiant d'agent utilisateur dédié, et des IP statiques par région peuvent être activées sur demande ; les fichiers Markdown bruts ne sont pas pris en charge (fournir du HTML rendu ou un snippet) ; une synchro réussie ne garantit pas la capture de tout le contenu de la page, tester Fin sur des réponses attendues.
- Gestion : liste des synchros passées (date, statut, pages synchronisées, exclues, échouées, durée, qui l'a lancée), `Re-sync`, `Remove this source`, `Open settings`. Une page peut être re-synchronisée via le menu à trois points.

Sources : 9357945-sync-and-manage-websites

### 14.2 Zendesk (articles publics)

Deux modes :
- Synchroniser : copie en lecture seule, Zendesk reste la source de vérité. Une nouvelle resynchronisation passe toutes les heures et en général quelques minutes après un changement (une source ancienne peut demander une reconnexion par un admin Zendesk). L'e-mail de fin n'est envoyé que pour la première synchro. Les articles synchronisés sont "unlisted" : le Help Center d'Intercom doit être Live et il faut avoir choisi un Target Help Center à la configuration, sinon Fin n'utilise pas les articles même activés (le support peut l'autoriser sans Help Center). Le lien de source de Fin et "Open in Help Center" mènent au centre d'aide Zendesk. L'indexation par les moteurs de recherche du Help Center d'Intercom est désactivée tant qu'une synchro est active. Les articles supprimés dans Zendesk sont retirés d'Intercom à la synchro suivante.
- Importer : migration unique de tous les articles publiés, qui deviennent natifs et modifiables, avec rupture définitive du lien. En deux temps : connecter et synchroniser, puis `Knowledge > Sources > Manage > Import content` et confirmer (étape manuelle). Irréversible.

Connexion (nouvel importeur) : `Fin AI Agent > Train > Content > See all > Zendesk articles`. Authentification par jeton API (jeton généré dans Zendesk Admin Center, `Apps and integrations > APIs > Zendesk API > API token`, montré une seule fois ; il faut l'e-mail de l'admin) ou OAuth. Sous-domaine Zendesk (la partie avant `.zendesk.com`), option "Sync articles for signed-in users". Quatre étapes : Connect, Metadata (filtres par catégories, labels, dates ; sans filtre, tout ce qui est éligible est repris), Target (Fin, Copilot, Help Center cible, contrôle d'audience), Review (nom de la synchro, nombre d'articles). Bouton `Sync and set live`.

Contenu : seulement les articles publiés, publics ou visibles aux utilisateurs connectés (les restrictions par tags, groupes, organisations ne sont pas appliquées par Intercom : fixer une audience si besoin ; les articles internes ou privés ne sont pas pris en charge). Labels, catégories et tags de contenu deviennent des tags Intercom (utile pour des audiences, par exemple un label "EMEA-only"). Pour la synchro, la structure (collections et sections) est reproduite, le non catégorisé va dans une collection "General". Pour l'import, les articles arrivent sans collection ; utiliser les tags pour les trier. Un tag archivé reste archivé aux synchros suivantes (archiver plutôt que supprimer).

Langues et vidéos : seules les langues du Messenger sont importées ; l'anglais n'a que EN-US, EN-UK, EN-CA (pas d'anglais générique ; en cas de conflit de locale, un article distinct est créé par variante) ; les langues importées doivent être ajoutées aux réglages du Help Center pour être visibles ; l'e-mail de fin compte chaque traduction comme un article. Vidéos : celles ajoutées par le bouton Add video de Zendesk (iframe) ; hébergeurs pris en charge à l'import : YouTube, Wistia, Vimeo, Loom, Vidyard, Streamio, JWPlayer, Microsoft Stream, Brightcove, Synthesia, Guidde. Les articles qui posent problème reçoivent une étiquette Review.

Redirections : générées automatiquement à l'import, en 301, associées à l'identifiant numérique de l'article Zendesk (peu importe le titre ou la langue). Elles figurent dans `Settings > Help Center > Configure & style > Domains > Manage redirects` et ne s'affichent que si le domaine personnalisé choisi est en HTTPS. Elles sont liées au domaine, pas à un Help Center. Disponibles pour les imports faits après le 22 septembre 2022.

Ancien importeur : une page annonce qu'il sera retiré après le 25 avril (année non précisée dans la page) : les synchros manuelles et automatiques s'arrêtent, l'import unique reste possible, le nouvel importeur donne accès aux filtres et métadonnées. Seul un admin Zendesk peut authentifier l'ancien importeur.

Points d'attention : conserver ou supprimer les articles Intercom existants (risque de doublons) ; mettre à jour les Workflows qui renvoient à des articles Intercom ; supprimer la source supprime tous les articles synchronisés et leurs données de rapport ; l'icône Zendesk résiduelle sur des articles importés est cosmétique, ne pas reconnecter en synchro (cela remettrait les articles en lecture seule et bloquerait leur indexation). Via l'API publique, les articles synchronisés sont lisibles (GET, POST) mais PUT et DELETE ne s'appliquent pas. Les métriques des articles synchronisés (vues, réactions, recherches) vont dans le rapport Articles. La documentation précise qu'il faut recommander d'activer l'indexation par les moteurs de recherche avant l'import.

Contradiction mineure : la page de présentation des sources indique qu'un contenu synchronisé de Zendesk se synchronise en quelques minutes ; la page des sources note aussi, pour la même fonction, une nouvelle synchro toutes les heures (même comportement, deux angles).

Sources : 56643-import-public-articles-from-zendesk, 6717804-sync-public-articles-with-zendesk, 9440354-knowledge-sources-to-power-ai-agents-and-self-serve-support

### 14.3 Confluence, Guru, Notion (articles internes)

- Chemin : `Fin AI Agent > Train > Content > See all`, puis la source. Flux en quatre étapes : Connect, Metadata, Target, Review (bouton `Update and sync`). Les deux pré-filtres disponibles : conditions sur chaînes (is, is not, contains, starts with, ends with) et sur labels ou tags (is, is not). Target : Fin (désactivé par défaut), Copilot, règles d'audience. Review : détails de connexion, éléments dans le champ, destinations, audience. On peut rouvrir le flux plus tard. Si on saute Metadata, tout le contenu éligible est repris.
- Métadonnées reprises : Confluence (labels, titre, page parente, auteur, dates), Guru (tags, titre, board, auteur, dates, collection, état de vérification, état de partage), Notion (propriétés dynamiques).
- Mise à jour : Guru et Notion en temps réel automatiquement, quelques minutes ; Confluence seulement avec l'app `Fin for Confluence` installée par un admin du site Confluence (elle demande la permission de modifier du contenu parce que Confluence n'envoie les événements de pages mises à la corbeille qu'aux apps qui l'ont ; elle ne modifie pas les pages), puis choisir `Real-time` pour chaque source à l'étape Review (sinon tous les jours). Si l'app est désinstallée, retour à la synchro quotidienne. Synchro complète toutes les 24 heures en secours, ignorée s'il n'y a pas eu de changement. Synchro manuelle toujours possible. L'historique d'une source montre un résumé "Live updates" sur 7 jours (créés, mis à jour, supprimés, échecs, dernière mise à jour).
- Confluence : Confluence Cloud seulement (pas on-premise) ; seuls les espaces de type "global" au statut "current" sont synchronisés (pas "personal" ni "knowledge_base"), il faut créer un espace "Custom" et y transférer le contenu pour les autres ; le compte de connexion doit avoir les droits sur les espaces ; pas de synchro d'une seule page, seulement la synchro complète ; les dossiers Confluence ne sont pas gérés comme tels (pages et sous-pages), exclure par filtre "Ancestor page" (les anciens "denied folders" sont migrés automatiquement) ; les Whiteboards ne sont pas gérés ; les formats non pris en charge incluent les citations. Si les espaces manquants persistent, le support peut activer un réglage interne.
- Guru : jeton utilisateur (User Token) et identifiants API de la page des paramètres.
- Importer le contenu déjà synchronisé : menu à trois points, `Import content` ; coupe définitivement le lien avec la source et déplace le contenu vers des dossiers non synchronisés ; il n'y a pas de retour en arrière (une nouvelle synchro créerait un nouvel ensemble non lié).
- Un e-mail confirme la fin d'une synchro ou d'un import.

Sources : 9454619-sync-or-import-internal-articles-from-external-sources

### 14.4 Salesforce Knowledge

- Chemin : `Fin AI Agent > Train > Content > See all > From Salesforce`. Choisir l'organisation, se connecter (la plateforme demande l'accès au service d'identité, la gestion des données utilisateur par API et les requêtes en continu). Synchroniser une sélection avec filtres ou tout. Mappage des champs Salesforce vers Intercom (champs obligatoires déjà présents, ajout via `+ Salesforce field`). Puis accès : Fin AI Agent (réponses aux clients), Sales Agent (aux prospects), Copilot ; contrôle d'audience par règles (audience existante ou filtres sur champs Salesforce, avec choix Service, Sales ou Copilot).
- Mise à jour : resynchro automatique une fois par jour (nouveaux articles, modifiés, retirés). Mises à jour en temps réel optionnelles : installer le package `Fin for Salesforce: Knowledge`, attribuer le jeu de permissions `Fin Knowledge Admin` à l'utilisateur connecté à Intercom et `Fin Knowledge Events` aux éditeurs d'articles ; les suppressions ne sont pas en temps réel (la synchro quotidienne les traite) ; le temps réel démarre après la première synchro complète.
- La première synchro ne peut pas être arrêtée ; l'e-mail de fin donne le nombre d'articles ; les synchros quotidiennes ne déclenchent pas d'e-mail.
- Programmation de la disponibilité des articles Salesforce comme pour les autres contenus ; pour tout revoir, filtrer par le tag `scheduled-for-agent-availability`.
- Différences : mise en forme légèrement différente (styles de thème non repris) ; lecture seule (aussi par l'API publique) ; langues non prises en charge par Fin non synchronisées (une seule variante d'anglais devient l'anglais par défaut de Fin) ; vidéos seulement via le bouton "Add video" de l'éditeur Salesforce ; les articles publiés mais non visibles dans la base publique sont synchronisés, désactivés pour Fin et activés pour Copilot.
- Citations : disparaissent si le contenu externe n'est pas activé dans l'espace (puis resynchroniser) ; renvoient à des URL internes Salesforce si le mappage des URL publiques est faux.
- Garde-fou : la synchro est bloquée si beaucoup de dossiers ou catégories manquent d'un coup, pour éviter une suppression en masse. Les changements de permissions de l'utilisateur d'intégration changent le contenu disponible.

Sources : 11961921-sync-content-from-salesforce-knowledge

### 14.5 Freshdesk

- `See all > From Freshdesk`, saisir le domaine (sous-domaine, par exemple `company` pour `company.freshdesk.com`) et la clé API (Profile settings, éventuellement un captcha). Conserve la structure (catégories, dossiers, articles), n'importe que les articles publiés (pas les brouillons), prend en charge le multilingue et le filtrage, utilise Freshdesk Solutions API v2.

Sources : 12020512-sync-content-from-freshdesk

### 14.6 Box

- `See all > From Box`, connexion à Box et `Grant Access to Box`, puis choix des dossiers et fichiers. Types pris en charge : docx, pdf, md, txt, html, json, csv.
- Limite : 80 Mo par fichier ; si on synchronise tout le compte Box plutôt que des fichiers ou dossiers choisis, 10 Mo par fichier. Les fichiers trop gros ne sont pas importés et la synchro se termine sans erreur (à vérifier après coup). Si un fichier déjà synchronisé dépasse la limite, la synchro échoue jusqu'à découpage ou retrait.
- Contenu "externe", disponible pour Fin et Copilot par défaut, non modifiable dans Intercom.
- Mises à jour en général sous quelques minutes (temps réel activé automatiquement), synchro quotidienne en secours. Les fichiers à la racine et les dossiers de premier niveau ajoutés après la mise en place passent par la synchro quotidienne. Même résumé "Live updates" sur 7 jours.

Sources : 10749403-sync-content-from-box

### 14.7 GitHub (fichiers Markdown)

- `Knowledge Hub > See all > From GitHub`. Installer l'app GitHub de Fin sur le compte (une organisation peut exiger l'approbation d'un admin), choisir les dépôts, puis le dépôt et le dossier, option de créer ou mettre à jour un fichier `CLAUDE.md` avec instructions de format, puis `Clone and connect`.
- Permissions demandées : Metadata (lecture), Checks (lecture et écriture, pour la vérification du frontmatter), Code (lecture et écriture, obligatoire même si l'option `CLAUDE.md` est ignorée), Pull requests (lecture et écriture), Workflows (lecture et écriture, pour un éventuel auto-merge des pull requests de suggestion de Fin).
- Fonctionnement : synchro initiale de tous les fichiers Markdown, puis application des changements fusionnés dans le dossier synchronisé. Frontmatter facultatif : `title`, `description`, `audience` (everyone, public, all, users, users_only, logged_in ; concerne le Help Center, pas l'audience de Fin), `published` ou `state`, `public_url` (si absent, Fin ne cite pas de source), `service_agent` ou `service`, `copilot`, `sales_agent` ou `sales`. Les clés inconnues sont ignorées. Contrôles de pull request (non bloquants) sur le frontmatter, avec un test nommé "GitSync: Content Validation".
- Limites : articles toujours non listés dans le Help Center (impossible de les mettre en collection ni de les rendre cherchables) ; seulement `.md` (pas `.mdx`) ; désactivés par défaut pour Fin, Copilot et Sales Agent ; synchro à sens unique GitHub vers Fin ; articles créés seulement en anglais.

Sources : 15943800-sync-content-from-github

### 14.8 Amazon S3 (open beta)

- Disponible avec Intercom ou avec un autre outil d'assistance. Sources : un bucket par source, tout région AWS ; il faut le nom du bucket, l'identifiant de compte AWS (12 chiffres), la permission de modifier la politique du bucket, et celle de modifier la politique de clé KMS si une clé gérée par le client est utilisée. Pas de rôle IAM ni de clé d'accès à créer : Fin utilise son propre rôle en lecture seule, aucun identifiant AWS n'est stocké.
- Quatre permissions en lecture seule : `s3:ListBucket`, `s3:GetBucketLocation`, `s3:GetObject`, `s3:GetObjectTagging` (aucune écriture). Fin génère les déclarations de politique, à ajouter à la politique existante (ne pas la remplacer) ; condition `aws:userid` propre à la source. Pour KMS : déclaration `kms:Decrypt` avec condition `kms:ViaService`.
- Étapes : Connect (bucket, compte, préfixe facultatif sans `*`, `?`, `$`, puis Verify, qui exige au moins un fichier non vide), Filters (types : Markdown, PDF, DOCX, HTML, tous cochés par défaut ; "Imports as" : Markdown vers article public (défaut), article interne ou snippet ; PDF et DOCX vers article public, interne, snippet ou document (défaut document) ; HTML vers page web ; la conversion en article ou snippet peut perdre tableaux et images, préférer Document ; filtres de métadonnées : chemin, nom, taille, date de modification, tags), Target (Fin, Copilot, Help Center avec choix du Help Center, audiences), Review (mode : Ongoing sync, tous les jours, ou One-time import ; boutons Sync and publish / Import and publish).
- Temps réel optionnel : topic SNS dans le compte AWS du bucket, modèle CloudFormation à télécharger ou configuration manuelle, puis notification d'événements du bucket (création, suppression, expiration de cycle de vie, tags).
- Gestion : Re-sync (ignore les fichiers inchangés), Edit source, Remove this source (supprime tout le contenu synchronisé, irréversible, sans toucher aux fichiers S3). Non modifiables après coup : bucket, compte, préfixe, mappage des types (après le premier import), Help Center choisi ; les changements d'accès ne s'appliquent qu'au nouveau contenu. Les menus Manage ne sont pas accessibles pendant une synchro.
- Limites : formats `.md`, `.pdf`, `.docx`, `.html`, `.htm` (autres ignorés ; un fichier dont le Content-Type ne correspond pas à l'extension est ignoré) ; taille max PDF et DOCX 100 Mo, HTML 16 Mo, Markdown 5 Mo (texte converti de PDF ou DOCX en article ou snippet : 5 Mo) ; 100 000 fichiers par source ; plusieurs sources sur un même bucket dans un espace sans chevauchement de préfixes ; un bucket ne peut appartenir qu'à un seul espace de travail ; chiffrement pris en charge : SSE-S3 ou clé KMS gérée par le client (pas la clé AWS gérée aws/s3) ; 10 niveaux de dossiers copiés ; les articles publics prennent la langue du Help Center choisi et ne sont pas mis en collection ; le contenu est stocké dans la région de l'espace de travail.

Sources : 18334084-sync-content-from-amazon-s3

## 15. Help Center : principes

Le Help Center est la base publique : articles regroupés en collections, consultables par les clients 24 heures sur 24, partageables par les teammates dans l'Inbox et les messages sortants, et exploités par Fin et Copilot. Il est intégré au Messenger (recherche et lecture d'articles sans quitter l'application, option d'obliger la recherche avant de démarrer une conversation).

- Un article n'est visible dans le Help Center que s'il est dans une collection, publié, et que le Help Center est Live. Un Help Center sans article publié est inactif et renvoie "Not found".
- On ne peut pas rendre le Help Center lui-même privé : même si tous les articles sont restreints, les clients accèdent au site mais ne voient aucun article avant de se connecter.
- On ne peut pas intégrer le Help Center dans son propre site (accès réservé à Intercom). Les données des articles sont récupérables via l'API REST. Pas de HTML, CSS, formulaire, iframe ou JavaScript personnalisés dans le Help Center ou les articles (les iframes ne servent qu'aux vidéos prises en charge via l'API).
- Depuis une page d'article, le lanceur standard du Messenger peut apparaître et permettre de parler à Fin (si Fin est activé pour l'audience) ; il ne peut pas être inséré dans le corps de l'article ni déclenché par du code. Les réglages de visibilité du lanceur s'appliquent aussi au Help Center (ajouter la condition "Current page URL contains" suivi du domaine du Help Center si nécessaire).
- Mise en route : personnaliser, choisir la langue, éventuellement un domaine personnalisé, écrire des articles, créer des collections, mettre le Help Center Live (`Settings > Help Center`, menu en haut).
- Redirections, favicon, images : voir sections suivantes.

Sources : 56640-help-center-explained, 1970126-set-up-your-help-center, 56644-customize-your-help-center, 8827044-public-articles-faqs

## 16. Collections

- Création : `Settings > Help Center > New > Collection` (nom, icône ou icône personnalisée en JPEG, PNG ou SVG ; le SVG est rendu en une couleur ; 48 x 48 pixels recommandés ; description courte). Sous-collections via les trois points. Glisser-déposer pour réordonner. Icônes seulement pour les collections de premier niveau.
- Limites : trois niveaux de collections au maximum ; 500 articles par collection au maximum ; un article ne peut être que dans une collection dans l'éditeur (via l'API version 2.16 ou plus, on peut envoyer plusieurs identifiants dans `parent_ids`) ; une sous-collection reste en bas, jamais au-dessus des articles de la collection parente. Le changement de collection met à jour l'URL de l'article, les anciens liens redirigent.
- Contradiction sur l'API : la page des collections dit que plusieurs collections sont possibles via l'API (version 2.16 ou plus, `parent_ids`) ; la page du multi Help Center dit qu'il est impossible d'ajouter un article à plusieurs collections par l'API et propose de contourner via l'éditeur. La plus récente semble être celle de la version 2.16, à vérifier.
- Retirer un article (Remove) ne le supprime pas : il devient unlisted. Supprimer une collection est définitif (non récupérable) mais ne supprime pas les articles, qui restent dans Knowledge. Supprimer un Help Center est aussi définitif ; les articles restent dans Knowledge, la configuration est perdue.
- Une collection vide ou ne contenant que des brouillons n'apparaît pas aux clients. Un client peut ne pas voir une collection si aucun article ne correspond à son audience.
- L'audience ne se règle pas au niveau de la collection (pas prévu à court terme), seulement par article.
- Le Messenger montre trois niveaux de collections (web et mobile iOS et Android ; pas React Native ni Cordova), avec nombre d'articles, jusqu'à trois auteurs, sous-collections.
- API publique : lister, créer, lire, mettre à jour, supprimer une collection ; les anciens endpoints Section sont dépréciés ; champ `parent_id` (null pour le premier niveau) ; le champ `type` a été retiré.
- Renommer : cliquer sur le nom dans les réglages ; pour les autres langues, modifier `translated_content_object` par l'API.
- Conseils d'organisation : par zone produit, par tâche client, par question, par séquence d'étapes (installation puis configuration) ; ordre des articles : les plus importants d'abord, ou l'ordre logique d'un parcours.

Sources : 56647-create-collections-in-your-help-center, 7234211-optimize-your-help-center-collections, 56648-optimize-your-help-center-article-order, 1970126-set-up-your-help-center

## 17. Plusieurs Help Centers (multimarque)

- Réservé au plan Expert (ou à l'ancien plan Scale) : jusqu'à 100 Help Centers par espace de travail. Création : `Settings > Help Center > All Help Centers > + New Help Center` (nom unique, URL par défaut). Le premier est le Help Center par défaut, qu'on ne peut ni changer ni supprimer. On ne peut pas copier réglages ni style d'un Help Center à un autre.
- Chaque collection n'appartient qu'à un Help Center ; un article peut appartenir à plusieurs Help Centers (une seule collection par Help Center) ; un lien interne d'article s'affiche dans le Help Center visité. Chaque Help Center a sa propre URL pour un article. Les articles unlisted utilisent le style et le domaine du Help Center par défaut.
- Liaison aux marques : `Messenger styles` liés à un Help Center (pour l'espace Help et l'app de recherche d'articles) ; pour appliquer un style à un Help Center de marque, saisir son URL complète dans `Settings > Messenger > Web > Appearance > Styles > URLs` (le domaine principal seul affiche le style du Help Center par défaut).
- Fin : sa connaissance dépend des audiences de Fin (contenu, guidance, data connectors, tasks, workflows), pas du Help Center de la marque (qui n'affecte que ce que le client peut parcourir dans le Messenger). Le réglage "Additional Help Centers for Copilot and Fin AI Agent" (`Settings > Workspace > Brands`) permet à une marque de s'appuyer sur plusieurs Help Centers. Cela vaut pour Messenger et e-mail.
- Suppression d'un Help Center autre que le premier : impossible s'il est par défaut, lié comme principal à une marque, ou affecté comme Help Center supplémentaire de Copilot et de Fin. Définitive, articles conservés.
- Pas de migration facile d'articles d'un Help Center à un autre (entre espaces : via l'API REST ; dans le même espace, déplacement direct possible). Rapports filtrables par Help Center ; les statistiques des articles unlisted vont au Help Center par défaut.
- Rétrogradation : tous les Help Centers sauf le premier sont suspendus, les styles de Messenger repointent vers le Help Center et la marque par défaut, et un nouveau passage au plan supérieur ne restaure pas les liaisons.
- API : `List All Help Centers` et `Retrieve a Help Center` (nouveaux), création de collection avec identifiant du Help Center. L'identifiant du Help Center se lit dans l'URL des réglages après `helpcenter/`.

Sources : 8170953-create-and-manage-multiple-help-centers, 56647-create-collections-in-your-help-center, 8827044-public-articles-faqs

## 18. Langues du Help Center et traductions

- Plan : plusieurs langues exigent le plan Advanced ou supérieur et un accès administrateur. Le plan Essential est limité à l'anglais par défaut (impossible d'ajouter une langue ou de passer à une autre langue par défaut, par exemple l'espagnol).
- Réglage : `Settings > Help Center > Configure & Style > General > Supported languages` ; choisir la langue par défaut (celle des articles existants), `+ Add language`, puis `Styling > Header` pour le titre de page et le texte d'en-tête de chaque langue (erreur "Make sure that you fill in the title for all languages" tant qu'un titre manque). Un seul logo pour toutes les langues.
- Les articles ne sont jamais traduits automatiquement : on fournit les noms de collections et le contenu des articles pour chaque langue. Le Help Center choisit la langue d'après le navigateur ; le visiteur peut changer à la main. Un visiteur dans une langue ne voit que les articles traduits (et peut passer à la langue par défaut). Si quelqu'un ouvre directement une URL dans une langue non prise en charge, il voit un Help Center vide (pas de repli sur la langue par défaut) : n'ajouter que les langues pour lesquelles du contenu est publié.
- 64 langues pour Articles (arabe, bengali, bosniaque, portugais brésilien, bulgare, français canadien, catalan, croate, tchèque, danois, néerlandais et néerlandais (Belgique), anglais et ses variantes (Australie, Canada, Hong Kong, Inde, Irlande, Malaisie, Nouvelle-Zélande, Singapour, Afrique du Sud, Royaume-Uni, États-Unis), estonien, filipino, finnois, français, français (Belgique), français (Suisse), allemand, allemand (Autriche), allemand (formel), grec, hébreu, hindi, hongrois, indonésien, italien, japonais, coréen, letton, lituanien, malais, mongol, norvégien, persan, polonais, portugais, roumain, russe, serbe, chinois simplifié, slovène, espagnol, espagnol (États-Unis), swahili, suédois, thaï, chinois traditionnel, turc, ukrainien, ouzbek, vietnamien). Les variantes régionales d'anglais, de français et d'allemand peuvent être ajoutées comme langues de Fin et du Help Center, mais pas comme langues de l'espace de travail ni de traduction IA de l'Inbox (utiliser la langue de base pour ces réglages). Passer d'une variante à une autre exige une traduction manuelle ; pas d'action en lot pour changer la langue d'un article public.
- Migration d'une langue générique vers des variantes (par exemple English vers EN-US et EN-GB) : ajouter les variantes, copier le contenu, mettre la variante principale par défaut, retirer la langue générique à la fin.
- Écritures de droite à gauche (arabe, hébreu, persan) gérées automatiquement à la publication (l'éditeur reste de gauche à droite).
- Collections : il faut une traduction du nom, sinon elle n'apparaît pas sur l'accueil (statut "Needs a title") ; il faut au moins un article traduit dans la collection ; sans traduction d'une sous-collection, celle-ci n'apparaît pas mais ses articles traduits oui. L'ordre est commun à toutes les langues.
- Articles : sélecteur de langue en haut de l'éditeur ; chaque version est publiée séparément (non publiée, elle reste un brouillon) ; la traduction rejoint automatiquement la même collection et est disponible pour Fin et Copilot (réglable via le bouton de disponibilité et l'audience). Statut visuel : vert = publié, vide = manquant ou non publié ; la liste Content affiche une étiquette de langue et une colonne Language filtrable ; un tiret signale des états différents selon les langues. Dans l'Inbox et l'Article Inserter, on choisit la version à envoyer.
- La langue par défaut change l'interface du Help Center (invite de recherche, compteur d'articles, réactions, mention de pied de page), pas celle du Messenger (réglage séparé). Le sélecteur de langue ne peut pas être retiré, même avec une seule langue. Une langue ne peut être supprimée dans le Help Center si le réglage des langues du Messenger est sur "All".
- Recherche multilingue : certaines langues bénéficient d'un support de recherche localisé complet, d'autres peuvent donner des résultats inattendus.
- Contenu dynamique : variantes par langue et par marque (voir section 8).

Sources : 3107388-support-multiple-languages-in-your-help-center, 3107405-add-translations-to-public-articles, 56655-optimize-your-help-center-search, 8827044-public-articles-faqs

## 19. Visibilité, audience et domaine personnalisé

Articles non listés ou privés : publier en unlisted (adresse directe, pas de recherche ni d'indexation). Pour restreindre :
- prérequis de l'audience dans le Help Center : domaine personnalisé et transfert de cookies (cookie forwarding) pour distinguer utilisateur connecté, lead, visiteur ; Messenger installé pour les utilisateurs connectés ; lien de connexion dans `Privacy` ; attributs de données personnalisés (facultatifs). Sans lien de connexion, aucune redirection vers la connexion.
- Règles : choisir Leads, Users, Visitors (ou une combinaison), puis des filtres (par exemple Plan est Pro, User Type est Admin, Country est, segment enregistré dans Contacts). Un article restreint n'est pas indexé, n'apparaît pas hors audience (y compris dans le Messenger), montre aux teammates un avertissement "Restricted" à l'insertion, et ne peut pas être envoyé dans l'Inbox à un client hors audience. Astuce : filtrer sur l'adresse e-mail ou l'entreprise pour des documents réservés à l'équipe.
- Test : créer un compte de test correspondant aux conditions, ou utiliser `Test as specific user` (sans rapports).
- Si le réglage "Secure cookies" du Messenger est actif et que le domaine personnalisé est en HTTP, les cookies de session ne sont pas lus : les utilisateurs connectés sont traités comme des visiteurs et ne voient pas les articles pour Users. Passer en HTTPS.
- Sur le domaine par défaut `intercom.help`, la session du Messenger ne passe pas (domaine différent de l'application) : l'utilisateur connecté y apparaît comme visiteur ou lead. Il faut un domaine personnalisé dont le domaine d'organisation correspond à celui de l'application (par exemple docs.exemple.com pour app.exemple.com).

Domaine personnalisé (`Settings > Help Center > Configure & style > General > Domains`) :
- Sous-domaine ou sous-chemin pris en charge (un seul sous-chemin par domaine). Un seul domaine actif par Help Center, un nouveau remplace l'ancien ; pas de domaines multiples (rediriger au niveau CDN ou DNS). Les liens `intercom.help` existants redirigent vers le domaine personnalisé en gardant la langue (les pages de collection peuvent encore se charger sur le domaine par défaut).
- Enregistrement CNAME chez le fournisseur DNS (la propagation prend jusqu'à 72 heures). Cible selon le mode et la région : HTTPS (Quick Setup) : `us.intercomhelpcenter.com`, `eu.intercomhelpcenter.com` ou `au.intercomhelpcenter.com` ; HTTPS (Manual Setup) ou HTTP : `custom.intercom.help`, `custom.eu.intercom.help` ou `custom.au.intercom.help`. Région de l'espace de travail : adresse `app.intercom.com` (États-Unis), `app.eu.intercom.com` (Europe), `app.au.intercom.com` (Australie).
- Il faut aussi choisir dans Intercom le protocole de sécurité correspondant au CNAME, sinon le domaine n'est pas validé et Cloudflare peut afficher l'erreur 1014. HTTPS (Quick Setup) n'est pas disponible par défaut : seul le support d'Intercom peut l'activer (demande par le Messenger). Intercom fournit alors le certificat SSL ; ne pas ajouter d'autres certificats chez le fournisseur de domaine.
- Dépannage : erreurs SSL (`ERR_SSL_VERSION_OR_CIPHER_MISMATCH` : DNS pas encore propagé, certificats en conflit ; astuce : basculer le protocole sur HTTP, enregistrer, puis revenir à Quick Setup, tester en navigation privée ; `SSL_ERROR_NO_CYPHER_OVERLAP` : navigateur trop ancien) ; Cloudflare : nuage orange avec SSL en Flexible ou Full (pas Full Strict) selon la page de dépannage, mais pour l'erreur 1014 mettre le CNAME en DNS seul (nuage gris), et sur un plan Enterprise désactiver Zone Hold ; Cloudflare proxy actif casse le SSL du "link branding" (réparation par règle d'origine, réservée à Enterprise) ; l'état "Pending" prolongé (CNAME mal formé, A au lieu de CNAME, propagation) ; erreur 502 sur `/robots.txt` avec nginx (augmenter `proxy-buffer-size` à 8k) ; "Not found" sans article publié ; après réactivation ou impayé, vérifier le domaine, ou le retirer temporairement.
- Contradiction : la page de dépannage dit de régler Cloudflare sur le nuage orange (proxy) avec SSL Flexible ou Full pour le mode manuel, alors que la section sur l'erreur 1014 de la même page dit de mettre le CNAME en DNS seul (nuage gris). Suivre le mode : manuel avec proxy orange, Quick Setup en DNS seul.
- Exemple fourni pour CloudFront (origine `custom.intercom.help`, redirection HTTP vers HTTPS) puis alias Route 53.
- Le SSL du "link branding" n'est pas géré par Intercom (à régler chez le fournisseur de domaine).

Redirections (`Settings > Help Center > Configure & style > Domains > Manage redirects`) : 301 vers des articles ou collections existants du même domaine ; "Redirect from" doit être l'URL complète avec le domaine ; plusieurs URL peuvent pointer vers le même article ; création en lot via l'API (endpoint de création de redirection, version 2.16) ; pas de redirection pour un article supprimé (utiliser le niveau domaine) ; les navigateurs mettent en cache les 301 (tester en navigation privée) ; une redirection ne fonctionne qu'au sein d'un espace de travail (transfert de domaine entre espaces possible : reconstruire dans le nouvel espace, déconnecter le domaine de l'ancien, le connecter au nouveau, recréer les redirections ; les redirections croisées entre deux espaces actifs sont refusées) ; Intercom ne migre pas d'un domaine client vers un autre : faire des 301 au niveau DNS ou CDN. Le domaine peut se changer sans casser les liens.

Indexation par les moteurs : avec un domaine personnalisé, on peut désactiver l'apparition dans les résultats (`Privacy`, "Allow your Help Center to appear in search results"). L'erreur "SEO indexing is not enabled for new workspaces" signifie que l'espace doit avoir plus de 30 jours (sinon vérifier HTTPS puis contacter le support). Un sitemap n'est pas nécessaire ; on ne peut pas téléverser un `robots.txt` personnalisé ni ajouter de balises meta SEO personnalisées ; la meta description vient du champ description de l'article ; les pages portent des balises canoniques et OpenGraph. Les synchros Zendesk actives coupent l'indexation du Help Center d'Intercom.

Bannière de consentement aux cookies : domaine personnalisé obligatoire ; scripts autorisés seulement pour le consentement (CMP) ; le script est injecté manuellement par le support d'Intercom (pas en libre-service) ; s'il est fourni, il remplace le Messenger et Google Analytics du Help Center (à y inclure soi-même) ; OneTrust s'intègre en natif (bouton de paramètres cookies d'identifiant `ot-sdk-btn`), les autres (Usercentrics, Cookiebot, CookieYes) demandent du code pour connecter ce bouton ; liste des domaines à ajouter à la CSP ; plusieurs balises script possibles, sans créer d'éléments script dynamiques (le nonce n'est pas hérité) ; GTM : le corps `noscript` peut être injecté séparément, pas le script principal ; vérifier que les cookies ne sont posés qu'après consentement.

Google Analytics : ID de suivi ou ID de mesure GA4 dans `Configure & style > Analytics` ; données quelques heures après, aucune donnée antérieure. Le rapport Articles d'Intercom montre moins de vues que GA4 : Intercom ne recompte une vue du même utilisateur sur un même article qu'après 30 minutes.

Sources : 2982784-control-who-can-see-your-public-articles, 1039696-set-up-a-custom-domain-for-your-help-center, 7301427-troubleshooting-custom-domain-set-up-and-https-ssl, 8491098-manage-article-redirects-from-another-help-center, 5145271-prevent-search-engines-indexing-your-help-center, 12009774-add-a-cookie-consent-banner-to-your-help-center, 1346547-integrate-google-analytics-with-your-help-center, 8827044-public-articles-faqs

## 20. Personnalisation du Help Center

Chemin : `Settings > Help Center > [le Help Center] > Configure & style` (onglets General et Styling). Il faut l'accès aux réglages du Help Center. Le bouton `Save and set live` est nécessaire, rien ne s'enregistre tout seul. Aperçu pour accueil, collections, articles en mobile, tablette, ordinateur.

Général : nom interne du Help Center (clic sur le nom en haut à gauche), langue par défaut, domaines, Google Analytics, confidentialité (lien de connexion, indexation), images : favicon (ratio 1:1, 150 Ko maximum, 588 x 588 pixels maximum) et image de partage social (1200 x 630, 2 Mo maximum). Le titre de l'onglet de la page d'accueil porte un préfixe généré par le système, non modifiable.

Style :
- Import de la marque : saisir l'URL du site (domaine de premier niveau) pour appliquer logo et couleurs.
- Éléments partagés : couleur de fond du corps, couleur d'action, style de conception (Card ou Floating), rayon des coins, polices (15 polices Google préchargées : Bitter, Inter, Lato, Lora, Montserrat, Open Sans, Oswald, Playfair Display, Poppins, Noto Sans, Noto Serif, Raleway, Roboto, Roboto Mono, Roboto Slab ; Proxima Nova retirée en juin 2023), police principale (titres) et secondaire (corps), afficher ou masquer les auteurs. Police personnalisée : formats TTF, OTF, EOT, WOFF, WOFF2, téléverser Regular, Medium, Semi Bold, Bold et italiques (ou une police variable, plus un fichier variable italique) ; même nom de famille pour tous les fichiers, bon poids et bon style pour chaque fichier ; pas de suppression en lot ; l'italique ne s'applique qu'au corps d'article ; le texte des articles ne peut pas être coloré (utiliser des callouts colorés). La police du Help Center ne s'applique pas au Messenger.
- En-tête : logo (ratio 5:1, 1 Mo maximum, 720 pixels maximum ; remplace le titre de page), titre de page, jusqu'à 3 liens (ouverts dans un nouvel onglet).
- Bloc hero : message de bienvenue avec attributs utilisateur et valeur de secours (par exemple "there" pour Hi there ; ne peut pas être vide), arrière-plan, couleur du texte, image hero (ratio 5:2, 2 Mo maximum, 3000 pixels maximum ; hauteur minimale 245 et maximale 600 pixels ; tailles Small 245 px (6:1), Medium 360 px (4:1), Large 480 px (3:1)), barre de recherche (trois tailles, alignement, rayon de 0 à 30 px ; la longueur ne s'applique qu'à l'accueil).
- Mise en page et sections : colonnes 1, 2 ou 3 ; cartes de collections Classic, Visual ou Compact (Compact exige le plan Expert) ; icônes, images ou texte ; section Articles (jusqu'à 12 articles publiés, dans la langue choisie) ; section Content (carte ou plein écran avec titre, description, bouton) ; Customer portal (si les tickets Intercom sont utilisés : les organisations clientes voient leurs tickets ouverts et résolus) ; ordre par glisser-déposer. Les collections doivent avoir des articles publiés dans toutes les langues du Help Center pour apparaître dans ces réglages.
- Page de collection : afficher ou masquer les descriptions. Page d'article : table des matières (H1 et H2), articles associés (jusqu'à 5).
- Pied de page : trois modèles (simple, sans colonnes ; classic, 4 colonnes ; multi-level, 6 colonnes) ; logo indépendant de l'en-tête ; texte ; jusqu'à 16 liens sociaux (Spotify, Instagram, LinkedIn, Twitter/X, Tumblr, Facebook, Twitch, TikTok, Telegram, Reddit, Discord, Pinterest, YouTube, GitHub, VK, Dribbble) ; liens de pied de page (jusqu'à 8 par colonne, une colonne sans lien est supprimée, localisables par langue, indépendants des liens d'en-tête) ; bloc de contenu personnalisé (texte, images, liens ; masqué sans être supprimé) ; message d'attribution "Powered by Intercom" (réglage d'espace partagé avec les e-mails sortants et le Messenger, absent de certains plans). Le lien "Report Content" est obligatoire (règlement européen sur les services numériques) et ne peut pas être retiré.
- Nouveau design (opt-in, "Modern") : disponible pour tous, désactivé par défaut pour les espaces existants, activable par Help Center (`Configure & Style > Styling > Templates > Modern`, puis `Save and set live`), retour possible vers Classic à tout moment. Il apporte navigation latérale persistante, fil d'Ariane, table des matières, recherche rapide `Cmd-K` ou `Ctrl-K`, navigation sans rechargement, jusqu'à 3 liens d'en-tête. La marque est reprise, mais en-tête fade, alignements et hauteur personnalisée sont désactivés ; la ligne de description du hero est supprimée de façon irréversible. Boutons "Show related articles" (jusqu'à 5) et "Copy for LLM" (copie de l'article en Markdown ou envoi à un assistant IA, activé par défaut). Restent en Classic : Messenger et Help Center intégré, SDK mobile, vues de contenu seul, Academy. Recherche limitée à environ 10 résultats, sans pagination, sans correction orthographique, expressions entre guillemets au niveau basique.

Autres limites de contenu : une page ne gère pas les formulaires, iframes ou HTML personnalisé ; pas de notes internes sur les articles ; pas d'export des articles par l'interface (API uniquement, par article).

Sources : 56644-customize-your-help-center, 8486727-customize-help-center-footer, 8429204-using-custom-fonts-in-the-help-center, 15933801-switch-to-the-new-help-center-design, 8827044-public-articles-faqs

## 21. Éditeur et mise en forme des articles

- Mise en forme : sélection du texte pour titres, gras, italique, code en ligne, liens, alignement. Lien vers un autre article via la recherche (redirection automatique si le titre ou le domaine changent). Les titres H1, H2, H3, H4 sont offerts dans l'éditeur ; le titre de l'article est une balise H1 générée et non modifiable (utiliser H2 et H3 dans le corps, ou un H1 interne pour l'accessibilité).
- Barre d'outils du bas : image ou GIF (PNG, JPEG, SVG, GIF ; 104 Mo maximum ; largeur maximale 650 pixels ; texte alt, lien, alignement, habillage ; éviter de copier des images d'un autre espace de travail, qui disparaîtraient si cet espace devient inactif ; image manquante après publication : dépublier puis republier, vider le cache) ; vidéo (YouTube, Vimeo, Wistia, Loom, JW Player, Microsoft Stream, Brightcove, Synthesia, Zight, Zoom Clips, et démos Supademo, Clueso, Arcade, Supercut, Tella, Storylane, Navattic ; Zoom Clips seulement et avec "allow embedding" actif ; Zight, Navattic et Zoom Clips ne jouent que dans le Help Center et les articles ouverts dans le Messenger) ; tableaux (3 x 3 par défaut, lignes et colonnes ajustables, 6 couleurs de fond, pas dans une section repliable ni un callout, pas imbriqués) ; séparateur ; bouton (texte et lien ; un bouton est un lien stylé, il n'exécute pas de JavaScript ; pour ouvrir le Messenger, lier à une page de l'application où Intercom est installé et appeler `Intercom('show')`) ; callout coloré ; bloc de code (trois accents graves ; code inactif ; rendu enrichi dans le Messenger classique et le SDK Android) ; listes à puces ou numérotées, imbriquées par tabulation ; section repliable (contenant texte, image, vidéo, bouton, séparateur, callout, code, listes, section repliable imbriquée) ; fichiers joints (PDF, CSV, JPEG, PNG, MP4) en fin d'article.
- Liens d'ancre : survol d'un titre H1 à H4, bouton "Copy anchor link" ; le lien persiste si on change le texte, vaut pour toutes les langues, mais change si on copie le titre ailleurs ; ne fonctionne que si le Help Center est Live et l'article publié ; envoi dans l'Inbox "From the start" ou à un titre précis ; les SDK mobiles récents gèrent les ancres mais pas la table des matières. La table des matières (H1 et H2) s'active dans `Styling > Article page` ; un titre dans un callout n'y apparaît pas ; pour ne pas avoir de table des matières sur un article, n'y mettre que des H3 ou H4.
- API Articles : le corps se compose de balises HTML limitées : `p`, `br`, titres (seuls H1 et H2 sont conservés, H3 à H6 sont convertis ; inclure un H1 dans le corps pour garder des niveaux plus bas), `img` (URL complète et publique ; PNG, JPEG, SVG, GIF), `a` (tous les liens s'ouvrent dans un nouvel onglet ; classe `intercom-h2b-button` pour un bouton), `ul`, `ol`, `li`, `iframe` (YouTube, Wistia, Vimeo, Loom, Vidyard, StreamIO, avec l'URL d'intégration, sinon la requête échoue), `pre`, `code`, `b`, `strong` (converti en b), `i`, `em` (converti en i), `table` (au moins une ligne et une cellule ; pas imbriquée ; `thead`, `tfoot`, `tbody` traités comme des lignes ; le style de cellule de l'éditeur n'est pas conservé par PUT ou POST), `hr`. Alignement centré avec la classe `intercom-align-center` (div autorisées uniquement autour d'une image ou d'un bouton). Les autres balises (`div`, `span`, `head`, `html`, `footer`, `meta`) sont remplacées par `p` ; `form`, `input`, `textarea`, `script` et leur contenu sont supprimés. L'export de contenu se fait par l'API, article par article.

Sources : 56978-format-an-article, 4792459-link-directly-to-headings-within-public-articles, 4103903-formatting-and-exporting-your-public-articles-with-the-articles-api

## 22. Recherche, réactions et amélioration des articles

- Recherche du Help Center : fondée sur le nombre d'occurrences d'un terme dans le titre, la description et le corps, pondérés dans cet ordre (titre le plus fort). Toujours 10 résultats les plus pertinents. Actions : mettre les mots des clients dans ces trois emplacements, créer un article par sujet cherché sans résultat, répondre aux limitations produit par une FAQ avec une alternative. Un lien de recherche peut se construire avec `https://docs.intercom.com/#search_query=%s` (terme encodé).
- Réactions : visages heureux, neutre, déçu à la fin d'un article du Help Center. Une réaction négative dans le Help Center ouvre une conversation avec une réponse automatique ; dans le Messenger, un bouton "Send us a message" apparaît à la place. Pour couper ces conversations : `Settings > Channels > Messenger > General > Control inbound volume`, interrupteur "Let visitors/users start a conversation after a reaction in Help articles". Intercom ajoute à la fiche du contact l'attribut `article_id` (dernier article réagi) et un événement par réaction, filtrables dans Contacts (les filtres n'existent que s'il y a des réactions). Pour un Workflow déclenché par "customer sends first message" après une réaction négative, ajouter la règle "reacted with X to article last occurred less than 1 days ago", et garder le réglage ci-dessus actif.
- Événements d'articles suivis : Article Content View, Click, Reaction, Reply, Educate Search Event.
- Articles associés (Related Articles) : jusqu'à 5 articles, seulement des articles totalement publics, publiés et en collection, sans ciblage d'audience ; score de similarité sur titre, description et corps, recalculé à chaque mise à jour du Help Center ; pas de choix manuel ; actifs sur le Help Center et le Messenger web, pas sur le SDK mobile (dont React Native) ; exclusion d'un article via "Article suggestions" dans Details ; réglage global dans `Styling > Article page`.
- Suggestions d'articles dans le Messenger : carte Article search dans `Settings > Channels > Messenger > Widget > Customize Home with apps` ; jusqu'à 4 articles suggérés par apprentissage automatique, attributs de données personnalisés et URLs visitées ; règles d'audience de la carte ; exclusion d'articles ; l'espace Help (Help Space) doit être activé dans Messenger > Layout & Spaces ; on peut obliger à chercher avant de démarrer une conversation (`Control inbound volume`), mais un visiteur doit d'abord correspondre aux règles de la carte, sinon il ne peut ni chercher ni écrire ; les messages proactifs et les Workflows envoyés d'office démarrent une conversation sans passer par la recherche. Sans langue prise en charge, la langue par défaut du Help Center s'affiche.
- Article Inserter : app pour insérer un article dans des messages de chat ou de post (non disponible dans les e-mails), dans les Workflows (étape "Send an app"), sur l'accueil du Messenger (`Settings > Channels > Messenger > Web > Customise Home with apps`), avec règles d'audience, choix de la langue, de la marque et du Help Center.
- Amélioration par les données : rapport Articles, section Article engagement (tri par réactions négatives), conversations déclenchées par un article, colonne "Last updated" (revoir ce qui a plus de 6 mois), suivi 1 à 2 semaines après publication d'un nouvel article, repérer les tendances et la structure (placer la réponse récurrente en haut).
- Rédaction (guides de style) : écrire pour l'objectif du client et non la fonction, ton direct et empathique, mots des clients (titre, description, texte de lien), paragraphes courts, listes, tableaux, publier puis itérer. Types d'articles : démarrage, bonnes pratiques, guides pratiques, FAQ, dépannage.

Sources : 56655-optimize-your-help-center-search, 56651-get-quick-article-feedback-with-reactions, 7949307-enable-related-articles-in-your-help-center, 5905256-enable-public-article-suggestions-in-the-messenger, 2157434-article-inserter-app, 56654-use-conversation-data-to-improve-articles, 56645-how-to-write-great-help-articles, 8916416-create-different-types-of-articles-in-your-help-center, 8827044-public-articles-faqs

## Pour MEGGA

Ce qui sert directement, dans ce lot :

1. Une base de connaissances publique pour support@megga.ai. Le Help Center est la base à lire par les clients et par Fin. Un article public activé pour Fin (Service agent) et publié dans une collection alimente les réponses de Fin, avec lien source cité. La documentation conseille de créer et maintenir le contenu directement dans Intercom (articles et snippets pris en compte presque aussitôt) plutôt que de synchroniser un site externe, qui n'est relu que chaque semaine (ou tous les 14 jours pour un gros site, avec pause si Fin n'utilise plus la source).

2. Ce qu'il faut garder hors de la portée de Fin. Les articles internes sont désactivés pour Fin par défaut et seuls Copilot et les teammates les voient. Les snippets et les documents sont privés (le client voit seulement la mention de sources publiques et privées), mais un snippet nouvellement enregistré est activé d'office pour Fin : à vérifier avant d'y écrire quoi que ce soit de sensible. Fin peut répéter le titre d'un article interne : ne jamais y mettre de nom d'équipe ni de structure interne, et ne jamais y mettre de données d'un titulaire (ni nom, ni adresse, ni identifiant de support `MG-XXXX-XXXX` réel) puisque la documentation avertit que Fin peut redire à plusieurs clients ce qui figure dans un snippet. Cela rejoint la règle de MEGGA : l'équipe ne lit pas le contenu des agents des titulaires, donc aucun contenu de ce genre ne doit être copié dans Knowledge, les macros ou l'historique de conversations proposé à Copilot (l'historique de conversations ouvert à Copilot reprend 4 mois de conversations Messenger et tickets d'un teammate choisi).

3. Contenu à écrire pour la facturation, sans promettre ce que MEGGA ne décide pas ici. Le cadre en 14 facteurs impose des chiffres exacts, des limites écrites à côté de la valeur qu'elles bornent, et un contexte autonome par section. Pour MEGGA : durées de l'essai de 14 jours, ce que couvrent Plus, Pro et Ultra, crédits, plafond d'usage, pause en cas d'impayé, délais de remboursement, devises (francs suisses et euros) doivent être écrits en chiffres exacts, sans "bientôt" ni "quelques jours" ; les montants et conditions relèvent de MEGGA, pas d'Intercom. Une information datée ou temporaire (incident, bug en cours) convient à un snippet, programmable avec une date de début et de fin (la tâche de fond tourne environ une fois par heure, donc pas à la minute).

4. Audience et connexion. Cibler les clients par plan (Plus, Pro, Ultra) ou par pays suppose un domaine personnalisé avec transfert de cookies, le Messenger installé pour les utilisateurs connectés et un lien de connexion : c'est un chantier technique (CNAME, HTTPS en Quick Setup activé par le support d'Intercom, région de l'espace de travail). Sans cela, tout article d'un Help Center reste visible à tous ou cherchable par lien direct. L'audience du Help Center et celle de Fin sont indépendantes ; Fin n'utilise un article que si le client remplit les deux. Le domaine par défaut `intercom.help` ne transmet pas la session de connexion de app.megga.ai.

5. Langues. Le Help Center multilingue exige le plan Advanced ou plus et la traduction à la main de chaque article, de chaque nom de collection et du titre de page par langue (pas de traduction automatique). Français, allemand, italien, anglais, ainsi que les variantes (français (Suisse), allemand (Autriche), anglais (Royaume-Uni)) existent parmi les 64 langues. Une URL dans une langue sans contenu affiche un Help Center vide. Le contenu dynamique (open beta, Suite seulement selon une page) permettrait d'écrire une seule fois des valeurs variables par langue, mais il n'est pas garanti dans l'espace de MEGGA.

6. Données et hébergement. Le contenu synchronisé et téléversé est stocké dans la région de l'espace de travail (pour Amazon S3, la documentation dit que Fin stocke le contenu dans la région de l'espace de travail ; la région d'hébergement est visible dans l'adresse `app.intercom.com`, `app.eu.intercom.com` ou `app.au.intercom.com`). Un contenu supprimé disparaît des systèmes d'Intercom à la fin de la prochaine ingestion ; un article public supprimé ne se restaure pas soi-même (support, courte période) ; les dossiers supprimés emportent leur contenu sans retour. Les données privées d'un titulaire ne doivent pas passer par un connecteur de synchronisation. L'option de données privées pour Copilot par API (`content_import_sources`, `external_pages`) existe mais reste à considérer sous l'angle nLPD et RGPD.

7. Sources externes possibles. Le site megga.ai pourrait être synchronisé en page web (public, crawler sans identifiant dédié, IP statiques sur demande), avec les limites de 4 000 pages par source et de 100 domaines. Un dépôt GitHub de fichiers Markdown peut aussi alimenter Fin (articles toujours non listés, désactivés par défaut, anglais seulement à la création, `.md` seulement) : cela permettrait d'écrire la documentation de support dans un dépôt. Les autres connecteurs (Salesforce, Freshdesk, Box, Amazon S3, Confluence, Guru, Notion, Zendesk) ne concernent MEGGA que s'il utilise déjà ces outils.

8. Risque d'abonnement : si l'abonnement Intercom change (plan, impayé, fin d'essai, résiliation), le Help Center peut être désactivé, et Fin ne peut plus utiliser les articles publics tant qu'il n'est pas remis Live. La mise en place doit prévoir une vérification périodique que le Help Center est Live.

9. Coûts et plans : la documentation du lot ne donne aucun prix. Les fonctions liées à un plan ou à une option sont : Help Center multimarque (Expert ou Scale legacy), plusieurs langues (Advanced ou plus), cartes de collections Compact (Expert), contenu dynamique (Suite selon la page de présentation, open beta), Operator pour auditer et réécrire le contenu (option Pro), Amazon S3 (open beta). Aucun prix de ce lot à revérifier.

10. Pièges à retenir pour un agent de support : un article publié en unlisted est tout de même utilisé par Fin et Copilot (sans lien cité) ; un contenu synchronisé n'est pas modifiable dans Intercom ; une modification d'article déjà publié ne part pas sans Publish to Fin Main (pas d'enregistrement automatique pour un article public) ; les changements programmés ou en lot peuvent mettre jusqu'à une heure ou plusieurs minutes ; les résultats de recherche du Help Center sont limités à 10 ; les macros ne servent jamais à Fin ; la suppression d'un Help Center, d'une collection ou d'un dossier est définitive.
