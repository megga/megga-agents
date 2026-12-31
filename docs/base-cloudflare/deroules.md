# Déroulés de la base de MEGGA Agents chez Cloudflare (option B)

Écrits en phase 3, le 28.11.2026 ; repris après la troisième relecture, le même jour ; la migration depuis Neon ajoutée en phase 4 (déroulé 11), celle de l'atelier en phase 5 (déroulé 12), celle de la console en phase 6 (déroulé 13, le 01.12.2026). Dans `main` et déployés depuis le 29.11.2026 ([phase-4.md](phase-4.md), 5.12). Plan : [README.md](README.md) (5.9 à 5.12). Compte rendu : [phase-3.md](phase-3.md). Neon est retiré du code le 14.12.2026 : les déroulés 11 à 13 ne se jouent plus, et le retour vers Neon n'existe plus.

Ces déroulés s'appliquent aux cellules passées à l'option B. Chaque action passe par une route d'administration de la porte, avec le jeton `ADMIN_TOKEN`. Entrent au journal de la cellule (`GET /admin/clients/:id/base`, champ `audit` ; et les journaux du Worker, `evt: "admin_base"`) : l'activation, le gel, le dégel, l'acquittement, la restauration (demandée, puis finie), l'effacement, l'export à la demande, un exercice et la suppression des lignées. Le journal dit quoi et quand, pas qui : le jeton d'administration est partagé. Aucune route ne rend un contenu, un numéro ou un secret.

Les commandes ci-dessous emploient deux variables du poste de l'opérateur, jamais écrites ailleurs, et une fonction qui passe le jeton à `curl` par un fichier de configuration (`printf` est interne au shell : le jeton n'est ni dans `ps`, ni dans l'historique), comme `scripts/apres_deploiement.sh` :

```bash
PORTE=https://megga-agents.api-963.workers.dev
```

```bash
ADMIN=$(security find-generic-password -a megga-agents -s megga-agents-admin -w)
```

```bash
porte() { curl -s -K <(printf 'header = "authorization: Bearer %s"\n' "$ADMIN") "$@"; }
```

À la fin : `unset ADMIN`. Une valeur sensible (une clé de données, le numéro d'une personne) ne s'écrit jamais dans la ligne de commande : elle se lit dans une variable (`read -rs`), puis part par `printf … | porte --data @-`.

**Avant toute action sur une cellule** : lire son état et vérifier les versions. Juste après un déploiement, l'objet et le Worker peuvent ne pas avoir le même code ; la route répond alors 409, il suffit de réessayer : tout de suite ou presque après un « remplacer », jusqu'à 5 minutes après un « garder » ([code-des-objets.md](code-des-objets.md)).

```bash
porte "$PORTE/admin/clients/<id>/base"
```

**Après un déploiement qui change l'image** : la plateforme sert un moment l'ancienne ou la nouvelle image, d'un démarrage à l'autre (plus de 10 minutes sur le banc, le 28.11.2026 ; [phase-3.md](phase-3.md), 2.5). Le champ `amorce` de `GET …/base` dit ce qu'a annoncé l'amorce du dernier démarrage (`protocoles` contient 2 depuis la phase 3, et `quand`). Attendre que l'application de conteneurs soit prête et qu'un démarrage d'après le déploiement annonce 2, puis encore une dizaine de minutes, avant une restauration. Une restauration lancée sur l'ancienne image échoue tout de suite, avec la raison (« image trop ancienne pour le service de restauration ») : la cellule reste gelée sur sa lignée d'avant, entière, avec l'alerte `recopie_restauration`. La relancer plus tard (une restauration réussie lève ce gel), ou dégeler.

## 1. Les seaux, leurs verrous et leurs règles de cycle de vie

Sur l'accord de Julien, une fois, avant le déploiement qui les lie (sans eux, `wrangler deploy` échoue). Depuis `porte/`. **Fait le 29.11.2026** ([phase-3.md](phase-3.md), 6). Les quatre seaux de `porte/wrangler.jsonc` :

```bash
npx wrangler r2 bucket create megga-recopies-eu --jurisdiction eu
```

```bash
npx wrangler r2 bucket create megga-recopies-us --jurisdiction us
```

```bash
npx wrangler r2 bucket create megga-exports-eu --jurisdiction eu
```

```bash
npx wrangler r2 bucket create megga-exports-us --jurisdiction us
```

Les verrous des exports (plan, 5.10 et 2.2 : 35 jours pour les quotidiens, 12 mois pour les mensuels), sur chacun des deux seaux. Wrangler demande une confirmation.

```bash
npx wrangler r2 bucket lock add megga-exports-eu quotidien quotidien/ --retention-days 35 -J eu
```

```bash
npx wrangler r2 bucket lock add megga-exports-eu mensuel mensuel/ --retention-days 365 -J eu
```

```bash
npx wrangler r2 bucket lock add megga-exports-us quotidien quotidien/ --retention-days 35 -J us
```

```bash
npx wrangler r2 bucket lock add megga-exports-us mensuel mensuel/ --retention-days 365 -J us
```

Les règles de cycle de vie des exports : un jour après la fin du verrou, et les envois en plusieurs parties abandonnés effacés après un jour. Un verrou l'emporte sur une règle de cycle de vie (documentation de R2, « Bucket locks », lue le 28.11.2026) : rien n'est effacé sous verrou ; l'effacement vient dans les 24 heures qui suivent le terme de la règle.

```bash
npx wrangler r2 bucket lifecycle add megga-exports-eu quotidien quotidien/ --expire-days 36 --abort-multipart-days 1 -J eu
```

```bash
npx wrangler r2 bucket lifecycle add megga-exports-eu mensuel mensuel/ --expire-days 366 --abort-multipart-days 1 -J eu
```

```bash
npx wrangler r2 bucket lifecycle add megga-exports-us quotidien quotidien/ --expire-days 36 --abort-multipart-days 1 -J us
```

```bash
npx wrangler r2 bucket lifecycle add megga-exports-us mensuel mensuel/ --expire-days 366 --abort-multipart-days 1 -J us
```

Les seaux des recopies n'ont pas de verrou (Litestream compacte et efface). Une seule règle, pour les envois abandonnés :

```bash
npx wrangler r2 bucket lifecycle add megga-recopies-eu envois "" --abort-multipart-days 1 -J eu
```

```bash
npx wrangler r2 bucket lifecycle add megga-recopies-us envois "" --abort-multipart-days 1 -J us
```

Vérifier les six listes, puis noter les règles dans le compte rendu de la phase :

```bash
npx wrangler r2 bucket lock list megga-exports-eu -J eu
```

```bash
npx wrangler r2 bucket lock list megga-exports-us -J us
```

```bash
npx wrangler r2 bucket lifecycle list megga-exports-eu -J eu
```

```bash
npx wrangler r2 bucket lifecycle list megga-exports-us -J us
```

```bash
npx wrangler r2 bucket lifecycle list megga-recopies-eu -J eu
```

```bash
npx wrangler r2 bucket lifecycle list megga-recopies-us -J us
```

Un verrou protège d'une erreur et d'un conteneur compromis, pas d'un administrateur du compte, qui peut le retirer (question 7 du plan).

## 2. La clé des sauvegardes

La paire se tire sur le poste qui gardera la clé privée, jamais sur la plateforme ni dans le dépôt. Depuis la racine du dépôt :

```bash
.venv/bin/python -m noyau.sauvegarde cles <dossier privé>
```

La commande écrit la clé privée (fichier en 0600, nommé par l'identifiant de la clé) et affiche la clé publique. La clé publique va dans `porte/wrangler.jsonc` (`SAUVEGARDES_CLE_PUBLIQUE`), par une PR fusionnée dans `main` avant le déploiement. Sans elle, la porte se déploie, mais aucun export ne part (jamais un export en clair) : la poser avant d'activer la première cellule. La clé privée se garde hors ligne, en deux exemplaires (où, et qui la garde : question 7).

**Fait le 29.11.2026**, sur l'accord de Julien (« Oui, avant », avant le déploiement des phases 1 à 4) : identifiant `b408f8cacc965149` ; la clé privée vérifiée contre la clé publique de `porte/wrangler.jsonc`. Sa garde : question 7 du plan.

**Changer de clé** : tirer une paire neuve, mettre la nouvelle clé publique, déployer. Les exports anciens gardent l'identifiant de leur clé dans leur en-tête : garder l'ancienne clé privée jusqu'à l'expiration du dernier export qu'elle ouvre (12 mois et un jour pour un mensuel).

## 3. Le client des exercices

Sur l'accord de Julien (plan, 6.3) : une cellule de `megga-agents` sans aucune donnée réelle, née sur l'option B, avec un client fabriqué et sans numéro WhatsApp.

1. Inscrire le client dans l'annuaire par l'atelier, comme tout client, avec l'identifiant `exercices` et la zone `europe`, sans numéro WhatsApp (il sert par API). Ne poser aucun secret `DATABASE_URL` : la cellule n'a pas de base Neon.
2. Mettre `"CLIENT_EXERCICES": "exercices"` dans `porte/wrangler.jsonc` (une PR, puis un déploiement) : la route des exercices (déroulé 10) ne sert que ce client ; vide, elle refuse tout. **Fait le 29.11.2026** (PR 266), avant l'inscription du client : tant que le client `exercices` n'existe pas, la route répond 404 (« client inconnu »).
3. La passer à l'option B :

```bash
porte -X POST "$PORTE/admin/clients/exercices/base/activer"
```

4. Lui créer une clé d'API par l'atelier, comme pour tout client, au débit le plus haut (600 messages par minute), puis envoyer quelques messages fabriqués par `POST /api/exercices/messages` (`{"personne": "…", "texte": "…"}`, la clé en `authorization: Bearer`). Une personne reçoit 20 messages au plus en 10 minutes : en écrire plus demande plusieurs personnes.
5. Vérifier `GET /admin/clients/exercices/base` : `recopie.active`, un témoin non nul, `conteneur: true`, `amorce.protocoles` avec 2.

La route `activer` refuse une cellule qui a une base Neon : sa migration (phase 4) passe par la copie et la réconciliation.

## 4. Restaurer une base à un instant donné

Quand : une erreur humaine, une corruption logique récente, une mauvaise migration de schéma (voir l'encadré). La fenêtre : les 7 derniers jours (168 heures, la part garantie de la rétention des instantanés de Litestream, 192 heures), à 30 secondes près au-delà des 5 dernières minutes, à la seconde dans les 5 dernières minutes (mesuré en accéléré : [phase-3.md](phase-3.md), 2.3). Un instant plus ancien est refusé avant tout gel : prendre un export (déroulé 5).

```bash
porte -X POST -H "content-type: application/json" -d '{"quand":"2026-11-28T10:00:00Z"}' "$PORTE/admin/clients/<id>/base/restaurer"
```

Ce que fait la porte, sans autre intervention :
1. elle choisit la lignée qui contenait cet instant (la courante, ou une lignée abandonnée encore gardée), et refuse un instant hors de la fenêtre ou dans le futur ;
2. elle ouvre une lignée neuve, gèle la cellule (les webhooks sont gardés) et arrête le conteneur en douceur ;
3. à l'alarme, elle lance le service « restauration » : un conteneur sans secret ni configuration, qui restaure la lignée source à l'instant, rejoue le registre d'effacements de la cellule, recopie la base dans la lignée neuve, attend que tout soit dans R2, puis rend compte ;
4. le conteneur arrêté, elle bascule sur la lignée neuve, seulement si le compte rendu est là et que le témoin le confirme ; l'ancienne lignée est gardée 192 heures, puis supprimée ;
5. elle lève le gel (si c'est elle qui l'avait posé) : le service repart sur la lignée neuve et les webhooks gardés sont rejoués.

Suivre : `GET /admin/clients/<id>/base`, champs `recopie.restauration` (l'étape) et `restaurations` (l'historique, avec la durée). Pendant la restauration, le dégel est refusé (409) et un gel n'arrête pas le service « restauration » : attendre sa fin (deux heures au plus). Un échec laisse la cellule **gelée sur sa lignée d'avant**, entière, avec l'alerte `recopie_restauration` à acquitter : le client est hors service (l'API répond 503, les webhooks sont gardés) jusqu'à une restauration réussie, qui lève ce gel, ou un dégel pour repartir sans restaurer :

```bash
porte -X POST "$PORTE/admin/clients/<id>/base/degeler"
```

Ce qui est perdu : les écritures faites après l'instant choisi (elles restent lisibles dans l'ancienne lignée pendant 192 heures : une seconde restauration, à un instant d'avant la première, les retrouve).

**Après une mauvaise migration de schéma** : l'image qui l'a faite la rejoue à chaque démarrage, donc sur la base restaurée aussi. D'abord redéployer l'image d'avant (un retour arrière du code, « Fusionne et déploie »), attendre qu'elle soit servie (le champ `amorce`, ci-dessus), puis seulement restaurer.

## 5. Restaurer depuis un export

**Un export d'une base en version 4 du schéma ou plus** (le genre du fil à 30 caractères, PR 642) ne se recharge pas avec une image en version 3 : elle crée `megga_fil` avec un genre à 12 caractères et refuse l'import entier dès qu'un message porte un genre plus long (« une ligne refusée par une contrainte de la base cible »). Restaurer un tel export avec une image en version 4 au moins.

Quand : au-delà de la fenêtre, une recopie perdue ou abîmée, un défaut de Litestream. Un export se lit dans la juridiction de sa cellule seulement (pas de changement de zone par un export).

1. Lister les exports et choisir le bon (l'incarnation vient de l'objet, ou de l'annuaire si l'objet l'a perdue) :

```bash
porte "$PORTE/admin/clients/<id>/base/exports"
```

2. Télécharger son en-tête seul (quelques centaines d'octets, sans contenu) :

```bash
porte -o entete "$PORTE/admin/clients/<id>/base/exports/quotidien/<nom>.export"
```

3. Sur le poste qui garde la clé privée, ouvrir la clé de données de cet export (elle n'ouvre que lui), dans une variable, jamais affichée :

```bash
CLE_DONNEES=$(.venv/bin/python -m noyau.sauvegarde cle-donnees entete <clé privée>)
```

4. Restaurer (la clé de données part une fois vers le service « restauration », puis l'objet l'oublie) :

```bash
printf '{"export":"quotidien/%s","cle_donnees":"%s"}' "<nom>.export" "$CLE_DONNEES" | porte -X POST -H "content-type: application/json" --data @- "$PORTE/admin/clients/<id>/base/restaurer"
```

```bash
unset CLE_DONNEES
```

Le reste est le déroulé 4 : lignée neuve, gel, service « restauration » (il lit l'export par l'entrée des exports, le déchiffre au fil dans une base vide, puis rejoue le registre d'effacements de la cellule, celui de l'objet), bascule vérifiée, dégel. L'import refuse un export d'un autre propriétaire, tronqué ou abîmé (ADR-010).

**Lire un export hors de la plateforme** : seulement pour le client des exercices, ou sur l'ordre écrit de Julien pour un vrai propriétaire (la règle : jamais l'export d'un vrai propriétaire ouvert hors de son conteneur). L'export entier se télécharge depuis R2 (la porte ne rend que l'en-tête) ; son chemin : `<genre>/clients/<id>/<incarnation>/<nom>.export`, l'incarnation lue dans `GET …/base` (`recopie.incarnation`) ou, si l'objet l'a perdue, dans la colonne `incarnation` de la table `clients` de l'annuaire.

```bash
npx wrangler r2 object get megga-exports-eu/quotidien/clients/<id>/<incarnation>/<nom>.export -J eu --remote --file <export>
```

```bash
.venv/bin/python -m noyau.sauvegarde dechiffrer <export> <clé privée> <sortie.jsonl>
```

La sortie est en clair : la garder sur un disque chiffré, l'effacer après usage.

## 6. Effacer une personne

Le numéro se lit dans une variable, jamais dans la ligne de commande ni dans l'historique :

```bash
read -rs PERSONNE
```

```bash
printf '{"personne":"%s"}' "$PERSONNE" | porte -X POST -H "content-type: application/json" --data @- "$PORTE/admin/clients/<id>/base/effacer"; unset PERSONNE
```

1. La porte inscrit d'abord la personne au registre d'effacements de la cellule, sous une empreinte HMAC à clé, jamais sous son numéro, avec l'heure de la demande (une nouvelle demande la remplace) ; elle retire ses webhooks gardés (un webhook mêlé à d'autres personnes reste : au rejeu, le noyau ne lit pas ses messages à elle).
2. Le noyau l'efface de toutes les tables, en une transaction (ses lignes, ses sessions et sa mémoire chez Agno ; les règles apprises « pour » elle, par l'un de ses noms ; ce que les notes d'un gestionnaire gardent d'elle par son numéro ; son numéro vidé dans la ligne d'un autre), après la fin d'un tour en cours pour elle, puis attend la recopie confirmée dans R2 ; il repasse une minute, puis cinq minutes et demie plus tard. Si la base refuse ce dernier passage, il se rejoue (5, 15, 60, puis toutes les 600 secondes) et n'efface alors que les lignes écrites jusqu'à 5 minutes après le premier. Un blocage ou une inscription de partenaire qu'un gestionnaire pose, ou pose de nouveau, après la demande reste.
3. Réponse : `inscrite`, `faite`, `lignes` (un compte), `confirme`. Une cellule gelée répond `faite: false`. Une cellule injoignable répond 409 avec l'erreur ; la personne est déjà au registre. Sous l'option B, le registre est rejoué au prochain démarrage ; sur Neon, redemander l'effacement une fois la cellule revenue.

Le registre est rejoué après toute restauration (au démarrage, à un instant donné, depuis un export), daté : seules les lignes d'avant la demande (plus 5 minutes) sont effacées ; une personne qui revient plus tard garde ce qu'elle écrit depuis, dans une conversation commencée avant aussi. Si la base garde encore d'elle une ligne d'avant la demande (un passage refusé, une restauration), ses états partent tous, ceux d'après la demande aussi : ils résument l'avant avec l'après. Il est aussi joint à chaque export, sa clé scellée pour la clé publique. **La perte de l'objet d'une cellule** (et de son registre) n'a pas encore de déroulé conforme : le registre joint à l'export ne se lit qu'en ouvrant l'export hors de son conteneur, ce que la règle interdit pour un vrai propriétaire (question 13 du plan).

Les copies plus anciennes disparaissent à leur terme : la recopie dans les 192 heures, les lignées abandonnées 192 heures après leur abandon, les exports 36 jours ou 366 jours après leur écriture (dans les 24 heures qui suivent), les copies Neon au retrait de Neon (plan, 5.9). Limite écrite : une mention de la personne dans le texte d'un autre, ou une règle qui la nomme autrement (un surnom), n'est pas cherchée.

## 7. Disque plein, ou base trop grosse

Les alertes : `base_taille` (1 Go, puis le plan d'action à 2 Go) et `base_disque` (moins de deux fois la base, plus 256 Mo, libres : l'export copie la base par `VACUUM INTO`). Un conteneur `basic` a 3,25 Go libres (mesuré en phase 1).

1. Mesurer : `GET /admin/clients/<id>/base`, champ `sli` (taille, place libre, date du relevé).
2. Si le disque se remplit vite (un client qui s'emballe, une boucle) : geler la cellule pour arrêter les écritures, comprendre, puis dégeler.
3. Plan d'action, à décider avec Julien : une rétention chaude plus courte (les tours et le fil au-delà de 180 jours, plan 5.9, pas encore construite), ou une instance `standard-1` (8 Go) pour cette classe de conteneurs (un déploiement, qui remplace tous les conteneurs de la classe, sans l'arrêt doux : R45).
4. Ce qu'il ne faut pas faire : effacer des lignes à la main dans la base d'un client.

Quand SQLite ne peut plus écrire, le tour échoue et le noyau le journalise ; la base ne s'abîme pas (une transaction échoue entière). Le service reprend dès qu'il y a de la place.

## 8. Un conteneur périmé, ou deux écrivains

Les signes : l'alerte `recopie_bail` (une lignée neuve ouverte parce que l'ancien titulaire écrivait encore), `recopie_temoin` (un fichier refusé), un conteneur qui s'arrête de lui-même (« bail retiré » dans ses journaux).

Ce qui se fait seul : le conteneur dont le bail est retiré s'arrête au premier refus de la réserve, ou à la vérification du bail toutes les 10 secondes ; la réserve refuse ses écritures (403) ; le successeur écrit dans une lignée neuve si l'attente des écritures a expiré.

À faire : lire `GET /admin/clients/<id>/base` (lignée, source, abandonnées, alertes, `conteneur`), vérifier que le service répond (`GET /admin/clients/<id>/suivi`), puis acquitter :

```bash
porte -X POST "$PORTE/admin/clients/<id>/base/acquitter"
```

Si des alertes `recopie_temoin` se répètent sans conteneur périmé connu : geler, et chercher un processus qui écrirait avec le secret du bail (ADR-008, R16).

## 9. Le retour arrière

**D'une restauration** (la restauration était une erreur) : pendant 192 heures, l'ancienne lignée garde tout. Restaurer à un instant juste avant la restauration ratée (déroulé 4) : la porte choisit l'ancienne lignée, qui contenait cet instant.

**D'une bascule depuis Neon** : n'existe plus. Neon est retiré du code le 14.12.2026 (plan, 6.6) : ni la migration, ni le retour vers Neon. Une erreur se rattrape par une restauration (déroulés 4 et 5).

## 10. Les exercices

Chaque mois, sur le client des exercices, une restauration à un instant donné, une restauration depuis un export et une panne brutale sous écriture, chronométrées, plus une bascule de lignée interrompue une fois par trimestre. Les mêmes que sur le banc (`banc/scenario_phase3.py`, qui en donne les étapes et les vérifications), par les routes de `megga-agents` : les messages par `POST /api/exercices/messages` ; les messages gardés, lus par `GET /admin/clients/exercices/suivi/conversations/api:<logiciel>:<personne>` (une cellule sans donnée réelle) ; les restaurations et les exports par les déroulés 4 et 5 ; et deux exercices par la route réservée au client des exercices (`CLIENT_EXERCICES`) :

```bash
porte -X POST -H "content-type: application/json" -d '{"action":"panne"}' "$PORTE/admin/clients/exercices/base/exercice"
```

`panne` : une machine qui s'éteint (`destroy()`, sans arrêt doux ni dernière recopie), pendant que deux écrivains envoient des messages, chacun quelques-uns par seconde et en changeant de personne avant 20 messages ; on compte ensuite les messages acquittés et ceux que la base a gardés. `perdre_rapport` : le prochain compte rendu du service « restauration » est perdu (la bascule interrompue) ; lancer ensuite une restauration : elle doit échouer sans bascule, la cellule gelée sur sa lignée entière, puis une restauration rejouée doit réussir.

Les durées entrent dans `docs/base-cloudflare/mesures/`, et la dernière se lit dans `GET …/base` (`restaurations`). Une sauvegarde jamais restaurée ne compte pas.

## 11. Migrer une cellule de Neon vers l'option B, et le retour arrière

> **Retiré le 14.12.2026.** Neon est retiré du code (plan, 6.6) : les routes `migrer` et `revenir`, le service `migration` et ses outils n'existent plus, et le retour vers Neon non plus. Ce déroulé reste pour l'histoire de la bascule ; il ne se joue plus.

Plan, 6.2 et 6.3 ; [phase-4.md](phase-4.md) ; ADR-017. Une seule bascule par jour, jamais un vendredi. Le canari d'abord (ci-dessous), puis `megga-estates`, puis Four Seasons Properties, seulement après sa répétition et sur l'accord de Julien. Chaque étape entre au journal de la cellule (`audit`) ; le journal de pilotage du client (ci-dessous, étape 3) est son compte rendu de réconciliation, rangé dans `docs/base-cloudflare/mesures/`.

**Ce qui est fait ou ordonné par Julien seul** : la branche Neon de l'instant, le retrait et le retour du droit d'écriture du rôle Neon du client (les seules écritures chez Neon en production, avec le retour arrière), et pour Four Seasons Properties toute action qui le touche (annoncée d'abord, faite sur son accord).

**Préalables, une fois** : avant le déploiement, vérifier qu'aucune cellule ne partage sa base Neon avec une autre (un client renommé, une base copiée pour un essai) : le premier démarrage sur la nouvelle image pose le propriétaire dans la base, et le noyau refuse de démarrer sur la base d'un autre (phase-4.md, 5.7, où est écrite la vérification du 29.11.2026 ; à refaire si l'annuaire change avant le déploiement). Puis les phases 1 à 4 déployées (« Fusionne et déploie » : fait le 29.11.2026, phase-4.md, 5.12), les seaux et leurs verrous posés (le 29.11.2026), la clé des sauvegardes, le client des exercices et ses exercices réussis (phase-3.md, 6). Avant la première cellule qui porte de vraies données : les deux exemplaires hors ligne de la clé privée des sauvegardes (question 7 du plan). La nouvelle image servie : une amorce qui ne sait pas servir la migration (une image d'avant, servie un moment après un déploiement) est refusée tout de suite, la migration en échec sans rien toucher ; une image sans amorce est arrêtée après 6 minutes.

### 1. Préparer

- La branche Neon de l'instant, sans date d'expiration, sur l'accord de Julien (console de Neon, projet `calm-king-39242423` : « Branches », « Create branch », nommée `avant-cloudflare-<client>`, sans « Expiration »). Elle se garde jusqu'au retrait de Neon (plan, 6.6).
- Le créneau : un moment creux du client ; les clients branchés par API reçoivent 503 pendant le gel (question 3 du plan).
- L'état de la cellule et les versions :

```bash
porte "$PORTE/admin/clients/<id>/base"
```

`versions.porte` doit être celui du déploiement (sinon les routes répondent 409 : réessayer une à deux minutes plus tard). La cellule doit avoir démarré sur la nouvelle image depuis le déploiement : la copie refuse une base Neon dont la version des tables n'est pas celle de l'image (la migration 3 se joue au premier démarrage, R26), et ce premier démarrage pose le propriétaire dans la base (avant, l'outil ci-dessous répond « la base ne garde aucun propriétaire » : mesuré le 29.11.2026). Puis, avant le gel, l'outil du droit d'écriture en lecture (rien ne change) : `.venv/bin/python -I scripts/droits_neon.py .env.local <base Neon du client> <client> lire` doit dire `"proprietaire_conforme": true` et `"lecture_seule": false` (le bon rôle, la bonne base). L'adresse de la cellule doit être la directe, celle que pose `scripts/secrets_client.sh` : par le regroupement de Neon (un hôte en « -pooler »), la lecture seule de l'étape 2 ne tient pas (question 18 du plan). En cas de doute, Julien la repose avec `scripts/secrets_client.sh` avant le gel.

### 2. Geler, puis retirer le droit d'écriture

```bash
porte -X POST -H "content-type: application/json" -d '{"raison":"migration vers l option B"}' "$PORTE/admin/clients/<id>/base/geler"
```

Le gel arrête le conteneur en douceur (`conteneur: false` dans `GET …/base`) ; les webhooks sont gardés. Puis Julien retire le droit d'écriture sur la base Neon du client, depuis la racine du dépôt principal (son fichier `.env.local` ; « - » pour taper l'adresse de la cellule en masqué si son rôle n'est pas celui du fichier) :

```bash
.venv/bin/python -I scripts/droits_neon.py .env.local <base Neon du client> <client> retirer
```

La base passe en lecture seule par défaut et les autres sessions du rôle sur elle sont fermées (ADR-018 : le rôle de Neon tient `pg_write_all_data`, un retrait des droits sur les tables n'y ferait rien). Cela ne tient que les connexions directes : une connexion par le regroupement de Neon (un hôte en « -pooler ») écrit encore (mesuré sur la branche le 29.11.2026 ; question 18 du plan). La chaîne des empreintes voit toute écriture : la vérification échoue alors, sans bascule. La réponse doit dire `"fait": true`, `"lecture_seule": true` et `"autres_sessions": 0`. `<client>` est l'identifiant du client : l'outil refuse une base qui ne le garde pas pour propriétaire (une faute de frappe ne touche jamais la base d'un autre client). Le service vérifie de lui-même, avec l'adresse de la cellule, que la base est en lecture seule et qu'aucune autre session n'y est ouverte : sinon, la copie est refusée.

### 3. Migrer, et suivre

```bash
porte -X POST "$PORTE/admin/clients/<id>/base/migrer"
```

La route rend tout de suite, avec l'identifiant de la migration (`id`). L'alarme de l'objet lance le service « migration » (un conteneur avec la réserve et l'adresse Neon de la cellule, sans aucun secret de MEGGA) : la copie (Neon en lecture seule, les empreintes, une base neuve, le registre d'effacements rejoué, la recopie dans une lignée neuve), puis la vérification (une vraie restauration depuis R2, les empreintes comparées à Neon et 100 lignes tirées au hasard par table), puis la bascule si aucun écart. Le journal de pilotage suit l'avancement et écrit le compte rendu de réconciliation :

```bash
printf '%s' "$ADMIN" | .venv/bin/python -I scripts/suivre_migration.py "$PORTE" <client> <id de la migration> docs/base-cloudflare/mesures/migration-<client>-<date>.json
```

Il sort 0 quand la cellule est basculée, 1 en échec, 2 au délai (5 heures) ou si l'identifiant n'apparaît pas dans les 10 premières minutes. Le compte rendu donne, pour la copie et la vérification : les lignes, les tables, les tables touchées par le rejeu du registre, les lignes comparées, les écarts (des noms de tables, jamais une valeur), les durées.

**En échec** (avant la bascule) : rien n'a changé chez Neon (lecture seule), la cellule reste gelée sur Neon, avec l'alerte `recopie_migration`. Lire d'abord les alertes en cours (`GET …/base`, champ `alertes`) : une alerte `base_effacements` dit combien d'effacements, demandés pendant la migration, sont à redemander (le registre ne garde que des empreintes : la personne qui les a demandés sait lesquels). Julien rend le droit d'écriture (`droits_neon.py … <client> rendre`), puis :

```bash
porte -X POST "$PORTE/admin/clients/<id>/base/acquitter"
```

```bash
porte -X POST "$PORTE/admin/clients/<id>/base/degeler"
```

Le client repart sur Neon, ses webhooks gardés rejoués. Les effacements à redemander se refont maintenant (déroulé 6). Une copie refusée pour « table(s) de la base Neon hors de la copie » dit combien et nomme les premières (la raison est courte) : elles ont des lignes que l'option B ne garderait pas ; Julien décide de leur sort avant une nouvelle migration. Une analyse écrite avant de reprendre. Une nouvelle migration écrit une lignée neuve (la lignée d'une copie ratée est supprimée à la fin de la fenêtre, 192 heures).

### 4 à 6. Basculer, relancer, vérifier

La bascule est faite par l'objet : la cellule passe à l'option B sur la lignée de la copie, l'adresse Neon est gardée à part (`DATABASE_URL_NEON`, jamais remise au service normal). **La cellule reste gelée** : lire le compte rendu (aucun écart, des lignes comparées), puis lever le gel :

```bash
porte -X POST "$PORTE/admin/clients/<id>/base/degeler"
```

Le service normal démarre sur la base locale (l'amorce la restaure, vérifiée contre le témoin, et rejoue le registre), puis rejoue les webhooks gardés. Vérifier dans `GET …/base` : `recopie.active: true`, `conteneur: true`, `amorce.protocoles` qui contient 3, le témoin qui avance ; puis `GET /admin/clients/<id>/suivi` répond, et un message d'essai de bout en bout si le client a un numéro d'essai (le canari).

### 7. Surveiller 24 heures

`GET …/base`, champ `surveillance` : elle s'ouvre au premier dégel après la bascule (`a_venir` avant), dure 24 heures (`depuis`, `jusqua`), avec les alertes notées depuis la bascule. Un export part juste après le dégel, puis chaque heure (champ `exports`). Suivre l'écart de recopie, les erreurs, la taille, les tours sans réponse (le suivi du client).

**Un incident** (une alerte de la base, un tour sans réponse, une écriture perdue) : geler tout de suite, alerter Julien, faire le retour arrière (étape 8), puis une analyse écrite avant de reprendre.

### 8. Le retour arrière

Couvert par l'accord de bascule pendant les 24 heures de surveillance ; au-delà, sur l'ordre de Julien. La surveillance s'ouvre au dégel : entre la bascule et le dégel, la cellule est gelée et rien ne sert sur l'option B ; un retour arrière y est couvert de même (hypothèse, à confirmer par Julien).

1. Geler (comme à l'étape 2) : l'arrêt doux fait la dernière recopie.
2. Julien rend le droit d'écriture du rôle Neon :

```bash
.venv/bin/python -I scripts/droits_neon.py .env.local <base Neon du client> <client> rendre
```

3. Le retour :

```bash
porte -X POST "$PORTE/admin/clients/<id>/base/revenir"
```

Le service « migration » restaure la lignée courante (vérifiée contre le témoin ; il ne fait que lire la recopie), rejoue le registre d'effacements, vide les tables Neon et y importe la base en une transaction (les séquences remises au-dessus de toute clé donnée), rejoue le registre sur Neon, puis compare les empreintes et 100 lignes au hasard par table. Les écritures et les suppressions faites sur l'option B sont gardées. Suivre avec `scripts/suivre_migration.py` (même commande, avec l'`id` que `…/base/revenir` a rendu, une autre sortie).

4. Sans écart, la cellule repart sur Neon : l'adresse est remise, la lignée de l'option B gardée 192 heures puis supprimée, les alertes de la base levées. Lire les alertes en cours (`GET …/base`, champ `alertes`), puis lever le gel (`…/base/degeler`) : le service normal démarre sur Neon et rejoue les webhooks gardés. Si une alerte `base_effacements` le demande, refaire les effacements demandés pendant le retour (déroulé 6) : sur Neon, rien ne rejoue le registre.

**Si la recopie ne se restaure plus** (un refus de l'amorce) : restaurer d'abord depuis le dernier export (déroulé 5 ; le gel posé par une personne reste), puis le retour. **Un retour en échec** laisse la cellule gelée sur l'option B, sa lignée entière, avec l'alerte `recopie_migration` ; Neon peut avoir reçu une partie (l'import est une transaction : tout ou rien ; le rejeu du registre, après) : le relancer après analyse, ou dégeler pour rester sur l'option B.

### Le canari

Sur l'accord de Julien (plan, 6.3 ; question 9) : une cellule de `megga-agents` sans aucune donnée réelle, née sur Neon pour être basculée, avec un numéro WhatsApp d'essai.

1. Julien crée sa base Neon (`canari`, dans le projet `calm-king-39242423`, le même rôle que les autres clients), l'inscrit dans l'annuaire par l'atelier (identifiant `canari`, zone `europe`, le numéro d'essai), et pose son adresse (`scripts/secrets_client.sh canari "$PORTE" <fichier>`).
2. Quelques messages fabriqués par le numéro d'essai (et une clé d'API d'essai) : la cellule démarre sur la nouvelle image, crée ses tables à la version de l'image et les remplit.
3. Le déroulé entier : étapes 1 à 7, puis, pendant la surveillance, un effacement (déroulé 6) d'une personne fabriquée ; puis le retour arrière complet (étape 8) : la personne effacée ne revient pas dans Neon, les messages écrits sur l'option B y sont ; puis une nouvelle migration. Chaque passage chronométré (le compte rendu de `suivre_migration.py`).
4. Sept jours sans incident sur le canari avant la vague 1.

### Four Seasons Properties : la répétition

Avant la vague 2, annoncée à Julien (quoi, quand, l'effet pour le client) et faite sur son accord : une branche Neon de sa base, une cellule d'essai qui pointe sur cette branche (où elle vit : question 15 du plan), la migration et le retour arrière chronométrés. La répétition donne la durée réelle du gel ; le créneau se convient avec le client.

## 12. Migrer l'atelier de Neon vers l'option B, et le retour arrière

> **Retiré le 14.12.2026.** Neon est retiré du code (plan, 6.6) : les routes `migrer` et `revenir`, le service `migration` et ses outils n'existent plus, et le retour vers Neon non plus. Ce déroulé reste pour l'histoire de la bascule ; il ne se joue plus.

Plan, 6.4 ; [phase-5.md](phase-5.md) ; ADR-019 et ADR-020. Le même déroulé que pour une cellule (déroulé 11), avec les mêmes outils. Sa base Neon est `megga_atelier`, et son propriétaire est « megga » (le nom de son objet). Les routes sont `/admin/atelier/base/…` au lieu de `/admin/clients/<id>/base/…`. Ni l'effacement d'une personne (l'atelier n'en garde aucune), ni l'exercice (le client des exercices seul).

**Ce que le gel de l'atelier arrête** : la porte répond 503 (avec `Retry-After`) aux événements de Stripe, qui les relivre de lui-même (jusqu'à trois jours), aux relevés des pilotes des installations hors Cloudflare, qui réessaient à la minute suivante, et à l'API de l'atelier : la console de MEGGA et l'espace des clients (abonnements, paiements, mises en service). Le déclencheur de la porte (toutes les 5 minutes) reçoit aussi 503 : jusqu'au dégel, aucune alerte de client n'est évaluée et aucune recharge n'est prélevée (les clients, eux, servent normalement). Un gel de plus de 15 minutes fait partir l'e-mail « Atelier : plus de réponse » du relais des alertes (question 24), puis « Atelier : de nouveau joignable » après le dégel. Prévenir l'équipe ; choisir un moment sans mise en service prévue. Sur le banc, le gel a duré 58,6 s en tout pour une base de quelques lignes ([phase-5.md](phase-5.md), 5.13) ; la vraie base y ajoute le temps de sa copie.

**Préalables** :
- La phase 5 déployée (« Fusionne et déploie »), et l'atelier démarré sur la nouvelle image : `GET /admin/atelier/base`, `versions.porte` celui du déploiement. Ce premier démarrage, encore sur Neon, pose le propriétaire « megga » dans `megga_atelier`, la table `megga_stripe_evenements`, la colonne `a_prevenir` de `megga_parrainages` et le repère du rattrapage ([phase-5.md](phase-5.md), 6). L'outil des droits le vérifie, en lecture (rien ne change) : `.venv/bin/python -I scripts/droits_neon.py .env.local megga_atelier megga lire` doit dire `"proprietaire_conforme": true`, `"lecture_seule": false` et `"recharges_en_double": 0`. Sinon, une facture de recharge est comptée deux fois chez Neon (une base créée avant l'index unique des références, [phase-2.md](phase-2.md), constat 12) : la base de l'option B a cet index, et l'import la refuserait pendant le gel (« megga_recharges : une ligne refusée par une contrainte de la base cible »). Ne pas geler : décider d'abord avec Julien de la ligne à garder.
- **Au moins trois jours depuis ce premier démarrage** (R47) : le rattrapage ne relit jamais un événement créé avant lui, et Stripe relivre un événement pendant trois jours au plus. Ce premier démarrage a eu lieu le 30.11.2026 vers 10 h 05 UTC : pas avant le 03.12.2026 à 11 h 05 UTC (trois jours et une heure, la marge du code).
- Le rattrapage marche déjà sur Neon : `porte "$PORTE/atelier/stripe/rattrapage"` doit dire `"rattrape": true` (ou `"erreur"` avec la raison ; une clé sans droit sur les événements le dit, R49). La clé restreinte de l'atelier doit avoir le droit de lire les événements (« Events », en lecture) : le 30.11.2026, elle ne l'avait pas (403). Le rattrapage ne se refait qu'au démarrage : après un changement de la clé, relancer l'atelier (un gel, puis un dégel), puis relire. Fait le 30.11.2026 : le droit ajouté, l'atelier relancé, `"rattrape": true` ([phase-5.md](phase-5.md), 5.14).
- Les deux exemplaires hors ligne de la clé privée des sauvegardes (déroulé 2, question 7 du plan) : l'atelier est la première cellule de production qui porte de vraies données.
- Le relais des alertes de l'atelier en service (question 24, [phase-5.md](phase-5.md), 5.12) : `GET /admin/atelier/base` dit `"relais": {"actif": true, …}`, et l'e-mail d'essai (`POST /admin/atelier/relais/essai`) est arrivé.
- L'adresse de l'atelier est la directe (sans « -pooler »), comme pour une cellule (déroulé 11, étape 1).
- **Aucun déploiement pendant un service de l'atelier** (la copie, la vérification, le retour arrière, une restauration) : un déploiement qui change l'image remplace le conteneur (R45), et le service échoue, sans perte, l'atelier restant gelé. Ou la question 20 tranchée avant.

### 1. Préparer

La branche Neon de l'instant, sans expiration, sur l'accord de Julien : `avant-cloudflare-atelier` (console de Neon, comme au déroulé 11). L'état et les versions :

```bash
porte "$PORTE/admin/atelier/base"
```

### 2. Geler, puis retirer le droit d'écriture

```bash
porte -X POST -H "content-type: application/json" -d '{"raison":"migration de l atelier vers l option B"}' "$PORTE/admin/atelier/base/geler"
```

Puis Julien, depuis la racine du dépôt principal :

```bash
.venv/bin/python -I scripts/droits_neon.py .env.local megga_atelier megga retirer
```

La réponse doit dire `"fait": true`, `"lecture_seule": true` et `"autres_sessions": 0`.

### 3. Migrer, et suivre

```bash
porte -X POST "$PORTE/admin/atelier/base/migrer"
```

```bash
printf '%s' "$ADMIN" | .venv/bin/python -I scripts/suivre_migration.py "$PORTE" atelier <id de la migration> docs/base-cloudflare/mesures/migration-atelier-<date>.json
```

« atelier » désigne l'atelier (un identifiant réservé : aucun client ne s'appelle ainsi). La copie crée les tables de l'atelier avant l'import, d'après l'export (ADR-020) ; une table d'un autre schéma pleine chez Neon fait refuser la copie, comme pour une cellule. **En échec** : comme au déroulé 11 (`droits_neon.py … megga_atelier megga rendre`, acquitter, dégeler) ; l'atelier repart sur Neon et Stripe relivre ce qu'il a reçu en 503.

### 4. Basculer, dégeler, vérifier

La bascule est faite par l'objet ; l'atelier reste gelé. Lire le compte rendu (aucun écart, des lignes comparées), puis :

```bash
porte -X POST "$PORTE/admin/atelier/base/degeler"
```

Vérifier :
- `GET /admin/atelier/base` : `recopie.active: true`, le témoin qui avance, `amorce.protocoles` qui contient 3 ;
- le rattrapage, au premier démarrage sur l'option B (le dégel démarre l'atelier par l'export de la surveillance, ou la première requête) :

```bash
porte "$PORTE/atelier/stripe/rattrapage"
```

`"rattrape": true`, et `traites` : les événements que le gel a fait manquer, traités avant l'ouverture de la route (ADR-019) ;
- dans le tableau de bord de Stripe (Julien) : les livraisons en 503 pendant le gel passent en 200 à leur relance (déjà traitées par le rattrapage, elles ne sont pas retraitées) ;
- les abonnements et le pilotage : `porte "$PORTE/atelier/abonnements"` et `porte "$PORTE/atelier/installations"` (le dernier relevé de chaque installation de nouveau récent).

### 5. Surveiller 24 heures

Comme au déroulé 11 : `GET /admin/atelier/base`, champ `surveillance` ; un export juste après le dégel, puis chaque heure ; ensuite l'export de chaque nuit (`exports`). L'atelier dort entre deux requêtes : son alarme ne le réveille que pour un export dû. Les règles d'alerte ne lisent que les clients : **les alertes de la base de l'atelier passent par son relais** (question 24, [phase-5.md](phase-5.md), 5.12), un e-mail à MEGGA par genre, puis à sa levée, et l'alerte `injoignable` après 15 minutes sans réponse au déclencheur. Le relais ne voit pas ce que l'atelier ne mesure pas (ni l'écart de recopie, ni la taille, ni le disque : R53). Pendant les 24 heures, lire aussi soi-même `GET /admin/atelier/base` (champs `alertes`, `surveillance` et `relais`) à chaque heure, avec `porte "$PORTE/atelier/stripe/rattrapage"`.

### 6. Le retour arrière

1. Geler (étape 2) ; 2. Julien rend le droit d'écriture : `droits_neon.py .env.local megga_atelier megga rendre` ; 3. `porte -X POST "$PORTE/admin/atelier/base/revenir"`, suivi par `suivre_migration.py … atelier <id> …` ; 4. sans écart, lire les alertes en cours, puis dégeler : l'atelier repart sur Neon. Le registre des événements de Stripe revient avec la base : un événement traité sur l'option B, relivré ensuite, n'est pas retraité ; le rattrapage du démarrage sur Neon reprend du dernier traité.

## 13. Migrer la console de Neon vers l'option B, et le retour arrière

> **Retiré le 14.12.2026.** Neon est retiré du code (plan, 6.6) : les routes `migrer` et `revenir`, le service `migration` et ses outils n'existent plus, et le retour vers Neon non plus. Ce déroulé reste pour l'histoire de la bascule ; il ne se joue plus.

Plan : [phase-6.md](phase-6.md), sections 4, 6, 8 et 9 ; les comptes rendus de la phase 6, surtout [phase-6-lot-7.md](phase-6-lot-7.md) (le banc, les décisions de Julien) et [phase-6-lot-8.md](phase-6-lot-8.md) (ce déroulé, ses essais). Le même protocole que les déroulés 11 et 12 (ADR-017, ADR-018), avec les outils de la console : son propre Worker (`megga-console`), son propre jeton d'administration, l'outil de la migration en Node (`console/migration`) et `scripts/droits_neon_console.py`. La console a son registre d'effacements (D6), rempli par la suppression d'un compte ; ni l'effacement d'une personne par la porte, ni l'exercice.

**Qui fait quoi.**

| Qui | Quoi |
|---|---|
| Julien seul | l'ordre écrit de lancer ; le créneau ; l'annonce à l'équipe ; `ADMIN_TOKEN` posé ; l'adresse Neon rangée dans l'objet (D9) ; la branche Neon de l'instant ; le droit d'écriture retiré, puis rendu pour un retour (avec le retour arrière lui-même, les seules écritures chez Neon) ; tout déploiement (« Fusionne et déploie ») ; le compte d'essai de M3, créé puis supprimé |
| Claude, sur l'ordre écrit de Julien | les routes d'administration (l'état, le gel, la migration, le dégel ; le retour arrière pendant les 24 heures, couvert par l'accord de bascule), le journal de pilotage, les vérifications, la surveillance, le compte rendu |

Les commandes emploient l'adresse et le jeton **de la console** (`ADMIN_TOKEN` du Worker `megga-console`), jamais ceux de la porte. Dans chaque terminal neuf, une fois le jeton rangé dans le trousseau (préalable 2) :

```bash
CONSOLE=https://console.megga.ai
```

```bash
ADMINC=$(security find-generic-password -a megga-console -s megga-console-admin -w)
```

```bash
console() { curl -s -K <(printf 'header = "authorization: Bearer %s"\n' "$ADMINC") "$@"; }
```

À la fin : `unset ADMINC`. Après un déploiement ou une pose de secret, une action peut répondre 409 (« l'objet n'a pas encore le code de ce déploiement ») jusqu'à 5 minutes : un objet actif garde son ancien code jusqu'à 300 s (le défaut de Cloudflare depuis le 30.10.2026 ; [phase-6-lot-8.md](phase-6-lot-8.md), section 3.1), et une requête peut aussi être servie un moment par un Worker plus ancien que l'objet. Réessayer. `GET …/base` ne fait pas ce contrôle : il répond toujours, avec la version de l'objet (`versions.porte`).

**Ce que le gel coupe.** `console.megga.ai` et `app.megga.ai` répondent la page d'attente (503, elle se recharge seule), pour tout le monde : l'équipe, les clients dans leur espace, les titulaires de clones. La porte du clone ne peut plus ouvrir de session (un titulaire ne se connecte pas, ne lie pas Gmail) ; un retour de Google ou de Microsoft pendant le gel est perdu, la personne recommence ; une notification d'Apple reçoit 503 (Apple n'est pas branché, R70). L'atelier et les agents des clients ne sont pas touchés. Les sessions ouvertes survivent à la bascule : elles sont copiées.

**Combien de temps.** Au banc (M6, 54 à 68 lignes) : le gel et l'arrêt du conteneur, environ 1 s ; 30 s d'attente ; la migration, 66 à 81 s jusqu'à la bascule ; la console servie 11 à 12 s après le dégel. La base de production : 9,04 Mo, 44 lignes estimées par les statistiques de Postgres (D4, 30.11.2026). Compter 5 minutes de coupure, en annoncer 15.

### Préalables, une fois (les jours d'avant)

1. **L'image en service, et aucune image qui change les tables jusqu'à la fin du retour possible.** La migration copie les tables de la liste de l'image (`console/migration/liste.ts`) ; le retour arrière refuse un Neon dont le schéma diffère de cette liste (« le schéma de Neon diffère de la liste »). Une image qui ajoute une table après la bascule rendrait donc le retour impossible sans écrire le schéma chez Neon. Le 01.12.2026, la production tourne sur `69f46ce` (27 tables) et `main` en a 28 (`admin_clone_remboursement`, le paiement, PR 319). **Décidé par Julien le 01.12.2026 : `main` est déployé d'abord**, dans son propre créneau, au moins un jour avant la bascule ; la console, encore sur Neon, crée la table neuve chez Neon à la première requête qui touche la base ([phase-6-lot-8.md](phase-6-lot-8.md), section 6, point 1). Ensuite, aucune image de la console qui change les tables ne part jusqu'à la fin du retour possible.

**L'image en service** ne se lit ni dans `/api/sante` ni dans `versions.etiquette` : les deux donnent l'étiquette du Worker au dernier démarrage du conteneur, qu'un « garder » ou une pose de secret changent sans changer l'image. Elle se lit ainsi : le dernier « remplacer » réussi du flux (son commit), puis la version de l'application de conteneurs `megga-console-consoleconteneur` (elle change à chaque « remplacer ») et celle de l'instance en marche, qui doivent être égales :

```bash
gh run list --workflow deployer-console.yml --limit 5
```

```bash
cd console/hebergement && npx wrangler containers list
```

```bash
npx wrangler containers info <identifiant de megga-console-consoleconteneur>
```

```bash
npx wrangler containers instances <identifiant de megga-console-consoleconteneur>
```

La version de l'application se lit dans `info`, pas dans `list` : la liste a rendu une version périmée (le 01.12.2026 à 23 h 37 UTC, 49 dans la liste, 50 dans `info`, sept minutes après un « remplacer »). Le 01.12.2026 à 23 h 38 UTC : l'application en version 50 (le « remplacer » de `baed9a2`), l'instance `running` en version 50. Si `main` est déployé d'abord : la table neuve n'est créée chez Neon qu'à la première requête qui touche la base (`pret()`, pas `/api/sante`) ; une connexion à la console la fait (préalables 3 et 6). Sans elle, la copie refuserait (« le schéma de Neon diffère de la liste »), sans dommage.

2. **`ADMIN_TOKEN` posé** (absent du Worker `megga-console` le 01.12.2026, `npx wrangler secret list --name megga-console`). Julien, sur son Mac. Un jeton tiré au hasard, copié sans s'afficher :

```bash
openssl rand -hex 32 | tr -d '\n' | pbcopy
```

Le ranger dans le trousseau (le coller deux fois à la demande, masqué ; `-U` remplace une entrée qui existe déjà), puis vider le presse-papiers tout de suite :

```bash
security add-generic-password -U -a megga-console -s megga-console-admin -w
```

```bash
pbcopy </dev/null
```

Le poser sur le Worker, depuis `console/hebergement`, repris du trousseau par l'environnement de cette seule commande (répondre « o » pour `ADMIN_TOKEN`, et laisser vides les autres : les secrets déjà posés restent) :

```bash
ADMIN_TOKEN=$(security find-generic-password -a megga-console -s megga-console-admin -w) ./secrets.sh
```

Puis définir `CONSOLE`, `ADMINC` et `console()` (ci-dessus), et vérifier : `console "$CONSOLE/admin/console/base"` répond 200, avec `gel: null` et `recopie.active: false` (un 401 juste après : la requête est tombée sur la version d'avant le jeton, réessayer). `wrangler secret put` crée une version du Worker **sans étiquette** : `versions.etiquette` devient `null`, et `/api/sante` rendra « inconnue » après le prochain démarrage. C'est attendu ; l'image se lit comme au préalable 1. Le conteneur ne reçoit le jeton interne qu'à son prochain démarrage : celui du préalable 3.

3. **L'adresse Neon dans l'objet (D9)**, Julien, depuis la racine du dépôt principal (l'adresse directe, sans « -pooler », tapée en masqué). `migrer` la refuse sans elle (« aucune base Neon pour cette cellule »). Un 409 juste après le préalable 2 : attendre quelques minutes et retaper l'adresse.

```bash
scripts/secrets_console.sh
```

La console redémarre en douceur à la prochaine alarme pour la prendre (au banc, un redémarrage sert en 7 à 15 s) : elle repart avec l'adresse rangée et le jeton interne, dont l'arrêt doux du gel a besoin. Vérifier dans `GET …/base` : au journal (`audit`), « secrets : rangés : DATABASE_URL » ; `conteneur: true` ; aucune alerte ; puis `curl -s "$CONSOLE/api/sante"` à 200. **Puis vérifier l'adresse elle-même** : rien de ce qui précède ne lit la base (`/api/sante` ne la touche pas), et une adresse fausse mais bien formée (une autre branche du projet `megga-console`, comme `m6-banc`) passerait. Julien se connecte à `console.megga.ai` et ouvre une page de l'administration qui lit la base (l'équipe, les comptes) : il doit y voir les vraies données. Si le mot de passe de Neon change plus tard, l'adresse se repose de même (après la bascule, `scripts/secrets_console.sh --retour`).

4. **L'outil des droits, en lecture** (Julien, depuis la racine du dépôt principal ; rien ne change) :

```bash
.venv/bin/python -I scripts/droits_neon_console.py lire
```

Attendu : `"console_conforme": true`, `"lecture_seule": false`. `autres_sessions` compte la console qui tourne : normal avant le gel.

5. **La clé privée des sauvegardes** : ses deux exemplaires hors ligne (déroulé 2). Les exports de la console sont chiffrés pour la même clé publique que ceux des cellules.

6. **Le compte d'essai de M3** (Julien, avant le gel) : un compte de clone sur `app.megga.ai`, à une adresse qu'il lit, son clone créé. Il sera supprimé juste après le dégel (étape 6).

7. **Le créneau** : aux heures creuses, jamais un vendredi, Julien joignable l'heure qui suit ; aucun déploiement de la console ni de la porte pendant le gel et les 24 heures de surveillance (R45, et le préalable 1).

### 1. Annoncer

Julien prévient l'équipe la veille, puis 15 minutes avant. Un texte proposé, à reprendre à sa façon :

> Le <jour> à <heure> (heure de Genève), la console et app.megga.ai seront indisponibles une quinzaine de minutes : leur base déménage chez Cloudflare. Pendant ce temps, une page d'attente s'affiche, et les titulaires ne peuvent pas se connecter à leur clone. Les sessions ouvertes restent ouvertes. Je vous écris quand c'est fini.

### 2. La branche de l'instant, puis l'état

Julien : console de Neon, projet `megga-console`, « Branches », « Create branch », nommée `avant-cloudflare-console`, sans « Expiration ». Elle se garde jusqu'à la phase 7. Puis :

```bash
console "$CONSOLE/admin/console/base"
```

Attendu : `gel: null`, `recopie.active: false`, `conteneur: true`, `alertes: []`, et `versions.porte` la version du Worker en service (`npx wrangler deployments status --name megga-console`). `versions.etiquette` est `null` depuis le préalable 2 : c'est attendu. L'image : celle du préalable 1. Sinon, on s'arrête.

### 3. Geler, puis retirer le droit d'écriture

```bash
console -X POST -H "content-type: application/json" -d '{"raison":"migration de la console vers l option B"}' "$CONSOLE/admin/console/base/geler"
```

La réponse doit porter `"gel":{…}` et `"arret":{…,"doux":true,…}` ; un 409, réessayer (voir plus haut). Attendre ensuite `conteneur: false` (l'arrêt doux : moins d'une seconde au banc), 3 minutes au plus, puis encore 30 secondes : au banc, un service demandé moins d'une seconde après l'arrêt n'a pas trouvé de place (« There is no container instance that can be provided to this Durable Object », lot 7, trouvaille 5).

```bash
for i in $(seq 1 90); do console "$CONSOLE/admin/console/base" | grep -q '"conteneur":false' && break; sleep 2; done; console "$CONSOLE/admin/console/base" | grep -q '"conteneur":false' && sleep 30 && echo "arrêté" || echo "le conteneur tourne encore : appeler Julien"
```

Julien, depuis la racine du dépôt principal (l'adresse tapée en masqué) :

```bash
.venv/bin/python -I scripts/droits_neon_console.py retirer
```

Attendu : `"fait": true`, `"lecture_seule": true`, `"autres_sessions": 0`. Sinon : `rendre`, dégeler (étape 5), et comprendre avant de recommencer.

### 4. Migrer, et suivre

```bash
console -X POST "$CONSOLE/admin/console/base/migrer"
```

La route rend l'identifiant de la migration (`id`). Le journal de pilotage suit `/admin/console/base` et écrit le compte rendu (le jeton par l'entrée standard) :

```bash
printf '%s' "$ADMINC" | .venv/bin/python -I scripts/suivre_migration.py "$CONSOLE" console <id> docs/base-cloudflare/mesures/migration-console-<date>.json
```

Il sort 0 quand la console est basculée, 1 en échec, 2 au délai.

**En échec** (avant la bascule) : rien n'a changé chez Neon, la console reste gelée sur Neon, avec l'alerte `recopie_migration`. Si la raison est « aucun compte rendu du service de migration » (le service n'a pas démarré : « no container instance » au journal de la plateforme) : lire `alertes`, acquitter (`…/base/acquitter` : l'alerte `recopie_migration` du premier essai ne se lève jamais seule), attendre une minute, puis relancer `migrer`, la console toujours gelée et Neon toujours en lecture seule ; relancer le journal de pilotage avec le nouvel `id`, et une autre sortie (`migration-console-<date>-2.json`). Sinon, Julien rend le droit d'écriture (`droits_neon_console.py rendre`), puis :

```bash
console -X POST "$CONSOLE/admin/console/base/acquitter"
```

```bash
console -X POST "$CONSOLE/admin/console/base/degeler"
```

La console repart sur Neon. Une analyse écrite avant de recommencer.

### 5. Lire le compte rendu, puis dégeler

Le compte rendu : `copie` et `verification` sans écart, `comparees` non nul, `lignes` de l'ordre de la base de production (44 estimées le 30.11.2026, D4). `tables` vaut toujours la longueur de la liste de l'image (27 sur `69f46ce`) : il ne prouve rien. Les microsecondes perdues (`tronquees`, comptées, pas un écart) ne sont pas dans le compte rendu : elles se lisent au journal du conteneur, sur la ligne `amorce_migration_copie`. La console est passée à l'option B et reste gelée. **Si le compte rendu surprend** (des lignes loin de l'attendu, `comparees` à 0) : ne pas dégeler, appeler Julien. Le retour arrière se fait alors depuis le gel, sur son ordre (étape 8, à partir du point 2). Sinon :

```bash
console -X POST "$CONSOLE/admin/console/base/degeler"
```

Vérifier dans `GET …/base` : `recopie.active: true`, `conteneur: true`, `amorce.protocoles` qui contient 3, aucune alerte, `surveillance.depuis` posé ; puis `curl -s "$CONSOLE/api/sante"` à 200. Au banc, 11 à 12 s après le dégel.

### 6. Les premiers gestes, dans l'ordre

1. **M3, la suppression du compte d'essai** (décision 4 du lot 7) : Julien supprime le compte d'essai du préalable 6 (« Supprimer mon compte », avec sa preuve). Lire `effacements` dans `GET …/base` juste avant : la purge des comptes pas finis, à chaque visite de `/connexion` ou de l'inscription d'un clone, inscrit aussi au registre, et le compte peut déjà avoir grandi depuis le dégel. Attendu : la page de fin (la route rend 204) ; `effacements` grandit d'un, avec une ligne `console_effacement` de plus au journal ; aucune alerte `recopie_effacements`. Jusque-là, une suppression peut effacer le clone à la porte et garder le compte (le risque accepté par Julien pour le temps de cet essai). Si elle rend une erreur : lire l'alerte, noter le compte, ne rien supprimer d'autre, et corriger l'interception avant tout.
2. **Un geste confirmé** : Julien se connecte à `console.megga.ai` avec sa double authentification, ouvre une page de l'administration, puis ferme une de ses autres sessions (« déconnecter cet appareil »). Dans `GET …/base`, `sli.confirmations`, le jour en cours : lire `n` juste avant le geste, puis après la veille suivante (4 minutes au plus) ; `n` a grandi d'un, à moins qu'un autre geste soit passé entre-temps.
3. **L'annonce** : Julien prévient l'équipe que c'est fini.
4. **La lecture des confirmations** : le journal du conteneur n'arrive pas chez Cloudflare (le jeu « Containers » d'Observability est resté vide 24 heures le 02.12.2026, le réglage allumé). Les confirmations se lisent donc dans `GET …/base`, champ `sli.confirmations` : la console compte chaque confirmation (son temps) et chaque confirmation ratée, la veille de l'objet relève ce compte toutes les 4 minutes et le cumule. `jours` donne chaque jour UTC (`n`, `p95_ms`, `max_ms`, `ratees`), `cumul` les additionne depuis `depuis` (14 jours au plus). Le 95e centile se lit à la borne haute de son seau, jamais au-delà du maximum ; une borne tombe juste sur 1000 ms. Les suppressions de compte se lisent dans `effacements`. Le relevé commence au premier démarrage de la console qui porte ce code. Un arrêt doux (le gel, une restauration, un retour arrière, un redémarrage) relève les confirmations juste avant d'arrêter la console. Un arrêt brutal (l'amorce qui arrête la console après la mort de Litestream, un déploiement de la console, la plateforme qui déplace le conteneur) perd ce qui s'est passé depuis la dernière veille, 4 minutes au plus. Chaque hausse des `ratees` d'un jour pose une alerte `recopie_confirmations` dans `alertes`, qui reste jusqu'à ce qu'une personne l'acquitte.

### 7. Surveiller 24 heures, puis 14 jours

`GET …/base`, champ `surveillance` : elle s'ouvre au dégel, dure 24 heures, avec les alertes notées depuis la bascule. Un export part juste après le dégel, puis chaque heure (champ `exports`). À chaque heure : `alertes`, `sli` (l'écart de recopie), `exports`, et `/api/sante`. Les lignes du conteneur (`amorce_litestream_mort`, `amorce_*`) ne sont pas lisibles chez Cloudflare aujourd'hui (étape 6, point 4) : une mort de Litestream se lit dans `GET …/base`. L'amorce arrête alors la console et la veille la relance (4 minutes au plus) : `amorce.quand` (le dernier démarrage annoncé par l'amorce) et `recopie.bail.depuis` avancent sans qu'aucun geste soit noté dans `audit` (la veille relance le conteneur avant de relever : `sli.ecart_recopie_s.rates` ne compte pas cet arrêt).

**Puis 14 jours** : chaque jour, `alertes`, `sli`, l'export de la nuit (`exports`), `sli.confirmations` (les `ratees` du jour : des gestes qui ont reçu 503), les redémarrages sans geste (`amorce.quand`, `recopie.bail.depuis`), puisque les lignes `amorce_*` et les erreurs du conteneur ne sont pas lisibles chez Cloudflare ; une connexion de Julien avec sa double authentification et une page de l'administration. Ils se ferment par le compte rendu de la phase 6 (14 jours sans incident ; connexion, double authentification et administration inchangées : plan, section 7) ; le retrait de Neon attend ensuite 30 jours (plan, 6.6).

**Le seuil de la décision 3** (une seconde au 95e centile pour la confirmation seule) : pendant les 14 jours qui suivent le déploiement du relevé, enregistrer l'état de la console, puis le lire avec l'outil, qui prend `sli.confirmations.cumul` (l'état entier reste hors du dépôt, qui est public) :

```bash
ETAT="$(mktemp -d)/etat-console.json"; console "$CONSOLE/admin/console/base" > "$ETAT"
```

```bash
.venv/bin/python -I scripts/seuil_confirmations.py "$ETAT"
```

Sous le seuil (sortie 0), D3 reste ; au-dessus (sortie 1), le chantier D1 s'ouvre (ADR-004). Sortie 2 : pas de conclusion (un état illisible, aucun relevé, ou moins de 20 mesures : les gestes de sécurité sont rares, continuer à mesurer pendant les 14 jours). Sortie 3 : sous le seuil, mais des confirmations ratées (un 503 rendu à la personne) : Julien décide de ce qu'elles valent. Sortie 4 : des confirmations ratées et aucune réussie, un signal à lire avant tout. Le compte `ratees` est un minimum : il vit dans le processus de la console, et celles d'avant un arrêt brutal, dont celui qui suit la mort de Litestream, sont perdues (étape 6, point 4). Le cumul est une fenêtre glissante de 14 jours : le relire avant que les premiers jours en sortent. Pour la bascule du 02.12.2026, les 24 heures n'ont pas été mesurées : le relevé n'existait pas encore, et le journal du conteneur n'arrive pas chez Cloudflare. Le seuil se lit donc sur le cumul pris depuis le déploiement du relevé. Ce qui entre dans `docs/base-cloudflare/mesures/` est la sortie de l'outil, jamais l'état entier. L'outil lit encore un export du journal, si les lignes du conteneur arrivent un jour chez Cloudflare.

**Un incident pendant les 24 heures** (une alerte de la base, une écriture de sécurité perdue, la console qui ne sert plus) : geler tout de suite, alerter Julien, faire le retour arrière (étape 8), puis une analyse écrite avant de reprendre.

### 8. Le retour arrière

Couvert par l'accord de bascule pendant les 24 heures de surveillance ; au-delà, sur l'ordre de Julien. Impossible si une image qui change les tables est partie depuis la bascule (préalable 1).

1. Geler (étape 3), attendre `conteneur: false` puis 30 secondes : l'arrêt doux fait la dernière recopie.
2. Julien rend le droit d'écriture : `.venv/bin/python -I scripts/droits_neon_console.py rendre` (`"fait": true`, `"lecture_seule": false`, et `"autres_sessions": 0` : `rendre` n'en ferme aucune, et le retour refuse une autre session du rôle ouverte sur Neon ; pour en fermer une, `retirer` puis `rendre`). Si le mot de passe de Neon a changé depuis la bascule : `scripts/secrets_console.sh --retour` d'abord.
3. Le retour :

```bash
console -X POST "$CONSOLE/admin/console/base/revenir"
```

Suivi par `suivre_migration.py "$CONSOLE" console <id> docs/base-cloudflare/mesures/retour-console-<date>.json` (l'`id` que la route a rendu ; une autre sortie que celle de l'aller). Le service restaure la lignée courante (vérifiée contre le témoin), rejoue le registre d'effacements, compare Neon à ce qu'il était à la copie (refus avant toute écriture, en nommant les tables changées), puis remplit Neon dans une seule transaction (`admin_journal.id` repart au-dessus du maximum), rejoue le registre chez Neon, et compare les empreintes et 100 lignes au hasard par table. Les écritures et les suppressions faites sous l'option B sont gardées. Au banc : 12,7 s.

4. Sans écart, la console repart sur Neon (l'adresse rangée remise au service normal). Lire les alertes, puis dégeler. **Un retour en échec** laisse la console gelée sur l'option B, sa lignée entière, avec l'alerte `recopie_migration`. Neon n'a rien reçu si l'échec vient d'avant l'écriture ou si la transaction a été annulée. Mais si l'écart vient de la relecture qui suit l'écriture, ou si le compte rendu s'est perdu après elle, Neon porte déjà la base de l'option B : un nouveau retour le reconnaît (ses empreintes, ou la marque posée sur la table `user`). Dans tous les cas, relancer après analyse, ou dégeler pour rester sur l'option B, est sûr.

### 9. Après la bascule : restaurer, les gestes de sécurité, les déploiements

- **Un R2 indisponible** fait refuser les gestes de sécurité (503 : la révocation, la double authentification posée ou retirée, une clé posée ou supprimée, le mot de passe, l'adresse e-mail, les rôles, les invitations, la suppression d'un compte) : la personne recommence plus tard. Les connexions, elles, continuent : elles ne sont pas confirmées.
- **La suppression d'un compte dépend du registre de l'objet** (`effacements.megga.internal`) : sans lui, elle est refusée (503) et l'alerte `recopie_effacements` le dit.
- **Une restauration** (déroulés 4 et 5, par `…/admin/console/base/restaurer` : `{"quand": …}` ou `{"export": …, "cle_donnees": …}`) ferme toutes les sessions, les jetons en cours de Better Auth et les codes par e-mail : tout le monde se reconnecte, l'équipe comprise. Elle ramène tout le reste à l'instant choisi, sauf les comptes supprimés (le registre les efface de nouveau) : **après une restauration, refaire les gestes de sécurité faits depuis l'instant choisi**. Les facteurs (une clé supprimée, la double authentification retirée ou reposée, des codes de secours renouvelés, un mot de passe changé), les membres, les rôles, les suspensions et les invitations reviennent comme à l'instant. Lire le journal de l'administration de ces jours-là pour les retrouver. L'annonce d'une restauration le dit à l'équipe.
- **Les déploiements de la console** ([phase-6-lot-8.md](phase-6-lot-8.md), section 3.1) : « garder » ne touche pas le conteneur ; « remplacer » le remplace, aux heures creuses et annoncé à l'équipe, jamais pendant un service de la base (une restauration) ; les 24 heures de surveillance de la bascule du 02.12.2026 sont passées, et sans retour vers Neon aucune autre ne s'ouvre. Si Julien garde le commit du flux de la PR 334 (décision 2 du lot 8), le flux passe `--durable-objects-code-update-mode immediate` (au banc, la coupure d'un « remplacer » est tombée d'environ 3 minutes à environ 11 s, déduits de l'état de l'objet sur un seul passage) et vérifie lui-même que la console rend la révision du déploiement et que l'instance en marche porte la version de l'application. Sinon, attendre que `/api/sante` rende l'étiquette du déploiement (jusqu'à 5 minutes, puis geler et dégeler si elle ne vient pas). Dans les deux cas, `GET …/base` ne doit porter aucune alerte.
- **« Geler, remplacer, dégeler »**, quand rien ne doit s'écrire pendant le remplacement : geler (étape 3, sans les 30 s), lancer le flux en « remplacer », attendre sa fin, puis dégeler ; le dégel répond 409 tant que l'objet et le Worker n'ont pas le code du déploiement : réessayer. Au banc, un dégel 17 s après la fin du déploiement a démarré la console, puis la plateforme l'a remplacée 75 s plus tard (un second redémarrage, sans doute le premier démarrage fait sur l'ancienne image) : attendre deux minutes après la fin du flux avant de dégeler, puis vérifier que l'instance en marche porte la version de l'application (`npx wrangler containers instances`, préalable 1). La coupure couvre tout le flux, construction de l'image comprise (de 1 min 49 à 2 min 25 entre le lancement du flux et l'image changée, quatre « remplacer » du 01.12.2026), plus 25 s environ ; au banc, avec une image déjà construite, 40 s.
