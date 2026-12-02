# Phase 6, lot 8 : le déroulé 13 de la bascule de la console, et ses essais sur le banc

Le 01.12.2026. Branche `megga/base-phase-6-lot-8`, partie de `main` à `e2c9cf42`, PR 334. Le plan : [phase-6.md](https://github.com/megga/megga-agents/blob/megga/base-phase-6-console-plan/docs/base-cloudflare/phase-6.md) (branche `megga/base-phase-6-console-plan`, PR 291), sections 8, 9 et 10 ; les comptes rendus des lots 1 à 7, surtout [phase-6-lot-4.md](phase-6-lot-4.md) (sections 5 et 7) et [phase-6-lot-7.md](phase-6-lot-7.md) (sections 5 et 8) ; les règles : [prompt.md](prompt.md).

**Rien n'est basculé ni déployé en production.** Aucun secret posé, aucune écriture ni lecture chez Neon. La production a seulement été lue (section 2.1).

**Le banc.** Sur l'accord écrit de Julien (« Oui, le banc », le 01.12.2026), pour cinq étapes : lire, dégeler, deux passages « geler, remplacer, dégeler », M7 rejoué, regeler. La console du banc `megga-console-banc` a été dégelée, déployée, puis regelée sans conteneur. **M7 a été joué deux fois** : le premier passage a échoué au verdict, à cause du scénario ; je l'ai rejoué une fois, sans redemander. C'est un déploiement du banc de plus que les étapes montrées à Julien. La branche Neon `m6-banc` n'a pas été touchée.

Chaque fait porte sa source : **lu** (le fichier, la commande), **mesuré** (la commande, le lieu, la date), **estimé**, **à vérifier**.

## 1. Ce qui est fait

| Fichier | Ce qu'il fait |
|---|---|
| `docs/base-cloudflare/deroules.md`, section 13 (neuve) | **le déroulé 13** : qui fait quoi, les préalables, l'annonce, la branche de l'instant, le gel, le droit d'écriture retiré, la migration et son suivi, le dégel, les premiers gestes (M3 d'abord), la surveillance et le seuil de la décision 3, le retour arrière, puis la restauration et les déploiements après la bascule |
| `banc/scenario_phase6.mjs` | l'étape `sous_gel` (« geler, remplacer, dégeler », décision 5) ; `BANC_IMAGE` (une image déjà dans le registre du banc, rien construit sur le poste) ; `BANC_DO_IMMEDIAT` (l'option des objets, section 3.1) ; une garde qui lit la configuration ; le réessai du 409 d'après un déploiement ; un déploiement qui ne change pas l'application de conteneurs refusé |
| `.gitignore` | la copie de configuration d'un passage du banc (elle porte l'identifiant du compte) |
| `scripts/suivre_migration.py`, `tests/test_suivre_migration.py` (neuf) | le journal de pilotage suit aussi la console (`console`, `/admin/console/base` de son propre Worker) ; un mauvais jeton l'arrête tout de suite |
| `scripts/seuil_confirmations.py`, `tests/test_seuil_confirmations.py` (neufs) | la décision 3 : le 95e centile du champ `ms` des lignes `recopie_confirmee`, lu dans un export du journal ; les confirmations ratées comptées à part |
| `.github/workflows/deployer-console.yml` | « remplacer » passe `--durable-objects-code-update-mode immediate`, puis vérifie que la console neuve sert (section 3.1 ; **à garder ou retirer par Julien**, section 6) |
| `docs/console-en-ligne.md`, `console/hebergement/src/index.js` | le déploiement, la révision après « garder », la prise d'un secret ; dans le code, un commentaire et le texte d'un 409, rien d'autre |
| `docs/base-cloudflare/mesures/banc-console-lot8-2026-12-01.json` (neuf) | le relevé du banc : des durées, des statuts, des comptes, sans adresse ni secret ; ses retouches à la main y sont dites |

Les commits : `cca13fe6` (le banc), `5c58f893` (le déroulé, les outils, ce compte rendu), `8334a06f` (le flux), puis les corrections de la relecture (section 8).

## 2. Mesuré

### 2.1 La production, lue le 01.12.2026 vers 21 h UTC

| Fait | Comment | Valeur |
|---|---|---|
| La console en service | `curl https://console.megga.ai/api/sante` | `{"ok":true,"revision":"69f46ce"}` |
| Les déploiements depuis `main` | `gh run list --workflow deployer-console.yml`, puis les journaux | cinq « remplacer » le 01.12.2026 : `b6f9ffa` (10 h 17 UTC, le flux d'avant le lot 3), puis 12 h 33, 14 h 00, 14 h 44 et 20 h 04 UTC ; le dernier, `69f46ce` |
| L'application de conteneurs | `npx wrangler containers list`, `info`, `instances` | version 49, mise à jour à 20 h 07 UTC, `max_instances: 2`, l'observabilité des journaux allumée ; une instance `running`, en version 49 |
| Les secrets du Worker `megga-console` | `npx wrangler secret list --name megga-console` (les noms seuls) | **pas d'`ADMIN_TOKEN`** ; `CONSOLE_BASE_URL` posée (le secret du Worker d'avant D9) |
| `main` par rapport à la production | `git log 69f46cea..origin/main` | le paiement (PR 319, `0005399c`, pas déployé) avec une **28e table** (`admin_clone_remboursement`) ; les alertes de la porte (PR 330), que le Worker de la console embarque aussi ; le lot 7 (PR 320) ; les PR 331 et 332 (le clone) |

Ce que cela tranche :
- **L'image de l'option B est déjà en service** (`69f46ce` : les lots 1 à 6, le lot 4, les PR 316 et 329). L'étape 1 du plan (section 8) est faite : la bascule n'a besoin d'aucune image neuve.
- **Sans `ADMIN_TOKEN`, aucune route d'administration de la console ne répond** : ni l'état, ni le gel, ni D9. C'est le deuxième préalable du déroulé 13. Aujourd'hui, personne ne peut geler la console par sa route.
- **Le retour arrière refuse un Neon dont le schéma diffère de la liste de l'image** (lu : `console/migration/schema.ts`, `exigerListe`, appelé par `revenir`). Si `main` (28 tables) part après une bascule faite sur `69f46ce` (27 tables), Neon n'a pas la 28e : le retour devient impossible sans écrire chez Neon. D'où la décision 1 (section 6).

### 2.2 Le banc

Le 01.12.2026, de 21 h 23 à 21 h 57 UTC environ, depuis le Mac de Julien (Node 26.13.0, wrangler 4.162.0), vers `megga-console-banc` (conteneur `basic`, juridiction UE ; des comptes fabriqués). Le relevé : [mesures/banc-console-lot8-2026-12-01.json](mesures/banc-console-lot8-2026-12-01.json). Les durées côté client comprennent l'aller et retour depuis le Mac. Les images : `67a29bf6` et `cd5bef9e`, celles du lot 7, déjà dans le registre du banc ; chaque passage demande l'autre. « Différé » : le comportement par défaut des objets ; « immediate » : `--durable-objects-code-update-mode immediate` (section 3.1).

La commande de B2 à B5 (B0, B1 et B6 : la route d'administration et `/api/sante`, par un petit script de la session) :

```
ESSAI_URL_PUBLIQUE=<url du banc> BANC_CONFIG=console/hebergement/wrangler.banc.jsonc BANC_IMAGE=<image du registre du banc> \
  BANC_TAG=<étiquette> [BANC_DO_IMMEDIAT=1] node banc/scenario_phase6.mjs <url du banc> ~/.megga/banc-console/secrets.json \
  <clé privée d'essai> <sortie> sous_gel|remplacer
```

| | Mesure | Résultat |
|---|---|---|
| B0 | l'état avant | gelé depuis le lot 7, sans conteneur, sur l'option B (lignée 5), aucune alerte |
| B1 | le dégel | la console sert en **8 s** |
| B2 | **sous le gel, objets en différé** (`sous_gel`, `lot8-sg1`) | le gel 0,77 s, le conteneur arrêté à 0,85 s ; le déploiement fini à 16,9 s, l'application de conteneurs modifiée (son journal) ; **l'objet sur le nouveau code à 312,8 s** ; la console servie 7,0 s après le dégel, la révision neuve ; **coupure : 5 min 20 s**. Les 3 sessions révoquées avant le gel restent refusées, les 3 autres vivent ; une révocation après : 529 ms |
| B3 | **sous le gel, objets en « immediate »** (`lot8-sg2`) | le gel 0,81 s ; le déploiement fini à 16,2 s, l'application modifiée ; l'objet neuf à 33,3 s (17,2 s après la fin du déploiement) ; la console servie 6,8 s après le dégel, la révision neuve : **40,1 s jusqu'à la console servie**. Mais une seconde amorce a démarré 75 s plus tard (section 3) ; les mêmes constats de sessions ; une révocation après : 612 ms |
| B4 | **M7 : un « remplacer » sans gel, en « immediate », une vraie image changée** (`lot8-m7`) | le déploiement 15,6 s, l'application modifiée ; l'objet neuf à 12,9 s (avant la fin de wrangler) ; l'objet voit son conteneur allumé à 50,0 s, arrêté à 52,9 s ; la console neuve servie à 61,0 s, la révision neuve. **Une coupure d'environ 11 s, déduite de l'état de l'objet** (pas d'une réponse de la console), sur ce seul passage. Le verdict a échoué : un 409 au gel, servi par un Worker encore ancien ; les révocations, gardées en mémoire seulement, sont perdues |
| B5 | **M7 rejoué** (`lot8-m7b`, le second déploiement de M7, hors des étapes montrées) | wrangler a répondu « No changes to be made » : **l'image n'a pas changé** (section 3). Ce passage mesure le seul changement de code de l'objet : l'objet neuf à 9,8 s ; aucune coupure (au plus 3,4 s entre deux tentatives ; au plus 6,3 s entre deux révocations acquittées, la refusée entre elles) ; 60 tentées, **59 acquittées** (453 ms en médiane, 620 ms au 95e centile, 737 ms au plus, depuis le Mac), **1 refusée (503) à 9,2 s**, au changement de code de l'objet ; relues depuis R2 après un gel et un dégel : **aucune acquittée perdue** |
| B6 | le regel | 200 ; l'arrêt doux : le vidage 45 ms, l'arrêt 250 ms ; sans conteneur, aucune alerte |

### 2.3 Mesuré ailleurs

| Quoi | Comment | Résultat |
|---|---|---|
| Le flux « remplacer » de la production, du lancement à l'application de conteneurs modifiée | les journaux des cinq déploiements du 01.12.2026 (`gh run view --log`) | de 1 min 49 s à 2 min 25 s |
| Le flux, ses six cas | l'étape du flux jouée sur ce poste avec un faux wrangler, un faux `curl` et un faux `sleep` | « garder » ; « remplacer » réussi ; l'instance à jour au troisième essai ; « No changes » refusé ; l'ancienne révision refusée ; l'instance restée à l'ancienne version refusée ; l'erreur 100146 réessayée ; une autre erreur ; une valeur inconnue refusée : tous comme attendu |
| La garde du banc | la fonction extraite du scénario, sans le lancer | la configuration du banc acceptée ; refusées : la production, la production avec le nom du banc en commentaire, un bloc `env`, une route au singulier, une route avec `zone_name`, le seau de production |
| La copie de configuration | le déploiement extrait du scénario, un faux wrangler | effacée après un déploiement, après Ctrl-C (code 130) et après SIGTERM (code 143) ; une copie qui traîne fait refuser le passage ; « No changes » refusé |
| Le journal de pilotage | `pytest tests/test_suivre_migration.py`, un faux Worker local | 4 sur 4 : la route de la console, le jeton jamais écrit, un 401 qui arrête tout de suite, une page qui n'est pas du JSON réessayée |
| L'outil du seuil | `pytest tests/test_seuil_confirmations.py` | 10 sur 10 |
| L'outil des droits (inchangé) | `pytest tests/test_droits_neon_console.py` | sautés ici, faute de Postgres de test : aucun essai n'a tourné sur ce poste |
| L'hébergement | `cd console/hebergement && npm test` | 62 sur 62 |
| La console du banc, construite | `wrangler deploy --dry-run -c wrangler.banc.jsonc --containers-rollout=none --name megga-console-banc --env-file /dev/null` | 239,02 Kio, 62,96 Kio compressés |
| L'API d'observabilité de Cloudflare, avec le jeton de connexion de wrangler | `POST /accounts/…/workers/observability/telemetry/query`, le jeton jamais affiché | **403** : la décision 3 se lit par le tableau de bord |

## 3. Estimé et à vérifier

- **La coupure de la bascule elle-même** (estimé) : environ 2 minutes au banc (M6 du lot 7 : le gel 1 s, 30 s d'attente, 66 à 81 s de migration, 11 à 12 s jusqu'à la console servie, soit 1 min 48 à 2 min 04). La base de production faisait 9,04 Mo et 44 lignes estimées par les statistiques, sur 25 tables (D4, 30.11.2026) ; elle en a 27 depuis. Compter 5 minutes, en annoncer 15.
- **B3 n'est pas toute la coupure, et ne prouve pas l'image** (à vérifier) : une seconde amorce a démarré 75 s après la console servie (le relevé : la fin de B3 à 21 h 32 min 27,7 s UTC, le démarrage suivant à 21 h 33 min 42,1 s). En B4, la plateforme a remplacé le conteneur 35 à 37 s après la fin de wrangler ; en B3, le dégel est venu 17,2 s après. Le premier démarrage s'est donc très probablement fait sur l'ancienne image, puis la plateforme l'a remplacé. La révision neuve ne le voyait pas : elle prouve l'environnement, pas l'image.
- **Une seule mesure d'un vrai « remplacer » en « immediate »** (B4) : environ 11 s, déduits de l'état de l'objet, sans le verdict des révocations. Le lot 7 (M7, en différé) avait 55 révocations acquittées, aucune perdue ; B5, 59, aucune perdue, mais sans remplacement du conteneur. **À vérifier** : un M7 complet, si Julien le veut (section 6, point 8).
- **Pourquoi B5 n'a rien changé** (à vérifier) : wrangler compare l'image demandée à celle que l'API rend pour l'application (lu, `cleanApplicationFromAPI`). Juste après, l'API rendait `67a29bf6` (mise à jour à 21 h 39 UTC) et la demande était `cd5bef9e`. Une lecture périmée de l'application est l'explication la plus probable, non prouvée. Dans le flux, chaque construction donne une image neuve : ce cas ne devrait pas s'y présenter, et le flux échoue maintenant s'il se présente.
- **La révision de `/api/sante` prouve l'environnement, pas l'image** (mesuré, B5) : après le gel et le dégel du verdict, la console a rendu la révision neuve (`lot8-m7b`) sur l'image `67a29bf6`, que le déploiement n'avait pas changée. L'image se lit par la version de l'instance (`wrangler containers instances`).
- **La cause des 3 minutes du lot 7** (estimé) : au lot 7, la console est revenue 226 s après la fin du déploiement (25,1 s), avant la fin du report de 300 s, sur l'ancienne révision. C'est l'objet encore ancien qui l'a relancée, plus probablement à sa veille (toutes les 4 minutes) qu'à la fin du report. Et l'ancien environnement n'est pas certain : après le « remplacer » en différé du 01.12.2026 à 20 h 04, la production rendait bien la révision neuve. Un secret livré par un « remplacer » en différé **peut** donc ne pas atteindre le conteneur ; ce n'est pas systématique.
- **Le coût d'une confirmation sur la plateforme** : toujours estimé par différence (300 à 350 ms au lot 7). La décision 3 se mesure à la bascule, sur la vraie console, par le journal.
- **Le Worker en retard sur l'objet** (mesuré une fois, B4) : en « immediate », l'objet a pris le nouveau code en 13 s, mais une action d'administration a encore été servie par l'ancien Worker plus de 45 s après le déploiement (409). Les deux sens existent ; les routes refusent sans dommage, il faut réessayer.

### 3.1 Les déploiements de la console (décision 5 du lot 7)

**Lu dans la documentation de Cloudflare** (« Durable Objects code updates », et le journal des changements du 30.10.2026, lus le 01.12.2026) : depuis le 30.10.2026, un objet actif **garde son ancien code jusqu'à 300 s** après un déploiement, sauf s'il se met en hibernation avant. L'option `--durable-objects-code-update-mode immediate` de `wrangler deploy` (ou la clé `durable_objects.code_update_strategy`) le fait changer de code tout de suite, en le réinitialisant (sa mémoire, pas son stockage). L'objet de la console ne s'endort jamais (D5) : il garde donc son ancien code les 300 s entières.

| Façon de déployer | Au banc | En production (estimé) |
|---|---|---|
| « remplacer », objets en différé (le flux d'aujourd'hui ; M7, lot 7) | environ 3 min | environ 3 min |
| « geler, remplacer, dégeler », en différé (B2) | 5 min 20 s | plus : le gel couvre aussi la construction de l'image |
| « geler, remplacer, dégeler », « immediate » (B3), image déjà construite | 40 s jusqu'à la console servie, puis un second redémarrage | de 2 min 14 à 2 min 50 environ (la construction, 1 min 49 à 2 min 25, plus environ 25 s), et le second redémarrage si le dégel vient trop tôt |
| **« remplacer », « immediate »** (B4) | **environ 11 s** (un passage, déduit de l'objet) | du même ordre : la construction se fait pendant que la console sert |

**Le critère de Julien** : adopter « geler, remplacer, dégeler » s'il ramène la coupure vers un simple redémarrage (9 à 15 s au banc, lot 7, trouvaille 2). **Il ne le fait pas** : 40 s au mieux au banc, plus de 2 minutes dans le flux tel qu'il est, et un second redémarrage vu en B3. **C'est le « remplacer » en « immediate » qui s'en approche** (environ 11 s, un seul passage), sans gel. D'où la proposition, à décider (section 6, points 2 et 3) :
1. le flux « remplacer » passe `--durable-objects-code-update-mode immediate`, puis vérifie dans les 5 minutes que la console rend la révision du déploiement et que l'instance en marche porte la version de l'application ; sinon il échoue (« garder » garde le report, pour que les requêtes en cours finissent sur l'ancien code) ;
2. les mises en production qui changent l'image restent aux heures creuses et annoncées, en « remplacer » ;
3. « geler, remplacer, dégeler » reste pour les cas où rien ne doit s'écrire pendant le remplacement, avec deux minutes d'attente avant le dégel (le déroulé 13, section 9).

**Ce que l'option coûte** : au changement de code, une requête en cours vers l'objet peut échouer (une révocation refusée en 503 dans B5, refusée aussi après : rien de perdu). Pendant un « remplacer », le conteneur est de toute façon remplacé. Le nouveau code de l'objet pilote un moment l'ancien conteneur (de 13 à 50 s dans B4) : sans danger tant que le protocole entre l'objet et l'amorce ne change pas (il est versionné, `amorce.protocoles`).

## 4. Les critères

**Le lot 8** (le contenu que le plan lui donne, section 10 : « le déroulé 13 ; le déploiement de l'image en remplacer ; la bascule ; 24 heures, puis 14 jours ») :

| Contenu | Tenu ? |
|---|---|
| Le déroulé 13 | **oui** (cette PR, relu, section 8) |
| L'image de l'option B déployée en « remplacer » avant la bascule | **oui, déjà** : `69f46ce` en service depuis le 01.12.2026 à 20 h 07 UTC ; à refaire si Julien choisit `main` d'abord (section 6, point 1) |
| La bascule | **non** : elle attend l'ordre écrit de Julien |
| 24 heures, puis 14 jours | **non** : après la bascule |

**La phase 6** (les critères de sortie du plan d'ensemble, [README.md](README.md), section 7), un par un :

| Critère | Tenu ? |
|---|---|
| 14 jours sans incident | **non** : après la bascule |
| La connexion inchangée | **non** : à vérifier après la bascule (le déroulé 13, étapes 6 et 7) |
| La double authentification inchangée | **non** : de même |
| L'administration inchangée | **non** : de même |

**Les décisions de Julien, tenues :**

| Décision | Où | Tenue ? |
|---|---|---|
| Lot 7, décision 5 (01.12.2026) : « remplacer » aux heures creuses, annoncé ; « geler, remplacer, dégeler » essayé au banc, adopté s'il ramène la coupure vers un redémarrage | section 3.1 ; le déroulé 13, préalable 7 et section 9 | **essayé, non adopté** (40 s au mieux, et un second redémarrage) ; le « remplacer » en « immediate » s'en approche : proposé, à décider |
| Lot 7, décision 3 (01.12.2026) : une seconde au 95e centile, la confirmation seule, par le champ `ms` des lignes `recopie_confirmee` | le déroulé 13, étapes 6 et 7 ; `scripts/seuil_confirmations.py` | **oui, outillé** ; la mesure se fait à la bascule (le journal par le tableau de bord) |
| Lot 7, décision 4 (01.12.2026) : accepter le risque d'un demi-effacement le temps de l'essai ; après le dégel, le premier geste est M3, puis l'alerte `recopie_effacements` | le déroulé 13, étape 6, point 1 (le compte d'essai au préalable 6) | **oui** (`effacements` lu juste avant, puis il grandit d'un) |
| Lot 7, décision 2 (01.12.2026) : le banc gelé jusqu'à la fin du lot 8 ; geler, remplacer, dégeler ; un secret livré par un remplacer ; M7 rejoué | section 2.2 | **en partie** : regelé, sans conteneur ; l'environnement du Worker atteint le conteneur après un « remplacer » en « immediate » et sous le gel (la révision neuve) ; M7 rejoué deux fois, une seule avec une vraie image, sans le verdict des révocations |
| Lot 4, point 4 (01.12.2026), et sa section 5 : une restauration ferme tout ; un R2 indisponible fait refuser les gestes de sécurité (503) sans couper les connexions ; la suppression d'un compte dépend du registre ; refaire les gestes de sécurité faits depuis l'instant choisi | le déroulé 13, section 9 | **oui** |
| D5 (30.11.2026) : la console toujours allumée | le déroulé 13 | **oui** (rien ne l'endort) ; et la règle du plan : Neon n'est jamais supprimé ici (la branche de l'instant se garde jusqu'à la phase 7) |

**Ce que le banc n'a pas prouvé** : la pose d'`ADMIN_TOKEN` et de D9 sur une console qui tourne sur Neon (le banc est sur l'option B ; le remettre sur Neon toucherait la branche `m6-banc`) ; le journal de pilotage contre la vraie route pendant une vraie migration (un faux Worker ; la migration elle-même est prouvée par M6 au lot 7) ; M3 (le banc n'a pas de porte du clone) ; l'image changée sous le gel (B3) ; le scénario corrigé par la relecture (pas rejoué sur le banc) ; le flux corrigé (joué seulement avec un faux wrangler).

## 5. Les risques

| N° | Risque | Ce qui change |
|---|---|---|
| R63 | Le réveil se voit sur `app.megga.ai` | **réduit si le flux est gardé** (section 6, point 2) : un « remplacer » coupe environ 11 s au banc (un passage), au lieu d'environ 3 minutes |
| R65 | Un « remplacer » pendant une écriture | inchangé : 55 révocations acquittées sans perte au lot 7 ; 59 en B5 (sans remplacement) ; B4 sans verdict |
| neuf | Un objet actif garde son ancien code 300 s après un déploiement (Cloudflare, depuis le 30.10.2026) : un conteneur remplacé peut être relancé par l'ancien objet, avec l'ancien environnement | la console : l'option et les contrôles du flux (point 2) ; **la porte : ouvert** (point 9), étudié et corrigé à part ([code-des-objets.md](code-des-objets.md), pas encore fusionné) |
| neuf | Juste après un déploiement, une action d'administration est servie par un Worker plus ancien ou plus récent que l'objet (409) | sans dommage : la route refuse ; le déroulé dit de réessayer ; le scénario du banc réessaie |
| neuf | Un « remplacer » répond « No changes to be made » et laisse l'ancienne image (vu une fois au banc) | le flux échoue maintenant dans ce cas |
| neuf | Un conteneur démarré trop tôt après un « remplacer » (un dégel) l'est sur l'ancienne image, puis remplacé : un second redémarrage (vu en B3) | le déroulé 13, section 9 : deux minutes d'attente, puis la version de l'instance vérifiée ; le flux attend l'instance à jour |
| neuf | Une image qui ajoute une table après la bascule rend le retour arrière impossible | le déroulé 13, préalable 1 ; la décision 1 |
| neuf | Pas d'`ADMIN_TOKEN` en production : ni gel, ni état, ni D9 par les routes | le déroulé 13, préalable 2 |
| neuf | Une adresse de D9 fausse mais bien formée (une autre branche du projet) passe les contrôles de forme | le déroulé 13, préalable 3 : une page qui lit la base, vue par Julien |
| neuf | La décision 3 dépend du journal lu dans le tableau de bord, et les gestes de sécurité sont rares (moins de 20 mesures en 24 heures, probablement) | l'outil refuse de conclure sous 20 mesures ; mesurer pendant les 14 jours ; point 7 |

## 6. Ce que Julien doit décider avant de lancer la bascule

1. **L'image de la bascule.** (a) Déployer `main` d'abord (le paiement, la 28e table, les alertes de la porte), dans son propre créneau, au moins un jour avant ; la console, encore sur Neon, crée la 28e table chez Neon à la première requête qui touche la base. (b) Ou basculer sur `69f46ce`, et ne déployer aucune image de la console qui change les tables pendant 14 jours. **Décidé par Julien le 01.12.2026 : (a), `main` d'abord** (« Oui, main d'abord »). Ce que ce déploiement emporte, lu le 01.12.2026 vers 23 h UTC :
   - `main` est à `7581980b`, vert (`console.yml` et `tests.yml`) ; 95 fichiers de `console/` changés depuis `69f46ce` ;
   - **l'écran du paiement s'allume pour les titulaires** : le moteur, dans la porte du clone, est déjà en production (`deployer-clone.yml`, 20 h 55 et 21 h 08 UTC, depuis un `main` qui contenait la PR 319) ; seule la console ne le montre pas encore ;
   - le favicon de la PR 333, les alertes de la porte (PR 330) que le Worker de la console embarque, les essais du lot 7 ;
   - et, si la PR 334 est fusionnée avant, le flux de déploiement de la décision 2.
   Le déploiement se fait en « remplacer », aux heures creuses, annoncé (décision 5 du lot 7), sur « Fusionne et déploie ». Après : `/api/sante` rend le nouveau commit, l'instance porte la version de l'application (`wrangler containers instances`), une page de la console qui lit la base (elle crée la 28e table chez Neon), puis le paiement essayé avec un compte d'essai. La bascule vient un autre jour.
2. **Le flux** : `--durable-objects-code-update-mode immediate` pour « remplacer », et les contrôles après le déploiement (la ligne de wrangler, la révision, la version de l'instance). Le garder (recommandé) ou le retirer : pour le retirer, ramener seulement `.github/workflows/deployer-console.yml` à `main` ; le déroulé et `docs/console-en-ligne.md` sont écrits pour les deux cas. **Décidé par Julien le 01.12.2026 : le garder** (« Oui, garde le flux ») ; il s'applique dès la PR 334 fusionnée, donc au déploiement de `main` dans la console.
3. **La façon de déployer la console ensuite** : « remplacer » en « immediate », aux heures creuses, annoncé (recommandé) ; « geler, remplacer, dégeler » pour les cas où rien ne doit s'écrire ; un flux en deux temps (construire, puis geler, déployer, dégeler) seulement si ces cas deviennent fréquents (il demanderait le jeton de la console dans GitHub).
4. **Les préalables 2 et 3** : ranger un `ADMIN_TOKEN` neuf dans le trousseau, le poser sur le Worker (`console/hebergement/secrets.sh`), puis D9 (`scripts/secrets_console.sh`) et une page de l'administration ouverte pour vérifier l'adresse. Le second redémarre la console une fois (quelques secondes). Ils peuvent se faire avant le jour de la bascule.
5. **Le créneau** (le jour, l'heure de Genève, jamais un vendredi) et **l'annonce** (le texte proposé au déroulé 13, étape 1, à reprendre).
6. **Le compte d'essai de M3** : un compte de clone sur `app.megga.ai`, à une adresse que tu lis, créé avant le gel, supprimé juste après le dégel.
7. **La décision 3** : la lecture du journal, par le tableau de bord (Observability, puis « Export »), ou un jeton d'API en lecture seule des journaux (« Workers Observability Read ») que tu crées ; et **les confirmations ratées** (`recopie_non_confirmee`, un 503 rendu à la personne) : comptent-elles dans le seuil ? La décision ne nomme que les lignes `recopie_confirmee` ; l'outil les compte à part (sortie 3).
8. **M7 complet** (une vraie image changée, en « immediate », avec le verdict des révocations ; et B3 rejoué avec deux minutes d'attente avant le dégel) : sur le banc, sur un accord à part, ou s'en tenir à B4 et au lot 7.
9. **La porte (`megga-agents`)** a le même report de 300 s : son flux « remplacer » (`deployer.yml`) ne passe pas l'option. Hors de ce lot : une session à part, proposée.

**Ce qui reste à Julien pour lancer la bascule** : la PR 334 fusionnée (le flux gardé, décision 2) ; le déploiement de `main` dans la console (point 1 : « Fusionne et déploie », en « remplacer », aux heures creuses, annoncé) ; les points 4 à 7 ; puis, le jour venu, l'ordre écrit, la branche `avant-cloudflare-console`, `droits_neon_console.py retirer` au gel (et `rendre` pour un retour), et le compte d'essai supprimé après le dégel. Le reste suit le déroulé 13, sur son ordre.

## 7. Le mode de défaillance que j'aurais manqué

Cherché en attaquant ce lot avant ce compte rendu ; la relecture (section 8) en a trouvé d'autres.

1. **J'ai d'abord cru la production sur une vieille image.** Dans les journaux du flux, ma recherche trouvait la ligne « garder » du script lui-même, pas sa sortie : les déploiements du 01.12.2026 sont des « remplacer ». Relu sur les lignes de sortie seules.
2. **Le scénario du banc refusait le banc.** La garde ajoutée à la relecture du lot 7 rejetait toute configuration contenant `megga.ai"`, donc `support@megga.ai`, qui est dans celle du banc : M7 n'était plus rejouable.
3. **Un verdict en échec perdait ce qu'il jugeait.** Les révocations de B4 n'existaient qu'en mémoire ; un 409 au gel du verdict les a perdues.
4. **J'ai failli lire B5 comme la preuve d'un « remplacer » sans coupure.** Le journal de wrangler disait « No changes to be made » : le conteneur n'avait pas été remplacé.
5. **La révision n'est pas l'image.** Elle prouve qu'un conteneur a démarré avec l'environnement neuf, pas qu'il tourne sur l'image neuve (B5, puis B3).
6. **Le second passage a écrasé le premier dans le fichier du relevé** (les mêmes clés). Le premier est repris de sa sortie, ligne à ligne.
7. **L'option « immediate » n'est pas gratuite** : la requête en cours au changement de code échoue (B5). Je la propose pour « remplacer » seulement.
8. **Le coût caché du gel dans le flux** : la construction de l'image (deux minutes) se ferait sous le gel. Le banc, avec des images déjà construites, ne le montrait pas.
9. **Ce lot touche le flux de déploiement de la production.** Rien n'est déployé, mais la prochaine mise en production passera par lui : d'où la décision 2.
10. **La même cause touche la porte**, que ce lot ne doit pas toucher : signalé (point 9), non corrigé.
11. **J'ai joué un déploiement du banc de plus que les étapes montrées** (le second M7) sans redemander. Dit en tête de ce compte rendu.

## 8. La relecture du 01.12.2026 (demandée par Julien)

Quatre relectures indépendantes, chacune sur un angle, sans mes conclusions : le déroulé 13 contre le code ; le flux de déploiement ; le scénario du banc et les deux outils ; ce compte rendu et son relevé, chiffre par chiffre. Chaque constat a été vérifié dans le code ou le relevé avant d'être traité.

**Corrigé dans le déroulé 13** :
- **bloquant** : l'étape 2 exigeait l'étiquette du commit, vide après la pose d'`ADMIN_TOKEN` par `wrangler secret put` ; elle lit maintenant la version en service, et l'image par la version de l'instance ;
- l'adresse de D9 n'était vérifiée que dans sa forme : une page de l'administration qui lit la base, vue par Julien ;
- le jeton se lit une fois rangé dans le trousseau ; le presse-papiers se vide tout de suite ; `-U` pour un jeton remplacé ;
- l'attente du gel était sans fin si le gel répondait 409 : bornée à 3 minutes, la réponse du gel lue d'abord ;
- la relance après « aucun compte rendu » : acquitter l'alerte, un nouvel `id`, une autre sortie ; le retour dans sa propre sortie ;
- quoi faire si le compte rendu surprend (ne pas dégeler) ; `tables` ne prouve rien ; `tronquees` se lit au journal ;
- M3 : `effacements` lu juste avant (la purge des comptes pas finis l'augmente aussi) ; l'annonce de fin après M3 ;
- `amorce_litestream_mort` est une ligne du journal, pas une alerte ; les 14 jours décrits ;
- un retour en échec a pu écrire chez Neon (une relecture qui diffère, un compte rendu perdu) : le dire, et ce qui reste sûr ;
- `rendre` doit aussi rendre `"autres_sessions": 0` ; `secrets_console.sh --retour` si le mot de passe a changé ;
- « geler, remplacer, dégeler » : deux minutes avant le dégel, puis la version de l'instance (B3).

**Corrigé dans le flux** : la console doit rendre la révision du déploiement, et l'instance en marche la version de l'application, dans les 5 minutes, sinon échec ; un `case` qui refuse toute autre valeur ; `FORCE_COLOR=0` ; la création reconnue par son vrai message ; un message qui constate sans pousser à relancer ; le texte de « garder » (la révision reste celle du dernier démarrage).

**Corrigé dans `docs/console-en-ligne.md` et l'hébergement** : la révision après « garder » ; ce que contrôle le gel avant de livrer un secret (la version de l'objet contre celle du Worker qui sert la requête, pas celle qui porte le secret) ; le commentaire de `environnementConsole` ; le 409 dit « jusqu'à cinq minutes ».

**Corrigé dans le scénario du banc** : la garde lit la configuration (sans ses commentaires) au lieu de son texte, et wrangler reçoit `--name`, `--env-file /dev/null` et `--no` ; la copie de configuration est effacée à toute sortie, ignorée par git, refusée si elle traîne ; un déploiement sans changement de l'application est un échec ; `BANC_TAG` vérifié ; des délais bornés ; le dégel compté après ses 409 ; les révocations notées avant tout verdict ; le compte d'essai hors de git.

**Corrigé dans les outils** : le seuil compte un événement une fois par enregistrement, compte les confirmations ratées à part, refuse de conclure sous 20 mesures ou sur un journal illisible ; le journal de pilotage affiche chaque lecture en échec, s'arrête sur 401, 403 ou 404, et réessaie une page qui n'est pas du JSON.

**Corrigé dans ce compte rendu et son relevé** : l'heure de fin (21 h 57 UTC, pas 22 h 57) ; la coupure de la bascule (environ 2 minutes au banc) ; les cinq déploiements du 01.12.2026 ; B3 et son second redémarrage ; les 11 s de B4, déduits de l'objet et rendus vérifiables (les états bruts remis dans le relevé) ; l'explication des 3 minutes du lot 7, ramenée à une estimation ; les décisions de Julien reprises exactement ; les critères de la phase un par un ; l'ordre des parties de `prompt.md` ; les retouches du relevé dites.

**Laissé, avec la raison** :
- la branche de l'instant reste créée avant le gel, comme aux déroulés 11 et 12 : la créer pendant le gel allongerait la coupure, et Neon reste intact en lecture seule jusqu'à un retour ;
- le scénario corrigé n'est pas rejoué sur le banc : ce serait un déploiement de plus, sans accord ;
- le flux corrigé n'est essayé qu'avec un faux wrangler : il ne se joue qu'en production, sur « Fusionne et déploie ».

## 9. Le déploiement de `main` dans la console, le 01.12.2026

Sur l'ordre de Julien (« On va le faire maintenant », après la décision 1, la PR 334 fusionnée en `baed9a26`), sans annonce à l'équipe (Julien : il est tard, le meilleur moment). La CI de `main` verte sur `baed9a26` d'abord.

| Fait | Comment | Valeur |
|---|---|---|
| Le flux | `gh workflow run deployer-console.yml --ref main … -f conteneur=remplacer`, run 46770133094, lancé à 23 h 28 min 40 s UTC | le Worker envoyé à 23 h 30 min 44 s ; l'application de conteneurs modifiée à 23 h 30 min 55 s (version 50) ; **le flux s'est dit en échec à 23 h 37 min 40 s, à tort** |
| La console | `curl https://console.megga.ai/api/sante` | `{"ok":true,"revision":"baed9a2"}` |
| L'instance | `npx wrangler containers instances` | `running`, version 50, démarrée à 23 h 31 min 17 s UTC (22 s après la modification de l'application) |
| Pourquoi l'échec | `npx wrangler containers list` puis `info`, à 23 h 38 UTC | la liste rendait encore la version 49 (mise à jour à 20 h 07), `info` la version 50 : le contrôle du flux comparait l'instance à une version périmée. Corrigé dans une PR à part (la version lue par `info`) |
| La 28e table chez Neon | `GET https://app.megga.ai/connexion` (la purge des comptes pas finis ouvre la base, `pret()`), puis `console.megga.ai/connexion` | 200 et 200 ; la table se crée à cette première requête (lu dans `console/src/lib/base.ts`), pas vérifié chez Neon |

Reste : le paiement essayé avec un compte d'essai ; une connexion de Julien et une page de l'administration ; les préalables 2 et 3 du déroulé 13.

La bascule n'est pas faite : chaque geste suivant attend l'ordre écrit de Julien.
