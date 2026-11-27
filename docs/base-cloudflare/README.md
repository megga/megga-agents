# La base de MEGGA Agents chez Cloudflare : architecture cible et migration depuis Neon

Proposé le 27.11.2026 par Thomas, pour Julien, qui conduit la migration. Rien n'est construit ni déployé : chaque phase s'ouvre et se ferme sur un point d'arrêt de Julien, et la mise en production reste sur « Fusionne et déploie ».

Le prompt d'exécution, à donner tel quel à l'agent qui construit : [prompt.md](prompt.md).

Méthode : celle d'un *Principal Database Engineer*. Les exigences avant la technologie, la charge avant l'optimisation, la mesure avant le réglage, chaque décision structurante écrite en ADR (*Architecture Decision Record*) avec ses alternatives, ses risques et sa validation. Les chiffres marqués **mesuré** viennent du code ou de la documentation de Cloudflare lue le 27.11.2026 ; ceux marqués **estimé** sont des hypothèses que la phase 0 remplace par des mesures.

## 0. En bref

- **Aujourd'hui** : trois familles de bases Postgres chez Neon (projet `calm-king-39242423`, Francfort, Postgres 18) : une base par client (le plan de données), la base de l'atelier (le plan de contrôle), la base de la console. Cloudflare porte déjà les annuaires (D1) et un objet par client (Durable Object, stockage SQLite, en juridiction).
- **Cible recommandée** : une base SQLite par propriétaire unique, **dans son propre Durable Object**. Les données d'un client vont dans la base SQLite de l'objet `AgentEurope` ou `AgentEtatsUnis` qui pilote déjà son conteneur ; celles de l'atelier dans l'objet `Atelier`. D1 reste le magasin des annuaires globaux, R2 celui des archives et des sauvegardes logiques. C'est une architecture en cellules (*cell-based architecture*) : une cellule = un client = un objet = une base, avec un rayon d'impact (*blast radius*) d'un seul client.
- **Le chaînon à construire** : une **passerelle SQL**. Le conteneur Python parle à la base de son objet par une interception sortante (*outbound intercept*) vers une adresse virtuelle, `http://base.megga`, et un pilote SQLAlchemy `sqlite+passerelle`. `noyau/stockage.py` reste le seul module qui parle à la base ; Agno passe par son `SqliteDb`, déjà essayé en intégration continue.
- **Pourquoi** : durabilité synchrone (RPO nul pour une écriture confirmée), restauration à l'instant près sur 30 jours fournie par la plateforme, résidence des données garantie par la juridiction de l'objet, plus aucune base à créer à la main par client, coût marginal quasi nul, et la même fondation que le clone (doc 13 de Clone Agent).
- **Le risque principal** : la passerelle n'a pas de transaction interactive (Cloudflare refuse `BEGIN` dans `sql.exec`). Le code passe à un modèle « une instruction = une transaction, plus des lots atomiques », et une dizaine d'endroits s'adaptent (section 5.6). La **phase 0** (une semaine) le prouve ou l'infirme avec des critères chiffrés ; en cas d'échec, l'option de repli est écrite (SQLite local au conteneur, répliqué en continu vers R2).
- **La migration** : client par client, par vagues, avec une bascule hors ligne de quelques minutes par client. La porte garde déjà les webhooks de Meta pendant qu'un conteneur est arrêté et les rejoue (200 messages, 24 heures) : aucune conversation ne se perd. Réconciliation par comptes et empreintes table par table, retour arrière par la migration inverse avec le même outil.
- **Ce qui ne change pas** : l'installation chez le client (Compose, Helm) et la zone suisse restent sur Postgres. Le code reste bi-moteur, ce que les tests vérifient déjà.

## 1. Le point de départ (mesuré dans le code)

### 1.1 Les familles de données

| Famille | Où aujourd'hui | Écrivain | Contenu principal | Particularités |
|---|---|---|---|---|
| **Plan de données** : une base par client | Neon, une base par client dans le même projet | le seul conteneur du client | une vingtaine de tables `megga_*` (contacts, rappels, fil, états, journal, clés d'API, tables du pack immobilier) et les tables d'Agno (`agno_sessions`, `agno_runs`, `agno_memories`) | pas de colonne de locataire : la base est le locataire ; `personne` sépare les interlocuteurs |
| **Plan de contrôle** : la base de l'atelier | Neon, base à part | le seul conteneur de l'atelier | jetons, réglages, ordres et pilotage des installations, abonnements et recharges Stripe, états des alertes, versions des configurations (`agno_component_configs`) | multi-client par une colonne `client` ; un relevé de pilote par minute garde le calcul Neon éveillé (environ 19 $ par mois, `docs/atelier.md`) |
| **Console** | Neon par `pg` (branche `console-vitesse`, déployée), SQLite en local | le conteneur de la console | Better Auth (comptes, sessions, double authentification), administration, compteurs d'usage, photos en base64 | hors périmètre tant que la réserve sur la console n'est pas levée (section 6.5) |
| **Annuaires** | D1, juridiction UE | les Workers `megga-agents` et `megga-clone` | clients, relevés chiffrés, titulaires du clone | déjà chez Cloudflare, inchangés |
| **État de chaque objet** | stockage de l'objet du client | la porte | secrets du client, webhooks gardés, alertes | déjà chez Cloudflare, cohabite avec la future base |

### 1.2 Les faits qui comptent pour la décision

- **Un seul module** parle à la base : `noyau/stockage.py`, par SQLAlchemy 2.1 (un moteur par adresse), en `postgresql+psycopg` ou `sqlite`. Toutes nos tables sont décrites et versionnées (`megga_schema`, version 2).
- **Le code est déjà portable** : les tests tournent sur SQLite et sur Postgres ; un essai aller et retour Postgres vers SQLite existe (`tests/test_noyau.py`) ; `stockage.exporter` et `stockage.importer` copient un client entier en JSONL typé, rejouable sans doublon.
- **Peu de Postgres dans notre code** : schéma `ai`, un verrou consultatif à la migration, `ALTER COLUMN TYPE`, un `SELECT FOR UPDATE` (abonnements), un instantané `REPEATABLE READ` pour l'export, une lecture JSONB dans le suivi, trois clés auto-incrémentées. Aucune table à nous n'utilise JSONB, tableaux, `timestamptz`, pgvector, sécurité par ligne, `ON CONFLICT` ni `RETURNING`. Les dates sont des secondes depuis l'époque, en nombre flottant.
- **Pas de recherche vectorielle** dans le code : pgvector n'apparaît que dans les plans.
- **Pas de fichier binaire en base** : les médias sont des identifiants Meta, Agno ne garde pas les médias (`store_media=False`).
- **Une seule instance par client** : un objet, un conteneur ; les tours d'une même personne passent l'un après l'autre (verrou par personne, `noyau/tour.py`).
- **Les objets sont déjà en juridiction** : `env.AGENTS_EUROPE.jurisdiction("eu").getByName(client)` (`porte/src/zones.js`). Une base dans l'objet hérite donc de sa juridiction.
- **Ce qui grossit sans limite** : `agno_runs.run_data` (tout le tour, en JSONB), `agno_sessions`, `agno_memories`, `megga_fil`. Aucune purge dans le code.

### 1.3 Ce que Cloudflare offre (documentation lue le 27.11.2026)

| Brique | Faits utiles |
|---|---|
| Durable Objects, stockage SQLite | 10 Go par objet ; restauration à un instant donné sur 30 jours (*PITR*, par signets) ; transactions par `transactionSync`, mais `BEGIN` et `SAVEPOINT` refusés dans `sql.exec` ; `PRAGMA user_version` non supporté ; FTS5, JSON et fonctions mathématiques ; 100 colonnes par table, 8 Mo par ligne, 100 Ko par instruction, 100 paramètres liés ; lignes lues 0,001 $ le million après 25 milliards inclus, écrites 1 $ le million après 50 millions inclus, stockage 0,20 $ le Go-mois après 5 Go inclus |
| Conteneurs | disque éphémère (4 Go en `basic`) ; **interceptions sortantes** : une requête du conteneur vers un nom d'hôte choisi part vers un `WorkerEntrypoint` qui a accès aux liaisons, et peut appeler l'objet du conteneur (identifiant passé en `props`) ; à réenregistrer à chaque démarrage du conteneur et à chaque redémarrage de l'objet |
| D1 | 10 Go par base, 100 000 bases incluses ; juridictions `eu` et `us` ; *Time Travel* 30 jours ; une base ne traite qu'une requête à la fois ; pas de transaction interactive (lots seulement) ; une liaison par base dans la configuration du Worker |
| R2 | juridiction `eu` et `us` ; verrous de rétention de seau pour les sauvegardes immuables |
| Hyperdrive et PlanetScale | Postgres ou MySQL de PlanetScale facturé par Cloudflare depuis juin 2026 ; Hyperdrive est une liaison de Worker, sans intérêt pour un conteneur |
| Vectorize | espaces de noms par locataire, filtres par métadonnées ; pas de juridiction documentée : à ne pas utiliser pour des données de personnes de l'UE sans vérification |

## 2. Les exigences

### 2.1 Fonctionnelles

1. Garder toutes les données de chaque client, sans perte ni doublon, avec la même sémantique qu'aujourd'hui (unicité, comparaisons et échanges conditionnels, purges).
2. Garder le même code pour Cloudflare, la zone suisse et l'installation chez le client (bi-moteur Postgres et SQLite).
3. Exporter et importer un client entier (changement de zone, mode 2, sauvegarde, droit à la portabilité).
4. Effacer une personne sur demande (droit à l'effacement), y compris dans les archives.

### 2.2 Non fonctionnelles (cibles proposées, à valider par Julien)

| Exigence | Cible | Mesure (SLI) |
|---|---|---|
| Durabilité | aucune écriture confirmée perdue (RPO nul) | essais de panne ; comparaison d'export après redémarrage forcé |
| Restauration d'un client à un instant donné | RTO de 15 minutes au plus, sur 30 jours | exercice mensuel chronométré |
| Sauvegarde logique hors plateforme | quotidienne, 35 jours, plus une mensuelle sur 12 mois | taux de réussite des sauvegardes, 100 % |
| Latence d'une instruction, depuis le conteneur | p50 de 2 ms, p95 de 5 ms, p99 de 15 ms au plus | histogramme de la passerelle |
| Temps de base par tour | p95 de 150 ms au plus, et pas pire que sur Neon | instrumentation par tour |
| Disponibilité de la passerelle | 99,9 % par mois (budget d'erreur : 43 minutes) | réponses en erreur / réponses |
| Isolation | aucune lecture ni écriture possible hors de sa propre base, par construction | essai d'intrusion entre deux clients |
| Résidence | toute donnée d'un client de l'UE stockée dans l'UE, idem États-Unis | juridiction de l'objet, du seau R2 |
| Provisionnement | aucune étape manuelle de base pour un nouveau client | parcours « nouveau client » |
| Coût | plus bas que Neon à 10 comme à 100 clients | facture |

### 2.3 Hypothèses et inconnues

- **Estimé** : un tour fait entre 15 et 60 instructions SQL. La phase 0 compte.
- **Estimé** : un `run_data` pèse de 5 à 100 Ko. Attention : Postgres compresse le JSONB (TOAST), SQLite garde le texte tel quel. La taille dans SQLite peut être plusieurs fois celle mesurée par `pg_column_size`. La phase 0 mesure les deux.
- **Inconnu** : la distance réseau entre un conteneur et son objet. La documentation dit que le gestionnaire d'interception tourne sur la machine du conteneur ; l'objet peut être ailleurs dans la juridiction. La phase 0 mesure.
- **Inconnu** : le comportement des `PRAGMA` de réflexion de SQLAlchemy (`table_info`, `index_list`, `foreign_key_list`) dans un Durable Object. La phase 0 vérifie.

## 3. Caractérisation de la charge (*workload characterization*)

| Famille | Profil | Chemin chaud | Lectures / écritures | Croissance |
|---|---|---|---|---|
| Plan de données | OLTP, un seul écrivain, rafales au rythme des messages | à chaque tour : `megga_etats` (plusieurs fois), historique Agno (12 à 40 derniers tours d'une session), mémoire, `megga_contacts`, `megga_fil`, `megga_journal`, `agno_runs` | **estimé** : de 3 à 5 lectures pour 1 écriture | linéaire avec les conversations ; dominée par `agno_runs` et `megga_fil` |
| Plan de contrôle | OLTP faible, multi-client | jeton à chaque requête, relevé de pilote chaque minute, alertes toutes les 5 minutes | écritures régulières de petite taille | faible ; `megga_pilotage` en ajout seul |
| Console | OLTP faible | sessions de Better Auth | lectures surtout | faible |

Modèle de capacité d'un client (**estimé**, à remplacer par la mesure) : `taille ≈ tours par jour × octets par tour × jours gardés + fil`. Par exemple 300 tours par jour, 40 Ko par tour, gardés un an : environ 4,4 Go. Un gros client sans purge approcherait la limite de 10 Go d'un objet en deux ans. D'où une politique de rétention dès la cible (section 5.8).

## 4. Les options pour le plan de données

### 4.1 Les cinq options examinées

- **A. SQLite dans l'objet du client, par une passerelle SQL** (recommandée). La base vit dans le Durable Object qui pilote déjà le conteneur. Le conteneur l'atteint par une interception sortante.
- **B. SQLite local au conteneur, répliqué en continu vers R2** (Litestream ou équivalent). Restauration au démarrage, réplication asynchrone toutes les secondes environ. Aucune modification du code.
- **C. D1, une base par client.** Chaque base demande une liaison déclarée dans la configuration du Worker : un déploiement à chaque nouveau client, environ 5 000 liaisons au plus. L'API REST de D1 passe par la limite de débit de l'API de Cloudflare, exclue pour le chemin chaud.
- **D. Postgres de PlanetScale, facturé par Cloudflare.** Aucun changement de code, mais la base reste hors de l'infrastructure de Cloudflare (une région AWS), avec un coût par base.
- **E. Rester sur Neon** (la référence, *baseline*).

### 4.2 Matrice de décision pondérée

Notes de 1 à 5 ; le total est sur 100.

| Critère | Poids | A | B | C | D | E |
|---|---|---|---|---|---|---|
| Durabilité d'une écriture confirmée (RPO) | 20 | 5 | 2 | 5 | 5 | 5 |
| Simplicité d'exploitation et de provisionnement | 15 | 5 | 3 | 2 | 3 | 2 |
| Effort et risque de construction | 15 | 2 | 4 | 2 | 5 | 5 |
| Latence du chemin chaud | 10 | 4 | 5 | 2 | 3 | 3 |
| Sémantique transactionnelle | 10 | 3 | 5 | 2 | 5 | 5 |
| Résidence des données et isolation | 15 | 5 | 5 | 5 | 3 | 4 |
| Coût à 100 clients | 5 | 5 | 5 | 4 | 2 | 3 |
| Évolutivité (cohérence avec le clone, croissance) | 10 | 5 | 3 | 3 | 2 | 2 |
| **Total** | 100 | **85** | **75** | **65** | **75** | **76** |

Lecture : A l'emporte sur la durabilité, l'exploitation et l'évolutivité ; il paie en effort de construction et en sémantique transactionnelle. **Analyse de sensibilité** : si la latence mesurée en phase 0 tombait à 1, A resterait premier (79). En revanche, deux échecs ne se compensent pas par des points : une perte de cohérence ou une latence hors cible arrête A. Ce sont les critères de sortie de la phase 0 (section 7). La matrice oriente, la phase 0 décide.

## 5. L'architecture cible

### 5.1 Les principes

1. **Un écrivain par partition** (*single-writer per partition*) : chaque base a un seul propriétaire (un client, l'atelier). Les écritures sont sérialisées par l'objet, sans verrou distribué.
2. **Architecture en cellules** : une cellule par client ; une panne, une migration ou une corruption reste dans sa cellule. Pas de base partagée entre clients.
3. **Le stockage suit le calcul** : la base est dans l'objet qui vit avec le conteneur, dans la même juridiction.
4. **Un moteur, deux hébergements** : SQLite chez Cloudflare, Postgres en Suisse et chez le client, derrière le même module.
5. **Intégrité dans la base** : clés, unicité, contraintes `CHECK` dans le schéma, pas seulement dans le code.
6. **Aucun texte de conversation dans les journaux** : la passerelle ne journalise que des empreintes d'instructions, des durées et des nombres de lignes.

### 5.2 La carte des données (*data placement*)

| Données | Magasin cible | Juridiction | Écrit par | Lu par |
|---|---|---|---|---|
| Tables `megga_*` et `agno_*` d'un client | SQLite de son objet `AgentEurope` ou `AgentEtatsUnis` | celle de l'objet (`eu`, `us`) | son conteneur, par la passerelle | son conteneur ; la porte pour les relevés chiffrés |
| Secrets, webhooks gardés, alertes du client | stockage clé-valeur du même objet (inchangé) | idem | la porte | la porte |
| Tables de l'atelier | SQLite de l'objet `Atelier` (« megga ») | `eu` | le conteneur de l'atelier, par la passerelle | l'atelier |
| Annuaires (clients, relevés, titulaires) | D1 (inchangé) | `eu` | les Workers | les Workers, la console |
| Archives froides (tours et fil au-delà de la rétention chaude) | R2, un préfixe par client, JSONL compressé par mois, **sans** verrou de rétention (l'effacement d'une personne doit pouvoir les réécrire) | celle du client | l'objet, à l'alarme | sur demande (export, portabilité) |
| Sauvegardes logiques | R2, seau à part, à verrou de rétention (35 jours, 12 mois pour les mensuelles) | celle du client | l'objet, à l'alarme | restauration |
| Console | à décider (section 6.5) | `eu` | la console | la console |
| Vecteurs (plus tard, si besoin) | dans la base de l'objet : vecteurs en BLOB, recherche exacte par client | celle du client | le conteneur | le conteneur |

### 5.3 Le schéma d'ensemble

```mermaid
flowchart LR
  Meta[Meta, API des logiciels] --> Porte[Worker megga-agents<br/>la porte]
  Porte --> D1[(D1 annuaire<br/>juridiction UE)]
  subgraph Cellule["Cellule d'un client (juridiction eu ou us)"]
    Objet[Objet AgentEurope<br/>secrets, webhooks gardés,<br/>alarmes]
    Base[(SQLite de l'objet<br/>tables megga_ et agno_<br/>PITR 30 jours)]
    Conteneur[Conteneur Python<br/>noyau, Agno]
    Passerelle[Passerelle SQL<br/>WorkerEntrypoint, props = objet]
    Objet --- Base
    Objet -->|démarre, transmet| Conteneur
    Conteneur -->|http://base.megga| Passerelle
    Passerelle -->|RPC| Objet
  end
  Porte --> Objet
  Objet -->|sauvegardes, archives| R2[(R2 en juridiction<br/>verrou de rétention)]
```

### 5.4 La passerelle SQL

**Branchement.** Avant chaque `container.start()`, et dans le constructeur de l'objet quand le conteneur tourne déjà (après un déploiement de la porte), l'objet enregistre :

```js
await ctx.container.interceptOutboundHttp(
  "base.megga",
  ctx.exports.Passerelle({ props: { espace: "AGENTS_EUROPE", juridiction: "eu", objet: ctx.id.toString() } }),
);
```

Le gestionnaire `Passerelle` (un `WorkerEntrypoint` de la porte) ne reçoit du conteneur que du SQL. Il retrouve l'objet par `props`, jamais par un identifiant fourni par le conteneur : **un conteneur ne peut atteindre que sa propre base, par construction** (pas de *confused deputy*). Défense en profondeur : il exige aussi l'en-tête `x-megga-interne` (le jeton interne que le conteneur a déjà).

**Contrat (version 1).**

| Route | Entrée | Sortie | Sémantique |
|---|---|---|---|
| `POST /v1/requete` | `{ sql, params, idem? }` | `{ colonnes, lignes, ecrites, lues, dernier_id, duree_ms }` | une instruction, une transaction (*autocommit*) |
| `POST /v1/lot` | `{ instructions: [{ sql, params }], idem }` | `{ resultats: [...] }` | toutes les instructions dans un `transactionSync` : tout ou rien |
| `GET /v1/sante` | | `{ taille_octets, version_schema }` | sonde |
| `POST /v1/export` | `{ table, apres?, limite }` | une page JSONL triée par clé primaire | pagination par clé (*keyset pagination*) |

**Règles du protocole.**
- **Types** : JSON, avec `{"$b64": "..."}` pour un BLOB ; un entier au-delà de 2^53 est refusé (les nombres de JavaScript), jamais tronqué en silence.
- **Erreurs** : les violations `UNIQUE`, `PRIMARY KEY`, `FOREIGN KEY`, `CHECK` et `NOT NULL` deviennent `IntegrityError` côté Python. C'est vital : notre code s'appuie sur `IntegrityError` pour dédoublonner (`megga_vus`, `megga_nonces`, `megga_medias`, `megga_questions`). Une erreur de syntaxe devient `ProgrammingError`, le reste `OperationalError`, avec un drapeau `reessayable`.
- **Idempotence** (*idempotency keys*, à la manière de Stripe) : toute écriture porte une clé `idem` tirée par le pilote. L'objet garde la réponse dans `_passerelle_idem`, **dans la même transaction que l'écriture**, 15 minutes. Une écriture rejouée après une coupure rend la réponse d'origine sans s'appliquer deux fois.
- **Génération** : chaque écriture incrémente `_passerelle_generation` dans sa transaction. Les sauvegardes logiques s'en servent pour savoir si la base a bougé pendant l'export (section 5.10).
- **Limites** : les limites de la plateforme (100 paramètres, 100 Ko par instruction, 8 Mo par ligne) sont vérifiées par le pilote avant l'envoi, avec un message clair ; réponse plafonnée à 32 Mo (au-delà : pagination).
- **Instructions refusées** : `ATTACH`, `DETACH`, `VACUUM`, tout `PRAGMA` hors liste blanche de lecture (`table_info`, `table_xinfo`, `index_list`, `index_info`, `foreign_key_list`), et toute table commençant par `_cf_` (la table interne du stockage clé-valeur) ou `_passerelle_`.
- **Délais** : 10 secondes par appel côté pilote ; nouvel essai borné (3 essais, attente exponentielle avec gigue) pour les seules erreurs `reessayable`, toujours avec la même clé `idem`.
- **Observabilité** : par appel, l'empreinte de l'instruction (sans paramètres), la durée, les lignes lues et écrites. Jamais un paramètre, jamais un texte.

### 5.5 Le pilote `sqlite+passerelle`

- Un module DB-API 2.0 (`noyau/passerelle.py`) : `connect`, `Connection`, `Cursor` (`execute`, `executemany`, `fetch*`, `description`, `rowcount`, `lastrowid`), les exceptions du standard, `paramstyle = "qmark"`.
- Un dialecte SQLAlchemy dérivé du dialecte SQLite, enregistré sous `sqlite.passerelle`. Son nom de dialecte reste `sqlite` : `stockage.base_agno` choisit alors `SqliteDb` sans changement.
- **L'adresse change, pas le code** : la porte pose `DATABASE_URL=sqlite+passerelle://base.megga/` au lieu de l'adresse Neon. Basculer un client, c'est changer cette valeur (section 6.2).
- `commit()` et `rollback()` ne font rien en mode *autocommit* ; `rollback()` journalise un avertissement s'il y avait des écritures, pour repérer en essai tout code qui comptait sur une annulation.
- **`stockage.atomique()`** : un contexte qui regroupe des écritures et les envoie en un `/v1/lot` à la sortie. Une lecture dans ce contexte lève une erreur (on ne lit pas ses propres écritures non validées). Sous Postgres et SQLite local, le même contexte ouvre une vraie transaction : l'API est la même partout.

### 5.6 Cohérence et concurrence

L'objet exécute ses événements un par un : chaque instruction est sérialisable (*serializable*). Ce qui change : une suite d'instructions n'est plus atomique, sauf dans un lot. Le code s'adapte aux endroits qui en dépendent :

| Endroit | Aujourd'hui | Cible, portable Postgres et SQLite |
|---|---|---|
| `migrer` (`stockage.py`) | verrou consultatif `pg_advisory_xact_lock(4242)` | DDL en un lot, garde par échange conditionnel sur `megga_schema.version` |
| `megga_differes`, prise de la file | `SELECT` puis `DELETE` dans une transaction | `DELETE ... RETURNING` en une instruction |
| `megga_etats` et autres upserts | `DELETE` puis `INSERT` | `INSERT ... ON CONFLICT (...) DO UPDATE`, par un utilitaire `_upsert` propre à chaque dialecte |
| `megga_contacts` | `UPDATE ... WHERE <` puis `INSERT` | upsert conditionnel en une instruction |
| `megga_releves`, `megga_regles`, `megga_recharges` (auto-incrément) | `inserted_primary_key` (séquence) | `INTEGER PRIMARY KEY` ; `dernier_id` rendu par la passerelle |
| `megga_medias` (`MAX(n)+1`) | nouvel essai sur violation d'unicité | inchangé : déjà correct |
| `megga_ordres` (`MAX(numero)+1`) | lecture puis insertion | `INSERT ... SELECT COALESCE(MAX(numero), 0) + 1` et nouvel essai sur violation de clé |
| `megga_abonnements` (`forfaits.py`) | `SELECT ... FOR UPDATE` | contrôle optimiste (*optimistic concurrency control*) : colonne `version`, `UPDATE ... WHERE version = ?` |
| `megga_propositions`, `megga_veilles`, `megga_reglages` | échanges conditionnels | inchangés : déjà corrects |
| Export (`stockage.exporter`) | instantané `REPEATABLE READ` | conteneur à l'arrêt pendant une bascule ; sinon contrôle par génération (5.10) |
| Suivi (`stockage.py`, lecture de `run_data`) | indice JSONB sous Postgres, texte sous SQLite | `json_extract` sous SQLite |
| Agno, numéro de tour (`run_index`) | verrou consultatif sous Postgres | sous SQLite, sûr tant qu'un seul conteneur par client et que les tours d'une personne sont sérialisés : la phase 0 le vérifie par un essai de concurrence |

Anomalies à essayer explicitement (*isolation anomalies*) : mise à jour perdue (*lost update*) sur les abonnements, double prise d'un différé, double réservation d'une proposition, double envoi d'un rappel, écriture rejouée après coupure.

### 5.7 Le schéma physique

**Correspondance des types.**

| Postgres | SQLite cible | Garde |
|---|---|---|
| `VARCHAR(n)` | `TEXT` | SQLite ne vérifie pas la longueur : `CHECK (length(col) <= n)` sur les colonnes à invariant (`personne` à 80, textes bornés), sinon contrôle dans le code |
| `FLOAT`, `DOUBLE` | `REAL` | |
| `BIGINT`, `INTEGER` | `INTEGER` | entiers sous 2^53 (passerelle) |
| `BOOLEAN` | `INTEGER` 0 ou 1 | `CHECK (col IN (0, 1))` |
| `JSONB` (Agno) | `TEXT` | `CHECK (json_valid(col))` sur nos colonnes JSON |
| `SERIAL` | `INTEGER PRIMARY KEY` | |

**Autres écarts à connaître.** `LIKE` ignore la casse ASCII sous SQLite, pas sous Postgres. Le tri du texte suit l'ordre binaire sous SQLite, la collation sous Postgres (les noms accentués). Les clés étrangères doivent être actives (`PRAGMA foreign_keys`) : à vérifier dans l'objet, car l'import supprime puis réinsère et `agno_sessions` supprime ses tours en cascade.

**Tables strictes.** Nos tables `megga_*` en `STRICT` si la version de SQLAlchemy le permet (sinon DDL écrit à la main) : SQLite refuse alors un type inattendu. Les tables d'Agno restent telles qu'Agno les crée.

**Index revus pour les requêtes chaudes.**
- `megga_fil` : un index composé `(personne, quand)` remplace les deux index séparés.
- `megga_rappels` : un index partiel `(quand) WHERE etat = 'attente'` pour la recherche des rappels échus.
- `megga_journal` : `(quand, genre)` pour les relevés.
- Vérification par `EXPLAIN QUERY PLAN` dans les tests : aucune requête du chemin chaud ne parcourt une table entière (*full scan*).
- `PRAGMA optimize` après chaque migration de schéma.

**Migrations de schéma.** Toujours en deux temps, compatibles avec le code précédent et le suivant (*expand / contract*) : ajouter, déployer, remplir, puis retirer dans une version ultérieure. La version vit dans `megga_schema` (pas `PRAGMA user_version`, non supporté). Une migration s'applique en un lot, sous garde de version.

### 5.8 Cycle de vie et capacité

- **Rétention chaude** (proposition, à valider par Julien selon les contrats) : `agno_runs` et `megga_fil` gardés 180 jours dans la base ; au-delà, archivés chaque nuit dans R2 (JSONL compressé, un fichier par mois et par table), puis supprimés de la base. `agno_sessions` closes depuis 180 jours : idem. La mémoire d'Agno reste en base.
- **Seuils** : alerte à 6 Go (60 % de la limite d'un objet), plan d'action à 8 Go, refus de croissance à 9,5 Go. La taille vient de `ctx.storage.sql.databaseSize`, ajoutée au relevé quotidien de la porte (`base_octets`).
- **Effacement d'une personne** : une procédure unique qui efface dans toutes les tables (`personne`, `user_id`, `session_id`), puis réécrit les archives R2 concernées. Les sauvegardes en verrou de rétention expirent d'elles-mêmes ; leur durée est écrite dans la politique de confidentialité.

### 5.9 Sécurité

- **Isolation par construction** : la passerelle ne connaît que l'objet de ses `props` ; aucun chemin réseau public vers une base.
- **Moindre privilège** : liste blanche d'instructions (5.4) ; plus aucune adresse de base dans les secrets d'un client après bascule (`DATABASE_URL` devient une adresse sans secret).
- **Chiffrement** : au repos et en transit par la plateforme ; les sauvegardes R2 chiffrées en plus par une clé de MEGGA (enveloppe), pour qu'un accès au seau seul ne suffise pas.
- **Rotation et retrait** : après la bascule de tous les clients, les rôles Neon sont révoqués, puis le projet supprimé (section 6.6).
- **Audit** : chaque restauration, export et effacement passe par une route d'administration journalisée (qui, quand, quel client, sans contenu).

### 5.10 Fiabilité, sauvegarde et reprise

| Mécanisme | RPO | RTO visé | Portée |
|---|---|---|---|
| Durabilité de l'objet (la réponse ne part qu'une fois l'écriture rendue durable par la plateforme) | nul | automatique | panne de machine |
| PITR de l'objet, par signet, sur 30 jours | à la seconde près | 15 minutes | erreur humaine, mauvaise migration, corruption logique récente |
| Sauvegarde logique quotidienne dans R2, verrou de rétention | 24 heures | 1 heure | au-delà de 30 jours, perte de l'objet, changement de zone, portabilité |

**Restauration à un instant donné.** Une route d'administration `POST /admin/clients/:id/base/restaurer { quand }` : `getBookmarkForTime(quand)`, puis `onNextSessionRestoreBookmark(signet)`, puis redémarrage de l'objet. **Attention** : la restauration porte sur tout le stockage de l'objet, donc aussi les secrets et les webhooks gardés. La procédure relit les secrets après restauration, garde de côté les webhooks reçus entre-temps, et les rejoue.

**Sauvegarde logique cohérente.** L'objet exporte, à l'alarme, en heures creuses, table par table vers R2. Il lit `_passerelle_generation` au début et à la fin : si elle a bougé, la sauvegarde est marquée incohérente et recommencée plus tard. C'est un contrôle optimiste d'instantané, sans verrou.

**Exercices** (*recovery drills*) : une restauration PITR et une restauration depuis R2 chaque mois, sur un client d'essai, chronométrées. Une sauvegarde jamais restaurée ne compte pas.

**Modes de défaillance (*FMEA*).**

| Défaillance | Effet | Parade |
|---|---|---|
| Déploiement de la porte : l'objet redémarre | appels SQL en vol coupés ; interceptions perdues | réenregistrement dans le constructeur ; nouvel essai idempotent côté pilote |
| Le conteneur tombe en plein tour | tour interrompu | écritures déjà confirmées gardées ; webhook gardé puis rejoué ; `megga_vus` évite le double traitement |
| Base pleine (10 Go) | écritures refusées | seuils, archivage, alerte à 60 % |
| Bug de migration de schéma | base incohérente | migration en lot (tout ou rien) ; PITR ; essai sur une copie avant |
| Passerelle lente ou surchargée | tours lents | SLO et alerte p95 ; regroupement des lectures ; budget d'instructions par tour |
| Écriture rejouée après coupure | double effet | clé d'idempotence dans la même transaction |
| Perte d'un centre de données | objet relancé ailleurs dans la juridiction | durabilité de la plateforme ; conteneur relancé par l'objet |
| Erreur humaine (suppression) | données perdues | PITR 30 jours, sauvegardes R2 en verrou de rétention |

### 5.11 Observabilité

- **SLI suivis** : latence de la passerelle (p50, p95, p99), taux d'erreur par type, instructions et temps de base par tour, taille de chaque base, âge de la dernière sauvegarde réussie, durée du dernier exercice de restauration.
- **Alertes**, dans le système d'alertes existant (`porte/src/alertes.js`) : p95 de la passerelle au-dessus de 10 ms pendant 15 minutes, taux d'erreur au-dessus de 1 %, base au-dessus de 6 Go, sauvegarde manquée deux nuits de suite.
- **Relevé chiffré** : `base_octets` et `base_ms_p95` rejoignent les chiffres du jour de chaque client, sans contenu.

### 5.12 Coûts (estimé)

| | Neon aujourd'hui | Cible |
|---|---|---|
| 10 clients | environ 15 $ par mois, plus environ 19 $ pour le calcul de l'atelier tenu éveillé | stockage inclus (5 Go), lignes incluses : environ 0 $ en plus des Workers Paid |
| 100 clients à 500 Mo | à chiffrer selon le calcul Neon | 50 Go, soit environ 9 $ par mois de stockage, plus R2 pour les sauvegardes (quelques dollars) |

Le coût caché de Neon, la création à la main d'une base par client, disparaît. À vérifier sur la première facture après la vague 1.

## 6. La migration de Neon vers Cloudflare

### 6.1 La stratégie

**Client par client, par vagues, avec une bascule hors ligne courte.** Pas de double écriture ni de capture des changements (*CDC*) : il n'existe pas d'outil sûr de réplication logique de Postgres vers une base SQLite dans un objet, et la double écriture introduit des divergences difficiles à réconcilier. La bascule hors ligne est possible parce que **la porte garde déjà les webhooks** quand le conteneur est arrêté (jusqu'à 200 messages, 24 heures) et les rejoue au réveil (`porte/src/agent.js`). La fenêtre visée par client : moins de 10 minutes.

Limite connue : l'entrée par API (`/api/<client>/messages`) n'est pas gardée ; un logiciel qui appelle pendant la bascule reçoit une erreur et doit réessayer. Prévenir les clients branchés par API, ou basculer dans leur créneau creux.

### 6.2 Le déroulé de bascule d'un client (*runbook*)

Chaque étape écrit son résultat dans le journal de pilotage. Une étape en échec arrête tout et déclenche le retour arrière.

1. **Préparer** : sauvegarde Neon à jour (branche Neon de l'instant, nommée `avant-cloudflare-<client>`) ; la porte et l'image avec la passerelle déjà déployées (sans effet tant que l'adresse ne change pas).
2. **Geler les écritures** : `POST /admin/clients/:id/migration/geler`. L'objet arrête le conteneur (fin des tours en cours d'abord) ; les webhooks entrants sont gardés.
3. **Copier** : l'objet démarre le conteneur en service `migration`, avec les deux adresses (Neon en lecture, la passerelle en écriture). Le conteneur lance `stockage.exporter` depuis Neon (instantané `REPEATABLE READ`), puis `stockage.importer` vers la passerelle, par lots de moins de 100 paramètres, parents d'abord.
4. **Réconcilier** (*data reconciliation*) : pour chaque table, le nombre de lignes et une empreinte SHA-256 des lignes triées par clé primaire, valeurs normalisées (nombres, JSON trié, textes en UTF-8). Égalité exigée sur toutes les tables, plus une comparaison complète de 100 lignes tirées au hasard par table.
5. **Basculer** : la porte remplace `DATABASE_URL` par `sqlite+passerelle://base.megga/` ; Neon passe en lecture seule pour ce client (révocation du droit d'écriture du rôle).
6. **Relancer et vérifier** (*smoke test*) : démarrage du conteneur, `/sante` (version des tables), rejeu des webhooks gardés, un message d'essai de bout en bout si le client a un numéro d'essai.
7. **Surveiller** 24 heures : erreurs, latence, taille, tours sans réponse.
8. **Retour arrière** si un critère tombe : geler, exporter de la passerelle, importer dans Neon (le même outil, dans l'autre sens), remettre l'adresse Neon, relancer. Les écritures faites sur Cloudflare entre-temps sont ainsi gardées.

### 6.3 L'ordre des vagues

| Vague | Clients | Condition d'entrée |
|---|---|---|
| 0 (canari) | `essai-megga` | phase 3 terminée ; exercice de restauration réussi |
| 1 | `megga-estates` et les clients à faible trafic | 7 jours sans incident sur la vague 0 |
| 2 | `four-seasons-properties` (le plus gros : environ 2,4 millions de jetons d'entrée par jour) | 14 jours sans incident ; volume mesuré compatible avec 10 Go, archivage en place ; créneau convenu avec le client |
| Nouveaux clients | directement sur Cloudflare | dès la fin de la vague 1 |

La zone États-Unis n'a pas de projet Neon : ses premiers clients naissent directement dans `AgentEtatsUnis`.

### 6.4 L'atelier

Mêmes outils, même déroulé, après la vague 1. Deux préalables :
- le blocage connu : la colonne `deleted_at` d'Agno 3.2 dans `agno_component_configs` existe sous Postgres, pas sous SQLite (`docs/atelier.md`) ; la corriger dans l'import (colonne ajoutée ou valeur écartée si nulle, au choix après lecture du code d'Agno) ;
- `forfaits.py` passe du `SELECT FOR UPDATE` au contrôle optimiste (5.6).

Bénéfice immédiat : les relevés de pilote chaque minute ne réveillent plus aucun calcul facturé à part.

### 6.5 La console

Hors périmètre tant que Thomas n'a pas levé sa réserve sur la console. Recommandation pour la suite : la même passerelle vers un objet `Console` unique en juridiction UE, car le code de la console a déjà un chemin SQLite. Points à traiter alors : `pg_advisory_xact_lock(4247)` devient inutile (un seul écrivain), les identités `GENERATED ALWAYS AS IDENTITY` deviennent `INTEGER PRIMARY KEY`, les photos en base64 partent dans R2.

### 6.6 Le retrait de Neon

1. Tous les clients et l'atelier sur Cloudflare depuis 30 jours, sans retour arrière.
2. Un export final de chaque base Neon dans R2, en verrou de rétention (12 mois).
3. Révocation des rôles, puis suppression des branches et du projet `calm-king-39242423` : **irréversible**, seulement sur l'accord écrit de Julien.
4. Retrait de `neon.ts`, de `@neon/config` et `@neon/env`, et des mentions de Neon dans `docs/plan.md` et `docs/deploiement.md`.

## 7. Les phases

Chaque phase se termine par un compte rendu (ce qui est mesuré, ce qui est estimé, ce qui reste) et un point d'arrêt de Julien.

| Phase | Objet | Livrables | Critères de sortie (*Definition of Done*) |
|---|---|---|---|
| **0. Mesure et preuve** (1 semaine) | lever les inconnues de 2.3 | volumes Neon par table et par client (avec la taille non compressée de `run_data`) ; instructions et temps de base par tour sur Neon ; prototype passerelle et pilote ; banc de latence depuis un conteneur en production UE ; Agno `SqliteDb` à travers le pilote ; essai de redémarrage de l'objet en plein tour ; essai des `PRAGMA` de réflexion | **Go** si : p95 d'une instruction de 5 ms au plus ; temps de base par tour au p95 pas pire que Neon ; toute la suite de tests passe sur le pilote ; aucune anomalie de 5.6 ; aucune écriture perdue ni doublée après 50 redémarrages forcés. **Sinon** : option B, après accord écrit sur un RPO d'environ 1 seconde |
| **1. Passerelle et pilote** | la brique, en production sans effet (*dark launch*) | `porte` : `Passerelle`, interceptions, routes `/v1/*` ; `noyau/passerelle.py` et dialecte ; tests JavaScript (vitest sur les Workers) et Python (la suite complète contre `wrangler dev`) ; intégration continue sur trois moteurs : SQLite, Postgres, passerelle | trois moteurs au vert ; revue de sécurité de la passerelle (isolation, liste blanche) |
| **2. Portabilité du code** | les adaptations de 5.6 et 5.7 | upserts, `DELETE ... RETURNING`, contrôle optimiste, `atomique()`, index, contraintes, import par lots, `deleted_at` | aucun `pg_` ni verrou consultatif hors du chemin Postgres ; `EXPLAIN QUERY PLAN` propre ; essai aller et retour Neon, passerelle, Neon identique à l'empreinte près |
| **3. Fiabilité et exploitation** | 5.8 à 5.11 | sauvegardes R2 en verrou de rétention ; route PITR ; archivage ; SLI, alertes, relevés ; déroulés d'exploitation écrits (restaurer, effacer une personne, base pleine) | un exercice PITR et un exercice R2 réussis et chronométrés (RTO tenu) |
| **4. Migration du plan de données** | vagues 0, 1, 2 | les routes de gel et de migration ; un compte rendu de réconciliation par client | tous les clients sur Cloudflare ; 0 écart de réconciliation ; 14 jours sans incident |
| **5. Atelier** | 6.4 | atelier sur Cloudflare | 14 jours sans incident ; pilotage des installations inchangé |
| **6. Retrait de Neon** | 6.6 | export final archivé ; projet supprimé sur accord | plus aucune dépendance à Neon dans le dépôt |

## 8. Les décisions (ADR)

### ADR-001 : le magasin du plan de données

- **Décision** : SQLite dans le Durable Object de chaque client (option A).
- **Contexte** : une base par client, un seul écrivain, données de personnes, juridictions UE et États-Unis, croissance par les conversations.
- **Hypothèses** : latence conteneur vers objet compatible (phase 0) ; moins de 10 Go par client avec archivage.
- **Alternatives** : B, C, D, E (section 4).
- **Justification** : RPO nul, PITR fourni, résidence par la juridiction de l'objet, aucun provisionnement, coût marginal, même fondation que le clone.
- **Compromis** : pas de transaction interactive ; un composant à construire et à maintenir (la passerelle) ; limite de 10 Go par client.
- **Risques** : latence, sémantique, limites de la plateforme qui évoluent.
- **Validation** : critères de la phase 0.
- **Conséquences** : la base n'est lisible que par l'objet ; toute lecture d'administration passe par une route de la porte.
- **Références** : documentation des Durable Objects (stockage SQLite, limites, PITR), des conteneurs (interceptions sortantes).

### ADR-002 : l'accès depuis Python

- **Décision** : une passerelle SQL générique (des instructions SQL) plutôt qu'une API métier (une route par opération).
- **Alternatives** : une API métier écrite en TypeScript dans l'objet, qui dédoublerait toute la logique de `stockage.py` dans deux langages.
- **Justification** : `stockage.py` reste la seule source de vérité, les trois moteurs partagent le même code, Agno marche tel quel.
- **Compromis** : plus d'allers et retours qu'une API métier ; à surveiller par le budget d'instructions par tour.
- **Conséquence pour plus tard** : si le noyau passe un jour en TypeScript dans l'objet (comme le clone), les données sont déjà au bon endroit et la passerelle disparaît.

### ADR-003 : la stratégie de migration

- **Décision** : bascule hors ligne client par client, avec webhooks gardés, réconciliation par empreintes et retour arrière par migration inverse.
- **Alternatives** : double écriture ; capture des changements de Postgres ; bascule de tous les clients d'un coup.
- **Justification** : le plus simple qui ne perde rien ; l'outil d'export et d'import existe et est essayé ; le rayon d'impact reste d'un client.
- **Compromis** : quelques minutes sans réponse par client (messages gardés, réponses différées).
- **Validation** : vague 0 et réconciliation à zéro écart.

### ADR-004 : le magasin du plan de contrôle

- **Décision** : SQLite de l'objet `Atelier`, par la même passerelle.
- **Alternatives** : D1 (une base, une liaison statique) ; garder Neon pour l'atelier.
- **Justification** : un seul pilote et un seul protocole pour tout le code Python ; PITR identique ; D1 n'apporterait que la lecture directe par les Workers, dont personne n'a besoin aujourd'hui.
- **Réexamen** : si la console ou un Worker doit lire les données de l'atelier, D1 redevient candidat.

### ADR-005 : sauvegardes et archives

- **Décision** : PITR de la plateforme pour 30 jours, plus sauvegardes logiques quotidiennes et archives froides dans R2 en juridiction, à verrou de rétention.
- **Justification** : deux mécanismes indépendants (défense en profondeur) ; R2 couvre aussi la portabilité et le changement de zone.
- **Validation** : exercices mensuels.

## 9. Le registre des risques

| N° | Risque | Probabilité | Impact | Parade | Responsable |
|---|---|---|---|---|---|
| R1 | Latence conteneur vers objet trop haute | moyenne | fort | mesure en phase 0 ; regroupement des lectures ; repli B | Julien |
| R2 | Code ou Agno qui compte sur une transaction multi-instructions | moyenne | fort | inventaire 5.6 ; avertissement sur `rollback()` en essai ; essais d'anomalies | Julien |
| R3 | Un gros client dépasse 10 Go | faible à 1 an, moyenne à 2 ans | fort | mesure, archivage, seuils ; découpage par année en dernier recours | Julien |
| R4 | Évolution des limites ou des prix de Cloudflare | faible | moyen | veille du journal des changements ; export logique toujours prêt (réversibilité) | Thomas |
| R5 | Écart de sémantique SQLite et Postgres (casse, tri, longueurs) | moyenne | moyen | contraintes `CHECK` ; tests sur trois moteurs | Julien |
| R6 | Restauration PITR qui ramène aussi secrets et webhooks | certaine si on restaure | moyen | procédure 5.10 | Julien |
| R7 | Bascule pendant un appel par API | faible | faible | prévenir, créneau creux | Julien |
| R8 | Dépendance à une seule plateforme (*vendor lock-in*) | certaine | moyen | code bi-moteur, export JSONL ouvert, zone suisse et installation chez le client sur Postgres | Thomas |

## 10. Les questions pour Julien

1. Les cibles de 2.2 (RPO, RTO, latences, disponibilité) conviennent-elles ?
2. La rétention chaude de 180 jours pour les tours et le fil, puis archive : quelle durée par contrat, et quelle durée maximale d'archive ?
3. Le créneau de bascule de Four Seasons, et faut-il prévenir les clients branchés par API ?
4. En cas d'échec de la phase 0 : accepte-t-on l'option B et son RPO d'environ une seconde, ou reste-t-on sur Neon ?
5. La date de suppression du projet Neon après la dernière vague.

## 11. Références

Consultées le 27.11.2026.

- Cloudflare, Durable Objects, API de stockage SQLite (transactions, PITR, extensions) : https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/
- Cloudflare, blog, *Zero-latency SQLite storage in every Durable Object* (réplication et durabilité du stockage) : https://blog.cloudflare.com/sqlite-in-durable-objects/
- Cloudflare, R2, verrous de seau : https://developers.cloudflare.com/r2/buckets/bucket-locks/
- Cloudflare, Durable Objects, limites : https://developers.cloudflare.com/durable-objects/platform/limits/
- Cloudflare, Durable Objects, tarifs : https://developers.cloudflare.com/durable-objects/platform/pricing/
- Cloudflare, Durable Objects, bonnes pratiques (migrations de schéma, `blockConcurrencyWhile`) : https://developers.cloudflare.com/durable-objects/best-practices/rules-of-durable-objects/
- Cloudflare, conteneurs, trafic sortant et interceptions : https://developers.cloudflare.com/containers/configuration/outbound-traffic/
- Cloudflare, conteneurs, accès aux liaisons et à l'objet : https://developers.cloudflare.com/containers/configuration/workers-connections/
- Cloudflare, conteneurs, limites et types d'instance : https://developers.cloudflare.com/containers/platform/limits/
- Cloudflare, D1, limites : https://developers.cloudflare.com/d1/platform/limits/
- Cloudflare, Hyperdrive et PlanetScale : https://developers.cloudflare.com/hyperdrive/planetscale/
- Cloudflare, Vectorize, limites : https://developers.cloudflare.com/vectorize/platform/limits/
- Litestream, fonctionnement et restauration : https://litestream.io/how-it-works/
- Martin Kleppmann et Chris Riccomini, *Designing Data-Intensive Applications*, 2e édition, O'Reilly (réplication, cohérence, transactions).
- Alex Petrov, *Database Internals*, O'Reilly (B-Tree, journal d'écriture anticipée).
- AWS Well-Architected Framework, pilier Fiabilité, et l'architecture en cellules : https://docs.aws.amazon.com/wellarchitected/latest/framework/welcome.html
- Google, *Site Reliability Engineering* (SLI, SLO, budget d'erreur).
- Référentiel interne : *Database Architect Knowledge Base* (Thomas, 2026).
