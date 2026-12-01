# Phase 6, lot 5 : les exports chiffrés de la console

Fait le 30.11.2026, depuis `main` à `ea005c0d`. Le plan : [phase-6.md](phase-6.md) (PR 291), sections 3 et 10. Le plan d'ensemble : [README.md](README.md), 5.4, 5.5, 5.11, ADR-010, 013, 014. Les règles : [prompt.md](prompt.md).

C'est une bibliothèque essayée, sans câblage. Rien n'est déployé, aucun secret n'est posé, aucune ressource Cloudflare n'est créée, ni Neon ni R2 n'ont été lus. Les clés et les bases des essais sont fabriquées dans les essais.

Chaque fait porte sa source : **lu** (dans le code), **mesuré** (avec la commande, le lieu, la date), **estimé**, **à vérifier**.

## 1. Ce qui est fait

Un dossier neuf, `console/sauvegarde/`, en JavaScript simple (`node:crypto`, `node:sqlite`, `node:zlib`), sans aucune dépendance, hors de Next :

| Fichier | Rôle |
|---|---|
| `chiffrement.mjs` | le chiffrement par enveloppe au format exact de `noyau/sauvegarde.py` : chiffrer avec la seule clé publique, déchiffrer au fil avec une clé de données remise. Il ne sait pas ouvrir une enveloppe : la clé privée n'a aucun code ici. |
| `contenu.mjs` | le contenu d'un export de la console (section 4) : `exporterBase`, `restaurerExport`, `reconstruire`, `verifierBase`, `effacerRestes`. |
| `envoi.mjs` | l'envoi à l'entrée des exports (un envoi simple, ou des parties au-delà de 32 Mio), et la lecture d'un export pour une restauration. |
| `index.mjs` | les deux fonctions du lot 3 : `sauvegarder` et `restaurer`. |
| `cli.mjs` | sur le poste de la clé privée : `reconstruire <clair> <base.sqlite>`, après `python -m noyau.sauvegarde dechiffrer`. |
| `test/` | 23 essais `node --test`, dont 3 avec le vrai outil Python. |

Le flux `.github/workflows/console.yml` reçoit un job `sauvegarde` (Node 24, le Python du dépôt exigé), et se relance quand `porte/src`, `porte/test/outils` ou `porte/test/bouchons` changent : les essais emploient la vraie entrée des exports et son R2 simulé.

Rien n'est touché dans `porte/`, `noyau/`, `console/src/`, `console/hebergement/`, `console/Dockerfile`. Le format du noyau n'a demandé aucun changement.

### Ce que les fonctions garantissent

- **`sauvegarder({ base, genre, publique, effacements, tablesExigees })`** rend `{ cle, octets, lignes, duree_s }`, la forme que le noyau rend à l'objet (`noyau/app.py`, `/interne/exporter`).
  - Sans clé publique valide, aucun export, et rien n'est écrit.
  - Une base absente est une erreur ; elle n'est pas créée au passage.
  - Une base sans table, ou sans les tables exigées, n'est jamais exportée. Anomalie empêchée : une base créée au passage, vide, qui remplirait le seau de sauvegardes valides et vides. **Limite** (relecture du 30.11.2026) : une console neuve crée ses tables au démarrage, et son export, vide de comptes, passe. Ce qui empêche une console de démarrer vide sur une lignée déjà écrite, c'est l'amorce (le verdict contre le témoin).
  - Le registre d'effacements joint tient en 32 Mio au plus (plus de 300 000 personnes). Au-delà, l'export est refusé avant d'écrire quoi que ce soit : jamais un export qui ne se restaurerait pas.
  - La copie est prise par `VACUUM INTO` depuis une connexion en lecture seule : un instant cohérent, WAL compris. Anomalie empêchée : un export qui mêle deux états. Essayé avec une transaction ouverte pendant l'export.
  - La copie claire vit le temps de la chiffrer, en 0600, à côté de la base. Le fichier chiffré est effacé après l'envoi, réussi ou non.
  - Après un échec, les flux qui lisent la copie claire sont fermés avant qu'elle soit effacée : rien ne la garde ouverte, et une erreur de lecture n'arrête jamais le processus. Chaque bloc est écrit en entier : une écriture incomplète est reprise, comme dans le noyau.
- **`restaurer({ cle, cleDonnees, destination, tablesAttendues })`** rend `{ octets, lignes, tables, effacements, duree_s }`.
  - L'export est lu par l'entrée, déchiffré, décompressé et écrit au fil. Ni l'export chiffré ni un contenu clair ne sont écrits à côté : seulement la base.
  - La base n'apparaît à sa place qu'entière et vérifiée (un fichier provisoire, puis un renommage). Vérifié : chaque morceau authentifié, la ligne de fin, la taille et la somme SHA-256 du fichier, `PRAGMA integrity_check`, `PRAGMA foreign_key_check`, les tables et leurs comptes de lignes tels que l'export les annonce, les tables attendues. Anomalie empêchée : une base à moitié écrite qu'un redémarrage prendrait pour bonne.
  - La destination doit être absente (elle, son WAL, son journal). Une restauration ne s'écrit jamais sur une base.
  - La base est rendue en mode WAL, le WAL replié, un fichier seul en 0600 : l'état d'une base du noyau après son import.
  - Le registre d'effacements joint à l'export est rendu à l'appelant, qui le rejoue. Sa ligne est lue jusqu'à 32 Mio ; les autres lignes, jusqu'à 1 Mio.
  - La lecture n'a pas de durée limite tant que les morceaux arrivent : 120 s pour la réponse, puis 120 s sans morceau au plus. Une coupure du réseau est dite telle (« export interrompu en route »), jamais « contenu illisible ».
- **L'envoi** : la longueur et la somme SHA-256 de chaque corps, la clé choisie par l'entrée (une réponse sans clé de la bonne forme est refusée), les reçus des parties renvoyés tels quels, l'envoi abandonné (`DELETE`) si une partie échoue. Un 503 avec `retry-after` (la mémoire de l'entrée prise, rien d'écrit) se réessaie deux fois ; tout autre refus ne se réessaie pas. Anomalie empêchée : un export écrit deux fois dans un seau où rien ne s'efface.

## 2. Mesuré

Tout est mesuré le 30.11.2026 sur le Mac de Julien (Apple M4, Node 26.13.0, SQLite 3.54.1 de `node:sqlite`, Python 3.12 et `cryptography` 50.0.2 dans `.venv`).

**Les essais.** `cd console/sauvegarde && npm test` : 23 essais, 23 verts, 2,8 s.

**Rien de cassé autour.** `cd console && npx eslint sauvegarde` : aucune remarque (le lint de la console couvre le dossier neuf). `cd porte && npm test` : 282 essais, 282 verts (la porte n'est pas modifiée ; les essais du lot lisent son code). Le contrôle des tirets de `prompt.md` sur tous les fichiers du lot : rien.

| Essai | Ce qu'il prouve |
|---|---|
| aller et retour, 7 tailles (0, 1, 1 Mio moins 1, 1 Mio, 1 Mio plus 1, 2 Mio, 2 Mio plus 12 345) | le chiffrement rend le clair ; la taille chiffrée est l'en-tête, le clair, et 16 octets par morceau |
| 11 retouches : un octet, le sceau, le dernier morceau enlevé, tronqué au milieu, tronqué à la fin d'un morceau, rallongé, un morceau ajouté, redoublé, deux échangés, aucun morceau, l'en-tête | chacune refusée ; une autre clé privée, une mauvaise clé de données aussi |
| l'en-tête : autre magie, tronqué, trop long, pas du JSON, autre format, autre algorithme, autre taille de morceau, champs dans un autre ordre | refusé avant tout déchiffrement, ou par les morceaux |
| une clé publique à zéro (point d'ordre faible) | refusée |
| l'export par la **vraie entrée** (`servirExports`, `EtatRecopie`, R2 simulé de la porte) | un seul `PUT`, la clé sous le dossier de la console ; le service normal ne relit pas (403) ; le service « restauration » restaure une base identique (schéma, chaque ligne, `sqlite_sequence`) |
| l'envoi en 3 parties de 5 Mio | `POST …/envois`, 3 `PUT`, `POST …/fin` ; l'objet du seau a la taille annoncée et se restaure |
| les refus de l'export | sans clé, genre inconnu, base absente, base sans table, table exigée absente, fichier qui n'est pas une base : rien n'est envoyé, rien n'est laissé |
| les refus de la restauration | mauvaise clé, export abîmé ou tronqué, destination prise, table attendue absente : aucune base à la destination, aucun reste |
| 14 contenus bien chiffrés mais faux | sans fin, un bloc en moins, en trop, échangés, suivi d'autre chose, comptes faux, un export du noyau, une base abîmée : refusés |
| les pannes de l'entrée | 503 réessayé, 429, 403, 409, 413, injoignable, une partie refusée au milieu (envoi abandonné) |

**La compatibilité croisée**, avec `python -m noyau.sauvegarde` et des clés tirées par sa commande `cles` :

| Sens | Essai | Résultat |
|---|---|---|
| Node vers Python | un export de la console (plus de 3 Mio, plusieurs morceaux) ouvert par `dechiffrer`, puis `cli.mjs reconstruire` | la base reconstruite est la source |
| Node vers Python | `registre` sur le même export, la clé du registre scellée par le vrai `sceller` de la porte | `{ cle, entrees }` rendus exacts |
| Node vers Python | `cle-donnees`, puis la restauration en Node avec cette clé | base identique ; une autre clé privée est refusée par l'outil |
| Python vers Node | `sauvegarde.Chiffrement` sur 7 tailles, déchiffré en Node | identique à chaque taille ; une retouche est refusée |
| Python vers Node | un contenu de la console compressé (`gzip.GzipFile`) et chiffré par Python, restauré en Node | base identique |

**Les tailles et les durées** (un script de la session, hors du dépôt : une base fabriquée, `exporterBase` puis `restaurerExport`, sans l'envoi ; le lest est fait d'octets au hasard, qui ne se compressent pas : c'est le pire cas pour la taille) :

| Base | Export chiffré | Export | Restauration | Mémoire du processus |
|---|---|---|---|---|
| 1,0 Mo | 0,99 Mo | 60 ms | 24 ms | 48 Mio |
| 9,2 Mo | 9,2 Mo | 387 ms | 68 ms | 95 Mio |
| 90 Mo | 91 Mo | 3,8 s | 450 ms | 162 Mio |

`VACUUM INTO` depuis une connexion en lecture seule, sur une base en WAL non repliée : la copie contient ce qui est dans le WAL, garde le mode 0600 du fichier créé avant, et sort en mode `delete` (mesuré, `PRAGMA journal_mode`). D'où le passage en WAL à la fin de la restauration.

## 3. Estimé et à vérifier

- **Estimé** : pour la base de la console (9 Mo chez Neon dont 0,94 Mo de tables, donc de l'ordre de 1 Mo en SQLite), un export prend moins d'une seconde et tient dans un envoi simple. L'envoi en parties ne servira pas avant 32 Mio.
- **Estimé** : la place prise pendant un export est d'environ trois fois la base (la base, la copie claire, le fichier chiffré) ; pendant une restauration, une fois la base (le noyau en prend 2,4 fois : ici, ni export chiffré sur le disque, ni import en une transaction).
- **À vérifier au lot 2 ou 3, dans le flux** : Node 24, celui de l'image. Les essais ont tourné sur Node 26 ; le job `sauvegarde` tourne sur Node 24.
- **À vérifier au lot 7, sur le banc** : `VACUUM INTO` pendant que Litestream recopie. Sa transaction de lecture retient un point de contrôle le temps de la copie (60 ms pour 1 Mo ici). Rien ne dit que Litestream s'en accommode sans alerte.
- **À vérifier sur le banc** : l'envoi en parties contre le vrai R2 (ici le R2 simulé de la porte, qui exige des parties de 5 Mio au moins sauf la dernière ; nos parties font 16 Mio).
- **À vérifier au lot 3** : la base restaurée est en WAL, sans fichier `-wal`. C'est l'état que le noyau donne à Litestream ; l'essai avec le vrai binaire de Litestream reste à faire (l'amorce est au lot 2).
- **À vérifier** : `python -m noyau.sauvegarde restaurer` refuse bien un export de la console (son import attend le format 2). Non essayé ; l'en-tête clair porte `"contenu": "console-sqlite-1"` pour qu'une personne le voie avant.

## 4. Projet d'ADR : le contenu d'un export de la console

Numéro à donner à la fusion (la suite de l'ADR-020).

- **Décision** : un export de la console est **le fichier SQLite lui-même**, pris par `VACUUM INTO`, porté par des lignes de texte dans l'enveloppe de l'ADR-013 :
  1. `{"sauvegarde":1,"effacements":{…}}`, la première ligne du noyau, inchangée ;
  2. `{"console":1,"contenu":"sqlite","octets":N,"sha256":"…","tables":{"user":4,…}}` ;
  3. des lignes `{"b":"<base64>"}`, le fichier par blocs de 48 Kio ;
  4. `{"fin":{"blocs":K,"octets":N,"sha256":"…"}}`.

  Le tout compressé (gzip) puis chiffré par morceaux de 1 Mio, comme le noyau. L'en-tête clair gagne un champ, `"contenu":"console-sqlite-1"`.
- **Contexte** : le besoin est de restaurer la console depuis un export, dans une lignée neuve (plan, 5.11), et que `python -m noyau.sauvegarde dechiffrer` ouvre l'export (phase-6.md, lot 5).
- **Ce que le code exige vraiment (lu)** :
  - `porte/src/exports.js` ne lit rien du contenu : des octets, leur longueur, leur somme. Aucune contrainte.
  - `noyau/sauvegarde.py`, `dechiffrer` et `registre` : le contenu doit être du gzip, du texte UTF-8 en lignes, et sa première ligne doit être `{"sauvegarde":1,…}`. Un fichier SQLite brut sous le gzip les ferait échouer (ce n'est pas de l'UTF-8). D'où les lignes en base64.
  - Rien n'exige le format 2 de l'ADR-010 : seul `restaurer` du noyau le lit, et la console ne s'en sert pas.
- **Hypothèses** : la base reste petite (1 Mo aujourd'hui) ; la console reste sur SQLite sous l'option B ; le retour vers Postgres a son outil (lot 6).
- **Alternatives** :
  - **un export logique, table par table, comme le noyau** (portable vers Postgres, lisible ligne à ligne). Écarté pour ce lot : le schéma de la console naît de son code dans Next (`pret()` : les migrations de Better Auth, puis `preparer`), que l'amorce n'a pas avant de lancer Next. Il faudrait donc porter le schéma SQLite dans l'export (et perdre la portabilité visée), ou faire dépendre la restauration du démarrage de la console. Il faudrait aussi encoder chaque type de SQLite sans perte (entier, réel, texte, octets, les grands entiers), `sqlite_sequence`, les index : du code de plus, là où `VACUUM INTO` et `integrity_check` sont déjà prouvés. Et les formes de Better Auth (dates, booléens) deviendraient un risque de l'export, en plus de la migration (R66) ;
  - **le fichier SQLite brut sous le gzip** : plus court, mais les outils du poste de la clé (`dechiffrer`, `registre`) ne l'ouvrent plus ; il faudrait changer `noyau/`, ce que ce lot s'interdit ;
  - **la copie par l'API de sauvegarde de SQLite** : `VACUUM INTO` fait la même chose en une requête, et ne copie pas les pages libres ;
  - **réemployer la recopie de Litestream comme export** : ce n'est pas un export, c'est le mécanisme que l'export doit pouvoir remplacer (5.11).
- **Justification** : les essais de la section 2. La base restaurée est la source, octet de schéma pour octet de schéma : mêmes tables, mêmes index, mêmes lignes, même prochaine clé de `admin_journal` (essayé : la clé repart au-dessus de la plus grande jamais donnée).
- **Ce que ce choix coûte** :
  - **L'export est lié à SQLite.** Il ne se charge pas dans Postgres. Pour revenir à Postgres depuis un export : restaurer la base SQLite, puis l'outil de retour du lot 6.
  - **Il ne se lit pas ligne à ligne.** Après `dechiffrer`, il faut `cli.mjs reconstruire`, puis `sqlite3`. Un contrôle à l'œil demande deux commandes au lieu d'une.
  - **Le schéma voyage avec les données.** Un export ancien ramène un schéma ancien : la console doit savoir le monter (ses migrations au démarrage). À essayer au lot 3.
  - **Une copie claire passe par le disque** du conteneur pendant l'export (0600, effacée dans tous les cas, `effacerRestes` pour l'amorce). La base y est déjà en clair, au même endroit.
  - **Le base64 ajoute un tiers** avant le gzip, qui le reprend : mesuré, l'export fait la taille de la base sur des données qui ne se compressent pas.
  - **Tout part, sans tri** : les sessions, les hachages de mots de passe, les secrets de double authentification. Chiffrés, mais dans l'export.
- **Risques** : un format de plus à suivre à côté du format 2 ; le mode de défaillance de la section 6 (une restauration fait revivre ce qui a été révoqué).
- **Validation** : `console/sauvegarde/test/` ; le job `sauvegarde` de `console.yml`.
- **Conséquences** : la restauration ne dépend pas du code de la console ; `VACUUM INTO` n'emporte pas les pages libres, donc aucun reste d'une ligne effacée ne part dans un export ; le poste de la clé privée a besoin de Node pour reconstruire une base (en plus de Python pour ouvrir l'enveloppe).
- **Références** : SQLite 3.54.1, `VACUUM INTO` ; Node 26.13.0, `node:sqlite`, `node:crypto` (X25519, HKDF, AES-256-GCM) ; `cryptography` 50.0.2 ; ADR-010, 013, 014 ; lus et essayés le 30.11.2026.

## 5. Ce qui attend le lot 3

1. **La route interne** que l'objet appelle (`exporterDUneCellule`, lot 1) : `POST /interne/exporter`, avec le jeton interne, corps `{ genre, cle_publique, effacements }`. Elle appelle `sauvegarder({ base: "/data/base.db", genre, publique: cle_publique ou MEGGA_SAUVEGARDES_CLE, effacements, tablesExigees })` et rend son résultat tel quel ; une `ErreurSauvegarde` devient un 503 avec son message (il ne porte ni contenu ni clé). Sous l'option B seulement.
2. **Où tourne cette route.** Dans le processus de la console, sur son port : l'objet ne vise qu'un port (`getTcpPort(this.constructor.port)`), et le serveur de l'amorce se ferme avant que Next écoute. La recommandation d'origine, « l'amorce la sert elle-même », ne tenait pas (relecture du 30.11.2026). La bibliothèque reste hors de Next : elle se charge à côté de Next, dans le même processus, ou une route de Next l'importe.
3. **L'image** : `console/Dockerfile` doit copier `console/sauvegarde/` (sans `test/`). La sortie autonome de Next ne le fait pas.
4. **Le service « restauration »** : un point d'accroche (`amorce/restauration.mjs`) qui mène tout le service, comme `service_restauration` dans `noyau/amorce.py`. Dans l'ordre :
   - `effacerRestes("/data")` ;
   - `restaurer({ cle, cleDonnees, destination: "/data/base.db", tablesAttendues })`, dans la lignée neuve ouverte par l'objet ; la clé de données arrive par l'entrée standard ou un tube, jamais par un argument ni l'environnement ;
   - le rejeu du registre sur la base, avant Litestream (par le service, pas par l'amorce, qui lui a passé la main) ;
   - la base recopiée dans la lignée neuve, jusqu'à son TXID recopié ;
   - le compte rendu à la réserve, `{ ok: true, txid, duree_s, effacees, … }`. Sans `txid`, l'objet note un échec et ne bascule jamais (`compteRenduRestauration`, `porte/src/recopie.js`).

   Corrigé à la relecture du 30.11.2026 : la première version donnait le compte rendu `{ lignes, octets, duree_s }`, sans recopie, et laissait le rejeu « à l'amorce ».
5. **Rien n'ouvre la base entre la restauration et Litestream.** Ouvrir une base en WAL, même en lecture seule, crée ses fichiers `-wal` et `-shm` (mesuré dans les essais).
6. **La liste des tables attendues** : une seule liste, partagée avec le lot 6 (les 19 de la console et les 6 de Better Auth). La bibliothèque la reçoit en paramètre, elle ne la devine pas.
7. **Les noms `.internal`** : si une barrière est posée dans la console (plan, 3.3), `exports.megga.internal` doit passer. L'adresse se change par `MEGGA_EXPORTS_URL`, comme dans le noyau.
8. **Les délais** : 120 s pour un envoi entier ; pour une lecture, 120 s pour la réponse, puis 120 s sans morceau au plus. À accorder avec le délai de la demande d'export de l'objet.
9. **Les décisions de la section 7.**

## 6. Les modes de défaillance cherchés, et celui que j'aurais manqué

Trouvés en écrivant, et fermés par un essai :
- **La sauvegarde vide.** `node:sqlite` crée une base qui n'existe pas. Sans garde, une console mal configurée exporterait chaque nuit une base vide, valide et chiffrée. Fermé : base absente refusée, base sans table refusée, tables exigées. Mais pas une console neuve, qui a déjà ses tables : là, c'est l'amorce qui garde (relecture du 30.11.2026).
- **La base à moitié restaurée.** Le déchiffrement au fil rend des morceaux authentifiés avant de savoir si l'export est entier. Fermé : un fichier provisoire, renommé seulement après toutes les vérifications.
- **Le second export.** Un 503 de l'entrée peut suivre une écriture réussie. Réessayer créerait un double, que le verrou du seau interdit d'effacer. Fermé : un nouvel essai seulement sur le 503 qui annonce `retry-after`.
- **L'essai qui ment.** Mon premier essai de « base abîmée » écrasait un espace libre d'une page : la base restait saine, l'essai passait pour une mauvaise raison. Corrigé : l'en-tête d'une page d'arbre.

Trouvés à la relecture du 30.11.2026 ([relecture-phase-6.md](relecture-phase-6.md)), et fermés chacun par un essai de `test/robustesse.test.mjs`, rouge sur l'ancien code :
- **Le registre trop long.** La restauration refusait toute ligne de plus de 1 Mio, et l'export n'avait pas de borne : vers 11 000 personnes au registre, chaque export partait mais ne se restaurait plus. Fermé : 32 Mio pour la ligne du registre, des deux côtés, et l'export refusé au-delà.
- **L'export raté qui arrête tout.** Après un échec, le flux qui lisait la copie claire restait ouvert, sans écouteur d'erreur : selon l'instant, le processus s'arrêtait (ENOENT), ou la copie effacée restait ouverte, gardant sa place sur le disque. Fermé : les flux fermés avant l'effacement, les erreurs écoutées.
- **L'écriture incomplète.** Un disque qui se remplit à la dernière écriture en prend moins sans erreur : l'export tronqué passait pour entier. Fermé : chaque bloc écrit jusqu'au bout.
- **Le délai de toute la restauration.** Les 120 s couvraient aussi la lecture du corps : une grosse base ne se serait jamais restaurée, et la coupure se lisait « contenu illisible ». Fermé : un délai d'inactivité, et la raison dite.

**Celui que j'aurais manqué, et qui reste ouvert : une restauration fait revivre ce qui a été révoqué.** Le registre d'effacements (D6) protège les comptes supprimés. Rien ne protège le reste : restaurer un export de la veille rend valables une session révoquée, l'ancien mot de passe, une clé d'accès retirée, une double authentification retirée, le rôle d'un membre écarté. C'est vrai aussi d'une restauration à un instant donné. C'est exactement la liste « gravité forte » du plan (phase-6.md, 2.3), par un autre chemin que la panne. Ce lot ne peut pas le fermer seul : il faut une décision (section 7).

**Le coût caché** : les essais de la console dépendent maintenant du code de la porte (`exports.js`, `recopie.js`, le R2 simulé). C'est voulu (la vraie entrée plutôt qu'une imitation), mais un changement de la porte peut casser le flux de la console (R68). Le flux se relance donc sur `porte/src`.

**La limite à ne pas oublier** : le chiffrement protège le secret, pas l'origine. Qui a la clé publique peut fabriquer un export valide. Ce qui garantit qu'un export vient de la console, c'est l'entrée (le bail, la création seule, le verrou du seau), pas l'enveloppe. Un conteneur compromis pourrait écrire un export piégé ; une restauration se choisit donc parmi les exports d'avant l'incident. Le noyau a la même limite (ADR-013).

**La contradiction avec le plan** : le lot 5 demandait un export « lu par `python -m noyau.sauvegarde dechiffrer` ». Il l'est, mais ce qui en sort n'est pas un export au format 2 : il faut une seconde commande pour retrouver la base. Dit ici plutôt que découvert le jour d'une restauration.

## 7. Ce que Julien doit décider

1. **Après une restauration de la console, faut-il fermer toutes les sessions ?** Recommandé : oui (vider la table `session` avant d'ouvrir la base), pour qu'aucune session révoquée ne revive. Chacun se reconnecte une fois. Les mots de passe et les facteurs revenus à un état ancien restent un sujet du déroulé : la personne qui restaure lit le journal d'administration des jours perdus.
2. **Le contenu de l'export** (section 4) : le fichier SQLite, ou un export logique. Recommandé : le fichier SQLite.
3. **Où tourne la route d'export** (section 5, point 2) : pas dans l'amorce, dans le processus de la console. Le reste est à trancher par le lot 3.
