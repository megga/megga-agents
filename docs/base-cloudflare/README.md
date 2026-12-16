# La base de MEGGA Agents chez Cloudflare : architecture cible et migration depuis Neon

Proposé le 27.11.2026 par Thomas, réécrit le 28.11.2026 pour l'option B, puis corrigé après une relecture en trois parties (sûreté des données, sécurité, cohérence). L'historique est en section 12. Les phases 1 à 4 sont fusionnées dans `main` et déployées le 29.11.2026, sur l'ordre de Julien, la correction de R46 et la phase 5 (l'atelier) le 30.11.2026, et les quatre seaux de production créés sur son accord ; aucune cellule n'est encore passée à l'option B : chaque phase s'ouvre et se ferme sur un point d'arrêt de Julien, et la mise en production reste sur « Fusionne et déploie ». La phase 5 (l'atelier) est construite et essayée en local ([phase-5.md](phase-5.md)) ; ni fusionnée, ni déployée.

- Le prompt d'exécution : [prompt.md](prompt.md).
- Les mesures et les preuves : [phase-0.md](phase-0.md), seule source des chiffres mesurés. Le plan y renvoie.

**Méthode.** Les exigences avant la technologie, la charge mesurée, chaque décision structurante écrite en ADR, chaque affirmation vérifiée par un essai. **Mesuré** : vient du code, de la documentation lue ou du banc. **Estimé** : une hypothèse à remplacer par une mesure. **À vérifier** : une affirmation de documentation ou de code tiers pas encore essayée.

**Vocabulaire.**
- **RPO** : ce qu'une panne peut faire perdre, en temps d'écritures. **RTO** : le temps pour revenir en service. **SLI** : un indicateur mesuré.
- **Propriétaire** : le client, l'atelier ou la console à qui appartient une base.
- **Recopie** : la copie continue de la base dans R2, par Litestream.
- **Lignée** : une suite de recopies sans retour en arrière ; une restauration à un instant donné en ouvre une neuve.
- **Bail** : le droit d'écrire la recopie, donné par l'objet à un seul conteneur à la fois.
- **Témoin** : le dernier numéro de transaction de Litestream (TXID) accepté dans une lignée, gardé par l'objet.

## 0. En bref

- **Aujourd'hui** : des bases Postgres chez Neon (projet `calm-king-39242423`) : `four_seasons_properties`, `megga_estates`, `neondb` (un ancien client d'essai, inactif) et `megga_atelier`. Celle de la console est à une autre adresse. Cloudflare porte déjà les annuaires (D1), un objet par client (Durable Object) et un conteneur par client.
- **La cible, l'option B** : chaque base est un fichier SQLite sur le disque du conteneur de son propriétaire. Litestream la recopie en continu vers R2, dans la juridiction du propriétaire, et la restaure à chaque démarrage. La recopie passe par **la réserve**, une interception sortante servie par l'objet : le conteneur n'a aucune clé, ne voit que son dossier, et seul le titulaire du bail peut écrire.
- **Pourquoi** : chaque instruction est locale, les vraies transactions de SQLite restent, la résidence est garantie par les juridictions du conteneur et du seau, aucune base n'est plus à créer à la main, le coût est faible, et le format (un fichier SQLite, des fichiers LTX) part n'importe où ([phase-0.md](phase-0.md), sections 7 et 8).
- **Le prix, accepté par Julien le 28.11.2026** : une panne brutale d'un conteneur peut faire perdre environ la dernière seconde d'écritures (2.2). Un arrêt doux ne perd rien.
- **La migration** : client par client, avec une bascule hors ligne de quelques minutes (gel, webhooks gardés par la porte), une réconciliation par empreintes faite après une vraie restauration depuis R2, et un retour arrière par la copie inverse. Four Seasons Properties passe en dernier, sur l'accord de Julien. Faite pour tous ; Neon et le retour arrière sont retirés du code le 14.12.2026 (6.6).
- **Ce qui ne change pas** : l'installation chez le client et la zone suisse restent sur Postgres ; le noyau reste bi-moteur (la console, elle, est SQLite seule depuis le 14.12.2026).

## 1. Le point de départ

### 1.1 Les familles de données

| Famille | Où aujourd'hui | Écrivain | Contenu principal | Particularités |
|---|---|---|---|---|
| **Plan de données** : une base par client | Neon, une base par client | le seul conteneur du client | une vingtaine de tables `megga_*` et celles d'Agno (`agno_sessions`, `agno_runs`, `agno_memories`) | la base est le locataire ; `personne` sépare les interlocuteurs |
| **Plan de contrôle** : la base de l'atelier | Neon (`megga_atelier`) | le seul conteneur de l'atelier, dont l'objet s'appelle `megga` | jetons, réglages, ordres et pilotage des installations, abonnements et recharges Stripe, alertes, versions des configurations | multi-client par une colonne `client` ; un relevé de pilote par minute ; les événements de Stripe |
| **Console** | Postgres chez Neon (`CONSOLE_BASE_URL`, hors de la branche mesurée), SQLite en local | son unique conteneur (`max_instances: 1`), endormi après 15 minutes sans visite | Better Auth (comptes, sessions, double authentification), administration, compteurs d'usage, photos en base64 | faits de la branche `megga/console-connecter-bleu` ; migre en dernier |
| **Annuaires** | D1, juridiction UE | les Workers `megga-agents` et `megga-clone` | clients, relevés chiffrés, titulaires du clone | inchangés |
| **État de chaque objet** | stockage de l'objet | la porte | secrets du client, webhooks gardés, alertes | s'y ajoutent l'incarnation, le bail, la lignée, le témoin et le registre d'effacements |

### 1.2 Les faits qui comptent (mesuré dans le code)

- **Le module de la base** : `noyau/stockage.py`, par SQLAlchemy 2.1, en `postgresql+psycopg` ou `sqlite`. `atelier/alertes.py` et `atelier/forfaits.py` ouvrent aussi leurs transactions sur ce moteur. Sous SQLite, Agno passe par `SqliteDb`, qui pose `foreign_keys = ON` et `journal_mode = WAL` sur le moteur partagé, mais seulement à sa création, après `stockage.migrer` (`noyau/app.py`) : les connexions ouvertes avant n'ont pas les clés étrangères.
- **Le chemin SQLite existe** : la suite tourne sur SQLite et sur Postgres ; `stockage.exporter` et `stockage.importer` copient une base en JSONL typé. Trois limites, levées en phase 2 (ADR-010) : `importer` remplaçait les lignes de l'export sans effacer celles qui en sont absentes ; sous SQLite, l'export lisait toutes les tables, donc aussi celles que Litestream ajoute ; et il n'était pas un instantané, car pysqlite n'ouvre pas de transaction pour une lecture.
- **Ce que Postgres fait pour nous** : un verrou consultatif à la migration du schéma (le chemin SQLite se rattrape sur `IntegrityError`) ; un `SELECT ... FOR UPDATE` sur les abonnements, ignoré par SQLite ; un verrou d'Agno sur le numéro de tour d'une session (`pg_advisory_xact_lock`) ; sous SQLite, Agno calcule ce numéro dans l'`INSERT` même, qui tient le verrou d'écriture (code lu et essayé en phase 2) ; un instantané `REPEATABLE READ` pour l'export ; une lecture JSONB dans le suivi ; trois clés auto-incrémentées (`megga_releves`, `megga_regles`, et `megga_recharges` dans l'atelier).
- **L'arrêt d'un conteneur** : la porte appelle `/interne/vider`, puis `destroy()`, un arrêt brutal (`porte/src/agent.js`, trois endroits). Sous SIGTERM, le noyau attend jusqu'à 100 s la fin des tours et de sa veille (`delai_vider`, `noyau/app.py`).
- **Les webhooks** : la porte ne garde un webhook que si le conteneur est arrêté ou si l'envoi lève une exception. Une réponse en erreur, un 404 par exemple, n'est pas gardée.
- **L'atelier acquitte les événements de Stripe** (`atelier/routes_stripe.py`) et les appliquait sans comparer leurs dates ; depuis la phase 5, chacun une seule fois, par son identifiant, et jamais un statut plus ancien sur un plus récent (ADR-019).
- **Les identifiants** : un client peut s'appeler `megga`, `atelier`, `console` ou `neon` (`porte/src/annuaire.js`) ; l'objet de l'atelier s'appelle `megga`.
- **L'image** est construite par `wrangler deploy` depuis `socle/Dockerfile` ; la copie signée de `scripts/vers_cloudflare.sh` ne sert pas encore. En intégration continue, elle démarre avec `DATABASE_URL=sqlite:////tmp/essai.db` sur un disque en lecture seule (`.github/workflows/tests.yml`).
- **Ce qui grossit sans limite** : `agno_runs.run_data`, `agno_sessions`, `agno_memories`, `megga_fil`. Aucune purge.
- **Les volumes** : [phase-0.md](phase-0.md), section 4.

### 1.3 Ce que la plateforme et Litestream offrent (documentation lue les 27 et 28.11.2026)

**Les conteneurs**
- Un disque éphémère, neuf à chaque démarrage : 2 Go en `lite`, 4 Go en `basic`, 8 Go en `standard-1`.
- Placés dans la juridiction de leur objet, jamais garantis à côté de lui.
- Les interceptions sortantes : HTTP et HTTPS vers un nom d'hôte choisi, servies par un `WorkerEntrypoint` sur la machine du conteneur, avec les liaisons du Worker et des props fixées par l'objet. Une interception dure jusqu'à l'arrêt du conteneur, se repose à chaque démarrage et survit au redémarrage de l'objet (mesuré). 128 entrées au plus. Le corps d'une requête interceptée est limité à 100 Mio d'après la documentation (lue le 28.11.2026) ; 128 Mio sont passés sur le banc. Les noms interceptés se résolvent tous vers une même adresse, et l'aiguillage se fait sur l'en-tête `Host` (mesuré en phase 1).
- Un conteneur `basic` qui tourne l'image de production a 3,25 Go libres sur ses 3,85 Go de disque (mesuré en phase 1).
- Depuis l'objet : `start()`, `signal()`, `monitor()`, `destroy()`, `setInactivityTimeout()`.
- La politique d'ordonnancement (`scheduling_policy`) `default` est dépréciée ; `durable_object` est en bêta.
- Un déploiement progressif laisse jusqu'à 15 minutes à un conteneur après SIGTERM ; mais les conteneurs pilotés par un objet, les nôtres, ne participent pas à ces déploiements : ils gardent leur image jusqu'à leur redémarrage (documentation lue le 28.11.2026, et mesuré en phase 0). **Démenti le 29.11.2026** en production : nos applications de conteneurs ont la politique d'ordonnancement `default` (non réglée), et non `durable_object`, la seule que la documentation tient hors des déploiements progressifs. Le déploiement qui changeait l'image a donc remplacé les conteneurs actifs des deux cellules (SIGTERM, sans délai de grâce : `rollout_active_grace_period` à 0) ; leur veille les a relancés sur la nouvelle image (R45 ; [phase-4.md](phase-4.md), 5.12). Les applications du banc sont aussi en `default`. L'arrêt par une maintenance d'hôte n'est pas documenté.
- `destroy()` arrête sans délai de grâce ; `signal()` envoie un signal POSIX ; `monitor()` se résout à la sortie du conteneur.
- Un déploiement qui change l'image (mesuré sur le banc le 28.11.2026, phase 3) : l'application de conteneurs passe par un déploiement progressif (« provisioning », puis « ready » en 6 à 7 minutes, puis la version 2 de l'application en 8 minutes) ; pendant ce temps **et encore après**, un démarrage peut recevoir l'ancienne image ou la nouvelle, d'un démarrage à l'autre d'une même cellule. L'échange entre la réserve et l'amorce se négocie donc par version (l'amorce annonce les siennes), et une opération qui demande la nouvelle image (une restauration) échoue tout de suite, avec la raison, sur l'ancienne.
- Le délai de grâce d'un déploiement (`rollout_active_grace_period`) se compte depuis que le conteneur est connecté à son objet, pas depuis le déploiement : il n'épargne qu'un conteneur connecté depuis moins de ce délai. `wrangler deploy --containers-rollout=none` déploie le Worker seul, sans construire ni changer l'image, et sans toucher aux conteneurs en marche. Tout changement effectif de l'application (l'image, le type d'instance, les limites, le placement, un autre réglage) lance un déploiement progressif ; un déploiement sans changement effectif n'en lance aucun (documentation « Rollouts », mise à jour le 09.11.2026, lue le 29.11.2026 ; [phase-4.md](phase-4.md), 5.13 et 5.14).
- Un changement d'image ou de type d'instance est déployé sur toute l'application, ses conteneurs remplacés ; pour un autre réglage, selon la documentation, tout déploiement progressif remplace aussi les instances qu'il atteint (pas mesuré pour un réglage seul). Passer à `durable_object` demande des changements du code et une application neuve : le réglage seul ne suffit pas (documentation « Scheduling Policies », mise à jour le 24.11.2026, lue le 30.11.2026).

**Les Durable Objects**
- Une seule alarme par objet, 15 minutes par passage. Juridictions `eu`, `us` et `fedramp`.
- Après un déploiement, un objet peut garder un moment l'ancienne version du code (mesuré : une à deux minutes en phase 0, plus de trois minutes en phase 1 pour un objet sollicité) ; un déploiement du Worker seul, l'application de conteneurs inchangée, n'arrête ni ne signale un conteneur allumé (mesuré en phase 1, et sur le banc le 29.11.2026 : [phase-4.md](phase-4.md), 5.13). Qu'un conteneur allumé garde son image jusqu'à son redémarrage est **démenti le 29.11.2026** pour un déploiement qui change l'image : il remplace les conteneurs en marche (R45 ; voir les conteneurs, ci-dessus).
- Un objet joint par `idFromString` n'a pas de nom (`ctx.id.name`) ; une alarme garde le nom de l'objet, sauf une alarme programmée avant le 15.03.2026 et celles qu'on reprogramme depuis elle (documentation `api/id`, mise à jour le 27.05.2026). Sur le banc, une instance jointe d'abord sans son nom l'est restée toute sa vie (R46).

**R2**
- Les juridictions `eu` et `us` (et `fedramp` pour les comptes Enterprise) garantissent le lieu de stockage.
- La liaison Workers : écriture vérifiée par MD5 ou SHA-256, conditions (`onlyIf`, dont les en-têtes conditionnels), liste par préfixe et curseur (1 000 au plus par page ; `startAfter` n'est pas documenté), envoi en plusieurs parties, sans condition ni somme de contrôle sur les parties (documentation lue le 28.11.2026).
- Les verrous de seau se posent par préfixe (1 000 règles au plus) ; un administrateur du compte peut les retirer. Un verrou empêche d'effacer mais n'efface rien : ce sont les règles de cycle de vie qui effacent.

**Litestream 0.5.18**
- La recopie par fichiers LTX numérotés par TXID, chaque seconde par défaut (`sync-interval`) ; compactage à 30 s, 5 min et 1 h ; un instantané quotidien ; une rétention réglable.
- `restore` avec `-if-db-not-exists`, `-if-replica-exists` (qui rend 0 s'il ne trouve rien ; sans lui, une lignée vide sort en erreur), `-timestamp`, `-integrity-check`, `-dry-run`, et `-json`, qui rend le TXID restauré (mesuré en phase 1). La restauration ne laisse aucun état local de Litestream.
- `replicate -exec` lance le programme et s'arrête avec lui. À l'arrêt, un délai global (`shutdown-timeout`, 30 s) couvre l'attente du programme, puis la dernière recopie (`shutdown-sync-timeout`) ; un second signal interrompt l'arrêt avant la dernière recopie (code lu en phase 1).
- Un fichier de niveau 0 porte un seul TXID, et les TXID de niveau 0 se suivent ; le dernier fichier de niveau 0 n'est jamais effacé ; après un redémarrage, le premier fichier est un instantané entier de la base (code lu et mesuré en phase 1).
- Sa position se lit sur le plus grand TXID présent dans la recopie : deux processus qui recopient au même endroit la rendent irrécupérable, et la protection est à la charge de l'utilisateur.
- Il crée ses tables `_litestream_seq` et `_litestream_lock` dans la base.
- Une socket de contrôle (HTTP sur une socket Unix) : `POST /sync` avec `wait` rend le TXID local et le TXID recopié (mesuré en phase 1).
- Le client S3 : charge utile signée (`x-amz-content-sha256` : la somme SHA-256 de chaque corps), aucun `aws-chunked` ni somme CRC sur une écriture vers un point d'accès choisi ; CRC32 et Content-MD5 sur `DeleteObjects` seulement ; l'horodatage de chaque fichier en métadonnée (`x-amz-meta-litestream-timestamp`), relu par `HEAD` pour une restauration à un instant donné (capture de la phase 1).
- L'empreinte SHA-256 de chaque binaire est publiée par GitHub.

**D1** : inchangé, les annuaires.

## 2. Les exigences

### 2.1 Fonctionnelles

1. Garder toutes les données de chaque client, sans doublon, avec la même sémantique qu'aujourd'hui (unicité, échanges conditionnels, purges).
2. Garder le même code pour Cloudflare, la zone suisse et l'installation chez le client (bi-moteur Postgres et SQLite).
3. Exporter et importer un client entier (changement de zone, mode 2, sauvegarde, droit à la portabilité).
4. Effacer une personne sur demande, y compris dans les copies de sauvegarde, au plus tard à leur expiration.
5. Un seul écrivain par base, à tout instant.

### 2.2 Non fonctionnelles

La seule source des cibles du plan ; à valider par Julien.

| Exigence | Cible | Mesure (SLI) |
|---|---|---|
| Durabilité, arrêt doux | aucune écriture validée perdue | essais d'arrêt sous écriture, dont un tour long |
| Durabilité, panne brutale | RPO de 2 s au plus (environ 1 s mesuré, accepté par Julien le 28.11.2026) ; à tout instant, le RPO réel est le plus grand de cette valeur et de l'écart de recopie | essais de panne ; écart de recopie |
| Écritures critiques (événements de Stripe, sécurité de la console) | RPO nul : acquittées après recopie confirmée | essai de panne juste après l'acquittement |
| Écart de recopie | p95 de 2 s au plus ; alerte au-delà de 10 s | TXID local contre témoin ; heure du dernier commit contre heure de la dernière recopie acceptée |
| Restauration au démarrage | 30 s au plus pour une base de 1 Go, en plus du démarrage à froid | durée relevée à chaque démarrage |
| Restauration à un instant donné | à la minute près sur 7 jours ; RTO de 15 minutes | exercice mensuel chronométré |
| Sauvegarde logique, hors Litestream | quotidienne, gardée 35 jours ; mensuelle, gardée 12 mois ; restaurée en 1 heure au plus | âge du dernier export réussi ; exercice |
| Rétention chaude (proposition) | tours et fil gardés 180 jours dans la base | âge des plus vieilles lignes |
| Temps de base par tour | p95 de 10 ms au plus | instrumentation par tour |
| Taille d'une base | alerte à 1 Go, plan d'action à 2 Go ; à ajuster à la place libre mesurée en phase 1 | relevé quotidien |
| Webhooks gardés | alerte à 100 (la garde en tient 200, pendant 24 heures) | relevé |
| Isolation | aucun accès à la recopie ni aux exports d'un autre propriétaire, par construction | essai d'intrusion |
| Un seul écrivain | aucune recopie acceptée hors du titulaire du bail ; un conteneur dont le bail est retiré cesse de servir | essai du conteneur périmé |
| Résidence | données d'un client de l'UE dans l'UE, idem pour les États-Unis | juridiction du conteneur et du seau |
| Provisionnement | aucune étape manuelle de base pour un nouveau client | parcours « nouveau client » |
| Coût | plus bas que Neon à 10 comme à 100 clients | facture |

### 2.3 Les inconnues

À lever en phase 1, sauf mention :
- la place libre sur le disque d'un conteneur `basic` qui tourne l'image de production ;
- la pagination de la réserve au-delà de 1 000 fichiers, sur le vrai R2 ;
- l'envoi en plusieurs parties de Litestream à travers la réserve, jamais réussi sur le banc ([phase-0.md](phase-0.md), section 8) ;
- la taille maximale d'une requête interceptée, et celle des envois de Litestream ;
- ce qu'envoie Litestream pour l'intégrité (Content-MD5, sommes de contrôle), relevé par une capture ;
- la socket de contrôle de Litestream (recopie à la demande, TXID recopié), et la lecture du TXID d'une base restaurée ;
- `onlyIf` de R2 pour une écriture en création seule ;
- l'arrêt d'un conteneur par la plateforme (déploiement, maintenance d'un hôte) : SIGTERM, et le délai réellement laissé ;
- en phase 2 : l'effet de `BEGIN IMMEDIATE` sur la boucle asyncio, puisqu'Agno appelle sa base en synchrone (mesuré en phase 2 : négligeable à une charge plausible, des secondes à saturation ; ADR-009, R24) ;
- en phase 3 : la fenêtre réelle de restauration à un instant donné avec la rétention de Litestream (mesurée en accéléré en phase 3 : de la rétention des instantanés à maintenant, à la seconde dans la rétention du niveau 0, au pas du niveau 1 au-delà ; soit en production de 7 à 8 jours, à la seconde sur 5 minutes et à 30 secondes au-delà ; la porte n'accepte que les 7 jours garantis, et refuse un instant plus ancien avant tout gel ; la durée réelle reste à voir par l'exercice mensuel, phase-3.md).

## 3. La charge

| Famille | Profil | Croissance |
|---|---|---|
| Plan de données | OLTP (des transactions courtes), un seul écrivain, rafales au rythme des messages ; de 3 à 5 lectures par écriture (**estimé**) ; 15 à 30 instructions par tour (**estimé**), dont 7 pour Agno (**mesuré**) | linéaire avec les conversations, dominée par `agno_runs` et `megga_fil` |
| Plan de contrôle | OLTP faible, multi-client ; un relevé de pilote par minute, des alertes toutes les 5 minutes | faible |
| Console | OLTP faible, surtout des lectures | faible |

Modèle de capacité : `taille ≈ tours par jour × octets par tour × jours gardés + fil`. La limite est le disque du conteneur, et la durée de restauration au démarrage, qui croît avec la taille ([phase-0.md](phase-0.md), sections 4 et 8).

## 4. Le choix

| Option | Verdict | Source |
|---|---|---|
| A. SQLite dans l'objet du client, par une passerelle SQL | écartée : chaque instruction paie le trajet entre le conteneur et son objet, plus lent que Neon dans tous les placements mesurés | [phase-0.md](phase-0.md), sections 5 et 6 |
| **B. SQLite dans le conteneur, recopié en continu vers R2** | **choisie par Julien le 28.11.2026** | [phase-0.md](phase-0.md), sections 7 et 8 |
| C. D1, une base par client | écartée : une liaison par base dans la configuration du Worker, donc un déploiement par client ; API REST limitée en débit | plan du 27.11.2026 |
| D. Postgres de PlanetScale, facturé par Cloudflare | écartée : hors de l'infrastructure de Cloudflare, latence réseau par instruction comme Neon | plan du 27.11.2026 |
| E. Rester sur Neon | écartée par Julien le 28.11.2026 | |

## 5. L'architecture cible

### 5.1 Les principes

1. **Un écrivain par base**, garanti par le bail (5.4), pas par l'habitude d'un conteneur par client.
2. **L'objet est la source de vérité de la recopie** : incarnation, lignée, bail et témoin.
3. **Des cellules** : un propriétaire, un objet, un conteneur, une base, un dossier dans le seau. Une panne, une migration ou une corruption reste dans sa cellule.
4. **Le stockage suit le calcul** : la base est sur le disque de la machine qui l'emploie.
5. **Aucune clé dans un conteneur** : tout accès à R2 passe par une entrée servie par l'objet, qui décide de ce qui est permis.
6. **Un moteur, deux hébergements** : SQLite chez Cloudflare, Postgres en Suisse et chez le client, derrière le même module.
7. **L'intégrité dans la base** : clés, unicité, `CHECK`, `NOT NULL` dans le schéma.
8. **Deux sauvegardes indépendantes** : la recopie de Litestream, et un export logique dans un autre seau, verrouillé.
9. **Aucun texte de conversation dans les journaux** : des noms de tables, des durées, des tailles, des comptes.

### 5.2 Les noms et la carte des données

**Le nom d'un propriétaire** est `<famille>/<identifiant>/<incarnation>` :
- la famille, `clients`, `atelier` ou `console`, est fixée par la classe de l'objet ;
- l'identifiant est celui de l'annuaire pour un client, `megga` pour l'atelier, le nom de l'objet pour la console ; un identifiant manquant fait refuser le démarrage ;
- l'incarnation est un identifiant aléatoire tiré au premier démarrage de la cellule, gardé dans l'objet et dans l'annuaire, et comparé à chaque démarrage : un client supprimé puis recréé sous le même identifiant ne retrouve jamais l'ancienne recopie ;
- `megga`, `atelier`, `console` et `neon` deviennent des identifiants réservés dans l'annuaire, puis `undefined` et `null` (R46 : un nom absent écrit en toutes lettres) ;
- la juridiction est une constante de la classe de l'objet (`AgentEurope` : `eu`, `AgentEtatsUnis` : `us`), traduite en liaison R2 par une table fermée.

| Données | Magasin | Juridiction | Écrit par | Lu par |
|---|---|---|---|---|
| Tables d'un propriétaire | `/data/base.db` dans son conteneur | celle du conteneur | le noyau | le noyau |
| Recopie | seau `megga-recopies-<juridiction>`, dossier `<propriétaire>/<lignée>/` | celle du seau | Litestream, par la réserve | Litestream, à la restauration |
| Exports logiques | seau `megga-exports-<juridiction>`, dossiers `quotidien/<propriétaire>/` et `mensuel/<propriétaire>/`, chiffrés, verrouillés, effacés à terme | celle du seau | le noyau, par l'entrée des exports | le service `restauration`, la portabilité |
| Incarnation, bail, lignée, témoin, registre d'effacements, secrets, webhooks gardés, alertes | stockage de l'objet | celle de l'objet | la porte | la porte |
| Annuaires | D1 (inchangé) | `eu` | les Workers | les Workers, la console |

Les seaux sont créés sous ces noms le 29.11.2026, sur l'accord de Julien ([phase-3.md](phase-3.md), 6).

### 5.3 Le schéma d'ensemble

```mermaid
flowchart LR
  Meta[Meta, API des logiciels] --> Porte[Worker megga-agents<br/>la porte]
  Porte --> D1[(D1 annuaire)]
  subgraph Cellule["Cellule d'un client (juridiction eu ou us)"]
    Objet[Objet du client<br/>AgentEurope ou AgentEtatsUnis<br/>incarnation, bail, lignée, témoin]
    subgraph Conteneur[Conteneur]
      Noyau[Noyau, Agno]
      Base[(SQLite<br/>/data/base.db)]
      LS[Litestream]
      Noyau --- Base
      LS --- Base
    end
    Reserve[Réserve<br/>r2.megga.internal]
    Exports[Entrée des exports<br/>exports.megga.internal]
    Objet -->|démarre, arrête en douceur| Conteneur
    LS --> Reserve
    Noyau --> Exports
    Reserve -->|bail, témoin| Objet
  end
  Porte --> Objet
  Reserve --> R2r[(R2 recopies)]
  Exports --> R2e[(R2 exports verrouillés)]
```

### 5.4 La réserve et le bail

**Les interceptions.** À chaque `start()`, l'objet pose deux interceptions, dont il fixe seul les props :

```js
const props = { famille: FAMILLE, identifiant, incarnation, juridiction: JURIDICTION, objet: this.ctx.id.toString(), bail };
await this.ctx.container.interceptOutboundHttp("r2.megga.internal", this.ctx.exports.Reserve({ props }));
await this.ctx.container.interceptOutboundHttp("exports.megga.internal", this.ctx.exports.Exports({ props }));
```

`identifiant` est le nom de l'objet, exigé par `nomConnu()` avant le bail (R46). Les noms sont sous `.internal`, un domaine réservé à l'usage privé : sans interception, ils n'aboutissent nulle part.

**Le bail.**
- À chaque démarrage, l'objet tire un bail neuf et le met dans les props. Le conteneur ne peut ni le changer, ni en demander un autre.
- La réserve déclare chaque écriture à l'objet, avant et après : l'objet refuse un bail retiré, compte les écritures en cours et tient le témoin.
- Avant de démarrer un successeur, l'objet retire le bail courant, puis attend la fin des écritures en cours de l'ancien titulaire (30 s au plus ; une écriture déclarée depuis plus de 2 minutes ne compte plus). Au-delà, il alerte et donne au successeur une lignée neuve, en préparation depuis la courante : une écriture tardive de l'ancien ne peut plus se mêler à la sienne, et le successeur restaure la source avant d'écrire la lignée neuve.
- **Le témoin** : pour un fichier de niveau 0, l'objet refuse un TXID qui ne dépasse pas le dernier accepté dans la lignée, et note le nouveau après l'écriture. Il sert aussi à vérifier chaque restauration (5.5).
- Les fichiers LTX s'écrivent en création seule (`If-None-Match: *` pour un envoi simple ; la clé vérifiée absente avant la fin d'un envoi en plusieurs parties, que la liaison ne conditionne pas) : deux écrivains qui visent la même clé échouent au lieu de s'écraser. Un envoi rejoué à l'identique (même somme SHA-256 : une réponse perdue, un nouvel essai du SDK) est accepté sans rien changer.
- Un conteneur dont le bail est retiré cesse de servir : au premier refus de la réserve, ou à la vérification du bail toutes les 10 secondes, l'amorce arrête le noyau.
- Un refus de l'amorce (restauration refusée, réserve muette, secret déjà remis) est alerté par l'objet, qui arrête le conteneur en douceur : le démarrage suivant, à l'alarme et de plus en plus tard, tire un bail neuf, et sa restauration est de nouveau vérifiée contre le témoin.
- Sur le banc, une époque posée par l'objet a été essayée ([phase-0.md](phase-0.md), section 8). Le bail y ajoute l'attente des écritures en cours, le témoin et l'arrêt du conteneur périmé.

**La réserve** (`http://r2.megga.internal`) sert à Litestream, sur le seau des recopies, le sous-ensemble exact de S3 qu'il emploie, relevé en phase 1 par une capture :
- une liste blanche d'opérations, de sous-ressources et d'en-têtes ; tout le reste répond 501 ;
- des clés limitées à la forme de celles de Litestream, sous `<propriétaire>/<lignée courante>/` ; la source d'une lignée en préparation en lecture seule, pour la restaurer ; jamais le dernier fichier de niveau 0 effacé ;
- Litestream reconnu par son identifiant de clé, le secret du bail (ADR-008) ;
- en sortie de liste, toute clé hors du dossier écartée et signalée ; des curseurs scellés par un HMAC ;
- des corps lus en flux, de longueur connue et plafonnée à 32 Mio ; `aws-chunked` refusé, puisque Litestream ne l'emploie plus ; la somme SHA-256 de chaque corps exigée, vérifiée par R2 pour un envoi simple et par la réserve pour une partie, une suppression ou une fin d'envoi ;
- des erreurs au format S3, avec les bons codes (503 pour une erreur passagère de R2) ;
- un débit et un volume plafonnés par propriétaire ;
- des journaux qui gardent la méthode, la taille, la durée et le résultat, jamais un contenu ni l'en-tête `authorization`.

**Ce que peut un processus du conteneur.** L'interception autorise le conteneur, pas Litestream seul. Les parades, décidées en phase 1 (ADR-008) : les clients HTTP du noyau refusent les noms en `.internal` ; Litestream s'annonce avec un secret par bail, remis une seule fois à l'amorce et passé à Litestream par un tube ; la forme des clés, la lignée courante, la création seule et le témoin bornent ce qui est atteignable ; les exports, ailleurs et verrouillés, restent.

**L'entrée des exports** (`http://exports.megga.internal`) :
- elle n'accepte que l'écriture d'un export, dont elle choisit elle-même la clé (`quotidien/<propriétaire>/<horodatage>-<aléa>`), en création seule, avec un plafond de taille et de nombre par jour ; un export plus gros qu'une requête part en plusieurs parties ;
- elle ne rend un export en lecture qu'au service `restauration`, désigné par l'objet dans les props ;
- les exports sont chiffrés dans le conteneur par enveloppe, avec la seule clé publique de MEGGA ; la clé privée reste hors de la plateforme (question 7). Pour une restauration, la personne qui garde la clé privée ouvre sur son poste la clé de données de cet export seul ; l'objet la remet une fois au service, puis l'oublie (fait en phase 3, ADR-013).

### 5.5 Le conteneur : l'amorce, Litestream et SQLite

**L'image.** Litestream 0.5.18 est installé à la construction de l'image et vérifié par son empreinte publiée (`ADD --checksum=sha256:d3687b9fd0f2e9426bbd3da828429ff3f1dfc5c9b74d54fdf028e4ee510e7dea`). Le dossier `/data` appartient à l'utilisateur `agent`.

**L'amorce** (`python -m noyau.amorce`, la commande du conteneur) :
1. Sans `MEGGA_RECOPIE=1`, que seul l'objet pose, elle lance le noyau tel quel : Postgres, essais, intégration continue, installation chez le client.
2. Elle attend que la réserve réponde (`GET /_etat`), qui rend la lignée et le témoin. Une réserve muette vaut refus.
3. Elle efface `/data/base.db*` et l'état local de Litestream.
4. Elle restaure :
   - témoin nul (lignée jamais écrite) : `restore -if-replica-exists` ; si quelque chose est restauré quand même, c'est un refus ;
   - témoin non nul : `restore -integrity-check quick`, sans `-if-replica-exists` ; refus si rien n'est restauré, ou si le TXID restauré est plus petit que le témoin.
5. Un refus n'ouvre pas la base : `/sante` répond 503 avec la raison, l'objet garde les webhooks et alerte. Repartir d'une base vide ferait d'elle la recopie la plus récente.
6. Elle lance `litestream replicate -exec "python -m noyau"`, relaie SIGTERM à Litestream, et arrête le noyau au premier refus de la réserve.

**La configuration de Litestream** (`noyau/amorce.py`, passée par un tube, `-no-expand-env`) : `sync-interval` et `monitor-interval` d'une seconde ; des parties de 16 Mio ; un instantané quotidien, gardé 8 jours (la fenêtre de 7 jours de 2.2, mesurée en phase 3) ; `path` égal à la lignée ; `shutdown-timeout` de 45 s, au-dessus de l'attente du noyau sous SIGTERM (20 s) plus `shutdown-sync-timeout` (15 s) ; la porte attend 60 s ; la socket de contrôle ouverte (`/data/litestream.sock`) pour les écritures critiques et l'écart de recopie de `/sante`.

**SQLite**, réglé dans `stockage.moteur` dès la création du moteur, sur chaque connexion, sous SQLite seulement : `journal_mode=WAL`, `synchronous=NORMAL`, `busy_timeout=5000`, `foreign_keys=ON`, `secure_delete=ON` (fait en phase 1), et `wal_autocheckpoint=0` sous Litestream seulement (`MEGGA_RECOPIE=1`), puisqu'il mène alors les points de contrôle ; sans lui, le WAL grandirait sans fin. Les transactions d'écriture de nos tables passent par `stockage.ecriture`, qui commence par `BEGIN IMMEDIATE` (ADR-009 ; pas la recette entière de SQLAlchemy, qui romprait les transactions qu'Agno ouvre lui-même) ; les empreintes lisent dans une seule transaction `BEGIN DEFERRED`, qui ne bloque pas les écritures ; l'export lit une copie prise par `VACUUM INTO` (fait en phase 2 : 0,2 s pour une base de 96 Mio, contre 5,5 s pour l'export entier qu'elle ne retient plus).

**Les écritures critiques** : l'atelier n'acquitte un événement de Stripe, et la console une écriture de sécurité (session révoquée, mot de passe, double authentification, clé d'accès), qu'après une recopie confirmée par la socket de contrôle. À défaut : 6.4 et 6.5. Fait en phase 3 pour Stripe et l'effacement d'une personne (`base_locale.confirmer`, ADR-015) ; la console suivra en phase 6. En phase 5, pour l'atelier : ce qui sort de lui à cause d'un événement (les e-mails du parrainage, l'annulation d'un second abonnement) attend aussi la confirmation, et un événement manqué se rattrape au démarrage (ADR-019).

**Le registre d'effacements et le service « restauration »** (phase 3) : après la restauration, avant Litestream, l'amorce rejoue le registre d'effacements de la cellule (`GET /_effacements` à la réserve, avec le secret du bail ; un rejeu en échec est un refus). Le service « restauration » restaure à un instant donné (`restore -timestamp`, l'état vérifié sous le témoin de la source) ou importe un export, rejoue le registre, recopie dans la lignée neuve, attend que tout soit dans R2 (la socket de contrôle), arrête Litestream en douceur, puis rend compte (`POST /_restauration`) ; ADR-012.

**La santé** (`/sante`) : 503 pendant la restauration ou en cas de refus, avec la raison ; sinon la version des tables, la révision de l'image, la taille de la base, l'heure du dernier commit, l'écart de recopie (en TXID, et en secondes depuis la phase 3) et la place libre du disque (fait en phase 1).

**Les tables de Litestream** (`_litestream_*`) ne sont jamais exportées, importées ni comptées : l'export, l'import et les empreintes suivent une liste explicite de tables (`megga_*`, `agno_*`).

### 5.6 La porte

- **Le gel** : un état `gel` dans le stockage de l'objet, testé en tête de `fetch`, de l'alarme et de toutes les routes, avant de regarder si un conteneur tourne. Pendant le gel, aucun service normal ne démarre, l'alarme se repose sans réveil, tous les webhooks sont gardés (même quand un conteneur `migration` ou `restauration` tourne), et les autres routes répondent 503 avec `Retry-After`.
- **L'arrêt doux**, à la place des trois `destroy()` : `POST /interne/vider`, puis SIGTERM, puis l'attente de la fin par `monitor()`, bornée au-dessus du `shutdown-timeout` de Litestream. Le noyau borne son attente sous SIGTERM, puisque `/interne/vider` a déjà fini les tours. `destroy()` ne sert plus qu'en dernier recours, avec une alerte.
- **L'état de la recopie** (incarnation, bail, lignée, témoin, registre d'effacements) vit dans le stockage de l'objet ; les liaisons R2 sont par juridiction (`RECOPIES_EU`, `RECOPIES_US`, `EXPORTS_EU`, `EXPORTS_US`).
- **Les versions** : avant tout gel, bascule ou restauration, la route d'administration vérifie la version du code de l'objet (`VERSION_PORTE`) et la révision de l'image du conteneur (`/sante`). L'échange entre la réserve, l'objet et l'amorce est versionné, et reste compatible sur une version d'écart.
- **L'environnement du conteneur** : `MEGGA_RECOPIE=1` et `DATABASE_URL=sqlite:////data/base.db` pour une cellule passée à l'option B ; l'adresse Neon gardée à part (`DATABASE_URL_NEON`) jusqu'au retrait de Neon, jamais donnée au service normal ; seul le service « migration » la reçoit (la copie la lit en lecture seule, le retour arrière y écrit ; phase 4, ADR-017).

### 5.7 Cohérence et concurrence

Sous SQLite local, une transaction est atomique, sérialisable (un seul écrivain à la fois), durable sur le disque, puis dans R2.

Essayées sur SQLite et sur Postgres en phase 2 (`tests/test_anomalies.py`, deux écritures ou plus au même instant ; le détail et les mesures dans [phase-2.md](phase-2.md)) :

| Opération | Anomalie empêchée | Garantie sous Postgres | Garantie sous SQLite | Avant la phase 2 |
|---|---|---|---|---|
| Fusion de l'état Stripe d'un abonnement (`fusionner_stripe`) | mise à jour perdue | `SELECT ... FOR UPDATE` | `BEGIN IMMEDIATE` (`ecriture`) | perdue sous SQLite |
| Statut d'un abonnement d'après Stripe (`statut`), pendant un changement de forfait | le forfait remis à l'ancien | lu et écrit dans une transaction, `FOR UPDATE` | `BEGIN IMMEDIATE` | remis à l'ancien, sur les deux moteurs |
| Recharge d'une facture (`recharger`) | double recharge | verrou consultatif sur la référence | `BEGIN IMMEDIATE` | trois recharges pour trois livraisons, sur les deux moteurs |
| Deux tours d'une session (Agno, `upsert_run`) | deux tours au même rang | `pg_advisory_xact_lock` d'Agno | le rang calculé dans l'`INSERT` | tenue |
| Prise des messages gardés (`Differes.prendre`) | un message pris deux fois | `DELETE ... RETURNING`, une instruction | la même | pris deux fois, sur les deux moteurs |
| Réservation d'une proposition (`Reseau.reserver`) | deux choix retenus | `UPDATE ... WHERE choix IS NULL` | le même | tenue |
| Envoi d'un rappel échu ou différé (`envoyer_rappels_echus`, `_rappels_differes`) | deux envois, d'un processus ou de deux | réservé dans la base avant l'envoi par un bail daté (`reserve_le`, une écriture conditionnelle, l'état inchangé), rendu s'il échoue, repris par un autre passage après 10 minutes (un conteneur arrêté en route) | le même | deux envois, sur les deux moteurs |

Les attentes de verrou (`banc/mesure_verrous.py`) : à une charge plausible, sous la milliseconde pour une transaction et 25 ms au plus de retard de la boucle asyncio, Litestream compris ; à saturation, le gestionnaire d'attente de SQLite (des sommeils de plus en plus longs) laisse une transaction attendre jusqu'à 3,3 s et bloque la boucle jusqu'à 3,7 s avec Litestream (R24). Sous Postgres, 97 ms au plus.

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

**Les écarts de sémantique** : `LIKE` ignore la casse ASCII sous SQLite, pas sous Postgres ; `lower()` ne connaît que l'ASCII sous SQLite (« É » y reste « É »), tout Unicode sous Postgres ; le tri du texte suit l'ordre binaire sous SQLite, la collation sous Postgres (les noms accentués). Essayés en phase 2 (`tests/test_portabilite.py`) ; notre code n'emploie ni `LIKE` ni un tri de texte par la base pour ce qui se montre, et la règle apprise se compare désormais dans le code (`Regles.apprendre`). Deux écarts du schéma d'Agno 3.2 : `agno_component_configs.deleted_at` sous Postgres seulement (jamais écrite par Agno : laissée vide, refusée pleine), et `agno_components.name` facultative sous Postgres, obligatoire sous SQLite.

**L'import** se fait toujours dans une base vide ou dans des tables vidées, dans la même transaction. Sous Postgres, chaque séquence est remise au-dessus de la plus grande clé (`setval`, pour les trois tables de 1.2). Sous SQLite, les clés étrangères actives et `agno_runs` en `ON DELETE CASCADE` l'imposent de toute façon. Fait en phase 2 (ADR-010), avec le format 2 des exports : une ligne de fin qui compte chaque table, sans laquelle l'import refuse.

**Les tables strictes** : nos tables `megga_*` en `STRICT` (`sqlite_strict` de SQLAlchemy, les types en `TEXT` et `REAL` sous SQLite seulement), avec un `CHECK` de longueur pour chaque `VARCHAR(n)` et `json_valid` pour nos colonnes JSON ; les tables d'Agno restent telles qu'Agno les crée (fait en phase 2, ADR-011).

**Les index des requêtes d'un tour** : un index composé `(personne, quand)` sur `megga_fil` à la place des deux index séparés ; un index partiel `(quand) WHERE etat = 'attente'` sur `megga_rappels` ; `(quand, genre)` sur `megga_journal`. Vérification par `EXPLAIN QUERY PLAN` dans les essais : aucune requête d'un tour ne parcourt une table entière. `PRAGMA optimize` après chaque migration de schéma. Fait en phase 2 (ADR-011) : la migration 3 les pose dans une base existante ; mesurés avant et après (sur des données fabriquées, les échus de 22 ms à 0,02 ms sous SQLite, et sous Postgres un parcours entier de `megga_rappels` évité).

**Les migrations de schéma** : toujours en deux temps, compatibles avec le code précédent et le suivant (ajouter, déployer, remplir, puis retirer dans une version ultérieure). La version vit dans `megga_schema`. Une migration est une transaction (sous SQLite, `BEGIN IMMEDIATE` depuis la phase 2 : pysqlite y jouait le DDL hors de toute transaction) ; une étape ne travaille que sur la connexion qu'on lui donne.

### 5.9 Cycle de vie et effacement

- **La rétention chaude** (2.2) : au-delà, les tours et le fil sont versés dans l'export mensuel, puis supprimés. La mémoire d'Agno reste en base. Pas encore construite : elle attend la réponse de Julien à la question 2 (une purge de données de clients ne se construit pas sur une proposition).
- **La taille** : seuils de 2.2 ; le plan d'action est une rétention plus courte, ou `standard-1`.
- **L'effacement d'une personne** : une procédure unique, dans toutes les tables (`personne`, `user_id`, `session_id`) ; `secure_delete` efface aussi les pages libérées. La demande entre au registre d'effacements de l'objet, sous une empreinte HMAC à clé, jamais sous le numéro. Le registre est rejoué après toute restauration et tout retour arrière, et joint aux exports. Fait en phase 3 (`noyau/effacement.py`, `porte/src/effacements.js`, ADR-014 ; le déroulé : [deroules.md](deroules.md), 6).
- **Les copies plus anciennes** : la recopie dans sa fenêtre de rétention ; les lignées abandonnées, que la porte supprime à la fin de cette fenêtre (192 heures après leur abandon, un passage par jour : fait en phase 3) ; les exports, effacés par les règles de cycle de vie à la fin de leur verrou ; les copies Neon, au retrait de Neon. Ces durées vont dans la politique de confidentialité.

### 5.10 Sécurité

- **L'isolation par construction** : les props posées par l'objet, les familles, l'incarnation, la juridiction par une table fermée. Aucun chemin public vers une base ni vers un seau (accès public de R2 coupé).
- **Aucun secret dans un conteneur** : ni adresse de base, ni clé R2. La seule clé qu'il porte est la clé publique des exports.
- **Un seul écrivain** : le bail (5.4).
- **Ce qu'un processus du conteneur peut atteindre** : 5.4.
- **La chaîne d'approvisionnement** : Litestream épinglé par version et par empreinte. L'image est encore construite par `wrangler deploy` ; elle sera signée et vérifiée quand la porte tirera l'image publiée (`scripts/vers_cloudflare.sh`).
- **Les verrous** : le seau des exports porte deux règles de verrou (`quotidien/` et `mensuel/`, aux durées de 2.2) et les mêmes règles de cycle de vie, posées avant le premier export. Elles protègent d'une erreur ou d'un conteneur compromis, pas d'un administrateur du compte, qui peut les retirer (question 7). Le seau des recopies n'a pas de verrou : Litestream doit compacter et supprimer. Les commandes : [deroules.md](deroules.md), 1 ; jouées le 29.11.2026, sur l'accord de Julien.
- **L'audit** : chaque action d'administration sur la base (activation, gel, dégel, acquittement, restauration, export à la demande, effacement, exercice) et chaque suppression de lignées entrent au journal de la cellule (quand, quel propriétaire, quoi, sans contenu). Le journal ne dit pas qui : le jeton d'administration est partagé (question 7).

### 5.11 Fiabilité, sauvegarde et reprise

| Mécanisme | Ce qu'il couvre |
|---|---|
| Recopie continue (Litestream vers R2) | panne de machine, redémarrage, déploiement |
| Restauration à un instant donné (Litestream, dans la fenêtre de rétention) | erreur humaine, mauvaise migration, corruption logique récente |
| Export logique (chiffré, verrouillé) | au-delà de la fenêtre, recopie perdue ou abîmée, défaut de Litestream, changement de zone, portabilité |
| Neon en lecture seule, jusqu'à son retrait | retour arrière d'une bascule (6.2) |

Leurs RPO et RTO sont en 2.2.

**Restaurer un propriétaire à un instant donné** (`POST /admin/clients/:id/base/restaurer { quand }`) :
1. Vérifier les versions, geler, arrêter en douceur.
2. Ouvrir la lignée L+1, « en préparation ».
3. Démarrer le service `restauration` : il restaure L à l'instant donné, rejoue le registre d'effacements, recopie dans L+1, puis s'arrête en douceur.
4. Basculer sur L+1 seulement après un état complet accepté (témoin non nul) et la fin du service ; sinon, rejouer la restauration.
5. Relancer le service normal, lever le gel, rejouer les webhooks gardés.

**Restaurer depuis un export** : le même déroulé ; le service `restauration` lit l'export par l'entrée des exports et l'importe dans une base vide.

**Fait en phase 3** (ADR-012) : la route rend tout de suite ; l'alarme de l'objet mène les étapes 2 à 5 (elle reprend où elle en était après un redémarrage de l'objet) ; la bascule exige le compte rendu du service et un témoin au moins égal à son TXID ; un instant se cherche dans la lignée qui était la courante à cet instant ; un échec laisse la cellule gelée sur sa lignée, avec l'alerte `recopie_restauration`. Les déroulés : [deroules.md](deroules.md), 4 et 5.

**Les exercices** : chaque mois, sur le client des exercices (6.3), une restauration à un instant donné, une restauration depuis un export et une panne brutale sous écriture, chronométrées. La panne et la bascule interrompue passent par une route réservée à ce client (`…/base/exercice`, la variable `CLIENT_EXERCICES`, vide par défaut). Une sauvegarde jamais restaurée ne compte pas.

**Les modes de défaillance**

| Défaillance | Effet | Parade |
|---|---|---|
| Panne brutale du conteneur | une perte dans le RPO de 2.2 | RPO accepté ; écritures critiques confirmées ; webhooks gardés tant que le conteneur ne répond pas |
| Arrêt doux par la porte (redémarrage, gel, restauration, migration) | aucun | `/interne/vider`, SIGTERM, dernière recopie, attente par `monitor()` |
| Déploiement qui change l'image ou le type d'instance (R45) | le conteneur remplacé sans l'arrêt doux : de 83 s (R45) à environ 200 s sans service au banc ([coupure-remplacer.md](coupure-remplacer.md)), des tours en échec ; aucun acquitté perdu sur le banc au compte par personne (29.11.2026), mais un au compte par message le 02.12.2026 ([perte-acquittee.md](perte-acquittee.md)) | le Worker seul quand l'image ne change pas, les heures creuses sinon (question 20) |
| Écriture en cours quand le bail change | recopie mêlée de deux histoires | attente des écritures en cours, témoin, création seule, lignée neuve si l'attente expire |
| Conteneur dont le bail est retiré | il continuerait de servir | arrêt du noyau au premier refus |
| Restauration vide, tronquée ou en échec | base vide ouverte, puis recopiée | refus d'ouvrir (5.5) ; réserve muette vaut refus ; alerte ; webhooks gardés |
| Bascule de lignée interrompue | lignée neuve vide | « en préparation » tant que le témoin est nul ; restauration rejouée |
| R2 indisponible | la recopie prend du retard, la base locale continue | Litestream réessaie ; alerte sur l'écart de recopie |
| Objet redémarré (déploiement de la porte) | aucun pour le conteneur | l'interception survit ; vérification des versions avant toute opération |
| Disque plein | écritures refusées | seuils de 2.2, alerte |
| Mauvaise migration de schéma | base incohérente | une migration par transaction, essai sur une copie avant, restauration à un instant donné |
| Défaut de Litestream | recopie inutilisable | version épinglée ; exports logiques indépendants |
| Erreur humaine (suppression) | données perdues | restauration à un instant donné, exports verrouillés |

### 5.12 Observabilité

- **Les SLI suivis** : l'écart de recopie (en TXID et en secondes), la durée de restauration au démarrage, la taille de chaque base, le temps de base par tour, les refus de bail, les refus de restauration, les attentes de bail, les webhooks gardés, l'âge du dernier export réussi, les opérations de R2 par propriétaire, la durée du dernier exercice.
- **Les alertes**, dans `porte/src/alertes.js` : les seuils de 2.2 ; tout refus de bail ; tout refus de restauration ; toute attente de bail expirée ; tout `destroy()` de dernier recours ; un export manqué deux nuits de suite ; des opérations de R2 anormales.
- **Le relevé chiffré** : `base_octets`, `restauration_s` et `ecart_recopie_s` rejoignent les chiffres du jour de chaque client, sans contenu.
- **Fait en phase 3** (ADR-016) : les SLI de la base mesurés par le noyau (l'écart de recopie toutes les 5 secondes, en histogramme par jour ; le retard de la boucle asyncio ; les attentes du verrou d'écriture ; les écritures confirmées ; la restauration au démarrage), portés par le relevé, rangés dans les chiffres du jour, jugés par l'objet à chaque relevé (`alertesDeLaBase`) ; l'âge du dernier export ; la durée de chaque restauration dans `GET …/base` (`restaurations`). Pas encore : le temps de base par tour (à tirer du journal des tours) et les opérations de R2 par propriétaire au-delà des plafonds.

### 5.13 Coûts (estimé)

| | Neon aujourd'hui | Cible |
|---|---|---|
| 10 clients | environ 15 $ par mois (`docs/plan.md`), plus le calcul de l'atelier tenu éveillé | quelques dollars par mois |
| 100 clients à 500 Mo | à chiffrer selon le calcul Neon | une dizaine de dollars par mois, surtout les exports gardés (environ 47 copies compressées par base), plus les écritures de R2 et deux appels à l'objet par recopie |

Le coût caché de Neon, la création à la main d'une base par client, disparaît. À vérifier sur la première facture après la vague 1.

## 6. La migration de Neon vers Cloudflare

### 6.1 La stratégie

**Client par client, par vagues, avec une bascule hors ligne courte.** Ni double écriture ni capture des changements : aucun outil sûr ne réplique Postgres vers SQLite, et la double écriture crée des divergences difficiles à réconcilier. La bascule hors ligne est possible parce que la porte garde les webhooks pendant le gel et les rejoue ensuite. La fenêtre visée par client : moins de 10 minutes.

Limite connue : l'entrée par API (`/api/<client>/messages`) n'est pas gardée ; pendant le gel, elle répond 503 avec `Retry-After`. Prévenir les clients branchés par API, ou basculer dans leur créneau creux.

### 6.2 Le déroulé de bascule d'un client

Chaque étape écrit son résultat dans le journal de pilotage. Un incident, c'est une alerte de 5.12, un tour sans réponse ou une écriture perdue.

1. **Préparer** : une branche Neon de l'instant (`avant-cloudflare-<client>`), créée sans expiration sur l'accord de Julien ; la porte et l'image de l'option B déployées ; les versions vérifiées ; l'incarnation tirée, la lignée prête, le témoin nul.
2. **Geler** : le gel ; l'arrêt doux du conteneur ; puis le retrait du droit d'écriture du rôle Neon du client, que Julien fait ou ordonne. Plus rien ne peut écrire chez Neon. Le droit de lire les séquences (`SELECT`) reste : l'export y lit la prochaine clé de chaque table à clé auto-incrémentée (phase 2).
3. **Copier** : le service `migration` (variable `MEGGA_SERVICE`) lit Neon en session `default_transaction_read_only`, avec un instantané `REPEATABLE READ`, et importe dans une base locale vide (liste explicite de tables), sous Litestream. Un arrêt doux fait la dernière recopie.
4. **Réconcilier, après une vraie restauration** : le service `migration` redémarre et l'amorce restaure depuis R2, comme à tout démarrage (témoin non nul). Pour chaque table, le nombre de lignes et une empreinte SHA-256 des lignes triées par clé primaire, valeurs normalisées (nombres, JSON trié, textes en UTF-8), sur Neon et sur la base restaurée. Empreintes identiques exigées sur toutes les tables, et une comparaison complète de 100 lignes tirées au hasard par table.
5. **Basculer** : `DATABASE_URL` devient la base locale ; l'adresse Neon est gardée à part.
6. **Relancer et vérifier** : démarrage, `/sante` (dont la révision de l'image), rejeu des webhooks gardés, un message d'essai de bout en bout si le client a un numéro d'essai.
7. **Surveiller 24 heures** : un export pris juste après la bascule, puis chaque heure ; l'écart de recopie, les erreurs, la taille, les tours sans réponse.

**Avant l'étape 5**, un échec arrête tout : le droit d'écriture est rendu au rôle Neon, le gel est levé et le client repart sur Neon. Rien d'autre n'est écrit chez Neon.

8. **Retour arrière**, après l'étape 5, si un incident survient : geler ; rendre le droit d'écriture au rôle Neon ; prendre le dernier état (la base locale, sinon le dernier export) ; vider les tables Neon et importer, dans la même transaction ; remettre les séquences (5.8) ; rejouer le registre d'effacements ; comparer les empreintes ; remettre l'adresse Neon ; relancer. Les écritures et les suppressions faites sur Cloudflare sont gardées.

L'accord de Julien pour une bascule vaut accord pour son retour arrière pendant les 24 heures de surveillance ; au-delà, le retour arrière se fait sur son ordre. **Le retour arrière est joué en entier, suppressions comprises, sur le canari, avant la vague 0.**

**Construit en phase 4** (ADR-017 et 018 ; le déroulé : [deroules.md](deroules.md), 11 ; [phase-4.md](phase-4.md)) : les routes `…/base/migrer` et `…/base/revenir` ; l'alarme de l'objet mène le service « migration » (le bail de la réserve, l'adresse Neon de la cellule, aucun secret de MEGGA) en deux passages pour l'aller (la copie, puis la vérification après une vraie restauration) et un pour le retour ; la bascule n'a lieu qu'avec deux comptes rendus sans écart, vérifiés contre le témoin ; la cellule reste gelée après la bascule ou le retour, et une personne lève le gel (étape 6) ; le registre d'effacements est rejoué sur la copie avant la recopie, et sur Neon au retour ; les étapes 2 et 8 du droit d'écriture se font par `scripts/droits_neon.py` (la base mise en lecture seule par défaut, puis rendue : ADR-018), et le service les vérifie ; le journal de pilotage et le compte rendu de réconciliation, par `scripts/suivre_migration.py` ; pendant les 24 heures de surveillance, un export juste après le dégel puis chaque heure.

### 6.3 L'ordre des vagues

| Vague | Clients | Condition d'entrée |
|---|---|---|
| 0 (canari) | un client d'essai créé sur Neon pour l'occasion, sans donnée réelle, avec un numéro d'essai | phase 3 terminée ; exercices réussis sur le client des exercices ; retour arrière joué sur le canari |
| 1 | `megga-estates` | 7 jours sans incident sur la vague 0 |
| 2 | `four-seasons-properties` | 14 jours sans incident ; une répétition chronométrée réussie, aller et retour arrière, depuis une branche Neon de sa base vers une cellule d'essai ; un créneau convenu avec le client ; l'accord de Julien |
| Nouveaux clients | directement sur l'option B | dès la fin de la vague 1 |

**Le canari et le client des exercices** sont deux cellules de `megga-agents` sans donnée réelle, créées sur l'accord de Julien. Le client des exercices naît directement sur l'option B, dès la phase 3 ; le canari naît sur Neon, pour être basculé.

**Four Seasons Properties** : toute action qui touche directement ce client est annoncée à Julien et attend son accord : la lecture de sa base, la branche de répétition, la bascule, un retour arrière. Pendant la bascule, l'agent ne répond pas (la répétition donne la durée réelle) : les messages WhatsApp sont gardés puis rejoués, les rappels partent au redémarrage, les appels par API reçoivent une erreur.

La base `neondb` (client inactif) n'est pas migrée : son export final est archivé au retrait de Neon. La zone États-Unis n'a pas de base chez Neon : ses premiers clients naissent directement dans `AgentEtatsUnis`, avec les seaux `us`.

### 6.4 L'atelier

Les mêmes outils et le même déroulé, après la phase 4. Ses préalables :
- la colonne `deleted_at` d'Agno 3.2 dans `agno_component_configs` existe sous Postgres et pas sous SQLite (`docs/atelier.md`) : réglé dans l'import en phase 2 (Agno 3.2 ne l'écrit jamais : laissée vide, refusée pleine ; ADR-010) ;
- `forfaits.py` : le `FOR UPDATE` est complété sous SQLite par `BEGIN IMMEDIATE` (`ecriture`, 5.5), essai de la mise à jour perdue au vert en phase 2 ; une recharge par facture, même livrée plusieurs fois au même instant ;
- `stockage.preparer` ne crée que les tables d'un client : les tables de l'atelier (`megga_abonnements`, `megga_recharges`, `megga_alertes_etats`) se créent avant l'import, comme le fait `banc/aller_retour_neon.py` ;
- **Stripe** : un événement n'est acquitté qu'après recopie confirmée (5.5). À chaque démarrage, l'atelier relit en plus les événements depuis le dernier traité (`GET /v1/events`), dans l'ordre chronologique, avant d'ouvrir sa route : chaque événement est traité une seule fois (par son identifiant), et jamais un statut plus ancien n'écrase un plus récent ;
- le bail (5.4) couvre le cas déjà vu de l'atelier : un démarrage qui chevauche l'arrêt du conteneur précédent.

Pendant son gel, la porte répond 503 aux webhooks de Stripe, qui les renvoie de lui-même, et aux relevés des pilotes, qui réessaient à la minute suivante.

**Construit en phase 5** (ADR-019 et 020 ; le déroulé : [deroules.md](deroules.md), 12 ; [phase-5.md](phase-5.md)) : l'import crée les tables de l'atelier quand un export les nomme (la copie, le retour arrière, la restauration d'un export) ; la base de l'atelier garde son propriétaire, « megga » ; chaque événement de Stripe est traité une seule fois (son identifiant au registre `megga_stripe_evenements`), jamais un statut plus ancien sur un plus récent, et ce qu'il fait sortir de l'atelier (les e-mails du parrainage, l'annulation d'un second abonnement) n'en sort qu'après la recopie confirmée ; au démarrage, le rattrapage relit les événements depuis le dernier traité, moins la fenêtre des relances de Stripe, et jamais avant le premier démarrage de ce code ; la route attend sa fin. Dans la porte, l'atelier reçoit les outils des cellules (le gel, la restauration, la migration, le retour arrière, les exports, la purge), une alarme, un jeton interne pour sa demande d'export, et ses routes `…/atelier/base/migrer`, `revenir`, `restaurer`, `exporter`, `exports`. Le gel répondait déjà 503 à Stripe et aux pilotes (essayé). Restent l'essai sur le banc et la migration en production, sur l'accord de Julien.

### 6.5 La console

Elle passe en dernier, après l'atelier, quand ses lots sont dans `main` et que Julien a levé avec Thomas l'objection posée sur la console. Les faits ci-dessous viennent de la branche `megga/console-connecter-bleu`. Sa réserve, son bail et son amorce s'écrivent dans son propre Worker, `console/hebergement`. Points à traiter :
- son conteneur unique s'endort après 15 minutes sans visite : chaque réveil restaure sa base, et une visite pendant l'arrêt du conteneur précédent attend la fin du bail au lieu de recevoir une erreur ;
- ses écritures de sécurité sont confirmées par la recopie (5.5), ou gardées dans D1 : à décider en phase 6 (question 4) ;
- son code a déjà un chemin SQLite ; son verrou consultatif devient inutile ; ses identités `GENERATED ALWAYS AS IDENTITY` deviennent `INTEGER PRIMARY KEY` ; ses photos en base64 partent dans R2 (proposition) ;
- Litestream entre dans `console/Dockerfile`, et l'amorce s'y écrit en Node ou en shell ;
- sa base Neon est retrouvée et mesurée en lecture seule au début de la phase 6.

**Préparé le 30.11.2026** ([phase-6.md](phase-6.md)) : la console en production vient de `megga/console-vitesse` (`megga/console-connecter-bleu` est fusionnée dans `main`) ; le plan, les lots, les risques R60 à R71 et les décisions D1 à D9. Construit depuis par les lots 1 à 8 ([phase-6-lot-1.md](phase-6-lot-1.md) à [phase-6-lot-8.md](phase-6-lot-8.md)) ; la bascule suit le déroulé 13 ([deroules.md](deroules.md)).

### 6.6 Le retrait de Neon

1. Tous les clients, l'atelier et la console sur Cloudflare depuis 30 jours, sans retour arrière.
2. Un export final de chaque base Neon (`neondb` comprise) dans le seau des exports, sous `neon/`, avec un verrou et une règle de cycle de vie de 12 mois.
3. La révocation des rôles, puis la suppression des branches, du projet `calm-king-39242423` et de la base de la console : **irréversible**, seulement sur l'accord écrit de Julien.
4. Le retrait de `neon.ts`, de `@neon/config` et `@neon/env`, du pilote `pg` de la console, des mentions de Neon dans `docs/plan.md` et `docs/deploiement.md`, et de `DATABASE_URL_NEON` dans le stockage de chaque objet.

**Fait dans le code le 14.12.2026, sur la décision de Julien.** Neon est retiré du code vivant, et le retour vers Neon n'existe plus : aucune cellule, ni l'atelier, ni la console ne peut revenir sur une base Neon. Ce qui part :
- la porte : les routes `migrer` et `revenir`, le service `migration` de la réserve (`/_migration`), la version 3 de l'échange ; une adresse de base (`DATABASE_URL`, `DATABASE_URL_NEON`) est refusée pour une cellule, et une cellule hors de l'option B ne démarre plus ;
- au premier démarrage de chaque objet sur ce code, l'adresse Neon gardée et les empreintes de la migration sont effacées de son stockage, avec une ligne « oublier Neon » au journal ;
- la console : le moteur Postgres et `pg`, l'outil de la migration (`console/migration`), le service `migration` de son amorce, la route `PUT /admin/console/secrets` et le secret `CONSOLE_BASE_URL`, refusé partout s'il reste posé ;
- le noyau : `noyau/migration.py` et le service `migration` de `noyau/amorce.py` ; les outils `scripts/droits_neon.py`, `scripts/droits_neon_console.py`, `scripts/suivre_migration.py`, `scripts/secrets_client.sh` et `scripts/secrets_console.sh` ;
- la racine : `neon.ts` et `@neon/config`, `@neon/env`.

Ce qui reste : l'option B entière (la recopie, le bail, l'incarnation, les lignées, la restauration, les exports chiffrés, le registre d'effacements), et le moteur Postgres du noyau, qui sert l'installation chez le client (5.2, « Ce qui ne change pas »). Le délai de 30 jours du point 1 n'était pas atteint le 14.12.2026 (l'atelier et les clients sont passés le 30.11.2026, la console le 02.12.2026).

**Les exports finaux, faits le 14.12.2026** (point 2) : 24 bases de 8 branches, chacune par `pg_dump`, chiffrée pour la clé publique des sauvegardes puis rouverte avec la clé privée pour vérification, rangée sous `neon/2026-12-14/` dans `megga-exports-eu`, avec un manifeste de leurs empreintes ; verrou de 365 jours, expiration à 366 jours. **La suppression** (point 3) : le projet Neon `megga-console` est supprimé le 14.12.2026 ; le projet `MEGGA` attend l'accord de Julien.

Une cellule naît désormais sur l'option B par sa route `activer` : un client et l'atelier par la porte, la console par son Worker. Une cellule qui garde encore l'adresse d'une base Neon jamais migrée y est refusée, sauf avec `{"base_vide": true}`, confirmé au journal. Une cellule hors de l'option B ne se tait pas : chaque requête et chaque alarme notent l'alerte `hors_option_b`, à acquitter.

## 7. Les phases

Chaque phase se termine par un compte rendu (`docs/base-cloudflare/phase-N.md`) et un point d'arrêt de Julien.

| Phase | Objet | Livrables | Critères de sortie |
|---|---|---|---|
| **0 et 0 bis. Mesure et preuve** | faites le 28.11.2026 | [phase-0.md](phase-0.md) | option A écartée ; option B prouvée sur le banc et choisie par Julien |
| **1. Le socle de l'option B** | 5.2 à 5.6 | l'image avec Litestream épinglé ; `noyau/amorce.py` ; les réglages de SQLite, `/sante`, le refus des noms en `.internal` par les clients HTTP du noyau ; dans la porte : `Reserve` et `Exports`, le bail, le témoin, l'incarnation, la lignée, le gel et sa route, l'arrêt doux, la vérification des versions, les identifiants réservés ; les seaux des recopies `eu` et `us`, créés sur l'accord de Julien avant le déploiement qui les lie ; les essais `node --test` de la porte avec un R2 simulé, et un aller et retour réel avec le binaire de Litestream sur le seau du banc | sans effet sur les données des clients (seul l'arrêt doux change pour tous les conteneurs, essayé d'abord sur le banc) ; la suite au vert sur SQLite et sur Postgres ; la capture des opérations de Litestream ; un envoi en plusieurs parties de plus de 5 Mio ; la pagination au-delà de 1 000 fichiers sur le vrai R2 ; les essais du bail (écriture en cours pendant un changement de bail, conteneur périmé arrêté), du refus (recopie vide, tronquée, réserve muette), de l'arrêt doux pendant un tour long (aucune perte) et du gel ; l'arrêt par la plateforme mesuré ; la place libre sur le disque mesurée ; une revue de sécurité écrite sans constat ouvert |
| **2. Portabilité et outils de migration** | 5.7, 5.8, 6.2 | `importer` (tables vidées, séquences, liste explicite de tables, `deleted_at`) ; l'export par `VACUUM INTO` ; `stockage.empreintes` (comptes et SHA-256 par table, valeurs normalisées, identiques sur les deux moteurs) ; les essais d'anomalies ; contraintes, index, `EXPLAIN QUERY PLAN` ; les écarts de sémantique | un aller et retour Neon, SQLite, Neon, sur une branche Neon de `megga-estates` créée sans expiration sur l'accord de Julien : empreintes identiques sur toutes les tables, suivi d'une insertion dans chaque table à clé auto-incrémentée ; les essais d'anomalies au vert sur les deux moteurs, attentes de verrou mesurées ; aucune requête d'un tour qui parcourt une table entière |
| **3. Fiabilité et exploitation** | 5.9 à 5.12 | les lignées et la route de restauration ; l'entrée des exports, leur chiffrement, les seaux des exports, leurs verrous et leurs règles de cycle de vie ; le registre d'effacements et la suppression des lignées abandonnées ; les écritures critiques confirmées ; les SLI, les alertes, le relevé chiffré ; le client des exercices ; les déroulés écrits (restaurer, effacer une personne, disque plein, conteneur périmé, retour arrière) | trois exercices réussis et chronométrés sur le client des exercices (instant donné, export, panne brutale), plus une bascule de lignée interrompue ; les cibles de 2.2 tenues ; la fenêtre réelle de restauration mesurée |
| **4. Migration du plan de données** | 6.2, 6.3 | la route de migration et le service `migration` ; le canari ; un compte rendu de réconciliation par client | le retour arrière joué sur le canari ; tous les clients sur l'option B ; 0 écart de réconciliation ; 14 jours sans incident |
| **5. Atelier** | 6.4 | l'atelier sur l'option B, avec Stripe confirmé et rattrapé | 14 jours sans incident ; pilotage et abonnements inchangés |
| **6. Console** | 6.5 | la console sur l'option B | 14 jours sans incident ; connexion, double authentification et administration inchangées |
| **7. Retrait de Neon** | 6.6 | les exports finaux archivés ; le projet supprimé sur accord | plus aucune dépendance à Neon dans le dépôt (fait dans le code le 14.12.2026) ; les exports finaux archivés le 14.12.2026 ; `megga-console` supprimé le 14.12.2026, `MEGGA` en attente de l'accord de Julien |

## 8. Les décisions (ADR)

Les références de chaque ADR sont en section 11. Une décision nouvelle s'ajoute ici (ADR-008, et ainsi de suite).

### ADR-001 : le magasin des données

- **Décision** : une base SQLite sur le disque du conteneur de chaque propriétaire, recopiée en continu par Litestream vers R2 (option B).
- **Contexte** : une base par client, un seul écrivain, données de personnes, juridictions UE et États-Unis, croissance par les conversations.
- **Hypothèses** : la place libre sur le disque suffit, avec la rétention ; le RPO de 2.2 est acceptable.
- **Alternatives** : A (mesurée et écartée), C, D, E (section 4).
- **Justification** : instructions locales, vraies transactions, résidence par juridiction, aucun provisionnement, coût faible, format ouvert.
- **Compromis** : le RPO de 2.2 en panne brutale ; une taille bornée par le disque ; une restauration à chaque démarrage ; une dépendance à Litestream.
- **Risques** : section 9.
- **Validation** : phase 0 bis ; essais de la phase 1 ; exercices de la phase 3.
- **Conséquences** : la base n'est lisible que par son conteneur ; toute lecture d'administration passe par une route du noyau.

### ADR-002 : l'accès à R2

- **Décision** : une réserve servie par l'objet, par interception sortante, sans aucune clé dans le conteneur.
- **Alternatives** : un seau et un jeton R2 par client (cloisonnés, mais une clé dans chaque conteneur et un jeton à créer par client) ; un jeton commun (aucun cloisonnement) ; l'API S3 de R2 en direct (les mêmes défauts).
- **Justification** : cloisonnement par construction, aucun provisionnement, le bail au même endroit ; prouvée sur le banc.
- **Compromis** : un sous-ensemble de S3 à maintenir, strict, lié à ce qu'emploie Litestream ; l'interception autorise le conteneur, pas Litestream seul (5.4).
- **Validation** : la capture des opérations de Litestream, puis un aller et retour réel en intégration continue, à chaque mise à jour de Litestream.

### ADR-003 : la stratégie de migration

- **Décision** : une bascule hors ligne client par client, avec webhooks gardés, une réconciliation par empreintes après une vraie restauration depuis R2, et un retour arrière par la copie inverse dans des tables vidées.
- **Alternatives** : double écriture ; capture des changements de Postgres ; bascule de tous les clients d'un coup.
- **Justification** : le plus simple qui ne perde rien ; l'outil d'export et d'import existe ; le rayon d'impact reste d'un client.
- **Compromis** : quelques minutes sans réponse par client (messages gardés, réponses différées).
- **Validation** : le retour arrière joué sur le canari ; une réconciliation à zéro écart à chaque vague.

### ADR-004 : l'atelier et la console

- **Décision** : le même modèle que les clients, chacun dans son conteneur, sa recopie dans son dossier.
- **Alternatives** : D1 pour l'atelier (la lecture directe par les Workers, dont personne n'a besoin aujourd'hui) ; garder Neon (écarté par Julien).
- **Justification** : un seul modèle, un seul outil, les mêmes exercices.
- **Réexamen** : si un Worker doit lire les données de l'atelier, ou si les écritures de sécurité de la console ne peuvent pas être confirmées par la recopie, D1 redevient candidat.

### ADR-005 : sauvegardes et archives

- **Décision** : la recopie continue de Litestream pour la reprise et la restauration à un instant donné ; un export logique quotidien et mensuel, chiffré, dans un seau verrouillé, indépendant de Litestream.
- **Alternatives** : Litestream seul (un seul format, un seul outil) ; les instantanés de conteneur (en bêta, pas continus).
- **Justification** : deux mécanismes indépendants ; l'export couvre aussi la portabilité et le changement de zone.
- **Compromis** : les deux vivent dans le même compte Cloudflare (question 7).
- **Validation** : les exercices mensuels.

### ADR-006 : Litestream et sa version

- **Décision** : Litestream 0.5.18, épinglé par son empreinte SHA-256 publiée par GitHub, installé à la construction de l'image.
- **Alternatives** : Litestream 0.3.13 (aucune empreinte publiée, ancienne lignée) ; LiteFS (un système de fichiers FUSE et un service de bail, inadaptés à ces conteneurs) ; une recopie écrite par nous (risquée) ; les instantanés de conteneur (en bêta, pas continus).
- **Mise à jour** : lire les notes de version, refaire la capture des opérations et l'aller et retour de l'intégration continue, un exercice sur le banc, puis épingler la nouvelle empreinte.

### ADR-007 : un seul écrivain, le bail

- **Décision** : un bail tiré par l'objet à chaque démarrage et posé dans les props des interceptions ; l'attente des écritures en cours avant tout nouveau bail ; le témoin ; l'arrêt du conteneur dont le bail est retiré (5.4).
- **Alternatives** : un mandat demandé par l'amorce et porté dans l'identifiant de clé (écarté à la relecture : tout processus du conteneur peut le demander ou le falsifier) ; une époque seule, comme sur le banc (une écriture en cours au moment du changement passe encore) ; compter sur un conteneur par objet (aucune garantie écrite de la plateforme) ; un fichier de verrou dans R2 (des écritures conditionnelles à gérer, alors que la réserve passe déjà par l'objet).
- **Validation** : les essais du bail en phase 1.

### ADR-008 : Litestream et les autres processus du conteneur

- **Décision** : quatre barrières, sans changer d'utilisateur Unix.
  1. Les clients HTTP du noyau refusent les noms en `.internal` à la résolution (`noyau/reseau.py`, posé par `python -m noyau`), sauf l'entrée des exports. Une barrière faible : en local, les noms interceptés pointent tous vers une même adresse et l'aiguillage se fait sur l'en-tête `Host` (mesuré le 28.11.2026, à confirmer sur la plateforme) ; un code qui vise cette adresse avec un autre `Host` la contourne (confirmé sur la plateforme le 28.11.2026).
  2. Litestream s'annonce à la réserve avec un secret tiré par l'objet avec chaque bail, comme identifiant de clé ; la réserve refuse tout autre identifiant. La réserve ne remet ce secret qu'une fois par bail (`GET /_etat`), au premier appelant : l'amorce, avant qu'aucun autre processus n'existe. Un second appel le rend vide, et l'amorce refuse alors d'ouvrir la base.
  3. Le secret ne touche jamais le disque ni un environnement : la configuration de Litestream passe par un tube (`-config /dev/fd/N`, avec `-no-expand-env`).
  4. Ce qu'atteint quand même un processus qui saurait lire la mémoire de Litestream reste borné : clés de la forme de Litestream, lignée courante seule, création seule, un témoin par niveau (aucun fichier effacé ne se recrée), une fenêtre de 100 TXID au niveau 0 (le témoin ne s'empoisonne pas), jamais le dernier fichier de niveau 0 effacé ; les exports, ailleurs et verrouillés (phase 3). Reste possible : un faux fichier au TXID suivant, qu'on ne peut refuser sans en vérifier le contenu.
- **Contexte** : l'interception autorise le conteneur, pas Litestream seul (5.4). Le noyau fait tourner des agents qui appellent des outils et des dépendances tierces.
- **Hypothèses** : le noyau ne lit pas la mémoire d'un autre processus. **Mesuré sur la plateforme le 28.11.2026 : aucune restriction de ptrace** (`/proc/sys/kernel/yama` absent). Un processus du même utilisateur peut donc lire la mémoire de Litestream et le secret : la barrière 2 tient contre un outil ou une requête détournée, pas contre un code malveillant dans le noyau. La parade, Litestream sous un autre utilisateur, est à trancher avant la phase 4 (phase-1.md, section 6).
- **Alternatives** :
  - un utilisateur Unix à part pour Litestream : écarté pour l'instant. L'image doit démarrer sous l'utilisateur 10001, non privilégié, pour le chart Helm (`runAsNonRoot`) et Compose (`read_only`) ; une amorce qui démarre en root pour changer d'utilisateur changerait l'installation chez tous les clients ;
  - la vérification complète de la signature AWS v4 par la réserve : écartée pour l'instant. Elle dépend des en-têtes signés (`accept-encoding`, `amz-sdk-request`), que l'interception pourrait réécrire ; l'identifiant de clé secret donne déjà l'authentification voulue. À reprendre si la capture sur le banc montre des en-têtes intacts ;
  - aucune barrière au-delà de la première : écarté, une dépendance compromise ou un outil mal borné atteindrait la recopie.
- **Justification** : le secret par bail et sa remise unique ferment la porte à tout processus qui ne lit pas la mémoire de Litestream, pour un coût de quelques lignes, sans changer l'image pour les installations des clients.
- **Compromis** : la socket de contrôle de Litestream (`/data/litestream.sock`, droits 0600) reste ouverte au même utilisateur : un processus du noyau peut demander une recopie (voulu, pour les écritures critiques) ou arrêter la recopie (`/stop`). L'écart de recopie l'alerte (5.12).
- **Risques** : R16.
- **Validation** : `porte/test/reserve.test.js` (identifiant refusé, secret remis une fois), `tests/test_amorce.py` (configuration par un tube, refus sans secret), l'essai de l'image (`tests/recopie/essai_image.py`) ; sur le banc, la capture des en-têtes à travers l'interception.
- **Conséquences** : `litestream replicate -exec` garde le noyau pour enfant ; l'amorce relaie un seul SIGTERM (un second interromprait la dernière recopie) et arrête Litestream au premier refus de bail.
- **Références** : le code source de Litestream 0.5.18 (`s3/replica_client.go`, `cmd/litestream/replicate.go`, `cmd/litestream/main.go`, `server.go`), lu le 28.11.2026.

### ADR-009 : les transactions d'écriture sous SQLite

- **Décision** : toutes nos transactions d'écriture passent par `stockage.ecriture(moteur, verrou=None)`. Sous SQLite, elle commence par `BEGIN IMMEDIATE` : le verrou d'écriture est pris dès le début, et ce que la transaction lit puis écrit vient de la même base. Sous Postgres, une transaction ordinaire (`READ COMMITTED`), avec un verrou consultatif de transaction sur un nom quand rien d'autre ne sérialise deux écritures de la même chose (la référence d'une facture). pysqlite reste dans son mode de transaction d'origine : les lectures sans transaction, et Agno inchangé. Les opérations sans garde sont corrigées sur les deux moteurs : une prise en une instruction (`DELETE ... RETURNING`), un état relu et marqué sous le verrou de la personne.
- **Contexte** : pysqlite n'ouvre la transaction qu'à la première écriture : une lecture faite avant lui échappe, et une mise à jour se perd (mesuré). SQLite ignore `FOR UPDATE`. Agno appelle sa base en synchrone, depuis la boucle asyncio ; le noyau, par `asyncio.to_thread`.
- **Hypothèses** : un conteneur fait quelques transactions d'écriture par seconde (**estimé**) ; Litestream prend le verrou d'écriture à ses points de contrôle (**mesuré** par son effet).
- **Alternatives** :
  - la recette entière de SQLAlchemy (pysqlite sans transaction, `BEGIN IMMEDIATE` émis au début de chaque transaction) : écartée, Agno ouvre lui-même `BEGIN IMMEDIATE` et `BEGIN` dans ses transactions (`agno/db/sqlite/sqlite.py`), qui échoueraient, et chaque lecture prendrait le verrou d'écriture ;
  - `BEGIN DEFERRED` partout : une transaction qui lit puis écrit échouerait (`SQLITE_BUSY_SNAPSHOT`) au lieu d'attendre ;
  - un verrou Python par processus autour des écritures : ne couvre ni Agno ni Litestream ;
  - la base asynchrone d'Agno (`AsyncSqliteDb`), qui sortirait ses écritures de la boucle : un changement d'Agno que la mesure à une charge plausible ne demande pas ; à reprendre si R24 se voit en production.
- **Justification** : les anomalies de 5.7 essayées, rouges sur le code de la phase 1 et vertes après, sur les deux moteurs ; à une charge plausible, l'attente du verrou reste sous la milliseconde et la boucle n'est pas retardée de plus de 25 ms, Litestream compris.
- **Compromis** : une transaction d'écriture tient le verrou depuis son début, lectures comprises (quelques dixièmes de milliseconde) ; à saturation, le gestionnaire d'attente de SQLite, qui dort par paliers jusqu'à 100 ms, est inéquitable : une transaction a attendu 3,3 s, la boucle 3,7 s avec Litestream.
- **Risques** : R24.
- **Validation** : `tests/test_anomalies.py` ; `banc/mesure_verrous.py` ([mesures/verrous-2026-11-28.json](mesures/verrous-2026-11-28.json)).
- **Conséquences** : `migrer` passe aussi par `ecriture` (une migration est une transaction sous SQLite), et une étape ne travaille que sur la connexion qu'on lui donne ; un rappel se réserve dans la base avant son envoi par un bail daté (`reserve_le`, 10 minutes), sans changer son état : un conteneur arrêté en route le laisse expirer, et l'image précédente le voit toujours ; les journaux d'erreurs du noyau passent par `stockage.message`, qui ne garde d'une erreur de la base que son type et sa contrainte (le DETAIL de Postgres cite des valeurs) ; une attente du verrou de plus d'une seconde s'écrit dans le journal, sans contenu ; `stockage.ATTENTES` relève les attentes pour un banc ; les erreurs de la base ne citent plus leurs paramètres (`hide_parameters`).
- **Références** : SQLAlchemy 2.1.8, dialecte SQLite, « Serializable isolation / Savepoints / Transactional DDL » ; Python 3.12, module `sqlite3` (contrôle de transaction d'origine) ; SQLite 3.46, `BEGIN TRANSACTION` et `busy_timeout` ; le code d'Agno 3.2.0 (`upsert_run`, `append_transcript_entries`) ; lus le 28.11.2026.

### ADR-010 : le format des exports, l'import et les empreintes

- **Décision** :
  - le format 2 des exports : un en-tête (format, moteur, propriétaire, tables exportées, tables laissées, prochaine clé de chaque table à clé auto-incrémentée), une ligne par ligne de table dans l'ordre des clés étrangères (un null JSON marqué, distinct d'un NULL SQL), puis une ligne de fin qui compte chaque table ; le format 1 ne se relit qu'en le demandant (`ancien_format`) ;
  - l'import vide toutes les tables portables de la cible et les remplit, dans une seule transaction (les tables verrouillées sous Postgres), puis remet chaque clé auto-incrémentée au-dessus de la plus grande et de la prochaine de la base d'origine (`setval` sous Postgres, `sqlite_sequence` sous SQLite, nos trois tables en `AUTOINCREMENT`) ; il refuse un export sans ligne de fin, aux comptes faux, suivi d'autre chose, qui nomme une table hors de la liste, d'un autre propriétaire (celui que la base source garde dans `megga_reglages`, posé au premier démarrage du noyau, comparé à celui de la cible), ou sans données pour une base qui en a (les versions des tables n'en sont pas ; sauf `forcer`) ; sous Postgres, il n'attend pas un verrou plus de 30 s ; une base SQLite source absente est une erreur, jamais une base vide ; une colonne de l'export absente de la cible est laissée si elle est vide, refusée sinon ;
  - l'empreinte d'une table : le nombre de lignes et la somme SHA-256 de ses lignes en JSON canonique (colonnes non vides triées par nom ; un booléen en 0 ou 1 ; un réel entier en entier ; un JSON lu par le moteur parcouru pour ses nombres ; une date en ISO ; des octets en hexadécimal ; le texte tel quel, en UTF-8), triées par clé primaire selon les points de code (`COLLATE "C"` sous Postgres, l'ordre binaire de SQLite), l'ordre vérifié ligne à ligne.
- **Contexte** : les trois limites de 1.2 ; les étapes 3, 4 et 8 de 6.2 ; R10.
- **Alternatives** : garder le remplacement ligne à ligne (un retour arrière ferait revenir des lignes effacées) ; un import sans ligne de fin (un export tronqué viderait la base, puis la remplirait à moitié) ; trier les lignes en mémoire pour l'empreinte (ne tient pas pour une base de 1 Go) ; une empreinte qui ignore l'ordre (une somme d'empreintes de lignes : ne dit pas où chercher l'écart) ; `pg_dump` et `.dump` de SQLite (deux formats, aucun passage d'un moteur à l'autre).
- **Justification** : un aller et retour Neon, SQLite, Neon sur une branche de `megga-estates`, empreintes identiques sur toutes les tables (phase-2.md).
- **Compromis** : l'image précédente refuse un export au format 2 (« format inconnu ») : une sauvegarde du pilote faite par cette version se recharge avec cette version (R25) ; une sauvegarde au format 1 ne se recharge qu'en le demandant ; un import refusé garde les tables vides que `preparer` a créées avant sa transaction ; dans une empreinte, un NULL SQL vaut une colonne absente (voulu pour `deleted_at`), un null JSON compte ; `agno_components.name` vide sous Postgres ferait refuser l'import vers SQLite (aucune sur `megga-estates`) ; NaN et l'infini s'écrivent null dans nos JSON (SQLite ne les accepte pas).
- **Risques** : R10 ; R25 ; R27.
- **Validation** : `tests/test_portabilite.py` ; `banc/aller_retour_neon.py` ([mesures/aller-retour-neon-2026-11-28.json](mesures/aller-retour-neon-2026-11-28.json)).
- **Conséquences** : la réconciliation de la phase 4 compare `stockage.empreintes` avant et après ; le service `migration` passe le propriétaire à l'export et à l'import, et crée les tables de l'atelier avant d'importer une base de l'atelier (6.4) ; la copie de l'export vérifie la place libre, et l'amorce efface une copie laissée par un export interrompu.
- **Références** : PostgreSQL 17, `pg_get_serial_sequence`, `setval`, collation « C » ; SQLite 3.46, `VACUUM INTO`, `RETURNING` ; lus le 28.11.2026.

### ADR-011 : les gardes de SQLite et les index des tours

- **Décision** : sous SQLite, nos tables en `STRICT`, avec un `CHECK (length(col) <= n)` pour chaque `VARCHAR(n)` et `CHECK (json_valid(col))` pour nos colonnes JSON, posés par `ddl_if(dialect="sqlite")` ; les types en `TEXT` et `REAL` en variante, sous SQLite seulement. Les index de 5.8 : `ix_megga_fil_personne_quand`, `ix_megga_rappels_attente` (partiel, `etat = 'attente'`), `ix_megga_journal_quand_genre`, à la place des index d'une colonne qu'ils remplacent, posés dans une base existante par la migration 3.
- **Contexte** : SQLite ne vérifie ni longueur ni type ; Postgres les vérifie (principe 3). Les requêtes d'un tour relevées par `EXPLAIN QUERY PLAN`.
- **Alternatives** : vérifier le JSON aussi sous Postgres (`pg_input_is_valid` demande Postgres 16, inconnu chez les clients ; un `CHECK` par conversion lève une erreur au lieu de refuser proprement) ; garder les index d'une colonne (mesurés plus lents) ; `(personne, quand, id)` pour le fil (le tri sur `id` ne porte plus que sur les lignes de même heure).
- **Justification** : [mesures/index-2026-11-28.json](mesures/index-2026-11-28.json) (des données fabriquées : 200 000 messages, 50 000 rappels passés, 300 000 lignes du journal) ; aucune requête d'un tour ne parcourt une table entière ([mesures/plans-tour-2026-11-28.json](mesures/plans-tour-2026-11-28.json)).
- **Compromis** : une base SQLite créée avant ne prend ni `STRICT` ni `CHECK` (il n'y en a aucune en production) ; le JSON n'est vérifié que sous SQLite ; la migration 3 change la base Postgres de chaque client au premier démarrage de l'image (R26).
- **Risques** : R26.
- **Validation** : `tests/test_plans.py`, `tests/test_portabilite.py` ; la migration 3 jouée sur la branche Neon de `megga-estates`.
- **Références** : SQLAlchemy 2.1.8 (`sqlite_strict`, `ddl_if`, `sqlite_where`, `postgresql_where`) ; SQLite 3.46, tables `STRICT`, index partiels, `EXPLAIN QUERY PLAN` ; lus le 28.11.2026.

### ADR-012 : les lignées et la restauration

- **Décision** : une restauration (à un instant donné, ou depuis un export) écrit toujours une lignée neuve, jamais une lignée déjà donnée, sous le gel. La porte l'ouvre (elle valide la demande avant tout arrêt), gèle et arrête la cellule en douceur, puis son alarme lance le service « restauration » (un conteneur sans secret ni configuration, avec la réserve et l'entrée des exports) et le suit jusqu'à son arrêt. Elle ne bascule sur la lignée neuve qu'avec le compte rendu du service (`POST /_restauration`, avec le secret du bail : le TXID recopié) et un témoin au moins égal à ce TXID ; sinon la lignée est abandonnée et la cellule reste gelée sur l'ancienne, avec une alerte. Chaque lignée garde l'heure où elle est devenue la courante et celle où elle a cessé de l'être ; un instant se cherche dans la lignée qui était la courante à cet instant, jamais dans une lignée qui ne l'a jamais été. Une lignée abandonnée se garde 192 heures (la rétention des instantanés), puis la porte la supprime (un passage par jour, 10 000 fichiers au plus, chaque passage journalisé). Un instant de plus de 168 heures (la part garantie de cette rétention) est refusé avant tout gel.
- **Contexte** : plan, 5.11 (le déroulé), R6 (une bascule mal faite), la fenêtre de 7 jours (2.2).
- **Hypothèses** : une restauration est rare et décidée par une personne ; un gel de quelques minutes est acceptable pour elle (les webhooks sont gardés ; 30 s sur le banc pour une petite base, deux heures au plus avant l'abandon).
- **Alternatives** :
  - restaurer dans la lignée courante (écraser) : écarté, la création seule et le témoin l'interdisent, et une restauration ratée détruirait la seule copie ;
  - basculer au premier fichier de la lignée neuve (le critère des lignées neuves de la phase 1) : écarté, pour une restauration depuis un export le premier fichier peut précéder la fin de l'import ; le compte rendu dit que tout y est ;
  - mener la restauration dans un appel d'administration qui attend : écarté, un appel coupé ou un objet redémarré la laisserait à moitié ; l'alarme reprend où elle en était ;
  - garder les lignées abandonnées sans fin : écarté, elles portent des personnes effacées (5.9).
- **Justification** : les cinq exercices locaux et le banc (phase-3.md, 2.2 et 2.5) ; l'exercice de la bascule interrompue a trouvé, et fait corriger, le choix d'une lignée de restauration abandonnée comme source d'un instant. La troisième relecture a trouvé que la négociation des versions refusait aussi les suppressions de Litestream (la rétention arrêtée dès le premier effacement), et qu'un démarrage normal pouvait écraser le bail d'une restauration ouverte pendant son attente : corrigés, avec leurs essais.
- **Compromis** : une restauration gèle la cellule pendant toute sa durée ; le service normal ne repart qu'après la bascule ; la suppression automatique des lignées abandonnées efface des objets de R2 sans autre accord que celui du déploiement.
- **Risques** : R6, R30, R31.
- **Validation** : `porte/test/restauration.test.js`, `tests/test_exercices.py`, `banc/scenario_phase3.py`.
- **Conséquences** : `PROTOCOLE` passe à 2 (l'amorce lit les deux, et annonce les siennes par `x-megga-protocoles`) ; un objet neuf répond en version 1 à une amorce qui n'annonce rien, sauf si le registre d'effacements n'est pas vide (elle ne le rejouerait pas : refus, avec une alerte) ; la version ne se juge que sur `/_etat`, l'appel de l'amorce, jamais sur le témoin lu avant une suppression de Litestream ; les versions annoncées par la dernière amorce se lisent dans `GET …/base` (`amorce`) ; `/_etat` rend la demande au service « restauration », et la clé de données d'un export une seule fois, avec le secret ; le gel d'une restauration porte un marqueur (un gel demandé par une personne, même pendant la restauration, n'est jamais levé par sa fin) ; l'atelier les reçoit en phase 5 (ADR-020) ; depuis la phase 4, un refus de l'amorce du service (lu sur son /sante) fait échouer la restauration tout de suite, au lieu d'attendre son délai.
- **Références** : le code de Litestream 0.5.18 (`replica.go`, `CalcRestorePlan` ; `store.go` et `compactor.go`, la rétention), lu le 28.11.2026.

### ADR-013 : le chiffrement des exports

- **Décision** : un chiffrement par enveloppe dans le conteneur (`noyau/sauvegarde.py`). Une clé de données de 32 octets par export chiffre le contenu (l'export au format 2, compressé) en AES-256-GCM par morceaux de 1 Mio, le numéro du morceau et un drapeau « dernier » dans le nonce, l'empreinte de l'en-tête en données associées ; elle est enveloppée pour la clé publique de MEGGA (X25519, une clé éphémère par export, HKDF-SHA256, AES-256-GCM). Le conteneur n'a que la clé publique (`SAUVEGARDES_CLE_PUBLIQUE`, une variable du Worker) ; sans elle, aucun export. Pour restaurer depuis un export, la personne qui garde la clé privée ouvre sur son poste l'enveloppe de cet export seul, et donne sa clé de données à la route de restauration ; la porte la remet une fois au service, puis l'oublie.
- **Contexte** : plan, 5.4, 5.10 (aucun secret dans un conteneur sauf la clé publique) et 5.11 (la restauration depuis un export se fait dans la plateforme).
- **Hypothèses** : la clé privée vit hors de la plateforme (question 7) ; `cryptography` est déjà une dépendance du noyau.
- **Alternatives** :
  - le format d'`age` : interopérable, mais aucune bibliothèque Python dans nos dépendances, et un second format à suivre ; le nôtre est court, essayé, et se lit par `python -m noyau.sauvegarde dechiffrer` ;
  - RSA-OAEP pour l'enveloppe : des clés plus lourdes pour la même garantie ;
  - le chiffrement côté serveur de R2 : les clés restent chez Cloudflare, et ne protègent pas d'un compte compromis ;
  - donner la clé privée au service « restauration » : écarté, elle ouvrirait tous les exports, et toucherait la plateforme ;
  - aucun chiffrement : écarté par le plan.
- **Justification** : `tests/test_sauvegarde.py` (aller et retour à toutes les tailles, chaque retouche refusée : un octet, un morceau enlevé, échangé ou ajouté, l'en-tête, une autre clé) ; les exercices « export » en local et sur le banc.
- **Compromis** : la clé de données d'un export passe par la porte et le stockage de l'objet le temps d'une restauration ; une perte de la clé privée rend tous les exports illisibles. L'export se déchiffre au fil dans l'import, sans copie claire sur le disque (corrigé après la relecture : la copie claire doublait la place prise) ; le pic de place d'une restauration depuis un export reste d'environ 2,4 fois la base (la base, son WAL pendant l'import en une transaction, l'export chiffré : mesuré par la seconde relecture, 138 Mio pour 334 Mio) : sur un conteneur `basic` (3,25 Go libres), une restauration depuis un export ne tient que jusqu'à environ 1,3 Go de base (question 12). La clé publique part avec chaque demande d'export : l'enveloppe et le sceau suivent la même clé.
- **Risques** : R28, R29.
- **Validation** : `tests/test_sauvegarde.py`, `tests/test_exercices.py`.
- **Conséquences** : le registre d'effacements (ADR-014) voyage chiffré dans chaque export, sa clé scellée par la porte pour la clé publique (X25519, HKDF-SHA256, AES-256-GCM en WebCrypto, `porte/src/effacements.js`) : le noyau ne la voit jamais (relecture de la phase 3) ; `python -m noyau.sauvegarde registre` l'ouvre sur le poste de la clé privée, quand l'objet est perdu ; `GET /admin/clients/:id/base/exports/<clé>` ne rend que l'en-tête.
- **Références** : `cryptography` 50.0.2 (X25519, HKDF, AESGCM) ; RFC 7748 (X25519), RFC 5869 (HKDF), NIST SP 800-38D (GCM), Hoang, Reyhanitabar, Rogaway, Vizár, « Online Authenticated-Encryption and its Nonce-Reuse Misuse-Resistance » (la construction STREAM) ; lus le 28.11.2026.

### ADR-014 : le registre d'effacements

- **Décision** : une demande d'effacement entre d'abord au registre de la cellule, dans le stockage de l'objet, sous une empreinte HMAC-SHA256 de l'identifiant de la personne, avec l'heure de la **dernière** demande ; la clé du registre, tirée au premier effacement, vit dans l'objet ; une entrée par clé du stockage (`effacement:<empreinte>`). Les webhooks gardés de la personne sont retirés ; un webhook mêlé à d'autres personnes reste, et à chaque rejeu la porte nomme au noyau les personnes de ce webhook effacées depuis qu'il a été gardé (`x-megga-effaces`, calculé d'après le registre) : leurs messages ne sont ni lus ni répondus. Puis le noyau efface la personne dans toutes les tables, en une transaction (`noyau/effacement.py`), attend la recopie confirmée, et repasse une minute plus tard (ce qui s'écrit encore hors du tour). Le registre est rejoué par l'amorce à chaque démarrage d'une cellule de l'option B (avant Litestream : ses écritures entrent dans le premier fichier recopié) et par le service « restauration », **daté** : seules les lignes d'avant la demande (plus 5 minutes) sont effacées, une personne qui revient plus tard garde ce qu'elle a écrit depuis. Il est joint à chaque export, sa clé scellée (ADR-013). Un rejeu en échec est un refus d'ouvrir la base.
- **Contexte** : plan, 2.1 (4), 5.9, R15.
- **Hypothèses** : les effacements sont rares (une alerte à 10 000) ; les personnes se désignent par des colonnes connues (`personne`, `partenaire`, `visiteur`, `par`, `gestionnaire`, et chez Agno `user_id` et `session_id`) ; une règle apprise « pour une personne » la désigne par un nom (`qui`), comparé aux noms que la base lui donne (contact, partenaire), sans tenir compte de la casse ni des espaces (troisième relecture : `qui` ne porte jamais de numéro).
- **Alternatives** :
  - garder le numéro : écarté (le registre serait lui-même une donnée à effacer) ;
  - une empreinte sans clé : écarté, un numéro de téléphone se retrouve par force brute en quelques minutes ;
  - une clé dérivée du jeton d'administration : écarté, changer le jeton rendrait le registre illisible ;
  - rejouer seulement après une restauration à un instant donné : écarté, un effacement fait juste avant une panne brutale (dans le RPO) reviendrait au redémarrage ;
  - tout le registre dans l'état de la recopie : écarté, cet état est relu deux fois par écriture de la réserve.
- **Justification** : `tests/test_effacement.py` (les deux moteurs : toutes les tables, les sessions d'Agno, un identifiant d'API sans joker, le rejeu daté, une heure qui n'est pas un nombre) ; l'exercice « effacement » (confirmé, puis rejoué après une restauration d'avant lui), en local et sur le banc. Deux relectures : la première a fait dater le rejeu et retirer les webhooks gardés ; la seconde a trouvé que la correction gardait l'heure de la première demande (une personne effacée deux fois retrouvait ce qu'elle avait écrit entre les deux), et qu'effacer de nouveau après le rejeu d'un webhook arrivait avant le tour : corrigés, avec leurs essais.
- **Compromis** : une mention de la personne dans le texte d'un autre, ou une règle qui la nomme autrement (un surnom), n'est pas cherchée ; une règle pour un homonyme exact part avec elle ; après la perte de l'objet, le registre joint à l'export ne se lit qu'en ouvrant l'export hors de son conteneur (question 13) ; un registre non vide ajoute au démarrage le lancement d'un processus Python (moins de 2 s) ; le registre ne se rejoue pas sur Neon avant le service `migration` de la phase 4 ; le rejeu daté repose sur l'heure des lignes (une colonne par table, `HEURES`) et sur deux horloges proches (l'objet, le conteneur), d'où la marge ; une personne bloquée qui demande son effacement est débloquée, et les règles de travail qu'un gestionnaire a apprises à l'agent partent avec lui (à trancher par Julien, question 11).
- **Risques** : R15, R32.
- **Validation** : `tests/test_effacement.py`, `porte/test/restauration.test.js` (l'empreinte calculée par la porte est celle du noyau), `tests/test_exercices.py`.
- **Références** : RFC 2104 (HMAC) ; RGPD, article 17 ; lus le 28.11.2026.

### ADR-015 : les écritures critiques confirmées par la recopie

- **Décision** : sous l'option B, une écriture critique n'est acquittée qu'après `POST /sync` avec `wait` sur la socket de contrôle de Litestream (la recopie locale du WAL, puis l'envoi dans R2), et un TXID recopié au moins égal au TXID local (`base_locale.confirmer`, 10 s au plus). Aujourd'hui : un événement de Stripe (l'atelier répond 503 sinon, et Stripe le renvoie : son traitement se rejoue sans doublon) et un effacement. Hors de l'option B (Postgres), le commit suffit.
- **Contexte** : plan, 2.2 (RPO nul pour les écritures critiques), 5.5, R1, R18.
- **Alternatives** : une recopie plus fréquente pour tous (`sync-interval` plus court : des écritures de R2 en plus pour chaque client, et toujours une perte possible) ; garder ces écritures dans D1 (un second magasin) ; ne rien confirmer (le RPO d'une seconde pour un paiement).
- **Justification** : l'exercice « effacement » : confirmé en 29 à 32 ms en local ; mesuré sur le banc (phase-3.md).
- **Compromis** : une écriture critique attend un aller et retour vers R2 ; une réserve ou un R2 indisponibles font refuser l'événement de Stripe (il revient).
- **Validation** : `tests/test_exercices.py` (effacement confirmé, vrai Litestream) ; `tests/test_stripe.py` (hors option B, rien ne change).
- **Conséquences** : la console (phase 6) suivra la même règle pour ses écritures de sécurité, ou les gardera dans D1 (question 4).
- **Références** : le code de Litestream 0.5.18 (`server.go`, `handleSync` ; `store.go`, `SyncDB` ; `db.go`, `SyncAndWait`), lu le 28.11.2026.

### ADR-016 : les SLI, les alertes et le relevé chiffré de la base

- **Décision** : le noyau mesure en mémoire, sous l'option B, l'écart de recopie toutes les 5 secondes (en TXID, et en secondes : nul quand tout est recopié, sinon l'âge de la plus vieille écriture pas encore recopiée, lu de l'heure où chaque TXID local apparaît, notée chaque seconde par `GET /txid`, et au moins le temps depuis la dernière recopie réussie ; relecture de la phase 4, R44), en histogramme par jour ; le retard de la boucle asyncio ; les attentes du verrou d'écriture de nos transactions ; les écritures confirmées ; la durée de la restauration au démarrage (mesurée par l'amorce). Le relevé chiffré les porte (`base`), avec la taille de la base et la place libre ; la porte les range dans les chiffres du jour (`base_octets`, `restauration_s`, `ecart_recopie_s`) et les juge à chaque relevé contre les seuils de 2.2, écrits dans `porte/src/alertes.js` : une alerte de la base devient une panne en cours de la cellule (la règle « Panne du conteneur » de la console l'envoie), levée d'elle-même quand la mesure redescend. S'y ajoutent l'âge du dernier export (deux nuits manquées), la taille du registre d'effacements, et les alertes de la phase 1 (refus, bail, témoin, plafonds, arrêt de dernier recours).
- **Contexte** : plan, 5.12, R24.
- **Alternatives** : des règles réglables dans la console (la console ne se touche pas avant sa phase) ; Workers Analytics Engine (un magasin de plus, sans mesure qui l'exige) ; un échantillonnage plus serré (le coût d'un appel à la socket par seconde, sans gain pour un seuil à 10 s) ; puis, pour l'âge des écritures en attente, une lecture chaque seconde, mais du seul TXID local (`GET /txid`, qui ne force aucune recopie : une recopie forcée chaque seconde ajouterait des fichiers et du retard).
- **Justification** : les seuils sont ceux du plan ; les mesures sont essayées (`porte/test/restauration.test.js`) et relevées sur le banc.
- **Compromis** : les SLI vivent en mémoire et repartent à zéro au redémarrage du conteneur (le relevé de la porte en garde l'état toutes les 15 minutes) ; le p95 est la borne haute d'une tranche (prudent).
- **Risques** : R24, R33.
- **Validation** : `porte/test/restauration.test.js` (les seuils, le relevé), `tests/test_exercices.py`.

### ADR-017 : la migration d'une cellule depuis Neon, et son retour arrière

- **Décision** : un service « migration », lancé et suivi par l'alarme de l'objet sous un gel posé par une personne, comme le service « restauration » (ADR-012). Le bail de la réserve, l'adresse Neon de la cellule (`DATABASE_URL_NEON`, pour ce seul service), aucun secret de MEGGA, ni l'entrée des exports. L'aller en deux passages, chacun un démarrage du conteneur :
  1. **la copie** : la base Neon en lecture seule par défaut et aucune autre session de son rôle ouverte sur elle (ADR-018), Neon lu en session `default_transaction_read_only`, la version des tables égale à celle de l'image (vérifiés, sinon refus) ; les empreintes de Neon ; l'export de Neon importé au fil dans une base SQLite vide (un tube, rien en clair sur le disque) ; les empreintes de la copie identiques à celles de Neon, et 100 lignes tirées au hasard par table, égales ; le registre d'effacements rejoué (avant Litestream : une personne effacée n'entre jamais dans la recopie) ; la recopie dans une lignée jamais écrite, confirmée par la socket de contrôle ; le compte rendu porte les empreintes de Neon et celles attendues de la recopie ;
  2. **la vérification** : une vraie restauration de cette lignée, vérifiée contre le témoin, par un bail en lecture seule ; les empreintes de Neon égales à celles de la copie (Neon n'a pas changé ; la base toujours en lecture seule), celles de la base restaurée égales aux attendues, et 100 lignes au hasard par table comparées à Neon (sauf les tables touchées par le rejeu, couvertes par leurs empreintes).
  L'objet ne bascule qu'avec ces deux comptes rendus, sans aucun écart, et le témoin au moins égal au TXID annoncé : la cellule passe à l'option B sur la lignée de la copie, l'adresse Neon gardée à part. Le retour arrière, en un passage par le même service, bail en lecture seule : la lignée courante restaurée et vérifiée, le registre rejoué, la base importée dans Neon (tables vidées, une transaction, séquences remises : ADR-010), le registre rejoué sur Neon, puis les empreintes et 100 lignes au hasard comparées ; sans écart, la cellule repart sur Neon et sa lignée de l'option B est abandonnée. Dans les deux sens, **la cellule reste gelée à la fin** : une personne lit le compte rendu et lève le gel (6.2, étape 6). Une amorce qui n'annonce pas la version 3 de l'échange ne sert pas la migration (l'étape échoue tout de suite) ; un service qui n'appelle pas la réserve dans les 6 minutes est arrêté ; une amorce qui refuse sans rendre compte (une demande qu'elle juge invalide, un conteneur relancé par la plateforme, le secret déjà remis) le dit sur son /sante, que l'objet lit à chaque passage de l'alarme : l'étape échoue tout de suite (première relecture ; de même pour le service « restauration »).
- **Contexte** : plan, 6.1 à 6.3 ; ADR-003 (la stratégie) ; R9, R10, R15.
- **Hypothèses** : une base de client tient en quelques Mo aujourd'hui (phase 0, 4) ; à 1 Go, la copie se compte en minutes (estimé d'après la phase 2) ; Julien est présent pendant une bascule (il retire le droit d'écriture).
- **Alternatives** :
  - basculer dès la fin de la copie, sans restauration : écarté, le plan exige une vraie restauration depuis R2 (ce qui est dans R2 est ce qui servira) ;
  - comparer Neon à la base restaurée sans rejouer le registre à la copie (les empreintes identiques partout, plus simple) : écarté, une personne effacée pendant le gel serait entrée dans la recopie, puis gardée 192 heures dans R2 ; le rejeu se fait avant la recopie, et la chaîne des empreintes (Neon et la copie, la copie après le rejeu et la restaurée) le couvre ;
  - garder les empreintes dans l'état de la recopie : écarté, cet état est relu deux fois par écriture de la réserve ; elles vivent à part et ne sortent jamais par une route d'administration (ce sont des hachés du contenu) ;
  - lever le gel à la bascule, sans personne : écarté pour l'instant (R39), la lecture du compte rendu est l'étape 6 du plan ;
  - la variable `MEGGA_SERVICE` du plan pour désigner le service : remplacée par le service du bail, que l'objet seul pose dans les props (le conteneur ne peut pas se donner un autre rôle) ;
  - un retour arrière depuis le dernier export dans ce service : écarté, une restauration depuis l'export (ADR-012) suivie du retour fait la même chose avec des outils déjà exercés.
- **Justification** : `tests/test_migration.py` (le vrai Litestream, la vraie amorce, le vrai noyau, la vraie réserve, Postgres 17 local pour Neon : la copie refusée tant que le rôle peut écrire, une personne effacée pendant le gel absente de la copie, la conversation qui continue sur SQLite, une personne effacée sur l'option B absente de Postgres après le retour, une insertion après le retour) ; `porte/test/migration.test.js` (l'état, la réserve, l'objet et ses routes).
- **Compromis** : le gel dure de la copie au dégel par une personne ; les tables touchées par le rejeu ne se comparent à Neon que par leurs empreintes à la vérification (elles l'ont été ligne à ligne à la copie) ; la copie lit Neon deux fois (les empreintes, l'export).
- **Risques** : R9, R10, R15, R37 à R41.
- **Validation** : les essais ci-dessus ; le banc (question 17) ; le canari, retour arrière compris, avant la vague 1.
- **Conséquences** : `PROTOCOLE_MIGRATION` (3) s'ajoute aux versions de l'échange ; la réserve sert `/_migration` et refuse toute écriture à un bail en lecture seule ; l'objet purge aussi les lignées abandonnées d'une cellule revenue sur Neon ; une restauration ne s'ouvre pas pendant une migration ; un effacement demandé pendant une migration est à redemander après elle (une alerte le rappelle quand la cellule finit sur Neon) ; après un retour, les alertes de la base sont levées ; `GET …/base` montre les alertes en cours, à lire avant de les acquitter.
- **Références** : PostgreSQL 17, `has_table_privilege`, `default_transaction_read_only`, `transaction_read_only` ; le code de Litestream 0.5.18 (`server.go`, `handleSync`) ; lus le 28.11.2026.

### ADR-018 : le droit d'écriture sur la base Neon, retiré par la base en lecture seule

- **Décision** : au gel, la base Neon du client passe en lecture seule par défaut (`ALTER DATABASE … SET default_transaction_read_only = on`, par son propriétaire, le rôle des clients), puis les autres sessions de ce rôle sur cette base sont fermées (une connexion gardée par le regroupement garderait l'ancien réglage) ; avant un retour arrière ou après une copie en échec, le réglage est retiré (`RESET`). L'outil : `scripts/droits_neon.py retirer | rendre | lire`, par Julien ou sur son ordre ; il refuse d'agir sur une base qui ne garde pas le client nommé pour propriétaire (une faute de frappe ne touche jamais la base d'un autre client). Le service « migration » le vérifie lui-même avec l'adresse de la cellule : une session neuve, sans option, par le point d'accès direct, doit trouver la base en lecture seule et aucune autre session de ce rôle ouverte sur elle (la copie), la base toujours en lecture seule (la vérification), ou rendue à l'écriture (le retour). La session de lecture de la copie est de plus en `default_transaction_read_only`, vérifiée (la session et sa transaction), et n'est jamais gardée dans un pool (R37).
- **Contexte** : plan, 6.2, étapes 2 et 8 ; R9 ; la règle : chez Neon, en production, seulement ces écritures, faites ou ordonnées par Julien. **Mesuré chez Neon le 28.11.2026** (une lecture du seul catalogue, en session en lecture seule) : Postgres 18 ; le rôle de `.env.local` n'est pas superutilisateur, mais il est membre de `neon_superuser` et tient `pg_write_all_data` ; il possède les quatre bases des clients et de l'atelier ; `default_transaction_read_only` se règle par un simple utilisateur (contexte `user`). Un `REVOKE` des droits sur les tables n'y retirerait donc rien (la première version de cet ADR, écrite avant la mesure ; la seconde relecture l'a vu).
- **Hypothèses** : le rôle de la cellule est celui de `.env.local` (sinon, l'adresse de la cellule tapée en masqué) ; aucun code de la cellule ne repasse sa session en écriture pendant la migration (aucun conteneur ne tourne : le gel, et la copie refuse une autre session).
- **Alternatives** :
  - `REVOKE INSERT, UPDATE, DELETE, TRUNCATE` par le propriétaire : sans effet sous `pg_write_all_data` (essayé en local ; chez Neon, le rôle en est membre : mesuré) ;
  - un rôle par cellule, créé en SQL (sans `neon_superuser`) et propriétaire de ses tables : la protection la plus forte, mais un changement de chaque base de production avant sa migration (le propriétaire des tables, le secret de la cellule) ; à reprendre si la lecture seule ne suffit pas ;
  - retirer la connexion au rôle (`NOLOGIN`) : la copie ne pourrait plus lire, et le rôle sert toutes les bases ;
  - un point d'accès Neon en lecture seule : il ne protège pas la base de l'autre point d'accès.
- **Justification** : une session neuve du rôle ne peut plus écrire, même membre de `pg_write_all_data` (essai) ; la vérification des empreintes de Neon, à la copie puis à la vérification, voit de toute façon toute écriture (la bascule n'a pas lieu).
- **Compromis** : une session peut repasser en écriture (`SET default_transaction_read_only = off`, ou `BEGIN READ WRITE` : SQLAlchemy le fait après un instantané en lecture seule, R37) ; la lecture seule de la base est une barrière contre une erreur ou une image d'avant, pas contre un code qui chercherait à écrire ; d'où la vérification des empreintes. Fermer les autres sessions du rôle sur la base coupe une connexion que le regroupement gardait (aucun conteneur ne tourne pendant le gel). Une connexion par le regroupement de Neon n'est pas tenue par la barrière (mesuré le 29.11.2026) : **Julien a décidé le 29.11.2026 que la chaîne des empreintes suffit** (question 18), sans autre parade ; la cellule doit seulement avoir l'adresse directe (déroulé 11, étape 1).
- **Risques** : R37, R38.
- **Validation** : `tests/test_migration.py` (l'outil, une faute de frappe refusée, un rôle membre de `pg_write_all_data` tenu quand même, une autre session refusée, la copie refusée puis acceptée, la session qui refuse d'écrire après un instantané) ; **sur la branche du banc, le 29.11.2026** ([phase-4.md](phase-4.md), 2.5) : tenu pour les connexions directes (`ALTER DATABASE … SET` accepté par Neon, `pg_terminate_backend` permis, une session neuve directe en lecture seule, la copie et le retour sur la plateforme) ; **non tenu pour une connexion par le regroupement de Neon** (un hôte en « -pooler ») : le regroupement repose `default_transaction_read_only = off` dans chaque session (source `session`), qui écrit encore après le retrait (question 18).
- **Références** : PostgreSQL 18, `ALTER DATABASE … SET`, `default_transaction_read_only`, les rôles prédéfinis (`pg_write_all_data`), `pg_stat_activity`, `pg_terminate_backend` ; Neon, « Manage roles » (`neon_superuser`) ; lus le 28.11.2026. SQLAlchemy 2.1.8, dialecte psycopg, `postgresql_readonly` (code lu et essayé le 28.11.2026).

### ADR-019 : les événements de Stripe, une écriture critique de bout en bout

- **Décision** : dans l'atelier (phase 5), un événement de Stripe :
  1. est traité une seule fois, par son identifiant : le registre `megga_stripe_evenements` (l'identifiant, le genre, l'heure de création chez Stripe, l'heure du traitement, le résultat) ; relivré, il est acquitté sans être retraité, et son résultat d'alors est relu (une annulation à reprendre se reprend) ;
  2. ne pose jamais un statut plus ancien sur un plus récent : un événement créé strictement avant celui qui a posé le statut courant (`statut_quand`, l'heure du geste de MEGGA comprise) ne le change pas ; une égalité passe ;
  3. n'est acquitté qu'après sa recopie confirmée (ADR-015), et ce qu'il fait sortir de l'atelier n'en sort qu'après elle : l'annulation d'un second abonnement ; les e-mails du parrainage, marqués dus dans la transaction de leur crédit ou du rattachement (`a_prevenir`), relevés avant la confirmation (elle ne couvre que ce qui est écrit avant elle), puis pris une fois et envoyés ; chacun dans sa propre tâche (la coupure de celui qui l'attend ne le coupe pas ; l'arrêt du serveur l'attend 5 s) ; retirés une fois partis, refusés pour de bon par la porte (400), ou après trois essais espacés (une minute, puis dix) quand le service d'e-mail refuse ; une porte injoignable ou mal réglée (401, 503) n'use pas les essais ; une réponse perdue de la porte les compte comme partis (au plus une fois) ; partis, seul leur retrait se reprend s'il échoue (réessayé tout de suite, puis à la confirmation suivante ou à l'arrêt du serveur) ; l'e-mail d'inscription ne part que pour un parrainage encore inscrit ; une erreur des e-mails ne fait jamais échouer un événement ni le rattrapage ;
  4. manqué (un gel, une restauration, un retour arrière), il est rattrapé au démarrage : `GET /v1/events` depuis le dernier traité moins la fenêtre des relances de Stripe (3 jours et une heure), jamais avant le repère du premier démarrage de ce code, pour les seuls genres que l'atelier traite, du plus ancien au plus récent ; la route attend la fin du rattrapage (8 s au plus, sinon 503) ; un rattrapage en échec se réessaie de plus en plus tard ; une erreur de la base ou du réseau (une connexion, une base occupée ou en lecture seule) le fait échouer (réessayé), un événement que l'atelier ne sait pas appliquer est sauté et nommé dans son état (retenté à chaque rattrapage tant qu'il est dans la fenêtre) ; une clé qui ne peut pas lire les événements (401, 403) le rend impossible sans fermer la route.
- **Contexte** : plan, 2.2 (RPO nul des écritures critiques), 5.5, 6.4 ; ADR-015 ; la résolution `f8e02bde` (fusion de la phase 3), qui envoyait les e-mails du parrainage avant la confirmation.
- **Hypothèses** : le point d'accès des webhooks reçoit les genres que l'atelier traite ; le webhook suit la version d'API de son point d'accès, `GET /v1/events` celle du compte à la création de l'événement : une facture porte son abonnement dans `subscription` avant la version 2025-03-31.basil, dans `parent.subscription_details.subscription` depuis, et l'atelier lit les deux (relecture de la phase 5) ; les autres champs lus (le client, les métadonnées, le montant, le statut d'un abonnement) n'ont pas changé ; la clé de l'atelier peut lire les événements ; à vérifier par Julien dans le tableau de bord de Stripe (question 23).
- **Alternatives** :
  - relire chez Stripe l'état courant de l'abonnement à chaque événement (« retrieve any missing objects », la recommandation de Stripe) : l'ordre ne compterait plus, mais un appel de plus par événement, et une panne de Stripe qui bloquerait chaque événement ; gardé si les égalités de `created` posent un jour problème (R48) ;
  - dédoublonner sur `created` : écarté, Stripe le déconseille (à la seconde, avec des égalités) ;
  - le rattrapage par `ending_before` du dernier traité (la recette de Stripe après une panne) : écarté, un événement créé avant le dernier traité mais jamais traité serait manqué (l'ordre n'est pas garanti) ; par `delivery_success=false` : écarté, un événement acquitté puis perdu par une restauration n'y est pas ;
  - rattraper sans repère (30 jours rejoués au premier démarrage) : écarté, de vieux événements défairaient un statut que MEGGA a réglé à la main depuis, l'ancien code n'ayant tenu ni registre ni heure du statut ;
  - fermer la route jusqu'au rattrapage, même pour une clé sans droit : écarté, tous les paiements seraient refusés pour une cause qui ne se répare pas seule ;
  - garder les e-mails à envoyer dans une table à part : écarté, trois bits sur le parrainage suffisent, posés dans la transaction du crédit ;
  - les envoyer avant la confirmation (`f8e02bde`) : écarté, c'est le défaut corrigé.
- **Justification** : `tests/test_atelier_base.py` (sur les deux moteurs ; chaque défaut rouge sur `f2755324`) et l'essai de bout en bout avec le vrai Litestream ([phase-5.md](phase-5.md), 2).
- **Compromis** : une égalité de `created` passe dans l'ordre d'arrivée ; un e-mail peut se perdre (un arrêt brutal entre sa prise et son envoi, une réponse perdue alors que la porte n'a rien envoyé, trois essais en échec) ou partir deux fois (entre l'envoi et la recopie de son retrait), R51 ; le rejugement d'un second abonnement, relié maintenant, fait repartir l'heure du statut de sa fin de session, posée dans la transaction même du lien (un statut plus récent écrit ensuite garde la main) ; un second abonnement de nos liens résilié sans avoir été relié est noté à part (jamais relié ensuite ; sa fin de session, lue après, le signale à rembourser) ; une fin de session lue après la résiliation de son abonnement est signalée, à vérifier (un second paiement possible seulement si un autre abonnement du client est connu) ; un second payé en différé reste « parti » au rejugement (R56) ; sans abonnement relié, l'événement de n'importe quel abonnement du même client Stripe change son statut (R57) ; avec deux abonnements payés, le garde des dates juge entre abonnements différents (R58) ; une facture du relié payée après sa résiliation et livrée avant elle fait refuser la résiliation (R59) ; le premier événement après un réveil attend le rattrapage ; un appel à Stripe à chaque démarrage de l'atelier.
- **Risques** : R47 à R51.
- **Validation** : les essais ci-dessus ; le banc (question 21) ; la migration de l'atelier (question 22).
- **Références** : Stripe, « Receive Stripe events in your webhook endpoint » (relances, ordre, identifiants), « How events work » (30 jours, droits des clés), « Manage webhook endpoints » (événements non livrés), « List all events », « Invoicing resources now specify how they were generated » (le journal des changements de la version 2025-03-31.basil) ; consultés le 29.11.2026.

### ADR-020 : l'atelier sur l'option B, par les outils des cellules

- **Décision** : l'atelier est une cellule comme les autres (famille `atelier`, identifiant « megga », juridiction `eu`) : il reçoit tels quels les outils de la base des clients (le gel, la restauration, la migration depuis Neon et son retour arrière, les exports, la suppression des lignées), avec sa propre alarme (un export dû seulement le réveille) ; sa base garde son propriétaire, « megga » (l'atelier refuse de démarrer sur la base d'un autre) ; ses tables propres naissent de son code, que l'import appelle quand un export les nomme (`stockage.TABLES_D_AILLEURS`, `atelier/tables.py`), et seulement pour un export que les gardes du propriétaire accepteront (dans une base qui garde « megga », ou vide et sans propriétaire) ; la copie depuis Neon exige, comme le retour, que la base Neon garde ce propriétaire (sans lui, la copie passait et le retour était refusé) ; la porte lui demande ses exports (`/interne/exporter`, avec un jeton interne). Ni l'activation (il a sa base Neon), ni l'effacement (il ne garde aucune personne), ni l'exercice.
- **Contexte** : plan, 6.4 ; ADR-004 ; [phase-4.md](phase-4.md), 5.7 (« L'atelier n'a pas encore de demande d'export »).
- **Hypothèses** : l'atelier ne garde aucune personne (son registre d'effacements reste vide) ; ses tables sont toutes portables (`megga_*`, `agno_*`).
- **Alternatives** :
  - `stockage.preparer` qui crée toujours les tables de l'atelier : écarté, des tables vides dans chaque base de client, et dans Neon au retour d'un client ;
  - désigner l'atelier au service « migration » par une variable (`MEGGA_SERVICE`) : écarté, la restauration d'un export et l'outil du banc en auraient besoin aussi ; l'en-tête de l'export dit déjà quelles tables il porte ;
  - déplacer ces outils dans la classe commune (`Conteneur`) : la forme propre, faite puis défaite le 29.11.2026, la correction de R46 (le nom de l'objet, menée à part) touchant ces lignes ; à refaire maintenant qu'elle est fusionnée (PR 269) ;
  - un `/sante` qui attend le rattrapage de Stripe : écarté, l'atelier ne démarrerait plus pendant une panne de Stripe.
- **Compromis** : les outils empruntés vivent dans `AgentClient` ; un ajout qui y lirait un champ propre aux clients casserait l'atelier (l'essai de l'emprunt, qui lit ce que chaque méthode empruntée emploie, et ceux de l'atelier le verraient). Le premier démarrage de l'image de la phase 5 écrit dans la base Neon de l'atelier (R52). Le gel de l'atelier arrête aussi le déclencheur des alertes des clients et des recharges (503 toutes les 5 minutes, jusqu'au dégel). Les alertes de la base de l'atelier, que ses règles ne lisent pas, la porte les relaie elle-même à MEGGA, avec l'alerte `injoignable` (question 24, [phase-5.md](phase-5.md), 5.12) ; l'atelier n'a pas de relevé de sa base (R53).
- **Risques** : R46 (le nom de l'objet, corrigé par la PR 269 et déployé le 30.11.2026 : l'atelier hérite de `nom()` et `nomConnu()` de `Conteneur`, et les outils qu'il emprunte les emploient), R47, R52, R53, R55.
- **Validation** : `porte/test/atelier-base.test.js`, `tests/test_atelier_base.py`, `tests/test_migration.py` (la copie et le retour d'un atelier), l'essai de bout en bout.
- **Références** : plan, 5.4 à 5.6, 5.11, 6.2.

## 9. Le registre des risques

| N° | Risque | Probabilité | Impact | Parade | Responsable |
|---|---|---|---|---|---|
| R1 | Panne brutale : une perte dans le RPO de 2.2 | certaine à long terme | faible à moyen | RPO accepté ; arrêt doux en routine ; écritures critiques confirmées | Julien |
| R2 | Restauration refusée au démarrage, donc conteneur indisponible | faible | fort | alerte, webhooks gardés, déroulé de reprise, exercices | Julien |
| R3 | Deux écrivains, ou une écriture en cours au changement de bail | faible | fort | le bail, l'attente des écritures en cours, le témoin, la création seule (5.4) ; essayés en local en phase 1, sur le banc à faire | Julien |
| R4 | Base plus grosse que le disque, ou restauration trop longue | faible | moyen | seuils, rétention, `standard-1` | Julien |
| R5 | Écarts de sémantique entre SQLite et Postgres | moyenne | moyen | contraintes `CHECK`, tables `STRICT` ; essais sur les deux moteurs ; `LIKE`, `lower()` et le tri essayés et laissés hors du code (phase 2) ; deux écarts du schéma d'Agno connus (5.8) | Julien |
| R6 | Bascule de lignée mal faite après une restauration | faible | moyen | lignée neuve à chaque restauration, bascule seulement avec le compte rendu du service et le témoin, jamais une lignée qui n'a pas été la courante comme source (ADR-012) ; exercice d'interruption joué en local et sur le banc (phase 3), à rejouer sur le client des exercices | Julien |
| R7 | Bascule pendant un appel par API | faible | faible | prévenir ; créneau creux | Julien |
| R8 | Dépendance à une seule plateforme | certaine | moyen | format ouvert (SQLite, LTX), export JSONL, code bi-moteur ; zone suisse et installation chez le client sur Postgres | Thomas |
| R9 | Un conteneur repart sur Neon pendant la copie | certaine sans parade | fort | gel testé en premier ; le dégel refusé pendant une migration ; droit d'écriture Neon retiré dès le gel, vérifié par le service (R38) ; la copie lit Neon en session de lecture seule (R37) | Julien |
| R10 | Retour arrière qui fait revenir des lignes supprimées, ou qui casse une séquence | certaine sans parade | fort | import dans des tables vidées, séquences, registre d'effacements ; essayé en phase 2 (une branche Neon de `megga-estates`, aller et retour, insertion après) ; en phase 4, de bout en bout en local (une personne effacée sur l'option B ne revient pas dans Postgres ; une insertion après le retour) ; à jouer sur le canari | Julien |
| R11 | Versions différentes de l'objet, de la réserve et de l'image | certaine | moyen | vérification des versions avant un gel (409 tant que l'objet n'a pas le nouveau code) ; échange négocié par version dans les deux sens (phase 3 : une amorce ancienne reçoit la version 1, une restauration sur une image ancienne échoue tout de suite ; phase 4 : une amorce qui n'annonce pas 3 ne sert pas la migration, l'étape échoue tout de suite, et un service muet est arrêté après 6 minutes) ; la copie refuse une base Neon dont la version des tables n'est pas celle de l'image ; après un déploiement qui change l'image, attendre que les démarrages reçoivent la nouvelle (vu sur le banc : plus de 10 minutes, d'un démarrage à l'autre) avant une restauration ou une bascule | Julien |
| R12 | Base Neon de la console supprimée avant sa migration | faible | fort | console en phase 6, avant le retrait | Julien |
| R13 | Dépendance à Litestream, ou écart entre la réserve et ses opérations après une mise à jour | certaine | moyen | version épinglée par son empreinte (image et intégration continue) ; liste blanche stricte tirée de la capture ; aller et retour réel en intégration continue (`tests/test_amorce.py`, `tests/recopie/essai_image.py`) ; exports indépendants | Julien |
| R14 | La politique d'ordonnancement `default`, dépréciée, sert la porte et la console | certaine | moyen | suivre les annonces de Cloudflare ; passage à la politique `durable_object` dans un chantier à part | Julien |
| R15 | Effacement d'une personne défait par une restauration ou un retour arrière | faible | fort | registre d'effacements rejoué à chaque démarrage et par le service « restauration », joint à chaque export (ADR-014 ; essayé en phase 3) ; par le service « migration » sur la copie avant sa recopie, et sur Neon au retour (phase 4, essayé de bout en bout) | Julien |
| R16 | Un processus du conteneur atteint la réserve | faible | fort | ADR-008 : noms internes refusés (barrière faible : aiguillage par `Host`), secret par bail remis une fois et passé par un tube, clés bornées, création seule, témoins ; reste ouvert à un code malveillant dans le noyau, qui peut lire la mémoire de Litestream (pas de restriction de ptrace sur la plateforme) ou employer sa socket de contrôle ; parade à trancher : Litestream sous un autre utilisateur | Julien |
| R17 | Arrêt par la plateforme sans SIGTERM, ou trop court | faible | moyen | un déploiement du Worker seul n'arrête pas les conteneurs (mesuré) ; un déploiement qui change l'image les remplace, selon la documentation par SIGTERM puis SIGKILL au plus 15 minutes après, sans l'arrêt doux de la porte (R45 : notre lecture de la documentation, en 1.3, démentie le 29.11.2026) ; la maintenance d'un hôte n'est pas documentée : RPO de 2.2 dans le pire cas | Julien |
| R18 | Écritures de sécurité de la console perdues dans une panne | faible | fort | recopie confirmée (décidé le 30.11.2026, phase 6, lot 4) ; D1 en recours | Julien |
| R19 | Un conteneur périmé a répondu à un message dont l'écriture est ensuite refusée (la réponse est partie, la conversation ne la garde pas) | faible | faible | le successeur ne prend le bail que si l'objet croit l'ancien arrêté ; l'ancien s'arrête au premier refus ; la perte reste dans le RPO de 2.2 | Julien |
| R20 | Un refus de l'amorce qui dure (recopie abîmée) : la cellule ne sert pas, avec une alerte à chaque nouvel essai | faible | fort | webhooks gardés 24 heures ; alerte « refus » ; déroulés de reprise écrits (deroules.md) ; restauration à un instant donné ou depuis un export, essayées en phase 3 | Julien |
| R21 | Un gel de plus de 24 heures perd les webhooks les plus vieux (la garde les tient 24 heures, 200 au plus) | faible | moyen | une bascule dure des minutes ; le dégel rejoue ; alerte à 100 gardés (2.2) | Julien |
| R22 | Une cellule passée à l'option B avant la migration 0005 de l'annuaire, ou un déploiement sans les seaux des recopies | faible | moyen | « Fusionne et déploie » applique les migrations D1 avant `wrangler deploy` (`.github/workflows/deployer.yml`) ; la route `activer` (phase 3) ne sert qu'après ; sans les seaux, `wrangler deploy` échoue au lieu de servir à moitié ; sans la colonne, le démarrage d'une cellule de l'option B échoue, sans perte | Julien |
| R23 | L'alarme de veille relance le conteneur d'une cellule toutes les 4 minutes, même hors service voulu (vu sur le banc) | certaine | faible | voulu pour les clients jusqu'au 06.12.2026 (un client ne dormait jamais) ; depuis, un client dort après 15 minutes sans conversation et l'alarme ne relance son conteneur que pour ce qui est dû (`porte/src/agent.js`, `endormir` ; budget de Cloudflare, Thomas) ; le gel l'arrête ; pour un banc ou une cellule d'exercice, geler à la fin | Julien |
| R24 | La boucle asyncio bloquée par le verrou d'écriture de SQLite : Agno écrit en synchrone sur la boucle, et le gestionnaire d'attente de SQLite dort par paliers | faible à la charge d'un client, certaine à saturation | moyen (des réponses en retard de quelques secondes) | transactions courtes ; journal au-delà d'une seconde d'attente ; SLI et alerte `base_verrou` au-delà d'une seconde (attente du verrou ou boucle bloquée, ADR-016) ; au besoin, la base asynchrone d'Agno (ADR-009). Mesuré : 25 ms au plus à une charge plausible, 3,7 s à saturation avec Litestream | Julien |
| R25 | Une sauvegarde au format 2 rechargée par l'image précédente, ou une sauvegarde au format 1 par celle-ci | faible | faible | refus bruyant (« format inconnu », ou le format 1 sans `ancien_format`), jamais un import à moitié | Julien |
| R27 | Un import qui efface la bonne base avec un mauvais export (une source mal tapée, un autre client, un export vide) | faible | fort | refusé : base source absente, propriétaire gardé dans la base différent, export sans données pour une base pleine (une base démarrée sans rien comprise), export tronqué ; essayé en phase 2 (constats des deux relectures). Reste : une base d'avant le premier démarrage de cette image n'a pas encore de propriétaire gardé | Julien |
| R26 | La migration 3 (les index de 5.8) change la base Postgres de chaque client au premier démarrage de la nouvelle image | certaine au déploiement | faible | `CREATE INDEX IF NOT EXISTS` et `DROP INDEX IF EXISTS` sur de petites tables, dans la transaction de la migration ; jouée sur la branche Neon de `megga-estates` (1,1 s) ; l'image précédente démarre sur une base à la version 3 | Julien |
| R28 | La clé privée des sauvegardes perdue : tous les exports illisibles | faible | fort | deux exemplaires hors ligne (question 7) ; l'identifiant de la clé dans chaque en-tête ; la recopie de Litestream reste, indépendante | Julien |
| R29 | La clé de données d'un export, donnée pour une restauration, lue hors du service | faible | moyen | elle n'ouvre que cet export ; remise une fois au service, effacée à la fin de la restauration ; jamais dans un journal ; l'accès à la route est celui de l'administration | Julien |
| R30 | La suppression automatique des lignées abandonnées efface la mauvaise | faible | fort | jamais la courante, sa source, ni celles d'un bail ou d'une restauration en cours ; le préfixe tiré du dossier du propriétaire et du numéro ; seulement 192 heures après l'abandon ; essayé (`restauration.test.js`) ; journalisée | Julien |
| R31 | Une restauration à un instant donné lit l'horodatage de chaque fichier de la lignée (un `HEAD` par fichier, 50 à la fois) : environ 26 000 fichiers sur 8 jours, à travers l'interception | moyenne | moyen (le RTO de 15 minutes) | à mesurer sur le banc (une lignée de 8 jours fabriquée, `restore -dry-run`) ; des instantanés plus fréquents n'y changent rien (tous les fichiers sont lus) ; au besoin, une fenêtre plus courte | Julien |
| R32 | Le rejeu du registre à chaque démarrage : un registre long ralentit le démarrage, un rejeu en échec bloque la cellule (refus) ; un rejeu trop large effacerait ce qu'une personne a écrit en revenant | faible | moyen | rejeu seulement si le registre n'est pas vide ; rejeu daté (les lignes d'avant la demande, plus 5 minutes : essayé sur les deux moteurs) ; alerte à 10 000 entrées ; un refus garde les webhooks et alerte | Julien |
| R33 | Les seuils des alertes de la base, fixés dans la porte, ne se règlent pas dans la console | certaine | faible | les seuils du plan (2.2) ; une alerte devient une panne en cours, envoyée par la règle « Panne du conteneur » ; réglables quand la console sera migrée (phase 6) | Julien |
| R34 | Le banc local (des images amd64 émulées sur un Mac) fait planter Litestream (« fatal error: fault ») et retarde sa recopie : ses mesures de recopie ne valent rien | certaine sur ce poste | faible (une mesure fausse, jamais une donnée) | les exercices de recopie se jugent en natif sur ce poste et sur la vraie plateforme (le banc déployé) ; vu en phase 3 | Julien |
| R35 | Pendant un gel, au-delà de 5 000 webhooks gardés, les suivants sont perdus : la porte a déjà répondu 200 à Meta, qui ne les renvoie pas (depuis la phase 1 ; vu à la troisième relecture) | faible (un gel de quelques minutes) | moyen (des messages de clients perdus) | une alerte au plafond, à acquitter ; un gel court ; avant la bascule d'un gros client (phase 4) : répondre 503 à Meta quand l'objet refuse, ou relever le plafond (question 14) | Julien |
| R36 | L'objet d'une cellule perdu, avec son registre d'effacements : une restauration ramènerait les personnes effacées ; le registre joint à l'export ne se lit qu'en ouvrant l'export hors de son conteneur | très faible | fort | le stockage des objets est durable ; une procédure conforme à décider (question 13) | Julien |
| R37 | Une session Neon « en lecture seule » qui écrit quand même : SQLAlchemy remet une connexion du pool en lecture et écriture après un instantané en lecture seule, et la transaction suivante passe outre l'option de la session (trouvé par l'essai de la phase 4 ; l'outil de la phase 2 l'avait sans le savoir, sans dommage : il n'écrivait pas sur cette adresse) | certaine sans parade | fort (une écriture chez Neon pendant la copie) | aucune connexion gardée pour une session en lecture seule (`stockage.moteur`) ; le service vérifie la session et sa transaction ; le rôle n'a de toute façon plus le droit d'écrire (ADR-018) ; essai rouge sur le code d'avant | Julien |
| R38 | Le droit d'écriture pas vraiment retiré : chez Neon, le rôle des clients tient `pg_write_all_data` (mesuré), un REVOKE n'y retire rien ; une session peut repasser en écriture ; un conteneur reparti sur Neon (une erreur, une image d'avant) écrirait pendant la copie ; une connexion par le regroupement de Neon écrit encore après le retrait (mesuré sur la branche le 29.11.2026, question 18) | moyenne | fort (sans parade, une copie incomplète) | la base en lecture seule par défaut et les autres sessions fermées (ADR-018), qui ne tiennent que les connexions directes, vérifiés par le service avec l'adresse de la cellule ; la copie refuse une autre session ouverte ; les empreintes de Neon comparées à la copie puis à la vérification (aucune bascule après une écriture) ; l'outil refuse une base qui ne garde pas le client nommé ; la chaîne des empreintes est la garantie, y compris par le regroupement (décidé par Julien le 29.11.2026, question 18) | Julien |
| R39 | La cellule reste gelée entre la bascule et le dégel par une personne : sans opérateur présent, le gel dure | moyenne | faible (les webhooks sont gardés ; l'API répond 503) | la migration se lance en présence de Julien (il retire le droit d'écriture) ; `suivre_migration.py` dit quand lever le gel | Julien |
| R40 | Le retour arrière vide les tables Neon et les remplit : lancé sur la mauvaise cellule ou avec la mauvaise adresse, il écraserait une autre base | très faible | fort | l'adresse vient de l'objet de la cellule seul ; le retour exige que la base garde ce client pour propriétaire (relecture de la phase 4 : avant, une base qui n'en gardait aucun était écrasée) ; le rôle doit avoir son droit d'écriture rendu (une étape faite exprès) ; la cellule gelée par une personne | Julien |
| R41 | Pendant la surveillance, un incident sans personne pour geler : la cellule continue sur l'option B | faible | moyen | les alertes de la base (5.12) partent comme une panne ; le retour arrière garde tout ce qui a été écrit depuis ; un gel automatique sur incident est à décider (question 16) | Julien |
| R42 | Litestream meurt seul et le noyau lui survit : il sert et acquitte sans recopie, les tours sont perdus au redémarrage suivant (relecture des phases 1 à 3 par Mythos, prouvé sur le poste) | faible | fort (une perte au-delà du RPO, sans erreur) | l'amorce attend la fin de Litestream, arrête le noyau par son groupe de processus et sort en échec ; essai avec le vrai Litestream ; confirmé sur le banc le 29.11.2026 (sous Linux, l'amorce premier processus) : le conteneur arrêté 0,74 s après la mort de Litestream, aucun message acquitté perdu ; le redémarrage suivant peut tarder (plus de 2 minutes une fois sur deux, la plateforme). La relecture de la phase 4 (I1) a trouvé 5 s de trop : le noyau, arrêté par SIGTERM, finissait un tour en route, acquitté puis perdu ; il est désormais arrêté par SIGKILL dès la mort de Litestream (essai sur le poste ; confirmé sur le banc le 29.11.2026 à 16 h UTC : 22 tours en route au coup, aucun acquitté ; phase-4.md, 5.10). Reste ce que tout arrêt brutal perd : les tours acquittés dans la seconde d'avant la mort, pas encore recopiés (le RPO de 2.2) | Julien |
| R43 | Un code hostile qui tient le secret du bail écrit un instantané ou un compactage antidaté : une restauration à un instant donné le choisit (le plus grand TXID gagne) | faible (il faut le secret du bail, R16) | moyen (une base fausse restaurée, vérifiée contre le témoin mais pas contre son contenu) | aucune sûre aujourd'hui : Litestream date un compactage de son dernier fichier source, donc dans le passé, sans limite ; à décider : l'objet garde la date du dernier fichier accepté par niveau et refuse plus ancien (une horloge qui recule bloquerait la lignée) ; les exports verrouillés restent la parade (relecture des phases 1 à 3) | Julien |
| R44 | Sous une charge d'écriture soutenue, Litestream prend du retard à travers la réserve : un arrêt brutal perd plusieurs secondes de tours acquittés (3,5 à 10 s mesurées sur le banc à environ 2,3 TXID par seconde), au-delà du RPO de 2.2 | faible aujourd'hui (une charge bien au-delà d'un client actuel) | moyen | l'écart de recopie dit désormais l'âge de la plus vieille écriture pas encore recopiée (corrigé le 29.11.2026 sur l'accord de Julien, phase-4.md, 5.11 ; sur le banc, il suit l'âge vrai à une demi-seconde près et borne la perte au coup) : l'alerte `base_ecart` le voit ; reste à mesurer le débit que Litestream suit à travers la réserve, et la porte ne juge que l'écart du relevé (toutes les 15 minutes) et le p95 du jour : une pointe de quelques minutes peut passer entre deux relevés | Julien |
| R45 | Un déploiement qui change l'image remplace les conteneurs en marche, sans l'arrêt doux de la porte (`/interne/vider`) : SIGTERM, puis SIGKILL au plus 15 minutes après, selon la documentation. Nos applications ont la politique d'ordonnancement `default`. Vu le 29.11.2026 en production et sur le banc, contre ce que disait 1.3. Selon la documentation, changer le type d'instance les remplace aussi ; un autre réglage lance un déploiement progressif, qui, selon elle, remplace les instances qu'il atteint (pas mesuré) | certaine à chaque déploiement qui change l'image ou le type d'instance ; probable à tout autre changement de l'application. Le flux `déployer` reconstruit l'image sur une machine neuve, et la construction n'est pas reproductible d'une machine à l'autre (le même code a donné une empreinte en production, une autre sur le banc) : chacun de ses déploiements change très probablement l'image | faible sur Neon (une à deux minutes sans conteneur, les webhooks gardés ; deux à trois minutes au déploiement de la phase 5, le 30.11.2026 : [phase-5.md](phase-5.md), 5.10) ; mesuré sur le banc pour l'option B : 83 s de coupure (193 s au premier essai de R46), des tours en échec, aucun acquitté perdu au compte par personne ([phase-4.md](phase-4.md), 5.13) ; le 02.12.2026, environ 200 s de coupure et un acquitté perdu au compte par message ([banc-remplacer.md](banc-remplacer.md), section 12) | le Worker seul (« garder » dans le flux `déployer`, `--containers-rollout=none`, sans l'après-déploiement) quand l'image ne change pas ; les heures creuses sinon. Selon la documentation, le délai de grâce ne protège pas nos cellules : il se compte depuis la connexion du conteneur à son objet, et elles ne dorment jamais. La politique `durable_object` est un chantier à part (question 20) | Julien |
| R46 | Un objet joint par `idFromString` n'a pas de nom (`ctx.id.name`). Sur le banc, à l'essai 3 de R45, l'objet d'une cellule de l'option B a perdu son nom, appels par le nom compris : ses comptes illisibles, puis son conteneur arrêté sans pouvoir repartir (« identifiant manquant ou invalide »), vu le 29.11.2026 | probable à un redéploiement de la porte, sur l'option B, avant la correction (selon le premier appel que reçoit la nouvelle instance) | fort (la cellule hors service tant qu'une nouvelle instance ne reçoit pas d'abord un appel qui porte le nom) | corrigé ([phase-4.md](phase-4.md), 5.13 et 5.14), fusionné dans `main` et déployé le 30.11.2026, le Worker seul, sans coupure ([phase-4.md](phase-4.md), 5.15) : le nom gardé dans le stockage de l'objet et exigé avant tout effet ; la réserve et l'entrée des exports par `idFromName` vérifié. Vérifié sur le banc, sans régression (la première version de la correction, par les points d'entrée du banc) | Julien |
| R47 | Le rattrapage ne relit jamais un événement créé avant le premier démarrage de la phase 5 (le repère) : livré après lui (une relance de Stripe), traité, puis perdu par une restauration, il serait perdu pour de bon | faible | moyen (un paiement, une résiliation ou une recharge non comptés) | migrer l'atelier au moins trois jours après ce premier démarrage (Stripe ne relivre plus rien d'avant) ; une restauration n'existe que sur l'option B (déroulé 12) | Julien |
| R48 | Deux événements de la même seconde : Stripe ne dit pas lequel vient avant ; le garde du statut laisse passer le dernier arrivé | faible | faible (un statut faux jusqu'au prochain événement) | le garde refuse le strictement plus ancien ; au besoin, relire l'abonnement chez Stripe (ADR-019, alternatives) | Julien |
| R49 | Une clé de Stripe qui ne peut pas lire les événements (restreinte, ou refusée) : aucun rattrapage ; la route ouvre quand même, comme avant la phase 5 | vu en production le 30.11.2026 : la clé restreinte de l'atelier reçoit 403 ([phase-5.md](phase-5.md), 5.11) | moyen | `/atelier/stripe/rattrapage` le dit, le journal aussi ; à vérifier avant la migration (déroulé 12, question 23). Décidé le 30.11.2026 : Julien ajoute le droit de lire les événements à la clé, puis l'atelier est relancé (le rattrapage ne se refait qu'au démarrage). **Corrigé le 30.11.2026** : le droit ajouté, l'atelier relancé, `"rattrape": true` ([phase-5.md](phase-5.md), 5.14) | Julien |
| R50 | Après une confirmation expirée (R2 lent ou en panne), la suivante peut échouer encore un moment : 12 s mesurées en local le 29.11.2026, aucune attente au passage du 30.11.2026, R2 retenu 12 s par écriture ; des 503 de plus | moyenne sous une panne de R2 | faible | Stripe relivre pendant trois jours ; rien n'est acquitté sans recopie | Julien |
| R51 | Un e-mail du parrainage perdu (un arrêt brutal entre sa prise et son envoi ; une réponse perdue, ou un envoi coupé par l'arrêt du serveur au-delà de 5 s, alors que la porte n'a rien envoyé ; abandonné après trois essais espacés, le service d'e-mail qui refuse) ou envoyé deux fois (un arrêt brutal entre l'envoi et la recopie de son retrait) | faible | faible | dans le RPO de 2.2 ; jamais un crédit annoncé avant sa recopie ; chaque abandon journalisé (le client et l'e-mail, jamais l'adresse) ; le crédit, lui, n'est jamais perdu ; à l'arrêt, sous Litestream, la requête en cours coupée après 5 s (un fil en cours va au bout : la dernière borne reste celle de Litestream, 45 s), l'envoi en cours attendu 5 s, les retraits en échec repris (sauf celui d'un envoi coupé au-delà de cette attente, qui peut repartir une fois) | Julien |
| R52 | Le premier démarrage de l'image de la phase 5 écrit dans la base Neon de l'atelier (le propriétaire « megga », la table du registre, la colonne `a_prevenir`, le repère) ; une base qui garderait un autre propriétaire ferait refuser le démarrage de l'atelier | certaine au déploiement (les écritures) ; très faible (le refus) | faible | annoncé avant « Fusionne et déploie » ([phase-5.md](phase-5.md), 6) ; aucun noyau n'a démarré sur `megga_atelier`. L'ajout de la colonne n'a pas de délai de verrou : derrière une transaction restée ouverte sur la table, ce démarrage attendrait (l'atelier ne sert pas, sans perte) | Julien |
| R53 | Personne n'est prévenu d'une alerte de la base de l'atelier : ses alertes restent dans son objet (les règles d'alerte ne lisent que les clients), et il n'a pas de relevé (ni l'écart de recopie, ni la taille, ni le disque) ; une restauration ou une migration ratée le laisse gelé sans bruit, Stripe recevant 503 (trouvé par la relecture de la phase 5) | moyenne | moyen (des paiements non comptés jusqu'à ce qu'une personne regarde ; Stripe relivre trois jours) | pendant la surveillance, `GET /admin/atelier/base` lu à chaque heure (déroulé 12) ; avant la migration de l'atelier, une destination de ses alertes (question 24 ; décidé le 30.11.2026 : la porte les relaie elle-même à MEGGA). Construit le 30.11.2026 : chaque genre une fois, puis sa levée, et l'alerte `injoignable` après 15 minutes sans réponse au déclencheur ([phase-5.md](phase-5.md), 5.12). Reste le relevé de sa base (l'écart de recopie, la taille, le disque), qui demande une nouvelle image | Julien |
| R54 | Un formulaire de la console resté ouvert renvoie le statut lu à son ouverture : enregistré pour un autre champ (le seuil), il devient un geste de MEGGA daté de maintenant, et un événement de Stripe créé avant lui mais livré après (une relance) ne le corrige plus (trouvé par la relecture de la phase 5) | faible | faible (un statut faux jusqu'au prochain événement de Stripe, ou jusqu'à MEGGA) | recharger l'abonnement avant de l'enregistrer ; en phase 6, la console n'envoie le statut que s'il a changé dans le formulaire | Julien |
| R55 | La liste des exports de l'atelier n'a pas de repli : son incarnation ne vient que de son objet (les clients ont l'annuaire) ; l'objet perdu, la route ne liste plus rien, au moment où les exports comptent le plus | très faible | moyen | le stockage des objets est durable ; les exports restent dans le seau (dossier `atelier/megga/`), lisibles par Julien | Julien |
| R56 | Un second abonnement payé en différé (sa session « unpaid »), relié au rejugement après la résiliation du premier : sa facture payée, ignorée tant que le premier était relié, n'est jamais relue ; il reste « parti » jusqu'à sa facture suivante, qui, elle, passe (préexistant ; trouvé par la relecture de la troisième ronde) | très faible | faible (un statut faux jusqu'au prochain événement du second abonnement, ou jusqu'à MEGGA) | relire l'abonnement chez Stripe au rejugement d'une session « unpaid » (ADR-019, alternatives) ; MEGGA voit le second abonnement au journal | Julien |
| R57 | Sans abonnement relié, la facture ou la mise à jour de n'importe quel abonnement du même client Stripe change son statut (la résiliation, elle, exige les métadonnées de nos liens) ; préexistant, trouvé par la relecture de la quatrième ronde | très faible (MEGGA ne vend que ses abonnements, par ses liens) | faible (un statut faux jusqu'au prochain événement, ou jusqu'à MEGGA) | n'accepter que les événements d'un abonnement de nos liens (ses métadonnées) quand aucun n'est relié, si MEGGA vend un jour autre chose par le même compte Stripe | Julien |
| R58 | Deux abonnements payés (deux sessions ouvertes, ce que la route du lien empêche presque toujours) : le garde des dates juge entre les événements d'abonnements différents, et le statut se lit hors de la transaction qui relie. Des ordres de livraison très improbables laissent un statut faux : un second relié à sa première livraison après la résiliation du premier reste « parti » ; un rejugement efface un statut plus récent du second posé avant son lien ; un événement ancien du premier, lu avant sa résiliation, passe après (préexistants ; trouvés par la relecture de la cinquième ronde) | très faible | moyen (un client qui paie et reste « parti », ou « actif » sans abonnement, jusqu'au prochain événement, ou jusqu'à MEGGA) | refonte proposée par la relecture, essayée hors du dépôt : garder l'abonnement qui a posé le statut, le garde des dates seulement entre événements d'un même abonnement (ou contre un geste de MEGGA), un prédicat rejugé sur la ligne verrouillée ; décidé le 30.11.2026 : rien avant la migration de l'atelier, revu après ses 14 jours de surveillance (phase-5.md, 6) | Julien |
| R59 | Un seul abonnement : une facture du relié payée après sa résiliation (le client paie la dernière facture ouverte sur la page de Stripe), livrée avant elle, fait refuser la résiliation par le garde des dates ; le client reste « actif » sans abonnement, et les événements suivants de cet abonnement sont écartés (préexistant ; trouvé par la relecture de la cinquième ronde) | très faible | moyen (un client « actif » sans abonnement, jusqu'à MEGGA) | la résiliation du relié est définitive : la poser dans la transaction qui le délie, sauf contre un geste de MEGGA plus récent ; avec la refonte de R58 (le statut gardé par abonnement) ; décidé le 30.11.2026 : comme R58 | Julien |
| R60 | Un conteneur endormi réveillé par une clé que le conteneur n'a pas encore jugée : la porte ne vérifie que la forme de la clé (`porte/src/index.js`, `messageApi` et `messageSite`), le démarrage part avant le jugement, et un tiers qui connaît l'identifiant d'un client, lequel est dans l'adresse donnée à ses intégrateurs, tient son conteneur allumé avec une clé inventée (trouvé par la relecture de sécurité de la PR 382, le 16.12.2026) | faible (il faut viser un client et connaître son identifiant) | moyen (l'économie du sommeil annulée pour ce client, et ses démarrages à froid portés par le compte ; aucune donnée, ni la sienne ni celle d'un autre client, n'est touchée) | une clé refusée ne repousse pas le sommeil de 15 minutes (`porte/src/agent.js`, `AgentClient.fetch`, PR 382) : un essai n'achète pas un quart d'heure, il faut en renvoyer un à chaque passe de veille. Parade à trancher : ne plus réveiller après deux ou trois réveils d'affilée sans aucune réponse acceptée, et répondre 503 avec `retry-after` entre-temps, le compteur remis à zéro par la première réponse acceptée ; cela ne refuse qu'un appelant dont la clé est refusée, mais ajoute de l'état et un chemin de refus à la porte. Décidé le 16.12.2026 (Thomas) : hors de la PR 382, en note à Julien | Julien |

## 10. Les questions pour Julien

1. Les cibles de 2.2 conviennent-elles ? Le RPO est accepté ; restent les autres lignes.
2. Les rétentions de 2.2, à écrire dans la politique de confidentialité : 180 jours dans la base pour les tours et le fil, 7 jours de restauration à un instant donné, 35 jours d'exports quotidiens, 12 mois d'exports mensuels ?
3. Le créneau de bascule de Four Seasons, et faut-il prévenir les clients branchés par API ?
4. La console : l'objection de Thomas est-elle levée ? Et ses écritures de sécurité : confirmées par la recopie, ou gardées dans D1 ? **La réserve de Thomas levée par Julien le 30.11.2026** ([phase-6.md](phase-6.md), 14) ; les écritures de sécurité : **confirmées par la recopie**, décidé par Julien le 30.11.2026 (phase-6.md, 6 et D3).
5. La date de suppression du projet Neon et de la base de la console.
6. La création des seaux de production (`megga-recopies-eu`, `megga-recopies-us`, `megga-exports-eu`, `megga-exports-us`), de leurs verrous et de leurs règles de cycle de vie. **Faite le 29.11.2026** sur l'accord de Julien ([phase-3.md](phase-3.md), 6).
7. La clé privée des exports : où vit-elle, qui la garde ? Et faut-il une copie mensuelle hors du compte Cloudflare ? (Proposition de la phase 3 : tirée sur le poste de Julien par `python -m noyau.sauvegarde cles`, gardée dans son gestionnaire de mots de passe et sur un support hors ligne ; la clé publique dans `porte/wrangler.jsonc`.) **Tirée le 29.11.2026**, sur l'accord de Julien (identifiant `b408f8cacc965149` ; la clé publique dans la PR 266). La copie mensuelle hors du compte reste à décider.
8. Le banc sert aux mesures de la phase 1 : le supprimer à la fin de celle-ci ?
9. La création du client des exercices et du canari, deux cellules de `megga-agents` sans donnée réelle.
10. La suppression automatique des lignées abandonnées par la porte, 192 heures après leur abandon (ADR-012, R30) : l'accepter, ou la garder manuelle ?
11. L'effacement d'une personne (ADR-014) : une personne bloquée qui demande son effacement doit-elle rester bloquée (garder son numéro au registre des blocages, un intérêt légitime) ? Et les règles de travail apprises par un gestionnaire effacé : les effacer (aujourd'hui), ou les garder sans son nom ?
12. Les seuils de taille (2.2) : une restauration depuis un export demande environ 2,4 fois la base (ADR-013) ; sur un conteneur `basic`, le plan d'action devrait venir vers 1,3 Go plutôt qu'à 2 Go.
13. La perte de l'objet d'une cellule (R36) : rendre à l'objet le registre joint à un export demande de l'ouvrir hors de son conteneur. Faut-il une route qui reprend le registre (sa clé ouverte sur le poste de la clé privée, sans le contenu de l'export), ou une copie du registre hors de l'objet ?
14. Les webhooks au-delà du plafond du gel (R35) : répondre 503 à Meta quand l'objet refuse (Meta renvoie alors tout le webhook, aux autres clients qu'il concerne aussi), ou relever le plafond ? À trancher avant la bascule d'un gros client.
15. La répétition de Four Seasons Properties (6.3) : où vit sa cellule d'essai ? Sur le banc (une copie de sa base dans le seau du banc), ou une troisième cellule de `megga-agents` sans service (une exception de plus à la règle) ? Les deux mettent une copie de ses données hors de sa cellule le temps de la répétition.
16. Pendant les 24 heures de surveillance d'une bascule, un incident gèle-t-il la cellule de lui-même (le client hors service jusqu'à une personne), ou seulement une alerte (aujourd'hui ; R41) ?
17. Le banc pour la phase 4 (`banc/scenario_phase4.py`) : **fait le 29.11.2026** sur l'accord de Julien ([phase-4.md](phase-4.md), 2.5). Le mot de passe du rôle changé sur la branche seulement ; la migration et le retour arrière sur la plateforme, depuis la branche Neon `base-phase-2-megga-estates`, sans écart.
18. La lecture seule de la base Neon (ADR-018) ne tient pas une connexion par le regroupement de Neon (un hôte en « -pooler ») : mesuré sur la branche ([phase-4.md](phase-4.md), 2.5 ; R38). Les cellules de production ont-elles l'adresse directe, celle que pose `scripts/secrets_client.sh` ? Puis : la chaîne des empreintes suffit-elle (une écriture par le regroupement fait perdre le créneau, jamais une donnée), ou faut-il une autre parade avant le canari (un rôle par cellule, l'alternative de l'ADR-018) ? **Décidé par Julien le 29.11.2026 : la chaîne des empreintes suffit.** Reste, avant chaque migration, l'adresse directe de la cellule (déroulé 11, étape 1).
19. Sous une charge soutenue, la recopie prend du retard (R44 ; phase-4.md, 5.10) : un arrêt brutal y a perdu de 3,5 à 10 s de tours acquittés, et l'écart de recopie ne l'a pas vu. **Décidé par Julien le 29.11.2026 : corriger le SLI** (fait : phase-4.md, 5.11). Restent à décider : mesurer le débit que Litestream suit à travers la réserve, et revoir le RPO de 2.2 pour les pointes.
20. Un déploiement qui change l'image remplace les conteneurs en marche, sans l'arrêt doux (R45 ; [phase-4.md](phase-4.md), 5.12 à 5.14 : sur le banc, 83 s de coupure et aucun acquitté perdu au compte par personne ; le 02.12.2026, sur l'option B, environ 200 s de coupure et un acquitté perdu au compte par message : [banc-remplacer.md](banc-remplacer.md), section 12, [coupure-remplacer.md](coupure-remplacer.md), [perte-acquittee.md](perte-acquittee.md)) ; selon la documentation, changer le type d'instance aussi. Selon la documentation encore, le délai de grâce ne protège pas nos cellules. Le flux `déployer` reconstruit l'image à chaque fois, sur une machine neuve, et la construction n'est pas reproductible d'une machine à l'autre : chacun de ses déploiements coupe donc très probablement chaque cellule. Un déploiement du Worker seul peut n'en couper aucune (`wrangler deploy --containers-rollout=none`, sans `scripts/apres_deploiement.sh` ; pas encore essayé). Faut-il donner ce choix au flux, à commencer par la PR 269, qui ne change pas l'image ? **Décidé par Julien le 30.11.2026 : oui.** Le flux demande désormais, à chaque déploiement, « garder » (le Worker seul) ou « remplacer » (une nouvelle image) ; « à choisir » l'arrête ([deploiement.md](../deploiement.md)). Premier déploiement en « garder » le 30.11.2026 (la correction de R46) : aucun conteneur touché, aucune coupure ([phase-4.md](phase-4.md), 5.15). Premier « remplacer » le même jour (la phase 5) : deux à trois minutes de coupure par cellule ([phase-5.md](phase-5.md), 5.10). Et pour un changement d'image : la coupure aux heures creuses, le chantier de `durable_object`, ou autre chose ? `durable_object` : des images nommées, l'image et la taille passées par l'objet au démarrage ; la juridiction vient de l'objet, que la porte pose déjà. La politique `default` est dépréciée (R14), mais le passage demande une application neuve, donc le remplacement de tous les conteneurs, une coupure de plus.
21. L'essai de la phase 5 sur le banc : une cellule « atelier » sur le banc (une classe de plus dans `banc/src`, sa liaison, une migration de l'objet), la migration et le retour d'une base d'atelier fabriquée, Stripe simulé ; après la question 20 (R45) ; R46 est corrigé et déployé (PR 269, le 30.11.2026) ; sur ton accord. **Décidé par Julien le 30.11.2026 : oui**, les 1er et 2 décembre, sur une base neuve de la branche Neon d'essai, avec une restauration depuis un export ; l'atelier sera la première cellule de production sur l'option B ([phase-5.md](phase-5.md), 5.11). **Fait le 30.11.2026** : la migration (47,0 s de la demande à la bascule, 58,6 s de gel en tout), la restauration depuis un export et le retour arrière, chacun sans écart ([phase-5.md](phase-5.md), 5.13).
22. La migration de l'atelier en production (déroulé 12) : quand (au moins trois jours après le déploiement de la phase 5, R47 ; un créneau sans mise en service), la branche Neon `avant-cloudflare-atelier`, et qui prévenir de la coupure de la console pendant le gel. **Décidé par Julien le 30.11.2026** : le jeudi 03.12.2026, pas avant 11 h 05 UTC (trois jours et une heure après le premier démarrage), vers 14 h UTC, sinon le lundi 07.12 ; la branche créée par Julien juste avant le gel ; Thomas prévenu au moins ([phase-5.md](phase-5.md), 5.11).
23. Stripe, dans son tableau de bord : les genres d'événements que reçoit le point d'accès des webhooks (au moins les cinq que l'atelier traite), sa version d'API et celle du compte (le webhook suit celle de son point d'accès, `GET /v1/events` celle du compte : depuis la version 2025-03-31.basil, une facture porte son abonnement ailleurs ; l'atelier lit désormais les deux formes, mais deux versions différentes restent à connaître), et la clé de l'atelier (secrète, ou restreinte avec la lecture des événements, R49). **Lu le 30.11.2026** : le point d'accès reçoit les cinq genres, en version `2026-05-27.dahlia` ; la clé restreinte de l'atelier ne peut pas lire les événements (403). **Décidé par Julien** : il lui ajoute ce droit et relève la version du compte ; puis l'atelier est relancé ([phase-5.md](phase-5.md), 5.11). **Fait le 30.11.2026**, sur l'ordre de Julien ([phase-5.md](phase-5.md), 5.14) : la clé « megga-agents » a le droit de lire les événements ; la version du compte est `2026-05-27.dahlia`, comme celle du point d'accès ; l'atelier relancé, son rattrapage fait sur Neon, sans erreur.
24. Les alertes de la base de l'atelier (R53) : où les envoyer ? Proposition : la porte les envoie à MEGGA comme une panne (par la porte elle-même, l'atelier ne pouvant pas se prévenir quand il est arrêté), et relève sa base comme celle d'un client. À faire avant la migration de l'atelier ; sinon, la surveillance à la main du déroulé 12. **Décidé par Julien le 30.11.2026** : avant la migration, la porte relaie elle-même les alertes de la base de l'atelier, par e-mail, à une adresse que Julien pose en secret, et prévient quand l'atelier ne répond plus à son déclencheur ; la porte seule, déployée en « garder ». **Construit le 30.11.2026** ([phase-5.md](phase-5.md), 5.12) : `PUT /admin/atelier/relais`, `POST /admin/atelier/relais/essai`, l'alerte `injoignable`.

## 11. Références

Consultées les 27 et 28.11.2026 ; « Rollouts », « Placement », « Scheduling Policies » et l'identifiant d'un objet (`api/id`) lus ou relus les 29 et 30.11.2026.

- Litestream : configuration, restauration, recopie, socket de contrôle, conseils, stockages compatibles S3, fonctionnement : https://litestream.io/reference/config/ , https://litestream.io/reference/restore/ , https://litestream.io/reference/replicate/ , https://litestream.io/reference/ipc/ , https://litestream.io/tips/ , https://litestream.io/guides/s3-compatible/ , https://litestream.io/how-it-works/
- Litestream, release v0.5.18, empreintes de ses binaires et code source : https://github.com/benbjohnson/litestream/releases/tag/v0.5.18
- Cloudflare, conteneurs : trafic sortant et interceptions, accès aux liaisons, limites, placement, mode de placement, API du conteneur dans l'objet, images, déploiements progressifs : https://developers.cloudflare.com/containers/configuration/outbound-traffic/ , https://developers.cloudflare.com/containers/configuration/workers-connections/ , https://developers.cloudflare.com/containers/platform/limits/ , https://developers.cloudflare.com/containers/concepts/placement/ , https://developers.cloudflare.com/containers/configuration/scheduling-policy/ , https://developers.cloudflare.com/containers/api/durable-object-container/ , https://developers.cloudflare.com/containers/guides/image-management/ , https://developers.cloudflare.com/containers/configuration/rollouts/
- Cloudflare, Durable Objects : stockage, limites, tarifs, alarmes, lieu des données, identifiant d'un objet (son nom) : https://developers.cloudflare.com/durable-objects/api/id/ , https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/ , https://developers.cloudflare.com/durable-objects/platform/limits/ , https://developers.cloudflare.com/durable-objects/platform/pricing/ , https://developers.cloudflare.com/durable-objects/api/alarms/ , https://developers.cloudflare.com/durable-objects/reference/data-location/
- Cloudflare, R2 : lieu des données, API des Workers, verrous de seau : https://developers.cloudflare.com/r2/reference/data-location/ , https://developers.cloudflare.com/r2/api/workers/workers-api-reference/ , https://developers.cloudflare.com/r2/buckets/bucket-locks/
- Cloudflare, D1, limites : https://developers.cloudflare.com/d1/platform/limits/
- Martin Kleppmann et Chris Riccomini, *Designing Data-Intensive Applications*, 2e édition, O'Reilly (réplication, cohérence, transactions).
- Alex Petrov, *Database Internals*, O'Reilly (journal d'écriture anticipée).
- AWS Well-Architected Framework, pilier Fiabilité, et l'architecture en cellules : https://docs.aws.amazon.com/wellarchitected/latest/framework/welcome.html
- Google, *Site Reliability Engineering* (SLI, SLO, budget d'erreur).
- Référentiel interne : *Database Architect Knowledge Base* (Thomas, 2026).

## 12. Historique

- **27.11.2026** : le plan de Thomas, option A, une passerelle SQL vers l'objet de chaque client (PR 251).
- **28.11.2026, première relecture** : banc séparé de la production, gel étanche, retour arrière, console comprise, Four Seasons sur l'accord de Julien.
- **28.11.2026, phase 0** : l'option A écartée sur la mesure ; Julien choisit l'option B. **Phase 0 bis** : l'option B prouvée sur le banc ; le plan est réécrit pour elle.
- **28.11.2026, relecture en trois parties** (sûreté des données, sécurité, cohérence) : le mandat devient le bail, avec l'attente des écritures en cours et le témoin ; la restauration se vérifie contre le témoin ; l'arrêt doux passe par `/interne/vider` et un délai d'arrêt réglé ; les noms des propriétaires prennent une famille et une incarnation ; la juridiction vient de la classe ; les exports sont rangés pour deux règles de verrou, avec des règles de cycle de vie ; le retour arrière importe dans des tables vidées ; les tables de Litestream sont écartées ; les écritures critiques sont confirmées ; la réserve devient une liste blanche stricte.
- **28.11.2026, phase 1** : la capture des opérations de Litestream, la réserve durcie, le bail, le témoin, l'amorce, le gel, l'arrêt doux, Litestream dans l'image ; l'ADR-008 ; deux défauts corrigés grâce aux essais (la source d'une lignée en préparation illisible, un conteneur en refus jamais relancé) ; une revue de sécurité indépendante traitée ; les essais rejoués sur la vraie plateforme (le banc, deux déploiements sur l'accord de Julien). Compte rendu : [phase-1.md](phase-1.md).
- **28.11.2026, phase 2** : l'import dans des tables vidées et le format 2 des exports, l'export par `VACUUM INTO`, les empreintes, `BEGIN IMMEDIATE` pour nos écritures, les tables strictes et leurs gardes, les index de 5.8 ; les anomalies de 5.7 essayées sur les deux moteurs (cinq corrigées) ; une relecture indépendante traitée (deux chemins de perte de données fermés) ; l'aller et retour Neon, SQLite, Neon sur une branche de `megga-estates` (créée sur l'accord de Julien) ; les ADR-009 à 011. Compte rendu : [phase-2.md](phase-2.md).
- **28.11.2026, phase 3** : les lignées et la restauration (à un instant donné, depuis un export) menées par l'alarme de l'objet, la bascule vérifiée par le compte rendu et le témoin ; les exports chiffrés par enveloppe et leurs seaux (verrous et cycle de vie écrits, à poser sur l'accord de Julien) ; le registre d'effacements et la suppression des lignées abandonnées ; les écritures critiques confirmées ; les SLI, les alertes et le relevé chiffré de la base ; les déroulés ([deroules.md](deroules.md)) ; les exercices joués en local avec le vrai Litestream, puis sur le banc redéployé (sur l'accord de Julien) : les cinq passent sur la plateforme ; deux relectures indépendantes traitées (la seconde a trouvé un défaut grave introduit par la première correction) ; le déploiement progressif d'une image observé ; les ADR-012 à 016. Compte rendu : [phase-3.md](phase-3.md).
- **28.11.2026, phase 3, troisième relecture** (demandée par Julien avant la phase 4) : trois relectures indépendantes (le commit des corrections, tout le code, les déroulés). Corrigés : les suppressions de Litestream refusées dès le premier effacement, et une restauration qui pouvait échouer pour la même raison ; un bail écrasé pendant une attente ; les webhooks gardés pendant un rejeu ; la règle qui nomme une personne effacée ; l'export du jour après un mensuel ; une purge sans trace ; la fenêtre ramenée aux 7 jours garantis ; la route des exercices ; les secrets hors des lignes de commande des déroulés. La panne brutale, rejouée vraiment sous écriture, perd quelques tours dans le RPO de 2 s (le « 0 perdu » d'avant venait de l'essai). R35, R36, questions 13 et 14. Compte rendu : [phase-3.md](phase-3.md), 5.3.
- **28.11.2026, phase 4** (l'outillage, en local) : les routes `migrer` et `revenir`, le service « migration » (la copie, la vérification après une vraie restauration, le retour arrière), la chaîne des empreintes et les lignes tirées au hasard, le registre rejoué sur la copie et sur Neon, le droit d'écriture vérifié, le journal de pilotage, la surveillance ; un défaut de la session de lecture seule trouvé par l'essai et corrigé (R37) ; les ADR-017 et 018. Rien n'est déployé ; le canari attend les étapes de Julien. Compte rendu : [phase-4.md](phase-4.md).
- **29.11.2026, phase 4, l'essai sur le banc** (sur l'accord de Julien) : le mot de passe du rôle changé sur la branche seulement ; le banc redéployé ; la migration et le retour arrière depuis la branche Neon gardée, sans écart (167,9 s de la demande à la bascule, 83,9 s pour le retour) ; le retrait du droit accepté par Neon, mais une connexion par le regroupement de Neon écrit encore (R38, question 18) ; le user-agent de l'outillage corrigé. Compte rendu : [phase-4.md](phase-4.md), 2.5.
- **29.11.2026, la relecture des phases 1 à 3 par Mythos** (demandée par Julien avant toute fusion) : 1 constat grave (Litestream mort, le noyau sert sans recopie : R42), 8 importants, 20 mineurs ; le grave et les importants corrigés sur la PR 258, chacun avec son essai ; les mineurs restent. Rapport : [relecture-phases-1-3.md](relecture-phases-1-3.md) ; corrections : [phase-4.md](phase-4.md), 5.6.
- **29.11.2026, les mineurs de la même relecture** : tous corrigés sauf un (R43), chacun avec son essai ; quatorze gardes de sécurité ont enfin le leur ; le noyau refuse de démarrer sur la base d'un autre propriétaire ; `megga_vus` voile les identifiants d'une personne effacée. Compte rendu : [phase-4.md](phase-4.md), 5.7.
- **29.11.2026, la relecture de la phase 4 par Mythos** (demandée par Julien avant toute fusion) : aucun constat grave, 4 importants, 22 mineurs ; les importants corrigés sur la PR 258, chacun avec son essai (la fenêtre de 5 s de R42 ; une table pleine hors de la copie fait refuser la copie ; un gel qui n'a pas rendu la main n'arrête plus un service lancé entre-temps ; les gardes de la bascule ont leurs essais) ; les mineurs restent. Rapport : [relecture-phase-4.md](relecture-phase-4.md) ; corrections : [phase-4.md](phase-4.md), 5.8. Puis six mineurs qui pouvaient coûter en production, corrigés de même (les webhooks gardés retirés en masse, la surveillance depuis le dégel, un lancement raté, une adresse mal encodée, le retour sur une base sans propriétaire) ; la relecture de cette ronde a trouvé un blocage du rejeu après une rotation du secret de Meta, corrigé avant le commit : [phase-4.md](phase-4.md), 5.9. Sur le banc, sous Linux : I1 confirmé (aucun tour en route acquitté après la mort de Litestream), et une perte sous charge que le SLI de l'écart ne voit pas (R44, question 19) : [phase-4.md](phase-4.md), 5.10.
- **29.11.2026, la fusion** (sur l'ordre de Julien) : la chaîne fusionnée dans `main`, dans l'ordre, chaque PR avec sa CI verte d'abord : 253 (`33a32a26`), 254 (`a75001b4`), 255 (`2a1b646a`), 256 (`c1cf8ef7`), 258 (`8cf8ff2d`). La 253 garde le commit d'origine de Thomas (`4bf5be6`, tête de sa PR 251), sur la décision de Julien : GitHub a marqué la PR 251 « fusionnée » de lui-même, au nom du compte `megga` qui fusionnait la 253. Les conflits avec le parrainage (PR 233, déjà dans `main`) sont résolus dans les PR 255 et 256 ; la 256 y décide que les e-mails du parrainage partent même sans recopie confirmée (à relire dans la relecture générale). Rien n'est encore déployé : le prochain « Fusionne et déploie » emporte les phases 1 à 4 et la PR 233 (le parrainage) ; la PR 223 (Alix) était déjà en production depuis le 26.11.2026 (ci-dessous).
- **29.11.2026, les seaux** (sur l'accord de Julien) : les quatre seaux de production créés, leurs quatre verrous et leurs six règles de cycle de vie posés, comme au déroulé 1, puis relus ; R2 a accepté la juridiction `us` (seaux en ENAM). Compte rendu : [phase-3.md](phase-3.md), 6.
- **29.11.2026, avant le déploiement** (sur l'accord de Julien) : aucune cellule ne partage sa base Neon ; la paire des sauvegardes tirée, la clé publique et `CLIENT_EXERCICES` dans la PR 266 ; l'annonce de ce que le déploiement fera à Four Seasons Properties et `megga-estates`, corrigée après une relecture, puis confirmée par Julien ([phase-4.md](phase-4.md), 5.7).
- **29.11.2026, le déploiement** (sur l'ordre exprès de Julien, qui a remis la relecture générale à la toute fin) : `main` à `790b1a05`, la porte `faa20433` dès 19 h 45 UTC, une image pour les trois applications de conteneurs, la migration 0005 de l'annuaire. La production tournait sur `e9268f76` (la PR 223), déployée le 26.11.2026 hors du flux, et non sur `f804e087`. Le déploiement de l'image a remplacé les conteneurs actifs, nos applications étant en politique d'ordonnancement `default` (R45, question 20) ; les deux cellules ont repris sur la nouvelle image en une à deux minutes, sans alerte, et le nouveau noyau a migré leurs bases Neon. Compte rendu : [phase-4.md](phase-4.md), 5.12.
- **29.11.2026, R45 sur le banc, et R46** (sur l'accord de Julien) : trois essais sous écriture. Aux essais 1 et 3, une image déployée : au 1, le conteneur remplacé ; au 3, laissé en place jusqu'à l'arrêt doux. L'essai 2, prévu en politique `durable_object`, refusée par Wrangler avec notre configuration, a mesuré l'arrêt doux à la place. Aucun tour acquitté perdu là où le compte a pu se faire (par personne). L'essai a trouvé R46 (un objet joint par `idFromString` n'a pas de nom) : corrigé, vérifié sur le banc, pas encore en production. Compte rendu : [phase-4.md](phase-4.md), 5.13.
- **30.11.2026, les relectures de la PR 269** (demandées par Julien, corrections sur son accord). Compte rendu : [phase-4.md](phase-4.md), 5.14.
  - Quatre rondes de relecture indépendante : le code et les documents ; les corrections ; la PR entière avant sa fusion ; son dernier commit.
  - Le code : le nom exigé avant tout effet (`nomConnu`) ; chaque usage du nom, chaque garde et les deux points d'entrée ont leur essai (vingt-sept essais ; 50 mutations sur 54 rattrapées, les quatre autres sans effet qu'un essai puisse voir) ; une panne du stockage à l'écriture du nom ne coûte plus rien à un appel nommé.
  - Le scénario du banc : le compte tour par tour, les relevés ratés du banc, l'arrêt doux, les coupures comptées en secondes, la sortie et le gel toujours faits, l'adresse.
  - Les documents : un réglage seul, le type d'instance, le délai de grâce, la juridiction de `durable_object`, la durée des coupures ; et des passages démentis par R45 (R17, la section 5.11, [deploiement.md](../deploiement.md), les phases 1 et 4, un déroulé).
  - Trouvé en revérifiant : le déploiement du Worker seul (`--containers-rollout=none`), que le flux `déployer` n'offre pas. Or ce flux change très probablement l'image à chaque passage : chacun de ses déploiements couperait chaque cellule (question 20).
- **30.11.2026, la fusion de la PR 269 et le choix du déploiement** (sur l'ordre de Julien) : la PR 269 fusionnée dans `main` (`a838aabb`), sa CI verte d'abord ; rien de déployé. Le flux `déployer` demande désormais « garder » (le Worker seul) ou « remplacer » (une nouvelle image) : question 20, [deploiement.md](../deploiement.md).
- **30.11.2026, le déploiement de la correction de R46** (sur l'ordre exprès de Julien, après l'annonce pour Four Seasons Properties) : `main` à `eba868e2`, le Worker seul (« garder »), la porte étiquetée `eba868e284bf` dès 9 h 20 UTC ; aucune image construite, aucun conteneur touché, aucune coupure ; des relevés neufs et dix minutes d'écoute sans erreur. Compte rendu : [phase-4.md](phase-4.md), 5.15.
- **29 et 30.11.2026, phase 5** (l'atelier, en local ; PR 276) : la résolution `f8e02bde` relue (les e-mails du parrainage partaient avant la recopie confirmée) ; l'import qui crée les tables de l'atelier, son propriétaire « megga », le registre des événements de Stripe, le garde du statut, les e-mails après la recopie, le rattrapage au démarrage ; dans la porte, l'atelier avec les outils des cellules (empruntés, pour ne pas croiser la correction de R46), son alarme et ses routes ; le déroulé 12 ; les ADR-019 et 020. Chaque défaut rouge sur `f2755324` ; l'essai de bout en bout avec le vrai Litestream. Puis trois relectures indépendantes (Stripe et le parrainage ; la porte ; l'import et la migration) : aucun constat grave, cinq importants : quatre corrigés, chacun avec son essai rouge d'abord (un événement que l'atelier ne sait pas appliquer fermait la route de Stripe ; les e-mails du parrainage retirés avant d'être envoyés ; un redémarrage différé arrêtait un service de restauration ; une facture comptée deux fois chez Neon faisait refuser la copie sans dire où), le cinquième écrit (personne n'est prévenu d'une alerte de la base de l'atelier : R53, question 24) ; les mineurs corrigés ou écrits (R54, R55) ; une facture sous la version basil de l'API de Stripe, lue. Rien n'est déployé ; le banc et la migration attendent l'accord de Julien. Compte rendu : [phase-5.md](phase-5.md).
- **30.11.2026, la phase 5 fusionnée et déployée** (sur l'ordre exprès de Julien, après l'annonce pour Four Seasons Properties) : la PR 276 fusionnée dans `main` (`82f46b7f`), sa CI verte d'abord ; déployée en « remplacer », la porte étiquetée `82f46b7f79d0` dès 10 h 01 UTC, une nouvelle image pour les trois applications de conteneurs ; deux à trois minutes de coupure par cellule ; des relevés neufs sur la nouvelle image et dix minutes d'écoute sans erreur. La migration de l'atelier, pas avant le 03.12.2026 (R47). Compte rendu : [phase-5.md](phase-5.md), 5.10.
- **30.11.2026, avant la migration de l'atelier** (lu en lecture seule, puis décidé par Julien) : l'atelier sur Neon, sur la révision de la phase 5, sans alerte ; le point d'accès de Stripe reçoit les cinq genres, en version `2026-05-27.dahlia` ; la clé restreinte de l'atelier ne peut pas lire les événements (R49, vu en production). Décidé : le droit ajouté à la clé puis l'atelier relancé (question 23), le relais des alertes de l'atelier par la porte (question 24), pas d'index chez Neon, l'essai sur le banc les 1er et 2 décembre (question 21), la migration le jeudi 03.12.2026 vers 14 h UTC (question 22), R58 et R59 revus après la surveillance. Compte rendu : [phase-5.md](phase-5.md), 5.11.
- **30.11.2026, le relais des alertes de l'atelier** (question 24, décidée par Julien) : l'objet de l'atelier envoie lui-même à MEGGA les alertes de sa base, une fois par genre puis à leur levée, et l'alerte `injoignable` après 15 minutes sans réponse au déclencheur ; l'adresse posée par `PUT /admin/atelier/relais`, jamais rendue. La porte seule : un déploiement en « garder ». Compte rendu : [phase-5.md](phase-5.md), 5.12.
- **30.11.2026, l'essai de l'atelier sur le banc** (question 21, sur l'accord de Julien) : l'atelier du banc (la classe `Atelier` de la porte, l'image de production) sur une base fabriquée d'une branche Neon d'essai ; la migration en 47,0 s, 58,6 s de gel en tout, la restauration depuis un export en 15,4 s, le retour arrière en 47,1 s, chacun sans écart ; l'écriture faite sur l'option B revenue chez Neon. Compte rendu : [phase-5.md](phase-5.md), 5.13.
- **30.11.2026, la clé de Stripe corrigée** (question 23, sur l'ordre de Julien) : la clé restreinte de l'atelier reçoit le droit de lire les événements ; la version d'API du compte relevée (`2026-05-27.dahlia`) ; l'atelier relancé (une vingtaine de secondes), son rattrapage fait sur Neon contre le vrai Stripe. R49 levé. Compte rendu : [phase-5.md](phase-5.md), 5.14.
- **30.11.2026, la relecture de la PR 284** (le relais des alertes ; indépendante, chaque constat revérifié, corrigé sur l'accord de Julien) : un constat important (l'alerte `injoignable` poussée hors de la liste derrière dix alertes à acquitter), dix mineurs, cinq mutants qui passaient ; tout corrigé, essais compris. La seconde relecture des corrections : deux constats importants (la dernière alerte en cours d'un genre, comme `base_export`, poussée hors de la liste, pour les clients aussi ; un genre levé resté signalé pour toujours) et des mineurs, corrigés ; trente-sept mutants tués. La troisième relecture : aucun constat important ; ses mineurs corrigés (la règle de la borne de 30, une levée sortie de la liste dite levée, la pose comptée) ; la porte, 282 sur 282. Compte rendu : [phase-5.md](phase-5.md), 5.12.
- **14.12.2026, le retrait de Neon dans le code** (phase 7, sur la décision de Julien) : la migration depuis Neon et le retour vers Neon retirés de la porte, de la console et du noyau ; une adresse de base refusée pour une cellule, `CONSOLE_BASE_URL` refusée par la console ; l'adresse Neon effacée du stockage de chaque objet à son démarrage. Le retour arrière vers Neon n'existe plus (6.6).
