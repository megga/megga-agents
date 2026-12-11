# 18. Le plan de C4 : les actions et la file « À valider »

Écrit le 23.11.2026, après le déploiement de C3. À relire par Julien avant tout code. Le lot est décrit dans [08-lots.md](08-lots.md) ; les règles d'action dans [05-actions.md](05-actions.md) ; les risques dans [07-securite-conformite.md](07-securite-conformite.md).

**Fini quand** : un titulaire d'essai vit une semaine avec son clone sur ses mails et son agenda, avec au moins un domaine en « agir », sans aucune action hors permission.

## Ce qui existe déjà (C1 à C3)

| Élément de C4 | État | Où |
|---|---|---|
| Curseur d'autonomie, domaine par genre, trois positions | fait, avec son écran | `autonomie.ts`, console `clone/autonomie` |
| Règles dures | fait, en motifs ; pas encore traduites depuis le langage naturel | `autonomie.ts` |
| Plancher (engager reste à valider) | fait, en dur | `autonomie.ts`, `decider` |
| Contrôle de cohérence | en partie : contenu reçu, destinataire jamais vu, première fois ; dans le même code, pas par un appel séparé | `autonomie.ts` |
| File « À valider », expiration | fait côté clone (oui, non, modifier) ; **aucun écran dans la console** | `instance.ts`, `a_valider` |
| Journal | fait côté clone ; **aucun écran dans la console** | `journal` |
| Pause | fait | `/pause` |
| Crédits, jauge, recharges Stripe | fait ; ni alerte à 80 %, ni poids par genre de tâche | `instance.ts`, `commun/offres.ts` |
| Niveaux Standard et Strict | fait | passerelle, `/confidentialite` |
| Routage des modèles | trois gammes (maison, Sonnet, Opus) ; **pas de Haiku d'abord** | passerelle |
| **Les mains** (envoyer, archiver, créer un événement) | **simulées** : elles écrivent dans la base du clone, rien ne part chez Google. Le relais est en lecture seule | `faire.ts`, `relais/` |
| Notifications push Gmail, Outlook, Composio, MCP | rien | |
| Approbations et journal d'audit du lot 9.1 | sur `megga/lot-9-1-approbations`, 6 commits, pas sur `main` | |
| WhatsApp pour le clone | reporté le 22.11.2026 (porte écrite sur `megga/clone-c1-5c`, sans PR) | |
| Banc d'injections | le mail piégé de C3.6 ; à étendre aux actions | `clone/test/c3-pieges.test.ts` |

Le cœur de C4 est donc de **donner de vraies mains au clone**, sous le contrôle déjà en place, et de **montrer** la file « À valider » et le journal.

## Les questions à trancher

| # | Question | Qui | Ma recommandation | Bloque |
|---|---|---|---|---|
| 1 | **Le plancher de MEGGA** en v1 | Julien, Thomas | Oui, comme aujourd'hui, élargi : payer, signer, supprimer définitivement, changer un mot de passe ou un moyen de paiement, partager un document d'identité restent « proposer », avec la double authentification au moment du oui. Il baissera avec la confiance mesurée | C4.3 |
| 2 | **La signature IA** des textes envoyés | Julien, puis juriste | « Discrète » par défaut (une ligne : « Rédigé avec mon assistant ») ; « explicite » imposée pour un envoi autonome à quelqu'un qui n'a jamais reçu de message du titulaire | C4.2 (envois autonomes) |
| 3 | **Le rôle de MEGGA au sens du RGPD**, la base légale pour les données des tiers, l'AIPD | juriste | Lancer la consultation tout de suite, avec les six questions de 07. En attendant, aucun envoi en « agir » chez un vrai titulaire : « proposer » seulement | la semaine d'essai |
| 4 | **MCP** : catalogue fermé, ou serveurs ajoutés par le titulaire ? | Julien | Catalogue fermé en v1, revu par MEGGA (un serveur MCP est du code qui tourne avec les accès du titulaire) | C4.6 |
| 5 | **Composio** : le titulaire choisit ses outils dans une liste tenue par MEGGA ? | Julien | Oui, avec un plafond d'appels par offre ; mais après les connecteurs directs, qui servent le plus et coûtent moins | C4.6 |
| 6 | **Les accès en écriture chez Google** (nouveau) : envoyer, archiver, créer un événement demandent des portées plus larges que la lecture d'aujourd'hui | Julien | Les demander (Gmail : `gmail.send` et `gmail.modify` ; Agenda : `calendar.events`), relais toujours seule sortie. Ce sont des accès « restreints » : la validation de sécurité de Google (07) devient nécessaire avant l'ouverture au public, et l'app reste limitée à ses testeurs d'ici là | C4.2 |

Les questions 1, 4, 5 et 6 sont des choix produit : elles peuvent être tranchées maintenant. La 3 dépend du juriste et la 2 en partie ; elles ne bloquent que les envois autonomes chez de vrais titulaires.

## Les sous-lots

Une branche et une PR par sous-lot, relue par un agent neuf, CI verte, rien en ligne sans « Fusionne et déploie ».

| Sous-lot | Contenu | Peut partir |
|---|---|---|
| **C4.1 La file et le journal** | porter le lot 9.1 sur `main` (ce qui sert au clone) ; dans la console, l'écran « À valider » (l'action en mots, ce qui l'a provoquée, l'aperçu exact, oui, modifier, non, valider en lot) et l'écran Journal ; l'expiration à 48 h montrée | tout de suite |
| **C4.2 Les mains Google** | le relais en écriture, seule sortie : envoyer (avec envoi différé, pour une fenêtre d'annulation), répondre, archiver, étiqueter, créer et modifier un événement, répondre à une invitation ; une action n'est dite faite que confirmée par Google ; les notifications push de Gmail pour les mails neufs | après la question 6 |
| **C4.3 Décider en sûreté** | le contrôle de cohérence par un appel séparé (modèles maison, sans le contenu brut) ; les sorties bornées (destinataires permis par mission, pièces jointes sensibles, liens) ; les règles dures dites en langage naturel, traduites et montrées avant d'être actives ; le plancher de la question 1 ; le banc d'injections étendu aux actions, à chaque PR | tout de suite (le plancher après la question 1) |
| **C4.4 Routage et crédits** | Haiku d'abord, Sonnet quand il le faut, Opus à part (la part de Haiku, première mesure de rentabilité) ; le poids de chaque genre de tâche ; l'alerte à 80 % ; le coût par mission dans le relevé chiffré | tout de suite |
| **C4.5 Outlook** | Microsoft Graph, lecture et actions, sur le modèle de Google | après C4.2 |
| **C4.6 Composio et MCP** | une liste sûre tenue par MEGGA, le titulaire y choisit ses outils, plafond d'appels par offre ; le client MCP sur un catalogue fermé | après les questions 4 et 5 |
| **C4.7 WhatsApp** | la file « À valider » et le point du jour sur WhatsApp ; aucune donnée sensible écrite sur WhatsApp | seulement avec l'accord de Julien (reporté le 22.11.2026) |
| **C4.8 Les essais** | chaque combinaison du curseur ; le banc d'injections ; une action non confirmée jamais dite faite ; la pause immédiate ; la semaine d'essai d'un titulaire, un domaine en « agir » | à la fin ; la semaine d'essai après la question 3 |

**L'ordre proposé** : C4.1, C4.4 et C4.3 d'abord (rien ne part encore chez un tiers), puis C4.2 une fois la question 6 tranchée, puis C4.5, C4.6, C4.7 et C4.8.
