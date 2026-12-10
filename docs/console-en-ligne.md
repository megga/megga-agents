# La console en ligne : console.megga.ai

But : la console MEGGA, dont `/admin`, répond à `https://console.megga.ai`. Elle tourne dans un conteneur Cloudflare du compte MEGGA Inc., en zone Europe, derrière le Worker `megga-console` (`console/hebergement/`). Sa base est un Postgres chez Neon. La conception : [superpowers/specs/2026-11-19-console-en-ligne-design.md](superpowers/specs/2026-11-19-console-en-ligne-design.md).

Aucun secret ne passe par Claude ni par le dépôt : chacun se saisit en masqué, ou passe par un tube sans s'afficher.

## Ce qui tourne

- **Le Worker `megga-console`** (`console/hebergement/wrangler.jsonc`) : le domaine `console.megga.ai`, sans adresse `workers.dev` ni adresses d'aperçu. Il ne partage pas son déploiement avec la porte (`porte/`), mais il emprunte ses outils de la base (phase 6, lot 3) : son objet hérite de `Conteneur` (`porte/src/agent.js`), avec le gel, la recopie de l'option B, les exports chiffrés, la restauration, la migration depuis Neon et son retour.
- **Un seul conteneur**, en juridiction `eu`, de type `basic`, construit depuis `console/Dockerfile`. Il ne s'endort plus (décision D5 du 30.11.2026) : une alarme le relance toutes les 4 minutes s'il s'est arrêté, et un déclencheur repose l'alarme toutes les 5 minutes. Une visite n'attend la console qu'une minute au plus ; sinon, et sous le gel, elle reçoit une page d'attente en français (statut 503), qui se recharge seule.
- **Les chemins internes** (`/interne/…`) ne viennent jamais d'Internet : le Worker les refuse, et le conteneur exige en plus son jeton interne.
- **L'inscription sur invitation** : en ligne, un compte ne se crée que depuis un lien d'invitation, et Google ou Microsoft ne créent jamais de compte (leurs clés ne sont de toute façon pas posées : seul le mot de passe sert).
- **Pas encore d'équipe d'agents** : `AGENTS_URL` n'est pas posée. La racine mène à `/admin`.

| Ce que le conteneur reçoit | Nature | Qui le pose |
|---|---|---|
| `BETTER_AUTH_URL` | `https://console.megga.ai` | `wrangler.jsonc` |
| `ATELIER_URL` | l'atelier derrière la porte (la console ajoute `/atelier`) | `wrangler.jsonc` |
| `CONSOLE_INSCRIPTION` | `invitation` | le Worker |
| `CONSOLE_REVISION` | le commit déployé (`--tag`, la liaison `VERSION_PORTE`) | le Worker |
| `BETTER_AUTH_SECRET` | secret, tiré au hasard | `secrets.sh` |
| `CONSOLE_BASE_URL` | l'adresse de la base Neon, **sur Neon seulement** : celle rangée dans l'objet (D9, `scripts/secrets_console.sh`), sinon le secret du Worker d'avant ; jamais sous l'option B | l'objet |
| `INTERNE_TOKEN` | le jeton des routes internes (`/interne/vider`, `/interne/exporter`, `/interne/inviter`), tiré d'`ADMIN_TOKEN` et du nom `console` | l'objet |
| `MEGGA_RECOPIE`, `DATABASE_URL`, `MEGGA_SAUVEGARDES_CLE` | sous l'option B seulement : la base locale recopiée par Litestream, la clé publique des exports | l'objet |
| `ATELIER_JETON` | secret, facultatif : le jeton MEGGA de l'atelier | `secrets.sh` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | secrets, facultatifs : « Continuer avec Google » (connexion des clients) | `secrets.sh` |
| `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT_ID` | secrets, facultatifs : « Continuer avec Microsoft » (`common` sans locataire) | `secrets.sh` |
| `APPLE_CLIENT_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`, `APPLE_APP_ID` | secrets, facultatifs : « Continuer avec Apple » ; la clé .p8 par l'environnement (`APPLE_PRIVATE_KEY="$(cat AuthKey_….p8)" ./secrets.sh`) | `secrets.sh` |
| `COURRIEL_URL` | `http://courriel.interne/envoyer` : les courriels, remis au Worker, qui les envoie par sa liaison `COURRIEL` (Email Service, sans jeton), de `code@notifications.megga.ai` | le Worker |

Sans `BETTER_AUTH_SECRET`, ou sur Neon sans aucune adresse de base, l'objet ne démarre pas le conteneur et répond la page d'attente : la console n'écrit jamais dans un fichier du conteneur que rien ne recopie. Sous l'option B, sans `ADMIN_TOKEN`, non plus : ni l'export ni l'arrêt doux ne marcheraient.

## Une seule fois (Julien)

1. **La base Neon.** Un projet à part, pour que la console ne garde pas éveillé le calcul des bases des clients (`docs/atelier.md`, « Installations hors Cloudflare ») : région AWS Francfort (`aws-eu-central-1`), Postgres 18. Garder l'adresse **sans regroupeur** de connexions (l'hôte sans `-pooler`), avec `sslmode=require` : la console tient ses propres connexions et ses transactions y posent leurs délais. Les tables se créent à la première requête.
2. **Cloudflare.** La zone `megga.ai` est sur le compte MEGGA Inc., en Workers Paid (obligatoire pour les conteneurs). Depuis son Mac, Docker lancé (wrangler construit l'image) :
   ```bash
   cd console/hebergement && npm ci && npx wrangler login && npx wrangler whoami
   ```

## Le déploiement

Depuis `main` à jour, après la fusion de la PR. `main` porte toute la production depuis le 01.12.2026 : la PR 306 y a ramené `megga/console-vitesse` (les PR 294, 298, 300 et 304). Le flux accepte encore cette branche, où la PR 271 est encore ouverte : un déploiement depuis elle reprendrait un état plus ancien que `main`.

Le flux demande ce qu'il faut faire du conteneur, chaque fois (R65) :
- **garder** : le Worker seul ; l'image n'est pas construite, le conteneur n'est pas touché. wrangler reprend alors telle quelle la configuration du conteneur en service, sans la comparer à `wrangler.jsonc` (`--containers-rollout=none`, lu dans wrangler 4.162.0) : un changement de l'image (`console/`, hors de `console/hebergement/`) ou de `containers` n'est jamais appliqué ainsi. Après « garder », le conteneur en marche n'est pas relancé : `/api/sante` garde la révision de son dernier démarrage, et l'étiquette de ce Worker n'y arrive qu'au prochain (un gel puis un dégel, ou un « remplacer » ; vu au banc le 01.12.2026). L'image reste celle du dernier « remplacer » (l'image construite par Cloudflare ne connaît pas son commit).
- **remplacer** : l'image est construite et déployée tout de suite, avec la configuration de `wrangler.jsonc` ; le conteneur allumé est remplacé, et la console coupée le temps du redémarrage (sous l'option B, de la restauration aussi). Aux heures creuses, annoncé à l'équipe (décision 5 du lot 7 de la phase 6). Le flux passe `--durable-objects-code-update-mode immediate` : sans lui, l'objet de la console garde son ancien code jusqu'à 300 s (le report par défaut de Cloudflare depuis le 30.10.2026), peut relancer le conteneur remplacé avec l'ancien environnement (l'ancienne révision, les anciens secrets : vu au banc au lot 7), et la coupure a duré environ 3 minutes au banc ; avec lui, environ 11 s, déduits de l'état de l'objet sur un seul passage ([base-cloudflare/phase-6-lot-8.md](base-cloudflare/phase-6-lot-8.md), section 3.1). Puis le flux vérifie quatre choses, et échoue sinon : wrangler a écrit qu'il modifiait (ou créait) l'application de conteneurs (dans le flux, l'image change à chaque construction : son absence est une anomalie à regarder, `npx wrangler containers info <identifiant> --json`, avant de relancer) ; dans les 5 minutes, la console rend la révision du déploiement (un conteneur démarré depuis, avec l'environnement neuf) ; l'application de conteneurs a dépassé sa version d'avant le déploiement (lue par `info`, avant puis après ; illisible avant, rien n'est déployé) ; et l'instance en marche porte cette version (la nouvelle image).

Le premier déploiement de la phase 6, lot 3 (l'option B) se fait en « remplacer » : l'image change, et la configuration du conteneur aussi (deux places, `max_instances`).

```bash
gh workflow run deployer-console.yml --ref main -f confirmation="Fusionne et déploie" -f conteneur=remplacer
```

Le workflow « déployer la console » construit l'image sur une machine de GitHub, du même processeur que les serveurs de Cloudflare. Sur un Mac Apple, Docker imite ce processeur, et la compilation de Next.js y plante par intermittence (erreur de segmentation, 20.11.2026). Le déploiement depuis le Mac (`cd console/hebergement && npx wrangler deploy --tag "$(git rev-parse --short HEAD)"`) ne reste qu'en secours, avec Rosetta activé dans colima (`rosetta: true`).

Le premier déploiement crée le Worker et son domaine. Tant que les secrets manquent, `console.megga.ai` montre la page d'attente.

Un workflow « déployer la console », comme celui du moteur, attendra le droit Workers Routes sur le jeton de Cloudflare posé dans GitHub (`docs/deploiement.md` dit qu'il ne l'a pas encore). D'ici là, le chemin sûr est ce Mac.

## Les secrets

```bash
console/hebergement/secrets.sh
```

- `BETTER_AUTH_SECRET` est tiré au hasard et remis à wrangler par un tube, sans s'afficher. Si le Worker en a déjà un, le script le garde : le remplacer déconnecte tout le monde. Pour le remplacer quand même : `secrets.sh --nouveau-secret`.
- `CONSOLE_BASE_URL`, `ADMIN_TOKEN` puis `ATELIER_JETON` se demandent en saisie masquée. Un champ vide passe son tour, et le secret déjà posé reste. Le script les reprend aussi de son environnement, ou de son entrée (une ligne chacun, dans cet ordre), sans les afficher.
- `ADMIN_TOKEN` est le jeton d'administration de la console, le sien, pas celui de la porte : les routes `/admin/console/…` et le jeton interne du conteneur en dépendent. Le garder aussi dans le trousseau du Mac, pour `scripts/secrets_console.sh` :
  ```bash
  security add-generic-password -a megga-console -s megga-console-admin -w
  ```

Le conteneur reçoit les secrets à son démarrage, de l'objet. Pour qu'il prenne un secret changé alors qu'il tourne : geler puis dégeler la console (`/admin/console/base/geler`, puis `degeler`). Ces routes comparent la version de l'objet à celle du Worker qui sert la requête, pas à la version qui porte le secret : un Worker et un objet encore anciens tous les deux laisseraient passer un dégel avec l'ancien secret (un objet actif garde son ancien code jusqu'à 300 s après `wrangler secret put`). Avant le gel, vérifier que `GET /admin/console/base` rend dans `versions.porte` la version en service (`npx wrangler deployments status --name megga-console`), sinon attendre ; après le dégel, `/api/sante` rend « inconnue » (la version créée par `wrangler secret put` n'a pas d'étiquette). Un « remplacer » livre aussi les secrets, s'il passe `--durable-objects-code-update-mode immediate` et que la console rend ensuite la révision du déploiement (vu au banc le 01.12.2026).

**L'adresse Neon dans l'objet (décision D9)**, avant toute migration : l'adresse directe (jamais celle du regroupement, en « -pooler »), tapée en masqué, rangée dans l'objet de la console et jamais rendue. Sur Neon, la console la lit d'abord, et redémarre en douceur pour la prendre.

```bash
scripts/secrets_console.sh
```

Vérifier, sans session :

```bash
curl -s https://console.megga.ai/api/sante
```

La réponse est `{"ok":true,"revision":"<commit>"}`. Elle ne touche pas à la base. Après `secrets.sh`, la version créée n'a pas d'étiquette et la révision redevient `"inconnue"` : redéployer avec `--tag` pour retrouver le commit.

Les journaux d'invocation de Cloudflare sont coupés (`invocation_logs: false` dans `wrangler.jsonc`) : ils garderaient 7 jours l'adresse et les en-têtes des requêtes, donc le jeton d'une invitation. L'en-tête d'inscription s'appelle `x-megga-invitation-token`, pour que le masquage de Cloudflare le couvre si ces journaux revenaient. Une invitation créée avant ce déploiement et pas encore acceptée se retire, puis se refait.

## Les superadmins

En ligne, la commande demande l'invitation au Worker de la console, avec son jeton d'administration tapé en masqué ; la console la crée elle-même, dans sa base (phase 6, lot 3 : sous l'option B, la base est dans son conteneur, la commande ne peut plus l'ouvrir). Depuis `console/`, dans un sous-shell (rien ne reste exporté dans le terminal) :

```bash
( read -rs CONSOLE_ADMIN_JETON && export CONSOLE_ADMIN_JETON && CONSOLE_ADMIN_URL=https://console.megga.ai npm run admin:inviter -- <courriel> )
```

Sans `CONSOLE_ADMIN_URL`, la commande ouvre la base qu'on lui nomme (`CONSOLE_BASE` ou `CONSOLE_BASE_URL`), sur un poste ou dans les essais ; sans aucune, elle refuse (R61).

Deux fois : Julien, puis Thomas. Chacun ouvre son lien (valable 7 jours, une seule fois), crée son compte avec ce courriel (le nom et un mot de passe de 8 caractères au moins), puis rejoint l'administration. Le lien est le seul moyen de créer un compte : il ne s'envoie qu'à la personne invitée.

## L'administration de la base

Par le jeton `ADMIN_TOKEN` de la console (`authorization: Bearer …`), sur `https://console.megga.ai` :

| Route | Ce qu'elle fait |
|---|---|
| `GET /admin/console/base` | l'état : le gel, la recopie de l'option B (sans secret), les versions, les alertes, la prochaine alarme |
| `POST /admin/console/base/geler` `{raison}` | le gel, puis l'arrêt doux : la page d'attente pour tous, `app.megga.ai` compris |
| `POST /admin/console/base/degeler`, `…/acquitter` | le dégel (la veille relance la console) ; les alertes acquittées |
| `POST /admin/console/base/migrer`, `…/revenir` | la migration depuis Neon, son retour arrière (gelée d'abord, par une personne) |
| `POST /admin/console/base/restaurer` `{quand}` ou `{export, cle_donnees}` | une restauration, dans une lignée neuve, sous le gel |
| `POST /admin/console/base/exporter` `{genre}`, `GET …/exports[/<genre>/<nom>]` | un export chiffré à la demande ; la liste des exports, l'en-tête d'un export |
| `PUT /admin/console/secrets` `{DATABASE_URL}` | l'adresse Neon rangée dans l'objet (D9) : `scripts/secrets_console.sh` |
| `POST /admin/console/inviter` `{courriel}` | l'invitation d'un superadmin (`npm run admin:inviter`) |

## Revenir en arrière

- **Couper l'accès** : retirer le domaine `console.megga.ai` du Worker (tableau de bord Cloudflare, Workers, `megga-console`, Paramètres, Domaines et routes). Plus rien n'arrive à la console. La base reste chez Neon, intacte.
- **Revenir à la version précédente** : redéployer le commit précédent, `git checkout <commit précédent>` puis `cd console/hebergement && npx wrangler deploy --tag <commit précédent>`. Pas `wrangler rollback` : il vise la version du Worker et ne ramène pas l'image du conteneur, qui a son propre déploiement progressif.
- **Tout retirer** : `npx wrangler delete` depuis `console/hebergement`. La base reste ; elle se supprime à part, chez Neon, si on le décide.
