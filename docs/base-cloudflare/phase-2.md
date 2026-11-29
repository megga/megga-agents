# Phase 2 : la portabilité et les outils de migration, compte rendu

28.11.2026. Plan : [README.md](README.md), sections 5.7, 5.8, 6.2 et 7. Prompt : [prompt.md](prompt.md). Fusionné dans `main` le 29.11.2026 (PR 255) et déployé le même jour, sur l'ordre de Julien ([phase-4.md](phase-4.md), 5.12). Neon : une branche de `megga-estates` créée sur l'accord de Julien (section 2.6) ; pendant la phase, la production n'est pas touchée, Four Seasons Properties non plus (sa base est copiée dans la branche par Neon, personne ne s'y est connecté).

**État : fini** ; la phase 3 a suivi, sur le « go » de Julien du 28.11.2026. Les trois critères de sortie sont tenus (section 4).

## 1. Ce qui est fait

| Fichier | Rôle |
|---|---|
| `noyau/stockage.py` | `exporter` au format 2 (les tables dans l'en-tête, une ligne de fin qui les compte), lu à un seul instant : une copie prise par `VACUUM INTO` sous SQLite, `REPEATABLE READ` en lecture seule sous Postgres ; `importer` dans des tables vidées, en une transaction, séquences remises, refus d'un export tronqué ; une liste explicite de tables (`megga_`, `agno_`) ; `empreintes` et `comparer` ; `ecriture` (`BEGIN IMMEDIATE` sous SQLite, verrou consultatif nommé sous Postgres) pour toutes nos écritures ; nos tables en `STRICT` sous SQLite, avec leurs `CHECK` ; les index de 5.8 et la migration 3 ; trois anomalies corrigées (`Differes.prendre`, `Rappels.marquer` et `etat`, `Regles.apprendre`) |
| `noyau/envois.py`, `noyau/app.py`, `noyau/tour.py`, `noyau/autour.py`, `noyau/oral.py` | un rappel réservé dans la base avant l'envoi par un bail daté (`reserve_le`), rendu s'il échoue, repris après 10 minutes s'il est resté réservé : il ne part qu'une fois, d'un processus à l'autre ; le propriétaire gardé dans la base au premier démarrage ; les journaux d'erreurs sans valeur de la base (`stockage.message`) |
| `noyau/amorce.py` | une copie d'export laissée par un export interrompu effacée au démarrage |
| `atelier/forfaits.py`, `atelier/alertes.py` | leurs écritures par `ecriture` ; le statut d'un abonnement lu et écrit dans une transaction ; une recharge par facture (verrou sur la référence, index unique pour une base neuve) ; leurs colonnes JSON marquées |
| `tests/test_portabilite.py` | l'aller et retour entre les moteurs (les quatre sens), les tables vidées, l'export abîmé refusé sans rien changer, le format 1 relu, les tables hors liste, l'instantané de l'export, les empreintes, `deleted_at`, les gardes de SQLite, les écarts de sémantique |
| `tests/test_anomalies.py` | les anomalies de 5.7, et la double recharge, sur les deux moteurs |
| `tests/test_plans.py`, `tests/plans_du_tour.py` | des tours de bout en bout (webhook, Agno, nos tables, un faux modèle), chaque instruction passée à `EXPLAIN QUERY PLAN` ; la migration 3 sur une base d'avant, sur les deux moteurs |
| `banc/aller_retour_neon.py` | l'aller et retour Neon, SQLite, Neon sur une branche, sans rien afficher que des noms de tables, des comptes et des durées |
| `banc/mesure_verrous.py`, `banc/mesure_index.py` | les attentes de verrou et le retard de la boucle asyncio ; les index avant et après |
| `docs/base-cloudflare/README.md` | 1.2, 2.3, 5.5, 5.7, 5.8, 6.4 mis à jour ; ADR-009 à 011 ; R5, R10 modifiés, R24 à R26 nouveaux |
| `docs/base-cloudflare/mesures/` | les mesures de cette phase (quatre fichiers datés du 28.11.2026) |

Commits sur `megga/base-phase-2-1daff2` (base : `megga/base-phase-1-2ec938`, PR 254 ; PR 255) : `1e463a4` et `d88311c` (le code), `0cebd54` (le plan et l'aller et retour Neon), `a6fa810` (les constats de la première relecture), `e5edc84` (le compte rendu), et celui de la seconde relecture.

## 2. Mesuré

Lieu, sauf mention : le Mac de développement (Apple M, macOS), Python 3.12.13, SQLite 3.53.1 (3.46.1 dans l'image de production, vérifié par `docker run ... python -c "import sqlite3"`), Postgres 17.12 local (Docker, `postgres:17`), Litestream 0.5.18 (`litestream-0.5.18-darwin-arm64.tar.gz`, SHA-256 `6d3e0875e5416628ef3d274e8f7bb0ecc2a19cbbe76b9ba43efe9901d82a5c84`, vérifié). Date : 28.11.2026.

### 2.1 Les anomalies, avant et après

Commande : `pytest tests/test_anomalies.py`, sur ce code (« après ») et sur le code de la phase 1 (« avant » : `git archive 01e96f4`, les mêmes essais, `PYTHONPATH` sur l'ancien code), sur SQLite et sur Postgres. Chaque essai lance les écritures au même instant (une barrière), vingt fois pour celles qui se répètent.

| Anomalie | Avant, SQLite | Avant, Postgres | Après, les deux |
|---|---|---|---|
| Mise à jour perdue d'un abonnement (`fusionner_stripe`, le webhook et un lien au même instant) | **perdue** (le champ du second écrasé) | tenue (`FOR UPDATE`) | tenue ; la seconde écriture attend la première (0,3 s dans l'essai) |
| Le forfait changé pendant que Stripe change le statut (`statut` contre `regler`, trouvé par la relecture) | **l'ancien forfait revient** | **l'ancien forfait revient** | le nouveau reste |
| Double recharge (la même facture livrée trois fois au même instant) | **3 recharges** | **3 recharges** | 1 |
| Deux tours d'une session au même instant (8 fils, 40 tours) | tenue | tenue | tenue : 40 rangs distincts |
| Double prise d'un différé | **chaque message pris deux fois** | **chaque message pris deux fois** | chacun une fois, aucun perdu |
| Double réservation d'une proposition | tenue | tenue | tenue |
| Double envoi d'un rappel (deux passages au même instant, dans un processus) | **2 envois** | **2 envois** | 1 |
| Double envoi d'un rappel (deux conteneurs qui se chevauchent, trouvé par la relecture) | **2 envois** | **2 envois** | 1, même quand l'autre conteneur démarre pendant l'envoi ; un rappel resté réservé par un conteneur arrêté repart après 10 minutes ; un rappel différé reste différé |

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

Un troisième passage après la première relecture (le null JSON distinct, les prochaines clés dans l'en-tête), puis un quatrième avec le code final, après la seconde (le propriétaire lu dans la base, la garde des seules données, `lock_timeout` ; l'import a ajouté à la branche la colonne `reserve_le` des rappels), le même jour : 35 lignes, empreintes identiques dans les deux sens sur les 43 tables portables que la branche porte alors (les tables qu'Agno crée, vides), insertions au-dessus du maximum, copies effacées ; import dans la branche 37 à 39 s.

L'import dans la branche est long pour 35 lignes : il fait des centaines d'allers et retours (la création des tables qui manquaient, la lecture du catalogue, 33 tables vidées, les séquences) depuis ce poste jusqu'à Francfort. Les lignes fabriquées sont retirées de la branche après le second passage. La migration 3 (les index) jouée ensuite sur la branche : version 2 à 3 en 1,1 s, les cinq anciens index remplacés par les trois nouveaux, rejouée sans effet.

### 2.7 Les suites

| Suite | Commande | Résultat |
|---|---|---|
| Le noyau sur SQLite, avec le vrai Litestream | `MEGGA_LITESTREAM_ESSAI=<binaire> .venv/bin/python -m pytest -q` | 735 réussis, 7 sautés (698 et 5 à la fin de la phase 1) |
| Le noyau sur Postgres 17 local | `TEST_POSTGRES_URL=... .venv/bin/python -m pytest -q` (une base neuve) | 795 réussis, 7 sautés (718 et 7 à la fin de la phase 1) |
| La porte (inchangée) | `cd porte && npm ci && npm test` | 120 réussis |
| Les anomalies sur le code de la phase 1 | `PYTHONPATH=<code de 01e96f4> pytest tests/test_anomalies.py`, deux moteurs | 11 échecs voulus (2.1) ; deux autres, parce qu'ils essaient `Rappels.relacher`, qui n'existait pas |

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

Faite le 28.11.2026 par une relecture indépendante du code de la phase (sans les conclusions de l'auteur), contre les chemins de perte de données, la concurrence, la compatibilité entre moteurs, la sécurité de l'aller et retour Neon et les essais qui ne prouveraient pas ce qu'ils disent. Elle a vérifié ses constats par des essais locaux, sur SQLite et sur Postgres. 14 constats ; tous traités, chacun avec son essai :

| N° | Constat | Traitement |
|---|---|---|
| 1 | **Grave.** Un export vide (une adresse de source mal tapée crée une base SQLite vide) ou d'un autre client effaçait la cible sans erreur | **corrigé** : une base SQLite absente est une erreur (export, empreintes) ; un export vide ne remplace pas une base pleine sans `forcer` ; le propriétaire dans l'en-tête, vérifié s'il est donné ; sous Postgres, les tables verrouillées pendant l'import ; essai `test_un_export_vide_mal_adresse_ou_d_un_autre_ne_vide_pas_la_cible` ; R27 |
| 2 | La mise à jour perdue restait possible par `statut()` (lu sur une connexion, réécrit sur une autre) | **corrigé** : lu et écrit dans une transaction, `FOR UPDATE` ; essai, rouge sur le code d'avant |
| 3 | Le double envoi d'un rappel n'était empêché que dans un processus | **corrigé** : réservé dans la base avant l'envoi, rendu s'il échoue, relâché au démarrage ; aussi pour les rappels différés ; essais à deux objets `Conversations` |
| 4 | NaN passait sous Postgres, refusé sous SQLite (`json_valid`) : une base ne passerait plus | **corrigé** : NaN et l'infini écrits null dans nos JSON, sur les deux moteurs ; essai |
| 5 | Une date dans une clé (les métriques d'Agno) faisait échouer l'empreinte | **corrigé** : la clé de tri prend la date en ISO ; essai dans les quatre sens |
| 6 | Un NULL SQL devenait un null JSON à l'import, et les empreintes ne le voyaient pas | **corrigé** : distingués par l'export (`IS NULL`), l'import (`none_as_null`, `JSON.NULL`) et les empreintes ; essai dans les quatre sens |
| 7 | `true` et `1` dans un JSON donnaient la même empreinte | **corrigé** : un booléen ne devient 0 ou 1 qu'au premier niveau ; essai |
| 8 | Un export au format 1, coupé à une fin de ligne, remplaçait toute la base | **corrigé** : le format 1 seulement avec `ancien_format=True` ; essai |
| 9 | Sous SQLite, une migration n'était pas une transaction (le DDL hors transaction) | **corrigé** : `ecriture` dans `migrer` ; l'essai d'une étape qui ouvrait sa propre connexion la crée sur celle de la migration ; un nouvel essai de quatre démarrages simultanés a trouvé, et fait corriger, une table créée deux fois au même instant |
| 10 | Sous SQLite, une clé auto-incrémentée effacée était redonnée (« oublie la règle 3 ») | **corrigé** : `AUTOINCREMENT` sur nos trois tables, la prochaine clé dans l'en-tête de l'export, remise à l'import sur les deux moteurs ; essai dans les quatre sens |
| 11 | La copie de `VACUUM INTO` ne vérifiait pas la place libre, et une copie interrompue restait | **corrigé** : refus sans la place de la base et une marge ; l'amorce efface la copie laissée ; essai |
| 12 | Aucune contrainte d'unicité sur la référence d'une recharge (l'image précédente ne prend pas le verrou) | **corrigé en partie** : un index unique partiel pour une base neuve, et l'import vers SQLite refusera un doublon ; une base existante (l'atelier chez Neon) n'est pas changée, pour ne pas faire tomber son démarrage sur un doublon ancien : à voir en phase 5 |
| 13 | `banc/mesure_verrous.py` effaçait le dossier qu'on lui donne | **corrigé** : un dossier neuf seulement |
| 14 | Les erreurs de SQLAlchemy citaient leurs paramètres (des numéros, du texte) | **corrigé** : `hide_parameters=True` |

**La seconde relecture**, le même jour, sur le seul commit des corrections (`a6fa810`), par une relecture indépendante elle aussi. 8 constats, tous traités :

| N° | Constat | Traitement |
|---|---|---|
| 1 | **Grave, introduit par la correction.** Au démarrage, un conteneur relâchait les rappels qu'un autre envoyait encore : le rappel partait deux fois (le chevauchement même que la réservation devait couvrir) | **corrigé** : plus de relâchement au démarrage ; la réservation est un bail daté (`reserve_le`), repris par un autre passage seulement après 10 minutes ; essai : un second conteneur passe pendant l'envoi du premier, rien ne part deux fois |
| 2 | Un rappel différé relâché repartait comme un échu (le modèle Meta payant) | **corrigé** : la réservation ne change plus l'état ; essai |
| 3 | Une tâche annulée laissait le rappel réservé jusqu'au prochain démarrage | **corrigé** : le bail expire de lui-même ; le texte se calcule avant la réservation ; un envoi en échec rend sa réservation ; essais |
| 4 | Une source mal tapée mais démarrée (ses tables de version) passait la garde de l'export vide ; le propriétaire n'était qu'une étiquette | **corrigé** : le propriétaire gardé dans la base (`megga_reglages`, posé au premier démarrage du noyau), lu par l'export, comparé par l'import à celui de la cible ; la garde ne compte que les lignes de données ; essai dans les quatre sens |
| 5 | L'image précédente ne voyait pas l'état « envoi » | **corrigé** par le 1 : l'état ne change plus pendant l'envoi |
| 6 | Le DETAIL de Postgres cite la valeur d'une clé, et entrait au journal par `str(e)` (d'avant la phase) | **corrigé** : `stockage.message` ne garde que le type et la contrainte, dans les journaux d'erreurs du noyau (25 endroits) ; essai |
| 7 | Des essais qui ne prouvaient pas ce qu'ils disaient : les démarrages simultanés ne prouvaient pas la transaction de la migration ; rien ne jouait un démarrage pendant un envoi ; rien ne couvrait une source démarrée | **complétés** : une étape ratée n'écrit rien (son DDL compris) ; les essais des constats 1 et 4 |
| 8 | Mineurs : un booléen seul dans une colonne JSON valait encore 1 ; la restauration d'une sauvegarde au format 1 n'était pas documentée ; `LOCK TABLE` sans délai ; l'export lit les séquences | **corrigés** : `racine=False` pour les colonnes JSON ; `docs/installation-client.md` ; `lock_timeout` de 30 s ; le plan (6.2, étape 2) garde le droit de lire les séquences au gel |

Ce qu'elle a trouvé juste : les nouveaux essais échouent sur le code d'avant ; le passage d'une version à l'autre (une base de la version 2 démarre avec cette image, une base neuve avec l'image d'avant), sur les deux moteurs ; le chemin Postgres de la migration inchangé ; un seul verrou de ligne pour le statut ; les clés jamais remises plus bas ; le null JSON et les dates dans les quatre sens.

Les essais que la première relecture jugeait trop faibles sont complétés (le statut, deux processus pour les rappels, le JSON et le NULL dans les empreintes) ; pour les deux autres (les noms d'index supposés de la version 2, la valeur écrite en dur dans `mesure_index.py`), elle a vérifié à part que la conclusion tient. Ce qu'elle a trouvé juste : la migration 3 depuis de vraies bases de la version 2, l'index partiel avec un paramètre, les cinq coupures d'export, la copie en 0600, le verrou par référence et `DELETE ... RETURNING`, l'absence d'interblocage, `STRICT` et les `CHECK` absents sous Postgres, et les gardes de l'aller et retour Neon.

### 5.2 Le registre

Mis à jour dans le plan (section 9) : R5 et R10 modifiés ; R24 (la boucle bloquée par le verrou de SQLite à saturation), R25 (une sauvegarde refusée par l'autre format), R26 (la migration 3 change la base Postgres de chaque client au premier démarrage) et R27 (un import qui efface la bonne base avec un mauvais export) nouveaux.

**Ce que j'ai cherché contre mes propres choix.**
- **Le mode de défaillance** : à saturation, une écriture qui attend plus de 5 s (`busy_timeout`) échoue (« database is locked ») ; mesuré 3,3 s au plus, sous la limite, mais sans marge garantie. Avant cette phase, la même écriture attendait aussi, seulement plus tard (à sa première écriture). Le journal le dit au-delà d'une seconde.
- **Le mode de défaillance** : un import refusé garde les tables vides que `preparer` a créées avant sa transaction (et leurs versions dans `agno_schema_versions`) ; aucune donnée ne change. Écrit dans l'essai.
- **Le mode de défaillance** (trouvé par la relecture, le plus grave) : l'import, qui vide la cible, faisait confiance à son export. Il vérifie maintenant qu'il n'est ni vide pour une base pleine, ni d'un autre propriétaire, ni tronqué, et qu'il vient d'une base qui existe (R27).
- **Le mode de défaillance** : un rappel réservé par un conteneur arrêté en route repart 10 minutes après sa réservation ; un envoi qui durerait plus de 10 minutes (jamais vu) pourrait partir deux fois. Ma première correction (un relâchement au démarrage) recréait exactement le doublon qu'elle devait empêcher : la seconde relecture l'a trouvé.
- **Le mode de défaillance** : une base d'avant n'a pas encore de propriétaire gardé ; il se pose au premier démarrage de cette image. D'ici là, l'export porte l'étiquette de l'appelant (R27).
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
5. **L'unicité de la référence d'une recharge** dans la base existante de l'atelier (constat 12) : à poser en phase 5, après avoir vérifié qu'aucun doublon n'y est.
6. Restent ouvertes, de la phase 1 : les seaux `megga-recopies-eu` et `-us`, la migration D1 `0005`, le sort du banc, Litestream sous un autre utilisateur, les seuils de taille.
