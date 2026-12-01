# Phase 6, lot 6 : la migration de la base de la console, en Node

Fait le 30.11.2026. Le plan : [phase-6.md](phase-6.md), sections 4, 7 et 10 (PR 291, pas encore dans `main`). Les règles : [prompt.md](prompt.md). Le protocole suivi : l'ADR-017 et l'ADR-018 ([README.md](README.md)), tels que `noyau/migration.py` les tient.

Le but : l'outil qui copie la base de la console de Postgres vers SQLite, la compare, et sait revenir en arrière ; une bibliothèque Node et une commande, essayées contre un Postgres local. **Aucun accès à Neon**, pas même en lecture. Rien n'est déployé, aucun secret n'est posé, aucune ressource Cloudflare n'est créée. `console/src/` n'est pas touché : l'outil importe son code. Le câblage (l'amorce qui lance l'outil, les comptes rendus à la réserve, Litestream) est le lot 3.

Chaque fait porte sa source : **lu** (fichier), **mesuré** (commande, lieu, date), **estimé**, **à vérifier**.

## 1. Ce qui est fait

Un dossier neuf, `console/migration/` (1 375 lignes d'outil, 1 007 lignes d'essais et de mesure), un script Python à part, son essai, un pas dans `console.yml`, ce document.

### 1.1 La liste des tables et des colonnes (`liste.ts`)

- Les 25 tables, explicites, avec leur clé primaire et le **genre** de chaque colonne : `texte`, `entier`, `identite` (`admin_journal.id`), `date`, `booleen`. Le genre décide de la forme sur chaque moteur.
- Elles sont tirées du schéma que le code de la console crée sous SQLite : `pret()`, c'est-à-dire les migrations de Better Auth puis `preparer`. Un essai le vérifie sur les deux moteurs (section 2).
- L'ordre de la liste suit les clés étrangères : `user` avant `session`, `account`, `twoFactor` et `passkey` (les quatre seules, `ON DELETE CASCADE`). La copie remplit dans cet ordre, le retour vide dans l'ordre inverse, sans désactiver aucune clé étrangère.
- **Une table sans clé primaire** : `clone_demande` (lu, `console/src/lib/clone-code.ts`). Ses lignes se trient et se cherchent par toutes leurs colonnes ; deux lignes identiques restent deux lignes.

### 1.2 Le schéma comparé (`schema.ts`, `postgres.ts`, `locale.ts`)

- Sous Postgres, lu dans `pg_catalog` (pas dans `information_schema`, qui cache les tables d'un autre propriétaire) : toutes les tables de tous les schémas, hors catalogues et extensions, leurs colonnes (`format_type`), l'identité, les clés primaires et étrangères.
- Sous SQLite : `pragma_table_info`, `pragma_foreign_key_list`, `AUTOINCREMENT`. Les tables internes (`sqlite_*`) et celles de Litestream (`_litestream_*`, dans une base restaurée) ne sont pas des données de la console.
- Une table en trop (même vide, même dans un autre schéma), une table absente, une colonne en trop ou absente, un autre type, une autre clé, une identité qui n'est plus `ALWAYS`, une clé étrangère dans le mauvais ordre : **l'étape est refusée, la différence nommée** (« colonne en trop : agent.note »).
- **La base SQLite naît toujours du code de la console**, jamais d'une copie du schéma de Postgres : `getMigrations(optionsAuth(b, {}))` puis `preparer(b)` sur la base locale, exactement ce que fait `pret()` au démarrage (lu : `auth().options` est l'objet même que rend `optionsAuth()`, `better-auth/dist/auth/base.mjs`).

### 1.3 Les formes et les empreintes (`formes.ts`, `empreintes.ts`)

- **La forme de référence est celle que Better Auth et la console écrivent sous SQLite** (lu dans Better Auth 1.7.25, `@better-auth/kysely-adapter/dist/index.mjs` lignes 766 et 767, `@better-auth/core/dist/db/adapter/factory.mjs` lignes 131, 132, 168 et 169) : une date est le texte de `toISOString()`, un booléen est 0 ou 1. En lecture, Better Auth ne reconvertit en date qu'un **texte** ; un nombre resterait un nombre.
- Postgres est lu en texte brut pour les horodatages et `bigint` (jamais arrondis par JavaScript), la session en UTC et au format ISO. Un horodatage est converti à la milliseconde ; s'il avait des microsecondes (le défaut `CURRENT_TIMESTAMP` que Better Auth pose sous Postgres, lu dans `get-migration.mjs`), il est compté dans `tronquees`. Better Auth lui-même le relit à la milliseconde par `pg` : l'application ne voit aucune différence.
- **L'empreinte** d'une table : le nombre de lignes et un SHA-256 des lignes triées par clé primaire, au format `{table: {lignes, sha256}}`. Les règles du noyau (`stockage._ligne_canon` : les colonnes non NULL triées par nom, en JSON compact ; un NULL vaut une colonne absente ; un entier en entier ; des octets en hexadécimal ; le texte tel quel en UTF-8, assaini), plus les deux de la console : une date est marquée `{"$t": …}` seulement si elle est le texte exact de `toISOString()`, un booléen vaut 0 ou 1. **Une valeur d'une autre forme** (une date sans « T », un booléen `'true'`, un nombre dans une date) est marquée `{"$n": …}` : elle fait un écart, jamais une égalité. Le plan disait « un texte ou un nombre sous SQLite » normalisés en date ; je l'ai rendu plus strict, parce que Better Auth relit mal une autre forme (section 6, point 2).
- Le tri se fait par point de code (`COLLATE "C"` sous Postgres, `BINARY` sous SQLite) et se vérifie ligne à ligne en JavaScript **par les octets UTF-8**, pas par l'ordre de JavaScript (UTF-16 met « 😀 » avant U+FFFF). Un ordre différent est une erreur, jamais une empreinte fausse.
- **L'empreinte de `admin_journal` finit par le dernier numéro que son identité a donné** : sous Postgres, la séquence (`last_value`, `is_called`) ; sous SQLite, le plus grand de `sqlite_sequence` et des numéros présents. Une identité oubliée ou mal remise fait un écart sur `admin_journal`, comme une ligne. C'est un ajout aux règles du noyau.
- Les deux côtés passent par le même code : Postgres converti dans la forme de SQLite, puis la même forme commune.

### 1.4 La copie, la vérification, le retour (`migration.ts`, `hasard.ts`)

**`copier`**, dans cet ordre, chaque garde avant toute écriture :
1. la base locale ne doit pas exister, ni en partie (un `-wal`, un `-shm`, un `-journal` laissé seul) ; un chemin absolu ;
2. un registre d'effacements non vide est refusé tant que la console ne sait pas le rejouer (lot 4) : jamais un effacement oublié ;
3. l'adresse : lisible, une base nommée, **pas par le regroupement de Neon** (un hôte en « -pooler ») ;
4. la base **en lecture seule par défaut** pour une session neuve sans option (ADR-018) ;
5. **aucune autre session du rôle** ouverte sur la base (revue 3 s) ;
6. la session de lecture en `default_transaction_read_only`, vérifiée, puis **un seul instantané** `REPEATABLE READ READ ONLY` pour tout : le schéma, les empreintes, la copie, les lignes au hasard, l'identité ;
7. **la garde propre de la console** : les tables de Better Auth et `admin_semis` sont là ; puis le schéma exactement celui de la liste ;
8. les empreintes de Neon ; la base locale créée par le code de la console, son schéma vérifié ; puis **une seule transaction** SQLite : les lignes semées par `preparer` retirées, chaque table remplie dans l'ordre de la liste, `sqlite_sequence` au dernier numéro donné par Neon ;
9. les empreintes de la copie, identiques à celles de Neon ; **100 lignes tirées au hasard par table**, cherchées par leur clé et comparées **en entier**, colonne à colonne, à l'identique ;
10. le rejeu du registre (un crochet, vide aujourd'hui), puis les empreintes attendues de la recopie.

Un refus après la création de la base locale l'efface : rien n'est laissé.

**`verifier`** (après une vraie restauration, faite par l'amorce) : Neon toujours en lecture seule (sinon « droit rendu pendant la migration : rien ne bascule ») ; ses empreintes égales à celles de la copie ; celles de la base restaurée égales aux attendues ; 100 lignes au hasard comparées à Neon, sauf les tables touchées par le rejeu. La base locale est ouverte en lecture seule, lue dans un seul instantané.

**`revenir`** : la base locale présente ; Neon **rendue à l'écriture** (sinon refus) ; aucune autre session du rôle ; la garde de la console ; les deux schémas égaux à la liste ; puis **une seule transaction** Postgres : toutes les tables verrouillées (30 s d'attente au plus), vidées dans l'ordre inverse, remplies par lots (au plus 500 lignes, 60 000 paramètres), `OVERRIDING SYSTEM VALUE` pour `admin_journal.id`, puis `ALTER TABLE … RESTART WITH` au-dessus du dernier numéro donné sous SQLite, puis `COMMIT` vérifié. Ensuite les empreintes de Neon, égales à celles de la base locale, et 100 lignes au hasard. Une valeur que SQLite garde et que Postgres refuse : un caractère NUL est retiré et compté (`assainies`, la règle du noyau) ; une date d'une autre forme, un booléen qui n'est ni 0 ni 1, un entier hors de `integer` sont **refusés et nommés**, jamais devinés, et Neon reste intact.

**Une base locale sans aucun compte ne remplace jamais une base Neon qui en a** (ajouté à la relecture du 30.11.2026, [relecture-phase-6.md](relecture-phase-6.md)) : compté dans la transaction du retour, sous le verrou, avant tout effacement ; sinon refus, « la base locale n'a aucun compte, la base Neon en a N ». La première version ne jugeait que la forme de la base locale : une console démarrée à vide (ses tables, ses rôles, ses semis, rien d'autre) ou les restes d'une tentative abandonnée auraient vidé chez Neon les comptes, les sessions, les clés et le journal, puis la comparaison, faite après l'écriture, aurait rendu « aucun écart ». C'est la règle du noyau : un export sans données ne remplace pas une base qui en a (`noyau/stockage.py`). La base locale doit être restaurée et son registre rejoué **par le service « migration »** avant `revenir` : l'amorce lui passe la main sans rien restaurer.

**Ce qui reste ouvert, comme dans le noyau** : rien ne compare Neon à son état au moment de la copie avant de l'écraser. Une écriture arrivée chez Neon pendant l'option B (la base n'est pourtant qu'en lecture entre `retirer` et `rendre`) serait effacée sans trace. La parade demande que l'objet rende au retour les empreintes `neon` de la copie : un changement de la porte, à voir avec le lot 3.

**Les lignes au hasard** sont tirées par réservoir (un passage, 100 clés en mémoire) et cherchées sous Postgres **en une requête par table** (`= ANY`, ou `unnest` pour une clé à plusieurs colonnes), pas une par ligne.

### 1.5 La commande (`commande.ts`)

Depuis `console/`, comme `npm run admin:inviter` (le même chargeur, `scripts/chargeur.mjs`) :

```
node --conditions=react-server --disable-warning=ExperimentalWarning --import ./scripts/chargeur.mjs migration/commande.ts copier|verifier|revenir /data/base.db
```

Comme `python -m noyau.migration` : l'adresse par `DATABASE_URL_NEON` (le nom que l'objet donne déjà au service « migration », lu dans `porte/src/agent.js`), jamais en argument ; sur l'entrée standard, `{registre}` ou `{neon, attendu, touchees}` ; le résumé en une ligne JSON sur la sortie standard ; un refus en une ligne JSON sur la sortie d'erreur, sa raison seule, code 1 (2 pour un usage faux). Les bibliothèques sont réduites au silence avant d'être chargées ; une erreur qui échapperait à tout ne sort que par sa raison. **La raison d'une erreur** : la nôtre ; de Postgres, son code SQLSTATE, sa table, sa contrainte ; du réseau, son code (`ENOTFOUND`) ; jamais un texte d'erreur (il peut citer l'hôte ou une valeur).

### 1.6 Le mode « console » de `droits_neon.py`

`droits_neon.py` ne sert pas tel quel (lu) : il lit l'adresse dans `.env.local` et juge le propriétaire par `megga_reglages`. Le mode « console » se code **à part, sans rien changer pour les clients** : `scripts/droits_neon_console.py lire | retirer | rendre`.
- l'adresse saisie en masqué (ou lue sur l'entrée standard hors d'un terminal), jamais affichée ; une adresse en « -pooler » refusée ;
- la garde : les tables de Better Auth et `admin_semis` dans `public`, lues dans le catalogue en session de lecture seule ; une base de client ou de l'atelier n'est jamais touchée ;
- les actions sont celles de `droits_neon.py` (`changer`, `etat`), importées telles quelles.

Son essai : `tests/test_droits_neon_console.py` (3 essais), qui tourne dans `tests.yml` avec le Postgres de l'intégration continue.

### 1.7 Les essais

`console/migration/essais/`, lancés par `node --test` sous le même chargeur que la commande (le moteur même que l'amorce lancera, pas Vitest) ; un pas de plus dans `.github/workflows/console.yml`, après les essais de la console sur Postgres.

| Fichier | Ce qu'il prouve |
|---|---|
| `liste.test.ts` | la liste a les comptes mesurés chez Neon (25 tables, les colonnes de chacune, 119 `text`, 17 dates, 12 entiers, 6 booléens, une identité ; 18 dates depuis la PR 298, voir la section 2) ; le code de la console crée exactement la liste sous SQLite et sous Postgres |
| `formes.test.ts` | les conversions, la forme commune, l'égalité stricte, l'ordre par point de code, une raison qui ne cite rien |
| `gardes.test.ts` | chaque garde refusée ; une colonne en trop, une absente, un autre type, une table en trop (dans `public` et ailleurs), une identité changée ; la vérification qui voit Neon changé, une copie retouchée, une date ou un booléen d'une autre forme ; le registre et les tables touchées ; le retour (un NUL compté, une date non conforme refusée sans rien changer chez Neon, une autre session refusée) ; la commande (une ligne JSON, une adresse qui ne sort jamais, un mauvais mot de passe rendu par son code seul) |
| `aller-retour.test.ts` | l'essai 5 du plan, ci-dessous |
| `retour.test.ts` | ajouté à la relecture du 30.11.2026 : un retour depuis une base locale sans compte refusé, Neon intact (rouge sur la première version) ; une colonne de trop chez Neon refusée avant toute écriture (la garde côté Neon, qu'aucun essai n'atteignait : celui de `gardes.test.ts` est refusé plus tôt, par la base locale) |

**L'aller et retour** (`aller-retour.test.ts`) : la console vit d'abord sur Postgres par ses vraies fonctions. Better Auth avec les options de la console (ses extensions, ses crochets) : une inscription, **la double authentification posée** (`enableTwoFactor`, `verifyTOTP`), **une clé d'accès posée** par un authentificateur WebAuthn logiciel (une vraie clé P-256, vérifiée par `@better-auth/passkey` et `@simplewebauthn/server` : seul le navigateur est simulé), quatre appareils (mot de passe puis code, clé d'accès), **une session révoquée** (`revokeSession`). Puis le journal par `noter`, des lignes dans chaque table, dont des cas limites (des clés « é », U+FFFF, « 😀 » ; 150 lignes dans `usage_agent` ; deux lignes identiques dans `clone_demande` ; une photo de 200 Ko ; des microsecondes ; des booléens à faux ; un numéro du journal effacé). Ensuite :
1. le droit d'écriture retiré, **la copie** : aucun écart ; les formes exactes vérifiées dans le fichier (`typeof` texte et `toISOString()` pour une date, entier 0 ou 1 pour un booléen) ;
2. **la vérification** sur la copie : aucun écart ;
3. **Better Auth sur SQLite répond comme sur Postgres** : les mêmes sessions valables, **la session révoquée refusée** ; une connexion demande la double authentification et accepte le code ; la clé d'accès sert ; une révocation ; le journal reprend au-dessus du numéro effacé sous Postgres ;
4. **le retour**, refusé tant que la base est en lecture seule, puis fait : aucun écart ;
5. **la console de nouveau sur Postgres** retrouve tout : la session révoquée sous SQLite reste refusée, celles ouvertes sous SQLite vivent, la clé et le code servent, et **une insertion dans `admin_journal` prend le bon numéro** (au-dessus d'un numéro effacé sous SQLite).

## 2. Mesuré

Toutes les mesures : sur ce Mac, dans le worktree `base-phase-6-lot-6-37c8b1` (parti de `ea005c0d`, vérifié par `git merge-base --is-ancestor`), le 30.11.2026, Node v26.13.0. **Postgres 17.12**, dans un conteneur lancé pour ce lot (`pg-lot6-console`, l'image `postgres:17` déjà présente, rien de téléchargé ; retiré à la fin). Aucun accès à Neon.

- **Le schéma que crée le code de la console, sous Postgres** (`getMigrations(optionsAuth(b, {}))` puis `preparer`, relevé dans `pg_catalog`) : 25 tables, 119 `text`, 17 `timestamp with time zone`, 12 `integer`, 6 `boolean`, 1 `bigint` ; une identité, `admin_journal.id`, `ALWAYS` ; 24 clés primaires (`clone_demande` n'en a pas) ; 4 clés étrangères. **C'est exactement la mesure de Neon du 30.11.2026**, table par table (le nombre de colonnes de chacune) : `liste.test.ts` le vérifie à chaque essai. *Ajout du 01.12.2026 (PR 306)* : la PR 298, déployée le 30.11.2026 à 20 h 08 UTC, après cette mesure, ajoute une date à la session (`session.courrielLe`) ; la liste et l'essai la portent : 18 dates, 15 colonnes dans `session`.
- **Les essais de l'outil** : `node --conditions=react-server --disable-warning=ExperimentalWarning --import ./scripts/chargeur.mjs --test "migration/essais/*.test.ts"`, depuis `console/`, `CONSOLE_BASE_ESSAI_URL` vers ce Postgres : **21 essais, 21 réussis**, 13 s.
- **L'essai du mode « console »** : `.venv/bin/python -m pytest -q tests/test_droits_neon_console.py`, `TEST_POSTGRES_URL` vers ce Postgres : **3 réussis**, 4,7 s.
- **Dans l'intégration continue de la PR 296** (le 30.11.2026 vers 18 h 54 UTC) : `console.yml` (exécution 46488658694) rejoue les mêmes essais, **21 réussis, aucun passé**, sous **Node 24.22.3** et **Postgres 18** (l'image épinglée par empreinte du service) ; `tests.yml` (exécution 46488658819), avec l'essai du mode « console » : 1 112 essais réussis. Les 11 contrôles de la PR sont verts.
- **Les essais attrapent un défaut** : la copie qui écrit une date sans « T » fait échouer l'aller et retour ; la copie qui oublie le dernier numéro de l'identité est refusée (« la copie diffère de Neon dans 1 table(s) : admin_journal »). Les fichiers ont été remis aussitôt (`cmp` avec la copie gardée). Et l'essai de `raison` a trouvé un vrai défaut, corrigé : une erreur de SQLite (`ERR_SQLITE_ERROR`) passait pour une erreur réseau.
- **`ALTER TABLE … RESTART` est annulé par un `ROLLBACK`** : `BEGIN; ALTER TABLE t ALTER COLUMN id RESTART WITH 1000; ROLLBACK;` puis une insertion prend 3, pas 1000 (`psql`, ce Postgres). Le retour remet l'identité dans sa transaction.
- **`tsc --noEmit`** et **`eslint migration`** : aucune erreur dans `console/migration/` (les erreurs `PageProps` de `src/app` viennent de `next typegen`, non lancé en local).
- **Les durées et les requêtes envoyées à Postgres** (`migration/essais/mesure.ts`, chaque requête comptée) :

| Base | Lignes | SQLite | Copie | Vérification | Retour |
|---|---|---|---|---|---|
| à la taille de Neon (4 comptes, 1 photo de 82 Ko, 7 lignes au journal) | 30 | 0,37 Mo | 0,10 s, 176 requêtes | 0,06 s, 123 requêtes | 0,09 s, 114 requêtes |
| cent fois plus de lignes | 5 206 | 9,15 Mo | 0,30 s, 198 requêtes | 0,17 s, 138 requêtes | 0,37 s, 129 requêtes |

  Avant que le curseur s'arrête sur un paquet incomplet (sans un dernier `FETCH` vide ni un `CLOSE`), la copie à la taille de Neon envoyait 275 requêtes (mesuré par le même script).
- **La porte refuse aujourd'hui les noms des tables de la console** dans un compte rendu de migration : `EtatRecopie.compteRenduMigration` (`porte/src/recopie.js` de `ea005c0d`, appelé tel quel par un script hors du dépôt) rend `{"ok":false,"code":"forme"}` pour `agent`, `user`, `twoFactor`, `admin_journal`, et `{"ok":true}` pour `megga_fil` et `agno_sessions`. La cause (lu) : `NOM_TABLE = /^(megga|agno)_[a-z0-9_]{1,60}$/`, ligne 90, inchangée sur la branche du lot 1. **Bloquant pour le lot 3** (section 5).

## 3. Estimé et à vérifier

- **Estimé : la durée chez Neon.** La mesure locale n'a pas la latence. Chez Neon, chaque requête est un aller et retour entre le conteneur et Neon (`eu-central-1`). À 5 à 20 ms l'aller et retour (estimé, non mesuré) : la copie 1 à 4 s, la vérification 1 à 3 s, le retour 1 à 3 s, pour une base de la taille d'aujourd'hui. Peu de chose devant le gel de l'atelier (104,3 s, fait surtout des démarrages et de la restauration). À mesurer sur le banc (lot 7).
- **À vérifier au lot 2 ou 3 : l'outil dans l'image.** La sortie autonome de Next.js ne porte ni `src/*.ts`, ni `migration/`, ni `scripts/chargeur.mjs`, ni tout `node_modules` (seulement ce que le serveur importe). Il faut, soit copier ces fichiers et les paquets dont l'outil a besoin (`better-auth`, `pg`, `kysely`), soit construire l'outil en un seul fichier à la construction de l'image. Mesure à faire : `docker run … node … migration/commande.ts` dans l'image.
- **À vérifier au lot 2 : la garde de `MEGGA_RECOPIE`.** Le plan (3.2) fait refuser SQLite à la console sans `MEGGA_RECOPIE=1`. L'outil crée la base par `baseSqlite()` (`console/src/lib/donnees/sqlite.ts`, le fichier du lot 2). Si cette garde entre dans `baseSqlite()`, l'outil sera refusé quand l'amorce retire `MEGGA_RECOPIE` (ce que fait celle du noyau pour sa migration, `_sans_recopie`). La garde doit vivre dans `ouvrirBase()`, le choix du service normal. `wal_autocheckpoint=0`, lui, ne gêne pas la création du schéma.
- **À vérifier à la bascule : combien d'horodatages perdent leurs microsecondes.** Le résumé de la copie les compte, par table (`tronquees`). Ce n'est pas un écart (section 1.3).

## 4. Les critères de sortie (plan, section 7, essai 5 ; section 10, lot 6)

| Critère | Tenu |
|---|---|
| Neon simulé par un Postgres local, jamais Neon | oui (un rôle neuf, non superutilisateur, propriétaire de sa base, comme le rôle de la console chez Neon) |
| Un aller, empreintes identiques | oui |
| **Une vraie restauration** | **non, pas dans ce lot** : la vérification tourne sur la base copiée elle-même. La restauration est celle de l'amorce et de Litestream (lots 2 et 3) ; l'outil ignore déjà les tables de Litestream d'une base restaurée (essayé) |
| Un retour, empreintes identiques, puis une insertion dans `admin_journal` | oui, au bon numéro |
| Les types de Better Auth comparés sur les deux moteurs | oui (les formes vérifiées dans le fichier ; les empreintes et les lignes au hasard à l'identique) |
| Une session ouverte sur Postgres reste valable après la copie, une session révoquée reste refusée, avec la double authentification et une clé d'accès posées avant | oui, par les vraies fonctions de Better Auth, sur les deux moteurs, et de nouveau après le retour |
| Les empreintes, la liste des tables, les types de Better Auth, l'identité de `admin_journal` | oui |
| Le mode « console » de `droits_neon.py` | oui, à part, avec son essai |

## 5. Ce qui attend le lot 3 (le câblage)

1. **La porte doit accepter les noms des tables de la console** (mesuré, section 2) : `empreintesValides` et `nomsDeTables` (`porte/src/recopie.js`) passent par `NOM_TABLE`, qui n'admet que `megga_*` et `agno_*`. Sans changement, le compte rendu de la copie est refusé (`forme`), et la migration échoue. Proposition : pour la famille `console`, les 25 noms de la liste (le plus strict), ou une forme plus large (`^[A-Za-z][A-Za-z0-9_]{0,62}$`). C'est un changement de `porte/src`, hors de ce lot.
2. **L'amorce** (lot 2) lance la commande comme `noyau/amorce.py` lance `noyau.migration` : les arguments, l'entrée standard, la dernière ligne de la sortie standard, **la raison seule de la sortie d'erreur** (jamais la sortie entière), un délai ; `DATABASE_URL_NEON` pour ce seul processus ; sans `MEGGA_RECOPIE`. Après la copie : Litestream dans la lignée de la copie, la confirmation par la socket de contrôle, puis le compte rendu `{txid, neon, attendu, touchees, …}`.
3. **La vérification** après une vraie restauration, avec `neon`, `attendu` et `touchees` que l'objet garde ; **le retour** après la restauration et le rejeu du registre.
4. **L'outil dans l'image** (section 3).
5. **L'adresse de Neon dans le stockage de l'objet** (D9), par l'adresse directe : la commande refuse « -pooler ».
6. **Le rejeu du registre de la console** (lot 4, D6) : l'outil a le crochet (`rejouer(cible, registre)`, la base locale à la copie, l'adresse de Neon au retour) ; sans lui, un registre non vide fait refuser l'étape. Un essai fait passer un rejeu d'essai par ce crochet (les tables touchées, comparées par leurs empreintes seules à la vérification).
7. **Le déroulé 13** (lot 8) : `scripts/droits_neon_console.py retirer` au gel, `rendre` avant un retour. Le retour refuse une autre session du rôle ; pour en fermer une sans retirer le droit, `retirer` puis `rendre`.

## 6. Le mode de défaillance que j'aurais manqué (relecture)

1. **La porte qui refuse les noms** (point 5.1). Trouvé en relisant ce qui lit le compte rendu, puis mesuré. Sans cela, le premier essai sur le banc aurait échoué sur une « forme », loin de sa cause.
2. **Une date d'une autre forme écrite plus tard sous SQLite.** La copie écrit les bonnes formes, et les empreintes le vérifient. Mais ce que la console écrira sous SQLite après la bascule n'est vérifié qu'au retour, qui le refuse (essayé). Si un code futur de la console écrivait une date autrement, on ne le verrait qu'au moment d'un retour d'urgence. Parade proposée : l'essai 6 du plan (le parcours de bout en bout sous SQLite) relit les formes ; ou le relevé de la base les compte chaque jour.
3. **`lower()` n'est pas le même sur les deux moteurs** (lu, `admin_role_nom`, un index unique sur `lower(nom)`). Celui de SQLite ne change que l'ASCII, celui de Postgres tout Unicode. Deux rôles « Équipe » et « équipe » peuvent vivre sous SQLite, pas sous Postgres : un retour serait refusé (`Postgres 23505, admin_role, admin_role_nom`), la transaction annulée, Neon intact, la console restée sur l'option B. Peu probable ; la vraie parade est dans le code de la console (la même règle sur les deux moteurs), hors de ce lot.
4. **Le coût caché de la latence.** La première version cherchait chaque ligne tirée au hasard par une requête : jusqu'à 2 500 allers et retours par passage quand les 25 tables dépasseront 100 lignes (estimé), des secondes de gel. Regroupé en une requête par table. Puis le curseur s'arrête sur un paquet incomplet (mesuré : de 275 à 176 requêtes par copie à la taille de Neon).
5. **Les microsecondes.** Elles sont perdues à la copie, comptées, jamais un écart. C'est un choix : Better Auth les perd déjà en lisant par `pg`. L'autre choix (refuser la copie) aurait bloqué une migration pour une valeur que personne ne voit.
6. **L'identité dans l'empreinte** est un ajout aux règles du noyau. Son coût : l'empreinte de `admin_journal` n'est plus celle de ses seules lignes. Son gain : l'essai qui l'oublie échoue (mesuré).
7. **Le schéma né d'options vides.** `optionsAuth(b, {})` ne reçoit ni secret ni adresse : le schéma de Better Auth n'en dépend pas aujourd'hui (essayé : le schéma créé est celui de Neon). Si une extension future n'était posée qu'avec un secret, le schéma créé différerait : la copie serait refusée, nommée, jamais silencieuse.
8. **Ce qui n'est pas prouvé** : aucune vraie restauration, aucun conteneur, aucune plateforme, aucune latence réelle. Ces preuves viennent du banc (lot 7). Node 24 et Postgres 18, eux, sont prouvés par l'intégration continue (section 2).

## 7. Les risques nouveaux (à numéroter dans le plan)

| Risque | Probabilité | Impact | Parade |
|---|---|---|---|
| La porte refuse le compte rendu de la console (`NOM_TABLE`) | certaine sans parade | fort (la migration échoue) | lot 3 : les noms de la console admis pour sa famille (5.1) |
| L'outil absent de l'image de la console | certaine sans parade | fort | lot 2 ou 3 : l'outil copié ou construit dans l'image, essayé par `docker run` |
| Une date d'une autre forme écrite sous SQLite, vue seulement au retour | faible | moyen (retour bloqué) | essai 6 du plan ; un relevé des formes |
| `lower()` différent : deux noms de rôle que Postgres refuse au retour | très faible | moyen (retour bloqué, Neon intact) | la même règle dans le code de la console |
| Un retour depuis une mauvaise base locale (vide, ou restes d'une tentative) | faible | grave (les comptes de la console effacés chez Neon) | une base sans compte refusée (relecture du 30.11.2026) ; une base ancienne mais pleine reste possible : la restauration du service « migration », jugée contre le témoin |
| Une écriture chez Neon pendant l'option B, effacée au retour | très faible (Neon en lecture seule) | moyen | ouvert, comme dans le noyau : les empreintes `neon` de la copie, rendues par l'objet au retour |
| La garde de `MEGGA_RECOPIE` placée dans `baseSqlite()` | moyenne | moyen (l'outil refusé) | lot 2 : la garde dans `ouvrirBase()` |

## 8. Ce que Julien doit décider

Rien pour ce lot. La PR attend sa relecture ; elle ne se fusionne que sur « Fusionne et déploie ». Le point 5.1 touche `porte/src` : il demande ton accord pour un changement de la porte (comme D8 pour le lot 1), au lot 3 ou avant.
