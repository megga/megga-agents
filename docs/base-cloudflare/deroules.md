# Déroulés de la base de MEGGA Agents chez Cloudflare (option B)

Écrits en phase 3, le 28.11.2026 ; repris après la troisième relecture, le même jour. Plan : [README.md](README.md) (5.9 à 5.12). Compte rendu : [phase-3.md](phase-3.md).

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

Sur l'accord de Julien, une fois, avant le déploiement qui les lie (sans eux, `wrangler deploy` échoue). Depuis `porte/`. Les quatre seaux de `porte/wrangler.jsonc` :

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

**Changer de clé** : tirer une paire neuve, mettre la nouvelle clé publique, déployer. Les exports anciens gardent l'identifiant de leur clé dans leur en-tête : garder l'ancienne clé privée jusqu'à l'expiration du dernier export qu'elle ouvre (12 mois et un jour pour un mensuel).

## 3. Le client des exercices

Sur l'accord de Julien (plan, 6.3) : une cellule de `megga-agents` sans aucune donnée réelle, née sur l'option B, avec un client fabriqué et sans numéro WhatsApp.

1. Inscrire le client dans l'annuaire par l'atelier, comme tout client, avec l'identifiant `exercices` et la zone `europe`, sans numéro WhatsApp (il sert par API). Ne poser aucun secret `DATABASE_URL` : la cellule n'a pas de base Neon.
2. Mettre `"CLIENT_EXERCICES": "exercices"` dans `porte/wrangler.jsonc` (une PR, puis un déploiement) : la route des exercices (déroulé 10) ne sert que ce client ; vide, elle refuse tout.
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
3. Plan d'action, à décider avec Julien : une rétention chaude plus courte (les tours et le fil au-delà de 180 jours, plan 5.9, pas encore construite), ou une instance `standard-1` (8 Go) pour cette classe de conteneurs (un déploiement).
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

**D'une bascule depuis Neon** (plan, 6.2, étape 8 ; outillé en phase 4) : geler ; rendre le droit d'écriture au rôle Neon (Julien) ; prendre le dernier état (un export à la demande, `POST …/base/exporter`, ou la base locale) ; l'importer dans Neon dans des tables vidées (`stockage.importer`, ADR-010) ; rejouer le registre d'effacements sur Neon (le service `migration` de la phase 4 le lit par la réserve) ; comparer les empreintes ; remettre l'adresse Neon ; relancer. L'accord de Julien pour une bascule vaut accord pour ce retour pendant les 24 heures de surveillance.

## 10. Les exercices

Chaque mois, sur le client des exercices, une restauration à un instant donné, une restauration depuis un export et une panne brutale sous écriture, chronométrées, plus une bascule de lignée interrompue une fois par trimestre. Les mêmes que sur le banc (`banc/scenario_phase3.py`, qui en donne les étapes et les vérifications), par les routes de `megga-agents` : les messages par `POST /api/exercices/messages` ; les messages gardés, lus par `GET /admin/clients/exercices/suivi/conversations/api:<logiciel>:<personne>` (une cellule sans donnée réelle) ; les restaurations et les exports par les déroulés 4 et 5 ; et deux exercices par la route réservée au client des exercices (`CLIENT_EXERCICES`) :

```bash
porte -X POST -H "content-type: application/json" -d '{"action":"panne"}' "$PORTE/admin/clients/exercices/base/exercice"
```

`panne` : une machine qui s'éteint (`destroy()`, sans arrêt doux ni dernière recopie), pendant que deux écrivains envoient des messages, chacun quelques-uns par seconde et en changeant de personne avant 20 messages ; on compte ensuite les messages acquittés et ceux que la base a gardés. `perdre_rapport` : le prochain compte rendu du service « restauration » est perdu (la bascule interrompue) ; lancer ensuite une restauration : elle doit échouer sans bascule, la cellule gelée sur sa lignée entière, puis une restauration rejouée doit réussir.

Les durées entrent dans `docs/base-cloudflare/mesures/`, et la dernière se lit dans `GET …/base` (`restaurations`). Une sauvegarde jamais restaurée ne compte pas.
