# Phase 6 : la console, le plan

Préparé le 30.11.2026, après le passage de l'atelier, de `megga-estates` et de Four Seasons Properties à l'option B. C'est le plan écrit avant toute construction : rien n'y était construit ni déployé, et Neon n'a été lu qu'ensuite, sur l'accord de Julien (2.2 bis).

**Ce qui a suivi.** Les huit lots sont dans `main` : le lot 1 (PR 293), 2 (PR 299), 3 (PR 301), 4 (PR 315), 5 (PR 295), 6 (PR 296), 7 (PR 320) et 8 (PR 334). Leurs comptes rendus, [phase-6-lot-1.md](phase-6-lot-1.md) à [phase-6-lot-8.md](phase-6-lot-8.md), disent ce qui a été construit, mesuré et décidé depuis ; la bascule suit le déroulé 13 ([deroules.md](deroules.md)). La console a basculé le 02.12.2026 à 15 h 26 UTC, sans écart sur les 46 lignes copiées, selon le déroulé 13. Ce plan n'est pas tenu à jour : ses sections gardent l'état du 30.11.2026.

Le plan d'ensemble fait foi : [README.md](README.md) (5, 6.5, 6.6, ADR-004, 008, 012, 013, 015, 017, 019, 020, question 4). Les règles de travail : [prompt.md](prompt.md).

Chaque fait porte sa source :
- **lu** : dans le code, avec le fichier et la branche ;
- **mesuré** : avec la commande, le lieu et la date ;
- **estimé** : un calcul ou une analogie, à confirmer ;
- **à vérifier** : une question ouverte, avec l'essai qui la tranche.

## 1. Où vit la vraie console

**Lu le 30.11.2026** (`git fetch`, `gh pr list`, `gh run list`) :

| Branche | Tête | Par rapport à `main` | Rôle |
|---|---|---|---|
| `main` | `5b659177` (fusion de la PR 288, 30.11.2026) | | porte les phases 1 à 5 de la base ; la console y est en retard |
| `megga/console-connecter-bleu` | `f56aaed2` (PR 259, 29.11.2026) | 0 commit hors de `main` | **entièrement fusionnée dans `main`** ; le plan (6.5) la citait, elle ne compte plus |
| `megga/console-vitesse` | `930c920b` (PR 287, lot 6, 30.11.2026) | 73 commits hors de `main` ; 475 commits de `main` absents | **la console en production** |

**Pourquoi `console-vitesse` est en production (lu)** : le flux `.github/workflows/deployer-console.yml` ne part qu'à la main, avec « Fusionne et déploie », et seulement si `github.ref == 'refs/heads/megga/console-vitesse'`. Ses derniers déploiements, tous réussis, viennent de cette branche ; le dernier : `930c920b`, le 30.11.2026 à 15 h 57 UTC (la PR 287, fusionnée et déployée pendant ce relevé). Il lance `npx wrangler deploy --containers-rollout immediate` depuis `console/hebergement` : le Worker `megga-console`, sur `console.megga.ai` (l'équipe de MEGGA) et `app.megga.ai` (l'espace client et les clones).

**Les PR ouvertes qui touchent `console/` (lu)** :

| PR | Auteur | Base | Tête | Objet |
|---|---|---|---|---|
| 271 | `megga` | `megga/console-vitesse` | `megga/lot4-contact-support` | support@megga.ai comme contact (lot 4) |
| 74 | `megga` | `claude/compte-admin` | `megga/console-vitesse` | ancienne, la branche de production comme tête |
| 73 | `megga` | `main` | `megga/echanges-entre-agents` | ancienne, 23 fichiers de `console/` |

La branche bouge vite : la PR 287 (l'accueil conversationnel retiré, 100 fichiers de `console/`) était ouverte au début de ce relevé et fusionnée à sa fin. Elle ne touche aucun des fichiers lus en section 2 (`git diff 7fe0d8fd 930c920b` sur l'hébergement, l'image, `donnees/`, `base.ts`, `auth.ts`, `preuve.ts`, `admin/tables.ts`, `scripts/` : vide) et ne crée aucune table.

Thomas (`tombuilds1`) n'a **aucune PR ouverte qui touche `console/`** ; ses PR ouvertes (35 à 257) visent `main` ou les lots 9 et 10. **L'objection de Thomas (question 4)** : la première version de ce plan la disait écrite nulle part. C'était faux : je cherchais le mot « objection », Thomas a écrit « réserve ». Elle est retrouvée et lue en section 14.

**Conséquence** : la phase 6 se construit sur le code de `console-vitesse`, mais les outils dont elle a besoin (la réserve, le bail, la migration) ne sont que dans `main`. Les deux branches doivent se rejoindre avant le premier lot (section 9, décision D1).

## 2. Ce que fait la console aujourd'hui (lu sur `console-vitesse`, `7fe0d8fd`, inchangé à `930c920b`)

### 2.1 L'hébergement

- `console/hebergement/wrangler.jsonc` : un Worker `megga-console`, une classe `ConsoleConteneur` (objet à stockage SQLite), un conteneur `basic` (1/4 de vCPU, 1 Gio), `max_instances: 1`, juridiction `eu`. Un seul objet, nommé « console ».
- `console/hebergement/src/index.js` : l'objet démarre le conteneur au premier appel, attend `/api/sante` (60 s au plus, une page d'attente en 503 sinon), puis transmet. Le sommeil vient de la plateforme : `setInactivityTimeout(15 minutes)`, rafraîchi à chaque requête. **Aucun arrêt doux** : la plateforme arrête le conteneur à sa façon.
- Les secrets remis au conteneur par son environnement : `BETTER_AUTH_SECRET` et `CONSOLE_BASE_URL` (exigés : sans l'adresse Neon, la console refuse de démarrer, pour ne jamais écrire dans un SQLite perdu au sommeil), puis les jetons de l'atelier, du clone et des fournisseurs d'identité.
- Une interception existe déjà : `courriel.interne`, vers l'entrée `CourrielSortant` (Email Service). Le modèle des interceptions est donc déjà en place dans ce Worker.
- `console/Dockerfile` : Node 24 (image épinglée par empreinte), Next.js en sortie autonome, `CMD ["node", "server.js"]`, utilisateur `node`. Le seul dossier inscriptible est `/console/.donnees`.

### 2.2 L'accès à la base

- `console/src/lib/donnees/base.ts` : une interface unique, `Base`, avec deux moteurs. **Postgres si `CONSOLE_BASE_URL` est posée** (la production), sinon SQLite au chemin `CONSOLE_BASE` ou `.donnees/console.sqlite`. Le SQL s'écrit une fois, avec des « ? ».
- **Le chemin SQLite existe déjà** (`donnees/sqlite.ts`, `node:sqlite`) : une seule connexion, toutes les opérations en file, les transactions en `BEGIN IMMEDIATE`. Réglages actuels : `journal_mode=WAL` et `foreign_keys=ON` seulement. **Manquent pour l'option B** : `busy_timeout`, `synchronous=NORMAL`, `secure_delete=ON`, et `wal_autocheckpoint=0` sous Litestream (5.5 du plan).
- `donnees/postgres.ts` : `pg`, un Pool de 5 connexions, et **le verrou consultatif** `pg_advisory_xact_lock(4247)` dans chaque transaction, pour qu'elles passent l'une après l'autre comme sous SQLite. Sous l'option B, il disparaît avec le chemin Postgres de production : la file de `sqlite.ts` fait déjà ce travail.
- **Les identités** : une seule colonne, `admin_journal.id`, en `BIGINT GENERATED ALWAYS AS IDENTITY` sous Postgres et `INTEGER PRIMARY KEY AUTOINCREMENT` sous SQLite (`admin/tables.ts`, ligne 45). Le schéma est déjà bi-moteur. Pour la migration : SQLite garde la valeur copiée telle quelle ; au **retour arrière**, Postgres refuse une valeur explicite dans une colonne `GENERATED ALWAYS` sans `OVERRIDING SYSTEM VALUE`, puis l'identité doit repartir au-dessus du maximum (`ALTER TABLE … ALTER COLUMN id RESTART WITH …`). L'import du noyau ne connaît pas ce cas : il est à écrire (lot 6).
- **Les tables** : 19 tables de la console (`agent`, `admin_*`, `clone_*`, `compte_*`, `usage_agent`), plus celles de Better Auth, créées par `getMigrations` au démarrage (`user`, `session`, `account`, `verification`, `twoFactor`, `passkey`), environ 25 en tout. **Lu dans Better Auth 1.7.25** (`better-auth/dist/db/get-migration.mjs`, `@better-auth/core/dist/db/adapter/factory.mjs`) : ses types changent avec le moteur. Une date est un `timestamptz` sous Postgres et, sous SQLite, le texte de `toISOString()` (UTC, à la milliseconde, avec « Z ») ; un booléen est un `boolean` sous Postgres et 0 ou 1 sous SQLite ; un JSON est un `jsonb` sous Postgres et du texte sous SQLite. La copie doit écrire exactement ces formes, sinon Better Auth relit mal une session ou un facteur ; les empreintes normalisent les deux côtés à l'identique (lot 6, premier essai).
- **Les photos en base64** : `compte_photo.donnees` garde la photo de profil d'un compte en base64, 200 Ko décodés au plus. Les avatars des clones partent à la porte du clone, pas dans cette base (`api/clone/premiers-pas`). **Mesuré** (2.2 bis) : une photo, 0,08 Mo. Proposition : **garder les photos dans la base** pour la phase 6 (une petite base se restaure vite ; les sortir dans R2 ferait un second magasin, contraire au principe 9 du prompt) et les sortir seulement si la mesure le demande.
- **Un second écrivain** : `npm run admin:inviter`, la commande qui crée l'invitation d'un superadmin, ouvre la base par `CONSOLE_BASE_URL` depuis le poste de qui la lance (`scripts/admin-inviter.ts`). Sous l'option B, la base est dans le conteneur : cette commande ne peut plus l'atteindre, et ne doit pas pouvoir écrire ailleurs. Elle devient une route d'administration du Worker (lot 3).

### 2.2 bis La base Neon, mesurée

**Mesuré le 30.11.2026 vers 17 h UTC**, sur l'accord de Julien (« Oui, mesure »), depuis son Mac, l'adresse collée par lui en saisie masquée : une session `default_transaction_read_only`, le catalogue seul (aucune ligne lue, rien d'écrit). L'outil : un script de la session, hors du dépôt (`psycopg`, `pg_stat_user_tables`, `information_schema`). Le résultat : [mesures/console-neon-2026-11-30.json](mesures/console-neon-2026-11-30.json).

| Fait | Valeur |
|---|---|
| Projet Neon | `megga-console`, à part du projet des clients ; une seule branche, `main` ; base `neondb` ; Postgres 18.7 |
| Taille de la base | **9,04 Mo**, dont 0,94 Mo pour les tables et leurs index (le reste : le catalogue) |
| Tables | **25**, toutes dans `public` : les 19 de la console et les 6 de Better Auth, aucune autre |
| Lignes (estimées par les statistiques) | **44** ; 4 comptes, 3 sessions, 1 photo (0,08 Mo), 7 lignes au journal |
| Colonnes | 119 `text`, 17 `timestamptz`, 12 `integer`, 6 `boolean`, 1 `bigint` ; **aucun `jsonb`** |
| Identités et séquences | une seule : `admin_journal.id`, `GENERATED ALWAYS` |
| Lecture seule par défaut de la base | non (rien n'est posé : l'état attendu avant une bascule) |
| Autres sessions du rôle | 0 à l'instant de la mesure (la console sans visite) |
| Hôte de l'adresse collée | direct, pas le regroupement |

Ce que cela tranche :
- **Une très petite base** : la copie, les empreintes et la restauration se comptent en secondes (estimé, d'après l'atelier : 9,03 Mo, 46 lignes, 65,1 s de migration et 104,3 s de gel).
- **Les photos restent dans la base** : une photo, 0,08 Mo. Les sortir dans R2 n'a aucune raison aujourd'hui.
- **Le schéma est celui du code** : 25 tables attendues, 25 trouvées ; pas de `jsonb`, donc deux formes seulement à normaliser (les dates et les booléens).
- **Reste à vérifier** : l'adresse collée est celle que Neon donne aujourd'hui, directe. Celle que porte le secret `CONSOLE_BASE_URL` du Worker, posée il y a 11 jours, ne se relit pas : si elle passe par le regroupement, la lecture seule de l'ADR-018 ne la tient pas (R38). La parade : reposer l'adresse directe dans l'objet au moment de D9.

### 2.3 Les écritures de sécurité (lu dans `src/lib/auth.ts`, `preuve.ts`, `clone-code.ts`, `admin/membres.ts`)

Better Auth avec la double authentification (`twoFactor`), les clés d'accès (`passkey`), l'administration (`admin`), Google, Microsoft et Apple. La console ajoute :
- les **preuves de 10 minutes** (`preuveLe`, `forteLe`, gardées dans la session) avant tout geste sur les facteurs ;
- le **code reçu par e-mail** pour un membre de l'équipe entré par son mot de passe seul (`codeAttendu` dans la session) ;
- la **révocation des sessions de la porte du clone** après `/change-password`, `/two-factor/disable`, `/passkey/delete-passkey`, `/revoke-session(s)`, `/revoke-other-sessions` (`CHEMINS_REVOCATION`) ;
- les **codes d'inscription d'un clone** (`clone_code`), les **rôles de l'équipe** (`admin_membre`), les **invitations** (`admin_invitation`), le **journal** (`admin_journal`), la **suppression d'un compte** (`clone_depart`, `effacerCompte`).

Ce qu'une perte ferait (une écriture acquittée puis perdue par une panne, la recopie ayant une seconde de retard) :

| Écriture | Si elle est perdue | Gravité |
|---|---|---|
| Session révoquée, déconnexion des autres appareils | la session volée revit | **forte** |
| Mot de passe changé | l'ancien mot de passe redevient valable | **forte** |
| Clé d'accès supprimée, double authentification retirée ou posée | une clé retirée revit ; un facteur posé disparaît | **forte** |
| Rôle d'un membre retiré, invitation retirée, compte supprimé | un accès retiré revit ; une personne effacée revient | **forte** |
| Session créée, preuve de 10 minutes, code d'e-mail validé | la personne se reconnecte ou se prouve de nouveau | faible |
| Journal, usage, dernière connexion, photo, réglages | une ligne manque | faible |

### 2.4 Ce qu'elle lit de l'atelier

Rien dans la base : `src/lib/admin/atelier.ts` appelle l'atelier par HTTP (`ATELIER_URL`, `ATELIER_JETON`), avec 20 s de mémoire. Le passage de l'atelier à l'option B n'a rien changé pour la console, sauf pendant son gel (des erreurs 503, déjà prévues). Aucune dépendance de base entre les deux : la console migre seule.

**Qui dépend d'elle (lu dans `main`)** : la porte du clone. La console (`app.megga.ai`) est seule à faire naître un titulaire et à lui ouvrir une session (`clone/src/env.ts`), et Google y ramène le titulaire (`clone/relais/src/index.ts`). Pendant un gel de la console, aucun titulaire ne peut se connecter ni lier Gmail ; un retour de Google tombé pendant le gel est perdu, la personne recommence.

## 3. Ce qui se réemploie, ce qui se réécrit

### 3.1 La porte (lu dans `main`)

Les outils des cellules vivent dans `porte/src` : `reserve.js` (733 lignes, la réserve S3 de Litestream), `exports.js` (275, l'entrée des exports), `recopie.js` (909, l'état : incarnation, bail, lignée, témoin, migration), `arret.js` (l'arrêt doux), `effacements.js`, et dans `agent.js` la classe `Conteneur` (le gel, le bail, le démarrage avec la recopie, les versions, les alertes) et les outils de `AgentClient` que l'atelier emprunte (`OUTILS_DE_LA_BASE`, ADR-020).

Trois obstacles **lus** :
1. `Conteneur` n'est pas exportée, et `OUTILS_DE_LA_BASE` est interne à `agent.js`.
2. `objetDe()` (`reserve.js`, ligne 691) tient une table fermée des familles : `clients/eu`, `clients/us`, `atelier/eu`. La famille `console` est connue de `recopie.js` (`FAMILLES`), mais n'a pas d'entrée dans cette table.
3. Les outils supposent le conteneur du noyau : le port 8080 et les chemins `/sante`, `/interne/vider` et `/interne/exporter` sont des constantes de `agent.js` (lignes 19, 565, 679, 824, 1191), appelés avec le jeton interne `x-megga-interne`. La console écoute sur 3000 et répond sur `/api/sante`.
4. La migration et le retour lisent l'adresse Neon dans le stockage de l'objet, sous `DATABASE_URL` puis `DATABASE_URL_NEON` (`agent.js`, lignes 910 à 1025), et la déplacent à la bascule. L'adresse de la console est un secret du Worker, `CONSOLE_BASE_URL`.

L'incarnation, elle, ne pose pas de problème : `incarnationAnnuaire()` et `inscrireIncarnation()` sont déjà des crochets vides dans `Conteneur`, que l'atelier emploie sans annuaire (corrigé à la relecture : la première version de ce plan y voyait un obstacle).

**Proposition (lot 1)** : un changement de la porte sans effet sur elle. Exporter `Conteneur` et la liste des outils ; une entrée `console/eu` dans `objetDe`, vers une liaison `CONSOLE` ; le port et le chemin de la santé lus sur la classe (deux champs statiques, les valeurs d'aujourd'hui par défaut). La console, de son côté, se plie au reste : elle sert `/interne/vider` et `/interne/exporter` avec le jeton interne, et son adresse Neon passe dans le stockage de son objet (Julien la pose en masqué par une route, comme pour un client), le secret du Worker retiré en phase 7. Le Worker de la console **importe ces modules depuis `porte/src`** (wrangler les met dans son paquet). La porte n'a pas besoin d'être redéployée : son comportement ne change pas, ses essais le prouvent. La forme propre, un module `porte/src/cellule.js` partagé (l'alternative notée par l'ADR-020), peut venir avec ce lot ou plus tard.

Écarté : recopier les modules dans `console/hebergement` (deux copies d'un code de sûreté, qui divergeraient) ; mettre l'objet de la console dans le Worker `megga-agents` (chaque déploiement de la console toucherait celui qui sert tous les clients, et le plan veut son propre Worker).

### 3.2 Ce qui se réécrit dans `console/hebergement`

- `ConsoleConteneur` hérite de `Conteneur` et emprunte les outils, comme l'atelier : famille `console`, identifiant `console`, juridiction `eu`, avec les interceptions `r2.megga.internal` et `exports.megga.internal` à côté de `courriel.interne`.
- `wrangler.jsonc` : les liaisons `RECOPIES_EU` et `EXPORTS_EU` (les seaux existants, créés le 29.11.2026 ; la recopie de la console sous `console/console/<incarnation>/<lignée>/`), une alarme, les exports de `Reserve` et `Exports`.
- **Le sommeil** : la porte emploie le même `setInactivityTimeout(15 minutes)` que la console (`agent.js`, lignes 20 et 565), mais **aucune cellule de l'option B ne dort en pratique** : un client est tenu éveillé par son alarme toutes les 4 minutes (`VEILLE_MS`), et l'atelier par le déclencheur de la porte toutes les 5 minutes (`porte/wrangler.jsonc`, `crons`). L'arrêt par inactivité sous Litestream (ce que la plateforme envoie, le délai qu'elle laisse à la dernière recopie) **n'a donc jamais été mesuré**, ni sur le banc ni en production. Si la console dort (D5), ce régime est à mesurer d'abord, ou à remplacer par l'arrêt doux mené par l'alarme. Si elle ne dort pas (recommandé), elle prend la veille des clients, sans rien inventer.
- **Le gel** : la page d'attente en 503 pour tous, `app.megga.ai` compris (le gel de `Conteneur` répond en JSON ; la console garde sa page).
- **Les chemins internes fermés au public** : ce Worker transmet tout au conteneur. `/interne/*` et la santé de l'amorce doivent être refusés quand ils viennent d'Internet, en plus du jeton interne.
- **Les routes d'administration** (nouvelles : ce Worker n'en a pas) : `…/base` (l'état), `geler`, `degeler`, `migrer`, `revenir`, `restaurer`, `exporter`, `exports`, et l'invitation d'un superadmin, que la commande `admin:inviter` appelle désormais (la commande est gardée, 14.4). Un jeton d'administration à part, posé par Julien.
- **L'environnement** : `CONSOLE_BASE_URL` n'est plus remise au service normal une fois la console basculée (comme `DATABASE_URL_NEON`, 5.6) ; seul le service « migration » la reçoit. `SECRETS_REQUIS` change : l'adresse Neon cesse d'être exigée, et la console refuse de démarrer sur SQLite sans `MEGGA_RECOPIE=1` posé par l'objet (la garde d'aujourd'hui, transposée : jamais un SQLite perdu au sommeil).
- `deployer-console.yml` : le choix « garder » ou « remplacer » à chaque déploiement, comme le flux de la porte (question 20, R45), au lieu de `--containers-rollout immediate` toujours.

### 3.3 L'amorce et Litestream dans `console/Dockerfile`

- **Litestream 0.5.18**, ajouté à la construction avec la même empreinte que le noyau (`ADD --checksum=sha256:d3687b9f…`), jamais téléchargé au démarrage. `/data` appartient à `node`.
- **L'amorce en Node, pas en shell** (recommandé). Elle doit faire ce que fait `noyau/amorce.py` (736 lignes) : `GET /_etat` à la réserve et la remise unique du secret ; l'effacement de `/data/base.db*` ; la restauration jugée contre le témoin ; la configuration passée à Litestream par un tube (`-config /dev/fd/3`, `-no-expand-env`) ; `litestream replicate -exec "node server.js"` ; un seul SIGTERM relayé ; la vérification du bail toutes les 10 s ; un `/sante` à 503 avec la raison pendant la restauration ou après un refus ; les services « migration » et « restauration ». Le shell ne sait ni lire du JSON proprement, ni tenir un tube et un relais de signal sans fautes ; Node est déjà dans l'image, et `node:http` parle à la socket de contrôle de Litestream (`socketPath`). Estimé : 400 à 600 lignes, avec leurs essais.
- Écarté : mettre Python dans l'image pour réemployer `amorce.py` tel quel. L'image grossirait d'environ 50 Mo (estimé), et deux langages serviraient un même conteneur. À reconsidérer si l'amorce Node coûte plus que prévu.
- **Les réglages de SQLite** dans `donnees/sqlite.ts` : `busy_timeout=5000`, `synchronous=NORMAL`, `secure_delete=ON`, et `wal_autocheckpoint=0` sous Litestream. Sans `busy_timeout`, un point de contrôle de Litestream, qui prend un instant le verrou d'écriture, ferait échouer net un `BEGIN IMMEDIATE` de la console (`SQLITE_BUSY`) : ce défaut n'existe pas aujourd'hui, il naîtrait avec Litestream.
- **La barrière des noms `.internal`** (ADR-008, barrière 1) : la console ne fait tourner ni agent ni outil tiers, le risque est plus faible que dans le noyau. Les barrières 2 à 4 (le secret par bail, le tube, les bornes de la réserve) suffisent ; la barrière 1 s'ajoute si elle coûte peu (un `fetch` qui refuse ces noms).

## 4. La migration de sa base

**Recommandé : un outil propre à la console, en Node, qui suit le même protocole que l'ADR-017.** Le service « migration » du noyau est en Python et ne connaît que les tables `megga_*` et `agno_*` ; la console a `pg` et `node:sqlite` sous la main, et son propre schéma.

- **Le protocole, inchangé** : le gel posé par une personne ; la base Neon mise en lecture seule (ADR-018), que Julien fait ou ordonne. **`scripts/droits_neon.py` ne sert pas tel quel** (lu) : il lit l'adresse dans `.env.local`, où celle de la console n'est pas, et il juge le propriétaire par les tables du noyau, que la console n'a pas. Il lui faut un mode pour la console : l'adresse tapée en masqué, et une garde propre (la base porte bien les tables de Better Auth et `admin_semis`) ; la copie dans une base SQLite vide, sous Litestream, dans une lignée jamais écrite, confirmée par la socket de contrôle ; puis un second démarrage, une **vraie restauration** depuis R2 vérifiée contre le témoin, et la comparaison. L'objet ne bascule qu'avec deux comptes rendus sans écart. La cellule reste gelée à la fin ; une personne lève le gel.
- **Les mêmes empreintes** : par table, le nombre de lignes et un SHA-256 des lignes triées par clé primaire, valeurs normalisées. Les règles de normalisation sont celles de `stockage.empreintes`, **plus deux** : un horodatage de Better Auth (un objet `Date` sous Postgres, un texte ou un nombre sous SQLite) en texte ISO UTC à la milliseconde ; un booléen en 0 ou 1. Et 100 lignes tirées au hasard par table, comparées en entier.
- **Le schéma** : la base SQLite naît du code de la console (`pret()` : les migrations de Better Auth, puis `preparer`), jamais d'une copie du schéma de Neon. Une colonne présente d'un côté et absente de l'autre fait refuser la copie.
- **L'hôte direct** : la lecture seule ne tient pas par le regroupement de Neon (un hôte en « -pooler », R38). À vérifier à la mesure (D4) : `CONSOLE_BASE_URL` vise-t-elle l'hôte direct ?
- **La liste des tables** : explicite, lue au début de la copie dans le schéma de la console et dans les migrations de Better Auth ; une table présente chez Neon et absente de la liste fait refuser la copie (rien ne reste derrière sans le dire).
- **Le retour arrière**, sur la même route que les clients : la lignée courante restaurée et vérifiée, la base Neon rendue inscriptible, les tables vidées et remplies dans une seule transaction, `OVERRIDING SYSTEM VALUE` pour `admin_journal.id` puis l'identité remise au-dessus du maximum, les empreintes et 100 lignes comparées.
- **Le registre d'effacements** : la console supprime des comptes. **Décidé le 30.11.2026** (section 9, D6) : sans registre, une restauration à un instant antérieur ferait revenir un compte supprimé. Retenu : le registre de la porte, déjà dans `Conteneur`, rempli par la suppression d'un compte, rejoué par l'amorce comme pour un client.
- Écarté : étendre le service Python du noyau aux tables de la console (Python dans l'image de la console, ou un second type de conteneur dans le Worker de la console) ; copier la base depuis un poste (il faudrait une clé de R2 hors de la réserve, interdit par le principe 6).

## 5. Le réveil et son coût

- **Aujourd'hui (lu)** : un réveil démarre le conteneur, puis Next.js ; le premier visiteur attend `/api/sante` ou voit la page d'attente. **Non mesuré** : la durée de ce réveil.
- **Sous l'option B** : chaque réveil tire un bail neuf, appelle `/_etat`, restaure la base depuis R2, lance Litestream, puis Next.js. **Mesuré sur le banc** pour le noyau : un démarrage complet, restauration comprise, de 9 à 11 s pour une petite base (phase-3.md, 3) ; une base de 40 Mio restaurée en 6,1 s (phase-1.md). **Estimé pour la console** : 3 à 8 s de plus qu'aujourd'hui, à mesurer sur le banc (lot 7).
- **Le coût caché** : `app.megga.ai` sert les clients et les titulaires de clones. Un réveil de 10 à 15 s à la connexion d'un client se verra. Trois choix (section 9, D5 ; **décidé le 30.11.2026 : le choix 2**) :
  1. garder le sommeil après 15 minutes (le plan aujourd'hui) ;
  2. **ne jamais endormir la console** (recommandé) : aucune restauration à chaque visite, la recopie toujours en marche, et surtout le même régime que les trois cellules déjà en production, au lieu d'un régime que personne n'a essayé (3.2). **Lu** : environ 7 dollars par mois pour une instance `basic` tenue éveillée (`agent.js`, ligne 90, le coût relevé pour un client) ;
  3. allonger le délai (par exemple 2 heures) : un compromis.

## 6. Les écritures de sécurité : deux options

**Option 1, confirmées par la recopie (recommandée).** Comme Stripe et l'effacement (ADR-015) : après l'écriture, avant la réponse, la console appelle `POST /sync` avec `wait` sur `/data/litestream.sock` et exige un TXID recopié au moins égal au TXID local (10 s au plus). Sinon, 503 : le geste n'est pas confirmé, la personne recommence.
- Où : un crochet `after` de Better Auth sur `CHEMINS_REVOCATION`, `/two-factor/enable`, `/passkey/verify-registration`, `/change-email` et la suppression d'un compte ; et dans la console, les fonctions qui retirent un rôle, une invitation, ou suppriment un compte.
- Ce qu'on ne confirme pas : la création d'une session, une preuve, un code validé, le journal (leur perte est bénigne, section 2.3). Ainsi une connexion ne paie pas l'aller et retour vers R2.
- Coût : **mesuré en local** 29 à 32 ms par confirmation (ADR-015, l'effacement) ; plus sur la plateforme, à mesurer. Un R2 indisponible fait refuser le geste de sécurité, pas la connexion.
- Défaut connu : le crochet `after` court quand Better Auth a déjà écrit. Une panne entre l'écriture et la confirmation rend une erreur à la personne alors que le geste peut être perdu ; elle recommence. Jamais l'inverse (un geste annoncé fait puis perdu).

**Option 2, gardées dans D1.** Les tables de sécurité (`session`, `account`, `twoFactor`, `passkey`, `admin_membre`) iraient dans D1, à travers une interception du Worker (le conteneur n'a pas de liaison D1).
- Pour : D1 acquitte après écriture durable, sans attendre la recopie ; Time Travel garde 30 jours.
- Contre, **lu** : Better Auth ne prend qu'un adaptateur, donc toute sa base irait dans D1 ; la console ouvre des transactions interactives (`BEGIN IMMEDIATE`, puis des `await`, `donnees/sqlite.ts`), que D1 ne sait pas tenir (seulement des lots fixés d'avance). Il faudrait réécrire ses transactions, ou perdre l'atomicité entre un compte et ses sessions. Et chaque requête ferait un aller et retour vers D1 (une connexion, un chargement de page). Deux magasins pour une seule console, deux sauvegardes, deux migrations.

**Décidé le 30.11.2026 : l'option 1.** Elle tient le RPO nul des écritures critiques (plan, 2.2) avec les outils déjà exercés, pour quelques dizaines de millisecondes sur des gestes rares. L'option 2 reste le recours de l'ADR-004 si la confirmation se montre trop lente sur la plateforme.

## 7. Les essais

1. **Les deux moteurs** : toute la suite de la console sur SQLite et sur Postgres (le flux `console.yml` le fait déjà), plus les réglages de SQLite et une écriture pendant un point de contrôle (`SQLITE_BUSY` jamais remonté).
2. **L'amorce** (`node --test`, le vrai binaire de Litestream, une réserve simulée) : témoin nul, témoin non nul, recopie vide ou tronquée refusée, réserve muette, secret déjà remis, SIGTERM relayé une fois, bail retiré qui arrête Next.js.
3. **La porte et l'hébergement** : les essais de la porte inchangés et verts après le lot 1 ; ceux de `console/hebergement` pour l'emprunt (chaque outil emprunté lit ce qui existe dans `ConsoleConteneur`), le sommeil par l'arrêt doux, une visite pendant l'arrêt, le gel.
4. **Les écritures de sécurité** : chaque chemin confirmé ; une panne brutale juste après l'acquittement ne perd rien ; une socket muette donne 503.
5. **La migration** : Neon simulé par un Postgres local (jamais Neon), un aller, une vraie restauration, un retour, empreintes identiques, puis une insertion dans `admin_journal` après le retour ; les types de Better Auth comparés sur les deux moteurs ; **une session ouverte sur Postgres reste valable après la copie, et une session révoquée reste refusée**, avec la double authentification et une clé d'accès posées avant.
6. **Le parcours de bout en bout** sur SQLite sous Litestream : inscription, connexion, double authentification, clé d'accès, révocation, invitation, puis un redémarrage et tout retrouvé.
7. **Le banc** (`megga-agents-banc`, sur l'accord de Julien) : une cellule « console » avec une base fabriquée ; le réveil chronométré ; la migration, une restauration depuis un export, le retour arrière ; un déploiement « remplacer » pendant une écriture de sécurité.

## 8. Le déroulé de bascule et de retour arrière

Sur le modèle du déroulé 12 (l'atelier, [deroules.md](deroules.md)), à écrire en déroulé 13 au lot 8.

1. **Préparer** : l'image de l'option B déployée en « remplacer » **avant** la bascule, sans rien changer encore (la console continue sur Neon, `MEGGA_RECOPIE` absent) ; les versions vérifiées ; la mesure de la base Neon en lecture seule faite (D4) ; la branche Neon `avant-cloudflare-console` créée par Julien, sans expiration.
2. **Annoncer** : la console et `app.megga.ai` sont indisponibles pendant le gel (estimé : 2 minutes, d'après l'atelier, 104,3 s). Les sessions ouvertes survivent (elles sont copiées).
3. **Geler**, puis retirer le droit d'écriture du rôle Neon de la console (ADR-018), par Julien ou sur son ordre.
4. **Migrer** (`…/console/base/migrer`) : la copie, puis la vérification après une vraie restauration ; rien ne bascule sans deux comptes rendus sans écart.
5. **Dégeler** après lecture du compte rendu ; vérifier `/api/sante`, une connexion de Julien avec double authentification, une page d'administration, une révocation confirmée.
6. **Surveiller** 24 heures (un export juste après le dégel, puis chaque heure ; l'écart de recopie ; les erreurs), puis 14 jours.
7. **Retour arrière**, sur incident pendant les 24 heures (couvert par l'accord de bascule) : geler ; `…/console/base/revenir` ; la console repart sur Neon avec `CONSOLE_BASE_URL` ; les écritures faites sur l'option B sont gardées.

## 9. Ce que Julien doit décider

- **D1. Les branches.** La console vit sur `console-vitesse` (73 commits hors de `main`) ; les outils de la base sont dans `main` (475 commits absents de `console-vitesse`). Proposition : fusionner `console-vitesse` dans `main` (la PR 271 d'abord, ou après), puis faire partir `deployer-console.yml` de `main`. Sans cela, la phase 6 ne peut pas se construire sans mêler les deux. **Décidé par Julien le 30.11.2026 : oui, vers `main`.** La fusion est préparée dans la PR 292 (`megga/console-vitesse-vers-main`) : cinq conflits réglés, tous entre le parrainage (PR 235) et les lots 4 à 6 ; un sixième que git n'avait pas vu (l'écran du parrainage importait un fichier déplacé par le lot 5) ; le flux accepte `main`. Essais locaux verts (827 essais). **Fusionnée le 30.11.2026 à 17 h 13 UTC** (`ea005c0d`), sur le « Oui, fusionne » de Julien, les 11 contrôles verts : `console-vitesse` n'a plus aucun commit hors de `main`. Aucun déploiement : la console en production est encore celle de `930c920b`. Deux suites : le parrainage arrive en production au prochain déploiement, et plus rien ne mène à `/clone/parrainage`.
- **D2. La réserve de Thomas** (question 4) : retrouvée (section 14). C'est une règle de territoire, pas une objection technique. Sa première condition est remplie. **Levée par Julien le 30.11.2026** (« Je la lève »), seul ; les garanties 2 à 6 de la section 14.4 restent des règles de la phase 6.
- **D3. Les écritures de sécurité** : la recopie confirmée (recommandée) ou D1. **Décidé par Julien le 30.11.2026 : la recopie confirmée** (l'option 1 de la section 6). D1 reste le recours de l'ADR-004 si la confirmation se montre trop lente sur la plateforme.
- **D4. La mesure de la base Neon de la console**, en lecture seule (taille, tables, lignes), sur ton accord, l'adresse tapée par toi en masqué. **Faite le 30.11.2026** (2.2 bis) : 9,04 Mo, 25 tables, 44 lignes ; les photos restent dans la base.
- **D5. Le sommeil** : garder 15 minutes, ne jamais endormir (recommandé), ou un délai plus long. **Décidé par Julien le 30.11.2026 : la console reste toujours allumée.** Elle prend la veille des clients (une alarme toutes les 4 minutes, qui relance le conteneur s'il s'est arrêté) ; une restauration n'a plus lieu qu'après un déploiement « remplacer », une panne ou un déplacement par la plateforme.
- **D6. Le registre d'effacements pour la console** : oui (recommandé), pour qu'une restauration ne fasse jamais revenir un compte supprimé. **Décidé par Julien le 30.11.2026 : oui**, le registre de la porte, rempli à la suppression d'un compte et rejoué par l'amorce après chaque restauration (lot 4).
- **D7. Le banc pour la phase 6** (essai 7), puis le créneau de bascule. Le banc a servi aux lots 7 et 8, sur l'accord de Julien ([phase-6-lot-7.md](phase-6-lot-7.md), [phase-6-lot-8.md](phase-6-lot-8.md)) ; le créneau reste à décider.
- **D8. Le lot 1 dans la porte** : un changement sans effet sur elle, non redéployé ; d'accord pour qu'il touche `porte/src` ? **Accordé par Julien le 30.11.2026** : le lot 1 peut toucher `porte/src`, la porte n'est pas redéployée. Ce n'est pas le « go » du lot : il le donne à part. **« Go pour le lot 1 » donné par Julien le 30.11.2026** : une session à part, partie de `main` (`ea005c0d`), qui finit par une PR vers `main`.
- **D9. L'adresse Neon de la console dans le stockage de son objet** (pour la migration et le retour, comme un client) : tu la poses en masqué, une fois, par une route d'administration. L'outil est construit au lot 3 (`scripts/secrets_console.sh`, [phase-6-lot-3.md](phase-6-lot-3.md)) ; au lot 8, l'adresse n'est pas encore posée ([phase-6-lot-8.md](phase-6-lot-8.md), 2.1).

**À voir avec Thomas** : son objection ; qui code la console pendant la phase 6 (les lots 2 à 4 touchent `console/src/lib/donnees`, `auth.ts` et l'hébergement, qu'il connaît) ; un gel des fonctions de la console pendant la bascule ; les branches en cours (`console-vitesse`, PR 271) ; la fin de la commande `admin:inviter`.

## 10. Les lots, dans l'ordre (estimé)

Les jours sont des jours de travail d'une session, essais compris, sans les attentes de décision. Les phases 4 et 5 ont pris moins que prévu, mais la console ajoute un second langage (Node) à des outils écrits pour Python : l'estimation reste large.

| Lot | Contenu | Estimé |
|---|---|---|
| 0 | Les décisions D1 à D9 ; les branches rejointes ; la mesure de Neon | Julien |
| 1 | La porte : `Conteneur` et les outils exportés, `console/eu` dans `objetDe`, le port et le chemin de la santé sur la classe ; essais de la porte verts ; aucun déploiement | 1 à 2 jours |
| 2 | L'image : Litestream épinglé, l'amorce en Node, les réglages de SQLite, `/api/sante` enrichi | 2 à 3 jours |
| 3 | L'hébergement : l'emprunt des outils, les interceptions, la veille des clients (D5), l'arrêt doux, le gel, les routes d'administration, l'invitation d'un superadmin, le flux « garder » ou « remplacer » | 2 à 3 jours |
| 4 | Les écritures de sécurité confirmées (D3), et le registre d'effacements (D6) | 1 à 2 jours |
| 5 | Les exports : chiffrement par enveloppe en Node, au format de l'ADR-013, lu par `python -m noyau.sauvegarde dechiffrer` ; la demande d'export de l'objet ; la restauration depuis un export | 2 à 3 jours |
| 6 | La migration et le retour arrière en Node : empreintes, liste des tables, types de Better Auth, identité de `admin_journal` ; le mode « console » de `droits_neon.py` | 3 à 4 jours |
| 7 | Les essais 1 à 6, puis le banc (essai 7), sur accord | 2 jours, plus le banc |
| 8 | Le déroulé 13 ; le déploiement de l'image en « remplacer » ; la bascule ; 24 heures, puis 14 jours | 1 jour, plus la surveillance |

**Total estimé** : 14 à 20 jours de travail, puis 14 jours de surveillance avant la phase 7. Chaque lot est une PR vers la branche de la console, relue avant la suivante ; rien n'est fusionné ni déployé sans « Fusionne et déploie ».

## 11. Les risques

| N° | Risque | Probabilité | Impact | Parade |
|---|---|---|---|---|
| R60 | Les deux branches de la console et de la base restent séparées, et celle de la console avance chaque jour (18 commits et un déploiement pendant ce relevé) : la phase 6 construite sur une branche que le flux ne déploie pas, ou sur un code déjà changé | forte | fort | D1 avant le lot 1 ; chaque lot relit les fichiers qu'il touche à la tête de la branche |
| R61 | `admin:inviter` lancé après la bascule écrit dans une autre base (un SQLite local) ou dans Neon devenu en lecture seule | moyenne | moyen | la commande remplacée par une route (lot 3) ; elle refuse sans `CONSOLE_BASE` explicite |
| R62 | `SQLITE_BUSY` pendant un point de contrôle de Litestream : un geste de sécurité échoue | moyenne sans parade | moyen | `busy_timeout` (lot 2), essai 1 |
| R63 | Le réveil de 10 à 15 s se voit sur `app.megga.ai` | faible depuis D5 (après un déploiement « remplacer » ou une panne seulement) | moyen | D5, décidé : toujours allumée ; les déploiements « remplacer » aux heures creuses |
| R64 | Le sommeil par inactivité sous Litestream n'a jamais été essayé (aucune cellule de l'option B ne dort) : une dernière recopie coupée, ou un réveil qui refuse | levé par D5 | moyen | D5, décidé : la console ne dort pas ; `setInactivityTimeout` reste un filet, repoussé par la veille |
| R65 | Un déploiement de la console en `immediate` remplace le conteneur pendant une écriture (R45 pour la console) | certaine aujourd'hui | moyen | le choix « garder » ou « remplacer » (lot 3) ; les écritures critiques confirmées |
| R66 | Les types de Better Auth diffèrent entre les moteurs (lu, 2.2) : une date copiée sous une autre forme que `toISOString()` et les sessions ne se relisent plus | moyenne | fort | la copie écrit les formes de Better Auth ; l'essai de la session qui survit (essai 5), avant tout banc |
| R67 | L'amorce en Node diverge de celle du noyau (un refus oublié) | moyenne | fort | les essais de l'amorce rejouent ceux de `tests/test_amorce.py`, cas par cas ; une relecture indépendante |
| R68 | Un import de `porte/src` dans la console casse quand la porte change | moyenne | moyen | les essais de l'hébergement dans le flux de la porte aussi ; plus tard, `cellule.js` partagé |
| R69 | Une restauration fait revenir un compte supprimé | moyenne sans registre | fort (RGPD) | D6, décidé : le registre d'effacements (lot 4), essayé par une restauration après une suppression |
| R70 | Une notification d'Apple (un compte supprimé, un accord retiré : `lireNotificationApple`) arrive pendant un gel et reçoit 503 ; si Apple ne la renvoie pas, une révocation est manquée | faible (Apple pas encore branché) | moyen | à vérifier dans la documentation d'Apple avant la bascule ; un gel court |
| R71 | La console adopte des chemins internes (`/interne/*`) que son Worker transmet aujourd'hui depuis Internet | certaine sans parade | fort | refus au bord du Worker et jeton interne (lot 3), essai dédié |
| R12 | Base Neon de la console supprimée avant sa migration | faible | fort | inchangé : phase 7 seulement après 30 jours |
| R18 | Écritures de sécurité de la console perdues dans une panne | faible | fort | D3, lot 4 |

## 12. Le mode de défaillance que j'aurais manqué (relecture)

Relu en cherchant ce qui casse sans bruit :
- **Le second écrivain caché** : `admin:inviter` (R61). Trouvé en cherchant tout ce qui lit `CONSOLE_BASE_URL` hors de l'image (`git grep`, sur `console-vitesse`). Les essais e2e et le flux `console.yml` aussi, mais contre un Postgres local : sans effet.
- **La garde inversée** : aujourd'hui, la console refuse SQLite pour ne pas perdre ses données au sommeil. La bascule doit garder cette garde (SQLite seulement sous `MEGGA_RECOPIE=1`), sinon une console mal configurée démarrerait sur une base vide et paraîtrait marcher.
- **Les sessions ouvertes** : elles sont copiées, donc personne n'est déconnecté par la bascule. Mais une révocation faite entre la copie et le gel n'existe pas : le gel précède la copie, rien ne s'écrit entre les deux.
- **Les deux adresses** : un gel coupe aussi `app.megga.ai`, donc les clients et les clones, pas seulement l'équipe, et la connexion des titulaires à la porte du clone (2.4). L'annonce doit le dire.
- **Le relevé déjà périmé** : la branche de production a reçu la PR 287 et un déploiement pendant que j'écrivais. Vérifié : rien de ce que j'ai lu n'a changé. Mais ce plan décrit une cible mouvante (R60).
- **Le coût caché de la confirmation** : elle ne couvre que ce qui est écrit avant elle. Un crochet `after` qui confirme puis écrit encore (le journal, la révocation des sessions de la porte du clone) laisse ces dernières lignes hors de la confirmation ; il faut confirmer en dernier.
- **La contradiction avec le plan** : le plan (6.5) proposait les photos dans R2 ; je recommande de les garder dans la base tant qu'aucune mesure ne l'exige (principe 9 du prompt). À trancher avec D4.
- **Trouvé ensuite** : la réserve de Thomas (section 14). Elle ne remet pas le plan en cause, mais elle change la façon de le mener (qui relit, quels fichiers, la commande `admin:inviter` gardée).

## 13. La relecture du 30.11.2026 (demandée par Julien)

Le plan relu ligne à ligne contre le code de la porte (`main`), celui de la console (`console-vitesse`) et Better Auth 1.7.25. Ce qui était faux ou manquait, corrigé ci-dessus :

1. **Faux** : l'annuaire comme obstacle à l'incarnation. `Conteneur` a déjà les crochets, l'atelier s'en sert (3.1).
2. **Manquait** : les outils empruntés supposent le port 8080, `/sante`, `/interne/vider`, `/interne/exporter` et une adresse Neon gardée dans le stockage de l'objet. Le lot 1 est plus gros que prévu (1 à 2 jours), et D9 s'ajoute (3.1, 9).
3. **Faux** : le sommeil présenté comme un défaut propre à la console. La porte fait pareil, mais aucune cellule ne dort : le régime du sommeil sous Litestream n'a jamais été essayé. Le coût de ne pas dormir est connu, environ 7 dollars par mois, pas 10 à 20 (3.2, 5, R64).
4. **Faux** : `droits_neon.py` employé tel quel. Il ne trouve ni l'adresse ni le propriétaire de la console (4).
5. **À vérifier devenu lu** : les types de Better Auth sous chaque moteur ; un essai de plus, la session qui survit à la copie (2.2, 7, R66).
6. **Manquait** : le schéma né du code et non de Neon ; l'hôte direct de Neon ; les chemins internes ouverts au public (R71) ; les notifications d'Apple pendant un gel (R70).

Ce que la relecture n'a pas pu trancher : la taille et l'adresse de la base Neon (D4), l'objection de Thomas (D2), le comportement de la plateforme à l'arrêt par inactivité, la durée réelle d'un réveil de la console.

## 14. La réserve de Thomas (D2), retrouvée le 30.11.2026

### 14.1 Ce qu'elle est (lu)

Dans le plan d'origine de Thomas (commit `4bf5be6a`, 27.11.2026, sa PR 251) :
- `README.md`, 1.1 : la console est « hors périmètre tant que la réserve sur la console n'est pas levée » ;
- `README.md`, 6.5 : « Hors périmètre tant que Thomas n'a pas levé sa réserve sur la console. » Et il recommande déjà la suite : le chemin SQLite de la console, le verrou consultatif inutile, les identités, les photos ;
- `prompt.md`, règles du dépôt : « Ne touche pas à la console (`console/`) sans accord écrit de Thomas. »

Elle ne donne aucune raison technique. **C'est une règle de territoire** : personne ne touche à `console/` sans son accord écrit. Le plan réécrit le 28.11.2026 l'a rendue par deux conditions (6.5) : « ses lots sont dans `main` » et « l'objection levée ».

### 14.2 Pourquoi il l'a posée (estimé, d'après ce qu'il faisait)

Le 27.11.2026, Thomas avait une pile ouverte sur la console : les clés d'accès et la preuve de 10 minutes (PR 210), le changement d'e-mail (213), l'activité (215), le mot de passe oublié (216), le parrainage (235), `admin:inviter` sous Node 26 (248). Un chantier de base, mené par quelqu'un d'autre dans les mêmes fichiers, aurait cassé sa pile. Et il est l'auteur du socle que la phase 6 touche (lu, `git log` sur `console-vitesse`) :

| Fichier | Auteurs |
|---|---|
| `console/src/lib/donnees/` (les deux moteurs) | Thomas seul, 4 commits |
| `console/Dockerfile` | Thomas seul |
| `console/scripts/admin-inviter.ts` | Thomas seul, 6 commits |
| `console/src/lib/preuve.ts` | Thomas seul |
| `console/src/lib/auth.ts` | Julien 16, Thomas 13 |
| `console/hebergement/` | Julien 11, Thomas 4 |

### 14.3 Ce qui a changé depuis (lu)

- **Sa pile est fusionnée**, par lui, le 29.11.2026 : les PR 210, 213, 215 et 216 dans `console-vitesse` ; les PR 235 et 248 dans `main` ; sa branche `megga/console-vers-main` (« Fusion de main dans la console ») est entièrement dans `main`.
- **Il n'a plus aucune PR ouverte qui touche `console/`.**
- La première condition, « ses lots dans `main` », est donc remplie. Reste la seconde : son accord écrit.
- Un écart demeure, qui le concerne : `main` porte 11 commits de lui sur la console (le parrainage, `admin:inviter` sous Node 26) qui ne sont pas dans la branche de production ; `console-vitesse` porte 73 commits de Julien qui ne sont pas dans `main`. C'est la décision D1.

### 14.4 Comment la lever sans la contourner (proposition)

La réserve protège trois choses : son travail en cours, sa conception de la sécurité, ses outils. La phase 6 peut les garantir par écrit, et lui demander son accord sur ces garanties :

1. **Il relit.** Chaque PR de la phase 6 qui touche `console/` lui est envoyée en relecture ; aucune n'est fusionnée sans son approbation et le « Fusionne et déploie » de Julien. Son approbation de la PR 291 (ce plan) vaut l'accord écrit que son prompt demande.
2. **La sécurité ne change pas.** Aucun changement de comportement dans la connexion, la double authentification, les clés d'accès, les preuves de 10 minutes. Le critère de sortie du plan (« inchangées ») devient un essai : ses parcours (`e2e/clone-securite`, `clone-page-securite`, `admin`) passent tels quels sur SQLite sous Litestream.
3. **`auth.ts` à peine touché.** La confirmation par la recopie vit dans un fichier neuf ; `auth.ts` n'y gagne qu'un appel. Ses fonctions ne sont pas réécrites.
4. **Son socle est gardé.** `donnees/sqlite.ts` reçoit quatre réglages, rien d'autre ; le chemin Postgres reste dans le code et dans l'intégration continue jusqu'à la phase 7.
5. **Sa commande est gardée.** `npm run admin:inviter -- <e-mail>` continue d'exister, avec le même usage ; elle appelle la route d'administration au lieu d'ouvrir la base. (Corrige la section 3.2, qui la remplaçait.)
6. **Pas de collision.** Avant chaque lot, la liste de ses PR ouvertes est relue ; s'il travaille dans un fichier du lot, le lot attend.
7. **Les branches (D1) se décident avec lui** : il a déjà porté la console dans `main` une fois, il sait ce que cette fusion coûte.

Ce qui reste hors de portée de ce plan : dire oui à sa place. Julien peut décider seul que la réserve est levée, ou lui envoyer ces sept points.

### 14.5 La décision

**Julien lève la réserve le 30.11.2026** (« Je la lève »), seul, sans attendre l'accord écrit de Thomas. La phase 6 peut toucher `console/`, lot par lot, chaque lot sur son « go ». Ce qui reste vrai :
- les garanties 2 à 6 (la sécurité inchangée et essayée, `auth.ts` à peine touché, le socle gardé, `admin:inviter` gardée, pas de collision avec une PR de Thomas) sont des règles de la phase ;
- la garantie 1 (sa relecture) et la 7 (les branches décidées avec lui) ne sont plus des conditions : Julien décide de ce qu'il lui montre ;
- la règle des PR de Thomas ne change pas : jamais fusionner une des siennes, ni pousser dans ses branches.
