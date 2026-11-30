# Phase 1 : le socle de l'option B, compte rendu

28.11.2026. Plan : [README.md](README.md), sections 5.2 à 5.6 et 7. Prompt : [prompt.md](prompt.md). Pendant la phase, seul le banc `megga-agents-banc` est déployé, deux fois, sur l'accord de Julien du 28.11.2026 ; aucune cellule de client n'est passée à l'option B, Neon n'est pas touché, Four Seasons Properties non plus. Fusionné dans `main` le 29.11.2026 (PR 254) et déployé le même jour, sur l'ordre de Julien ([phase-4.md](phase-4.md), 5.12).

**État : fini** ; la phase 2 a suivi, sur le « go » de Julien du 28.11.2026. Tout est essayé sur ce poste (le vrai binaire de Litestream, l'image de production sous Linux, le banc en local), puis sur la vraie plateforme (section 2.5). Les critères de sortie sont tenus, sauf la création des seaux de production, qui attendait Julien (section 4) : faite le 29.11.2026, sur son accord ([phase-3.md](phase-3.md), 6).

## 1. Ce qui est fait

| Fichier | Rôle |
|---|---|
| `porte/src/reserve.js` | la réserve : la liste blanche tirée de la capture (section 2.1), le secret du bail comme identifiant de clé, les clés de Litestream sous le dossier du propriétaire, la lignée courante en écriture et sa source en lecture, la création seule, les sommes SHA-256 (et CRC32, MD5 pour les suppressions) vérifiées, les curseurs scellés, les erreurs au format S3, des journaux sans contenu |
| `porte/src/recopie.js` | l'état de la recopie dans l'objet : l'incarnation (jamais une base vide par erreur), la lignée, le bail (l'attente des écritures en cours, la lignée neuve au-delà), le témoin, les plafonds d'écriture et d'exports |
| `porte/src/exports.js` | l'entrée des exports : écriture seule, clé choisie par elle, création seule, envoi en plusieurs parties scellé, plafonds, lecture pour le service `restauration` seulement (seaux en phase 3) |
| `porte/src/arret.js` | l'arrêt doux : `/interne/vider`, SIGTERM, l'attente bornée (60 s), `destroy()` en dernier recours avec une alerte |
| `porte/src/agent.js` | l'arrêt doux à la place des trois `destroy()` ; le gel ; la version de l'objet ; le démarrage d'une cellule de l'option B (inactif tant qu'une cellule n'y est pas passée) ; un refus de l'amorce relancé avec un bail neuf ; les appels de la réserve par RPC |
| `porte/src/index.js`, `porte/src/annuaire.js` | les routes de la base (`/admin/clients/:id/base`, `.../geler`, `.../degeler`, et l'atelier), la version vérifiée avant le gel ; les identifiants réservés ; l'incarnation dans l'annuaire |
| `porte/migrations/0005_incarnation.sql` | la colonne `incarnation` de l'annuaire, à appliquer avant de passer une cellule à l'option B (phase 3) |
| `porte/wrangler.jsonc` | les liaisons `RECOPIES_EU` et `RECOPIES_US` (seaux `megga-recopies-eu` et `megga-recopies-us`, à créer avant le déploiement qui les lie : créés le 29.11.2026) |
| `noyau/amorce.py` | l'amorce, commande de l'image : sans `MEGGA_RECOPIE=1`, le noyau tel quel ; avec, la restauration vérifiée contre le témoin, le refus qui n'ouvre jamais la base, Litestream lancé par un tube de configuration, le bail surveillé, un seul SIGTERM relayé |
| `noyau/stockage.py` | les réglages de SQLite sur chaque connexion (`wal_autocheckpoint=0` sous Litestream seulement) |
| `noyau/reseau.py`, `noyau/__main__.py` | le refus des noms en `.internal` par le noyau, sauf l'entrée des exports |
| `noyau/base_locale.py`, `noyau/app.py` | `/sante` : la base (version des tables, taille, dernier commit, TXID local et recopié, place libre) ; l'arrêt borné à 20 s sous Litestream |
| `socle/Dockerfile` | Litestream 0.5.18 épinglé par son empreinte, `/data` à l'agent, l'amorce comme commande |
| `.github/workflows/tests.yml` | l'aller et retour réel avec Litestream (vérifié par son empreinte) dans le travail `noyau` ; l'image sous l'option B de bout en bout dans le travail `image` |
| `porte/test/*.test.js` | 49 essais de plus : la réserve, l'état de la recopie, les exports, l'arrêt doux, le gel, le démarrage de l'option B, les routes, les constats de la revue de sécurité |
| `porte/test/outils/` | un R2 simulé, la réserve locale (une interception par démarrage, comme sur Cloudflare), le scénario de capture |
| `tests/test_amorce.py`, `tests/test_reseau.py`, `tests/recopie/essai_image.py` | l'amorce sans et avec le vrai Litestream ; la garde des noms internes ; l'image de production sous l'option B |
| `banc/src/phase1.js`, `banc/scenario_phase1.py`, `banc/conteneur/mesures.py` | le banc de la phase 1 : une cellule qui hérite d'`AgentEurope` (le vrai code de la porte) sur l'image de production, et le scénario des essais |
| `docs/base-cloudflare/README.md` | les faits vérifiés (1.3), les décisions de la phase (5.4, 5.5), l'ADR-008, le registre des risques |
| `docs/base-cloudflare/captures/`, `docs/base-cloudflare/mesures/` | la capture des opérations de Litestream ; les mesures du banc local |

Commits sur `megga/base-phase-1-2ec938` (PR 254) : `4f24368`, `3f9194e`, `4a67447`, `4894e4e`, et celui des essais sur la plateforme.

## 2. Mesuré

Lieu, sauf mention : le Mac de développement (Apple M, macOS), Node 26.13.0, Python 3.12.13, Docker 29.5.2 sous colima (images amd64 émulées), wrangler 4.162.0. Date : 28.11.2026.

### 2.1 La capture des opérations de Litestream

Commande : `porte/test/outils/serveur-reserve.js` (la vraie réserve, un R2 simulé) et `porte/test/outils/scenario_capture.py` avec Litestream 0.5.18 (`litestream-0.5.18-darwin-arm64.tar.gz`, empreinte SHA-256 `6d3e0875e5416628ef3d274e8f7bb0ecc2a19cbbe76b9ba43efe9901d82a5c84`, celle que publie GitHub). Scénario : écritures continues, une transaction de 12 Mio incompressibles (un envoi en plusieurs parties), compactages, instantanés, rétention, arrêt doux, redémarrage après restauration, restaurations à l'identique, à un instant donné, `-dry-run`, lignée vide, lignée hors des props. Résultat détaillé : [captures/litestream-0.5.18-local.json](captures/litestream-0.5.18-local.json).

690 requêtes : 635 en 200, 53 en 206, 2 refus voulus (une lignée hors des props). Zéro erreur dans les journaux de Litestream. Les opérations, toutes en style de chemin :

| Opération | Requête | En-têtes notables |
|---|---|---|
| ListObjectsV2 | `GET /recopie?list-type=2&prefix=<lignée>/<niveau>/` (et `continuation-token`) | |
| ListObjectsV2 (recherche des recopies v0.3, à la restauration) | `GET /recopie?list-type=2&prefix=<lignée>/generations/&delimiter=/` | |
| PutObject | `PUT /recopie/<clé>?x-id=PutObject` | `x-amz-meta-litestream-timestamp`, `content-type` |
| GetObject | `GET /recopie/<clé>?x-id=GetObject` | `range: bytes=a-` (seule forme vue) |
| HeadObject | `HEAD /recopie/<clé>` | (l'horodatage relu pour une restauration à un instant donné) |
| DeleteObjects | `POST /recopie?delete` | `content-md5`, `x-amz-checksum-crc32` |
| CreateMultipartUpload | `POST /recopie/<clé>?uploads` | `x-amz-meta-litestream-timestamp` |
| UploadPart | `PUT /recopie/<clé>?partNumber=N&uploadId=X&x-id=UploadPart` | `expect: 100-continue` |
| CompleteMultipartUpload | `POST /recopie/<clé>?uploadId=X` | |

Sur toutes : `x-amz-content-sha256` à la somme SHA-256 du corps (charge utile signée), `x-amz-date`, `amz-sdk-invocation-id`, `amz-sdk-request`, `accept-encoding: identity`, un `content-length` ; jamais `aws-chunked`, jamais `transfer-encoding`. `AbortMultipartUpload` n'est pas dans la capture : le SDK ne l'envoie qu'après l'échec d'une partie (code lu), il reste dans la liste blanche.

Ce que la capture a changé : la première liste blanche refusait l'en-tête `x-amz-checksum-crc32` de `DeleteObjects` (34 refus, la rétention ne tournait pas) ; il est accepté pour cette seule opération, et vérifié. Les paramètres jamais vus (`max-keys`, `start-after`, `fetch-owner`, `encoding-type`) sont refusés.

Ce que dit le code de Litestream 0.5.18, lu le 28.11.2026 (`s3/replica_client.go`, `replica.go`, `db.go`, `cmd/litestream/replicate.go`, `server.go`) et confirmé par la capture : un fichier de niveau 0 par TXID, les TXID de niveau 0 se suivent, le dernier n'est jamais effacé ; aucune somme MD5 sur `PutObject` par défaut, mais la charge utile signée suffit (la réserve exige et vérifie la somme SHA-256) ; un second signal interrompt l'arrêt avant la dernière recopie ; la restauration ne laisse aucun état local ; `restore -json` rend le TXID restauré.

### 2.2 L'aller et retour réel avec Litestream

| Essai | Commande | Résultat |
|---|---|---|
| Restauration à l'identique, vérifiée | scénario de capture | TXID restauré `0x61` = témoin 97 ; `integrity_check` ok ; 0,14 à 0,19 s |
| Redémarrage sur la base restaurée | scénario de capture | la recopie reprend la même lignée, le témoin passe de 97 à 112 |
| Restauration à un instant donné | `restore -timestamp` | TXID `0x1e`, à travers `HEAD` et l'horodatage gardé par la réserve |
| Lignée vide | `restore -if-replica-exists` | code 0, rien d'écrit ; sans l'option : code 1, « no matching backup files available » |
| Socket de contrôle | `litestream sync -wait -json` | rend `txid` et `replicated_txid` |
| L'amorce, le noyau, la réserve | `MEGGA_LITESTREAM_ESSAI=<binaire> pytest tests/test_amorce.py` | 3 essais de bout en bout réussis en 22 s : arrêt doux pendant un tour long sans perte, conversation retrouvée ; conteneur périmé arrêté ; recopie tronquée et réserve muette refusées |

### 2.3 L'image de production sous Linux

Commande : `docker build -f socle/Dockerfile` puis `.venv/bin/python tests/recopie/essai_image.py megga-agents:phase1` (amd64 émulé : les durées sont pessimistes).

| Mesure | Valeur |
|---|---|
| Taille de l'image | 188 Mo (Litestream compris) |
| Litestream dans l'image | 0.5.18, vérifié à la construction (`ADD --checksum`) |
| Sans `MEGGA_RECOPIE`, disque en lecture seule | `/sante` en 200, comme en intégration continue |
| Avec `MEGGA_RECOPIE=1` et sans réserve | `/sante` en 503, `{"etat": "refus", "raison": "réserve muette ..."}` |
| Démarrage à vide (restauration, Litestream, noyau) | 11,2 s |
| Arrêt doux pendant un tour long (`docker stop`) | code 0 en 2,78 s ; la réponse du tour est partie ; rien de perdu |
| Redémarrage | 10,7 s, dont la restauration 0,31 s ; TXID 7 = témoin 7 ; la conversation retrouvée |
| Conteneur périmé | arrêté de lui-même (« la réserve refuse le bail de ce conteneur ») |
| Recopie tronquée | refus : « restauration en retard sur le témoin (11 < 36) » |

### 2.4 Le banc joué en local

Commande : `npx wrangler dev --local` dans `banc/` (workerd, Docker pour les conteneurs, le relais d'interception de Cloudflare `cloudflare/proxy-everything`, R2 simulé par Miniflare), puis `python3 banc/scenario_phase1.py http://127.0.0.1:8799 ...`. Le vrai code de la porte (`AgentEurope`), l'image de production. Résultat : [mesures/banc-local-2026-11-28.json](mesures/banc-local-2026-11-28.json).

| Essai | Résultat |
|---|---|
| Premier démarrage (incarnation, bail, restauration à vide) | 12,8 s ; témoin 2 ; écart de recopie 0 |
| Arrêt doux pendant un tour long (8 s de modèle, arrêt à 2,5 s) | la réponse part ; `/interne/vider` 5,6 s, puis arrêt 0,5 s après SIGTERM ; aucun `destroy()` |
| Redémarrage | 10,8 s ; TXID restauré 7 au-dessus du témoin 6 ; la conversation retrouvée |
| Gel | arrêt doux 0,5 s ; 3 webhooks gardés (202) ; les autres routes refusées ; au dégel, rejoués en 12,1 s |
| Une écriture en cours pendant un changement de bail | l'objet a attendu sa fin 6,06 s ; même lignée |
| L'attente expirée (2 s pour l'essai, 2 écritures retenues) | lignée 2 ouverte, alertée ; le successeur a restauré la lignée 1 puis écrit la 2 (témoin 2 : 1) |
| Conteneur périmé | arrêté de lui-même en 15,4 s ; ses 68 écritures refusées (403) |
| Recopie tronquée, vide, réserve muette | trois refus, alertés ; le conteneur arrêté ; la base jamais ouverte (2,5 s, 2,5 s, 32,2 s) |
| Retour au service après les refus | 12,3 s, la conversation entière |
| Le programme de mesure : un envoi de 40 Mio en plusieurs parties de 16 Mio | recopié en 1,55 s, restauré en 1,39 s, 40 lignes sur 40 justes, intégrité ok |
| Ce que voit un processus du conteneur (relais local) | `ptrace_scope` à 1 ; `r2.megga.internal` et `mesure.banc` résolus vers la même adresse (11.0.0.1) ; une requête à cette adresse avec `Host: r2.megga.internal` atteint la réserve : l'aiguillage se fait sur l'en-tête `Host` ; un nom en `.internal` non intercepté ne se résout pas |
| Création seule, somme fausse, pagination de 1 205 fichiers (R2 de Miniflare) | tenue ; refusée ; 1 205 clés distinctes en 2 pages, curseurs scellés |

Deux défauts trouvés et corrigés grâce à ce banc : la source d'une lignée en préparation n'était lisible que par le service `restauration` (le successeur d'une attente expirée ne pouvait pas restaurer) ; un conteneur en refus restait allumé, sans jamais de nouvel essai avec un bail neuf.

### 2.5 Sur la vraie plateforme (le banc)

Le banc `megga-agents-banc`, déployé le 28.11.2026 vers 09 h UTC (versions `45ed9708`, puis `dd841336`), sur l'accord de Julien : la classe `CelluleB1` (le vrai code de la porte), l'image de production poussée dans le registre de Cloudflare, des conteneurs `basic` en juridiction UE, le seau `megga-agents-banc` (UE). Commandes : `python3 banc/scenario_phase1.py https://megga-agents-banc... <jeton> ...` et les commandes `/p1/r2`, `/p1/mesures`. Résultats : [mesures/banc-2026-11-28.json](mesures/banc-2026-11-28.json) et [mesures/banc-mesures-2026-11-28.json](mesures/banc-mesures-2026-11-28.json).

| Essai | Résultat |
|---|---|
| Création seule sur le vrai R2 (`If-None-Match: *`) | tenue : la seconde écriture rend `null`, le contenu reste le premier |
| Somme SHA-256 fausse | refusée par R2 (« The SHA-256 checksum you specified did not match ») |
| Pagination de 1 205 fichiers à travers la réserve, sur le vrai R2 | 1 205 clés distinctes, en 3 pages, curseurs scellés |
| Place sur un conteneur `basic` avec l'image de production | disque de 3,85 Go, dont 0,59 Go pris : **3,25 Go libres** au démarrage |
| Taille d'une requête interceptée | 16 à 128 Mio passent tous (la documentation annonce 100 Mio) ; nos requêtes en portent 32 au plus |
| Un envoi en plusieurs parties à travers la vraie interception | une base de 40 Mio : 1 création, 3 parties de 16 Mio, 1 fin ; recopiée en 2,7 s ; restaurée en 6,1 s (une lecture de 42 Mio) ; 40 lignes sur 40 justes, intégrité ok |
| La capture à travers la vraie interception | les mêmes opérations et les mêmes en-têtes qu'en local, sans réécriture : ni `aws-chunked`, ni `transfer-encoding`, la somme SHA-256 sur chaque requête (les suppressions de la rétention, à 5 minutes, ne sont pas dans ces essais courts : capture locale, 2.1) |
| Les noms interceptés | `r2.megga.internal` et `mesure.banc` résolus vers la même adresse (11.9.0.1) ; une requête à cette adresse avec `Host: r2.megga.internal` atteint la réserve : **l'aiguillage se fait sur l'en-tête `Host`** ; un nom en `.internal` non intercepté ne se résout pas |
| `ptrace_scope` | **absent** (`/proc/sys/kernel/yama` n'existe pas) : les règles ordinaires de ptrace valent, et un processus du même utilisateur peut lire la mémoire de Litestream (ADR-008, R16) |
| Les journaux du Worker (`wrangler tail`) | les appels à la réserve y paraissent, l'en-tête `authorization` masqué (« REDACTED ») : le secret du bail n'y est pas |
| Premier démarrage d'une cellule de l'option B | 12,7 s (incarnation, bail, restauration à vide, Litestream, noyau) |
| Arrêt doux pendant un tour long (8 s de modèle, arrêt à 2,5 s) | la réponse part ; `/interne/vider` 6,0 s, puis arrêt 1,3 s après SIGTERM ; aucun `destroy()` |
| Redémarrage | 21,8 s ; TXID restauré 9 au-dessus du témoin 8 ; la conversation retrouvée |
| Gel | arrêt doux 2,0 s ; 3 webhooks gardés ; l'API refusée ; au dégel, rejoués (22,5 s, le démarrage compris) |
| Une écriture en cours pendant un changement de bail | attendue 6,4 s ; même lignée |
| L'attente expirée (2 s pour l'essai) | lignée 2 ouverte, alertée ; le successeur restaure la lignée 1 puis écrit la 2 |
| Conteneur périmé | arrêté de lui-même 3,8 s après le changement de bail |
| Recopie tronquée, vide, réserve muette | trois refus alertés, le conteneur arrêté, la base jamais ouverte (7,5 s, 10,0 s, 33,5 s) |
| Retour au service après les refus | 22,4 s ; la conversation entière, la continuité vérifiée tour par tour |
| Arrêt doux d'un programme qui ignore SIGTERM (le programme de mesure) | `destroy()` de dernier recours à 60 s, avec l'alerte « arret », jamais résolue seule |
| Un déploiement du Worker pendant qu'un conteneur tourne (le second) | ni arrêt ni signal : le même bail, `/sante` à 200, la conversation continue. L'objet a gardé l'ancien code plus de 3 minutes après le déploiement |

**Ce que la plateforme a appris en plus.** L'alarme d'une cellule relance son conteneur toutes les 4 minutes (la veille de la porte) : sur le banc, les cellules sont gelées à la fin des essais, et aucun conteneur ne tourne. Un déploiement qui change l'image, pendant qu'un conteneur tourne, n'a pas été essayé (le second déploiement ne changeait que le code du Worker) ; la documentation dit que les conteneurs pilotés par un objet ne participent pas aux déploiements progressifs, et la porte les redémarre elle-même (`/admin/redemarrer`), en douceur désormais. Démenti le 29.11.2026 : nos applications sont en politique `default`, et un déploiement qui change l'image remplace les conteneurs en marche, sans l'arrêt doux (R45 ; [phase-4.md](phase-4.md), 5.12).

### 2.6 Les suites

| Suite | Commande | Résultat |
|---|---|---|
| La porte | `cd porte && npm test` | 120 réussis (71 avant la phase) |
| Le noyau sur SQLite, avec Litestream | `MEGGA_LITESTREAM_ESSAI=... .venv/bin/python -m pytest -q` | 698 réussis, 5 sautés (681 et 5 avant la phase) |
| Le noyau sur Postgres 17 local (Docker) | `TEST_POSTGRES_URL=... .venv/bin/python -m pytest -q` | 718 réussis, 7 sautés |
| La porte et le banc construits | `npx wrangler deploy --dry-run` | sans erreur ; la porte montre `RECOPIES_EU` et `RECOPIES_US` |

## 3. Estimé et à vérifier

- **À vérifier, sans moyen de le provoquer** : l'arrêt d'un conteneur par la maintenance d'un hôte (non documenté). Le pire cas reste le RPO de 2.2.
- **À vérifier plus tard** : un déploiement qui change l'image pendant qu'un conteneur tourne (attendu : rien, la porte redémarre elle-même) ; la capture des suppressions de la rétention à travers la vraie interception (vues en local) ; la durée de restauration d'une base de 1 Go (2.2 : 30 s au plus ; 6,1 s mesurées pour 42 Mio).
- **Estimé** : deux appels à l'objet par écriture dans R2, soit environ une écriture par seconde sous charge et autant d'appels (le coût de 5.13) ; la vérification du bail toutes les 10 s par l'amorce, 8 640 appels par jour et par conteneur.
- **Renvoyé en phase 2** : `BEGIN IMMEDIATE` pour les transactions d'écriture sous SQLite, avec la mesure de son effet sur la boucle asyncio (plan, 2.3) ; l'export par `VACUUM INTO`.
- **Renvoyé en phase 3** : la recopie confirmée des écritures critiques (la socket est prête) ; l'écart de recopie en secondes (il est en TXID) ; les exports chiffrés et leurs seaux.

## 4. Les critères de sortie (plan, section 7)

| Critère | État |
|---|---|
| Sans effet sur les données des clients ; seul l'arrêt doux change pour tous les conteneurs, essayé d'abord sur le banc | **tenu** : aucune cellule n'est passée à l'option B (il faut `recopie.active`, posé par aucune route) ; l'arrêt doux essayé sur l'image, sur le banc local et sur le vrai banc (2.5), dernier recours compris |
| La suite au vert sur SQLite et sur Postgres | **tenu** sur ce poste (2.5) ; l'intégration continue de la PR le confirmera |
| La capture des opérations de Litestream | **tenu** : en local (2.1, toutes les opérations) et à travers la vraie interception (2.5, sauf les suppressions de la rétention, hors de ces essais courts) |
| Un envoi en plusieurs parties de plus de 5 Mio | **tenu** : 40 Mio en 3 parties de 16 Mio, à travers la vraie interception, sur le vrai R2 |
| La pagination au-delà de 1 000 fichiers sur le vrai R2 | **tenu** : 1 205 fichiers, 3 pages |
| Les essais du bail (écriture en cours pendant un changement de bail, conteneur périmé arrêté) | **tenu** sur la plateforme (2.5) |
| Les essais du refus (recopie vide, tronquée, réserve muette) | **tenu** sur la plateforme |
| L'arrêt doux pendant un tour long, sans perte | **tenu** sur la plateforme |
| Le gel | **tenu** sur la plateforme |
| L'arrêt par la plateforme mesuré | **tenu en partie** : un déploiement du Worker n'arrête ni ne signale un conteneur (mesuré) ; un déploiement qui change l'image n'est pas essayé (la porte redémarre elle-même ; démenti le 29.11.2026 : il remplace les conteneurs en marche, R45) ; la maintenance d'un hôte n'est pas documentée ni provocable : le RPO de 2.2 reste le pire cas |
| La place libre sur le disque mesurée | **tenu** : 3,25 Go libres sur un conteneur `basic` avec l'image de production |
| Une revue de sécurité écrite sans constat ouvert | **tenu** (section 5.1) : 14 constats corrigés avec leurs essais, 3 acceptés avec leur raison ; les points à vérifier vérifiés sur le banc |
| Les seaux des recopies `eu` et `us`, créés sur l'accord de Julien avant le déploiement qui les lie | **créés le 29.11.2026**, sur l'accord de Julien ([phase-3.md](phase-3.md), 6) |

## 5. Les risques

### 5.1 La revue de sécurité

Faite le 28.11.2026 par une relecture indépendante du code de la phase (sans les conclusions de l'auteur), contre sept menaces : un autre processus du conteneur, un conteneur périmé, l'accès d'un propriétaire à un autre, les chemins de perte de données, le déni de service et le coût, les fuites dans les journaux, l'arrêt et le gel. Elle a vérifié ses constats par des essais locaux. Rien de bloquant pour aujourd'hui (aucune cellule n'est sur l'option B) ; 8 constats importants, 9 mineurs. Chacun est traité :

| N° | Constat | Traitement |
|---|---|---|
| 1 | L'entrée des exports, sans clé, épuisait les plafonds de la recopie ; ses envois n'étaient pas comptés ; ses écritures retenaient un successeur | **corrigé** : budgets à part (`compteur_exports`), envois comptés (64 par jour), seules les écritures visibles de la recopie retiennent un successeur, une alerte par heure au plafond ; essai `exports.test.js` |
| 2 | Un gel posé pendant un démarrage pouvait rendre « fait » avec un conteneur qui démarre | **corrigé** : le gel attend le démarrage en cours ; le démarrage reteste le gel juste avant `start()` ; essai `gel.test.js` |
| 3 | Pendant un gel, les webhooks au-delà de 200 ou de 24 heures étaient perdus sans bruit | **corrigé** : pendant le gel, un webhook par clé, sans limite d'âge, 5 000 au plus, puis 503 (Meta renvoie) ; alertes à 100 et au plafond ; hors gel, une alerte quand des webhooks se perdent ; essai |
| 4 | L'atelier, son stockage perdu, aurait ouvert une base vide | **corrigé** : avant toute incarnation neuve, le seau est lu ; un dossier existant fait refuser, avec une alerte ; essai |
| 5 | Un détenteur du secret pouvait empoisonner le témoin, ou effacer puis recréer un instantané | **corrigé en partie** : fenêtre de 100 TXID au niveau 0 ; un témoin par niveau, qui interdit de recréer un fichier effacé ; alertes. **Reste** : un faux fichier au TXID suivant. Le secret n'est remis qu'à Litestream (ADR-008, R16) |
| 6 | Une fin d'envoi en plusieurs parties rejouée était refusée | **corrigé** : un jeton d'envoi dans les métadonnées de l'objet reconnaît l'envoi rejoué ; essai |
| 7 | Des corps entiers en mémoire ; un JSON sans limite | **corrigé** : l'envoi simple passe en flux, vérifié par R2 ; un budget de 48 Mio de corps par isolat (503 au-delà) ; Litestream deux parties à la fois ; le JSON des exports plafonné |
| 8 | Les alertes de la recopie se résolvaient au premier `/sante` sain | **corrigé** : ces alertes attendent un acquittement (`POST .../base/acquitter`) ; essai |
| 9 | Ni bail ni compte pour une partie ou un abandon | **corrigé** : une partie est déclarée à l'objet (bail, octets) ; un abandon vérifie le bail ; essai |
| 10 | Une ligne de journal du noyau pouvait arrêter le conteneur | **corrigé** : une telle ligne fait seulement vérifier le bail (`/_bail`) |
| 11 | En refus durable, chaque requête refaisait une restauration entière | **corrigé** : un délai croissant (1 à 15 minutes) avant le démarrage suivant ; essai |
| 12 | Un client désactivé puis réinscrit garde son incarnation | **accepté**, avec une règle d'exploitation : une suspension garde les données ; un identifiant n'est jamais rendu à un autre client sans `reinitialiser` ; la procédure de suppression (phase 3) vide l'incarnation |
| 13 | Un SIGTERM pendant le lancement de Litestream pouvait se perdre | **corrigé** : le relais est posé avant le lancement |
| 14 | Des expressions régulières quadratiques sur le XML | **corrigé** : lecture en un passage ; essai (1 Mio en moins d'une seconde) |
| 15 | `/_etat` et `/_bail` sans clé, répétables sans limite | **corrigé** : 20 appels par bail et par 10 s au plus |
| 16 | La garde des noms internes se contourne | **accepté et mesuré** : en local, l'aiguillage se fait sur l'en-tête `Host` ; la garde reste une barrière faible, le secret est la vraie (ADR-008) ; `gethostbyname` gardé aussi |
| 17 | Le scénario du banc ne vérifiait pas la continuité des tours | **corrigé** : chaque tour vérifie le compte exact des messages, avec une seule incertitude bornée là où un titulaire est remplacé pendant qu'il sert (R19) |
| | Les délais d'arrêt sans marge | **corrigé** : sous Litestream, le noyau s'arrête en 20 s au plus (un seul délai pour la veille et les tours), la dernière recopie en 15 s, sous les 45 s de Litestream ; la porte attend 60 s |

**Vérifié ensuite sur le banc** (la revue les avait relevés) : `If-None-Match: *` est respecté par le vrai R2 ; l'aiguillage se fait bien sur l'en-tête `Host` (le constat 16 se confirme sur la plateforme) ; les journaux du Worker masquent l'en-tête `authorization` ; **`ptrace_scope` est absent** sur la plateforme : un processus du même utilisateur peut lire la mémoire de Litestream, donc le secret du bail. Le constat 5 et R16 s'en trouvent renforcés : la barrière du secret tient contre un outil ou une requête détournée, pas contre un code malveillant qui tourne dans le noyau. La parade (Litestream sous un autre utilisateur) est une décision de Julien (section 6).

Aucun constat n'est ouvert : les constats sont corrigés ou acceptés avec leur raison (12, 16, et la part restante du 5), et les points à vérifier attendent le banc.

### 5.2 Le registre

Mis à jour dans le plan (section 9) : R3, R11, R13, R16 et R17 modifiés ; R19 à R23 nouveaux (la réponse d'un conteneur périmé dont l'écriture est refusée, un refus qui dure, un gel de plus de 24 heures, une cellule activée avant la migration 0005 ou un déploiement sans les seaux, un objet qui garde l'ancien code plusieurs minutes).

**Ce que j'ai cherché contre mes propres choix.**
- Le témoin peut-il dépasser la recopie ? Non : il n'avance qu'après une écriture réussie dans R2. Il peut rester en retard d'un fichier (une fin d'écriture perdue), ce qui ne fait jamais refuser à tort une bonne restauration.
- Une incarnation neuve tirée par erreur ferait repartir un client à vide : tout cas ambigu (annuaire vidé, stockage de l'objet perdu, deux valeurs) est un refus, et une incarnation neuve ne se tire que par une décision (`reinitialiser`). Défaut trouvé en écrivant les essais et corrigé : une inscription ratée dans l'annuaire aurait été prise pour un client recréé.
- Un conteneur relancé dans le même bail (par la plateforme ou par Docker) ne reçoit plus le secret : il refuse, et l'objet le relance avec un bail neuf. Vu sur le banc local, corrigé.
- Le coût caché : deux appels à l'objet par écriture et la vérification du bail toutes les 10 s ; chaque redémarrage recopie un instantané entier de la base (le premier fichier après un démarrage), soit la taille de la base à chaque redémarrage.
- La contradiction : le plan disait l'ancienne lignée lisible par le seul service `restauration` ; la lignée neuve après une attente expirée exige que le successeur la lise. Le plan est corrigé (5.4).

## 6. Ce que Julien doit décider avant la phase suivante

1. **Le « go » de la phase 2** (la portabilité, sur une branche Neon de `megga-estates` créée sans expiration, sur son accord).
2. **Les seaux de production** `megga-recopies-eu` et `megga-recopies-us` (plan, question 6), à créer avant de déployer cette PR : sans eux, `wrangler deploy` de la porte échoue. Ils n'ont ni verrou ni expiration (Litestream compacte et efface lui-même, plan 5.10). **Créés le 29.11.2026**, sur l'accord de Julien, avec la règle `envois` du déroulé 1 (les envois abandonnés), en plus de celle que R2 pose de lui-même ([phase-3.md](phase-3.md), 6).
3. **La migration 0005 de l'annuaire**, à appliquer avant de passer une cellule à l'option B (phase 3), sur son accord.
4. **Le banc** (question 8) : il reste déployé, ses trois cellules gelées et sans conteneur. Son seau garde des données fabriquées, sous `clients/b1-phase1/`, `clients/deploiement/`, `clients/mesures/`, `clients/essai-pagination/` (1 205 petits fichiers) et `essais-phase-1/`, et celles de la phase 0. Le garder pour les exercices de la phase 3, ou le supprimer (sur son accord écrit pour cette suppression).
5. **Litestream sous un autre utilisateur Unix** (ADR-008), puisque la plateforme n'a pas de restriction de ptrace : pour que même un code malveillant dans le noyau ne puisse pas lire le secret. Le prix : l'amorce démarre en root puis baisse ses droits, ce qui change l'image pour les installations chez les clients (Helm `runAsNonRoot`, Compose) ; une variante d'image propre à Cloudflare l'éviterait. À trancher avant la phase 4 (la migration des clients).
6. **Les seuils de taille d'une base** (plan, 2.2), à régler sur la place libre mesurée (3,25 Go) : je propose une alerte à 1 Go et un plan d'action à 1,5 Go, puisque l'export par `VACUUM INTO` (phase 2) double la base sur le disque le temps de la copie.
