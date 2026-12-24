# Phase 6, lot 3 : la console sur les outils de la base

Fait le 30.11.2026, sur `megga/base-phase-6-lot-3`, parti de `main` à `f3373605` : les lots 1 (PR 293), 2 (PR 299), 5 (PR 295) et 6 (PR 296) y sont, vérifié par `git merge-base --is-ancestor`. Le plan : [phase-6.md](phase-6.md) (PR 291), sections 2.1, 3.1, 3.2, 5, 8, 9, 10 et 14.5. Les règles : [prompt.md](prompt.md). Rien n'est déployé, aucun secret posé, aucune ressource Cloudflare créée, aucun accès à Neon. Rien n'est fusionné.

Chaque fait porte sa source : **lu** (le fichier), **mesuré** (la commande, le lieu, la date), **estimé**, **à vérifier**.

## 1. Ce qui est fait

| Fichier | Ce qu'il fait |
|---|---|
| `console/hebergement/src/index.js` | `ConsoleConteneur` hérite de `Conteneur` et emprunte les outils de la base (`emprunterOutilsDeLaBase`), comme l'atelier ; la veille, le gel, l'arrêt doux, les chemins internes refusés, l'administration ; `Reserve` et `Exports` exportés |
| `console/hebergement/wrangler.jsonc` | `RECOPIES_EU`, `EXPORTS_EU`, `VERSION_PORTE` (au lieu de `VERSION`), le déclencheur toutes les 5 minutes, la clé publique des exports (celle de la porte) |
| `console/hebergement/secrets.sh` | `ADMIN_TOKEN` demandé en masqué ; `CONSOLE_BASE_URL` n'est plus exigée |
| `console/hebergement/test/` | 46 essais : `index.test.js` (ce que la console faisait et garde), `base.test.js` (neuf), `secrets.test.js`, `outils.js` |
| `console/amorce/interne.mjs`, `console.mjs`, `exporter.mjs` | `/interne/vider` et `/interne/exporter`, servis dans le processus de Next, avant lui, sur Neon aussi ; les flux longs fermés à SIGTERM ; la sortie tout de suite sous un SIGTERM avant l'écoute |
| `console/amorce/restauration.mjs`, `migration.mjs`, `service.mjs`, `tables.mjs` | les services à part, au contrat de l'amorce (lot 2, section 6) |
| `console/amorce/amorce.mjs` | une ligne : la santé de la préparation signée `x-megga-amorce` |
| `console/amorce/test/services.test.mjs`, `neon-essai.ts` | les essais des services et des routes internes ; avec le vrai Litestream, la restauration et la migration de bout en bout |
| `console/migration/construire.mjs` | l'outil de la migration (lot 6) construit en un fichier pour l'image, par rolldown |
| `console/Dockerfile`, `.dockerignore`, `.gitignore`, `package.json` | l'outil construit, les services et `sauvegarde/` copiés ; `rolldown` déclaré (même version, 1.2.19) |
| `console/src/app/interne/inviter/route.ts`, `src/lib/admin/commande.ts` | la route interne de l'invitation d'un superadmin, et le geste partagé avec la commande |
| `console/scripts/admin-inviter.ts` | le mode en ligne (`CONSOLE_ADMIN_URL`) ; sans base nommée, un refus (R61) |
| `porte/src/recopie.js` | une liste fermée des tables qu'un compte rendu de migration peut nommer (option `tables`) ; sans elle, rien ne change |
| `porte/test/outils/serveur-reserve.js` | `RESERVE_TABLES` pour les essais de la console |
| `scripts/secrets_console.sh` | D9 : l'adresse Neon de la console rangée dans son objet, tapée en masqué |
| `.github/workflows/deployer-console.yml`, `console.yml` | « garder » ou « remplacer » ; les essais du lot 3 dans l'intégration continue |
| `docs/console-en-ligne.md`, `console/README.md` | l'administration, les secrets, D9, le déploiement, `admin:inviter` |

Les commits : `00fcd216` (la porte), `659882a1` (l'hébergement), `1d296ee1` (les services et l'image), `787f4df7` (`admin:inviter`), `3867ffbe` (les flux), et ce document.

### 1.1 L'objet de la console

- **L'emprunt** : famille et identifiant `console`, juridiction `eu`, port 3000, santé `/api/sante` (lot 1). `exporter` enveloppe `exporterDUneCellule`. `environnement()` est le seul crochet que `Conteneur` exige.
- **`recopie()` redéfinie** : la même que celle de `Conteneur`, avec la liste des 25 tables de `console/migration/liste.ts`. C'est elle qui laisse passer le compte rendu de la migration de la console (le blocage trouvé au lot 6, 5.1). Je l'ai posée dans la classe de la console plutôt que dans `porte/src/agent.js` : les PR 35, 38, 39, 41, 42 et 43 de Thomas, ouvertes depuis le 17.11.2026, touchent `agent.js` (garantie 6 de la section 14.4).
- **`pret()` redéfinie** : la console n'est vérifiée qu'au démarrage, comme avant. `Conteneur.pret()` interroge la santé à chaque requête ; sous l'option B, `/api/sante` interroge aussi Litestream : un aller et retour de plus par page.
- **`fetch()` redéfinie** : la page d'attente pour tous sous le gel et pendant un arrêt doux ; une visite n'attend la console qu'une minute (le démarrage de `Conteneur` peut en prendre trois) ; une réponse de l'amorce (`x-megga-amorce`) devient la page d'attente.
- **`redemarrer()` redéfinie** : à l'alarme, en douceur, et jamais sous le gel, une restauration ou une migration (comme l'atelier). Celle de `Conteneur` aurait arrêté le service « migration » si une personne avait reposé l'adresse Neon pendant une migration.
- **`poserSecrets()` redéfinie** (D9) : `DATABASE_URL` et `DATABASE_URL_NEON` seulement, une adresse `postgres://` directe (jamais « -pooler », R38) ; sur Neon, un redémarrage pour la prendre ; sous l'option B, aucun.

### 1.2 L'environnement

| Cas | `CONSOLE_BASE_URL` | `INTERNE_TOKEN` | Ce qui démarre |
|---|---|---|---|
| Neon, adresse rangée dans l'objet (D9) | celle de l'objet | si `ADMIN_TOKEN` est posé | la console sur Neon |
| Neon, avant D9 | le secret du Worker d'aujourd'hui | si `ADMIN_TOKEN` est posé | la console sur Neon, comme aujourd'hui |
| Neon, aucune adresse | | | rien : la page d'attente, « secrets manquants : CONSOLE_BASE_URL » |
| Option B | jamais, même si le secret du Worker ou `DATABASE_URL_NEON` existent | exigé (sans `ADMIN_TOKEN`, rien ne démarre) | l'amorce, Litestream, la console |

`BETTER_AUTH_SECRET` reste exigé dans tous les cas. Déployer ce lot avant de poser `ADMIN_TOKEN` ne casse donc pas la console sur Neon.

### 1.3 Les chemins internes

- **Au bord** : le Worker répond 404 à `/interne` et `/interne/…`, lu tel quel et décodé, les barres doublées comptées pour une, sans tenir compte de la casse ; l'objet n'est pas joint. L'en-tête `x-megga-interne` d'un visiteur est retiré de toute requête transmise.
- **Dans le conteneur** : `/interne/vider` et `/interne/exporter` sont servis par `amorce/interne.mjs` dans le processus de Next, avant lui (il se place sur l'événement `request` des serveurs HTTP du processus) ; `/interne/inviter` est une route de Next. Les trois exigent le jeton interne, comparé en temps constant ; sans lui, 404.
- **La santé de l'amorce** répond 503 à toute adresse pendant la préparation ; elle porte maintenant `x-megga-amorce: preparation`, et l'objet ne la transmet jamais à une visite (sa raison ne sort pas). `/api/sante` de la console reste publique : `docs/console-en-ligne.md` s'en sert pour vérifier un déploiement.

### 1.4 L'arrêt doux et les flux longs

Next 16 sort sous SIGTERM après `server.close()`, qui attend toutes les requêtes en cours (lu, `next/dist/server/lib/start-server.js`). Un flux de CopilotKit ouvert le retiendrait au-delà des 45 s de Litestream, puis des 60 s de la porte, qui ferait `destroy()`, sans dernière recopie.
- **`/interne/vider`** (l'arrêt doux de la porte le demande avant SIGTERM) : les flux longs sont fermés (une réponse en `text/event-stream`, ou une route de CopilotKit), les autres requêtes ont 20 s pour finir ; la réponse dit `{en_cours, fermes, restants, ms}`, et l'objet la journalise (`console_vider`).
- **À SIGTERM** (relayé par Litestream ; aussi celui d'un déploiement « remplacer », sans vidage) : les flux fermés tout de suite, ce qui reste coupé 20 s plus tard. Budget : Next sort en 20 s au plus, Litestream fait sa dernière recopie (15 s au plus), le tout dans ses 45 s, sous les 60 s de la porte.
- L'objet journalise chaque arrêt (`console_arret` : la raison, doux ou non, les durées).

### 1.5 La veille (D5)

L'alarme passe toutes les 4 minutes, sous le gel aussi (sans rien relancer). Hors gel : le redémarrage demandé, puis la console allumée (relancée si elle s'est arrêtée), puis sous l'option B l'écart de recopie lu sur `/api/sante` (`base_sli`, compté par jour : actuel, max, échantillons, ratés), l'export du jour, la suppression des lignées abandonnées, les alertes de la base. En échec, l'alarme revient plus tôt (1, puis 2 minutes) et l'alerte « veille » est notée. Le déclencheur du Worker (toutes les 5 minutes) repose une alarme perdue (`veillerBase`). La console est donc allumée en permanence, sur Neon comme sous l'option B.

### 1.6 L'administration

Par le jeton `ADMIN_TOKEN` du Worker de la console (le sien) : `GET /admin/console/base`, `POST …/base/geler|degeler|acquitter|migrer|revenir|restaurer|exporter`, `GET …/base/exports[/<genre>/<nom>]`, `PUT /admin/console/secrets`, `POST /admin/console/inviter`. Les routes sont celles de la porte pour l'atelier, réécrites pour un objet unique ; la sûreté est dans les méthodes de l'objet, empruntées. Avant toute action, l'objet doit tourner le code de ce déploiement (409 sinon). Chaque action entre au journal de la console, jamais une adresse ni un lien. Un essai vérifie qu'aucune page de Next ne prend `/admin/console`.

### 1.7 Les services à part

- **`restauration.mjs`** : l'état local effacé ; la base rendue à un instant (Litestream, depuis la lignée source, le TXID jamais au-dessus de son témoin) ou depuis un export (`console/sauvegarde`, la clé de données reçue avec le secret, sur l'entrée standard) ; le registre rejoué ; la recopie dans la lignée neuve (Litestream sans `-exec`, `POST /sync` avec `wait` jusqu'à ce que le TXID recopié atteigne le local), Litestream arrêté en douceur ; le compte rendu `{ok, txid, duree_s, effacees, txid_source, lignes}` à `/_restauration`.
- **`migration.mjs`** : la copie (l'outil du lot 6, `copier`, le registre sur son entrée), puis la recopie ; la vérification (une vraie restauration, puis `verifier` avec les empreintes de la copie) ; le retour (la restauration, le registre rejoué, puis `revenir`). L'adresse Neon ne passe qu'à l'outil, par son environnement ; la raison d'un refus remonte seule (la dernière ligne JSON de sa sortie d'erreur), jamais sa sortie entière.
- **Un refus** est rendu à l'objet avec sa raison, le conteneur sort en 3 ; un SIGTERM sort en 0 sans compte rendu (l'objet conclut à l'arrêt du conteneur). Le modèle, cas par cas : `noyau/amorce.py`.

### 1.8 L'image

La sortie autonome de Next ne porte pas l'outil du lot 6 (mesuré : ni `better-auth`, ni `kysely`, ni les sources TypeScript ; `pg` y est). `migration/construire.mjs` le construit en un fichier à l'étage de construction (rolldown, déjà dans le verrou de la console par Vitest, maintenant déclaré), `pg` laissé dehors : empaqueté, sa classe `Pool` casse (mesuré, section 2). L'image copie l'outil (`amorce/outils/migration.mjs`), les services (`amorce/*.mjs`) et `sauvegarde/*.mjs`.

### 1.9 `admin:inviter`

Avec `CONSOLE_ADMIN_URL`, la commande demande l'invitation au Worker ; l'objet appelle `/interne/inviter` ; la console la crée dans sa base, où qu'elle soit (Neon ou l'option B), et rend le lien. Le geste entre au journal comme avant (`invitations.commande`). Sans `CONSOLE_ADMIN_URL`, la commande ouvre la base nommée (`CONSOLE_BASE` ou `CONSOLE_BASE_URL`), comme avant, pour les essais et les parcours ; sans aucune, elle refuse (R61). `src/lib/auth.ts` n'est pas touché.

### 1.10 Le déploiement

`deployer-console.yml` demande « garder » (`--containers-rollout=none`, le Worker seul) ou « remplacer » (`immediate`, l'image construite), comme le flux de la porte ; « à choisir » arrête tout.

## 2. Mesuré

Le 30.11.2026, sur le Mac de Julien (macOS, arm64), Node 26.13.0, sauf mention. Dans l'image : Node 24.22.1, `linux/amd64` émulé par colima (6 Go, 4 processeurs), Litestream 0.5.18 de l'image. Postgres : un conteneur `postgres:17` jetable de ce poste (`pg-lot3-console`), jamais Neon.

| Fait | Comment | Résultat |
|---|---|---|
| La porte | `cd porte && npm test` | 292 sur 292, ses essais inchangés |
| L'hébergement | `cd console/hebergement && npm test` | 46 sur 46 |
| Le paquet du Worker | `npx wrangler deploy --dry-run --containers-rollout=none` | 230,47 Kio, 60,78 Kio compressés (avant : 9,53 Kio, 3,75 Kio) : les modules de la porte et la liste des tables |
| La console | `npm run typecheck`, `npm run lint`, `npm test` | propres ; sur `main` repris après la PR 306 : 859 essais passent, 3 sautés. `tests/admin/couts.test.ts` échouait depuis le 1er décembre, sur `main` aussi (ses coûts datés des 19 et 20 novembre, Argent au mois civil) : corrigé par la PR 306 (l'horloge du dossier du mois au 30.11.2026), reprise ici ; la correction de cette branche (`37d1b5ad`), faite pour le même échec, est retirée |
| La console sur Postgres | la même suite, `CONSOLE_ESSAI_MOTEUR=postgres` | 885 passent, 3 sautés |
| L'amorce sur ce poste | `node --test "amorce/test/*.test.mjs"` (sans Litestream) | 61 passent, 3 sautés (ceux qui demandent Litestream, et la garde propre au flux) |
| `pg` empaqueté | l'outil construit avec `pg` dedans, puis lancé | « Class extends value #<Object> is not a constructor or null » (`pg-pool`) ; `pg` laissé dehors : un refus propre, `connexion : ECONNREFUSED` |
| L'outil construit | `node migration/construire.mjs` | 3 053 218 octets, 182 à 207 ms |
| Les essais de la commande du lot 6, sur l'outil construit | `MIGRATION_OUTIL=… node … --test --test-name-pattern="la commande" migration/essais/gardes.test.ts`, NODE_ENV à production et CONSOLE_IMAGE à 1, Postgres 17 | 2 sur 2 : l'usage, aucune adresse dans une raison, puis copier, verifier et revenir sans écart (594 ms et 965 ms, contre 1 354 ms et 1 978 ms sous le chargeur) |
| `next build` sur ce poste, une base locale neuve | `npm run build` | une fois en échec (`NEXT_PRERENDER_INTERRUPTED` sur `/api/clone/accueil`), puis vert (section 7, point 6) |
| La construction de l'image | `docker build` d'un Dockerfile d'essai hors du dépôt, identique sauf l'étage de construction en arm64 natif (lot 2, section 3) | 2 min 42 s, `next build` 41,7 s, l'outil 0,7 s ; 585 Mo ; couches : l'outil 3,07 Mo, l'amorce 94,2 Ko, la sauvegarde 57,3 Ko |
| Les contrôles du job `image`, rejoués | la même image | santé `{"ok":true,"revision":"lot3-essai"}`, `/connexion` 200, `node`, Litestream 0.5.18, `/data` à `node` ; l'outil répond 2 à un usage faux ; les versions annoncées `[1,2,3]` ; la sauvegarde et `pg` se chargent |
| Les services, dans l'image | `docker run … --test amorce/test/services.test.mjs`, le vrai Litestream | 12 sur 12 en 28,4 s : la restauration à un instant (le service en 3,76 s), puis la bascule et la console qui y retrouve tout ; la restauration depuis un export chiffré par la vraie entrée des exports, la clé de données ouverte comme sur le poste de la clé, ligne pour ligne |
| La migration de bout en bout, dans l'image | le même essai, `--network container:pg-lot3-console`, l'outil de l'image | copie 5,1 s, vérification après une vraie restauration 3,6 s, retour 3,8 s ; aucun écart ; ni le mot de passe ni l'adresse dans les journaux ; Neon retrouve ses lignes |
| La suite de l'amorce du lot 2, dans l'image | `docker run … --test` sur ses trois fichiers | 57 sur 58 : l'essai « saute sa dernière recopie » en échec, « database is locked » à l'ouverture de sa fausse console (section 7, point 4) ; corrigé, puis 3 passes sur 3 |
| **Toute la suite de l'amorce, dans l'image finale** | `docker run … --test "amorce/test/*.test.mjs"`, le vrai Litestream, le Postgres jetable, l'outil de l'image | **71 sur 71** en 176 s : les 58 du lot 2 et les 13 de ce lot ; la restauration à un instant en 3,9 s ; la migration : copie 6,1 s, vérification 3,9 s, retour 4,1 s |
| Après les corrections de la relecture, dans l'image refaite | la même suite, `MEGGA_LITESTREAM_EXIGE` et `MEGGA_MIGRATION_EXIGEE` posées ; puis les essais en échec repris seuls, deux fois | 75 essais, chacun vert au moins une fois, mais aucun passage entier : sous l'émulation, Litestream plante parfois (section 7, point 12), surtout dans « l'écart de recopie », l'essai qui le presse le plus (3 fois sur 5) ; une fois la console en SIGSEGV ; une fois une restauration à un instant pris avant la fin de sa recopie. Deux passages tués par manque de mémoire (point 13). La migration : copie 6,2 s, vérification 3,7 s, retour 7,3 s |
| Après la relecture de la PR 301, `main` reçu, dans l'image refaite | la même suite ; l'essai de bout en bout repris seul ; le scénario ; la console sur Neon (`docker run` sans `MEGGA_RECOPIE`) | 77 essais : 75 passent au dernier passage entier, les deux échecs dans les essais Litestream du lot 2 (un démarrage au-delà de 20 s, une panique Go, section 7, point 12) ; la migration de bout en bout, avec une écriture sous l'option B revenue chez Neon, 3 passes sur 3 seule (copie 4,8 à 5,0 s, vérification 3,4 à 3,5 s, retour 3,6 à 3,7 s) et verte dans le passage entier ; sur Neon, `/interne/vider` 200 avec le jeton, 404 sans, l'arrêt en moins d'une seconde, code 0 |
| Après la PR 306 (`main` repris, la console de production), dans l'image refaite | la même suite ; l'essai de bout en bout seul, deux fois ; le scénario ; la console sur Neon | 77 essais, 76 au passage entier (l'écart de recopie : Litestream planté sous l'émulation, comme avant ; vert dans le flux de la PR, en natif) ; la migration de bout en bout 2 sur 2 (copie 5,8 à 6,7 s, vérification 3,5 à 5,5 s, retour 3,7 à 4,5 s) ; le scénario et la console sur Neon verts |
| `console.mjs` à SIGTERM, une console à la Next | essai, sur ce poste puis dans l'image | le flux fermé en 1 ms (6 ms dans l'image) ; une requête qui ne finit pas coupée au délai (1 s pour l'essai) ; la sortie en 1 009 ms (1 038 ms), code 0 ; avec `/interne/vider` d'abord : 54 ms puis la sortie en 2 ms (69 et 16 ms) |
| **L'arrêt doux de la vraie console**, sous le vrai Litestream | un scénario de la session, hors du dépôt : l'image, la réserve de la porte dans le même conteneur, des données fabriquées | cinq passages : prête en 4,6 à 8,9 s ; une inscription, 200 ; `/interne/vider` 6 à 11 ms ; de SIGTERM à la sortie 115 à 314 ms ; code 0, « litestream shut down » ; au redémarrage, la restauration en 0,42 à 0,66 s, et la connexion du même compte, 200 |
| **L'export réel** | le même scénario, `POST /interne/exporter` avec le jeton | 200 en 246 à 360 ms, environ 11 Ko, 10 lignes, par la vraie entrée des exports ; sans le jeton, 404 |
| **L'invitation par la vraie console** | le même scénario, l'image finale, `POST /interne/inviter` avec le jeton | 200 et le lien d'une invitation superadmin ; sans le jeton, 404 |
| **La santé de la vraie console**, sous l'option B | le même scénario, après la relecture, `GET /api/sante` sans puis avec le jeton | sans : 200, `ok` et `revision` seulement ; avec : 200 et `base` (`txid`, `txid_recopie`, `ecart_txid`, `ecart_s`) |

## 3. Estimé et à vérifier

- **À vérifier au lot 7, sur le banc** : l'interception `r2.megga.internal` et `exports.megga.internal` posée par un second Worker (celui de la console) et vue par le `fetch` de Node ; l'alarme et le déclencheur sur la plateforme ; le temps d'un réveil après un déploiement « remplacer » ; l'arrêt doux chronométré avec un vrai flux de CopilotKit ouvert ; un déploiement « remplacer » pendant une écriture de sécurité (l'essai 7 du plan).
- **À vérifier au lot 7** : `interne.mjs` se place sur l'événement `request` des serveurs HTTP du processus. Next 16.4.6 n'en a qu'un, en HTTP (lu, mesuré dans l'image). Next 16.5.3 aussi (lu ; essayé sur ce poste le 24.12.2026, sortie autonome : `/interne/vider` rend 404 sans le jeton, 200 avec, et SIGTERM sort en 0). Une version de Next qui servirait autrement ferait perdre l'export et le vidage sans bruit, jusqu'à l'alerte `base_export` (26 heures). Depuis le lot 7, le flux essaie `/interne/vider` avec le jeton, puis SIGTERM, sur la vraie console (`console/amorce/test/image/parcours.mjs`) ; il n'y essaie ni `/interne/exporter`, ni le refus sans jeton.
- **Estimé** : l'export tourne dans le processus de Next ; `VACUUM INTO` est synchrone et bloque la console le temps de la copie : environ 60 ms par Mo (lot 5, mesuré), quelques millisecondes pour la base d'aujourd'hui. À reprendre si la base dépasse quelques dizaines de Mo.
- **Estimé** : la migration chez Neon prendra quelques secondes de plus que les mesures ci-dessus (la latence vers `eu-central-1`, lot 6, section 3). Les durées de la section 2 sont émulées : un vrai amd64 est plus rapide.
- **Estimé** : la console toujours allumée, environ 7 dollars par mois (plan, section 5), dès ce lot déployé, sur Neon aussi.
- **À vérifier au premier déploiement** : la construction de l'image par wrangler sur un vrai amd64 (rolldown et ses liaisons pour `linux-x64-gnu`, installées par `npm ci --ignore-scripts`). Le job `image` du flux le fait à chaque PR.

## 4. Les critères du lot (plan, 3.2, 7 et 10)

| Critère | Tenu ? |
|---|---|
| `ConsoleConteneur` hérite de `Conteneur` et emprunte les outils, comme l'atelier | oui, et un essai vérifie que chaque outil emprunté lit ce qui existe dans la classe |
| Les interceptions `r2.megga.internal` et `exports.megga.internal` à côté de `courriel.interne` | oui (essai) ; sur la plateforme, au lot 7 |
| `wrangler.jsonc` : `CONSOLE`, `RECOPIES_EU`, `EXPORTS_EU`, `VERSION_PORTE`, l'alarme, `Reserve` et `Exports` | oui (`--dry-run`) ; l'alarme est le déclencheur, l'alarme d'un objet n'a pas de réglage |
| La veille des clients (D5) | oui (essais) |
| L'arrêt doux : `/interne/vider` au jeton, les flux longs fermés, 45 s et 60 s chronométrés | oui ; chronométré dans l'image : 121 à 325 ms sans flux, la sortie au délai avec une requête bloquée |
| Le gel : la page d'attente pour tous | oui (essai, sur les deux adresses) |
| `/interne/*` et la santé de l'amorce refusés depuis Internet | oui (essais) |
| Les routes d'administration, l'invitation d'un superadmin, la pose masquée de l'adresse Neon (D9) | oui (essais, et la route interne dans la vraie console) |
| `SECRETS_REQUIS` : `CONSOLE_BASE_URL` ni exigée ni remise sous l'option B | oui (essais) |
| `deployer-console.yml` : « garder » ou « remplacer » | oui ; essayé au premier déploiement seulement |
| `restauration.mjs` et `migration.mjs` au contrat de l'amorce ; les dossiers et paquets dans l'image | oui (essais avec le vrai Litestream, dans l'image) |
| Les essais de la porte inchangés et verts | oui, 292 sur 292 |

## 5. Les risques

| N° | Risque | Ce qui change |
|---|---|---|
| R61 | `admin:inviter` écrit ailleurs après la bascule | **fermé** : en ligne, la route ; sans base nommée, un refus |
| R65 | un déploiement « immediate » remplace la console pendant une écriture | **réduit** : « garder » quand l'image ne change pas ; sinon les flux fermés et la dernière recopie à SIGTERM ; les écritures critiques confirmées au lot 4 |
| R68 | un changement de `porte/src` casse la console | inchangé : `console.yml` se relance sur `porte/src/**`, et ses essais lisent la vraie porte |
| R71 | `/interne/*` transmis depuis Internet | **fermé** : refus au bord, en-tête retiré, jeton dans le conteneur |
| neuf | l'interception de `request` dans le processus de Next ne voit plus les requêtes (une autre façon de servir dans une version future de Next) | faible ; fort (ni export ni vidage) ; le scénario de la vraie console à chaque montée de Next, au lot 7 en essai du banc |
| neuf | le premier déploiement de ce lot en « garder » | certaine sans parade : l'image change (l'amorce, l'outil), et « garder » reprendrait en silence l'ancienne configuration du conteneur (une seule place) ; le déroulé 13 et `docs/console-en-ligne.md` disent « remplacer » (lot 8) |
| neuf | un `ADMIN_TOKEN` de la console égal à celui de la porte : la porte saurait tirer le jeton interne de la console | faible ; moyen ; une valeur à part, dite dans `secrets.sh` et `docs/console-en-ligne.md` |
| neuf | une requête de plus de 20 s coupée à l'arrêt (un export d'une grosse base) | faible aujourd'hui ; faible : l'export se réessaie à l'alarme suivante |

## 6. Ce qui attend les lots 4, 7 et 8

**Lot 4 (les écritures de sécurité, le registre)** :
- `confirmer()` dans `console/src/lib/donnees/recopie.ts` (la socket y est), puis un seul appel dans `auth.ts` (le crochet `after`), en dernier (plan, section 12) ;
- `amorce/effacements.mjs`, au contrat du lot 2 ;
- **une question de conception** : la suppression d'un compte se fait dans la console, le registre vit dans l'objet. Il faut un chemin du conteneur vers l'objet (une interception de plus, ou une route de la réserve), écrit avant l'effacement, comme pour les clients (`effacerPersonne` inscrit d'abord) ;
- **un seul contrat de rejeu** (relecture de la phase 6, point 5) : aujourd'hui il y en a deux, celui de l'amorce (`effacements.mjs rejouer <base SQLite>`, la dernière ligne `{effacees}`) et celui de l'outil du lot 6 (`rejouer(cible, registre)`, la cible étant la base SQLite à la copie et l'adresse Neon au retour, rendant `{effacees, lignes}`) ; `commande.ts` n'en passe aucun, si bien qu'un registre non vide fait refuser la copie et le retour (voulu jusqu'au lot 4). Proposition : une seule fonction d'effacement de la console, écrite sur l'interface `Base` (les deux moteurs), appelée par les deux (`effacements.mjs`, construit en un fichier comme l'outil de la migration, et le crochet `rejouer` de l'outil), avec un seul résultat, `{effacees, lignes}` ;
- **la comparaison au retour** (point 8) : l'objet rend maintenant au service, au retour, les empreintes de Neon relevées à la copie, et `migration.mjs` les passe à l'outil (`revenir`, entrée `neon`). Reste à `revenir` de comparer Neon à ces empreintes avant de l'écraser, et à refuser en nommant les tables qui ont changé (`console/migration/migration.ts` et `commande.ts`, que la PR 303 de la relecture touche : à faire là, ou ici après elle). Un cas prévu avec : un retour qui a écrit chez Neon puis trouvé des écarts échoue, et Neon ne ressemble plus à la copie ; comparé à la copie, le retour suivant serait refusé pour toujours. L'objet le prévoit déjà : quand le compte rendu du retour porte `neon` (les empreintes de Neon après l'écriture), il les garde à la place de celles de la copie, et le retour suivant les reçoit. À l'outil de les rendre quand il a écrit, jamais quand il refuse avant d'écrire (le lot 4 prend cette part, et le point 5) ;
- la décision du lot 5 : fermer toutes les sessions après une restauration.

**Lot 7 (le banc)** : la section 3 ; l'essai 7 du plan ; le scénario de la vraie console (cette session) à reprendre en essai du banc ; la durée d'un export dans Next sous charge.

**Lot 8 (le déroulé 13)** : avant tout, `ADMIN_TOKEN` posé (`secrets.sh`) et gardé dans le trousseau ; le premier déploiement de ce lot en « remplacer », aux heures creuses ; puis D9 (`scripts/secrets_console.sh`, l'adresse directe) ; puis le gel, `scripts/droits_neon_console.py retirer`, `…/base/migrer`, la lecture du compte rendu, le dégel.

## 7. Le mode de défaillance que j'aurais manqué

Cherché en attaquant le lot avant ce compte rendu. Les huit premiers sont corrigés.

1. **Une visite pendant l'arrêt doux aurait attendu jusqu'à 60 s**, puis un démarrage : `Conteneur.pret()` attend la fin d'un arrêt. Elle voit maintenant la page d'attente tout de suite (essai).
2. **`Conteneur.fetch()` interroge la santé à chaque requête.** Pour la console, chaque page aurait payé un aller et retour, et sous l'option B un appel à Litestream. Gardé : la vérification au démarrage seulement.
3. **`Conteneur.redemarrer()` aurait arrêté le service « migration »** si l'adresse Neon avait été reposée pendant une migration. Gardé comme l'atelier, et différé à l'alarme (essai).
4. **Un essai du lot 2 échouait parfois** dans l'image : sa fausse console s'ouvrait sans `MEGGA_RECOPIE`, donc sans `busy_timeout`, et tombait sur le verrou que Litestream prend en commençant à suivre la base (le défaut 6 du lot 2). La console de production n'a pas ce défaut ; l'essai la suit maintenant.
5. **L'outil de la migration n'aurait pas tourné dans l'image** : absent de la sortie autonome ; et `pg` empaqueté casse. Construit à part, `pg` dehors, essayé dans l'image sous NODE_ENV à production.
6. **J'ai d'abord éprouvé une image construite avant la route de l'invitation** : 404 dans le scénario. Reconstruite et éprouvée de nouveau. La leçon du lot 2 tient : construire l'image en dernier, après le dernier changement.
7. **Le compte rendu de la migration de la console était refusé par la porte** (trouvé au lot 6) : corrigé dans `recopie.js` seulement, sans toucher `agent.js`, où Thomas a des PR ouvertes.
8. **La santé de l'amorce aurait pu sortir vers une visite** (sa raison : « restauration en retard sur le témoin… ») si le conteneur était relancé entre deux requêtes : signée, et remplacée par la page d'attente.

Ce qui reste ouvert :

9. **`next build` sur une base locale neuve** a échoué une fois sur ce poste (`NEXT_PRERENDER_INTERRUPTED`, neuf ouvriers qui créent ensemble `.donnees/console.sqlite`), puis réussi. Ce n'est pas ce lot (`main` tel quel) ; la construction de l'image part toujours d'une base neuve (`.donnees` est exclu), avec moins d'ouvriers. À suivre si le job `image` le montre.
10. **La contradiction avec le plan** : il disait « la console sert `/interne/vider` ». Elle le sert, mais par l'amorce dans le processus de Next (`console.mjs`), pas par son code : seule cette place voit toutes les requêtes en cours et peut fermer les flux. `/interne/inviter`, lui, est une route de Next : il lui faut le code de la console. Et le plan (3.2) dit que le service « migration » reçoit `CONSOLE_BASE_URL` : le code lui remet `DATABASE_URL_NEON` (l'adresse rangée dans l'objet, D9), comme pour un client, et l'amorce refuse `CONSOLE_BASE_URL` sous l'option B. On suit le code (relecture de la phase 6, point 9).
11. **Le coût caché** : la console est allumée en permanence dès ce lot déployé, sur Neon aussi (D5) ; et le paquet du Worker grossit de 9,5 à 230 Kio (les modules de la porte).
12. **Litestream plante parfois sous l'émulation `amd64` de ce Mac** : le ramasse-miettes de Go (« found pointer to free object », « fatal error: fault », une panique dans `regexp`), trois fois sur cinq dans l'essai qui le presse le plus. Rien dans ce lot ne touche Litestream ; le flux de la PR rejoue la suite en natif. S'il le montre aussi, c'est un défaut de Litestream 0.5.18 à remonter.
13. **`wrangler deploy --dry-run` sans `--containers-rollout=none` construit l'image** : ici sous émulation, 3 Go. La machine virtuelle de colima a manqué de mémoire, et le noyau a tué deux passages des essais et quatre fois ClickHouse, que Docker a relancé. Pour mesurer le paquet, toujours `--containers-rollout=none`.

## 7 bis. La relecture des lots 1, 2, 5 et 6 (PR 303) : les neuf points transmis à ce lot

La relecture demandée par Julien (`docs/base-cloudflare/relecture-phase-6.md`, PR 303) a transmis neuf points à ce lot, sur l'accord de Julien. Ce qui en est fait :

| Point | Fait |
|---|---|
| 1. `nomErreur` donnait « réserve muette (23) » pour un délai dépassé | corrigé : un code de texte (celui de la cause d'abord), sinon le nom ; de même dans les services et les routes internes ; essai |
| 2. `console.mjs` ne couvrait que `process.exit(143)` | corrigé : un écouteur `exit` remet 143 et 130 à 0, d'où qu'ils viennent (`process.exit`, `process.exitCode`, une fin naturelle) ; essai des trois cas, et d'un autre code qui reste |
| 3. Les essais avec Litestream se sautaient en silence dans le flux | corrigé : `MEGGA_LITESTREAM_EXIGE` et `MEGGA_MIGRATION_EXIGEE`, posées dans le job `amorce` : sans le binaire, Postgres ou l'outil, les essais échouent |
| 4. `/api/sante` sous l'option B, ouverte à Internet, forçait un `/sync` à chaque appel | corrigé : l'état de la recopie n'est rendu (et Litestream n'est appelé) qu'avec le jeton interne ; la veille de l'objet le présente ; sans lui, `{ok, revision}` seulement ; essais des deux côtés |
| 5. Deux contrats de rejeu du registre | une proposition pour le lot 4 (section 6), sans code ici |
| 6. L'en-tête des accroches ne disait pas les étapes des services | corrigé : les étapes de la restauration et de la migration écrites dans `amorce.mjs`, comme le noyau |
| 7. L'essai 6 de la porte (`exporterSiDu`) ne prouvait pas l'enveloppe | l'essai de la vraie classe le prouve : la veille passe par `ConsoleConteneur.exporter`, puis `/interne/exporter` avec le jeton ; l'essai de la porte reste inchangé |
| 8. Au retour, rien ne compare Neon à son état de la copie | la part de l'objet faite : `porte/src/recopie.js` garde après la bascule les empreintes de Neon relevées à la copie (une clé à part, `migration_neon_copie`), les rend une fois au retour avec le secret, les remplace par celles d'après l'écriture quand un retour a écrit puis échoué, et les oublie quand la cellule est revenue ; `migration.mjs` les passe à l'outil, et rend à l'objet celles que l'outil relève après son écriture ; essais sur la vraie classe. La comparaison elle-même est dans l'outil : le lot 4 (section 6) |
| 9. Le plan dit `CONSOLE_BASE_URL` pour le service « migration » | on suit le code : `DATABASE_URL_NEON` (section 7, point 10) |

Le changement de `porte/src/recopie.js` du point 8 est sans effet pour les clients et l'atelier tant que leur outil de migration ne lit pas ce champ (le noyau l'ignore, lu) ; les essais de la porte restent inchangés et verts.

## 7 ter. La relecture de la PR 301 (le 01.12.2026)

Faite par la session du lot 4, à la demande de Julien : quatre relectures indépendantes, chaque constat revérifié dans le code (le détail : `relecture-pr-301.md`, dans le dossier partagé des notes). La branche a d'abord reçu `main` (les PR 302 et 303), puis :

| Constat | Fait |
|---|---|
| **Hors de la PR : la console en ligne venait encore de `megga/console-vitesse`** | vérifié : les PR 294, 298, 300 et 304 n'étaient pas dans `main` (55 fichiers de `console/`). Fait par la PR 306 (`7b8c49ac`, le 01.12.2026, sur le go de Julien), avec une correction de l'outil de migration (la colonne `session.courrielLe` de la PR 298 dans sa liste fermée) ; cette branche l'a reprise (`201e07db`), sans conflit. La décision 0 bis ci-dessous : faite le 14.12.2026 (PR 309 ; la branche supprimée, la PR 310 fermée avec elle) |
| 1. Un SIGTERM avant que Next écoute était avalé (`destroy()` à 60 s, sans dernière recopie) | corrigé : sans autre écouteur de SIGTERM (Next ne pose le sien qu'à l'écoute), la sortie tout de suite, en 0 ; essai qui envoie SIGTERM pendant un démarrage de 30 s : sortie en moins d'une seconde |
| 2. `max_instances: 1` | 2, comme l'atelier (le changement d'image bloqué et 1101 avec une seule place) ; l'essai de la configuration suit |
| 3. La veille ne revérifiait jamais une console démarrée | corrigé : un relevé raté, ou l'amorce qui répond à la place de la console, la fait revérifier tout de suite ; un conteneur relancé avec le même bail est arrêté pour un bail neuf (essai) |
| 4. Le retour : `neon` ignoré sur un compte rendu en échec | au lot 4, côté outil : aucun refus après le COMMIT |
| 5. Sur Neon, aucun `/interne/vider` | corrigé : sur Neon aussi, l'amorce lance la console par `console.mjs` (le même processus) ; essai |
| 6. « -pooler » sensible à la casse | corrigé dans l'objet, `scripts/secrets_console.sh` et `migration/postgres.ts` ; essais |
| 7. D9 et l'invitation servies avant le contrôle de version ; D9 hors du journal | corrigé : le contrôle de version avant toute action ; D9 au journal de la console (les noms rangés, la raison d'un refus, jamais une valeur) ; essais |
| 8. Le jeton d'administration envoyé en clair si l'adresse est en http | corrigé : https exigé, en clair seulement vers 127.0.0.1 ou localhost, sans identifiants dans l'adresse ; dans `admin:inviter` et `scripts/secrets_console.sh` |
| 9. La doc disait « garder » ; le commentaire du flux était faux | corrigé : le premier déploiement du lot en « remplacer » ; « garder » reprend la configuration en service sans la comparer (lu dans wrangler 4.162.0) |
| 10. Après « garder », la révision annoncée est celle du Worker | écrit, pas changé : l'image construite par Cloudflare ne connaît pas son commit ; la doc et le flux le disent |
| 11. Un SIGTERM après la restauration n'empêchait pas le retour vers Neon | corrigé : l'outil n'est jamais lancé sous SIGTERM ; essai |
| 12. Le Dockerfile décrivait une garde que l'amorce ne fait pas | le commentaire suit le code : sans l'outil, le service refuse tout de suite, avec sa raison |
| 13. Une invitation créée après la réponse « injoignable » | corrigé : l'objet attend une minute au plus que la console soit prête, la commande 150 s |
| 14. Un export sous le gel partait au conteneur d'un service | corrigé : refusé sous le gel ; essai |
| 15. Des essais trop faibles | la restauration à un instant a une écriture après l'instant, qui ne revient pas, et attend la recopie au lieu d'une pause fixe ; la migration de bout en bout écrit sous l'option B entre la bascule et le retour, et Neon la retrouve ; l'essai des outils empruntés ne prend plus les champs de toute la porte (il a trouvé `cacheSuivi`, lu seulement par `?.`, sans effet ici) ; l'export de la restauration depuis un export passe par la route interne et le vrai exporteur (`amorce/exporter.mjs`, celui de `console.mjs`). Le banc ouvre maintenant une connexion neuve à chaque appel du harnais : une connexion gardée, que le harnais fermait pendant un `spawnSync` de l'essai, était reprise ensuite (« other side closed »), et l'essai de bout en bout renforcé échouait une fois sur deux sous l'émulation |
| 16. La PR partait d'avant les PR 302 et 303 | `main` reçu, les essais rejoués, l'image comprise (section 2) ; puis de nouveau après la PR 306 |

## 8. Ce que Julien doit décider

0. **`megga/console-vitesse` dans `main` d'abord** : **fait le 01.12.2026** par la PR 306 (`7b8c49ac`) ; `main` porte toute la production, et cette branche l'a reprise.
0 bis. **Retirer `megga/console-vitesse` du flux de déploiement** (`deployer-console.yml`) : **fait le 14.12.2026**, à la demande de Julien : la PR 309 (le flux de `main`), puis la branche supprimée (le flux qu'elle portait se déployait encore depuis elle ; la PR 310, qui le coupait, s'est fermée avec elle) ; la PR 271 est fermée, reprise par la PR 313.
1. **Le changement de `porte/src/recopie.js`** (une liste fermée de tables, sans effet sur la porte, ses essais inchangés et verts, la porte pas redéployée), comme D8 pour le lot 1. **Accordé par Julien le 30.11.2026** (« Oui, accordé ») ; la porte n'a pas à être redéployée.
1 bis. **Le second changement de `porte/src/recopie.js`** (point 8 de la relecture : les empreintes de Neon de la copie gardées après la bascule et rendues au retour, remplacées par celles d'après l'écriture quand un retour a écrit puis échoué), transmis à ce lot avec ton accord sur la relecture ; sans effet sur la porte aujourd'hui, ses essais inchangés et verts. **Confirmé par Julien le 30.11.2026** (« Oui, confirmé ») ; la porte n'a pas à être redéployée.
2. **`ADMIN_TOKEN` de la console** : une valeur à part de celle de la porte (recommandé).
3. **`admin:inviter` sans base nommée refuse** (R61) : sur un poste, il faut maintenant `CONSOLE_BASE=.donnees/console.sqlite`. D'accord ?
4. **20 s pour les requêtes en cours à l'arrêt** : au-delà, elles sont coupées pour que la dernière recopie se fasse.
5. **`rolldown` déclaré** dans les dépendances de développement de la console : la construction de l'image en dépend.

Rien n'est fusionné ni déployé : seulement sur « Fusionne et déploie » de Julien.
