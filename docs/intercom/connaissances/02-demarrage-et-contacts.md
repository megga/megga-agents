# Mise en route d'Intercom et contacts

Relevé le 01.12.2026 d'après la documentation officielle d'Intercom.

Cette fiche couvre la mise en route d'un espace de travail (workspace), l'équipe, les réglages de base, le Messenger, puis les contacts (users, leads, visitors, companies), les attributs, événements, segments, tags, identifiants, imports et exports.

## 1. Parcours officiel de démarrage (Getting started)

Le guide officiel découpe la mise en route en six étapes, les deux dernières facultatives.

1. Connecter les clients : installer le Messenger (deux extraits de code : pour les visiteurs, pour les utilisateurs connectés ; il est recommandé d'installer les deux), le personnaliser (apparence de marque, horaires, gestion des conversations entrantes), brancher l'e-mail, le téléphone, le SMS, WhatsApp, Instagram, Facebook. Le Messenger ne fonctionne qu'avec un essai ou un abonnement actif.
2. Équipe : créer des rôles personnalisés (jeux de permissions réutilisables) puis ajouter les teammates. Les lite seats (sièges légers pour collaborer avec des gens hors support) n'existent que sur les offres Advanced et Expert.
3. Base de connaissances : articles publics (créés, synchronisés ou importés depuis Zendesk), Help Center à la marque, contenu activé pour Fin, articles internes (Confluence, Guru, Notion) activés pour Copilot. Intercom affirme qu'un bon contenu permet d'automatiser plus de 50 % des conversations entrantes (chiffre de communication du fournisseur).
4. Fin AI Agent : activer le contenu, tester dans l'aperçu interactif du Messenger, puis exposer Fin à un public restreint (collègues ou groupe de clients) via des règles d'audience avant le déploiement général.
5. Applications (facultatif) : App Store avec CRM (Salesforce, Pipedrive, HubSpot), enrichissement (Segment, Amplitude, Mixpanel, Stripe), automatisation (Slack, Zapier, Tray, Tonkean, Asana, Monday.com), suivi de tickets (Jira, GitHub), agenda (Google Calendar, Outlook, Calendly), et des apps gratuites (Quick Links, Article Inserter, Google Meet, Content Showcase). Planifier les données personnalisées.
6. Messages sortants (facultatif) : e-mail, chat, bannières et info-bulles sont inclus sur toutes les offres ; enquêtes, product tours et campagnes Series demandent l'option Proactive Support Plus.

E-mail : pour de bons taux d'ouverture, vérifier le domaine d'envoi (domaine personnalisé), autoriser la redirection des e-mails entrants vers Intercom et configurer l'adresse d'expéditeur (sender address) pour que les réponses partent de la même adresse que celle qui a été contactée.

Sources : https://www.intercom.com/help/en/articles/9639255-getting-started-with-intercom.md

## 2. Configuration de l'Inbox

Ordre conseillé : définir horaires et délais de réponse, structurer l'Inbox, distinguer conversations et tickets, créer macros et automatisations, capturer des données de reporting.

- Horaires et délais de réponse : valeurs par défaut du workspace, puis surcharges par équipe et par région dans les team inboxes.
- Structure suggérée : par canal, par sujet, par niveau de compétence ou par région.
- Inbox views : jeux de filtres enregistrés, rangeables dans des dossiers personnalisés. Certaines vues exigent d'avoir déjà des attributs de conversation.
- Team inboxes (offres Advanced et Expert seulement) : inbox dédiée par équipe, gestion de charge (workload management), limite d'attribution par agent, attribution automatique, SLA par équipe. Méthode d'attribution conseillée : "balanced assignment" avec une limite de départ de 3 conversations par agent.
- Conversations contre tickets : une conversation naît d'un message sur un canal (chat, e-mail, téléphone) ; un ticket naît d'un formulaire de ticket ou de l'ouverture manuelle depuis l'Inbox, pour les demandes longues, à investigation ou à plusieurs étapes. Trois catégories de tickets existent (Customer, Back-office, Tracker, voir la documentation des tickets) avec des visibilités différentes.
- Types de ticket : chacun a ses propres attributs (qui forment le formulaire). Exemple officiel : catégorie Customer ticket, type Insurance Claim, attributs numéro de police, détails, contact, pièces. Fin AI Autofill peut préremplir certains champs à la création depuis l'Inbox. Les types se modifient dans les réglages du workspace.
- Changer le type d'un ticket après création : dans la barre latérale, section Ticket Attributes, choisir un nouveau type, uniquement dans la même catégorie ; réviser les détails puis Confirm ; les attributs de même nom et même type gardent leur valeur ; un événement est enregistré dans la conversation et le client voit le changement.
- États de ticket : quatre comportements fixes (Submitted, In progress, Waiting on customer, Resolved). On ne peut pas changer leur comportement, mais on peut renommer chaque état par type de ticket (ex. Submitted devient "Issue logged"). Le libellé est visible du client si le ticket est partagé.
- Macros : réponses enregistrées qui peuvent déclencher des actions (assigner, taguer, snoozer, fermer).
- Inbox automations via Workflows : offres Advanced et Expert seulement.
- Données : attributs de conversation (type de demande, urgence, segment client) et tags servent aux vues et aux rapports.

Sources : https://www.intercom.com/help/en/articles/10223008-setting-up-the-inbox.md

## 3. Contenu pour le libre-service et l'IA

- Le Knowledge Hub gère tout le contenu qui alimente le Help Center (public, 24 h sur 24), Fin (agent IA) et Copilot (assistant des teammates).
- Stratégie : commencer par le Help Center. Au moins 2 collections de 3 articles chacune pour démarrer. Un article n'est pas trouvable dans la recherche du Help Center tant qu'il n'est pas dans une collection.
- Habillage : importeur de marque (reprend le style du site), couleurs, polices, mise en page, pied de page, domaine personnalisé. Mise en ligne par un réglage, après vérification que tout est publié et classé.
- Types de contenu pour l'IA : articles publics, articles internes, snippets, sites web, PDF, conversations passées. Organisation en dossiers (par produit ou par propriétaire du contenu), choix de ce que Fin et Copilot peuvent lire, content tagging.
- Audiences de contenu pour Fin : on peut limiter un contenu à certains clients (ex. VIP). Fin respecte les règles d'audience posées sur les articles du Help Center, et on peut ajouter des audiences spécifiques à Fin applicables à n'importe quel type de contenu.
- Amélioration continue : rapport Articles (engagement, conversations lancées depuis un article, recherches sans résultat), Suggestions pilotées par l'IA, tableau de bord Optimize (requêtes d'information résolues par Fin), analyse de Copilot.

Sources : https://www.intercom.com/help/en/articles/10268495-creating-content-for-self-serve-and-ai-powered-support.md

## 4. IA et automatisation (vue d'ensemble)

Trois piliers : Workflows (automatisations), Fin (agent IA), Copilot (assistant en Inbox). La plupart des fonctions du guide sont incluses dans l'offre Essential, mais Workflows n'existe que sur Advanced et Expert.

- Ordre conseillé quand Fin prend la première réponse : former Fin sur le contenu (rédigé pour le raisonnement IA), régler l'Inbox pour des transferts depuis l'IA, puis construire les workflows d'escalade.
- Workflows de base : déclencheur "customer sends any message" pour assigner ; "customer visits a page" pour démarrer une conversation proactive ; SLA ; gestion des conversations inactives ; enquête CSAT à la clôture.
- Fin : ajouter et choisir le contenu, identité de marque, Guidance (ton et règles), message d'accueil dans le Messenger, aperçu et tests, déploiement sur chat et sur e-mail. Si Fin est utilisé dans Workflows, un workflow distinct pour l'e-mail et un pour le chat est recommandé.
- Data connectors : permettent à Fin de répondre avec des données d'un système externe disposant d'une API (statut de commande, abonnement), par exemple Shopify, Salesforce, Stripe, Jira ou un back-end maison.
- Fin multilingue : 45 langues, par traduction en temps réel du contenu existant ou par contenus traduits.
- Évaluation : Insights (taux d'implication, taux de résolution, CX Score), rapports personnalisés, Fin inbox en temps réel. On peut fixer alertes et limites strictes sur les résolutions facturées de Fin.
- Inbox AI : AI compose (reformuler, changer le ton, traduire, corriger), AI summarize (résumé avant transfert), AI autofill (titre et description de ticket).
- Copilot : accessible depuis la barre latérale droite de l'Inbox ; s'appuie sur conversations récentes, articles internes et publics, contenu externe. Usage inclus jusqu'à 10 conversations par mois et par teammate par défaut ; on peut accorder l'usage illimité ou le couper, réservé aux teammates avec siège complet (full seat).

Sources : https://www.intercom.com/help/en/articles/9638929-leveraging-ai-and-automation.md

## 5. Mesurer l'expérience client

- Indicateurs de base : CX Score, FRT (First Response Time), TTC (Time To Close), CSAT, NPS, métriques de qualité, taux de bugs.
- CX Score : note de 1 à 5 attribuée par l'IA après la fin de la conversation, sur toute la conversation (teammate, Fin, ou les deux), avec des raisons (qualité de réponse, effort client, émotion forte, retour produit ou politique). 4 et 5 comptent comme positifs. Couvre toutes les conversations éligibles sans enquête. Nécessite l'option Pro et l'usage de Fin pour couvrir toutes les conversations.
- Topics Explorer : CX Score et temps de traitement par sujet (topic).
- Rapports : Responsiveness pour FRT et TTC ; rapports prédéfinis ou personnalisés ; filtre par raison de CX Score, par type d'agent ou par teammate.
- Délai de réponse dynamique dans le Messenger : s'ajuste à la capacité réelle de l'équipe.
- Sortant : informer proactivement des pannes ou maintenances pour réduire les pics ; certains canaux sortants exigent Proactive Support Plus.
- Boucle de retour : réactions aux articles, tags de conversation, tickets Back-office pour signaler une amélioration de contenu.

Sources : https://www.intercom.com/help/en/articles/9638996-improving-your-customer-experience.md

## 6. Réglages du workspace

Page Settings (engrenage de la navigation principale), organisée en catégories colorées, avec recherche. Enregistrer avant de quitter une page. Les droits sont par teammate (Settings > Workspace > Teammates > Roles) : la plupart des réglages demandent le rôle Full access, la facturation une permission de facturation, la configuration du Messenger la permission "Can manage Messenger settings".

- General (Settings > Workspace > General) : nom du workspace (affecte l'Inbox, la navigation, les rapports), app ID unique (à copier pour les intégrations), fuseau horaire (influence toutes les fonctions temporelles), Customer-facing name optionnel (affiché dans Messenger, e-mails, SMS ; vide = nom du workspace). Limite de 191 caractères pour les deux noms. Les changements du nom client sont journalisés dans l'Activity log. Changer le nom du workspace exige deux permissions ensemble : "Can manage general and security settings" et "Can access workspace data", sinon la page peut ne pas charger ou l'enregistrement échouer.
- La variable `{{app.name}}` insère toujours le nom du workspace, jamais celui d'une marque (brand) ; choisir le modèle d'e-mail d'une marque ne change que l'habillage.
- Intercom attribution : retirer la mention Intercom du Messenger, des e-mails sortants et du Help Center, offres Advanced et Expert seulement.
- Teammates : onglets Teammates, Invited (invitations en attente, renvoi ou révocation), Roles (rôles personnalisés), SCIM Provisioning (si SCIM activé dans la sécurité), Activity logs.
- Office hours : par défaut et par équipe, avec délais de réponse affichés dans le Messenger. Les exceptions d'horaires doivent être ajoutées à l'horaire par défaut pour que Workflows les reconnaisse.
- Brands (Settings > Workspace > Brands) : nom, style de Messenger, Help Center et adresse e-mail par défaut propres à chaque marque.
- Security (Settings > Workspace > Security), quatre onglets : Workspace (SSO via fournisseur d'identité, restriction par adresses IP, durée de session), Messenger (vérification d'identité par JSON Web Tokens), Attachments (qui peut envoyer des pièces jointes, avec règles d'audience), Customer authentication (quand le client est vérifié avant que les Data connectors n'exécutent des requêtes externes dans Fin, Workflows et l'Inbox).
- Multilingual (Settings > Workspace > Multilingual) : langue par défaut, langues supplémentaires, AI Inbox translations (traduction automatique des messages entrants pour les teammates).
- Les données People ont leurs réglages (onglets Attributes, Segments, Events, Lead qualification, Delete data, Blocked).

Langue de l'application Intercom : anglais, français, allemand, italien, japonais, portugais brésilien, espagnol. Choix par profil sans effet sur les autres teammates. Statut : localisés (connexion, Home, Reports, Messenger), en grande partie (Inbox, Contacts, Knowledge, Settings, Billing), en partie (Outbound, Fin AI Agent), non localisé (App Store). Les invitations peuvent être envoyées dans la langue du destinataire.

Sources : https://www.intercom.com/help/en/articles/15432088-your-workspace-settings.md, https://www.intercom.com/help/en/articles/9385650-your-workspace-settings.md, https://www.intercom.com/help/en/articles/7035581-use-intercom-in-your-preferred-language.md

## 7. Inviter des teammates pendant l'essai

- Settings > Workspace > Teammates > Add new teammate : e-mails séparés par des virgules, ou "Create invite link" (copié dans le presse-papiers).
- Le lien unique n'existe que pendant l'essai gratuit de 14 jours et expire après 3 jours (régénérable ou désactivable dans la même page). L'invité doit s'inscrire avec une adresse du même domaine que celle de l'inscription du workspace.
- Les inscrits par lien ont des droits limités : pas de "Can manage general and security settings", pas de "Can manage teammates, seats and permissions", pas de "Can manage Billing settings". Modifiables ensuite.
- L'envoi d'invitations peut être restreint pendant la revue d'un nouveau workspace ou quand l'envoi d'e-mails est suspendu.
- À l'invitation on peut préaffecter une team inbox Primary et des inboxes Secondary : seules les inboxes à attribution Balanced sont éligibles en secondaire ; une invitation groupée applique les mêmes inboxes à tous ; la configuration n'est plus modifiable après envoi ; elle est ignorée si l'invitation n'inclut pas l'accès général à l'Inbox.
- Dépannage : rafraîchir, vérifier permissions et adresses, vider le cache ou changer de navigateur.

Sources : https://www.intercom.com/help/en/articles/9774223-invite-teammates-during-your-free-trial.md

## 8. Gérer les teammates : ajout, retrait, export

Droits requis : admin ou propriétaire du workspace.

Ajout :
- Settings > Workspace > Teammates > Add new > Add new teammates, e-mails séparés par des virgules, puis Continue and set permissions. Permissions groupées par fonction, boutons Allow all et Restrict all, puis Send invites.
- Le lien d'invitation peut aussi se copier depuis l'onglet Invited (icône de copie) et se partager par Slack, WhatsApp, etc. Un rappel part vers l'inviteur seul (pas tous les teammates) après 3 jours sans acceptation, avec la liste des liens.
- Une invitation n'est utilisable que par l'adresse exacte invitée. Si la personne est connectée avec un autre compte, erreur "invitation not valid" : se déconnecter ou utiliser une fenêtre privée. Pour révoquer : Revoke à l'extrémité droite de la ligne (faire défiler horizontalement si caché).
- Ajout en masse : réservé à l'offre Expert (coller une liste d'adresses, ou Import teammates avec un CSV d'une seule colonne d'e-mails).
- Accepter une invitation : bouton "Join your team" dans l'e-mail (vérifier les spams), puis création de compte (nom, e-mail prérempli, mot de passe) ou connexion par Google Sign-On ou SAML SSO ; le workspace peut imposer l'une de ces méthodes. Erreur "Email has already been taken" : un compte existe, il faut se connecter, pas s'inscrire, puis accepter avec la même adresse.

Mise à jour en masse (Bulk teammate update) : fonction à faire activer par le support. Settings > Workspace > Teammates > New teammate > Bulk teammate update. Le CSV ne doit contenir que ces colonnes : `email`, `role`, `primary_team_inboxes`, `secondary_team_inboxes` (facultative, charge équilibrée obligatoire), `conversation_assignment_limit` (0 = sans limite), `ticket_assignment_limit` (0 = sans limite), `copilot_usage` (off, included ou unlimited ; si le rôle donne accès à Copilot, included ou unlimited, sinon off). Colonne en trop ou en-tête faux : erreur de validation. Les noms de rôle et d'inbox doivent correspondre exactement ; éviter les virgules dans les noms d'équipe. Erreurs affichées en bout de ligne ; si OK, Confirm. Résultats à vérifier dans Settings > Workspace > Teammates et Settings > Inbox > Assignments (onglet Teammate assignment limit).

Retrait d'un teammate (Settings > Workspace > Teammates, Edit, Remove teammate) :
- Le retrait désactive l'accès mais conserve les données (conformité RGPD) ; les références dans les anciennes conversations restent. La suppression définitive des données d'un teammate est un autre parcours.
- Toutes ses conversations (ouvertes, snoozées, fermées) passent au nouvel assigné choisi ou à "non assigné". Les conversations non mises à jour depuis plus de deux ans ne sont pas réassignées.
- Effet sur les rapports : pic d'assignations le jour du retrait. Pour pouvoir l'exclure, taguer les conversations avant le retrait (filtre Inbox par teammate, statut All, édition en masse, tag du type "reassigned-on-removal"), puis exclure ce tag sur le graphique concerné, sur une plage de dates serrée. Exclure le tag masque toute la conversation de ce graphique.
- Les métriques des teammates supprimés disparaissent du rapport Team performance ; les rapports filtrés par "Teammate assigned" (qui équivaut à "Teammate currently assigned") changent, ceux filtrés par "Teammate" ou "Teammate replied" ne changent pas.
- Irréversible, mais on peut réinviter la même adresse (les conversations réassignées ne reviennent pas). Retrait un par un, pas de retrait groupé. Le siège redevient en général disponible sous 24 heures.
- La liste "Reassign owner of reports to" n'affiche que les teammates ayant la permission "Can create, edit and internally share Reports".

Admin ID : visible dans l'URL du profil du teammate (utile pour l'API et les CSV). Export CSV (bouton Export CSV) : Name, Email, Has Inbox Seat, Last Active date (quasi temps réel), 2FA, Teammate URL, Roles ; limité au workspace courant.

Sources : https://www.intercom.com/help/en/articles/280-add-remove-delete-or-export-a-teammate.md, https://www.intercom.com/help/en/articles/7169398-accept-an-invite-to-an-intercom-workspace.md

## 9. Teammate Alias (identité masquée)

But : protéger l'identité réelle d'un teammate face aux users et leads.
- Réglage par profil : Profile > Edit > case "Hide identity from users", puis nom d'alias (seule information obligatoire). Valable pour le workspace courant seulement.
- Alias email facultatif : choisi parmi les adresses du workspace ; il faut une adresse de support non personnelle authentifiée. L'en-tête From utilise l'alias ; le Reply-To est de la forme `{Alias name}@{workspace}.intercom-mail.com` (domaine personnalisé impossible pour le Reply-To). Pour que l'alias serve de From, Settings > Channels > Email > Email settings > Reply addresses doit être sur "Teammate email address" ; avec "Inbound address", seul le nom d'affichage change.
- Alias par défaut pour tous : Settings > Workspace > General, "Default teammate alias", Enable default alias, nom affiché (ex. Support Specialist). L'alias personnel prime. Il ne masque pas les adresses e-mail.
- Photo : depuis octobre 2026, avec un alias actif, le Messenger masque photo, couleur d'avatar et présence ; le client voit la première lettre de l'alias. Options : avatar partagé (PNG, GIF, JPEG, jusqu'à 15 Mo) ou "Show teammates' profile pictures while aliased" (statut en ligne toujours masqué).
- Ce que voit le client : articles avec le nom d'alias, e-mails "John from Acme", Messenger avec la lettre ou l'avatar. Les autres teammates voient toujours le vrai nom ; l'alias est visible dans la page Teammates des réglages.
- Piège : certaines modifications de profil (nom affiché, titre) peuvent désactiver silencieusement la case "Hide identity". Toujours la revérifier. Les messages déjà envoyés gardent l'identité réelle. Configurer l'alias avant toute interaction client.

Sources : https://www.intercom.com/help/en/articles/10576050-how-to-use-teammate-alias.md

## 10. Horaires d'ouverture et délais de réponse

- Office hours : Settings > Workspace > Office Hours. Par défaut non définis, donc disponibilité 24 h sur 24, 7 j sur 7. Une entrée s'applique à un jour, ou à Everyday, Weekdays (lundi à vendredi), Weekends ; on ne peut pas sélectionner plusieurs jours libres dans une entrée. Incréments de 30 minutes ; ajustement automatique à l'heure d'été ; gérables aussi par l'API REST. Après enregistrement, les jours identiques sont regroupés.
- Holidays & Closures : dates précises, jours fériés annuels récurrents, horaires réduits ou fermeture complète ; pris en compte dans les SLA et les délais.
- Estimation "de retour dans X" : toujours arrondie vers le haut, passe à "later" à partir de 4 heures. Les horaires s'affichent dans le fuseau du visiteur.
- Délais de réponse (Set reply times) : in a few minutes, in a few hours, in a day, délai personnalisé, ou Dynamic (médiane du premier délai de réponse sur 7 jours, recalculée chaque jour, uniquement sur nouvelles conversations entrantes et en incluant le temps des bots, donc différente du FRT des rapports ; moins de 5 conversations sur 7 jours : "replies as soon as they can"). Option Show queue position (équipes à attribution Balanced) : indicateur du type "#3 in queue".
- Priorités d'affichage : hors horaires, on voit les horaires ; sinon le délai. Les valeurs d'équipe l'emportent sur celles du workspace dès que la conversation est assignée à une équipe. Les valeurs d'équipe ne touchent que les messages de bot (Simple automations ou Workflows), pas l'en-tête du Messenger.
- Reply expectations : Settings > Channels > Messenger > Conversations > Reply expectations (afficher ; afficher seulement après assignation à une équipe, recommandé ; masquer). SDK mobiles : iOS 16.5.0 et plus, Android 15.6.0 et plus.
- Piège : le message "Waiting for a teammate" est piloté par l'automatisation simple "Share your typical reply time" (Fin AI Agent > Simple automations, onglets Users et Leads), pas par Reply expectations. Le launcher peut afficher des délais indépendamment ; sa désactivation passe par le support. Dans les Workflows, le délai n'apparaît que si l'étape "Show expected reply time" est présente.
- Special notice (Settings > Channels > Messenger > Conversations > Special notice) : bandeau en haut du Messenger en cas de pic, multilingue, avec liens et mise en forme ; non déplaçable.
- Horaires par teammate (Settings > Office hours > Teammate schedules) : seulement pour les rapports, pas pour le mode absent, SLA, snooze, réponses automatiques ni Workflows. Disponible sur les offres avec horaires personnalisés.
- Le client voit si le teammate est actif et s'il est en train d'écrire.

Sources : https://www.intercom.com/help/en/articles/732390-set-your-default-office-hours.md, https://www.intercom.com/help/en/articles/732436-share-your-expected-response-time.md

## 11. Marques multiples (brands) dans un workspace

- Disponible seulement sur l'offre Expert (ou l'ancienne offre Scale). Deux approches combinables : plusieurs workspaces (séparation complète des demandes, contacts, permissions) ou un seul workspace avec marques.
- Limites : jusqu'à 300 marques par workspace, noms uniques, un domaine de marque ne peut appartenir qu'à une marque, une marque peut couvrir 25 domaines au maximum.
- Personnalisable par marque : style du Messenger, e-mail (sans les tickets pour l'instant), Help Centers, notifications push, et Fin (identité avatar et nom, par Messenger et par e-mail).
- Réglage : Settings > Workspace > Brands. La marque par défaut porte le nom du workspace (modifiable dans General). New brand : nom visible du client, Help Center associé (un Help Center peut servir plusieurs marques ; pour une marque sans Help Center, créer un Help Center vide non publié), Default address (adresse d'expéditeur pour notifications et e-mails automatiques ; remplace l'ancienne "default reply address" ; ne pas réutiliser la même adresse que "Teammate replies from" ou "Fin replies from", sous peine d'identifier la mauvaise marque), Messenger styles, Additional Help Centers for Copilot and Fin AI Agent.
- Fin et marques : les Audiences (segments réutilisables bâtis sur les données People et Company) contrôlent le contenu, la Guidance et les Data connectors utilisables ; les Identities contrôlent avatar et nom, par marque, sur chat et e-mail. Tout ce qui n'est pas ciblé reste disponible pour "Everyone". Par défaut Fin ne lit que le Help Center de la marque active et le contenu sans marque (si les règles d'audience le permettent). Piège : une règle d'audience Brand compare l'identifiant interne de la marque, pas son nom ; une mauvaise correspondance exclut silencieusement l'article.
- La marque d'une conversation est un attribut de conversation : il faut qu'elle existe déjà. Les workflows qui s'évaluent avant le début de la conversation (ouverture d'une conversation dans le Messenger, visite de page) ou Fin Deploy ne peuvent pas s'appuyer sur Brand ; utiliser "Current page URL contains" à la place.
- Changer la marque : manuellement dans la barre latérale (Conversation attributes), ou par l'action de Workflows "Set brand override" (pas dans les Inbox Rules ; jamais par Macro). API REST version 2.16 et plus : paramètre `brand_id` à la création de conversation ; avant 2.16, impossible par l'API. Pour un e-mail, l'adresse d'expédition suivante devient celle de la marque ; il faut que "Reply addresses" soit sur Inbound address, sinon c'est l'adresse du workspace ou du teammate qui sert. Pour un SMS, le numéro d'origine est conservé même si la marque change.
- Rapports : filtre et segment par Brand ; les valeurs historiques ne sont pas mises à jour rétroactivement. `{{app.name}}` reste le nom du workspace quelle que soit la marque. Les e-mails de notification de ticket de la marque par défaut utilisent le logo de l'écran Home du Messenger, les autres marques le logo de leur carte Logo.

Sources : https://www.intercom.com/help/en/articles/9744851-manage-multiple-brands-in-intercom.md

## 12. Team inboxes et horaires par équipe

- Offres Advanced et Expert uniquement. Settings > Inbox > Team inboxes > New team inbox ; avatar emoji (vu seulement dans Intercom). Les membres reçoivent un e-mail à l'ajout ; l'appartenance ne dépasse pas les permissions individuelles : un teammate dont les droits excluent l'équipe ne voit pas ses conversations. Retrait d'une inbox par un teammate habilité (Settings > Helpdesk > Team inboxes).
- Méthodes d'attribution : Manual, Round Robin (séquence égale), Balanced (le moins de conversations actives). Pour garder la conversation dans l'inbox après une réponse : Settings > Inbox > Assignments > Self assigning by replying, option à activer par chaque teammate.
- Usages : assigner une conversation ou une réponse sortante à une équipe, règles d'attribution, @mention d'équipe. Notifications : on est notifié des conversations assignées à ses équipes.
- Structures : par paliers (Tier 1, 2, 3 avec routage par Workflow), par région, par canal, par sujet.
- Piège : une équipe sans membre actif (départ, rétrogradation) garde les conversations non attribuées à un humain. Suppression d'une team inbox : ... (trois points) > Delete, avec réassignation des conversations ouvertes, snoozées ou fermées, des messages sortants live et des règles.
- Office hours par équipe : Settings > Inbox > Team inboxes > Set team office hours > New office hours (nom, fuseau, plage), ou Settings > Workspace > Office hours > Custom office hours ; un jeu d'horaires peut servir plusieurs équipes ; "0 teams" signifie inactif. API REST (version Preview, en-tête `Intercom-Version: Preview`), un horaire d'équipe `null` revient au défaut. Permissions requises : "Can manage Messenger settings" et "Can manage workspace data". Les horaires d'équipe l'emportent sur ceux du workspace ; les jours fériés du workspace priment sur tout ; supprimer des horaires remet les équipes concernées sur le défaut ; les SLA déjà enregistrés ne changent pas. Impossible dans un workspace [TEST] (hérité du live). Délais de réponse par équipe et SLA par équipe possibles.

Sources : https://www.intercom.com/help/en/articles/197-organize-team-inboxes.md, https://www.intercom.com/help/en/articles/3305941-set-custom-office-hours-and-reply-times-for-your-teams.md

## 13. Plusieurs workspaces, workspace de test et de développement

- Workspace supplémentaire : avatar en bas à gauche, survol du nom du workspace, "Add a new workspace". Chaque workspace exige un abonnement payant distinct. Le Messenger s'installe sur plusieurs domaines sans coût avec le même app_id (les conversations aboutissent au même workspace) ; un attribut personnalisé (ex. SOURCE_WEBSITE) peut distinguer la source. L'identifiant (App ID) se lit dans l'URL `https://app.intercom.com/a/apps/<id>`. Changement via Profile > Workspace, ou Settings > Switch Workspaces dans l'application de conversations.
- Workspace de test (gratuit sur Advanced et Expert) : Settings > Workspace > General, "Enable test workspace", puis Save ; il a son propre app ID. Utilise l'abonnement du principal ; produits, teammates et permissions hérités (pas d'invitation propre, les teammates à siège lite n'y accèdent pas). Données séparées, aucune migration vers le live. Peut envoyer de vraies messages à de vrais utilisateurs. Les réponses IA de Fin ne sont pas supportées en test (raison de facturation) ; nom et image de Fin repris du live. Suppression irréversible. Il faut activer manuellement le Messenger (Settings > Messenger > General > Enable Messenger) et, avec la vérification d'identité, utiliser le nouveau secret.
- Workspace de développeur (créable par n'importe qui, sans être client ; New App dans le portail développeur) : pas d'e-mails sortants (Series compris), pas de push, pas de téléphonie, articles non publiables, filigrane dans le Messenger, 20 users ou leads au plus (le plus ancien est supprimé), non convertible en production, non pris en charge dans les workspaces hébergés dans l'UE, pas de Tasks (Checklists) ni News dans les espaces du Messenger.

Sources : https://www.intercom.com/help/en/articles/8066554-create-additional-workspaces.md, https://www.intercom.com/help/en/articles/188-create-a-test-workspace-in-intercom.md, https://www.intercom.com/help/en/articles/9086429-create-a-developer-workspace-in-intercom.md

## 14. Passer de Zendesk à Intercom

- Équivalences : tickets Zendesk vers tickets Intercom (titre, équipe et teammate assignés en même temps, attributs de ticket, trois types : Customer, Back-office, Tracker), triggers vers Workflows (tag, attribution, priorité, SLA, attributs), macros à recopier, Answer Bot vers articles et Fin, champs de ticket vers attributs de ticket et de conversation, tags comparables.
- Import : utilisateurs en CSV exporté de Zendesk ; contenu du Help Center en un clic par l'URL du Help Center Zendesk (structure conservée, contenu à revoir signalé ; les langues multiples doivent d'abord être ajoutées dans les réglages du Help Center). Inbox Migration (produit) importe vers les tickets Intercom depuis Zendesk, Zoho Desk, Freshdesk, Salesforce, etc. L'API publique (version instable) a un point de suppression de conversation et un champ `created_at` pour répondre, créer un message ou un ticket.
- Recommandé ensuite : redirection de l'e-mail de support, équipes, profils avec avatars, Messenger et Help Center à la marque. Intégrations Salesforce, Facebook, GitHub, plus de 100 apps. Intégration à Zendesk possible pour une transition progressive (une conversation peut devenir un ticket Zendesk). Le Messenger s'installe aussi dans des applications iOS et Android.

Sources : https://www.intercom.com/help/en/articles/4393790-switching-from-zendesk-to-intercom.md

## 15. Migration de données historiques

Le guide prend Zendesk comme exemple ; même démarche pour Helpshift et d'autres. Sans importeur natif, il faut scripter l'export ou l'API de l'outil source et les API d'Intercom.

Phases : planification, configuration minimale d'Intercom (attributs), mapping, scripts, tests par lots dans un workspace de TEST, première exécution (date delta fixée, tickets fermés jusqu'à cette date vers un environnement de production prêt mais pas encore en ligne), bascule et deltas (tickets fermés depuis la date delta plus tickets ouverts).

- Pourquoi migrer : pour la seule conformité, une base interrogeable peut suffire ; pour des rapports qui incluent l'historique, migrer sous forme simple, sans message par message ; pour fournir le contexte aux agents, le message par message se justifie mais multiplie les appels API d'Intercom par 10 à 100.
- Chaque ticket ou conversation doit être lié à un contact existant (user ou lead) ; contact minimum : `user_id` ou e-mail. Conversations (fil de discussion visible dans le Messenger) ou tickets (demandes structurées, états, attributs) : choisir tôt, limiter les structures différentes ; sinon scripts séparés.
- Ordre obligatoire par API : 1) créer ou importer les contacts, 2) créer les attributs de données (dont attributs de conversation), 3) importer conversations ou tickets. Sinon erreurs.
- Éviter les doublons : mêmes identifiants partout ; Intercom apparie un contact par ID Intercom, puis `user_id`, puis e-mail, et n'utilise pas l'e-mail en repli quand un `user_id` est présent ; les changements de `user_id` par CSV après migration ne sont pas pris en charge (passer par l'API).
- Créer la conversation en simulant un message entrant du client (important pour la visibilité dans le Messenger) ; publier le transcript complet dans une réponse plutôt que message par message ; les réponses sur une conversation e-mail partent au client sauf workspace non live ou notifications e-mail supprimées (le support peut aider). Tout ticket fermé passe d'abord par ouvert, mis à jour, répondu, puis fermé : prévoir une exception "Created via API" dans les déclencheurs de Workflows ou les désactiver temporairement.
- Si les lots de test se chevauchent, stocker l'ID d'origine dans un attribut de conversation et le vérifier avant création.
- Bascule : "Drain and Fill" (nouvelles demandes dans Intercom, les anciens tickets ouverts se terminent dans l'ancien outil puis dernier lot) ou "Live Cutover" (migration finale des tickets ouverts calée sur la bascule, plus de coordination). Prévoir un run book et un plan de retour arrière, puis vérifier profils, historique, organisations.
- Articles : import direct depuis Zendesk ; sinon API Articles, en fixant la collection comme parent, sinon les articles ne sont pas dans une collection.
- Intercom propose un service payant (Customer Implementation Services) et un "Implementation Engineer".

Sources : https://www.intercom.com/help/en/articles/9396032-historical-data-migration-to-intercom.md

## 16. Visibilité restreinte des teammates et équipes

Permission "Can view all teammate and team details" (activée par défaut). Désactivée, le teammate ne voit que ses équipes et les teammates qui les partagent ; les autres apparaissent "Redacted" (conversations, listes déroulantes filtrées, barre latérale). Utile pour la confidentialité (RGPD) et les prestataires BPO qui partagent un workspace. Effets sur les rapports : filtres automatiques, données hors périmètre masquées, partage externe désactivé, pas d'accès aux rapports hérités ni aux rapports d'enquête, et "pas de données" pour des métriques non prises en charge (usage de Copilot, temps actif, temps absent, etc.).

Sources : https://www.intercom.com/help/en/articles/12068195-control-teammate-and-team-visibility.md

## 17. Topics IA et curation (Settings > Data > Topics)

- AI Topics analysent automatiquement les conversations fermées et les regroupent en sous-sujets rangés sous des thèmes, sans règles. Curation en bêta ouverte pour les workspaces hébergés aux États-Unis, en UE et en Australie qui utilisent Fin. Permission requise : "Can manage workspace data".
- Actions : renommer, fusionner (historique fusionné sur les six derniers mois ; pour fusionner entre thèmes, les déplacer d'abord), déplacer (seuls les sous-sujets bougent ; un thème sans sous-sujet disparaît), créer un sous-sujet (nom unique dans le thème, 2 à 6 exemples de questions, sans historique), créer un thème (nom unique, description non utilisée pour classer, au moins un sous-sujet), supprimer.
- Brouillons partagés par tout le workspace (Save as draft, sans effet sur les rapports, jusqu'à 50 modifications) puis Set live. Une fois en ligne : retraitement des conversations des six derniers mois des sous-sujets modifiés (résumé IA nécessaire), 15 minutes à quelques heures (environ 8 000 conversations en 15 minutes), rapports temporairement mixtes. Suppression ou fusion publiée : irréversible. Annulation d'un renommage, d'un déplacement ou d'une fusion seulement avant publication.
- Pour remplacer un sous-sujet trop large : créer les nouveaux et supprimer l'ancien dans le même brouillon, publier une seule fois.
- Différence avec les Fin Attributes : les Topics sont découverts automatiquement, servent à l'analyse ; les Fin Attributes sont définis par le client, déterministes, utilisables pour le routage et les workflows en temps réel.
- Non disponible pour l'instant : nombre de conversations par sujet, exemples de conversations.

Sources : https://www.intercom.com/help/en/articles/12521409-how-to-tailor-your-ai-topics-with-topic-curation.md

## 18. Avatar par workspace et propriétaires du workspace

- Avatar : Settings > Personal > Details, cliquer l'avatar, Choose new photo, case "Update for this workspace only" (visible seulement si l'on appartient à plusieurs workspaces ; sinon global). Ordre de résolution : avatar du workspace, puis avatar global, puis initiales ou silhouette. Affiché dans l'Inbox, le Messenger, les articles (signature), les e-mails et l'application mobile.
- Workspace owners (Settings > Workspace > Workspace owners) : destinataires des annonces de service importantes d'Intercom ; plusieurs possibles ; seul un teammate avec "Can manage teammates, seats and permissions" peut ajouter (Nominate) ou retirer ; on ne peut pas retirer l'unique propriétaire.

Sources : https://www.intercom.com/help/en/articles/14323318-set-a-workspace-specific-avatar.md, https://www.intercom.com/help/en/articles/15869494-manage-workspace-owners.md

## 19. Comportement de la traduction

Trois fonctions indépendantes, à configurer séparément ; en désactiver une ne touche pas les autres.

| Fonction | Public | Rôle | Réglage |
|---|---|---|---|
| AI Inbox Translation | teammates | traduit les messages clients vers la langue du teammate, et ses réponses vers celle du client | Settings > Workspace > Multilingual et Settings > Personal > Multilingual |
| Fin's multilingual support | clients (réponses de Fin) | Fin répond dans une langue où le contenu n'existe pas, en traduisant le contenu de repli en temps réel | Settings > AI & Automation > Fin AI Agent > Fin's multilingual support |
| Multilingual workflows | clients (messages de workflows) | traduit messages de chat et boutons de réponse dans la langue détectée | bascule Auto-translate par workflow (menu ... en haut à droite) |

- Langues du workspace : Default language (repli, non listée dans les Supported languages), Additional languages (jusqu'à 10, un peu plus lentes), Supported languages (langues que Fin et le Messenger détectent et traduisent), Your language (par teammate, parmi défaut et supplémentaires). Une conversation dans la langue par défaut n'est pas traduite automatiquement vers une langue supplémentaire : menu à trois points puis Translate conversation.
- Messages non traduits ("Translation skipped", comportement normal) : emojis seuls, texte très répétitif, bruit de symboles, messages de simple automation (bot). Les messages de Fin et de Workflows sont traduits pour le teammate. Ce que voit le teammate n'est pas ce que le client a reçu : décocher "Translate conversation" pour voir le texte reçu, et les événements de conversation indiquent la langue servie.
- Multilingual workflows : traduit depuis la langue par défaut du workspace au moment de l'enregistrement ; si le workflow est écrit dans une autre langue, traductions fausses (aligner la langue par défaut puis réenregistrer). Désactiver Auto-translate pour les workflows déjà écrits dans une langue ciblée ; l'éteindre sur un workflow live supprime les variantes générées. Ne traduit pas : collecteurs d'attributs, Custom Answers, étapes déjà localisées par Intercom (délai de réponse, CSAT, Let Fin answer).
- Attribut Language override : impose la langue du Messenger, de Fin et des workflows pour ce client, prioritaire sur la détection ; sans effet sur la traduction pour teammates ni sur la langue des réponses manuelles. Modifiable dans la barre latérale (attribut Language).
- E-mail : le texte cité n'est pas toujours traduit ; les langues de droite à gauche (hébreu, arabe) s'affichent correctement, direction gérée par partie de message.
- Limites Copilot : la traduction IA est comprise pour tous, mais l'usage illimité demande un siège Copilot ; 10 conversations traduites gratuites par teammate et par mois, puis pause jusqu'au mois suivant ou à l'attribution d'un siège illimité.
- Qualité : variations de style normales (modèles de langage), signaler les vraies erreurs avec le pouce vers le bas. Les tickets : le fil de conversation lié est traduit, pas l'objet ticket ; utiliser AI Compose > Translate. Seules les conversations ouvertes depuis l'Inbox sont traduites (pas depuis une carte de profil). Seuls les appels Fin Voice sont traduits, pas ceux des humains.
- À escalader au support si tout est correctement configuré et que la traduction échoue systématiquement.

Sources : https://www.intercom.com/help/en/articles/16296591-understanding-translation-behavior-in-intercom.md

## 20. Rôles personnalisés et permissions

- Les rôles personnalisés (jeux de permissions réutilisables) ne sont disponibles que sur l'offre Expert. Création : Settings > Workspace > Teammates > Roles > New role (nom, description claire, permissions). Attribution : Edit au survol d'un teammate, ou cases à cocher puis Edit permissions (permissions manuelles ou rôle du menu). Un seul rôle par teammate. Pour accéder à l'Inbox il faut un Inbox seat.
- Modification d'un rôle : onglet Roles, icône engrenage, Apply changes ; effet immédiat sur tous les porteurs du rôle. On ne peut pas modifier son propre rôle ni ses propres permissions (sécurité, pour qu'il reste au moins un admin). Mettre à jour la description après un gros changement. Les journaux d'activité (Activity logs) servent à détecter des changements de configuration ou des exports de données.
- Rôles recommandés : Super admin (tout autorisé, au moins un), Support agent limité (conversations qui lui sont assignées, réassignation et propriété des contacts), Support agent standard (accès à toutes les conversations, listes de personnes, entreprises et profils, tags en option, contenu Knowledge, tableau de bord temps réel, macros partagées, macros personnelles, Reports avec export CSV), Support manager (gestion des teammates, sièges, équipes, statut, réglages Messenger, domaine d'expédition, accès complet aux données, Knowledge, Fin et workflows en publication directe, Outbound complet, Inbox et Reports complets), Marketing (Messenger, Knowledge, workflows sortants seulement, Outbound sauf "Has to use default rules in new messages"), Developers (Apps and Integrations), Accounting ("Can manage Billing settings").
- Permissions nommées utiles : "Can manage teammates, seats and permissions", "Can manage general and security settings", "Can manage Billing settings", "Can manage Messenger settings", "Can access workspace data", "Can manage workspace data", "Can view all teammate and team details", "Can create, edit and internally share Reports".

Sources : https://www.intercom.com/help/en/articles/3659500-manage-permissions-effortlessly-with-custom-roles.md, https://www.intercom.com/help/en/articles/7054403-set-up-custom-roles-with-recommended-permissions.md

## 21. Intégrer l'équipe support et mettre en service

- Ordre conseillé : informer l'équipe (modèle de message : créer le compte, photo, préférences de notification, vue de l'Inbox), créer les rôles puis inviter tout le monde, orienter vers Fin Academy (qui exige un compte Intercom existant). Donner des droits restreints pendant la formation et la construction des workflows.
- Tests avant ouverture : installer le Messenger, c'est installer Intercom (rien n'est visible sans lui). Option 1 : installation sur un environnement de préproduction (deux installations au total). Option 2 : installation en production mais Messenger visible seulement pour un segment de test (règle d'audience "email contient @domaine", ou page de test ciblée par fragment d'URL du type "#intercom-testing"). Même caché, le Messenger peut recevoir des messages proactifs : cibler le segment de test. Sans développeur, l'activation du site du Help Center installe automatiquement le Messenger sur un domaine par défaut.
- Le workspace [TEST] sert à s'exercer à envoyer des données ; rien ne peut y être migré vers la production, donc construire les workflows en production.
- Déploiement progressif : par page (filtre "Current page URL"), par segment (VIP, freemium), par canal (commencer par la redirection e-mail avant d'ouvrir le chat).

Sources : https://www.intercom.com/help/en/articles/7142006-best-practices-for-adding-your-support-team-to-intercom.md, https://www.intercom.com/help/en/articles/7321743-best-practices-for-testing-intercom-and-going-live.md

## 22. Notifications des teammates et bulle de disponibilité

- Réglages par teammate : Settings > Personal > Notifications (valables pour tous ses workspaces). Déclencheurs : nouvelles conversations ou tickets, réponses client, assignations (humaines ou par Workflows), conversations snoozées qui rouvrent, activité de side conversations. Pas de push pour les messages de bots dans les workflows.
- Délais : push après 10 secondes sans nouvelle réponse (un seul regroupé) ; e-mail après 3 minutes (non envoyé si le teammate a déjà vu la réponse) ; navigateur et in-app immédiats ; bureau après 10 secondes ; mentions immédiates. Les notifications de bureau ne marchent pas en navigation privée. Pas de pause temporaire possible, seulement activer ou désactiver.
- Sons : sons par canal (Chat/Messenger, E-mail, Autres canaux dont WhatsApp, SMS, téléphone), choix personnel non imposable par un admin. Les conversations assignées notifient toujours ; la vue Unassigned et les équipes sont désactivées par défaut, à activer une à une dans "Browser notifications".
- Suivre une conversation ou un ticket non assigné : onglet Details, ligne Followers, Follow ; filtre "Followed by". Utilise le même réglage que "Activity in anything assigned to you or that you follow".
- Dépannage : autorisations du navigateur et du système, lecture automatique du son (Chrome, Safari, Firefox), compte partagé non pris en charge (chaque teammate un siège et un seul appareil).
- E-mail quotidien de nouvelles inscriptions (nouveaux users : intéressants, d'hier, anniversaires, en perte de vitesse ; nouvelles entreprises) ; les adresses e-mail ont été retirées de ce message.
- Bulle d'accueil du Messenger : pour un nouveau visiteur sur une page avec le lanceur standard, une bulle sort après 6 secondes, une seule fois lors de la première visite, uniquement pendant les horaires d'ouverture, seulement s'il n'a pas ouvert le Messenger ni reçu de message automatique visiteur, pas sur le Help Center, pas si les conversations entrantes sont désactivées. Texte non modifiable.

Sources : https://www.intercom.com/help/en/articles/187-how-teammates-get-notifications.md, https://www.intercom.com/help/en/articles/448-never-miss-a-conversation-or-sign-up.md, https://www.intercom.com/help/en/articles/2150832-let-people-know-you-re-available-without-disrupting-them.md

## 23. FAQ de démarrage : connexion, région, compte, support

- Hébergement et régions : trois régions de données, US (`app.intercom.com`), UE (`app.eu.intercom.com`), Australie (`app.au.intercom.com`). Les identifiants ne fonctionnent pas d'une région à l'autre ; la région est lisible dans Settings > Workspace > General ou l'URL. Dans la rubrique pour les clients en Chine, la même FAQ dit que la plateforme est hébergée entièrement dans la région us-east-1 : cela contredit l'existence des régions UE et Australie (à vérifier auprès d'Intercom). Intercom n'a pas de relation commerciale avec les pays sous sanctions OFAC.
- Fonctionnement du Messenger sur plusieurs domaines : même `app_id` obligatoire, mais un lead n'est pas reconnu d'un domaine à l'autre (cookie de lead propre à chaque domaine) : les conversations ne suivent pas. Erreur 403 sur un sous-domaine : activer "Enable connection to messenger".
- Connexion : e-mail et mot de passe, Google Sign-On, SAML SSO. Un compte Google seul n'a pas de mot de passe (le créer via "Forgot your password?" ; nécessaire aussi pour voir l'option 2FA). 2FA perdue : un teammate avec "can manage teammates, seats, and permissions" clique "2FA Recovery" dans la liste des teammates, un code arrive par e-mail ; ensuite couper et réactiver la 2FA. Compte verrouillé après trop d'échecs : un teammate habilité ouvre le profil (statut "Locked") et clique "Unlock account". Lien d'invitation invalide : supprimer les anciennes invitations (elles se regroupent en fil) et renvoyer, en prenant la plus récente. E-mails de réinitialisation absents : vérifier région, spams, adresse, rebonds permanents (le support peut lever).
- Changer son e-mail : Settings > Personal > Account security (ou Preferences) ; deux e-mails (avis à l'ancienne adresse, lien de vérification à la nouvelle). Impossible de modifier l'adresse d'un autre teammate ni son nom. En SAML SSO : mettre à jour l'IdP puis chaque teammate change son e-mail avec l'ancien mot de passe, ou inviter la nouvelle adresse et supprimer l'ancien compte en réassignant les données. Adresse déjà prise : se reconnecter au compte existant et changer son e-mail.
- Profil : avatar idéalement 128x128 px, moins de 1 Mo, jpg ou png ; le nom est visible des clients ; titre de poste dans l'édition du profil public ; thème sombre ou clair dans Profile > Theme ; fuseau du teammate déduit de l'IP (non modifiable). Pièces jointes des clients autorisées par défaut (Messenger, e-mail, API, Facebook), désactivables.
- Workspace : l'ID est dans l'URL, dans General, et se nomme `app_id` dans le code. Renommer le workspace change aussi l'adresse e-mail entrante par défaut (le revenir en arrière peut poser problème). Customer-facing name indisponible pour les workspaces Fin Standalone. Fuseau du workspace : Settings > General ; il influe sur horaires, e-mail quotidien, messages programmés, rapports personnalisés. Deux workspaces ne peuvent pas être fusionnés, et les contacts ne se transfèrent pas nativement (recréer par API ou CSV, sans l'historique).
- Développeur : jeton d'accès API dans le Developer Hub (Settings > Developer Hub) > Your Apps > app > Authentication ; à traiter comme un mot de passe. Bibliothèque Python hébergée par Intercom mais non maintenue activement.
- Support d'Intercom : Messenger en bas à droite avec Fin 24 h sur 24 (chat et e-mail), possibilité de demander un humain, communauté.
- Enquêtes NPS d'Intercom aux utilisateurs : première à 2 mois, puis 6 mois, puis tous les 6 mois. Pour un dépannage, exporter un fichier HAR (Chrome, Firefox, Safari, Edge ; peut contenir cookies et jetons, ne pas enregistrer d'autres onglets) et le joindre au Messenger.

Sources : https://www.intercom.com/help/en/articles/8771110-getting-started-faqs.md, https://www.intercom.com/help/en/articles/5256662-how-your-nps-survey-responses-make-intercom-better.md, https://www.intercom.com/help/en/articles/14667688-how-to-export-a-har-file-for-troubleshooting.md

## 24. Contacts : vue d'ensemble

- Dès l'installation d'Intercom, la section Contacts affiche profils vivants de users et de companies (localisation, activité), filtres par actions, segments dynamiques, données personnalisées envoyées par l'application, export CSV. La carte (mapping) des users n'affiche que 1000 users au maximum.
- Démarrage : installer le Messenger (extrait JavaScript sur chaque page), importer les users (CSV, Mailchimp, Mixpanel), envoyer des données personnalisées (attributs et événements), filtrer avec les attributs standard. Le Messenger demande un abonnement actif ; l'Inbox est nécessaire pour gérer les conversations à grande échelle.
- Trois familles de données : attributs standard (jeu par défaut, dans la section Details de chaque contact, sensibles à la casse à l'envoi, étendus sur mobile avec "Last seen on iOS/Android", sessions, appareil), attributs personnalisés (Custom Data Attributes, CDA), événements. Les attributs standard se mettent à jour automatiquement.
- Lien direct vers un profil : `https://app.intercom.com/apps/APP_ID/users/show?user_id=...` ou `?email=...` (l'e-mail seulement si unique).

Sources : https://www.intercom.com/help/en/articles/215-get-started-with-contacts.md, https://www.intercom.com/help/en/articles/320-tracking-user-data-in-intercom.md

## 25. Visitors, leads, users : cycle de vie

- Visitor : inconnu non connecté sans historique. Il devient lead dès qu'il ouvre une conversation (Messenger ou intégration Facebook) ou répond à un message sortant. Un lead devient user quand il s'inscrit ou se connecte ; tout l'historique est conservé. Fusion automatique seulement s'ils partagent le même cookie d'appareil.
- Un lead peut recevoir encore les messages ciblant les visiteurs. Un lead sans nom reçoit un nom aléatoire (ex. "Blue Cloud from New York"), remplacé quand l'e-mail est fourni ; le nom se met à jour depuis la barre latérale de l'Inbox, par des données de qualification (Basics ou Workflows), par CSV ou API. Affichage : user sans nom = point d'interrogation, lead sans nom = tiret (normal).
- Pas de suivi de leads dans une app mobile, sauf avec les SDK Android et iOS qui suivent des utilisateurs non identifiés ("User qwv0" en nom auto).
- Les événements et données personnalisées d'un lead ne sont enregistrés qu'à partir du moment où il ouvre une conversation. Pas de sessions suivies pour les leads, seulement des vues de pages via les métadonnées d'événements, non filtrables.
- Lead vérifié : issu d'un e-mail entrant ou d'un CSV (pas si venu par le Messenger ni si un admin a modifié son e-mail). Une conversation par e-mail s'associe à un lead vérifié existant avec cette adresse, sinon un nouveau lead est créé (source de doublons).
- Pas de géolocalisation pour les leads venus par e-mail (la position vient d'interactions mobile ou Messenger via IP). Pas de conversion manuelle lead vers user dans l'interface : automatique ou par API. Leads dans les API : création, conversion, mise à jour ; ajout à une entreprise via l'API REST ; import CSV possible ; suppression possible.
- Si un ordinateur est partagé, appeler la méthode `shutdown` d'Intercom à chaque déconnexion de l'application pour effacer l'historique de conversation visible.
- Création manuelle (Contacts > New users or leads) : nom, e-mail, User ID (pas d'ID externe pour un lead), un seul e-mail par contact. Si le nouveau contact correspond à un message e-mail existant, il le reçoit immédiatement. Impossible de transformer un user en lead. Délai de disponibilité pour le ciblage : 2 à 4 minutes, parfois jusqu'à 10. Depuis la page d'une entreprise, le contact créé y est rattaché automatiquement (e-mail ou User ID requis pour un user).

Sources : https://www.intercom.com/help/en/articles/310-how-do-visitors-leads-and-users-work-in-intercom.md, https://www.intercom.com/help/en/articles/3111717-create-new-leads-and-users-in-intercom.md

## 26. Fusion lead vers user

- Règles : un lead peut être fusionné dans un user ; deux leads ne se fusionnent pas ; un user ne se fusionne pas dans un lead. Le lead est supprimé, le user survit.
- Données transférées : attributs du lead (uniquement si le user n'a pas de valeur), toutes les conversations, événements (premier et dernier, nombre, sans métadonnées). L'aperçu de fusion (merge preview) montre ce qui survit et les nombres de conversations, tickets, notes, tags et appels déplacés.
- Méthodes : changer l'e-mail du lead pour qu'il corresponde à un user (fusion à la prochaine visite ; si plusieurs users, le plus récemment actif) ; import CSV (seulement pour un lead entièrement nouveau, pas un lead existant) ; bouton "Merge Lead into User" dans l'Inbox quand un doublon est détecté (tout teammate avec accès à l'Inbox) ; fusion automatique par cookie (si la personne se connecte avec le cookie Intercom présent) ; API REST, corps `{"from": "...", "into": "..."}` ; ensuite le frontend doit réinitialiser le Messenger avec le `user_id` vérifié et un `user_hash` (HMAC-SHA256 du `user_id` signé avec la clé secrète du Messenger).
- Fusion par e-mail seul (réglage de sécurité "Merging of unverified Leads into Users") : exige la vérification d'identité par JWT activée ; utiliser le bon secret pour test et production ; fusion à la prochaine connexion.
- Causes de doublons : cookies effacés, `user_id` incohérents, e-mail seul, autre `user_id` pour le même e-mail. Les leads créés par l'API n'ont pas de cookie (`anonymous_id`) donc ne fusionnent pas automatiquement : fusionner par l'API.
- Passer l'e-mail à jour dans Intercom quand un client le change dans l'application.

Sources : https://www.intercom.com/help/en/articles/2614580-merge-lead-and-user-profiles.md

## 27. Mettre à jour les données d'un contact

- Automatique via le JavaScript ou les SDK mobiles à chaque connexion (attributs standard, personnalisés, événements, badges de segments), via des apps (Mailchimp, Marketo, Stripe, Salesforce) et via l'API.
- Manuel : données de qualification (attributs modifiables par les teammates dans une conversation ou un profil, utiles pour le statut pipeline ; le nom peut avoir un délai car la liste vient d'une autre base ; Workflows peut aussi les mettre à jour) ; import CSV (users et leads seulement, avec tags possibles en masse) ; API REST ou Zapier.
- Entreprises : trois méthodes, sans plan particulier. API REST Companies (jeton du Developer Hub, attributs personnalisés créés d'abord, identifiant Intercom ou `company_id`), JavaScript (objet `company` dans `Intercom('boot')` ou `Intercom('update')`, `company_id` minimum), données de qualification. Les entreprises ne s'importent pas par CSV. Si "Prevent company attribute updates on Messenger" est actif, les mises à jour JavaScript non sécurisées sont bloquées et les entreprises ne se rattachent plus aux users ; les mises à jour par JWT valide passent.
- Source de vérité : la base de l'application. Les valeurs envoyées à la connexion écrasent celles saisies par API, CSV ou qualification.

Sources : https://www.intercom.com/help/en/articles/2578258-edit-and-update-data.md

## 28. Paramètres UTM

- Intercom enregistre automatiquement les cinq UTM standard (utm_campaign, utm_source, utm_medium, utm_term, utm_content) quand l'URL d'arrivée a le Messenger installé (le ping met à jour le profil). Seules les valeurs les plus récentes sont affichées (les passées sont conservées). On filtre par UTM dans Contacts, on peut cibler des messages ou Series, mesurer le retour des campagnes, mapper vers Salesforce ("Create lead in Salesforce" avec source de lead personnalisée), voir les mots-clés de recherche, et suivre les clics de liens dans les messages proactifs (par exemple `utm_content=button`). L'ordre des paramètres n'influe pas ; l'aperçu de l'interface peut différer de l'URL générée.

Sources : https://www.intercom.com/help/en/articles/908965-track-conversions-and-clicks-with-utm-parameters.md

## 29. Listes People et Company, segments, filtres

Liste People (Contacts) :
- Atterrissage par défaut sur le segment Active (users vus dans les 30 derniers jours). Segments par défaut : All Users, All Leads, Active (activité dans le dernier mois), New (inscrits depuis 24 heures). Onglet Companies disponible une fois la fonction entreprises activée.
- Fonctions : filtres (+ Add filter), segments, actions groupées (message, tag, suppression, export ; envoi d'un message ponctuel appelé selection set, journalisé dans les Activity logs), colonnes de données personnalisables, recherche (nom, e-mail, tag), envoi de messages proactifs (selon l'offre), vue carte (globe). Il n'y a pas de case "tout sélectionner" : pour archiver en masse, filtrer et ne cocher aucune ligne, l'action Archive s'applique alors à tous les contacts correspondant au filtre (si des lignes sont cochées, seulement celles-ci).
- Pour performance, les données personnalisées d'entreprise ne sont cherchées que pour la première entreprise correspondante d'un user.

Segments :
- Un segment est un groupe défini par des règles ; les users y entrent et en sortent automatiquement. Création : Contacts, + Add filter, And/Or, Save segment. On peut ensuite envoyer un message à un segment ou l'utiliser dans les Entry Rules d'une Series (seulement les segments enregistrés). Un message continu cible une audience dynamique : les nouveaux entrants le reçoivent aussi (une fois).
- Renommer ou supprimer : Settings > Data > People > Segments (admin avec droits complets). La visibilité d'un segment dans le menu est un réglage personnel de chaque teammate (bouton +, manage segments).
- Exemples : clients plan Pro, essais (inscrit depuis moins de 14 jours et plan d'essai), prospects chauds, clients fidèles, "no action taken", clients récurrents (`Last heard from` a une valeur).
- Pièges : "Company ID is unknown" ne retire pas les users sans entreprise (il renvoie ceux dont l'entreprise a un ID null) : créer un segment "Company ID has any value" puis "Segment is NOT ce segment". Un user dans plusieurs entreprises correspond si une seule remplit le critère, mais une seule entreprise est affichée. Erreur "more than 50,000 companies match" : l'aperçu est trop grand mais un message proactif part tout de même à toute l'audience ; les entreprises sans user restent comptées mais invisibles ; ajouter le filtre "People is greater than 0". Région : nom complet avec majuscule (pas "MD" ou "QC"). Requêtes trop complexes : message de simplification.

Filtres par type d'attribut :
- Texte : starts with, ends with, contains, contains exact word, is, is not, is unknown, has any value. Is et Is not sont sensibles à la casse ; Contains ne l'est pas ; "contains post" trouve "posted".
- Nombre : greater than, less than, is, is not, is unknown, has any value (pas de "supérieur ou égal" : utiliser "greater than n moins 1").
- Booléen : True, False, Is unknown, Has any value. Date : more than, less than, exactly, after, on, before, is unknown, has any value.
- Attributs d'activité : Last contacted at, Last heard from at, Last seen. Courrier : Unsubscribed from emails, Has hard bounced (adresse définitivement exclue ; seul le support d'Intercom peut la retirer de la liste), Marked email as spam. Ces exclusions sont appliquées automatiquement aux audiences de messages, ce qui peut donner des chiffres plus bas que prévu. Pays : nom complet (ISO 3166). Mobile : sessions iOS et Android (SDK), filtres OS (incluent le navigateur mobile), "Enabled Push Messaging".
- Dates : un "jour" est une période de 24 heures à partir de l'instant présent ; pour les dates futures utiliser des nombres négatifs ("more than -3 days ago" pour 3 jours avant la fin d'abonnement) et plafonner avec "less than 0 days ago". "Less than X days ago" s'applique aussi au futur : ajouter "more than 0 days ago" pour ne cibler que le passé.
- Entreprises : une entreprise sur plusieurs suffit ; pour un message ponctuel, limite de 10 entreprises vérifiées par user (au-delà, erreur).
- And/Or : un groupe de filtres combine soit And soit Or (pas les deux), les groupes se combinent entre eux ; au plus 10 filtres dans un groupe Or ; les déclencheurs de workflows acceptent 10 groupes Or au total. Ne pas utiliser le caractère `|` dans un filtre. Les filtres négatifs ("is not", "does not contain") se combinent presque toujours avec And (avec Or, "plan is not Pro OR plan is not Premium" correspond à tout le monde). URL : préférer "URL contains" à "URL is" (qui exige l'URL complète avec `https://`) ; "Referral URL" regarde la page précédente.

Sources : https://www.intercom.com/help/en/articles/318-the-people-list-and-company-list-explained.md, https://www.intercom.com/help/en/articles/324-how-to-segment-your-contacts.md, https://www.intercom.com/help/en/articles/2410715-how-do-customer-filters-work.md, https://www.intercom.com/help/en/articles/2848161-create-more-targeted-audiences-with-and-or-rules.md

## 30. Dates dans Intercom

- Date personnalisée : un nom d'attribut qui finit par `_at` est traité comme une date ; ou créer un attribut de type Date (Settings > Data > People). Format préféré : timestamp Unix en secondes (les millisecondes sont rejetées) ; ISO 8601 accepté ; `DD/MM/YYYY` en dernier recours (les filtres en jours fonctionnent mais moins précisément). Ne pas autoriser la création ou la mise à jour d'attributs par le Messenger (risque de sécurité).
- Affichage : la plupart des dates apparaissent dans le fuseau du navigateur du teammate (deux teammates peuvent voir des jours différents) ; le fuseau du workspace sert à la programmation des messages et aux horaires d'ouverture.

Sources : https://www.intercom.com/help/en/articles/3605703-how-dates-work-in-intercom.md

## 31. Tags

- Les tags regroupent à la main users, leads, companies (et conversations), contrairement aux segments qui sont automatiques. Application : Contacts > All Users (sélection, Add Tag), ou depuis la fiche (section Tags, + Add tag, création à la volée). Visibles dans la liste sous 1 minute en général, jusqu'à 5 minutes.
- Usages : rôle dans l'entreprise, bug, témoignage, bêta testeur. Tag "Don't Message" pour exclure d'un segment ou d'un message (filtre "Tag is not Don't Message").
- API : Tags (contacts, entreprises, conversations) et Webhooks pour des automatisations. Gestion (modifier, archiver, supprimer) : voir la section dédiée plus bas.

Sources : https://www.intercom.com/help/en/articles/4393-group-your-users-by-tags.md

## 32. Entreprises (Companies)

- À utiliser pour vendre à des entreprises : par défaut chaque contact est individuel. Activer "Enable company related features throughout Intercom" (General). Les entreprises n'apparaissent qu'une fois des users associés (ou créées par l'API).
- Données envoyées dans `intercomSettings` sous un objet `company` : minimum `company_id` et `name` (JSON valide même si la base renvoie null, guillemets doubles) ; options `created_at`, `plan`, `monthly_spend` (entier, les décimaux sont arrondis), attributs personnalisés. Un user peut appartenir à plusieurs entreprises, mais n'envoyer que celle de la session courante ; sans objet `company` à la connexion, la dernière activité et les sessions de l'entreprise ne se mettent pas à jour.
- `company_id` ne peut pas être modifié ; en envoyer un nouveau crée une seconde entreprise distincte (cas fréquents : migration ou changement de région d'hébergement, changement de CRM, passage d'ID numériques à UUID). Conséquences : comptes et segments doublés, messages envoyés une fois par fiche, Series "enter only once" qui laissent rentrer à nouveau, tags et attributs non partagés. Correction : resynchroniser avec les anciens `company_id` ET nettoyer les doublons (retirer les tags de ciblage ou détacher des contacts) ; les messages déjà envoyés ne se rappellent pas. Le réglage "Prevent company attribute updates on Messenger" doit être désactivé pour l'association automatique. Pas d'import CSV d'entreprises ; API REST pour associer explicitement users ou conversations.
- Fiche entreprise : carte (localisation des membres, plan, conversations ouvertes), flux d'activité, onglet users, conversations (réponse possible), notes. Retirer un user : sélection puis Remove. Un message utilisant un attribut d'entreprise cible tous ses membres ; un user dans deux entreprises reçoit un message par entreprise.
- Qualification Company : créée par Intercom (ID du genre `...-qualification-company`, non modifiable, difficile à cibler par API ou JavaScript) quand on saisit un nom d'entreprise en données de qualification, par Workflows ou Simple automations pour un contact sans entreprise. Différente d'une Standard Company (ID fourni par votre système). Modifier un attribut d'entreprise via la qualification change la valeur pour tous les contacts liés. Bonnes pratiques : réserver les Qualification Companies aux leads en qualification, les Standard Companies aux users, éviter de mélanger.

Sources : https://www.intercom.com/help/en/articles/186-group-your-users-by-company.md, https://www.intercom.com/help/en/articles/8810065-group-your-leads-by-qualification-company.md

## 33. Identifiants : Intercom ID, user_id, e-mail

- Chaque contact a un Intercom ID généré, constant et non modifiable (appelé `contact_id` ou `id` dans l'API), et un `user_id` (aussi `external_id` dans l'API) que l'on fixe, modifiable par l'API. Hiérarchie d'identification : Intercom ID, puis `user_id`, puis e-mail ; si l'on envoie les deux, Intercom retrouve par Intercom ID et fixe le `user_id`. Plusieurs contacts avec la même adresse et aucun `user_id` envoyé : l'identification échoue en erreur.
- Pourquoi un `user_id` : l'e-mail change, le `user_id` reste ; il permet aussi de ne pas envoyer d'e-mail (mais alors aucun e-mail ne peut être envoyé par Intercom) ou d'identifier des gens par téléphone.
- Bonnes pratiques : clé primaire de votre base, jamais plusieurs `user_id` pour une même adresse (doublons), jamais `-1` (réservé), `null`, `undefined`, `0`, un ID de session ou un e-mail à la place d'un identifiant stable. Dans un système multi-tenant, préfixer (`tenant_abc:user_123`) car les `user_id` doivent être uniques dans tout le workspace, et activer les JWT : sans JWT, quelqu'un peut se faire passer pour un autre en fournissant son `user_id` (accès à l'historique). Avec seulement l'e-mail, mettre l'e-mail dans `user_id` et `email` du JWT.
- Corriger un `user_id` : chercher le contact (Search for a Contact), noter l'`id`, `PUT /contacts/{id}` avec `{"external_id": "..."}`. Toujours cibler par Intercom ID. Auditer les intégrations (CRM, outils d'analyse) : repérer les contacts sans `user_id` ou avec une valeur factice, retrouver la source, corriger, valider. Archiver un attribut `user_id` personnalisé ne remplit pas le champ par défaut (rattrapage manuel). Un `user_id` incohérent fragmente l'activité (vues de pages) sur plusieurs contacts.
- Aperçu avant fusion lead vers user (depuis l'Inbox, fusions manuelles seulement, pas les automatiques) : barre latérale, avertissement de doublon, Merge ; tableau Data / Lead / User / User after merge, coche verte pour la valeur gardée, texte barré pour la valeur supprimée, tiret pour absence, double coche pour les valeurs combinées (tags) ; Name, Email, Role toujours en tête ; comptes de conversations, tickets, notes, tags, appels en bas ; recherche dans le tableau. La fusion est irréversible, l'aperçu ne modifie rien et peut devenir périmé si un profil change ; certains doublons ne sont pas fusionnables (raison affichée).

Sources : https://www.intercom.com/help/en/articles/268-what-is-user_id-and-why-would-i-want-to-use-it.md, https://www.intercom.com/help/en/articles/12292449-understanding-and-managing-user-ids.md, https://www.intercom.com/help/en/articles/16231774-preview-what-happens-before-you-merge-two-contact-profiles.md

## 34. Attributs personnalisés (CDA) et données de qualification

- Un CDA suit un fait (plan, nombre de fichiers, date de fin d'abonnement) ; un événement suit une action répétée. Création : Settings > Data > People > + Create attribute (nom, description, type). Le nom ne peut plus être changé après création (archiver puis recréer). Les intégrations, l'API et les apps ne peuvent que mettre à jour des attributs existants, jamais créer leur définition.
- Types : texte (255 caractères maximum, hors attributs de conversation), nombre entier (ne peut pas commencer par 0 : utiliser du texte pour un code postal), booléen, horodatage (traité comme date : filtres au jour, pas à l'heure). Pas d'objets, tableaux ni dictionnaires imbriqués. Clés sensibles à la casse, sans `.`, `$` ni caractères spéciaux (remplacés par `_`). Envoyer une chaîne vide efface la valeur ; `null` quand aucune valeur. Les URL en texte deviennent des liens.
- Messenger JS : passer les CDA en clés de premier niveau de `window.intercomSettings` ou de `Intercom("boot", ...)` ; un objet imbriqué `custom_attributes: {}` n'est valable que pour l'API REST et sera ignoré en silence par le Messenger. L'attribut doit exister avant. Protéger les attributs : option "Attribute Updates" par attribut, qui n'accepte que les requêtes authentifiées (API REST ou JWT du Messenger) ; l'ancienne vérification par `user_hash` ne suffit pas pour ces attributs. Recommandé : activer la protection, sécuriser le Messenger par JWT, activer la vérification d'identité.
- Date d'inscription (`signed_up`) : à envoyer par `created_at` (snippet), `signed_up_at` (REST), ou colonne mappée en CSV ; Intercom ne la fixe lui-même que pour SDK et utilisateurs non identifiés ou JS sans `created_at`.
- Limites : soft limit de 500 CDA actifs, People et Company confondus (erreur `custom_data_limit_reached` ; archiver ou demander une augmentation au support) ; People et Company partagent le même espace de noms (un nom utilisé dans l'un ne se réutilise pas dans l'autre, même archivé ; les attributs de conversation sont à part) ; jamais de suppression, seulement archivage (réversible, en bas de la page) ; un attribut système "Plan Name" d'entreprise existe sans apparaître dans les réglages : éviter ce nom. Listes de choix saisies à la main : 35 options maximum par attribut (au-delà, attribut texte et API). Un attribut personnalisé du même nom qu'un attribut Jira fait échouer silencieusement les mises à jour API.
- Géolocalisation : fournie par un service tiers via l'adresse IP, non modifiable par l'API (demande de correction possible) ; VPN ou voyage expliquent des écarts. Région : États aux États-Unis, provinces au Canada. L'attribut Country est automatique, instantané, non modifiable (créer un attribut personnalisé si besoin).
- Lead qualification (Settings > Data > People > Lead qualification) : données de qualification créées par formulaire, formats Text, Number, True or False, List (liste prédéfinie, une valeur API hors liste n'est pas ajoutée comme option). Les noms simples s'affichent aux clients si on les collecte dans le Messenger.
- Exemples de CDA : plan, dépense mensuelle, projets créés, fonctionnalité utilisée, intitulé de poste, téléchargement, achats. Ajouter une description à chaque attribut (aussi plus bas).

Sources : https://www.intercom.com/help/en/articles/179-create-and-track-custom-data-attributes-cdas.md, https://www.intercom.com/help/en/articles/213-customize-intercom-to-be-about-your-users.md

## 35. Événements : limites, dépannage, choix entre attribut et événement

- Un événement enregistre la première occurrence, la dernière et le nombre. Suivi au niveau du user uniquement (pas d'événement d'entreprise). Affichage dans le profil sans délai mais rafraîchissement du navigateur nécessaire ; jusqu'à 24 heures pour que les métadonnées apparaissent dans les filtres de messages.
- Limites : 2 000 événements actifs (au-delà les nouveaux ne sont pas stockés ; erreur en console navigateur pour JavaScript mais pas dans le workspace ; archiver dans Settings > Data > People > Events ou contacter le support) ; API REST limitée à 10 000 appels par minute ; au plus 20 métadonnées par événement (au-delà, rien n'est reçu) ; un événement peut servir de déclencheur dans 50 messages proactifs live au maximum ; les événements ne s'exportent pas.
- Doublons : deux événements de même nom, même horodatage, même user et même workspace sont un seul événement.
- Métadonnées imbriquées : visibles dans la liste mais inutilisables dans les messages. Condition numérique ("greater than 9") : la métadonnée doit être un nombre JSON (20) et non une chaîne ("20"), sinon aucune erreur et personne n'entre dans le message ; les booléens sont convertis automatiquement.
- Règle de choix : attribut pour une valeur unique mise à jour (plan, date de dernière activité, vrai ou faux) ; événement pour chaque occurrence (changement de plan, commandes, utilisation d'une fonction, notifications répétables). Les deux se combinent dans les filtres (plan Starter et "downgrade" il y a moins de 30 jours).

Sources : https://www.intercom.com/help/en/articles/5245634-event-limits-troubleshooting-and-f-a-q.md, https://www.intercom.com/help/en/articles/2433372-custom-attributes-vs-events-what-s-the-difference.md

## 36. Suivi d'événements : envoi et bonnes pratiques

- Utilité : filtrer et cibler par action (plus de N fois, première fois, "X jours" depuis la dernière fois, à chaque fois pour des notifications transactionnelles). Suivi pour users connectés comme pour visiteurs. Seuls les 90 derniers jours d'événements sont consultables dans Intercom ou par l'API, mais le filtrage et l'envoi fonctionnent au-delà. Les événements d'un visiteur des 90 derniers jours avant qu'il devienne lead restent visibles. Le suivi est disponible sur toutes les offres ; la messagerie sortante basée sur les événements demande l'option Proactive Support Plus.
- Envoi : API JavaScript `Intercom('trackEvent', 'nom', metadata)` (le snippet doit être déjà chargé), Google Tag Manager, API REST (SDK PHP, Node, Ruby, Go, Java, .NET ; paramètre `created_at` pour rattraper l'historique ; les événements envoyés par l'API REST ne déclenchent pas Banners ni Carousels, utiliser JavaScript ou les SDK mobiles), SDK mobiles (iOS, Android, Cordova/Phonegap), apps (Stripe, Segment). Intercom suit lui-même certains événements (vues de pages, interactions Help Center).
- Métadonnées (20 maximum par événement) : String (255 caractères), Number, Date, Link, Rich link (objet `{url, value}`), Image, Stripe (facture, client ou charge), Monetary (montant avec devise). Noms de clés insensibles à la casse, sans `.`, `$` ni caractères spéciaux ; les tirets ne sont pas affichés mais restent des clés distinctes. Les métadonnées ne sont pas formatées dans les messages : les envoyer prêtes à lire.
- Archivage (Settings > Data > People > Events) réversible, mais un événement archivé n'est pas recréé s'il est renvoyé. Ajouter une description à chaque événement.
- Bonnes pratiques : événements significatifs plutôt que chaque clic, métadonnées en juste quantité, noms au passé ("Purchased item", "Created profile"), événements pour les interactions entre users (invitations).

Sources : https://www.intercom.com/help/en/articles/216-record-customer-activity-with-event-tracking.md, https://www.intercom.com/help/en/articles/175-set-up-event-tracking-in-intercom.md

## 37. Contacts Activity API

Flux horodaté des changements de contacts : créé, rôle modifié, supprimé définitivement, fusionné. Requiert la version `Preview` (en-tête `Intercom-Version: Preview`) et un jeton avec le scope `read_users_companies` ; `GET /contacts/activities` ; pagination par curseur `starting_after` (`per_page` 50 par défaut, 150 au maximum, via `pages.next`). Limites : seulement IDs, rôles et horodatages (pas d'e-mail ni de nom) ; conservation 90 jours ; pas de rattrapage (contacts créés ou mis à jour après le 6 août 2026) ; livraison au moins une fois (dédupliquer par ID de contact et type d'événement) ; écriture au mieux (un événement peut manquer) ; suppressions définitives seulement (un contact archivé n'est pas "supprimé"). Disponible avec le plan Contact Activities dans les régions US, UE et AU ; pas dans les workspaces Fin Standalone.

Sources : https://www.intercom.com/help/en/articles/16258619-track-contact-changes-with-the-contacts-activity-api.md

## 38. Qualification des leads et fiches de contacts

- Qualification : définir le client idéal (objectif, rôle, secteur, taille, B2B ou B2C, lieu, volume, durée, prérequis). Réglages "Qualification" : données par défaut Name, Email, Phone, Company name, Company industry, Company size, Company website ; ajout de données existantes ou nouvelles (Create new data). 30 attributs de qualification au plus. Noms simples (vus des leads quand Workflows les collecte), formats texte, nombre, vrai ou faux, liste ; le nom ne se modifie pas (supprimer puis recréer) mais format, options et description oui. Ne pas poser trop de questions. L'accès à l'Inbox est nécessaire pour qualifier ; Intercom recommande Fin Sales Agent pour qualifier, nourrir et convertir automatiquement.
- Fiche d'un user : colonne About (activité, langue, sessions, attributs personnalisés), pastille verte "en ligne" quand un onglet avec le Messenger est ouvert (Last seen = dernière requête reçue ; les deux peuvent diverger ; pour une application monopage, suivre le guide d'intégration pour maintenir Last seen), événements avec métadonnées, tags, segments, notes internes (modifiables ; suppression irrécupérable ; permission "Data and Security" pour supprimer). Segments par défaut : New (inscrit depuis 1 jour), Active (30 jours), Slipping away (pas de connexion depuis 60 jours).
- Fiche d'une entreprise : état (nouvelle, active, en perte de vitesse), ancienneté, sessions, plan, dépense mensuelle, liste de users (qu'on peut taguer par rôle), notes (suppression irrécupérable, avertissement avant).
- Propriétaires (owners) des leads et users : ouvre les notifications "New conversations with leads and users you own", les filtres par Owner, les messages ciblés. Trois méthodes : manuelle (section Details, "No owner"), synchronisation avec les propriétaires de leads de Salesforce (nécessite Account Ownership dans l'offre ; correspondance par e-mail ; ordre account owner, contact owner, lead owner ; Salesforce écrase un choix manuel, et empêche le choix manuel), API (`owner_id` = admin ID ; seulement dans le modèle tarifaire récent, offre Expert). Seuls les teammates avec siège complet peuvent être propriétaires ; pas de propriétaire pour une entreprise. Workflows (action Assign) ou Simple automations pour router vers le propriétaire. Permission "Can reassign conversations and edit lead or user ownership" pour restreindre.
- Alertes de retour d'un lead possédé : notifications (bureau, mobile, e-mail) quand il revisite le site ou clique un lien d'e-mail, avec URL ciblée (ex. page tarifs). Fonction dépendant de l'offre.

Sources : https://www.intercom.com/help/en/articles/1155528-define-the-right-qualification-data-for-your-business.md, https://www.intercom.com/help/en/articles/211-know-every-user-and-company-personally.md, https://www.intercom.com/help/en/articles/214-get-valuable-user-insight-from-day-one.md, https://www.intercom.com/help/en/articles/1917394-assign-an-owner-to-your-leads-and-users.md, https://www.intercom.com/help/en/articles/2835148-get-alerts-when-a-lead-you-own-revisits-your-site.md

## 39. Tags : gestion, descriptions, planification des données

- Gestion des tags (Settings > Data > Tags) : exige la permission "Can manage tags". + New tag ; renommer (appliqué partout) ; Archive (le tag ne peut plus être ajouté mais reste utilisable pour filtrer le contenu déjà tagué ; avertissement s'il sert dans un segment People ou une audience de message, pas pour les articles ; impossible de créer un nouveau tag de même nom, restaurer l'ancien) ; Delete (via Archive puis "Delete immediately", définitif). Retirer un tag d'une conversation ou d'un profil : survol puis X. Pas de limite stricte, mais trop de tags ralentit ; pas d'export de la liste (copier-coller depuis la page).
- Descriptions (Settings > Data > People, icône crayon) : possibles pour tout attribut ou événement personnalisé, visibles au survol d'une colonne ; pas de description personnalisée pour les attributs standard (leur description intégrée s'affiche au survol).
- Outil de planification des données personnalisées : feuille de spec à partager aux ingénieurs (événements ; attributs de type nombre, chaîne, timestamp Unix, booléen).

Sources : https://www.intercom.com/help/en/articles/3527143-create-edit-archive-or-delete-tags.md, https://www.intercom.com/help/en/articles/444-can-i-add-descriptions-to-my-custom-attributes-and-events.md, https://www.intercom.com/help/en/articles/1732-custom-data-planning-tool.md

## 40. Attributs au service de Fin, Workflows et Data connectors

- Cinq types d'attributs : People, Company, Conversation, Ticket, et temporaires (nouveaux). Les Fin Tasks sont une fonction héritée : depuis le 12 mars 2026 on ne peut plus en créer, tout nouveau développement se fait en Fin Procedures ; les Tasks existantes continuent de fonctionner.
- Attributs de conversation et de ticket : renseignés à la main dans l'Inbox, par l'étape "Collect data" des Workflows, ou automatiquement par Fin avec les Fin Attributes (classification de chaque conversation : type de demande, urgence, sentiment, pour déclencher des workflows, router, faire des rapports). Conversation ID est lisible dans Workflows, Tasks et Procedures (Read attribute).
- Attributs temporaires : valables pour une seule exécution de Procedure ou de Workflow, non enregistrés pour les rapports (numéro de réservation choisi, date de livraison, classification demandée à Fin). Création : dans une étape Instruction, taper "@", Update attribute, Create attribute (format, nom, description, Create and insert). Utilisables aussi dans une Condition ou une note "@Add note".
- Dans une Procedure : "@" puis Read attribute (utiliser une donnée) ou Update attribute (enregistrer), pour attributs people, company, conversation ou temporaires. Collecter des données : écrire l'instruction (demander le numéro de commande puis "@Update attribute"), puis une étape Condition ; dans un Workflow, étape "Collect data".
- Data connectors : lisent ou modifient un système externe ; les attributs s'insèrent avec l'inserteur `{..}` dans l'URL et le corps de la requête. Dans une Procedure : "@" puis "Call data connector" sans mappage d'entrées ou de sorties ; la réponse se lit dans les étapes suivantes (@Read attribute, par exemple "Get orders > status") mais n'existe que dans la Procedure et n'est pas un attribut de conversation visible dans l'Inbox ; pour l'enregistrer, "Handoff to workflow" (la Procedure ne reprend pas après le transfert). Dans un Workflow : créer dans le connecteur les mêmes attributs que ceux du workflow puis mapper les entrées de l'action. Une branche de workflow qui teste un attribut d'entreprise est vraie si une seule des entreprises du contact le remplit.

Sources : https://www.intercom.com/help/en/articles/10546434-how-attributes-can-power-your-fin-procedures-workflows-and-data-connectors.md

## 41. Variables de nom et valeurs de repli

- `#fn` ou `{{first_name|fallback:"..."}}` dans macros et modèles ; en HTML `{{ first_name | fallback:"..." }}` ; dans un Post, insérer l'attribut "first name" puis régler le repli via l'icône d'alerte jaune ; dans une macro, Insert attribute > First name ; appel d'une macro avec `SHIFT + #` en réponse. Intercom découpe le nom en prénom et nom ("Dr. Drew Bloggs" donne Drew et Bloggs, "Bloggs, Joe" donne Joe et Bloggs, "Dr Bloggs" n'a pas de prénom) ; un nom absent est remplacé par l'e-mail, le `user_id` ou un pseudonyme ("Pink Stereo from Atlanta").
- Pièges : prénom tiré d'un attribut personnalisé au lieu de l'attribut par défaut ; nom vide (non obligatoire) ; un ping avec un champ nom vide écrase le nom existant ; iOS non identifié apparaît comme "User m4m2" ; salutation codée en dur ("Hi First Name") ; le premier message d'un workflow déclenché à l'ouverture d'une conversation peut partir avant que le SDK ait identifié l'utilisateur (nom vide, donc toujours un repli) ; avec "Send separately" sur un envoi multiple, le nom n'est pas personnalisé par destinataire (repli ou vide). Identifier les utilisateurs le plus tôt possible avec un identifiant stable.

Sources : https://www.intercom.com/help/en/articles/12458988-how-to-use-name-variables-in-intercom.md, https://www.intercom.com/help/en/articles/8827723-contacts-faqs.md

## 42. Importer des contacts

Sources d'import : CSV, API REST, Mailchimp, Mixpanel. Accès : Contacts > New users or leads > Import people, ou Settings > Data > Imports & exports. Pas d'import de données d'entreprise par CSV. Un contact importé qui correspond tout de suite à un message live reçoit ce message immédiatement.

CSV :
- Choisir Import users (users connectés) ou Import leads ; taille maximale 20 Mo (découper au-delà). Colonne `user_id` en minuscules avec underscore ; identification par `user_id` (recommandé) ou e-mail, `user_id` prioritaire ; `user_id` obligatoire sans e-mail. Chaque ligne devrait avoir les deux. Tous les users ou leads du CSV doivent avoir une adresse e-mail. Date d'inscription : DD/MM/YYYY (sans heure), ISO 8601 ou timestamp Unix. Les colonnes supplémentaires deviennent des attributs personnalisés (à nommer). Il est conseillé d'étiqueter la liste importée avec un tag pour la retrouver (délai de quelques minutes pour l'application des tags).
- Piège de doublon : un CSV avec e-mail ET `user_id` sur un contact existant sans `user_id` crée un doublon (l'ordre est Intercom ID, `user_id`, e-mail ; il n'y a pas de repli sur l'e-mail). Mettre d'abord les `user_id` manquants par l'API. Mise à jour : même `user_id` avec un nouvel e-mail met à jour l'e-mail ; un nouveau `user_id` avec l'ancien e-mail crée un nouveau contact.
- Mise à jour par CSV : possible (valeurs, nouveaux attributs), colonne e-mail requise. Les valeurs CSV ou API écrasent les modifications manuelles de qualification.
- Téléphones : indicatif pays (`+1` ou `001`), pour WhatsApp chaque ligne doit aussi avoir un e-mail ou un `user_id`.
- Rapport d'erreurs : Settings > Data > Imports & exports > CSV imports > Download error report (numéro de ligne, `user_id`, e-mail, colonne, type d'erreur comme "Invalid email", "Missing email", "Mismatched data type", "Max length exceeded", "Multiple records matched" ; réservé au teammate qui a lancé l'import ; conservé 30 jours ; pas d'e-mail de notification). "Multiple records matched" : plusieurs contacts avec la même adresse ; renseigner `external_id` par l'API.
- API REST : importer users et attributs, puis événements historiques par l'Events API ; tutoriel pour importer depuis du JSON.
- Historique des imports dans les réglages.
- Causes de doublons : `user_id` et e-mail utilisés de façon incohérente, intégrations (Shopify) qui apparient sur l'e-mail, appariement à l'import quand les deux champs divergent, users et leads traités comme objets distincts, SDK mal initialisé (un `user_id` aléatoire pour l'anonyme), WhatsApp créant des profils par numéro seul (activer "Identify existing users"). Prévention : toujours des identifiants cohérents, initialiser le SDK avec le seul `app_id` pour un anonyme puis mettre à jour après connexion, appeler `Intercom('shutdown')` avant la déconnexion, migrer les ID (UUID) par l'API via `external_id`.
- Mixpanel (Import people) : e-mail, nom, `last_request_at`, `created_at`, `mixpanel_id` ; tag automatique du type "Mixpanel Import - date". Mailchimp (app Mailchimp import de l'App Store) : prénom, nom, e-mail des abonnés seulement (pas les désabonnés), pas de données personnalisées, users seulement (pour des leads, exporter un CSV de Mailchimp), tag automatique, e-mail de confirmation.
- Stripe : l'application Stripe de l'App Store permet de créer un compte Intercom et de synchroniser les données de paiement, de plan et de solde, mais ne donne ni Messenger ni messages in-app (il faut le code JavaScript et un abonnement ou essai).

Sources : https://www.intercom.com/help/en/articles/177-import-your-user-data-into-intercom.md, https://www.intercom.com/help/en/articles/299-import-your-mixpanel-contacts.md, https://www.intercom.com/help/en/articles/296-import-your-mailchimp-contacts.md, https://www.intercom.com/help/en/articles/829-get-started-with-intercom-by-integrating-stripe.md

## 43. Numéros de téléphone des contacts

- Les SMS et WhatsApp sortants, et l'appariement des SMS et WhatsApp entrants à un profil, utilisent l'attribut par défaut Phone. Le numéro doit être valide, avec indicatif pays (`+XX` ou `00XX` ; sans indicatif, pas de ciblage des SMS sortants ni d'appariement des entrants), et compatible SMS ou WhatsApp (les fixes échouent souvent). Les caractères `( ) -` et espaces sont retirés. Format E.164 à l'import. Exemples d'indicatifs : +1 États-Unis et Canada, +44 Royaume-Uni, +55 Brésil, +61 Australie.
- Ajout : manuel, snippet du Messenger, API, CSV, intégrations (Salesforce).
- Validation (Settings > Data > People, crayon du champ Phone) : "Validate user phone number" (rejette les numéros invalides : E.164, bon indicatif, plan de numérotation du pays, par exemple +34270112233 invalide) et "Prevent updates via the Messenger" (à activer ensemble car la validation ne s'applique pas au Messenger). Le numéro WhatsApp est assigné automatiquement depuis le CSV ou les réglages et ne se supprime pas en changeant le téléphone : seul le support peut l'effacer.

Sources : https://www.intercom.com/help/en/articles/6311200-customer-phone-numbers.md

## 44. FAQ des contacts : données, suppression, archivage, export

- Recherche d'un contact : Contacts > + Add filter > Phone, Email ou User ID > Is ou Contains. Intercom ne récupère pas seul les users d'un site : il faut appeler `Intercom('boot')`. Données collectées pour un visiteur anonyme : première et dernière visite, dernier contact, sessions web, langue et version du navigateur, URL visitées, ville et pays, système ; rattachées à un cookie `intercom-id` ou `intercom-session`. Accès par l'interface ou l'API (lire, mettre à jour, convertir, supprimer).
- Priorité des données de qualification : la saisie manuelle prime (jamais écrasée par ping ni bot, sauf CSV ou API REST ; bouton re-sync pour reprendre la collecte automatique), puis les données de ping, puis celles collectées par bot (ajoutées seulement si l'attribut est vide).
- Modifier un e-mail : possible depuis le profil (section Qualification) si l'on utilise des User ID ; sinon l'e-mail est l'identifiant et ne change pas (archiver et recréer).
- Suppression définitive : Settings > Data > People > Delete Data (saisir `user_id` ou e-mail, Permanently delete) ou point d'accès API "Delete contact" (jeton et Intercom ID). Récupération possible par le support dans les 7 jours, ensuite destruction. Les commentaires CSAT de la personne sont anonymisés et ses notes marquées supprimées ; les conversations où elle est seule participante (tickets compris) sont supprimées, sinon seuls ses messages et ses données partent ; les conversations historiques de contacts archivés ou supprimés restent comptées dans les rapports. Les exports déjà produits sont à supprimer aussi (RGPD). Pour recréer un contact avec les mêmes identifiants pendant les 7 jours : renommer l'identifiant par l'API (`123_delete`), supprimer à nouveau, recréer.
- Mettre à jour plutôt que créer : toujours le même `user_id` ; `external_id` de l'API REST est le même identifiant que le `user_id` du JWT du Messenger, sinon création d'un nouveau contact ; un nouvel identifiant avec le même e-mail crée un doublon "impossible à fusionner".
- Notes : tout teammate pouvant créer des notes de contact peut les supprimer (aucune restriction possible ; la permission "Can delete replies and notes from a conversation" ne s'applique pas).
- Liens directs vers un profil : par `user_id`, par `id` Intercom, ou par e-mail unique ; adapter le domaine à la région (`app.eu.intercom.com`, `app.au.intercom.com`).
- Utilisateurs manquants par rapport à votre système : bloqueurs de JavaScript (listes de blocage de trackers) ; synchroniser le back-end via l'API.
- Avatar d'un contact : par API (objet `avatar` dans Update Contact) ou dans l'installation du Messenger. Pas d'attributs personnalisés pour les teammates.
- HIPAA : Intercom a passé une attestation HIPAA ; un BAA n'est possible que sur l'offre Expert (sans BAA, ne pas transmettre d'ePHI) ; couvre tous les produits (Inbox, Messenger, e-mail, SMS, Contacts, Fin, Copilot, IA de la téléphonie, Pro, Fin for Ecommerce) ; le rapport d'attestation est confidentiel (NDA pour les non-clients), accessible dans les réglages de sécurité ; passer à Expert met fin aux avantages des programmes Startup ou Early Stage.
- Sessions web : nouvelle session après plus de 30 minutes sans ping, ou après plus de 24 heures d'activité continue, ou changement de rôle, ou premier ping. Sessions mobiles iOS : première inscription puis chaque ouverture espacée de 20 secondes (Android similaire) ; le web mobile compte comme web. Sessions d'entreprise : seulement quand le ping utilisateur contient l'objet company ; les sessions passées restent comptées après départ du user.
- Présence en ligne : battement toutes les 30 secondes, hors ligne après 2 minutes sans battement ; la liste ne rafraîchit que les pastilles vertes, pas les nouveaux contacts.
- Autres limites : impossible de filtrer les iPad (même identifiant que les Mac) ; attributs par défaut (Name, Account, Owner, Lead category, Conversation rating, Email, Email domain, Phone, User ID, First seen, Signed up, Last seen, Last contacted, Last heard from, Last opened email, Last clicked on link in email, Web sessions, Country, Region, City, Timezone, Continent code, Country code, Browser language, Language override, Browser, Browser sessions, OS, Person tag, Unsubscribed from email, Marked email as spam, Has hard bounced, cinq UTM, Referral URL, Subscription type opt-ins, Last survey received, Whatsapp number, Companies, Phone number country). `Has hard bounced` est en lecture seule ; le support peut sortir l'adresse de la liste de rebonds (mais l'attribut lui-même n'est pas réinitialisable). Codes de langue pour `language_override` : ar, bg, bs, ca, cs, da, de, de-form, el, en, es, et, fi, fr, he, hr, hu, id, it, ja, ko, lt, lv, mn, nb, nl, pl, pt, pt-BR, ro, ru, sl, sr, sv, tr, uk, vi, zh-CN, zh-TW.
- Erreurs : "user already exists" renvoie l'Intercom ID du contact existant (le récupérer avec Get a contact) ; contacts mobiles sans nom ni filtre : e-mail ou `user_id` absent au démarrage du Messenger ; "The Person has a Company Email Address and Cannot be Edited" : retirer l'adresse de la liste "Company addresses to ignore in group conversations" des réglages de redirection e-mail.
- Archivage : suppression douce (invisible, conversations et tickets suspendus, exclu des statistiques et du suivi) ; Contacts > sélection > More > Archive users ; en masse, filtrer et ne rien cocher (vérifier le nombre dans la confirmation ; traitement en arrière-plan). Restauration automatique si la personne revient ou se reconnecte, ou via CSV (un lead de même e-mail qu'un lead archivé crée un nouveau lead). Impossible d'exporter ni de lister par API les contacts archivés ; exporter avant d'archiver.
- Export : Contacts > sélection > More > Export users (colonnes affichées ou toutes ; seulement nom et ID de la dernière entreprise) ; fichier envoyé par e-mail, lien valable une heure ; les exports des 30 derniers jours se retrouvent dans Settings > Data > Imports and exports > CSV exports (contacts, entreprises, macros, articles ; pas les exports de rapports).
- Protection contre le "list bombing" (inscriptions de masse par robots avec noms contenant des liens de spam, qui déclenchent des campagnes de bienvenue vers de fausses adresses et abîment la délivrabilité) : filtrer et archiver les faux comptes ; double opt-in (lien de confirmation) et reCAPTCHA sur le formulaire d'inscription.

Sources : https://www.intercom.com/help/en/articles/8827723-contacts-faqs.md, https://www.intercom.com/help/en/articles/8851551-how-to-archive-a-user-or-lead.md, https://www.intercom.com/help/en/articles/8851609-how-to-export-users-leads-or-company-data.md, https://www.intercom.com/help/en/articles/3202277-how-to-protect-yourself-against-email-list-bombing.md, https://www.intercom.com/help/en/articles/9277608-country-browser-timezone-region-and-os-reference-list.md

## Pour MEGGA

Ce qui, dans ce lot, sert directement le contexte de MEGGA (faits relevés, sans recommandation générale).

Identité des contacts
- Un titulaire peut être représenté par un contact de type user portant un `user_id` (champ `external_id` dans l'API REST) stable, par exemple l'identifiant de support de forme `MG-XXXX-XXXX`, et son e-mail. L'ordre d'appariement est Intercom ID, puis `user_id`, puis e-mail, sans repli sur l'e-mail quand un `user_id` existe. Un `user_id` incohérent ou réutilisé crée des doublons ou mélange des conversations ; `-1`, `null`, `undefined` sont à proscrire ; un e-mail ne doit pas servir de `user_id` quand un identifiant stable existe.
- Le courrier arrivant sur support@megga.ai crée d'abord des leads (par e-mail entrant) ; ces leads ne se fusionnent avec un user que dans des conditions précises (cookie commun, ou réglage de fusion par e-mail seul qui exige la vérification d'identité par JWT, ou fusion par l'API). Les leads créés par l'API n'ont pas de cookie et ne fusionnent jamais seuls. Une fusion lead vers user est irréversible. Une personne qui écrit depuis une autre adresse que celle de son compte MEGGA reste un contact distinct.
- La vérification d'identité par JWT du Messenger empêche l'usurpation d'un `user_id` (accès à l'historique) ; sans elle, les attributs protégés ne peuvent pas être mis à jour depuis le Messenger.

Ce que MEGGA peut confier à Intercom (données de contact)
- Attributs et événements peuvent porter des chiffres et des états : offre (Plus, Pro, Ultra), périodicité, devise (CHF ou EUR), état de l'abonnement (essai, actif, impayé, pause), date de fin d'essai ou de renouvellement (en timestamp Unix en secondes, nom finissant par `_at`), solde ou consommation de crédits en valeurs numériques, identifiant de support. Ces données serviraient au ciblage, aux vues de l'Inbox et aux réponses de Fin (via attributs ou Data connectors).
- Un Data connector permet à Fin ou à un Workflow d'interroger un système externe disposant d'une API (par exemple l'état d'un compte ou d'une facture). Les réponses restent dans la Procedure et ne deviennent pas des attributs visibles de l'Inbox sauf transfert à un Workflow. La vérification du client (Settings > Workspace > Security > Customer authentication) conditionne l'exécution des requêtes externes.
- L'application Stripe d'Intercom synchronise plan, solde et paiements vers les contacts ; elle ne remplace pas le Messenger. Le type de métadonnée d'événement Stripe (facture, client, charge) et le type monétaire existent.
- L'API Contacts Activity (version Preview, jeton `read_users_companies`) donne les créations, changements de rôle, suppressions définitives et fusions des 90 derniers jours, utile pour garder la console interne en cohérence ; elle ne contient ni noms ni e-mails.

Ce qu'il ne faut pas lui confier (règle de confidentialité de MEGGA : l'équipe ne lit jamais le contenu de l'agent d'un titulaire)
- Aucun contenu produit, lu ou retenu par l'agent d'un titulaire ne devrait entrer dans un attribut, un événement ou une métadonnée : Intercom les affiche à tous les teammates dans le profil, les rend filtrables et les utilise pour les messages ; les métadonnées ne sont pas formatées, et les attributs de conversation et de ticket sont lus par Fin et Copilot. Seuls des chiffres et des états correspondent à la règle.
- Les notes de contact sont supprimables par tout teammate pouvant en créer (impossible de restreindre) et les suppressions sont irrécupérables.
- Les listes de choix (35 options maximum) et les textes de 255 caractères maximum ne conviennent pas à du contenu libre.

Limites et quotas à connaître
- 500 attributs personnalisés actifs (People et Company confondus, jamais supprimables, seulement archivables, noms non modifiables) ; 2 000 événements actifs ; 20 métadonnées par événement ; un événement dans 50 messages live au plus ; API REST 10 000 appels par minute ; imports CSV de 20 Mo ; 300 marques au maximum ; copies de contacts d'un workspace à l'autre impossibles nativement.
- Copilot et traduction IA : 10 conversations gratuites par teammate et par mois, puis siège Copilot illimité ; Fin multilingue 45 langues.
- Offres : team inboxes, Workflows et automatisations d'Inbox, lite seats, suppression de la marque Intercom (Advanced et Expert) ; rôles personnalisés, import de teammates en masse, marques multiples, propriétaires par API, BAA HIPAA (Expert) ; messages sortants avec enquêtes, product tours, Series et messagerie par événements (Proactive Support Plus) ; CX Score sur tous les échanges (option Pro avec Fin). Aucun prix n'est donné dans les pages de ce lot.
- Workspace de test : gratuit sur Advanced et Expert, mais sans réponses IA de Fin et sans transfert de données vers la production. Workspace de développement : 20 contacts au plus, pas d'e-mail sortant, pas d'hébergement UE, non convertible.

Données personnelles, nLPD et RGPD
- Trois régions d'hébergement des données (US, UE, Australie) avec des identifiants distincts par région ; la région du workspace est visible dans l'URL (`app.eu.intercom.com`) et dans Settings > Workspace > General. Une réponse de la FAQ de démarrage affirme pourtant que la plateforme est hébergée entièrement dans la région us-east-1 (rubrique pour les clients en Chine) : contradiction apparente avec l'existence de la région UE, à vérifier auprès d'Intercom avant tout engagement sur la localisation des données.
- Suppression : l'archivage est une suppression douce réversible (le contact et ses conversations reviennent si la personne se reconnecte) et ne répond pas à une demande d'effacement ; l'effacement passe par Settings > Data > People > Delete Data ou l'API Delete contact (récupérable 7 jours par le support, puis détruit ; CSAT anonymisé ; conversations à un seul participant supprimées ; les exports déjà faits sont à supprimer aussi). Les teammates retirés ne sont pas effacés (désactivés, données conservées) ; leur suppression définitive est un autre parcours.
- Les exports CSV de contacts arrivent par e-mail avec un lien valable une heure et restent listés 30 jours.
- Un fichier HAR de dépannage peut contenir cookies et jetons : ne pas le partager au-delà du support d'Intercom.
- La géolocalisation vient d'un service tiers par IP et ne se corrige pas par l'API ; les adresses e-mail ont été retirées du message quotidien d'inscriptions.

Fonctionnement d'équipe réduite (deux associés)
- Les rôles personnalisés sont Expert seulement ; sinon on règle les permissions teammate par teammate. Un seul rôle par teammate ; on ne peut pas modifier son propre rôle ; au moins un admin doit rester. Les propriétaires du workspace (Workspace owners) reçoivent les annonces de service ; le dernier propriétaire ne peut pas être retiré.
- Teammate Alias et "Customer-facing name" masquent l'identité réelle des associés et le nom interne du workspace ; piège : certaines modifications de profil désactivent l'alias sans prévenir.
- Les horaires par défaut sont 24 h sur 24 tant que rien n'est configuré ; "Waiting for a teammate" est piloté par une automatisation simple distincte du réglage de délai de réponse. Le délai dynamique affiche "replies as soon as they can" avec moins de 5 conversations en 7 jours.
- Les notifications se règlent par teammate (push après 10 secondes, e-mail après 3 minutes) ; pas de pause possible ; les conversations non assignées et les équipes sont muettes par défaut dans le navigateur.

Risques et coûts relevés
- Doublons de contacts (mauvais `user_id`, import CSV avec e-mail et `user_id` sur un profil sans `user_id`, leads par e-mail) et doublons d'entreprises (changement de `company_id`) : corrigés à la main ou par l'API, jamais automatiquement ; les messages déjà envoyés ne se rappellent pas.
- Un message proactif live peut partir tout de suite à un contact fraîchement créé ou importé qui correspond à l'audience ; délai de disponibilité d'un nouveau contact de 2 à 10 minutes.
- Les formulaires d'inscription peuvent être attaqués par "list bombing" ; un hard bounce ferme définitivement l'adresse chez Intercom (seul le support peut la rouvrir), ce qui concerne les e-mails de fin d'essai ou de paiement refusé s'ils transitent par Intercom.
- Les messages de bots (Workflows) ne déclenchent pas de push ; les messages de workflows s'affichent traduits pour le teammate, pas tels que reçus par le client.
