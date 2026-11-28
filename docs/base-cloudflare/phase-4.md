# Phase 4 : la migration du plan de données, compte rendu

28.11.2026. Plan : [README.md](README.md), sections 6.1 à 6.3 et 7 ; ADR-017 et 018. Prompt : [prompt.md](prompt.md). Déroulé : [deroules.md](deroules.md), 11. Rien n'est déployé ni fusionné. Chez Neon, aucune écriture ni aucune branche : deux lectures du seul catalogue, en session en lecture seule (2.3). Four Seasons Properties n'est pas touché.

**État : l'outillage de la phase est construit et essayé en local, sur les deux moteurs, avec le vrai Litestream ; la migration elle-même (le canari, puis les vagues) attend les étapes de Julien** (section 6). Elle demande d'abord ce que la phase 3 attend encore : les seaux, la clé des sauvegardes, la chaîne des PR réglée, « Fusionne et déploie », le client des exercices et ses exercices. Les critères de sortie de la phase sont tous non tenus, avec ce qui les attend (section 4).

## 1. Ce qui est fait

| Fichier | Rôle |
|---|---|
| `porte/src/recopie.js` | l'état d'une migration : `ouvrirMigration` (une lignée jamais écrite pour chaque copie), `ouvrirRetour`, le bail du service « migration » (en lecture seule pour la vérification et le retour), `compteRenduMigration` (forme vérifiée, les empreintes à part), `terminerMigration` (la vérification après la copie, la bascule, le retour, l'échec), `echouerMigration` ; la version 3 de l'échange ; aucune restauration pendant une migration |
| `porte/src/agent.js` | `migrer` et `revenir` (sous un gel posé par une personne) ; l'alarme qui lance et suit le service « migration » (`avancerMigration`), arrête un service muet après 6 minutes, puis conclut (`finirMigration` : l'adresse Neon gardée à part ou remise, l'historique, l'alerte `recopie_migration`) ; le dégel refusé pendant une migration ; la surveillance de 24 heures (un export juste après le dégel, puis chaque heure) ; un effacement pendant une migration à redemander ; la purge des lignées d'une cellule revenue sur Neon |
| `porte/src/reserve.js`, `porte/src/index.js` | `/_migration` (le compte rendu, avec le secret du bail) ; toute écriture refusée à un bail en lecture seule ; les routes `…/base/migrer` et `…/base/revenir` |
| `noyau/migration.py` | `copier`, `verifier`, `revenir` (ADR-017) ; la base Neon en lecture seule, aucune autre session ouverte, et la session de lecture vérifiées (ADR-018) ; l'export importé au fil par un tube ; les lignes tirées au hasard, comparées par un autre chemin que les empreintes ; aucune adresse dans une raison |
| `noyau/amorce.py` | le service « migration » (copie, vérification, retour) ; l'adresse Neon jamais remise à Litestream ni au rejeu |
| `noyau/stockage.py` | aucune connexion gardée pour une session en lecture seule (R37) |
| `scripts/droits_neon.py` | le droit d'écriture sur la base Neon d'un client : lire, retirer (la base en lecture seule par défaut, les autres sessions du rôle fermées), rendre ; seulement sur la base qui garde ce client pour propriétaire (Julien) |
| `scripts/suivre_migration.py` | le journal de pilotage et le compte rendu de réconciliation d'un client |
| `banc/scenario_phase4.py`, `banc/src/*` | la migration et le retour sur le banc, depuis la branche Neon gardée (non lancé : question 17) |
| `tests/test_migration.py`, `porte/test/migration.test.js`, `porte/test/outils/serveur-reserve.js`, `tests/test_amorce.py` | les essais (section 2) |
| `docs/base-cloudflare/deroules.md` | le déroulé 11 : préparer, geler, retirer le droit, migrer, suivre, basculer, surveiller, le retour arrière ; le canari ; la répétition de Four Seasons Properties |
| `docs/base-cloudflare/README.md` | 5.6, 6.2 (ce qui est construit), ADR-017 et 018, R9 à R11 et R15 modifiés, R37 à R41 nouveaux, questions 15 à 17, l'historique |

Commits sur `megga/base-phase-4-2a313b` (base : `megga/base-phase-3-455746`, PR 256) : `61604e8` (l'outillage), `894719b` (deux défauts de ma relecture), `fc6ffbf` (le point d'accès direct de Neon, la mesure), `eb8de78` (le premier jet de ce compte rendu), `0ae8893` (la première relecture), puis celui de la seconde relecture et de ce compte rendu (section 5).

## 2. Mesuré

Lieu, sauf mention : le Mac de développement (Apple M, macOS), Python 3.12.13, Node 26.13.0, Litestream 0.5.18 (`litestream-0.5.18-darwin-arm64.tar.gz`, SHA-256 `6d3e0875e5416628ef3d274e8f7bb0ecc2a19cbbe76b9ba43efe9901d82a5c84`, vérifié avant emploi), Postgres 17.12 local (Docker) à la place de Neon (Neon est en Postgres 18 : mesuré, 2.3). Date : 28.11.2026. Le banc n'a pas été redéployé (question 17) : rien n'est mesuré sur la plateforme.

### 2.1 La migration de bout en bout

Commande : `TEST_POSTGRES_URL=<base neuve> MEGGA_LITESTREAM_ESSAI=<binaire> [MEGGA_MIGRATION_VOLUME=800] MEGGA_MIGRATION_SORTIE=<fichier> .venv/bin/python -m pytest -q tests/test_migration.py -k bout_en_bout`. Le vrai noyau écrit sur Postgres (le « Neon » de l'essai, une base et un rôle neufs, non superutilisateur, propriétaire de ses tables) ; la vraie amorce, le vrai Litestream et la vraie réserve (R2 simulé) mènent la migration. Résultat : [mesures/migration-locale-2026-11-28.json](mesures/migration-locale-2026-11-28.json).

Ce qui est vérifié, dans l'ordre :
1. la copie refusée tant que la base n'est pas en lecture seule (« la base Neon n'est pas en lecture seule »), sans rien copier ; une nouvelle copie écrit une lignée neuve (la 2) ;
2. une personne effacée pendant le gel (au registre, pas encore dans Neon) : absente de la copie, avant la recopie ; les tables qu'elle touchait comptées ;
3. la vérification après une vraie restauration depuis R2 : aucun écart ; Neon inchangé (ses empreintes) ; puis la bascule ;
4. sur SQLite, la conversation continue (« Reçu 3 message(s) », la mémoire d'Agno est venue de Postgres) ; une personne effacée sur l'option B (par la vraie route du noyau, recopie confirmée) ;
5. le retour refusé tant que la base est en lecture seule, la cellule toujours sur l'option B ; puis le retour, sans écart ;
6. de nouveau sur Postgres, la conversation continue (« Reçu 4 message(s) ») avec ce qui a été écrit sur SQLite ; la personne effacée sur l'option B n'est revenue ni dans le fil ni dans les sessions d'Agno ; une insertion dans une table à clé auto-incrémentée réussit après le retour.

| Base | Tours | Lignes | Postgres | SQLite | Copie | Vérification | De la demande à la bascule | Retour | Lignes comparées (copie, vérification, retour) | Écarts |
|---|---|---|---|---|---|---|---|---|---|---|
| petite | 4 (l'essai, avant la copie) | 24 | | 0,8 Mo | 1,8 s | 1,0 s | 2,8 s | 2,5 s | 24, 6, 22 | 0 |
| proche de Four Seasons Properties | 800 de plus (4 000 caractères chacun) | 2 532 | 12,0 Mo (dont `agno_runs` 2,8 Mo) | 15,2 Mo | 2,9 s | 1,4 s | 4,3 s | 2,9 s | 320, 6, 318 | 0 |

Four Seasons Properties mesurait 13,9 Mo chez Neon, dont `agno_runs` 3,7 Mo (phase-0.md, 4, le 28.11.2026) : la seconde ligne en est proche, pas égale (une base Postgres compte environ 8 Mo de catalogues ; la copie SQLite garde le texte de `run_data` sans le compresser).

Ces durées ne comptent ni le démarrage à froid d'un conteneur (9 à 11 s sur le banc en phase 3, deux par migration), ni la latence de Neon et de R2. La vérification ne compare ligne à ligne que les tables que le rejeu du registre n'a pas touchées (ici 4 tables touchées sur 17, d'où 6 lignes) ; les autres l'ont été à la copie, et leurs empreintes le sont à la vérification.

Aucune adresse, ni mot de passe, ni nom de rôle dans les journaux de l'amorce, de Litestream et du noyau de ces passages : l'essai le vérifie lui-même (depuis la seconde relecture ; avant, une recherche à la main).

### 2.2 Un défaut trouvé par l'essai : la session en lecture seule

La première version de l'essai de la copie vérifiait aussi que la session de lecture refuse d'écrire. Elle a échoué : après un instantané en lecture seule (`postgresql_readonly`, celui des empreintes et de l'export), SQLAlchemy rend la connexion au pool avec `read_only = False`, et la transaction suivante s'ouvre par `BEGIN READ WRITE`, qui passe outre `default_transaction_read_only` (mesuré : `SHOW transaction_read_only` passe de `on` à `off`, et une création de table réussit). L'outil de la phase 2 (`banc/aller_retour_neon.py`) avait le même défaut sans dommage : il n'écrivait jamais par son adresse de lecture. Corrigé (`stockage.moteur` : aucun pool pour une telle session ; `verifier_lecture_seule` vérifie aussi la transaction) ; l'essai est rouge sur le `stockage.py` de `1bebc9c` (« DID NOT RAISE »), vert après. R37.

### 2.3 Le droit d'écriture, chez Neon et sur Postgres local

**Chez Neon** (le 28.11.2026, une lecture du seul catalogue, en session en lecture seule, avec l'adresse de `.env.local` ; aucune donnée de client lue, Four Seasons Properties non touché ; seuls des oui ou non affichés) : Postgres 18 ; le rôle n'est pas superutilisateur, mais il est membre de `neon_superuser` et tient `pg_write_all_data` (et `pg_read_all_data`) ; il possède les bases `four_seasons_properties`, `megga_estates`, `neondb` et `megga_atelier` ; aucune n'a de réglage propre ; `default_transaction_read_only` se règle par un simple utilisateur. Le retrait par `REVOKE` de la première version (ADR-018) n'y aurait rien retiré : la copie aurait été refusée à chaque fois (bloquant, jamais dangereux). La seconde relecture l'a soupçonné ; la mesure l'a confirmé.

**Sur Postgres 17 local** : un rôle membre de `pg_write_all_data`, propriétaire de sa base, met sa base en lecture seule par défaut (`ALTER DATABASE … SET default_transaction_read_only = on`) : une session neuve du rôle ne peut plus écrire (« read-only transaction »), malgré `pg_write_all_data` ; une session ouverte avant le garde, d'où la fermeture des autres sessions et le refus de la copie s'il en reste une ; `RESET` rend l'écriture (après avoir levé la lecture seule pour sa propre session). `scripts/droits_neon.py` le fait et le vérifie, et refuse une base qui ne garde pas le client nommé (essais).

### 2.4 Les suites

| Suite | Commande | Résultat |
|---|---|---|
| Le noyau sur SQLite, avec le vrai Litestream | `MEGGA_LITESTREAM_ESSAI=<binaire> .venv/bin/python -m pytest -q` | 765 réussis, 22 sautés (les 15 essais de la migration demandent Postgres ; 765 et 7 à la fin de la phase 3) |
| Le noyau sur Postgres 17 local | `TEST_POSTGRES_URL=… MEGGA_LITESTREAM_ESSAI=<binaire> .venv/bin/python -m pytest -q` (une base neuve) | 848 réussis, 4 sautés (825 et 12 à la fin de la phase 3, sans Litestream : ses 5 exercices sautés) |
| La porte | `cd porte && npm test` | 170 réussis (148 à la fin de la phase 3) |
| Après la dernière retouche (le compte des sessions, `noyau/migration.py` et `scripts/droits_neon.py` seuls) | `tests/test_migration.py tests/test_amorce.py tests/test_exercices.py`, Postgres et Litestream | 37 réussis |
| Les essais des relectures sur le code d'avant | une copie de `porte/` à `61604e8`, `eb8de78` ou `0ae8893`, les essais d'aujourd'hui ; le `stockage.py` de `1bebc9c` | rouges : les 2 de ma relecture sur `61604e8` ; les 5 de la première sur `eb8de78` ; 3 de la seconde sur `0ae8893` (section 5.3) ; la session en lecture seule sur `1bebc9c` (2.2) |

## 3. Estimé et à vérifier

- **Estimé** : la durée du gel d'une bascule sur la plateforme, pour une base comme celle de Four Seasons Properties : deux démarrages à froid du service (10 à 20 s chacun), la lecture de Neon par le réseau (quelques secondes pour 12 Mo), la recopie dans R2 (quelques secondes), plus les gestes de Julien (le droit d'écriture, la lecture du compte rendu, le dégel). De l'ordre de quelques minutes, sous les 10 minutes visées (6.1). À mesurer sur le banc (question 17), puis au canari.
- **À vérifier sur la branche du banc ou au canari** : chez Neon, que `ALTER DATABASE … SET default_transaction_read_only` passe pour le propriétaire et qu'une session neuve trouve la base en lecture seule (`droits_neon.py lire`, `retirer`, `rendre`) ; que fermer les autres sessions du rôle (`pg_terminate_backend`) est permis chez Neon ; que le rôle de `.env.local` est celui de la cellule (sinon, l'adresse de la cellule tapée en masqué) ; qu'une session de lecture en `-c default_transaction_read_only=on` passe par le point d'accès direct de Neon.
- **À vérifier** : le service « migration » sur la plateforme (le bail en lecture seule à travers l'interception, la négociation de la version 3, le service muet) : seulement essayé en local.
- **À vérifier** : la durée d'une copie à 1 Go (estimé d'après la phase 2 : quelques minutes ; le délai du service est de deux heures).
- **Hypothèse** : Julien est présent pendant une bascule (il retire le droit d'écriture) ; le gel dure jusqu'à son dégel (R39).

## 4. Les critères de sortie (plan, section 7)

| Critère | État |
|---|---|
| Le retour arrière joué sur le canari | **non tenu** : le canari n'existe pas (question 9 ; il attend la phase 3 déployée). **Joué en local** de bout en bout, suppressions comprises (2.1). |
| Tous les clients sur l'option B | **non tenu** : aucune bascule ; le canari, puis `megga-estates`, puis Four Seasons Properties après sa répétition et sur l'accord de Julien. |
| 0 écart de réconciliation | **tenu en local** (2.1, deux tailles de base) ; à tenir pour chaque client, par son compte rendu de réconciliation (`scripts/suivre_migration.py`). |
| 14 jours sans incident | **non tenu** : rien n'est basculé. |

Les livrables : la route de migration et le service `migration` (**faits**, essayés en local) ; le canari (**décrit**, deroules.md, 11 ; pas créé : Julien) ; un compte rendu de réconciliation par client (**l'outil fait** ; aucun client migré).

## 5. Les risques et les relectures

### 5.1 Ma relecture, avant les relectures indépendantes

Deux défauts trouvés en relisant le code de `61604e8`, corrigés dans `894719b`, chacun avec son essai rouge sur `61604e8` : une restauration ouverte pendant un retour arrière arrêtait le conteneur du service « migration » ; un effacement demandé pendant un retour répondait qu'il serait rejoué, alors que la cellule revenue sur Neon ne le rejoue pas. Et une précaution (`fc6ffbf`) : les sessions de lecture passent par le point d'accès direct de Neon (un hôte en « -pooler » peut refuser une option de session).

### 5.2 La première relecture indépendante

Sur `61604e8` et `894719b`, par une relecture indépendante, sans les conclusions de l'auteur, contre les chemins de perte de données, la concurrence dans l'objet, la sécurité, la compatibilité et les essais qui ne prouveraient pas ce qu'ils disent. Elle a joué les essais (le bout en bout compris) sur une base neuve. Aucun défaut grave : aucun chemin vers une bascule sans copie complète et vérifiée, aucune lignée réutilisée, aucun secret qui fuit. Un important, dix mineurs ; traités dans `0ae8893`, chacun avec un essai rouge sur `eb8de78` :

| N° | Constat | Traitement |
|---|---|---|
| 1 | **Important.** Une amorce qui refuse après avoir reçu le secret (une demande qu'elle juge invalide ; un conteneur relancé par la plateforme, le secret déjà remis) ne rendait pas compte : la cellule restait gelée deux heures. Le même défaut existait pour la restauration depuis la phase 3 | **corrigé** : l'objet lit le refus sur le /sante du service et conclut tout de suite, pour les deux services |
| 2 | L'essai de `894719b` ne reproduisait pas le défaut (un instant refusé pour une autre raison) | **corrigé** : une restauration depuis un export ; rouge sur `61604e8` parce que le service était arrêté |
| 3 | Une attente expirée avant un retour (ou une restauration) effaçait les écritures en cours de l'ancien titulaire : au dégel, le successeur pouvait écrire dans la même lignée qu'une écriture tardive | **corrigé** : elles restent comptées ; le successeur ouvre une lignée neuve |
| 4 | Après un retour, les alertes de la base restaient en cours pour toujours (plus rien ne les juge sur Neon) | **corrigé** : levées à la fin du retour |
| 5 | Un aller en échec ne rappelait pas les effacements demandés pendant la migration | **corrigé** : la même alerte qu'après un retour |
| 6 | Une image d'avant la phase 3 n'échouait pas tout de suite quand le registre n'est pas vide | **corrigé par le n° 1** (son refus se lit sur son /sante) |
| 7 | Un dégel pendant l'appel à l'annuaire de `migrer` laissait la migration s'ouvrir | **corrigé** : le gel revérifié juste avant l'ouverture |
| 8 | Le journal de pilotage pouvait lire la migration précédente et sortir à 0 | **corrigé** : il suit l'identifiant rendu par la route |
| 9 | Le tirage au hasard gardait toutes les clés d'une table en mémoire | **corrigé** : un échantillonnage par réservoir, en un passage |
| 10 | Le titre d'un essai promettait un cas absent (la vérification sans compte rendu) | **corrigé** : le cas ajouté |
| 11 | Chez Neon, un rôle qui tient ses droits d'ailleurs (`pg_write_all_data`) rendrait le retrait sans effet | **écrit** (section 3) : bloquant, jamais dangereux ; à vérifier au canari |

Ce qu'elle a trouvé juste : la bascule seulement avec deux comptes rendus sans écart et le témoin ; la chaîne des empreintes ; la lecture seule de la vérification et du retour, tenue par la réserve ; la session de lecture de Neon et la vérification des droits ; les lignées jamais réutilisées ; les secrets déplacés seulement à la fin, rejouable ; le dégel refusé jusque-là ; les raisons de refus sans adresse ; les empreintes jamais dans une route ; la compatibilité avec une amorce de la phase 3 et une image sans amorce.

### 5.3 La seconde relecture indépendante

Sur `0ae8893` relu comme du code neuf, puis toute la branche sous d'autres angles (le déroulé, les ADR, ce compte rendu, Postgres et Neon, les outils de Julien, le banc, les essais). Aucun défaut grave, aucun dans `0ae8893` au-delà de mineurs ; quatre importants ailleurs. Traités dans le dernier commit, chacun avec un essai (ou, pour Neon, une mesure). Les essais des n° 5, 6, 3 (les alertes) et 14 (le journal) sont rouges sur `0ae8893` ; ceux des n° 1, 4, 10 et 11 le sont par construction (l'outil n'avait pas l'argument ou la fonction), la relecture ayant montré le défaut de `0ae8893` par ses propres essais ; le n° 7 est un essai de non-régression, vert avant comme après :

| N° | Constat | Traitement |
|---|---|---|
| 1 | **Important.** `droits_neon.py` agissait sur la base qu'on lui nomme : une faute de frappe retirait le droit d'écriture d'un autre client en service (le même rôle possède toutes les bases) | **corrigé** : l'outil exige le client et refuse une base qui ne le garde pas pour propriétaire |
| 2 | **Important.** Le retrait par `REVOKE` (ADR-018) ne prendrait pas chez Neon, si le rôle tient `pg_write_all_data` | **mesuré chez Neon** (2.3) : c'est le cas ; **corrigé** : la base en lecture seule par défaut, les autres sessions fermées, vérifiées par le service ; ADR-018 réécrite, R38 relevé |
| 3 | **Important.** Le déroulé faisait acquitter avant de lire : l'alerte des effacements à redemander disparaissait sans trace ; l'étape 8 n'en parlait pas | **corrigé** : `GET …/base` montre les alertes en cours ; le déroulé les fait lire avant d'acquitter, et refaire les effacements après le dégel |
| 4 | **Important.** Le scénario du banc posait dans le banc l'adresse de la branche avec le mot de passe de la production (une branche le garde au départ), qui ouvre toutes les bases des clients | **corrigé** : l'adresse de la branche vient de son propre fichier, et le script refuse l'hôte de la production et son mot de passe ; la question 17 le dit |
| 5 | Un compte rendu arrivé pendant la lecture de /sante perdait sa vraie raison | **corrigé** : la raison du refus ne remplace jamais un compte rendu |
| 6 | Un service relancé par la plateforme se disait « un autre processus a demandé le secret » (une intrusion) | **corrigé** : la raison dit le redémarrage probable |
| 7 | Aucun essai ne vérifiait qu'un /sante 503 « restauration » n'est pas pris pour un refus | **ajouté** |
| 8 | Un essai cachait la raison d'un refus (`.catch`) | **corrigé** : `assert.rejects` sur la raison |
| 9 | Les ADR-017 et 012 ne disaient pas le refus lu sur /sante | **corrigé** |
| 10 | Le journal de pilotage attendait deux heures sur un identifiant mal tapé, moins que le pire cas d'une migration ; le déroulé taisait la sortie 2 | **corrigé** : 10 minutes pour un identifiant inconnu, 5 heures en tout, la sortie 2 écrite |
| 11 | Le scénario du banc ne suivait pas l'identifiant de la migration | **corrigé** |
| 12 | Le retour lisait les droits de Neon dans une session d'écriture | **corrigé** : la seule lecture avant l'import est celle d'une session neuve (`SHOW`) et du catalogue en lecture seule |
| 13 | Ce compte rendu : « 4 tours » absent des mesures, la comparaison à Four Seasons, l'absence d'adresse dans les journaux vérifiée à la main, Postgres 17 contre 18 chez Neon | **corrigés** (2.1, 2.3) ; l'absence d'adresse est une assertion de l'essai |
| 14 | Les refus de `migrer` et `revenir` n'entraient pas au journal de la cellule ; le banc local n'a pas `GODEBUG` pour le service « migration » | **corrigé** pour le journal ; le banc local ne vaut rien pour Litestream de toute façon (R34) |

Ma relecture de cette ronde de corrections, comme du code neuf (la leçon de la phase 3) : une session tout juste fermée, ou fermée par l'outil, reste listée un instant dans `pg_stat_activity` ; la copie l'aurait prise pour un conteneur qui tourne encore, et l'outil pour un retrait inachevé. Corrigé : on revoit le compte jusqu'à 3 s (5 s pour l'outil) avant de conclure.

Ce qu'elle a trouvé juste : aucun faux refus lu sur /sante (l'amorce ne pose « refus » que dans deux cas terminaux ; un service qui travaille répond « restauration ») ; les écritures en cours gardées seulement après l'échec d'un service ; les alertes levées seulement celles de la base ; le gel revérifié sans fenêtre ; le réservoir et son curseur côté serveur ; le passage au point d'accès direct ; les chiffres du compte rendu, conformes aux mesures ; la typographie.

### 5.4 Le registre

Mis à jour dans le plan (section 9) : R9, R10, R11 et R15 modifiés ; R37 (la session en lecture seule défaite par le pool), R38 (le droit d'écriture pas vraiment retiré : `pg_write_all_data` chez Neon, une session qui repasse en écriture), R39 (le gel jusqu'au dégel par une personne), R40 (un retour arrière sur la mauvaise base), R41 (un incident pendant la surveillance sans personne pour geler) nouveaux.

**Ce que j'ai cherché contre mes propres choix.**
- **Le mode de défaillance** : la cellule reste gelée de la copie au dégel par une personne ; une bascule lancée sans personne pour lire le compte rendu prolonge le gel (R39). Les webhooks sont gardés, l'API répond 503.
- **Le mode de défaillance** : le rôle de `.env.local` n'est peut-être pas celui de la cellule. Un retrait fait avec le mauvais rôle ne passe pas inaperçu (la copie le refuse), mais il fait perdre le créneau : vérifier avec `droits_neon.py lire` avant le gel (déroulé 11, étape 1).
- **Le mode de défaillance** : la lecture seule de la base est une barrière, pas une serrure : une session peut repasser en écriture. Ce qui garantit la copie, c'est la chaîne des empreintes de Neon (à la copie, puis à la vérification) ; la barrière évite seulement de perdre un créneau.
- **Le coût caché** : deux démarrages à froid du service par migration, un pour un retour ; Neon lu deux fois par la copie ; chaque copie ratée laisse une lignée dans R2 pendant 192 heures ; 24 exports de plus le jour d'une bascule.
- **La contradiction** : le plan nomme une variable `MEGGA_SERVICE` pour le service « migration » ; c'est le service du bail, posé par l'objet seul (ADR-017).
- **La contradiction** : le plan veut, après la vraie restauration, 100 lignes au hasard comparées dans chaque table ; les tables que le rejeu du registre a touchées ne le sont qu'à la copie (avant le rejeu), leurs empreintes l'étant après la restauration. Les comparer ligne à ligne à Neon après le rejeu montrerait des écarts voulus.
- **La contradiction** : « chez Neon, seulement ces écritures » ; le retour arrière y rejoue aussi le registre d'effacements (le plan, 6.2, étape 8, le demande) : il fait partie du retour.
- **La contradiction** : la copie lit la base d'un client chez Neon ; pour Four Seasons Properties, c'est une lecture de sa base, donc annoncée à Julien et faite sur son accord, comme tout ce qui le touche.
- **La contradiction** : les exercices de la phase 4 n'ont tourné qu'en local ; Litestream natif, mais le R2 simulé et le Postgres local ne disent rien des latences de la plateforme (section 3).

## 6. Ce que Julien doit décider, et l'ordre des étapes qui l'attendent

**Les décisions** (plan, section 10) :
1. **Tout ce que la phase 3 attend encore** (phase-3.md, 6), d'abord : la chaîne des PR et la PR de Thomas (la 253 contient le commit `4bf5be6` de Thomas, tête de sa PR 251 : à régler avec lui avant toute fusion ; je ne fusionne rien) ; les quatre seaux, leurs verrous et leurs règles ; la clé des sauvegardes et `CLIENT_EXERCICES` ; puis « Fusionne et déploie » ; puis le client des exercices et ses exercices. Rien de la phase 4 ne peut toucher la production avant.
2. **L'essai sur le banc** (question 17) : redéployer `megga-agents-banc` avec le code de cette PR, poser dans une de ses cellules (nommée comme le propriétaire que garde la base : `megga-estates`) l'adresse de la branche Neon `base-phase-2-megga-estates`, puis lancer `banc/scenario_phase4.py`, qui écrit dans cette branche (le noyau, le retrait et le retour du droit d'écriture, le retour arrière) et met une copie de ses données dans le seau du banc. C'est la seule mesure de la migration sur la vraie plateforme avant le canari. Trois accords : le déploiement, l'adresse de la branche dans le banc, les écritures dans la branche (et l'hôte de la branche, que je n'ai pas).
3. **Le canari** (question 9) : sa base Neon, son inscription, son numéro d'essai, sa clé d'API d'essai (deroules.md, 11).
4. **La surveillance** (question 16, R41) : un incident gèle-t-il la cellule de lui-même, ou une alerte seulement (aujourd'hui) ?
5. **Le dégel par une personne après la bascule** (R39) : le garder (aujourd'hui), ou lever le gel de lui-même quand le compte rendu est sans écart ?
6. **Four Seasons Properties** : où vit la cellule de sa répétition (question 15) ; son créneau, et les clients branchés par API à prévenir (question 3) ; les webhooks au-delà du plafond du gel (question 14, R35), avant sa bascule.
7. **Les branches Neon** : une branche `avant-cloudflare-<client>` sans expiration avant chaque bascule (sur son accord) ; la branche `base-phase-2-megga-estates`, gardée pour l'essai du banc.

**L'ordre des étapes qui attendent Julien**, chacune sur son accord :
1. Les étapes de la phase 3 (phase-3.md, 6), jusqu'aux exercices réussis sur le client des exercices.
2. L'essai sur le banc (décision 2), si Julien l'accepte : la mesure de la durée du gel sur la plateforme.
3. Le canari : sa création, puis le déroulé 11 en entier (la migration, 24 heures de surveillance, un effacement, le retour arrière complet, une nouvelle migration), puis 7 jours sans incident.
4. La vague 1, `megga-estates` : sa branche de l'instant, un créneau (jamais un vendredi), le déroulé 11 ; puis 14 jours sans incident.
5. La répétition de Four Seasons Properties (annoncée, sur l'accord de Julien : la lecture de sa base, sa branche, la cellule d'essai), puis sa bascule dans un créneau convenu avec le client, sur l'accord de Julien.
6. Les nouveaux clients naissent sur l'option B dès la fin de la vague 1 (la route `activer` de la phase 3).
