# 15. Déployer le clone

Écrit le 22.11.2026 (lot C1.7). Rien ne se déploie sans « Fusionne et déploie » de Julien. Aucun secret ne passe par Claude ni par le dépôt.

## Ce qui part en ligne

| Worker | Rôle | Dossier |
|---|---|---|
| `megga-clone-passerelle` | la seule sortie vers un modèle : Claude par sa clé, Workers AI par la liaison `AI` (sans jeton) ; sans adresse publique | `clone/passerelle` |
| `megga-clone-relais` | la seule sortie vers les services des titulaires (Google, lot C2.2) : le client OAuth de MEGGA par ses secrets ; par une entrée à part, vers le système des entreprises et Meta ; sans adresse publique | `clone/relais` |
| `megga-clone` | la porte (routes publiques et internes) et une instance par titulaire, en juridiction UE | `clone` |
| `megga-clone-annuaire` | la base D1 de l'annuaire : identifiants opaques, pays, zone, offre ; jamais un nom ni un courriel en clair | `clone/migrations` |
| `megga-clone-entreprises` | les entreprises (plan 26.E) : la porte et une instance par entreprise ; pas encore déployé, et sans adresse publique | `clone/entreprises` |
| `megga-entreprises-annuaire` | la base D1 de routage des entreprises : identifiant de chaque entreprise, état, empreintes des clés, journal de l'administration ; jamais un texte | `clone/entreprises/migrations` |

La console (`megga-console`, déployée depuis `main`) parle à la porte avec deux clés partagées : `CLONE_JETON` (inscriptions, sessions, effacement) et `CLONE_ADMIN_JETON` (l'écran Clones de l'admin).

## Une seule fois, dans cet ordre

1. **L'annuaire, en Europe.** Fait le 22.11.2026 (juridiction `eu` vérifiée). `npx wrangler d1 create megga-clone-annuaire --jurisdiction eu`, puis son identifiant dans `clone/wrangler.jsonc` (`database_id` ; ce n'est pas un secret). Vérifier la juridiction avec `npx wrangler d1 info megga-clone-annuaire` : une autre page de Cloudflare dit encore que D1 ne l'accepte pas (docs/clone-agent/14).
2. **Les débits.** Les `namespace_id` 1001, 1002 et 1003 de `clone/wrangler.jsonc` doivent être libres dans tout le compte de MEGGA Inc. : aucun autre Worker de ce dépôt ne les prend ; le vérifier pour les autres.
3. **L'adresse de la porte.** `clone.megga.ai`, en `custom_domain` (décision de Julien du 22.11.2026), comme `api.megga.ai` pour la porte des agents ; `workers_dev` et `preview_urls` sont fermés : elle n'a pas d'autre adresse. Elle est appelée par la console, côté serveur, et par la porte des agents d'entreprise pour le pont ([pont-agent-clone.md](../pont-agent-clone.md), « La mise en service » : le secret `CLE_PONT`, que Julien pose à la main).
   Le workflow déploie depuis `main` : l'identifiant de l'annuaire (étape 1) et l'adresse (cette étape) y sont fusionnés avant l'étape 4.
4. **Le premier déploiement**, par le workflow « déployer le clone » (Actions, sur `main`, en écrivant « Fusionne et déploie ») : l'annuaire, la passerelle, le relais, puis la porte.
5. **Les secrets**, depuis le Mac, wrangler connecté au compte de MEGGA Inc. : `clone/secrets.sh`. Il tire au hasard les clés de la porte (`CLE_SESSION`, `CLE_ANNUAIRE`, `CLE_ZONE_EUROPE`, `CLE_ADMIN`, `CLE_CONSOLE`) et pose la même paire sur la console (`CLONE_JETON`, `CLONE_ADMIN_JETON`), sans rien afficher. Seule la clé de Claude (`ANTHROPIC_API_KEY`) se saisit, en masqué. `CLE_ANNUAIRE` n'est jamais remplacée : la changer perdrait l'adresse de chaque instance. `CLE_ZONE_EUROPE` ne change que par une rotation (plus bas).
6. **La console.** `CLONE_URL` (l'adresse de l'étape 3) dans les variables de `console/hebergement/wrangler.jsonc`, puis le déploiement de la console (« déployer la console », sur `main`).
7. **La vérification en ligne**, avec un vrai titulaire :
   - l'inscription sur app.megga.ai/clone/inscription, le code reçu par courriel, la double authentification ;
   - un message au clone, sa réponse, puis la conversation relue après un rechargement ;
   - l'export, puis l'effacement ;
   - dans l'admin, l'écran Clones : les totaux, la fiche par identifiant, couper puis relancer à deux.

Le schéma des instances a des titulaires en ligne depuis le 22.11.2026 : tout changement passe par `VERSION_SCHEMA` et une migration (`MIGRATIONS` dans `clone/src/titulaire/schema.ts`), appliquée d'un bloc par chaque instance à son réveil. La version 2 (lot C2.1) ajoute les colonnes des missions et des cartes de l'accueil. La version 29 (plan 29, lot S1) ajoute `applications_defaut`, une table neuve que le schéma pose au réveil : aucune colonne d'une table d'avant, aucune ligne copiée ; une famille sans ligne prend sa première application branchée jusqu'à son premier branchement ou retrait, ou jusqu'à la première lecture de `GET /applications/defaut`.

## Ensuite, à chaque version

Le workflow « déployer le clone », depuis `main`. Il relance les essais, applique les migrations de l'annuaire avant le code, puis déploie la passerelle, le relais et la porte. Toujours le clone avant la console : la console nouvelle appelle des routes que l'ancienne porte n'a pas ; pour revenir en arrière, la console d'abord.

Avant une version qui touche les gestes des workflows (`atelier/gabarits/catalogue/_gestes.json`, `clone/commun/gestes.ts`), lancer `node outils/garde-gestes.mjs` depuis `clone/` : il compare la table aux listes d'outils vivantes du fournisseur (outil absent ou déprécié, champ inconnu, requis jamais posé, versions mêlées) et sort en 1 au moindre problème bloquant. Il lit la clé d'essai dans `CLE_ESSAI` ou dans `~/.config/megga/fournisseur-essai.env`. Depuis le lot S5 du plan 29, il tourne aussi en CI (`.github/workflows/garde-gestes.yml`) : chaque jour, et avant chaque déploiement, où un code autre que 0 arrête `deployer-clone.yml`. La clé y vient du secret `CLE_ESSAI_CONNEXIONS` de l'environnement GitHub `garde`, ouvert à la seule branche `main`. Le déploiement la passe à la garde par son nom, et elle seule : un workflow appelé reçoit vide un secret d'environnement que l'appelant ne passe pas. Le dépôt est public, donc le journal de GitHub ne montre que le code de retour : 1, un problème bloquant, dont le détail se lit en relançant la garde sur le Mac ; 2, une lecture impossible deux fois de suite à une minute d'écart (la clé absente ou refusée, le réseau, ou la table illisible). Le même déploiement vérifie que `commun/specialistes.json` suit `atelier/gabarits/catalogue/_familles.yaml` (`python -m noyau.specialistes`, comparé au fichier).

## Changer la clé de zone

En cas de fuite, ou par prudence :

1. Poser `CLE_ZONE_EUROPE` à `v2:<nouvelle clé>,v1:<clé actuelle>` (`npx wrangler secret put CLE_ZONE_EUROPE`) : la première est la courante, une clé sans version est la v1. La nouvelle clé : 32 octets tirés au hasard, en base64url, comme dans `secrets.sh`.
2. Chaque instance réenveloppe sa clé de données à sa prochaine lecture chiffrée ; les données elles-mêmes ne changent pas. Pour toutes les finir, clones coupés compris : `POST /interne/admin/reenvelopper` avec la clé d'administration et `{ "apres": "" }`, puis `{ "apres": <suivant> }` tant que `suivant` n'est pas nul. Chaque page compte les versions.
3. Quand aucune page ne compte plus de v1 ni d'« illisible », retirer l'ancienne clé : `v2:<nouvelle clé>`. Une clé mal formée est écartée, jamais prise pour la courante.

## Pour la console

- Pour renouveler une session, la console présente la session encore valide (`POST /interne/session` avec `titulaire` et `session`). Sans elle, c'est une connexion : l'instance la note (les 1 000 dernières), et le titulaire la voit (l'export, `GET /export`). Personne n'ouvre donc sa session sans qu'il le sache. Une console qui oublierait `session` noterait chaque renouvellement.
- Pour changer le courriel d'un titulaire (docs/clone-agent/24), la console appelle `POST /interne/courriel` avec `titulaire` et `courriel`, après avoir vérifié l'adresse actuelle et la nouvelle par un code. L'annuaire change d'abord : une adresse déjà prise y est refusée (409) et rien ne change. Puis l'instance ; si elle échoue, l'annuaire reprend l'ancienne empreinte. La console révoque ensuite les sessions.
- Pour changer le prénom d'un titulaire (docs/clone-agent/24, étape 1), la console appelle `POST /interne/prenom` avec `titulaire` et `prenom`, après la preuve d'identité. Seule l'instance le garde ; le clone l'emploie dès le message suivant.
- L'activité de sécurité du compte (docs/clone-agent/24, étape 3) : la console dit chaque connexion de la personne et chaque modification du compte (`POST /interne/activite` avec `titulaire`, `genre`, `le`, `appareil`, `ville`). L'instance les garde chiffrés (les 1 000 derniers), le titulaire les lit (`GET /activite`, l'export). Un événement rejoué (même heure, même genre) ne compte qu'une fois ; au-delà de 7 jours, il est refusé. Jamais d'adresse IP.
- Le thème des e-mails : la console le lit avant d'écrire à un titulaire (`POST /interne/theme` avec `titulaire`, réponse `clair` ou `sombre`). Le titulaire le change dans l'app, par sa session (`PUT /reglages/theme`).
- La porte accepte 30 naissances par minute pour toute la console, et 5 par minute pour une même adresse de visiteur, que la console relaie signée. Sans adresse relayée, toutes les demandes se partagent une seule part de 5. La console borne déjà les codes envoyés par e-mail : 5 par heure et par adresse.

## Le client Google (lot C2.2)

Gmail et l'agenda se branchent par le titulaire lui-même, sur l'écran de consentement de Google, avec le client OAuth de MEGGA (décision de Julien du 22.11.2026 : Google en direct, pas Composio). Julien le crée, une seule fois ; Claude ne saisit jamais un identifiant.

1. Dans la console Google Cloud du compte de MEGGA : un projet « MEGGA Clone », l'écran de consentement en externe, en mode test (non vérifié, 100 utilisateurs au plus : la phase 0 de docs/clone-agent/13), avec les titulaires d'essai ajoutés comme testeurs.
2. Les accès demandés : `openid`, `email`, `gmail.readonly`, `calendar.readonly`. Lecture seule : écrire et envoyer viendront en C4, par une autorisation de plus.
3. Un identifiant client OAuth « Application Web », avec une seule adresse de redirection : `https://app.megga.ai/api/clone/google` (la console, qui remet le code et l'état à la porte).
4. L'identifiant et le secret posés sur le relais par `clone/secrets.sh` (saisie masquée). Sans eux, le relais répond « Google non disponible » et le reste du clone marche.
5. La validation de Google (accès restreints de Gmail) : en phase 1, avant d'ouvrir à plus de 100 titulaires.

## L'application Microsoft (lot C4.5)

Outlook et son agenda se branchent de la même façon, sur l'écran d'accord de Microsoft, avec l'application de MEGGA chez Microsoft Entra. Une seule boîte à la fois : Google ou Microsoft (choix de Julien du 23.11.2026). Julien la crée, une seule fois ; Claude ne saisit jamais un identifiant.

1. Dans le centre d'administration Microsoft Entra du compte de MEGGA : une inscription d'application « MEGGA Clone », ouverte aux comptes de tous les annuaires et aux comptes Microsoft personnels.
2. Une seule adresse de redirection, de type « Web » : `https://app.megga.ai/api/clone/microsoft` (la console, qui remet le code et l'état à la porte).
3. Les autorisations déléguées de Microsoft Graph : `openid`, `email`, `offline_access`, `User.Read`, `Mail.Read`, `Calendars.Read`, et pour agir `Mail.ReadWrite`, `Mail.Send`, `Calendars.ReadWrite`. Aucune ne demande l'accord d'un administrateur, mais un annuaire d'entreprise peut l'exiger.
4. Un secret client ; l'identifiant de l'application et le secret posés sur le relais par `clone/secrets.sh` (saisie masquée). Sans eux, le relais répond « Microsoft non disponible » et le reste du clone marche. Le secret expire : à renouveler avant sa date.
5. La vérification de MEGGA comme éditeur (Microsoft Partner Network) : sans elle, beaucoup d'annuaires d'entreprise refusent l'accord de leurs utilisateurs.
6. Débrancher Outlook efface les jetons sans rien demander à Microsoft : sa seule révocation déconnecte le titulaire de tous ses appareils. Le titulaire peut retirer l'accès lui-même dans son compte Microsoft.

## Les entreprises (plan 26.E, lots E1 à E4)

Un Worker à part, `megga-clone-entreprises`, et sa base de routage. Aucun secret n'est partagé avec les titulaires. Il est relié à la passerelle des modèles et au relais, qui doivent donc être en ligne avant lui. Toutes les commandes se lancent depuis `clone/`, wrangler connecté au compte de MEGGA Inc.

### Une seule fois, dans cet ordre

1. **La base de routage, dans l'Union.** La juridiction se choisit à la création et ne se change plus.

   ```bash
   npx wrangler d1 create megga-entreprises-annuaire --jurisdiction eu --update-config=false
   npx wrangler d1 info megga-entreprises-annuaire
   ```

   `--update-config=false` : sans lui, wrangler propose d'écrire la base dans `clone/wrangler.jsonc`, la configuration des titulaires. L'identifiant rendu se met à la main dans `clone/entreprises/wrangler.jsonc` (`database_id` ; ce n'est pas un secret). Tant qu'il vaut zéro, le workflow laisse les entreprises de côté et le dit.
2. **L'adresse publique.** Elle n'est pas choisie : Julien la nomme. Le Worker naît sans aucune adresse (`workers_dev` et `preview_urls` sont fermés), donc personne ne le joint, pas même `administrer.sh`. Une fois choisie, elle s'écrit dans `clone/entreprises/wrangler.jsonc`, comme celle de la porte des titulaires : `"routes": [{ "pattern": "<adresse>", "custom_domain": true }]`.
3. **Les débits.** Les `namespace_id` 2001, 2002 et 2003 doivent être libres dans tout le compte. Aucun autre Worker de ce dépôt ne les prend.
4. **Le premier déploiement**, par le workflow « déployer le clone », une fois l'identifiant de la base fusionné dans `main`. Les migrations de la base, puis le Worker, passent après tout ce qui sert les titulaires.
5. **Les secrets**, une fois le Worker en ligne : wrangler ne les lit que sur un Worker qui existe.

   ```bash
   ./secrets.sh --entreprises
   ```

   `CLE_ANNUAIRE_ENTREPRISES`, `CLE_EMPREINTES_ENTREPRISES` et `CLE_ZONE_ENTREPRISES_EUROPE` sont tirées au hasard quand elles manquent, et gardées sinon. `CLE_ANNUAIRE_ENTREPRISES` ne se remplace jamais : elle nomme les instances. `CLES_ADMIN_ENTREPRISES` se saisit (« Les opérateurs »).

6. **La liste du relais**, après la création de chaque entreprise (« La liste du relais »). Sans elle, l'agent n'a aucun geste.

### La liste du relais

Le relais ne sort, pour une entreprise, que vers ce que dit cette liste : l'adresse de son serveur de gestes ([32-contrat-gestes.md](32-contrat-gestes.md)) et ses comptes de canal chez Meta. C'est un secret du relais, `ENTREPRISES_RELAIS`. Cloudflare ne le rend pas : le fichier se garde à part, hors du dépôt.

```json
[
  { "empreintes": ["<empreinte du relais>"], "adresse": "https://<serveur>/<chemin>", "whatsapp": ["<identifiant du numéro>"], "instagram": ["<identifiant du compte>"] }
]
```

Les quatre champs sont toujours là ; `whatsapp` et `instagram` valent `[]` sans canal. L'empreinte est celle que `empreintes <entreprise>` rend pour le relais. Une entreprise a deux empreintes pendant le changement de `CLE_EMPREINTES_ENTREPRISES`, dans le même élément.

1. Déployer d'abord le relais, avec son entrée des entreprises (le workflow le fait dans cet ordre).
2. Contrôler la liste, sans rien poser : `node outils/liste-relais.mjs < <fichier>`.
3. La poser : `./secrets.sh --liste-relais < <fichier>`. Le même contrôle passe avant ; en faute, rien n'est posé.

La liste posée remplace celle d'avant et sert aussitôt : le fichier porte donc toujours toutes les entreprises. Le Worker refait le contrôle, et une seule faute ferme la sortie de toutes : le journal du relais écrit alors `liste-en-faute`. Un secret tient dans 5 Ko, soit une vingtaine d'entreprises ; la commande dit la taille. Après un retour à une version d'avant du relais, reposer la liste.

### Les opérateurs

Chaque opérateur a sa clé, sous un identifiant opaque (`op-1`), jamais un nom ni une adresse e-mail. Il la tire sur son poste :

```bash
./entreprises/administrer.sh cle-operateur op-1 <fichier>
```

La clé va dans le fichier, lisible de lui seul. L'écran montre la ligne `op-1:<empreinte>`, qui n'est pas un secret. `./secrets.sh --entreprises` demande ensuite `CLES_ADMIN_ENTREPRISES` : la liste entière, `op-1:<empreinte>,op-2:<empreinte>`, sans espace. Elle remplace celle d'avant et wrangler ne la rend pas : la garder à part, hors du dépôt.

Retirer un opérateur : saisir la liste sans sa ligne. La clé des autres ne change pas. `wrangler secret put` met la nouvelle version en ligne aussitôt. Les secrets font partie d'une version du Worker : après un retour à une version d'avant, reposer la liste, sinon un opérateur retiré peut retrouver son accès. Remplacer la clé d'un opérateur : en tirer une neuve, et changer son empreinte dans la liste.

Les clés d'entreprise qu'un opérateur a émises restent valables après son retrait. S'il a pu en garder une copie, ou si sa clé a été volée, les remplacer. Celles du sens reçu, encore actives (mettre son identifiant à la place de `op-1`) :

```bash
npx wrangler d1 execute megga-entreprises-annuaire --remote -c entreprises/wrangler.jsonc --command "SELECT c.entreprise, c.portee, c.version FROM actes a JOIN cles c ON c.entreprise = a.entreprise AND c.portee = a.portee AND c.cree_le = a.le WHERE a.acte = 'emettre' AND a.operateur = 'op-1' AND c.retiree_le IS NULL"
```

Pour le sens émis, les actes ne disent pas la version : remplacer toutes celles des entreprises que rend cette requête.

```bash
npx wrangler d1 execute megga-entreprises-annuaire --remote -c entreprises/wrangler.jsonc --command "SELECT DISTINCT entreprise FROM actes WHERE acte = 'emettre' AND portee IS NULL AND operateur = 'op-1'"
```

### Ouvrir l'administration, puis la refermer

Les routes d'administration répondent 404 tant que la variable `ADMINISTRATION` vaut `fermee`. Le temps d'une opération, elle porte l'heure où elles se referment seules, en UTC, à deux heures au plus ; au-delà, elles restent fermées. L'heure, pour une heure d'ouverture, sur un Mac :

```bash
date -u -v+1H +%Y-%m-%dT%H:%M:%SZ
```

wrangler 4.166 n'a pas de commande pour changer une variable seule. Le tableau de bord le fait sans toucher au code : Workers & Pages, `megga-clone-entreprises`, Settings, Variables and Secrets, la valeur d'`ADMINISTRATION`, puis Deploy. Pour refermer avant l'heure, y remettre `fermee`.

Depuis le terminal, il faut redéployer, et wrangler envoie le code du dossier où il est lancé. À ne faire que sur le commit déjà en ligne ; `npx wrangler versions list -c entreprises/wrangler.jsonc` en donne l'étiquette (`Tag`). La première commande ne doit rien afficher : un fichier modifié partirait en production sous l'étiquette de ce commit.

```bash
git status --porcelain
npx wrangler deploy -c entreprises/wrangler.jsonc --tag "$(git rev-parse HEAD | cut -c1-12)" --var ADMINISTRATION:<heure>
npx wrangler deploy -c entreprises/wrangler.jsonc --tag "$(git rev-parse HEAD | cut -c1-12)"
```

La deuxième ligne ouvre, la troisième referme : sans `--var`, la valeur du fichier revient, `fermee`. Une mise en ligne par le workflow referme donc aussi.

### Les commandes

L'identifiant d'une entreprise a la forme lisible de celui de l'atelier. Il ne change pas et reste dans la base de routage après un effacement : ne pas y mettre le nom d'une personne.

`administrer.sh` lit l'adresse et le chemin de la clé dans l'environnement. Sans `ENTREPRISES_CLE_FICHIER`, il demande la clé en saisie masquée.

```bash
export ENTREPRISES_URL=https://<adresse>
export ENTREPRISES_CLE_FICHIER=<fichier de la clé>
```

| Commande, après `./entreprises/administrer.sh` | Ce qu'elle fait |
|---|---|
| `creer <entreprise> <zone> <configuration.json>` | crée l'entreprise à l'état `essai` ; zone `europe`, ou `etats-unis` une fois sa clé de zone posée ; les champs de la configuration sont dans `clone/entreprises/src/entreprise/config.ts` |
| `configurer <entreprise> <configuration.json>` | remplace la configuration entière, même coupée ; la nouvelle sert aussitôt et la réponse donne sa version ; la zone ne change pas |
| `ouvrir <entreprise>` | laisse entrer ses canaux et son système ; refusé en production jusqu'au lot E2b |
| `couper <entreprise>` | arrête l'entreprise ; l'identifiant se retape |
| `relancer <entreprise>` | la remet dans l'état d'avant la coupure |
| `emettre <entreprise> recu <portée> <fichier>` | une version de clés de l'entreprise vers la plateforme ; portée `site`, `equipe`, `administration` ou `export` |
| `emettre <entreprise> emis <fichier>` | une version de clés de la plateforme vers l'entreprise |
| `retirer <entreprise> recu <portée> <version>`, `retirer <entreprise> emis <version>` | retire une version |
| `empreintes <entreprise>` | rend les deux empreintes, celle de la passerelle et celle du relais |
| `gestes <entreprise> <rôle>` | relit chez l'entreprise la liste des gestes d'un rôle : chaque geste avec sa description, ses deux schémas et son genre, les gestes absents, et l'empreinte à rendre sous `attente` |
| `accorder <entreprise> <rôle> <empreinte> [lecture...]` | accepte cette liste, et n'offre à l'agent que les lectures nommées |
| `essai <entreprise> ecrire <message> [personne]` | écrit à l'agent d'une entreprise à l'état `essai` et rend l'identifiant de la personne, à redonner pour continuer la conversation |
| `essai <entreprise> lire <personne> [époque:numéro]` | rend les réponses, depuis un rang s'il est donné |
| `effacer <entreprise> [--listes-videes]` | commence ou reprend l'effacement ; l'identifiant se retape |
| `effacements` | les effacements à finir, avec leur étape |

Aucune commande ne rend la configuration qui sert : garder le fichier, hors du dépôt, et repartir de lui pour la corriger. Les versions d'avant restent dans l'instance, chiffrées, jusqu'à l'effacement de l'entreprise.

Chaque route se rejoue sans effet : une commande interrompue se relance telle quelle, sauf `emettre` et `essai ecrire`. Rejoués, l'un émet une version de plus, l'autre écrit le message une seconde fois.

### Essayer un agent

`essai` appelle le modèle de production : chaque réponse a un coût, sous les plafonds de l'entreprise. Des messages inventés seulement.

1. `essai <entreprise> ecrire "<message>"` rend la personne. Une configuration qui ne suffit pas est refusée (409), avec ses champs manquants : les textes `mention`, `alerte`, `panne`, `main` et `identite`, le texte `gestes` dès qu'un rôle a un geste, les plafonds `tours_personne_jour`, `tours_jour` et `argent_jour`. Au-delà de vingt messages ou de 12 000 signes en attente dans une conversation, comptés comme dans la requête au modèle, le suivant est refusé (429).
2. `essai <entreprise> lire <personne>` rend les réponses et un rang. Tant que `en_cours` est vrai, relire. Présenter le rang (`<époque>:<numéro>`) rend la suite, et note comme lu ce qui le précède.

Un mot d'alerte, une panne, un plafond atteint ou une réponse retenue par le contrôle passe la conversation à l'entreprise : l'agent n'y répond plus. Tant que personne de l'équipe ne l'a prise, un mot d'alerte y fait encore partir le texte `alerte`, une fois par passage de main, sans modèle ni dépense ; la conversation reste à répondre. Le plan n'a pas cette règle ; Julien l'a décidée le 31.12.2026. Écrire sans personne commence une autre conversation. Une fois ouverte, l'entreprise n'a plus cette commande (404) : l'essai se fait dans une seconde entreprise.

### Accepter les gestes d'un rôle

L'entreprise a posé ses clés (`emettre <entreprise> emis`), elle est dans la liste du relais, et sa configuration donne des gestes au rôle.

1. `gestes <entreprise> <rôle>` relit la liste. Lire chaque description et chaque schéma : `accorder` les accepte tels quels.
2. `accorder <entreprise> <rôle> <empreinte> <lecture> [lecture...]`, avec l'empreinte rendue sous `attente`. Un geste qui n'est pas nommé est accepté sans être offert à l'agent. Si la liste a changé entre les deux commandes, l'accord est refusé (409) : la relire.

Un geste ajouté attend un nouvel accord et les autres servent. Un geste modifié ou retiré met le serveur du rôle en pause : l'agent répond alors par le texte `gestes` de l'entreprise et lui passe la main quand il a besoin d'un geste. Chaque accord renomme toutes les lectures. Pour en ajouter ou en retirer une sans que la liste ait changé, rejouer `accorder` avec l'empreinte rendue sous `empreinte` et toutes les lectures voulues.

### Le passage planifié et le journal

Toutes les cinq minutes, le Worker vérifie l'alarme de chaque entreprise en service. À 3 h 23 UTC, il purge la base de routage. Le journal ne porte que des issues, des nombres et, sur chaque ligne d'une instance, l'empreinte de l'entreprise (`empreintes` la rend). À surveiller :

| Ligne | Ce qu'elle dit |
|---|---|
| `route-refusee`, `alerte: 1` | la passerelle a répondu par un autre chemin que les modèles maison ; la réponse est jetée. Couper l'entreprise et chercher pourquoi |
| `configuration-incomplete` | une configuration changée ne suffit plus à servir ; la conversation attend l'entreprise |
| `tour-en-panne`, `echeance-en-panne`, `alarme-en-panne` | une erreur, par son seul nom ; l'échéance revient d'elle-même |
| `envoi-en-panne` | une réponse écrite n'est pas partie ; l'alarme y revient |
| `main-non-prise`, `alerte: 1` | une conversation attend l'équipe et l'entreprise n'a ni reçu ni lu son signal à temps. La prévenir |
| `signal-non-remis` | des signaux n'ont pas été remis, avec la raison (`refus`) et leur nombre ; ils repartent plus tard |
| `alerte-en-panne` | l'alerte d'une main à prendre a échoué ; elle revient avec la remise de son signal |
| `remise-en-panne`, `signal-illisible` | la remise a échoué chez nous, ou un signal ne se déchiffre pas |
| `reprise-en-panne`, `fermeture-en-panne` | une main n'a pas pu revenir à l'agent, ou les conversations muettes se fermer ; le passage suivant réessaie |
| `mesures-en-panne` | les compteurs d'un jour n'ont pas été poussés ; la nuit suivante reprend |
| `export-illisible`, `lecture-illisible` | des valeurs exportées, ou lues par l'équipe, ne se déchiffrent pas |
| `echeance-non-repoussee` | une échéance en erreur n'a pas pu être remise à plus tard : la base de l'instance n'écrit plus |
| `alarme-non-posee` | le réveil d'une instance n'a pas pu être vérifié ; la requête ou le passage suivant réessaie |
| `purge-en-panne` | une purge de la nuit a échoué, nommée par `purge` ; elle repasse la nuit suivante. Sans empreinte, c'est celle de la base de routage |
| `filet-en-panne`, `passage-en-panne` | des entreprises que le passage n'a pas pu réveiller, ou un passage qui a échoué en entier |

### Remettre des clés à une entreprise

`emettre` écrit la clé d'entrée et le secret de signature dans un fichier neuf, lisible de vous seul, et n'affiche que la version et le chemin. Le fichier se crée hors du dépôt. La personne qui a le droit de déployer le Worker de l'entreprise y pose les deux valeurs, depuis le dossier de ce Worker, sous les noms qu'il leur donne :

```bash
node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))[process.argv[2]])' <fichier> cle | npx wrangler secret put <NOM DE LA CLÉ>
node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))[process.argv[2]])' <fichier> secret | npx wrangler secret put <NOM DU SECRET>
rm <fichier>
```

Aucune valeur ne passe par un e-mail, une messagerie ni un ticket. Un fichier perdu ne se redemande pas : la version se retire, et une autre s'émet.

### Changer les clés d'une entreprise

Deux versions au plus sont actives par portée, et deux dans l'autre sens.

1. Émettre la nouvelle version, et la remettre comme ci-dessus.
2. Vérifier que l'entreprise l'emploie. Dans l'autre sens (`emis`), qu'elle l'a posée à côté de l'ancienne : l'instance signe avec la plus ancienne version active, et passe à la nouvelle à l'étape 3.
3. Retirer l'ancienne (`retirer`). L'instance la refuse aussitôt, la porte au plus tard une minute après.

### Une émission interrompue

Quand `emettre` échoue après l'appel, une version a pu naître sans que personne en garde les valeurs. Si la commande donne son numéro, la retirer. Sinon, elle porte le numéro qui suit la dernière version émise dans ce sens et cette portée : le retirer aussi. La réponse « version jamais émise » dit qu'il n'y a rien à retirer. Puis émettre de nouveau.

Pour le sens `recu`, la base de routage donne les versions actives, sans aucune clé :

```bash
npx wrangler d1 execute megga-entreprises-annuaire --remote -c entreprises/wrangler.jsonc --command "SELECT portee, version, cree_le FROM cles WHERE entreprise = '<entreprise>' AND retiree_le IS NULL"
```

### Changer CLE_EMPREINTES_ENTREPRISES

Elle tire les deux empreintes de chaque entreprise : la changer les change toutes. Les deux listes fermées de MEGGA, celle de la passerelle (E2b) et celle du relais (E3), portent donc l'ancienne et la nouvelle le temps du changement. Avant E2b, seule celle du relais existe.

1. Tirer la nouvelle clé dans un fichier, hors du dépôt, et calculer les nouvelles empreintes de chaque entreprise (le calcul d'`empreintesDe`, `clone/entreprises/src/porte/routage.ts`) :

   ```bash
   (umask 077; openssl rand -base64 32 | tr -d '\n' > <fichier>)
   node -e 'const [f, id] = process.argv.slice(1), cle = require("fs").readFileSync(f, "utf8"); for (const usage of ["passerelle", "relais"]) console.log(usage, require("crypto").createHmac("sha256", cle).update(usage + ":" + id).digest("hex"))' <fichier> <entreprise>
   ```

2. Les ajouter aux deux listes, à côté des anciennes. Dans celle du relais, dans le tableau `empreintes` de la même entreprise.
3. Poser la clé : `npx wrangler secret put CLE_EMPREINTES_ENTREPRISES -c entreprises/wrangler.jsonc < <fichier>`, puis détruire le fichier.
4. Vérifier avec `empreintes <entreprise>` qu'elles sont les mêmes, puis retirer les anciennes des deux listes.

### Effacer une entreprise

Elle doit être coupée. `effacer` se rejoue et reprend à l'étape notée, que `effacements` rend aussi.

1. `couper <entreprise>`, puis `effacer <entreprise>` : ses canaux et ses clés quittent la base de routage. Étape `garde`.
2. Une minute plus tard (`reste_ms` dit combien il manque), `effacer <entreprise>` de nouveau : l'instance est vidée. Étape `listes`.
3. Retirer l'entreprise de la liste de la passerelle et de celle du relais, à la main ; `empreintes` rend encore ses empreintes. Avant E2b, seule celle du relais est à changer.
4. `effacer <entreprise> --listes-videes` : l'opérateur dit les deux listes vidées, et la réponse porte `"fini":true`.

L'identifiant de l'entreprise ne part jamais. Ses actes et ses mesures restent 400 jours, puis le passage de la nuit les purge. La base de routage et celle de l'instance gardent aussi 30 jours d'historique de restauration, où une donnée effacée peut rester lisible : la documentation de Cloudflare ne dit pas qu'un effacement le vide.

Rien ne le finit seul : relire `effacements` avant de refermer l'administration.

### Après chaque mise en ligne

Relire les liaisons de tous les Workers du compte, ceux déployés hors du dépôt compris : aucun essai ne voit ces derniers. La page Workers & Pages en donne la liste. Pour chacun :

```bash
npx wrangler deployments status --name <worker>
npx wrangler versions view <version> --name <worker>
```

La seconde commande montre ses liaisons, avec l'entrée jointe (`<worker>#<entrée>`). À partir d'E2b et d'E3, seul `megga-clone-entreprises` relie l'entrée des entreprises dans la passerelle et celle du relais.

## Ce qui reste fermé

- **WhatsApp** : mis de côté (22.11.2026). Le travail fait est sur la branche `megga/clone-c1-5c`, sans PR.
- **Stripe** : la phase 0 est gratuite seulement (docs/clone-agent/08). `STRIPE_SIGNATURE` n'est pas requis : sans lui, `/stripe` n'existe pas. Entre le premier déploiement et les secrets (étapes 4 et 5), la porte répond 503 à tout.
- **La zone États-Unis** : fermée (`ZONES_OUVERTES` vaut `europe`) ; `CLE_ZONE_ETATS_UNIS` n'est pas requis.

## Le plancher et la preuve d'identité (C4, décision de Thomas du 26.11.2026 ; Q6 de l'audit)

Un engagement attend toujours le « oui » du titulaire (tout outil tiers qui écrit en est un, sauf si MEGGA le classe autrement). Au plancher (payer, signer, supprimer, un mot de passe, un moyen de paiement, un document d'identité, ou un outil inconnu : `auPlancherModele`, dans `clone/src/titulaire/tiers.ts`), avec `PLANCHER_PREUVE` à `1` (variable de la porte, posée dans `clone/wrangler.jsonc`), ce « oui » demande en plus une preuve d'identité de moins de 10 minutes, quel que soit le motif de la proposition : la clé d'accès ou le code de l'application ; pour un compte qui n'a ni l'une ni l'autre, le code reçu à son courriel (décision de Julien du 29.11.2026, Q6 de l'audit), jamais un code de secours. La console la dit en demandant la session (`POST /interne/session`, champ `forte_le`, l'heure en millisecondes) ; la porte la garde dans la session. La carte d'À valider le dit (`plancher`) : l'écran y met le cadenas, et la preuve y tient lieu de confirmation ; un autre engagement garde sa confirmation.

Toujours la porte avant la console : sans `PLANCHER_PREUVE`, les cartes ne disent pas `plancher`, et l'écran garde la confirmation de chaque engagement. Pour revenir en arrière, la console d'abord ; ne jamais vider `PLANCHER_PREUVE` seul.

## À trancher avant d'ouvrir (revue de sécurité de C1.7b)

- **Le bris de glace** à deux personnes, notifié au titulaire (docs/clone-agent/13) : rien ne l'ouvre encore, et aucune route ne donne à MEGGA le contenu d'un titulaire.
- **`cf-connecting-ipv6`** : vérifier que Cloudflare remplace cet en-tête quand un client l'envoie lui-même ; seul le débit par adresse en dépend.
- **La conservation zéro** chez Anthropic (docs/clone-agent/14).
- **Le détecteur d'entités** des modèles maison, en plus des règles du sas (noms sans majuscule hors titre, surnoms).
