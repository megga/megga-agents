# Phase 6, lot 8 : le déroulé 13 de la bascule de la console, et ses essais sur le banc

Le 01.12.2026. Branche `megga/base-phase-6-lot-8`, partie de `main` à `e2c9cf42`. Le plan : [phase-6.md](https://github.com/megga/megga-agents/blob/megga/base-phase-6-console-plan/docs/base-cloudflare/phase-6.md) (branche `megga/base-phase-6-console-plan`, PR 291), sections 8, 9 et 10 (le lot 8) ; les comptes rendus des lots 1 à 7, surtout [phase-6-lot-4.md](phase-6-lot-4.md) (section 7) et [phase-6-lot-7.md](phase-6-lot-7.md) (section 8, les décisions de Julien) ; les règles : [prompt.md](prompt.md).

**Rien n'est basculé ni déployé en production.** Aucun secret posé, aucune écriture chez Neon, aucune lecture de Neon. La production a seulement été lue (section 2). **Le banc** : sur l'accord écrit de Julien (« Oui, le banc », le 01.12.2026), la console du banc `megga-console-banc` a été dégelée, déployée quatre fois avec des images déjà dans son registre, puis regelée, sans conteneur, comme avant (section 3). La branche Neon `m6-banc` n'a pas été touchée.

Chaque fait porte sa source : **lu** (le fichier, la commande), **mesuré** (la commande, le lieu, la date), **estimé**, **à vérifier**.

## 1. Ce qui est fait

| Fichier | Ce qu'il fait |
|---|---|
| `docs/base-cloudflare/deroules.md`, section 13 (neuve) | **le déroulé 13** : qui fait quoi, les préalables, l'annonce, la branche de l'instant, le gel, le droit d'écriture retiré, la migration et son suivi, le dégel, les premiers gestes (M3 d'abord, décision 4), la surveillance et le seuil de la décision 3, le retour arrière, puis ce qui vaut après la bascule (R2 indisponible, le registre, la restauration, les déploiements) |
| `banc/scenario_phase6.mjs` | l'étape `sous_gel` (« geler, remplacer, dégeler », décision 5) ; `BANC_IMAGE` (une image du registre du banc, rien construit sur le poste) ; `BANC_DO_IMMEDIAT` (l'option des objets, section 5) ; la garde de la configuration corrigée (elle refusait le banc, section 9) ; le réessai du 409 d'après un déploiement ; les révocations notées avant le verdict de M7 |
| `scripts/suivre_migration.py`, `tests/test_suivre_migration.py` (neuf) | le journal de pilotage suit aussi la console (`console`, `/admin/console/base` de son propre Worker) |
| `scripts/seuil_confirmations.py`, `tests/test_seuil_confirmations.py` (neufs) | la décision 3 : le 95e centile du champ `ms` des lignes `recopie_confirmee`, lu dans un export du journal ; sortie 0 sous une seconde, 1 au-dessus |
| `.github/workflows/deployer-console.yml` | « remplacer » passe `--durable-objects-code-update-mode immediate`, et échoue si l'application de conteneurs n'a pas changé (section 5 ; **un commit à part, à garder ou retirer par Julien**) |
| `docs/console-en-ligne.md` | le déploiement et la prise d'un secret, d'après ce que le banc a montré |
| `docs/base-cloudflare/mesures/banc-console-lot8-2026-12-01.json` (neuf) | le relevé du banc : des durées, des statuts, des comptes, sans adresse ni secret |

## 2. La production aujourd'hui (lu le 01.12.2026, vers 21 h UTC)

| Fait | Comment | Valeur |
|---|---|---|
| La console en service | `curl https://console.megga.ai/api/sante` | `{"ok":true,"revision":"69f46ce"}` |
| Les derniers déploiements | `gh run list --workflow deployer-console.yml`, puis les journaux | quatre « remplacer » depuis `main` (12 h 33, 14 h 00, 14 h 44, 20 h 04 UTC), le dernier `69f46ce` ; le précédent « remplacer », `b6f9ffa`, du flux d'avant le lot 3 |
| L'application de conteneurs | `wrangler containers info` | version 49, mise à jour à 20 h 07 UTC, `max_instances: 2`, l'observabilité des journaux allumée, une instance active |
| Les secrets du Worker `megga-console` | `npx wrangler secret list --name megga-console` (les noms seuls) | **pas d'`ADMIN_TOKEN`** ; `CONSOLE_BASE_URL` posée (le secret du Worker d'avant D9) |
| `main` par rapport à la production | `git log 69f46cea..origin/main` | le paiement (PR 319, `0005399c`, pas déployé) avec une **28e table** (`admin_clone_remboursement`) ; les alertes de la porte (PR 330), que le Worker de la console embarque aussi ; le lot 7 (essais, banc) ; les PR 331 et 332 (le clone) |

Ce que cela tranche :
- **L'image de l'option B est déjà en service** (`69f46ce` : les lots 1 à 6, le lot 4, les PR 316 et 329). L'étape 1 du plan (section 8 : « l'image de l'option B déployée en remplacer avant la bascule ») est faite. La bascule n'a besoin d'aucune image neuve.
- **Sans `ADMIN_TOKEN`, aucune route d'administration de la console ne répond** : ni l'état, ni le gel, ni D9. C'est le premier préalable (déroulé 13, préalable 2). Aujourd'hui, personne ne peut geler la console par sa route.
- **Le retour arrière refuse un Neon dont le schéma diffère de la liste de l'image** (lu, `console/migration/schema.ts`, `exigerListe`, appelé par `revenir`). Si `main` (28 tables) part après une bascule faite sur `69f46ce` (27 tables), Neon n'a pas la 28e et le retour est impossible sans écrire chez Neon. D'où la décision 1 (section 7).

## 3. Mesuré, sur le banc

Le 01.12.2026, de 21 h 23 à 22 h 57 UTC environ, depuis le Mac de Julien (Node 26.13.0, wrangler 4.162.0), vers `megga-console-banc` (conteneur `basic`, juridiction UE ; des comptes fabriqués). Le relevé : [mesures/banc-console-lot8-2026-12-01.json](mesures/banc-console-lot8-2026-12-01.json). Les durées côté client comprennent l'aller et retour depuis le Mac. Les images : `67a29bf6` et `cd5bef9e`, celles du lot 7, déjà dans le registre du banc ; chaque passage demande l'autre. « Différé » : le comportement par défaut des objets (section 5) ; « immediate » : `--durable-objects-code-update-mode immediate`.

| | Mesure | Résultat |
|---|---|---|
| B0 | l'état du banc avant | gelé depuis le lot 7, sans conteneur, sur l'option B (lignée 5), aucune alerte |
| B1 | le dégel | la console sert en **8 s** |
| B2 | **« geler, remplacer, dégeler », objets en différé** (`sous_gel`, premier passage) | le gel 0,77 s, le conteneur arrêté à 0,85 s ; le déploiement fini à 16,9 s ; **l'objet sur le nouveau code à 312,8 s** (5 min 13 s) ; la console servie 7,0 s après le dégel, avec la révision neuve ; **coupure : 5 min 20 s**. Les 3 sessions révoquées avant le gel restent refusées, les 3 autres vivent ; une révocation confirmée après : 529 ms |
| B3 | **le même, objets en « immediate »** (second passage) | le gel 0,81 s ; le déploiement fini à 16,2 s ; l'objet neuf à 33,3 s (17,2 s après le déploiement) ; la console servie 6,8 s après le dégel, la révision neuve ; **coupure : 40,1 s**. Les mêmes constats de sessions ; une révocation après : 612 ms |
| B4 | **M7 rejoué : un « remplacer » sans gel, objets en « immediate », une vraie image changée** | le déploiement 15,6 s ; l'objet neuf à 12,9 s ; le conteneur vu vivant à 50,0 s, arrêté à 52,9 s ; la console neuve servie à 61,0 s avec la révision neuve ; **coupure : 11 s au plus**. Le verdict a échoué : le gel du verdict a reçu 409, servi par un Worker encore ancien alors que l'objet était neuf ; les révocations, gardées en mémoire seulement, sont perdues pour le relevé (section 9) |
| B5 | **M7 rejoué une seconde fois** (le scénario corrigé), objets en « immediate » | wrangler a répondu « No changes to be made » pour l'application de conteneurs : **l'image n'a pas changé** (section 4). Ce passage mesure le seul changement de code de l'objet : l'objet neuf à 9,8 s ; **aucune coupure** (au plus 3,4 s entre deux révocations) ; 60 tentées, **59 acquittées** (453 ms en médiane, 620 ms au 95e centile, 737 ms au plus, depuis le Mac), **1 refusée (503) à 9,2 s, au moment où l'objet a changé de code** ; après un gel et un dégel (la base relue depuis R2) : **aucune acquittée perdue**, la refusée refusée aussi |
| B6 | le regel | 200 ; l'arrêt doux : le vidage 45 ms, l'arrêt 250 ms ; sans conteneur, aucune alerte |

**Mesuré ailleurs** :

| Quoi | Comment | Résultat |
|---|---|---|
| Le flux « remplacer » de la production, du lancement à l'application de conteneurs modifiée | les journaux des quatre déploiements du 01.12.2026 (`gh run view --log`) | 1 min 49 s, 2 min 6 s, 2 min 11 s, 2 min 25 s |
| Le journal de pilotage, mode console | `pytest tests/test_suivre_migration.py`, un faux Worker local | 2 sur 2 : il lit `/admin/console/base` seulement, avec le jeton donné, et ne l'écrit jamais |
| L'outil du seuil | `pytest tests/test_seuil_confirmations.py` | 6 sur 6 |
| L'outil des droits (inchangé) | `pytest tests/test_droits_neon_console.py` | vert, 3 sautés sans Postgres (comme avant) |
| L'hébergement (inchangé) | `cd console/hebergement && npm test` | 62 sur 62 |
| La console du banc, construite | `wrangler deploy --dry-run -c wrangler.banc.jsonc --containers-rollout=none` | 239,02 Kio, 62,96 Kio compressés |
| L'API d'observabilité de Cloudflare, avec le jeton de connexion de wrangler | `POST /accounts/…/workers/observability/telemetry/query`, le jeton jamais affiché | **403** : la décision 3 se lit par le tableau de bord (section 6) |

## 4. Estimé et à vérifier

- **La coupure de la bascule elle-même** (estimé) : environ 2 min 30 au banc (M6, lot 7 : le gel, 30 s, 66 à 81 s de migration, 11 à 12 s jusqu'à la console servie) ; la base de production fait 9 Mo et 44 lignes (D4). Compter 5 minutes, en annoncer 15.
- **Une seule mesure d'un vrai « remplacer » en « immediate »** (B4) : 11 s au plus, sans le verdict des révocations. Le lot 7 (M7, objets en différé) avait 55 révocations acquittées, aucune perdue ; B5, 59, aucune perdue, mais sans remplacement du conteneur. **À vérifier** : un M7 complet (une vraie image changée, en « immediate », le verdict) si Julien le veut (section 7, point 8).
- **Pourquoi B5 n'a rien changé** (à vérifier) : wrangler compare l'image demandée à celle que l'API de Cloudflare rend pour l'application (lu, `cleanApplicationFromAPI`). Juste après, l'API rendait `67a29bf6` (mise à jour à 21 h 39 UTC) et la demande était `cd5bef9e` : il aurait dû y avoir un changement. Une lecture périmée de l'application est l'explication la plus probable, non prouvée. En production, chaque « remplacer » construit une image d'une étiquette neuve : ce cas ne devrait pas s'y présenter ; le flux échoue maintenant s'il se présente.
- **La révision de `/api/sante` prouve l'environnement, pas l'image** (mesuré, B5) : après le gel et le dégel du verdict, la console a rendu la révision neuve (`lot8-m7b`) sur l'image `67a29bf6`, que le déploiement n'avait pas changée. La révision vient du Worker (`CONSOLE_REVISION`, remise par l'objet au démarrage, par le même chemin que les secrets) ; l'image se vérifie par `wrangler containers info`.
- **Le coût d'une confirmation sur la plateforme** : toujours estimé par différence (300 à 350 ms au lot 7). La décision 3 se mesure à la bascule, sur la vraie console, par le journal (section 6).
- **Le Worker en retard sur l'objet** (mesuré une fois, B4) : avec « immediate », l'objet a pris le nouveau code en 13 s, mais une requête d'administration a encore été servie par l'ancien Worker plus de 45 s après le déploiement (409). Les deux sens existent ; les routes le refusent sans dommage, il faut réessayer.

## 5. Les déploiements de la console : ce que le banc a montré (décision 5 du lot 7)

**Lu dans la documentation de Cloudflare** (« Durable Objects code updates », et le journal des changements du 30.10.2026, lus le 01.12.2026) : depuis le 30.10.2026, un objet actif **garde son ancien code jusqu'à 300 s** après un déploiement, sauf s'il se met en hibernation avant ; l'option `--durable-objects-code-update-mode immediate` de `wrangler deploy` (ou la clé `durable_objects.code_update_strategy`) le fait changer de code tout de suite, en le réinitialisant (sa mémoire, pas son stockage). L'objet de la console ne s'endort jamais (D5 : la veille toutes les 4 minutes, les visites) : il garde donc son ancien code les 300 s entières.

**Ce que cela explique** :
- **la trouvaille 1 du lot 7** (après un « remplacer », la console annonçait l'ancienne révision) : le conteneur remplacé a été relancé par l'objet encore ancien, avec l'ancien environnement ; l'objet neuf, 5 minutes plus tard, l'a trouvé allumé et ne l'a pas relancé. **Un secret livré par un « remplacer » n'atteignait donc pas le conteneur** ;
- **la coupure d'environ 3 minutes** de M7 au lot 7, et les 5 min 20 de B2 : l'attente de l'objet.

**Ce que le banc mesure** (section 3) :

| Façon de déployer | Coupure au banc | En production (estimé) |
|---|---|---|
| « remplacer », objets en différé (le flux d'aujourd'hui ; M7, lot 7) | environ 3 min | environ 3 min, à chaque mise en production qui change l'image |
| « geler, remplacer, dégeler », objets en différé (B2) | 5 min 20 s | plus : le gel couvre aussi la construction de l'image (1 min 49 à 2 min 25) |
| « geler, remplacer, dégeler », « immediate » (B3), image déjà construite | 40 s | environ 2 min 30 à 3 min : le gel couvre la construction ; 40 s seulement avec un flux en deux temps (construire, puis geler, déployer, dégeler) |
| **« remplacer », « immediate »** (B4) | **11 s au plus** (un passage) | environ 11 à 15 s : la construction se fait pendant que la console sert |

**Le critère de Julien** : adopter « geler, remplacer, dégeler » s'il ramène la coupure vers un simple redémarrage (9 à 15 s). **Il ne le fait pas** : 40 s au mieux au banc, et 2 min 30 à 3 min dans le flux tel qu'il est. **C'est le « remplacer » en « immediate » qui y arrive** (11 s au plus, un passage), sans gel. D'où ma proposition, à décider (section 7, points 2 et 3) :
1. le flux « remplacer » passe `--durable-objects-code-update-mode immediate` (le commit à part de cette PR) ; « garder » garde le report, pour que les requêtes en cours finissent sur l'ancien code ;
2. les mises en production qui changent l'image restent aux heures creuses et annoncées, en « remplacer » ;
3. « geler, remplacer, dégeler » reste pour les cas où rien ne doit s'écrire pendant le remplacement (le déroulé 13, section 9, en donne la conduite) ; un flux en deux temps ne vaut la peine que si ces cas deviennent fréquents (il demanderait le jeton de la console dans GitHub).

**Ce que l'option coûte** : à l'instant du changement de code, une requête en cours vers l'objet peut échouer (une révocation refusée en 503 dans B5, refusée aussi après : rien de perdu). Pendant un « remplacer », le conteneur est de toute façon remplacé. Le nouveau code de l'objet pilote un moment l'ancien conteneur (de 13 à 50 s dans B4) : sans danger tant que le protocole entre l'objet et l'amorce ne change pas (il est versionné, `amorce.protocoles`).

## 6. Les décisions de Julien du 01.12.2026, tenues

| Décision | Où | Tenue ? |
|---|---|---|
| Lot 7, décision 5 : « remplacer » aux heures creuses, annoncé ; « geler, remplacer, dégeler » essayé au banc, adopté s'il ramène la coupure à 9 à 15 s | section 5 ; le déroulé 13, préalable 7 et section 9 | **essayé, non adopté** (40 s au mieux) ; le « remplacer » en « immediate » atteint 11 s : proposé, à décider |
| Lot 7, décision 3 : une seconde au 95e centile, la confirmation seule, par le champ `ms` des lignes `recopie_confirmee` | le déroulé 13, étapes 6 et 7 ; `scripts/seuil_confirmations.py` | **oui, outillé** ; la mesure se fait à la bascule (le journal par le tableau de bord : l'API refuse le jeton de wrangler) |
| Lot 7, décision 4 : après le dégel, le premier geste est M3, puis l'alerte `recopie_effacements` | le déroulé 13, étape 6, point 1 (le compte d'essai au préalable 6) | **oui** (le champ `effacements` de `GET …/base` passe de 0 à 1) |
| Lot 7, décision 2 : le banc gelé jusqu'à la fin du lot 8 ; geler, remplacer, dégeler ; un secret livré par un remplacer ; M7 rejoué | section 3 | **oui** : regelé, sans conteneur ; l'environnement du Worker atteint le conteneur après un « remplacer » en « immediate » et après « geler, remplacer, dégeler » (la révision neuve), pas après un « remplacer » en différé (section 5) ; M7 rejoué deux fois, une seule avec une vraie image |
| Lot 4, point 4 : une restauration ferme tout ; R2 indisponible : 503 sans couper les connexions ; la suppression dépend du registre ; refaire les gestes de sécurité depuis l'instant choisi | le déroulé 13, section 9 | **oui** |
| D5 : la console toujours allumée ; Neon jamais supprimé ici | le déroulé 13 | **oui** (rien ne l'endort ; la branche de l'instant se garde jusqu'à la phase 7) |

**Les critères du lot 8** (plan, section 10 : « le déroulé 13 ; le déploiement de l'image en remplacer ; la bascule ; 24 heures, puis 14 jours ») :

| Critère | Tenu ? |
|---|---|
| Le déroulé 13 | **oui** (cette PR) |
| L'image de l'option B déployée en « remplacer » avant la bascule | **oui, déjà** : `69f46ce` en service depuis le 01.12.2026 à 20 h 07 UTC ; à refaire si Julien choisit `main` d'abord (section 7, point 1) |
| La bascule | **non** : elle attend l'ordre écrit de Julien |
| 24 heures, puis 14 jours | **non** : après la bascule |
| Phase 6 (plan, section 7) : 14 jours sans incident ; connexion, double authentification et administration inchangées | **non** : après la bascule |

**Ce que le banc n'a pas prouvé** : la pose d'`ADMIN_TOKEN` et de D9 sur une console qui tourne sur Neon (le banc est sur l'option B ; le remettre sur Neon toucherait la branche `m6-banc`) ; le journal de pilotage contre la vraie route pendant une vraie migration (un faux Worker ; la migration elle-même est prouvée par M6 au lot 7) ; M3 (le banc n'a pas de porte du clone).

## 7. Ce que Julien doit décider avant de lancer la bascule

1. **L'image de la bascule.** (a) Déployer `main` d'abord (le paiement, la 28e table, les alertes de la porte), dans son propre créneau, au moins un jour avant ; la console, encore sur Neon, y crée la 28e table, et la bascule se fait sur une image qui sait la copier. (b) Ou basculer sur `69f46ce` et ne déployer aucune image de la console qui change les tables pendant 14 jours (sinon le retour arrière devient impossible). **Recommandé : (a)**, si le paiement peut partir en production (il était « pas déployé » exprès).
2. **Le commit du flux** (`--durable-objects-code-update-mode immediate` pour « remplacer », et l'échec sur « No changes to be made ») : le garder (recommandé) ou le retirer de cette PR.
3. **La façon de déployer la console ensuite** : « remplacer » en « immediate », aux heures creuses, annoncé (recommandé) ; « geler, remplacer, dégeler » pour les cas où rien ne doit s'écrire ; un flux en deux temps seulement si ces cas deviennent fréquents.
4. **Les préalables 2 et 3** : poser `ADMIN_TOKEN` (`console/hebergement/secrets.sh`, puis le trousseau), puis D9 (`scripts/secrets_console.sh`). Le second redémarre la console une fois (quelques secondes). Ils peuvent se faire avant le jour de la bascule.
5. **Le créneau** (le jour, l'heure de Genève, jamais un vendredi) et **l'annonce** (le texte proposé au déroulé 13, étape 1, à reprendre).
6. **Le compte d'essai de M3** : un compte de clone sur `app.megga.ai`, à une adresse que tu lis, créé avant le gel, supprimé juste après le dégel.
7. **La lecture du journal pour la décision 3** : par le tableau de bord (Observability, puis « Export »), ou un jeton d'API en lecture seule des journaux (« Workers Observability Read ») que tu crées, pour un relevé sans le tableau de bord. Le jeton de connexion de wrangler n'y a pas accès (403).
8. **M7 complet** (une vraie image changée, en « immediate », avec le verdict des révocations) : le rejouer sur le banc, sur un accord à part, ou s'en tenir à B4 et au lot 7.
9. **La porte (`megga-agents`)** a le même report de 300 s : son flux « remplacer » (`deployer.yml`) ne passe pas l'option, et l'objet d'un client peut relancer son conteneur remplacé avec l'ancien environnement. Hors de ce lot : une suite à part, proposée.

**Ce qui reste à Julien pour lancer la bascule** : les points 1 à 6 ; puis, le jour venu, l'ordre écrit, la branche `avant-cloudflare-console`, `droits_neon_console.py retirer` au gel (et `rendre` pour un retour), et le compte d'essai supprimé après le dégel. Le reste suit le déroulé 13, sur son ordre.

## 8. Les risques

| N° | Risque | Ce qui change |
|---|---|---|
| R63 | Le réveil se voit sur `app.megga.ai` | **réduit si le point 2 est accepté** : un « remplacer » coupe 11 s au plus au banc (un passage), au lieu d'environ 3 minutes |
| R65 | Un « remplacer » pendant une écriture | inchangé : 55 révocations acquittées sans perte au lot 7 ; 59 en B5 (sans remplacement) ; B4 sans verdict |
| neuf | Un objet actif garde son ancien code 300 s après un déploiement (Cloudflare, depuis le 30.10.2026) : un conteneur remplacé est relancé avec l'ancien environnement, un secret livré par un « remplacer » ne l'atteint pas | la console : l'option dans le flux (point 2) ; **la porte : ouvert** (point 9) |
| neuf | Juste après un déploiement, une action d'administration est servie par un Worker plus ancien ou plus récent que l'objet (409) | sans dommage : la route refuse ; le déroulé dit de réessayer ; le scénario du banc réessaie |
| neuf | Un « remplacer » répond « No changes to be made » et laisse l'ancienne image en silence (vu une fois au banc) | le flux échoue maintenant dans ce cas (point 2) |
| neuf | Une image qui ajoute une table après la bascule rend le retour arrière impossible | le déroulé 13, préalable 1 ; la décision 1 |
| neuf | Pas d'`ADMIN_TOKEN` en production : ni gel, ni état, ni D9 par les routes | le déroulé 13, préalable 2 |
| neuf | La décision 3 dépend du journal lu dans le tableau de bord | le point 7 |

## 9. Le mode de défaillance que j'aurais manqué

Cherché en attaquant ce lot avant ce compte rendu.

1. **J'ai d'abord cru la production sur une vieille image.** Dans les journaux du flux, ma recherche trouvait la ligne « garder » du script lui-même, pas sa sortie : les quatre déploiements du 01.12.2026 sont des « remplacer ». Relu sur les lignes de sortie seules.
2. **Le scénario du banc refusait le banc.** La garde ajoutée par la relecture du lot 7 rejetait toute configuration contenant `megga.ai"`, donc `support@megga.ai`, qui est dans celle du banc : M7 n'était plus rejouable. Corrigé (les deux domaines de production, des routes, ses seaux), et essayé contre les deux configurations.
3. **Un verdict en échec perdait ce qu'il jugeait.** Les révocations de B4 n'existaient qu'en mémoire ; un 409 au gel du verdict les a perdues. Le scénario les note avant le verdict, et réessaie ce 409.
4. **J'ai failli lire B5 comme la preuve d'un « remplacer » sans coupure.** Le journal de wrangler disait « No changes to be made » : le conteneur n'avait pas été remplacé. La coupure d'un vrai remplacement ne vient que de B4.
5. **La révision n'est pas l'image.** Elle prouve que l'objet neuf a démarré le conteneur avec l'environnement neuf, pas que l'image a changé (B5). D'où l'échec du flux sur « No changes to be made », et `wrangler containers info` pour l'image.
6. **Le second passage a écrasé le premier dans le fichier du relevé** (les mêmes clés). Le premier est repris de sa sortie, ligne à ligne.
7. **L'option « immediate » n'est pas gratuite** : la requête en cours au changement de code échoue (B5). Je la propose pour « remplacer » seulement.
8. **Le coût caché du gel dans le flux** : la construction de l'image (deux minutes) se ferait sous le gel. Le banc, avec des images déjà construites, ne le montrait pas.
9. **Ce lot touche le flux de déploiement de la production.** Rien n'est déployé, mais la prochaine mise en production passera l'option : d'où le commit à part, et la décision 2.
10. **La même cause touche la porte**, que ce lot ne doit pas toucher : signalé (point 9), non corrigé.

Rien n'est fusionné ni déployé : seulement sur « Fusionne et déploie » de Julien.
