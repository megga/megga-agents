# Phase 2 : la portabilité et les outils de migration, compte rendu

28.11.2026. Plan : [README.md](README.md), sections 5.7, 5.8, 6.2 et 7. Prompt : [prompt.md](prompt.md). Rien n'est déployé ni fusionné. Neon : une branche de `megga-estates` créée sur l'accord de Julien (section 2.6) ; la production n'est pas touchée, Four Seasons Properties non plus (sa base est copiée dans la branche par Neon, personne ne s'y est connecté).

**État : fini, en attente du « go » de Julien pour la phase 3.** Les trois critères de sortie sont tenus (section 4).

## 1. Ce qui est fait

| Fichier | Rôle |
|---|---|
| `noyau/stockage.py` | `exporter` au format 2 (les tables dans l'en-tête, une ligne de fin qui les compte), lu à un seul instant : une copie prise par `VACUUM INTO` sous SQLite, `REPEATABLE READ` en lecture seule sous Postgres ; `importer` dans des tables vidées, en une transaction, séquences remises, refus d'un export tronqué ; une liste explicite de tables (`megga_`, `agno_`) ; `empreintes` et `comparer` ; `ecriture` (`BEGIN IMMEDIATE` sous SQLite, verrou consultatif nommé sous Postgres) pour toutes nos écritures ; nos tables en `STRICT` sous SQLite, avec leurs `CHECK` ; les index de 5.8 et la migration 3 ; trois anomalies corrigées (`Differes.prendre`, `Rappels.marquer` et `etat`, `Regles.apprendre`) |
| `noyau/envois.py` | un rappel échu relu et marqué sous le verrou de la personne : il ne part qu'une fois |
| `atelier/forfaits.py`, `atelier/alertes.py` | leurs écritures par `ecriture` ; une recharge par facture (verrou sur la référence) ; leurs colonnes JSON marquées |
| `tests/test_portabilite.py` | l'aller et retour entre les moteurs (les quatre sens), les tables vidées, l'export abîmé refusé sans rien changer, le format 1 relu, les tables hors liste, l'instantané de l'export, les empreintes, `deleted_at`, les gardes de SQLite, les écarts de sémantique |
| `tests/test_anomalies.py` | les anomalies de 5.7, et la double recharge, sur les deux moteurs |
| `tests/test_plans.py`, `tests/plans_du_tour.py` | des tours de bout en bout (webhook, Agno, nos tables, un faux modèle), chaque instruction passée à `EXPLAIN QUERY PLAN` ; la migration 3 sur une base d'avant, sur les deux moteurs |
| `banc/aller_retour_neon.py` | l'aller et retour Neon, SQLite, Neon sur une branche, sans rien afficher que des noms de tables, des comptes et des durées |
| `banc/mesure_verrous.py`, `banc/mesure_index.py` | les attentes de verrou et le retard de la boucle asyncio ; les index avant et après |
| `docs/base-cloudflare/README.md` | 1.2, 2.3, 5.5, 5.7, 5.8, 6.4 mis à jour ; ADR-009 à 011 ; R5, R10 modifiés, R24 à R26 nouveaux |
| `docs/base-cloudflare/mesures/` | les mesures de cette phase (quatre fichiers datés du 28.11.2026) |

Commits sur `megga/base-phase-2-1daff2` (base : `megga/base-phase-1-2ec938`, PR 254) : `1e463a4`, `d88311c`, et ceux de la relecture et du compte rendu.

## 2. Mesuré

Lieu, sauf mention : le Mac de développement (Apple M, macOS), Python 3.12.13, SQLite 3.53.1 (3.46.1 dans l'image de production, vérifié par `docker run ... python -c "import sqlite3"`), Postgres 17.12 local (Docker, `postgres:17`), Litestream 0.5.18 (`litestream-0.5.18-darwin-arm64.tar.gz`, SHA-256 `6d3e0875e5416628ef3d274e8f7bb0ecc2a19cbbe76b9ba43efe9901d82a5c84`, vérifié). Date : 28.11.2026.

### 2.1 Les anomalies, avant et après

Commande : `pytest tests/test_anomalies.py`, sur ce code (« après ») et sur le code de la phase 1 (« avant » : `git archive 01e96f4`, les mêmes essais, `PYTHONPATH` sur l'ancien code), sur SQLite et sur Postgres. Chaque essai lance les écritures au même instant (une barrière), vingt fois pour celles qui se répètent.

| Anomalie | Avant, SQLite | Avant, Postgres | Après, les deux |
|---|---|---|---|
| Mise à jour perdue d'un abonnement (`fusionner_stripe`, le webhook et un lien au même instant) | **perdue** (le champ du second écrasé) | tenue (`FOR UPDATE`) | tenue ; la seconde écriture attend la première (0,3 s dans l'essai) |
| Double recharge (la même facture livrée trois fois au même instant) | **3 recharges** | **3 recharges** | 1 |
| Deux tours d'une session au même instant (8 fils, 40 tours) | tenue | tenue | tenue : 40 rangs distincts |
| Double prise d'un différé | **chaque message pris deux fois** | **chaque message pris deux fois** | chacun une fois, aucun perdu |
| Double réservation d'une proposition | tenue | tenue | tenue |
| Double envoi d'un rappel (deux passages au même instant) | **2 envois** | **2 envois** | 1 |

### 2.2 Les attentes de verrou et la boucle asyncio

Commande : `.venv/bin/python banc/mesure_verrous.py <dossier> <litestream> <Postgres local>`, 15 s par mesure. Résultat : [mesures/verrous-2026-11-28.json](mesures/verrous-2026-11-28.json).

| Mesure | SQLite | Postgres |
|---|---|---|
| Contention : 4 fils qui écrivent sans répit (le fil, un état, la fusion d'un abonnement) | 9 090 transactions/s ; une transaction : p50 0,10 ms, p99 0,42 ms, **max 3,26 s** ; l'attente de `BEGIN IMMEDIATE` : p99 0,015 ms, max 3,26 s | 2 311 transactions/s ; p50 1,6 ms, p99 3,9 ms, max 97 ms |
| Mises à jour perdues sous cette charge | 0 (45 451 fusions faites, 45 451 comptées) | 0 (11 551 sur 11 551) |
| Boucle asyncio seule (Agno écrit un tour toutes les 50 ms, en synchrone) | retard : p95 1,2 ms, max 24 ms | |
| Boucle avec un voisin à 20 écritures par seconde (une charge plausible, déjà haute) | retard : p95 1,2 ms, p99 2,6 ms, max 4,4 ms ; attente du voisin : max 3,1 ms | |
| La même, Litestream recopiant (sync-interval d'une seconde) | retard : p95 1,2 ms, p99 2,8 ms, **max 25 ms** ; 24 fichiers recopiés | |
| Boucle avec un voisin qui écrit sans répit (la saturation) | retard : p95 15 ms, p99 84 ms, max 360 ms | retard : p95 1,8 ms, max 17 ms |
| La même, Litestream recopiant | retard : p95 120 ms, p99 1,48 s, **max 3,65 s** | |

Lecture : à la charge d'un client, ni `BEGIN IMMEDIATE` ni le verrou de SQLite ne se voient. À saturation, le gestionnaire d'attente de SQLite, qui dort par paliers jusqu'à 100 ms, est inéquitable, et Agno, qui écrit en synchrone sur la boucle, la bloque pendant qu'il attend ; les points de contrôle de Litestream l'aggravent (R24, ADR-009).

### 2.3 Les index de 5.8, avant et après

Commande : `.venv/bin/python -I banc/mesure_index.py <dossier> <Postgres local>`. Des données fabriquées : 200 000 messages du fil (20 000 d'une même personne), 50 000 rappels passés et 20 en attente, 300 000 lignes du journal. Médiane de 200 passages. Résultat : [mesures/index-2026-11-28.json](mesures/index-2026-11-28.json).

| Requête | SQLite, avant | après | Postgres, avant | après |
|---|---|---|---|---|
| Le fil d'une personne (relu à chaque tour) | 1,76 ms (tri de tous ses messages) | 0,07 ms | 0,48 ms | 0,33 ms |
| Les rappels échus (chaque passage des rappels) | 22,1 ms (tous les rappels passés) | 0,017 ms | 3,2 ms (**parcours entier**) | 0,19 ms |
| Le prochain rappel | 23,3 ms | 0,013 ms | 6,4 ms | 0,22 ms |
| Les rappels d'une personne (le Contexte) | 1,06 ms | 1,05 ms | 0,85 ms | 0,73 ms |
| La purge du journal | 2,1 ms | 2,1 ms | 7,3 ms | 7,1 ms |
| Les délais du journal (le suivi) | 1,33 ms | 0,09 ms | 0,69 ms | 0,35 ms |
| Les alertes du journal | 0,63 ms | 0,09 ms | 0,50 ms | 0,42 ms |

### 2.4 Les plans d'un tour

Commande : `PYTHONPATH=tests .venv/bin/python tests/plans_du_tour.py <base>` (et `tests/test_plans.py`). Trois tours pour deux personnes, puis un passage des rappels, par l'application entière, le client d'exemple réglé comme Four Seasons Properties pour ce qui touche la base (le fil relu, un historique de 40 tours, la mémoire par les outils), un faux modèle. Résultat : [mesures/plans-tour-2026-11-28.json](mesures/plans-tour-2026-11-28.json).

- 30 instructions distinctes ; **aucune ne parcourt une table du client**. Les deux seuls `SCAN` sont sur `sqlite_master` (Agno y regarde si une table existe : le catalogue de SQLite).
- Restent des tris sur une partie (« TEMP B-TREE ») : les rappels et les différés d'une personne, la fin du tri du fil (les lignes de même heure), et les tours d'une session chez Agno, qui lit tous les tours de la session à chaque tour (le choix d'Agno, borné par la durée d'une session).

### 2.5 La portabilité

| Mesure | Commande | Résultat |
|---|---|---|
| Aller et retour entre les moteurs (SQLite et Postgres, les quatre sens), une base remplie dans toutes nos tables et celles d'un tour d'Agno, avec des valeurs qui piègent | `pytest tests/test_portabilite.py` | empreintes identiques à chaque étape, sur toutes les tables |
| Une base fabriquée de 550 020 lignes (99 Mio) : SQLite, puis Postgres local | `stockage.exporter`, `importer`, `empreintes` | empreintes identiques ; export 2,9 s, import dans Postgres 7,8 s, empreintes 4,1 s sur chaque moteur |
| `VACUUM INTO` d'une base de 96 Mio | `sqlite3` | 0,2 s, quand l'export entier en prend 5,5 : la lecture ne retient plus le WAL que 0,2 s |
| Export tronqué, coupé, une ligne en moins ou en plus, suivi d'autre chose | `pytest` | refusé ; la cible inchangée (empreintes) |

### 2.6 L'aller et retour sur Neon

Sur l'accord de Julien (28.11.2026, dans cette session) : la branche `base-phase-2-megga-estates` (`br-rapid-frost-ba5osx5k`), du projet `calm-king-39242423`, créée depuis la branche par défaut à 10 h 24 UTC, **sans expiration** (vérifié : aucun champ `expires_at`), point d'accès `ep-dark-resonance-bamp70kr` (`aws-eu-central-1`). Commande : `.venv/bin/python -I banc/aller_retour_neon.py /Users/megga/megga-agents/.env.local <hôte de la branche> megga_estates <dossier> <sortie>`. Résultat : [mesures/aller-retour-neon-2026-11-28.json](mesures/aller-retour-neon-2026-11-28.json).

| Étape | Premier passage (la base telle quelle) | Second passage (3 relevés et 2 règles fabriqués ajoutés à la branche) |
|---|---|---|
| Tables, lignes | 23 tables portables, 35 lignes (aucune table laissée) | 40 lignes |
| Empreintes Neon, SQLite | identiques sur toutes les tables | identiques |
| Empreintes Neon, Neon (après le retour dans des tables vidées) | identiques sur toutes les tables | identiques |
| Insertion dans chaque table à clé auto-incrémentée, puis annulée | `megga_releves`, `megga_regles` : réussie, au-dessus du maximum ; `megga_recharges` : absente d'une base de client | réussie, au-dessus du maximum (3 et 2 lignes) |
| Durées | empreintes 5,6 s ; export 5,3 s ; import SQLite 0,26 s ; import dans la branche 47 s | 9,5 s ; 9,2 s ; 0,29 s ; 35 s |
| Copies locales | effacées | effacées |

L'import dans la branche est long pour 35 lignes : il fait des centaines d'allers et retours (la création des tables qui manquaient, la lecture du catalogue, 33 tables vidées, les séquences) depuis ce poste jusqu'à Francfort. Les lignes fabriquées sont retirées de la branche après le second passage. La migration 3 (les index) jouée ensuite sur la branche : version 2 à 3 en 1,1 s, les cinq anciens index remplacés par les trois nouveaux, rejouée sans effet.

### 2.7 Les suites

| Suite | Commande | Résultat |
|---|---|---|
| Le noyau sur SQLite | `.venv/bin/python -m pytest -q` | 715 réussis, 9 sautés (695 et 8 avant la phase) |
| Le noyau sur Postgres 17 local | `TEST_POSTGRES_URL=... .venv/bin/python -m pytest -q` (une base neuve) | 755 réussis, 7 sautés (718 et 7 avant) |
| L'amorce avec le vrai Litestream | `MEGGA_LITESTREAM_ESSAI=<binaire> .venv/bin/python -m pytest -q tests/test_amorce.py` | 15 réussis |

## 3. Estimé et à vérifier

- **Estimé** : la charge d'un client, quelques transactions d'écriture par seconde (Four Seasons : 16 tours par jour en moyenne, 36 au plus, phase 0) ; la mesure « plausible » à 20 écritures par seconde la dépasse largement.
- **Estimé** : l'import d'un retour arrière (6.2, étape 8) depuis un conteneur de Cloudflare en Europe, plus proche de Neon que ce poste : de l'ordre de 10 à 20 s pour une petite base (des allers et retours plus courts). À mesurer à la répétition de la phase 4.
- **À vérifier** : les transactions d'Agno lui-même gardent le mode de pysqlite ; leurs garanties sont les siennes (des écritures conditionnelles, le rang dans l'`INSERT`). Seul le rang d'un tour est essayé ici ; les tours d'une même personne passent l'un après l'autre dans le noyau (un verrou par personne).
- **À vérifier** : l'effet des points de contrôle de Litestream sur une vraie charge de client, en phase 3 (le client des exercices), avec l'alerte « verrou d'écriture attendu ».
- **À vérifier** : la collation des bases Neon (le tri de `lower()` et de `ORDER BY` dépend de la locale de la base) : sans effet sur nos empreintes (`COLLATE "C"`), à lire avant la phase 4 si un tri de texte par la base devait se montrer.

## 4. Les critères de sortie (plan, section 7)

| Critère | État |
|---|---|
| Un aller et retour Neon, SQLite, Neon, sur une branche Neon de `megga-estates` créée sans expiration sur l'accord de Julien : empreintes identiques sur toutes les tables | **tenu** (2.6), deux fois |
| Suivi d'une insertion dans chaque table à clé auto-incrémentée | **tenu** : `megga_releves` et `megga_regles` sur la branche, au-dessus d'un vrai maximum au second passage ; `megga_recharges`, absente d'une base de client, essayée sur les deux moteurs en local (`test_apres_l_import_chaque_cle_auto_incrementee_continue`) |
| Les essais d'anomalies au vert sur les deux moteurs, attentes de verrou mesurées | **tenu** (2.1, 2.2) |
| Aucune requête d'un tour qui parcourt une table entière | **tenu** (2.4), vérifié à chaque passage de la suite (`tests/test_plans.py`) |

Les livrables : `importer` (tables vidées, séquences, liste explicite, `deleted_at`) ; l'export par `VACUUM INTO` ; `stockage.empreintes` ; les essais d'anomalies ; les contraintes, les index, `EXPLAIN QUERY PLAN` ; les écarts de sémantique : tous faits.

## 5. Les risques

### 5.1 La relecture indépendante

À compléter après la relecture.

### 5.2 Le registre

Mis à jour dans le plan (section 9) : R5 et R10 modifiés ; R24 (la boucle bloquée par le verrou de SQLite à saturation), R25 (une sauvegarde au format 2 refusée par l'image précédente) et R26 (la migration 3 change la base Postgres de chaque client au premier démarrage) nouveaux.

**Ce que j'ai cherché contre mes propres choix.**
- **Le mode de défaillance** : à saturation, une écriture qui attend plus de 5 s (`busy_timeout`) échoue (« database is locked ») ; mesuré 3,3 s au plus, sous la limite, mais sans marge garantie. Avant cette phase, la même écriture attendait aussi, seulement plus tard (à sa première écriture). Le journal le dit au-delà d'une seconde.
- **Le mode de défaillance** : un import refusé garde les tables vides que `preparer` a créées avant sa transaction (et leurs versions dans `agno_schema_versions`) ; aucune donnée ne change. Écrit dans l'essai.
- **Le coût caché** : l'import tient le verrou d'écriture (ou, sous Postgres, les tables vidées) pendant toute sa durée : 35 à 47 s sur la branche depuis ce poste. Il ne se fait que pendant un gel. L'export par `VACUUM INTO` double la place de la base sur le disque le temps de la copie (phase 1, question des seuils) ; les empreintes lisent toute la base (4,1 s pour 99 Mio).
- **Le coût caché** : `BEGIN IMMEDIATE` fait tenir le verrou d'écriture pendant les lectures d'une transaction d'écriture ; mesuré sans effet à une charge plausible.
- **La contradiction** : le plan disait « la recette de SQLAlchemy pour pysqlite » ; elle romprait les transactions qu'Agno ouvre lui-même (`BEGIN IMMEDIATE` dans `append_transcript_entries`). Seules nos transactions la suivent (ADR-009), et le plan est corrigé (5.5).
- **La contradiction** : le plan disait que sous SQLite seul `BEGIN IMMEDIATE` remplaçait le verrou d'Agno sur le rang d'un tour ; Agno le calcule dans l'`INSERT` même. Le plan est corrigé (1.2).
- **La contradiction** : le prompt interdit d'ouvrir l'export d'un vrai propriétaire hors de son conteneur ; l'aller et retour l'a fait sur ce poste, sur l'accord explicite de Julien, dans un dossier privé effacé à la fin (vérifié).

## 6. Ce que Julien doit décider avant la phase suivante

1. **Le « go » de la phase 3** (la fiabilité : le client des exercices, sur son accord, puis les exercices chronométrés).
2. **La branche Neon `base-phase-2-megga-estates`** : la garder pour la phase 4 (une source de répétition), ou la supprimer (sur son accord écrit pour cette suppression). Elle porte aussi une copie de `four_seasons_properties`, `neondb` et `megga_atelier`, comme toute branche du projet. Son calcul s'endort après 5 minutes sans connexion.
3. **R24** : accepter qu'à saturation la boucle puisse attendre quelques secondes, avec l'alerte, ou demander dès maintenant la base asynchrone d'Agno (un chantier à part).
4. **La migration 3** part avec le prochain déploiement de l'image (« Fusionne et déploie ») : elle change les index de la base Neon de chaque client à son premier démarrage (R26).
5. Restent ouvertes, de la phase 1 : les seaux `megga-recopies-eu` et `-us`, la migration D1 `0005`, le sort du banc, Litestream sous un autre utilisateur, les seuils de taille.
