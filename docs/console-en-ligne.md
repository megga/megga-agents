# La console en ligne : console.megga.ai

But : la console MEGGA, dont `/admin`, répond à `https://console.megga.ai`. Elle tourne dans un conteneur Cloudflare du compte MEGGA Inc., en zone Europe, derrière le Worker `megga-console` (`console/hebergement/`). Sa base est un fichier SQLite dans son conteneur, recopié dans R2 par Litestream (l'option B, depuis le 02.12.2026). Neon est retiré du code le 14.12.2026 : la console ne revient plus sur une base Neon. La conception : [superpowers/specs/2026-11-19-console-en-ligne-design.md](superpowers/specs/2026-11-19-console-en-ligne-design.md).

Aucun secret ne passe par Claude ni par le dépôt : chacun se saisit en masqué, ou passe par un tube sans s'afficher.

## Ce qui tourne

- **Le Worker `megga-console`** (`console/hebergement/wrangler.jsonc`) : le domaine `console.megga.ai`, sans adresse `workers.dev` ni adresses d'aperçu. Il ne partage pas son déploiement avec la porte (`porte/`), mais il emprunte ses outils de la base (phase 6, lot 3) : son objet hérite de `Conteneur` (`porte/src/agent.js`), avec le gel, la recopie de l'option B, les exports chiffrés et la restauration (la migration depuis Neon et son retour sont retirés le 14.12.2026).
- **Un seul conteneur**, en juridiction `eu`, de type `basic`, construit depuis `console/Dockerfile`. Il ne s'endort plus (décision D5 du 30.11.2026) : une alarme le relance toutes les 4 minutes s'il s'est arrêté, et un déclencheur repose l'alarme toutes les 5 minutes. Une visite n'attend la console qu'une minute au plus ; sinon, et sous le gel, elle reçoit une page d'attente en français (statut 503), qui se recharge seule.
- **Les chemins internes** (`/interne/…`) ne viennent jamais d'Internet : le Worker les refuse, et le conteneur exige en plus son jeton interne.
- **L'inscription sur invitation** : en ligne, un compte ne se crée que depuis un lien d'invitation, et Google ou Microsoft ne créent jamais de compte (leurs clés ne sont de toute façon pas posées : seul le mot de passe sert).
- **La racine** de `console.megga.ai` mène à `/admin`.

| Ce que le conteneur reçoit | Nature | Qui le pose |
|---|---|---|
| `BETTER_AUTH_URL` | `https://console.megga.ai` | `wrangler.jsonc` |
| `ATELIER_URL` | l'atelier derrière la porte (la console ajoute `/atelier`) | `wrangler.jsonc` |
| `CONSOLE_INSCRIPTION` | `invitation` | le Worker |
| `CONSOLE_REVISION` | le commit déployé (`--tag`, la liaison `VERSION_PORTE`) | le Worker |
| `BETTER_AUTH_SECRET` | secret, tiré au hasard | `secrets.sh` |
| `INTERNE_TOKEN` | le jeton des routes internes (`/interne/vider`, `/interne/exporter`, `/interne/inviter`), tiré d'`ADMIN_TOKEN` et du nom `console` | l'objet |
| `MEGGA_RECOPIE`, `DATABASE_URL`, `MEGGA_SAUVEGARDES_CLE` | sous l'option B seulement : la base locale recopiée par Litestream, la clé publique des exports | l'objet |
| `ATELIER_JETON` | secret, facultatif : le jeton MEGGA de l'atelier | `secrets.sh` |
| `INTERCOM_ESPACE` | l'espace du support en ligne (l'Aide des clones et celle des entreprises), public | `wrangler.jsonc` |
| `INTERCOM_CLE_IDENTITE` | secret, facultatif : la clé qui signe l'identité du client au support en ligne ; sans elle, « Contacter le support » ouvre l'e-mail | `secrets.sh` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | secrets, facultatifs : « Continuer avec Google » (connexion des clients) | `secrets.sh` |
| `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT_ID` | secrets, facultatifs : « Continuer avec Microsoft » (`common` sans locataire) | `secrets.sh` |
| `APPLE_CLIENT_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY`, `APPLE_APP_ID` | secrets, facultatifs : « Continuer avec Apple » ; la clé .p8 par l'environnement (`APPLE_PRIVATE_KEY="$(cat AuthKey_….p8)" ./secrets.sh`) | `secrets.sh` |
| `COURRIEL_URL` | `http://courriel.interne/envoyer` : les courriels, remis au Worker, qui les envoie par sa liaison `COURRIEL` (Email Service, sans jeton), de `code@notifications.megga.ai` | le Worker |

Sans `BETTER_AUTH_SECRET`, ou hors de l'option B, l'objet ne démarre pas le conteneur et répond la page d'attente : la console n'écrit jamais dans un fichier du conteneur que rien ne recopie. Sans `ADMIN_TOKEN`, non plus : ni l'export ni l'arrêt doux ne marcheraient.

## Une seule fois (Julien)

1. **Cloudflare.** La zone `megga.ai` est sur le compte MEGGA Inc., en Workers Paid (obligatoire pour les conteneurs). Depuis son Mac, Docker lancé (wrangler construit l'image) :
   ```bash
   cd console/hebergement && npm ci && npx wrangler login && npx wrangler whoami
   ```

## Le déploiement

Depuis `main` à jour, après la fusion de la PR. `main` porte toute la production depuis le 01.12.2026 : la PR 306 y a ramené `megga/console-vitesse` (les PR 294, 298, 300, 304 et 305). Le flux n'accepte plus cette branche, et elle est supprimée depuis le 14.12.2026 (sa tête, `45fb3756`, n'avait aucun commit absent de `main`).

Le flux demande ce qu'il faut faire du conteneur, chaque fois (R65) :
- **garder** : le Worker seul ; l'image n'est pas construite, le conteneur n'est pas touché. wrangler reprend alors telle quelle la configuration du conteneur en service, sans la comparer à `wrangler.jsonc` (`--containers-rollout=none`, lu dans wrangler 4.162.0) : un changement de l'image (`console/`, hors de `console/hebergement/`) ou de `containers` n'est jamais appliqué ainsi. Après « garder », le conteneur en marche n'est pas relancé : `/api/sante` garde la révision de son dernier démarrage, et l'étiquette de ce Worker n'y arrive qu'au prochain (un gel puis un dégel, ou un « remplacer » ; vu au banc le 01.12.2026). L'image reste celle du dernier « remplacer » (l'image construite par Cloudflare ne connaît pas son commit).
- **remplacer** : l'image est construite et déployée tout de suite, avec la configuration de `wrangler.jsonc` ; le conteneur allumé est remplacé, et la console coupée le temps du redémarrage (sous l'option B, de la restauration aussi). Aux heures creuses, annoncé à l'équipe (décision 5 du lot 7 de la phase 6). Le flux passe `--durable-objects-code-update-mode immediate` : sans lui, l'objet de la console garde son ancien code jusqu'à 300 s (le report par défaut de Cloudflare depuis le 30.10.2026), peut relancer le conteneur remplacé avec l'ancien environnement (l'ancienne révision, les anciens secrets : vu au banc au lot 7), et la coupure a duré environ 3 minutes au banc ; avec lui, environ 11 s, déduits de l'état de l'objet sur un seul passage ([base-cloudflare/phase-6-lot-8.md](base-cloudflare/phase-6-lot-8.md), section 3.1). Puis le flux vérifie trois choses, et échoue sinon : wrangler a écrit qu'il modifiait (ou créait) l'application de conteneurs (dans le flux, l'image change à chaque construction : son absence est une anomalie à regarder, `npx wrangler containers info`, avant de relancer) ; dans les 5 minutes, la console rend la révision du déploiement (un conteneur démarré depuis, avec l'environnement neuf) ; et l'instance en marche porte la version de l'application (la nouvelle image).

Le premier déploiement de la phase 6, lot 3 (l'option B) se fait en « remplacer » : l'image change, et la configuration du conteneur aussi (deux places, `max_instances`).

```bash
gh workflow run deployer-console.yml --ref main -f confirmation="Fusionne et déploie" -f conteneur=remplacer
```

Le workflow « déployer la console » construit l'image sur une machine de GitHub, du même processeur que les serveurs de Cloudflare. Sur un Mac Apple, Docker imite ce processeur, et la compilation de Next.js y plante par intermittence (erreur de segmentation, 20.11.2026). Le déploiement depuis le Mac (`cd console/hebergement && npx wrangler deploy --tag "$(git rev-parse --short HEAD)"`) ne reste qu'en secours, avec Rosetta activé dans colima (`rosetta: true`).

Le premier déploiement crée le Worker et son domaine. Tant que les secrets manquent, `console.megga.ai` montre la page d'attente.

« Re-run » sur un ancien run de « déployer la console » redéploie le commit et la branche de ce run, avec le fichier du flux de ce commit : jamais sur un run de `megga/console-vitesse` (jusqu'au 01.12.2026), qui ramènerait la production en arrière.

## Les secrets

```bash
console/hebergement/secrets.sh
```

- `BETTER_AUTH_SECRET` est tiré au hasard et remis à wrangler par un tube, sans s'afficher. Si le Worker en a déjà un, le script le garde : le remplacer déconnecte tout le monde. Pour le remplacer quand même : `secrets.sh --nouveau-secret`.
- `ADMIN_TOKEN` puis `ATELIER_JETON` se demandent en saisie masquée. Un champ vide passe son tour, et le secret déjà posé reste. Le script les reprend aussi de son environnement, ou de son entrée (une ligne chacun, dans cet ordre), sans les afficher.
- `INTERCOM_CLE_IDENTITE` se demande en dernier, après les réglages de connexion. La poser allume le support en ligne, pour les clones et les entreprises, au prochain démarrage du conteneur : voir « Avant de poser `INTERCOM_CLE_IDENTITE` ».
- `ADMIN_TOKEN` est le jeton d'administration de la console, le sien, pas celui de la porte : les routes `/admin/console/…` et le jeton interne du conteneur en dépendent. Le garder aussi dans le trousseau du Mac, pour les routes d'administration :
  ```bash
  security add-generic-password -a megga-console -s megga-console-admin -w
  ```

Le conteneur reçoit les secrets à son démarrage, de l'objet. Pour qu'il prenne un secret changé alors qu'il tourne : geler puis dégeler la console (`/admin/console/base/geler`, puis `degeler`). Ces routes comparent la version de l'objet à celle du Worker qui sert la requête, pas à la version qui porte le secret : un Worker et un objet encore anciens tous les deux laisseraient passer un dégel avec l'ancien secret (un objet actif garde son ancien code jusqu'à 300 s après `wrangler secret put`). Avant le gel, vérifier que `GET /admin/console/base` rend dans `versions.porte` la version en service (`npx wrangler deployments status --name megga-console`), sinon attendre ; après le dégel, `/api/sante` rend « inconnue » (la version créée par `wrangler secret put` n'a pas d'étiquette). Un « remplacer » livre aussi les secrets, s'il passe `--durable-objects-code-update-mode immediate` et que la console rend ensuite la révision du déploiement (vu au banc le 01.12.2026).

**`CONSOLE_BASE_URL` ne sert plus** depuis le retrait de Neon (14.12.2026) : le Worker ne le remet plus au conteneur, et l'amorce comme la console le refusent s'il y arrivait. Le supprimer du Worker une fois le déploiement fait :

```bash
cd console/hebergement && npx wrangler secret delete CONSOLE_BASE_URL
```

L'adresse Neon rangée dans l'objet (décision D9) en est effacée au premier démarrage de ce code, ou à la veille qui suit si la console tourne déjà, avec une ligne « oublier Neon » au journal.

Une console neuve (un autre compte, une console recréée) naît sur l'option B par sa route `activer`, avec le jeton `ADMIN_TOKEN`. Hors de l'option B, elle ne démarre pas : chaque visite et chaque veille notent l'alerte `hors_option_b`, à acquitter, dans `GET /admin/console/base`.

```bash
curl -s -X POST -H "authorization: Bearer $CONSOLE_ADMIN_JETON" https://console.megga.ai/admin/console/base/activer
```

Vérifier, sans session :

```bash
curl -s https://console.megga.ai/api/sante
```

La réponse est `{"ok":true,"revision":"<commit>"}`. Elle ne touche pas à la base. Après `secrets.sh`, la version créée n'a pas d'étiquette et la révision redevient `"inconnue"` : redéployer avec `--tag` pour retrouver le commit.

Les journaux d'invocation de Cloudflare sont coupés (`invocation_logs: false` dans `wrangler.jsonc`) : ils garderaient 7 jours l'adresse et les en-têtes des requêtes, donc le jeton d'une invitation. L'en-tête d'inscription s'appelle `x-megga-invitation-token`, pour que le masquage de Cloudflare le couvre si ces journaux revenaient. Une invitation créée avant ce déploiement et pas encore acceptée se retire, puis se refait.

### Avant de poser `INTERCOM_CLE_IDENTITE`

Le jeton signé ne protège les conversations que si l'espace Intercom l'exige. Dans cet ordre (documentation lue le 01.01.2027) :

1. Settings > Channels > Messenger > General, « Keep your Messenger secure » : `app.megga.ai` seul dans les domaines de confiance. Vide, n'importe quel site peut afficher le Messenger de MEGGA.
2. Settings > Data > People : créer l'attribut `type_client`, en texte, écrit exactement ainsi. Le jeton y met « Entreprise » (un membre d'une entreprise cliente, même quand il écrit depuis son clone) ou « Particulier ». Un attribut qui n'existe pas avant l'étape 3 reste vide. Puis « Require verified updates » sur `email`, `name` et `type_client`, pour que seul le jeton les change.
3. Poser la clé (Settings > Workspace > Security > Messenger, « Messenger API Secret »), puis ouvrir le support depuis un vrai clone et depuis l'espace d'une entreprise, et lire `type_client` sur les deux fiches. Une mauvaise clé se voit : Intercom refuse le jeton, et le bouton ouvre l'e-mail au bout de 8 secondes. L'onglet Security du Messenger montre les jetons refusés.
4. Settings > Channels > Messenger > Security : exiger les jetons (« Enforce permanently »), aussi pour iOS et Android. **Sur le web, cela ne se défait pas.** Faire les étapes 3 et 4 à la suite : entre les deux, qui connaît l'adresse ou l'identifiant `MG-…` d'un client peut lire ses échanges avec le support.

Les pages Confidentialité et Cookies du site doivent citer les cookies du Messenger avant l'étape 3.

Au support, une conversation du Messenger ne vaut pas une preuve d'identité : elle dit quel compte l'a ouverte, pas qui est devant l'écran.

La suppression d'un compte n'efface pas la fiche créée chez Intercom (adresse, prénom, identifiant de support, sorte de client) : elle se supprime à la main, par l'adresse.

## Les superadmins

En ligne, la commande demande l'invitation au Worker de la console, avec son jeton d'administration tapé en masqué ; la console la crée elle-même, dans sa base (phase 6, lot 3 : sous l'option B, la base est dans son conteneur, la commande ne peut plus l'ouvrir). Depuis `console/`, dans un sous-shell (rien ne reste exporté dans le terminal) :

```bash
( read -rs CONSOLE_ADMIN_JETON && export CONSOLE_ADMIN_JETON && CONSOLE_ADMIN_URL=https://console.megga.ai npm run admin:inviter -- <courriel> )
```

Sans `CONSOLE_ADMIN_URL`, la commande ouvre le fichier SQLite qu'on lui nomme (`CONSOLE_BASE`), sur un poste ou dans les essais ; sans aucune, elle refuse (R61).

Deux fois : Julien, puis Thomas. Chacun ouvre son lien (valable 7 jours, une seule fois), crée son compte avec ce courriel (le nom et un mot de passe de 8 caractères au moins), puis rejoint l'administration. Le lien est le seul moyen de créer un compte : il ne s'envoie qu'à la personne invitée.

## L'administration de la base

Par le jeton `ADMIN_TOKEN` de la console (`authorization: Bearer …`), sur `https://console.megga.ai` :

| Route | Ce qu'elle fait |
|---|---|
| `GET /admin/console/base` | l'état : le gel, la recopie de l'option B (sans secret), les versions, les alertes, la prochaine alarme |
| `POST /admin/console/base/geler` `{raison}` | le gel, puis l'arrêt doux : la page d'attente pour tous, `app.megga.ai` compris |
| `POST /admin/console/base/degeler`, `…/acquitter` | le dégel (la veille relance la console) ; les alertes acquittées |
| `POST /admin/console/base/activer` `[{base_vide: true}]` | la naissance d'une console sur l'option B, sur une base vide ; refusée sous le gel, et tant qu'une adresse Neon reste (`CONSOLE_BASE_URL` posée, ou celle de D9 dans l'objet), sauf avec `base_vide` ; au journal ; la console démarre à l'alarme qui suit |
| `POST /admin/console/base/restaurer` `{quand}` ou `{export, cle_donnees}` | une restauration, dans une lignée neuve, sous le gel ; un clone supprimé seul depuis l'instant choisi (compte gardé pour son entreprise) y retrouve son lien, et rien ne le retire tout seul : la personne refait « Supprimer » dans ses Réglages |
| `POST /admin/console/base/exporter` `{genre}`, `GET …/exports[/<genre>/<nom>]` | un export chiffré à la demande ; la liste des exports, l'en-tête d'un export |
| `POST /admin/console/inviter` `{courriel}` | l'invitation d'un superadmin (`npm run admin:inviter`) |

## Revenir en arrière

- **Couper l'accès** : retirer le domaine `console.megga.ai` du Worker (tableau de bord Cloudflare, Workers, `megga-console`, Paramètres, Domaines et routes). Plus rien n'arrive à la console. La base reste dans R2, intacte.
- **Revenir à la version précédente** : redéployer le commit précédent, `git checkout <commit précédent>` puis `cd console/hebergement && npx wrangler deploy --tag <commit précédent>`. Pas `wrangler rollback` : il vise la version du Worker et ne ramène pas l'image du conteneur, qui a son propre déploiement progressif. Le retour vers Neon n'existe plus : un commit d'avant le 14.12.2026 ramènerait ses routes `migrer` et `revenir`, sans adresse Neon pour les servir.
- **Tout retirer** : `npx wrangler delete` depuis `console/hebergement`. Les recopies et les exports restent dans R2 ; ils se suppriment à part, si on le décide.
