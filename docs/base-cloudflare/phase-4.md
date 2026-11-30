# Phase 4 : la migration du plan de données, compte rendu

28.11.2026 ; l'essai sur le banc le 29.11.2026 (2.5). Plan : [README.md](README.md), sections 6.1 à 6.3 et 7 ; ADR-017 et 018. Prompt : [prompt.md](prompt.md). Déroulé : [deroules.md](deroules.md), 11. Fusionné dans `main` le 29.11.2026 (PR 258) et déployé le même jour, sur l'ordre de Julien (5.12) ; aucune cellule n'est passée à l'option B. Chez Neon, en production : deux lectures du seul catalogue (2.3), puis un `SELECT 1` (2.5), chaque fois en session en lecture seule. Les écritures de l'essai sont toutes sur la branche `base-phase-2-megga-estates`, sur l'accord de Julien (2.5). Four Seasons Properties n'est pas touché par la phase ; le déploiement a migré sa base Neon (5.12).

**État : l'outillage de la phase est construit et essayé en local, sur les deux moteurs, avec le vrai Litestream, puis sur la vraie plateforme (le banc, depuis la branche Neon gardée : la migration et le retour arrière sans écart, 2.5) ; la migration elle-même (le canari, puis les vagues) attend les étapes de Julien** (section 6). L'essai sur le banc a trouvé une faille de l'ADR-018 : une connexion par le regroupement de Neon écrit encore après le retrait du droit (2.5, question 18). La migration demande d'abord ce que la phase 3 attend encore : le client des exercices et ses exercices. La chaîne des PR et la clé sont fusionnées, les seaux créés et tout est déployé depuis le 29.11.2026 (5.12) ; Julien a remis la relecture générale à la toute fin. Depuis : R45 mesuré sur le banc, R46 trouvé et corrigé (5.13), puis relu (5.14) ; la correction, fusionnée dans `main` le 30.11.2026 (PR 269), est déployée le même jour par le Worker seul, sans coupure (5.15) ; le flux sait désormais le faire (question 20). Les critères de sortie de la phase sont tous non tenus, avec ce qui les attend (section 4).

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
| `banc/scenario_phase4.py`, `banc/src/*` | la migration et le retour sur le banc, depuis la branche Neon gardée (lancé le 29.11.2026 : 2.5) ; depuis l'essai, un user-agent nommé (Cloudflare refusait celui de urllib) et le nombre de sessions fermées gardé |
| `scripts/suivre_migration.py` (29.11.2026) | le même user-agent nommé ; l'essai du journal le vérifie |
| `docs/base-cloudflare/mesures/banc-phase4-2026-11-29.json` | les mesures de l'essai sur le banc |
| `tests/test_migration.py`, `porte/test/migration.test.js`, `porte/test/outils/serveur-reserve.js`, `tests/test_amorce.py` | les essais (section 2) |
| `docs/base-cloudflare/deroules.md` | le déroulé 11 : préparer, geler, retirer le droit, migrer, suivre, basculer, surveiller, le retour arrière ; le canari ; la répétition de Four Seasons Properties |
| `docs/base-cloudflare/README.md` | 5.6, 6.2 (ce qui est construit), ADR-017 et 018, R9 à R11 et R15 modifiés, R37 à R41 nouveaux, questions 15 à 18, l'historique |

Commits sur `megga/base-phase-4-2a313b` (base : `megga/base-phase-3-455746`, PR 256) : `61604e8` (l'outillage), `894719b` (deux défauts de ma relecture), `fc6ffbf` (le point d'accès direct de Neon, la mesure), `eb8de78` (le premier jet de ce compte rendu), `0ae8893` (la première relecture), `236dfa5` (la seconde relecture et ce compte rendu, section 5), puis celui de l'essai sur le banc (2.5 et 5.5).

## 2. Mesuré

Lieu, sauf mention : le Mac de développement (Apple M, macOS), Python 3.12.13, Node 26.13.0, Litestream 0.5.18 (`litestream-0.5.18-darwin-arm64.tar.gz`, SHA-256 `6d3e0875e5416628ef3d274e8f7bb0ecc2a19cbbe76b9ba43efe9901d82a5c84`, vérifié avant emploi), Postgres 17.12 local (Docker) à la place de Neon (Neon est en Postgres 18 : mesuré, 2.3). Date : 28.11.2026. Sur la vraie plateforme, le 29.11.2026 : 2.5.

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
| Après l'essai sur le banc (le user-agent, 29.11.2026) | `tests/test_migration.py`, Postgres local (une base neuve) et Litestream | 15 réussis ; l'essai du user-agent rouge sur `236dfa5` (« Python-urllib/3.12 ») |
| Les essais des relectures sur le code d'avant | une copie de `porte/` à `61604e8`, `eb8de78` ou `0ae8893`, les essais d'aujourd'hui ; le `stockage.py` de `1bebc9c` | rouges : les 2 de ma relecture sur `61604e8` ; les 5 de la première sur `eb8de78` ; 3 de la seconde sur `0ae8893` (section 5.3) ; la session en lecture seule sur `1bebc9c` (2.2) |

### 2.5 Sur la vraie plateforme (le banc, 29.11.2026)

Sur l'accord de Julien (29.11.2026, « Oui, fais tout »), un pas à la fois, chacun vérifié avant le suivant. Lieu : le banc `megga-agents-banc` (conteneurs `basic`, juridiction UE, amd64 natif) et la branche Neon `base-phase-2-megga-estates` (`br-rapid-frost-ba5osx5k`, `aws-eu-central-1`), base `megga_estates` ; les commandes lancées depuis le Mac de développement. Résultat : [mesures/banc-phase4-2026-11-29.json](mesures/banc-phase4-2026-11-29.json).

1. **Le mot de passe du rôle, changé sur la branche seulement.** Une branche garde au départ celui de la production, qui ouvre toutes les bases des clients. Une session sur le point d'accès de la branche (`ep-dark-resonance-bamp70kr` ; le script refuse tout autre hôte), puis `ALTER ROLE CURRENT_USER WITH PASSWORD` : un mot de passe tiré au hasard (256 bits), gardé dans un fichier 0600 du dossier temporaire de la session, jamais affiché. Vérifié : l'ancien mot de passe est refusé sur la branche ; la production l'accepte toujours (une session en lecture seule, `SELECT 1` sur `neondb`). Chez Neon, les rôles appartiennent à une branche (« Manage roles », lu le 29.11.2026).
2. **La branche lue** (`droits_neon.py … megga_estates megga-estates lire`) : 43 tables, à la version 3, celle de l'image. **Mais la base ne gardait aucun propriétaire**, et l'outil refusait (« la base ne garde aucun propriétaire : rien n'est changé »). La branche copie la base de production du 28.11.2026, et le code de production ne pose pas encore le propriétaire : le noyau le pose au premier démarrage sur la nouvelle image. Après ce démarrage (point 4), l'outil dit `proprietaire_conforme: true`, et refuse un autre client.
3. **Le banc redéployé** depuis `banc/` (`npx wrangler deploy`, Wrangler 4.162.0), avec le code de `236dfa5`, de 10 h 09 à 10 h 13 UTC (l'image construite par Docker sur ce poste) : version `ff7a76ee`, image `sha256:0e45a0b825aa…`. Puis une cellule témoin (`p4-sonde`) démarrée six fois sur l'option B, de 10 h 17 à 10 h 28 UTC : chaque démarrage a reçu la nouvelle image (l'amorce annonce `[1, 2, 3]`), en 10,3 à 14,6 s. Cette fois, la nouvelle image est servie dès trois minutes après le déploiement (plus de 10 minutes en phase 3). La cellule témoin est gelée, sans conteneur.
4. **L'adresse de la branche posée dans la cellule `megga-estates`** (son seul secret), par la fonction du scénario qui refuse l'hôte et le mot de passe de la production. Un premier tour : le noyau démarre sur la branche et répond « Reçu 1 message(s) » (11,7 s, démarrage à froid compris). Il tourne sur une copie de vraies données, mais rien ne part vers une personne : le banc n'a ni jeton de Meta ni Composio, et un faux Claude répond.
5. **Le scénario**, de 10 h 29 à 10 h 35 UTC : `.venv/bin/python -I banc/scenario_phase4.py <banc> <fichier du jeton> .env.local <fichier de la branche> megga_estates megga-estates <sortie>`.

| Étape | Durée | Ce qui est vérifié |
|---|---|---|
| Deux tours sur Neon | 18,2 s (démarrage à froid sur la branche), puis 1,0 s | « Reçu 2 », puis « Reçu 3 » |
| Le gel | 5,6 s | l'arrêt doux du conteneur |
| Le droit d'écriture retiré (`ALTER DATABASE … SET default_transaction_read_only = on`, puis les autres sessions fermées) | 0,6 s | **accepté par Neon** : une session neuve trouve la base en lecture seule, aucune autre session |
| La migration, de la demande à la bascule | **167,9 s** (166,3 s pour l'objet) | la copie : 43 tables, 48 lignes, 48 comparées, 0 écart ; la vérification après une vraie restauration depuis R2 : 0 écart ; la bascule sur la lignée 1 |
| Le dégel, un tour sur l'option B | 0,2 s ; 14,9 s (démarrage à froid : la restauration, Litestream, le noyau) | « Reçu 4 » : la conversation continue sur l'option B |
| Le gel, le droit rendu (`RESET`) | 1,6 s ; 0,7 s | |
| Le retour arrière, de la demande au retour | **83,9 s** (80 s pour l'objet) | 43 tables, 51 lignes, 51 comparées, 0 écart |
| Le dégel, un tour sur Neon | 0,2 s ; 17,7 s | « Reçu 5 » : ce qui a été écrit sur l'option B est dans Neon |
| Le gel final | 4,2 s | |

Le fil de la migration, relevé par le scénario toutes les 5 s :
- à 5,4 s, le service « migration » lancé pour la copie : 24 s dans le service (Neon lu en lecture seule, les empreintes, l'export importé, les lignes comparées, la recopie confirmée) ; la copie conclue à 31,3 s ;
- de 31,3 s à 83,8 s, **52 s** avant le lancement du service de la vérification (l'arrêt du conteneur de la copie, puis le départ d'un nouveau : à vérifier, section 3) ;
- la vérification : **80,3 s** dans le service (la restauration depuis R2, les empreintes de Neon, les lignes comparées), contre 1,4 s en local ;
- à 167,6 s, la cellule basculée.

Le retour : le service lancé à 5,4 s ; 71,2 s dans le service (la restauration, le registre, l'import dans Neon, les empreintes, les lignes comparées) ; revenu à 83,7 s.

**Le détail, par les journaux de l'objet.** Le tableau de bord de Cloudflare (Observability du Worker `megga-agents-banc`, lu le 29.11.2026 avec la connexion de Julien) date chaque appel des conteneurs à la réserve. Les journaux des conteneurs eux-mêmes ne sont pas gardés : l'ensemble « Containers » du banc est vide sur 24 heures. Les instants en UTC :

| Instant | Qui | Quoi |
|---|---|---|
| 10:30:23,0 | l'objet | la migration demandée |
| 10:30:25,6 | la copie | le service démarre (`/_etat`) |
| 10:30:49,6 ; 10:30:49,8 | la copie | la recopie (un fichier LTX) ; le compte rendu |
| 10:30:53,1 | l'objet | la copie conclue |
| 10:31:45,3 | la vérification | le service démarre |
| 10:31:50,8 | la vérification | la dernière lecture de la recopie : la restauration finie |
| 10:33:05,7 | la vérification | le compte rendu |
| 10:33:09,3 | l'objet | basculée |
| 10:33:26,1 ; 10:33:27,3 | l'objet | l'export mensuel, puis le quotidien, juste après le dégel |
| 10:33:28,8 | l'objet | le retour demandé |
| 10:33:32,9 | le retour | le service démarre |
| 10:33:38,4 | le retour | la restauration finie |
| 10:34:44,2 | le retour | le compte rendu |
| 10:34:48,8 | l'objet | revenue |

Ce qu'on en tire :
- un service démarre en 2,6 à 4,1 s après sa demande, sauf le second d'une même migration : **52,2 s** entre la conclusion de la copie et le premier appel de la vérification (à vérifier, section 3) ;
- la copie : 24,1 s, presque tout chez Neon et dans le conteneur ; la recopie part à la fin, en une écriture ;
- la vérification : la restauration en 5,5 s, puis **74,9 s sans aucun appel à la réserve**, donc chez Neon (les empreintes, les lignes comparées dans les 43 tables) ;
- le retour : la restauration en 5,5 s, puis 65,6 s chez Neon (l'import, le registre, les empreintes, les lignes comparées) ;
- la surveillance : l'export part bien juste après le dégel sur l'option B (16,6 s après), un mensuel et un quotidien.

**La durée du gel**, pour cette petite base : environ 3 minutes du gel au dégel pour l'aller, une minute et demie pour le retour, plus les gestes de Julien. La part fixe domine : deux démarrages de service, 52 s entre eux, une vérification de 80 s pour 48 lignes.

À la fin : le journal de la cellule a les sept étapes, de `migrer` à « revenue sur Neon, gel à lever » ; aucune alerte. La recopie de la lignée 1 reste dans le seau du banc (6 fichiers, 571 422 octets), puis la porte la supprime après 192 heures. La cellule `megga-estates` est gelée, sans conteneur (`wrangler containers instances`) ; son objet garde l'adresse de la branche, avec le mot de passe propre à la branche. Sur la branche, le droit d'écriture est rendu (`lire` : `lecture_seule: false`).

**Le retrait du droit, rejoué avec des sessions ouvertes.** Dans le scénario, le gel avait déjà arrêté le conteneur : le retrait n'avait sans doute aucune session à fermer, et `pg_terminate_backend` n'était donc pas prouvé. Le scénario ne gardait pas ce nombre ; il le garde désormais. Rejoué avec l'outil de Julien (`droits_neon.py … retirer`, puis `rendre`), la cellule gelée, et deux sessions du rôle ouvertes sur la base : une directe, une par le regroupement de Neon (un hôte en « -pooler »). Chaque session est éprouvée par une écriture sans effet (une table temporaire, annulée) :
- `retirer`, en 3,3 s : **2 sessions fermées**, donc `pg_terminate_backend` est permis chez Neon ; la base en lecture seule pour une session neuve, aucune autre session ;
- la session directe : coupée (« AdminShutdown ») ;
- **la session par le regroupement écrit encore**, et **une session neuve par le regroupement écrit aussi** ;
- `rendre`, en 8,6 s : une session neuve écrit de nouveau.

La cause, mesurée par un second retrait (le droit rendu juste après) : une session neuve directe lit `default_transaction_read_only = on`, de source `database` ; une session neuve par le regroupement lit `off`, de source `session`, avec le même rôle et le même réglage de la base. Le regroupement de Neon repose donc lui-même la valeur dans chaque session, par-dessus celle de la base. Estimé : PgBouncer repose les paramètres que Postgres annonce aux clients, et `default_transaction_read_only` en fait partie depuis Postgres 14.

**La barrière de l'ADR-018 ne tient donc que les connexions directes**, et le service « migration » ne voit pas la différence : il vérifie la lecture seule par une session directe. La chaîne des empreintes reste la garantie : une écriture par le regroupement pendant une migration ferait échouer la vérification, sans bascule. On perdrait le créneau, jamais une donnée. `scripts/secrets_client.sh` pose l'adresse directe (`DATABASE_URL_UNPOOLED`) ; je n'ai pas vérifié celle des cellules de production (question 18). Je n'ai construit aucune autre parade. **Julien a décidé le 29.11.2026 que la chaîne des empreintes suffit** (question 18) : la cellule doit seulement avoir l'adresse directe (déroulé 11, étape 1).

## 3. Estimé et à vérifier

- **Estimé** : la durée du gel d'une bascule pour une base comme celle de Four Seasons Properties. Mesuré sur le banc pour une petite base (48 lignes) : environ 3 minutes du gel au dégel, surtout une part fixe (2.5). La copie et l'import du retour croissent avec la base (en phase 2, l'import dans une branche Neon prenait 35 à 47 s pour 35 lignes, depuis ce poste). Sans doute sous les 10 minutes visées (6.1) ; à mesurer à la répétition de Four Seasons Properties.
- **Tenu sur la branche du banc** (2.5) : chez Neon, `ALTER DATABASE … SET default_transaction_read_only` passe pour le propriétaire, et une session neuve directe trouve la base en lecture seule (`droits_neon.py lire`, `retirer`, `rendre`) ; fermer les autres sessions du rôle (`pg_terminate_backend`) est permis ; la session de lecture en `-c default_transaction_read_only=on` passe par le point d'accès direct ; sur la branche, le rôle de `.env.local` est celui de la cellule (la branche copie les rôles).
- **Non tenu** (2.5) : une session par le regroupement de Neon n'est pas tenue par la lecture seule de la base (question 18).
- **Tenu sur la plateforme** (2.5) : le service « migration », avec un bail en lecture seule à travers l'interception pour la vérification et le retour, et la version 3 annoncée à chaque démarrage. **Non essayé sur la plateforme** : le service muet et le refus d'une amorce d'avant (aucune ancienne image servie pendant l'essai) ; un effacement pendant la migration (le scénario n'en fait pas ; essayé en local, 2.1).
- **À vérifier** : le rôle et l'adresse de chaque cellule de production (le rôle de `.env.local` ? l'adresse directe ? question 18).
- **Mesuré** (2.5, les journaux de l'objet) : la vérification passe 5,5 s à restaurer et 75 s chez Neon (1,4 s en tout en local) ; le retour, 5,5 s et 66 s. **Estimé** : chez Neon, ce sont surtout les lignes comparées dans les 43 tables, vides comprises (la copie, seulement dans celles qui ont des lignes), chacune par une connexion neuve (aucun pool pour une session en lecture seule, R37), depuis un conteneur dont la distance à Francfort est inconnue. La plateforme ne garde pas les journaux des conteneurs : la part des empreintes et celle des lignes comparées restent à mesurer. Aucune optimisation sans ce détail.
- **À vérifier** : les 52 s avant le second service d'une même migration, quand les autres démarrent en 2,6 à 4,1 s (la plateforme attend peut-être la fin du conteneur précédent).
- **À vérifier** : la durée d'une copie à 1 Go (estimé d'après la phase 2 : quelques minutes ; le délai du service est de deux heures).
- **Hypothèse** : Julien est présent pendant une bascule (il retire le droit d'écriture) ; le gel dure jusqu'à son dégel (R39).

## 4. Les critères de sortie (plan, section 7)

| Critère | État |
|---|---|
| Le retour arrière joué sur le canari | **non tenu** : le canari n'existe pas (question 9 ; il attend la phase 3 déployée). **Joué en local** de bout en bout, suppressions comprises (2.1), **et sur le banc**, depuis la branche Neon gardée, sans effacement (2.5). |
| Tous les clients sur l'option B | **non tenu** : aucune bascule ; le canari, puis `megga-estates`, puis Four Seasons Properties après sa répétition et sur l'accord de Julien. |
| 0 écart de réconciliation | **tenu en local** (2.1, deux tailles de base) **et sur le banc** (2.5 : la copie, la vérification, le retour) ; à tenir pour chaque client, par son compte rendu de réconciliation (`scripts/suivre_migration.py`). |
| 14 jours sans incident | **non tenu** : rien n'est basculé. |

Les livrables : la route de migration et le service `migration` (**faits**, essayés en local et sur le banc) ; le canari (**décrit**, deroules.md, 11 ; pas créé : Julien) ; un compte rendu de réconciliation par client (**l'outil fait** ; aucun client migré).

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
- **La contradiction** : la migration n'a tourné sur la plateforme que pour une petite base (2.5) : la part qui croît avec la base n'y est pas mesurée à la taille de Four Seasons Properties.

### 5.5 Ce que l'essai sur le banc a trouvé

| N° | Constat | Traitement |
|---|---|---|
| 1 | **Important.** Une connexion par le regroupement de Neon écrit encore après le retrait du droit : la barrière de l'ADR-018 ne tient que les connexions directes, et le service ne le voit pas (2.5) | **écrit**, sans autre parade (ADR-018, R38, question 18) : Julien a décidé que la chaîne des empreintes suffit ; l'adresse directe de la cellule vérifiée au déroulé 11, étape 1 |
| 2 | Le scénario et le journal de pilotage étaient refusés par Cloudflare : le user-agent de urllib par défaut (403, erreur 1010) | **corrigé** : un user-agent nommé ; l'essai du journal le vérifie, rouge sur `236dfa5` |
| 3 | Une base qui n'a jamais démarré sur la nouvelle image ne garde aucun propriétaire : `droits_neon.py lire` la refuse, comme toutes les bases de production aujourd'hui | **écrit** au déroulé 11, étape 1 : l'outil ne sert qu'après ce premier démarrage |
| 4 | Le scénario retire le droit après le gel : aucune session à fermer, donc `pg_terminate_backend` non prouvé | **rejoué** avec deux sessions ouvertes (2.5) ; le scénario garde désormais le nombre de sessions fermées |
| 5 | Sur la plateforme, la vérification prend 80 s (1,4 s en local), et 52 s séparent les deux services | **mesuré en partie** par les journaux de l'objet (2.5) : 75 s de la vérification se passent chez Neon ; le reste **à vérifier** (section 3) |

**Ce que j'ai cherché contre l'essai lui-même.**
- **Le mode de défaillance** : aucune ancienne image n'a été servie pendant l'essai ; le refus d'une amorce d'avant et l'arrêt d'un service muet n'ont pas tourné sur la plateforme.
- **Le coût caché** : l'objet de la cellule `megga-estates` du banc garde l'adresse de la branche ; le seau du banc garde 192 heures une recopie de données réelles (une copie de la base de `megga-estates`).
- **La contradiction** : le scénario fait la mesure que je voulais prouver (le retrait du droit) dans le cas où il n'y a rien à fermer ; il a fallu le rejouer à part pour voir la faille du regroupement.

### 5.6 La relecture des phases 1 à 3 par Mythos, et ses corrections (29.11.2026)

Demandée par Julien avant toute fusion. Quatre relectures indépendantes du code à la pointe de la phase 3, par axes (l'objet ; la réserve et les exports ; l'amorce et les sauvegardes ; le stockage), puis les constats graves et importants relus dans le code. Le rapport : [relecture-phases-1-3.md](relecture-phases-1-3.md) : 1 grave, 8 importants, 20 mineurs. Sur l'accord de Julien, le grave et les importants sont corrigés ici, chacun avec un essai rouge sur `80f8a5d` (prouvé dans une copie) ; les corrections relues comme du code neuf.

| N° | Constat | Correction | Essai (rouge avant) |
|---|---|---|---|
| G1 | **Grave.** Litestream mort seul, le noyau lui survit et sert sans recopie : des tours acquittés perdus au redémarrage, sans erreur | `noyau/amorce.py` : Litestream dans son propre groupe de processus, que le noyau hérite ; un fil attend sa fin ; s'il reste quelqu'un dans le groupe, SIGTERM, SIGKILL après 5 s, et l'amorce sort en échec (`litestream_mort` au journal). L'arrêt normal est inchangé | `test_litestream_mort_seul_le_noyau_ne_sert_plus`, avec le vrai Litestream (avant : l'amorce ne sort pas en 15 s) |
| I1 | Un SIGTERM entre la restauration et le service était perdu | `servir` relit l'événement de `principal` une fois son relais posé ; `etat_reserve` regarde l'arrêt pendant son attente | deux essais de `tests/test_amorce.py` |
| I2 | Un gel revenu pendant le rejeu des webhooks du gel perdait ceux gardés pendant ce rejeu | `porte/src/agent.js` : le nombre gardé relu à chaque tour, les compteurs jamais remis à zéro, le rejeu arrêté dès que le gel revient | `gel.test.js` |
| I3 | Un webhook du gel toujours refusé bloquait tous les autres | un refus définitif du noyau (4xx, sauf 408 et 429) : retiré, avec une alerte à acquitter, et le rejeu continue ; une erreur passagère : réessayé en tête cinq alarmes, puis retiré de même, la liste ordinaire rejouée pendant ce temps ; un conteneur muet : rien n'est retiré. Un webhook jeté à 24 heures lève aussi une alerte | deux essais de `gel.test.js` |
| I4 | Aucune borne haute pour les témoins des niveaux 1 à 9 | `porte/src/recopie.js` : à tout niveau, un TXID au-dessus du témoin de niveau 0 plus la fenêtre est refusé, avec l'alerte `recopie_temoin` | `reserve.test.js`, `restauration.test.js` |
| I5 | `/_effacements` rendait la clé du registre à chaque appel | le registre n'est remis qu'une fois par bail, enregistré avant de répondre ; un second appel : 403 et l'alerte `recopie_effacements` (l'amorce ne l'appelle qu'une fois par démarrage : vérifié) | `restauration.test.js` |
| I6 | Les corps des exports lus avant le bail et les plafonds, hors du budget de mémoire | `porte/src/exports.js` : l'annonce, le budget de 48 Mio partagé avec la réserve, le bail et les plafonds, puis le corps lu en flux | deux essais de `exports.test.js` |
| I7 | Des valeurs que SQLite accepte et que Postgres refuse bloquaient l'export, les empreintes ou le retour arrière | `noyau/stockage.py` : une seule règle (`assainir`) : le caractère NUL retiré, un substitut Unicode seul en U+FFFD, NaN et l'infini d'un JSON en null ; l'export reste fidèle et ne lève plus ; l'import l'applique et compte par table ; les empreintes et la comparaison ligne à ligne se font sur cette forme ; `Fil.noter` l'applique à l'écriture | `tests/test_portabilite.py` (les deux moteurs, un aller et retour), `tests/test_migration.py` |
| I8 | L'import insérait dans l'ordre des tables de la source | l'import insère dans l'ordre des clés étrangères de la cible (les tables arrivées trop tôt gardées en mémoire, 64 Mio au plus) | `tests/test_portabilite.py`, vers Postgres |

**Trouvé en corrigeant** : les alertes `recopie_temoin`, `recopie_plafond` et `exports_plafond` étaient notées sous un nom doublé (`recopie_recopie_…`), hors de la liste à acquitter : un `/sante` sain les levait. Corrigé avec I4.

**Les compromis, écrits** :
- I7 : deux valeurs qui ne diffèrent que par ces caractères ont la même empreinte ; une clé primaire qui en porte un peut changer à l'import, et l'écart est alors signalé. Seul `Fil.noter` assainit à l'écriture ; les autres textes venus d'un tiers le sont à l'import.
- I3 : le corps d'un webhook retiré n'est pas gardé, seule l'alerte reste.
- I6 : un corps qui dément son annonce compte dans les exports du jour ; `noyau/sauvegarde.py` ne réessaie pas sur un 503 (l'export repart 30 minutes plus tard).
- I5 : sous un bail où l'amorce n'appelle jamais la route (la vérification), le premier appel reste ouvert à qui aurait le secret.

**Sur le banc, sous Linux** (redéployé le 29.11.2026 sur l'accord de Julien, « Oui, redéploie » : le code de `fc85de4`, version `981c5a78`, image `sha256:f4f1b126dd2c…` ; quatre démarrages témoins sur la nouvelle image, de 13 h 23 à 13 h 26 UTC). Le banc démarre l'image de production par un petit programme qui lance un tueur de Litestream, puis devient l'amorce (`os.execv`) : l'amorce reste le premier processus du conteneur, comme en production (`banc/conteneur/tuer_litestream.py`, l'option `tuer_litestream_s` de `banc/src/phase1.js`). Commande : `.venv/bin/python -I banc/scenario_relecture.py <banc> <fichier du jeton> <suffixe> <sortie> [g1,g1_delai,i4]`. Résultat : [mesures/banc-relecture-2026-11-29.json](mesures/banc-relecture-2026-11-29.json).

- **G1, confirmé.** Litestream tué (SIGKILL) pendant le service, deux fois :
  - `p4-g1b`, la mesure du délai (aucun tour autour du coup, l'état relevé toutes les 0,5 s) : **le conteneur s'arrête de lui-même 0,74 s après le coup** (encore servant à 0,1 s) ; une relance 1 s après rend la main en 20,8 s (restauration comprise) ; 21 messages dans la base, les 20 acquittés avant le coup et celui de la relance : **aucun perdu** ;
  - `p4-g1a`, des tours pendant le coup : aucun tour acquitté après le coup (celui qui était en route a échoué) ; le conteneur arrêté de lui-même ; puis la première relance, 41 s après le coup, n'a démarré **aucun conteneur en 140 s** (aucun appel `/_etat` dans les journaux de l'objet : la plateforme, pas l'amorce ; le tour rend 500, alerte `demarrage`), comme le premier démarrage après la panne brutale de la phase 3 (phase-3.md, 2.5) ; une relance 11 minutes plus tard rend la main en 16 s, avec les 18 messages acquittés avant le coup : **aucun perdu**.
  - Avant la correction, le noyau aurait continué de servir, sans recopie. Ce qui change : la cellule est hors service jusqu'au redémarrage suivant (de 21 s à plus de 2 minutes sur la plateforme ; la veille de la porte relance d'elle-même en production), au lieu d'une perte silencieuse.
  - L'arrêt doux reste un arrêt doux : `p4-g1a` gelée ensuite, `doux: true` en 0,5 s.
- **I4, confirmé** (`p4-i4a`) : 6 minutes et demie d'écriture continue, 218 tours, tous acquittés (0,61 TXID par seconde) ; 195 fichiers de niveau 0, 13 compactages de niveau 1, 1 de niveau 2, l'instantané du démarrage ; relevé toutes les 2 s, le plus haut fichier de chaque niveau par rapport au témoin de niveau 0 : niveau 1 à 0, niveau 2 à 20 en dessous, l'instantané à 3 en dessous, **jamais au-dessus** (la borne : 100) ; aucune alerte `recopie_temoin`. Non joué : l'instantané quotidien pris pendant un retard de recopie (il ne vient que toutes les 24 heures).

À la fin, les cellules du banc sont gelées, sans conteneur (`wrangler containers instances`).

**Les mineurs** : traités ensuite (5.7). La PR 256 seule porte deux défauts déjà corrigés ici : elle ne se déploie pas sans la 258 (les deux sont dans `main` depuis le 29.11.2026).

Suites après les corrections, les deux lots réunis : SQLite avec Litestream 772 réussis, 24 sautés (765 et 22 avant) ; Postgres local avec Litestream 859 réussis, 4 sautés (848 et 4) ; la porte 178 réussis (170).

### 5.7 Les mineurs de la même relecture, et leurs corrections (29.11.2026)

Sur l'accord de Julien (« Les mineurs d'abord »), avant de confirmer G1 et I4 sur le banc. En deux lots (la porte ; le noyau), chaque correction avec un essai rouge sur le code d'avant (`8bf2205`), prouvé dans une copie ; les gardes qui n'avaient pas d'essai, prouvées par mutation (la garde retirée, l'essai échoue). Une consigne : un mineur dont la correction pourrait refuser une opération légitime est laissé et écrit, plutôt qu'une régression.

**La porte**

| Constat | Correction |
|---|---|
| Une fin d'envoi en plusieurs parties pouvait écraser un fichier LTX déjà accepté | tant qu'une fin d'envoi est en cours sur une clé, toute autre écriture de cette clé reçoit 503 (`MEGGA-CONCURRENT`), et inversement ; la même fin rejouée passe ; deux envois simples se croisent toujours (la création seule de R2) |
| L'horodatage d'un fichier de Litestream accepté même antidaté | **laissé** : Litestream date un compactage de son dernier fichier source, donc légitimement dans le passé, sans limite après un long arrêt ; aucune borne n'est sûre (R43) |
| L'ouverture d'un envoi en plusieurs parties n'était pas comptée | déclarée à l'objet : le bail vérifié, comptée dans le débit des écritures |
| Le plafond de taille d'un export seulement journalisé ; le conteneur choisissait le genre (« mensuel », un an sous verrou) | chaque partie rend un reçu scellé (son ETag et sa taille) : à la fin, une somme au-delà de 4 Gio est refusée (413) et l'envoi abandonné ; l'entrée n'ouvre qu'un export du genre que l'objet a demandé (`exporter`), une fois par demande |
| Une lignée en préparation fermée par une attente expirée n'était jamais supprimée de R2 | abandonnée tout de suite, donc supprimée après 192 heures comme les autres |
| L'heure de lancement d'un service (restauration, migration) était celle du début de l'alarme | l'heure réelle du lancement |
| Quatorze gardes de sécurité sans essai (l'objet, la réserve, les exports) | un essai chacune, rouge quand la garde est retirée |
| Six titres d'essais qui disaient plus que l'essai | les essais prouvent leur titre |

**Le noyau**

| Constat | Correction |
|---|---|
| Un octet hors UTF-8 dans les journaux relayés tuait l'amorce | la sortie des sous-processus se lit sans jamais lever (un octet illisible devient U+FFFD), aux six lectures de l'amorce |
| Un service inconnu était servi comme le service normal | refusé avant tout effacement local (seuls `normal`, `restauration`, `migration`, ou aucun) |
| `megga_vus` gardait l'identifiant des messages d'une personne effacée, qui porte son numéro | à l'effacement et au rejeu, ses identifiants sont voilés (leur SHA-256) : son numéro n'y est plus, et un webhook renvoyé par Meta reste reconnu comme un doublon ; ce qui a passé ses trois jours part à l'effacement et après le rejeu. Le rejeu ne dépend jamais de l'heure (la migration compare deux rejeux) |
| Un réel d'au moins 1e16 dans un JSON : deux empreintes pour deux bases égales après un passage par Postgres | un réel entier vaut l'entier de son écriture la plus courte (celui que JSONB garde) ; un entier reste exact ; la comparaison ligne à ligne suit |
| Une donnée qui ressemblait aux marques de l'export ou des empreintes | enveloppée (la marque `tel` à l'export, `$e` dans l'empreinte) : elle fait l'aller et retour telle quelle ; les autres valeurs sortent comme avant |
| `journal_mode=WAL` posé avant `busy_timeout` | `busy_timeout` en premier |
| Au format 1, l'import ignorait le propriétaire de la cible | la garde de la cible vaut pour tous les formats |
| La migration des tables sans `lock_timeout` sous Postgres | 30 s ; au-delà, rien n'est changé, le démarrage échoue, et la migration se rejoue au démarrage suivant |
| `Questions.repondre` lisait hors de la transaction | lecture et écriture dans la même `ecriture`, la ligne verrouillée |
| Un autre propriétaire dans la base n'arrêtait pas le démarrage | le noyau refuse de démarrer |
| Trois essais qui ne prouvaient pas leur titre | ils le prouvent (dont le registre rejoué par le service de restauration lui-même) |

**Ce qui change en production, à savoir avant « Fusionne et déploie »**
- Le premier démarrage de chaque cellule sur la nouvelle image pose son propriétaire dans sa base Neon. Une cellule dont la base garde déjà un autre propriétaire **ne démarre plus** (avant : une erreur au journal, et elle servait). Deux cellules qui partageraient une base, un client renommé ou une base copiée d'un autre client pour un essai : à vérifier avant le déploiement. **Vérifié le 29.11.2026**, sur l'accord de Julien : l'annuaire compte trois cellules (lu en lecture seule : les identifiants et l'état actif). `four-seasons-properties` et `megga-estates`, actives, ont chacune leur base (`four_seasons_properties`, `megga_estates`) : confirmé par Julien, car l'objet ne rend jamais l'adresse, et cohérent avec les mesures de la phase 0. `essai-megga` (`neondb`) est inactive : son conteneur ne démarre que par `environnement()`, qui exige une cellule active, et `/admin/redemarrer` la saute ; seule une nouvelle mise en service de sa configuration la réactiverait.
- Une migration des tables qui n'obtient pas un verrou en 30 s fait échouer le démarrage ; il se rejoue au suivant (avant : elle attendait, et toutes les requêtes derrière elle).
- L'atelier (phase 5) n'a pas encore de demande d'export : sur l'option B, ses exports seraient refusés ; à faire avec sa phase.
- Un export à cheval sur un redémarrage de l'objet échoue une fois et repart 30 minutes plus tard (la demande est gardée en mémoire).
- **Annoncé à Julien le 29.11.2026** pour Four Seasons Properties et `megga-estates`, restés sur Neon, puis corrigé le même jour après une relecture :
  - leur conteneur ne dort jamais (R23) : il ne prend la nouvelle image qu'à un redémarrage. Juste après le déploiement, `scripts/apres_deploiement.sh` lui fait finir ses tours (120 s au plus), puis l'arrête (60 s au plus) ; la veille ou le message suivant le relance. Un démarrage peut encore recevoir l'ancienne image un moment (plan, 1.3) ; sans le script, elle reste jusqu'à un redémarrage par la plateforme. Démenti par le déploiement lui-même (5.12) : la plateforme a remplacé leurs conteneurs, sans l'arrêt doux (R45) ;
  - dans leur base Neon, la nouvelle image joue la migration 3, ajoute la colonne `reserve_le` à `megga_rappels` (au premier usage de la table) et pose la ligne du propriétaire ;
  - le démarrage à froid prend d'une dizaine de secondes à deux minutes, parfois plus ; les webhooks sont gardés, puis rejoués ; les appels par API attendent le conteneur, ou échouent ;
  - les correctifs d'Alix (PR 223) ne partaient pas avec : ils étaient en production depuis le 26.11 (5.12) ;
  - le retour se fait par l'image du 26.11 (5.12), qui accepte une base à la version 3 et ignore la colonne et la ligne.

  Son accord (« D'accord ») portait sur une première version, qui se trompait sur le moment et oubliait la colonne ; **confirmé par Julien sur celle-ci le 29.11.2026** (« Je confirme »). Le déploiement a suivi, sur son ordre exprès (5.12).

**Laissé, et écrit** : la date des fichiers de Litestream (R43) ; l'identifiant d'un message de Meta d'une autre forme n'est pas reconnu (un format que Meta ne décrit pas) : il reste ses trois jours ; seul `Fil.noter` assainit à l'écriture (I7) ; `_completer` (les colonnes ajoutées) n'a pas le `lock_timeout` ; une écriture rejouée reconnue identique n'avance pas le témoin (rattrapé au fichier suivant).

Suites, les deux lots réunis : SQLite avec Litestream 790 réussis, 27 sautés (772 et 24 avant) ; Postgres local avec Litestream 889 réussis, 4 sautés (859 et 4) ; la porte 203 réussis (178).

### 5.8 La relecture de la phase 4 par Mythos, et ses corrections (29.11.2026)

Demandée par Julien avant toute fusion : le code propre à la phase 4, jamais relu par Mythos, et les corrections des 5.6 et 5.7 relues comme du code neuf. Six relectures indépendantes, par axes. Le rapport : [relecture-phase-4.md](relecture-phase-4.md) : aucun grave, 4 importants, 22 mineurs. Sur l'accord de Julien (« Les 4 importants »), les importants sont corrigés ici. I1 à I3 ont chacun un essai rouge sur `cb4fd023`, prouvé dans une copie. Pour I4, le code était juste : chaque essai est prouvé par mutation (la garde retirée dans la copie de `cb4fd023`, l'essai échoue ; sans mutation, il y est vert).

| N° | Constat | Correction | Essai (rouge avant) |
|---|---|---|---|
| I1 | La correction de G1 laissait 5 s : le noyau, arrêté par SIGTERM après la mort de Litestream, finissait un tour en route, acquitté puis perdu | `noyau/amorce.py` : SIGKILL au groupe dès la mort de Litestream, plus de délai de grâce (rien de ce que le noyau écrirait n'irait dans la recopie) | `test_litestream_mort_pendant_un_tour_le_tour_n_est_pas_acquitte`, avec le vrai Litestream (avant : le tour rend 200, puis manque après la relance) |
| I2 | Une table pleine hors des tables portables (un autre préfixe, un autre schéma) restait chez Neon, la bascule « sans aucun écart » | `noyau/migration.py` : `tables_laissees` liste toutes les tables de la base hors des catalogues et des extensions ; une table qui a des lignes fait refuser la copie, avec leur nombre et les premiers noms (la raison est bornée à 200 caractères : un à trois noms) ; une table vide est nommée au résumé (`laissees`) | `test_la_copie_refuse_une_table_pleine_qu_elle_laisserait_chez_neon` (avant : « DID NOT RAISE ») |
| I3 | Un gel qui n'avait pas rendu la main (un démarrage ou un arrêt doux en cours) arrêtait le service « migration » lancé entre-temps, ou le détruisait après 60 s ; de même pour le service « restauration » depuis la phase 3 | `porte/src/agent.js` : `geler` relit l'état après son attente et ne touche pas au service d'une migration ou d'une restauration ouverte entre-temps ; l'alarme attend un arrêt doux en cours avant de lancer un service | deux essais de `migration.test.js`, un de `restauration.test.js` |
| I4 | Ce qui décide de la bascule n'avait pas d'essai rouge | des essais : le champ `ecarts` de la vérification, du retour et du relais de l'amorce ; la copie refusée quand elle diffère de Neon (par les empreintes, puis par les lignes au hasard) ; le bout en bout retouche la base laissée par la copie et exige la restauration au journal ; l'adresse Neon jamais remise à Litestream ni au rejeu ; les refus d'une demande de migration par l'amorce ; le registre rejoué au retour ; le retour refusé pendant une restauration ou une migration ; une copie jamais dans une lignée déjà écrite ; les envois en plusieurs parties refusés en lecture seule ; aucun autre secret pour le service | 21 mutations, toutes rouges |

**Ce que la correction de I2 change** : une base Neon qui porte une table pleine hors de la copie ne se migre plus ; la raison dit combien et nomme les premières (toutes : `tables_laissees` en session de lecture), et Julien décide (la vider, la copier à part, ou l'ajouter aux tables portables) avant une nouvelle migration. La lecture des tables se fait dans la session en lecture seule ; une table que le rôle ne peut pas lire fait refuser la copie (une erreur, sans nom d'adresse).

**La relecture de cette ronde de corrections**, comme du code neuf (la leçon de la phase 3), sur Opus 5.5 à la demande de Julien, par une relecture indépendante : aucun grave ni important ; I1 à I3 tiennent (l'arrêt doux rejoué six fois avec le vrai Litestream, jamais pris pour une mort ; pas d'interblocage dans l'objet ; les noms de tables hostiles cités). Six mineurs :
- deux essais prouvaient moins que ce texte : la garde de l'adresse Neon n'était essayée que sur ses fonctions, pas à leur emploi (Litestream lancé avec `dict(os.environ)` : tout vert) ; la moitié « restauration » de la relecture de `geler` n'avait pas d'essai. **Corrigés** : un essai chacun, rouge quand la garde est retirée (trois mutations) ;
- ce texte promettait « jusqu'à cinq » noms de tables, et R42 mêlait le passage du banc (l'ancien arrêt) et le nouveau SIGKILL, joué sur le poste seulement. **Corrigés** ;
- **laissés, écrits** : une table que le rôle ne peut pas lire fait refuser la copie sans être nommée (« InsufficientPrivilege » ; chez Neon, le rôle tient `pg_read_all_data`) ; `tables_laissees` refuse une partition au nom non portable d'une table portable, et ne voit ni une vue matérialisée ni une table étrangère (un refus bruyant d'un côté, des données hors de la base de l'autre) ; un projet Neon avec Neon Auth (`neon_auth`) serait peut-être refusé (soupçon, à voir au canari) ; un dégel pendant l'attente d'un gel n'empêche pas l'arrêt du service (déjà vrai avant, sans perte : le prochain appel le relance).

**Ce qui reste, écrit** : R42 garde ce que tout arrêt brutal perd (les tours acquittés dans la seconde d'avant la mort de Litestream, pas encore recopiés : le RPO de 2.2). Les 22 mineurs de la relecture restent, en attente d'une décision.

Suites après les corrections : SQLite avec Litestream 801 réussis, 30 sautés (790 et 27 avant ; les trois de plus demandent Postgres) ; Postgres local avec Litestream 903 réussis, 4 sautés (889 et 4) ; la porte 208 réussis (203). Après la relecture de cette ronde : `tests/test_amorce.py`, avec le vrai Litestream, 38 réussis ; la porte 209 réussis.

### 5.9 Six mineurs de la relecture, corrigés avant tout déploiement (29.11.2026)

Sur l'accord de Julien (« fais ce qu'il y a à faire dans la suite logique »), les mineurs de [relecture-phase-4.md](relecture-phase-4.md) qui peuvent coûter quelque chose en production. Chacun a un essai rouge sur `f343f8ae`, prouvé dans une copie ; les parties qu'une première assertion masquait, par mutation.

| Constat | Correction | Essai |
|---|---|---|
| Un refus du noyau commun à tous les webhooks gardés (404 sans numéro, 401) les retirait tous en une alarme, corps compris | un webhook refusé n'est retiré que si le noyau en accepte un autre dans le même rejeu (le refus lui est propre) ; après 10 refus de suite dans une liste, le rejeu de cette liste s'arrête, rien n'est retiré, une alerte le dit ; la liste ordinaire a sa propre suite ; et un webhook signé avec un ancien secret de Meta (une rotation pendant un gel) est retiré sans être envoyé, la porte revérifiant sa signature avec le secret du moment | quatre essais de `gel.test.js` |
| La surveillance de 24 heures se comptait depuis la bascule : un dégel tardif ne lançait aucun export | elle s'ouvre au premier dégel après la bascule (`a_venir` avant) ; un second dégel ne la relance pas | `migration.test.js` |
| Un lancement raté après `start()` laissait le conteneur allumé, avec l'adresse Neon et un bail valide | arrêté, son bail retiré (migration et restauration) ; `/_etat` refuse un bail « migration » hors d'une migration | `migration.test.js`, `restauration.test.js` |
| Une adresse mal encodée faisait sortir la fin du mot de passe et l'hôte dans la raison d'un refus | l'adresse est lue tout de suite, une erreur devient « adresse illisible », dans le service et dans `droits_neon.py` | `test_migration.py` |
| Le retour arrière écrasait une base Neon qui ne garde aucun propriétaire (R40 disait plus que le code) | le retour exige que la base garde ce client pour propriétaire | `test_migration.py` |

**La relecture de cette ronde**, comme du code neuf, par une relecture indépendante : un **important**, dans la première version de la règle des webhooks. Elle s'arrêtait au onzième refus pour les deux listes ensemble. Après une rotation du secret de Meta pendant un gel, avec au moins 11 webhooks signés avec l'ancien secret, le rejeu se bloquait pour toujours sur eux : les suivants n'étaient jamais rejoués, et la liste ordinaire partait à 24 heures (prouvé par le relecteur). **Corrigé avant tout commit** : la signature revérifiée par la porte (un webhook signé avec l'ancien secret est retiré sans aller au noyau), et une suite de refus par liste. Aussi corrigés : le début du rejeu du gel pouvait rester sur un webhook déjà retiré (le compte des webhooks gardés gonflé) ; six gardes sans essai ; des textes. **Laissé, écrit** : un retour arrière raté avant le premier dégel remplace l'état de la bascule, et la surveillance ne s'ouvre pas au dégel qui suit (rare : un oubli de `droits_neon.py rendre`) ; si un gel revient pendant un rejeu, la porte peut lever une alerte « cause commune » de trop.

**Le compromis, écrit** : un webhook signé avec un ancien secret de Meta est retiré, corps compris : il ne passerait plus jamais (ni à la porte ni au noyau) tant que ce secret n'est pas remis, et le remettre ferait refuser les webhooks de tous les clients. L'alerte dit combien.

Suites : SQLite avec Litestream 802 réussis, 32 sautés ; Postgres local avec Litestream 906 réussis, 4 sautés ; la porte 215 réussis.

### 5.10 Sur le banc : I1 confirmé sous Linux, et une perte sous charge (29.11.2026)

Le banc redéployé (dans la suite logique, sur l'accord de Julien) avec le code de `0e8fc14d` : version `6db7ac77`, image `sha256:23d38a1fbd80…`, servie dès 16 h 02 UTC (la configuration de l'application vérifiée avant l'essai). Le scénario `tours_en_route` (`banc/scenario_relecture.py`) : le faux Claude répond en 4 s, un tour part toutes les 0,5 s (dix personnes), et Litestream est tué 40 s après son départ ; puis la cellule relancée, un tour par personne fait compter au faux Claude les messages de son historique. Trois passages, trois cellules neuves (`p4-i1a` à `c`), sans donnée réelle. Résultat : [mesures/banc-i1-2026-11-29.json](mesures/banc-i1-2026-11-29.json).

| Passage | Tours en route au coup | Acquittés parmi eux | Acquittés perdus | Ce que sont les perdus |
|---|---|---|---|---|
| a | 8 | 0 | 4 | (le détail n'était pas gardé) |
| b | 8 | 1, fini 0,01 s après le signal du tueur (le signal part avant le coup) | 18 | tous les tours acquittés dans les 10 dernières secondes avant le coup, aucun avant |
| c | 7 | 0 | 7 | le dernier tour de chaque personne, tous acquittés dans les 3,5 dernières secondes |

- **I1, confirmé** : aucun tour en route n'est acquitté après la mort de Litestream (22 tours en route en trois passages, tous en 500). Avant la correction, ceux qui finissaient dans les 5 s étaient acquittés puis perdus.
- **Une perte nouvelle, sous charge.** Ce qui est perdu, ce sont les tours acquittés **avant** le coup que Litestream n'avait pas encore recopiés : la perte d'un arrêt brutal (R1), mais bien plus grande que le RPO d'environ 1 s de 2.2. Le relevé du passage c le montre : sous une charge soutenue d'environ 2,3 TXID par seconde (deux tours par seconde, dix conversations), le retard de la recopie grandit sans cesse, de 3 à 12 TXID en 27 s. Litestream ne suit pas ce débit à travers la réserve.
- **Le SLI ne le voit pas.** L'écart de recopie en secondes (ADR-016, `noyau/base_locale.py`, `ecart`) mesure le temps depuis la dernière recopie réussie, pas l'âge de la plus vieille écriture pas encore recopiée, comme le dit pourtant son commentaire. Litestream réussit une recopie chaque seconde tout en prenant du retard : l'écart est resté entre 0,1 et 2,8 s pendant que le retard grandissait, et l'alerte `base_ecart` (au-delà de 10 s) ne serait jamais partie. L'écart en TXID, lui, le montre. R44, question 19.
- **Ce que vaut cette charge** : bien au-delà d'un client d'aujourd'hui (quelques tours par minute) ; un envoi groupé suivi de réponses en masse s'en approcherait. Sous la charge légère de la phase 0, la perte mesurée allait de 0,25 à 1,07 s.
- **La reprise** : après le coup, la plateforme a relancé un conteneur en quelques secondes au passage a, en environ 2 minutes au passage b (le premier tour de relance en échec après 114 s, comme en 5.6).

Les cellules `p4-i1a` à `c` sont gelées, sans conteneur ; leurs recopies restent dans le seau du banc (des messages fabriqués), supprimées 192 heures après leur abandon.

### 5.11 L'écart de recopie corrigé (29.11.2026)

Sur l'accord de Julien (« Oui, corrige-le »), le SLI de l'ADR-016 dit désormais ce que son commentaire promettait : l'âge de la plus vieille écriture pas encore recopiée.

- **La mesure** (`noyau/base_locale.py`) : Litestream donne un TXID par recopie locale du WAL (chaque seconde, et à chaque `POST /sync`). Le noyau note l'heure où chaque TXID local apparaît : chaque seconde par `GET /txid` (une lecture de la socket de contrôle, qui ne force aucune recopie ; vérifié avec le vrai binaire), et à chaque relevé. L'écart en secondes est le plus grand de l'âge du premier TXID pas encore recopié et du temps depuis la dernière recopie réussie (l'ancienne mesure, gardée : sans retard, rien ne change). Une borne basse, à environ deux secondes près.
- **L'essai** (`tests/test_amorce.py`, le vrai Litestream) : le régime du banc sur le poste, la réserve retenant chaque écriture 0,4 s et des recopies locales forcées toutes les 0,3 s. Mesuré avant la correction : 29 à 32 TXID en retard pour un écart de 0,3 à 2,5 s ; après : 38 à 39 TXID pour 8,8 à 9,5 s. L'essai note de son côté l'heure d'apparition de chaque TXID et exige que l'écart du noyau suive l'âge vrai à 1,5 s près : rouge sur `b354e9c5` (0,8 s d'écart pour 4,7 s d'âge vrai), vert trois fois de suite après. Un essai du calcul, et un essai du noyau (l'observation chaque seconde, sous Litestream) ; sept mutations de la version finale, toutes rouges.
- **La relecture de la correction**, comme du code neuf : deux importants dans sa première version, corrigés avant le commit. Une course : l'observation et le relevé notent chacun de leur côté, et une notation arrivée en retard (un TXID plus petit) remettait l'historique à zéro, l'écart retombant à presque rien en plein retard (prouvé sous une charge de calcul) ; un TXID plus petit est désormais ignoré (dans la vie d'un noyau, il ne recule jamais : vérifié après un point de contrôle, un compactage et un redémarrage). Une panne de R2 : Litestream perd alors sa position de recopie et rend 0, et l'écart devenait l'âge de tout l'historique (plus de 100 s mesurées) ; le plus haut TXID recopié vu sert de référence, pour l'âge comme pour l'écart en TXID (faux avant la correction aussi). Et l'heure monotone, à l'abri d'un saut d'horloge. Sous une charge légère (un message toutes les 3 s, 5 minutes), la nouvelle mesure ne dépasse jamais l'ancienne : pas de fausse alerte nouvelle.
- **Ce qui reste, écrit** : la porte ne juge que l'écart du relevé (toutes les 15 minutes) et le p95 du jour : une pointe de quelques minutes peut passer entre deux relevés ; le débit que Litestream suit à travers la réserve n'est pas mesuré ; au démarrage, un retard d'avant la première observation est sous-estimé du temps de démarrage. Et une nuance sur la mesure du banc (5.10) : le scénario y relevait `/sante` chaque seconde, et chaque relevé force une recopie locale, donc un TXID de plus ; en production, le noyau n'en force qu'une toutes les 5 s. Le retard mesuré sur le banc tient en partie à la mesure elle-même.

Suites : SQLite avec Litestream 805 réussis, 32 sautés ; Postgres local avec Litestream 909 réussis, 4 sautés ; la porte inchangée (215).

**Sur le banc, sous Linux** (redéployé sur l'accord de Julien, « Oui, redéploie » : version `89fcac99`, image `sha256:bb35dcce2af1…`, code `243c54f8`, servie dès 17 h 34 UTC). Le scénario `tours_en_route`, une cellule neuve (`p4-i1d`) ; il relève chaque seconde l'écart du noyau et note de son côté l'heure où chaque TXID local apparaît. Résultat : [mesures/banc-sli-2026-11-29.json](mesures/banc-sli-2026-11-29.json).
- **L'écart suit l'âge vrai** du premier TXID pas encore recopié, à environ une demi-seconde près, tout le long : par exemple 4,1 s pour 3,7, 5,7 pour 5,2, 5,3 pour 5,7, et 4,0 pour 4,0 à 0,7 s du coup, avec 10 à 15 TXID en attente. L'ancienne mesure serait restée sous 3 s (5.10).
- **L'écart borne la perte** : les 5 tours acquittés perdus au coup avaient fini dans les 3,0 dernières secondes, pour un écart de 4,0 s juste avant. Les tours de l'ancien conteneur s'arrêtent net au coup (I1) : les tours encore en route ont reçu 500 environ 0,2 s après le signal du tueur, qui part avant le coup ; un tour acquitté 0,15 s après ce signal compte parmi les perdus (le RPO).
- **La reprise** : le premier tour de relance a échoué après 114 s, le suivant a réussi en 23 s (la plateforme, comme en 5.6 et 5.10).

La cellule `p4-i1d` est gelée, sans conteneur.

### 5.12 Le déploiement du 29.11.2026

Sur l'ordre exprès de Julien (« Oui, déploie »), après les préalables (phase-3.md, 6) et l'annonce de ce que le déploiement ferait à Four Seasons Properties et à `megga-estates`, confirmée par lui (5.7). Julien a remis la relecture générale à la toute fin (« On fera la relecture après, tout à la fin »).

**Ce qui tournait avant.** La porte `80bbaaf5`, étiquetée `e9268f765e61` : la fusion de la PR 223 (Alix), déployée le 26.11.2026 à 23 h 32 UTC hors du flux « Fusionne et déploie ». La production n'était donc pas sur `f804e087` (22.11), comme l'écrivaient ces documents. Ce commit est dans `main` : rien de ce qui tournait ne manquait à `main`. Le retour arrière se ferait vers cette version du 26.11, qui accepte aussi une base à la version 3 (`SCHEMA_VERSION = 2`, un refus seulement au-delà de 3).

**Ce qui est parti.** `main` à `790b1a05` : les PR 233 (le parrainage), 254 à 258 (les phases 1 à 4) et 266 (la clé publique, `CLIENT_EXERCICES`) ; 45 fichiers dans `porte`, `noyau`, `atelier`, `socle`, `packs` et `clients` depuis `e9268f76`.

**Le flux** (run 46302516410, lancé à 19 h 43 UTC) : les essais de la porte, la migration 0005 de l'annuaire (plus aucune en attente), puis `wrangler deploy`. La porte `faa20433`, étiquetée `790b1a055ce8`, sert 100 % du trafic dès 19 h 45 UTC. Une seule image, `sha256:eb9a945c7bb0…`, pour les trois applications de conteneurs : l'Europe en version 62, les États-Unis en version 62, l'atelier en version 59.

**Ce que la plateforme a fait.** Pendant le déploiement progressif de l'image, elle a arrêté les conteneurs actifs des deux cellules, entre 19 h 46 et 19 h 48 UTC, sans l'arrêt doux de la porte. La veille les a relancés sur la nouvelle image : `megga-estates` à 19 h 46, Four Seasons Properties à 19 h 47. La cause : nos applications de conteneurs ont la politique d'ordonnancement `default` (`porte/wrangler.jsonc` ne règle pas `scheduling_policy`). Selon la documentation de Cloudflare (« Rollouts », mise à jour le 09.11.2026), seules les instances de la politique `durable_object` restent hors des déploiements progressifs ; les nôtres sont remplacées (SIGTERM, puis SIGKILL au plus 15 minutes après), sans délai de grâce (`rollout_active_grace_period` à 0). Le plan disait que nos conteneurs gardaient leur image jusqu'à leur redémarrage (1.3) : c'est démenti. Les applications du banc sont aussi en `default`. Sur Neon, l'effet est d'une à deux minutes sans conteneur, les webhooks gardés. Sur l'option B, l'effet est mesuré en 5.13 : R45, question 20.

**Le redémarrage en douceur** (`scripts/apres_deploiement.sh`, de 19 h 46 à 19 h 48 UTC) : `/admin/redemarrer` a trouvé Four Seasons Properties éteint, relancé ensuite par sa veille, et `megga-estates` allumé, redémarré en douceur.

**Vérifié**, sans adresse ni contenu affichés :
- les deux cellules tournent sur la nouvelle image (leurs instances sont en version 62), sans alerte ;
- leur premier relevé sur la nouvelle image, à 20 h 01 et 20 h 02 UTC : la révision `790b1a055ce8`, aucune panne sur 24 heures. Le nouveau noyau a donc démarré : la migration 3 et la pose du propriétaire ont réussi dans les deux bases Neon (il refuse de démarrer sinon) ;
- l'atelier tourne sur la nouvelle image ; ses évaluations des alertes et des recharges réussissent ;
- près de sept minutes d'écoute de la porte (`wrangler tail`, de 19 h 51 à 19 h 58 UTC) : 8 événements, tous réussis, aucune exception, erreur ni avertissement.

### 5.13 R45 sur le banc, et R46 trouvé puis corrigé (29.11.2026)

Sur l'accord de Julien (« Oui, le banc d'abord », puis « Oui, corrige R46 »). Le scénario `banc/scenario_r45.py` : une cellule neuve de l'option B, sans aucune donnée réelle ; un tour toutes les 1,4 s environ, de soixante personnes fabriquées ; la santé du noyau relevée à chaque tour ; à la fin, les messages de chaque personne comptés dans la base, contre ses tours acquittés. Ce compte se fait par personne : un tour acquitté perdu et un tour en échec écrit, pour la même personne, s'y annuleraient (le scénario compte désormais tour par tour : 5.14). Le banc redéployé avec le code de `main`, celui de la production ; l'image changée par une seule étiquette, jamais commitée.

| Essai | Réglage de l'application de conteneurs | Ce qui se passe | Coupure | Tours en échec | Acquittés perdus, au compte par personne |
|---|---|---|---|---|---|
| 1 | `default`, sans délai de grâce (la production) | le déploiement d'une image remplace le conteneur en marche (version 8, puis 9) | 83 s | 39 sur 460 : 37 sans réponse en 120 s, 2 à la limite de la clé | 0 sur 421 |
| 2 | sans changement d'image | l'arrêt doux de la porte, sous écriture | 32 s | 0 sur 470 | 0 sur 470 |
| 3 | `default`, délai de grâce de 600 s | aucun remplacement pendant les 8 minutes de vie du conteneur, sous les 600 s, puis l'arrêt doux de la porte | 20 s | 0 sur 425 | compte impossible (R46) |

La coupure d'un arrêt doux se compte de la fin de l'arrêt doux au premier relevé revenu. Le scénario la datait du retour du premier relevé muet, 4 à 5 s après la fin de l'arrêt doux : il notait 27,5, 15,6 et 30,4 s (essais 2, 3 et l'essai final de R46). Corrigé : 5.14. Les sorties des cinq essais, et la trace de R46 après l'essai 3 : [mesures/banc-r45-r46-2026-11-29.json](mesures/banc-r45-r46-2026-11-29.json).

Ce qu'on en tire :
- **La politique `durable_object`** (l'essai 2 prévu) : Wrangler 4.162.0 la refuse avec notre configuration (« Unsupported fields for Durable Object-managed Containers » : l'image, le type d'instance, le nombre d'instances, les contraintes). Dans ce mode, l'application déclare des images nommées, et l'objet passe l'image et la taille à `ctx.container.start()`. Le conteneur est placé dans la juridiction de son objet, que la porte pose déjà ; seules les contraintes posées dans Wrangler tombent (documentation « Placement » et « Scheduling Policies », mises à jour le 24.11.2026 ; 1.3). C'est un chantier à part. L'essai 2 a mesuré à la place l'arrêt doux de la porte sous écriture.
- **Le délai de grâce** (essai 3) se compte depuis que le conteneur est connecté à son objet, pas depuis le déploiement : seul un conteneur connecté depuis moins de ce délai est épargné (documentation « Rollouts », mise à jour le 09.11.2026). À l'essai 3, le conteneur avait 8 minutes environ, sous les 600 s : aucun remplacement. Puis, selon la plateforme, le conteneur relancé par l'arrêt doux est resté sur l'ancienne version de l'application (la 9), et les suivantes (10, puis 11) sont restées en attente tant que l'instance était active : le délai ne laisse pas la porte faire prendre la nouvelle image. Et, selon la documentation, il ne protège pas nos cellules : elles ne dorment jamais (R23), et une cellule connectée depuis des heures est remplacée dès que le déploiement l'atteint.
- **Le premier essai de R46** (le banc redéployé avec la correction) a remis, dans le même déploiement, l'image d'origine et le délai de grâce à 0 : environ 3 minutes de coupure, l'alerte « le conteneur ne répond pas », 104 tours acquittés, 0 perdu au compte par personne. Il ne dit rien d'un réglage seul. Selon la documentation, un déploiement qui change l'image ou le type d'instance remplace les conteneurs (« Scheduling Policies », « Rollouts ») ; tout autre changement de l'application lance aussi un déploiement progressif, qui remplace les instances qu'il atteint (pas mesuré pour un réglage seul).
- **La dernière recopie sous SIGTERM** n'est pas prouvée par l'essai 1 : le dernier tour acquitté l'a été 1,2 s avant le premier relevé muet, et l'instant du SIGTERM est inconnu.
- **Pour l'instant**, chaque déploiement qui change l'image ou le type d'instance coupe chaque cellule une à deux minutes, davantage si la plateforme tarde (193 s au premier essai de R46), sans perte observée au compte par personne : à faire aux heures creuses. Or le flux `déployer` change très probablement l'image à chaque passage ; un déploiement du Worker seul peut ne couper aucune cellule (5.14). R45 et la question 20, mis à jour.

**R46, trouvé par l'essai 3.** À la fin de l'essai, l'objet de la cellule `r45-c` n'avait plus de nom : `ctx.id.name` absent, appels par le nom compris. Les comptes de ses 60 personnes étaient illisibles. Après le gel final, un dégel suivi d'un nouveau compte a échoué de même (500, « identifiant manquant ou invalide ») ; à 21 h 25 UTC, le conteneur était arrêté, avec deux alertes pour la même raison, « rappels » et « demarrage ». Le conteneur relancé par l'arrêt doux avait pourtant repris, sa recopie à jour (à 502 s) : le nom s'est perdu après, quand l'objet a changé d'instance (une déduction).

La cause : les points d'entrée joignaient l'objet par `idFromString(props.objet)`. Sur le banc, les siens (`banc/src/phase1.js` : la réserve, les exports, le faux Claude, le signal) ; dans la porte, la réserve et l'entrée des exports (`objetDe`, `porte/src/reserve.js`), qui avaient le même défaut. Selon la documentation de Cloudflare (Durable Objects, `api/id`, mise à jour le 27.05.2026), un objet joint ainsi n'a pas de nom. Le premier appel à la nouvelle instance est sans doute venu de l'un d'eux, Litestream par la réserve ou le faux Claude, appelé à chaque tour (une déduction : aucun journal ne le montre). Or la porte se sert du nom pour le jeton interne, l'environnement du conteneur, les props de la recopie, l'incarnation, la purge, les relevés, la restauration et la migration : la cellule ne savait plus relancer son conteneur. Aucun effet en production aujourd'hui, aucune cellule n'étant sur l'option B. Le canari pouvait y tomber à un déploiement de la porte, selon le premier appel reçu par la nouvelle instance : à l'essai 1, le Worker aussi redéployé, l'objet a gardé son nom.

**La correction**, sur l'accord de Julien. Fusionnée dans `main` le 30.11.2026 (PR 269), et déployée le même jour en « garder », le Worker seul (5.15).
- `porte/src/agent.js` : `nom()`, dans `Conteneur`, garde le nom dans le stockage de l'objet dès qu'un appel le porte, et dès la construction d'un objet nommé ; il le relit quand `ctx.id.name` manque. Les treize usages passent par lui. `jeton()` refuse sans nom, au lieu de tirer un jeton du nom vide, le même pour tout objet sans nom. Depuis la relecture de la PR 269, ce qui a besoin du nom l'exige d'abord, avant tout effet (`nomConnu`, 5.14).
- `porte/src/reserve.js` : `objetDe` joint l'objet par `idFromName(props.identifiant)`, et refuse quand le nom ne redonne pas `props.objet`.
- `porte/src/releves.js` : le relevé rangé sous le nom gardé.
- `banc/src/phase1.js` : la même chose pour les points d'entrée du banc (sa réserve, ses exports, le faux Claude, le signal).
- Après la relecture : `restaurer`, `migrer` et `revenir` refusent sans nom connu, avant d'ouvrir une lignée, un bail ou un gel ; `porte/src/annuaire.js` ne prend plus un nom absent pour le mot « undefined », qui a la forme d'un identifiant.

**Les essais** : `porte/test/nom.test.js`, neuf essais, tous rouges sur `f2755324` et verts après : le jeton et le client d'un objet sans nom, le nom gardé dès la construction, le refus sans nom, le relevé, `objetDe` (l'atelier et la zone États-Unis compris), le chemin du symptôme (l'alarme d'une instance sans nom relance une cellule de l'option B sous le nom gardé), les refus de `restaurer`, `migrer` et `revenir`, l'annuaire. Le refus de `migrer` n'était pas prouvé : sa garde, retirée seule, laissait l'essai vert. Celui de `revenir` ne l'était que par le message d'erreur, et neuf usages du nom n'avaient aucun essai. Depuis les relectures de la PR 269 : vingt-cinq essais (5.14). Les suites : la porte 224 réussis (240 depuis 5.14) ; SQLite et Litestream 819 ; Postgres local et Litestream 923.

**Sur le banc** (la correction déployée) : une cellule neuve écrit ; le Worker redéployé seul, l'application de conteneurs inchangée, le conteneur en marche : la situation exacte de R46. Aucune coupure. Puis l'arrêt doux, qui demande le nom pour relancer le conteneur : 35 s de coupure depuis la fin de l'arrêt doux, 275 tours acquittés sur 277 (un à la limite de la clé, un en échec), 0 perdu au compte par personne, aucune alerte. Le banc ne s'est servi que de ses propres points d'entrée (`celluleDe`, dans `banc/src/phase1.js`) : `objetDe`, celui de la porte, n'est couvert que par les essais locaux. Le banc tourne sur la première version de la correction, sans les refus ajoutés après la relecture ; la version finale y partira au prochain déploiement du banc. Les cinq cellules de ces essais (`r45-a`, `r45-b`, `r45-c`, `r46-a`, `r46-b`) sont gelées ; leurs recopies restent dans le seau du banc.

**La relecture de la correction**, indépendante, en lecture seule (23 mutations dans une copie) : aucun important.

Traités :
- le chemin du symptôme n'avait pas d'essai : remettre l'ancien code à onze des treize endroits laissait tout vert ;
- `restaurer` et `revenir` ouvraient une lignée et gelaient la cellule sans nom connu ;
- l'annuaire prenait un nom absent pour « undefined » ;
- deux commentaires prêtaient à Cloudflare un constat du banc ;
- l'extrait de code du plan (5.4) ;
- une note du banc : une cellule lancée avant ce code garde ses anciennes props, repartir de cellules neuves.

Laissés, écrits :
- le nom dans une alarme. Selon la documentation (`api/id`), une alarme garde le nom de l'objet ; une alarme programmée avant le 15.03.2026 n'en a pas, ni celles qu'on reprogramme depuis elle, et Cloudflare conseille de la reprogrammer depuis `fetch()` ou un appel qui porte le nom. La porte reprogramme son alarme à chaque passage : toutes les 4 minutes en temps normal, jusqu'à 15 minutes après un échec. La vraie garde est le nom gardé dans le stockage ;
- le prototype de la phase 0 (`banc/src/index.js`, classe `Cellule`), qui joint encore ses cellules par `idFromString` et ne sert plus ;
- un nom relu du stockage n'est pas revérifié contre l'identifiant : seul `nom()` l'écrit, depuis `ctx.id.name` ;
- les essais I3 de `porte/test/migration.test.js` et de `porte/test/restauration.test.js` (un arrêt doux encore dans son attente) rougissent parfois sous une forte charge de la machine, jamais sur la correction elle-même : à surveiller.

### 5.14 La relecture de la PR 269, et ses corrections (30.11.2026)

Julien a demandé une nouvelle relecture (« refait une relecture »), puis les corrections (« Oui, corrige »). Deux relectures indépendantes, en lecture seule : le code (31 mutations, chacune dans sa copie, et 3 gardes déplacées), et ces documents. Chaque constat important revérifié avant d'être présenté. Puis une troisième, des corrections elles-mêmes, et une quatrième, de la PR entière avant sa fusion (plus bas).

**Le code** : aucun défaut. Mais neuf usages du nom, quatre gardes et le `.catch` du constructeur pouvaient être défaits sans qu'aucun essai échoue (revérifié sur deux d'entre eux : la suite restait à 224 sur 224). Ce sont les chemins les plus sensibles : une restauration ou une migration ouverte par une instance sans nom ; l'amorce, par exemple, refuse une migration sans propriétaire.

Les corrections :
- `porte/src/agent.js` : `nomConnu()` exige le nom. `restaurer`, `migrer`, `revenir`, les trois démarrages (le service normal, la restauration, la migration), `assurerIncarnation` et `jeton()` l'appellent avant tout effet, et se servent de sa valeur. Trois démarrages tiraient un bail avant de voir que le nom manquait : celui du service normal de l'atelier, ceux de la restauration et de la migration (inatteignable aujourd'hui).
- `porte/test/nom.test.js` : vingt-deux essais après la relecture des corrections (`1b8d853d`), les neuf d'avant et ceux des relectures, sur des aides communes. Chaque usage du nom, chaque garde et les deux points d'entrée ont le leur : sur 46 mutations du code d'alors, 42 font échouer au moins un essai. Les quatre autres ne changent rien qu'un essai puisse voir : `objetDe` sans le test du type (la comparaison à `props.objet` refuse de toute façon), le message par défaut du jeton, le nom relu du stockage à chaque appel au lieu d'être gardé en mémoire, et `blockConcurrencyWhile` à la construction (une garantie de la plateforme, que les bouchons ne simulent pas). La porte : 237 réussis.
- `banc/scenario_r45.py` : le compte tour par tour (le texte porte l'étiquette du passage et le numéro du tour), quand le banc rend les textes (`compter`, `banc/src/phase1.js`, au prochain déploiement du banc) ; sinon par personne, depuis les comptes du début, et la sortie le dit. Un tour écrit deux fois est vu. Un relevé que le banc lui-même n'a pas servi (une erreur de réseau, 401 ou 404) n'est plus une coupure ; un 500 de l'objet de la cellule, ou un délai dépassé, en reste une, avec son statut. Chaque coupure est notée ; celle de l'arrêt doux est la première qui commence après lui, comptée depuis sa fin ; un accroc n'arrête plus le scénario. Le jeton ne part que vers un Worker nommé `megga-agents-banc`, en https, sur workers.dev. Vérifié hors ligne, avec un faux banc et une horloge simulée ; pas encore rejoué sur le banc. `banc/scenario_relecture.py` ne garde que les comptes.

**Les documents** : quatre erreurs importantes, corrigées en 5.13, dans R45, R46, la question 20 et l'historique. « Un réglage seul remplace les conteneurs » n'était pas prouvé : l'image avait changé dans le même déploiement. Le délai de grâce se compte depuis la connexion du conteneur à son objet. En politique `durable_object`, la juridiction vient de l'objet. Les coupures des arrêts doux étaient sous-estimées de 4 à 5 s. Et douze mineurs : des chiffres (les tours en échec, le rythme du scénario, onze endroits et non treize), des nuances (« probable », pas encore en production, le compte par personne), des renvois.

**Trouvé en revérifiant : le déploiement du Worker seul.**
- `wrangler deploy --containers-rollout=none` déploie le Worker sans construire ni changer l'image, et sans toucher aux conteneurs en marche (documentation « Rollouts » ; Wrangler 4.162.0 le connaît). Pas encore essayé sur le banc.
- Sans ce drapeau, un déploiement sans changement effectif de l'application ne lance aucun déploiement progressif (la documentation ; vu sur le banc à l'essai final de R46).
- Mais le flux `déployer` (`.github/workflows/deployer.yml`) reconstruit l'image sur une machine neuve de GitHub, et la construction n'est pas reproductible d'une machine à l'autre : le même code a donné une empreinte en production et une autre sur le banc. Chacun de ses déploiements change donc très probablement l'image, et coupe chaque cellule (R45).
- `scripts/apres_deploiement.sh` redémarre chaque conteneur allumé : à ne pas lancer après un déploiement du Worker seul.
- La PR 269 ne change pas l'image : déployée ainsi, elle ne couperait aucune cellule. La question 20 le pose.

**La relecture des corrections** (le commit `67176deb`), indépendante, en lecture seule : trois importants, huit mineurs, tous revérifiés puis corrigés.
- **Les deux points d'entrée de la porte** (`Reserve.fetch`, `Exports.fetch`), qui avaient le défaut de R46, pouvaient rejoindre l'objet par `idFromString` sans qu'un essai échoue : `nom.test.js` les crée eux-mêmes désormais.
- **Le type d'instance** : selon « Scheduling Policies », le changer remplace aussi les conteneurs (5.13, R45, question 20).
- **Deux passages démentis par R45** : R17 et `docs/deploiement.md`, qui disaient encore qu'un conteneur allumé garde son image, et demandaient `apres_deploiement.sh` après chaque déploiement.
- **Les mineurs** :
  - la purge marquait son passage avant de voir que le nom manquait, et perdait un jour sans alerte : le nom d'abord ;
  - le scénario comptait un 500 de l'objet comme une panne du banc, pouvait rattacher l'arrêt doux à une coupure d'avant, ne voyait pas un tour écrit deux fois, et s'arrêtait sur un accroc de deux relevés ;
  - « le jeton ne part que vers le banc » était trop fort ;
  - la politique `default` est dépréciée (R14), et passer à `durable_object` demande une application neuve : une coupure de plus (question 20) ;
  - des précisions : le refus de `migrer` et celui de `revenir` avant la correction, le banc qui n'a vérifié que la première version, des dates, une adresse de la documentation, des comptes.

**La relecture finale** (la PR entière, au commit `1b8d853d`, avant sa fusion ; demandée par Julien : « Fais une relecture avant. »), en deux parties indépendantes, en lecture seule. Le code : aucun défaut de justesse ni de sécurité ; deux importants, huit mineurs. Les documents : cinq importants, quinze mineurs. Tous revérifiés, puis corrigés (« Oui, corrige »).
- **Le déploiement par le flux actuel** couperait très probablement chaque cellule (R45), la PR ne changeant pourtant pas l'image : sa construction n'est pas reproductible d'une machine à l'autre. Écrit dans R45, la question 20 et `docs/deploiement.md` ; le choix reste à Julien.
- **Un essai qui ne prouvait pas son « jamais »** : un repli sur `idFromString`, au refus des points d'entrée, restait vert. Un essai avec des props incohérentes (503, aucun objet joint) le voit désormais.
- **Le code** : une panne du stockage à l'écriture du nom ne coûte plus rien à un appel nommé ; l'environnement du conteneur exige le nom ; le relevé demande le nom avant de marquer son essai ; « undefined » et « null » sont des identifiants réservés ; les mesures du banc demandent le nom avant le bail.
- **Le scénario du banc** : une réponse tronquée ne l'arrête plus ; la cellule est gelée et la sortie écrite quoi qu'il arrive ; une coupure se mesure en secondes (6 s au moins), ce qui compte aussi une coupure faite de délais dépassés ; celle de l'arrêt doux est la première qui finit après lui. Vérifié hors ligne : 35 vérifications, dont le classement des erreurs contre un serveur local.
- **Les documents** : la section 5.11 du plan disait qu'un déploiement fait un arrêt doux ; « la documentation ne dit rien des autres réglages » était inexact ; les alertes de R46 ont été vues à 21 h 25 UTC, après l'essai 3, et leur trace n'était gardée dans aucun fichier (elle l'est désormais, avec les sorties des essais : [mesures/banc-r45-r46-2026-11-29.json](mesures/banc-r45-r46-2026-11-29.json)) ; le guide de déploiement affirmait un remplacement que rien ne prouvait ; des passages démentis par R45 dans les phases 1 et 4 et un déroulé ; des nuances, des redites, des phrases trop longues.
- **Les essais** : `nom.test.js`, vingt-cinq essais ; la porte, 240 réussis. Sur 54 mutations, 48 font échouer un essai ; six restaient vertes.

**La relecture du dernier commit** (`daa3b143`), ciblée, en lecture seule : aucun important ; le code juste, aucun contrat cassé, rien de changé pour la production. Douze mineurs, tous corrigés :
- **Le scénario du banc** : un seul relevé en délai dépassé (9 s de coupure) l'arrêtait 90 s plus tard ; une coupure compte désormais à deux relevés muets et 6 s. La fin de la mesure est prise avant d'attendre les tours en vol. La coupure de l'arrêt doux est la première qui finit après lui, déjà ouverte à sa fin ou commencée dans les 15 s, sans seuil : jamais une coupure plus tardive sans lien. Vérifié hors ligne : 38 vérifications, dont deux qui échouent sur le scénario de `daa3b143`.
- **Deux essais** : deux des six mutations restées vertes avaient un effet. Le `.catch` du relevé tient seul le contrat « le relevé ne lève jamais » ; le nom gardé sous `blockConcurrencyWhile` à la construction. Les deux ont leur essai : vingt-sept essais, la porte 242 réussis. Sur 54 mutations, 50 font échouer un essai. Les quatre autres ne changent rien qu'un essai puisse voir : le `.catch` du constructeur, devenu redondant ; le test du type dans `objetDe` ; le message par défaut du jeton ; le nom gardé en mémoire.
- **Les documents** : une coupure dure une à deux minutes, parfois plus (193 s au premier essai de R46) ; la construction de l'image n'est pas reproductible d'une machine à l'autre ; le SIGTERM selon la documentation ; selon elle, tout déploiement progressif remplace les instances qu'il atteint ; `undefined` et `null` dans la liste des identifiants réservés (5.2) ; un titre d'essai trop large ; la trace des alertes de R46 rangée avec les sorties des essais, dans `mesures/`.

### 5.15 Le déploiement de la correction de R46, le Worker seul (30.11.2026)

Sur l'ordre exprès de Julien (« Oui, déploie »), après l'annonce de ce que le déploiement ferait à Four Seasons Properties, à `megga-estates` et à l'atelier : aucun effet visible attendu, puisque ni l'image ni les conteneurs ne changent.

**Ce qui tournait avant** (relevé à 9 h 19 UTC) : la porte étiquetée `790b1a055ce8` à 100 %, déployée le 29.11.2026 (5.12) ; les applications de conteneurs inchangées depuis (Europe : deux instances, atelier : une, États-Unis : aucune) ; Four Seasons Properties et `megga-estates` allumés, sans alerte ouverte.

**Ce qui est parti.** `main` à `eba868e2` : les PR 269 (R46) et 277 (le choix « garder » ou « remplacer »). Depuis `790b1a05`, rien de ce que l'image contient n'avait changé, ni la configuration des conteneurs, ni les migrations de l'annuaire : seul le code de la porte (vérifié avant le déploiement).

**Le flux** (run 46389492353, lancé à 9 h 19 UTC, « garder ») : les essais de la porte, aucune migration de l'annuaire à appliquer, puis `wrangler deploy --containers-rollout=none`. Wrangler n'a construit aucune image et n'a touché à aucune application de conteneurs. La porte étiquetée `eba868e284bf` sert 100 % du trafic dès 9 h 20 UTC.

**Vérifié**, sans adresse ni contenu affichés :
- les applications de conteneurs n'ont pas bougé : mêmes dates de mise à jour (le 29.11.2026), même nombre d'instances ; les deux cellules allumées, sans alerte ;
- leurs premiers relevés après le déploiement, rangés par le nouveau code : Four Seasons Properties à 9 h 29 UTC, `megga-estates` à 9 h 28, sur la même image (révision `790b1a055ce8`), aucune panne sur 24 heures ;
- dix minutes d'écoute de la porte (`wrangler tail`, de 9 h 21 à 9 h 31 UTC) : 34 événements, tous réussis (mes lectures des relevés, les alarmes et appels des objets, les évaluations de l'atelier, le cron), aucune exception, erreur ni avertissement.

**Ce qu'on en tire** : le déploiement du Worker seul tient sa promesse. Aucun conteneur remplacé, aucune coupure : R45 ne joue pas. Le retour arrière serait un retour du seul Worker, vers la version du 29.11.2026.

### 5.16 Les deux clients sur l'option B (30.11.2026)

Sur l'ordre de Julien, le jour même de l'atelier ([phase-5.md](phase-5.md), 5.16) : « on va faire tout de suite tous les clients », pour ne plus dépendre de Neon avant l'arrivée de nouveaux clients. **Écarts au plan (6.3), décidés par Julien** : ni client des exercices ni canari d'abord ; trois bascules le même jour au lieu d'une ; pas de 7 puis 14 jours d'attente ; pas de répétition ni de créneau convenu pour Four Seasons Properties, annoncé à Julien (quoi, quand, l'effet) et fait sur son accord (« Oui, lance FSP »). Le déroulé 11, avec les outils de l'atelier ; le gel, le retrait du droit et la demande enchaînés par un script qui s'arrête au moindre écart.

| | `megga-estates` | Four Seasons Properties |
|---|---|---|
| Chez Neon, en lecture seule, avant | propriétaire conforme ; 9,12 Mo, 24 tables, toutes dans la copie | propriétaire conforme ; 13,94 Mo, 24 tables, toutes dans la copie |
| La branche, sans expiration | `avant-cloudflare-megga-estates` (`br-odd-resonance-bavme4fd`) | `avant-cloudflare-four-seasons-properties` (`br-morning-scene-bap9mldx`) |
| Le gel (UTC) ; l'arrêt doux | 15 h 42 min 51 s ; 6,3 s | 15 h 48 min 31 s ; 7,8 s |
| Le droit d'écriture retiré | lecture seule, aucune autre session | lecture seule, aucune autre session |
| La migration, de la demande à la bascule | 96,7 s : la copie 34,7 s, la vérification 42,4 s | 113,4 s : la copie 34,2 s, la vérification 43,5 s |
| Les lignes | 36, 36 comparées, 0 écart | 1 294, 492 comparées, 0 écart |
| Le dégel (UTC) ; le gel en tout | 15 h 44 min 52 s ; environ 2 min 1 s | 15 h 50 min 48 s ; 137,9 s |
| Après le dégel | recopie active, témoin de 1 à 2, amorce [1, 2, 3], export à 15 h 45 min 02 s (36 lignes), suivi 200, aucune alerte | recopie active, témoin de 1 à 2, amorce [1, 2, 3], export (1 294 lignes, 1,96 Mo), suivi 200, aucune alerte, aucun tour en échec |

Les mesures : [mesures/migration-megga-estates-2026-11-30.json](mesures/migration-megga-estates-2026-11-30.json), [mesures/migration-four-seasons-properties-2026-11-30.json](mesures/migration-four-seasons-properties-2026-11-30.json). La dernière activité de Four Seasons Properties datait de 15 h 03 UTC : aucun message pendant son gel. L'atelier, relu après : aucune alerte, le déclencheur au vert.

**Reste chez Neon** : les trois bases en lecture seule et leurs branches, pour un retour arrière (couvert 24 heures par l'accord de Julien, déroulé 11, étape 8) ; `neondb` ; la base de la console (phase 6, ensuite). **Pas fait** : le client des exercices et ses exercices en production, le canari, un effacement en production. **La surveillance** : 24 heures par cellule (un export chaque heure), puis 14 jours, avec le relevé de l'atelier qui lit aussi les alertes des deux cellules.

## 6. Ce que Julien doit décider, et l'ordre des étapes qui l'attendent

**Les décisions** (plan, section 10) :
1. **Tout ce que la phase 3 attend encore** (phase-3.md, 6), d'abord. La chaîne des PR : **fusionnée dans `main` le 29.11.2026**, sur l'ordre de Julien, après les deux relectures par Mythos (plan, section 12). Les quatre seaux, leurs verrous et leurs règles : **posés le 29.11.2026**, sur son accord. La clé des sauvegardes et `CLIENT_EXERCICES` : la paire tirée le 29.11.2026 ; la clé publique et la variable dans la PR 266, à fusionner avant le déploiement. Puis « Fusionne et déploie » : **fait le 29.11.2026** (5.12), sur l'ordre de Julien, qui a remis la relecture générale à la toute fin. Puis le client des exercices et ses exercices. Rien de la phase 4 ne peut toucher la production avant.
2. **L'essai sur le banc** (question 17) : **fait le 29.11.2026**, sur son accord (2.5).
3. **Le canari** (question 9) : sa base Neon, son inscription, son numéro d'essai, sa clé d'API d'essai (deroules.md, 11).
4. **La surveillance** (question 16, R41) : un incident gèle-t-il la cellule de lui-même, ou une alerte seulement (aujourd'hui) ?
5. **Le dégel par une personne après la bascule** (R39) : le garder (aujourd'hui), ou lever le gel de lui-même quand le compte rendu est sans écart ?
6. **Four Seasons Properties** : où vit la cellule de sa répétition (question 15) ; son créneau, et les clients branchés par API à prévenir (question 3) ; les webhooks au-delà du plafond du gel (question 14, R35), avant sa bascule.
7. **Les branches Neon** : une branche `avant-cloudflare-<client>` sans expiration avant chaque bascule (sur son accord) ; la branche `base-phase-2-megga-estates` : **gardée pour la suite des essais** (décidé par Julien le 29.11.2026). Son mot de passe lui est désormais propre ; son adresse est dans la cellule `megga-estates` du banc, et dans un fichier 0600 du dossier temporaire de la session de l'essai, qui peut disparaître : Julien le change alors dans la console de Neon, sur cette branche seulement, pour un nouvel essai.
8. **La connexion par le regroupement de Neon** (question 18, R38) : la lecture seule de la base ne la tient pas (2.5). **Décidé par Julien le 29.11.2026** : la chaîne des empreintes suffit (une écriture par le regroupement fait perdre le créneau, jamais une donnée). Reste à vérifier, avant chaque migration, que la cellule a l'adresse directe (déroulé 11, étape 1).
9. **La recopie sous charge** (question 19, R44) : **le SLI corrigé** sur l'accord de Julien (5.11). Restent : mesurer le débit que Litestream suit à travers la réserve, et le RPO de 2.2 pour les pointes.
10. **Les déploiements qui coupent les cellules** (question 20, R45) : permettre dans le flux `déployer` un déploiement du Worker seul (`--containers-rollout=none`, sans l'après-déploiement), à commencer par la PR 269 : **décidé par Julien le 30.11.2026**, le flux demande « garder » ou « remplacer » (le premier « garder » le même jour, sans coupure : 5.15) ; et pour un changement d'image, les heures creuses, ou le chantier de `durable_object`, la politique `default` étant dépréciée (R14) : une application neuve, donc une coupure de plus (5.13, 5.14).

**L'ordre des étapes qui attendent Julien**, chacune sur son accord :
1. Les étapes de la phase 3 (phase-3.md, 6), jusqu'aux exercices réussis sur le client des exercices.
2. L'essai sur le banc (décision 2) : **fait le 29.11.2026** ; la question 18 se tranche avant le canari.
3. Le canari : sa création, puis le déroulé 11 en entier (la migration, 24 heures de surveillance, un effacement, le retour arrière complet, une nouvelle migration), puis 7 jours sans incident.
4. La vague 1, `megga-estates` : sa branche de l'instant, un créneau (jamais un vendredi), le déroulé 11 ; puis 14 jours sans incident.
5. La répétition de Four Seasons Properties (annoncée, sur l'accord de Julien : la lecture de sa base, sa branche, la cellule d'essai), puis sa bascule dans un créneau convenu avec le client, sur l'accord de Julien.
6. Les nouveaux clients naissent sur l'option B dès la fin de la vague 1 (la route `activer` de la phase 3).
