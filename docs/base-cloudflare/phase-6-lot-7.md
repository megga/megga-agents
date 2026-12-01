# Phase 6, lot 7 : les essais 1 à 6, et l'essai 7 préparé

Le 01.12.2026. Branche `megga/base-phase-6-lot-7`, partie de `main` à `2c07f9c2` (la PR 316 comprise). Le plan : [phase-6.md](https://github.com/megga/megga-agents/blob/megga/base-phase-6-console-plan/docs/base-cloudflare/phase-6.md) (branche `megga/base-phase-6-console-plan`), sections 7, 8, 10, 12 et 14.4. Les comptes rendus des lots 1 à 6, surtout [phase-6-lot-4.md](phase-6-lot-4.md) (sections 3, 5, 6 bis, 7). Les règles : [prompt.md](prompt.md).

Rien n'est fusionné, rien de la production n'est déployé. Aucun accès à Neon : Neon est joué par un Postgres jetable de ce poste (`pg-lot7-essai`, `postgres:17`). **Le banc** : sur l'accord écrit de Julien (« Oui, le banc », le 01.12.2026), la console du banc `megga-console-banc` a été déployée, ses deux secrets d'essai posés, et l'essai 7 joué (section 5) ; elle est laissée gelée, sans conteneur.

Chaque fait porte sa source : **lu** (le fichier), **mesuré** (la commande, le lieu, la date), **estimé**, **à vérifier**.

## 1. Ce qui est fait

Aucun défaut de l'option B n'est apparu : **le code de la console n'a pas changé**. Ce lot ajoute des essais, et joue l'essai 7 sur le banc, sur l'accord de Julien.

| Fichier | Ce qu'il fait |
|---|---|
| `console/amorce/test/image/vraie-console.mjs` (neuf) | les outils des essais sur la vraie console, dans l'image : la vraie réserve de la porte, le registre d'effacements que sert l'objet (joué par un petit serveur qui inscrit au registre de la réserve), l'amorce **de l'image** (`/console/amorce/amorce.mjs`, à côté de `server.js` et de l'outil de la migration construit), un navigateur par HTTP (ses cookies, son origine), le code de l'application (RFC 6238) |
| `console/amorce/test/image/parcours.mjs` (neuf) | **l'essai 6** par HTTP (section 3) |
| `console/amorce/test/image/sessions-migrees.mjs` (neuf) | **l'essai 5** de bout en bout (section 3) |
| `console/amorce/test/image/console-e2e.mjs` (neuf) | le lanceur des parcours Playwright contre la vraie console sous Litestream : publiée sur le port des parcours (3311), un point de contrôle pour relever les confirmations, faire une restauration à un instant, puis un arrêt doux et une reprise comparée table par table |
| `console/playwright.litestream.config.ts` (neuf) | la configuration de ces parcours : seule la porte du clone se lance sur le poste, jamais une console |
| `console/e2e/clone-suppression.spec.ts` (neuf) | un parcours qui supprime vraiment un compte de clone (section 7, point 2) |
| `console/amorce/test/litestream.test.mjs` | un essai de plus (essai 1) : des écritures en rafale pendant les points de contrôle de Litestream |
| `.github/workflows/console.yml` | le job `image` rejoue `parcours.mjs` dans l'image construite, sur un vrai amd64, à chaque PR |
| `console/hebergement/wrangler.banc.jsonc` (neuf) | la console du banc, **déployée sur l'accord de Julien, laissée gelée** (section 5) |
| `console/hebergement/src/banc.js`, `test/banc.test.js` (neufs) | l'entrée du banc : le Worker de la console tel quel, plus la route `activer` ; jamais en production (sept essais) |
| `banc/scenario_phase6.mjs` (neuf) | le scénario de l'essai 7 : le réveil, le coût d'une confirmation, l'export et la restauration, le gel, un « remplacer » pendant des révocations |
| `docs/base-cloudflare/mesures/banc-console-2026-12-01.json` (neuf) | le relevé du banc : des durées, des statuts, des comptes |

Les scénarios tournent dans l'image, le dépôt monté en lecture seule :

```
docker run --rm -v "$PWD":/depot:ro -w /depot/console --entrypoint node \
  -e MEGGA_LITESTREAM_ESSAI=/usr/local/bin/litestream <image> amorce/test/image/parcours.mjs
```

Pour l'essai 5, en plus : `--network container:<postgres>` et `CONSOLE_BASE_ESSAI_URL` (un Postgres de ce poste, refusé sinon). Les parcours de Playwright : le lanceur dans un conteneur (`-p 127.0.0.1:3311:3000 -p 127.0.0.1:3399:3399`), puis `CLONE_DIR=../clone npx playwright test -c playwright.litestream.config.ts e2e/<un fichier>`, un fichier et un conteneur neuf à la fois. Le conteneur joint la porte du clone du poste par `host.lima.internal` (colima).

## 2. Mesuré

Le 01.12.2026, sur le Mac de Julien (macOS, arm64), Node 26.13.0, sauf mention. Dans l'image : Node 24.22.1, Litestream 0.5.18, `linux/amd64` émulé par qemu (colima, 6 Go, 4 processeurs), construite par un Dockerfile d'essai hors du dépôt, identique sauf l'étage de construction en `--platform=linux/arm64` (lots 2 à 4).

| Quoi | Comment | Résultat |
|---|---|---|
| La console sur SQLite | `npx vitest run` | **936 sur 936**, 3 sautés comme avant, 98 fichiers, 17 s |
| La console sur Postgres | la même, `CONSOLE_ESSAI_MOTEUR=postgres`, Postgres 17 jetable | **962 sur 962**, 3 sautés, 49 s |
| Types et lint | `npx tsc --noEmit` ; `npm run lint` | 0 erreur |
| La migration | `migration/essais/*.test.ts`, Postgres 17 | **32 sur 32**, 12,8 s |
| La porte | `cd porte && npm test` | **292 sur 292** au second passage ; au premier, 291 : « un arrêt doux encore dans son attente… » (une attente de deux tours de boucle, sensible à la charge du poste), vert trois fois sur trois seul |
| L'hébergement | `npm test` | **50 sur 50**, avant et après `wrangler.banc.jsonc` |
| La console du banc | `npx wrangler deploy --dry-run -c wrangler.banc.jsonc --containers-rollout=none` | se construit : 233,91 Kio, 61,70 Kio compressés ; le seau du banc ; rien de déployé |
| **Toute la suite de l'amorce, dans l'image** | `node --test "amorce/test/*.test.mjs"`, le vrai Litestream, Postgres, `MEGGA_LITESTREAM_EXIGE` et `MEGGA_MIGRATION_EXIGEE` | **97 essais, 95 au passage entier** (153 s). « L'écart de recopie » : Litestream en panique (SIGSEGV) ; « pendant la préparation, la santé répond 503 » : 20 s dépassées. Repris seuls : au premier passage, l'écart encore en panique, l'autre vert ; au second, **les deux verts** |
| Une confirmation, le vrai Litestream | la même suite (lot 4) | 59 ms ; une recopie retenue : 503 en 9,1 s |
| **Écrire pendant un point de contrôle** (essai 1, R62) | le nouvel essai, dans l'image, quatre passages | 1 500 écritures de 3 Ko, 25 à la fois : **aucune en échec**, aucun `SQLITE_BUSY` ; 3,3 à 3,6 s ; le point de contrôle de Litestream vu après le 11e à 13e lot (la base passe de quelques Ko à 5,1 à 5,6 Mo), 47 lots écrits ensuite |
| **L'essai 6 par HTTP** | `parcours.mjs`, dans l'image | **40 constats sur 40**, 80 à 94 s : deux passages verts avec l'amorce de l'image, dont un sur l'image finale, et un avec celle du dépôt avant la correction (section 7, point 4) ; les autres ont planté sous l'émulation (section 4) |
| Le premier démarrage | de l'amorce à la santé de Next | 6,4 à 7,3 s |
| **Une confirmation, la vraie console** | `recopie_confirmee` au journal du conteneur, chaque geste | la double authentification demandée 33 à 45 ms ; allumée 14 à 66 ms ; une clé posée 13 à 22 ms ; une révocation 18 à 55 ms ; une invitation retirée 14 à 21 ms ; **une seule par geste**, aucune à l'inscription, à la connexion par le mot de passe, par le code ou par la clé |
| L'arrêt doux | `/interne/vider` puis SIGTERM | 207 à 241 ms, code 0, « litestream shut down » |
| Le redémarrage | un bail neuf, la restauration, Next | 6,3 à 6,8 s, dont la restauration 0,45 à 0,52 s (300 Ko, TXID retrouvé) ; les sessions vivantes vivent, la révoquée reste refusée, le code et la clé servent, le superadmin invite encore, l'invitation retirée reste refusée (404) |
| **La panne brutale** | une révocation confirmée (41 à 48 ms), puis tout le conteneur tué (SIGKILL), un conteneur neuf | la révocation tient |
| **La restauration à un instant** | le service « restauration », puis la console sur la lignée neuve | 3,9 à 4,8 s ; **6 sessions fermées** ; toutes refusées ensuite ; on se reconnecte par le code et par la clé |
| **L'essai 5 de bout en bout** | `sessions-migrees.mjs`, dans l'image, Postgres 17 | **24 constats sur 24**, 94 s ; la copie 5,9 s (26 tables, 22 lignes, aucun écart), la vérification après une vraie restauration 3,9 s, le premier démarrage sous Litestream 6,5 s, le retour 4,6 s ; le journal reprend au-dessus des numéros écrits sous Litestream |
| **Les parcours de Thomas sous Litestream** | `console-e2e.mjs`, 9 fichiers, chacun dans un conteneur neuf | **7 verts** : `clone-page-securite`, `clone-plancher`, `clone-compte-onglet`, `clone-oubli`, `clone-activite` ; `clone-securite` deux fois sur trois (section 4) ; `clone-adresse` à la reprise (au premier passage, Litestream a planté en cours de route). **2 en échec** : `clone-connexion` et `clone`, en échec aussi contre la console native, sans Litestream (section 7, point 3) |
| Les confirmations de ces parcours | `GET /etat` du lanceur | 15 pour un passage vert de chaque fichier (la suppression comprise), de 3 à 61 ms ; **aucun refus** |
| La reprise après chaque parcours | `POST /fin` : la base relevée, l'arrêt doux, un conteneur neuf, la base relevée de nouveau | **26 tables, aucun écart**, dans 14 passages sur 15, ceux en échec compris ; au quinzième, le conteneur neuf est mort au lancement sans un mot (Node sous l'émulation), avant que le lanceur ne retente ; l'arrêt doux 127 à 201 ms, code 0 ; la reprise 6,2 à 6,9 s |
| **La suppression d'un compte** | `clone-suppression.spec.ts` sous Litestream, puis `POST /restaurer` | le parcours vert ; **une inscription au registre**, une confirmation (35 ms) ; la restauration à un instant pris 2 s avant la suppression : le service rejoue le registre (`effacees: 1`, sur la base de TXID 5), 4,3 s ; **le compte ne revient pas** ; la reprise : aucun écart |
| Les contrôles du job `image`, rejoués | l'image finale | santé `{"ok":true,"revision":"lot7-essai"}`, `/connexion` 200, Litestream 0.5.18, la garde : 503 « SQLite en production sans recopie » |
| La construction de l'image | le Dockerfile d'essai, après le dernier changement de son contexte | 53 s, `next build` vert (140 pages), 588 Mo ; seul `e2e/` a changé ensuite, hors de l'image (`.dockerignore`) |
| La porte du clone, jointe depuis le conteneur | `fetch` vers `host.lima.internal:8787` | 401 en JSON en 0,6 s, comme depuis le poste |
| **L'essai 6 en natif** | le flux de cette PR (`console.yml`, job `image`, un vrai amd64, l'image construite par le flux), le 01.12.2026 vers 15 h 30 UTC | **40 constats sur 40, du premier coup, sans aucun réglage d'essai** ; le premier démarrage 1,5 s ; les confirmations 4 à 13 ms (la double authentification demandée 9, allumée 5, une clé 4, une révocation 13, une invitation retirée 4) ; le redémarrage 1,4 s, dont la restauration 0,08 s ; la restauration à un instant 1,8 s, 6 sessions fermées |
| Les parcours `clone-connexion` et `clone`, réparés | la PR 321, contre la console native | verts deux fois de suite chacun ; `clone-c42`, `clone-c3`, `clone-apprendre` (le même geste réparé) et les sept autres verts (section 7, point 3) |

## 3. Les essais du plan, un par un

| Essai (plan, section 7) | Tenu ? |
|---|---|
| 1. Les deux moteurs, les réglages de SQLite, une écriture pendant un point de contrôle | **oui** : 936 et 962 ; les réglages essayés depuis le lot 2 ; le point de contrôle de Litestream, essai neuf, quatre passages |
| 2. L'amorce avec le vrai binaire | **oui** (lot 2, rejoué dans l'image) ; le bail retiré : sur la fausse console ; l'arrêt de la vraie Next par le même chemin (SIGTERM relayé) à chaque arrêt doux |
| 3. La porte et l'hébergement | **oui** : 292 et 50 |
| 4. Les écritures de sécurité | **oui** : chaque geste confirmé une fois, sur la vraie console ; la panne brutale après l'acquittement ne perd rien ; la socket muette et la recopie retenue (lot 4) |
| 5. La migration, et la session qui survit | **oui, de bout en bout** : la vraie console sur Postgres, le service de l'image, une vraie restauration, la vraie console sous Litestream : les sessions ouvertes sur Postgres valent, la révoquée est refusée, avec la double authentification et une clé posées avant ; le retour, empreintes identiques, le journal au bon numéro |
| 6. Le parcours de bout en bout sous Litestream | **oui** : inscription, connexion, double authentification, clé, révocation, invitation, suppression d'un compte, chacun confirmé ; un redémarrage, tout retrouvé ; une restauration, toutes les sessions fermées, le compte supprimé absent. Les parcours de Thomas : 7 sur 9, les 2 autres en échec sur `main` sans l'option B, réparés par la PR 321. Le flux le rejoue en natif à chaque PR (job `image`) |
| 7. Le banc | **joué en partie** (section 5) : le réveil, le coût d'une confirmation, un export et la restauration depuis lui, un « remplacer » pendant des révocations ; pas la migration (la branche Neon d'essai n'est plus joignable), ni l'interception du registre, ni un R2 en panne |

## 4. Estimé et à vérifier

- **Les plantages sous l'émulation.** Sur ce poste, Litestream ou Node ont planté une douzaine de fois en tout (des paniques de Go : « found pointer to free object », « expression too large » sur une expression régulière constante, « illegal use of non-zero Builder copied by value », des pointeurs nuls ; des erreurs de segmentation de Node), chaque fois repris seuls et verts ensuite. Au service « restauration », le relevé est net : **quatre plantages de Litestream sur quatre sans `GODEBUG=asyncpreemptoff=1`, trois réussites sur trois avec**. Ce réglage n'est qu'un réglage d'essai sous qemu : l'image ne le porte pas. **Vérifié par le flux de cette PR** : en natif, l'essai 6 passe du premier coup, sans ce réglage (section 2). Les plantages viennent de l'émulation, pas de la console ni de Litestream.
- **`clone-securite`, un passage sur trois en échec** : après le code de l'application, la page n'a pas quitté `/connexion/code` dans les 5 s du parcours ; aucun message d'erreur à l'écran. Les journaux de la console n'étaient pas encore relevés pour ce passage ; les deux autres sont verts. **Estimé** : la lenteur de la console émulée (la page `/clone` rendue côté serveur après la connexion) ; **à vérifier** si le flux ou le banc le montrent.
- **Une confirmation sur la plateforme** : ici 13 à 66 ms sous l'émulation, 4 à 13 ms en natif dans le flux, mais la réserve et son R2 simulé sont dans le même conteneur. Sur Cloudflare, il s'y ajoute l'aller et retour du conteneur au Worker, puis à R2. **Mesuré au banc** (section 5, M2) : environ 350 ms.
- **L'interception `effacements.megga.internal` sur la plateforme** : essayée ici par le même contrat, pas par le vrai Worker. Le mécanisme est celui de `r2.megga.internal` et `exports.megga.internal`, déjà en production pour l'atelier et les clients, et de `courriel.interne` pour la console. S'il manque sur la plateforme, la suppression d'un compte est refusée (503) et rien n'est effacé : jamais un compte qui revient.
- **Un R2 en erreur sur la plateforme** : essayé ici comme une recopie retenue (lot 4), pas comme une réponse 5xx du vrai R2.
- **Le réveil sur la plateforme** : ici 6,3 à 7,3 s sous l'émulation, 1,4 à 1,5 s en natif dans le flux (la restauration 0,08 s) ; sur Cloudflare s'y ajoutent le démarrage du conteneur et l'aller et retour vers R2. **Mesuré au banc** (M1) : 9,4 s après l'activation, 14,6 s après un dégel ; mais environ 3 min 15 s d'indisponibilité pendant un « remplacer » (M7).
- **L'essai 5 ne tourne pas dans le flux** : il lui faudrait `pg` hors de l'image et un Postgres ; la migration de bout en bout du flux (job `amorce`) et l'aller et retour du lot 6 en couvrent les morceaux.

## 5. L'essai 7, le banc : joué le 01.12.2026

Sur l'accord écrit de Julien (« Oui, le banc »), de 15 h 49 à 16 h 45 UTC environ. Le relevé : [mesures/banc-console-2026-12-01.json](mesures/banc-console-2026-12-01.json) ; le scénario : `banc/scenario_phase6.mjs`. Des comptes fabriqués, aucune donnée réelle.

**Ce qui a été fait**
- **La console du banc déployée** : `megga-console-banc` (`console/hebergement/wrangler.banc.jsonc`), sur `workers.dev`, sans aucune route de production, sur le seau du banc (`megga-agents-banc`, sous `console/…`), le conteneur `basic` en juridiction UE. Trois versions : `0bba6726`, `363b3e90`, puis `67a29bf6` pour M7. L'image est celle de la console, construite sur ce poste par le Dockerfile d'essai (l'étage de construction en arm64, comme aux lots 2 à 7 : en amd64 émulé, `next build` manque de mémoire) ; l'étage final est celui de la production.
- **Ses deux secrets d'essai** (`BETTER_AUTH_SECRET`, `ADMIN_TOKEN`), tirés au hasard, envoyés avec la version (`--secrets-file`), jamais affichés ; gardés sur ce poste dans `~/.megga/banc-console/` (0600), à part de la clé de production.
- **Une clé d'essai des exports à elle** (`857c3cc2880836dd`, par `python -m noyau.sauvegarde cles`) : la clé d'essai du banc de la phase 5 a disparu avec le dossier temporaire de sa session. Sa clé privée est rangée au même endroit.
- **Une entrée propre au banc** (`console/hebergement/src/banc.js`) : le Worker de la console ne sait pas passer à l'option B une console sans base Neon (elle y passe par sa migration). L'entrée du banc ajoute une seule route, `POST /admin/console/base/activer`, qui appelle `activerOptionB`, la méthode de la porte pour une cellule qui naît sur l'option B (elle vit dans `AgentClient`, empruntée telle quelle). Elle n'entre jamais en production : avant D9, l'adresse Neon de la console est un secret du Worker, que `activerOptionB` ne voit pas, et la console de production basculerait sur une base vide. Sept essais la gardent, dont la configuration de production qui n'y renvoie jamais.

**Mesuré** (les durées côté client comprennent l'aller et retour depuis le Mac jusqu'à Cloudflare) :

| | Mesure | Résultat |
|---|---|---|
| M1 | **le premier réveil** : l'activation d'une console neuve (une application de conteneurs neuve, une lignée vide) | l'activation 104 ms ; la console sert **9,4 s** après |
| M1 | le réveil après un gel | le gel 0,8 s (la page d'attente pendant) ; après le dégel, la console sert en **14,6 s** (la base restaurée depuis R2) |
| M2 | **le coût d'une confirmation** : 12 révocations confirmées contre 12 lectures des sessions, le même compte, les mêmes appareils | la lecture : 152 ms en médiane, 235 ms au plus ; **la révocation confirmée : 517 ms en médiane, 611 ms au plus** ; la confirmation coûte donc **environ 350 ms**. La double authentification demandée 1 037 ms, allumée 436 ms. Les 12 sessions révoquées sont refusées ; aucune alerte |
| M2 | **le seuil proposé** (une seconde au 95e centile) | **tenu** : 611 ms au plus. D3 tient, le recours de l'ADR-004 n'est pas nécessaire |
| M5 | un export | 0,94 s ; 13 997 octets, 31 lignes |
| M5 | **la restauration depuis cet export** (la clé de données ouverte sur ce poste par la clé d'essai) | la demande 0,3 s ; la console sert de nouveau **31,6 s** après ; les sessions d'avant et d'après l'export sont fermées ; la reconnexion (mot de passe, puis le code) marche |
| M7 | **un « remplacer » pendant des révocations confirmées** (une image neuve : seule une étiquette change) | le déploiement 25 s ; 60 révocations tentées, une toutes les 2,5 s : **55 acquittées, aucune perdue** ; une refusée (503) a tenu elle aussi ; 4 non tentées (la console indisponible) |
| M7 | **l'indisponibilité pendant le « remplacer »** | **environ 3 min 15 s** (de 57 s à 251 s après le début du déploiement) : chaque visite attend une minute, puis voit la page d'attente |

**Pas mesuré, et pourquoi** :
- **M6, la migration et le retour** : la branche Neon d'essai des phases 4 et 5 (`base-phase-2-megga-estates`) a un mot de passe propre, posé en phase 4 et gardé dans un fichier du dossier temporaire de cette session, effacé depuis ; `.env.local` ne porte ni clé de l'API de Neon ni adresse d'essai. Il faut une adresse d'essai, tapée par Julien en masqué, avec un mot de passe qui n'est pas celui de la production (section 8). La migration elle-même est essayée de bout en bout en local (essai 5), et la phase 5 l'a jouée sur la plateforme pour l'atelier.
- **M3, l'interception du registre** : une suppression de compte demande un clone, donc la porte du clone et des codes par e-mail, absents du banc. Proposé au lot 8 (section 6).
- **M4, un R2 en erreur** : le vrai R2 ne se met pas en panne sur commande ; il faudrait une réserve d'essai qui refuse, du code du banc à écrire.

**Trouvé par le banc** :
1. **Après un « remplacer », le conteneur neuf garde l'environnement d'avant.** L'objet tourne bien le nouveau code (version `67a29bf6`, étiquette `m7-remplacer`), le conteneur tourne bien l'image neuve (la version 2 de l'application), mais il annonce l'ancienne révision (`c40b2e4a`) : la plateforme l'a relancé avec les réglages de son démarrage précédent, sans repasser par l'objet. Un changement de variable ou de secret livré par un « remplacer » n'atteint donc pas le conteneur avant un redémarrage par l'objet (un gel puis un dégel, ou la veille). **À dire au déroulé 13** : après un « remplacer », vérifier la révision de `/api/sante` ; si elle est ancienne, geler puis dégeler.
2. **Un « remplacer » coupe la console environ 3 minutes** sur la plateforme : bien plus que les 6 à 15 s d'un redémarrage. Les gestes acquittés tiennent, mais tout le monde voit la page d'attente. À faire aux heures creuses, et à annoncer.
3. **Un Worker neuf répond 404 dans sa première minute** : une page de Cloudflare, pas le Worker. La première activation est tombée là ; une action d'administration juste après un premier déploiement doit attendre que le Worker réponde.
4. **La console du banc ne pouvait pas naître sans Neon** (la route `activer` absente) : réglé par l'entrée du banc, jamais en production.

**Laissé en place** : le Worker `megga-console-banc`, **gelé, sans conteneur** (aucun coût de conteneur), ses deux secrets, ses objets sous `console/` dans le seau du banc ; la clé d'essai et les secrets dans `~/.megga/banc-console/`. Leur suppression attend l'accord écrit de Julien.

## 6. Ce qui attend le lot 8

- **Le déroulé 13** reprend ce que le lot 4 lui laisse (un R2 indisponible fait refuser les gestes de sécurité, 503, sans couper les connexions ; la suppression d'un compte dépend du registre de l'objet ; une restauration ferme toutes les sessions et ne couvre pas les gestes faits depuis l'instant choisi). Il ajoute :
  - après le dégel, **une suppression de compte d'essai** (M3, que le banc n'a pas pu mesurer) : 204, et le registre qui grandit d'un ;
  - **un geste confirmé** par Julien (une révocation, sa double authentification), lu dans les journaux (`recopie_confirmee`) ;
  - **l'alerte sur `amorce_litestream_mort`** : si Litestream meurt seul, l'amorce arrête la console (voulu, lot 2), et la veille la relance dans les 4 minutes ; vu ici sous l'émulation (`clone-adresse`, premier passage).
- **Le premier déploiement en « remplacer »** : l'image a changé depuis la console en ligne (lots 4 et la PR 316). Rien de ce lot ne change l'image.
- **Les parcours de Thomas** comme garantie de la bascule (plan, 14.4, garantie 2) : sept passent sous Litestream ; les deux qui échouaient sur `main` sont réparés par la PR 321 (verts contre la console native), à rejouer sous Litestream une fois les deux PR fusionnées.
- **Les chiffres du banc** (section 5) : une confirmation coûte environ 350 ms ; un réveil 9 à 15 s ; **un « remplacer » coupe environ 3 minutes** ; après lui, la révision annoncée peut rester l'ancienne (geler puis dégeler).
- **M3 sur la plateforme** : juste après la bascule, une suppression de compte d'essai (204, et le registre qui grandit d'un).

## 7. Le mode de défaillance que j'aurais manqué

Cherché en attaquant le lot avant ce compte rendu.

1. **J'ai d'abord lu de travers un échec.** `clone-connexion` restait bloqué sur « Presque fini » ; j'ai cru à un menu du pays ouvert trop tôt sous une console lente. Rejoué contre la console native, sans Litestream : le même blocage, et Playwright dit la vraie cause, un clic sur un « Continuer » éteint (`aria-disabled`) qu'il attend sans fin. Sans ce passage natif, le rapport aurait attribué à l'émulation un défaut de `main`. La règle que j'en tire : un échec ne s'attribue ni à l'option B ni à l'émulation avant d'être rejoué sans elles.
2. **Aucun parcours de Thomas ne supprime un compte.** `clone-compte-onglet` vérifie au contraire qu'une suppression est refusée (401). Les « 9 sur 9 » du lot 4 ne couvraient donc pas la suppression, le geste le plus grave (RGPD). D'où `clone-suppression.spec.ts`, puis la restauration d'avant la suppression, qui ne ramène pas le compte.
3. **Deux parcours de `main` échouent, et le flux ne le voit pas.** `clone-connexion` (le clic sur le bouton éteint) et `clone` (la case de l'accord de Gmail hors de l'écran ; sous l'émulation, plus tôt : l'avatar lu avant d'être chargé) échouent contre la console native. Ils ont été retouchés ce matin par la relecture du lot 1 de l'audit (`f1db67a1`). Le flux ne joue jamais les parcours du clone (sans `CLONE_DIR`, ils se sautent) : personne ne pouvait le voir. **Réparés par la PR 321**, à la demande de Julien : un clic forcé sur le bouton éteint (Playwright attendait sans fin qu'un bouton `aria-disabled` s'allume) ; et la case de l'accord, qui était forcée 4 ms après l'ouverture de sa fenêtre, pendant que celle-ci s'agrandit de 95 à 100 % (la case d'un pixel n'en mesurait plus que 0,9 ; lu dans la trace), cochée désormais par son carré visible, qui attend la fenêtre posée. Le même geste a été réparé dans `clone-c42`, `clone-c3` et `clone-apprendre`.
4. **J'ai d'abord lancé l'amorce du dépôt, pas celle de l'image.** Les premiers scénarios verts prouvaient le code monté, pas l'image. Vu quand le service « migration » a cherché l'outil construit, qui n'existe que dans l'image. Corrigé : les scénarios lancent `/console/amorce/amorce.mjs`, et tout a été rejoué.
5. **Les chiffres de l'émulation ne disent rien de la plateforme.** Les confirmations de 13 à 66 ms passent par une réserve et un R2 dans le même conteneur. Le recours de l'ADR-004 ne peut se juger qu'au banc ; le plan ne disait pas « trop lent » en chiffres : je propose une seconde au 95e centile.
6. **Une douzaine de plantages sous qemu**, chacun repris et vert ensuite. Un essai qui « passe à la reprise » cache aussi un vrai défaut intermittent ; ici, le relevé avec et sans `GODEBUG=asyncpreemptoff=1` et le vert constant du flux natif (lots 2 à 4) disent l'émulation. Le job `image` l'a tranché dès cette PR : vert du premier coup en natif, sans réglage.
7. **Le coût caché** : l'essai 6 ajoute environ une minute au job `image` du flux (estimé, natif).
8. **Ce que seul le banc pouvait montrer** : un « remplacer » coupe la console environ 3 minutes, et le conteneur relancé par la plateforme garde l'environnement d'avant (section 5). Aucun essai local ne pouvait le voir : ce sont des conduites de la plateforme.
9. **Les fichiers d'essai perdus** : la clé d'essai du banc et le mot de passe de la branche Neon d'essai vivaient dans des dossiers temporaires, vidés au redémarrage du Mac. Les fichiers du banc de ce lot sont rangés dans `~/.megga/banc-console/`.
10. **Le Mac a manqué de place pendant l'essai** : la mémoire d'échange a grossi jusqu'à 10,7 Go et pris les 8 Go libres du disque ; deux commandes n'ont pas pu démarrer. Rien n'a été perdu.

## 8. Ce que Julien doit décider

1. **M6 sur le banc** : une adresse de la branche Neon d'essai, tapée en masqué, avec un mot de passe à elle (pas celui de la production), pour jouer la migration et le retour de la console sur la plateforme ; ou s'en tenir à l'essai 5 local et à la phase 5.
1 bis. **La console du banc** (gelée, sans conteneur) : la garder pour le lot 8, ou la supprimer avec ses objets du seau du banc (un accord écrit à part).
2. **Les deux parcours du clone en échec sur `main`** (`clone-connexion`, `clone`) : réparés dans la PR 321, à fusionner sur le « Fusionne et déploie » de Julien. Reste à décider : les parcours du clone joués aussi dans le flux (il lui faudrait la porte du clone en local).
3. **Le seuil du recours de l'ADR-004** : une seconde au 95e centile pour une confirmation (proposé) ; mesuré au banc à 611 ms au plus, donc tenu.
3 bis. **Le déroulé 13** : un « remplacer » coupe la console environ 3 minutes ; après lui, vérifier la révision et, si elle est ancienne, geler puis dégeler.
4. **M3 au lot 8** plutôt qu'au banc : une suppression de compte d'essai juste après la bascule, pour voir le registre sur la plateforme.
5. Les décisions du lot 4 restent ouvertes (son rapport, section 7, points 1, 2, 3, 6 et 7) ; ce lot n'en change aucune.

Rien n'est fusionné ni déployé : seulement sur « Fusionne et déploie » de Julien.
