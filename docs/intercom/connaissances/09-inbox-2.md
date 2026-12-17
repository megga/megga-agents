# Inbox, deuxième partie : recherche, assignation, charge, SLAs, macros, attributs, Copilot, spam et e-mails

Relevé le 01.12.2026 d'après la documentation officielle d'Intercom.

Périmètre réel du lot : les 52 pages portent sur l'Inbox (recherche, tri, mentions, snooze, assignation et répartition de charge, statuts des équipiers, SLAs, macros, attributs de conversation, tags, sécurité des liens et pièces jointes, application mobile, Copilot, spam, échecs d'envoi, notifications). Aucune page du lot ne traite des formulaires de tickets, des états de tickets ni du portail des tickets en tant que tels. Les tickets n'apparaissent qu'en filigrane (types de tickets, SLAs, assignation, recherche, suppression, notifications) et ces mentions sont reprises ici.

Vocabulaire utile : un « teammate » est un équipier de l'espace de travail (workspace). Un « team inbox » est la boîte d'une équipe. « CvDA » veut dire conversation data attribute (attribut de données de conversation). Les « Lite seats » sont des sièges limités, les « Full seats » des sièges complets.

---

## 1. Recherche et filtres dans l'Inbox

**Ce que c'est.** Une recherche transversale sur toutes les boîtes, conversations et tickets confondus. Accès : icône Search en haut du menu principal de l'Inbox (nouvelle React Inbox : Search dans la barre latérale gauche). Le sélecteur en haut des résultats filtre sur All, Conversations ou Tickets.

**Comment fonctionne la recherche par mots-clés**
- Il faut que la plupart des mots de la requête soient présents, dans n'importe quel ordre. Ponctuation en général ignorée, mots très courants ignorés, pas de sensibilité à la casse.
- Pas de logique booléenne AND/OR dans les mots-clés. On combine mots-clés et filtres.
- La recherche élargit aux mots proches (par exemple "running" peut aussi trouver "run"). Pour une correspondance exacte, mettre la requête entre guillemets doubles.
- Tri des résultats : Relevance (défaut), Newest activity, Oldest activity. La pertinence tient compte du nombre de termes présents, du nombre d'occurrences, de l'exactitude et de la récence.
- La recherche par mots-clés est optimisée pour l'anglais.
- Recherche dans une vue (view) : bouton de recherche à côté du titre en mode liste, champ toujours visible en mode tableau. Elle est limitée à la vue et à ses filtres, ne porte que sur le texte des messages et n'accepte pas de filtres additionnels.

**Filtres disponibles (recherche principale)** : Teammate assigned, Team assigned, Tag, User, Company, Created, Status, Topic, AI Topic et AI Subtopic (étiquettes attribuées automatiquement par Fin), Brand, Created by, Conversation Data Attributes, Tickets et Ticket Attributes. Dans la React Inbox : Assigned to, Team, Tag, Topic, User, Company, Ticket state, Status (open, closed, snoozed), Priority, Title, Started, plus des filtres Fin visibles seulement si ces produits sont activés.
- Dans l'ancienne Inbox, les filtres se combinent en logique And uniquement. Dans la React Inbox, un bouton Match all / Match any permet AND ou OR.
- Opérateurs : is, is not (pour les listes, par exemple Tag is not X), is unknown, has any value. Dans la React Inbox, les filtres numériques (Conversation ID) acceptent aussi greater than et less than.
- Les filtres texte sont sensibles à la casse et exigent une valeur exacte. Les filtres AI Topic et AI Subtopic n'ont pas de correspondance floue.
- Filtrer sur plusieurs utilisateurs ne montre que les conversations de groupe où tous sont participants.
- Les recherches fondées sur des filtres « contains » ou plusieurs filtres de données personnalisées peuvent être lentes. Préférer des tags ou des filtres plus précis pour les usages fréquents.

**Accès et permissions.** La recherche de l'Inbox et tous ses filtres (y compris la date Created) ne sont pas disponibles aux équipiers Lite seat : ils n'accèdent à une conversation que par lien direct. Les Full seats peuvent aussi passer par Contacts, Conversations. Sans abonnement incluant l'Inbox, les conversations entrantes restent trouvables dans Contacts > conversations, avec réponse possible depuis cette page.

**Recherches ciblées**
- ID de conversation : saisir le numéro (visible à la fin de l'URL, par exemple `.../conversations/215472322478539`). Réservé aux équipiers dans l'Inbox, pas aux clients. ID de ticket : saisir le numéro et filtrer sur Tickets.
- Adresse e-mail : taper l'adresse directement (pas besoin du filtre User) retourne les conversations de cet utilisateur. Entre guillemets, elle cherche dans le texte des messages.
- Numéro de téléphone : la recherche ne porte que sur le texte, donc il faut un attribut personnalisé « Phone number » à filtrer.
- Entreprise : une conversation est associée explicitement (automatique si l'utilisateur n'a qu'une entreprise, manuelle sinon) ou implicitement via les participants. Avec des entreprises de dizaines de milliers d'utilisateurs, seule l'association explicite est garantie. En e-mail avec plusieurs participants en copie, l'association n'est pas remplie automatiquement. Un ticket n'a qu'une seule entreprise à la fois.
- Dans l'Inbox, l'équipier peut retrouver ce qu'il a créé via la boîte Created by you (conversations sortantes, tickets tracker, back-office et clients créés par lui; pas ce que créent les clients). Colonne et filtre « Created by » disponibles. Pour voir qui a créé un ticket : menu à trois points du ticket, Show ticket events (Cmd+E sur Mac).
- Pour retrouver tout ce qu'un équipier a traité sans que ce soit à lui actuellement : rapport personnalisé avec chart drill-in. Les filtres d'assignation ne montrent que l'assignation actuelle.
- La mise à jour des données d'entreprise ne se reflète pas en recherche quand les participants ont changé (limite connue).

**Tags en recherche.** Distinguer tag de personne (sur le profil, persiste sur toutes ses conversations) et tag de conversation (celui du filtre Tag). Pour taguer depuis l'Inbox : survol d'un message, icône tag.

**Actions groupées sur les résultats.** Cmd/Ctrl+K puis Select all matching (jusqu'à 10 000). Actions : Close, Reopen, assigner, priorité, état de ticket, déclencher un workflow, lier à un ticket tracker. Les jobs de plus de 1 000 conversations tournent en arrière-plan avec notifications de début et de fin, les conversations qui ne peuvent pas recevoir l'action sont ignorées sans message. Si Trigger a workflow n'apparaît pas, vérifier que le workflow réutilisable autorise le déclenchement depuis l'Inbox et, pour le déclenchement en masse, demander au support l'activation du réglage d'espace de travail.

Sources : https://www.intercom.com/help/en/articles/6516006-inbox-search-and-filter, https://www.intercom.com/help/en/articles/16393491-search-and-filter-conversations-in-the-react-inbox, https://www.intercom.com/help/en/articles/8838656-inbox-faqs

---

## 2. Tri de l'Inbox

On peut trier par tout attribut de conversation ou de ticket triable, avec un bouton de sens (ascendant, descendant). Options favorites :
- Date started, Last activity (inclut réponses, snooze, réouverture, SLA manqué, notes), Waiting since (depuis le premier message du client après la dernière réponse d'un équipier; notes et réponses de bot n'y changent rien; une conversation répondue passe en bas sans horodatage), Next SLA (urgent d'abord), Reply SLAs (FRT tant qu'aucune réponse, ensuite NRT), Priority (priorités d'abord en descendant, puis Last activity), Snooze time (les conversations non snoozées vont en bas).
- Options générales : Copilot used, Created by, Date submitted (tickets seulement; peut différer de la date de début si une conversation est convertie en ticket client), Item ID, Ticket ID.
- Tri par SLA ciblé : Next FRT, Next NRT, Next TTC, Next TTR. La pastille de SLA sur la carte affiche alors l'échéance de ce SLA précis.
- Attributs personnalisés : liste (ordre des options dans les réglages de données), booléen (vrai en haut en descendant), nombre, texte (ascendant : alphabétique puis numérique), date.
- Pour traiter d'abord ceux qui attendent le plus : Waiting since en ordre ascendant.

Source : https://www.intercom.com/help/en/articles/6989006-inbox-sorting

---

## 3. Notes, mentions et collaboration entre équipiers

**Mentions.** Dans le compositeur, mode Note, taper `@` pour mentionner un équipier ou une équipe. Raccourcis : `N` et `R` hors du compositeur pour passer entre note et réponse (double-clic aussi). Les brouillons de réponse et de note sont conservés indépendamment. Une note peut être éditée après publication (crayon ou Edit Note), uniquement par son auteur, uniquement sur le web, avec la permission Can edit notes. Supprimer exige Can delete notes from a conversation (notes) ou Can delete replies from a conversation (réponses). Les notes de bots, workflows et Fin ne sont pas modifiables.

**Réactions emoji sur les notes.** Internes uniquement, jamais visibles du client, non comptées comme participation dans les rapports, non prises en charge sur les notes de tickets back-office. Réagir à la note de quelqu'un crée une mention pour l'auteur.

**Mentions d'équipe.** Taper `@` puis le nom de l'équipe crée une mention pour chaque membre, avec e-mails et push mobile. Un équipier qui coupe ses mentions coupe à la fois mentions individuelles et d'équipe. Un administrateur peut désactiver les mentions d'équipe au niveau de l'espace (Workspace Settings > General), les mentions individuelles restent actives.

**Boîte Mentions.** Contient tout ce qui vous mentionne, vous ou votre équipe. Filtres Mentions, Reactions, Unread. Marquer comme non lu (pour soi seulement). Marquer comme lu en masse : jusqu'à 10 000 mentions, environ 5 minutes pour 10 000, n'affecte que ses propres mentions, réservé à la nouvelle Inbox et aux Full seats.

**Quand mentionner** (usages cités) : problème urgent à escalader, SLA sur le point d'être manqué, incident produit, formation, question produit complexe, opportunité commerciale, retour positif.

**Contexte client dans l'Inbox.** Colonne de droite avec données utilisateur et entreprise, personnalisable. Profil complet en cliquant le nom. « Recent content » liste les 25 derniers messages reçus et les séries traversées (si un lead est fusionné en utilisateur, seul le contenu reçu comme utilisateur apparaît). Profil d'entreprise : nombre d'utilisateurs, plan, conversations passées, notes, tags. Possibilité de joindre des notes utilisateur supprimables via l'icône corbeille dans la colonne.

**Doublons.** Un avertissement dans User Data signale un utilisateur ou lead potentiellement en double, par correspondance de Phone, de WhatsApp Number (avec Phone) ou d'Email. On peut ouvrir les profils et, si la conversation est avec un lead et le doublon un utilisateur, cliquer Merge Lead into User.

**Présence.** Réglage Teammates presence (Settings > Inbox > Assignments > General) : montre qui regarde une conversation. Absent si l'onglet n'est pas actif.

Sources : https://www.intercom.com/help/en/articles/6525765-loop-teammates-or-teams-into-conversations, https://www.intercom.com/help/en/articles/6988783-get-context-fast-with-user-and-company-profiles, https://www.intercom.com/help/en/articles/9888275-identify-duplicate-users-in-conversations, https://www.intercom.com/help/en/articles/6988841-work-as-a-team-and-respond-to-conversations-at-scale, https://www.intercom.com/help/en/articles/8838326-conversations-faqs

---

## 4. Snooze

**But.** Mettre de côté temporairement une conversation encore active (attente d'un client ou d'un collègue). Elle sort de la liste des ouvertes, puis revient à l'échéance ou sur réponse.

**Comment.** Touche `Z` ou icône lune, puis une durée dans la liste de snooze de l'équipe (ou liste par défaut) ou Custom date and time. Le fuseau est celui de l'équipier, alors que les snoozes automatiques (away automation) suivent le fuseau de l'espace de travail, d'où des écarts possibles. Voir ses snoozes : menu de statut en haut de l'Inbox, Snoozed. Tri par Snooze time.

**Réouverture automatique** quand : le délai expire, un client ou un équipier répond, un attribut est modifié par quelqu'un d'autre que l'assigné, un attribut est modifié sur une conversation non assignée. Répondre soi-même sur une conversation qui vous est assignée ne la rouvre pas. Un ticket lié qui bouge réveille aussi la conversation. Un SLA manqué pendant un snooze rouvre la conversation.

**Contrôles d'administration** (Settings > General) : « Prevent internal notes from unsnoozing conversations » et « Prevent assignments from unsnoozing conversations » (désactivés par défaut). Une réponse client et l'expiration du minuteur réveillent toujours.

**Listes de snooze personnalisables** (Settings > General, Snooze options) : une liste par équipe (une équipe ne peut appartenir qu'à une seule liste), jusqu'à 10 options par liste. Types : après un délai, un jour à une heure, un jour de semaine à une heure. La première option sert aux raccourcis Cmd+Shift+Z et Cmd+Option+Enter (envoyer et snoozer). Supprimer une option ou Reset to default la retire des macros qui l'utilisent (« Snooze option removed »).

**Macro et masse.** Une macro peut contenir une action Snooze (durée relative ou option de liste, calculée à l'exécution). Une date fixe passée empêche l'action et affiche un avertissement. Snooze en masse depuis liste, tableau ou résultats (Select all matching jusqu'à 10 000; avec « Select all » simple, seules les conversations chargées sont prises).

**Application mobile.** Snooze via l'icône info; seules les options standard sont proposées.

**Bonnes pratiques d'Intercom.** Snoozer après chaque message envoyé jusqu'à résolution complète, fermer seulement quand c'est réglé pour le client (cela fausse sinon le taux Conversations closed des rapports). Relancer les snoozes chaque jour. Après une semaine sans réponse, fermer est acceptable, la conversation se rouvre si le client répond.

Sources : https://www.intercom.com/help/en/articles/6564538-snooze-a-conversation, https://www.intercom.com/help/en/articles/8838656-inbox-faqs

---

## 5. Assignation des conversations

**Trois voies.** Assignation manuelle, assignation automatique (Workflows, ou répartition de la boîte d'équipe), tout vers une même équipe ou un même équipier (assignation par défaut).

**Manuel.** Touche `A` ou menu Actions du compositeur, Assign to. Assigner à un équipier conserve l'équipe, de sorte qu'un passage en away le renvoie à l'équipe. Assigner à une équipe retire l'assignation individuelle, puis round robin ou balanced assignment peut reprendre. Fermer (par un équipier ou une automatisation) ne modifie ni assigné ni équipe. Assigner manuellement une conversation fermée à une équipe la rouvre toujours. Pour assigner sans rouvrir, passer par un workflow déclenché à la fermeture. Une assignation manuelle n'interrompt ni Workflows ni Fin (seul un message d'équipier interrompt l'automatisation). Elle contourne limites d'assignation et statut Away.

**Masse.** Cases à cocher (jusqu'à 1 000), puis Assign ou Close, ou crayon pour l'édition groupée : réponse ou note (avec macro), équipe, équipier, tag, snooze, fermeture, priorité, data connector (via API), topic, réouverture, état de ticket. L'API REST permet aussi fermeture, snooze, réponse et assignation en masse à partir d'une liste d'ID.

**Automatique par Workflows** (Fin AI Agent > Workflows > New workflow). Meilleurs déclencheurs : Customer opens a new conversation in the Messenger, Customer sends their first message, Customer sends any message, A ticket is created. Étape Apply rules pour assigner selon contenu du message, attributs de conversation, temps d'attente, données lead, utilisateur ou entreprise (plan, langue, attribut personnalisé).
- Les Workflows ne sont pas inclus dans tous les plans.
- Pas d'ajout de participants via un Workflow.
- Une macro qui assigne à une boîte round robin déclenche le round robin.
- Avec Fin Inbox activée, des workflows d'arrière-plan peuvent différer l'assignation des e-mails : utiliser des workflows côté client.
- Le déclencheur « first message » peut ne pas se déclencher pour des visiteurs avant la capture d'identité : préférer « any message ».

**Assigné par défaut** (Settings > Inbox > Assignments > General, Default assignee). Reçoit toute conversation sans règle correspondante, et reçoit aussi les conversations inactives (par exemple celles qui quittent la boîte du bot après 15 minutes d'inactivité). Réglage d'espace, non modulable par workflow. Nécessite la permission « Can access Proactive Support settings ». Ne s'applique pas aux tickets (il faut un workflow) ni aux conversations démarrées depuis un article du Help Center (workflow nécessaire). Les assignations de workflow sont maintenant appliquées avant l'assignation par défaut, qui ne joue que si aucun critère n'a correspondu (un ancien bug d'écrasement est corrigé).

**Qui peut réassigner.** Décocher « Can reassign conversations and edit lead or user ownership » dans les réglages de l'équipier : il ne peut plus réassigner depuis la boîte d'un équipier (mais peut encore depuis les boîtes d'équipe et Unassigned). Deux autres permissions : « Can assign conversations to themselves » et « Can remove themselves as the assignee of a conversation » (actives par défaut; les retirer n'affecte pas l'automatique).

**Voir l'assigné.** Section Details en haut à droite, ou colonnes Assignee et Team du tableau.

**Conversations créées par l'API.** Non éligibles à l'assignation de la boîte du bot. L'API ne donne pas directement le mode d'assignation, mais le `part_type` : « assignment » avec author bot (défaut ou workflow), « message_strategy_assignment » (balanced assignment avec author bot, ou Pull conversation avec author admin).

Sources : https://www.intercom.com/help/en/articles/6561699-assign-conversations-to-teammates-and-teams, https://www.intercom.com/help/en/articles/8838656-inbox-faqs, https://www.intercom.com/help/en/articles/8838326-conversations-faqs

---

## 6. Répartition de charge : manual, round robin, balanced assignment

Cette gestion de la charge (workload management) agit sur la dernière étape : des conversations en attente dans une boîte d'équipe vers l'équipier le plus disponible. Réglage : Settings > Inbox > Team inboxes, clic sur la boîte, choix de la méthode.

| Méthode | Principe | Plans | Prise en compte des limites |
|---|---|---|---|
| Manual | Rien d'automatique (défaut des nouvelles boîtes), sauf règles d'assignation | tous | non |
| Round robin | Rotation séquentielle sur les équipiers actifs, recommandé pour les ventes | Advanced et Expert | non |
| Balanced assignment | Va à l'équipier actif ayant le moins de conversations ouvertes, recommandé au support | Expert | oui |

Sans fonction de Workload Management, la limite d'assignation par défaut est 3 et non modifiable. Le contrôle du volume n'est pas disponible dans les SDK mobiles.

### Round robin
- Chaque boîte garde sa propre rotation, saute les inactifs et reprend où elle en était. Pas de personnalisation de la rotation. Permission requise : can manage round robin assignment.
- N'utilise pas la disponibilité par canal (e-mail, Messenger, SMS), seulement la disponibilité globale. Pour router par canal, utiliser balanced.
- Une conversation n'est assignée qu'une fois à son arrivée dans la boîte. Si l'équipier est désassigné, rien ne rejoue. Assigner à l'équipe déjà assignée ne redéclenche pas. Celle assignée à une boîte round robin alors que tous sont away ne se redistribuera pas au retour des équipiers.
- Une assignation manuelle à une boîte (hors Workflow) ne déclenche pas le round robin; passer par un Workflow.
- Piège : si l'assigné par défaut et un workflow assignent tous deux à la même équipe round robin, chaque conversation consomme deux tours et un même équipier peut tout recevoir sur une équipe de deux. Garder une seule des deux assignations.
- Option par équipe « Ignore activity status » : « Assign conversations to teammates even if they're away or away & reassigning replies ». Désactivée par défaut, visible seulement pour les équipes en round robin, réglage par équipe (pas de défaut d'espace). Si activée, les conversations des équipiers away ne sont pas réassignées.

### Balanced assignment (Expert)
- Équipier éligible : membre de la boîte, statut actif, conversations ouvertes inférieures à sa limite et à la limite de la boîte si elle existe, disponible sur le canal concerné. Parmi les éligibles, celui qui a le moins de conversations ouvertes; à égalité, celui qui est resté le plus longtemps sans assignation. Exemple : limite 3, A a 3 et B en a 1, B reçoit 2 conversations avant que A en reçoive 1.
- Boîtes primaires et secondaires : un équipier reçoit de ses boîtes secondaires quand toutes ses primaires sont vides (réglage dans Settings > Inbox > Assignments > Teammate assignment limit). Plusieurs primaires sont poolées : priorité, puis SLA le plus proche, puis plus longue attente.
- Partage tickets : bascule « Include/exclude tickets » dans Workload management (section Auto-assign and assignment limits). Limites séparées conversations et tickets possibles seulement si les tickets sont inclus.
- Raccourcis de lecture : l'affichage « Inbox capacity / Teammate capacity » (premier nombre : assignations de cette boîte face à sa limite, second : total de l'équipier face à sa limite globale). En rouge dès qu'une limite est dépassée.
- Voir aussi section 7 pour les limites.
- **Tri des conversations** (Settings > Inbox > Assignments > Workload management, Conversation sorting) : on ordonne un ou plusieurs critères : Conversation priority, SLA (déjà dépassés d'abord, sans SLA en dernier), Waiting since, Started at, Team inboxes priority.
- **Bouton Pull conversation** : l'équipier prend de lui-même la conversation du dessus de toutes ses boîtes balanced selon le tri d'espace. Il ignore la limite d'assignation et le statut Away.
- **Réassignation des conversations réveillées.** Settings > Inbox > Assignments > General : « Reassign unsnoozed conversations when teammates are at capacity ». Réglage par équipier (permission Manage workload management), colonne Unsnoozed reassignment : To current inbox, To current assignee, Follows workspace setting (défaut). Ne vaut que si l'équipier est à capacité, que la boîte est balanced et que l'équipier a une limite. La conversation revient dans la boîte d'équipe (pas à un autre équipier). Pas de réassignation si l'assigné réveille lui-même. Modifiable seulement dans l'application web, tracé dans l'activity log.
- **Réassignation quand l'assigné est away** : « Reassign unsnoozed conversations when away » (tout Away) ou « ... when away & reassigning » (seulement Away & Reassign). Boîtes balanced requises.
- **Carte Reassignment** : choisir ce qui est réassigné (conversations, tickets, ou les deux) et ce qui déclenche (unsnooze, reopen, ou les deux). Rien ne change sans opt-in.
- **Assignment tracing** (aucune activation requise, balanced et Pull conversation seulement) : explication de l'assignation (carte « Why X was assigned » : teammate limit, team limit, channel limit, status, skills, workload; conservée 90 jours, nouvelle Inbox uniquement, pas pour les appels, un seul « runner-up » montré) et raison de non-assignation (icône d'information à côté d'Unassigned; exemples : tous à capacité, tous away, aucun équipier éligible, pas d'accès Inbox, aucun appareil connecté pour le téléphone, limite de la boîte atteinte, assignation de tickets désactivée). Raisons conservées 30 jours. Fin Operator (inclus dans l'option Pro) peut expliquer a posteriori une attente en file.
- La file d'attente en position (« #3 in queue ») peut être montrée au client dans le Messenger pour les équipes balanced.

### Wrap-up time (chat et e-mail)
Désactivé par défaut. Settings > Inbox > Assignments > Workload management, par canal (Chat, Email), durée jusqu'à 2 heures. L'emplacement libéré est réservé pendant la durée, l'équipier reste Available, les autres conversations continuent d'arriver, bannière « Wrapping up N conversations » et bouton « Get another conversation ». Distinct du wrap-up téléphonique, qui met l'équipier en Away.

Sources : https://www.intercom.com/help/en/articles/6560715-workload-management-explained, https://www.intercom.com/help/en/articles/6553774-balanced-assignment-deep-dive, https://www.intercom.com/help/en/articles/6512504-round-robin-deep-dive

---

## 7. Limites d'assignation

**Limites d'équipier.** Une limite totale d'espace s'applique à tous (Settings > Inbox > Assignments > Workload management, Auto-assign and assignment limits), surchargeable par équipier dans l'onglet Teammate assignment limit (utile pour limiter les nouveaux arrivants). Tableau triable (nom, limites conversations et tickets, boîtes primaires, secondaires, tags), filtre de statut (All, Active, Away, Away & Reassigning; statut photographié au chargement de la page), édition en masse (limites, limites e-mail et Messenger, boîtes primaires et secondaires).

**Limites par canal** (e-mail et Messenger seulement). Bascule « Use separate limits for email and messenger ». Valeurs : 0 (aucune nouvelle conversation sur ce canal), nombre positif (plafond), vide (seul le total joue). Cumulatif avec le total : la limite la plus restrictive gagne. Les canaux sans limite propre (WhatsApp, Facebook, Instagram, SMS) comptent quand même dans le total et peuvent bloquer l'arrivée de conversations Messenger et e-mail. Exemple : total 10, limite Messenger 5, huit WhatsApp et deux Messenger, plus rien n'arrive. Le téléphone n'est pas concerné (limite de 1, hors autres limites).

**Limites d'équipier à l'échelle de l'espace.** Total et canal valent pour tout l'espace, pas par boîte. Un équipier peut avoir de la place dans la boîte observée mais être plein ailleurs, d'où l'importance du second nombre de « Inbox capacity / Teammate capacity ».

**Limites de boîte** (Expert, balanced uniquement). Settings > Inbox > Team inboxes, la boîte, section Assignment limit, nombre d'assignations par équipier pour cette boîte, vide pour pas de plafond. Indépendantes d'une boîte à l'autre. Exemple : équipier à 10 en total, boîte X à 3, il prend 3 de X et jusqu'à 7 d'ailleurs. Les tickets comptent seulement si inclus dans balanced. Les appels téléphoniques contournent toutes les limites (en ligne et pas déjà en appel suffit).

**Condition « Team capacity » des Workflows.** Respecte limites totales et limites de boîte, mais pas les limites par canal : un workflow peut router vers une équipe qui a de la place sur le papier alors que tous sont au plafond Messenger ou e-mail, la conversation attend alors dans la boîte. Sert à construire du routage de repli (autre équipe, étape d'attente).

**Pourquoi un équipier dépasse sa limite.** Assignation manuelle (contourne limite et statut), boîtes round robin ou manual (limites de boîte non appliquées), appels.

**Équipe populaire.** Survol d'une boîte d'équipe (popover) : méthode et limite, équipiers actifs et away, qui est à capacité, onglets Conversations, Tickets ou tout, filtre de canal (Email, Chat channels, SMS), colonne Open au format boîte/total (par exemple 5/8), colonne Limit en rouge si pleine, bannière « Inbox at capacity ».

Sources : https://www.intercom.com/help/en/articles/12960865-inbox-assignment-limits, https://www.intercom.com/help/en/articles/6553774-balanced-assignment-deep-dive, https://www.intercom.com/help/en/articles/6560699-monitoring-your-team-s-workload-and-capacity

---

## 8. Routage par compétences (skill-based routing)

Réservé au plan Expert, repose sur balanced assignment (ne marche pas avec round robin ni manual), s'applique aussi à Intercom Phone. Les compétences sont construites sur des attributs de conversation de type liste (par exemple Tier, Region, Product area, Language), un attribut pour une seule catégorie de compétence.

**Mise en place.**
1. Créer l'attribut liste (Settings > Data > Conversation data). Les types texte et nombre sont exclus.
2. Créer la catégorie de compétence (Settings > Helpdesk > Assignments) pointant sur l'attribut.
3. Donner à chaque équipier une valeur par catégorie (colonne Skills de Teammate assignment limit).
4. Dans Team inboxes (ou Helpdesk > Teams), ouvrir la boîte (en balanced), cliquer Manage workspace skills, activer chaque compétence utile puis la bascule Skill-based routing. Activer la bascule seule ne suffit pas : sans compétence activée, on reste en balanced simple. Prise d'effet immédiate.
5. Pour le téléphone : un workflow doit fixer l'attribut avant l'arrivée de l'appel dans l'équipe (par exemple un menu vocal interactif).

**Logique.** Chat et e-mail : on filtre d'abord aux équipiers qualifiés puis on prend le moins chargé, en respectant capacité et disponibilité. S'il n'y a personne de qualifié disponible, repli sur le balanced classique, la conversation n'est jamais laissée sans assigné ni retenue en file. Téléphone : tous les équipiers disponibles restent dans l'anneau, les qualifiés passent devant; jusqu'à 5 équipiers essayés avant « sans réponse », la cinquième place est réservée au meilleur non qualifié si 5 qualifiés ou plus sont disponibles; avec plusieurs compétences requises, l'équipier doit toutes les avoir. Un équipier away n'est jamais sonné avant un disponible.

**Limites.** Repli au mieux. Les compétences valent pour chat, e-mail et téléphone en même temps (pas de compétence « téléphone seul »). Le matching téléphonique n'apparaît pas dans les rapports d'appels. Aucun effet pour une équipe d'une seule personne, un appel non routé vers une équipe ou un espace de test. Une mauvaise configuration est silencieuse (retombe sur balanced sans erreur).

Source : https://www.intercom.com/help/en/articles/15858833-skill-based-routing

---

## 9. Statut des équipiers, away mode, surveillance

**Statuts.** Active (disponible), Away (occupé, pas de nouvelles conversations), Away & Reassign (avec « Reassign replies » : en plus, les conversations déjà assignées sont réassignées quand un client répond; recommandé en fin de service ou absence de plusieurs jours).
- En away : balanced n'envoie jamais de nouvelles conversations; round robin non plus par défaut (exception par équipe, section 6).
- Avec Reassign replies : si l'assigné par défaut est un équipier, la conversation lui revient quelle que soit la boîte; si c'est une boîte d'équipe, seul l'équipier est désassigné et la conversation reste dans sa boîte actuelle (balanced en choisit un autre). Par défaut conversations et tickets sont déplacés (réglable sur la carte Reassignment).
- Les statuts se règlent par espace de travail (un équipier de plusieurs espaces a des statuts indépendants). Le client voit Active ou Away dans le Messenger, et sans onglet Intercom ouvert plus de 5 minutes l'équipier y apparaît Away sans que son vrai statut ni l'assignation changent. Pour les messages proactifs, « active in the last 15m ».
- Via API et webhooks, on peut automatiser la réassignation après inactivité : webhooks `conversation.user.created` et `conversation.admin.replied`, tâche planifiée, endpoint Conversations. Sans code : trigger de workflow « If teammate has been unresponsive » avec Inactivity Timer, message d'attente, priorité, tag, assignation à une autre boîte.

**Raisons d'absence.** 9 raisons par défaut dans un nouvel espace, traduites automatiquement. Jusqu'à 100 raisons actives, minimum 3. Créer, renommer, archiver, traduire (Settings > Inbox > Assignments, Customize away reasons au bas de General). Noms uniques. Option « Make away reasons mandatory ». Les raisons utilisées par le téléphone (On a call, Coaching, Call wrap up) se renomment mais ne s'archivent pas : il faut désactiver le téléphone, Listen in on calls ou Wrap up time. L'API permet de régler un équipier en away avec raison; webhook `admin.activity_log_event.created` pour suivre le journal.

**Automatic away mode** (Expert, permission « Can manage Auto away mode »). Settings > Inbox > Assignments > General. Seuils d'inactivité pour passer en away ou en away & reassigning, appliqués à tous, pas par équipe ni équipier. Désactivé par défaut. Inactivité : onglets fermés, masqués, ou ordinateur en veille ou hors ligne. Le statut ne revient pas seul à Active. Les tickets back-office ne peuvent pas être réassignés automatiquement en away & reassigning (limite actuelle). Si on active seulement « away », on peut encore leur assigner des conversations.

**Surveillance.**
- Real-time dashboard (Expert, permission « Can access real-time dashboard ») : onglet boîtes (équipiers actifs, non assignées, en attente de première réponse, ouvertes, inactives, snoozées, taux de SLA manqués, first response time, fermées, CSAT) et onglet équipiers (statut, raison, durée, dernière vue, charge, participations, CSAT). Un manager avec « Can change status » peut changer le statut d'un équipier.
- Historique : Settings > Workspace > Teammates > Activity Logs (filtres; les raisons d'absence n'y figurent pas); Reports > Create Your Own avec Teammate Time Active, Away, Away & Reassign et la mesure Away Reason. Le temps de statut ne se filtre pas par horaires de bureau, il faut exporter.
- Modèles de rapport : Team inbox performance et Teammate performance.

Sources : https://www.intercom.com/help/en/articles/6522874-manage-teammate-inbox-status, https://www.intercom.com/help/en/articles/6899988-automatic-away-mode, https://www.intercom.com/help/en/articles/6560699-monitoring-your-team-s-workload-and-capacity

---

## 10. Priorité des conversations

Échelle de cinq niveaux (None, Low, Medium, High, Urgent) remplaçant l'ancienne étoile. None est le défaut et le moyen de retirer la priorité.
- Manuel : tout équipier avec accès Inbox. En-tête de conversation, menu ⋯ de la carte (Update priority), tableau, actions groupées, touche `P`.
- Automatique : action Set priority des Workflows (remplace les actions Mark as priority et Remove priority, anciens workflows migrés vers High), action Change priority des Rules et Macros (cinq niveaux). L'automatisation exige l'accès à Workflows, Rules ou Macros.
- Filtre de vue : is, higher than, lower than. Tri « Priority first ».
- Les conversations étoilées avant le changement deviennent High. Fin n'attribue aucune priorité par défaut.
- API : lecture et écriture avec la version Preview (`priority` vaut none, low, medium, high, urgent, via `PUT /conversations/{id}` ou `PUT /tickets/{id}`). Les versions stables (2.15 et avant) renvoient `priority` (High et Urgent) ou `not_priority` (None, Low, Medium).

Source : https://www.intercom.com/help/en/articles/15517604-conversation-priority-levels

---

## 11. SLAs (conversations et tickets)

**À quoi ça sert.** Des cibles de temps appliquées par Workflows pour prioriser, tenir des engagements pour des clients VIP, fixer des objectifs internes.

**Où.** Settings > Inbox > SLAs (créer, modifier, cloner, voir quels workflows en dépendent; colonne Used by). Création aussi depuis le builder de Workflow (étape Apply SLA). Déclencheurs usuels : « Customer opens a new conversation in the Messenger », « A ticket is created ».

**Cibles (targets).**
- FRT (first reply time) : première réponse d'un équipier. NRT (next reply time) : chaque réponse suivante au client. TTC (time to close) : durée totale jusqu'à la fermeture. TTR (time to resolve) : spécifique aux tickets.
- Objets pris en charge : conversations (toutes les métriques sauf TTR), tickets clients (toutes), tickets back-office et tracker (TTC et TTR seulement, car pas de client).
- Les cibles se saisissent en heures uniquement (pas en jours, semaines ou mois). Convertir : par exemple 1 mois à 40 heures ouvrées par semaine ≈ 160 heures.
- Pause : réglage d'ajustement qui met les SLAs en pause quand la conversation est snoozed ou le ticket « waiting on customer » (tous les états de cette catégorie). Un équipier qui écrit pendant « waiting on customer » ne relance pas.
- Un SLA appliqué se mesure depuis le dernier message client avant son déclenchement, ce qui peut remonter jusqu'au premier message.

**Règles clés.**
- Un seul SLA actif par conversation. Plusieurs workflows qui posent un SLA au même déclencheur et audience s'écrasent. On peut lier un ticket back-office pour faire tourner un second SLA en parallèle.
- Remplacer par un SLA différent redémarre FRT et NRT depuis le dernier message client et fait reprendre TTC; réappliquer le même SLA ne redémarre rien. Conversion en ticket avec nouveau SLA : FRT et NRT redémarrent, TTC reprend, TTR s'applique pour la première fois. Si un équipier a déjà répondu, le minuteur de première réponse ne démarre pas.
- Mettre en pause ou supprimer le workflow ne retire pas les SLAs déjà posés. Retrait manuel : menu à trois points, Remove SLA (permission « Can remove SLA from conversations »).
- Modification d'un SLA actif (crayon) : augmenter, diminuer ou ajouter des cibles, pas supprimer une cible ni modifier un SLA archivé; effet immédiat sur les nouvelles conversations, tracé dans l'Activity Log.
- Un SLA manqué pendant un snooze réveille la conversation.
- Retour d'un ticket de resolved à in progress : TTR reprend. Réouverture d'une conversation fermée : TTC reprend. Fermer la conversation liée sans résoudre le ticket laisse courir le TTR.

**Téléphone (Speed of Answer).** Étape Apply SLA dans le workflow téléphone (déclencheur When customer calls), plan Expert. Pas automatique. Le minuteur démarre à `initiated_at` (début de la sonnerie), y compris le temps passé dans un menu vocal, et ne s'évalue qu'à la prise d'appel. Pour limiter les échecs : augmenter la cible ou raccourcir le menu. Ce n'est pas un first response time.

**Heures de bureau et jours fériés.** Les SLAs sont en heures calendaires divisées par les heures de bureau (9h à 17h = journée de 8 heures, donc 24 heures de TTC représentent 3 jours ouvrés). Un message hors horaires démarre le compte à l'ouverture suivante. Exemples d'Intercom : FRT de 1 jour avec 9h à 17h du lundi au vendredi et un message le vendredi 16h55 affiche 5 jours; FRT de 15 minutes reçu le vendredi 16h50 échoit le lundi 9h05. Holiday Office Hours (Expert) : jours fériés et fermetures, y compris récurrentes, sautés par le minuteur. Les pauses n'étendent pas l'échéance, elles arrêtent seulement l'horloge, et le temps hors horaires n'est jamais compté. Changer les heures de bureau ne met pas à jour les SLAs déjà posés, seulement les nouveaux.

**Affichage.** Pastille sur la carte : rouge (dépassé), orange (moins de 5 minutes), gris (plus de 5 minutes). Détails au survol dans Details. Tri Next SLA.

**Rapports.** Rapport SLAs combinant tickets et conversations (y compris téléphone) : états Hit, Missed, Fixed (manqué mais l'action a été faite ensuite). Filtres par SLA et par équipe, métriques FRT, NRT, TTC, TTR. Pas de détail de tous les SLAs successifs d'une conversation.

**Archivage et suppression.** Archiver (Settings > Inbox > SLAs, onglet Archived) garde l'historique de rapport et est impossible si un workflow l'utilise (avertissement avec liens). Les SLAs archivés sont réappliqués aux conversations commencées avant l'archivage. Supprimer exige d'avoir archivé, retire de rapports et conversations, irréversible.

Sources : https://www.intercom.com/help/en/articles/6546152-set-slas-for-conversations-and-tickets, https://www.intercom.com/help/en/articles/9263617-slas-and-office-hours, https://www.intercom.com/help/en/articles/6989673-archive-or-delete-unused-slas

---

## 12. Macros

**Ce que c'est.** Un modèle de réponse ou de note, avec ou sans actions automatiques (sans contenu autorisé : actions seules).

**Créer.** Depuis l'Inbox (Cmd/Ctrl+K, Create new macro; Manage macros pour les réglages) ou Settings > Inbox > Macros > New macro. Éléments : titre (seul champ cherché), contenu (articles, emoji, GIF, images, pièces jointes), actions, disponibilité de la macro (démarrage de conversation, réponse, note : elles ne passent pas d'un compositeur à l'autre), visibilité (tout l'espace, équipes précises, ou Myself only).

**Actions possibles.** Assigner à une boîte d'équipe ou à un équipier; ajouter un tag; Snooze (ne se combine pas avec Close); Close (ne se combine pas avec Snooze); Re-open (ignorée si déjà ouverte); Change conversation priority; Set ticket custom state (ticket lié); Data connector (appel API); modifier une CvDA. Un tag ne s'applique qu'à un message existant : sur une conversation fraîchement créée sans réponse il est ignoré en silence, le reste de la macro s'exécute.

**Limites.**
- Impossible de répondre au client et d'ajouter une note interne dans la même macro (deux macros).
- Visibilité limitée à des équipes : plan Expert pour les clients du niveau Advanced; les membres peuvent l'utiliser dans toute conversation même hors équipe; ceux qui ont la permission de modification la voient quand même dans les réglages.
- Macros personnelles : dépendent de « Can use personal macros »; ceux avec « Can manage shared macros » peuvent les voir, convertir en partagées ou supprimer (Convert to shared exige aussi Can edit macros; Delete exige Can delete macros). Une personne qui change de rôle (Full vers Lite) ou quitte l'espace perd définitivement ses macros personnelles.
- Pas de pause : seul moyen détourné, assigner la macro à une équipe vide.
- Variables : People, Company, Author/App uniquement; les CvDAs ne peuvent pas servir de variables dans le texte (une macro peut seulement les fixer). Les espaces réservés suivent le destinataire dans les conversations à plusieurs participants. Variable « Customer portal URL » si le portail client est actif (lien direct vers le ticket ou la conversation).
- Dossiers : un dossier par macro, pas de déplacement entre dossiers.
- Mobile : le contenu est inséré mais les actions ne s'appliquent pas, des sauts de ligne supplémentaires peuvent apparaître.
- Recherche : insensible à la casse, correspondance de chaîne exacte, sur le titre seulement (ni le corps). Pour chercher dans les corps, exporter le contenu (CSV par e-mail, colonne body_plain_text).

**Dans l'objet d'un e-mail.** Taper `#` suivi du début du nom dans le champ Subject d'un nouvel e-mail ou d'une side conversation par e-mail (nouvelle Inbox). Texte brut seulement, attributs remplis, actions non exécutées, macros avec champs ou (en side conversation) avec actions cachées, pas de chat.

**Champs à remplir (fill-in fields).** Nouvelle Inbox seulement, déploiement progressif. Bouton Insert field dans la macro, types Text, Long text, Choice (au moins une option), obligatoire ou non. À l'usage (`#` ou `\` dans le compositeur, ou Cmd/Ctrl+K, Use macro) : un petit formulaire avec aperçu en direct, le bouton Insert reste bloqué tant qu'un champ obligatoire manque; le texte reste modifiable et non envoyé automatiquement. Champs facultatifs vides : emplacement laissé vide, pas de valeurs par défaut. En action groupée, les valeurs sont demandées une fois pour toutes les conversations. Copilot demande aussi le formulaire. Changement de champs : jusqu'à 5 minutes pour les Inbox déjà ouvertes. Différent des attributs `{{first_name}}`, remplis automatiquement.

**Suivi et export.**
- Onglet Usage (permission Manage macros) : insertions, auteurs, dernière utilisation, filtres par équipier, équipe, type, ancienneté (7, 30, 90 jours, jamais), aperçu en lecture seule des conversations, suppression en masse (irréversible), export CSV du tableau (permissions Can export CSV et Can manage shared macros). Compté à l'insertion dans l'Inbox web (pas mobile; une application groupée compte une fois).
- Export d'usage quotidien (bouton Export de Settings > Inbox > Macros) : préréglages ou plage jusqu'à 6 mois, CSV par e-mail avec un compte par jour (Name, Visibility, Created at, Owner, Updated at, Type, dates); permissions Can manage shared macros, Can access reports, Can export CSV. Pas de liste des conversations concernées (utiliser Reports > Dataset export). Jusqu'à environ 30 secondes pour plus de 10 000 macros.
- Export de contenu : portée Shared ou Shared and personal; CSV id, name, body_plain_text, body_markdown, body_html, visibility, created_at, updated_at; un export à la fois par équipier; tracé dans l'activity log.
- Fin Operator (option Pro, avec permission Operator access) peut chercher dans les macros et guider un nettoyage par lots.

**Bonnes pratiques.** Convention de titre de la forme Catégorie, Sujet, (modificateurs) entre parenthèses, avec un séparateur constant. Marquer entre crochets les endroits à adapter à la main pour éviter d'envoyer des espaces réservés. Exemples de macros : passer au commercial (informer, tagger, priorité, assigner), escalader avec note résumée, vérification externe via Custom Action ou Data connector, alerte de panne en masse (informer, renvoyer à l'auto-assistance, snoozer et tagger, ou fermer si une page de statut existe).

Sources : https://www.intercom.com/help/en/articles/6433193-creating-and-managing-macros, https://www.intercom.com/help/en/articles/17309777-personalize-macro-replies-with-fill-in-fields, https://www.intercom.com/help/en/articles/7126418-example-macros-and-best-practices, https://www.intercom.com/help/en/articles/8724812-trigger-reusable-workflows-within-conversations, https://www.intercom.com/help/en/articles/6564531-share-articles-to-answer-questions-faster

---

## 13. Déclencher un workflow réutilisable depuis une conversation

Cmd/Ctrl+K puis « Trigger reusable workflow », ou épingler des workflows dans le compositeur. Tous les workflows réutilisables sont disponibles aux équipiers de l'Inbox, avec possibilité de désactiver ce déclenchement par workflow. Un workflow déjà en cours dans la conversation est interrompu. Impossible pendant la création d'une conversation ou d'un ticket. Exemple : un workflow « Refund Order » qui envoie au client un formulaire de ticket dans le Messenger avant de traiter le remboursement.

Source : https://www.intercom.com/help/en/articles/8724812-trigger-reusable-workflows-within-conversations

---

## 14. Articles dans l'Inbox

Insérer un article avec Cmd/Ctrl+Maj+H ou « Insert an article » (application Article Inserter installée, réponses seulement, pas dans les notes). Possibilité d'envoyer une section (grâce aux titres) et de choisir la version linguistique (Help Center multilingue, selon plan). Le client voit un aperçu qui se déploie dans le Messenger, peut réagir à l'article et lire dans sa langue. Les articles s'insèrent aussi dans les macros. Le robot de retour sur les articles permet d'améliorer les contenus. Sur mobile, on envoie des articles sans suggestions d'articles.

Source : https://www.intercom.com/help/en/articles/6564531-share-articles-to-answer-questions-faster

---

## 15. Groupes de participants (conversations de groupe)

- Le Messenger n'accepte qu'un utilisateur ou lead par conversation; les participants ajoutés ne reçoivent que des e-mails.
- Ajouter ou retirer : menu à trois points, Manage participants (ou Cmd/Ctrl+K), ou champs To, Cc, Bcc du compositeur (effet après envoi). Aucun e-mail n'est envoyé lors de la modification via la fenêtre. Permission « Can manage conversation participants » (sinon erreur « Could not update participants »). Si le réglage « Include conversation content in notification emails » est actif, l'ajout peut échouer.
- Ajouter un équipier par son e-mail ne lui envoie rien (anti-boucle); utiliser une note avec mention. Un équipier qui écrit à l'espace depuis son adresse de profil est retiré des participants sur les réponses (sauf s'il est le seul).
- Messenger : le client original reçoit dans le Messenger, les autres par e-mail (adresse expéditrice de type `john.doe.onchat@...intercom-mail.com`). Si le client original est retiré, le Messenger verrouille la conversation (« Your conversation has ended ») même si elle est ouverte dans l'Inbox : le ré-ajouter la rétablit. Si un autre participant retire l'utilisateur Messenger en répondant, la conversation se scinde en conversation e-mail.
- E-mail : tout par e-mail, réponses regroupées dans le même fil. Un client qui met une adresse en copie l'ajoute; l'adresse retirée par le client reste dans la liste tant qu'un équipier ne la retire pas. Participants externes (BCC, liste de diffusion, autre adresse) : choisir de les ajouter ou de les ignorer.
- Limites : 50 destinataires BCC par réponse s'ils étaient déjà ajoutés; 10 adresses BCC à la création d'un nouveau ticket ou conversation par e-mail; 10 participants maximum dans la fenêtre (le compteur ne baisse pas toujours tout de suite).
- Mobile : Actions, Add customer ou Remove customer.
- Retirer les adresses de l'entreprise : Settings > Channels > Email > Email settings, Ignored addresses (Intercom détecte automatiquement les adresses de transfert; plusieurs mentions de « Settings > Inbox > Ignored Addresses » dans la page des échecs d'envoi, même objet). Un e-mail adressé à la fois au support et à un équipier dont l'adresse est ignorée n'est pas assigné à cet équipier sans branche de workflow dédiée.
- Corriger un contact générique de formulaire de contact : Manage participants, ajouter le bon contact puis retirer le générique. Cause : Intercom prend le `From:` et non le `Reply-To`. Solution recommandée : créer les conversations par l'API REST plutôt que par e-mail.
- Envoi multiple depuis l'Inbox : nouvelle conversation, canal Email, plusieurs adresses dans To; option Send Separately pour une conversation par destinataire.

Source : https://www.intercom.com/help/en/articles/6435588-manage-group-conversations-in-the-inbox, https://www.intercom.com/help/en/articles/8838326-conversations-faqs

---

## 16. Attributs de données de conversation (CvDAs), tags et topics

**Comparaison.**
| | Topics | Attributs (CvDAs) | Tags |
|---|---|---|---|
| Nature | Automatiques, par mots-clés inclus ou exclus, rétroactifs, suggérés par apprentissage automatique | Les plus structurés (texte, nombre, booléen, liste...) | Les plus souples, posés sur un message précis |
| Source de la valeur | Machine | Équipier, Workflow, macro, API, **client** (collecte directe) | Équipier, Workflow (pas le client) |
| Usage | Rapports de tendances | Vues, workflows, rapports, obligatoires à la fermeture | Marquer un passage, usage individuel |
| Export CSV | oui | oui | oui |

La détection d'attributs par Fin (Fin Attributes) n'est pas prise en charge dans les Workflows déclenchés par « When customer sends any message ». Fin Attributes est en bêta fermée et sait suivre des attributs conditionnels (chercher l'enfant après l'identification du parent). Le survol d'une valeur d'attribut montre qui l'a fixée et quand (équipier, Fin, Workflow, API, client; pour Fin, la raison du choix).

**Création.** Settings > Data > Conversations, + Create attribute. Formats : Text, List, Number, Decimal Number, Boolean, Date & Time, Reference, File upload. Le nom peut être visible du client s'il est collecté. Équivalent des « champs personnalisés de ticket » d'un système de tickets classique.
- Visibilité limitable à des équipes (pas à des équipiers).
- « Required attribute » : bloque la fermeture par un équipier (Inbox et application mobile) tant que non rempli. Fin, Workflows et API ferment quand même. Combiné à une visibilité limitée, seules les conversations de ces équipes l'exigent. Inexistant pour les attributs d'entreprise; contournement : attribut de conversation obligatoire recopié dans l'attribut d'entreprise par un workflow (action Collect/Set data).
- Options de liste : import CSV jusqu'à 1000 options (colonne Name, colonne Description facultative servant à la détection de catégorie par IA, première ligne ignorée, pas de doublons, sensible à la casse, ajoute sans remplacer). Ajouter une option à un attribut existant : modifier cet attribut, ne pas en créer un autre (fragmentation des données).
- Les attributs ne se renseignent qu'à la création de la conversation (pas dans un brouillon).
- Limites : 5 000 CvDAs par espace (conversations et tous types de tickets confondus); 250 attributs texte pour les conversations et 250 par type de ticket (donc 500 texte au maximum pour un ticket). Ordre modifiable par glisser-déposer, sauf champs par défaut (ID, Company, Brand) dont seul l'affichage s'épingle.
- Collecte en amont : bot par Workflows ou Simple automations pour classer, router et fixer SLA et priorité. Téléphone : étape Collect data (attributs de conversation seulement, types texte, nombre, décimal; pas boolean, list, file upload, object, relationship; entrée vocale seulement pour le texte).
- Alimentation : Workflows (mots-clés, URL de départ), macros (action).
- Vues d'Inbox et rapports : filtres sur les CvDAs, par exemple « Product area is Projects and Type is Bug and Urgency Medium ou High ».

**Attributs conditionnels** (visibles seulement par les équipiers dans l'Inbox, pas une fonction de sécurité). Un attribut contrôlant de type liste montre un attribut dépendant selon sa valeur, et limite les options de ce dernier. Réglage : crayon, onglet Conditions, Add condition. Import CSV possible (colonnes : option contrôlante, attribut dépendant, options affichées, une ligne par option). Limites : 100 conditions par attribut dépendant, chaînes jusqu'à 7 niveaux, pas de condition ET entre deux attributs. Un attribut conditionnel obligatoire ne l'est que s'il s'affiche. Changer la valeur contrôlante efface la valeur dépendante, mais changer les conditions ne touche pas aux données passées. Plusieurs contrôleurs : seules les options satisfaisant toutes les conditions s'affichent. Macros, workflows et API peuvent remplir le dépendant sans le contrôlant. Pour les clients : pas d'effet dans les étapes de workflow; contournement par branches et boutons de réponse, avec mise à jour manuelle si les options changent.

**Choisir ses attributs** : contexte (urgence, produit, type, étape), partage avec d'autres équipes (fonction, sentiment, citable), rapports, automatisation (attribut booléen jouant le rôle de réglage, par exemple « Time assign » à Faux pour exclure un workflow, ou « Mentor assist »). Modifiable à volonté.

**Tags.**
- Un tag est lié à un message précis (le même tag ne se pose pas deux fois sur un message mais peut se poser sur plusieurs messages d'une même conversation). `Shift+T` sur un message ou menu ellipse > Tag message; `T` seul tague l'utilisateur ou le lead. Section « Conversation tags » dans la barre latérale droite (ajout par + Add tag ou Cmd+K, retrait par ×, au-delà de 5 tags « See all », épinglable); le retirer ici l'enlève de tous les messages.
- Workflows : action Add tag et Remove conversation tag (appliqué à la conversation, pas de doublon); on peut combiner And et Or; la première branche d'un workflow est prioritaire; aucun moyen de compter les messages d'un utilisateur pour le taguer.
- Mobile (iOS et Android, mode maintenance) : appui long, « Tag this reply »; impossible sur notes internes, réponses de bot, messages expurgés; pas de modification, archivage ou suppression de tags; respecte « Can manage tags ».
- Tags types proposés : Bug Report, Confused, Unaware, Feature Request, Churn Feedback, Outage/Degradation, Positive Feedback, « Missing Knowledge » (lacunes pour les contenus). Utiles pour filtrer les rapports.

Sources : https://www.intercom.com/help/en/articles/6546210-create-and-use-conversation-data-attributes-cvdas-in-the-inbox, https://www.intercom.com/help/en/articles/6989500-choose-the-right-conversation-attributes-for-your-business, https://www.intercom.com/help/en/articles/7126365-how-and-when-to-use-conversation-topics-attributes-and-tags, https://www.intercom.com/help/en/articles/6604447-keep-track-of-support-requests-and-bugs-by-tagging-conversations, https://www.intercom.com/help/en/articles/6512873-tag-conversations-automatically-with-workflows

---

## 17. Automatisation de l'Inbox par Workflows : exemples

Exemples fournis comme modèles, tous bâtis sur des déclencheurs et des règles :
- Nouvelle conversation d'un client à forte dépense (par exemple plus de 500 par mois ou plan Pro, filtre Ou sur attributs d'entreprise) : appliquer un SLA et assigner à une équipe.
- Bugs ou erreurs sans réponse : mots-clés dans Message content ou Email subject, attendre 15 minutes, marquer prioritaire.
- Langue : assigner et tagger selon la langue, avec filtre Office hours (heures de bureau à configurer d'abord).
- Mot-clé « upgrade » : assigner aux ventes.
- Snoozer les conversations sans réponse du client (avec test VIP).
- Fixer un attribut d'urgence quand un mot-clé apparaît, après chaque réponse.
- Live chat : conversations hors priorité basse, pendant les heures de bureau, vers l'équipe de chat.
- Filtres : branches Conversation channel pour taguer Facebook ou WhatsApp.
- Autres : fermeture automatique après inactivité, marquage de spam par mots-clés ou adresses, workflows pour auto-réponses sociales.

Sources : https://www.intercom.com/help/en/articles/6559143-examples-of-inbox-automation-using-workflows, https://www.intercom.com/help/en/articles/6512873-tag-conversations-automatically-with-workflows

---

## 18. Qualification des leads

Un visiteur inconnu devient un lead avec profil vivant. Section de qualification personnalisable dans l'Inbox (nom, e-mail, téléphone, société, secteur, taille, site web par défaut). Création de données de qualification personnalisées : personne ou entreprise; formats texte, nombre, décimal, booléen, date, liste; description recommandée; les leads voient ces noms dans le Messenger. Renseigner une société existante rattache le lead à cette entreprise, sinon elle est créée. Fin AI Agent peut qualifier automatiquement (Qualify leads, AI & Automation > Basics, jusqu'à 4 données). Conseils : répondre avant de questionner, tout demander sous forme de choix (revenus en tranches), expliquer le bénéfice, disqualifier franchement. Le profil du lead devenu utilisateur est conservé (réduit par défaut). Équipe commerciale : voir aussi section 5 (assignation) et section 12 (macros).

Sources : https://www.intercom.com/help/en/articles/6584205-manually-qualify-leads-as-you-chat, https://www.intercom.com/help/en/articles/6988841-work-as-a-team-and-respond-to-conversations-at-scale

---

## 19. Sécurité : liens, pièces jointes, malware

**Liens dans l'Inbox.** Info-bulle de l'URL au survol (liens des équipiers, de Fin, de bots et workflows, notes, side conversations, commentaires de ticket). Cliquer un lien non fiable ouvre un écran d'avertissement; un lien malveillant détecté (scan des liens entrants) un autre, avec case « Accept risk » pour continuer. Settings > Workspace > Security > Links : domaines ou URL de confiance (contournent les avertissements) ou bloqués (écran sans option de continuer, retrait de la règle obligatoire). Domaines de confiance par défaut : domaines Intercom, du Messenger, du Help Center, de marque de lien, e-mails vérifiés. Sous-domaines avec `*.example.com`; `localhost` accepté; pas de validation de l'orthographe. Permission « Can manage general and security settings ». On peut désactiver les avertissements (nom et horodatage enregistrés, journal d'activité). Message d'Intercom : la sécurité est une responsabilité partagée, ajouter des solutions commerciales d'e-mail, web et endpoint.

**Suppression des liens dans les e-mails reçus.** Settings > Channels > Email > Email settings, « Strip links from emails » (Media, links and docs). Les liens ne sont plus cliquables (URL en texte brut), seul le HTML reste. Pas d'effet sur les conversations passées, les autres canaux, ni sur les liens ajoutés par les équipiers. Les liens sont consultables 14 jours via l'e-mail brut. Agit aussi sur l'historique de conversation.

**Pièces jointes.** Scan de toutes les pièces sur tous les canaux. Statuts : No issues detected, Inconclusive, File not fully scanned (protégé par mot de passe, ou trop gros), Extension mismatch, This file is likely malicious (accessible mais déconseillé), Malware detected (retiré, inaccessible). Les quatre états signalés par une icône orange laissent le fichier accessible. Attendre la fin du scan (quelques secondes). Les images sont validées (intégrité, corruption, contenu étranger, redimensionnement) et mises en quarantaine sinon.
- Types acceptés par défaut : gif, jpeg, jpg, mov, mp4, pdf, png, txt, heic, oga, ogg, dng, mp3 (la page de contournement dit « PDF, images, vidéos et texte »).
- Autoriser d'autres types : Settings > Workspace > Security > Attachment settings, bascule « Allow leads and users to send other file types », extensions avec point, séparées par des virgules. S'applique seulement aux envois futurs. Les types exécutables et à risque (une longue liste : exe, dll, bat, cmd, msi, jar, js, vbs, ps1, iso, dmg, apk, lnk, reg, et la liste s'étendra) ne peuvent jamais être autorisés. Les archives (.zip) ne sont acceptées qu'une fois autorisées; protégées par mot de passe, elles passent mais ne sont pas scannées (« File not fully scanned »).
- Envoi de fichiers dans les e-mails : Settings > Channels > Email > Customization, héberger via Intercom ou joindre directement (limite de 20 Mo par e-mail).

Sources : https://www.intercom.com/help/en/articles/9018904-link-security-settings, https://www.intercom.com/help/en/articles/9105707-stripping-links-from-emails, https://www.intercom.com/help/en/articles/9222413-attachment-safety-how-we-scan-files-for-malware, https://www.intercom.com/help/en/articles/3074152-accessing-unsupported-attachment-file-types

---

## 20. Suppression de conversations et de tickets, export, rétention

- **Suppression d'une conversation** : uniquement par l'API, `DELETE conversations/{id}`. Deux modes, irréversibles : `retain_metrics=true` (défaut, versions d'API 2.16 et plus) retire la conversation de l'Inbox mais conserve ses métriques de rapport (les CvDAs sont supprimées des rapports); `retain_metrics=false` supprime aussi les métriques et exige le scope OAuth `delete_conversations_and_metrics`. Délai possible avant que le rapport reflète la suppression. Une side conversation ne se supprime qu'avec sa conversation parente. Un ticket back-office isolé se supprime par `DELETE /tickets/{id}`; un ticket lié à une conversation disparaît avec elle et ne peut pas être délié.
- Dans l'interface, on ne supprime une conversation qu'en archivant ou supprimant le contact. Archiver = suppression douce : restauration possible (import CSV pour un utilisateur, API REST « Unarchive » pour un utilisateur ou un lead, ou si le contact reprend contact). Supprimer définitivement (Settings > Data > Delete data, par identifiant ou e-mail) : irrécupérable, sauf demande au support dans les 7 jours; au-delà, détruit. La suppression de masse par API supprime le contact et toutes ses données. Supprimer un contact supprime ses conversations, tickets et side conversations.
- **Supprimer un message** : trois points, Delete message; irrécupérable; le client ne le voit plus. Un e-mail déjà parti ne se rappelle pas et la notification e-mail non plus; les liens de fichiers du message supprimé sont révoqués immédiatement. Délai d'annulation d'envoi (undo send delay : 5, 10, 20 ou 30 secondes; permission « Can enable undo send delay »).
- **Transcript** : Export conversation (menu à trois points) génère un .txt avec réponses, horodatages, réponses de Fin et de bots, noms; sans notes internes, états, assignations, CC/BCC, images, pièces jointes, GIFs, articles, apps (remplacés par des libellés). Limite de 200 lignes (au-delà, la première ligne puis la fin). Pas d'export multiple dans l'interface : utiliser l'API. Les clients peuvent télécharger la leur depuis le Messenger sur ordinateur. Export groupé jusqu'à 200 conversations (texte ou PDF) dans la React Inbox.
- Lien vers une réponse précise : trois points, Copy link to selected conversation part.
- Canal d'origine : icône à côté du message; URL source en survolant l'icône de chat du premier message; rapports e-mail via le rapport Conversations avec filtre de canal.
- Pas de désactivation par client des notifications e-mail suivant une conversation, seulement au niveau de l'espace.
- Fusion de conversations possible (note-résumé non supprimable via l'interface).

Sources : https://www.intercom.com/help/en/articles/13885146-deleting-a-conversation, https://www.intercom.com/help/en/articles/8838326-conversations-faqs

---

## 21. Spam, blocage, e-mails indésirables

**Filtrage anti-spam des e-mails.** Chaque e-mail entrant reçoit un score (liens cachés, malware, hameçonnage, authentification de l'expéditeur); au-delà du seuil il est filtré. Avec Fin over Email, une seconde couche d'IA décision binaire avant la création de la conversation (Spam Guidance personnalisable).
- Dossier Spam à épingler (Manage en bas de la barre latérale, Edit sidebar). Motifs : Spam filter, Auto-responder, Too many emails. Filtres par From, To, date, Reason. Contenu : 2 derniers mois affichés, suppression après 6 mois.
- Not spam : renvoie dans la boîte d'origine, propose l'ajout aux expéditeurs de confiance (pas si l'expéditeur échoue à DMARC); en masse jusqu'à 100 e-mails (traitement en arrière-plan, un message de bilan, tracé dans le Team Activity Log); chaque e-mail restauré devient une nouvelle conversation (Fin, Workflows et réponses automatiques s'exécutent). Suppression en masse possible.
- « Too many emails » : limite par expéditeur (volume inhabituel sur une courte fenêtre); seuls les nouveaux fils sont touchés, jamais les réponses. Solutions : Not spam, ou liste d'expéditeurs de confiance.
- **Trusted senders** (Settings > Channels > Email > Email settings, Configure trusted senders) : adresses complètes ou domaines (sans @), contournent filtre, limite par expéditeur et détection d'auto-réponse (un en-tête explicite d'auto-réponse reste traité comme tel). Pour Fin, seule l'adresse exacte (pas un domaine) qui passe DMARC saute le contrôle. Impossible : domaines de messagerie personnelle (retirés d'office), suffixes publics, entrées avec astérisques parasites.
- Marquer en spam (espaces avec Fin AI Agent) : en-tête de conversation; vue Spam sous Fin AI Agent avec raisonnement de Fin et « Not spam ». Effets : conversation fermée immédiatement (reste dans les fermées de sa boîte), expéditeur non bloqué, Fin ne réagit plus à cette conversation (mais traite une nouvelle conversation normalement). Sans Fin : workflow « Customer sends their first message » avec règles d'audience ou mots-clés, tag et fermeture.
- **Bloquer un utilisateur** : menu du profil, Block; archive ses messages, refuse les messages futurs de cette adresse et empêche de recréer un compte. Contournement possible côté Messenger avec `Intercom('boot', ...)` sous une autre adresse, d'où l'usage conseillé de la vérification d'identité par JWT. L'intégration web renvoie une erreur 400 pour un utilisateur bloqué. Débloquer : réglages People, onglet Blocked. Pas de blocage par motif (par exemple « mailer-daemon ») : filtrer chez le fournisseur de messagerie.
- **Durcissement** : géociblage du lanceur du Messenger, e-mail obligatoire avant une conversation (Simple automations), workflows par mots-clés, vérification d'identité par JWT, filtrage par attributs (langue du navigateur, système, navigateur), allowlist des auto-répondeurs, revue des conversations marquées Spam, contrôle de réputation d'IP via webhook (`conversation.user.created` ou `user.created`, puis service de réputation d'IP et API Update Conversation pour noter et fermer), fermeture automatique des conversations inactives, code à usage unique pour les data connectors.
- Les e-mails inattendus sur l'adresse de support viennent souvent d'un groupe ou d'une liste de diffusion du fournisseur de messagerie. Éviter les groupes pour la redirection (mauvaise identification de l'expéditeur et du fil); préférer le routage du fournisseur.
- Point d'attention (point d'exclamation rouge sur un message) : en-tête Reply-To différent de From ou expéditeur non vérifié, signal de risque et non preuve de malveillance. Orange ou rouge sur une image : lien non fiable. Liens non fiables en orange, de confiance sur fond blanc.

Sources : https://www.intercom.com/help/en/articles/8838656-inbox-faqs, https://www.intercom.com/help/en/articles/8838326-conversations-faqs

---

## 22. Échecs d'envoi d'e-mails, rebonds, notifications

**Échecs d'envoi.** Quand le fournisseur du destinataire refuse, Intercom ajoute une note dans la conversation avec le message d'erreur et l'adresse (la note ne rouvre pas une conversation fermée). Ce sont des problèmes côté destinataire. Codes fréquents : 421-4.7.28 (limitation temporaire d'un grand fournisseur, SPF/DKIM et montée en charge), 550 Email Blocked (liste de blocage tierce), 550 5.4.1, 550-5.1.1 et 550 5.1.10 (adresse inexistante), 550-5.7.1 (politique d'authentification ou de spam : SPF, DKIM, DMARC, liste d'autorisation), 552-5.2.2 (boîte pleine), 554-5.4.4 et 554-5.4.7 (aucune route de remise), 554 5.2.121 (limite d'envois par heure d'un expéditeur vers un même destinataire, parfois étiquetée « mailbox full »). Boîte pleine : nouvelles tentatives pendant une fenêtre, pas de suppression automatique; si elle persiste, rebond définitif. « Too old » : abandon après huit heures de tentatives.
- **Désabonnement par signalement spam** : un contact qui marque un e-mail comme spam est désabonné et bloqué en sortie (message trompeur possible, par exemple « mailbox full »); il faut son consentement pour le réabonner depuis son profil. Distinct de la liste des rebonds.
- **Liste des rebonds** (hard bounce, ajout automatique) : seul le support d'Intercom peut retirer une adresse (Messenger, avec l'adresse et la confirmation que le problème est réglé; 1 à 3 jours ouvrés). Si l'adresse n'est plus valide, purger le contact.
- « This message failed to send. Click to retry. » : souvent un utilisateur ou lead archivé. Pour envoyer, il faut un contact existant.
- Adresses ignorées (Ignored Addresses) : à vérifier si des destinataires manquent des fils.

**Notifications aux clients.**
- Push mobile : délai de 10 secondes (aucun envoi si lu avant), vitesse variable. E-mail : délai de 3 minutes (si activé), regroupant plusieurs réponses; rien si lu avant. Notifications e-mail seulement pour les conversations déjà répondues par un équipier; un chat sortant seul n'en envoie pas. Telegram : toujours éligible (pas d'accusé de lecture).
- Un client qui répond à l'e-mail fait passer la conversation en canal e-mail; elle ne revient au Messenger que si le client y continue.
- Les messages automatiques de workflows (par exemple une relance de bot) n'envoient pas d'e-mail; contournement : data connector vers un service d'e-mail externe. Exception : CSAT déclenché par changement d'état, prioritaire par e-mail après 3 minutes.
- Réglage : Settings > Channels > Email > Email settings, Email notifications; pour les tickets, « Ticket updates » (désactiver coupe les e-mails d'état) distinct de « Conversation updates ».
- Notifications de tickets : un e-mail si la mise à jour d'état n'est pas vue après 3 minutes (la soumission d'un nouveau ticket envoie immédiatement); seulement pour les tickets partagés avec l'utilisateur (pas back-office); et seulement pour les états où la notification client est activée (Settings > Helpdesk > Ticket states). Sinon le changement apparaît dans le Messenger et le portail des tickets sans notification proactive. Une notification simple « Ticket has been updated » est affichée dans l'application.
- Adresses d'envoi : réponses d'équipiers depuis « Teammate replies from » (Reply addresses); bots, workflows, enquêtes CSAT et Fin depuis « Fin replies from », valable pour toutes les marques. Les équipiers qui répondent depuis leur boîte e-mail sont vus comme des clients (peut déclencher Fin et les automatisations). Vérifier la redirection de la première adresse configurée.
- Notifications sans contenu (contentless) et suppression de l'historique de conversation dans les e-mails possibles. Si le contenu est retiré des notifications, les clients qui écrivent depuis une application mobile n'en reçoivent plus (e-mail de nouvelle réponse seulement avec contenu).
- E-mails d'équipiers : pied « sent from Intercom » non retirable. Pied client « Powered by Intercom » : réglage Intercom Attribution Message (Settings > Workspace > General), désactivable sur Advanced et Expert. Les liens sortants sont suivis (clics), ajouter des UTM pour le détail.
- Notifications dans le navigateur (toujours immédiates, audio pour tout message d'équipier), empilement et priorisation dans l'application web (boutons interactifs, aperçus d'images).

Sources : https://www.intercom.com/help/en/articles/9465187-why-did-a-message-delivery-fail-from-the-inbox, https://www.intercom.com/help/en/articles/250-push-email-chat-and-post-notifications-for-customers, https://www.intercom.com/help/en/articles/8838326-conversations-faqs

---

## 23. Application mobile Intercom Conversations (iOS et Android)

En mode maintenance : seuls des problèmes graves et répandus sont traités, aucune nouvelle fonction. Possible : répondre, noter et mentionner, réassigner, snoozer (sans « jusqu'à lundi » ni « pour un mois »), fermer, priorité, tags de conversation et d'utilisateur (création possible, pas modification ni suppression), macros (actions non appliquées, contenu inséré), articles (sans suggestions), GIFs, images, recherche, profils utilisateurs, historique (conversations seulement), boîtes d'équipe et d'équipier, mentions (sans filtre lu/non lu), tri par attente la plus longue, bascule d'away et réassignation pour soi seul, notifications push, connexion SAML SSO, suppression d'une partie de conversation, création de conversation (in-app, e-mail, SMS).
Impossible : créer un ticket, convertir en ticket, lier un tracker (seuls les tickets clients sont accessibles; back-office et tracker se gèrent sur le web), éditer des macros, planifier une réunion, joindre un fichier, rapports, règles d'assignation, permissions, équipes, télécharger les vidéos des clients, Copilot, mode sombre, traductions IA, partager des apps, changer ses préférences d'assignation en répondant. Connecté à plusieurs espaces : toucher une notification d'un autre espace bascule l'application sur celui-ci durablement; vérifier dans l'onglet Settings.

Source : https://www.intercom.com/help/en/articles/447-respond-to-users-and-visitors-on-the-go-with-the-intercom-conversations-app

---

## 24. Autres éléments de l'Inbox (FAQ)

- Raccourcis clavier : Cmd/Ctrl+K ouvre le menu d'actions, section Keyboard shortcuts; non personnalisables ni désactivables. Fonctionnent sur QWERTY anglais, AZERTY français et d'autres claviers dans Chrome ou Edge.
- Une vue qui filtre sur « team assigned » montre tout ce qui est assigné à l'équipe, y compris aux équipiers; la boîte d'équipe n'affiche que le non assigné à un équipier : ajouter la règle « Teammate Assigned is None ». Une vue ne filtre que par état ouvert, snoozed ou fermé à la fois. Dupliquer une vue : survol, icône de duplication.
- Dans le panneau de lecture, une conversation fermée par un collègue reste ouverte jusqu'à navigation (`K` pour la suivante) : comportement voulu.
- Voix : pas de message vocal sortant sauf WhatsApp (note vocale native). Dictate (micro du compositeur, jusqu'à 2 minutes, sauf WhatsApp) transcrit en texte modifiable, aucun audio envoyé.
- Espaces et indentations sont normalisés dans les messages (utiliser sauts de ligne et listes). Blocs de code rendus avec coloration, numéros de ligne et copie.
- Données utilisateur persistantes d'une conversation à l'autre : les attributs de personne se réutilisent; pour des données propres à une conversation, utiliser un attribut de conversation.
- Plusieurs entreprises par utilisateur : pas d'association par défaut (« No company »), sélection manuelle (section Conversation attributes, champ Company; boutons Copy ID et Open company page; en-tête d'un ticket pour les tickets). L'association automatique n'a lieu qu'à la création. L'API Update Conversation accepte `company_id`. Technique : mémoriser l'entreprise courante dans un attribut de personne via l'installation du Messenger, puis note automatique par workflow; pour un data connector, définir `company_id` du ticket par `PUT /tickets/{id}` (identifiant Intercom de l'entreprise, pas le vôtre) avant l'étape qui en a besoin.
- Avis et notes : l'API ne permet ni d'envoyer ni de modifier une notation, seulement de la lire (passer par workflows ou Simple automations). `conversation_rating.rating` (humain) et `ai_agent.rating` (Fin, rempli si `fin_participated` est vrai) sont distincts; avant l'API 2.15, un Away & Reassign qui crée un second CSAT sans réponse peut rendre `rating` nul; utiliser 2.15 ou plus.
- Webhooks utiles : `conversation.user.created` (client ouvre), `conversation.admin.single.created` (équipier ouvre), `conversation.deleted`, `conversation.admin.closed` (toute fermeture, y compris par Fin ou un workflow, car les actions de Fin comptent comme actions d'administrateur).
- Fermeture automatique : workflow de fermeture selon critères.
- Copilot et Details : onglets en haut de la barre latérale droite; touche `]` masque le panneau.
- Conversation absente d'une vue ou d'une recherche : souvent contact supprimé (restauration possible dans la fenêtre de rétention), ou réassignation.
- Retour d'expérience Intercom (guide de bonnes pratiques d'assistance) : ton humain, répondre vite même sans solution, personnaliser les macros, expliquer de plusieurs façons, ne pas trop promettre, invitation à revenir, savoir son produit, viser la résolution et non « inbox zero », rester patient, ne rien présumer, anticiper les questions suivantes.

Sources : https://www.intercom.com/help/en/articles/8838656-inbox-faqs, https://www.intercom.com/help/en/articles/8838326-conversations-faqs, https://www.intercom.com/help/en/articles/198-our-best-practice-guide-to-customer-support

---

## 25. Copilot (assistant IA de l'équipier dans l'Inbox)

**Ce que c'est.** Un assistant personnel de l'équipier, dans l'onglet Copilot de la barre latérale droite d'une conversation ou d'un ticket (ou via texte sélectionné puis Ask Copilot, ou Cmd/Ctrl+K puis « Ask Copilot »). Il répond à partir des sources de connaissance activées, sans être visible du client. On peut aussi lui poser des questions internes (réponse marquée en jaune avec symbole « internal », avertissement avant l'ajout au compositeur).

**Sources utilisables** : articles publics du Help Center, articles internes (créés, synchronisés ou importés dans le Knowledge Hub), sites web synchronisés, snippets, PDF, conversations passées (4 derniers mois de chats et tickets clients, pas les e-mails; notes comprises; ingestion quotidienne d'un sous-ensemble sélectionné), tickets clients (4 derniers mois). Ne servent pas : tickets back-office et tracker, Custom Answers de Fin, contenus multimédia (images et vidéos non lus). L'historique peut être limité aux équipiers les plus expérimentés. Les sources se gèrent dans Knowledge > Sources (historique et macros peuvent être activés ou non), l'état Copilot par contenu dans Knowledge > Content. Pas de ciblage de contenu par équipe ou équipier. Un article interne n'est utilisé que si la langue de l'article correspond à celle de son contenu. Mise à jour des articles créés dans Intercom en moins d'une heure; contenus synchronisés selon la source.

**Utilisation.** Filtrer par source (réinitialisé en quittant ou rechargeant), questions de suivi dans le même fil, réponse directe avec sources pertinentes en dessous. Vérifier : survol ou clic d'une source (aperçu, passages surlignés en jaune sauf pages web et PDF), See all. Envoyer : Add to composer, ou « Add to composer & modify » sur certains plans (ton personnel, plus amical, plus formel, reformuler, développer, traduire, ajouter comme note). Enregistrer comme macro. Copilot propose aussi des macros (avec formulaire si champs). Ne fait pas : résumer la conversation (utiliser AI Summarize), exécuter des instructions libres (type « raccourcis ça »), répondre sur le client ou son entreprise, s'améliorer par l'usage (il ne s'entraîne pas, seul le contenu compte).

**Langues.** 45 langues : arabe, bengali, bosniaque, portugais brésilien, bulgare, catalan, croate, tchèque, danois, néerlandais, anglais, estonien, finnois, français, allemand, allemand (formel), grec, hébreu, hindi, hongrois, indonésien, italien, japonais, coréen, letton, lituanien, malais, mongol, norvégien, persan, polonais, portugais, roumain, russe, serbe, chinois simplifié, slovène, espagnol, swahili, suédois, thaï, chinois traditionnel, turc, ukrainien, vietnamien. Il répond dans la langue de la question (repli sur la langue de la conversation, puis de l'espace) et cherche seulement dans le contenu de cette langue; il ne traduit pas le contenu existant et ne répond dans une langue que si le Messenger et le contenu sont localisés pour elle. Conseil : si l'historique est surtout en anglais, poser la question en anglais puis traduire avec AI compose, Translate.

**Offres et prix.** Disponible sur tous les nouveaux plans et la plupart des anciens. Chaque équipier (Full seat) a 10 conversations ou tickets par mois inclus; au-delà, Copilot arrête de répondre à cet équipier sans facturation, jusqu'à l'achat de l'usage illimité. Une question sans réponse ne consomme pas l'inclus. Une utilisation sur un ticket back-office consomme une conversation incluse mais n'est pas comptée dans « Conversations using AI Copilot ». Usage illimité : option par siège, 35 USD par mois par équipier, ou 29 USD par mois en abonnement annuel (prix au 01.12.2026, à revérifier), achetable pour certains équipiers seulement; inclut aussi l'usage illimité des traductions IA de l'Inbox. Chaque équipier se règle en illimité, inclus ou désactivé dans les réglages d'équipier.

**Données et conformité.** Espaces hébergés dans l'UE : traitement des données en Europe. Espaces hébergés en Australie : utilisation possible mais traitement encore aux États-Unis. Il faut accepter les Additional Product Terms for AI Products/Features (déjà acceptés si l'on utilise Fin, des fonctions IA de l'Inbox ou un plan actuel). Désactivation de toutes les fonctions IA de l'Inbox : Settings > AI & Automation > Inbox AI. Ne fonctionne pas sur des conversations de démonstration. Les modèles ne sont pas parfaits, les sources et la modification dans le compositeur sont les garde-fous.

**Mise en route recommandée.** Rendre les connaissances disponibles (Knowledge Hub), tester soi-même, former une équipe pilote d'agents expérimentés, activer pour tous, optimiser en continu : architecture d'information en dossiers, relecture de contenu par propriétaire (80/20 sur les contenus les plus vus), format pour l'IA (titres, tableaux et listes, pas d'ambiguïté, reformuler les questions, contexte pour les médias), rapport « Searches with no results » pour les lacunes, boucle de retour via tickets back-office, tag « Missing Knowledge ». La synchronisation avec des outils de connaissances tiers est possible.

**Rapports.** Rapport Copilot et jeu de données utilisables dans des rapports personnalisés : questions, réponses, sources (drill-in), pourcentage de conversations assistées (seulement celles qui ont au moins une réponse client et une réponse d'équipier, clients et tickets clients seulement), part des réponses copiées. Pas de rapport sur ce qui a effectivement été envoyé au client. Mesure d'impact : enquêtes (satisfaction, efficacité, heures gagnées, ressenti) et usage; résultats de la bêta d'Intercom : 93 % plus efficaces, 88 % ne pourraient plus s'en passer; exemple chiffré d'un retour sur investissement de 4,7 fois pour un siège illimité (hypothèse d'Intercom).

Sources : https://www.intercom.com/help/en/articles/9121374-copilot-explained, https://www.intercom.com/help/en/articles/9121373-prepare-your-workspace-for-copilot, https://www.intercom.com/help/en/articles/8587194-how-to-use-copilot, https://www.intercom.com/help/en/articles/9121380-copilot-tips-and-best-practices, https://www.intercom.com/help/en/articles/9311217-multilingual-copilot, https://www.intercom.com/help/en/articles/9121381-copilot-faqs, https://www.intercom.com/help/en/articles/9447924-measuring-the-impact-of-copilot

---

## Pour MEGGA

**Ce qui est directement transposable à l'espace Intercom de support@megga.ai (petite équipe de deux associés).**
- L'Inbox avec une seule boîte d'équipe en assignation manuelle (défaut) suffit à deux personnes. Balanced assignment, limites par canal et par boîte, routage par compétences, automatic away mode, tableau de bord en temps réel, Holiday Office Hours et SLAs de téléphone exigent le plan Expert; round robin demande Advanced ou Expert. Les Workflows (assignation, tags, priorité, SLA, fermeture automatique, détection de spam) ne sont pas dans tous les plans.
- Un tri par « Waiting since » croissant, la priorité en cinq niveaux, les macros avec champs à remplir et le snooze couvrent l'essentiel du traitement quotidien sans plan élevé. Les macros avec champs et l'insertion dans l'objet d'un e-mail ne sont que dans la nouvelle Inbox.
- Les SLAs se saisissent en heures et suivent les heures de bureau : pour MEGGA (clients en francs suisses et euros), définir les horaires et les jours fériés suisses et européens avant de promettre une cible; une promesse chiffrée de délai reste à décider par l'équipe, pas par l'agent.
- Les CvDAs permettent de reprendre l'identifiant de support `MG-XXXX-XXXX` : un attribut texte de conversation (limite de 250 attributs texte) ou une recherche par texte en guillemets; la recherche par numéro ne retrouve que du texte présent dans les messages, pas des données clients, d'où l'intérêt d'un attribut personnalisé filtrable (comme pour un numéro de téléphone). Les attributs de personne persistent d'une conversation à l'autre, les attributs de conversation non.
- Les data connectors (appel API depuis une macro ou un workflow) et l'API Intercom (assignation, tags, notes, priorité, fermeture, `company_id`) sont les points d'accroche pour relier l'Inbox à la console (retrouver un titulaire, voir ses factures) et à Stripe. Webhooks utiles pour un agent externe : `conversation.user.created`, `conversation.admin.replied`, `conversation.admin.closed` (inclut les fermetures par Fin), `conversation.deleted`.
- Une action de macro ou de workflow ne doit jamais exécuter côté Intercom un remboursement, un avoir ou une pause de service : ces actes restent dans la console et chez Stripe, avec le motif et l'accord d'un associé au-delà de 50.

**Ce qu'il ne faut pas confier à l'Inbox ni à Copilot.**
- Le contenu de l'agent d'un titulaire (ce qu'il lit, écrit, retient). Les conversations de support, notes, pièces jointes et historiques de Copilot (4 mois, notes comprises) sont des données traitées par Intercom; ne pas y faire entrer de contenu de l'agent. Les clients de MEGGA peuvent écrire n'importe quoi dans une conversation : prévoir que l'agent de support ne demande ni mot de passe, ni contenu d'agent, ni carte, et ne propose que de décrire le problème et d'ouvrir un accès limité et court si nécessaire.
- Les identifiants Stripe et toute donnée de carte. Les messages de workflows et de Fin ne doivent contenir ni facture complète ni identifiant de paiement.
- Copilot ne résume pas la conversation, ne connaît pas le client et ne répond que depuis les sources activées : il ne remplace pas la console pour les faits de compte.

**Risques et points d'attention.**
- Pièces jointes : le scan couvre les types par défaut; les archives et exécutables posent problème (exécutables jamais autorisés, archives protégées par mot de passe non scannées). Les captures d'écran d'un client peuvent contenir du contenu d'agent : informer le client avant ouverture et ne pas les conserver au-delà du besoin.
- Suppression et nLPD/RGPD : la suppression d'une conversation passe uniquement par l'API (`DELETE conversations/{id}`), avec ou sans conservation des métriques (les CvDAs sont supprimées des rapports dans les deux cas du mode avec métriques). Supprimer ou archiver le contact supprime ses conversations, tickets et side conversations; l'archivage est une suppression douce restaurable, la suppression définitive est récupérable seulement par le support Intercom sous 7 jours. Le contenu d'un message supprimé ne revient pas, mais l'e-mail déjà envoyé reste chez le destinataire (liens de fichiers révoqués). Les journaux d'activité et exports (macros, transcripts) sont eux aussi des copies à compter dans l'effacement.
- Hébergement : Copilot est utilisable en hébergement UE avec traitement des données en Europe; en hébergement Australie le traitement reste aux États-Unis. La page ne donne pas d'information sur la région pour la Suisse; à vérifier avant tout transfert de données de clients suisses.
- Spam et fausses alertes : le filtre peut retenir de vrais e-mails (dossier Spam, motifs « Too many emails » et auto-répondeur); ajouter les expéditeurs de confiance de MEGGA (adresses de Stripe pour les reçus, console, la porte). Les e-mails de notification de l'espace sont distincts des e-mails de Stripe et de ceux de la porte (fin d'essai, renouvellement, paiement refusé) : ne pas les confondre dans l'Inbox ni les envoyer depuis la même adresse sans y penser. Une réponse à un e-mail de notification fait passer la conversation en canal e-mail.
- Rebonds : une adresse sur la liste des rebonds ou désabonnée pour spam ne reçoit plus rien; seule la procédure du support d'Intercom la retire (1 à 3 jours ouvrés). Un message de « boîte pleine » peut masquer un signalement en spam.
- Fin et les automatisations utilisent l'adresse « Fin replies from » pour tous les messages de bot, de CSAT et de Fin, et un e-mail envoyé depuis la boîte personnelle d'un équipier est vu comme message client (peut déclencher Fin). Les réponses d'équipier passent par l'Inbox.
- Les liens : les avertissements de lien et le blocage d'Intercom ne remplacent pas la vigilance; le réglage « Strip links from emails » réduit le risque d'hameçonnage mais retire aussi les liens utiles.
- Notifications : 3 minutes avant l'e-mail de notification, 10 secondes avant le push; les messages automatiques de workflows n'envoient pas d'e-mail (une relance de bot n'atteint pas un client hors ligne).
- Application mobile des équipiers en mode maintenance, sans tickets back-office ni Copilot : les deux associés ne devraient pas compter dessus pour tout.

**Coûts relevés (prix au 01.12.2026, à revérifier).** Copilot illimité : 35 USD par mois par équipier, 29 USD par mois en annuel; 10 conversations par mois par équipier incluses. Fin Operator est inclus dans l'option Pro (non détaillée ici). Aucun autre prix n'est donné dans ce lot; les tarifs des plans Advanced et Expert, qui conditionnent la plupart des fonctions de charge, de SLA téléphoniques et de jours fériés, sont à relever dans la partie plans et tarifs de la documentation.
