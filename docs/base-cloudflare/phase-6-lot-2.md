# Phase 6, lot 2 : l'image de la console prête pour l'option B

Fait le 30.11.2026, sur `megga/base-phase-6-lot-2-63cda9`, parti de `main` (`ea005c0d`). Le plan : [phase-6.md](https://github.com/megga/megga-agents/blob/megga/base-phase-6-console-plan/docs/base-cloudflare/phase-6.md) (PR 291), sections 3.3, 7 et 10. Les règles : [prompt.md](prompt.md). Rien n'est déployé, aucun secret posé, aucune ressource Cloudflare créée, aucun accès à Neon.

Chaque fait porte sa source : **lu** (le fichier et sa version), **mesuré** (la commande, le lieu, la date), **estimé**, **à vérifier**.

## 1. Ce qui est fait

| Fichier | Ce qu'il fait |
|---|---|
| `console/Dockerfile` | Litestream 0.5.18 ajouté à la construction, vérifié par la même empreinte que `socle/Dockerfile` (`ADD --checksum=sha256:d3687b9f…`), sa version contrôlée, dans un étage à part dont seul le binaire passe ; `/data` à l'utilisateur `node` ; l'amorce copiée (`amorce/*.mjs`, sans ses essais) ; `CONSOLE_IMAGE=1` dans l'étage final (la garde, 1.1) ; la commande devient `node amorce/amorce.mjs`. L'étage de construction est inchangé. |
| `console/amorce/amorce.mjs` | L'amorce, en Node, sans dépendance, hors de Next. Sans `MEGGA_RECOPIE=1` : `process.execve` vers `node server.js`, le même processus et le même environnement qu'aujourd'hui. Avec : tout le service normal de `noyau/amorce.py` (section 2). |
| `console/amorce/console.mjs` | Ce que Litestream lance (`-exec`) à la place de `server.js` : le code 143 de Next après SIGTERM devient 0, sans quoi Litestream sauterait sa dernière recopie (section 3, mesuré). |
| `console/src/lib/donnees/sqlite.ts` | `synchronous=NORMAL` et `secure_delete=ON` sur chaque connexion ; `busy_timeout=5000` (en tout premier, avant le passage en WAL) et `wal_autocheckpoint=0` sous `MEGGA_RECOPIE=1` seulement. Rien d'autre. **Un écart au plan**, qui voulait `busy_timeout` partout : posé partout, il fait échouer `next build` (mesuré, section 3) ; le plan ne le justifie que par Litestream. |
| `console/src/lib/donnees/recopie.ts` (neuf) | La garde de la base (`refusBase`) et l'écart de recopie lu sur la socket de contrôle (`etatRecopie`, le calcul de `noyau/base_locale.py`). Aucun moteur importé : la santé s'en sert sans toucher la base. Le lot 4 peut y mettre la confirmation par la recopie. |
| `console/src/lib/donnees/base.ts` | `ouvrirBase()` applique la garde avant d'ouvrir quoi que ce soit. |
| `console/src/app/api/sante/route.ts` | Inchangée hors de l'option B. Garde refusée : 503 `{ok: false, etat: "refus", raison}`, le format que lit `Conteneur.demarrer`. Sous l'option B : `base: {txid, txid_recopie, ecart_txid, ecart_s}`, ou `base: {erreur}` (la console sert quand même, comme le noyau). |
| `console/amorce/test/*` | 58 essais `node --test` (section 4) : sans Litestream, entre processus, et avec le vrai binaire et la vraie réserve de la porte. Une fausse console y écrit par le vrai `sqlite.ts` et lit l'écart par le vrai `recopie.ts`. |
| `console/tests/recopie.test.ts`, `sqlite.test.ts` (neufs), `sante.test.ts` | La garde, le calcul de l'écart, les réglages de SQLite, l'écriture sous verrou, la santé dans chaque cas. |
| `.github/workflows/console.yml` | Un job `amorce` (Litestream téléchargé et vérifié par son empreinte, puis `node --test`) ; le job `image` contrôle Litestream, `/data`, la garde et l'amorce sous `MEGGA_RECOPIE=1` ; les chemins de la porte relancent le flux (la même ligne que le lot 5, PR 295 ; le lot 6, PR 296, change un autre endroit). |

### 1.1 La garde (tâche 4)

La règle d'aujourd'hui (le Worker refuse de démarrer sans `CONSOLE_BASE_URL`) devient une règle de la console, `refusBase`. « En production » veut dire : dans l'image. Le Dockerfile pose `CONSOLE_IMAGE=1` dans son étage final, et seulement là.

| Environnement | Base | Garde |
|---|---|---|
| `CONSOLE_BASE_URL` posée, sans `MEGGA_RECOPIE` | Postgres (aujourd'hui) | passe, rien ne change |
| hors de l'image : le poste (`next dev`, `next start`), Vitest, les parcours, **`next build`** | SQLite | passe |
| dans l'image, `CONSOLE_BASE` nommée exprès | SQLite (un essai de l'image) | passe |
| dans l'image, rien de tout cela | un SQLite perdu au premier arrêt | **refus** |
| `MEGGA_RECOPIE=1` et `CONSOLE_BASE` (posée par l'amorce) | SQLite recopié | passe |
| `MEGGA_RECOPIE=1` sans `CONSOLE_BASE`, ou avec `CONSOLE_BASE_URL` | hors de la recopie | **refus** |

La première version fondait la garde sur `NODE_ENV=production`. La construction de l'image l'a fait échouer (mesuré, section 3) : `next build` tourne en production et ouvre la base pour pré-rendre des routes (`/api/clone/microsoft`, `/api/clone/accueil`). Chaque déploiement aurait cassé ; elle aurait aussi refusé un `next start` sur le poste.

Le refus vit dans `ouvrirBase()`, pas dans `baseSqlite()` : l'outil du lot 6 ouvre sa base par `baseSqlite()` sans `MEGGA_RECOPIE` et n'est pas touché (sa note, `phase-6-lot-6.md`). Une conséquence : le job `image` de l'intégration continue lance désormais l'image avec `CONSOLE_BASE` (sa réponse de santé est identique à avant), et un essai de plus vérifie le refus sans elle.

## 2. L'amorce, cas par cas avec le noyau

Avec `MEGGA_RECOPIE=1`, dans l'ordre de `noyau/amorce.py` :

1. **La santé de la préparation** : 503 `{ok: false, etat: "restauration"}` à toute adresse du port 3000 (donc `/api/sante`, le chemin que pose le lot 1), puis `etat: "refus"` et la raison.
2. **La base** : `DATABASE_URL=sqlite:////data/<nom>`, comme le noyau (l'objet la pose déjà dans `Conteneur.demarrerRecopie`), remise à la console sous `CONSOLE_BASE`. Refus d'une autre forme, d'un autre dossier, de `CONSOLE_BASE_URL`, ou d'une `CONSOLE_BASE` différente.
3. **La réserve** : `GET /_etat` réessayé 30 s, les versions annoncées (`x-megga-protocoles`), chaque champ vérifié comme le noyau (version, service, lignée, témoins, source, secret, demandes de restauration et de migration). 403 : bail retiré, ou image trop ancienne. Muette : refus.
4. **L'effacement local** : la base, son WAL, l'état de Litestream, et les copies claires d'un export interrompu (celles du noyau et celles du lot 5, `.sauvegarde-*`).
5. **La restauration jugée contre le témoin** : témoin nul (`-if-replica-exists`, rien ne doit venir), témoin non nul (`-integrity-check quick`, au moins le témoin), une lignée en préparation depuis sa source.
6. **Le registre d'effacements** (protocole 2 et plus) : rendu une fois avec le secret ; rejoué avant Litestream par le point d'accroche du lot 4 (section 6). Vide, rien à faire. Non vide sans la fonction : **refus**.
7. **Litestream** : la configuration par un tube anonyme (`-config /dev/fd/3`, `-no-expand-env`), `replicate -exec`, un seul SIGTERM relayé, le bail vérifié toutes les 10 s et à toute ligne de journal qui en parle, la console arrêtée au premier refus ; Litestream mort seul : la console tuée par son groupe, la sortie en échec.
8. **Les services « restauration » et « migration »** : le point d'accroche seulement (section 6).

Les versions annoncées : 1 et 2 ; 3 seulement quand l'image porte la commande de la migration (`amorce/migration.mjs`). Sans elle, l'objet refuse ce service tout de suite, avec la raison.

## 3. Mesuré

Le 30.11.2026, sur le Mac de Julien (macOS, arm64), Node 26.13.0, sauf mention. Litestream 0.5.18 pour macOS (`litestream-0.5.18-darwin-arm64.tar.gz`), son empreinte comparée à celle que publie GitHub (`gh api repos/benbjohnson/litestream/releases/tags/v0.5.18`, champ `digest`). Les essais dans l'image : Node 24.22.1, Debian 12.15, `linux/amd64` émulé par colima.

| Fait | Comment | Résultat |
|---|---|---|
| **Le « pipe » de Node est une paire de sockets** | dans l'image, `spawn("cat", ["/dev/fd/3"], {stdio: [..., "pipe"]})` | sous Linux, l'ouverture échoue (l'écrivain reçoit `ECONNRESET`) ; sur macOS elle passe. Un essai sur le poste seul aurait été vert, la production cassée. |
| Un FIFO nommé, effacé avant l'écriture | la même commande | sous Linux, l'ouverture bloque (un FIFO sans écrivain) : abandonné |
| **Le tube par document en ligne** (`sh -c 'c=$(cat) && exec "$0" "$@" 3<<FIN …'`) | dans l'image, dash puis bash 5.2.15 | `/proc/self/fd/3` est un `pipe:[…]`, le PID est gardé (exec), aucun processus enfant ni zombie laissé, le contenu intact (ni `$`, ni accent grave, ni `\n` interprétés), rien dans l'environnement |
| `process.execve` | dans l'image | le PID 1 reste le PID 1, l'environnement passe |
| La socket de contrôle | le vrai binaire, `curl --unix-socket` | `POST /sync` : `{"status":"no_change"\|"synced","path":…,"txid":N,"replicated_txid":M}` ; `GET /txid` : `{"txid":N}` ; `GET /list` : `{"databases":[{"path","status","last_sync_at":"…+01:00"}]}` (des microsecondes et un fuseau, lus par `Date.parse`) ; une base inconnue : 404 |
| **Next sous SIGTERM** | lu dans `next/dist/server/lib/start-server.js` (Next 16.4.6) | il ferme le port, finit les requêtes en cours, puis `process.exit(143)` (130 sous SIGINT) |
| **Litestream et le code 143** | le vrai binaire, `replicate -exec` sur la fausse console | « Error: cannot wait for exec process: exit status 143 », code 1, en 11 ms, sans « litestream shut down » : la dernière recopie est sautée. Une écriture acquittée juste avant l'arrêt était absente de la recopie. Avec `console.mjs` : code 0, « litestream shut down », l'écriture revient (essai). |
| **La première seconde de Litestream** | lu dans `db.go` (0.5.18) : `Open` ne suit pas la base, le premier tic de `monitor-interval` le fait, `Close` ne recopie qu'une base suivie ; puis le vrai binaire | une écriture acquittée 190 ms après le lancement, puis l'arrêt : « litestream shut down » en 4 ms, témoin 0, aucun objet dans R2. Corrigé (section 5) ; l'essai la retrouve maintenant. |
| Les réglages de SQLite | le vrai `sqlite.ts`, `PRAGMA` | `journal_mode` wal, `synchronous` 1, `secure_delete` 1 ; hors de l'option B, `busy_timeout` 0 et `wal_autocheckpoint` 1000 (comme aujourd'hui) ; sous `MEGGA_RECOPIE=1`, 5000 et 0 |
| **`SQLITE_BUSY`** | `tests/sqlite.test.ts` : un autre processus tient le verrou d'écriture 400 ms | sans `busy_timeout` (le réglage retiré pour l'essai) : « database is locked », code 5, les essais rouges ; avec : l'écriture et la transaction attendent puis passent |
| **La construction de l'image** | `docker build` de `console/Dockerfile`, colima (6 Go, 4 processeurs), 18 conteneurs de Julien en marche | l'étage de construction émulé en amd64 manque de mémoire dans `next build` (« cannot allocate memory », 319 s) : rien à voir avec ce lot (l'étage n'a pas changé ; le flux tourne sur un poste amd64). Essayé alors avec un Dockerfile d'essai hors du dépôt, identique sauf cet étage en arm64 natif : 141 s, 138 pages |
| **La garde et `next build`** | la même construction | fondée sur `NODE_ENV=production`, la garde fait échouer `next build` : il pré-rend `/api/clone/microsoft` et `/api/clone/accueil`, qui ouvrent la base (« base refusée : SQLite en production sans recopie »). Corrigé par `CONSOLE_IMAGE` (1.1) |
| **`busy_timeout` et `next build`** | la même construction : `main` (`ea005c0d`), puis ce lot avec et sans le réglage | `main` : 86 s, 138 pages. Ce lot avec `busy_timeout` partout : « Route /api/clone/microsoft needs to bail out of prerendering at this point because it used request.headers » (`NEXT_PRERENDER_INTERRUPTED`), la construction échoue. Sans lui : 69 s, 138 pages. Les ouvriers de `next build` ouvrent ensemble le même fichier : l'un attend le verrou, et le pré-rendu dépasse son temps. D'où `busy_timeout` sous Litestream seulement |
| **L'ouverture pendant que Litestream commence à suivre** | l'intégration continue (job `amorce`, run 46498257229), puis `tests/sqlite.test.ts` | sur une lignée neuve, Litestream passe la base en WAL et y crée ses tables au moment où la console l'ouvre : son propre passage en WAL échouait net, « database is locked » (`busy_timeout` n'était posé qu'après). Vu par le flux seulement, ni sur ce poste ni dans l'image (une question de temps). Reproduit par un essai (une autre connexion tient la base en `BEGIN EXCLUSIVE`) : rouge avec l'ancien ordre, vert avec `busy_timeout` en tout premier |
| Les couches de l'image | `docker history` | Litestream : 54,7 Mo (le binaire). Dans la première version, l'archive restait aussi (17,5 Mo de plus, `ADD` puis `rm` dans deux couches, comme `socle/Dockerfile`) : elle est maintenant dans un étage à part. L'amorce : 57 Ko |
| Les contrôles du job `image` | rejoués sur l'image d'essai, à la main, comme le flux | la santé : `{"ok":true,"revision":"lot2-essai"}` (la forme d'aujourd'hui) ; `/connexion` : 200 ; l'utilisateur `node` ; le PID 1 est `node /console/server.js` (l'amorce s'est remplacée) ; `litestream version` : 0.5.18 ; `/data` à `node` ; la garde : 503 et sa raison ; sous `MEGGA_RECOPIE=1` sans réserve : 503 « réserve muette (ENOTFOUND) », `/data` vide, le PID 1 est l'amorce |
| L'amorce, ses essais, sur ce poste | `MEGGA_LITESTREAM_ESSAI=… node --test amorce/test/` | 58 sur 58, 133 s (dont 27 s pour l'écart sous retard). Après le redémarrage du Mac (le binaire de macOS effacé avec `/private/tmp`), les 46 essais sans Litestream, sur le code final |
| **L'amorce, ses essais, dans l'image** | `docker run … --entrypoint node <image> --test "amorce/test/*.test.mjs"`, le Litestream de l'image, Linux amd64 émulé, Node 24.22.1 | **58 sur 58, 243 s**. Sous la même émulation, aussi : deux passes à 57, et cet essai seul une fois vert, une fois en échec. Chaque échec est l'essai de l'écart sous retard, la charge la plus longue : Litestream panique à l'arrêt dans la bibliothèque de Go (`regexp.MustCompile` sur un motif constant, un pointeur nul, SIGSEGV), et Node a planté une fois dès son lancement (code 139, avant tout essai). **Attribué à l'émulation (qemu)** : du code standard qui ne plante pas ailleurs, et le même essai passe sur un vrai amd64 (ci-dessous) |
| **L'amorce, ses essais, dans le flux** | le job `amorce`, un vrai amd64 (Ubuntu, Node 24, le Litestream téléchargé et vérifié) | premier passage : 57 sur 58, l'essai du conteneur périmé en échec (le défaut 6, section 5 ; l'essai de l'écart vert) ; après la correction (`d71d7b5e`) : vert, 1 min 57 |
| **Le parcours de bout en bout, dans l'image** | un scénario de la session, hors du dépôt : la vraie console (Next) sous le vrai Litestream, la réserve de la porte dans le même conteneur, sous émulation | la santé de l'amorce d'abord (503 « restauration »), puis la console prête en 5,8 s ; `base` : écart nul ; une inscription par Better Auth : 200 ; `/connexion` : 200 ; l'arrêt doux : code 0 en 3,8 s, « litestream shut down », témoin 2 ; un second conteneur : la restauration en 0,39 s (299 008 octets, TXID 2), prête en 5,6 s ; **la connexion avec le même compte : 200** ; un mauvais mot de passe : 401 ; l'arrêt : code 0 |
| La console | `npm run typecheck`, `npm run lint`, `npm test` | types et lint propres ; 839 essais passent, 3 sautés (ceux de Postgres seul) |
| La console sur Postgres | la même suite, `CONSOLE_ESSAI_MOTEUR=postgres`, un Postgres 16 jetable sur ce poste (le flux prend le 18) | 861 essais passent, 3 sautés |

## 4. Les essais de `tests/test_amorce.py`, rejoués un par un

| Essai du noyau | Dans la console |
|---|---|
| `test_sans_recopie_le_noyau_tel_quel` | `processus` : le même PID (execve), le même environnement, le code de sortie de la console |
| `test_la_base_vit_dans_son_dossier` | `amorce`, plus `CONSOLE_BASE_URL` et `CONSOLE_BASE` refusées |
| `test_la_reserve_doit_repondre_et_remettre_son_secret` | `amorce` : secret déjà remis, version, témoin, lignée, source, 403 (bail ou version), muette (503, puis personne à l'écoute) |
| `test_la_restauration_verifiee_contre_le_temoin` (8 cas) | `amorce` : les 8, plus un SIGTERM pendant la restauration |
| `test_l_etat_local_efface_avant_la_restauration` | `amorce`, plus les restes du lot 5 |
| `test_la_configuration_de_litestream` | `amorce` (le texte) et `litestream` (lue par le vrai binaire, par le tube) |
| `test_aller_et_retour_avec_litestream` | `litestream` : l'environnement et les réglages de la console, une écriture en cours finie pendant l'arrêt, la restauration au-dessus du témoin, tout retrouvé |
| `test_un_conteneur_perime_s_arrete` | `litestream` |
| `test_litestream_mort_seul_le_noyau_ne_sert_plus` | `litestream` |
| `test_litestream_mort_pendant_un_tour_le_tour_n_est_pas_acquitte` | `litestream` (une écriture en attente) |
| `test_une_recopie_tronquee_ou_une_reserve_muette_n_ouvrent_jamais_la_base` | `litestream` |
| `test_l_amorce_annonce_ses_versions_et_lit_une_reserve_de_la_version_1` | `amorce` (les versions, 3 avec la migration seulement) et `processus` (version 1 : pas de registre) |
| `test_une_demande_de_restauration_mal_formee_est_refusee` | `amorce` |
| `test_un_sigterm_juste_avant_le_service_n_est_pas_perdu` | `processus`, par un lanceur qui retouche `Sante.fermer` |
| `test_un_sigterm_pendant_l_attente_de_la_reserve` | `amorce` et `processus` |
| `test_un_octet_hors_utf8_dans_les_journaux_ne_tue_pas_l_amorce` | `processus` |
| `test_un_octet_hors_utf8_ne_bloque_pas_la_recopie_du_service` | **adapté** : le relais du service normal (4000 lignes après un octet hors UTF-8). La recopie des services à part appartient à ces services (lots 3, 5, 6). |
| `test_la_sortie_illisible_d_un_sous_processus_de_l_amorce_se_lit_quand_meme` | `amorce`, pour la fonction d'effacement ; l'import d'un export et la migration sont aux lots 5 et 6 |
| `test_un_service_inconnu_est_refuse` | `amorce` |
| `test_un_service_inconnu_n_ouvre_rien` | `processus` (sur `/api/sante`) |
| `test_une_demande_de_migration_invalide_est_refusee` (7 cas) | `amorce` (les 7, plus une demande bien formée) |
| `test_l_adresse_neon_n_est_remise_qu_a_noyau_migration` | `amorce` et `processus` : jamais à Litestream ni au rejeu ; au service « migration » seul |
| `test_le_service_migration_rend_les_ecarts_a_l_objet` | **non rejoué** : le service « migration » est au lot 6. À sa place, le point d'accroche : absent, le refus rendu à l'objet (`/_restauration` ou `/_migration`, avec le secret) et la sortie 3 ; présent, l'état sur son entrée, son code de sortie, un seul SIGTERM relayé |
| `test_litestream_est_lance_sans_l_adresse_neon` | `processus` |
| `test_l_ecart_de_recopie_voit_une_recopie_qui_prend_du_retard` | `litestream`, par le calcul de la console. **Différence** : la console n'a pas l'observateur du noyau (le TXID noté chaque seconde) ; elle note à chaque relevé. L'essai relève toutes les 0,3 s, comme le banc du noyau. |
| `test_l_ecart_est_l_age_de_la_plus_vieille_ecriture_non_recopiee` | `tests/recopie.test.ts` (Vitest), sur une fausse socket |

Ajoutés par ce lot : la dernière recopie après un arrêt de Next ; une écriture dans la première seconde ; le défaut de Litestream gardé en essai (si une version le corrige, l'essai le dira) ; la santé pendant la préparation ; `CONSOLE_BASE_URL` refusée sans appeler la réserve ; un registre non vide refusé sans la fonction, rejoué avec elle ; les services à part.

## 5. Le mode de défaillance que j'aurais manqué

Cherché en attaquant le lot, avant le compte rendu. Six défauts réels, tous corrigés : les trois premiers trouvés par les essais avec le vrai binaire, les deux suivants par la construction de l'image, le dernier par l'intégration continue.

1. **Next fait sauter la dernière recopie à chaque arrêt.** Sous SIGTERM, Next finit ses requêtes puis sort en 143 ; Litestream 0.5.18 prend ce code pour une erreur et sort sans fermer ses bases. Chaque arrêt doux, chaque déploiement « remplacer » aurait perdu ce qui était écrit dans la dernière seconde, acquitté compris. Le noyau n'a pas ce défaut (uvicorn sort en 0). **Corrigé** par `console.mjs`, dans le même processus que Next : 143 et 130 deviennent 0, les autres codes restent.
2. **Litestream ne suit une base qu'à son premier tic.** Arrêté dans la première seconde, il ne recopie rien. **Corrigé** : l'amorce fait naître la base vide quand rien n'est restauré, puis force la première recopie par la socket dès qu'elle répond (`premiereRecopie`, journal `amorce_recopie_suivie`). **Le noyau a le même défaut, latent** (son amorce ne force rien) : une suite à ouvrir à part, hors de ce lot.
3. **Le tube aurait marché sur le Mac et cassé en ligne.** Le « pipe » de Node est une paire de sockets : macOS l'ouvre par `/dev/fd/3`, Linux non. Mesuré dans l'image ; d'où le document en ligne de `sh`. Les essais tournent aussi dans l'image (section 3).
4. **La garde aurait cassé chaque construction de l'image.** Fondée d'abord sur `NODE_ENV=production`, elle refusait la base à `next build`, qui l'ouvre pour pré-rendre des routes. Ni Vitest ni les parcours ne le voyaient (ils nomment leur base) ; seule la construction de l'image l'a montré. **Corrigé** : la garde lit `CONSOLE_IMAGE`, posée par l'étage final du Dockerfile.
5. **`busy_timeout` aussi.** Posé sur chaque connexion comme le demandait le plan, il cassait encore `next build` (section 3). Le plan ne le justifie que par Litestream : il vit maintenant sous `MEGGA_RECOPIE=1`, comme `wal_autocheckpoint`. Hors de l'option B, le verrou se comporte exactement comme aujourd'hui.

Les défauts 4 et 5 cassaient chaque déploiement de la console, pas seulement l'option B. La leçon : **construire l'image avant de dire le lot fini**. La suite de la console était verte avec eux deux.

6. **L'ouverture de la base pendant que Litestream commence à la suivre** (trouvé par l'intégration continue, après l'ouverture de la PR). `busy_timeout` était posé après le passage en WAL : sur une lignée neuve, ce passage tombait parfois sur le verrou que Litestream prend en commençant à suivre la base, et la console mourait au démarrage. En ligne, Next l'aurait fait à sa première requête qui ouvre la base. **Corrigé** : sous l'option B, `busy_timeout` est la toute première instruction de chaque connexion ; un essai le reproduit.

Ce qui reste ouvert :

- **Une requête longue retarde l'arrêt** (à vérifier au lot 3). Next attend la fin des requêtes en cours avant de sortir. Un flux long (CopilotKit) pourrait dépasser les 60 s de l'arrêt doux de la porte, qui ferait alors `destroy()` : pas de dernière recopie. Le `/interne/vider` du lot 3 doit fermer ces flux, et l'essai du lot 7 chronométrer un arrêt avec un flux ouvert.
- **L'écart n'est relevé qu'à chaque santé** : une borne basse à la période des relevés près. La console écrit peu (44 lignes en tout) ; à reprendre si elle écrit un jour en continu.
- **Un zombie, en ligne** : l'amorce est le PID 1 et Node ne recueille pas les orphelins. Après une mort de Litestream, la console tuée reste un zombie : l'amorce attend ses 2 s avant de sortir, puis le conteneur s'arrête. Sans effet sur les données (estimé, non mesuré dans le conteneur).
- **La garde repose sur `CONSOLE_IMAGE=1`**, posée par l'image. Une console de production lancée hors de l'image passerait la garde ; il n'en existe pas aujourd'hui.
- **Sur macOS, le document en ligne est un fichier temporaire** : les secrets d'essai touchent le disque du poste, jamais ceux de la production (Linux, un tube).

## 6. Les points d'accroche et ce qui attend les lots 3 et 4

Les accroches vivent dans le dossier de l'amorce (copié dans l'image par `amorce/*.mjs`). Absentes, ce qui en dépend est refusé, jamais fait à moitié.

| Accroche | Lot | Contrat |
|---|---|---|
| `amorce/effacements.mjs` | 4 | `node effacements.mjs rejouer <base>`, le registre en JSON sur l'entrée standard, avant Litestream, sans `MEGGA_RECOPIE` ni adresse Neon ; la dernière ligne de sortie est `{effacees}` ; un code non nul est un refus ; 600 s au plus. La base peut ne pas exister (une lignée jamais écrite). |
| `amorce/restauration.mjs` | 3 (avec la bibliothèque du lot 5) | lancé à la place de la console sous le service « restauration », la base en argument, l'état de la réserve (secret et clé de données compris) en JSON sur l'entrée standard ; il mène le service et rend compte lui-même (`rapporter`) ; son code est celui du conteneur. |
| `amorce/migration.mjs` | 3 (avec l'outil du lot 6) | de même ; il reçoit `DATABASE_URL_NEON` ; sa présence fait annoncer la version 3. Pour lancer l'outil du lot 6 comme le noyau lance `noyau.migration` : `sansRecopie(env, {neon: true})`. |

L'amorce exporte ses outils pour ces commandes : `restaurer`, `lireEffacements`, `rejouerEffacements`, `configuration`, `lancerAvecTube`, `litestream` (la socket), `premiereRecopie`, `rapporter`, `effacerLocal`, `sansRecopie`, `sansNeon`, `journal`.

**Lot 3 (l'hébergement)** :
- remettre au conteneur `MEGGA_RECOPIE=1` et `DATABASE_URL` (`demarrerRecopie`, hérité de `Conteneur`, le fait) et **ne plus remettre `CONSOLE_BASE_URL`** : l'amorce la refuse sous l'option B ; `SECRETS_REQUIS` change en conséquence ;
- écrire `restauration.mjs` et `migration.mjs`, et ajouter à l'image `sauvegarde/` (lot 5) et l'outil du lot 6 avec ses paquets (`pg`, `better-auth`, `kysely`) : la sortie autonome de Next ne les porte pas (note du lot 6) ;
- servir `/interne/vider` (et fermer les flux longs), garder `/interne/*` et la santé de l'amorce hors d'Internet ;
- la veille des clients (D5) et l'arrêt doux : 45 s pour Litestream, 60 s pour la porte, à chronométrer avec Next ;
- lire `base` de `/api/sante` pour le relevé et les alertes d'écart.

**Lot 4 (les écritures de sécurité, le registre)** :
- `confirmer()` (`POST /sync` avec `wait`, un TXID recopié au moins égal au local, 10 s au plus) : sa place naturelle est `src/lib/donnees/recopie.ts`, qui a déjà le client de la socket ;
- `amorce/effacements.mjs`, au contrat ci-dessus.

## 7. Estimé et à vérifier

- **À vérifier sur le banc (lot 7)** : la santé de la préparation vue par la porte sur la plateforme ; le temps d'un réveil avec la vraie console ; l'arrêt doux chronométré ; l'interception `r2.megga.internal` vue par le `fetch` de Node (celle de `courriel.interne` marche déjà en ligne, lu).
- **Mesuré** (section 3) : l'image grossit du binaire de Litestream, 54,7 Mo décompressé ; aucune dépendance de plus.
- **À vérifier au lot 7** : sous l'option B, `busy_timeout` attend dans `node:sqlite`, qui est synchrone : pendant ce temps, tout le serveur attend. Un point de contrôle de Litestream tient le verrou un instant (des millisecondes, estimé) ; à mesurer sur le banc sous charge.
- **À vérifier au lot 7** : un pré-rendu de Next à l'exécution (une revalidation) qui ouvrirait la base pendant un point de contrôle ; aucun n'est connu aujourd'hui.
- **Fait en partie** (section 3) : la vraie console sous Litestream, une inscription, un arrêt, une restauration, une connexion. **À vérifier au lot 7** (l'essai 6 du plan) : la double authentification, une clé d'accès, une révocation, une invitation, puis un redémarrage.
- **Vu par le flux** : sur un vrai amd64, l'essai de l'écart passe (section 3) ; les plantages de Litestream et de Node ne sont venus que sous émulation. À garder en tête si un jour le flux en montre un.

## 8. Les critères du lot (plan, sections 7 et 10)

| Critère | Tenu ? |
|---|---|
| Litestream épinglé à la construction, même empreinte que le noyau, jamais téléchargé au démarrage | oui (Dockerfile ; le job `image` vérifie la version) |
| `/data` à `node`, l'amorce comme commande | oui |
| Sans `MEGGA_RECOPIE`, `node server.js` tel quel | oui : le même processus (essai), la santé d'aujourd'hui inchangée (essais) |
| L'amorce fait le service normal de `noyau/amorce.py` | oui, section 2 ; les services à part au point d'accroche |
| Les réglages de SQLite, `SQLITE_BUSY` jamais remonté | oui sous l'option B (essai rouge puis vert) ; `busy_timeout` sous `MEGGA_RECOPIE=1` seulement, un écart au plan (section 5) |
| L'image se construit, et le chemin d'aujourd'hui y est intact | oui (section 3 : la construction, puis les contrôles du job `image` rejoués) |
| La garde : jamais un SQLite perdu, sans casser le local ni les essais | oui (section 1.1) |
| `/api/sante` enrichie sous l'option B seulement | oui |
| Les essais de l'amorce rejouent `tests/test_amorce.py` cas par cas | oui, sauf un (section 4) |
| La suite de la console verte | oui, sur SQLite et sur Postgres (ce poste) |
| Les essais de l'amorce verts, avec le vrai binaire | oui, sur ce poste et dans l'image (section 3) |

## 9. Ce que Julien doit décider

- **La garde par `CONSOLE_IMAGE=1`** (l'image seule) et l'échappatoire `CONSOLE_BASE` : le job `image` en dépend désormais. **Validé par Julien le 30.11.2026.**
- **`busy_timeout` sous l'option B seulement**, en tout premier, au lieu de partout (section 5) : un écart au plan, imposé par `next build`. **Validé par Julien le 30.11.2026.**
- **Le défaut latent du noyau** (la première seconde, section 5) : une suite à part, à ouvrir quand tu veux.
- **L'ordre des PR** : celle-ci, celle du lot 5 (PR 295) et celle du lot 6 (PR 296) touchent `console.yml`. La ligne des chemins est identique à celle du lot 5 ; les trois changent des endroits différents du fichier. Aucun conflit attendu, à revoir à la fusion de la deuxième.

Rien n'est fusionné ni déployé : seulement sur « Fusionne et déploie » de Julien.
