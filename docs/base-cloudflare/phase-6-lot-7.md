# Phase 6, lot 7 : les essais 1 à 6, et l'essai 7 joué en partie sur le banc

Le 01.12.2026. Branche `megga/base-phase-6-lot-7`, partie de `main` à `2c07f9c2` (la PR 316 comprise). Le plan : [phase-6.md](https://github.com/megga/megga-agents/blob/megga/base-phase-6-console-plan/docs/base-cloudflare/phase-6.md) (branche `megga/base-phase-6-console-plan`), sections 7, 8, 10, 12 et 14.4. Les comptes rendus des lots 1 à 6, surtout [phase-6-lot-4.md](phase-6-lot-4.md) (sections 3, 5, 6 bis, 7). Les règles : [prompt.md](prompt.md).

Rien n'est fusionné, rien de la production n'est déployé. Pour les essais 1 à 6, aucun accès à Neon : Neon est joué par un Postgres jetable de ce poste (`pg-lot7-essai`, `postgres:17`). Pour M6 seulement (décision 1 de Julien), une branche d'essai du projet Neon de la console, le schéma seul, sans aucune donnée de la production (section 5). **Le banc** : sur l'accord écrit de Julien (« Oui, le banc », le 01.12.2026), la console du banc `megga-console-banc` a été déployée, ses deux secrets d'essai posés, et l'essai 7 joué (section 5), M6 compris ; elle est laissée gelée, sans conteneur.

Chaque fait porte sa source : **lu** (le fichier), **mesuré** (la commande, le lieu, la date), **estimé**, **à vérifier**.

## 1. Ce qui est fait

Aucun défaut de l'option B n'est apparu dans le code : **le code de la console n'a pas changé** (seule une entrée propre au banc s'ajoute, jamais en production). Ce lot ajoute des essais, et joue en partie l'essai 7 sur le banc, sur l'accord de Julien. La relecture du 01.12.2026 (section 9) en a corrigé plusieurs.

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
| L'hébergement | `npm test` | **58 sur 58** à la fin du lot (50 avant, puis les huit essais de l'entrée du banc) |
| La console du banc | `npx wrangler deploy --dry-run -c wrangler.banc.jsonc --containers-rollout=none` | se construit : 235,4 Kio, 62,0 Kio compressés (avec `src/banc.js`) ; le seau du banc |
| **Toute la suite de l'amorce, dans l'image** | `node --test "amorce/test/*.test.mjs"`, le vrai Litestream, Postgres, `MEGGA_LITESTREAM_EXIGE` et `MEGGA_MIGRATION_EXIGEE` | **97 essais, 95 au passage entier** (153 s). « L'écart de recopie » : Litestream en panique (SIGSEGV) ; « pendant la préparation, la santé répond 503 » : 20 s dépassées. Repris seuls : au premier passage, l'écart encore en panique, l'autre vert ; au second, **les deux verts** ; dans le flux (natif, job `amorce`), la suite du lot, 98 essais avec celui de la rafale, verte aux trois passages de la PR |
| Une confirmation, le vrai Litestream | la même suite (lot 4) | 59 ms ; une recopie retenue : 503 en 9,1 s |
| **Écrire pendant un point de contrôle** (essai 1, R62) | le nouvel essai, dans l'image, quatre passages | 1 500 écritures de 3 Ko, 25 à la fois : **aucune en échec**, aucun `SQLITE_BUSY` ; 3,3 à 3,6 s ; le point de contrôle de Litestream vu après le 11e à 13e lot (la base a grossi de plus de 1 Mo ; 5,1 à 5,6 Mo à la fin de la rafale), 47 à 49 lots écrits ensuite |
| **L'essai 6 par HTTP** | `parcours.mjs`, dans l'image | **39 constats sur 39**, puis la ligne finale, 80 à 94 s : deux passages verts avec l'amorce de l'image, dont un sur l'image finale, et un avec celle du dépôt avant la correction (section 7, point 4) ; les autres ont planté sous l'émulation (section 4). Renforcé par la relecture (section 9), non rejoué sous l'émulation ; le flux le rejoue en natif |
| Le premier démarrage | de l'amorce à la santé de Next | 6,4 à 7,3 s |
| **Une confirmation, la vraie console** | `recopie_confirmee` au journal du conteneur, chaque geste | la double authentification demandée 33 à 45 ms ; allumée 14 à 66 ms ; une clé posée 13 à 22 ms ; une révocation 18 à 55 ms ; une invitation retirée 14 à 21 ms ; **une seule par geste**, aucune à l'inscription, à la connexion par le mot de passe, par le code ou par la clé |
| L'arrêt doux | `/interne/vider` puis SIGTERM | 207 à 241 ms, code 0, « litestream shut down » |
| Le redémarrage | un bail neuf, la restauration, Next | 6,3 à 6,8 s, dont la restauration 0,45 à 0,52 s (300 Ko, TXID retrouvé) ; les sessions vivantes vivent, la révoquée reste refusée, le code et la clé servent, le superadmin invite encore, l'invitation retirée reste refusée (404) |
| **La panne brutale** | une révocation confirmée (41 à 48 ms), puis tout le conteneur tué (SIGKILL), un conteneur neuf | la révocation tient |
| **La restauration à un instant** | le service « restauration », puis la console sur la lignée neuve | 3,9 à 4,8 s ; **6 sessions fermées** ; toutes refusées ensuite ; on se reconnecte par le code et par la clé |
| **L'essai 5 de bout en bout** | `sessions-migrees.mjs`, dans l'image, Postgres 17 | **23 constats sur 23**, puis la ligne finale, 94 s ; la copie 5,9 s (26 tables, 22 lignes, aucun écart), la vérification après une vraie restauration 3,9 s, le premier démarrage sous Litestream 6,5 s, le retour 4,6 s ; le journal reprend au-dessus des numéros écrits sous Litestream. Deux constats ne prouvaient rien (la session révoquée « refusée » après la copie : le cookie était effacé au premier refus ; section 9) ; corrigés, non rejoués |
| **Les parcours de Thomas sous Litestream** | `console-e2e.mjs`, 9 fichiers, chacun dans un conteneur neuf | **7 verts** : `clone-page-securite`, `clone-plancher`, `clone-compte-onglet`, `clone-oubli`, `clone-activite` ; `clone-securite` deux fois sur trois (section 4) ; `clone-adresse` à la reprise (au premier passage, Litestream a planté en cours de route). **2 en échec** : `clone-connexion` et `clone`, en échec aussi contre la console native, sans Litestream (section 7, point 3) |
| Les confirmations de ces parcours | `GET /etat` du lanceur | 15 pour un passage vert de chaque fichier (la suppression comprise), de 3 à 61 ms ; **aucun refus** |
| La reprise après chaque parcours | `POST /fin` : la base relevée, l'arrêt doux, un conteneur neuf, la base relevée de nouveau | **26 tables, aucun écart**, dans 14 passages sur 15, ceux en échec compris ; au quinzième, le conteneur neuf est mort au lancement sans un mot (Node sous l'émulation), avant que le lanceur ne retente ; l'arrêt doux 127 à 201 ms, code 0 ; la reprise 6,2 à 6,9 s |
| **La suppression d'un compte** | `clone-suppression.spec.ts` sous Litestream, puis `POST /restaurer` | le parcours vert ; **une inscription au registre**, une confirmation (35 ms) ; la restauration à un instant pris 2 s avant la suppression : le service rejoue le registre (`effacees: 1`, sur la base de TXID 5), 4,3 s ; **le compte ne revient pas** ; la reprise : aucun écart |
| Les contrôles du job `image`, rejoués | l'image finale | santé `{"ok":true,"revision":"lot7-essai"}`, `/connexion` 200, Litestream 0.5.18, la garde : 503 « SQLite en production sans recopie » |
| La construction de l'image | le Dockerfile d'essai, après le dernier changement de son contexte | 53 s, `next build` vert (140 pages), 588 Mo ; seul `e2e/` a changé ensuite, hors de l'image (`.dockerignore`) |
| La porte du clone, jointe depuis le conteneur | `fetch` vers `host.lima.internal:8787` | 401 en JSON en 0,6 s, comme depuis le poste |
| **L'essai 6 en natif** | le flux de cette PR (`console.yml`, job `image`, un vrai amd64, l'image construite par le flux), le 01.12.2026 vers 15 h 30 UTC | **40 constats sur 40, du premier coup, sans aucun réglage d'essai** ; le premier démarrage 1,5 s ; les confirmations 4 à 13 ms sur ce passage (la double authentification demandée 9, allumée 5, une clé 4, une révocation 13, une invitation retirée 4), 3 à 20 ms sur les trois passages du flux ; le redémarrage 1,4 s, dont la restauration 0,08 s ; la restauration à un instant 1,8 s, 6 sessions fermées |
| Les parcours `clone-connexion` et `clone`, réparés | la PR 321, contre la console native | verts deux fois de suite chacun ; `clone-c42`, `clone-c3`, `clone-apprendre` (le même geste réparé) et les sept autres verts (section 7, point 3) |

## 3. Les essais du plan, un par un

| Essai (plan, section 7) | Tenu ? |
|---|---|
| 1. Les deux moteurs, les réglages de SQLite, une écriture pendant un point de contrôle | **oui** : 936 et 962 ; les réglages essayés depuis le lot 2 ; le point de contrôle de Litestream, essai neuf (la date du point de contrôle déduite de la taille de la base : une borne, section 9) |
| 2. L'amorce avec le vrai binaire | **oui** : 98 sur 98 en natif dans le flux ; dans l'image, les deux échecs repris seuls (l'émulation) ; le bail retiré : sur la fausse console ; l'arrêt de la vraie Next par le même chemin (SIGTERM relayé) à chaque arrêt doux |
| 3. La porte et l'hébergement | **oui** : 292 et 58 |
| 4. Les écritures de sécurité | **oui, en partie sur la vraie console** : cinq gestes et la suppression d'un compte confirmés sur la vraie console sous Litestream ; les autres au lot 4, sur une fausse socket ; la panne brutale après l'acquittement ne perd rien (un essai qui dépend du moment du SIGKILL, section 9) ; la socket muette et la recopie retenue (lot 4) |
| 5. La migration, et la session qui survit | **oui, de bout en bout**, avec une réserve : la vraie console sur Postgres, le service de l'image, une vraie restauration, la vraie console sous Litestream ; les sessions ouvertes sur Postgres valent, le code et la clé servent. La session révoquée « refusée » ne prouvait rien (le cookie effacé au premier refus) : la comparaison des empreintes de l'outil couvrait la table `session`, et la sonde est corrigée (section 9), non rejouée |
| 6. Le parcours de bout en bout sous Litestream | **oui, en partie** : inscription, connexion, double authentification, clé, révocation, invitation, suppression d'un compte (un parcours neuf, joué une fois), chacun confirmé ; un redémarrage ; une restauration, toutes les sessions fermées, le compte supprimé absent. Les parcours de Thomas : 7 sur les 9 choisis (dont deux verts à la reprise, `clone-securite` deux fois sur trois) ; `admin` n'a pas tourné sous Litestream (il demande le serveur d'agents et l'atelier d'essai) ; six autres parcours du clone non joués. La garantie 2 du plan (14.4) n'est donc pas tenue en entier |
| 7. Le banc | **joué en partie** (section 5) : le réveil, le coût d'une confirmation, un export et la restauration depuis lui, un « remplacer » pendant des révocations ; pas la migration ni le retour arrière (le mot de passe de la branche Neon d'essai est perdu), ni l'interception du registre, ni un R2 en panne |

## 4. Estimé et à vérifier

- **Les plantages sous l'émulation.** Sur ce poste, Litestream ou Node ont planté une douzaine de fois en tout (des paniques de Go : « found pointer to free object », « expression too large » sur une expression régulière constante, « illegal use of non-zero Builder copied by value », des pointeurs nuls ; des erreurs de segmentation de Node), chaque fois repris seuls et verts ensuite. Au service « restauration », quatre plantages de Litestream sur quatre sans `GODEBUG=asyncpreemptoff=1`, trois réussites sur trois avec (un petit relevé, gardé dans les journaux de la session, pas dans un fichier de mesure ; la phase 3 avait écrit que ce réglage n'y changeait rien). Ce réglage n'est qu'un réglage d'essai sous qemu : l'image ne le porte pas. **Très probablement l'émulation** : en natif, l'essai 6 passe du premier coup aux trois passages du flux, et la suite de l'amorce aussi.
- **`clone-securite`, un passage sur trois en échec sous Litestream** : après le code de l'application, la page n'a pas quitté `/connexion/code` dans les 5 s du parcours ; aucun message d'erreur à l'écran. Les journaux de la console n'étaient pas relevés pour ce passage. Contre la console native, il passe (la PR 321). **À vérifier** : le flux ne joue pas les parcours du clone, et le banc n'a pas de porte du clone ; à rejouer à la bascule.
- **Une confirmation sur la plateforme** : ici 13 à 66 ms sous l'émulation (3 à 61 ms dans les parcours), 3 à 20 ms en natif dans le flux, la réserve et son R2 simulé dans le même conteneur. Au banc, **estimé par différence** (section 5) : environ 300 à 350 ms. Le plan comptait « quelques dizaines de millisecondes » (section 6 du plan) : c'est environ dix fois plus.
- **L'interception `effacements.megga.internal` sur la plateforme** : essayée par le même contrat, pas par le vrai Worker. Le mécanisme est celui de `r2.megga.internal` et `exports.megga.internal`, en production pour l'atelier et les clients, et de `courriel.interne` pour la console. **Si elle manque, la suppression d'un compte efface d'abord le clone à la porte** (son instance, sa clé, sa ligne de l'annuaire ; `api/clone/effacer`), puis refuse (503) au registre : le compte reste, son clone est parti (le lot 4 le dit, section 1.2). Tant qu'elle n'est pas vue sur la plateforme, chaque suppression risque ce demi-effacement (section 8, décision 4).
- **Un R2 en erreur sur la plateforme** : essayé comme une recopie retenue (lot 4), pas comme une réponse 5xx du vrai R2.
- **Le réveil sur la plateforme** : 6,3 à 7,3 s sous l'émulation, 1,4 à 1,5 s en natif dans le flux (la restauration 0,08 s) ; au banc, 9,4 s après l'activation et 14,6 s après un dégel, **pour une base de 14 Ko** (la base de Neon pèse 9 Mo, D4) ; un « remplacer » coupe environ 3 minutes (M7, un seul passage).
- **L'essai 5 ne tourne pas dans le flux** : il lui faudrait `pg` hors de l'image et un Postgres ; la migration de bout en bout du flux (job `amorce`) et l'aller et retour du lot 6 en couvrent les morceaux.

## 5. L'essai 7, le banc : joué le 01.12.2026

Sur l'accord écrit de Julien (« Oui, le banc »), de 15 h 49 à 16 h 30 UTC environ, puis le gel final (une route d'administration : 200, conteneur arrêté ; non relevé dans le JSON). Le relevé : [mesures/banc-console-2026-12-01.json](mesures/banc-console-2026-12-01.json) (ses clés `lieu`, `date`, `versions` et `notes` ajoutées à la main, l'adresse du banc retirée) ; le scénario : `banc/scenario_phase6.mjs`, renforcé ensuite par la relecture (section 9). Des comptes fabriqués, aucune donnée réelle.

**Ce qui a été fait**
- **La console du banc déployée** : `megga-console-banc` (`console/hebergement/wrangler.banc.jsonc`), sur `workers.dev`, sans aucune route de production, sur le seau du banc (`megga-agents-banc`, sous `console/…`), le conteneur `basic` en juridiction UE. Trois versions : `0bba6726`, `363b3e90`, puis `67a29bf6` pour M7. L'image est celle de la console, construite sur ce poste par le Dockerfile d'essai (l'étage de construction en arm64, comme aux lots 2 à 7 : en amd64 émulé, `next build` manque de mémoire) ; l'étage final est celui de la production.
- **Ses deux secrets d'essai** (`BETTER_AUTH_SECRET`, `ADMIN_TOKEN`), tirés au hasard, envoyés avec la version (`--secrets-file`), jamais affichés ; gardés sur ce poste dans `~/.megga/banc-console/` (0600), à part de la clé de production, en JSON depuis la relecture (wrangler remplace les valeurs d'un fichier .env par les variables du shell du même nom).
- **Une clé d'essai des exports à elle** (`857c3cc2880836dd`, par `python -m noyau.sauvegarde cles`) : la clé d'essai du banc de la phase 5 a disparu avec le dossier temporaire de sa session. Sa clé privée est rangée au même endroit.
- **Une entrée propre au banc** (`console/hebergement/src/banc.js`) : le Worker de la console ne sait pas passer à l'option B une console sans base Neon (elle y passe par sa migration). L'entrée du banc ajoute une seule route, `POST /admin/console/base/activer`, qui appelle `activerOptionB`, la méthode de la porte pour une cellule qui naît sur l'option B (elle vit dans `AgentClient`, empruntée telle quelle). Elle n'entre jamais en production : avant D9, l'adresse Neon de la console est un secret du Worker, que `activerOptionB` ne voit pas, et la console de production basculerait sur une base vide. Huit essais la gardent, dont la configuration de production qui n'y renvoie jamais ; depuis la relecture, la méthode du banc refuse elle-même une adresse Neon, le gel, et ne redémarre pas une console déjà active.

**Mesuré** (les durées côté client comprennent l'aller et retour depuis le Mac jusqu'à Cloudflare) :

| | Mesure | Résultat |
|---|---|---|
| M1 | **le premier réveil** : l'activation d'une console neuve (une application de conteneurs neuve, une lignée vide) | l'activation 104 ms ; la console sert **9,4 s** après |
| M1 | le réveil après un gel | le gel 0,8 s (la page d'attente pendant) ; après le dégel, la console sert en **14,6 s** (la base restaurée depuis R2) |
| M2 | **le coût d'une confirmation** : 12 révocations confirmées contre 12 lectures des sessions, le même compte, les mêmes appareils | la lecture : 152 ms en médiane, 235 ms au plus ; la révocation confirmée : 517 ms en médiane, 611 ms au plus (avec 12 mesures, le 95e centile est le maximum). **Estimé par différence de médianes** : la confirmation coûte environ 350 ms ; la durée `recopie_confirmee` du conteneur n'a pas été relevée au banc. La double authentification demandée : 1 037 ms (elle vérifie aussi le mot de passe) ; allumée : 436 ms. Les 12 sessions révoquées sont refusées ; aucune alerte. La connexion par le code (jusqu'à 12,3 s) compte les attentes de la limite de débit de Better Auth |
| M2 et M7 | **le seuil** (une seconde au 95e centile, décidé par Julien le 01.12.2026) | sur les 55 révocations acquittées de M7 : 465 ms en médiane, 854 ms au 95e centile, 945 ms au plus (8 au-dessus de 611 ms) ; tout reste sous une seconde, mais près du seuil, depuis le Mac. La mesure qui compte se fait au lot 8, sur le journal (section 8, décision 3) |
| M5 | un export | 0,94 s ; 13 997 octets, 31 lignes |
| M5 | **la restauration depuis cet export** (la clé de données ouverte sur ce poste par la clé d'essai) | la demande 0,3 s ; la console sert de nouveau **31,6 s** après ; les sessions d'avant et d'après l'export sont fermées ; la reconnexion (mot de passe, puis le code) marche |
| M7 | **un « remplacer » pendant des révocations confirmées** (une image neuve : seule une étiquette change) | le déploiement 25 s ; 60 révocations prévues, une tous les 3,1 à 3,8 s hors de la coupure : 56 tentées, **55 acquittées, aucune perdue** (17 acquittées avant la coupure ; les autres sur la console revenue, vérifiées sur elle, sans relire R2) ; une refusée (503) qui a tenu ; 4 non tentées (la console injoignable) |
| M7 | **l'indisponibilité pendant le « remplacer »** | **entre 3 min et 3 min 15 s environ** (de 57 s à 251 s après le début du déploiement, un relevé toutes les 47 s pendant la coupure : 30 s de délai pour la session et 15 s pour la santé côté client), **un seul passage**. Une visite y attend une minute avant la page d'attente (`ATTENTE_VISITE_MS`, lu dans le code, pas observé) |

**Pas mesuré, et pourquoi** :
- **M6** : pas au premier passage (la branche d'essai des phases 4 et 5 porte des copies de vraies données) ; **joué ensuite, sur la décision 1 de Julien** (ci-dessous, « M6 »).
- **M3, l'interception du registre** : une suppression de compte demande un clone, donc la porte du clone et des codes par e-mail, absents du banc. Proposé au lot 8 (section 6).
- **M4, un R2 en erreur** : le vrai R2 ne se met pas en panne sur commande ; il faudrait une réserve d'essai qui refuse, du code du banc à écrire.

**M6, joué ensuite** (décision 1 de Julien, le 01.12.2026, de 17 h 45 à 18 h 00 UTC environ). Le relevé : [mesures/banc-console-m6-2026-12-01.json](mesures/banc-console-m6-2026-12-01.json).
- **La branche** `m6-banc` du projet Neon `megga-console` : **le schéma seul** (aucune donnée de la production), Postgres 18, 26 tables, aucune suppression automatique. Créée par Claude dans le navigateur de Julien, à sa demande ; le mot de passe de son rôle changé sur cette branche seulement (l'opération « Apply config » de Neon le montre), sans être vu ; son adresse directe recopiée du presse-papiers vers `~/.megga/banc-console/neon-m6.url` (0600), jamais affichée. Le scénario refuse une adresse « -pooler » et une adresse de `.env.local`.
- **La console du banc remise sur Neon** par une seconde route propre au banc, `POST /admin/console/base/repartir-sur-neon` (`src/banc.js`, version `cd5bef9e`, étiquette `m6-route`) : la fin d'un retour arrière sans sa copie (la lignée de l'option B abandonnée, une lignée neuve), sous le gel d'une personne, le conteneur arrêté, l'adresse déjà rangée dans l'objet (D9). Le retour arrière ne le pouvait pas : il exige les empreintes d'une copie. Quatre essais de plus (l'hébergement : 62 sur 62) ; la classe de production n'a pas la méthode.
- **Puis les constats de l'essai 5, sur la plateforme** : un superadmin (sa double authentification, sa clé d'accès), des sessions ouvertes, une révoquée, un second membre ; la migration ; le retour ; une seconde migration.

| | Mesure | Résultat |
|---|---|---|
| M6 | **la migration** (de « migrer » à la bascule) | **66 s** : la copie par le service 4,2 s (26 tables, 54 lignes, aucun écart), la vérification après une vraie restauration depuis R2 5,7 s (aucun écart) ; le reste, les démarrages des conteneurs et la recopie. Puis la console sert **10,9 s** après le dégel |
| M6 | **les sessions à travers la bascule** | les sessions ouvertes sur Neon restent valables, la révoquée reste refusée ; le code et la clé posés sur Neon servent ; une révocation confirmée sous l'option B : 577 ms (depuis le Mac) ; un compte neuf sous l'option B ; aucune alerte, un écart de recopie de 1,9 s au plus |
| M6 | **le retour arrière** | **12,7 s** (le service 7,6 s, 63 lignes, aucun écart) ; la console sert **7,4 s** après le dégel. Sur Neon, la révocation faite sous l'option B tient, les sessions ouvertes sous l'option B vivent, le compte né sous l'option B se connecte, la clé sert ; le journal reprend au-dessus des numéros écrits sous l'option B (16, puis 21, sans doublon) |
| M6 | **la seconde migration** | **81 s** (68 lignes, aucun écart) ; la console sert **11,9 s** après le dégel ; les mêmes sessions vivantes et refusées. La console du banc finit sur l'option B, gelée, sans conteneur ni alerte (décision 2) |

**Ce que M6 ne dit pas** : une base de 54 à 68 lignes ; la copie de la console de production (33 Mo chez Neon, tout compris) prendra plus longtemps, non mesuré. Une coupure de migration, au banc : le gel, 30 s d'attente (trouvaille 5), environ 70 à 80 s jusqu'à la bascule, puis 11 à 12 s jusqu'à la console servie : **environ 2 minutes pour cette taille**.

**Trouvé par le banc** :
1. **Après le « remplacer », le conteneur annonçait l'ancienne révision (estimé, pas prouvé).** Après coup, `GET /admin/console/base` rendait la version `67a29bf6` et l'étiquette `m7-remplacer`, et une seule instance tournait, sur la version 2 de l'application de conteneurs (`wrangler containers instances`) ; mais `/api/sante` annonçait `c40b2e4a`. Rien de cela n'est dans le relevé, et le scénario a seulement noté que la console « neuve » n'avait pas annoncé l'étiquette en 10 minutes. Trois lectures restent ouvertes : la plateforme a relancé le conteneur avec les réglages de son démarrage précédent ; ou un objet encore sur l'ancien code l'a relancé ; ou la valeur de l'image a servi. Si la première est la bonne, un secret ou une variable livré par un « remplacer » n'atteint pas le conteneur avant un redémarrage par l'objet, ce qui contredit `docs/console-en-ligne.md` (le « remplacer » pour faire prendre un secret). **À vérifier** : rejouer M7 sur le banc avec le scénario renforcé (l'état de l'objet relevé à chaque tour, puis un gel et un dégel) et une vraie variable changée.
2. **Un « remplacer » a coupé la console environ 3 minutes** (un seul passage) : bien plus qu'un redémarrage par l'objet (9 à 15 s au banc). Les gestes acquittés ont tenu, mais tout le monde voit la page d'attente. Chaque mise en production qui change l'image passe par un « remplacer » : à décider (section 8, décision 5).
3. **Un Worker neuf a répondu 404 dans sa première minute** (vu une fois) : une page de Cloudflare, pas le Worker. Une action d'administration juste après un premier déploiement doit attendre que le Worker réponde.
4. **La console du banc ne pouvait pas naître sans Neon** (la route `activer` absente) : réglé par l'entrée du banc, jamais en production.
5. **Un service lancé juste après l'arrêt de la console n'a pas démarré** (M6, premier passage) : « There is no container instance that can be provided to this Durable Object, try again later » (le journal de la plateforme, lu dans le tableau de bord de Cloudflare), le service « migration » demandé moins d'une seconde après l'arrêt ; l'objet a conclu « aucun compte rendu du service de migration », la copie en échec, rien d'abîmé (la console restée sur Neon, sans bascule). Avec 30 s d'attente après l'arrêt, les trois passages ont démarré. La production a la même limite (`max_instances: 2`). **Pour le lot 8** : le déroulé attend après le gel avant « migrer » ; ou l'objet réessaie le démarrage d'un service sur cette erreur au lieu de conclure (du code de la porte, à décider).

**Laissé en place** : le Worker `megga-console-banc`, **gelé, sans conteneur** (aucun coût de conteneur), sur l'option B après M6, ses deux secrets, ses objets sous `console/` dans le seau du banc ; la clé d'essai, les secrets et l'adresse de la branche dans `~/.megga/banc-console/`. La console du banc est gardée jusqu'à la fin du lot 8 (décision 2). **La branche Neon `m6-banc`** (des comptes fabriqués, en lecture seule par défaut depuis la seconde migration) : l'objet du banc garde son adresse pour un retour arrière. Leur suppression attend l'accord écrit de Julien.

## 6. Ce qui attend le lot 8

- **Le déroulé 13** reprend ce que le lot 4 lui laisse (un R2 indisponible fait refuser les gestes de sécurité, 503, sans couper les connexions ; la suppression d'un compte dépend du registre de l'objet ; une restauration ferme toutes les sessions et ne couvre pas les gestes faits depuis l'instant choisi). Il ajoute :
  - **M3 en premier geste après le dégel** : une suppression de compte d'essai (204, et le registre qui grandit d'un), et l'alerte `recopie_effacements` lue ; jusque-là, une suppression peut effacer le clone et garder le compte (section 4) ;
  - **un geste confirmé** par Julien (une révocation, sa double authentification), lu dans les journaux (`recopie_confirmee`) ;
  - **l'alerte sur `amorce_litestream_mort`** : si Litestream meurt seul, l'amorce arrête la console (voulu, lot 2) ; sur la plateforme, la veille de l'objet la relance (au plus 4 minutes, lu dans le code) ; vu ici sous l'émulation (`clone-adresse`, premier passage) ;
  - **après un « remplacer »**, vérifier la révision de `/api/sante` (section 5, trouvaille 1, à vérifier) ;
  - **chaque « remplacer » coupe la console environ 3 minutes** (un passage au banc) : l'étape 1 du déroulé (le déploiement de l'image avant la bascule) est une coupure de plus à annoncer, en plus du gel.
  - **la migration elle-même** (M6) : après le gel, attendre que le conteneur soit arrêté puis environ 30 s avant « migrer » (section 5, trouvaille 5) ; compter environ 70 à 80 s jusqu'à la bascule pour une petite base, plus pour celle de la production ; le retour arrière, environ 13 s au banc.
- **Le premier déploiement en « remplacer »** : l'image a changé depuis la console en ligne (lots 4 et la PR 316). Rien de ce lot ne change l'image.
- **Les parcours de Thomas** comme garantie de la bascule (plan, 14.4, garantie 2) : sept passent sous Litestream ; les deux qui échouaient sur `main` sont réparés par la PR 321 (verts contre la console native) ; `admin` et six parcours du clone restent à jouer sous Litestream. À rejouer une fois les deux PR fusionnées.
- **Les chiffres du banc** (section 5) : une confirmation estimée à 300 à 350 ms ; un réveil de 9 à 15 s pour une base de 14 Ko ; un « remplacer » qui coupe environ 3 minutes.

## 7. Le mode de défaillance que j'aurais manqué

Cherché en attaquant le lot avant ce compte rendu, puis complété par la relecture (section 9).

1. **J'ai d'abord lu de travers un échec.** `clone-connexion` restait bloqué sur « Presque fini » ; j'ai cru à un menu du pays ouvert trop tôt sous une console lente. Rejoué contre la console native : le même blocage, et Playwright dit la vraie cause, un clic sur un « Continuer » éteint (`aria-disabled`) qu'il attend sans fin. Un échec ne s'attribue ni à l'option B ni à l'émulation avant d'être rejoué sans elles.
2. **Aucun parcours de Thomas ne supprimait un compte.** `clone-compte-onglet` vérifie au contraire qu'une suppression est refusée (401). D'où `clone-suppression.spec.ts`, puis la restauration d'avant la suppression, qui ne ramène pas le compte. Il ne prouve pas que le clone est effacé à la porte (section 9).
3. **Deux parcours de `main` échouaient, et le flux ne le voit pas** (`clone-connexion`, `clone`) : le flux ne joue jamais les parcours du clone. Réparés par la PR 321, à la demande de Julien ; le même geste réparé dans `clone-c42`, `clone-c3` et `clone-apprendre`.
4. **J'ai d'abord lancé l'amorce du dépôt, pas celle de l'image.** Vu quand le service « migration » a cherché l'outil construit, qui n'existe que dans l'image. Corrigé, et tout rejoué.
5. **Mes propres essais disaient plus qu'ils ne prouvaient** (trouvé par la relecture) : une session révoquée « refusée » parce que le navigateur d'essai avait effacé son cookie au premier refus ; une restauration « à un instant » sans écriture durable après l'instant ; un lanceur qui ne pouvait pas échouer ; une invitation retirée jugée sur « autre chose que 200 ». Corrigés (section 9) ; le flux rejoue l'essai 6 en natif.
6. **Le chiffre du seuil, puis la conclusion avant la décision** : j'avais écrit « D3 tient » sur 12 mesures, avant que Julien ait fixé le seuil, alors que M7 montre 8 révocations sur 55 au-dessus des 611 ms annoncés.
7. **Le banc pouvait viser la production** : le scénario lançait une commande de déploiement donnée telle quelle, sans vérifier la configuration ni le résultat ; un `-c` oublié aurait redéployé `megga-console`, et avec le fichier .env des secrets, posé ceux d'essai en production. Corrigé : le scénario compose et vérifie lui-même le déploiement du banc.
8. **Ce que seul le banc pouvait montrer** : un « remplacer » coupe la console environ 3 minutes, et la révision annoncée ensuite était l'ancienne (section 5).
9. **Les fichiers d'essai perdus** : la clé d'essai du banc et le mot de passe de la branche Neon d'essai vivaient dans des dossiers temporaires, vidés au redémarrage du Mac. Les fichiers du banc de ce lot sont rangés dans `~/.megga/banc-console/`.
10. **Le Mac a manqué de place pendant l'essai** : la mémoire d'échange a grossi jusqu'à 10,7 Go et pris les 8 Go libres du disque ; deux commandes n'ont pas pu démarrer. Rien n'a été perdu.
11. **Le coût caché** : l'essai 6 ajoute 73 à 89 s au job `image` du flux (mesuré, trois passages) ; il ne tourne que sur les PR qui touchent les chemins de `console.yml`.

## 8. Ce que Julien doit décider

1. **M6 sur le banc** : sur une branche du projet Neon de la console (`megga-console`), avec des comptes fabriqués, l'adresse tapée en masqué ; plutôt que la branche des phases 4 et 5, qui porte des copies de vraies données (Four Seasons comprise). Ou s'en tenir à l'essai 5 local et à la phase 5. **Décidé par Julien le 01.12.2026 : M6 sur une branche du projet `megga-console`, sans ses données.** **Joué le même jour : vert** (section 5, « M6 ») ; la branche `m6-banc` créée dans son navigateur, à sa demande ; sa suppression demande un accord écrit à part.
2. **La console du banc** (gelée, sans conteneur) : la garder pour rejouer M7 (section 5, trouvaille 1) et pour le lot 8, ou la supprimer avec ses objets du seau du banc (un accord écrit à part). **Décidé par Julien le 01.12.2026 : la garder, gelée, jusqu'à la fin du lot 8** (essayer « geler, remplacer, dégeler », vérifier qu'un secret livré par un « remplacer » atteint le conteneur, rejouer M7) ; sa suppression viendra ensuite, sur un accord écrit à part.
3. **Le seuil du recours de l'ADR-004** : une seconde au 95e centile pour une confirmation (proposé). Au banc, la révocation entière (depuis le Mac) : 854 ms au 95e centile, 945 ms au plus ; la confirmation seule, estimée à 300 à 350 ms. Le plan comptait quelques dizaines de millisecondes. **Décidé par Julien le 01.12.2026 : une seconde au 95e centile pour la confirmation seule**, mesurée au lot 8 sur la vraie console par le champ `ms` des lignes `recopie_confirmee` du journal ; en dessous, D3 reste ; au-dessus, le recours D1 s'ouvre.
4. **Les suppressions de compte tant que M3 n'est pas vu sur la plateforme** : les fermer jusqu'au premier essai réussi après la bascule ; ou inscrire au registre avant d'effacer le clone à la porte (un changement de la route, avec Thomas) ; ou accepter le risque d'un demi-effacement le temps de l'essai. **Décidé par Julien le 01.12.2026 : accepter le risque le temps de l'essai.** Aucun code à changer ; M3 est le premier geste du lot 8 après le dégel, puis l'alerte `recopie_effacements` est lue (section 6).
5. **Les « remplacer » en production** : chacun coupe la console et `app.megga.ai` environ 3 minutes (un passage au banc) ; les accepter aux heures creuses et les annoncer, ou essayer d'abord sur le banc « geler, remplacer, dégeler ». **Décidé par Julien le 01.12.2026 : les deux.** D'ici le lot 8, chaque mise en production qui change l'image de la console se fait aux heures creuses et s'annonce à l'équipe ; au lot 8, « geler, remplacer, dégeler » est essayé sur la console du banc : si la coupure descend vers celle d'un redémarrage, cet ordre devient la façon de déployer la console, sinon les heures creuses restent.
6. **Les deux parcours du clone en échec sur `main`** : réparés dans la PR 321, à fusionner sur le « Fusionne et déploie » de Julien. Plus tard : les parcours du clone joués dans le flux (il lui faudrait la porte du clone en local).
7. Les décisions du lot 4 (son rapport, section 7, points 1, 2, 3, 6 et 7). **Décidé par Julien le 01.12.2026 : les cinq propositions** (« Oui, les cinq »). Les points 1 et 2 ne demandent rien ; les points 3, 6 et 7 (les tables qu'un compte supprimé laisse, le compte défait à l'inscription par le registre, la session fermée après 5 mauvais codes confirmée) vont dans une PR à part, avec Thomas.

## 9. La relecture du 01.12.2026 (demandée par Julien)

Quatre relectures indépendantes, chacune sur un angle, sans mes conclusions : la console du banc et son scénario ; ce que prouvent les essais dans l'image ; les parcours Playwright (la PR 321 et `clone-suppression`) ; ce compte rendu. Chaque constat retenu a été vérifié dans le code.

**Corrigé dans le code** :
- la sonde de session ne garde plus les cookies d'une réponse, et seule une réponse 200 sans session vaut un refus (un 503 ou un 500 est une erreur) ; l'invitation retirée doit rendre 404 ;
- la restauration à un instant est prouvée : un compte né après l'instant n'existe plus, un défi de double authentification en cours ne vaut plus, et le service doit avoir fermé au moins cinq sessions et un jeton ;
- le faux registre d'effacements suit le contrat du Worker (404, 400, 200 `{nouvelle}`, 503 sur un refus de la réserve) ; le nettoyage tourne dans l'ordre, chaque crochet à part ;
- le garde du Postgres local refuse une adresse qui porte des paramètres (`?host=` l'emportait sur l'hôte) ;
- le lanceur des parcours sous Litestream rend 409 et sort en échec quand la reprise perd quelque chose, quand l'arrêt n'est pas doux, ou quand une restauration ramène le compte ; il tue tout le groupe d'un conteneur relancé ;
- l'étape du flux est bornée à 15 minutes ;
- le scénario du banc compose lui-même le déploiement sur la configuration du banc (vérifiée), sans les variables du shell, et exige qu'il réussisse ; il lit tous les jetons avant, relève l'état de l'objet à chaque tour, relit la base depuis R2 par un gel et un dégel avant le verdict, et sépare les révocations tentées, refusées et illisibles ; il exige les résultats de M2 et M5 (M5 avec un compte né après l'export, qui ne doit pas revenir) ; il vise l'adresse exacte du banc ; le compte d'essai va dans `~/.megga/banc-console/` ; les secrets en JSON ;
- la méthode `activer` du banc garde elle-même (une adresse Neon, le gel, une console déjà active) ; l'essai de la configuration refuse aussi `script_name`, `services` et les adresses de production ;
- `clone-suppression` attend la redirection de la page au lieu de la croiser, lit le code de preuve par son texte, et prouve d'abord que le mot de passe ouvrait une session ; la configuration sous Litestream refuse un autre port que 3311 ;
- la PR 321 : l'avatar attendu 15 s au plus ; après le clic forcé sur le bouton éteint, aucune requête de code ni d'inscription ne doit partir.

**Non rejoué après la correction** : les scénarios dans l'image (le flux rejoue l'essai 6 en natif ; l'essai 5 et le lanceur des parcours ne tournent que sur un poste), et le banc (M7 serait à rejouer avec le scénario renforcé).

**Laissé, avec la raison** :
- la preuve que le clone est effacé à la porte dans `clone-suppression` : la porte du clone n'est pas dans ce dépôt ; à ajouter avec elle ;
- la fenêtre de preuve jouée dans la suppression (le refus puis le code puis la reprise) : la preuve est donnée avant, par la route ; couvert en partie par les essais de la route ;
- la confirmation « attendue » par la réponse : vérifiée par les essais du lot 4, pas par un essai déterministe sous Litestream ;
- le point de contrôle de l'essai 1 daté par la taille de la base, une borne.

## 10. Les risques

| N° | Risque | Ce qui change |
|---|---|---|
| R63 | Le réveil se voit sur `app.megga.ai` | **plus fort** : un « remplacer » a coupé environ 3 minutes au banc ; à chaque mise en production qui change l'image (décision 5 : heures creuses et annonce, puis « geler, remplacer, dégeler » essayé au lot 8) |
| R65 | Un « remplacer » pendant une écriture | **réduit et mesuré** : 55 révocations acquittées, aucune perdue, sur un passage |
| neuf | La suppression d'un compte efface le clone puis refuse au registre si l'interception manque sur la plateforme | décision 4 (risque accepté par Julien le 01.12.2026) ; M3 en premier geste du lot 8 |
| neuf | Un secret ou une variable livré par un « remplacer » n'atteint pas le conteneur | estimé ; à vérifier sur le banc |
| neuf | Un service (migration, restauration) lancé juste après l'arrêt de la console ne démarre pas (« no container instance ») | réduit au banc par 30 s d'attente ; au lot 8, le déroulé attend, ou l'objet réessaie (section 5, trouvaille 5) |
| neuf | Le banc déployé avec la configuration de production | réduit : le scénario compose et vérifie le déploiement ; toujours `-c` à la main |

Rien n'est fusionné ni déployé : seulement sur « Fusionne et déploie » de Julien.
