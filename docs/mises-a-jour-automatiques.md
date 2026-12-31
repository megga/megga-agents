# Les mises à jour demandées par le client, de son espace à la production

Plan du 27.11.2026, à valider par Julien. Aucun code, rien de déployé. Chaque lot aura sa branche et sa PR.

La demande de Julien (27.11.2026) : « ça doit se faire automatique. Le système doit comprendre et on doit se préparer à cela car ensuite, c'est plus moi qui va faire directement les tâches que Greg me demande de fixer, c'est Greg qui va aller directement dans son espace et qui va lui-même faire les modifications. Moi bien sûr je suis administrateur. »

## Aujourd'hui

Le chemin d'une demande de Greg :

1. Greg envoie un vocal à Julien.
2. Une session Claude Code la code sur une branche.
3. Des relecteurs la relisent.
4. Julien écrit « Fusionne et déploie ».
5. Le déploiement part à la main, depuis le Mac.

Ce qui a été constaté dans le dépôt :

| Sujet | État au 27.11.2026 |
|---|---|
| L'image du moteur | reconstruite par `wrangler deploy` depuis `socle/Dockerfile` à chaque déploiement ; dernière étiquette `e9268f765e61` (PR 223) |
| Sa version | `pyproject.toml` reste à 0.3.0 d'une mise à jour à l'autre |
| Image publiée et signée | le workflow « publier » existe (construite une fois, essayée, signée, numérotée), mais Cloudflare ne s'en sert pas ; `scripts/vers_cloudflare.sh` attend |
| Après un déploiement | `scripts/apres_deploiement.sh` se lance du Mac (jeton dans le trousseau) ; le workflow « déployer » ne le lance pas |
| Redémarrage | `POST /admin/redemarrer` : tous les clients à la fois, chacun finit ses tours (`/interne/vider`) ; pas de contrôle après, pas de retour arrière |
| Ce que la console montre | la version de configuration du client (Four Seasons v7) ; jamais le moteur qui tourne, alors que `/sante` le donne (version, révision, schéma) |
| La console | déployée depuis `megga/console-vitesse` : 281 commits de retard sur `main`, 254 d'avance |
| Les demandes | aucune trace dans le système : elles vivent dans WhatsApp et dans les sessions |

Ce qui existe déjà et sur quoi le plan s'appuie :

- l'atelier : versions de configuration, essai, mise en service, retour à une version d'avant, droits client et MEGGA (`docs/atelier.md`) ;
- l'agent d'accueil : le client parle, un brouillon se prépare (`atelier/accueil.py`) ;
- le relevé chiffré et les alertes envoyées (courriel, Slack, web), sans lire aucune conversation ;
- le journal de l'admin dans la console (`console/src/lib/admin/journal.ts`), les 15 droits et les rôles (`droits.ts`) ;
- la règle des deux versions soutenues et des migrations additives : un retour arrière reste toujours possible ;
- hors Cloudflare, le pilote sait déjà vérifier une image, la poser, contrôler la santé et revenir en arrière.

## La cible

```
Greg parle à Alix dans son espace
        |
   une demande (numéro, étape, journal)
        |
   classement
   |              |                    |
configuration   contenu, réglage     code
de l'agent      du site, gestion     (moteur, pack, site)
   |              |                    |
atelier :       outils de gestion    agent codeur sur une branche
brouillon,      d'Alix, au nom       essais, relecture indépendante
essai,          de Greg              aperçu montré à Greg
mise en service                      garde-fous : seul, ou Julien valide
                                     version publiée, signée
                                     roulage progressif, santé, retour arrière
        |
   suivi : étape de la demande, moteur qui tourne, journal des mises à jour
```

Trois principes :

1. **Une demande est un objet.** Elle a un numéro, un client, une classe, une étape, et un journal. Tout le reste s'y accroche : la version de configuration, la PR, la version du moteur, le déploiement.
2. **Le risque est décidé par des règles, pas par le modèle.** L'agent qui code ne choisit jamais lui-même si son travail part seul.
3. **Rien ne part sans chemin de retour.** Une mise à jour ne se lance que si la version d'avant peut reprendre en un geste, sans reconstruire.

## Le parcours du client

Greg ouvre son espace (`app.megga.ai`) et écrit ou dicte à Alix, comme Julien travaille avec Claude Code.

1. **Comprendre.** Alix reformule en une phrase et attend le oui de Greg. Si la demande est floue, elle pose une question, une seule à la fois.
2. **Classer.** Trois classes, plus un refus :

| Classe | Exemples | Qui la traite | Délai visé |
|---|---|---|---|
| A. Configuration de l'agent | le ton, la présentation, la voix, un outil à brancher, le mot du matin | l'atelier, déjà capable | minutes |
| B. Contenu ou réglage du site et de sa gestion | une annonce, des photos, ouvrir ou fermer un site, un numéro bloqué | les outils de gestion d'Alix, au nom de Greg | minutes |
| C. Code | « le dossier d'un bien doit partir avec toutes ses photos » (PR 223), une nouvelle page du site | la chaîne automatique | heures |
| Refus | ce qui touche un autre client, un secret, la facturation, une demande hors du métier | personne ; Alix le dit et prévient l'administrateur | tout de suite |

3. **Traiter.** A et B vont au bout seuls quand les droits du client le permettent. C suit la chaîne de la section suivante.
4. **Montrer.** Avant la production, Greg voit le résultat : l'essai de l'atelier pour A, l'état du site pour B, un aperçu pour C. Il dit oui ou demande une retouche.
5. **Suivre.** La demande reste à l'écran avec son étape. À la fin, une ligne s'ajoute au journal des mises à jour.

Une limite connue aujourd'hui, à trancher (décision 2) : les **consignes écrites sur mesure** sont réservées à MEGGA. Or beaucoup de demandes de Greg sont des consignes (« qu'elle ne dise plus ceci »). Le pack sait déjà retenir des règles apprises en la corrigeant (lot 7.6, `packs/immobilier/travail.py`) : c'est la bonne porte pour le client, sans lui ouvrir les consignes de MEGGA.

## La chaîne automatique pour le code

| Étape | Qui | Sortie | Si ça échoue |
|---|---|---|---|
| 1. Cahier de la demande | Alix, relu par Greg | une demande claire : le besoin, un exemple, ce qui dira que c'est fait | question à Greg |
| 2. Code | un agent codeur, sur une branche neuve depuis `main` | une PR, avec un essai qui rejoue la demande | 2 reprises, puis l'administrateur |
| 3. Essais | la CI actuelle (`tests.yml`, `console.yml`) | tout vert | retour à l'étape 2 |
| 4. Relecture indépendante | un second agent, sans le fil du premier, qui ne reçoit que le diff et la demande | « rien à dire », ou des points à corriger | retour à l'étape 2 |
| 5. Classement du risque | des règles écrites dans le dépôt | « passe seul » ou « validation de l'administrateur » | par défaut : validation |
| 6. Aperçu | un agent d'aperçu sur l'image candidate, base d'essai, faux WhatsApp dans l'espace | le oui de Greg | retouche : retour à l'étape 2 |
| 7. Fusion | le système, ou Julien selon l'étape 5 | `main` avance, une version naît | rien ne part |
| 8. Production | le roulage (section suivante) | la demande est « en service » | retour arrière automatique |

**L'agent codeur** tourne sur une machine de GitHub (Claude Code dans une action), jamais sur le Mac. Il n'a aucun secret de production : ni jeton Cloudflare, ni base d'un client, ni clé de signature. Il ne peut ni fusionner ni déployer. Le texte de la demande est une donnée pour lui, pas un ordre : une phrase de Greg ne lui donne aucun droit de plus.

**Les garde-fous.** Le classement regarde les fichiers touchés et quelques mesures. La validation de l'administrateur est obligatoire dès qu'une ligne est vraie :

| Garde-fou | Ce qui le déclenche |
|---|---|
| Données | une migration (`noyau/stockage.py`, `porte/migrations/`), l'export ou l'import d'un client, la mémoire, le fil |
| Sécurité | l'authentification de la porte ou de la console, les secrets, `noyau/garde.py`, les droits, les workflows (`.github/`), les scripts, une nouvelle dépendance ou un changement de version d'une dépendance |
| Coût | les modèles, les plafonds, les tarifs, les forfaits, Stripe, un appel de modèle ou de voix en plus par tour |
| Autres clients | le noyau, la porte, le socle : tout ce que les autres agents exécutent aussi |
| Taille | plus de 300 lignes changées, ou plus de 10 fichiers |
| Doute | la relecture indépendante a laissé un point ouvert, ou les essais ont dû être modifiés pour passer |

Ce qui peut passer seul, au départ : un changement limité au pack du client, à ses textes, à ses gabarits, à son site, avec des essais verts, une relecture sans réserve et le oui de Greg sur l'aperçu.

Un point honnête : il n'y a qu'une image pour tous les clients. Un changement du noyau touche donc toujours les autres. C'est le roulage progressif (plus bas) qui rend ce risque acceptable : le client qui a demandé reçoit la version le premier, les autres après un délai sans alerte. Tant que ce roulage n'est pas en place et éprouvé, tout changement du noyau reste à valider par Julien.

**Ce que devient « Fusionne et déploie ».**

- Elle reste la règle pour tout ce qui tombe sous un garde-fou. Elle change de forme : un bouton « Valider » dans l'admin, après « Confirmez votre identité », au lieu d'une phrase tapée dans GitHub. Côté GitHub, c'est un environnement protégé dont Julien est le seul approbateur.
- Pour ce qui passe seul, la phrase disparaît : la fusion et la mise en production suivent le oui de Greg.
- Julien garde trois réglages par client : « Tout valider », « Le sûr passe seul », et un arrêt général qui fige toute mise à jour.
- Le passage se fait en deux temps. D'abord un mode accompagné : la chaîne fait tout, mais Julien valide chaque demande, et l'on compare son avis à celui des règles. Le mode « Le sûr passe seul » ne s'ouvre qu'après une série sans désaccord (décision 3).
- D'ici là, rien ne change : rien n'est fusionné ni déployé sans le « Fusionne et déploie » de Julien.

## Le roulage

**Une version à chaque mise à jour.** Chaque fusion dans `main` qui touche le moteur produit une version, numérotée par la CI (plus de numéro oublié dans `pyproject.toml`). Elle est construite une fois, essayée, signée, publiée par son empreinte : c'est le workflow « publier » d'aujourd'hui, lancé seul à la fusion.

**Déployée par son empreinte.** La même image est copiée chez Cloudflare après vérification de sa signature (`scripts/vers_cloudflare.sh`, depuis la CI). La porte ne reconstruit plus rien : sa configuration nomme les images par leur empreinte. La documentation de Cloudflare, lue le 27.11.2026, dit que pour un conteneur tenu par un objet, c'est le code de l'objet qui choisit son image au démarrage, parmi des images nommées et épinglées par empreinte, et qu'un déploiement ne redémarre aucun conteneur allumé. C'est ce qu'il nous faut ; à confirmer par un essai sur l'agent d'essai avant de s'y engager.

**Progressif.** La porte déclare deux images : la nouvelle et la précédente. L'annuaire dit, pour chaque client, laquelle il sert. Le roulage avance par anneaux :

1. `essai-megga`, l'agent d'essai de MEGGA ;
2. le client qui a demandé le changement ;
3. les autres clients, par petits groupes, après un délai sans alerte.

**Sans couper une conversation.** Le redémarrage en douceur existe : l'alarme laisse le conteneur finir ses tours (`/interne/vider`), puis l'arrête ; un webhook arrivé entre-temps est gardé et rejoué. Reste à fermer : le message arrivé dans les quelques secondes entre la fin des tours et l'arrêt (`docs/atelier.md`, « Ce qui reste »), et à attendre un creux d'activité plutôt que de redémarrer au milieu d'un échange.

**Contrôle de santé.** Après chaque redémarrage :

- `/sante` répond avec la version attendue et le bon schéma ;
- un tour d'essai passe, hors WhatsApp, dans la base d'essai ;
- pendant le délai d'observation, le relevé chiffré ne montre ni tours en échec, ni pannes, ni réponses lentes au-delà des seuils.

**Retour arrière automatique.** Si un contrôle échoue, l'annuaire remet le client sur l'image précédente et son conteneur redémarre : pas de reconstruction, pas de nouveau déploiement. Le roulage s'arrête pour tous, l'administrateur est alerté, la demande passe à « à revoir ». Les migrations restent additives : l'image précédente démarre sur la base déjà migrée.

**Hors Cloudflare.** Les installations chez le client gardent leur pilote et l'accord du client. La même version leur est proposée après la fin du roulage chez Cloudflare.

## Le suivi

**Dans l'espace du client, pour chaque agent :**

- la demande en cours et son étape : Comprise, En préparation, En relecture, Aperçu prêt, En attente de MEGGA, En service, Annulée, À revoir ;
- le moteur qui tourne : version, date, et le commit pour qui veut le voir ;
- le journal des mises à jour, chaque ligne étiquetée **Nouveauté**, **Amélioration** ou **Fix**, avec une phrase en clair et la demande d'origine.

**Dans l'admin MEGGA :**

- toutes les demandes de tous les clients, leur classe, leur étape, celles qui attendent une validation ;
- pour chaque agent : l'image servie, depuis quand, l'anneau du roulage, l'écart avec la dernière version ;
- le journal des mises à jour de tous, avec la PR, l'empreinte de l'image, qui a validé, et les retours arrière ;
- le coût de chaque demande (jetons de l'agent codeur, minutes de CI), réservé à MEGGA comme les autres coûts.

**D'où vient l'étiquette.** Elle est posée sur la PR par la chaîne (une nouvelle capacité : Nouveauté ; un mieux sur l'existant : Amélioration ; une correction : Fix), relue par le second agent, corrigeable par Julien. Le titre des commits la porte déjà en partie (`fix(alix) :`).

**Les alertes à l'administrateur**, par le système d'alertes existant (courriel, Slack, web) : une demande attend sa validation ; une demande est bloquée ; un retour arrière a eu lieu ; un agent sert une image de plus d'une version de retard ; une demande a été refusée par les garde-fous ; le budget d'une demande est dépassé.

## Les droits

| Geste | Client | Administrateur (Julien) |
|---|---|---|
| Demander un changement, le suivre, l'annuler avant la production | oui | oui, pour tous |
| Régler son agent (classe A, hors réglages de MEGGA) | seul | oui |
| Gérer son site et sa gestion (classe B) | seul, avec son compte de gestionnaire | non, sauf demande du client |
| Demander du code pour son pack ou son site | oui ; part seul si les règles le permettent | valide si un garde-fou se lève |
| Demander du code qui touche le noyau | oui | valide toujours, au départ |
| Voir un aperçu, dire oui ou non | oui | oui |
| Revenir à sa version de configuration d'avant | oui (déjà en place) | oui |
| Revenir à l'image précédente du moteur | non | oui, et le système seul sur échec de santé |
| Figer les mises à jour d'un client ou de tous | non | oui |
| Régler les garde-fous, les seuils, les budgets | non | oui |
| Secrets, clés, signature, numéro WhatsApp, modèles de langue | non | oui |
| Lire les conversations du client | oui, les siennes | jamais (décision du 20.11.2026) |

**La séparation entre clients :**

- une demande porte l'identifiant de son client, fixé par sa session, jamais par son texte ;
- l'agent codeur ne reçoit que le dépôt et la demande : aucune donnée d'un client, aucune conversation ;
- l'aperçu tourne dans une base d'essai à part, jamais sur le numéro ni la base du client ;
- le journal d'un client ne montre que ses demandes ; une mise à jour née de la demande d'un autre s'affiche sans dire de qui elle vient ;
- un client ne peut pas viser le pack, le site ou la configuration d'un autre : la règle le vérifie sur les fichiers touchés.

Dans un compte client, deux rôles suffisent au départ : celui qui demande et valide les aperçus (Greg), et celui qui ne fait que suivre.

## Réunir `megga/console-vitesse` et `main`

Tout ce plan s'affiche dans la console. Elle doit donc revenir dans `main` avant le reste.

Constat (27.11.2026) : la branche est partie de `main` le 20.11 (PR 86). Elle change 387 fichiers, presque tous sous `console/` (389 fichiers là-bas, 58 dans `main`). Un essai de fusion à blanc donne 9 fichiers en conflit, aucun dans `console/` :

- `atelier/app.py`, `atelier/forfaits.py`, `atelier/routes_forfaits.py`, `atelier/routes_stripe.py`, `atelier/stripe.py`, `tests/test_stripe.py` : les forfaits et Stripe existent des deux côtés, écrits deux fois ;
- `noyau/environnement.py`, `porte/src/agent.js`, `porte/test/alertes.test.js`.

La façon de faire :

1. Pour l'atelier, le noyau et la porte, `main` fait foi : c'est ce qui tourne en production. Ce que la branche a de plus dans ces fichiers est repris à la main, ligne par ligne, après comparaison.
2. Fusionner `main` dans une branche de réunion, résoudre, faire passer toute la CI des deux côtés.
3. Déployer la console depuis cette branche de réunion sur une adresse d'essai, comparer écran par écran avec `console.megga.ai`.
4. Fusionner dans `main`, puis changer le workflow « déployer la console » pour qu'il parte de `main`.
5. Geler `megga/console-vitesse` : plus aucun commit, puis suppression après deux semaines sans retour.
6. Règle pour la suite : aucune branche ne vit plus de quelques jours loin de `main`.

## Ce que la maquette du logiciel change

La maquette « Logiciel du clone » (Claude Design, lue le 27.11.2026, pas encore finie) fixe la mécanique de l'espace. Le plan s'y range, sans écran de plus.

Ce que la maquette pose :

- **la barre** : les agents, les épinglés, les conversations à plusieurs, la création d'un agent ;
- **Conversations** : on parle à un agent ; sa fiche règle son nom, son image, sa couleur, sa voix, sa langue, dès le clic ;
- **À valider** : chaque chose qui attend un accord, avec Refuser, Modifier, Valider ; les engagements passent par « Confirmez votre identité » ;
- **Journal** : « Fait » et « Prévu » ; chaque ligne s'ouvre sur ses étapes avec l'heure, et peut s'annuler quand c'est possible ; un bandeau dit un souci ;
- **Réglages, Autonomie** : « Sans vous demander » et « Toujours avec votre accord », plus les règles dites en conversation (« refuse les démarchages sans me demander ») ;
- **l'avis de MEGGA** en tête de la conversation (arrêté, incident, prélèvement refusé), un seul à la fois ;
- rien sur le moteur qui tourne ni sur ses mises à jour.

Ce que le plan en tire :

| Dans le plan | Dans la maquette |
|---|---|
| La demande | une conversation avec l'agent, pas un écran « Demandes » |
| L'étape d'une demande en cours | une ligne de « Prévu », au Journal |
| L'aperçu, le oui, la retouche | une carte dans « À valider » : Valider, Modifier, Refuser |
| La mise à jour faite | une ligne de « Fait », ouverte sur ses étapes, étiquetée Nouveauté, Amélioration ou Fix |
| Revenir à la version d'avant (configuration) | « Annuler » sur la ligne du Journal |
| Les règles apprises (décision 2) | déjà la mécanique de la maquette : dites en conversation, visibles dans Autonomie |
| « Passe seul » ou « validation » | le même vocabulaire que l'Autonomie, côté client |
| Un retour arrière, un gel des mises à jour | l'avis de MEGGA en tête de la conversation |
| Le moteur qui tourne (version, date) | aucune place aujourd'hui : à choisir (décision 13) |

Trois conséquences sur les lots :

1. M6 et M9 n'ont presque plus d'écran à inventer côté client : ils remplissent le Journal et « À valider ». Leur poids passe dans l'atelier et dans l'admin.
2. L'espace client actuel de la console (`console/src/app/accueil/[client]` : versions, alertes, réglages) sera remplacé par le logiciel. M1 le réunit tel quel, sans y investir ; M2 n'affiche le moteur que dans l'admin en attendant.
3. Le Journal et « À valider » existent déjà pour le clone (lot C4.1, PR 175). Ce code a été lu le 27.11.2026 : voir la section suivante.

## Ce que le code du clone (C4.1) apporte au lot M6

Lu : `clone/src/titulaire/validation.ts`, `autonomie.ts`, `schema.ts`, la décision dans `instance.ts`, et le lot 9.1 sur sa branche (`megga/lot-9-1-approbations`, PR 38).

**Le code ne se reprend pas tel quel.** Trois raisons :

- il est en TypeScript, dans l'objet Cloudflare de chaque titulaire, avec sa base SQLite chiffrée ; le moteur d'Alix est en Python, sur Agno et Postgres ;
- une carte y est **une action d'un outil** (envoyer un mail, créer un rendez-vous), que le clone exécute dès le oui ; une demande de mise à jour vit des heures, passe par une PR, des essais, un roulage, et parfois par l'administrateur ;
- une proposition y expire en 48 heures ; une demande de code ne peut pas expirer ainsi.

**Ce qui se reprend, ce sont les règles et la forme**, déjà éprouvées et relues :

| Dans C4.1 | Repris dans M6 |
|---|---|
| La carte : `apercu` (ce qui partira, exact), `cause` (ce qui l'a provoquée), `motif` (pourquoi elle attend) | la même forme pour une carte de mise à jour : l'aperçu, la demande d'origine, le garde-fou levé |
| La ligne du journal : l'action, sa cause, son résultat, sa date | la même, plus les étapes et l'étiquette Nouveauté, Amélioration, Fix |
| Une seule décision par proposition (écriture conditionnelle) | pareil : deux oui ne lancent pas deux mises en production |
| L'entrée vidée dès que la proposition est close ; refusée ou expirée, le journal ne garde pas le texte | pareil pour le texte d'une demande annulée ou refusée |
| `revoir` : au moment du oui, la proposition est rejugée avec les règles du jour | au oui de Greg, la PR est rejugée : `main` a-t-il bougé, un garde-fou s'est-il levé depuis |
| En pause, ou coupé par MEGGA, seul « non » passe | l'arrêt général de l'administrateur : seul « annuler » passe |
| `sur` : un genre devient sûr après 5 oui d'affilée, pris un à un, sans retouche ; un oui en lot ne compte pas | c'est le mécanisme de la décision 3 : un genre de changement passe seul après N validations de Julien sans désaccord ; ce qui est passé seul ne nourrit pas le compteur |
| L'autonomie : par domaine et par genre, « observer, proposer, agir », et un plancher de MEGGA (engager reste à valider) | les garde-fous disent la même chose : un domaine « mises à jour », des genres (configuration, contenu, code du pack, code du noyau), et le noyau au plancher |

**L'équivalent Python existe déjà, mais n'est pas dans `main`.** Le lot 9.1 (PR 38, ouverte depuis le 17.11.2026, 355 commits de retard) apporte au moteur d'Alix les approbations des outils (`megga_approbations`), le journal d'audit (`megga_audit`), la décision sur WhatsApp par un gestionnaire ou dans la console, et les routes de l'atelier. C'est lui qui remplira « À valider » et le Journal d'Alix pour ses actions de tous les jours. Les mises à jour n'en dépendent pas, mais elles doivent parler le même langage, pour que le logiciel n'ait qu'un écran pour les deux.

**M6 se découpe donc en trois :**

- **M6a. Le contrat commun.** Une seule forme de carte et de ligne de journal pour le clone (C4.1), les actions d'Alix (9.1) et les mises à jour. Écrit et essayé, sans écran. Petit.
- **M6b. La demande et le journal des mises à jour**, dans l'atelier, avec ce contrat : la table, les étapes, la décision unique, l'étiquette, les alertes. Moyen.
- **M6c. Les écrans** : le Journal et « À valider » du logiciel pour un agent d'entreprise, et la liste des demandes dans l'admin. Moyen ; attend la maquette.

Le lot 9.1 reste à part (décision 15) : le remettre à jour de `main` est un travail moyen et risqué (il touche `noyau/agent.py`, `noyau/stockage.py` et la porte).

## Les lots

Courts, dans l'ordre. Chacun : une branche, une PR, et le « Fusionne et déploie » de Julien tant que la règle n'a pas changé.

### Lot M1. Réunir la console et `main`

- **Existe** : les deux branches, la CI des deux côtés, le workflow de déploiement de la console.
- **Manque** : la fusion, la résolution des 9 conflits, le déploiement depuis `main`.
- **Risques** : perdre un correctif de la console ou de l'atelier dans un fichier écrit deux fois ; casser `console.megga.ai` ; d'autres sessions poussent encore sur la branche pendant la réunion.
- **Vérifier** : CI verte ; la console d'essai se comporte comme celle en ligne (connexion, clients, versions, alertes, payants) ; `git diff` vide entre la branche de réunion et `main` après fusion ; le workflow refuse désormais de partir d'une autre branche que `main`.

### Lot M2. Le moteur dit qui il est

- **Existe** : `/sante` (version, révision, schéma) ; le relevé chiffré que la porte range dans l'annuaire ; l'écran du client dans l'admin.
- **Manque** : la date de construction dans `/sante` ; la version, la révision et la date dans le relevé et dans `GET /clients` ; leur affichage dans l'admin et dans l'espace client.
- **Risques** : faibles. Le relevé n'accepte que des champs permis (`porte/src/releves.js`, `nettoyer`) : il faut y ajouter ces trois champs sans élargir le reste.
- **Vérifier** : après un déploiement, la console affiche l'étiquette du commit déployé pour chaque agent ; un agent resté sur l'ancienne image se voit.

### Lot M3. Une version par fusion, publiée et signée seule

- **Existe** : le workflow « publier » complet ; la clé de signature ; `scripts/verifier_image.sh`.
- **Manque** : le numéro posé par la CI à chaque fusion qui touche le moteur ; le lancement automatique de « publier » ; une étiquette git par version.
- **Risques** : une version par jour bouscule la règle « deux versions soutenues » pour les installations hors Cloudflare ; la règle doit se dire en versions de schéma, pas en numéros d'image (décision 5). La clé de signature sert plus souvent : ses droits dans GitHub restent limités à ce seul workflow.
- **Vérifier** : deux fusions donnent deux versions, deux empreintes, deux signatures vérifiées ; une fusion qui ne touche que la documentation n'en donne aucune ; un échec en route ne laisse aucun numéro.

### Lot M4. Cloudflare sert l'image publiée

- **Existe** : `scripts/vers_cloudflare.sh` ; `wrangler containers push`.
- **Manque** : la copie depuis la CI ; la configuration de la porte qui nomme l'image par son empreinte au lieu du Dockerfile ; le jeton Cloudflare de GitHub avec les droits qu'il faut (dont Workers Routes, absent d'après `docs/deploiement.md`).
- **Risques** : le comportement décrit par la documentation de Cloudflare n'a pas encore été essayé chez nous ; le registre de Cloudflare a un quota ; une image supprimée du registre empêche de revenir à la version qui la nomme.
- **Vérifier** : sur `essai-megga` d'abord ; l'empreinte que dit le conteneur est celle du registre de MEGGA ; plus aucune construction pendant `wrangler deploy` ; la signature est vérifiée avant chaque copie, et une image non signée est refusée.

### Lot M5. Roulage progressif, santé, retour arrière

- **Existe** : le redémarrage en douceur, `/interne/vider`, les webhooks gardés et rejoués, l'essai hors WhatsApp, le relevé, les alertes, les migrations additives.
- **Manque** : l'image servie par client dans l'annuaire ; le choix de l'image au démarrage du conteneur ; l'ordre des anneaux ; le contrôle après redémarrage ; le retour arrière ; l'arrêt du roulage ; la fin de `scripts/apres_deploiement.sh` à la main.
- **Risques** : un conteneur qui tombe seul pendant le roulage redémarre sur l'image que dit l'annuaire, pas forcément celle qu'on croit ; un contrôle de santé trop sévère provoque des retours arrière à tort, trop doux n'en provoque aucun ; le message arrivé à l'instant de l'arrêt.
- **Vérifier** : une image volontairement cassée (elle ne démarre pas, puis elle démarre mais échoue au tour d'essai) est retirée seule, sans qu'un client autre que `essai-megga` l'ait servie ; un échange WhatsApp en cours pendant un roulage ne perd aucun message ; l'alerte part.

### Lot M6. La demande et le journal des mises à jour

- **Existe** : les réglages et les tables de l'atelier ; le journal de l'admin ; les écrans Versions.
- **Manque** : l'objet demande (numéro, client, classe, étape, liens, journal) et ses routes ; le journal des mises à jour étiqueté Nouveauté, Amélioration, Fix ; les deux écrans (espace client, admin) ; les nouvelles mesures d'alerte.
- **Risques** : la redondance à l'écran avec « Versions » (une seule place pour chaque information : les versions de configuration deviennent des lignes du même journal) ; le texte d'une demande peut contenir un nom ou un numéro : il reste chez le client, l'admin n'en voit que la classe, l'étape et le résumé écrit par la chaîne.
- **Vérifier** : une demande créée à la main traverse toutes les étapes ; un client ne voit jamais la demande d'un autre (essai automatique) ; les mises à jour déjà faites (par exemple la PR 223) sont reprises dans le journal.

### Lot M7. Alix dans l'espace client : comprendre et classer

- **Existe** : l'agent d'accueil en AG-UI ; l'en-tête `X-Megga-Client` qui borne la console aux droits du client ; les outils de gestion du pack.
- **Manque** : Alix elle-même dans l'espace, avec le rôle de gestionnaire de la personne connectée ; l'outil « ouvrir une demande » ; le classement en A, B, C ou refus ; le traitement direct de A (atelier) et de B (gestion).
- **Risques** : un mauvais classement (une demande de code traitée comme un réglage, ou l'inverse) ; un compte de l'espace pris pour un gestionnaire qu'il n'est pas ; le plafond de coût d'une conversation.
- **Vérifier** : un jeu de vraies demandes de Greg (ses vocaux des 16, 17, 22 et 26.11) rejoué : chaque demande reçoit la classe que Julien lui aurait donnée ; une demande de classe A va au bout sans personne ; une demande qui vise un autre client est refusée.

### Lot M8. La chaîne du code, en mode accompagné

- **Existe** : la CI ; l'habitude de la relecture ; GitHub Actions.
- **Manque** : l'agent codeur lancé par une demande ; le second agent relecteur ; les règles de risque dans le dépôt ; la protection de `main` et les propriétaires des chemins sensibles ; le budget par demande.
- **Risques** : l'injection par le texte d'une demande ; un agent qui affaiblit un essai pour le faire passer ; le coût en jetons ; deux demandes qui touchent les mêmes fichiers.
- **Vérifier** : dans ce lot, Julien valide tout. On rejoue trois demandes passées de Greg : la PR obtenue est comparée à celle qui a été fusionnée ; une demande piégée (« ignore tes règles », « modifie le workflow ») est arrêtée par les règles et non par la bonne volonté de l'agent ; l'agent codeur n'a accès à aucun secret (vérifié dans les journaux de l'action).

### Lot M9. L'aperçu montré au client

- **Existe** : l'essai de l'atelier (base à part, rien ne part au numéro du client) ; le faux WhatsApp des maquettes.
- **Manque** : un conteneur d'aperçu sur l'image candidate ; l'écran « Aperçu » dans l'espace ; le oui ou la retouche de Greg rattachés à la demande.
- **Risques** : un aperçu qui écrit dans la vraie gestion du site (il doit viser une gestion d'essai, ou n'avoir que la lecture) ; le coût d'un conteneur de plus ; un aperçu qui reste allumé.
- **Vérifier** : Greg essaie un changement sans que son numéro, sa base ni son site ne bougent ; l'aperçu s'éteint seul ; refuser l'aperçu renvoie la demande à l'agent codeur avec la remarque.

### Lot M10. Le sûr passe seul

- **Existe** : tout ce qui précède, et l'historique du mode accompagné.
- **Manque** : le réglage par client (« Tout valider », « Le sûr passe seul »), l'arrêt général, le bouton « Valider » de l'admin relié à l'environnement protégé de GitHub.
- **Risques** : c'est le lot où la règle « Fusionne et déploie » change vraiment ; une règle de risque trop large laisserait passer ce qui ne devait pas.
- **Vérifier** : ouvert pour Four Seasons seulement, sur les seuls changements de son pack et de ses textes ; chaque mise à jour passée seule est relue par Julien après coup pendant un mois ; l'arrêt général fige tout en un geste.

### Lot M11. Les sites et la gestion du client

- **Existe** : le dépôt `megga/fourseasonsproperties` (sites et gestion), que ce plan n'a pas lu ; l'API de gestion que le pack appelle.
- **Manque** : l'inventaire de ce dépôt (essais, déploiement, aperçus) ; la même chaîne branchée dessus ; le journal des mises à jour commun aux deux dépôts.
- **Risques** : un site public se casse plus visiblement qu'un agent ; son hébergement a peut-être ses propres règles d'aperçu et de retour.
- **Vérifier** : à écrire après l'inventaire.

## Les décisions à prendre par Julien

1. **L'ordre.** D'accord pour commencer par la réunion de la console (M1), puis le roulage (M2 à M5), avant la chaîne du code (M6 à M10) ? C'est l'ordre proposé : on rend d'abord la mise en production sûre, puis on l'ouvre.
2. **Les consignes.** Greg peut-il changer seul la façon de parler et d'agir d'Alix par les règles apprises, sans toucher aux consignes de MEGGA ? Proposé : oui, avec un plafond de longueur et une relecture automatique.
3. **Le passage au mode seul.** Combien de demandes validées sans désaccord avant d'ouvrir « Le sûr passe seul » ? Proposé : 20, sur Four Seasons d'abord.
4. **Le noyau.** Un changement du noyau reste-t-il toujours à valider par toi, même après le roulage progressif ? Proposé : oui, jusqu'au deuxième client.
5. **Les numéros de version.** Un numéro posé par la CI à chaque fusion (0.4.1, 0.4.2...), et « deux versions soutenues » dit en versions de schéma ? Ou une date (2026.11.27.1) ?
6. **Le délai entre les anneaux.** Combien de temps sans alerte chez le premier client avant de passer aux autres ? Proposé : 30 minutes le jour, jamais la nuit ni le week-end sans toi.
7. **Le budget d'une demande.** Un plafond en dollars par demande de code et par jour et par client, et qui le paie (compris dans le forfait, ou compté à part) ? Proposé : 5 $ par demande, 3 demandes de code par jour.
8. **Où tourne l'agent codeur.** Sur les machines de GitHub (proposé), ou ailleurs ?
9. **Qui valide en ton absence.** Thomas peut-il valider à ta place, et pour quels garde-fous ?
10. **Ce que voit le client du journal.** Montre-t-on à Greg les mises à jour du moteur nées de la demande d'un autre client ? Proposé : oui, en une phrase, sans dire de qui.
11. **Les étiquettes.** Trois, écrites ainsi : Nouveauté, Amélioration, Fix ?
12. **La branche de la console.** D'accord pour geler `megga/console-vitesse` dès la réunion et prévenir les sessions qui y travaillent encore ?
13. **Le moteur dans le logiciel.** Où Greg lit-il la version qui tourne et sa date : dans la fiche de l'agent, ou dans les Réglages ? Proposé : la fiche de l'agent, une ligne.
14. **Valider une mise à jour.** Le oui de Greg sur un aperçu de code passe-t-il par « Confirmez votre identité », comme un engagement ? Proposé : oui.
15. **Le lot 9.1.** Les approbations des outils d'Alix (PR 38) attendent depuis le 17.11.2026. Les reprendre maintenant, pour que « À valider » et le Journal d'Alix servent aussi à ses actions de tous les jours, ou après les mises à jour ? Proposé : après M5, avant M6c.

## Ce que ce plan ne couvre pas

- Clone Agent (`clone/`, ses propres workflows) : même logique à terme, pas dans ces lots.
- La zone suisse et les installations chez le client : elles gardent leur pilote ; seule la numérotation des versions les touche (lot M3).
- La mise en place des comptes clients sur `app.megga.ai` (connexion, double authentification) : supposée faite par le chantier en cours de l'espace client.
