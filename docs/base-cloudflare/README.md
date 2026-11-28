# La base de MEGGA Agents chez Cloudflare : architecture cible et migration depuis Neon

Proposé le 27.11.2026 par Thomas (option A : une passerelle SQL vers l'objet de chaque client). Relu, mesuré, puis réécrit le 28.11.2026 pour l'option B, choisie par Julien sur la mesure de la phase 0. Rien n'est construit en production : chaque phase s'ouvre et se ferme sur un point d'arrêt de Julien, et la mise en production reste sur « Fusionne et déploie ».

- Le prompt d'exécution, à donner tel quel à l'agent qui construit : [prompt.md](prompt.md).
- Les mesures et les preuves (phase 0 et phase 0 bis) : [phase-0.md](phase-0.md). Le plan s'y réfère sans les recopier.

Méthode : les exigences avant la technologie, la charge mesurée, chaque décision structurante écrite en ADR avec ses alternatives, chaque affirmation vérifiée par un essai. Les chiffres marqués **mesuré** viennent du code, de la documentation lue ou du banc ; ceux marqués **estimé** sont des hypothèses à remplacer par des mesures.

## 0. En bref

- **Aujourd'hui** : des bases Postgres chez Neon (projet `calm-king-39242423`, Francfort) : une par client (`four-seasons-properties`, `megga-estates`, le premier essai), celle de l'atelier, et celle de la console, dans une autre adresse. Cloudflare porte déjà les annuaires (D1), un objet par client (Durable Object) et un conteneur par client.
- **La cible** : chaque base est un fichier SQLite **sur le disque du conteneur de son propriétaire** (un client, l'atelier, la console). **Litestream** la recopie en continu vers **R2**, dans la juridiction du propriétaire (`eu` ou `us`), et la restaure à chaque démarrage. La recopie passe par **la réserve**, une interception sortante servie par l'objet du propriétaire : le conteneur n'a aucune clé, ne voit que son dossier, et un seul conteneur à la fois peut écrire (le **mandat**).
- **Pourquoi** : chaque instruction est locale (un tour de 25 instructions en moins d'une milliseconde sur le banc), les vraies transactions de SQLite restent, la résidence est garantie par les juridictions du conteneur et du seau, aucune base n'est plus à créer à la main, le coût est quasi nul, et le format (un fichier SQLite, des fichiers LTX) part n'importe où.
- **Le prix, accepté par Julien le 28.11.2026** : en cas de panne brutale d'un conteneur, la dernière seconde d'écritures environ peut se perdre. Un arrêt doux (déploiement, mise en veille) ne perd rien.
- **La migration** : client par client, avec une bascule hors ligne de quelques minutes (gel étanche, webhooks gardés par la porte), une réconciliation par empreintes faite après une vraie restauration depuis R2, et un retour arrière par la copie inverse. Four Seasons Properties passe en dernier, annoncé à Julien.
- **Ce qui ne change pas** : l'installation chez le client et la zone suisse restent sur Postgres ; le code reste bi-moteur.

## 1. Le point de départ (mesuré dans le code)

### 1.1 Les familles de données

| Famille | Où aujourd'hui | Écrivain | Contenu principal | Particularités |
|---|---|---|---|---|
| **Plan de données** : une base par client | Neon, une base par client | le seul conteneur du client | une vingtaine de tables `megga_*` et celles d'Agno (`agno_sessions`, `agno_runs`, `agno_memories`) | la base est le locataire ; `personne` sépare les interlocuteurs |
| **Plan de contrôle** : la base de l'atelier | Neon, base à part | le seul conteneur de l'atelier | jetons, réglages, ordres et pilotage des installations, abonnements et recharges Stripe, alertes, versions des configurations (`agno_component_configs`) | multi-client par une colonne `client` ; un relevé de pilote par minute ; les événements de Stripe |
| **Console** | Postgres chez Neon (`CONSOLE_BASE_URL`), SQLite en local | son unique conteneur (`max_instances: 1`), endormi après 15 minutes sans visite (branche `megga/console-connecter-bleu`) | Better Auth (comptes, sessions, double authentification), administration, compteurs d'usage, photos en base64 | migre en dernier ; Julien voit avec Thomas la réserve posée sur la console |
| **Annuaires** | D1, juridiction UE | les Workers `megga-agents` et `megga-clone` | clients, relevés chiffrés, titulaires du clone | inchangés |
| **État de chaque objet** | stockage de l'objet | la porte | secrets du client, webhooks gardés, alertes | inchangé ; s'y ajoutent le mandat, la lignée, l'heure de la dernière recopie et le registre d'effacements |

### 1.2 Les faits qui comptent

- **Un module principal** parle à la base : `noyau/stockage.py`, par SQLAlchemy 2.1, en `postgresql+psycopg` ou `sqlite`. `atelier/alertes.py` et `atelier/forfaits.py` ouvrent aussi leurs transactions sur ce moteur. Sous SQLite, Agno passe par `SqliteDb`, qui pose `PRAGMA foreign_keys = ON` sur le moteur qu'on lui donne.
- **Le chemin SQLite existe déjà** : toute la suite tourne sur SQLite et sur Postgres ; `stockage.exporter` et `stockage.importer` copient une base entière en JSONL typé.
- **Le noyau ne règle pas SQLite** : ni WAL, ni `busy_timeout`, ni transactions `IMMEDIATE` (5.5).
- **Ce que Postgres fait pour nous aujourd'hui** : un verrou consultatif à la migration du schéma (le chemin SQLite se rattrape déjà sur `IntegrityError`), un `SELECT ... FOR UPDATE` sur les abonnements (ignoré par SQLite), un instantané `REPEATABLE READ` pour l'export (sous SQLite en WAL, une transaction de lecture est un instantané), une lecture JSONB dans le suivi, deux clés auto-incrémentées (`megga_releves`, `megga_regles`).
- **La porte arrête les conteneurs par `destroy()`** (`porte/src/agent.js`, trois endroits) : un arrêt brutal. Avec la base dans le conteneur, chaque redémarrage de configuration perdrait jusqu'à une seconde d'écritures (5.6).
- **L'atelier acquitte les événements de Stripe** (`atelier/routes_stripe.py`) : un événement acquitté puis perdu dans la seconde d'une panne ne serait pas renvoyé par Stripe (6.4).
- **Ce qui grossit sans limite** : `agno_runs.run_data`, `agno_sessions`, `agno_memories`, `megga_fil`. Aucune purge dans le code.
- **Les volumes réels sont petits** : moins de 10 Mo de données pour toutes les bases réunies ([phase-0.md](phase-0.md), section 4).

### 1.3 Ce que la plateforme et Litestream offrent (documentation lue les 27 et 28.11.2026)

| Brique | Faits utiles |
|---|---|
| Conteneurs | disque éphémère, neuf à chaque démarrage (2 Go en `lite`, 4 Go en `basic`, 8 Go en `standard-1`) ; placés dans la juridiction de leur objet, **jamais garantis à côté de lui** ; interceptions sortantes HTTP et HTTPS vers un nom d'hôte quelconque, servies par un `WorkerEntrypoint` sur la machine du conteneur, avec les liaisons du Worker et des `props` ; une interception dure jusqu'à l'arrêt du conteneur et survit au redémarrage de l'objet (mesuré) ; 128 entrées au plus ; le mode de placement `default` est déprécié, `durable_object` est en bêta |
| Durable Objects | une seule alarme par objet, 15 minutes par passage ; juridictions `eu`, `us`, `fedramp` ; après un déploiement, un objet peut garder l'ancienne version une à deux minutes (mesuré) |
| R2 | juridictions `eu` et `us` (et `fedramp` pour les comptes Enterprise), qui **garantissent** le lieu de stockage ; liaison Workers : écriture vérifiée par MD5 ou SHA, liste par préfixe et curseur (1 000 au plus par page), envoi en plusieurs parties ; verrous de seau, qu'un administrateur du compte peut retirer |
| Litestream 0.5.18 | recopie par fichiers LTX numérotés (TXID) toutes les secondes (`sync-interval`) ; compactage à 30 s, 5 min et 1 h, instantané quotidien, rétention réglable ; `restore` avec `-if-db-not-exists`, `-if-replica-exists` et `-timestamp` ; `replicate -exec` lance le programme et s'arrête avec lui ; sur SIGTERM, une dernière recopie (30 s au plus) ; **aucune protection contre deux processus qui recopient au même endroit** ; empreinte SHA-256 de chaque binaire publiée par GitHub |
| D1 | inchangé : les annuaires |

## 2. Les exigences

### 2.1 Fonctionnelles

1. Garder toutes les données de chaque client, sans doublon, avec la même sémantique qu'aujourd'hui (unicité, échanges conditionnels, purges).
2. Garder le même code pour Cloudflare, la zone suisse et l'installation chez le client (bi-moteur Postgres et SQLite).
3. Exporter et importer un client entier (changement de zone, mode 2, sauvegarde, droit à la portabilité).
4. Effacer une personne sur demande, y compris dans les copies de sauvegarde, au plus tard à leur expiration.
5. Un seul écrivain par base, à tout instant.

### 2.2 Non fonctionnelles (cibles, à valider par Julien)

| Exigence | Cible | Mesure (SLI) |
|---|---|---|
| Durabilité, arrêt doux | aucune écriture validée perdue | essais d'arrêt sous écriture |
| Durabilité, panne brutale | RPO de 2 s au plus (accord de Julien sur environ 1 s) | essais de panne ; écart de recopie |
| Démarrage d'un conteneur, restauration comprise | 30 s au plus pour une base de 1 Go | durée de restauration, relevée à chaque démarrage |
| Restauration à un instant donné | à la minute près sur 7 jours, RTO de 15 minutes | exercice mensuel chronométré |
| Sauvegarde logique, hors Litestream | quotidienne gardée 35 jours, mensuelle gardée 12 mois | âge du dernier export réussi |
| Temps de base par tour | p95 de 10 ms au plus | instrumentation par tour |
| Écart de recopie | p95 de 2 s au plus ; alerte au-delà de 60 s | heure du dernier commit contre heure de la dernière recopie |
| Isolation | aucun accès à la recopie d'un autre, par construction | essai d'intrusion |
| Un seul écrivain | toute écriture d'un conteneur périmé refusée | essai du conteneur périmé |
| Résidence | données d'un client de l'UE dans l'UE, idem pour les États-Unis | juridiction du conteneur et du seau |
| Provisionnement | aucune étape manuelle de base pour un nouveau client | parcours « nouveau client » |
| Coût | plus bas que Neon à 10 comme à 100 clients | facture |

### 2.3 Hypothèses et inconnues

- **Inconnu** : la place libre sur le disque du conteneur une fois l'image posée. La phase 1 la mesure ; les seuils de 5.9 en dépendent.
- **Inconnu** : la fenêtre réelle de restauration à un instant donné avec la rétention de Litestream 0.5, et sa finesse au-delà de quelques heures. La phase 3 la règle et l'exerce.
- **Inconnu** : la reprise de la recopie après une restauration à un instant donné. D'où les lignées (5.5) ; la phase 3 les exerce.
- **Inconnu** : l'option `startAfter` de la liste R2 n'est pas documentée ; la pagination de la réserve en dépend. La phase 1 la vérifie au-delà de 1 000 fichiers.
- **Estimé** : les transactions `IMMEDIATE` sérialisent aussi les lectures faites en transaction, sans effet mesurable au trafic d'un client. La phase 2 mesure.

## 3. La charge

| Famille | Profil | Croissance |
|---|---|---|
| Plan de données | OLTP, un seul écrivain, rafales au rythme des messages ; de 3 à 5 lectures par écriture (**estimé**) ; 15 à 30 instructions par tour, dont 7 pour Agno (**mesuré**) | linéaire avec les conversations, dominée par `agno_runs` et `megga_fil` |
| Plan de contrôle | OLTP faible, multi-client ; un relevé de pilote par minute, des alertes toutes les 5 minutes | faible |
| Console | OLTP faible, surtout des lectures | faible |

Modèle de capacité : `taille ≈ tours par jour × octets par tour × jours gardés + fil`. La limite n'est plus la base mais **le disque du conteneur** (4 Go en `basic`) et la durée de restauration au démarrage, qui croît avec la taille. Les volumes et les durées mesurés sont dans [phase-0.md](phase-0.md), sections 4 et 8.

## 4. Le choix

| Option | Verdict | Raison | Source |
|---|---|---|---|
| A. SQLite dans l'objet du client, par une passerelle SQL | écartée le 28.11.2026 | le conteneur n'est jamais à côté de son objet : chaque instruction paie le trajet entre deux villes, toujours plus que Neon | [phase-0.md](phase-0.md), sections 5 et 6 |
| **B. SQLite dans le conteneur, recopié en continu vers R2** | **choisie par Julien le 28.11.2026** | instructions locales, vraies transactions, résidence par juridiction ; RPO d'environ 1 s accepté | [phase-0.md](phase-0.md), sections 7 et 8 |
| C. D1, une base par client | écartée | une liaison par base dans la configuration du Worker, donc un déploiement par client ; API REST limitée en débit | plan du 27.11.2026 |
| D. Postgres de PlanetScale, facturé par Cloudflare | écartée | hors de l'infrastructure de Cloudflare (une région AWS) ; latence réseau par instruction, comme Neon | plan du 27.11.2026 |
| E. Rester sur Neon | écartée par Julien le 28.11.2026 | | |

## 5. L'architecture cible

### 5.1 Les principes

1. **Un écrivain par base**, garanti par le mandat (5.4), et pas seulement par l'habitude d'un conteneur par client.
2. **Des cellules** : un propriétaire, un objet, un conteneur, une base, un dossier dans le seau. Une panne, une migration ou une corruption reste dans sa cellule.
3. **Le stockage suit le calcul** : la base est sur le disque de la machine qui l'emploie.
4. **Aucune clé dans un conteneur** : tout accès à R2 passe par une interception servie par l'objet, qui décide de ce qui est permis.
5. **Un moteur, deux hébergements** : SQLite chez Cloudflare, Postgres en Suisse et chez le client, derrière le même module.
6. **L'intégrité dans la base** : clés, unicité, `CHECK`, `NOT NULL` dans le schéma.
7. **Deux sauvegardes indépendantes** : la recopie continue de Litestream, et un export logique quotidien dans un autre seau, verrouillé (5.11).
8. **Aucun texte de conversation dans les journaux** : des noms de tables, des durées, des tailles, des comptes.

### 5.2 La carte des données

| Données | Magasin | Juridiction | Écrit par | Lu par |
|---|---|---|---|---|
| Tables `megga_*` et `agno_*` d'un client | `/data/base.db` dans son conteneur | celle du conteneur (`eu`, `us`) | le noyau | le noyau |
| Recopie de cette base | seau `megga-recopies-<juridiction>`, dossier `<client>/<lignée>/` | celle du seau | Litestream, par la réserve | Litestream, à la restauration |
| Exports logiques | seau `megga-exports-<juridiction>`, dossiers `<client>/quotidien/` et `<client>/mensuel/`, verrouillés | celle du seau | le noyau, par l'entrée des exports | une restauration, la portabilité |
| Secrets, webhooks gardés, alertes, mandat, lignée, heure de la dernière recopie, registre d'effacements | stockage de l'objet | celle de l'objet | la porte | la porte |
| Tables de l'atelier | `/data/base.db` dans le conteneur de l'atelier ; recopie sous `atelier/` | `eu` | l'atelier | l'atelier |
| Tables de la console | `/data/base.db` dans le conteneur de la console ; recopie sous `console/` | `eu` | la console | la console |
| Annuaires | D1 (inchangé) | `eu` | les Workers | les Workers, la console |

Les noms des seaux sont proposés ; leur création demande l'accord de Julien (phase 1).

### 5.3 Le schéma d'ensemble

```mermaid
flowchart LR
  Meta[Meta, API des logiciels] --> Porte[Worker megga-agents<br/>la porte]
  Porte --> D1[(D1 annuaire)]
  subgraph Cellule["Cellule d'un client (juridiction eu ou us)"]
    Objet[Objet AgentEurope<br/>secrets, webhooks gardés, alarme,<br/>mandat, lignée, effacements]
    subgraph Conteneur[Conteneur]
      Noyau[Noyau, Agno]
      Base[(SQLite<br/>/data/base.db)]
      LS[Litestream]
      Noyau --- Base
      LS --- Base
    end
    Reserve[Réserve<br/>http://r2.megga]
    Exports[Entrée des exports<br/>http://exports.megga]
    Objet -->|démarre, arrête en douceur| Conteneur
    LS --> Reserve
    Noyau --> Exports
    Reserve -->|mandat, heure de recopie| Objet
  end
  Porte --> Objet
  Reserve --> R2r[(R2 recopies)]
  Exports --> R2e[(R2 exports verrouillés)]
```

### 5.4 La réserve et le mandat

**Branchement.** À chaque démarrage, l'objet enregistre deux interceptions, avec des props qu'il est seul à poser :

```js
const props = { proprietaire: this.ctx.id.name, objet: this.ctx.id.toString(), juridiction: "eu" };
await this.ctx.container.interceptOutboundHttp("r2.megga", this.ctx.exports.Reserve({ props }));
await this.ctx.container.interceptOutboundHttp("exports.megga", this.ctx.exports.Exports({ props }));
```

**La réserve** (`http://r2.megga`) sert à Litestream le sous-ensemble de S3 dont il a besoin, sur le seau des recopies, par sa liaison : listes v1 et v2 (préfixe, délimiteur, pagination), lecture avec plages, écriture vérifiée par Content-MD5, suppression par lot, envoi en plusieurs parties. Elle est prouvée sur le banc ([phase-0.md](phase-0.md), section 8).

- **Cloisonnement** : chaque clé est rangée sous `<proprietaire>/`, tiré des props. Le conteneur ne peut pas exprimer une autre clé.
- **Le mandat** : au démarrage, l'amorce du conteneur demande un mandat à l'objet (`POST http://r2.megga/_mandat`) ; l'objet l'incrémente, le garde et le rend. L'amorce le donne à Litestream comme identifiant de clé (`access-key-id`). Sur toute écriture (PUT, POST, DELETE), la réserve lit cet identifiant dans l'en-tête `Authorization` et le compare au mandat courant : un conteneur périmé est refusé (403). Le mandat ne dépend pas de qui a démarré le conteneur, l'objet ou la plateforme. Le banc a essayé une époque posée par l'objet à chaque démarrage ; le mandat demandé par l'amorce la généralise.
- **L'heure de la dernière recopie** : la même vérification note dans l'objet l'heure de la dernière écriture acceptée (5.12).
- **Aucune clé** : la signature des requêtes n'est pas vérifiée, elle ne protège rien ici. Ce qui protège, ce sont les props et le mandat.

**L'entrée des exports** (`http://exports.megga`) n'accepte qu'une écriture (PUT) sous `<proprietaire>/quotidien/` ou `<proprietaire>/mensuel/`, sous mandat. Ni lecture, ni liste, ni suppression : un conteneur compromis ne peut pas effacer ses exports.

**Observabilité** : par requête, la méthode, la taille, la durée et le résultat ; jamais un contenu.

### 5.5 Le conteneur : l'amorce, Litestream et SQLite

**L'image.** Litestream 0.5.18 est téléchargé à la construction de l'image et vérifié par son empreinte publiée (`ADD --checksum=sha256:d3687b9fd0f2e9426bbd3da828429ff3f1dfc5c9b74d54fdf028e4ee510e7dea`), jamais au démarrage. Le dossier `/data` appartient à l'utilisateur `agent`.

**L'amorce** (`python -m noyau.amorce`, la commande du conteneur) :

1. Si `DATABASE_URL` n'est pas une base locale (Postgres en Suisse ou chez le client), elle lance le noyau tel quel.
2. Elle demande le mandat à l'objet.
3. Elle restaure : `litestream restore -if-db-not-exists -if-replica-exists`, depuis la lignée courante.
4. **Si la restauration échoue alors qu'une recopie existe, elle n'ouvre pas la base** : `/sante` répond 503 avec la raison, l'objet garde les webhooks et alerte. Repartir d'une base vide ferait d'elle la recopie la plus récente.
5. Elle lance `litestream replicate -exec "python -m noyau"` et lui relaie SIGTERM : Litestream fait sa dernière recopie avant de s'arrêter.

**La configuration de Litestream** : `sync-interval` et `monitor-interval` à 1 s ; un instantané quotidien ; une rétention réglée sur la fenêtre de restauration de 2.2 (7 jours, à confirmer par Julien) ; `path` égal à la lignée, donnée par l'objet.

**Les lignées.** Une restauration à un instant donné repart d'un état plus ancien que la recopie : elle ne reprend pas au même endroit. L'objet ouvre une lignée neuve (`<proprietaire>/<lignée + 1>/`) ; l'ancienne reste jusqu'à la fin de sa rétention.

**SQLite**, par un écouteur `connect` sur le moteur de `stockage.moteur`, sous SQLite seulement : `journal_mode=WAL`, `synchronous=NORMAL`, `busy_timeout=5000`, `foreign_keys=ON`. Toute transaction commence par `BEGIN IMMEDIATE` (la recette de SQLAlchemy pour pysqlite) : deux écrivains du même processus attendent leur tour au lieu d'échouer en cours de route. Le noyau ne force jamais de `wal_checkpoint(TRUNCATE)` : Litestream mène les points de contrôle.

**La santé** (`/sante`) : 503 pendant la restauration ou en cas de refus ; sinon la version des tables, la taille de la base (`base_octets`) et l'heure du dernier commit (`dernier_commit`).

### 5.6 La porte

- **L'arrêt doux** : `redemarrer`, l'alarme et l'atelier remplacent `destroy()` par SIGTERM, puis attendent l'arrêt (45 s au plus : les 30 s de la dernière recopie, et une marge). `destroy()` ne sert plus qu'en dernier recours, avec une alerte.
- **Le gel étanche**, pour la migration et les restaurations : un état `gel` dans le stockage de l'objet. Tant qu'il est posé, aucun démarrage du service normal ; l'alarme se repose sans réveiller le conteneur ; les webhooks sont gardés ; les autres routes répondent 503 avec `Retry-After`.
- **La version** : avant tout gel, toute bascule ou toute restauration, la route d'administration vérifie que l'objet tourne la version déployée (`VERSION_PORTE`).
- **Le mandat, la lignée et le registre d'effacements**, dans le stockage de l'objet ; les liaisons R2 par zone (`RECOPIES_EU`, `RECOPIES_US`, `EXPORTS_EU`, `EXPORTS_US`).
- **L'environnement du conteneur** : `DATABASE_URL=sqlite:////data/base.db` pour une cellule passée à l'option B ; l'adresse Neon gardée à part (`DATABASE_URL_NEON`) jusqu'au retrait de Neon, jamais donnée au service normal.

### 5.7 Cohérence et concurrence

Sous SQLite local, une transaction est une vraie transaction : atomique, sérialisable (un seul écrivain à la fois), durable sur le disque du conteneur puis dans R2. L'adaptation instruction par instruction qu'exigeait l'option A n'a plus d'objet.

Restent à essayer sur SQLite et sur Postgres (phase 2) : la mise à jour perdue sur les abonnements (`forfaits.py`, dont le `FOR UPDATE` est remplacé sous SQLite par `BEGIN IMMEDIATE`), la double prise d'un différé, la double réservation d'une proposition, le double envoi d'un rappel.

### 5.8 Le schéma physique

**La correspondance des types**, pour l'import depuis Postgres :

| Postgres | SQLite | Garde |
|---|---|---|
| `VARCHAR(n)` | `TEXT` | SQLite ne vérifie pas la longueur : `CHECK (length(col) <= n)` sur les colonnes à invariant (`personne` à 80, textes bornés) |
| `FLOAT`, `DOUBLE` | `REAL` | |
| `BIGINT`, `INTEGER` | `INTEGER` | |
| `BOOLEAN` | `INTEGER` 0 ou 1 | `CHECK (col IN (0, 1))` |
| `JSONB` (Agno) | `TEXT` | `CHECK (json_valid(col))` sur nos colonnes JSON |
| `SERIAL` | `INTEGER PRIMARY KEY` | |

**Les écarts à connaître** : `LIKE` ignore la casse ASCII sous SQLite, pas sous Postgres ; le tri du texte suit l'ordre binaire sous SQLite, la collation sous Postgres (les noms accentués) ; `importer` supprime puis réinsère chaque ligne, et `agno_runs` est en `ON DELETE CASCADE` : sous SQLite, l'import se fait toujours dans une base vide.

**Les tables strictes** : nos tables `megga_*` en `STRICT` si SQLAlchemy le permet (sinon un DDL écrit à la main) ; les tables d'Agno restent telles qu'Agno les crée.

**Les index** des requêtes chaudes : un index composé `(personne, quand)` sur `megga_fil` à la place des deux index séparés ; un index partiel `(quand) WHERE etat = 'attente'` sur `megga_rappels` ; `(quand, genre)` sur `megga_journal`. Vérification par `EXPLAIN QUERY PLAN` dans les essais : aucune requête du chemin chaud ne parcourt une table entière. `PRAGMA optimize` après chaque migration de schéma.

**Les migrations de schéma** : toujours en deux temps, compatibles avec le code précédent et le suivant (*expand / contract*). La version vit dans `megga_schema`. Une migration est une transaction.

### 5.9 Cycle de vie et capacité

- **La rétention chaude** (proposition, à valider par Julien selon les contrats) : `agno_runs` et `megga_fil` gardés 180 jours dans la base ; au-delà, versés dans l'export mensuel, puis supprimés. La mémoire d'Agno reste en base.
- **Les seuils** sur `base_octets`, relevé chaque jour par la porte : alerte à 1 Go, plan d'action à 2 Go (rétention plus courte, ou `standard-1` et ses 8 Go). À ajuster à la place libre mesurée en phase 1.
- **L'effacement d'une personne** : une procédure unique qui efface dans toutes les tables (`personne`, `user_id`, `session_id`). La demande est aussi inscrite au registre d'effacements de l'objet (une empreinte de la personne et la date, jamais son numéro) ; après toute restauration, le noyau rejoue le registre avant de servir. Les copies plus anciennes (la recopie dans sa fenêtre de rétention, les exports verrouillés) expirent d'elles-mêmes ; leurs durées sont écrites dans la politique de confidentialité.

### 5.10 Sécurité

- **Isolation par construction** : les props, posées par l'objet, fixent le dossier. Aucun chemin réseau public vers une base ni vers un seau.
- **Aucun secret de base** : plus d'adresse Postgres dans les secrets d'un client basculé, et aucune clé R2 dans un conteneur.
- **Un seul écrivain** : le mandat.
- **La chaîne d'approvisionnement** : Litestream épinglé par version et par empreinte ; l'image reste signée et vérifiée comme aujourd'hui (`scripts/vers_cloudflare.sh`).
- **Le chiffrement** : au repos et en transit par la plateforme ; les exports chiffrés en plus par une clé de MEGGA (enveloppe), pour qu'un accès au seau seul ne suffise pas.
- **Les verrous** : le seau des exports porte des règles de verrou (35 jours sous `quotidien/`, 12 mois sous `mensuel/`). Elles protègent d'une erreur ou d'un conteneur compromis, pas d'un compte administrateur compromis, qui peut les retirer. Le seau des recopies n'en porte pas : Litestream doit pouvoir compacter et supprimer.
- **L'audit** : chaque restauration, export à la demande, effacement et bascule passe par une route d'administration journalisée (qui, quand, quel client, sans contenu).
- **Le retrait de Neon** : les rôles révoqués, puis le projet supprimé sur l'accord écrit de Julien (6.6).

### 5.11 Fiabilité, sauvegarde et reprise

| Mécanisme | RPO | RTO visé | Portée |
|---|---|---|---|
| Recopie continue (Litestream vers R2) | environ 1 s en panne brutale ; nul en arrêt doux | le redémarrage du conteneur, 30 s au plus | panne de machine, redémarrage, déploiement |
| Restauration à un instant donné (Litestream, dans la fenêtre de rétention) | la minute | 15 minutes | erreur humaine, mauvaise migration, corruption logique récente |
| Export logique quotidien (JSONL compressé, seau verrouillé) | 24 heures | 1 heure | au-delà de la fenêtre, recopie perdue ou abîmée, défaut de Litestream, changement de zone, portabilité |
| Neon en lecture seule, jusqu'à son retrait | celui de la bascule | 1 heure | retour arrière d'une bascule (6.2) |

**Restaurer un client à un instant donné** : `POST /admin/clients/:id/base/restaurer { quand }`. La route vérifie la version, gèle, démarre le conteneur en service `restauration` (`litestream restore -timestamp`), ouvre une lignée neuve, rejoue le registre d'effacements, relance le service normal et rejoue les webhooks gardés.

**Restaurer depuis un export** : le même déroulé, avec `stockage.importer` dans une base vide, puis une lignée neuve.

**Les exercices** : chaque mois, sur un client d'essai, une restauration à un instant donné, une restauration depuis un export et une panne brutale sous écriture, chronométrées. Une sauvegarde jamais restaurée ne compte pas.

**Les modes de défaillance**

| Défaillance | Effet | Parade |
|---|---|---|
| Panne brutale du conteneur | jusqu'à environ 1 s d'écritures perdue | RPO accepté ; webhooks gardés tant que le conteneur ne répond pas ; rattrapage des événements de Stripe pour l'atelier |
| Arrêt doux (déploiement, veille) | aucun | dernière recopie de Litestream ; jamais de `destroy()` en routine |
| Restauration en échec au démarrage | base non ouverte, conteneur indisponible | refus d'ouvrir (5.5), alerte, webhooks gardés ; reprise à la main depuis la lignée ou un export |
| Deux conteneurs pour une même base | recopie corrompue | mandat ; alerte sur tout refus |
| R2 indisponible | la recopie prend du retard, la base locale continue | Litestream réessaie ; alerte sur l'écart de recopie |
| Objet redémarré (déploiement de la porte) | aucun pour le conteneur | l'interception survit (mesuré) ; vérification de version avant toute opération |
| Disque plein | écritures refusées | seuils de 5.9, alerte |
| Mauvaise migration de schéma | base incohérente | une migration par transaction, essai sur une copie avant, restauration à un instant donné |
| Défaut de Litestream | recopie inutilisable | version épinglée ; exports logiques indépendants |
| Erreur humaine (suppression) | données perdues | restauration à un instant donné, exports verrouillés |

### 5.12 Observabilité

- **Les SLI suivis** : l'écart de recopie (`dernier_commit` du conteneur contre l'heure de la dernière recopie notée par l'objet), la durée de restauration au démarrage, la taille de chaque base, le temps de base par tour, les refus de mandat, les refus de restauration, l'âge du dernier export réussi, la durée du dernier exercice.
- **Les alertes**, dans `porte/src/alertes.js` : écart de recopie au-delà de 60 s, tout refus de mandat, tout refus de restauration, base au-delà de 1 Go, export manqué deux nuits de suite, tout `destroy()` de dernier recours.
- **Le relevé chiffré** : `base_octets`, `restauration_s` et `ecart_recopie_s` rejoignent les chiffres du jour de chaque client, sans contenu.

### 5.13 Coûts (estimé)

| | Neon aujourd'hui | Cible |
|---|---|---|
| 10 clients | environ 15 $ par mois, plus environ 19 $ pour le calcul de l'atelier tenu éveillé | moins de 1 $ par mois : quelques centaines de Mo dans R2 (0,015 $ le Go-mois) et quelques centaines de milliers d'écritures (4,50 $ le million) |
| 100 clients à 500 Mo | à chiffrer selon le calcul Neon | quelques dollars par mois : environ 1 $ de stockage, les écritures de R2, et un appel à l'objet par recopie (0,15 $ le million) |

Le coût caché de Neon, la création à la main d'une base par client, disparaît. À vérifier sur la première facture après la vague 1.

## 6. La migration de Neon vers Cloudflare

### 6.1 La stratégie

**Client par client, par vagues, avec une bascule hors ligne courte.** Ni double écriture ni capture des changements : aucun outil sûr ne réplique Postgres vers SQLite, et la double écriture crée des divergences difficiles à réconcilier. La bascule hors ligne est possible parce que **la porte garde déjà les webhooks** quand le conteneur ne répond pas (jusqu'à 200 messages, 24 heures) et les rejoue au réveil. La fenêtre visée par client : moins de 10 minutes ; la copie elle-même porte sur quelques Mo.

Limite connue : l'entrée par API (`/api/<client>/messages`) n'est pas gardée ; pendant le gel, elle répond 503 avec `Retry-After`. Prévenir les clients branchés par API, ou basculer dans leur créneau creux.

### 6.2 Le déroulé de bascule d'un client

Chaque étape écrit son résultat dans le journal de pilotage. Une étape en échec arrête tout et déclenche le retour arrière.

1. **Préparer** : une branche Neon de l'instant (`avant-cloudflare-<client>`) ; la porte et l'image de l'option B déployées, sans effet tant que le client n'est pas basculé ; **la version de l'objet vérifiée** ; le dossier du client vide dans le seau des recopies.
2. **Geler** : `POST /admin/clients/:id/migration/geler`. L'objet arrête le conteneur en douceur ; les webhooks entrants sont gardés.
3. **Copier** : l'objet démarre le conteneur en service `migration`, avec l'adresse Neon (en lecture) et une base locale vide, sous Litestream. Le conteneur lance `stockage.exporter` depuis Neon (instantané `REPEATABLE READ`), puis `stockage.importer` dans la base locale. Arrêt doux : Litestream fait sa dernière recopie.
4. **Réconcilier, après une vraie restauration** : l'objet redémarre le conteneur en service `migration` ; l'amorce restaure depuis R2, comme à tout démarrage. Pour chaque table : le nombre de lignes et une empreinte SHA-256 des lignes triées par clé primaire, valeurs normalisées (nombres, JSON trié, textes en UTF-8), sur Neon et sur la base restaurée. Égalité exigée, plus une comparaison complète de 100 lignes tirées au hasard par table. Toute la chaîne est ainsi vérifiée : export, import, recopie, restauration.
5. **Basculer** : `DATABASE_URL` devient la base locale ; l'adresse Neon est gardée à part ; le droit d'écriture du rôle Neon du client est révoqué. C'est une des deux écritures permises sur Neon en production, avec le retour arrière ; Julien la lance ou l'ordonne.
6. **Relancer et vérifier** : démarrage, `/sante`, rejeu des webhooks gardés, un message d'essai de bout en bout si le client a un numéro d'essai.
7. **Surveiller 24 heures** : écart de recopie, erreurs, taille, tours sans réponse.
8. **Retour arrière** si un critère tombe : geler, rendre au rôle Neon son droit d'écriture, exporter la base locale (service `migration`), importer dans Neon, remettre chaque séquence au-dessus de la plus grande clé (`setval`, pour `megga_releves` et `megga_regles`), remettre l'adresse Neon, relancer. Les écritures faites sur Cloudflare entre-temps sont gardées. **Le retour arrière est joué en entier sur le client d'essai avant la vague 0.**

### 6.3 L'ordre des vagues

| Vague | Clients | Condition d'entrée |
|---|---|---|
| 0 (canari) | un client d'essai neuf, sans aucune donnée réelle, avec un numéro d'essai | phase 3 terminée ; exercices réussis ; retour arrière joué |
| 1 | `megga-estates` | 7 jours sans incident sur la vague 0 |
| 2 | `four-seasons-properties` | 14 jours sans incident ; une répétition chronométrée réussie, aller et retour arrière, depuis une branche Neon de sa base vers une cellule d'essai ; créneau convenu avec le client ; **accord de Julien** |
| Nouveaux clients | directement sur l'option B | dès la fin de la vague 1 |

**Four Seasons Properties** : toute action qui touche directement ce client est annoncée à Julien avant d'être lancée, avec ce qui est fait, quand, et l'effet pour le client. Cela vaut pour la branche Neon de répétition, la bascule et un retour arrière. Pendant la bascule, l'agent ne répond pas (moins de 10 minutes visées ; la répétition donne la durée réelle) : les messages WhatsApp sont gardés puis rejoués, les rappels partent au redémarrage, les appels par API reçoivent une erreur.

Le premier essai (base `neondb`, client inactif) n'est pas migré : son export final est archivé au retrait de Neon. La zone États-Unis n'a pas de projet Neon : ses premiers clients naissent directement dans `AgentEtatsUnis`, avec les seaux `us`.

### 6.4 L'atelier

Les mêmes outils et le même déroulé, après la vague 1. Trois préalables :

- la colonne `deleted_at` d'Agno 3.2 dans `agno_component_configs` existe sous Postgres et pas sous SQLite (`docs/atelier.md`) : à corriger dans l'import, après lecture du code d'Agno ;
- `forfaits.py` : le `FOR UPDATE` est remplacé sous SQLite par `BEGIN IMMEDIATE` (5.5), avec l'essai de la mise à jour perdue ;
- **Stripe** : à chaque démarrage, l'atelier relit les événements des 30 dernières minutes (`GET /v1/events`) et les traite une seconde fois sans effet, grâce à un traitement idempotent par identifiant d'événement. Un événement acquitté puis perdu dans une panne est ainsi rattrapé.

Pendant le gel de l'atelier, la porte répond 503 aux webhooks de Stripe (Stripe les renvoie de lui-même) et aux relevés des pilotes (ils réessaient à la minute suivante) : rien n'est accepté sans être écrit. Bénéfice immédiat : plus aucun calcul Neon tenu éveillé.

### 6.5 La console

Dans le périmètre depuis le 28.11.2026 (Julien ne garde pas Neon). Elle passe en dernier, après l'atelier, une fois ses lots en cours arrivés dans `main` et la réserve de Thomas levée avec Julien. Même modèle : la base SQLite dans son unique conteneur, la recopie sous `console/`. Points à traiter :

- son conteneur unique (`max_instances: 1`) est une condition de l'écrivain unique ; le mandat la garantit de toute façon ;
- elle s'endort après 15 minutes sans visite : chaque réveil restaure sa base ; la durée est à mesurer ;
- son code a déjà un chemin SQLite ; `pg_advisory_xact_lock(4247)` devient inutile, les identités `GENERATED ALWAYS AS IDENTITY` deviennent `INTEGER PRIMARY KEY` ;
- les photos en base64 partent dans R2 (proposition) ;
- Litestream entre dans `console/Dockerfile`, et l'amorce s'y écrit en Node ou en shell ;
- sa base Neon n'est pas dans la branche mesurée : elle est mesurée au début de sa phase, en lecture seule.

### 6.6 Le retrait de Neon

1. Tous les clients, l'atelier et la console sur Cloudflare depuis 30 jours, sans retour arrière.
2. Un export final de chaque base Neon (`neondb` comprise) dans le seau des exports, sous `neon/`, verrouillé 12 mois.
3. La révocation des rôles, puis la suppression des branches, du projet `calm-king-39242423` et de la base de la console : **irréversible**, seulement sur l'accord écrit de Julien.
4. Le retrait de `neon.ts`, de `@neon/config` et `@neon/env`, du pilote `pg` de la console, des mentions de Neon dans `docs/plan.md` et `docs/deploiement.md`, et de `DATABASE_URL_NEON` dans le stockage de chaque objet.

## 7. Les phases

Chaque phase se termine par un compte rendu (ce qui est mesuré, ce qui est estimé, ce qui reste) et un point d'arrêt de Julien.

| Phase | Objet | Livrables | Critères de sortie |
|---|---|---|---|
| **0 et 0 bis. Mesure et preuve** | faites le 28.11.2026 | [phase-0.md](phase-0.md) | option A écartée ; option B prouvée sur le banc et choisie par Julien |
| **1. Le socle de l'option B**, sans effet en production | 5.4 à 5.6 | l'image avec Litestream épinglé ; `noyau/amorce.py` ; les réglages de SQLite et `/sante` ; dans la porte, `Reserve` et `Exports`, le mandat, la lignée, l'arrêt doux, le gel, la vérification de version ; les seaux R2 `eu` et `us`, sur l'accord de Julien ; les essais : vitest de la réserve (conformité S3, cloisonnement, mandat), et en intégration continue un aller et retour réel avec le binaire de Litestream contre `wrangler dev` (recopie, restauration, conteneur périmé refusé) | la suite au vert sur SQLite et Postgres ; l'aller et retour de Litestream au vert ; la place libre sur le disque mesurée ; la pagination de R2 vérifiée au-delà de 1 000 fichiers ; une revue de sécurité écrite sans constat ouvert ; aucune cellule basculée |
| **2. Portabilité et outils de migration** | 5.7, 5.8, 6.2 | `importer` (séquences Postgres, base vide sous SQLite, `deleted_at`) ; `stockage.empreintes` (comptes et SHA-256 par table, valeurs normalisées, sur les deux moteurs) ; `BEGIN IMMEDIATE` et les essais d'anomalies ; contraintes, index, `EXPLAIN QUERY PLAN` ; les écarts de sémantique (casse, tri, longueurs) | un aller et retour Neon (copie de développement), SQLite, Neon identique aux empreintes près, suivi d'une insertion dans chaque table à clé auto-incrémentée ; les essais d'anomalies au vert sur les deux moteurs ; aucun parcours complet de table sur le chemin chaud |
| **3. Fiabilité et exploitation** | 5.9 à 5.12 | les lignées et la route de restauration ; les exports quotidiens et mensuels, leurs verrous ; le registre d'effacements ; les SLI, alertes et relevés ; la route de gel ; les déroulés écrits (restaurer, effacer une personne, disque plein, conteneur périmé, retour arrière) | trois exercices réussis et chronométrés sur le client d'essai (instant donné, export, panne brutale) ; les RTO tenus ; la fenêtre de restauration réelle mesurée |
| **4. Migration du plan de données** | 6.2, 6.3 | les routes de gel et de migration, le service `migration`, un compte rendu de réconciliation par client | tous les clients sur l'option B ; 0 écart de réconciliation ; 14 jours sans incident |
| **5. Atelier** | 6.4 | l'atelier sur l'option B, le rattrapage de Stripe | 14 jours sans incident ; pilotage et abonnements inchangés |
| **6. Console** | 6.5 | la console sur l'option B | 14 jours sans incident ; connexion, double authentification et administration inchangées |
| **7. Retrait de Neon** | 6.6 | les exports finaux archivés ; le projet supprimé sur accord | plus aucune dépendance à Neon dans le dépôt |

## 8. Les décisions (ADR)

### ADR-001 : le magasin des données

- **Décision** : une base SQLite sur le disque du conteneur de chaque propriétaire, recopiée en continu par Litestream vers R2 (option B).
- **Contexte** : une base par client, un seul écrivain, données de personnes, juridictions UE et États-Unis, croissance par les conversations.
- **Hypothèses** : la place libre sur le disque suffit, avec la rétention ; un RPO d'environ 1 s en panne brutale est acceptable.
- **Alternatives** : A (mesurée, écartée), C, D, E (section 4).
- **Justification** : instructions locales, vraies transactions, résidence par juridiction, aucun provisionnement, coût quasi nul, format ouvert.
- **Compromis** : un RPO d'environ 1 s en panne brutale ; une taille bornée par le disque ; une restauration à chaque démarrage ; une dépendance à Litestream.
- **Risques** : section 9.
- **Validation** : phase 0 bis ([phase-0.md](phase-0.md), section 8) ; exercices de la phase 3.
- **Conséquences** : la base n'est lisible que par son conteneur ; toute lecture d'administration passe par une route du noyau.
- **Historique** : l'option A (SQLite dans l'objet, par une passerelle SQL), décidée le 27.11.2026, écartée le 28.11.2026 sur la mesure.

### ADR-002 : l'accès à R2

- **Décision** : une réserve servie par l'objet, par interception sortante, sans aucune clé dans le conteneur.
- **Alternatives** : un seau et un jeton R2 par client (cloisonnés, mais une clé dans chaque conteneur et un jeton à créer par client) ; un jeton commun (aucun cloisonnement) ; l'API S3 de R2 en direct (les mêmes défauts).
- **Justification** : cloisonnement par construction, aucun provisionnement, le mandat au même endroit ; prouvée sur le banc.
- **Compromis** : un sous-ensemble de S3 à maintenir, lié aux besoins de Litestream.
- **Validation** : un aller et retour réel avec le binaire de Litestream en intégration continue, à chaque mise à jour de Litestream.

### ADR-003 : la stratégie de migration

- **Décision** : une bascule hors ligne client par client, avec webhooks gardés, une réconciliation par empreintes après une vraie restauration depuis R2, et un retour arrière par la copie inverse.
- **Alternatives** : double écriture ; capture des changements de Postgres ; bascule de tous les clients d'un coup.
- **Justification** : le plus simple qui ne perde rien ; l'outil d'export et d'import existe et est essayé ; le rayon d'impact reste d'un client.
- **Compromis** : quelques minutes sans réponse par client (messages gardés, réponses différées).
- **Validation** : la vague 0 et une réconciliation à zéro écart.

### ADR-004 : l'atelier et la console

- **Décision** : le même modèle que les clients, chacun dans son conteneur, sa recopie dans son dossier.
- **Alternatives** : D1 pour l'atelier (une base, une liaison statique ; la lecture directe par les Workers, dont personne n'a besoin aujourd'hui) ; garder Neon (écarté par Julien).
- **Justification** : un seul modèle, un seul outil, les mêmes exercices.
- **Réexamen** : si un Worker doit lire les données de l'atelier, D1 redevient candidat.

### ADR-005 : sauvegardes et archives

- **Décision** : la recopie continue de Litestream pour la reprise et la restauration à un instant donné ; un export logique quotidien et mensuel dans un seau verrouillé, indépendant de Litestream.
- **Alternatives** : Litestream seul (un seul format, un seul outil) ; les instantanés de conteneur (en bêta, pas continus).
- **Justification** : deux mécanismes indépendants (défense en profondeur) ; l'export couvre aussi la portabilité et le changement de zone.
- **Validation** : les exercices mensuels.

### ADR-006 : Litestream et sa version

- **Décision** : Litestream 0.5.18, épinglé par son empreinte SHA-256 publiée par GitHub, installé à la construction de l'image.
- **Alternatives** : Litestream 0.3.13 (aucune empreinte publiée, ancienne lignée) ; LiteFS (un système de fichiers FUSE et un service de bail, inadaptés à ces conteneurs) ; une recopie écrite par nous (risquée) ; les instantanés de conteneur (en bêta, pas continus).
- **Mise à jour** : lire les notes de version, faire passer l'aller et retour de l'intégration continue et un exercice sur le banc, puis épingler la nouvelle empreinte.

### ADR-007 : un seul écrivain

- **Décision** : un mandat demandé par l'amorce à chaque démarrage, vérifié par la réserve sur toute écriture.
- **Alternatives** : compter sur un conteneur par objet (aucune garantie écrite de la plateforme pendant un déploiement) ; un bail dans Litestream (il n'en a pas) ; un fichier de verrou dans R2 (des écritures conditionnelles à gérer, alors que la réserve centralise déjà tout).
- **Validation** : l'essai du conteneur périmé, sur le banc (avec l'époque) puis en phase 1 (avec le mandat).

## 9. Le registre des risques

| N° | Risque | Probabilité | Impact | Parade | Responsable |
|---|---|---|---|---|---|
| R1 | Panne brutale : jusqu'à environ 1 s d'écritures perdue | certaine à long terme | faible à moyen | RPO accepté ; arrêt doux en routine ; rattrapage de Stripe | Julien |
| R2 | Restauration en échec au démarrage, donc conteneur indisponible | faible | fort | refus d'ouvrir, alerte, webhooks gardés, déroulé de reprise, exercices | Julien |
| R3 | Deux écrivains pour une même base | faible | fort | mandat ; alerte sur tout refus | Julien |
| R4 | Base plus grosse que le disque, ou restauration trop longue | faible | moyen | seuils, rétention, `standard-1` | Julien |
| R5 | Écarts de sémantique entre SQLite et Postgres (casse, tri, longueurs) | moyenne | moyen | contraintes `CHECK` ; essais sur les deux moteurs | Julien |
| R6 | Reprise mal faite après une restauration à un instant donné | moyenne | moyen | lignées ; exercices | Julien |
| R7 | Bascule pendant un appel par API | faible | faible | prévenir ; créneau creux | Julien |
| R8 | Dépendance à une seule plateforme | certaine | moyen | format ouvert (SQLite, LTX), export JSONL, code bi-moteur ; zone suisse et installation chez le client sur Postgres | Thomas |
| R9 | Le conteneur redémarre sur Neon pendant la copie | certaine sans parade | fort | gel étanche et son essai | Julien |
| R10 | Retour arrière en échec (séquences) | certaine sans parade | fort | corrections de l'outil ; retour arrière joué avant la vague 0 | Julien |
| R11 | Un objet garde l'ancienne version une à deux minutes après un déploiement | certaine | moyen | vérification de version avant toute opération | Julien |
| R12 | Suppression du projet Neon avant la migration de la console | faible | fort | console en phase 6, avant le retrait | Julien |
| R13 | Dépendance à Litestream | certaine | moyen | version épinglée et empreinte ; aller et retour en intégration continue ; exports indépendants | Julien |
| R14 | La réserve s'écarte de ce qu'attend une nouvelle version de Litestream | moyenne | moyen | aller et retour réel en intégration continue avant toute mise à jour | Julien |
| R15 | Le mode de placement `default`, déprécié, sert la porte et la console | certaine | moyen | suivre les annonces de Cloudflare ; passage au mode `durable_object` dans un chantier à part | Julien |
| R16 | Événements de Stripe acquittés puis perdus | faible | moyen | rattrapage au démarrage, traitement idempotent | Julien |
| R17 | Effacement d'une personne défait par une restauration | moyenne | fort | registre d'effacements rejoué après toute restauration | Julien |

## 10. Les questions pour Julien

1. Les cibles de 2.2 conviennent-elles (le RPO est accepté depuis le 28.11.2026 ; restent la restauration, le démarrage, la latence) ?
2. Les rétentions, à écrire dans la politique de confidentialité : 180 jours dans la base pour les tours et le fil ? 7 jours de restauration à un instant donné ? 35 jours d'exports quotidiens et 12 mois d'exports mensuels ?
3. Le créneau de bascule de Four Seasons, et faut-il prévenir les clients branchés par API ?
4. La console : la réserve de Thomas est-elle levée ?
5. La date de suppression du projet Neon et de la base de la console.
6. La création des seaux de production (`megga-recopies-eu`, `megga-recopies-us`, `megga-exports-eu`, `megga-exports-us`) et des verrous des exports.
7. Le banc (`megga-agents-banc` et son seau) : le garder jusqu'à la fin de la phase 1, ou le supprimer maintenant ?

## 11. Références

Consultées les 27 et 28.11.2026.

- Litestream : configuration, restauration, recopie, stockages compatibles S3, fonctionnement : https://litestream.io/reference/config/ , https://litestream.io/reference/restore/ , https://litestream.io/reference/replicate/ , https://litestream.io/guides/s3-compatible/ , https://litestream.io/how-it-works/
- Litestream, release v0.5.18 et empreintes de ses binaires : https://github.com/benbjohnson/litestream/releases/tag/v0.5.18
- Cloudflare, conteneurs : trafic sortant et interceptions, accès aux liaisons, limites, placement, mode de placement, API du conteneur dans l'objet, images : https://developers.cloudflare.com/containers/configuration/outbound-traffic/ , https://developers.cloudflare.com/containers/configuration/workers-connections/ , https://developers.cloudflare.com/containers/platform/limits/ , https://developers.cloudflare.com/containers/concepts/placement/ , https://developers.cloudflare.com/containers/configuration/scheduling-policy/ , https://developers.cloudflare.com/containers/api/durable-object-container/ , https://developers.cloudflare.com/containers/guides/image-management/
- Cloudflare, Durable Objects : stockage, limites, tarifs, alarmes, lieu des données : https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/ , https://developers.cloudflare.com/durable-objects/platform/limits/ , https://developers.cloudflare.com/durable-objects/platform/pricing/ , https://developers.cloudflare.com/durable-objects/api/alarms/ , https://developers.cloudflare.com/durable-objects/reference/data-location/
- Cloudflare, R2 : lieu des données, API des Workers, verrous de seau : https://developers.cloudflare.com/r2/reference/data-location/ , https://developers.cloudflare.com/r2/api/workers/workers-api-reference/ , https://developers.cloudflare.com/r2/buckets/bucket-locks/
- Cloudflare, D1, limites : https://developers.cloudflare.com/d1/platform/limits/
- Martin Kleppmann et Chris Riccomini, *Designing Data-Intensive Applications*, 2e édition, O'Reilly (réplication, cohérence, transactions).
- Alex Petrov, *Database Internals*, O'Reilly (journal d'écriture anticipée).
- AWS Well-Architected Framework, pilier Fiabilité, et l'architecture en cellules : https://docs.aws.amazon.com/wellarchitected/latest/framework/welcome.html
- Google, *Site Reliability Engineering* (SLI, SLO, budget d'erreur).
- Référentiel interne : *Database Architect Knowledge Base* (Thomas, 2026).

## 12. Historique

- **27.11.2026** : le plan de Thomas, option A (PR 251).
- **28.11.2026, relecture** : banc séparé de la production, gel étanche, retour arrière (séquences), inventaire des transactions, console comprise, restauration bornée par la bascule, Four Seasons annoncé à Julien. Ce qui vaut pour l'option B est dans ce plan.
- **28.11.2026, phase 0** : l'option A écartée sur la mesure ; Julien choisit l'option B.
- **28.11.2026, phase 0 bis** : l'option B prouvée sur le banc ; ce plan est réécrit pour elle.
