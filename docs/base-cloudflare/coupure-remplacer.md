# La coupure d'environ 200 s d'un « remplacer » de la porte : l'étude

Le 02.12.2026, revue le même jour après une relecture à l'aveugle. Une étude, **rien de lancé** : ni déploiement, ni appel au banc ou à la production, ni écoute. Lus : le relevé [mesures/banc-remplacer-2026-12-02.json](mesures/banc-remplacer-2026-12-02.json), [banc-remplacer.md](banc-remplacer.md) (section 12), `porte/src/agent.js`, `porte/src/recopie.js`, `banc/src/phase1.js`, `banc/scenario_remplacer.py`, les configurations de la porte, du banc et de la console, [phase-4.md](phase-4.md) (5.12 à 5.15), [phase-5.md](phase-5.md), [phase-6-lot-8.md](phase-6-lot-8.md) (B4), [perte-acquittee.md](perte-acquittee.md), `docs/deploiement.md`, et la documentation publique de Cloudflare. Mesuré en local : l'image de la porte, construite sur le Mac, rien d'envoyé.

Chaque fait porte sa source : **mesuré** (le relevé, la commande), **lu** (le code, la page), **déduit** (un raisonnement sur des faits mesurés ou lus), **estimé**, **inconnu**.

## 1. Le constat

Au banc, la coupure ne vient ni du poids de l'image ni du report des objets. Elle vient d'une **attente aveugle de 180 s** dans `demarrer()` (porte), qui ne relit jamais l'état du conteneur et ne le relance jamais avant la fin de son délai ; le démarrage qui suit réussit en 13 à 22 s. Deux chemins de notre code mènent à cette attente (section 2.3). Le mieux soutenu par les relevés : **une requête entre dans `demarrer()` pendant que le conteneur meurt**, le voit encore « en marche », ne relance donc rien, et attend 180 s un conteneur déjà parti. L'autre : la plateforme refuse un démarrage. Les deux appellent la même correction, dans notre code (5.1).

## 2. D'où viennent les ~200 s (question 1)

### 2.1 Ce que le code fait (lu)

- Chaque requête vers l'objet passe par `pret()` (`porte/src/agent.js`, ligne 536), qui partage une seule promesse de démarrage entre les requêtes (`this.demarrage ??=`, lignes 552 à 557), puis par `demarrer()` (ligne 560).
- `demarrer()` n'appelle `start()` que si le conteneur **ne tourne pas à l'entrée** (`if (!c.running)`, ligne 563). S'il tourne, il ne lance rien.
- Puis, dans les deux cas, il interroge `/sante` toutes les 200 ms, chaque appel borné à 1 s, pendant `DEMARRAGE_MS` = 180 s (lignes 579 à 607), **sans relire `running`**, sans `monitor()`, sans relancer `start()`. Au bout, il lève « le conteneur ne répond pas » (ligne 608). Toutes les requêtes en attente échouent ensemble.

Selon la documentation de Cloudflare (« Container », `ctx.container`, mise à jour le 30.11.2026) : `running` vaut vrai pendant le démarrage et la marche, et passe à faux quand le conteneur s'arrête ou échoue à démarrer ; la raison d'un échec ne remonte que par `monitor()`.

Le relevé du banc lit ce même `running` (champ `conteneur`, `base()`, ligne 385) et la santé du noyau (statut 0 : conteneur arrêté ou sans réponse en 5 s ; 503 : l'amorce répond, le noyau n'est pas prêt). Un relevé toutes les 1,4 s environ ; le relevé ne lance rien (`etatB1`, `banc/src/phase1.js`).

### 2.2 Les trois passages (mesuré)

En secondes depuis le début de chaque passage, à 1,4 s près.

| Étape | A (objets en différé) | B (comme le flux) | C (deux envois) |
|---|---|---|---|
| Envoi de wrangler | 60,3 à 87,4 | 60,9 à 87,4 | 61,3 à 88,7, puis 118,7 à 138,6 |
| L'objet sur le code neuf | 371,9 | 74,7 | 75,0, puis 132,3 |
| Premier arrêt : relevé `conteneur` faux | 124,3 | 112,1 | pas vu |
| Redémarrage aussitôt | `conteneur` vrai à 125,7 ; 503 à 127,2 ; `conteneur` vrai et santé 0 à 131,4, en plein démarrage ; santé 200 à 138,4 | `conteneur` vrai à 113,4 (503) ; `conteneur` vrai et santé 0 à 117,6 ; le noyau écrit ensuite les tours 79 à 89, sans qu'aucun relevé le voie en 200 | |
| Signe d'un arrêt d'un conteneur qui servait : relevé `conteneur` **vrai**, santé 0, **juste après un 200** | 141,0 (après le 200 de 138,4) | aucun relevé ne le montre | 137,9 (après le 200 de 132,3 ; la fin du second envoi : 138,6) |
| L'arrêt, placé autrement | | après le lancement du tour 89 (vers 127 s, estimé) et avant 129,4 s | |
| `conteneur` faux, sans interruption | 142,4 à 323,7 | 129,4 à 310,4 | 139,5 à 318,8 |
| L'erreur « le conteneur ne répond pas » | 87 appels ; l'écoute en date une à 321,8 s | 89 appels | 88 appels |
| `conteneur` vrai de nouveau | 323,7 | 310,4 | 318,8 |
| Santé 200, révision attendue | 346,1 (22,4 s après) | 323,0 (12,6 s après) | 338,6 (19,8 s après) |
| Coupure comptée par le scénario | 15,5 s, puis 207,0 s | 212,2 s | 200,8 s |

Le relevé ne garde que les changements d'état (clé `changements`) : entre deux lignes, les relevés sont restés pareils. Le tour n part dans la même boucle que le relevé n (`banc/scenario_remplacer.py`) : en B, environ 1,44 s par tour jusqu'à 112,1 s (vers le tour 78), puis environ 1,37 s par relevé muet ; le tour 89 est donc parti vers 127 s (estimé). La moyenne du passage (237 tours en 327,4 s, 1,38 s) est tirée vers le bas par les 155 relevés muets. Les tours 79 à 89 ont été écrits et leur réponse perdue (« Network connection lost », mesuré) : le conteneur s'est arrêté après les avoir servis (déduit). Les comptes d'appels viennent de `formes_des_appels_en_echec`. L'écoute n'en garde que vingt lignes par passage (`lire_tail`, `banc/scenario_remplacer.py`, lignes 149 et 150).

### 2.3 Deux explications

**H1, la requête entrée pendant l'agonie** (la mieux soutenue, déduit). Le déploiement arrête le conteneur deux fois en A et B (un premier arrêt, un redémarrage, puis un second arrêt), une seule fois en C. Pendant le dernier, une requête (un tour, un webhook) entre dans `demarrer()` alors que `running` est encore vrai : elle n'appelle pas `start()`, et attend 180 s un conteneur qui s'en va. Ce que les relevés montrent :
- **en A et C, l'attente commence juste après un relevé « conteneur vrai, santé 0 » qui suit un 200** (A à 141,0 s, C à 137,9 s) : un conteneur qui servait et qui s'arrête, encore vu « en marche ». Ce relevé seul ne prouve rien hors de ce contexte : il se voit aussi en plein démarrage sain (A à 131,4 s, entre le 503 de 127,2 s et le 200 de 138,4 s) ;
- **en B, ce relevé manque** : à 117,6 s, le conteneur démarrait encore. L'arrêt se place après les tours 79 à 89 servis (vers 127 s, estimé) et avant 129,4 s. La relance de 310,4 s suit l'erreur à moins d'un tour près : l'entrée dans l'attente se place donc vers 129 à 130,4 s, de part et d'autre de `running` vu faux à 129,4 s. B ne départage pas H1 et H2 ;
- **les deux redémarrages rapides partent d'un relevé où le conteneur est déjà arrêté** : A de 124,3 (faux) à 125,7 (vrai), B de 112,1 (faux) à 113,4 (vrai). Là, `start()` est appelé, et la plateforme l'accepte aussitôt ;
- **en A, l'heure de l'erreur** (321,8 s, l'écoute, à moins d'une seconde près) situe l'entrée dans `demarrer()` vers 141 à 142 s : entre le relevé de 141,0 s (vrai) et celui de 142,4 s (faux).

**H2, un démarrage refusé par la plateforme** (possible, déduit). La requête entre quand `running` est déjà faux, appelle `start()`, et le conteneur échoue aussitôt à démarrer ; la boucle attend 180 s sans le voir.

**Ce qui ne départage pas** : `running` faux pendant 180 s, puis le retour une seconde après l'erreur, sont prédits par les deux. En B, l'instant d'entrée (vers 129 à 130,4 s) encadre `running` vu faux à 129,4 s. En C, seul l'encadrement par les relevés de 137,9 s et 139,5 s le situe.

**Ce qui fait pencher vers H1** : la plateforme accepte un démarrage tout de suite après le premier arrêt, dans A comme dans B. Rien ne montre un refus. H1 n'a besoin d'aucune hypothèse sur la plateforme, seulement du code lu en 2.1.

**A0**, la cellule `r47-a`, premier démarrage sur l'image neuve de P, sans « remplacer » en cours : `lancer()` appelle `pret()` sur une cellule neuve, dont le conteneur ne tournait donc pas (déduit : aucun relevé de l'état à l'entrée), donc `start()` a été appelé ; 181,4 s sans réponse, puis une réponse juste après (mesuré, `demarrage.attente_s`). Aucun relevé pendant cette attente. A0 n'est pas expliqué par H1 tel quel : soit un démarrage refusé (H2), soit un conteneur arrêté pendant son démarrage par le déploiement de P, juste avant (**inconnu**).

### 2.4 La décomposition de B

| Morceau | Durée | Source |
|---|---|---|
| Premier arrêt à 112,1 s, redémarrage dès 113,4 s, le noyau sert les tours 79 à 89 | de 112,1 à 127 s environ | mesuré, puis estimé (le rythme des tours) |
| Second arrêt, puis l'entrée dans l'attente | de 127 s environ à l'entrée, vers 129 à 130,4 s | déduit |
| L'attente aveugle de `demarrer()` | 180 s, finie au plus tard à 310,4 s | lu (`DEMARRAGE_MS`), déduit |
| Le démarrage relancé par la requête suivante, jusqu'à la santé 200 | de 310,4 à 323,0 s : 12,6 s | mesuré |
| **En tout** | **212 s** | mesuré |

### 2.5 Ce que ce n'est pas

- **Pas le téléchargement de l'image, en A et B.** Les images du banc `e4a95314`, `008dbaf3` et `0c12ccda` (P, A, B) ont **les seize mêmes couches** ; seule l'étiquette `LABEL` ajoutée en fin de fichier change la configuration (mesuré : `docker image inspect` sur le Mac ; lu : `banc/deployer_banc.sh`, ligne 107). L'image `17fdd710` (le premier envoi de C) aussi. Celle du second envoi de C (`6c6d6b06`) n'est pas sur le Mac : **pas vérifié** pour elle. Si la plateforme range ses images par empreinte entière et non par couche : **inconnu**.
- **Pas l'amorce, le noyau ni la restauration de la base** : ils tiennent dans les 13 à 22 s du démarrage qui réussit (une base fabriquée de quelques Ko).
- **Pas le report des objets** : B et C (objets tout de suite) coupent autant que A (objets en différé).
- **Pas la veille de 4 minutes, au banc** : la cellule du banc n'a pas de veille (`veiller()` vide, `banc/src/phase1.js`, ligne 213) ; la requête suivante relance aussitôt après l'erreur.

### 2.6 Ce qui reste inconnu

- **Laquelle des deux explications joue**, et si elles jouent ensemble. La porte ne garde ni l'instant d'entrée dans `demarrer()`, ni l'état de `running` à l'entrée, ni la raison de `monitor()`.
- **A0** (2.3).
- **Pourquoi le déploiement arrête deux fois le conteneur** en A et B. Une piste : le redémarrage qui suit le premier arrêt se fait sur l'ancienne version de l'application, que le déploiement remplace ensuite. La révision rendue ne le dit pas (elle prouve l'environnement, pas l'image).
- **Les lignes de l'écoute de B et C** dans le relevé : ce sont les vingt premières de A, aux mêmes heures, dans la fenêtre de A (mesuré : identiques ligne à ligne). L'écoute écrivait dans un seul fichier pour les trois passages ([banc-remplacer.md](banc-remplacer.md), section 12, incidents). Elles ne servent pas pour B et C.

**Une confirmation plus ancienne** (lu dans [phase-4.md](phase-4.md), 5.13) : au premier essai de R46, 193 s de coupure et l'alerte « le conteneur ne répond pas » : 180 s plus un démarrage. R45, essai 1 (83 s) n'a aucune alerte (mesuré : `alertes` vide dans [mesures/banc-r45-r46-2026-11-29.json](mesures/banc-r45-r46-2026-11-29.json)). L'attente aveugle est donc fréquente, pas systématique.

## 3. Pourquoi la console coupe environ 11 s (question 2)

| | La cellule de la porte | La console |
|---|---|---|
| Le code du démarrage | `Conteneur.demarrer()`, 180 s | **le même** : `ConsoleConteneur extends Conteneur` (`console/hebergement/src/index.js`, ligne 175) |
| Le type d'instance | `basic` | `basic` |
| `max_instances` | 3 au banc, 50 par zone en production | 2 |
| La politique | `default` | `default` |
| Ce qui s'est passé au « remplacer » | deux arrêts en A et B, un en C, puis chaque fois une attente aveugle de 180 s | B4 (lot 8) : l'objet voit son conteneur arrêté à 52,9 s, la console servie à 61,0 s : un arrêt, un démarrage relancé et réussi |

La console n'a rien de plus rapide dans sa façon de redémarrer (lu). À B4, aucune attente de 180 s : sous H1, aucune requête n'est entrée pendant l'agonie du conteneur (déduit, un seul passage). Un seul arrêt n'y suffit pas : C n'en a eu qu'un et a attendu 180 s. Le lot 7 avait vu la console revenir 226 s après un « remplacer » (M7, en différé) : 25 s, plus 180 s, plus environ 20 s donneraient le même chiffre. **À vérifier**.

Au banc, un « remplacer » coupe donc environ 15 s sans attente aveugle, et environ 200 s avec, pour la porte comme pour la console (déduit). La taille de l'image et le type d'instance ne départagent pas les deux cas au banc.

### 3.1 Les images, mesurées sur le Mac

L'image de la porte (`socle/Dockerfile`), construite sur le Mac le 02.12.2026, compressée, par couche :

| Couche | Mo |
|---|---|
| Debian, Python (les trois couches de l'image de base, épinglée par son empreinte) | 43,3 |
| L'archive de Litestream (`ADD`), effacée plus loin mais **gardée dans sa couche** | 17,5 |
| Litestream extrait | 17,6 |
| Node, copié depuis l'étage `fiche` | 42,4 |
| Le service `fiche` et ses dépendances | 6,9 |
| Le code (`noyau`, `packs`, `atelier`, `pilote`) | 1,0 |
| `pip install .` : les dépendances **et** le code, après la copie du code, donc refaite à chaque changement du code | 59,7 |
| **En tout** | **188,3** |

Ce qui change d'une construction à l'autre : l'image de la production du 26.11.2026 (`agenteurope:80bbaaf5`, encore sur le Mac) et celle construite ici partagent leurs quatre premières couches, celles de l'image de base, et **plus aucune ensuite, dès la couche `WORKDIR /app`**, qui ne dépend pourtant d'aucun fichier du dépôt (mesuré, `docker image inspect`). Une construction sur une autre machine refait donc toutes les couches au-delà de l'image de base : environ 145 Mo compressés par « remplacer » (déduit).

Décompressée : 564 Mo, dont 244 Mo de paquets Python, 112 Mo pour Node et 53 Mo pour Litestream (mesuré, `du` dans le conteneur, sur le Mac).

La console : sa construction sur le Mac a échoué (mémoire épuisée sous l'émulation amd64, à `npm run build`) ; rien de mesuré pour le code d'aujourd'hui. Ses images du 20.11.2026, encore sur le Mac, pèsent **106,4 Mo compressés en 9 couches**, dont environ 25 Mo pour l'application ; le reste est l'image de base de Node, épinglée (mesuré, `docker save`). Le Dockerfile d'aujourd'hui y ajoute le binaire de Litestream, sans son archive : **estimé** autour de 125 Mo, dont environ 45 Mo refaits à chaque construction, contre environ 145 Mo pour la porte. Un écart réel, mais qui n'explique pas le banc de la porte, où aucune couche n'était neuve en A et B (2.5).

## 4. Ce que ça donnerait en production (question 3)

**Ce qui tourne** (corrigé le 02.12.2026 ; lu en production le 02.12.2026 : `GET /admin/clients/<id>/base` et `GET /admin/atelier/base` rendent `recopie.active: true` pour Four Seasons Properties, `megga-estates` et l'atelier) : les cellules des clients et l'atelier sont **sur l'option B** depuis le 30.11.2026. La première version de cette étude les disait encore sur Neon, d'après [phase-5.md](phase-5.md) : c'était faux. Ce qui suit sur Neon vaut seulement pour la console, jusqu'à sa bascule (déroulé 13) ; pour les clients, il faut ajouter la restauration de la base au démarrage, comme au banc. Et la relance de `demarrer()` (PR 345) ne joue pas sous l'option B : elle ne protège aujourd'hui que la console. Le dernier relevé écrit des instances, le 30.11.2026 ([phase-4.md](phase-4.md), 5.15) : deux en Europe (Four Seasons Properties et `megga-estates`), aucune aux États-Unis, une pour l'atelier. **À relire** avant tout « remplacer ». Tout « remplacer » touche Four Seasons Properties : **Julien doit être prévenu avant**.

Ce qui vaut sur Neon comme sur l'option B (lu) : le même `demarrer()`, donc la même attente aveugle possible. Ce qui change par rapport au banc :
- **L'image est vraiment neuve** : environ 145 Mo de couches à récupérer (déduit, 3.1) ; leur temps de récupération chez Cloudflare est inconnu.
- **Pas de restauration de base** sur Neon : le noyau se reconnecte à sa base.
- **Qui relance le démarrage** : un message qui arrive (`pret()` tout de suite) ; sinon la veille, au plus 4 minutes après le dernier passage de l'alarme (`VEILLE_MS`) ; après une erreur de démarrage dans l'alarme, la suivante vient 1 minute plus tard (`REESSAIS_ALARME_MS`). L'atelier redémarre à la première requête, dont celles de ses évaluations au déclencheur des 5 minutes ([phase-5.md](phase-5.md), 5.10) ; son alarme ne relance pas le conteneur, sauf un export dû (lu, `Atelier.alarm`).

**La seule mesure de production** part de là ([phase-5.md](phase-5.md), 5.10, le « remplacer » sur Neon du 30.11.2026, relevé toutes les 30 s) : le déploiement lancé à 10 h 00 UTC, les trois applications à zéro instance à 10 h 03, prêtes à 10 h 04 ; la veille relance une cellule à 10 h 05, l'atelier à 10 h 05, l'autre cellule à 10 h 06 : **deux à trois minutes de coupure par cellule**. Le 29.11.2026, une à deux minutes ([phase-4.md](phase-4.md), 5.12). Aucune alerte « le conteneur ne répond pas » ces deux jours : pas d'attente aveugle vue en production.

| Cas | Coupure |
|---|---|
| Comme le 30.11.2026 : cellules calmes, relancées par la veille | deux à trois minutes (mesuré, une fois) ; la récupération de l'image y est comprise |
| Une requête ou une alarme entre pendant l'agonie du conteneur (le cas du banc) | les 180 s courent à la place de l'attente de la veille, pas en plus : environ 180 s, plus le démarrage, plus jusqu'à 1 minute avant l'alarme suivante, soit environ 3 min 30 s à 5 minutes (**estimé**, jamais vu en production) ; environ 5 à 7 minutes seulement si le conteneur relancé est arrêté une seconde fois (le double arrêt de A et B) |
| L'atelier | relancé à 10 h 05 le 30.11.2026, comme les cellules (mesuré, une fois) |

Aucune borne haute n'est soutenue : deux mesures de production seulement, aux relevés de 30 s.

**Ce que la coupure coûte sur Neon** (lu) : les webhooks de WhatsApp sont gardés par l'objet et rejoués (au banc, aucun perdu, mesuré) ; les messages de l'entrée par API échouent pendant la coupure. Le tour acquitté perdu et la restauration de la base, vus ou mesurés au banc, sont propres à l'option B : ils ne s'appliquent pas à la production d'aujourd'hui ; la perte du tour 96 a plusieurs causes possibles, étudiées à part ([perte-acquittee.md](perte-acquittee.md)).

## 5. Les remèdes (question 4)

Classés du plus utile au moins utile. Rien n'est décidé.

### 5.1 Relire `running` dans la boucle, et relancer

**Quoi** : dans `Conteneur.demarrer()`, à chaque tour de la boucle de 180 s, relire `running`. S'il est faux (le conteneur est parti, ou n'a pas démarré), lire la raison par `monitor()` et la garder en alerte, puis refaire le démarrage (sous l'option B, `demarrerRecopie` : l'incarnation, le bail, les interceptions) après une courte pause, dans les 180 s au total. Et à l'entrée, garder l'heure et l'état de `running` : cela départagera H1 et H2.
- **Effet attendu** : sous H1, une correction directe : l'attente aveugle de 180 s disparaît ; il reste l'arrêt imposé par le déploiement et le redémarrage (13 à 22 s au banc, mesuré ; en production, la part de la veille et de l'image en plus, 5.2 et 5.3). Sous H2, la coupure suit le moment où la plateforme accepte, et la raison est enfin connue.
- **Coût** : quelques dizaines de lignes dans le code commun à la porte, à l'atelier et à la console, des essais dans `porte/test/`, un « remplacer » pour le mettre en ligne.
- **Risque** :
  - `start()` lève si le conteneur tourne déjà (lu) : ne relancer que sur `running` faux, jamais pendant que l'ancien tourne ;
  - garder le refus de l'amorce (503 « refus »), qui arrête volontairement ;
  - sous l'option B, un nouveau bail n'ouvre **pas** une lignée de plus : `nouveauBail` attend les écritures en cours de l'ancien titulaire, et n'ouvre une lignée neuve que si cette attente dépasse 30 s (`ATTENTE_ECRITURES_MS`, `porte/src/recopie.js`, lignes 52 et 340 à 359, lu).
- **Le bail, sous l'option B** : relancer plus tôt tire le bail neuf plus tôt, donc retire plus tôt le droit d'écrire à l'instance qui meurt ; la façon de le concilier avec l'attente de sa dernière recopie (R-i) est tenue dans [perte-acquittee.md](perte-acquittee.md). Sur Neon, pas de bail.
- **À mesurer** : le même passage B au banc, avec l'état de `running` à l'entrée et la raison de `monitor()` dans le relevé, et la coupure.

### 5.2 Ne plus attendre la veille après un arrêt

**Quoi** : quand le conteneur s'arrête (la fin de `monitor()`), poser une alarme proche au lieu d'attendre la veille ; après un échec de démarrage dans l'alarme, revenir plus tôt qu'une minute.
- **Effet attendu** : pour une cellule calme, la part d'attente de la veille : une à deux minutes le 30.11.2026 (les applications prêtes à 10 h 04, les cellules relancées à 10 h 05 et 10 h 06, au pas de 30 s ; estimé). Sans effet au banc, relancé par ses tours.
- **Coût** : faible ; mais `monitor()` ne survit pas à une réinitialisation de l'objet (lu), et en « immediate » l'objet est réinitialisé à chaque déploiement : à reposer au démarrage de chaque nouvelle instance de l'objet.
- **Risque** : faible ; garder la montée par paliers si le conteneur ne repart jamais.
- **À mesurer** : au banc, une cellule sans tours (avec une veille réelle), un « remplacer ».

### 5.3 Une image mieux rangée, et reproductible

**Quoi** : Litestream dans un étage à part (comme la console : 17,5 Mo de moins) ; les dépendances Python installées avant la copie du code, le code dans sa propre petite couche ; une construction reproductible (dates fixées, `SOURCE_DATE_EPOCH`).
- **Effet attendu** : sans changement de dépendances, une mise en production ne porterait qu'environ 1 à 8 Mo de couches neuves au lieu d'environ 145 (estimé). Surtout : **un déploiement dont le contenu de l'image n'a pas changé ne changerait plus l'image**, donc ne remplacerait aucun conteneur. Sur l'attente aveugle elle-même, aucun effet (déduit).
- **Coût** : moyen (le Dockerfile, le flux de construction, `publier.yml`, la signature).
- **Risque** : faible ; une empreinte qui change une fois, au passage.
- **À mesurer** : deux constructions du même commit sur deux machines de GitHub ; la taille des couches neuves entre deux commits.

### 5.4 La politique `durable_object`

**Quoi** : l'objet choisit l'image à chaque `start()` ; ses conteneurs sortent des déploiements progressifs (« Rollouts », 09.11.2026).
- **Effet attendu** : plus d'arrêt imposé par le déploiement, donc plus de double arrêt ; la porte change d'image à son heure, par l'arrêt doux (20 à 35 s au banc, R45 essai 2 et R46, mesuré le 29.11.2026).
- **Coût** : élevé : wrangler 4.162.0 refuse notre configuration dans ce mode (5.13) ; des applications neuves, donc une coupure de plus au passage.
- **Risque** : élevé ; un chantier de la base à part.
- **À mesurer** : d'abord la prise en charge par wrangler.

### 5.5 Préchauffer l'image avant de remplacer

**Quoi** : démarrer une instance jetable sur la nouvelle version avant le remplacement des cellules.
- **Effet attendu** : aucun sous H1, qui ne doit rien à l'image ; inconnu sous H2 et pour A0.
- **Coût** : moyen. **Risque** : faible.
- **À mesurer** : seulement si la raison lue en 5.1 montre une image pas prête.

### 5.6 Ce qui n'aidera pas

- **Un délai de démarrage plus long** : il allonge l'attente aveugle.
- **Un délai plus court, sans relire `running`** : la requête suivante relancerait plus tôt, mais un démarrage à froid réel de plus d'une minute échouerait à chaque fois (une à deux minutes vues le 17.11.2026, lu).
- **Le délai de grâce du déploiement** (`rollout_active_grace_period`) : il ne protège que les conteneurs connectés depuis moins que ce délai ; nos cellules ne dorment jamais (5.13).
- **Un autre type d'instance** : la console, en `basic` elle aussi, a coupé 11 s.

### 5.7 La recommandation

1. **5.1 d'abord** : sous l'explication la mieux soutenue, c'est la correction de la cause elle-même, en peu de code ; sous l'autre, il dit enfin pourquoi. À concevoir avec R-i de [perte-acquittee.md](perte-acquittee.md) pour l'option B.
2. **5.2 ensuite**, pour les cellules calmes de la production, que le banc ne montre pas.
3. **5.3 en parallèle**, pour d'autres raisons : moins de « remplacer » du tout.
4. **5.4** seulement si, après 5.1, le remplacement imposé reste la cause principale.
5. **5.5** seulement si la raison lue en 5.1 montre une image pas prête.

En attendant, chaque « remplacer » se fait aux heures creuses, annoncé, Four Seasons Properties prévenu, en comptant **deux à trois minutes par cellule**, la seule mesure de production (30.11.2026), et environ 3 min 30 s à 5 minutes si l'attente aveugle joue, jusqu'à 7 minutes en cas de second arrêt (estimé, jamais vu en production).

## 6. Ce que cette étude n'a pas pu établir

- Laquelle de H1 et H2 joue (2.3) : la porte ne garde ni l'état de `running` à l'entrée de `demarrer()`, ni la raison de `monitor()`.
- A0, et pourquoi le déploiement arrête deux fois le conteneur en A et B.
- Le temps de récupération d'une image vraiment neuve chez Cloudflare, et si la plateforme partage les couches d'une version à l'autre ; l'image du second envoi de C, absente du Mac.
- Si la console échappe à l'attente aveugle : un seul passage (B4), contre 226 s au lot 7.
- La coupure en production quand l'attente aveugle joue : jamais vue ; deux mesures de production seulement, aux relevés de 30 s.
- L'état réel des instances de production aujourd'hui.
- Les lignes de l'écoute de B et C dans le relevé, qui reprennent celles de A.

## 7. Ce que Julien doit décider

1. **Faire coder 5.1** (relire `running` dans la boucle, relancer, garder la raison et l'état à l'entrée), dans le code commun à la porte, à l'atelier et à la console, conçu avec R-i de l'autre étude pour l'option B, puis le mesurer au banc sur un accord à part ? Ou s'en tenir aux heures creuses ?
2. **Faire coder 5.2** (relancer une cellule calme sans attendre la veille) avec 5.1, ou après ?
3. **Ouvrir le chantier de l'image** (5.3 : Litestream à part, dépendances avant le code, construction reproductible) ?
4. **Garder 5.4** (la politique `durable_object`) pour plus tard, après la mesure de 5.1 ?
5. D'ici là, **la durée à annoncer** pour un « remplacer » : deux à trois minutes par cellule (mesuré une fois en production, le 30.11.2026), environ 3 min 30 s à 5 minutes si l'attente aveugle joue, jusqu'à 7 minutes en cas de second arrêt (estimé), Four Seasons Properties prévenu avant.
