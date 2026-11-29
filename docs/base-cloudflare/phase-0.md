# Phase 0 : mesure et preuve, compte rendu

28.11.2026. Plan : [README.md](README.md), section 7. Quatre temps, chacun sur l'accord de Julien : la partie locale (sections 1 à 3) ; la mesure des bases Neon, en lecture seule, Four Seasons Properties compris, annoncé avant (section 4) ; le banc de l'option A sur Cloudflare (sections 5 et 6) ; le banc de l'option B, après la décision (section 8). Rien n'est écrit chez Neon. Rien n'est déployé dans `megga-agents` ; le code du noyau n'est pas modifié. Fusionné dans `main` le 29.11.2026 (PR 253), sur l'ordre de Julien.

## 1. Ce qui est fait

| Fichier | Rôle |
|---|---|
| `banc/src/index.js`, `banc/wrangler.jsonc` | le Worker de banc `megga-agents-banc` (jamais `megga-agents`). Option A : l'objet `Cellule` en SQLite, les routes `/v1/requete`, `/v1/lot`, `/v1/sante`, la liste blanche, l'idempotence, la génération, la correspondance des erreurs, l'entrée `Passerelle` des interceptions. Option B : l'entrée `Reserve` (section 8). Les commandes du banc, derrière un jeton |
| `banc/passerelle.py` | le pilote DB-API 2.0 (`qmark`) et le dialecte `sqlite+passerelle` de l'option A, gardé comme trace, hors du noyau |
| `banc/conteneur/banc.py` | le programme de mesure du conteneur de l'option A |
| `banc/conteneur/amorce.py`, `banc/conteneur/b.py` | l'amorce et le programme de mesure du conteneur de l'option B (section 8) |
| `banc/pytest_passerelle.py` | un greffon qui rejoue toute la suite du noyau à travers la passerelle locale, sans changer un essai ni le noyau |
| `banc/tour_agno.py` | le nombre d'instructions et le temps de base d'un tour d'Agno, modèle simulé |
| `banc/mesure_neon.py` | les volumes des bases Neon, en lecture seule (session `default_transaction_read_only`, vérifiée avant toute requête), sans jamais afficher l'adresse ni une ligne |

## 2. Mesuré

Lieu : Mac de développement, `wrangler dev` 4.162.0 (workerd local, stockage SQLite des Durable Objects), Python 3.12, SQLAlchemy 2.1.8, Agno 3.2.0. Date : 28.11.2026.

**La suite complète** (`PYTHONPATH=banc .venv/bin/python -m pytest -p pytest_passerelle -q`) :

| | SQLite local | Passerelle |
|---|---|---|
| Essais | 681 passés, 5 sautés | 678 passés, 3 échoués, 5 sautés |
| Durée | 33 s | 113 s |
| Appels à la passerelle | | 48 372 |
| Aller et retour (local) | | p50 1,4 ms, p95 2,4 à 3,3 ms, p99 7,7 à 8,6 ms |

Les trois échecs ne viennent pas du pilote : chaque essai écrit ou lit directement le fichier SQLite avec `sqlite3` (`test_noyau.py::test_les_mineurs_du_noyau`, `test_lot5.py::test_essais_sans_memoire_partagee`, `test_lot5.py::test_essai_hors_whatsapp_et_a_part`), ce que le banc redirige ailleurs.

**Limite de cette mesure** : les essais qui ouvrent Agno par `SqliteDb(db_file=…)` contournent le banc et tournent sur un fichier. D'où le banc de tour ci-dessous.

**Un tour d'Agno** (`PYTHONPATH=banc:.:tests .venv/bin/python banc/tour_agno.py 30`) : 7 instructions en médiane (45 au premier tour, qui crée les tables), 10,9 ms de base en médiane, 88 ms au plus. Ce chiffre ne compte que la part d'Agno : les tables du noyau (`megga_etats`, contacts, fil, journal) s'y ajoutent dans un vrai tour. **Estimé** : 15 à 30 instructions par tour en tout.

**La sémantique dans l'objet** :

| Essai | Résultat |
|---|---|
| `UNIQUE`, `CHECK (json_valid(...))`, `FOREIGN KEY` | refusés, rendus `IntegrityError` |
| `DELETE ... RETURNING`, `INSERT ... ON CONFLICT DO UPDATE ... RETURNING`, `json_extract` | acceptés |
| Lot de deux instructions dont la seconde viole `UNIQUE` | rien d'écrit (tout ou rien) |
| Écriture rejouée avec la même clé `idem` | réponse d'origine, rien d'écrit deux fois |
| `PRAGMA table_info`, `index_list`, `foreign_key_list` sur `main` | acceptés |
| `PRAGMA temp.table_info` | **refusé par la plateforme** (`SQLITE_AUTH`) ; le dialecte ne lit plus que `main` |
| `PRAGMA foreign_keys` | **actif par défaut** (1) |
| `ATTACH`, `BEGIN`, deux instructions, `__cf_kv` (toute casse), `PRAGMA journal_mode` | refusés par la passerelle (la relecture a trouvé un contournement : section 8) |
| BLOB | aller et retour intact |
| `'Abc' LIKE 'abc'` | vrai (insensible à la casse ASCII, comme prévu) |

**`rollback()` sans effet après écriture** : 2 sur toute la suite, tous deux dans `Nonces.nouveau` (`stockage.py`) : la purge des vieux nonces reste faite quand l'insertion échoue sur un doublon. Sans conséquence : la purge est juste en elle-même.

## 3. Trouvailles qui changent le plan

Écrites pour l'option A, écartée depuis (section 7). La trouvaille 1 n'a plus d'objet avec l'option B ; la 3 vaut encore (plan, 5.8) ; les autres ne concernaient que la passerelle.

1. **Les transactions d'Agno (le risque principal).** Agno 3.2 (`agno/db/sqlite/sqlite.py`) a 111 transactions, dont 37 à plusieurs instructions et 26 qui écrivent. Quatre sont appelées directement par l'atelier pour les versions des configurations (`atelier/versions.py`) : `upsert_component`, `create_component_with_config` (9 instructions), `upsert_config` (19), `set_current_version` (7). À travers la passerelle, une coupure au milieu laisserait une version à moitié écrite. Les tours des clients ne semblent passer que par des écritures simples (7 instructions par tour, toutes réussies), mais `delete_session`, `upsert_memories` et `update_run_if_matches` sont à plusieurs instructions. Nous ne pouvons pas réécrire Agno. Trois voies, à trancher avant la phase 1 :
   - **a.** un mode « transaction » dans le pilote : les écritures entre `begin` et `commit` partent en un lot à la validation. Correct seulement si le bloc ne relit pas ses propres écritures : à vérifier fonction par fonction dans le code d'Agno ;
   - **b.** l'atelier reste hors passerelle : sa base sur l'option B (SQLite local au conteneur, répliqué vers R2), les clients sur l'option A ;
   - **c.** l'option B pour tout le monde.
2. **Un entier arrive en réel.** Un nombre envoyé par JSON est lié comme `REAL` : `typeof(?)` rend `real` et `? || ''` rend `5.0`. Dans une colonne `INTEGER`, l'affinité le ramène à l'entier (vérifié) ; dans une colonne `TEXT`, une expression ou une comparaison, non. La phase 1 envoie les entiers marqués (`{"$i": "5"}`) et les lie comme entiers côté objet, ou la phase 2 vérifie chaque colonne. À trancher par un essai.
3. **Clés étrangères actives et cascade.** `agno_runs.session_id` est en `ON DELETE CASCADE`. `importer` supprime puis réinsère chaque ligne : réimporter une session efface ses tours avant que l'import ne les remette. Correct si l'export est complet, mais une reprise interrompue perdrait des tours. L'import vers la passerelle se fait donc sur une base vide, jamais en rejeu partiel.
4. **`changes()` est périmé après une lecture** : corrigé dans le banc (comparaison de `total_changes()` avant et après).
5. **Un paramètre lié n'entre pas dans la limite de 100 Ko par instruction** (banc local) : 90 Ko, 150 Ko et 3 Mo passent en paramètre ; 15 Mo sont refusés (`SQLITE_TOOBIG`, au-delà des 8 Mo par ligne). Le plus gros `run_data` mesuré (102 Ko) passe donc. À confirmer sur la plateforme.
6. **Coût en écritures** : chaque écriture par la passerelle écrit aussi sa clé d'idempotence et la génération, soit environ trois lignes facturées pour une. Négligeable au tarif actuel.

## 4. Les bases Neon (mesuré, lecture seule)

Commande : `.venv/bin/python -I banc/mesure_neon.py /Users/megga/megga-agents/.env.local`, le 28.11.2026, sur la branche du projet `calm-king-39242423` que désigne `.env.local`. Durée : moins d'une seconde par base.

| Base | Taille Postgres | Tours (`agno_runs`) | Depuis | `run_data` moyen, compressé / texte | `run_data` max (texte) | Fil | Sessions |
|---|---|---|---|---|---|---|---|
| `four_seasons_properties` | 13,9 Mo | 174 | 16.11.2026 | 18 Ko / 37 Ko | 102 Ko | 469 | 17 |
| `megga_estates` | 9,1 Mo | 6 | 15.11.2026 | 11 Ko / 24 Ko | 38 Ko | 10 | 1 |
| `megga_atelier` | 9,0 Mo | 3 | 22.11.2026 | 4 Ko / 7 Ko | 7 Ko | | 1 |
| `neondb` (le premier essai) | 8,3 Mo | 5 | 15.11.2026 | 4 Ko / 8 Ko | 10 Ko | | 2 |

Environ 8 Mo de chaque base sont les catalogues de Postgres : les données elles-mêmes pèsent quelques centaines de Ko, sauf Four Seasons (`agno_runs` : 3,7 Mo).

**Four Seasons, tours par jour** (11 jours) : 22, 12, 4, 19, 36, 20, 36, 4, 14, 4, 3. En moyenne 16, au plus 36.

**Le facteur TOAST** : le texte de `run_data` est deux fois sa taille compressée par Postgres. Dans SQLite, il garde sa taille de texte.

**Projection** (**estimé** à partir de ces mesures) : à 37 Ko par tour, Four Seasons écrit environ 0,6 Mo par jour à son rythme actuel, soit 0,2 Go par an ; même à 300 tours par jour, 4 Go par an. Sous l'option B, la limite est le disque du conteneur (section 8) : à 300 tours par jour, il serait plein en moins d'un an. La rétention (plan, 2.2) reste aussi utile pour la vie privée.

**La console n'est pas dans cette branche** du projet : sa base est ailleurs (l'adresse se tape en masqué, `console/README.md`). Elle sera mesurée au début de sa phase.

**Pour la migration** : l'export et l'import de toutes ces bases réunies portent sur moins de 10 Mo de données. La bascule de Four Seasons se comptera en secondes de copie, pas en minutes ; la répétition le chiffrera.

## 5. Le banc sur Cloudflare (mesuré)

Déployé le 28.11.2026 sur l'accord de Julien : le Worker `megga-agents-banc`, à part de la production, sans aucun client. Une « cellule » imite celle d'un client : un objet en juridiction UE qui garde la base SQLite et pilote un conteneur `basic` (image `python:3.12-slim`), lequel atteint la base par l'interception sortante `http://base.megga`. Le programme de mesure (`banc/conteneur/banc.py`) tourne dans le conteneur. L'entrée publique n'accepte que les commandes du banc, derrière un jeton ; sans jeton, tout est refusé (401 vérifié, aucune route SQL publique).

**Dix placements** (temps en ms ; « objet ↔ conteneur » : aller et retour direct, sans la passerelle ; « Neon » : établissement d'une connexion TCP depuis le même conteneur vers l'hôte Neon, sans identifiant, soit un aller et retour réseau) :

| N° | Essai | Conteneur | Objet (base) | Démarrage | Objet ↔ conteneur | Lecture p50 / p95 | Écriture p50 | Tour de 25 p50 / p95 | Neon |
|---|---|---|---|---|---|---|---|---|---|
| 1 | complet | Madrid (mad01) | Varsovie | 875 | | 55,7 / 60,2 | 79,0 | 1 600 / 1 666 | 37,4 |
| 2 | après déploiement | Madrid (mad01) | Varsovie | déjà allumé | 51 | 56,0 / 59,8 | 78,2 | 1 556 / 1 590 | 38,0 |
| 3 | redémarrage | Amsterdam (ams01) | Varsovie | 1 075 | 29 | 31,8 / 35,3 | 55,6 | 1 016 / 1 075 | 13,3 |
| 4 | redémarrage | Madrid (mad01) | Varsovie | 1 130 | 49 | 53,6 / 59,2 | 75,0 | 1 530 / 1 545 | 37,5 |
| 5 | redémarrage | Amsterdam (ams01) | Varsovie | 924 | 27 | 33,1 / 38,9 | 56,8 | 1 023 / 1 134 | 14,8 |
| 6 | conteneur forcé en Europe de l'Est | Zurich (zrh02) | Varsovie | 1 210 | 25 | 29,9 / 33,3 | 53,2 | 921 / 967 | 18,9 |
| 7 | conteneur forcé en Europe de l'Est | Francfort (fra17) | Varsovie | 901 | 23 | 27,8 / 32,7 | 50,7 | 890 / 929 | 4,1 |
| 8 | objet indiqué en Europe de l'Ouest | Francfort (fra17) | Vienne | 659 | 14 | 18,5 / 19,9 | 34,9 | 596 / 600 | 5,9 |
| 9 | objet indiqué en Europe de l'Ouest | Amsterdam (ams23) | Vienne | 913 | 27 | 29,1 / 40,2 | 46,1 | 932 / 1 050 | 12,5 |
| 10 | objet indiqué en Europe de l'Ouest | Francfort (fra17) | Vienne | 787 | 14 | 18,8 / 20,8 | 35,5 | 603 / 640 | 5,3 |

Le lieu du conteneur vient de ses variables `CLOUDFLARE_LOCATION` et `CLOUDFLARE_REGION` ; celui de l'objet, de la trace publique de Cloudflare appelée depuis l'objet (un indice fort, pas une preuve). Essai 1, en détail : lecture par clé 56,2 ms, douze dernières lignes d'une personne 58,6 ms, mise à jour 78,4 ms, insertion de 37 Ko (la taille d'un `run_data` moyen) 86,0 ms, lot de 5 insertions 82,6 ms ; premier appel après le démarrage 232 ms.

**Ce que disent ces chiffres**

1. **La distance fait tout.** La passerelle coûte 2 à 6 ms de plus que l'aller et retour direct entre l'objet et son conteneur. Le reste est le trajet entre deux villes.
2. **Le conteneur n'est jamais à côté de son objet.** Sur dix démarrages : Madrid, Amsterdam, Zurich, Francfort, pour un objet à Varsovie puis à Vienne. La documentation le confirme : « A Container and its associated Durable Object are not guaranteed to run in the same location », y compris avec le mode `durable_object` (en bêta). Forcer le conteneur en Europe de l'Est l'a envoyé à Zurich et Francfort ; indiquer l'Europe de l'Ouest pour l'objet l'a placé à Vienne.
3. **Une écriture coûte 16 à 24 ms de plus qu'une lecture** : la plateforme ne répond qu'une fois l'écriture rendue durable.
4. **Neon est plus rapide depuis le même conteneur, dans tous les cas** : de 1,5 fois (Madrid) à près de 7 fois (Francfort). Le critère « pas pire que Neon » échoue partout.
5. **Un tour de 25 instructions prend de 0,6 à 1,6 s de base**, contre 150 ms visés.

**Autres résultats**

- **L'interception survit au redémarrage de l'objet** : après un déploiement fait avec `BANC_REENREGISTRER=0`, l'objet a redémarré sans la reposer, le conteneur tournait encore à Madrid, et le SQL est passé (100 lectures, 56,3 ms en médiane). Après un second déploiement, le constructeur la repose sans erreur (essai 2).
- **Le démarrage d'un conteneur prend moins d'une à 1,2 s** (image déjà tirée), sans compter le démarrage du noyau.
- **Le mode de placement `default`, celui de la production aujourd'hui, est marqué « deprecated »** dans la documentation. Sans lien avec la base, mais la porte devra passer au mode `durable_object` un jour.
- **La production paie déjà cette distance avec Neon** : depuis un conteneur à Madrid, chaque instruction coûte environ 38 ms ; à Francfort, 4 à 6 ms. Le temps de base d'un tour, aujourd'hui, dépend donc de l'endroit où le conteneur a démarré.

## 6. Critères de sortie de la phase 0

| Critère | État |
|---|---|
| Toute la suite passe sur le pilote | **tenu en local** (678 sur 681, les 3 restants liés au fichier) |
| p95 d'une instruction de 5 ms au plus | **échoue** : 19,9 à 60,2 ms selon le placement |
| Temps de base par tour au p95 pas pire que Neon, et 150 ms au plus | **échoue** : 0,6 à 1,7 s, toujours plus lent que Neon depuis le même conteneur |
| Mêmes chiffres après trois redémarrages | **échoue** : de 18,5 à 56 ms par lecture selon l'endroit |
| L'interception tient après un déploiement | **tenu** |
| Aucune anomalie de cohérence ; 50 redémarrages forcés sans perte | non faits : sans objet si l'option A est écartée |

## 7. La décision : l'option B

**L'option A, telle qu'écrite (une passerelle SQL, une instruction par aller et retour), ne passe pas.** Ce n'est pas un défaut du protocole, mesuré léger, mais du placement, que nous ne contrôlons pas. À 20 ou 30 instructions par tour, chaque tour paierait 20 ou 30 fois la distance entre deux villes.

Les trois voies examinées :

1. **L'option B, le repli écrit du plan** : la base SQLite dans le conteneur, sur son disque, recopiée en continu vers R2 en juridiction UE, et restaurée à chaque démarrage.
2. **L'option A avec un appel par tour** : une API métier dans l'objet. Il faudrait réécrire `stockage.py` en TypeScript, Agno garderait ses 7 instructions par tour, et tout dépendrait encore du placement. Écartée.
3. **Rester sur Neon** : écarté par Julien le 28.11.2026.

**Décision de Julien, le 28.11.2026 : l'option B, avec son RPO d'environ 1 s** (plan, 2.2) : en cas de panne brutale d'un conteneur, les écritures de la dernière seconde environ peuvent se perdre.

## 8. Phase 0 bis : l'option B sur le banc (mesuré)

28.11.2026, sur le même Worker de banc, une cellule neuve (`b`). Ce qui a été construit :

| Pièce | Rôle |
|---|---|
| `banc/conteneur/amorce.py` | télécharge Litestream 0.5.18 depuis sa release GitHub et **refuse un binaire dont l'empreinte SHA-256 n'est pas celle publiée par GitHub** ; restaure la base ; **refuse d'ouvrir la base si la restauration échoue alors qu'une recopie existe** (repartir à vide ferait de la base vide la recopie la plus récente) ; lance `litestream replicate -exec` et lui relaie SIGTERM |
| `banc/conteneur/b.py` | la base SQLite locale (WAL, `synchronous=NORMAL`), un écrivain continu à lignes numérotées, la vérification après restauration (trous, `integrity_check`, empreinte SHA-256 de chaque ligne aléatoire) |
| `Reserve` (`banc/src/index.js`) | le sous-ensemble de l'API S3 dont Litestream a besoin (listes v1 et v2, lecture avec plages, écriture vérifiée par Content-MD5 quand il est envoyé, suppression par lot, envoi en plusieurs parties : écrit, jamais réussi, voir la relecture plus bas), servi sur le seau R2 par sa liaison, derrière l'interception `http://r2.megga` |
| Seau `megga-agents-banc` | R2, juridiction UE |

**Trois garanties**, sans aucune clé dans le conteneur, avec les limites trouvées à la relecture (plus bas) :

- **Cloisonnement** : la réserve range chaque clé sous le dossier du client de ses props, posées par l'objet. Un conteneur ne peut ni lire ni écrire la recopie d'un autre.
- **Un seul écrivain** : l'objet avance une **époque** à chaque démarrage de conteneur ; la réserve refuse toute écriture d'une époque périmée. Litestream ne protège pas contre deux processus qui recopient au même endroit : cette garde est indispensable.
- **Intégrité en route** : R2 vérifie le Content-MD5 quand Litestream l'envoie (à confirmer par une capture en phase 1).

**Latence locale** (1 000 à 30 mesures par ligne, conteneur `basic`) :

| Instruction | p50 | p95 |
|---|---|---|
| `SELECT 1` | 0,002 ms | 0,002 ms |
| Lecture par clé | 0,007 ms | 0,007 ms |
| Douze dernières lignes d'une personne | 0,013 ms | 0,016 ms |
| Insertion de 1 Ko (une transaction) | 0,028 ms | 0,055 ms |
| Insertion de 37 Ko | 0,113 ms | 0,399 ms |
| **Tour de 25 instructions** | **0,38 ms** | **0,62 ms** |

Contre 600 à 1 600 ms par la passerelle (option A) et, depuis le même conteneur, 100 à 950 ms sur Neon selon le placement.

**Pannes brutales** (`destroy`, l'équivalent d'une machine qui s'éteint), pendant 50 écritures par seconde demandées (30 pour la panne 7 ; des lignes de 50 Ko pour les pannes 6 et 7, aléatoires pour la 7 seulement) :

| Panne | Écritures perdues | Soit | Trous | Intégrité | Redémarrage complet | Dont restauration |
|---|---|---|---|---|---|---|
| 1 | 53 | 1,07 s | 0 | ok | 5,4 s | 2,6 s |
| 2 | 43 | 0,87 s | 0 | ok | 4,2 s | 1,8 s |
| 3 | 31 | 0,62 s | 0 | ok | 4,6 s | 2,2 s |
| 4 | 29 | 0,58 s | 0 | ok | 4,1 s | 1,9 s |
| 5 | 19 | 0,38 s | 0 | ok | 4,8 s | 2,3 s |
| 6 (base de 109 Mo) | 12 | 0,25 s | 0 | ok | 7,7 s | 4,9 s |
| 7 (base de 175 Mo, contenu vérifié) | 11 | 0,40 s | 0 | ok | | 5,8 s |

La perte reste **sous 1,1 s**. La base restaurée est toujours **cohérente** : un préfixe exact de ce qui a été écrit, jamais de trou.

**Arrêts doux** (SIGTERM, comme un déploiement), pendant les mêmes écritures : **aucune perte** sur trois essais (Litestream fait sa dernière recopie avant de s'arrêter ; arrêt en 1,2 à 3 s, redémarrage en 9,4 à 10,5 s).

**Contenu vérifié** : 1 315 lignes aléatoires de 50 Ko, chacune avec l'empreinte SHA-256 de ses données, relues après panne et restauration : **0 fausse**. `integrity_check` : ok.

**Le verrou d'époque** : époque avancée pendant que le conteneur écrit. La réserve refuse aussitôt ses envois (403 dans le journal de Litestream) ; plus aucun fichier n'entre dans R2, alors que l'écrivain local continue.

**Ce que coûte la recopie** : 75 Mo dans R2 pour une base de 175 Mo, dont 66 Mo de données incompressibles (les données réelles, du texte et du JSON, se compressent bien mieux). Le téléchargement de Litestream (0,5 à 0,7 s) disparaîtra quand il sera dans l'image.

**La relecture du 28.11.2026** a trouvé, dans ce prototype, des limites que le plan corrige :

- Le changement d'époque ne protège pas un envoi déjà en cours : l'essai l'a changée entre deux envois, jamais pendant (plan, 5.4, le bail).
- Un conteneur dont l'époque est périmée continue de servir en local (plan, 5.4).
- Le refus de l'amorce ne repose que sur le code de sortie de Litestream : une recopie vide ou tronquée passerait (plan, 5.5, le témoin).
- Le programme de mesure s'arrête aussitôt sous SIGTERM : l'arrêt doux du vrai noyau, qui attend jusqu'à 100 s la fin des tours, n'a pas été essayé (plan, 5.6).
- Dans la réserve : la fin d'un envoi en plusieurs parties échoue sans doute (les guillemets codés `&#34;` ne sont pas décodés) ; un corps `aws-chunked` malformé fait boucler le décodeur ; l'aiguillage exécute des opérations qu'il ne comprend pas ; les curseurs de liste ne sont pas vérifiés (plan, 5.4).
- Le nom du dossier vient du paramètre `?cellule=` des commandes : `b/x` rangerait sa recopie dans celle de `b` (plan, 5.2, familles et incarnation).
- Dans la passerelle de l'option A : un identifiant entre guillemets qui contient `--` contourne la liste blanche, et après un redémarrage de l'objet, une cellule de l'option B peut l'atteindre. Sans objet en production.

**Deux trouvailles d'exploitation**

1. **Après un déploiement, un objet peut garder l'ancienne version du code une à deux minutes.** Observé deux fois : un démarrage lancé juste après `wrangler deploy` a reçu l'ancien programme. Pour la migration : vérifier la version de l'objet (`VERSION_PORTE`) avant de geler ou de basculer un client. C'est aussi ce qui avait faussé un premier essai « aléatoire » : ses lignes étaient en fait répétées (taux de compression mesuré : 0,1 %), d'où une recopie anormalement petite. Aucune donnée ne manquait.
2. **La taille de la base est bornée par le disque du conteneur** (4 Go en `basic`, 8 Go en `standard-1`), et la restauration s'allonge avec elle (environ 5 s pour 175 Mo). Les bases mesurées pèsent quelques Mo et grossissent d'environ 0,2 Go par an au rythme actuel (section 4) : large marge, à surveiller.

## 9. Ce qui reste, et ce qui demande l'accord de Julien

1. **Réécrire le plan pour l'option B** : fait le 28.11.2026 ([README.md](README.md) et [prompt.md](prompt.md)). L'époque du banc y devient le bail (plan, 5.4), après la relecture.
2. **Le Worker de banc reste déployé**, conteneurs arrêtés ; son seau `megga-agents-banc` garde 75 Mo de lignes fabriquées. Les supprimer demande l'accord de Julien (plan, question 8). Son adresse workers.dev reste ouverte derrière un jeton : à fermer, ou le jeton à changer, s'il ne sert pas d'ici la phase 1.
3. **La console** : sa base est ailleurs que dans ce projet Neon ; elle sera mesurée au début de sa phase.
