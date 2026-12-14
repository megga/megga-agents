# L'essai du « remplacer » de la porte sur le banc

Le 02.12.2026. Branche `megga/porte-banc-remplacer`, partie de `main` à `cb6eadf7`. La décision 2 de [code-des-objets.md](code-des-objets.md) (section 7), restée ouverte : un essai sur le banc, sur un accord à part. **Rien n'est lancé** : ni déploiement, ni appel au banc, ni écoute. Ce document dit ce qui sera fait si Julien l'accorde. Les règles : [prompt.md](prompt.md).

Chaque fait porte sa source : **lu** (le fichier, la page), **mesuré** (la commande, le lieu, la date), **estimé**, **à vérifier**.

## 1. Le but

Depuis la PR 340, le flux `déployer` en « remplacer » passe `--containers-rollout=immediate --durable-objects-code-update-mode immediate`, relance l'erreur 100146 (trois essais, 30 s d'écart) et exige que wrangler ait modifié les trois applications de conteneurs (lu, `.github/workflows/deployer.yml`). Rien de cela n'a encore servi en production (code-des-objets.md, section 9). L'essai doit établir, sur le banc, avec des données fabriquées seulement :

1. **La coupure d'une cellule** pendant un « remplacer » fait comme le flux, chronométrée sous des messages réguliers, comparée au même « remplacer » sans le changement immédiat du code des objets.
2. **La révision rendue par le conteneur relancé** (celle du déploiement ou l'ancienne), et si la règle de `scripts/verifier_remplacer.sh` conclut juste.
3. **Aucun message perdu**, chacun écrit une seule fois.
4. **La forme réelle de l'erreur** levée à un appel d'objet pendant sa réinitialisation (nom, message, `retryable`, `durableObjectReset`), et la ligne `webhook_relance` de la porte.
5. **Ce que fait une seconde version déployée** juste après la première, comme après une erreur 100146 : les conteneurs sont-ils remplacés une seconde fois ?

## 2. Pourquoi la mesure R45 ne suffit pas pour la comparaison

R45, essai 1 (29.11.2026, [phase-4.md](phase-4.md), 5.13 ; [mesures/banc-r45-r46-2026-11-29.json](mesures/banc-r45-r46-2026-11-29.json)) est bien un « remplacer » sans l'option des objets : 83 s de coupure, 0 tour acquitté perdu. Mais (lu dans le relevé et le compte rendu) :
- **la révision y est « inconnue »** à chaque relevé : le banc était déployé sans `--tag`, donc sans `MEGGA_REVISION`. R45 ne dit rien du point 2, le cœur de l'essai ;
- **le déploiement des conteneurs était progressif** (sans `--containers-rollout`), pas celui du flux ;
- le banc tournait sur le code d'avant la PR 269, et le compte se faisait par personne, pas tour par tour.

Il faut donc un passage de comparaison neuf (passage A), dans la même configuration que le flux à l'option des objets près. R45 reste un repère pour la durée.

## 3. Ce qui a été préparé (rien de lancé)

| Fichier | Rôle |
|---|---|
| `banc/deployer_banc.sh` | le déploiement du banc avec les options du flux : `remplacer` (les deux options), `remplacer-differe` (`--containers-rollout=immediate` seul), `garder` (`--containers-rollout=none`) ; la relance de 100146 recopiée du flux ; le contrôle que wrangler a modifié l'application de la cellule, `megga-agents-banc-celluleb1` ; `BANC_SECOND_ENVOI=1` pour le point 5. L'image de la cellule change à chaque passage par une copie de `socle/Dockerfile` avec une étiquette `LABEL` en plus, effacée à la sortie : aucun fichier suivi ne change. Avant tout envoi, il lit `banc/wrangler.jsonc` sans ses commentaires et n'accepte qu'une liste fermée : les quatorze clés de premier niveau du banc et aucune autre (donc ni `services`, ni `queues`, ni `kv_namespaces`, ni `d1_databases`, ni `tail_consumers`, ni `routes`, ni `env`, ni `send_email`, ni `workflows`) ; le nom `megga-agents-banc` et l'entrée `src/index.js` ; des liaisons d'objets à deux clés seulement (`name`, `class_name`), sans `script_name`, sur les trois classes du banc ; les seuls seaux `megga-agents-banc` ; les trois classes de conteneurs du banc, chacune avec une liste fermée de clés (jamais `name`, qui viserait une application de la production) ; des migrations qui ne créent que les classes du banc (ni transfert ni renommage) ; aucune marque de la production, ni dans le texte ni dans les valeurs décodées (un échappement `\u0041` ne la cache pas). Les variantes refusées sont essayées (section 10). Il impose `--name megga-agents-banc`, `--env-file /dev/null` et un environnement vidé (`env -i`). Il refuse un journal qui existe déjà (un dossier compris) et le crée après tous les refus, avant tout envoi. Un autre wrangler (`BANC_WRANGLER`) n'est admis qu'avec `BANC_ESSAI_LOCAL=1` et le résumé le nomme (`"wrangler":"faux"`). |
| `banc/scenario_remplacer.py` | le scénario (section 5) ; il reprend `banc/scenario_r45.py` (les tours, les relevés, la coupure, le compte tour par tour) et lance lui-même `deployer_banc.sh` au bon moment. |
| `banc/src/phase1.js` | `CelluleB1.fetch` sert `/banc/tenir` : une requête gardée ouverte qui lit le stockage toutes les 50 ms (au plus 25 s). Une réinitialisation de l'objet l'arrête à coup sûr (selon la documentation, une requête qui accède au stockage), au lieu d'une fenêtre de quelques millisecondes. `webhookDuBanc()` : le corps et la signature du webhook du banc. |
| `banc/src/index.js` | deux commandes du banc : `tenir`, et `webhook`, qui passe par `transmettreWebhook` de la porte (`porte/src/webhook.js`) avec une liaison neuve à chaque essai, comme `porte/src/index.js` ; elle rend chaque statut, chaque erreur, l'heure de début et de fin, et « perdu » si `transmettreWebhook` a levé **ou** si la dernière réponse de l'objet n'est pas en 2xx. Toute erreur d'une commande du banc est rendue avec sa forme (`forme` : nom, message, `retryable`, `overloaded`, `remote`, `durableObjectReset`, ses propriétés) ; seules les erreurs d'appel d'objet (`tenir`, `webhook`, ou une erreur qui porte un drapeau de la plateforme) sont écrites au journal, sous `banc_erreur_objet`. `tenir` rend aussi l'identifiant de version du code de l'objet. |
| `banc/faux_releves.py` | une fausse porte locale (127.0.0.1) qui sert à `scripts/verifier_remplacer.sh` la révision que chaque cellule a vraiment rendue (étape 6) : le banc n'a ni annuaire ni relevés. |
| `.gitignore` | les deux copies d'un passage de `deployer_banc.sh`. |

Ni `.github/workflows/deployer.yml`, ni `porte/`, ni la configuration de production ne changent.

## 4. Ce que le banc partage avec la production (lu dans les configurations)

| | Le banc (`banc/wrangler.jsonc`) | La production (`porte/wrangler.jsonc`) | Partagé ? |
|---|---|---|---|
| Le compte Cloudflare | `megga-agents-banc`, sur workers.dev | `megga-agents` | **oui** : le même compte (le même sous-domaine workers.dev que la porte, `api-963`), donc le même registre d'images, les mêmes plafonds de conteneurs du compte, et la même connexion de wrangler sur le Mac, qui pourrait aussi déployer la production |
| Le Worker | `megga-agents-banc`, aucune route | `megga-agents`, route `api.megga.ai` | non |
| Les objets | `CELLULES`, `AGENTS_EUROPE` (classe `CelluleB1`), `ATELIER` (classe `CelluleAtelier`) | `AgentEurope`, `AgentEtatsUnis`, `Atelier` | non : les espaces d'objets sont propres à chaque Worker ; seuls les noms des liaisons sont repris |
| Les applications de conteneurs | `megga-agents-banc-cellule`, `-celluleb1`, `-celluleatelier` (mesuré : `wrangler deploy --dry-run`, 02.12.2026) | `megga-agents-agenteurope`, `-agentetatsunis`, `-atelier` | non ; le contrôle du flux cherche les noms de la production à la lettre |
| Les seaux R2 | `megga-agents-banc` (UE), sous trois liaisons | `megga-recopies-eu`, `-us`, `megga-exports-eu`, `-us` | non (le seau du banc sert aussi la console du banc, sous `console/`) |
| La base D1 | aucune | `megga-agents-annuaire` | non |
| Les secrets | `BANC_JETON`, `NEON_HOTE` ; le conteneur reçoit des valeurs d'essai (`essai`) et un faux modèle, servi par le banc | ceux de MEGGA et des clients | non |
| L'image | construite sur le Mac depuis `socle/Dockerfile` (une copie avec une étiquette en plus) | construite dans le flux depuis le même fichier | le fichier seulement |

Les risques qui restent :
- **La connexion de wrangler** est celle du Mac, qui a les droits de la production. Garde : `deployer_banc.sh` refuse toute autre configuration et impose le nom du Worker ; l'écoute nomme `megga-agents-banc`. Les seules commandes de wrangler de l'essai qui changent quelque chose chez Cloudflare sont les envois de `deployer_banc.sh` ; le reste passe par les commandes du banc, derrière son jeton.
- **Les plafonds du compte** : une instance `basic` de plus pendant une heure environ, à côté des cellules de production (`max_instances` 50 par zone) : négligeable, **estimé**.
- **L'atelier du banc** (`CelluleAtelier`) est construit à chaque envoi avec `socle/Dockerfile` : si son empreinte diffère de celle en service et qu'un conteneur de l'atelier du banc tourne, il est remplacé. Des données fabriquées seulement ; l'étape 0 le regarde.
- **Four Seasons Properties et `megga-estates`** : aucune commande ne touche la production. Rien à leur annoncer.

## 5. Le scénario

`banc/scenario_remplacer.py <banc> <fichier du jeton> <cellule> <sortie.json> <dossier des journaux> <mode> [--second-envoi] [--avant-s 60] [--apres-s N]`

Une cellule neuve de l'option B, lancée par le vrai démarrage de la porte. Pendant toute la mesure, ensemble :
- **les tours** de R45 : un message par l'entrée par API toutes les 1,4 s environ, de soixante personnes fabriquées (`patient-r45-0` à `59`), sous la limite de 60 par minute de la clé du banc ; à chaque tour, l'état de la cellule : la santé du noyau, **la révision qu'il rend** (`MEGGA_REVISION`, posée par l'objet au démarrage du conteneur), **l'étiquette et l'identifiant de version du code de l'objet** (`base.versions.etiquette` et `base.versions.porte`), le conteneur, les webhooks gardés ;
- **une requête tenue** (`/p1/tenir`, 20 s), aussitôt relancée : chaque réinitialisation de l'objet laisse une erreur, gardée avec sa forme et son heure ;
- **un webhook toutes les 2 s** par `transmettreWebhook` (un autre numéro que celui de la cellule : le noyau l'ignore, sans appeler Meta) : livré (dernière réponse en 2xx : servi, ou gardé en 202 puis rejoué), relancé, ou perdu (une exception, ou une dernière réponse hors 2xx) ; chacun avec sa durée, ceux de plus de 30 s signalés (en production, l'envoi tourne sous `waitUntil`, borné à 30 s). 2 s : sous l'alerte des 100 webhooks gardés pour une coupure jusqu'à 200 s ;
- **l'écoute** (`wrangler tail megga-agents-banc --format json`), relancée si un déploiement la coupe.

**Avant tout envoi**, le scénario vérifie que la cellule a démarré, que sa santé rend 200 avec une révision, que l'objet porte une étiquette, que les commandes `tenir` et `webhook` répondent et que les comptes du début se lisent. Sinon il s'arrête, gèle la cellule et **ne déploie rien** (un banc resté sur un ancien code n'a pas ces commandes).

Après `--avant-s` (60 s), le scénario lance `banc/deployer_banc.sh <mode> <étiquette neuve>` et mesure encore `--apres-s` après sa fin (420 s en `remplacer-differe`, pour passer les 300 s du report ; 240 s sinon). Puis il attend que l'objet ait rejoué tous les webhooks gardés (3 minutes au plus), compte les messages tour par tour, et gèle la cellule. Quoi qu'il arrive en route, la cellule est gelée et la sortie écrite ; sur Ctrl-C ou SIGTERM, un `deployer_banc.sh` en cours est arrêté avec wrangler (son groupe de processus), ses copies effacées, et la sortie le dit (`deploiement_interrompu`) : le banc peut alors être entre deux versions.

**Ce qu'il écrit** (la sortie JSON, aucune adresse ni secret) : les heures et le résumé de chaque envoi (code, application modifiée ou non, les 8 premiers caractères de la version, 100146 vu ou non) ; chaque coupure (au moins deux relevés muets et 6 s, la règle de R45) ; les changements de la révision, de l'étiquette et de l'identifiant de version de l'objet, et la liste des versions vues dans l'ordre ; l'instant où l'objet passe au code neuf ; la révision finale et **la conclusion de la règle de `verifier_remplacer.sh`** (« à jour » si la révision commence par l'étiquette) ; les erreurs des requêtes tenues, des tours et des relevés, avec leur forme ; les webhooks livrés, relancés, perdus (par exception ou par statut), de plus de 30 s, gardés à la fin ; le décalage entre l'horloge du banc et celle du Mac (l'écart médian entre la fin d'une requête tenue vue par le banc et sa réception), qui ramène les heures des erreurs, prises par le banc, à l'horloge du scénario ; le compte tour par tour (acquittés perdus, écrits sans acquittement, écrits en double) ; les lignes `webhook_relance` et `banc_erreur_objet` et les exceptions vues par l'écoute ; les alertes de la cellule ; le gel final.

## 6. Les étapes, avec les commandes

Depuis le Mac de Julien, dans le worktree de la branche. Les variables :

```bash
cd <worktree>
BANC=https://megga-agents-banc.api-963.workers.dev
JETON=<le fichier du jeton du banc, BANC_JETON, hors dépôt : celui des essais R45 et R46>
J=$(mktemp -d)            # les journaux : hors de tout dépôt (ils portent l'adresse du banc et le compte)
M=docs/base-cloudflare/mesures
# wrangler dans le même environnement que les envois de deployer_banc.sh et l'écoute du scénario.
w() { (cd banc && env -i PATH="$PATH" HOME="$HOME" FORCE_COLOR=0 npx --no wrangler "$@"); }
```

**0. Lire l'état, sans rien changer** (5 min).

```bash
(cd banc && npm ci)
w whoami                                        # le compte, avec la connexion qu'emploieront les envois
w deployments list --name megga-agents-banc     # la version en service, notée
w containers list                               # les applications du banc, leurs instances
APP=<l'identifiant de megga-agents-banc-celluleb1, lu dans cette liste>   # containers instances veut l'identifiant
docker info --format '{{.ServerVersion}}'                              # Docker tourne (la construction de l'image)
```

Arrêt si une instance de `megga-agents-banc-celluleb1` tourne (une cellule d'un essai passé), ou si l'atelier du banc a un conteneur allumé, sans l'accord de Julien pour le laisser remplacer.

**P. Mettre le banc sur ce code** (un envoi, aucune cellule allumée ; de 3 à 6 min, **estimé** : la construction seule a pris 2 min 30 s, couches en cache, puis 3 s au second passage, **mesuré** par un `--dry-run` le 02.12.2026).

Avant l'envoi, le même passage à blanc, rien d'envoyé : le script n'a pas d'option `--dry-run`, on lui donne un wrangler qui l'ajoute (il finit en « application de la cellule non modifiée », sortie 1, ce qui est attendu à blanc ; le journal doit lister les trois applications du banc et finir par `--dry-run: exiting now.`) :

```bash
printf '#!/bin/bash\nexec %s/banc/node_modules/.bin/wrangler "$@" --dry-run --outdir %s/dry\n' "$PWD" "$J" > "$J/a-blanc" && chmod +x "$J/a-blanc"
BANC_ESSAI_LOCAL=1 BANC_WRANGLER="$J/a-blanc" banc/deployer_banc.sh remplacer "$(openssl rand -hex 6)" "$J/blanc.log"
grep -E '^- megga-agents-banc|dry-run: exiting' "$J/blanc.log"
```

Puis l'envoi :

```bash
banc/deployer_banc.sh remplacer "$(openssl rand -hex 6)" "$J/deploiement-p.log"
```

Il doit finir par `BANC_RESUME … "verdict":"déployé"` ; il confirme le nom `megga-agents-banc-celluleb1`. Puis `w containers instances "$APP"` : aucune instance.

**A. La comparaison : `remplacer-differe`** (un envoi ; 14 min environ).

```bash
python3 -I banc/scenario_remplacer.py "$BANC" "$JETON" r47-a "$J/a.json" "$J" remplacer-differe
w containers instances "$APP"   # la version de l'application de l'instance
```

**B. Le flux : `remplacer`** (un envoi ; 10 min environ).

```bash
python3 -I banc/scenario_remplacer.py "$BANC" "$JETON" r47-b "$J/b.json" "$J" remplacer
w containers instances "$APP"
```

**C. La seconde version, l'approximation de 100146** (deux envois à 30 s d'écart ; 14 min environ ; détachable).

```bash
python3 -I banc/scenario_remplacer.py "$BANC" "$JETON" r47-c "$J/c.json" "$J" remplacer --second-envoi
w containers instances "$APP"
```

Chaque passage part d'une cellule neuve, lancée sur la version laissée par le passage d'avant. Entre deux passages, rien à faire : la cellule précédente est gelée par son scénario.

**6. La conclusion de `verifier_remplacer.sh`, en local** (5 min). Le vrai script, contre la fausse porte qui sert les révisions finales des trois cellules ; un faux `security` dans le `PATH`, pour que le script ne lise jamais le trousseau :

```bash
mkdir -p "$J/shim" && printf '#!/bin/sh\necho jeton-local-factice\n' > "$J/shim/security" && chmod +x "$J/shim/security"
python3 -I banc/faux_releves.py 8798 "$J/a.json" & F=$!
for i in $(seq 50); do curl -s -o /dev/null http://127.0.0.1:8798/ && break; sleep 0.2; done   # la fausse porte écoute (10 s au plus)
PATH="$J/shim:$PATH" MEGGA_ATTENTE_MIN=0 scripts/verifier_remplacer.sh "$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["etiquette"])' "$J/a.json")" http://127.0.0.1:8798; echo "sortie $?"
kill $F
```

Puis de même pour `b.json` et `c.json`. Attendu, si la lecture de code-des-objets.md (section 2.1) est juste : A sort en 1 (l'ancienne révision), B et C en 0.

**7. Le relevé** (5 min) : les trois sorties réunies dans `$M/banc-remplacer-<date>.json`, puis vérifiées sans adresse ni identifiant :

```bash
python3 -c 'import json,sys; json.dump({"quoi": "banc-remplacer.md, les passages A, B et C", "passages": {k: json.load(open(f)) for k, f in zip("ABC", sys.argv[2:])}}, open(sys.argv[1], "w"), ensure_ascii=False, indent=1)' "$M/banc-remplacer-<date>.json" "$J/a.json" "$J/b.json" "$J/c.json"
grep -nE 'workers\.dev|api-963|registry\.cloudflare|[0-9a-f]{32}' "$M/banc-remplacer-<date>.json" && echo "à retirer avant tout commit"
```

**8. Remettre en ordre** : les cellules `r47-a`, `r47-b`, `r47-c` sont gelées par leur scénario (le vérifier par `/p1/etat`, ou `wrangler containers instances` : aucune instance) ; `rm -rf "$J"` une fois le relevé écrit (les journaux portent l'adresse et le compte). Le banc garde ce code (la branche n'ajoute au banc que deux commandes) et l'image de la dernière étiquette : rien ne s'en sert, et le prochain déploiement du banc la remplace. Aucun envoi de plus n'est nécessaire. Les recopies des trois cellules restent dans le seau du banc, sous `clients/r47-*/`, comme celles de R45 ; leur suppression attend l'accord écrit de Julien.

## 7. La durée et le nombre de déploiements

| | Envois de `wrangler deploy` | Durée, **estimée** |
|---|---|---|
| 0, lecture | 0 | 5 min |
| P | 1 | 3 à 6 min |
| A | 1 | 14 min |
| B | 1 | 10 min |
| C (détachable) | 2 | 14 min |
| 6, 7, 8 | 0 | 15 min |
| **En tout** | **5** (3 sans C), plus jusqu'à 2 relances par envoi si wrangler rencontre 100146 (chacune 30 s d'attente et un envoi de plus, comme dans le flux) | **environ 1 h** (45 min sans C) |

Le coût d'argent : une instance `basic` du banc allumée environ 40 minutes, et les requêtes des scénarios (environ 4 000 : par passage, un tour et un relevé toutes les 1,4 s, un webhook toutes les 2 s, les requêtes tenues et les 120 comptes) : négligeable, **estimé**.

## 8. Ce que chaque passage doit montrer

| | A, `remplacer-differe` | B, `remplacer` (le flux) | C, deux envois |
|---|---|---|---|
| L'objet sur le code neuf | jusqu'à 300 s après l'envoi (la cellule ne s'endort jamais : tours, requête tenue) | tout de suite | tout de suite, deux fois |
| Les réinitialisations vues (requête tenue) | une, vers la fin du report | une, à l'envoi | deux |
| La coupure | à mesurer ; R45 : 83 s | à mesurer ; le lot 8 de la console : environ 11 s, déduits de l'objet (B4) | une ou deux coupures ? |
| La révision après la coupure | l'étiquette de P, **si** l'objet ancien a relancé le conteneur (section 2.1) | l'étiquette de B | l'étiquette de C |
| La règle de `verifier_remplacer.sh` | « pas à jour » | « à jour » | « à jour » |
| Les versions de l'objet vues | l'ancienne, puis celle de A | l'ancienne, puis celle de B | l'ancienne, puis deux versions de même étiquette, distinguées par leur identifiant |
| Le second envoi | | | l'application de la cellule « modifiée » une seconde fois, ou « No changes » |

**Un trou de la production que l'essai peut montrer** (lu dans le code, **pas corrigé ici**) : `transmettreWebhook` (`porte/src/webhook.js`) ne relance que sur une exception ; elle ne lit pas le statut de la réponse de l'objet et annule son corps. Or l'objet rend tel quel le statut du noyau quand le conteneur tourne (`AgentClient.fetch`, `porte/src/agent.js`) : un 5xx du noyau, ou de l'objet, n'est ni gardé ni relancé, et la porte a déjà répondu 200 à Meta, qui ne renvoie rien. Ce webhook est perdu, sans autre trace que le journal du noyau. Le scénario compte ces cas à part (`perdus_statut`). De même, l'envoi tourne en production sous `waitUntil`, borné à 30 s : un webhook dont la relance finit après est coupé ; le scénario signale ceux de plus de 30 s (`plus_de_30_s`). La correction, si l'essai en montre, est une décision à part (elle touche le chemin des webhooks de la production).

Un résultat contraire n'est pas un échec de l'essai : c'est ce qu'il doit dire. En A, une révision neuve voudrait dire que l'objet a relancé le conteneur sur le code neuf malgré le report ; la lecture de la section 2.1 serait alors à revoir.

## 9. Ce que l'essai ne prouvera pas

- **Une vraie erreur 100146** : elle ne se provoque pas. C en est une approximation par excès : le premier envoi de C va jusqu'au bout, alors qu'un vrai 100146 arrête wrangler après l'envoi du Worker, sans doute avant les conteneurs (**estimé** : le 30.11.2026, lu dans le journal du flux, le Worker est parti 17 s avant les applications). C dit ce que fait une seconde version complète, pas ce que laisse un premier essai coupé. Ses deux envois portent la même étiquette, comme les relances du flux (`${GITHUB_SHA::12}` à chaque essai) : la révision rendue par le conteneur ne distingue donc pas les deux versions. Seuls l'identifiant de version de l'objet (relevé et requête tenue), les deux réinitialisations et les lignes « Modified application » ou « No changes » de chaque envoi les séparent ; un conteneur relancé par la première version et gardé par la seconde ne se voit pas à sa révision.
- **La production elle-même** : la classe `CelluleB1` n'a ni veille (`veiller()` vide), ni annuaire, ni relevés. Une cellule de production calme peut s'endormir pendant le report (code-des-objets.md, section 3) ; celle du banc est tenue éveillée exprès, le cas le plus dur. Le script `verifier_remplacer.sh` n'est jugé que sur une fausse porte, nourrie des révisions vues au banc.
- **WhatsApp jusqu'au noyau** : les webhooks du banc visent un autre numéro ; l'essai prouve qu'aucun n'est perdu entre le Worker et l'objet (livré, ou gardé puis rejoué), pas qu'un message WhatsApp est lu une seule fois par le noyau (`deja.nouveau`, couvert par les essais du noyau). Le « écrit une seule fois » est prouvé sur l'entrée par API, tour par tour.
- **La fenêtre réelle d'un webhook** pris dans une réinitialisation : quelques millisecondes en production ; la requête tenue force le cas pour en voir l'erreur. Une ligne `webhook_relance` venue d'un vrai webhook du banc n'est pas garantie.
- **L'image** : la révision prouve l'environnement, pas l'image (lot 8 de la phase 6, point 5) ; `wrangler containers instances` donne la version de l'application de l'instance, relevée après chaque passage.
- **Un seul passage par cas**, une seule cellule, la zone UE, sans l'atelier ni les États-Unis ; wrangler lancé depuis le Mac (Node 26) et non depuis GitHub (Node 24), l'image construite avec le cache du Mac.
- **`apres_deploiement.sh`** : pas joué (à ne pas lancer après un « remplacer », code-des-objets.md, 2.3).

**Limites connues des outils** (relecture à l'aveugle du 02.12.2026) :
- Ne pas fermer le terminal pendant un passage : le déploiement tourne dans son propre groupe et ne reçoit pas la fermeture du terminal ; le scénario, lui, s'arrête sans geler la cellule. Arrêter par Ctrl-C. Si l'arrêt de secours (30 s après le premier) a dû forcer, les copies temporaires restent dans `banc/` (ignorées par git) et le banc peut être entre deux versions : la sortie le dit (`deploiement_interrompu`).
- L'heure des erreurs est ramenée à celle du Mac par un écart qui compte tout le trajet du retour : chaque erreur est placée un peu trop tard (quelques dizaines de millisecondes, plus si le banc répond lentement). Sans requête tenue finie, l'écart vaut 0 (`"mesures": 0`).
- Une seule lecture lente de la santé avant l'envoi arrête le passage sans déployer : relancer avec une nouvelle cellule.
- `perdus_leve` peut compter un webhook que l'objet a gardé avant de relever l'erreur : le compte des pertes peut être trop haut, jamais trop bas.
- Le passage à blanc de l'étape P (section 6) passe par `BANC_ESSAI_LOCAL=1` : son résumé dit `"wrangler":"faux"` alors que c'est le vrai wrangler, avec `--dry-run`.
- Une clé de premier niveau écrite deux fois n'est pas refusée : le contrôle et wrangler gardent tous deux la dernière (lu, pas joué), aucune voie vers la production n'en sort.
- L'arrêt de l'écoute n'envoie le signal qu'à `npx` : si `npx` ne le transmet pas, un `wrangler tail` peut rester vivant et écrire encore dans `$J/tail-<cellule>.json` (pas vérifié) ; le chercher et l'arrêter après le passage.

## 10. Ce qui a été vérifié, en local seulement

| Quoi | Comment | Résultat |
|---|---|---|
| `deployer_banc.sh` | un faux wrangler et un faux `sleep` (02.12.2026) : un envoi réussi ; 100146 puis réussi ; trois fois 100146 ; une autre erreur ; « No changes » ; le second envoi (« No changes », puis 100146 relancé) ; `garder` ; `remplacer-differe` ; un journal dans le dépôt ; une étiquette mal formée ; un journal existant (laissé intact), un dossier donné pour journal ; `BANC_WRANGLER` sans `BANC_ESSAI_LOCAL=1` | tous comme attendu : les options du flux à la lettre, la copie de configuration ne change que l'image de la cellule, aucune variable `CLOUDFLARE_*` ne passe, les copies effacées, le résumé dit `"wrangler":"faux"` |
| Le contrôle de la configuration | après la relecture à l'aveugle, d'autres variantes refusées (le `name` d'un conteneur, en clair et échappé ; une image de la production ; un transfert de classe échappé depuis `megga-agents` ; un renommage ; une suppression de classe ; `script_name` échappé ; une route vers `api.megga.ai` ; une adresse `megga-agents.` dans `vars`) ; d'autres acceptées, qui ne changent que le banc (des destinations de `observability`, `rules`, `compatibility_date`, un seau du banc en juridiction `us`, une clé en double, un `tag` de migration qui n'est pas un texte) ; la vraie configuration toujours acceptée. Avant : seize variantes de `banc/wrangler.jsonc` dans une copie du dossier : `script_name` sur une liaison d'objet (seul, et vers la classe `Atelier` de la production), une autre clé dans une liaison d'objet, `services`, `queues`, `kv_namespaces`, `tail_consumers`, `d1_databases`, `routes`, `env`, `send_email`, `workflows`, le nom de la production, un autre seau, une autre classe de conteneur | la configuration du banc acceptée ; les seize refusées, sans envoi, chacune avec sa raison |
| La configuration copiée | `deployer_banc.sh remplacer` avec le vrai wrangler 4.162.0 en `--dry-run` (02.12.2026) | acceptée ; les trois applications nommées `megga-agents-banc-cellule`, `-celluleb1` (sur la copie du Dockerfile), `-celluleatelier` (sur `socle/Dockerfile`) ; l'image construite en 2 min 30 s, couches en cache, puis 3 s au second passage (après le contrôle en liste fermée) ; rien d'envoyé |
| Le Worker du banc avec ces changements | `wrangler dev --local --enable-containers=false` (workerd, sans conteneurs) | il démarre ; `tenir` tient 600 ms (12 lectures) ; `webhook` passe par `transmettreWebhook` et l'objet le garde (202, sans conteneur) ; une commande inconnue rend 404 |
| `scenario_remplacer.py` | contre un faux banc local qui simule un « remplacer » en `immediate` et en différé (une coupure de 9 s, une réinitialisation, un webhook relancé, un webhook fini en 500, un webhook de 31 s, une horloge du banc en retard de 700 ms) ; puis un faux banc sans la commande `webhook` ; puis un SIGTERM pendant un envoi lent | la coupure, l'objet neuf, les deux versions vues, la révision finale et la conclusion (« à jour » ; « pas à jour (révision …) »), les erreurs tenues avec leur forme et leur heure ramenée (décalage mesuré 703 ms), le webhook relancé, le 500 compté perdu par statut, celui de 31 s signalé, aucun webhook gardé à la fin, le compte tour par tour sans perte ni doublon, le gel final ; sans `webhook` : arrêt avant tout envoi, la cellule gelée ; sur SIGTERM : l'envoi et son wrangler arrêtés, les copies effacées, `deploiement_interrompu`, la cellule gelée |
| L'extraction de l'écoute | un faux journal de `wrangler tail --format json` (des objets sur plusieurs lignes, du bruit) | les lignes `webhook_relance` et `banc_erreur_objet` et les exceptions retrouvées |
| `verifier_remplacer.sh` contre `faux_releves.py` | les deux sorties du faux banc, un faux `security` | sortie 0 pour la révision neuve, 1 pour l'ancienne, avec le bon message |

**Pas vérifié** : tout ce qui demande la plateforme. En particulier, que l'erreur de réinitialisation remonte bien à l'appelant d'un `fetch` sur l'objet (la documentation le dit d'une requête qui accède au stockage, sans nommer l'erreur), et que `wrangler tail` reste attaché pendant un déploiement (le scénario le relance s'il s'arrête).

## 11. Ce que Julien doit accorder

**Julien accorde-t-il, par écrit, l'essai du « remplacer » sur le banc `megga-agents-banc` décrit ici : cinq déploiements du banc seul (trois sans le passage C), environ une heure, des données fabriquées, rien de la production touché ?**

**Accordé par Julien le 02.12.2026 : « Oui, avec C ».**

## 12. Les résultats du 02.12.2026

Joué de 08 h 40 à 09 h 45 UTC environ. Le relevé : [mesures/banc-remplacer-2026-12-02.json](mesures/banc-remplacer-2026-12-02.json). Cinq envois de `wrangler deploy`, tous sur le banc seul, aucun 100146 : P, A, B et les deux de C ; plus le secret ci-dessous.

**Avant l'essai** : le jeton du banc des essais de novembre était introuvable. Un jeton neuf a été tiré au hasard, posé sur le Worker du banc seul (`wrangler secret put BANC_JETON`), rangé dans `~/.megga/banc-porte/jeton` (0600), jamais affiché. Les cellules `r45-*` et `r46-*`, déjà gelées, ne s'en servent plus.

**P** : le banc sur ce code en 3 min 28 s (version `e4a95314`), l'application de la cellule modifiée.

**A0, arrêté avant l'envoi** : la cellule `r47-a`, la première à démarrer sur l'image neuve de P, n'a pas répondu dans les 180 s du démarrage de la porte (`DEMARRAGE_MS`), puis a répondu juste après. Les vérifications d'avant l'envoi ont arrêté le passage sans rien déployer. A a été rejoué sur `r47-a2` (démarrage en 12,5 s). La cause de A0 n'est pas établie ([coupure-remplacer.md](coupure-remplacer.md), 2.3).

| | A, objets en différé | B, comme le flux | C, deux envois à 30 s |
|---|---|---|---|
| Envoi(s) | 27 s | 27 s | 27 s, puis 20 s |
| L'objet sur le code neuf | à 372 s, 285 s après la fin de l'envoi | à 75 s, avant la fin de l'envoi (87 s) | à 75 s ; trois versions vues, dont la seconde de C |
| La coupure (relevés muets) | 15,5 s, puis 207 s | 212 s, une seule | 201 s, une seule |
| La révision du conteneur à la fin | l'ancienne (`85dad3d0c5a5`) | la neuve | la neuve (celle de C) |
| `verifier_remplacer.sh` | « pas à jour » (sortie 1) | « à jour » (sortie 0) | « à jour » (sortie 0) |
| Webhooks | 206 envoyés, 206 livrés | 136, 136 | 158, 158 |
| Le plus long webhook | 22,3 s | 14,1 s | 19,9 s |
| Tours acquittés perdus | **1 (le tour 96)** | 0 | 0 |
| Tours écrits sans acquittement | 1 | 11 (« Network connection lost ») | 0 |
| Écrits en double | 0 | 0 | 0 |

**Ce que l'essai établit** :
- **La forme de l'erreur de réinitialisation**, vue six fois sur les requêtes tenues : `Error`, message « Durable Object reset because its code was updated. », `retryable: true`, `durableObjectReset: true`, `remote: true`. La relance de `porte/src/webhook.js` la reconnaît par ses deux signes. Aucun webhook n'est tombé dessus (aucune ligne `webhook_relance`) : ils sont courts, et l'erreur ne frappe que ce qui est en cours à l'instant de la réinitialisation.
- **L'option `immediate` fait ce qu'on attendait** : l'objet prend le code neuf pendant l'envoi, et le conteneur relancé porte la révision du déploiement. Sans elle (A), l'objet garde l'ancien code 285 s après l'envoi, relance le conteneur avec l'ancien environnement, et le conteneur le garde : c'est le défaut lu dans le code (section 2 de [code-des-objets.md](code-des-objets.md)), vu cette fois.
- **`verifier_remplacer.sh` conclut juste** dans les trois cas.
- **Le second envoi (C) ne coupe pas une seconde fois** : une seule coupure, même longueur que B. L'objet passe par les trois versions ; le conteneur n'est pas remplacé deux fois (une seule suite de relevés muets).
- **Aucun webhook perdu**, ni par exception ni par statut, aucun au-delà de 30 s.

**Ce que l'essai montre de nouveau** :
- **La coupure ne raccourcit pas avec `immediate`** : environ 200 s dans les trois passages, contre environ 11 s au banc de la console. Elle ne vient pas du report : pendant la coupure, la porte répond « le conteneur ne répond pas » (87 à 89 fois par passage) au bout des 180 s de son délai de démarrage, puis la requête suivante relance le conteneur. La cause la mieux soutenue est dans notre code : une requête entrée dans `demarrer()` pendant que le conteneur meurt attend 180 s sans le relancer ; un démarrage refusé par la plateforme reste possible. Au banc, l'image n'est pas en cause en A et B : leurs couches étaient identiques. L'étude : [coupure-remplacer.md](coupure-remplacer.md).
- **Un tour acquitté perdu en A** (le tour 96) : le noyau a répondu 200, et le message manque au compte final. Sa cause n'est pas tranchée : plusieurs restent ouvertes ([perte-acquittee.md](perte-acquittee.md)). Pas revu en B ni en C. R45 ne pouvait pas le voir : il comptait par personne.
- **Onze tours écrits sans acquittement en B** : le client a vu « Network connection lost », le message est pourtant écrit. Un client qui renvoie écrirait un doublon ; le noyau ne dédoublonne que les webhooks.

**Incidents de l'essai** :
- L'écoute (`wrangler tail`) écrivait dans un seul fichier pour les trois passages : ses chiffres de B et C (`ecoute` du relevé : événements, issues, `banc_erreur_objet`) comptent aussi ceux des passages d'avant. Seuls ceux de A valent tels quels ; le reste du relevé, lu par passage, n'est pas touché. Corrigé ensuite : un fichier par cellule (`tail-<cellule>.json`). Trouvé par l'étude [coupure-remplacer.md](coupure-remplacer.md).
- La cellule `r47-b` n'a pas été gelée par son scénario (`gel_final: false`, sans erreur notée). Gelée ensuite à la main.
- En la gelant, un premier appel a mis le nom de la cellule dans le corps au lieu de l'adresse : il a gelé la cellule par défaut du banc, `b1` (des essais de novembre, données fabriquées), sans conteneur allumé. Laissée gelée.
- À la fin : `r47-a`, `r47-a2`, `r47-b`, `r47-c` et `b1` gelées, sans conteneur ; les quatre applications du banc à 0 instance. Les recopies `r47-*` restent dans le seau du banc, en attendant la décision de Julien.

## 13. La mesure H1 ou H2, le 02.12.2026 à 13 h 57 UTC

Sur l'accord de Julien (« Oui, le banc »), après le déploiement de `main` (`3308ecf7`, PR 345 et 348) : le banc mis sur ce code (P, version `2966979b`), puis un passage « remplacer » sur une cellule neuve, `r48-b`. Deux envois du banc seul, sans 100146. Le relevé : [mesures/banc-h1-h2-2026-12-02.json](mesures/banc-h1-h2-2026-12-02.json).

Le but était de lire la ligne `demarrer` (PR 345) à la coupure : `running: true` à l'entrée d'un démarrage lent, puis 180 s d'attente, aurait soutenu H1 ; `running: false`, puis un démarrage refusé, H2 ([coupure-remplacer.md](coupure-remplacer.md), 2.3).

Ce passage ne tranche pas, parce qu'il n'a pas reproduit la longue coupure. L'objet a pris le code neuf à 75,6 s, pendant l'envoi. La santé est tombée à 130,8 s, puis 503 à 133,0 s (l'amorce qui démarre), rien à 138,8 s, et 200 avec la révision neuve à 155,7 s : une coupure de 26,9 s, contre environ 200 s aux passages A, B et C du matin. Tout du long, l'objet a vu le conteneur en marche : la plateforme l'a remplacé sur place, sans que l'objet le voie jamais arrêté. La seule ligne `demarrer`, à 157 s, porte `running: true` : une requête entrée pendant que le nouveau conteneur démarrait, servie ensuite. Aucune attente de 180 s.

Le reste est sain : 130 webhooks livrés sur 130, aucun acquitté perdu, aucun écrit sans acquittement, la révision neuve (`verifier_remplacer.sh` : « à jour »), la cellule gelée à la fin, aucun conteneur du banc allumé après. Une alerte « le conteneur ne répond pas » est notée, sans que le relevé dise d'où elle vient.

Ce qu'on en tire (estimé, sur un seul passage) : la plateforme ne remplace pas toujours un conteneur de la même façon. Ce matin, elle l'arrêtait, et l'objet le voyait arrêté ; cette fois, elle l'a relancé sur place. La longue coupure n'apparaît que dans le premier cas. Les lignes `demarrer` et `demarrer_relance`, en production depuis la PR 345, diront à chaque « remplacer » lequel des deux s'est produit ; la règle du bail de l'option B (branche `megga/porte-demarrer-relance`) attend toujours un cas H1 ou H2 observé.
