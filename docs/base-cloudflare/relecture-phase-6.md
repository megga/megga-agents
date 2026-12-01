# Relecture des lots 1, 2, 5 et 6 de la phase 6

Faite le 30.11.2026, à la demande de Julien, après la fusion des PR 293, 299, 295 et 296 dans `main` (tête `f3373605`). Rien n'était déployé : la console tournait sur Neon, comme avant.

Chaque fait porte sa source : **lu** (dans le code), **mesuré** (un essai ou une commande), **à vérifier**.

## 1. Comment

- Cinq relectures indépendantes, en lecture seule, sur une copie de `main` : une par PR, et une des jonctions entre les lots et du flux d'intégration continue. Aucune ne connaissait les conclusions des autres.
- Les références : `noyau/amorce.py`, `noyau/sauvegarde.py`, `noyau/migration.py`, `noyau/stockage.py`, `porte/src`, le plan de la phase 6 (PR 291).
- Chaque constat a ensuite été vérifié dans le code avant d'être retenu. Plusieurs ont été reproduits par un essai.

## 2. En bref

- **Aucun défaut actif** : rien n'est déployé, et le chemin d'aujourd'hui (la console sur Neon) ne change pas.
- **9 défauts importants et 12 mineurs**, aucun grave en l'état.
- **Le plus sérieux** : le retour vers Neon, depuis une base locale vide, aurait effacé les comptes de la console chez Neon, puis annoncé « aucun écart ». Corrigé ici.
- Les lots, écrits en parallèle, se contredisaient à leurs jonctions : la recette de restauration, le rejeu du registre, l'outil de la migration dans l'image. La session du lot 3 en avait déjà réglé une partie ; le reste lui est transmis.

## 3. Les constats

| # | Lot | Constat | Gravité | Vérifié | Suite |
|---|---|---|---|---|---|
| 1 | 1 | La porte refuse les noms des tables de la console dans un compte rendu de migration (`NOM_TABLE`, `porte/src/recopie.js:90`) : la migration échouerait | important | lu ; mesuré par la relecture (400 « forme ») | déjà noté par le lot 6 ; réglé par le lot 3 (en cours) |
| 2 | 1 | `Conteneur.fetch` transmet les en-têtes du client tels quels. La console a besoin de `versConsole` : `x-forwarded-for` écrit d'après Cloudflare, `x-megga-ville` retiré, `x-forwarded-host` posé. Sans lui, les limites par adresse des codes se contournent | important | lu | gardé par le lot 3 (en cours) |
| 3 | 1 | L'essai 6 de `porte/test/console-emprunt.test.js` ne prouve pas qu'`exporterSiDu` passe par l'enveloppe : il rend `null` avec ou sans elle | mineur | lu ; mesuré par la relecture | transmis au lot 3 |
| 4 | 2 | `nomErreur` (`amorce.mjs:130`) : un délai dépassé donne « réserve muette (23) », un code numérique | mineur | mesuré (Node 26) | transmis au lot 3 |
| 5 | 2 | `/api/sante` sous l'option B rend l'état de la recopie et force un `POST /sync` à chaque appel ; la santé de la préparation donne les raisons d'un refus. Si le Worker transmet ce chemin depuis Internet, tout le monde les lit | mineur | lu | transmis au lot 3 |
| 6 | 2 | L'intégration continue pourrait rester verte : les essais avec Litestream se sautent sans bruit si le binaire manque ; `console.mjs` ne couvre que `process.exit(143)` et `process.exit(130)`, pas `process.exitCode` | mineur | lu ; vu (46 essais, Litestream sauté) | transmis au lot 3 |
| 7 | 5 | Au-delà d'environ 11 000 personnes au registre d'effacements, l'export partait mais ne se restaurait plus (la lecture refusait toute ligne de plus de 1 Mio) | important, loin d'arriver | mesuré | **corrigé** |
| 8 | 5 | Après un échec d'export, le flux qui lisait la copie claire restait ouvert, sans écouteur d'erreur : le processus s'arrêtait (ENOENT), ou la copie effacée gardait sa place sur le disque | important | mesuré (l'arrêt reproduit) | **corrigé** |
| 9 | 5 | Une écriture incomplète (un disque qui se remplit à la dernière) donnait un export tronqué, annoncé réussi | important, rare | lu ; simulé | **corrigé** |
| 10 | 5 | Les 120 s couvraient toute la restauration, lecture du corps comprise ; une coupure du réseau se lisait « contenu illisible » | mineur | mesuré | **corrigé** |
| 11 | 5 | Le compte rendu promettait qu'une console démarrée vide n'exporterait pas : elle crée ses tables, et son export passe | mineur | lu | **compte rendu corrigé** |
| 12 | 6 | `revenir` ne jugeait que la forme de la base locale : une base vide (une console démarrée à vide, les restes d'une tentative) vidait chez Neon les comptes, les sessions, les clés et le journal, puis rendait « aucun écart » | important, le plus sérieux | lu ; mesuré (essai rouge sur l'ancien code) | **corrigé** |
| 13 | 6 | La garde côté Neon de `revenir` (une colonne de trop chez Neon) n'était atteinte par aucun essai | mineur | lu | **essai ajouté** |
| 14 | 6 | Aucun essai ne prouve que la session de lecture de la copie porte l'option de lecture seule (la base l'est déjà par défaut) | mineur | lu | ouvert |
| 15 | jonctions | La recette de restauration du lot 5 contredisait la porte : un compte rendu sans `txid`, le rejeu laissé « à l'amorce », qui passe la main au service sans rien rejouer. Suivie à la lettre, chaque restauration aurait été notée en échec | important | lu | **compte rendu du lot 5 corrigé** ; `restauration.mjs` du lot 3 suit déjà le noyau |
| 16 | jonctions | Deux contrats pour le rejeu du registre : l'amorce (`effacements.mjs rejouer <base SQLite>`, `{effacees}`) et le lot 6 (`rejouer(cible, registre)`, la cible étant aussi l'adresse de Neon, `{effacees, lignes}`) | important | lu | transmis au lot 3, à trancher avant le lot 4 |
| 17 | jonctions | L'outil de la migration dans l'image : `.dockerignore` écarte `scripts`, dont la commande a besoin, et les paquets étaient sous-estimés | important | lu | réglé par le lot 3 (l'outil construit en un fichier, en cours) |
| 18 | jonctions | Le plan dit que le service « migration » reçoit `CONSOLE_BASE_URL` ; le code la refuse sous l'option B, et le lot 6 lit `DATABASE_URL_NEON` | mineur | lu | transmis : suivre le code |
| 19 | jonctions | `/interne/exporter` : le lot 5 recommandait que l'amorce la serve, alors que son serveur se ferme avant Next et que l'objet ne vise qu'un port | mineur | lu | **compte rendu du lot 5 corrigé** ; servie par le lot 3 dans le processus de la console |
| 20 | jonctions | La porte lit `VERSION_PORTE`, la console liait `VERSION` : la révision n'aurait pas été posée | mineur | lu | réglé par le lot 3 (en cours) |
| 21 | jonctions | La règle des promesses non attendues ne couvrait pas `migration/`, qui écrit chez Neon | mineur | lu | **corrigé** (`migration/*.ts`) |

**Reste ouvert, comme dans le noyau** : au retour, rien ne compare Neon à son état au moment de la copie avant de l'écraser. Une écriture arrivée chez Neon pendant l'option B serait effacée sans trace ; la base n'est pourtant qu'en lecture entre `retirer` et `rendre`. La parade demande que l'objet rende au retour les empreintes `neon` de la copie : un changement de la porte, transmis au lot 3.

## 4. Ce qui a été vérifié et trouvé sain

- **Lot 1** :
  - les 12 appels au port et les 2 adresses de santé sont tous convertis ;
  - `exporterDUneCellule` est la même fonction qu'avant ;
  - l'entrée « console/eu » n'est atteignable par aucune requête de la porte ;
  - le contrat entre l'amorce et la réserve concorde (versions, secret remis une fois, `/_bail`, `/_effacements`, comptes rendus, santé).
- **Lot 2** :
  - sans `MEGGA_RECOPIE=1`, l'image se remplace par `node server.js`, sans rien écrire ;
  - les signaux : un seul relayé, à Litestream, et un second ignoré ;
  - le secret ne paraît ni dans les arguments, ni dans un environnement, ni dans les journaux ;
  - la configuration passe par `sh` sans jamais être réinterprétée ;
  - le verdict de la restauration reprend celui du noyau, en ses 8 cas ;
  - le Dockerfile est épinglé, avec l'utilisateur `node`.
- **Lot 5** :
  - le format est celui de `noyau/sauvegarde.py`, octet pour octet, écrit par Node et lu par Python aux tailles limites ;
  - toute retouche est refusée ;
  - la base n'est posée qu'après toutes les vérifications ;
  - l'envoi en parties est sûr ;
  - aucune clé et aucun contenu ne paraissent dans un message.
- **Lot 6** :
  - chaque genre de colonne est fidèle (textes, dates au format de `toISOString()`, booléens, identité) ;
  - un seul instantané pour toute la copie ;
  - les empreintes concordent entre les moteurs ;
  - les transactions sont vérifiées ;
  - `droits_neon_console.py` filtre le seul nom qu'il insère dans le SQL ;
  - aucune adresse ne paraît dans un refus.
- **Jonctions** :
  - `console.yml` ne garde aucun dégât de fusion ;
  - le flux de `main` (`f3373605`) est vert (amorce 58 sur 58, sauvegarde 23 sur 23, migration 21 sur 21, hébergement 25 sur 25, la suite Vitest sur les deux moteurs) ;
  - le chemin `/data/base.db`, les formats et le port de santé concordent entre les lots.

## 5. Ce que la PR de la relecture change

- `console/sauvegarde/contenu.mjs`, `envoi.mjs`, `index.mjs` : les constats 7 à 10. Les signatures de `sauvegarder` et `restaurer` ne changent pas.
- `console/migration/migration.ts` : le constat 12. Les comptes de Neon sont comptés sous le verrou du retour, avant tout effacement.
- `console/eslint.config.mjs` : le constat 21.
- Les comptes rendus des lots 5 et 6 : les constats 11, 15 et 19, et les corrections.
- **Les essais** :
  - `console/sauvegarde/test/robustesse.test.mjs` (4 essais) et `console/migration/essais/retour.test.ts` (2 essais) ;
  - les quatre essais des exports et le premier du retour échouent sur l'ancien code, et passent après la correction (mesuré) ;
  - sur ce poste : les exports 27 sur 27, dont les trois croisés avec l'outil Python du noyau ; la migration 23 sur 23, contre un Postgres jetable ; types et lint propres.
