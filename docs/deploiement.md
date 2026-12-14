# Premier déploiement : l'agent d'essai

But : l'agent `clients/essai-megga.yaml` répond sur WhatsApp, au numéro de l'app « Alix MEGGA », en zone Europe. Alix FSP, son numéro (+1 650-710-7070) et le routeur `megga-whatsapp` ne changent pas : autre app, autre webhook.

Aucun secret ne passe par Claude ni par le dépôt : chacun se saisit en masqué.

## Avant (Julien, une seule fois)

1. **Meta** : le numéro de l'essai est le +41 22 567 04 07 (Telnyx). Le 15.11.2026, il a été ajouté sur un compte WhatsApp « MEGGA » à part, dans le portefeuille MEGGA, puis vérifié par appel (renvoyé chez Telnyx vers le mobile de Julien) et inscrit. Reste :
   - fait : l'app « Alix MEGGA » (4746973982197378, portefeuille MEGGA, usage WhatsApp) est créée, et le compte « MEGGA » lui envoie ses événements. Alix FSP n'a pas bougé : son app garde son webhook et ses comptes ;
   - publier l'app (elle est en développement) ;
   - garder sa clé secrète (Paramètres, De base) ;
   - créer un jeton d'utilisateur système (MEGGA Agents) ; il doit avoir l'app, le compte WhatsApp ET le compte de messagerie « MEGGA » en accès total, sinon Meta ne transmet rien à l'agent (constaté le 15.11.2026) ;
   - ajouter un moyen de paiement au compte « MEGGA » (sans lui, les modèles Meta ne partent pas).
2. **Neon** : fait le 15.11.2026. Le projet `calm-king-39242423` (AWS Francfort, Postgres 18) est lié au dépôt par `neon init`. Ses adresses sont dans `.env.local`, jamais suivi par git ; connexion vérifiée sans les afficher.
3. **Cloudflare** :
   - vérifier que le compte est en Workers Paid (obligatoire pour les conteneurs) ;
   - créer un jeton d'API (Workers, Containers, D1, Durable Objects en écriture) ;
   - le poser dans les secrets GitHub du dépôt, sous `CLOUDFLARE_API_TOKEN`, avec `CLOUDFLARE_ACCOUNT_ID`.

## Sur « Fusionne et déploie »

4. **Claude** : créer l'annuaire et reporter son identifiant dans `porte/wrangler.jsonc` (petite PR) :
   ```bash
   cd porte && npx wrangler d1 create megga-agents-annuaire --jurisdiction eu
   ```
5. **Claude** : lancer le déploiement (Actions, « déployer », en écrivant « Fusionne et déploie »).
6. **Julien** : poser les secrets du Worker, saisie masquée :
   ```bash
   scripts/secrets_worker.sh
   ```
   Le jeton de vérification du webhook arrive dans le presse-papiers ; le jeton d'administration va dans le trousseau.
7. **Julien** : dans l'app Meta, Webhooks :
   - adresse : `https://megga-agents.<sous-domaine>.workers.dev/meta` ;
   - jeton : coller le presse-papiers ;
   - s'abonner au champ `messages`.
8. **Claude** : inscrire l'agent d'essai dans l'annuaire. Puis **Julien** : poser l'adresse de sa base Neon (saisie masquée) :
   ```bash
   .venv/bin/python scripts/inscrire_client.py clients/essai-megga.yaml
   ```
   ```bash
   scripts/secrets_client.sh essai-megga https://megga-agents.<sous-domaine>.workers.dev .env.local
   ```
   L'adresse est lue dans `.env.local` (celle sans le regroupeur de connexions de Neon, mieux adaptée à un conteneur qui garde ses connexions), sans s'afficher.
9. **Julien** : écrire au numéro, puis envoyer un vocal. Le premier message réveille le conteneur (quelques secondes).

**L'entrée par API sur `api.megga.ai` (lot 6.6)** : la porte la sert comme domaine personnalisé (`routes` de `porte/wrangler.jsonc`), et n'y sert que `/api/<client>/messages` (404 pour tout le reste) ; `workers.dev` reste l'adresse de secours, et celle de Meta, de l'administration, de l'atelier et du pilotage. Prérequis : la zone `megga.ai` gérée par le compte Cloudflare de MEGGA (sinon `wrangler deploy` échoue), sans enregistrement `api` (Cloudflare crée lui-même l'enregistrement et le certificat). Vérifié le 16.11.2026 : zone active sur MEGGA Inc., aucun enregistrement ni domaine `api.megga.ai`, d'autres Workers y ont déjà leur domaine (`care`, `gyneco`, `unmark`). Le déploiement depuis le Mac (connexion OAuth de wrangler, droit `workers_routes`) suffit ; le workflow « déployer » demanderait un `CLOUDFLARE_API_TOKEN` avec le droit Workers Routes sur la zone, et ce secret n'est pas encore posé dans GitHub.

Au déploiement qui suit le lot 6.6, l'annuaire passe à sa migration `0003` (un client sans numéro WhatsApp) par l'étape « L'annuaire est à jour » du workflow, avant la porte. La base de chaque client passe à la version 2 de nos tables (personne en 80 caractères) au réveil de son conteneur.

## Revenir en arrière

Dans l'app Meta, retirer l'adresse du webhook : plus rien n'arrive à la porte. Ou supprimer le Worker `megga-agents`. Alix FSP n'est pas concernée.

## Les versions de l'image (lot 6)

Une seule image, construite une fois par version, signée, la même partout : Cloudflare, la zone suisse, chez le client.

**La version** est celle de `pyproject.toml`. Chaque conteneur la montre sur `/sante`, avec le commit d'où vient l'image et la version de ses tables. Chez Cloudflare, le commit vient de l'étiquette du déploiement (`wrangler deploy --tag <commit>`) :

```json
{"ok": true, "version": "0.3.0", "revision": "<commit>", "config": 1, "schema": 2}
```

**Deux versions soutenues à la fois**, la dernière et la précédente. Les migrations de nos tables se jouent au démarrage (`stockage.migrer`) et restent additives : une image démarre aussi sur une base migrée par la version suivante, pour qu'un retour arrière soit toujours possible. Au-delà, elle refuse de démarrer.

### Une seule fois : la clé de signature (Julien)

```bash
scripts/cle_signature.sh
```

Le mot de passe de la clé se saisit en masqué. La clé privée et son mot de passe vont dans les secrets GitHub du dépôt, rien ne s'affiche ; seule la clé publique reste, dans `socle/cosign.pub`, à commiter. Il faut `cosign` et `gh` (`brew install cosign gh`). Faite le 16.11.2026 : le mot de passe, saisi en masqué, n'est rangé que dans les secrets GitHub, et seule la publication s'en sert. Ne pas relancer le script : une nouvelle paire rendrait les images déjà signées invérifiables. Elle part aussi dans l'image (`noyau/cosign.pub`) : le pilote d'une installation vérifie avec elle chaque image qu'on lui propose ; une image construite sans elle n'accepte aucune mise à jour.

### Une seule fois : la clé de pilotage (Julien)

Elle signe les ordres que l'atelier envoie aux installations hors Cloudflare (lot 6.3), distincte de la clé des licences :

```bash
.venv/bin/python scripts/pilotage.py cle
```

La clé privée va dans le trousseau, rien ne s'affiche ; la clé publique dans `noyau/pilotage.pub`, à commiter : elle part dans l'image. Puis, la porte déployée, la remettre à l'atelier (sans l'afficher ; il redémarre) :

```bash
.venv/bin/python scripts/pilotage.py poser https://megga-agents.api-963.workers.dev
```

`GET /atelier/installations` dit alors `"cle_pilotage": true`. Une installation se met en service avec la clé publique qu'elle remet (`python -m pilote cle`, chez le client) :

```bash
.venv/bin/python scripts/pilotage.py installation <id-du-client> https://megga-agents.api-963.workers.dev <clé publique>
```

### Publier une version

1. Changer la version dans `pyproject.toml` (une PR, comme le reste). Une version publiée ne se republie jamais.
2. GitHub, Actions, « publier », en écrivant « Publie » : l'image est construite une fois et publiée dans le registre privé de MEGGA (`ghcr.io/megga/megga-agents`, choisi par Julien le 15.11.2026) par son empreinte seule ; elle est essayée (elle démarre et dit sa version), signée, vérifiée avec la clé publique du dépôt, et alors seulement elle reçoit son numéro (`:<version>`), sur la même empreinte. Un échec en route ne laisse aucune version numérotée. Le résumé donne l'empreinte.
3. Pour la vérifier ailleurs (avant un déploiement, chez un client) :

   ```bash
   scripts/verifier_image.sh ghcr.io/megga/megga-agents@sha256:<empreinte>
   ```

4. Pour une installation hors Cloudflare : la proposer à son pilote, qui la vérifie et l'installe si le client l'a permis (`docs/installation-client.md`, « Les mises à jour de l'image ») :

   ```bash
   .venv/bin/python scripts/pilotage.py image <id-du-client> https://megga-agents.api-963.workers.dev <version> ghcr.io/megga/megga-agents@sha256:<empreinte>
   ```

   Jamais une version qui saute une migration : l'installation doit pouvoir revenir à l'image d'avant sur la même base.

Cloudflare ne tire pas depuis GitHub : `scripts/vers_cloudflare.sh <version>` vérifie la signature et copie la même image (même empreinte) dans son registre. Pour l'instant, `wrangler deploy` construit encore l'image depuis `socle/Dockerfile` ; le passage de Cloudflare à l'image publiée reste à faire.

### Déployer chez Cloudflare

Par le workflow « déployer », lancé à la main sur `main`, en écrivant « Fusionne et déploie ». Il demande aussi ce qu'il faut faire des conteneurs, chaque fois ; « à choisir » arrête le flux avant tout déploiement :
- **garder** : le Worker seul (`--containers-rollout=none`). L'image n'est pas construite, aucun conteneur n'est touché. Seulement si rien de ce que l'image contient n'a changé depuis le dernier déploiement de l'image (`fiche/`, `pyproject.toml`, `noyau/`, `packs/`, `atelier/`, `pilote/`, `socle/`), ni la configuration des conteneurs dans `porte/wrangler.jsonc`. Wrangler reprend la configuration des conteneurs de la version en service, et refuse, sans rien envoyer, si les versions en service n'ont pas la même. Essayé le 30.11.2026 (la correction de R46) : le Worker seul envoyé, aucun conteneur touché, aucune coupure.
- **remplacer** : l'image est construite et déployée. Elle diffère presque toujours de celle en service : la construction n'est pas reproductible d'une machine à l'autre (le même code a donné une empreinte en production et une autre sur le banc). Or nos applications de conteneurs ont la politique `default` : quand l'image ou le type d'instance change, la plateforme remplace elle-même chaque conteneur allumé, sans l'arrêt doux de la porte (par SIGTERM, selon la documentation), et chaque cellule est coupée une à deux minutes, parfois plus (R45 du plan de la base, [base-cloudflare/README.md](base-cloudflare/README.md) ; vu le 29.11.2026). Aux heures creuses, Four Seasons Properties prévenu avant. Les objets prennent le nouveau code tout de suite (`--durable-objects-code-update-mode immediate`, [base-cloudflare/code-des-objets.md](base-cloudflare/code-des-objets.md)), et chaque conteneur allumé est remplacé d'un coup (`--containers-rollout=immediate`), pas par paliers. Le flux relance l'erreur 100146 (« version du Worker introuvable »), trois essais au plus, et échoue si wrangler n'a pas modifié chacune des trois applications de conteneurs.

Depuis le Mac, les mêmes commandes, avec l'étiquette du commit :

```bash
cd porte && npx wrangler deploy --tag "$(git rev-parse --short=12 HEAD)" --containers-rollout=none
```

```bash
cd porte && npx wrangler deploy --tag "$(git rev-parse --short=12 HEAD)" --containers-rollout=immediate --durable-objects-code-update-mode immediate
```

La première garde les conteneurs, la seconde remplace l'image.

### Après un déploiement chez Cloudflare

Les applications de conteneurs se provisionnent quelques minutes après un `wrangler deploy` qui change l'image (un conteneur qui démarre pendant ce temps répond « aucune instance disponible »). Une fois le déploiement fini :

```bash
scripts/apres_deploiement.sh https://megga-agents.api-963.workers.dev
```

Le script attend que les applications soient prêtes, puis demande à la porte (`POST /admin/redemarrer`) de faire repartir chaque conteneur allumé : celui d'un client finit d'abord ses tours en cours ; celui de l'atelier, sa requête en cours (une mise en service va au bout). Après un déploiement du Worker seul (« garder »), ne pas le lancer : il couperait chaque cellule sans raison. Après un déploiement qui change l'image (« remplacer »), la plateforme remplace les conteneurs pendant son déploiement, d'un coup (`--containers-rollout=immediate`, R45) ; le script peut passer avant ou après ce remplacement, et ajoute alors une coupure (le 29.11.2026, il a redémarré `megga-estates` juste après sa relance) : son usage dans ce cas reste à revoir (question 20). Et pendant le report des objets : [base-cloudflare/code-des-objets.md](base-cloudflare/code-des-objets.md), 2.3.

**Après un « remplacer »**, depuis le Mac, avec l'étiquette que le flux écrit à la fin (les 12 premiers caractères du commit) :

```bash
scripts/verifier_remplacer.sh <étiquette>
```

Le lancer juste après le flux. Il lit les relevés (`GET /admin/releves`, aucun conteneur réveillé) jusqu'à ce que chaque client actif et l'atelier rendent la révision du déploiement dans un relevé pris après son lancement (à l'heure de la porte, pas du Mac), 30 minutes au plus (un relevé par quart d'heure). Il montre que chaque conteneur tourne avec l'environnement neuf, pas avec celui d'un objet encore ancien ; il ne dit rien de l'image. Un client en retard est nommé : sans relevé neuf (normal pour un client gelé, en restauration ou en migration : lire sa base avant d'agir), ou avec une autre révision (le remède, pour lui seul : geler puis dégeler, déroulés). Une réponse illisible de la porte le fait échouer (sortie 2), jamais conclure. L'atelier y figure sous « (atelier) » : son objet lit la révision sur /sante et la range au déclencheur de la porte (toutes les 5 minutes, au plus tous les quarts d'heure), seulement si son conteneur tourne déjà en service normal.
