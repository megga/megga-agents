# Phase 4 : la migration du plan de données, compte rendu

28.11.2026. Plan : [README.md](README.md), sections 6.1 à 6.3 et 7 ; ADR-017 et 018. Prompt : [prompt.md](prompt.md). Déroulé : [deroules.md](deroules.md), 11. Rien n'est déployé ni fusionné. Neon n'est pas touché (aucune branche créée, aucune écriture), Four Seasons Properties non plus.

**État : l'outillage de la phase est construit et essayé en local, sur les deux moteurs, avec le vrai Litestream ; la migration elle-même (le canari, puis les vagues) attend les étapes de Julien** (section 6). Elle demande d'abord ce que la phase 3 attend encore : les seaux, la clé des sauvegardes, la chaîne des PR réglée, « Fusionne et déploie », le client des exercices et ses exercices. Les critères de sortie de la phase sont tous non tenus, avec ce qui les attend (section 4).

## 1. Ce qui est fait

| Fichier | Rôle |
|---|---|
| `porte/src/recopie.js` | l'état d'une migration : `ouvrirMigration` (une lignée jamais écrite pour chaque copie), `ouvrirRetour`, le bail du service « migration » (en lecture seule pour la vérification et le retour), `compteRenduMigration` (forme vérifiée, les empreintes à part), `terminerMigration` (la vérification après la copie, la bascule, le retour, l'échec), `echouerMigration` ; la version 3 de l'échange ; aucune restauration pendant une migration |
| `porte/src/agent.js` | `migrer` et `revenir` (sous un gel posé par une personne) ; l'alarme qui lance et suit le service « migration » (`avancerMigration`), arrête un service muet après 6 minutes, puis conclut (`finirMigration` : l'adresse Neon gardée à part ou remise, l'historique, l'alerte `recopie_migration`) ; le dégel refusé pendant une migration ; la surveillance de 24 heures (un export juste après le dégel, puis chaque heure) ; un effacement pendant une migration à redemander ; la purge des lignées d'une cellule revenue sur Neon |
| `porte/src/reserve.js`, `porte/src/index.js` | `/_migration` (le compte rendu, avec le secret du bail) ; toute écriture refusée à un bail en lecture seule ; les routes `…/base/migrer` et `…/base/revenir` |
| `noyau/migration.py` | `copier`, `verifier`, `revenir` (ADR-017) ; les droits du rôle et la session en lecture seule vérifiés (ADR-018) ; l'export importé au fil par un tube ; les lignes tirées au hasard, comparées par un autre chemin que les empreintes ; aucune adresse dans une raison |
| `noyau/amorce.py` | le service « migration » (copie, vérification, retour) ; l'adresse Neon jamais remise à Litestream ni au rejeu |
| `noyau/stockage.py` | aucune connexion gardée pour une session en lecture seule (R37) |
| `scripts/droits_neon.py` | le droit d'écriture du rôle Neon : lire, retirer, rendre (Julien) |
| `scripts/suivre_migration.py` | le journal de pilotage et le compte rendu de réconciliation d'un client |
| `banc/scenario_phase4.py`, `banc/src/*` | la migration et le retour sur le banc, depuis la branche Neon gardée (non lancé : question 17) |
| `tests/test_migration.py`, `porte/test/migration.test.js`, `porte/test/outils/serveur-reserve.js`, `tests/test_amorce.py` | les essais (section 2) |
| `docs/base-cloudflare/deroules.md` | le déroulé 11 : préparer, geler, retirer le droit, migrer, suivre, basculer, surveiller, le retour arrière ; le canari ; la répétition de Four Seasons Properties |
| `docs/base-cloudflare/README.md` | 5.6, 6.2 (ce qui est construit), ADR-017 et 018, R9 à R11 et R15 modifiés, R37 à R41 nouveaux, questions 15 à 17, l'historique |

Commits sur `megga/base-phase-4-2a313b` (base : `megga/base-phase-3-455746`, PR 256) : `61604e8` (l'outillage), `894719b` (deux défauts de ma relecture), `fc6ffbf` (le point d'accès direct de Neon, la mesure), puis ceux des relectures (section 5).

## 2. Mesuré

Lieu, sauf mention : le Mac de développement (Apple M, macOS), Python 3.12.13, Node 26.13.0, Litestream 0.5.18 (`litestream-0.5.18-darwin-arm64.tar.gz`, SHA-256 `6d3e0875e5416628ef3d274e8f7bb0ecc2a19cbbe76b9ba43efe9901d82a5c84`, vérifié avant emploi), Postgres 17.12 local (Docker) à la place de Neon. Date : 28.11.2026. Le banc n'a pas été redéployé (question 17) : rien n'est mesuré sur la plateforme.

### 2.1 La migration de bout en bout

Commande : `TEST_POSTGRES_URL=<base neuve> MEGGA_LITESTREAM_ESSAI=<binaire> [MEGGA_MIGRATION_VOLUME=800] MEGGA_MIGRATION_SORTIE=<fichier> .venv/bin/python -m pytest -q tests/test_migration.py -k bout_en_bout`. Le vrai noyau écrit sur Postgres (le « Neon » de l'essai, une base et un rôle neufs, non superutilisateur, propriétaire de ses tables) ; la vraie amorce, le vrai Litestream et la vraie réserve (R2 simulé) mènent la migration. Résultat : [mesures/migration-locale-2026-11-28.json](mesures/migration-locale-2026-11-28.json).

Ce qui est vérifié, dans l'ordre :
1. la copie refusée tant que le rôle peut écrire (« peut encore écrire dans 17 table(s) »), sans rien copier ; une nouvelle copie écrit une lignée neuve (la 2) ;
2. une personne effacée pendant le gel (au registre, pas encore dans Neon) : absente de la copie, avant la recopie ; les tables qu'elle touchait comptées ;
3. la vérification après une vraie restauration depuis R2 : aucun écart ; Neon inchangé (ses empreintes) ; puis la bascule ;
4. sur SQLite, la conversation continue (« Reçu 3 message(s) », la mémoire d'Agno est venue de Postgres) ; une personne effacée sur l'option B (par la vraie route du noyau, recopie confirmée) ;
5. le retour refusé tant que le droit d'écriture n'est pas rendu, la cellule toujours sur l'option B ; puis le retour, sans écart ;
6. de nouveau sur Postgres, la conversation continue (« Reçu 4 message(s) ») avec ce qui a été écrit sur SQLite ; la personne effacée sur l'option B n'est revenue ni dans le fil ni dans les sessions d'Agno ; une insertion dans une table à clé auto-incrémentée réussit après le retour.

| Base | Tours | Lignes | Postgres | SQLite | Copie | Vérification | De la demande à la bascule | Retour | Lignes comparées (copie, vérification, retour) | Écarts |
|---|---|---|---|---|---|---|---|---|---|---|
| petite | 4 | 24 | | 0,8 Mo | 1,8 s | 1,0 s | 2,8 s | 2,5 s | 24, 6, 22 | 0 |
| à la taille de Four Seasons Properties | 800 de plus (4 000 caractères chacun) | 2 532 | 12,0 Mo (dont `agno_runs` 2,8 Mo) | 15,2 Mo | 2,9 s | 1,4 s | 4,3 s | 2,9 s | 320, 6, 318 | 0 |

Ces durées ne comptent ni le démarrage à froid d'un conteneur (9 à 11 s sur le banc en phase 3, deux par migration), ni la latence de Neon et de R2. La vérification ne compare ligne à ligne que les tables que le rejeu du registre n'a pas touchées (ici 4 tables touchées sur 17, d'où 6 lignes) ; les autres l'ont été à la copie, et leurs empreintes le sont à la vérification.

Aucune adresse, ni mot de passe, ni nom de rôle dans les journaux de l'amorce et du noyau de ces passages (cherché : `postgresql`, le nom du rôle).

### 2.2 Un défaut trouvé par l'essai : la session en lecture seule

La première version de l'essai de la copie vérifiait aussi que la session de lecture refuse d'écrire. Elle a échoué : après un instantané en lecture seule (`postgresql_readonly`, celui des empreintes et de l'export), SQLAlchemy rend la connexion au pool avec `read_only = False`, et la transaction suivante s'ouvre par `BEGIN READ WRITE`, qui passe outre `default_transaction_read_only` (mesuré : `SHOW transaction_read_only` passe de `on` à `off`, et une création de table réussit). L'outil de la phase 2 (`banc/aller_retour_neon.py`) avait le même défaut sans dommage : il n'écrivait jamais par son adresse de lecture. Corrigé (`stockage.moteur` : aucun pool pour une telle session ; `verifier_lecture_seule` vérifie aussi la transaction) ; l'essai est rouge sur le `stockage.py` de `1bebc9c` (« DID NOT RAISE »), vert après. R37.

### 2.3 Le droit d'écriture, sur Postgres 17 local

Le rôle propriétaire de ses tables retire ses propres droits (`REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON ALL TABLES IN SCHEMA ai FROM <rôle>`) : `has_table_privilege` rend faux, une insertion est refusée (« permission denied »), la séquence reste lisible ; `GRANT` est refusé dans une transaction en lecture seule ; il les rend ensuite (`GRANT`), et l'insertion passe. `scripts/droits_neon.py` le fait et le vérifie (essai).

### 2.4 Les suites

| Suite | Commande | Résultat |
|---|---|---|
| Le noyau sur SQLite, avec le vrai Litestream | `MEGGA_LITESTREAM_ESSAI=<binaire> .venv/bin/python -m pytest -q` | à remplir |
| Le noyau sur Postgres 17 local | `TEST_POSTGRES_URL=… MEGGA_LITESTREAM_ESSAI=<binaire> .venv/bin/python -m pytest -q` (une base neuve) | à remplir |
| La porte | `cd porte && npm test` | à remplir |

## 3. Estimé et à vérifier

- **Estimé** : la durée du gel d'une bascule sur la plateforme, pour une base comme celle de Four Seasons Properties : deux démarrages à froid du service (10 à 20 s chacun), la lecture de Neon par le réseau (quelques secondes pour 12 Mo), la recopie dans R2 (quelques secondes), plus les gestes de Julien (le droit d'écriture, la lecture du compte rendu, le dégel). De l'ordre de quelques minutes, sous les 10 minutes visées (6.1). À mesurer sur le banc (question 17), puis au canari.
- **À vérifier au canari** : chez Neon, que le rôle de la cellule possède ses tables et peut retirer puis rendre ses droits (`droits_neon.py lire` avant, `retirer`, `rendre`) ; que le rôle de `.env.local` est celui de la cellule (sinon, l'adresse de la cellule tapée en masqué) ; qu'une session de lecture en `-c default_transaction_read_only=on` passe par le point d'accès direct de Neon.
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

À remplir après les relectures.

## 6. Ce que Julien doit décider, et l'ordre des étapes qui l'attendent

À remplir.
