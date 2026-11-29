# Phase 3 : la fiabilité et l'exploitation, compte rendu

28.11.2026. Plan : [README.md](README.md), sections 5.9 à 5.12 et 7. Prompt : [prompt.md](prompt.md). Déroulés : [deroules.md](deroules.md). Fusionné dans `main` le 29.11.2026 (PR 256) et déployé le même jour, sur l'ordre de Julien ([phase-4.md](phase-4.md), 5.12). Pendant la phase, Neon n'est pas touché, Four Seasons Properties non plus.

**État : fini pour ce qui se fait sans Julien, après une troisième relecture demandée par Julien avant la phase 4 (5.3) ; la phase 4 a suivi, sur son « go » du 28.11.2026 ; restent les étapes qui l'attendent** (section 6). Tout est essayé sur ce poste avec le vrai Litestream, puis sur la vraie plateforme (le banc, redéployé sur l'accord de Julien : les cinq exercices passent). Les critères de sortie qui demandent le client des exercices (une cellule de `megga-agents`, donc la chaîne des PR 253 à 256 déployée : elle est fusionnée dans `main` depuis le 29.11.2026) et la garde des exports (aucun export ne part encore ; les seaux et leurs verrous sont posés depuis le 29.11.2026) sont écrits non tenus, avec ce qui les attend (section 4).

## 1. Ce qui est fait

| Fichier | Rôle |
|---|---|
| `porte/src/recopie.js` | les lignées et leur historique (devenue courante, fermée, abandonnée, supprimée) ; la restauration (une lignée neuve jamais donnée, le service « restauration » avec la source en lecture seule, le compte rendu, la bascule vérifiée contre le témoin, l'abandon) ; un instant cherché dans la lignée qui était la courante ; les lignées à supprimer ; `PROTOCOLE` 2 |
| `porte/src/agent.js` | la restauration menée par l'alarme sous le gel (lancer le service, le suivre, conclure, dégeler) ; l'effacement d'une personne (le registre d'abord) ; l'export du jour et le mensuel ; la suppression des lignées abandonnées ; les alertes de la base ; le passage d'une cellule sans base Neon à l'option B ; le journal des actions |
| `porte/src/effacements.js` | le registre d'effacements : une empreinte HMAC-SHA256 par personne, la clé dans l'objet |
| `porte/src/reserve.js` | `/_effacements` et `/_restauration`, avec le secret du bail |
| `porte/src/index.js` | les routes `…/base/activer`, `restaurer`, `effacer`, `exporter`, `exports[/<clé>]` (la liste, ou l'en-tête seul), `exercice` (le client des exercices seul : `CLIENT_EXERCICES`) ; le journal de chaque action |
| `porte/src/alertes.js`, `porte/src/releves.js` | les seuils de 2.2 (`alertesDeLaBase`) ; les SLI de la base dans le relevé chiffré, rangés dans les chiffres du jour |
| `porte/wrangler.jsonc` | les liaisons `EXPORTS_EU` et `EXPORTS_US` ; les variables `SAUVEGARDES_CLE_PUBLIQUE` (vide : aucun export) et `CLIENT_EXERCICES` (vide : la route des exercices refuse tout) |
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

Commits sur `megga/base-phase-3-455746` (base : `megga/base-phase-2-1daff2`, PR 255 ; PR 256) : `a6cece8` (le code), `5450e9e` (les exercices, le banc, les déroulés, les ADR), `6cb25e3` (la première relecture), `70c962a` (la seconde relecture et ce compte rendu), `af5561d` (un essai du pilote rendu stable), puis celui de la troisième relecture.

## 2. Mesuré

Lieu, sauf mention : le Mac de développement (Apple M, macOS), Python 3.12.13, Node 26.13.0, Litestream 0.5.18 (`litestream-0.5.18-darwin-arm64.tar.gz`, SHA-256 `6d3e0875e5416628ef3d274e8f7bb0ecc2a19cbbe76b9ba43efe9901d82a5c84`, vérifié avant emploi), Postgres 17 local (Docker). Date : 28.11.2026.

### 2.1 Ce que garde Litestream (code lu)

Le code de Litestream 0.5.18 (`store.go`, `compactor.go`, `db.go`, `replica.go`, `s3/replica_client.go`, `server.go`), lu le 28.11.2026 :
- la compaction écrit un niveau sans effacer le précédent ; les niveaux 1 à 3 sont effacés seulement sous le plus vieil instantané gardé (`EnforceRetentionByTXID`), le niveau 0 cinq minutes après son compactage (`l0-retention`) ;
- une restauration à un instant donné part du dernier instantané d'avant l'instant, puis prend les fichiers datés d'avant lui (`CalcRestorePlan`), à chaque niveau : sa finesse est celle du niveau 0 sur les dernières minutes, celle du niveau 1 (30 s) au-delà ;
- elle lit l'horodatage de **chaque** fichier de chaque niveau (un `HEAD`, 50 à la fois : `fetchMetadataBatch`), d'où R31 ;
- `POST /sync` avec `wait` recopie le WAL puis envoie dans R2 et rend le TXID local et le recopié (`SyncDB`, `SyncAndWait`) ; `GET /list` rend l'heure de la dernière recopie réussie, notée à chaque passage réussi, même sans écriture.

### 2.2 Les exercices, en local, avec le vrai Litestream

Commande : `MEGGA_EXERCICES_SORTIE=<fichier> MEGGA_LITESTREAM_ESSAI=<binaire> .venv/bin/python -m pytest -q tests/test_exercices.py`. Le vrai noyau, la vraie amorce, la vraie réserve et l'entrée des exports (Node, R2 simulé) ; le service « restauration » avec le seul environnement que l'objet lui donne. Résultat : [mesures/exercices-locaux-2026-11-28.json](mesures/exercices-locaux-2026-11-28.json) (le passage du code d'après la troisième relecture ; les précédents, le même jour, donnent les mêmes ordres de grandeur, sauf la panne brutale, ci-dessous).

| Exercice | Ce qui est vérifié | Durées |
|---|---|---|
| Restauration à un instant donné | 3 tours avant l'instant, 2 après : la base restaurée a les 3, pas les 2 ; lignée 2 courante, la 1 abandonnée | service 0,65 s ; retour au service 2,3 s |
| Restauration depuis un export chiffré | la clé de données ouverte avec la clé privée (hors du « conteneur ») ; l'état de l'export, rien d'après ; une personne effacée après l'export ne revient pas (le registre de l'objet, rejoué) | export 0,04 s (4 073 octets) ; service 1,36 s ; retour au service 3,4 s |
| Panne brutale sous écriture | deux écrivains, 4 tours par seconde chacun, une personne neuve tous les 15 messages ; tous les processus tués d'un coup (`SIGKILL` au groupe), le dernier tour acquitté 0,09 s avant ; écart juste avant : 3 TXID, 0,4 s | 90 tours acquittés, 78 gardés, **12 perdus, soit 1,4 s d'écritures** (dans le RPO de 2 s) ; la base gardée est un préfixe exact de ce qui a été écrit ; redémarrage 2,25 s |
| Bascule de lignée interrompue | le service tué pendant qu'il remet son compte rendu (la lignée neuve pleine, témoin 1) : pas de bascule, la lignée courante entière ; rejouée sur une lignée neuve, réussie | reprise 2,69 s |
| Effacement d'une personne | effacée et confirmée dans la recopie (4 tables), puis une restauration à un instant d'avant l'effacement : le registre rejoué l'efface de nouveau | effacement confirmé en 31,6 ms |

**La panne brutale, avant la troisième relecture, n'était pas sous écriture** : la clé d'essai (30 messages par minute) et la limite de 20 messages par personne en 10 minutes (`noyau/garde.py`) arrêtaient les écrivains dans la première seconde, 11 s avant le coup ; les « 30 acquittés, 30 gardés, 0 perdu » étaient acquis d'avance. L'exercice exige désormais un tour acquitté dans la seconde d'avant le coup. Sous écriture réelle, deux passages : 14 perdus sur 88 (1,8 s, écart avant 0,8 s), puis 12 sur 90 (1,4 s, écart avant 0,4 s) : le RPO de 2 s accepté par Julien (2.2 du plan) est tenu, de peu ; la perte suit l'écart de recopie au moment du coup.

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
- **Litestream, émulé, n'est pas fiable** : `fatal error: fault` (deux restaurations sur cinq), `fatal error: found pointer to free object` (une), une lecture du WAL aux numéros de page faux (`out-of-order page numbers: 4278190607,15`), vus dans les journaux des passages (ils ne sont pas dans le fichier de mesure) ; sous deux écrivains, une perte de 17 à 19 s à la panne brutale (contre 0 en natif, 2.2). La préemption asynchrone de Go coupée (`GODEBUG=asyncpreemptoff=1`) n'y change rien. Ce sont les signes connus d'un programme Go sous émulation ; ces mesures ne valent pas pour la plateforme (R34).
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
| Restauration depuis un export chiffré | l'export de l'objet (3 819 octets, 22 lignes, 0,43 s), son en-tête lu, la clé de données ouverte sur ce poste ; l'état de l'export, rien d'après ; lignée 3 | service 3,8 s ; finie 15 s ; **retour au service 29,3 s** |
| Panne brutale sous écriture (`destroy()`, sans SIGTERM ni dernière recopie) | ce passage-ci n'était pas sous écriture (20 messages par personne, la limite : les écrivains arrêtés bien avant le coup ; vu à la troisième relecture) ; rejouée plus bas | 40 acquittés, 40 gardés ; retour au service 168 s (section 3) |
| Bascule de lignée interrompue (le compte rendu du service perdu par la réserve du banc) | aucune bascule, la lignée 4 abandonnée, la cellule gelée sur la 3, entière ; dégelée ; puis une restauration rejouée réussit, sur la lignée 5 | échec constaté 30 s après le lancement ; reprise : service 10,1 s, retour au service 45,3 s |
| Effacement d'une personne | 5 lignes effacées, la recopie confirmée sur le vrai R2 ; plus aucun message d'elle | 1,66 s (l'appel entier, confirmation comprise) |

**La panne brutale rejouée vraiment sous écriture** (troisième relecture ; le même banc, sans redéploiement ; [mesures/banc-panne-phase3-2026-11-28.json](mesures/banc-panne-phase3-2026-11-28.json)) : deux écrivains, un tour par seconde chacun (la clé du banc : 60 par minute), une personne neuve tous les 15 messages, `destroy()` après 20 s.
- `p3-banc-6` : **26 tours acquittés, le dernier 0,05 s avant le coup ; 26 gardés, 0 perdu** ; écart juste avant : 1 TXID, 0,4 s ; retour au service 14,1 s.
- `p3-banc-5` : le premier démarrage après la panne n'a pas répondu dans le délai du banc (120 s) ; l'alarme de veille relance au plus tard 4 minutes après, au-delà des 400 s qu'attendait le scénario : échec, cellule gelée. Le retour au service après une panne brutale va donc de 14 s à plus de 6 minutes (section 3).

L'export du jour est parti aussi de lui-même (un mensuel et un quotidien, à l'alarme, après 1 h UTC). À la fin : la recopie de la cellule compte 85 fichiers sur cinq lignées (les abandonnées attendent leurs 192 heures), les six cellules `p3-banc-*` sont gelées, sans conteneur (vérifié par `wrangler containers instances` pour les quatre premières, par `GET /p1/etat` pour les deux dernières).

### 2.6 Les suites

| Suite | Commande | Résultat |
|---|---|---|
| Le noyau sur SQLite, avec le vrai Litestream (exercices compris) | `MEGGA_LITESTREAM_ESSAI=<binaire> .venv/bin/python -m pytest -q` | 765 réussis, 7 sautés (764 avant la troisième relecture ; 735 et 7 à la fin de la phase 2) |
| Le noyau sur Postgres 17 local | `TEST_POSTGRES_URL=… .venv/bin/python -m pytest -q` (une base neuve) | 825 réussis, 12 sautés (823 avant la troisième relecture ; 795 et 7 à la fin de la phase 2 ; les 5 exercices sautés sans Litestream) |
| La porte | `cd porte && npm test` | 148 réussis (142 avant la troisième relecture ; 120 à la fin de la phase 2) |
| Un piège de l'essai, trouvé au dernier passage | la panne brutale | ses deux écrivains bouclaient sans pause sur les refus de la clé d'essai (30 messages par minute) et ouvraient environ 22 000 connexions en 12 s : les ports du poste s'épuisaient (`Errno 49`), et deux exercices tombaient. L'écrivain attend désormais après un refus. |
| Les essais des relectures sur le code d'avant | `git archive <commit>`, les mêmes essais | rouges : les 6 de la première relecture (porte) et le rejeu daté ; les 4 de la seconde (porte et noyau) ; ceux de la troisième sur `af5561d` : les 6 essais neufs de la porte et les 2 qu'elle a changés (8 rouges, 140 verts), et la règle nommée du noyau |

## 3. Estimé et à vérifier

- **À vérifier sur la plateforme** : la durée d'une restauration à un instant donné sur une lignée de 8 jours (R31) : Litestream lit l'horodatage de chaque fichier (environ 23 000 fichiers du niveau 1, 2 300 du niveau 2, 192 du niveau 3), 50 à la fois, à travers l'interception. **Estimé** : de 20 s à quelques minutes ; sous le RTO de 15 minutes, à confirmer par une lignée fabriquée de 8 jours (`restore -dry-run`) sur le banc, ou au premier exercice mensuel.
- **À vérifier** : la fenêtre réelle de 7 jours, sur la durée (un exercice à un instant de six jours) ; le calcul (2.3) la donne de 168 à 192 heures.
- **Le retour au service après une panne brutale** (2.5) : 14 s, 168 s, puis plus de 6 minutes sur trois passages du banc. Le successeur attend la fin des écritures déclarées par le conteneur détruit (30 s au plus) ; un premier démarrage qui ne répond pas attend la relance de l'alarme de veille (4 minutes au plus). Ce délai n'est pas une perte (les webhooks sont gardés), mais il peut dépasser le RTO de 15 minutes si deux démarrages de suite échouent : à suivre au premier exercice sur le client des exercices ; une relance plus tôt après un démarrage raté est une piste (à mesurer avant).
- **Estimé** : une restauration depuis l'export d'une base de 1 Go : quelques minutes d'import (0,26 s pour 35 lignes en phase 2, 7,8 s pour 550 000 lignes vers Postgres) ; le délai d'une restauration est de deux heures.
- **À vérifier** : les corrections des deux dernières relectures ne sont essayées qu'en local (le banc tourne le code de `6cb25e3`, d'avant elles : un nouveau déploiement demande un nouvel accord). La route des exercices (`…/base/exercice`) n'a tourné que dans les essais de la porte : elle se vérifiera au premier exercice sur le client des exercices.
- **À vérifier** : la perte d'une panne brutale sous écriture continue est de 1,4 à 1,8 s en local ; elle suit l'écart de recopie au moment du coup. Sous une charge plus forte que celle de l'exercice (8 tours par seconde), l'écart peut dépasser 1 s et la perte, le RPO de 2 s : à suivre par le SLI de l'écart (alerte quand le p95 du jour dépasse 2 s, ou l'écart actuel 10 s : `porte/src/alertes.js`).
- **Hypothèse à valider** : les seuils des alertes de la base sont ceux du plan (2.2) ; la rétention chaude (180 jours) n'est pas construite (question 2).

## 4. Les critères de sortie (plan, section 7)

| Critère | État |
|---|---|
| Trois exercices réussis et chronométrés **sur le client des exercices** (instant donné, export, panne brutale) | **non tenu sur le client des exercices**, qui n'existe pas encore : il demande l'accord de Julien, la chaîne des PR déployée sur `megga-agents` (« Fusionne et déploie » ; elle est fusionnée dans `main` depuis le 29.11.2026, section 6, décision 2), et `CLIENT_EXERCICES` posé (la route des exercices, ajoutée à la troisième relecture). **Tenu sur le banc** (la vraie plateforme, le vrai code de la porte, l'image de production ; la panne brutale rejouée sous écriture) et en local avec le vrai Litestream (2.2, 2.5). |
| Une bascule de lignée interrompue | **tenu** en local (le service tué pendant son compte rendu, la lignée neuve pleine) et sur le banc (le compte rendu perdu) ; à rejouer sur le client des exercices |
| Les cibles de 2.2 tenues | **tenu pour ce qui se mesure ici** : RPO d'une panne brutale sous écriture continue (sur le banc, 0 tour perdu sur 26, écart avant le coup 0,4 s ; en local, 12 perdus sur 90 et 14 sur 88, soit 1,4 et 1,8 s, sous les 2 s acceptés) ; écritures critiques confirmées (Stripe, effacement) ; démarrage complet, restauration comprise (9 à 11 s pour une petite base sur le banc) ; restauration à un instant donné à la minute près (par construction, 2.3) avec un RTO de 30 s pour une petite base ; un seul écrivain et l'isolation (phase 1, et le service « restauration » sur sa seule lignée). **Non tenu** : l'export quotidien gardé 35 jours et le mensuel 12 mois (les seaux, leurs verrous et leurs règles sont posés le 29.11.2026, section 6 ; aucun export ne part encore) ; la taille d'une base (alerte écrite, aucune grosse base essayée) ; le temps de base par tour (pas encore relevé) |
| La fenêtre réelle de restauration à un instant donné mesurée | **tenu en accéléré** (2.3) et rapporté aux réglages de production ; **à confirmer sur la durée** (un exercice à six jours) |

Les livrables : les lignées et la route de restauration (instant donné, export) ; l'entrée des exports et leur chiffrement par enveloppe ; les seaux des exports, leurs verrous et leurs règles de cycle de vie **créés et posés le 29.11.2026**, sur l'accord de Julien (deroules.md, 1 ; section 6) ; le registre d'effacements et la suppression des lignées abandonnées ; les écritures critiques confirmées ; les SLI, les alertes et le relevé chiffré ; le client des exercices **décrit** (deroules.md, 3) et sa route d'exercices construite (réservée à `CLIENT_EXERCICES`), pas créé ; les déroulés (restaurer, effacer une personne, disque plein, conteneur périmé, retour arrière, les exercices) : écrits, repris après la troisième relecture.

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

### 5.3 La troisième relecture

Le 28.11.2026, demandée par Julien avant la phase 4 : trois relectures indépendantes, sans les conclusions de l'auteur, sur la tête `af5561d`. A : le commit des corrections de la seconde (`70c962a`), que personne n'avait relu. B : tout le code de la phase. C : les déroulés et les documents, contre le code et la documentation de Cloudflare. **A et B ont trouvé, chacune de son côté, un défaut important introduit par la correction n° 5 de la seconde relecture**, comme la seconde avait trouvé un défaut grave introduit par la première. Chaque défaut corrigé a son essai, rouge sur `af5561d` et vert après.

| N° | Constat | Vu par | Traitement |
|---|---|---|---|
| 1 | **Important, introduit par la seconde correction.** Dès qu'une personne entrait au registre, la réserve refusait toutes les suppressions de Litestream : le témoin lu avant un `DeleteObjects` passait par le refus de la version 1. Conséquences : la rétention et la compaction arrêtées pour toujours, R2 et le disque qui grossissent, les fichiers d'avant l'effacement gardés au-delà de 192 heures, une fausse alerte « refus » toutes les 15 s | A, B | **corrigé** : la version ne se juge que sur `/_etat`, l'appel de l'amorce ; essai de bout en bout (le vrai objet, la vraie réserve) |
| 2 | Le même refus pouvait faire échouer une restauration sur une grosse base (une suppression du Litestream du service pendant la recopie) | B | **corrigé** (même correction) ; essai |
| 3 | Une règle apprise « pour une personne » la nomme (`qui`) ; l'effacement la cherchait par numéro : elle restait, avec son nom et ce qu'on disait d'elle | B | **corrigé** : comparée aux noms que la base lui donne (contact, partenaire), casse et espaces ignorés ; essai sur les deux moteurs |
| 4 | Un démarrage qui attend les écritures de l'ancien titulaire pouvait, à la fin de l'attente, écraser le bail d'une restauration ouverte pendant elle (jamais deux écrivains, mais la restauration perdue ou bloquée deux heures) | B | **corrigé** : la restauration et le bail revérifiés après l'attente ; essai |
| 5 | Le rejeu des webhooks gardés réécrivait la liste du début : un webhook gardé pendant le rejeu était perdu, et un webhook retiré par un effacement pouvait revenir | A (existant avant la phase 3) | **corrigé** : les webhooks traités sont retirés de la liste relue à la fin ; essai |
| 6 | Au-delà de 5 000 webhooks gardés pendant un gel, Meta ne les renvoie pas : la porte lui a déjà répondu 200 (le texte de l'alerte disait le contraire) | A (existant depuis la phase 1) | texte et commentaire **corrigés** ; écrit : R35, question 14 |
| 7 | La panne brutale n'était pas sous écriture, ni en local ni sur le banc (les limites de débit arrêtaient les écrivains) : « 0 perdu » était acquis d'avance | A (local), l'auteur (banc) | **corrigé** : l'exercice refait sous écriture (2.2 et 2.5), qui exige un tour acquitté dans la seconde d'avant le coup |
| 8 | Les exercices ne pouvaient pas se jouer sur `megga-agents` : la panne et la perte du compte rendu n'existaient que sur le banc ; et rien n'y disait quelle image un démarrage avait reçue | C | **corrigé** : la route `…/base/exercice`, réservée à `CLIENT_EXERCICES` (vide : refusée partout) ; les versions annoncées par la dernière amorce dans `GET …/base` ; essais |
| 9 | Un instant entre 168 et 192 heures était accepté, puis échouait souvent chez Litestream, la cellule gelée | C | **corrigé** : refusé avant tout gel au-delà de 168 heures ; essai |
| 10 | Les déroulés : la clé de données et le numéro d'une personne dans la ligne de commande (l'historique du terminal), le jeton dans `ps` ; les seaux des recopies et les règles du seau américain oubliés ; une restauration ratée décrite « sans rien changer » ; une mauvaise migration de schéma rejouée par l'image sur la base restaurée ; l'export entier introuvable ; l'ordre des étapes (la migration D1 part avec le déploiement ; la PR 253 manquait) | C | **corrigés** : [deroules.md](deroules.md) repris, section 6 |
| 11 | Le journal ne recevait ni le gel, ni le dégel, ni l'acquittement, ni l'export à la demande, ni une purge arrêtée à son plafond ; il ne peut pas dire qui | B, C | **corrigé** ; le « qui » écrit : un jeton partagé ; essais |
| 12 | Un quotidien en échec après un mensuel réussi n'était plus réessayé ce jour-là | B | **corrigé** ; essai |
| 13 | Le registre lu en entier pour chaque webhook rejoué | A | **corrigé** : une lecture par expéditeur |
| 14 | L'essai du pilote rendu stable (`af5561d`) ne voyait plus « 4321. » | A | **corrigé** : les seules chaînes du relevé, sans chiffre ni lettre collés |
| 15 | Des chiffres de ce compte rendu absents des fichiers de mesure ; des textes du plan périmés (« une demi-heure de gel », R22, le « qui » du journal) | C | **corrigés** |
| | Une image d'avant la phase 3 (pendant un déploiement progressif), ou un jeton interne changé avant le redémarrage du conteneur, fait ignorer `x-megga-effaces` au rejeu d'un webhook mêlé | A | **accepté, écrit** : sous l'option B, une telle image est refusée dès que le registre n'est pas vide ; sur Neon, l'image de la phase 2 n'a pas l'effacement (il échoue, visiblement) |
| | Un gel posé par le code de `6cb25e3` (sans marqueur) n'est pas levé par la fin d'une restauration | A | **sans objet** : ce code n'a servi que le banc |
| | La perte de l'objet d'une cellule, avec son registre : aucun déroulé conforme (le registre joint à l'export ne se lit qu'en ouvrant l'export hors de son conteneur) | C | **écrit** : R36, question 13 |

Ce qu'elles ont trouvé juste : aucun chemin vers deux écrivains ni vers une base ouverte sans le témoin ; les suppressions de lignées jamais sur une lignée utile ; le chiffrement des exports (nonce, troncature, ordre, en-tête authentifié, le sceau identique en Python et en WebCrypto) ; l'effacement sur les deux moteurs, sans joker ; les routes et leurs jetons ; les journaux sans numéro ni texte ; la syntaxe de wrangler des déroulés ; les constantes des ADR.

### 5.4 Le registre

Mis à jour dans le plan (section 9) : R6, R11, R15, R20, R24 modifiés ; R28 (la clé privée perdue), R29 (la clé de données d'un export hors du service), R30 (la suppression automatique des lignées abandonnées), R31 (la durée d'une restauration sur une lignée longue), R32 (le rejeu du registre au démarrage), R33 (des seuils d'alerte fixés dans la porte) et R34 (le banc local émulé, qui ne vaut rien pour la recopie) nouveaux. Après la troisième relecture : R6 et R22 modifiés ; R35 (les webhooks au-delà du plafond du gel, perdus) et R36 (la perte de l'objet et de son registre) nouveaux.

**Ce que j'ai cherché contre mes propres choix.**
- **Le mode de défaillance** : une restauration gèle la cellule pendant toute sa durée (30 s pour une petite base sur le banc ; des minutes pour une grosse, jusqu'à deux heures au plus). Les webhooks sont gardés ; l'entrée par API répond 503.
- **Le mode de défaillance** : restaurer depuis un export demande une personne qui garde la clé privée, disponible au moment de l'incident : le RTO d'une restauration depuis un export dépend d'elle (question 7).
- **Le mode de défaillance** : la plateforme sert un moment l'ancienne ou la nouvelle image après un déploiement, d'un démarrage à l'autre (2.5) ; sur `megga-agents`, un démarrage pendant ce temps peut reprendre l'ancienne image après la nouvelle. La négociation des versions l'absorbe pour la base ; le reste du noyau (une route nouvelle) peut manquer quelques minutes.
- **Le coût caché** : une restauration à un instant donné lit l'horodatage de chaque fichier (R31) ; la suppression des lignées abandonnées lit et efface des milliers de fichiers par passage ; l'export du jour tient l'alarme le temps de sa copie.
- **Le coût caché** : le rejeu du registre lance un processus Python à chaque démarrage d'une cellule qui a des effacements (moins de 2 s).
- **La contradiction** : le plan voulait le registre « joint aux exports » ; joint en clair avec sa clé, il exposait la clé au noyau ; il voyage désormais avec sa clé scellée, et la restauration dans la cellule rejoue celui de l'objet, plus récent.
- **La contradiction** : le plan voulait une restauration depuis un export « dans la plateforme » et une clé privée « hors de la plateforme » : la clé de données d'un seul export, ouverte hors de la plateforme, les concilie (ADR-013).
- **La contradiction** : le banc local, qui avait servi en phase 1, ne vaut rien pour mesurer Litestream (émulation) ; seuls le natif et la plateforme comptent (R34).
- **La contradiction** : un exercice qui ne prouvait pas ce qu'il disait (la panne brutale « sous écriture » sans écriture au moment du coup) ; deux rondes de corrections sur deux ont introduit un défaut (grave, puis important) : une correction se relit comme du code neuf.

## 6. Ce que Julien doit décider, et l'ordre des étapes qui l'attendent

**Les décisions** (plan, section 10) :
1. **Le « go » de la phase 4** (la migration du plan de données, le canari d'abord).
2. **La chaîne des PR et la PR de Thomas.** La PR 256 reposait sur la 255, la 255 sur la 254, et la 254 sur la 253 (base `main`). La 253 contenait le commit `4bf5be6` de Thomas Taillefer, la tête de sa PR 251 (`tombuilds1`) : la fusionner fusionnait de fait son travail, contre la règle (jamais une PR de Thomas). **Décidé par Julien le 29.11.2026** : la 253 garde ce commit et remplace la 251. La chaîne est **fusionnée dans `main` le même jour**, sur son ordre (plan, section 12).
3. **La clé privée des sauvegardes** (question 7) : où elle vit, qui la garde, et sa copie hors ligne. Sans sa clé publique, aucun export ne part.
4. **La suppression automatique des lignées abandonnées** 192 heures après leur abandon (question 10, R30).
5. **L'effacement d'une personne bloquée, et les règles d'un gestionnaire effacé** (question 11).
6. **Les seuils de taille** (question 12, et la question de la phase 1) : le plan d'action vers 1,3 Go sur un conteneur `basic`.
7. **La perte de l'objet d'une cellule** (question 13, R36) et **les webhooks au-delà du plafond du gel** (question 14, R35), le second avant la bascule d'un gros client.
8. **Les cibles et les rétentions de 2.2** (questions 1 et 2), dont la rétention chaude, pas construite. Le RPO de 2 s en panne brutale est tenu de peu sous écriture continue (2.2) : le garder, ou recopier plus souvent.
9. **Le banc** : il reste déployé (le code de `6cb25e3`, d'avant les deux dernières relectures), ses cellules gelées, sans conteneur. Le garder pour les exercices et la mesure de R31, le redéployer avec le code de cette PR (un nouvel accord), ou le supprimer (sur son accord écrit pour cette suppression).
10. Restent ouvertes de la phase 1 : Litestream sous un autre utilisateur (R16) ; de la phase 2 : R24, la branche Neon `base-phase-2-megga-estates` (gardée pour la phase 4).

**L'ordre des étapes qui attendent Julien**, chacune sur son accord :
1. Créer les quatre seaux (`megga-recopies-eu`, `-us`, `megga-exports-eu`, `-us`), puis poser les verrous et les règles de cycle de vie ([deroules.md](deroules.md), 1). **Fait le 29.11.2026**, sur l'accord de Julien (« Oui, crée-les »), avec Wrangler 4.162.0 depuis `porte/` ; `-y` remplace la confirmation des verrous et des règles.
   - Les seaux `eu` sont placés en EEUR, les `us` en ENAM : R2 a accepté la juridiction `us`.
   - Les verrous : `quotidien/` 35 jours et `mensuel/` 365 jours, sur les deux seaux des exports.
   - Les règles : `quotidien` et `mensuel` sur les exports (expiration à 36 et 366 jours, envois abandonnés après un jour) ; `envois` sur les recopies (envois abandonnés après un jour).
   - Relus par `lock list` et `lifecycle list` : tout est comme écrit. R2 ajoute de lui-même à chaque seau une règle par défaut (« Default Multipart Abort Rule », envois abandonnés après 7 jours) : laissée, la nôtre passe avant.
   - Les seaux sont vides. Les préfixes des verrous sont ceux des clés de l'entrée des exports (`porte/src/exports.js` : `<genre>/<dossier>/…`).
2. Tirer la paire de clés des sauvegardes sur son poste ; mettre la clé publique dans `porte/wrangler.jsonc`, et `CLIENT_EXERCICES` à `exercices`, par une PR (deroules.md, 2 et 3). **Fait le 29.11.2026**, sur l'accord de Julien (« Oui, avant ») : la paire tirée (identifiant `b408f8cacc965149`) ; la clé publique et `CLIENT_EXERCICES` dans la PR 266.
3. La chaîne des PR (décision 2) : **fusionnée dans `main` le 29.11.2026** (253, 254, 255, 256, puis la 258). Puis la PR de la clé (266) fusionnée, et « Fusionne et déploie », sur l'ordre de Julien : **fait le 29.11.2026** ([phase-4.md](phase-4.md), 5.12). Julien a remis la relecture générale à la toute fin. Le flux applique les migrations D1, dont la `0005` (l'incarnation dans l'annuaire), avant `wrangler deploy` : ce n'est pas une étape à part.
4. Attendre que les démarrages reçoivent la nouvelle image (le champ `amorce` de `GET …/base`, deroules.md) avant toute restauration. Le 29.11.2026, les deux cellules sur Neon l'ont reçue en deux minutes (phase-4.md, 5.12) ; le champ `amorce` ne vaut que pour une cellule de l'option B.
5. Créer le client des exercices (deroules.md, 3), puis y jouer les trois exercices et une bascule interrompue (deroules.md, 10) : c'est ce qui tiendra les critères de sortie restants.
6. Le « go » de la phase 4.
