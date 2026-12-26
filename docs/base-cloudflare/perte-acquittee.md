# Le message acquitté perdu au banc (le tour 96)

Le 02.12.2026. Branche `megga/porte-remplacer-etudes`. Une étude, sans rien lancer : ni déploiement, ni `wrangler`, ni appel au banc ou à la production, ni lecture des seaux R2. Lus : le code du dépôt, ses documents, et le relevé [mesures/banc-remplacer-2026-12-02.json](mesures/banc-remplacer-2026-12-02.json) (le passage A surtout). Les journaux de l'essai, rangés hors du dépôt, n'ont pas été lus : l'étude était limitée au code, aux documents du dépôt et à la documentation publique.

Chaque fait porte sa source : **lu** (le fichier et la ligne), **mesuré** (le relevé du 02.12.2026), **estimé** (un calcul sur les mesures), **déduit** (un raisonnement sur le code et les mesures, sans preuve directe).

## 0. En bref

- **La perte est réelle** (déduit, avec une bonne confiance). Le compte du scénario n'a pas les défauts cherchés : il lit la base après la fin de la restauration, aucune personne n'est illisible, le numéro du tour est sûr, et un 200 ne peut venir que du noyau.
- **Le tour 96 a été servi par un conteneur qui n'a vécu que quelques secondes** (estimé) : relancé par l'objet après le premier arrêt de la plateforme, sain à 138,4 s, muet à 141,0 s, arrêté à 142,4 s. Le 200 est parti entre 138,4 et environ 141 s.
- **Quand le 200 part, rien ne garantit que le message soit dans R2**, ni même écrit dans la base locale : le noyau écrit le fil en tâche de fond, et Litestream recopie au mieux en une à deux secondes, plus l'envoi par la réserve (lu).
- **La conception accepte cette perte** pour une panne brutale : un RPO de 2 s au plus, ou l'écart de recopie s'il est plus grand (lu, plan, 2.2). Le tour 96 y entre très probablement. Mais cette acceptation visait une panne rare ; depuis R45, **chaque « remplacer » est un arrêt sans l'arrêt doux, pour chaque cellule allumée** (lu).
- **WhatsApp a une fenêtre plus grande, mais seulement sans SIGTERM** (déduit du code) : le noyau répond « reçu » à l'objet quand le message n'est qu'en mémoire (le regroupement de 2,5 s, puis le tour). Sous SIGTERM, il attend ces tours avant de s'arrêter (15 s au plus sous l'option B). La perte suppose donc un arrêt sans SIGTERM, un SIGKILL immédiat, une dernière recopie en échec (option B), ou un tour plus long que ce délai. Alors le message est perdu sans réponse, et Meta ne le renvoie pas. Qu'un « remplacer » ouvre ce cas, rien ne le prouve ; un indice le suggère (3.2). Une panne de machine l'ouvre.
- **Les onze « écrits sans acquittement »** sont un risque de doublon bien plus fréquent que la perte : rien ne dédoublonne l'entrée par API, et sa documentation dit de réessayer une fois.
- **Le remède qui couvre le plus pour le moins cher** : geler les cellules (l'arrêt doux) avant un « remplacer », puis dégeler. Ensuite, une clé d'idempotence pour l'entrée par API. La confirmation de la recopie avant le 200 n'est utile que si l'on veut un RPO nul pour l'API ; pour WhatsApp, elle ne suffit pas.

## 1. Le compte est-il juste ?

### 1.1 Comment le compte se fait

- Chaque tour envoie le texte `remplacer <marque> <n>` pour la personne `patient-r45-<n mod 60>`, et garde le statut rendu (lu, `banc/scenario_remplacer.py:315-319`). La marque est tirée au hasard pour le passage.
- À la fin, le scénario lit, pour chacune des 60 personnes, les messages reçus par la base (lu, `banc/scenario_remplacer.py:470-493`, par `banc/src/phase1.js:471-477`). Il garde les numéros des textes de la forme exacte `remplacer <marque> <n>`.
- Un tour **acquitté perdu** : statut 200, numéro absent de la base. Un tour **écrit sans acquittement** : statut autre que 200, numéro présent.

### 1.2 Les erreurs possibles du scénario, une à une

| Erreur cherchée | Ce qui l'écarte | Source |
|---|---|---|
| Un compte lu avant la fin de la restauration | Le compte passe par `suivre`, qui attend `pret()` : la santé du noyau en 200. L'amorce ne rend 200 qu'après la restauration vérifiée contre le témoin. Le conteneur est sain sans interruption de 346,1 s à la fin des tours (507,5 s) ; le compte vient après, et après l'attente des webhooks gardés | lu, `porte/src/agent.js:1596-1612`, `noyau/amorce.py:693-736` ; mesuré, `changements` et `coupures` du passage A |
| Une personne illisible | Un compte illisible (statut autre que 200, ou 200 messages et plus) met la personne à part. Ici `comptes_illisibles` est vide : les 60 se lisent | lu, `banc/scenario_r45.py:93-98` ; mesuré |
| La limite de 200 messages par personne | 356 tours pour 60 personnes : 6 environ chacune, une cellule neuve (`deja_la` : 0) | mesuré |
| Un tour mal numéroté | Le numéro vient du compteur de la boucle principale, passé au fil du tour ; le texte se lit en trois mots exacts. Les 222 autres tours acquittés sont tous retrouvés | lu, `banc/scenario_remplacer.py:359` ; mesuré (223 acquittés, 1 perdu) |
| Un texte changé par le noyau | Le noyau garde le texte tel quel (`texte.strip()`) dans le fil | lu, `noyau/app.py:673`, `noyau/tour.py:561` |
| Un 200 qui ne vient pas du noyau | La commande du banc rend le statut de la réponse de l'objet ; l'objet transmet la réponse du conteneur telle quelle, ou lève ; la porte ne fabrique jamais un 200. Le noyau rend 200 seulement quand le tour a réussi | lu, `banc/src/phase1.js:319-324`, `porte/src/agent.js:531-548`, `noyau/app.py:626-680` |
| Une lignée neuve, qui aurait laissé le message dans une autre | `nouveauBail` n'ouvre une lignée neuve que si des écritures déclarées par l'ancien bail restent en cours après 30 s d'attente. À 125,7 s, la relance suit l'arrêt de 1,4 s : pas d'attente de 30 s. À 323,7 s, l'ancien conteneur est arrêté depuis plus de trois minutes, et une écriture déclarée depuis plus de 120 s est oubliée (`TICKET_MS`). L'absence de l'alerte `recopie_bail` dans la liste n'est qu'un indice faible : la liste n'est pas complète (elle ne montre pas l'alerte `transmission`, que `Conteneur.fetch` note à chaque échec) | lu, `porte/src/recopie.js:54`, `272-275`, `289-359`, `porte/src/agent.js:545` ; mesuré, `changements` |

**Conclusion** : le tour 96 a reçu 200 du noyau, et son message n'est pas dans la base restaurée. La perte est réelle (déduit). La seule réserve : la sortie ne garde pas l'heure de chaque tour, ce qui oblige à l'estimer (1.3).

### 1.3 Quand le tour 96 est parti (estimé)

Une itération de la boucle lance un tour, puis relève la santé, puis attend 1,2 s (lu, `banc/scenario_remplacer.py:359-375`). Les relevés de A donnent :
- avant la première coupure, k itérations en 124,3 s ;
- la première coupure : 10 relevés muets, puis un relevé sain à 138,4 s (l'itération k+10) ;
- la seconde : 148 relevés muets de 141,0 à 346,1 s ;
- après : de 346,1 à 507,5 s, les itérations jusqu'à la 355e.

Au même rythme avant et après les coupures, k vaut environ 86 (1,44 s par itération). **Le relevé sain de 138,4 s est donc l'itération 96, à une près.** Avec k = 85, le tour 96 serait parti à 141,0 s, sur un conteneur déjà muet : il n'aurait pas pu recevoir 200 (il aurait attendu le démarrage, puis échoué à 321,8 s). Avec k = 87, il serait parti à 136,9 s et aurait attendu le conteneur jusqu'à 138,4 s. Dans les deux cas restants, le noyau l'a servi vers 138,4 à 138,6 s.

La vie de ce conteneur, d'après les relevés de A (mesuré, sauf mention) :

| Heure (s) | Ce qui se passe |
|---|---|
| 60,1 à 87,5 | l'envoi (`remplacer-differe`) |
| 124,3 | premier relevé muet, le conteneur arrêté par la plateforme |
| 125,7 | l'objet, encore sur l'ancien code, relance un conteneur |
| 127,2 | 503 : l'amorce restaure depuis R2 |
| 138,4 | santé en 200 ; ce relevé met 1,4 s à revenir, contre 0,25 s d'ordinaire (estimé d'après le rythme) |
| 138,4 environ | le tour 96 servi, 200 (estimé) |
| 141,0 | relevé muet, le conteneur encore « allumé » pour l'objet |
| 142,4 | le conteneur arrêté |
| 321,8 | les erreurs « le conteneur ne répond pas » tombent ensemble (l'écoute en garde 19, car `lire_tail` s'arrête à 20 lignes ; le relevé compte 87 échecs de cette forme) |
| 323,7 à 346,1 | un conteneur neuf, restauré depuis R2, sain à 346,1 s |

Le message a donc été écrit par un conteneur sain pendant environ 2,5 s au plus, puis arrêté. L'écart entre le 200 et l'arrêt est de 0 à 2,5 s environ (estimé).

## 2. Le chemin du message, et la fenêtre de perte

### 2.1 De l'entrée au 200 (lu)

1. L'entrée par API de la porte (`porte/src/index.js:252-283`) vérifie la forme de la clé et transmet le corps à l'objet du client. En cas d'exception, elle rend 503 « agent injoignable ».
2. L'objet (`porte/src/agent.js:531-548`) attend `pret()` : le conteneur allumé et sa santé en 200 (`demarrer`, lignes 560-608). Puis il transmet au conteneur et rend sa réponse telle quelle.
3. Le noyau (`noyau/app.py:626-680`) vérifie la clé, les débits et le plafond, puis appelle `repondre_api`.
4. `repondre_api` (`noyau/tour.py:542-582`) :
   - note le contact (`_noter`, attendu) ;
   - **lance** l'écriture du message reçu dans le fil (`_noter_fil(..., "recu", ...)`, ligne 561) ;
   - appelle le modèle (`_executer`) ;
   - **lance** l'écriture de la réponse dans le fil (ligne 579) ;
   - rend la réponse ; le noyau répond 200.
5. `_noter_fil` ne fait que créer une tâche de fond (`_plus_tard`, `noyau/tour.py:627-629`), qui écrit dans un fil d'exécution. Une erreur y est seulement journalisée (`_sans_echec`, ligne 636 : « accessoire en échec »).
6. Litestream (`noyau/amorce.py:274-302`) regarde le WAL chaque seconde (`monitor-interval: 1s`) et envoie vers R2 chaque seconde (`sync-interval: 1s`), à travers la réserve de l'objet. Rien ne lie le 200 à cet envoi.

### 2.2 Ce qui n'est pas dans la recopie quand le 200 part

- **L'écriture locale du fil n'est pas attendue** (lu). Le message reçu est écrit avant l'appel au modèle : avec un vrai modèle, il est en général écrit bien avant le 200. La réponse est écrite juste avant le 200, et le 200 peut partir avant elle. Sous un verrou d'écriture (le délai d'attente est de 5 s), le fil peut être écrit après le 200.
- **La recopie n'est pas attendue** (lu). Entre l'écriture et R2 : jusqu'à une seconde avant que Litestream voie le WAL, jusqu'à une seconde avant l'envoi, puis l'envoi par la réserve. Au banc, une confirmation coûte environ 350 ms (estimé par différence, [phase-6-lot-7.md](phase-6-lot-7.md), M2). **Fenêtre estimée : de 0 à environ 2,5 s en régime normal.**
- **Juste après un démarrage, la fenêtre peut être plus grande** (déduit). Après un redémarrage, le premier fichier de Litestream est une copie entière de la base (lu, [README.md](README.md), 1.3, mesuré en phase 1). Le conteneur du tour 96 venait de démarrer, et son relevé de santé a mis 1,4 s à revenir.
- **Sur le banc, le modèle répond tout de suite** (lu, `banc/src/phase1.js:112-120`) : le message reçu, la réponse et le 200 tiennent en quelques dixièmes de seconde. Le compte du banc ne voit que le message reçu. En production, un tour dure des secondes : le message reçu est le plus souvent déjà dans R2 au 200, et c'est la réponse, avec la mémoire de l'agent, qui reste dans la fenêtre (déduit).

### 2.3 Pourquoi celui-là, et pas les autres

Cinq arrêts par la plateforme pendant le service sur les trois passages (A à 124 et 141 s, B à 112 et 129 s, C à 138 s ; mesuré) ; un seul acquitté perdu. Quatre explications restent possibles pour le tour 96 :

| Hypothèse | Pour | Contre |
|---|---|---|
| H1 : arrêté sans dernière recopie (SIGKILL tout de suite, ou pas de SIGTERM) | R45 : la dernière recopie sous SIGTERM n'a jamais été prouvée ([phase-4.md](phase-4.md), 5.13) | En B, les onze tours écrits par le conteneur arrêté vers 129 s sont tous dans R2 (mesuré) : une dernière recopie, ou assez de temps |
| H2 : la première recopie d'un conteneur jeune, plus lente | la copie entière au premier fichier ; le relevé lent de 138,4 s | pas mesuré |
| H3 : le fil pas écrit localement à temps (tâche de fond retardée ou en échec) | possible d'après le code | rien ne le montre ; seul le journal du conteneur le dirait |
| H4 : la dernière recopie refusée, le bail déjà retiré | possible si l'objet a relancé vers 142 s (ci-dessous) | deux arrêts suivis d'un bail neuf sans perte |

**H4 : écartée si la relance a attendu, à rouvrir si elle a eu lieu** (lu, puis déduit). Le mécanisme : `nouveauBail` retire l'ancien bail et n'attend que ses écritures **déjà déclarées** (`porte/src/recopie.js:289-315`) ; une écriture commencée après reçoit « MEGGA-BAIL-RETIRE » (`porte/src/reserve.js:370`). Sous SIGTERM, Litestream arrête d'abord le noyau, puis fait sa dernière recopie (`noyau/amorce.py:76-80`) : elle peut arriver après le retrait. Tout dépend de ce que l'objet a fait vers 141 à 142 s, que [coupure-remplacer.md](coupure-remplacer.md), 2.3, laisse ouvert entre deux lectures :
- **sa H1** (une requête entrée pendant l'agonie, `running` encore vrai) : `demarrer()` ne relance pas (`porte/src/agent.js:563`) et attend 180 s ; aucun `demarrerRecopie`, donc aucun bail neuf avant 323,7 s. H4 est alors écartée pour le tour 96 ;
- **sa H2** (une requête entrée avec `running` déjà faux) : `demarrer()` appelle `demarrerRecopie`, donc `nouveauBail`, vers 142 s (`porte/src/agent.js:570`, `650-655`), puis un démarrage qui échoue. Le bail de l'ancien conteneur est retiré pendant qu'il s'arrête peut-être encore : c'est exactement H4, qui redevient alors la meilleure explication du tour 96.

Un argument tient dans les deux cas : les deux arrêts suivis d'un bail neuf en 1,4 s environ (A à 124,3 s, B à 112,1 s) sont le cas de H4, et aucun acquitté n'y est perdu (mesuré). H4 n'est donc pas systématique ; elle dépend du moment de la dernière écriture. L'autre étude penche pour sa H1, qui repose surtout sur A et C (son indice tiré de B y est corrigé). **Écartée** dans tous les cas : une lignée neuve (1.2).

Ce qui trancherait : l'état de `running` à l'entrée de `demarrer()`, que l'autre étude propose de garder (5.1) ; une ligne de l'amorce à la réception de SIGTERM et à la fin de la dernière recopie, avec son code de retour (rien ne l'écrit aujourd'hui dans `relayer`, `noyau/amorce.py:620-630`) ; les fichiers de la lignée de `r47-a2` dans le seau du banc, avec leur heure (une lecture du seau, sur l'accord de Julien) ; le journal du conteneur dans le tableau de bord, où un refus de la réserve se lirait.

### 2.4 La fenêtre acceptée, écrite où

- [README.md](README.md), 2.2 : « Durabilité, panne brutale : RPO de 2 s au plus (environ 1 s mesuré, accepté par Julien le 28.11.2026) ; à tout instant, le RPO réel est le plus grand de cette valeur et de l'écart de recopie ». Et « Durabilité, arrêt doux : aucune écriture validée perdue ». Et pour les écritures critiques (Stripe, sécurité de la console) : RPO nul, après recopie confirmée.
- [phase-0.md](phase-0.md) : la décision du 28.11.2026, « les écritures de la dernière seconde environ peuvent se perdre ».
- R1 (panne brutale), R17 (arrêt par la plateforme : « RPO de 2.2 dans le pire cas »), R42 (Litestream mort), R44 (sous charge, la perte dépasse 2 s).

**Le tour 96 y entre très probablement** (déduit) : un écart estimé de 0 à 2,5 s, et un conteneur jeune dont l'écart de recopie pouvait être grand, ce que couvre la règle « le plus grand des deux ». Ce n'est pas prouvé : l'heure exacte du 200 et de l'arrêt manque.

**Les textes du plan** : la ligne « Déploiement qui change l'image » de [README.md](README.md), 5.11, et R45 ajoutent désormais l'acquitté perdu du 02.12.2026, au compte par message.

**Ce qui change** : le RPO a été accepté pour une panne rare. R45 en fait un événement de routine : chaque « remplacer » arrête chaque cellule allumée sans l'arrêt doux. Le nombre de pertes attendues suit le nombre de « remplacer », de cellules actives, et de messages dans les deux secondes d'avant chaque arrêt (déduit).

### 2.5 Les événements qui ouvrent la fenêtre

| Événement | Ouvre la fenêtre ? | Source |
|---|---|---|
| Un « remplacer » (une image neuve) | **oui**, chaque cellule allumée ; parfois deux arrêts de suite (A) | mesuré (R45, ce banc) |
| Un changement du type d'instance, ou d'un autre réglage de l'application de conteneurs | oui, selon la documentation | lu, R45 ; pas mesuré |
| La maintenance ou la panne d'une machine | oui, sans préavis | lu, R17 ; pas documenté par la plateforme |
| La mort de Litestream | oui : le noyau est tué net, les dernières écritures non recopiées sont perdues | lu, R42 |
| `destroy()` de dernier recours, quand l'arrêt doux dépasse 60 s | oui | lu, `porte/src/arret.js` |
| Un manque de mémoire dans le conteneur | à vérifier : rien dans le dépôt ne le décrit | |
| L'arrêt doux de la porte (gel, redémarrage, refus de l'amorce, restauration, migration) | **non** : `/interne/vider`, SIGTERM, puis la dernière recopie dans les 45 s ; 0 perdu sur 470 (R45, essai 2). Sauf si R2 ou la réserve refusent pendant la dernière recopie (15 s) | lu, `porte/src/arret.js`, `noyau/amorce.py:76-80` ; mesuré en phase 4 |
| Une mise à jour du code de l'objet seule (un « garder », ou la fin du report) | **non** pour la perte : les conteneurs ne sont pas touchés. Mais l'objet réinitialisé coupe les réponses en cours : en A, la mise à jour différée du code de l'objet, à 4,0 s, a coupé le tour 2 (1 écrit sans acquittement) | mesuré (phase 4, 5.13 ; ce banc, `tenues`) |

**Aujourd'hui en production** (corrigé le 02.12.2026 ; lu en production le 02.12.2026 : `GET /admin/clients/<id>/base` et `GET /admin/atelier/base` rendent `recopie.active: true` pour Four Seasons Properties, `megga-estates` et l'atelier) : les cellules des clients et l'atelier sont **sur l'option B** depuis la bascule du 30.11.2026. La première version de cette étude les disait encore sur Neon, d'après [phase-5.md](phase-5.md), qui n'était plus à jour : c'était faux. La fenêtre de la recopie touche donc dès aujourd'hui tous les clients, Four Seasons Properties compris, comme celle de WhatsApp (section 3). Seule la console est encore sur Neon (déroulé 13).

## 3. Les webhooks de WhatsApp

### 3.1 Le chemin (lu)

1. La porte vérifie la signature, **répond 200 à Meta**, et transmet le webhook en tâche de fond (`porte/src/index.js:308-331`, `waitUntil`).
2. L'objet garde le webhook dans son stockage (durable) s'il est gelé, si le conteneur est arrêté, ou si la transmission lève (`porte/src/agent.js:1307-1330`). Sinon il le transmet et l'oublie dès la réponse. Si le conteneur est encore « allumé » mais ne répond plus, la transmission attend `pret()`, jusqu'à 180 s, avant de lever puis de garder.
3. Le noyau (`noyau/app.py:578-621`) note l'identifiant du message (`deja.nouveau`, écrit et validé), range le message **en mémoire** (`recevoir`, `noyau/tour.py:193-208`) et **répond « reçu »**.
4. Le tour part après le regroupement (2,5 s par défaut, `noyau/tour.py:75`) ; il écrit alors le fil, appelle le modèle, envoie la réponse.

### 3.2 La fenêtre (déduit)

- **Sous SIGTERM, le noyau tient** : à l'arrêt, il attend la veille, puis toutes ses tâches, dont l'attente du regroupement et les tours (`noyau/app.py:466-475`, `noyau/tour.py:144-148`, `193-201`), dans un délai de 15 s sous l'option B (`noyau/app.py:94`, `272`), de `delai_vider` sur Neon. Puis Litestream fait sa dernière recopie. Le message en mémoire va donc au bout.
- **La perte suppose** un arrêt sans SIGTERM, un SIGKILL immédiat, une dernière recopie en échec, ou un tour plus long que ce délai. Alors le message est perdu lui-même : la personne n'a pas de réponse, Meta ne renvoie rien (il a eu son 200), l'objet ne l'a pas gardé (le noyau a répondu). La fenêtre est alors le regroupement, plus le tour, plus la recopie : des secondes, parfois des dizaines.
- **Ce qu'on sait de SIGTERM au « remplacer »** : rien de prouvé. Selon la documentation, la plateforme envoie SIGTERM, puis SIGKILL au plus 15 minutes après (R45). Les 11 « Network connection lost » de B sont un indice de coupure brutale : sous SIGTERM, le noyau aurait fini ces tours courts et rendu leurs réponses. Un indice seulement : la connexion entre l'objet et le conteneur peut tomber pour une autre raison.
- Si l'identifiant du message est déjà dans R2 et pas le reste, un rejeu éventuel serait refusé comme un doublon.
- **Pas propre à l'option B** : la file du regroupement est en mémoire aussi sur Neon.
- Le RPO de 2.2 se compte « en temps d'écritures » ; un message en mémoire n'est pas une écriture. **Cette perte, quand elle arrive, n'est couverte par aucun engagement écrit.**
- **« Rien de perdu pendant la coupure » n'est pas prouvé pour la production** (lu) : en production, la porte transmet sous `waitUntil` (`porte/src/index.js:326-330`), borné à 30 s, alors que la transmission peut attendre `pret()` jusqu'à 180 s. La commande du banc, elle, attend la réponse jusqu'au bout (`banc/src/index.js:667-695`). Que l'objet garde quand même le webhook une fois l'appelant coupé n'est ni lu dans la documentation ni mesuré.
- Le banc n'a essayé ni l'un ni l'autre jusqu'au noyau : ses webhooks visent un autre numéro, que le noyau ignore ([banc-remplacer.md](banc-remplacer.md), 9). La phrase de [code-des-objets.md](code-des-objets.md), 2.1, est ajustée en ce sens.

## 4. Les onze écrits sans acquittement

### 4.1 Ce qui s'est passé (mesuré, puis déduit)

En B, les tours 79 à 89 ont attendu le conteneur relancé entre 113 et 129 s, puis ont été transmis ; le noyau les a écrits ; le conteneur a été arrêté avant la réponse (« Network connection lost », 11 fois). En A, le tour 2 a été écrit puis coupé par la réinitialisation de l'objet (« Container port connection closed unexpectedly », à 4,7 s), sans arrêt du conteneur.

### 4.2 Le risque de doublon

- Le message reçu est écrit au début du tour, la réponse vient à la fin (lu, `noyau/tour.py:561-581`). **Tout tour en cours au moment d'un arrêt, ou d'une réinitialisation de l'objet, devient un écrit sans acquittement** (déduit). Avec un vrai modèle, un tour dure des secondes : c'est bien plus fréquent que la perte d'un acquitté.
- Le logiciel du client reçoit 503 « agent injoignable » (lu, `porte/src/index.js:278`). La documentation de l'API lui dit : « réessayer plus tard, une fois » (lu, `docs/api.md:50`).
- Un renvoi écrit un second message reçu, refait un tour entier (un second appel au modèle, à vérifier : un second coût compté au client), et l'agent voit la question deux fois.

### 4.3 Ce qui existe pour l'éviter (lu)

- **Rien pour l'API** : le corps est fermé à `{personne, texte}` (tout autre champ rend 400, `noyau/app.py:647`), et aucun en-tête n'est lu pour dédoublonner.
- Pour WhatsApp seulement : `deja.nouveau`, par l'identifiant du message de Meta.
- Les tours d'une même personne passent l'un après l'autre ; le débit par personne (20 en 10 minutes) borne les renvois, sans les dédoublonner.

## 5. Les remèdes

Les coûts sont estimés, sauf mention. La confirmation de la recopie coûte environ 350 ms au banc (estimé par différence, lot 7) ; de 3 à 66 ms en local et en natif (mesuré, lot 7).

| Remède | Ce qu'il couvre | Latence par message | Autre coût | Risque |
|---|---|---|---|---|
| **R-a. Geler puis remplacer** : le flux gèle chaque cellule allumée (l'arrêt doux : vider, SIGTERM, dernière recopie), envoie, attend la fin du déploiement des conteneurs, puis dégèle | toute perte due à un « remplacer », API et WhatsApp (la file du regroupement comprise) | aucune | le flux plus long ; des 503 « cellule gelée » pendant le gel, avec `retry-after` ; les webhooks gardés pendant le gel | une cellule laissée gelée si le flux casse (dégel à faire en toutes circonstances) ; au-delà du plafond des webhooks gardés au gel, ils sont perdus (R35) ; dégeler avant la fin du déploiement relance l'ancienne image (R45, essai 3) ; le gel d'une cellule encore sur Neon, à vérifier. Les routes existent (`/admin/clients/:id/base/geler`, `degeler`, `porte/src/index.js:37-46`). Le lot 8 de la console prévoit déjà le même essai (décision 5 du lot 7) |
| **R-b. Une clé d'idempotence pour l'API** : un en-tête du logiciel, gardé avec la réponse ; un renvoi de même clé rend la réponse gardée, ou attend le tour en cours | les doublons des écrits sans acquittement | quelques millisecondes (une lecture, une écriture) | une table, une règle de rétention, la documentation de l'API | sans effet si le logiciel ne l'envoie pas ; la clé elle-même est dans la fenêtre de la recopie |
| **R-c. Confirmer la recopie avant le 200 de l'API** (`base_locale.confirmer`, comme Stripe) | le RPO nul pour l'API | environ 350 ms au banc (estimé), sur des tours de plusieurs secondes | il faut d'abord attendre les écritures du fil, aujourd'hui en tâche de fond ; une recopie forcée par message (plus d'écritures dans R2 et à travers la réserve, sous le plafond de 1 200 par minute) | un R2 lent rend 503 alors que le message est écrit : plus d'écrits sans acquittement, donc de doublons sans R-b. Ne couvre pas WhatsApp (le message n'est pas écrit quand le noyau répond) |
| **R-d. WhatsApp : garder le webhook dans l'objet jusqu'à la fin du tour recopiée**, ou une file durable des messages reçus dans la base | la perte de WhatsApp à l'arrêt brutal | aucune pour Meta (déjà servi) | un accusé du noyau vers l'objet ; un rejeu qui ne bute pas sur `deja.nouveau` | à concevoir ; un rejeu peut répondre deux fois si l'accusé se perd |
| **R-e. Réduire l'intervalle de recopie** (par exemple 0,25 s) | la fenêtre de l'API, divisée par trois environ, jamais nulle | aucune | plus d'envois dans R2 et d'appels à la réserve pendant l'écriture | ne couvre ni WhatsApp ni le premier fichier d'un démarrage ; écarté par l'ADR-015 pour la même raison |
| **R-f. La politique `durable_object`** (question 20) : la plateforme ne remplace plus les conteneurs ; la porte les redémarre en douceur | comme R-a, sans geler | aucune | un chantier : images nommées, une application neuve (une coupure de plus) | refusée par Wrangler avec la configuration actuelle (phase 4, 5.13) |
| **R-g. Voir les pertes** : l'amorce journalise SIGTERM et la fin de la dernière recopie ; la porte alerte quand un conteneur disparaît sans l'arrêt doux, avec l'écart de recopie connu | rien n'est évité, mais une perte devient visible | aucune | quelques lignes | aucun |
| **R-h. Raccourcir la coupure** ([coupure-remplacer.md](coupure-remplacer.md), 5.1) | moins de 503, donc moins de renvois et de doublons | aucune | voir cette étude | voir cette étude |
| **R-i. Laisser finir la dernière recopie avant le bail neuf** (la règle ci-dessous) | le cas de H4 | aucune | une attente au redémarrage, seulement quand l'ancien conteneur a été vu vivant | touche le bail, garde de l'écrivain unique : à concevoir et relire avec soin |

**R-h et R-i : une seule règle.** Relancer plus tôt, comme le propose [coupure-remplacer.md](coupure-remplacer.md), 5.1, retire plus tôt le bail d'une instance peut-être encore en arrêt ; R-i veut attendre sa dernière recopie. La règle proposée : **avant de tirer un bail neuf, attendre que 45 s (le `shutdown-timeout` de Litestream) se soient écoulées depuis la dernière fois où l'ancien conteneur a été vu allumé ; s'il n'a pas été vu allumé depuis 45 s, relancer tout de suite.** Voir `running` faux ne suffit pas : c'est justement le cas de H4, où l'objet voit le conteneur arrêté alors que sa dernière recopie n'est pas faite, ni même déclarée (elle part après l'arrêt du noyau, jusqu'à 20 s plus tard). La borne tient : une instance vue allumée a reçu son SIGTERM au plus tôt avant ce moment, et Litestream finit au plus tard 45 s après. Une relance après un démarrage échoué, sans ancienne instance vue allumée depuis 45 s, ne paie rien.

**Le doute** : savoir que l'ancienne instance est vraiment finie. Le critère « l'ancien bail est muet » peut se tromper : sous SIGTERM, l'ancien conteneur se tait tant que le noyau finit ses tours (jusqu'à 20 s), puis écrit sa dernière recopie. Et aujourd'hui, ni la porte ni la réserve ne gardent l'heure du dernier appel d'un bail (lu) : l'objet ne garde que les écritures en cours (les tickets, avec leur heure de début, retirés à la fin de l'écriture et oubliés après `TICKET_MS`, `porte/src/recopie.js:54`, `272-280`) ; la réserve ne compte, en mémoire de son isolat, que les appels à `/_etat` et `/_bail` par fenêtre de 10 s, pour les limiter (`porte/src/reserve.js:49`, `401-404`). Le seul signal sûr serait la fin de l'ancienne instance elle-même, que `running` ne dit peut-être pas : c'est la question de H1 et H2. D'où la règle ci-dessus : attendre les 45 s entières est sûr, mais allonge la coupure d'autant, au plus 45 s.

**Classement proposé** (rien n'est décidé) :
1. **R-g d'abord**, puis R-a : R-g est presque gratuit et dit si H1 est vrai, et si la plateforme envoie SIGTERM (ce dont dépend la perte de WhatsApp) ; R-a supprime la source de routine de la perte (le « remplacer »), pour l'API comme pour WhatsApp, sans coût par message.
2. **R-b** : les écrits sans acquittement sont la conséquence la plus fréquente (11 en B contre 1 perte en A), et un renvoi conseillé par la documentation crée un doublon.
3. **R-h avec la règle de R-i**, dans la même correction de `demarrer()`. Si l'état de `running` relevé désigne la H2 de l'autre étude, R-i n'est plus une précaution : c'est la correction de la perte du tour 96, et elle passe avant R-b.
4. **R-c** seulement si Julien veut un RPO nul pour l'API ; avec R-b, et après avoir rendu les écritures du fil attendues.
5. **R-d** à concevoir si WhatsApp doit survivre aussi aux pannes de machine et aux arrêts sans SIGTERM (R-a couvre les « remplacer »).
6. R-e : peu utile. R-f : le chantier de long terme, déjà ouvert.

**À dire avant toute mise en production** : R-a, R-c, R-d, R-h et R-i changent la porte ou le noyau en production, donc la cellule `four-seasons-properties`. Julien doit être prévenu avant.

## 6. Ce qui n'est pas établi

- L'heure exacte du 200 du tour 96 et celle de l'arrêt du conteneur : la sortie ne garde pas l'heure de chaque tour. Estimées à 138,4 s et entre 139,8 et 141,0 s.
- Laquelle de H1, H2, H3 a joué ; si la plateforme envoie SIGTERM au remplacement, et combien de temps avant SIGKILL (d'où dépend aussi la perte de WhatsApp).
- Si les onze tours de B ont été sauvés par une dernière recopie ou par le temps.
- La durée réelle de la première recopie d'un conteneur qui démarre, sur la plateforme.
- Le coût de la confirmation sur un conteneur de client (seulement estimé sur la console du banc).
- Le comportement de WhatsApp à l'arrêt brutal : déduit du code, jamais essayé. Et si l'objet garde un webhook dont la transmission dépasse les 30 s de `waitUntil`.
- Si un tour refait par un renvoi est compté deux fois dans les crédits.
- Aucun essai local n'a été joué : Litestream n'est pas installé sur ce Mac, et le télécharger demande l'accord de Julien.

## 7. Ce que Julien doit décider

1. **Le RPO de 2 s vaut-il aussi pour chaque « remplacer »**, et non plus seulement pour une panne rare ? Sinon : geler puis remplacer (R-a) dans le flux.
2. **WhatsApp** : accepter qu'un arrêt sans SIGTERM perde les messages en cours de regroupement et de tour, sans réponse (déjà vrai sur Neon) ? Sinon, R-a pour les « remplacer », et R-d pour les pannes de machine.
3. **Une clé d'idempotence pour l'API** (R-b), et la consigne de renvoi de `docs/api.md` à revoir avec elle.
4. **Un RPO nul pour l'API** (R-c), au prix d'environ 350 ms par message (estimé) ?
5. **Les mesures qui manquent** : la ligne SIGTERM de l'amorce (R-g) et, sur un accord à part, la lecture des fichiers de la lignée `r47-a2` dans le seau du banc et du journal de son conteneur.
6. **La règle du bail** (R-i) avec la correction de `demarrer()` de l'autre étude, sur le banc d'abord ; son rang dépend de ce que dira l'état de `running`.
7. **La consigne de renvoi** de `docs/api.md` (« réessayer plus tard, une fois ») : la garder sans R-b, c'est accepter les doublons.
