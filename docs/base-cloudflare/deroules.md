# Déroulés de la base de MEGGA Agents chez Cloudflare (option B)

Écrits en phase 3, le 28.11.2026 ; repris après la troisième relecture, le même jour ; la migration depuis Neon ajoutée en phase 4 (déroulé 11). Dans `main` et déployés depuis le 29.11.2026 ([phase-4.md](phase-4.md), 5.12). Plan : [README.md](README.md) (5.9 à 5.12). Compte rendu : [phase-3.md](phase-3.md).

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

**Avant toute action sur une cellule** : lire son état et vérifier les versions. Après un déploiement, un objet garde un moment l'ancien code ; la route répond alors 409, il suffit de réessayer une à deux minutes plus tard.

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
2. Le noyau l'efface de toutes les tables, en une transaction (ses lignes, ses sessions et sa mémoire chez Agno ; les règles apprises « pour » elle, par l'un de ses noms ; son numéro vidé dans la ligne d'un autre), après la fin d'un tour en cours pour elle, puis attend la recopie confirmée dans R2 ; il repasse une minute plus tard.
3. Réponse : `inscrite`, `faite`, `lignes` (un compte), `confirme`. Une cellule gelée répond `faite: false`. Une cellule injoignable répond 409 avec l'erreur ; la personne est déjà au registre. Sous l'option B, le registre est rejoué au prochain démarrage ; sur Neon, redemander l'effacement une fois la cellule revenue.

Le registre est rejoué après toute restauration (au démarrage, à un instant donné, depuis un export), daté : seules les lignes d'avant la demande (plus 5 minutes) sont effacées ; une personne qui revient plus tard garde ce qu'elle écrit depuis. Il est aussi joint à chaque export, sa clé scellée pour la clé publique. **La perte de l'objet d'une cellule** (et de son registre) n'a pas encore de déroulé conforme : le registre joint à l'export ne se lit qu'en ouvrant l'export hors de son conteneur, ce que la règle interdit pour un vrai propriétaire (question 13 du plan).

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

**D'une bascule depuis Neon** (plan, 6.2, étape 8) : le déroulé 11, étape 8. L'accord de Julien pour une bascule vaut accord pour ce retour pendant les 24 heures de surveillance ; au-delà, sur son ordre.

## 10. Les exercices

Chaque mois, sur le client des exercices, une restauration à un instant donné, une restauration depuis un export et une panne brutale sous écriture, chronométrées, plus une bascule de lignée interrompue une fois par trimestre. Les mêmes que sur le banc (`banc/scenario_phase3.py`, qui en donne les étapes et les vérifications), par les routes de `megga-agents` : les messages par `POST /api/exercices/messages` ; les messages gardés, lus par `GET /admin/clients/exercices/suivi/conversations/api:<logiciel>:<personne>` (une cellule sans donnée réelle) ; les restaurations et les exports par les déroulés 4 et 5 ; et deux exercices par la route réservée au client des exercices (`CLIENT_EXERCICES`) :

```bash
porte -X POST -H "content-type: application/json" -d '{"action":"panne"}' "$PORTE/admin/clients/exercices/base/exercice"
```

`panne` : une machine qui s'éteint (`destroy()`, sans arrêt doux ni dernière recopie), pendant que deux écrivains envoient des messages, chacun quelques-uns par seconde et en changeant de personne avant 20 messages ; on compte ensuite les messages acquittés et ceux que la base a gardés. `perdre_rapport` : le prochain compte rendu du service « restauration » est perdu (la bascule interrompue) ; lancer ensuite une restauration : elle doit échouer sans bascule, la cellule gelée sur sa lignée entière, puis une restauration rejouée doit réussir.

Les durées entrent dans `docs/base-cloudflare/mesures/`, et la dernière se lit dans `GET …/base` (`restaurations`). Une sauvegarde jamais restaurée ne compte pas.

## 11. Migrer une cellule de Neon vers l'option B, et le retour arrière

Plan, 6.2 et 6.3 ; [phase-4.md](phase-4.md) ; ADR-017. Une seule bascule par jour, jamais un vendredi. Le canari d'abord (ci-dessous), puis `megga-estates`, puis Four Seasons Properties, seulement après sa répétition et sur l'accord de Julien. Chaque étape entre au journal de la cellule (`audit`) ; le journal de pilotage du client (ci-dessous, étape 3) est son compte rendu de réconciliation, rangé dans `docs/base-cloudflare/mesures/`.

**Ce qui est fait ou ordonné par Julien seul** : la branche Neon de l'instant, le retrait et le retour du droit d'écriture du rôle Neon du client (les seules écritures chez Neon en production, avec le retour arrière), et pour Four Seasons Properties toute action qui le touche (annoncée d'abord, faite sur son accord).

**Préalables, une fois** : avant le déploiement, vérifier qu'aucune cellule ne partage sa base Neon avec une autre (un client renommé, une base copiée pour un essai) : le premier démarrage sur la nouvelle image pose le propriétaire dans la base, et le noyau refuse de démarrer sur la base d'un autre (phase-4.md, 5.7, où est écrite la vérification du 29.11.2026 ; à refaire si l'annuaire change avant le déploiement). Puis les phases 1 à 4 déployées (« Fusionne et déploie » : fait le 29.11.2026, phase-4.md, 5.12), les seaux et leurs verrous posés (le 29.11.2026), la clé des sauvegardes, le client des exercices et ses exercices réussis (phase-3.md, 6). Avant la première cellule qui porte de vraies données : les deux exemplaires hors ligne de la clé privée des sauvegardes (question 7 du plan). La nouvelle image servie : une amorce qui ne sait pas servir la migration (une image d'avant, servie un moment après un déploiement) est refusée tout de suite, la migration en échec sans rien toucher ; une image sans amorce est arrêtée après 6 minutes.

### 1. Préparer

- La branche Neon de l'instant, sans date d'expiration, sur l'accord de Julien (console de Neon, projet `calm-king-39242423` : « Branches », « Create branch », nommée `avant-cloudflare-<client>`, « Auto-delete » sur « Never » : la console propose « After 1 day » par défaut, vu le 30.11.2026). Avant de geler, la retrouver dans la liste des branches, et « Expires : Never » dans sa page. Elle se garde jusqu'au retrait de Neon (plan, 6.6).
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

Plan, 6.4 ; [phase-5.md](phase-5.md) ; ADR-019 et ADR-020. Joué en production le 30.11.2026 : 104,3 s de gel en tout, aucun écart ([phase-5.md](phase-5.md), 5.16). Le même déroulé que pour une cellule (déroulé 11), avec les mêmes outils. Sa base Neon est `megga_atelier`, et son propriétaire est « megga » (le nom de son objet). Les routes sont `/admin/atelier/base/…` au lieu de `/admin/clients/<id>/base/…`. Ni l'effacement d'une personne (l'atelier n'en garde aucune), ni l'exercice (le client des exercices seul).

**Ce que le gel de l'atelier arrête** : la porte répond 503 (avec `Retry-After`) aux événements de Stripe, qui les relivre de lui-même (jusqu'à trois jours), aux relevés des pilotes des installations hors Cloudflare, qui réessaient à la minute suivante, et à l'API de l'atelier : la console de MEGGA et l'espace des clients (abonnements, paiements, mises en service). Le déclencheur de la porte (toutes les 5 minutes) reçoit aussi 503 : jusqu'au dégel, aucune alerte de client n'est évaluée et aucune recharge n'est prélevée (les clients, eux, servent normalement). Un gel de plus de 15 minutes fait partir l'e-mail « Atelier : plus de réponse » du relais des alertes (question 24), puis « Atelier : de nouveau joignable » après le dégel. Prévenir l'équipe ; choisir un moment sans mise en service prévue. Sur le banc, le gel a duré 58,6 s en tout pour une base de quelques lignes ([phase-5.md](phase-5.md), 5.13) ; la vraie base y ajoute le temps de sa copie.

**Préalables** :
- La phase 5 déployée (« Fusionne et déploie »), et l'atelier démarré sur la nouvelle image : `GET /admin/atelier/base`, `versions.porte` celui du déploiement. Ce premier démarrage, encore sur Neon, pose le propriétaire « megga » dans `megga_atelier`, la table `megga_stripe_evenements`, la colonne `a_prevenir` de `megga_parrainages` et le repère du rattrapage ([phase-5.md](phase-5.md), 6). L'outil des droits le vérifie, en lecture (rien ne change) : `.venv/bin/python -I scripts/droits_neon.py .env.local megga_atelier megga lire` doit dire `"proprietaire_conforme": true`, `"lecture_seule": false` et `"recharges_en_double": 0`. Sinon, une facture de recharge est comptée deux fois chez Neon (une base créée avant l'index unique des références, [phase-2.md](phase-2.md), constat 12) : la base de l'option B a cet index, et l'import la refuserait pendant le gel (« megga_recharges : une ligne refusée par une contrainte de la base cible »). Ne pas geler : décider d'abord avec Julien de la ligne à garder.
- **Au moins trois jours depuis ce premier démarrage** (R47) : le rattrapage ne relit jamais un événement créé avant lui, et Stripe relivre un événement pendant trois jours au plus. Ce premier démarrage a eu lieu le 30.11.2026 vers 10 h 05 UTC : pas avant le 03.12.2026 à 11 h 05 UTC (trois jours et une heure, la marge du code). Levé le 30.11.2026 par Julien, sur un contrôle chez Stripe : la liste des événements filtrée par `delivery_success=false` est vide, donc aucune relance d'avant le repère n'est possible ([phase-5.md](phase-5.md), 5.15).
- Le rattrapage marche déjà sur Neon : `porte "$PORTE/atelier/stripe/rattrapage"` doit dire `"rattrape": true` (ou `"erreur"` avec la raison ; une clé sans droit sur les événements le dit, R49). La clé restreinte de l'atelier doit avoir le droit de lire les événements (« Events », en lecture) : le 30.11.2026, elle ne l'avait pas (403). Le rattrapage ne se refait qu'au démarrage : après un changement de la clé, relancer l'atelier (un gel, puis un dégel), puis relire. Fait le 30.11.2026 : le droit ajouté, l'atelier relancé, `"rattrape": true` ([phase-5.md](phase-5.md), 5.14).
- Les deux exemplaires hors ligne de la clé privée des sauvegardes (déroulé 2, question 7 du plan) : l'atelier est la première cellule de production qui porte de vraies données. Rangés, selon Julien, le 30.11.2026 ([phase-5.md](phase-5.md), 5.15).
- Le relais des alertes de l'atelier en service (question 24, [phase-5.md](phase-5.md), 5.12) : `GET /admin/atelier/base` dit `"relais": {"actif": true, …}`, et l'e-mail d'essai (`POST /admin/atelier/relais/essai`) est arrivé. Fait le 30.11.2026 ([phase-5.md](phase-5.md), 5.15).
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
- les abonnements et le pilotage : `porte "$PORTE/atelier/abonnements"` et `porte "$PORTE/atelier/installations"` (le dernier relevé de chaque installation de nouveau récent) ;
- le déclencheur : sa passe pendant le gel a reçu 503, ce que dit `relais.declencheur` (`echec_depuis`) ; la passe suivante, réussie, le lève (statut 200). Vu le 30.11.2026.

### 5. Surveiller 24 heures

Comme au déroulé 11 : `GET /admin/atelier/base`, champ `surveillance` ; un export juste après le dégel, puis chaque heure ; ensuite l'export de chaque nuit (`exports`). L'atelier dort entre deux requêtes : son alarme ne le réveille que pour un export dû. Les règles d'alerte ne lisent que les clients : **les alertes de la base de l'atelier passent par son relais** (question 24, [phase-5.md](phase-5.md), 5.12), un e-mail à MEGGA par genre, puis à sa levée, et l'alerte `injoignable` après 15 minutes sans réponse au déclencheur. Le relais ne voit pas ce que l'atelier ne mesure pas (ni l'écart de recopie, ni la taille, ni le disque : R53). Pendant les 24 heures, lire aussi soi-même `GET /admin/atelier/base` (champs `alertes`, `surveillance` et `relais`) à chaque heure, avec `porte "$PORTE/atelier/stripe/rattrapage"`.

### 6. Le retour arrière

1. Geler (étape 2) ; 2. Julien rend le droit d'écriture : `droits_neon.py .env.local megga_atelier megga rendre` ; 3. `porte -X POST "$PORTE/admin/atelier/base/revenir"`, suivi par `suivre_migration.py … atelier <id> …` ; 4. sans écart, lire les alertes en cours, puis dégeler : l'atelier repart sur Neon. Le registre des événements de Stripe revient avec la base : un événement traité sur l'option B, relivré ensuite, n'est pas retraité ; le rattrapage du démarrage sur Neon reprend du dernier traité.
