# Le report du nouveau code des objets, et la porte `megga-agents`

Le 02.12.2026. Branche `megga/porte-code-des-objets`, partie de `main` à `a9dbfcda`, PR 337, fusionnée dans `main` (`b982fc13`) et déployée le même jour (section 9). Suite du lot 8 de la phase 6 ([phase-6-lot-8.md](phase-6-lot-8.md), sections 3.1, 5 et 6, point 9), qui a trouvé la cause pour la console et laissé la porte ouverte. Les règles : [prompt.md](prompt.md).

**Jusqu'à la section 8 : rien de déployé, rien d'essayé dans `megga-agents` ni sur le banc**, la production pas lue, seuls les journaux d'un flux passé (`gh run view`). Le déploiement et ce qui a été lu après : section 9.

Chaque fait porte sa source : **lu** (le fichier, la page), **mesuré** (la commande, le lieu, la date), **estimé**, **à vérifier**.

## 1. Ce que dit Cloudflare

Lu le 02.12.2026 : « Durable Objects code updates » (developers.cloudflare.com/durable-objects/deployments/durable-objects-code-updates/, mise à jour le 30.10.2026), « Durable Object lifecycle » (30.10.2026), « Troubleshooting » (13.11.2026), « Error handling », « Durable Object Container » (30.11.2026), « Rollouts » des conteneurs (09.11.2026).

- Par défaut, après un déploiement, un objet **actif** garde son ancien code jusqu'à 300 s. Il prend le nouveau plus tôt s'il se met en hibernation (une dizaine de secondes sans requête, sans minuterie, sans entrée ou sortie en cours) ou s'il est évincé.
- À la fin du report, un objet encore actif est **réinitialisé**, exactement comme avec l'option `immediate` : sa mémoire est perdue, pas son stockage. Le report ne supprime donc pas la réinitialisation d'un objet qui ne s'endort pas, il la retarde.
- À la réinitialisation, une requête en cours qui n'accède pas au stockage peut finir ; une qui y accède est arrêtée avec une erreur. « Lifecycle » ne nomme pas cette erreur ; « Troubleshooting » donne le message « Durable Object reset because its code was updated » pour les réinitialisations en général : que la requête arrêtée le porte est **déduit**. Que cette erreur porte `retryable` n'est **pas documenté** ; le runtime local (workerd, wrangler 4.162.0) connaît une propriété `durableObjectReset`.
- Selon la page « Automatic retries » (05.11.2026, signalée par la seconde relecture, **pas relue ici**), la plateforme fait elle-même jusqu'à 5 tentatives en tout (la première et 4 relances, aucune commencée après 10 s) pour l'appel d'un objet qui ne l'a pas atteint ; une réinitialisation au milieu de la requête n'est pas couverte. Que la date de compatibilité de la porte (`2026-11-01`) active ces relances : **à vérifier**.
- Le réglage : l'option `--durable-objects-code-update-mode immediate` (ou `deferred <durée>`) de `wrangler deploy`, ou la clé `durable_objects.code_update_strategy` de la configuration. L'option l'emporte sur la clé, et ne vaut que pour ce déploiement.
- Un conteneur peut encore tourner quand son objet repart (« If running is true when the Durable Object starts »). Rien ne dit qu'une mise à jour du code de l'objet arrête le conteneur.
- Les conteneurs de la politique `default` (les nôtres, R45) suivent le déploiement progressif de l'application ; sans `--containers-rollout`, il est progressif, par paliers de 10 % puis 100 % quand `max_instances` dépasse 1.
- Pas trouvé : si `wrangler secret put` (une version neuve sans code changé) est reportée de même. **À vérifier.**

## 2. Ce qui se passe pendant les 300 s d'un « remplacer » (lu dans le code)

Le flux `déployer` en « remplacer » (avant cette branche) : `wrangler deploy --tag <commit>`, sans option des objets ni du déploiement des conteneurs. Le 30.11.2026 (lu dans le journal du run 46395870524) : le Worker envoyé à 10 h 01 min 57 s UTC, les trois applications de conteneurs modifiées de 10 h 02 min 14 s à 10 h 02 min 19 s ; la plateforme a arrêté les conteneurs vers 10 h 03 ([phase-5.md](phase-5.md), 5.10). Le Worker est neuf tout de suite ; un objet actif reste ancien jusqu'à 10 h 07 environ.

### 2.1 Une cellule de client (`AgentEurope`, `AgentEtatsUnis`)

La plateforme arrête le conteneur (SIGTERM, sans l'arrêt doux de la porte). L'objet n'en est pas averti (aucun `monitor()` dans `porte/src/agent.js`). Trois chemins le relancent, tous par `demarrer()` :
- **un message WhatsApp** : le Worker neuf répond tout de suite à Meta et appelle `fetch` sur l'objet ; l'objet voit le conteneur arrêté, garde le webhook et pose son alarme à maintenant ; l'alarme relance le conteneur et rejoue le webhook (`AgentClient.fetch`, `traiterAlarme`) ;
- **la veille**, au plus 4 minutes plus tard (`VEILLE_MS`) ;
- **une requête de l'API** (`/api/<client>/messages`) ou du suivi : `pret()` démarre le conteneur et l'attend jusqu'à 3 minutes.

Si l'objet est encore sur l'ancien code à ce moment, c'est **l'ancien code** qui compose l'environnement du conteneur (`environnement()`, `demarrer()`, `demarrerRecopie()`) :
- `MEGGA_REVISION` : l'étiquette de l'ancien déploiement (`this.env.VERSION_PORTE.tag`). Le noyau la rend dans ses relevés (`noyau/version.py`, `porte/src/releves.js`) : le relevé dit l'ancienne révision ;
- les secrets de MEGGA lus dans `this.env` (`SECRETS_MEGGA`) : ceux de l'ancienne version ;
- et surtout la **façon** de composer l'environnement : une variable ajoutée, renommée ou retirée par le déploiement manque au nouveau noyau ;
- l'image, elle, est celle que la plateforme sert à ce démarrage : la nouvelle, ou l'ancienne si le déploiement progressif n'est pas fini, puis un second remplacement (vu au banc de la console, B3).

**Le conteneur garde cet environnement après les 300 s.** L'objet réinitialisé trouve le conteneur allumé et ne le relance pas (`demarrer()` ne démarre que `if (!c.running)`). La veille l'appelle toutes les 4 minutes (`/interne/rappels`), donc il ne s'endort jamais (`INACTIVITE_MS`, 15 minutes). L'ancien environnement reste jusqu'au prochain redémarrage : le prochain « remplacer », une panne, ou un déplacement par la plateforme.

**Le protocole** ne pose pas de problème aujourd'hui : l'objet ancien comme le neuf demandent la version 2 (`PROTOCOLE`, `porte/src/recopie.js`) ; l'amorce annonce 1, 2 et 3 (`noyau/amorce.py`). L'ancien objet sert donc la nouvelle amorce (la réserve et l'entrée des exports viennent de l'objet qui démarre le conteneur). Le jour où un déploiement retire une version, il faudra s'en souvenir : un ancien objet refuserait l'amorce neuve (alerte `refus`, nouvel essai plus tard), et un objet neuf refuse déjà une amorce ancienne pour la migration et le registre d'effacements.

**Ce que voient les personnes** :
- **WhatsApp** : le message arrivé pendant la coupure est gardé par l'objet et rejoué quand le conteneur répond de nouveau, après la coupure (deux à trois minutes mesurées en production le 30.11.2026, [phase-5.md](phase-5.md), 5.10 ; environ 200 s au banc) ; vu au banc, pas prouvé en production, où la transmission tourne sous `waitUntil`. Le noyau ne lit qu'une fois un message (`deja.nouveau`). Un message déjà reçu par le noyau peut être perdu si le conteneur s'arrête sans SIGTERM ou par un SIGKILL immédiat, si son tour dépasse l'attente de l'arrêt, ou, sous l'option B, si la dernière recopie échoue : le noyau répond « reçu » quand le message n'est encore qu'en mémoire ([perte-acquittee.md](perte-acquittee.md), 3.2).
- **API** : la requête attend le démarrage (jusqu'à 3 minutes), ou échoue si elle était en cours au remplacement du conteneur.
- La coupure elle-même vient du remplacement du conteneur (R45), pas du report.

### 2.2 L'atelier (`Atelier`)

Sur l'option B, son alarme passe toutes les 4 minutes mais ne réveille le conteneur que pour un export dû. Ce qui le relance après le remplacement : **la première requête**, qui arrive vite (les relevés des pilotes chaque minute, la console, le déclencheur des alertes toutes les 5 minutes). Son objet reçoit donc des requêtes pendant tout le report : il a toutes les chances d'être encore ancien quand il relance le conteneur, avec l'ancienne `environnement()` (`ADMIN_TOKEN`, `PORTE_URL`, `SECRETS_ATELIER` de l'ancienne version, `MEGGA_REVISION`). Ces requêtes le tiennent éveillé ensuite : l'ancien environnement reste.

### 2.3 `scripts/apres_deploiement.sh`

Il attend que les applications soient prêtes ou actives, puis `POST /admin/redemarrer` : le Worker neuf appelle `redemarrer()` sur chaque objet. Pendant le report, c'est **l'ancien** objet qui pose `a_redemarrer` et son alarme à maintenant, puis arrête en douceur et relance le conteneur **avec l'ancien environnement**. Le script, censé mettre chaque conteneur à jour, peut donc reproduire le défaut qu'il devait éviter, en plus de la coupure déjà connue (question 20). Après un « remplacer », il reste à ne pas lancer.

### 2.4 Les routes d'administration

Les routes de la base (`GET /admin/clients/:id/base` et les autres) comparent la version de l'objet à celle du Worker et répondent 409 tant qu'elles diffèrent (`porte/src/index.js`, `baseCellule`). Pendant le report, une action d'administration est refusée sans dommage ; le préambule des déroulés dit de réessayer.

## 3. Ce que la production a montré (lu dans les comptes rendus)

| Déploiement | Les relances | La révision dans les relevés |
|---|---|---|
| 29.11.2026, « remplacer » ([phase-4.md](phase-4.md), 5.12) | le Worker à 19 h 45 UTC ; `megga-estates` relancé à 19 h 46 (et redémarré par `apres_deploiement.sh`), Four Seasons Properties à 19 h 47 par sa veille | la nouvelle (`790b1a055ce8`), aux relevés de 20 h 01 et 20 h 02 |
| 30.11.2026, « remplacer » ([phase-5.md](phase-5.md), 5.10) | le Worker à 10 h 01 min 57 s ; une cellule et l'atelier relancés à 10 h 05, l'autre cellule à 10 h 06 | la nouvelle (`82f46b7f79d0`) pour les deux cellules à 10 h 17 et 10 h 18 ; **pas lue pour l'atelier** (son `/admin/atelier/base` rend la version de l'objet, pas celle du conteneur) |

Les deux cellules, relancées dans les 300 s, l'ont été avec l'environnement neuf. **Estimé** : leur objet n'avait plus de conteneur ni de requête après l'arrêt, s'est mis en hibernation, et sa veille l'a réveillé sur le nouveau code. Deux cellules calmes, à des heures creuses : cela ne couvre ni une cellule qui reçoit des messages dans la minute qui suit l'arrêt, ni l'atelier, ni la console (lot 7 : relancée par l'objet ancien, avec l'ancienne révision).

**Le risque, estimé** : faible pour une cellule calme, réel pour l'atelier et pour une cellule qui reçoit des messages pendant le remplacement (Four Seasons Properties en journée). L'effet n'est pas une coupure : c'est un conteneur qui tourne durablement avec l'environnement d'avant, ce que rien ne signale aujourd'hui sauf la révision des relevés.

## 4. La correction

1. **Le flux `déployer`, en « remplacer »**, passe `--durable-objects-code-update-mode immediate` : l'objet prend le nouveau code au déploiement du Worker, avant que la plateforme n'arrête les conteneurs (le 30.11.2026 : le Worker envoyé à 10 h 01 min 57 s, les applications modifiées de 10 h 02 min 14 s à 19 s, les conteneurs arrêtés vers 10 h 03 ; au banc de la console, B4, l'objet sur le nouveau code en 13 s). Tout ce qui relance un conteneur remplacé le fait donc avec le code et l'environnement neufs. C'est le choix déjà fait pour la console (décision 2 du lot 8, prise par Julien le 01.12.2026). « garder » garde le report : aucun conteneur n'est touché, et la réinitialisation viendra à la fin des 300 s.
2. **Le flux vérifie** que wrangler a modifié chacune des trois applications de conteneurs, par son nom ; sinon il échoue au lieu de se dire réussi (le cas « No changes to be made » vu au banc de la console). Les noms sont ceux du journal du 30.11.2026.
3. **La porte relance une fois un webhook** pris dans la réinitialisation de son objet (`transmettreWebhook`, `porte/src/webhook.js`) : c'est le seul coût de l'option qui pouvait perdre un message (section 5). L'erreur est reconnue à la propriété `durableObjectReset` ou au message de la plateforme, sans compter sur `retryable` (non documenté) ; une erreur « à réessayer » est relancée aussi, jamais une surcharge. La relance passe par une liaison neuve vers l'objet : selon la documentation de Cloudflare (« Error handling »), beaucoup d'exceptions laissent l'ancienne cassée. Le journal « transmission en échec » porte les drapeaux de l'erreur (`retryable`, `overloaded`, `remote`, la réinitialisation), et chaque relance laisse une ligne `webhook_relance`. La fonction vit hors de `index.js` : le module d'entrée du Worker refuse un export qui n'est ni une fonction, ni une classe, ni un objet de handlers (une constante exportée l'empêchait de démarrer, reproduit dans workerd ; un essai, plus strict, n'y admet que des fonctions et des classes).
4. **Les documents** : le préambule de [deroules.md](deroules.md), [deploiement.md](../deploiement.md) et l'en-tête de `scripts/apres_deploiement.sh`.

Ajouté ensuite (décisions 3 et 4 de la section 7) : `--containers-rollout=immediate` en « remplacer », la relance de l'erreur 100146 dans le flux, et `scripts/verifier_remplacer.sh`, qui lit la révision de chaque cellule dans ses relevés après un « remplacer ».

## 5. Ce que coûte l'option

Au moment du déploiement, chaque objet actif est réinitialisé. Lu dans le code, pour ce qui peut être en cours à cet instant :
- **un webhook WhatsApp** : la porte a déjà répondu à Meta. L'objet lit le stockage dès son entrée (`gel()`, `veiller()`) : selon la documentation, la requête s'arrête alors avec l'erreur de la réinitialisation, **avant que l'objet ne garde le webhook**. Sans la relance du point 3, ce message serait perdu. Avec elle, il repart une seconde plus tard vers l'objet neuf (au pire une vingtaine de secondes avec les relances de la plateforme, sous les 30 s de `waitUntil`). La fenêtre est de quelques millisecondes par webhook (le noyau répond « reçu » sans attendre le tour) ;
  Le message n'est lu qu'une fois (le noyau garde son identifiant), mais l'objet peut recevoir le webhook deux fois si l'erreur vient après qu'il l'a reçu : un envoi refusé par Meta est alors noté deux fois, et deux messages d'une même personne peuvent s'inverser pendant la seconde d'attente ;
- **une requête de l'API** en cours (un tour entier, plusieurs secondes) : selon la documentation, elle peut finir si elle n'accède plus au stockage, ce qui est son cas une fois transmise au conteneur ; sinon elle échoue et l'appelant réessaie. De toute façon, le conteneur est remplacé dans la minute qui suit ;
- **une alarme** en cours (la veille, un rappel) : la plateforme la retente ;
- **un arrêt doux** en cours (`arreterEnDouceur`, un redémarrage demandé) : interrompu. Le conteneur est de toute façon remplacé par la plateforme juste après ;
- **un conteneur encore sur l'ancienne image**, piloté par l'objet neuf pendant le déploiement par paliers (10 %, puis 100 %) : sans danger tant que l'échange entre l'objet et l'amorce garde ses versions (section 2.1) ; au banc de la console, 13 à 50 s (B4) ;
- **l'atelier** : une requête en cours (une mise en service, un essai) peut être coupée ; le relevé d'un pilote se refait la minute suivante ;
- la mémoire de l'objet (`demarrage`, `arret`, le cache du suivi, l'état de la recopie) : relue du stockage, rien de durable n'y vit.

Ce coût n'est pas nouveau : sans l'option, un objet qui ne s'endort pas est réinitialisé de même à la fin des 300 s, à un instant que personne ne choisit, souvent quand le conteneur neuf vient de démarrer. L'option le place au moment du déploiement, aux heures creuses, juste avant le remplacement des conteneurs, qui coupe de toute façon.

## 6. Estimé et à vérifier

- **L'hibernation d'une cellule calme après l'arrêt de son conteneur** (estimé, section 3) : non mesurée.
- **L'atelier relancé par son objet ancien le 30.11.2026** (à vérifier) : sa révision dans un relevé de l'atelier, ou `MEGGA_REVISION` dans son conteneur, n'a pas été lue. Il a été remplacé de nouveau au moins par chaque déploiement suivant. Depuis le 03.12.2026 (PR #372), l'atelier a un relevé, rangé au déclencheur de la porte, que `scripts/verifier_remplacer.sh` attend avec ceux des cellules.
- **Un conteneur qui garde l'interception de la réserve quand son objet est réinitialisé** (à vérifier) : la question se posait déjà à la fin de chaque report ; au banc de la console (B4), l'objet neuf a piloté l'ancien conteneur 13 à 50 s sans dommage visible, sans le verdict des révocations.
- **`wrangler secret put`** reporté comme un déploiement (à vérifier) : si oui, un secret changé n'atteint pas un conteneur relancé pendant le report.
- **La relance du webhook** : la forme exacte de l'erreur de réinitialisation en production (`durableObjectReset`, le message, `retryable`) n'est pas documentée et jamais vue dans nos journaux ; la ligne `webhook_relance` et les drapeaux de « transmission en échec » la montreront. Essayée avec de faux objets (`porte/test/porte.test.js`) ; le démarrage de la porte vérifié dans workerd, en local.

## 7. Ce que Julien doit décider

1. **Garder cette correction** (recommandé), ou la retirer : ramener `.github/workflows/deployer.yml` à `main`. La relance du webhook (`porte/src/webhook.js`) sert dans les deux cas, puisque la réinitialisation arrive aussi à la fin du report. **Décidé par Julien le 02.12.2026 : la garder** (« Oui, la garder ») ; elle s'applique dès la PR fusionnée, donc au prochain « remplacer » de la porte.
2. **Un essai sur le banc** (`megga-agents-banc`), sur un accord à part, ou s'en tenir à la lecture et au banc de la console. **Accordé par Julien le 02.12.2026 (« Oui, avec C ») et joué le même jour** : [banc-remplacer.md](banc-remplacer.md), section 12 (l'option `immediate` confirmée ; la coupure d'environ 200 s vient du démarrage sur l'image neuve). Les étapes proposées d'abord :
   1. lire l'état du banc (une cellule de l'option B, son relevé, sa révision) ;
   2. un « remplacer » sans l'option, une image neuve, des messages envoyés toutes les 10 s pendant 6 minutes ; chronométrer la coupure, et lire la révision rendue par le conteneur relancé ;
   3. le même « remplacer » avec `--durable-objects-code-update-mode immediate` ;
   4. comparer : la coupure, la révision, les messages tous lus ;
   deux déploiements du banc, environ 30 minutes.
3. **Le déploiement des conteneurs** : le garder progressif, ou passer `--containers-rollout=immediate` comme la console. Avec deux cellules allumées, la différence est faible ; elle grandira avec le nombre de clients. **Décidé par Julien le 02.12.2026 : `immediate`**, dans le flux « remplacer ».
4. **Un contrôle après « remplacer »** : la révision de chaque cellule allumée, lue dans les relevés ou par `GET /admin/clients/:id/base` ; il demanderait le jeton d'administration dans GitHub, ou une étape faite à la main après le flux. **Décidé par Julien le 02.12.2026 : le faire.** Fait comme une étape à la main, `scripts/verifier_remplacer.sh`, pour garder le jeton d'administration hors de GitHub (mon choix, à revoir si Julien le veut dans le flux). Elle lit les relevés, qui portent la révision remise au conteneur (`GET /admin/clients/:id/base` ne rend que celle de l'objet). Depuis le 03.12.2026 (PR #372), il attend aussi la révision de l'atelier, dans son propre relevé.

## 8. Le mode de défaillance que j'aurais manqué

1. **J'ai d'abord cru que le report cassait chaque « remplacer » de la porte.** Les relevés du 29 et du 30.11.2026 disent le contraire pour les deux cellules : la nouvelle révision. Le risque est réel, mais là où l'objet reste occupé (l'atelier, une cellule active), pas partout.
2. **L'option a un coût qui pouvait perdre un message** : un webhook à l'instant de la réinitialisation, après la réponse à Meta, avant la garde de l'objet. D'où la relance ; sans elle, l'option aurait échangé un défaut rare et silencieux contre un autre.
3. **`apres_deploiement.sh` aggravait le cas** pendant le report : le redémarrage qu'il demande est fait par l'objet ancien.
4. **Le report ne protège pas les requêtes en cours d'un objet qui ne dort jamais** : il ne fait que retarder la réinitialisation. L'argument « garder le report pour que les requêtes finissent » ne vaut que pour un objet qui s'endort dans les 300 s.
5. **Le contrôle des trois applications peut se tromper** si wrangler change le texte de sa ligne : le flux échouerait alors à tort, la porte déployée. Le message le dit ; c'est le même contrôle que celui de la console.
6. **Une constante exportée depuis `index.js` aurait empêché la porte de démarrer** (le runtime y refuse un nombre ; il n'admet que des fonctions, des classes et des objets de handlers). Les essais tournent sous Node, qui ne le contrôle pas : 294 essais verts sur un Worker qui ne démarrait pas. Trouvé par la relecture à l'aveugle, reproduit dans workerd en local ; un essai vérifie maintenant les exports, et le démarrage de la porte a été essayé dans workerd (`wrangler dev --local`, sans conteneurs).
7. **La première relance réutilisait la liaison qui venait d'échouer**, qui peut rester cassée : trouvé par la seconde relecture, corrigé.
8. **La relance sur l'erreur 100146** (« version du Worker introuvable ») manquait au flux de la porte ; ajoutée ensuite (section 4). Chaque relance envoie de nouveau tout le déploiement, donc une nouvelle version : en « remplacer », les objets sont réinitialisés une seconde fois, et l'on n'a pas vérifié si les conteneurs le sont aussi (même chose dans le flux de la console).
9. **Ce lot touche le flux de déploiement de la production** et le chemin des webhooks : d'où la décision 1, et quatre relectures avant la fusion.

## 9. Le déploiement du 02.12.2026

Sur l'ordre de Julien (« Fusionne et déploie »), après quatre relectures : la mienne, puis trois à l'aveugle par megga-relecture-code. La PR 337 fusionnée dans `main` à 01 h 10 UTC (`b982fc13`), ses 13 contrôles verts sur `0061d3a6`. Four Seasons Properties n'a pas été prévenu : le déploiement ne coupait aucune cellule (ci-dessous).

**« garder », pas « remplacer »** (lu) : le dernier déploiement de la porte, le 01.12.2026 à 20 h 23 UTC (run 46737107017, `5deb8c8b`), était un « remplacer » ; l'image ne copie que `fiche`, `pyproject.toml`, `noyau`, `packs`, `atelier`, `pilote` et `socle` (`socle/Dockerfile`), dont aucun fichier n'a changé de `5deb8c8b` à `b982fc13`, pas plus que `porte/wrangler.jsonc`. Seuls `porte/src/index.js` et `porte/src/webhook.js` partaient (et deux fichiers d'essais). Un « remplacer » aurait coupé chaque cellule sans raison. L'option du flux et le contrôle des trois applications n'ont donc pas encore servi.

| Fait | Comment | Valeur |
|---|---|---|
| Le flux | run 46785061876, « garder », lancé à 01 h 10 min 28 s UTC | 295 essais réussis ; aucune migration de l'annuaire ; la porte envoyée à 01 h 11 min 19 s ; version `48b46f36`, étiquette `b982fc136c46` |
| La version en service | `npx wrangler deployments list` | `48b46f36` à 100 % |
| La porte | `curl https://megga-agents.api-963.workers.dev/` | 200 |
| Les applications de conteneurs | `npx wrangler containers list` | inchangées depuis le 01.12.2026 vers 20 h 27 UTC ; l'Europe 2 instances, l'atelier 1, les États-Unis aucune |
| Les objets, à 01 h 14 UTC | `GET /admin/clients/megga-estates/base` et `GET /admin/atelier/base` | tous deux sur `48b46f36` (`b982fc136c46`), protocole 2, conteneur allumé, ni gel ni alerte ; la dernière amorce annoncée le 01.12.2026 vers 20 h 28 UTC : **aucun redémarrage** |
| Four Seasons Properties | pas lu, sans accord de Julien | son conteneur est dans l'application Europe, inchangée |
| Les journaux | `npx wrangler tail megga-agents`, deux écoutes de 1 min 15 et 1 min 30 après le déploiement | 142 événements, tous réussis ; aucune exception, erreur ni avertissement ; aucune ligne `webhook_relance` |
| La CI de `main` sur `b982fc13` | les contrôles du commit | 14 sur 14 verts, finis après le déploiement |

**Mesuré** : les objets de `megga-estates` et de l'atelier ont pris le nouveau code moins de 3 minutes après un « garder », sans redémarrer leur conteneur.

**À retenir** :
- **Le flux est parti avant la fin de la CI de `main`** (trois contrôles tournaient encore, finis verts). Le risque était nul en pratique : la PR était à jour avec `main`, verte, et le flux rejoue les essais de la porte. La règle reste d'attendre la CI de `main`.
- **Pas encore vu en production** : un « remplacer » avec l'option ; la forme réelle de l'erreur de réinitialisation (la ligne `webhook_relance`, qui nomme le client, la montrera).
- La décision 2 (section 7) reste ouverte ; les décisions 3 et 4 ont été tranchées ensuite (PR 340).

