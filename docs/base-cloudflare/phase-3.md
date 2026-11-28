# Phase 3 : la fiabilité et l'exploitation, compte rendu

28.11.2026. Plan : [README.md](README.md), sections 5.9 à 5.12 et 7. Prompt : [prompt.md](prompt.md). Déroulés : [deroules.md](deroules.md). Rien n'est déployé ni fusionné. Neon n'est pas touché, Four Seasons Properties non plus.

**État : fini pour ce qui se fait sans Julien, en attente de son « go » pour la phase 4 et des étapes qui l'attendent** (section 6). Tout est essayé sur ce poste avec le vrai Litestream, puis sur la vraie plateforme (le banc, redéployé sur l'accord de Julien : les cinq exercices passent). Les critères de sortie qui demandent le client des exercices (une cellule de `megga-agents`, donc les PR 254, 255 et celle-ci fusionnées et déployées), les seaux des exports et leurs verrous sont écrits non tenus, avec ce qui les attend (section 4).

## 1. Ce qui est fait

| Fichier | Rôle |
|---|---|
| `porte/src/recopie.js` | les lignées et leur historique (devenue courante, fermée, abandonnée, supprimée) ; la restauration (une lignée neuve jamais donnée, le service « restauration » avec la source en lecture seule, le compte rendu, la bascule vérifiée contre le témoin, l'abandon) ; un instant cherché dans la lignée qui était la courante ; les lignées à supprimer ; `PROTOCOLE` 2 |
| `porte/src/agent.js` | la restauration menée par l'alarme sous le gel (lancer le service, le suivre, conclure, dégeler) ; l'effacement d'une personne (le registre d'abord) ; l'export du jour et le mensuel ; la suppression des lignées abandonnées ; les alertes de la base ; le passage d'une cellule sans base Neon à l'option B ; le journal des actions |
| `porte/src/effacements.js` | le registre d'effacements : une empreinte HMAC-SHA256 par personne, la clé dans l'objet |
| `porte/src/reserve.js` | `/_effacements` et `/_restauration`, avec le secret du bail |
| `porte/src/index.js` | les routes `…/base/activer`, `restaurer`, `effacer`, `exporter`, `exports[/<clé>]` (la liste, ou l'en-tête seul) |
| `porte/src/alertes.js`, `porte/src/releves.js` | les seuils de 2.2 (`alertesDeLaBase`) ; les SLI de la base dans le relevé chiffré, rangés dans les chiffres du jour |
| `porte/wrangler.jsonc` | les liaisons `EXPORTS_EU` et `EXPORTS_US` ; la variable `SAUVEGARDES_CLE_PUBLIQUE` (vide : aucun export) |
| `noyau/sauvegarde.py` | l'export chiffré par enveloppe, envoyé par l'entrée des exports (en un envoi ou en parties) ; la restauration depuis un export ; la ligne de commande du poste qui garde la clé privée (`cles`, `cle-donnees`, `dechiffrer`) |
| `noyau/effacement.py` | l'effacement d'une personne dans toutes les tables, en une transaction ; le rejeu du registre |
| `noyau/amorce.py` | le rejeu du registre avant Litestream ; le service « restauration » (instant donné ou export, recopie dans la lignée neuve, compte rendu) ; la durée de restauration transmise au noyau ; une panique de Litestream journalisée |
| `noyau/base_locale.py` | l'écart de recopie en secondes ; `confirmer` (une écriture critique) ; les SLI du jour en mémoire |
| `noyau/app.py`, `noyau/autour.py` | `/interne/effacer`, `/interne/exporter` ; l'échantillonnage de l'écart et le retard de la boucle ; la base dans le relevé |
| `noyau/stockage.py` | l'export dans un flux déjà ouvert (rien en clair sur le disque) ; le relevé du jour des attentes du verrou |
| `atelier/routes_stripe.py` | un événement de Stripe acquitté après la recopie confirmée |
| `tests/test_effacement.py`, `tests/test_sauvegarde.py`, `tests/test_exercices.py`, `porte/test/restauration.test.js` | les essais de la phase (section 2) |
| `porte/test/outils/serveur-reserve.js`, `tests/test_amorce.py` | le harnais local : la restauration, le registre, l'entrée des exports ; chaque démarrage dans son groupe de processus |
| `banc/scenario_phase3.py`, `banc/src/*`, `banc/wrangler.jsonc`, `banc/mesure_fenetre.py` | les exercices sur le banc ; la mesure accélérée de la fenêtre |
| `docs/base-cloudflare/deroules.md` | les déroulés : seaux, verrous et cycle de vie ; la clé des sauvegardes ; le client des exercices ; restaurer ; effacer ; disque plein ; conteneur périmé ; retour arrière ; exercices mensuels |
| `docs/base-cloudflare/README.md` | 2.3, 5.4, 5.5, 5.9 à 5.12 ; ADR-012 à 016 ; R6, R15, R20, R24 modifiés, R28 à R34 nouveaux ; questions 7 et 10 |

Commits sur `megga/base-phase-3-455746` (base : `megga/base-phase-2-1daff2`, PR 255) : `a6cece8` (le code), `5450e9e` (les exercices, le banc, les déroulés, les ADR), `6cb25e3` (la première relecture), et celui de la seconde relecture et de ce compte rendu.

## 2. Mesuré

Lieu, sauf mention : le Mac de développement (Apple M, macOS), Python 3.12.13, Node 26.13.0, Litestream 0.5.18 (`litestream-0.5.18-darwin-arm64.tar.gz`, SHA-256 `6d3e0875e5416628ef3d274e8f7bb0ecc2a19cbbe76b9ba43efe9901d82a5c84`, vérifié avant emploi), Postgres 17 local (Docker). Date : 28.11.2026.

### 2.1 Ce que garde Litestream (code lu)

Le code de Litestream 0.5.18 (`store.go`, `compactor.go`, `db.go`, `replica.go`, `s3/replica_client.go`, `server.go`), lu le 28.11.2026 :
- la compaction écrit un niveau sans effacer le précédent ; les niveaux 1 à 3 sont effacés seulement sous le plus vieil instantané gardé (`EnforceRetentionByTXID`), le niveau 0 cinq minutes après son compactage (`l0-retention`) ;
- une restauration à un instant donné part du dernier instantané d'avant l'instant, puis prend les fichiers datés d'avant lui (`CalcRestorePlan`), à chaque niveau : sa finesse est celle du niveau 0 sur les dernières minutes, celle du niveau 1 (30 s) au-delà ;
- elle lit l'horodatage de **chaque** fichier de chaque niveau (un `HEAD`, 50 à la fois : `fetchMetadataBatch`), d'où R31 ;
- `POST /sync` avec `wait` recopie le WAL puis envoie dans R2 et rend le TXID local et le recopié (`SyncDB`, `SyncAndWait`) ; `GET /list` rend l'heure de la dernière recopie réussie, notée à chaque passage réussi, même sans écriture.

### 2.2 Les exercices, en local, avec le vrai Litestream

Commande : `MEGGA_EXERCICES_SORTIE=<fichier> MEGGA_LITESTREAM_ESSAI=<binaire> .venv/bin/python -m pytest -q tests/test_exercices.py`. Le vrai noyau, la vraie amorce, la vraie réserve et l'entrée des exports (Node, R2 simulé) ; le service « restauration » avec le seul environnement que l'objet lui donne. Résultat : [mesures/exercices-locaux-2026-11-28.json](mesures/exercices-locaux-2026-11-28.json) (le passage du code final, après les deux relectures ; les précédents, le même jour, donnent les mêmes ordres de grandeur).

| Exercice | Ce qui est vérifié | Durées |
|---|---|---|
| Restauration à un instant donné | 3 tours avant l'instant, 2 après : la base restaurée a les 3, pas les 2 ; lignée 2 courante, la 1 abandonnée | service 0,66 s ; retour au service 2,7 s |
| Restauration depuis un export chiffré | la clé de données ouverte avec la clé privée (hors du « conteneur ») ; l'état de l'export, rien d'après ; une personne effacée après l'export ne revient pas (le registre de l'objet, rejoué) | export 0,04 s (4 Kio) ; service 1,3 s ; retour au service 3,2 s |
| Panne brutale sous écriture | deux personnes écrivent sans répit, tous les processus tués d'un coup (`SIGKILL` au groupe) ; écart juste avant : 1 à 8 TXID, 0,4 s | 30 tours acquittés, 30 gardés, **0 perdu** ; redémarrage 2,0 à 2,3 s |
| Bascule de lignée interrompue | le service tué pendant qu'il remet son compte rendu (la lignée neuve pleine, témoin 1) : pas de bascule, la lignée courante entière ; rejouée sur une lignée neuve, réussie | reprise 2,5 s |
| Effacement d'une personne | effacée et confirmée dans la recopie (4 tables), puis une restauration à un instant d'avant l'effacement : le registre rejoué l'efface de nouveau | effacement confirmé en 28 à 50 ms |

**Un défaut trouvé par l'exercice de la bascule interrompue** : la porte cherchait un instant aussi dans la lignée d'une restauration abandonnée (elle avait des fichiers et un témoin), dont tous les fichiers sont datés d'après l'instant : la restauration rejouée échouait (« no matching backup files »). Corrigé : seule une lignée qui a été la courante sert de source ; essai rouge sur l'ancien code, vert après.

### 2.3 La fenêtre de restauration à un instant donné, en accéléré

Commande : `.venv/bin/python -I banc/mesure_fenetre.py <litestream> <dossier neuf> <sortie> 420`. Les réglages de Litestream accélérés (le niveau 1 à 5 s, le 2 à 20 s, le 3 à 60 s ; un instantané par minute, gardé 150 s ; le niveau 0 gardé 10 s), une ligne horodatée toutes les 0,2 s pendant 7 minutes, puis une restauration à des instants de 5 s à 415 s. Résultat : [mesures/fenetre-acceleree-2026-11-28.json](mesures/fenetre-acceleree-2026-11-28.json).

| Âge de l'instant | Restauré | État restauré en retard sur l'instant de |
|---|---|---|
| 5 s (le niveau 0) | oui | 1,05 s |
| 10 s à 150 s (le niveau 1) | oui | 2,1 à 3,2 s (sous le pas du niveau 1, 5 s) |
| 180 s et plus (au-delà de la rétention des instantanés) | non : « no matching backup files available » | |

Fichiers à la fin : niveau 0 : 11, niveau 1 : 45, niveau 2 : 11, niveau 3 : 3, instantanés : 3. **Rapporté aux réglages de production** (instantané quotidien gardé 192 heures, niveau 1 à 30 s, niveau 0 gardé 5 minutes) : la fenêtre va de 168 à 192 heures selon l'heure du dernier instantané (au moins 7 jours), à la seconde sur les 5 dernières minutes, à 30 secondes au-delà. La cible de 2.2 (« à la minute près sur 7 jours ») est tenue par construction ; sa durée réelle reste à voir sur la plateforme (un exercice à un instant de six jours, au premier exercice mensuel).

### 2.4 Le banc local (des images amd64 émulées)

Commande : `npx wrangler dev --local` dans `banc/`, puis `banc/scenario_phase3.py http://127.0.0.1:8799 …`. Le vrai code de la porte (`CelluleB1` hérite d'`AgentEurope`), l'image de production, Docker sous colima sur un Mac (aarch64), donc l'image amd64 émulée. Résultat : [mesures/banc-local-phase3-2026-11-28.json](mesures/banc-local-phase3-2026-11-28.json).

- **La porte mène la restauration comme prévu** : bascule sur compte rendu (instant donné : service 1,2 s, retour au service 18,6 à 21,7 s ; export : service 6,2 s, retour 24,6 s), abandon sans compte rendu (la règle des 30 s), le gel gardé après un échec, le dégel, la cellule rendue à sa lignée entière.
- **Litestream, émulé, n'est pas fiable** : `fatal error: fault` (deux restaurations sur cinq), `fatal error: found pointer to free object` (une), une lecture du WAL aux numéros de page faux (`out-of-order page numbers: 4278190607,15`), une restauration bloquée 15 minutes ; sous deux écrivains, une perte de 17 à 19 s à la panne brutale (contre 0 en natif, 2.2). La préemption asynchrone de Go coupée (`GODEBUG=asyncpreemptoff=1`) n'y change rien. Ce sont les signes connus d'un programme Go sous émulation ; ces mesures ne valent pas pour la plateforme (R34).
- **Deux défauts de la porte trouvés là, corrigés** : un conteneur relancé par la plateforme après la fin du service (même bail, sans secret) faisait attendre la porte jusqu'au délai : elle conclut désormais dès le compte rendu ; et la porte ne doit jamais conclure à l'arrêt d'un service lancé depuis moins de 30 s sans compte rendu.

### 2.5 Sur la vraie plateforme (le banc)

Le banc `megga-agents-banc`, redéployé le 28.11.2026 vers 13 h 24 UTC sur l'accord de Julien (« Oui, redéploie le banc ») : version `ac10d2fc`, l'image de production de la phase 3 (`sha256:2fc7aef3…`, le code du commit `6cb25e3`, d'avant la seconde relecture), la liaison `EXPORTS_EU` sur le seau existant du banc, une clé publique d'essai (la clé privée sur ce poste seulement). Des conteneurs `basic` en juridiction UE, amd64 natif. Commande : `.venv/bin/python banc/scenario_phase3.py https://megga-agents-banc.api-963.workers.dev <jeton> <clé privée d'essai> <sortie> <cellule>`. Résultat : [mesures/banc-phase3-2026-11-28.json](mesures/banc-phase3-2026-11-28.json).

**Le déploiement progressif de l'image** (un fait de la plateforme, écrit au plan 1.3 et en R11) : l'application de conteneurs passe « provisioning », puis « ready » six minutes après, puis sert la nouvelle image (sa version 2) huit minutes après. Avant, et encore un moment après, un démarrage reçoit l'ancienne image ou la nouvelle, d'un démarrage à l'autre d'une même cellule :
- `p3-banc-1` et `p3-banc-2` : le service « restauration » lancé sur l'ancienne image (la phase 1), refusé tout de suite par la négociation des versions ajoutée après la première relecture (« image trop ancienne pour le service de restauration »), en 10 s, sans rien changer ;
- `p3-banc-3` : la restauration réussie sur la nouvelle image, puis le redémarrage suivant de la même cellule sur l'ancienne (la capture des appels montre `/_etat` sans annonce de version) : l'export répond 404 (la route n'existe pas dans l'ancien noyau).
Le scénario vérifie désormais l'image servie (`/sante` porte `ecart_s` depuis la phase 3) avant chaque exercice, et redémarre en douceur au besoin.

**Les exercices** (`p3-banc-4`, la nouvelle image à chaque démarrage, aucun redémarrage nécessaire) :

| Exercice | Ce qui est vérifié | Durées |
|---|---|---|
| Démarrage (incarnation, bail, restauration à vide, Litestream, noyau) | | 9,1 s |
| Restauration à un instant donné | 3 tours avant l'instant, 2 après : les 3 retrouvés ; lignée 2 | service 6,1 s ; restauration finie 15 s après la demande ; **retour au service 29,4 s** |
| Restauration depuis un export chiffré | l'export de l'objet (3,8 Kio, 22 lignes, 0,43 s), son en-tête lu, la clé de données ouverte sur ce poste ; l'état de l'export, rien d'après ; lignée 3 | service 3,8 s ; finie 15 s ; **retour au service 29,3 s** |
| Panne brutale sous écriture (`destroy()`, sans SIGTERM ni dernière recopie) | deux personnes écrivent sans répit 20 s ; écart juste avant : 22 TXID, 1,3 s | **40 tours acquittés, 40 gardés, 0 perdu** ; retour au service 168 s (section 3) |
| Bascule de lignée interrompue (le compte rendu du service perdu par la réserve du banc) | aucune bascule, la lignée 4 abandonnée, la cellule gelée sur la 3, entière ; dégelée ; puis une restauration rejouée réussit, sur la lignée 5 | échec constaté 30 s après le lancement ; reprise : service 10,1 s, retour au service 45,3 s |
| Effacement d'une personne | 5 lignes effacées, la recopie confirmée sur le vrai R2 ; plus aucun message d'elle | 1,66 s (l'appel entier, confirmation comprise) |

L'export du jour est parti aussi de lui-même (un mensuel et un quotidien, à l'alarme, après 1 h UTC). À la fin : la recopie de la cellule compte 85 fichiers sur cinq lignées (les abandonnées attendent leurs 192 heures), les quatre cellules `p3-banc-*` sont gelées, sans conteneur (vérifié par `wrangler containers instances`).

### 2.6 Les suites

| Suite | Commande | Résultat |
|---|---|---|
| Le noyau sur SQLite, avec le vrai Litestream (exercices compris) | `MEGGA_LITESTREAM_ESSAI=<binaire> .venv/bin/python -m pytest -q` | 764 réussis, 7 sautés (735 et 7 à la fin de la phase 2) |
| Le noyau sur Postgres 17 local | `TEST_POSTGRES_URL=… .venv/bin/python -m pytest -q` (une base neuve) | 823 réussis, 12 sautés (795 et 7 à la fin de la phase 2 ; les 5 exercices sautés sans Litestream) |
| La porte | `cd porte && npm test` | 142 réussis (120 à la fin de la phase 2) |
| Un piège de l'essai, trouvé au dernier passage | la panne brutale | ses deux écrivains bouclaient sans pause sur les refus de la clé d'essai (30 messages par minute) et ouvraient environ 22 000 connexions en 12 s : les ports du poste s'épuisaient (`Errno 49`), et deux exercices tombaient. L'écrivain attend désormais après un refus. |
| Les essais des relectures sur le code d'avant | `git archive <commit>`, les mêmes essais | rouges : les 6 de la première relecture (porte) et le rejeu daté ; les 4 de la seconde (porte et noyau) |

## 3. Estimé et à vérifier

- **À vérifier sur la plateforme** : la durée d'une restauration à un instant donné sur une lignée de 8 jours (R31) : Litestream lit l'horodatage de chaque fichier (environ 23 000 fichiers du niveau 1, 2 300 du niveau 2, 192 du niveau 3), 50 à la fois, à travers l'interception. **Estimé** : de 20 s à quelques minutes ; sous le RTO de 15 minutes, à confirmer par une lignée fabriquée de 8 jours (`restore -dry-run`) sur le banc, ou au premier exercice mensuel.
- **À vérifier** : la fenêtre réelle de 7 jours, sur la durée (un exercice à un instant de six jours) ; le calcul (2.3) la donne de 168 à 192 heures.
- **Le retour au service de 168 s après la panne brutale** (2.5) : le successeur attend la fin des écritures déclarées par le conteneur détruit (30 s au plus), puis l'alarme le relance. Ce délai n'est pas une perte (les webhooks sont gardés) ; le détail de ses étapes reste à lire dans les journaux de l'objet au prochain passage sur le banc.
- **Estimé** : une restauration depuis l'export d'une base de 1 Go : quelques minutes d'import (0,26 s pour 35 lignes en phase 2, 7,8 s pour 550 000 lignes vers Postgres) ; le délai d'une restauration est de deux heures.
- **À vérifier** : la seconde relecture est faite sur le code ; ses corrections ne sont essayées qu'en local (le banc tourne le code d'avant elle : un nouveau déploiement demande un nouvel accord).
- **Hypothèse à valider** : les seuils des alertes de la base sont ceux du plan (2.2) ; la rétention chaude (180 jours) n'est pas construite (question 2).

## 4. Les critères de sortie (plan, section 7)

| Critère | État |
|---|---|
| Trois exercices réussis et chronométrés **sur le client des exercices** (instant donné, export, panne brutale) | **non tenu sur le client des exercices**, qui n'existe pas encore : il demande l'accord de Julien, et les PR 254, 255 et celle-ci fusionnées puis déployées sur `megga-agents` (« Fusionne et déploie »). **Tenu sur le banc** (la vraie plateforme, le vrai code de la porte, l'image de production) et en local avec le vrai Litestream (2.2, 2.5). |
| Une bascule de lignée interrompue | **tenu** en local (le service tué pendant son compte rendu, la lignée neuve pleine) et sur le banc (le compte rendu perdu) ; à rejouer sur le client des exercices |
| Les cibles de 2.2 tenues | **tenu pour ce qui se mesure ici** : RPO d'une panne brutale (0 tour perdu sur 40 au banc, 0 sur 30 en local ; écart avant la panne 1,3 s) ; écritures critiques confirmées (Stripe, effacement) ; restauration au démarrage (9 à 10 s pour une petite base) ; restauration à un instant donné à la minute près (par construction, 2.3) avec un RTO de 30 s pour une petite base ; un seul écrivain et l'isolation (phase 1, et le service « restauration » sur sa seule lignée). **Non tenu** : l'export quotidien gardé 35 jours et le mensuel 12 mois (les seaux, leurs verrous et leurs règles attendent l'accord de Julien) ; la taille d'une base (alerte écrite, aucune grosse base essayée) ; le temps de base par tour (pas encore relevé) |
| La fenêtre réelle de restauration à un instant donné mesurée | **tenu en accéléré** (2.3) et rapporté aux réglages de production ; **à confirmer sur la durée** (un exercice à six jours) |

Les livrables : les lignées et la route de restauration (instant donné, export) ; l'entrée des exports et leur chiffrement par enveloppe ; les seaux des exports **liés dans la configuration, pas créés** (accord de Julien), leurs verrous et règles de cycle de vie **écrits** (deroules.md, 1), pas posés ; le registre d'effacements et la suppression des lignées abandonnées ; les écritures critiques confirmées ; les SLI, les alertes et le relevé chiffré ; le client des exercices **décrit** (deroules.md, 3), pas créé ; les déroulés (restaurer, effacer une personne, disque plein, conteneur périmé, retour arrière) : écrits.

## 5. Les risques

### 5.1 La première relecture

Faite le 28.11.2026 par une relecture indépendante du code de la phase (sans les conclusions de l'auteur), contre les chemins de perte de données, la concurrence dans l'objet, la sécurité, la compatibilité et les essais qui ne prouveraient pas ce qu'ils disent. Elle a joué ses essais (deux services « restauration » sur la même lignée avec le vrai Litestream, le retour d'une personne effacée, une ancienne amorce, la place d'un import). 7 constats importants, aucun grave, une douzaine de mineurs ; tous traités, chacun avec un essai rouge sur le code d'avant (`6cb25e3`) :

| N° | Constat | Traitement |
|---|---|---|
| 1 | Dégeler pendant une restauration la laissait sans suite (l'alarme ne la menait que sous gel), la cellule hors service ; de même un objet évincé entre l'ouverture et le gel | **corrigé** : le dégel est refusé (409) pendant une restauration ; l'alarme la mène gel ou pas, et repose le gel |
| 2 | Un objet redémarré entre la bascule et la fin laissait la cellule gelée sans alerte | **corrigé** : la fin (historique, alerte, dégel) se rejoue sans doublon |
| 3 | Le registre effaçait ce qu'une personne effacée écrit en revenant | **corrigé** : le rejeu est daté (les lignes d'avant la demande, plus 5 minutes) |
| 4 | Les webhooks gardés ramenaient les messages d'une personne effacée | **corrigé** : retirés ; un webhook mêlé est lu sans ses messages (après la seconde relecture) |
| 5 | La clé HMAC du registre partait en clair vers le noyau chaque nuit | **corrigé** : scellée par la porte pour la clé publique ; le noyau n'a que les empreintes |
| 6 | Une ancienne amorce refusait l'objet neuf (et la route ne vérifiait pas l'image) | **corrigé** : la version de l'échange se négocie ; une restauration sur une ancienne image échoue tout de suite (vu sur la plateforme, 2.5) |
| 7 | La restauration depuis un export écrivait l'export en clair, et doublait la place | **corrigé** : déchiffré au fil dans l'import, WAL replié ; le délai passe à deux heures |
| mineurs | `/geler` tuait la restauration ; une alarme en cours la retardait ; pas de dégel après une relance réussie ; des écritures après l'effacement ; `activer` n'écartait pas `DATABASE_URL_NEON` ; les alertes de la base levées par des SLI périmés ; une alerte à acquitter poussée dehors ; la route qui attendait l'arrêt doux | **corrigés**, avec leurs essais |
| mineurs | L'effacement débloque une personne bloquée et efface les règles d'un gestionnaire ; l'export tient l'alarme jusqu'à 10 minutes ; les lignées d'une ancienne incarnation et la source d'une lignée de la phase 2 jamais supprimées ; un instant juste après l'ouverture d'une lignée neuve fait échouer la restauration (sans dommage) | **acceptés**, écrits : questions 11 (Julien) ; déroulés ; à reprendre si la mesure le demande |
| essais | La bascule interrompue ne garantissait pas l'instant du coup ; le service essayé avec tout l'environnement ; l'exercice export sans registre ; les bases refusées non vérifiées vides ; Stripe sous l'option B et la compatibilité jamais essayés | **complétés** |

### 5.2 La seconde relecture

Le même jour, sur le seul commit des corrections (`6cb25e3`), par une relecture indépendante elle aussi. Comme en phase 2, **elle a trouvé un défaut grave introduit par la correction** :

| N° | Constat | Traitement |
|---|---|---|
| 1 | **Grave, introduit par la correction.** Une seconde demande d'effacement gardait l'heure de la première : une personne effacée, revenue, puis effacée de nouveau retrouvait, après une restauration, ce qu'elle avait écrit entre les deux | **corrigé** : l'heure de la dernière demande ; essai |
| 2 | Effacer de nouveau après le rejeu d'un webhook mêlé arrivait avant le tour (le noyau répond avant de lancer le tour) : l'agent répondait à la personne effacée ; et un effacement pendant un rejeu ne retirait rien | **corrigé** : au rejeu, la porte nomme au noyau, d'après le registre, les personnes effacées depuis la garde du webhook (`x-megga-effaces`) ; le noyau ne lit pas leurs messages ; essais dans la porte et le noyau |
| 3 | Le carnet se datait par la date de l'annonce, pas par l'heure du relevé | **corrigé** : la colonne `note` ; essai |
| 4 | La raison du gel (un texte libre) décidait du dégel | **corrigé** : un marqueur posé par la restauration seule, qui tombe dès qu'une personne gèle ; essai |
| 5 | La négociation échouait ouverte : une ancienne amorce ne rejouait pas le registre | **corrigé** : refusée tant que le registre n'est pas vide, avec une alerte ; essai |
| 6 | Aucun levier si l'alarme se perd pendant une restauration | **corrigé** : un gel la repose ; essai |
| 7 | L'alerte d'échec pouvait sauter à la reprise | **corrigé** : posée avant l'historique, sans doublon (la même alerte ne se double plus) |
| 8 | Au-delà de 30 alertes en cours, une alerte à acquitter partait | **corrigé** : une alerte qui se répète ne se double pas |
| 9 | Une restauration depuis un export demande environ 2,4 fois la base | **écrit** : ADR-013, question 12 (le seuil d'action vers 1,3 Go sur un conteneur `basic`) |
| 10 | Des textes et un outil d'avant la correction ; l'enveloppe et le sceau pouvaient suivre deux clés après un changement de clé | **corrigés** : la clé publique part avec chaque demande d'export |
| | Pendant cette correction, une colonne d'heure en réel (`REAL`) était prise pour un texte (SQLAlchemy 2.1 ne range plus `Float` sous `Numeric`) : le rejeu effaçait tout | **trouvé par l'essai du rejeu daté, corrigé avant le commit** |

Ce qu'elle a trouvé juste : l'effacement immédiat complet ; le sceau identique des deux côtés ; l'import au fil refusant tout export abîmé sans rien laisser ; l'alarme sans boucle ; le dégel refusé, le gel reposé, la fin rejouable ; les versions dans les deux sens ; le retrait des webhooks qui ne touche jamais une autre personne.

### 5.3 Le registre

Mis à jour dans le plan (section 9) : R6, R11, R15, R20, R24 modifiés ; R28 (la clé privée perdue), R29 (la clé de données d'un export hors du service), R30 (la suppression automatique des lignées abandonnées), R31 (la durée d'une restauration sur une lignée longue), R32 (le rejeu du registre au démarrage), R33 (des seuils d'alerte fixés dans la porte) et R34 (le banc local émulé, qui ne vaut rien pour la recopie) nouveaux.

**Ce que j'ai cherché contre mes propres choix.**
- **Le mode de défaillance** : une restauration gèle la cellule pendant toute sa durée (30 s pour une petite base sur le banc ; des minutes pour une grosse, jusqu'à deux heures au plus). Les webhooks sont gardés ; l'entrée par API répond 503.
- **Le mode de défaillance** : restaurer depuis un export demande une personne qui garde la clé privée, disponible au moment de l'incident : le RTO d'une restauration depuis un export dépend d'elle (question 7).
- **Le mode de défaillance** : la plateforme sert un moment l'ancienne ou la nouvelle image après un déploiement, d'un démarrage à l'autre (2.5) ; sur `megga-agents`, un démarrage pendant ce temps peut reprendre l'ancienne image après la nouvelle. La négociation des versions l'absorbe pour la base ; le reste du noyau (une route nouvelle) peut manquer quelques minutes.
- **Le coût caché** : une restauration à un instant donné lit l'horodatage de chaque fichier (R31) ; la suppression des lignées abandonnées lit et efface des milliers de fichiers par passage ; l'export du jour tient l'alarme le temps de sa copie.
- **Le coût caché** : le rejeu du registre lance un processus Python à chaque démarrage d'une cellule qui a des effacements (moins de 2 s).
- **La contradiction** : le plan voulait le registre « joint aux exports » ; joint en clair avec sa clé, il exposait la clé au noyau ; il voyage désormais avec sa clé scellée, et la restauration dans la cellule rejoue celui de l'objet, plus récent.
- **La contradiction** : le plan voulait une restauration depuis un export « dans la plateforme » et une clé privée « hors de la plateforme » : la clé de données d'un seul export, ouverte hors de la plateforme, les concilie (ADR-013).
- **La contradiction** : le banc local, qui avait servi en phase 1, ne vaut rien pour mesurer Litestream (émulation) ; seuls le natif et la plateforme comptent (R34).

## 6. Ce que Julien doit décider, et l'ordre des étapes qui l'attendent

**Les décisions** (plan, section 10) :
1. **Le « go » de la phase 4** (la migration du plan de données, le canari d'abord).
2. **La clé privée des sauvegardes** (question 7) : où elle vit, qui la garde, et sa copie hors ligne. Sans sa clé publique, aucun export ne part.
3. **La suppression automatique des lignées abandonnées** 192 heures après leur abandon (question 10, R30).
4. **L'effacement d'une personne bloquée, et les règles d'un gestionnaire effacé** (question 11).
5. **Les seuils de taille** (question 12, et la question de la phase 1) : le plan d'action vers 1,3 Go sur un conteneur `basic`.
6. **Les cibles et les rétentions de 2.2** (questions 1 et 2), dont la rétention chaude, pas construite.
7. **Le banc** : il reste déployé (le code de la phase 3 d'avant la seconde relecture), ses cellules gelées, sans conteneur. Le garder pour les exercices et la mesure de R31, ou le supprimer (sur son accord écrit pour cette suppression).
8. Restent ouvertes de la phase 1 : Litestream sous un autre utilisateur (R16) ; de la phase 2 : R24, la branche Neon `base-phase-2-megga-estates` (gardée pour la phase 4).

**L'ordre des étapes qui attendent Julien**, chacune sur son accord :
1. Créer les seaux des recopies (`megga-recopies-eu`, `-us`) et des exports (`megga-exports-eu`, `-us`), puis poser les verrous et les règles de cycle de vie (deroules.md, 1).
2. Tirer la paire de clés des sauvegardes sur son poste et mettre la clé publique dans `porte/wrangler.jsonc` (deroules.md, 2).
3. Fusionner les PR 254, 255 et celle-ci, dans l'ordre, puis « Fusionne et déploie » (la migration 3 de la phase 2 part avec ; attendre que les démarrages reçoivent la nouvelle image avant toute restauration).
4. Appliquer la migration D1 `0005` (l'incarnation dans l'annuaire).
5. Créer le client des exercices (deroules.md, 3), puis y jouer les trois exercices et une bascule interrompue (le scénario du banc, sur les routes de la porte) : c'est ce qui tiendra les critères de sortie restants.
6. Le « go » de la phase 4.
