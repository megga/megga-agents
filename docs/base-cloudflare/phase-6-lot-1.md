# Phase 6, lot 1 : les outils des cellules employables par la console

Fait le 30.11.2026, sur le « go » de Julien. Le plan : [phase-6.md](phase-6.md), sections 3.1 et 10 (PR 291). Les règles : [prompt.md](prompt.md).

Le but : que le Worker de la console (`megga-console`) puisse écrire une classe qui hérite de `Conteneur` et emprunte les outils de la base, comme l'Atelier (ADR-020), **sans changer le comportement de la porte**. Rien n'est déployé, aucun secret n'est posé, aucune ressource n'est créée, Neon n'a pas été lu. `console/` n'est pas touché.

Chaque fait porte sa source : **lu**, **mesuré** (commande, lieu, date), **estimé**, **à vérifier**.

## 1. Ce qui est fait

Trois fichiers changent dans `porte/`, et un document s'ajoute.

**`porte/src/agent.js`**
- `Conteneur` est exportée.
- `OUTILS_DE_LA_BASE` reste exportée, inchangée (14 outils).
- `emprunterOutilsDeLaBase(Classe)` (nouvelle, exportée) : pose ces outils sur une classe qui hérite de `Conteneur`. L'Atelier passe désormais par elle : la même boucle `Object.defineProperty` qu'avant. Une classe qui n'hérite pas de `Conteneur` est refusée.
- `exporterDUneCellule` (nouvelle, exportée) : l'export des clients (`AgentClient.prototype.exporter`). `exporterSiDu`, emprunté, appelle `this.exporter` : une classe qui emprunte les outils doit porter `exporter`. L'Atelier l'appelle par `AgentClient.prototype.exporter.call(this, …)` ; la console, qui ne voit pas `AgentClient`, l'appellera par ce nom.
- La constante `PORT = 8080` disparaît. Deux champs statiques de `Conteneur` la remplacent : `static port = 8080` et `static cheminSante = "/sante"`. Les classes de la porte (`AgentEurope`, `AgentEtatsUnis`, `Atelier`) ne les redéfinissent pas : elles héritent des valeurs d'aujourd'hui.
- Les **12 appels** `getTcpPort(PORT)` lisent `getTcpPort(this.constructor.port)` (relevé par le remplacement, lu dans le diff). Les **2 adresses de santé** (`demarrer` et `refusDuService`) passent par `santeDe(this)`, qui lit `cheminSante` sur la classe.

**`porte/src/reserve.js`** : la table fermée `OBJETS` reçoit `"console/eu": { liaison: "CONSOLE", juridiction: "eu" }`. La porte n'a pas de liaison `CONSOLE` : chez elle, des props de la famille `console` restent refusées, comme avant (« objet introuvable », 503).

**`porte/test/console-emprunt.test.js`** (nouveau, 10 essais) : une classe `ConsoleFactice` qui hérite de `Conteneur`, famille `console`, port 3000, santé `/api/sante`, avec un stockage en mémoire, deux `R2Simule` et un faux conteneur qui note le port et le chemin de chaque appel. Aucune liaison de la porte : ni `ANNUAIRE`, ni `META_*`, ni `AGENTS_*`, ni `ATELIER`. L'essai n'importe ni `src/index.js` ni `src/zones.js`.

**Ce document.**

### Les endroits où `Conteneur` et les outils empruntés emploient le port et la santé (lu)

| Où | Quoi | Employé par la console |
|---|---|---|
| `Conteneur.fetch` | port : toute requête transmise | oui |
| `Conteneur.demarrer` | port et santé : la sonde du démarrage, et le refus de l'amorce (503, `etat: "refus"`) | oui |
| `AgentClient.refusDuService` (emprunté) | port et santé : le refus d'un service « restauration » ou « migration » | oui |
| `AgentClient.exporter` (par `exporterDUneCellule`) | port, et `/interne/exporter` avec le jeton interne | oui |
| `AgentClient.vider` | port, et `/interne/vider` | non, pas emprunté : `Conteneur.vider` est vide. La console l'écrira (lot 2) |
| `effacerPersonne`, `rejouerUn`, `suivre`, `entretenir`, `cles`, `traiterAlarme`, le relevé | port, et des routes du noyau | non : propres aux clients |

Les chemins `/interne/vider` et `/interne/exporter` restent écrits tels quels. Parmi les outils empruntés, seul `/interne/exporter` est demandé au conteneur (l'essai le vérifie).

## 2. Mesuré

Toutes les mesures : sur ce Mac, dans le worktree `base-phase-6-lot-1-395487`, le 30.11.2026, Node de la machine.

- **Avant tout changement** : `cd porte && npm ci && npm test` : 282 essais, 282 réussis, 0 échec.
- **Après** : la même commande : 292 essais, 292 réussis, 0 échec (282 d'avant, plus les 10 nouveaux). Aucun essai existant n'est modifié (`git status` : seuls `src/agent.js` et `src/reserve.js` changent, et un fichier d'essai s'ajoute).
- **L'essai attrape un retour en arrière** : en remettant dans `refusDuService` le port `8080` et le chemin `http://container/sante` écrits en dur, 2 des 10 nouveaux essais échouent (`node --import ./test/bouchons/enregistrer.js --test test/console-emprunt.test.js`). Le fichier a été remis aussitôt.
- **L'import sans liaison** : `node --import ./test/bouchons/enregistrer.js --input-type=module -e 'await import("./src/agent.js"); await import("./src/reserve.js"); await import("./src/exports.js")'` rend sans erreur. Aucun module importé n'exécute de code qui lit une liaison au chargement (relevé des `const x = f(…)` de premier niveau : aucun).

## 3. Ce que l'essai de la classe « console » vérifie

1. Les quatre imports (`Conteneur`, les outils, `Reserve`, `Exports`), les outils posés sur la classe et sur elle seule, une classe étrangère refusée ; aucun des modules importés ne tire `index.js` ni `zones.js`.
2. Comme l'essai de l'atelier : ce que lit chaque outil emprunté (et l'export) existe sur la classe de la console, ni `super`, ni champ privé. En plus : la seule méthode que `Conteneur` appelle sans la porter est `environnement()` ; aucun `getTcpPort` n'a un autre argument que `this.constructor.port` ; aucun chemin de santé écrit en dur ; plus de constante `PORT` ; les classes de la porte héritent de 8080 et `/sante`.
3. Le démarrage sur l'option B : la sonde sur le port 3000 et `/api/sante` ; l'environnement (`MEGGA_RECOPIE`, la base locale, la clé publique, jamais `DATABASE_URL_NEON`) ; les props `console/console/<incarnation>`, juridiction `eu` ; les deux interceptions ; l'incarnation tirée sans annuaire.
4. Une requête passe sur le port 3000 ; sous le gel, 503 et rien n'est demandé au conteneur.
5. Le refus de l'amorce lu sur `/api/sante` : arrêt doux, bail retiré, alerte « refus ».
6. L'export sur le port 3000, à `/interne/exporter`, avec le jeton interne tiré du nom `console` ; `exporterSiDu` passe par l'enveloppe ; sans `ADMIN_TOKEN`, refus.
7. La migration depuis Neon : gel exigé ; le service « migration » reçoit l'adresse rangée dans l'objet (pas un secret du Worker comme `CONSOLE_BASE_URL`), sans l'entrée des exports ; `refusDuService` lit la santé de la console.
8. Un `cheminSante` écrit sans barre au début reste un chemin du conteneur.
9. `objetDe` : la famille `console` est jointe dans le Worker qui a la liaison `CONSOLE`, refusée par la porte ; le Worker de la console ne joint ni un client ni l'atelier ; pas de console aux États-Unis ; le nom doit redonner l'objet.
10. `Reserve.fetch` et `Exports.fetch` : dans le Worker de la console, l'objet joint par son nom ; avec les liaisons de la porte, 503 et aucun objet joint.

## 4. Estimé et à vérifier

- **À vérifier (lot 2)** : wrangler, lancé depuis `console/hebergement`, met bien `../../porte/src/*.js` dans le paquet du Worker de la console (esbuild suit les imports relatifs hors du dossier ; `cloudflare:workers` reste externe). L'essai : `npx wrangler deploy --dry-run --outdir` depuis `console/hebergement`, sans déployer.
- **Estimé** : la taille ajoutée au paquet de la console. `agent.js` tire aussi `annuaire.js`, `alertes.js`, `meta.js`, `releves.js`, `effacements.js` (709 lignes en tout, mesuré par `wc -l` le 30.11.2026 ; du code mort pour la console). Rien n'y lit une liaison au chargement (mesuré, section 2) ; le coût est la taille, pas une panne. À mesurer au `--dry-run`.
- **À vérifier (lot 2)** : `versions()` lit `this.env.VERSION_PORTE`. Sans liaison de ce nom dans le Worker de la console, `GET …/base` montrera `porte: null` et `MEGGA_REVISION` ne sera pas posé. Le lot 2 pose `"version_metadata": { "binding": "VERSION_PORTE" }` dans son `wrangler.jsonc`, ou le nom se lit aussi sur la classe.

## 5. Le mode de défaillance que j'aurais manqué (relecture)

1. **La santé pendant les services « restauration » et « migration » (lu dans `noyau/amorce.py`, classe `Sante`)**. Dans le noyau, c'est l'amorce, pas l'application, qui répond pendant la préparation : sur le port de l'application (`PORT`, 8080), à **tout chemin**, 503 avec `{ etat, raison }`. L'amorce Node de la console devra faire de même **sur le port 3000**, au moins sur `/api/sante`, tant que `node server.js` n'est pas lancé. Sinon, pendant une restauration, `refusDuService` ne verrait jamais le refus (la connexion échoue, il rend `null`) et la restauration attendrait deux heures (`RESTAURATION_MAX_MS`) au lieu d'échouer tout de suite. Contrainte écrite pour le lot 3.
2. **Le contrat de la santé de la console, en service normal**. `demarrer` tient le conteneur pour prêt dès que la santé rend un 2xx. Lu dans `console.yml` : `/api/sante` rend aujourd'hui `{"ok":true,"revision":…}`. Si elle rend 200 avant que la base SQLite soit ouverte (ou rend 200 sans regarder la base), la porte transmettra des requêtes à une console pas prête. Et un 503 de `/api/sante` sans `etat: "refus"` est pris pour « pas encore prêt », jamais pour un refus. À vérifier au lot 2 dans `console/src`, sans le toucher avant.
3. **Un code partagé, deux Workers, deux rythmes de déploiement**. Un changement futur de `porte/src` change la console à son prochain déploiement, sans redéployer la porte, et inversement. Le protocole entre l'objet et l'amorce (`PROTOCOLE = 2`, `/_etat`) doit donc rester le même des deux côtés. Garde proposée pour le lot 2 : un essai de la console qui importe `PROTOCOLE` et le compare à ce que son amorce annonce. Et toute PR qui touche `porte/src` doit faire passer les essais de la porte **et** ceux de la console. Lu dans `.github/workflows/console.yml` : ses `paths` sont `console/**`, `atelier/**`, `noyau/**`, `packs/**`, `pyproject.toml` ; **pas `porte/**`**. Une PR qui ne touche que `porte/src` ne lance donc pas les essais du Worker de la console. Le lot 2 ajoute `porte/src/**` à ces `paths`.
4. **Le jeton interne de la console**. `jeton()` le tire de `ADMIN_TOKEN` et du nom `console`. Si le Worker de la console reçoit le même `ADMIN_TOKEN` que la porte, la porte saurait calculer le jeton interne de la console. Aucun client ne peut s'appeler `console` (`IDENTIFIANTS_RESERVES`, lu dans `recopie.js`) : pas de collision de jeton entre un client et la console. Mais un `ADMIN_TOKEN` à part pour la console isole mieux ; c'est ce que le plan propose (3.2, « un jeton d'administration à part »).
5. **`santeDe` lit une valeur de la classe**. Une URL complète dans `cheminSante` changerait l'hôte de la demande ; `getTcpPort` la mène quand même au port du conteneur (estimé d'après la documentation de Cloudflare, Containers, `getTcpPort` : à vérifier), donc rien ne sort du conteneur. La valeur est écrite dans le code, jamais lue d'une requête.
6. **Les deux nouveaux exports, `emprunterOutilsDeLaBase` et `exporterDUneCellule`**, n'étaient pas demandés en toutes lettres. Ils évitent à la console de reconstruire l'accès à `AgentClient`, qui reste non exporté (ses méthodes propres aux clients ne doivent pas lui servir). Coût : deux noms publics de plus dans `agent.js`.
7. **Ce qui n'est pas prouvé ici** : aucun conteneur réel, aucune plateforme. Le faux conteneur ne dit rien du sommeil sous Litestream (plan, 3.2) ni du comportement réel de `interceptOutboundHttp` dans un autre Worker. Ces preuves viennent du banc, aux lots 3 et 4.

## 6. Ce qui reste pour le lot 2 (`console/hebergement`)

- `ConsoleConteneur extends Conteneur` : `static famille = "console"`, `juridiction = "eu"`, `port = 3000`, `cheminSante = "/api/sante"` ; `emprunterOutilsDeLaBase(ConsoleConteneur)` ; `exporter` qui enveloppe `exporterDUneCellule` ; `vider()` vers `/interne/vider` ; `environnement()` (le seul crochet que `Conteneur` exige), qui ne remet jamais `CONSOLE_BASE_URL` au service normal une fois la console basculée.
- `secretsPermis()` : l'adresse Neon de la console, rangée dans l'objet (`DATABASE_URL`, puis `DATABASE_URL_NEON` après la bascule), posée en masqué par Julien.
- Une alarme : la veille, `exporterSiDu`, `purgerLignees`, `evaluerBase`, et les avancées de la restauration et de la migration, sur le modèle de `Atelier.alarm`.
- `wrangler.jsonc` : la liaison `CONSOLE` vers sa propre classe, `RECOPIES_EU`, `EXPORTS_EU`, `VERSION_PORTE`, les exports `Reserve` et `Exports` depuis `porte/src`.
- Le `--dry-run` qui mesure le paquet (section 4).
- Les routes d'administration, le gel en page 503, `/interne/*` fermé à Internet (plan, 3.2).
- L'essai de la vraie classe, sur le modèle de `porte/test/console-emprunt.test.js`.

## 7. Ce que Julien doit décider

Rien pour ce lot. Le lot 2 touche `console/` : il attend le « go » de Julien. La PR de ce lot attend sa relecture ; elle ne se fusionne que sur « Fusionne et déploie », et la porte n'a pas à être redéployée (D8).
