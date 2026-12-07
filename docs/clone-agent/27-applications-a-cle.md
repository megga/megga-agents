# 27. Les applications à clé d'API

Sous-lot 26.4 du plan 26, repris par nous le 07.12.2026 (décision de Julien). Beaucoup d'applications ne se branchent que par une clé d'API. Les intégrations libres d'Activepieces (licence MIT) deviennent la seconde voie pour ces applications : le titulaire colle sa clé, nos Workers la passent à l'intégration le temps d'un appel. Les applications à bouton (OAuth) restent chez Composio.

Ni Composio ni Activepieces ne sont nommés dans un texte vu par le client. Le client ne voit que le nom de l'application.

## Le chemin d'un appel

```
instance du titulaire ──RPC──▶ relais ──RPC──▶ megga-clone-applications-a ou -b (Applications)
      (clé chiffrée)          (contrôle,         (intégration chargée à la demande,
                               journal court)     clé le temps d'un appel)
```

- `clone/commun/applications.ts` tient le catalogue (`APPLICATIONS_CLE`) : l'identifiant, le nom, la famille, le genre de clé (`SECRET_TEXT` ou `CUSTOM_AUTH`), les champs, le sujet donné au modèle, `lectureSeule`. Une application n'y entre qu'avec son intégration dans un Worker d'applications.
- Un Worker d'applications par famille (`clone/applications/<famille>.jsonc`, `familles/<famille>.ts`). Seul le relais le lie (service bindings `APPLICATIONS_A` et `APPLICATIONS_B`, point d'entrée `Applications`), et choisit le Worker par la famille de l'application ; il n'a ni adresse publique (`workers_dev` et `preview_urls` à `false`), ni journal (`observability` coupée), ni secret. Sa sortie est filtrée (`applications/src/sortie.ts`), en https, sur le port par défaut, sans identifiants dans l'adresse, sans suivre de redirection. La famille « a » ne joint que les hôtes déclarés de ses applications (`ApplicationCle.hotes`). La famille « b » ne joint, à chaque appel, que l'hôte lu dans la clé de cet appel (voir plus bas). `node:http` et `node:https` passent par le même `fetch` filtré dans workerd. Une fois posé, ce `fetch` ne se remplace plus : il devient non modifiable sur `globalThis` (`Object.defineProperty`), et une intégration qui y remettrait le sien n'y change rien.
- Une socket ouverte en direct (`cloudflare:sockets`, `node:net`, `node:tls`) ne passerait pas par ce filtre. `clone/outils/sorties-directes.mjs` construit chaque famille, lit chaque fichier pris et compte `cloudflare:sockets`, `net.connect(`, `tls.connect(` et les imports de `net` et de `tls`. Les occurrences d'aujourd'hui sont relues et listées (`CONNUES`) : undici, recopié par folk et Invoice Ninja, et les agents de proxy, qui ne servent qu'avec un proxy configuré. Toute occurrence nouvelle fait échouer l'outil, lancé avec les essais.
- Le relais (`clone/relais/src/applications.ts`) refait chaque contrôle (nom d'action, forme de la clé, taille des arguments), ne laisse passer que les messages d'erreur connus, et ne journalise que `{application, appel, issue}`. Jamais la clé, jamais les arguments, jamais la réponse.

## La clé du titulaire

- Elle arrive par `POST /applications/cle` (`{application, cle}`) (refusée au niveau Strict), une fois l'application permise (`APPLICATIONS_CLE` : `ferme` aujourd'hui, `essai` pour la liste `APPLICATIONS_CLE_TITULAIRES`, `ouvert` pour tous).
- `cleValide` refuse tout ce qui n'a pas exactement les champs de l'application, chaque champ selon sa règle (`ChampCle`) :
  - toute valeur n'a que des lettres, des chiffres et « _ - . : », 2 000 au plus. Jamais de guillemet, de barre oblique inverse, d'espace ni de retour à la ligne, qui s'échapperaient dans un texte et déjoueraient le masquage ;
  - un champ secret a sa `forme`, longueur comprise, et au moins 8 caractères. Sans forme publiée par l'éditeur, la forme commune : de 8 à 500 lettres, chiffres, « _ » ou « - ». Le point et le deux-points ne passent que dans la forme d'une application qui les demande (Close, MailerLite, DeepL) ;
  - un champ à choix, non secret (le plan d'un compte DeepL), a sa liste de `valeurs`, et rien d'autre ne passe ;
  - un champ d'une autre sorte (`ChampCle.sorte`), jamais secret, suit sa propre règle hors des lettres communes : l'adresse du service (`adresse`, règle de `adresseSure` plus bas), ou l'identifiant de connexion d'un compte (`identifiant`) : un e-mail ou un nom de connexion, de lettres, chiffres et « . _ + - », un seul « @ » suivi d'un domaine, 254 caractères au plus. Ni espace, ni guillemet, ni barre oblique inverse. Les autres champs ne gagnent ni « / » ni « @ ».

  Pour Stripe, seulement une clé restreinte (`rk_test_…` ou `rk_live_…`) : ses droits se règlent chez Stripe, alors qu'une clé secrète ouvre tout le compte.
- Avant d'être gardée, elle est vérifiée chez l'éditeur par l'intégration (`auth.validate`, 20 s). Brevo, MailerLite et DeepL n'en ont pas, et celle de WooCommerce ne regarde que le début de l'adresse, sans requête : `applications/src/sondes.ts` fait une lecture sans effet, la clé posée comme l'intégration la pose (Brevo `GET /v3/account`, MailerLite `GET /api/groups`, DeepL `GET /v2/usage` sur l'hôte du plan, WooCommerce `GET /wp-json/wc/v3/products?per_page=1&_fields=id` sur la boutique, clé et secret en Basic). La nôtre remplace celle de WooCommerce. 2xx : acceptée ; 401 ou 403 : refusée ; une erreur de serveur ou une redirection (3xx, que la sortie ne suit pas) : « injoignable ». Refusée : rien n'est gardé, le compteur `cles_refusees` monte, la réponse dit seulement « clé refusée par l'application ». Au-delà de 10 refus en 24 h, le titulaire reçoit « trop d'essais » (429). Une panne ou une redirection pendant la vérification n'est pas un refus : « application : injoignable » (502). Elle compte pourtant dans un second plafond, de 30 vérifications sans réponse en 24 h par titulaire (`cles_injoignables_le`), au-delà duquel la vérification ne part plus (« trop d'essais », 429) : un titulaire ne peut pas faire frapper nos Workers en boucle chez un hôte de son choix.
- Gardée chiffrée dans `serveurs.connexion_c`, avec la clé de chiffrement du titulaire (AES-GCM, étiquette `serveurs:connexion`), comme les connexions des serveurs MCP. Ligne `k-<application>` dans la table des serveurs.
- Relue et déchiffrée à chaque appel, passée au relais pour cet appel seul. Le Worker d'applications ne garde rien.
- Une intégration qui réécrit l'erreur de l'éditeur sans son statut HTTP (WooCommerce : « WooCommerce returned 401… ») : le moteur prend le statut de la dernière réponse que la sortie a vue pendant l'appel. Une erreur sans statut propre après une panne vue par la sortie (une erreur de serveur, pas de réponse) est « incertain ».
- Une réponse 401 de l'éditeur efface la clé (`connexion_c` à `NULL`), passe la ligne à rebrancher, prévient le titulaire (« Stripe : la connexion est à refaire. ») et repose la carte de connexion. Un 403 rend « accès refusé » sans rien effacer. Un 401 qui ne vient que de la sortie (l'intégration a perdu le statut) après une action qui n'est ni une lecture ni une recherche rend aussi « accès refusé », sans rien effacer : WooCommerce répond 401 à une écriture faite avec une clé en lecture seule, qui reste bonne pour lire.
- Retirer l'application efface la ligne. Rien à révoquer chez l'éditeur : la clé appartient au titulaire, qui la retire chez lui.
- Aucun morceau de la clé ne revient : le moteur remplace chaque valeur secrète de la clé, telle quelle et encodée pour une adresse, par `[clé]` dans les réponses et les messages d'erreur (une recherche de texte, pas une expression régulière : le point et le deux-points n'y comptent pas), et la console du Worker est coupée. Pour une application dont la clé part en Basic (`ApplicationCle.basic` : WooCommerce `consumerKey:consumerSecret`, Close `clé:`), le base64 de ce couple, tel que l'intégration le pose, est masqué aussi.

## L'adresse dans la clé (famille b)

Invoice Ninja, Odoo et WooCommerce tournent souvent sur le serveur du titulaire (sa boutique, son Odoo, son Invoice Ninja) ou sur un sous-domaine chez l'éditeur. Leur hôte ne peut pas être une liste fixe : il vient de la clé. `ApplicationCle.hoteDe` nomme le champ de la clé qui porte l'adresse (de la sorte `adresse`) ; `hotes` garde les hôtes fixes de l'application, vides pour ces trois.

`adresseSure` (`clone/commun/applications.ts`), une fonction pure, accepte une adresse ou la refuse :

- `https://` seulement, sans identifiants (`user:pass@`), sans port (443, celui des intégrations ; le champ `port` d'Odoo n'est pas repris), sans requête ni fragment ;
- un chemin facultatif de segments en lettres, chiffres et « . _ ~ - », jamais « . » ni « .. » seuls ; donc ni « @ », ni « \ », ni « % » ;
- un nom d'hôte public, en ASCII : au moins un point, des étiquettes de lettres, chiffres et tirets, un domaine final en lettres. Une adresse IP ne passe donc sous aucune écriture (IPv4, IPv6 entre crochets, décimale, octale, hexadécimale) ;
- aucune étiquette en punycode (`xn--`) : un nom qui imiterait un autre par ses lettres ne passe pas ;
- hors des noms qui ne sont pas publics (`localhost`, `.local`, `.localdomain`, `.internal`, `.intranet`, `.private`, `.corp`, `.lan`, `.home`, `.arpa`, `.test`, `.example`, `.invalid`, `.onion`) et hors des domaines de MEGGA et de ses Workers (`megga.ai`, `megga.dev`, `megga.sh`, `workers.dev`) ;
- 300 caractères au plus.

Elle est appelée trois fois : par `cleValide` dans l'instance (la clé refusée avant tout appel, sans compter de refus), par le relais, puis par le Worker d'applications, qui en tire les hôtes de l'appel (`hotesDeLaCle`). Un nom public qui pointe vers une adresse privée n'est pas vu ici : le DNS n'est pas lu.

Le filtre de la famille « b » est fait par appel. Chaque appel RPC (`verifier`, `executer`) ouvre son propre contexte (`AsyncLocalStorage`) avec les hôtes de sa clé, et le `fetch` filtré les relit dans ce contexte à chaque requête. Deux appels simultanés de deux titulaires vivent dans deux contextes : l'un ne peut joindre l'hôte de l'autre, et rien ne reste après l'appel. Hors d'un appel (`outils`, le chargement d'une intégration), rien ne sort. Une redirection n'est jamais suivie par le filtre : elle revient au client HTTP de l'intégration, et une requête suivante repasserait par le filtre, avec les hôtes du même appel. La famille « a » garde son filtre fixe.

Invoice Ninja passe à son client HTTP un `dispatcher` d'undici ; le `fetch` de workerd l'ignore, la requête passe par le filtre. Odoo parle en XML-RPC par `node:https`, que workerd envoie par le même `fetch` filtré, dans le contexte de l'appel.

## Le sas

Chaque action devient un outil `t_…`, servi par `executerOutil` et le même sas que les serveurs MCP et Composio.

- Le classement d'Activepieces (`READ`, `SEARCH`, `WRITE`, `DESTRUCTIVE`) devient les marques `readOnlyHint` et `destructiveHint`. `genreTiers` les lit comme celles de Composio : une lecture marquée passe encore par `lectureComposio` (le plancher de MEGGA), qui renvoie vers « engager » tout nom qui ressemble à un paiement, un remboursement, un virement, une suppression.
- Les écritures et les destructions sont proposées au titulaire, jamais faites seules.
- `lectureSeule` ne garde que les lectures, dans l'instance et dans le Worker, qui refuse lui-même toute action qui n'est ni lecture ni recherche. Stripe est en lecture seule, comme le service Stripe décidé le 23.11.2026 : `list_customers`, `get_invoice` et les autres lectures passent ; le solde, les remboursements, les virements et les paiements tombent sous le plancher et sont retirés.
- Seulement les actions faites pour un agent quand l'intégration en a (`audience: "ai"`), jamais `custom_api_call` (un appel HTTP libre vers l'éditeur). Une action dont un champ obligatoire ne se remplit pas en JSON Schema (liste lue chez l'éditeur, fichier) n'est pas offerte.
- Les résultats passent par la passerelle comme les autres : les noms propres sont pseudonymisés avant le modèle. Texte rendu au plus long : 20 000 caractères.
- Une action sans réponse en 60 s, coupée par le réseau, ou un 408, 500, 502, 504 de l'éditeur, rend « incertain » : le modèle ne la refait pas.
- Un identifiant donné par le modèle (champ `id` ou `…_id`) n'a que des lettres, des chiffres, « _ » et « - » : certaines intégrations le collent dans le chemin de la requête.
- Une application à clé dont l'identifiant existe déjà dans le catalogue des serveurs MCP (aujourd'hui Stripe et Notion) n'est ni listée ni proposée : le catalogue passe d'abord. Les deux restent dans le Worker comme intégrations éprouvées.

## La recherche par nom

Le client dit « connecte Bexio » ; le modèle appelle `proposer_connexion` avec le nom tel que le client l'a dit, ou avec un id. `chercherApplication` (`clone/commun/recherche-applications.ts`), une fonction pure, rend l'application et sa voie. `proposerConnexion` pose ensuite la même carte qu'avant : `parCle` pour une clé, `chezApplication` pour un bouton.

- Les noms se comparent sous une forme ramenée : minuscules, sans accents, sans espaces, points, tirets ni « _ ». « Google Sheets », « google-sheets » et « google_sheets » se valent. Un domaine final tombe à la passe suivante : « monday.com » trouve « Monday », « Cal.com » trouve aussi « cal ».
- Trois passes : l'id exact, puis le nom ramené, puis le nom sans domaine. À chaque passe, les sources dans cet ordre : le catalogue des serveurs MCP (id, nom, nom court de `LOGO_DE`), les applications à clé offertes au titulaire, la copie du catalogue des applications à bouton du fournisseur de connexions (seulement si cette voie est ouverte au titulaire). La première source qui répond l'emporte : un serveur du catalogue passe avant une application à clé du même nom, qui passe avant une application à bouton.
- Un préfixe d'id choisit la voie : « k- » ne vise jamais une application à bouton, « c- » jamais une application à clé. Le catalogue passe toujours d'abord. Une parenthèse finale (« Zoho CRM (EU) », ou un choix rendu au modèle, « Nom (id) ») est retirée avant la recherche.
- Plusieurs réponses dans la même source : aucune carte. Le modèle reçoit au plus cinq choix (« Nom (id) »), demande au client, puis rappelle l'outil avec l'id.
- Rien dans les trois sources : la recherche en direct chez le fournisseur de connexions, en dernier, et ses réponses passent par la même comparaison. Toujours rien : « unknown app ».
- Les comptes mail et les agendas restent refusés, par leur nom court comme par leur nom (« Gmail », « Google Agenda », « Outlook »). Une application à bouton déjà portée par le catalogue n'est jamais rendue.
- Le texte du modèle fait au plus 60 caractères, de lettres, chiffres, espaces et « . _ - & + ' » ; sinon, rien n'est cherché. Il ne revient jamais tel quel au client : la carte porte le nom tiré du catalogue. La recherche en direct reçoit la demande relue, sans domaine final, encodée par le relais, et seulement si elle a la tête d'un nom d'application : trois mots au plus, 40 caractères au plus, ni « @ », ni suite de trois chiffres ou plus. Sinon, et pour une demande « k- », rien ne part : « unknown app ». Quand la copie suffit, rien ne part sur le réseau.

La copie vit dans `clone/commun/applications-bouton.json` : par application, son nom court et son nom, seulement celles dont le fournisseur de connexions gère la connexion (`composio_managed_auth_schemes` non vide). `clone/outils/catalogue-applications.mjs` la refait page par page depuis l'API v3.1 (`/toolkits`), avec la clé du projet dans `CLE_CATALOGUE_APPLICATIONS`, jamais écrite ni affichée. Le dépôt la livre vide : tant que l'outil n'a pas tourné, un nom hors du catalogue et des clés passe par la recherche en direct. `clone/test/recherche-applications.test.ts` l'essaie avec un jeu d'essai.

## Les intégrations portées

| Application | Intégration | Clé | Accès |
|---|---|---|---|
| Stripe | `@activepieces/piece-stripe` 0.9.2 (paquet publié) | clé restreinte (`rk_…`) | lecture seule |
| Notion | sources de la piece Notion 0.8.4, refaites ici | secret d'intégration interne | lecture ; écriture proposée |
| Brevo | `@activepieces/piece-sendinblue` 0.6.2 | clé d'API, forme commune | lecture ; écriture proposée |
| MailerLite | `@activepieces/piece-mailer-lite` 0.10.4 | jeton, jusqu'à trois morceaux séparés par des points | lecture ; écriture proposée |
| Klaviyo | `@activepieces/piece-klaviyo` 0.2.4, sa connexion par clé seulement | clé privée (`pk_…`) | lecture ; écriture proposée |
| Close | `@activepieces/piece-close` 0.3.3 | `api_<identifiant>.<secret>` | lecture ; écriture proposée |
| folk | `@activepieces/piece-folk` 0.2.2 | clé d'API, forme commune | lecture ; écriture proposée |
| Clockify | `@activepieces/piece-clockify` 0.3.4 | clé d'API, forme commune | lecture ; écriture proposée |
| DeepL | `@activepieces/piece-deepl` 0.3.1 | UUID, `:fx` pour le plan gratuit, et le plan (`free` ou `paid`) | traduction proposée |
| Invoice Ninja | `@activepieces/piece-invoiceninja` 0.5.4 (famille b) | adresse (`https://invoicing.co` ou le serveur du titulaire) et jeton d'API, forme commune | lecture ; écriture proposée |
| Odoo | `@activepieces/piece-odoo` 0.3.5 (famille b) | adresse, base, identifiant (e-mail ou nom de connexion) et clé d'API, forme commune ; port 443 | lecture ; écriture proposée |
| WooCommerce | `@activepieces/piece-woocommerce` 0.5.2 (famille b) | adresse de la boutique, `ck_` et `cs_` suivis de 40 caractères hexadécimaux, tous deux masqués | lecture ; écriture proposée |

Les sept dernières sont des paquets publiés, tels quels. Leurs hôtes (`ApplicationCle.hotes`) sont ceux que leur code joint : `api.brevo.com`, `connect.mailerlite.com`, `a.klaviyo.com`, `api.close.com`, `api.folk.app`, `api.clockify.me` et `reports.api.clockify.me`, `api.deepl.com` et `api-free.deepl.com`. Leurs actions d'envoi en masse ou d'argent (campagne envoyée, SMS, import de contacts, taux de facturation, entrées marquées facturées) ne sont pas classées en lecture : elles sont proposées au titulaire. Le plancher retient aussi quelques lectures, proposées à leur tour : les rapports de Clockify (`generate`), deux listes de Brevo, et la seule action de DeepL (traduire n'est pas un verbe de lecture).

Dans la famille « b », tout ce qui bouge de l'argent ou l'engage est une écriture, donc proposée au titulaire : chez Invoice Ninja, les paiements (créer, rembourser, supprimer), une facture marquée payée, envoyée, créée, une facture récurrente lancée ou envoyée tout de suite, un avoir, un devis accepté ou converti ; chez WooCommerce, le remboursement d'une commande, une commande créée ou modifiée, un code de réduction, un prix ; chez Odoo, une facture créée ou validée, une commande confirmée, et ses actions génériques (appeler une méthode, créer, modifier ou supprimer des enregistrements de n'importe quel modèle). Le plancher retient aussi quelques lectures, proposées à leur tour : les rapports d'Invoice Ninja (`run_report`), le téléchargement d'une pièce jointe d'Odoo, et chez WooCommerce une commande, les remboursements, les notes, les codes de réduction, les moyens de paiement et les rapports de ventes. Les actions génériques d'Odoo prennent un nom de modèle libre (`model`) : `odoo_search_records`, `odoo_get_records`, `odoo_count_records`, `odoo_call_method` et les autres. Le Worker refuse, pour toutes (« model not allowed », avant tout appel), les modèles qui gardent des secrets ou la configuration du serveur (`ApplicationCle.modeles` : `ir.*`, `base.*`, `res.users.apikeys*`, `fetchmail.server`, `payment.provider`, `auth.oauth.provider`, `res.config.settings`, `bus.*`, `iap.*`), et toute valeur qui n'a pas la forme d'un nom de modèle (minuscules, chiffres, « _ », points). Le reste se lit selon les droits de l'utilisateur de la clé, réglés dans Odoo.

Notion publiée ne tourne pas dans workerd : `@notionhq/client` appelle `node-fetch`, et le cadre publié 0.32.0 n'exporte pas quatre noms que la piece lit (`AppConnectionType`, `isNil`, `MarkdownVariant`, `PieceCategory`) et perd le classement des actions. Les sources sont gardées dans `clone/applications/sources/notion/` (commit `ecf66c6bd89d2179c2d6898cfbb7c86eeb399ce4` d'Activepieces, sans les essais ni les traductions). Deux alias de wrangler suffisent :

- `node-fetch` vers `src/fetch-natif.ts`, le `fetch` de workerd ;
- `@activepieces/pieces-framework` vers `src/cadre.ts`, le cadre publié plus les quatre noms et un `createAction` qui garde `classification`.

## Le démarrage

Chaque intégration s'évalue à la demande (`import()` dans `familles/<famille>.ts`), à son premier appel. wrangler intègre pourtant ces `import()` au fichier unique du Worker (9,9 Mo pour la famille « a ») : tout le code est chargé au démarrage, et le temps de démarrage selon le nombre d'intégrations n'est pas mesuré. Un Worker payant accepte 10 Mo compressés ; la taille fixe donc le nombre d'intégrations par famille. Les applications dont l'hôte vient de la clé (un sous-domaine chez l'éditeur, le serveur du titulaire) vont dans la famille « b », jamais dans la « a » : leur filtre de sortie est celui de l'appel, et elles n'élargissent pas la liste fixe de la « a ». La famille « b » n'a pas d'alias : ses trois intégrations sont des paquets publiés, qui n'importent ni `node-fetch` ni le cadre.

## Les licences

`clone/outils/licences-applications.mjs` construit chaque famille (« a » et « b ») avec le métafichier d'esbuild et liste les paquets vraiment pris. Il écrit `clone/applications/LICENCES.md` et `clone/applications/src/licences.ts` (les avis entiers, servis par `licences()` du Worker). Seules MIT, ISC, BSD-2, BSD-3, Apache-2.0 et 0BSD passent. Les paquets d'Activepieces n'ont pas de fichier de licence : leur avis est celui du dépôt d'origine (`sources/LICENSE-activepieces`), hors `packages/ee`, que nous n'utilisons pas. `--verifier` tourne dans les essais et échoue si l'un des deux fichiers n'est plus à jour.

Une intégration publiée est déjà assemblée (`dependencies: {}`) : les bibliothèques qu'elle recopie (axios, undici, xmlrpc, sax, le SDK de Stripe, qs, form-data, mime-types…) ne se voient pas dans le métafichier. Elles sont déclarées à la main dans `clone/applications/embarquees.json`, par paquet et à sa version exacte, avec leurs avis dans `clone/applications/sources/embarquees/`. Elles ont été repérées dans chaque paquet (bannières de licence, chaînes propres à chaque bibliothèque) et leurs versions lues dans le `bun.lock` du dépôt d'Activepieces au commit `ecf66c6bd89d2179c2d6898cfbb7c86eeb399ce4`. L'outil les ajoute aux deux fichiers et échoue si un paquet d'intégration pris n'a pas de déclaration à sa version : une mise à jour se relit avant de passer. Odoo recopie sax 1.2.4 (la version que demande xmlrpc 1.3.2, « 1.2.x »), sous licence ISC ; les versions 1.3 et suivantes de sax sont sous BlueOak-1.0.0, hors de la liste.

## Les dépendances

Versions exactes dans `clone/package.json`, avec des `overrides` pour les dépendances d'Activepieces que `npm audit` signale. Une piece refaite depuis ses sources, comme Notion, se relit et se corrige ; une piece publiée déjà assemblée, non.

## Le déploiement

`deployer-clone.yml` déploie `applications/a.jsonc` puis `applications/b.jsonc` avant le relais, qui les lie. Les essais construisent les deux familles (`npm run construire-applications`) et la font tourner dans vitest derrière de faux éditeurs (`test/faux-modeles.js`), qui n'acceptent la clé qu'à la place où l'éditeur l'attend. `test/applications-cle.test.ts` couvre le branchement, le refus, le plafond, la lecture seule (instance et Worker), la lecture et l'écriture proposée de Notion, le 401 et le 403, la panne, les identifiants piégés, le catalogue qui passe d'abord, l'interrupteur fermé de bout en bout, le retrait, la carte, les licences, pour chacune des sept de la famille « a » : le branchement, le refus, la forme de sa clé, ses outils et une lecture ; pour la famille « b » : les adresses piégées refusées avant tout appel (à la porte et dans le Worker), la forme de l'identifiant, la sortie par appel (deux contextes simultanés, rien hors d'un appel), et pour chacune des trois, face au faux serveur d'un titulaire : le branchement, le refus, ses outils, ce qui bouge de l'argent, une lecture arrivée au bon hôte avec la clé à sa place ; puis une redirection vers un autre hôte non suivie, deux titulaires appelés en même temps chacun chez lui, une clé retirée, une panne.

## Ce qui attend

- Les textes de la fenêtre de clé et les écrans de 26.8 : ceux de Julien. La carte de connexion porte `parCle: true` pour que l'app ouvre la fenêtre de clé au lieu du bouton.
- Les logos viennent de la même adresse que ceux des autres applications : à confirmer.
- La console : la carte `parCle` et la fenêtre de clé (26.8), avant toute ouverture.
- Ouvrir `APPLICATIONS_CLE` en `essai`, puis en `ouvert` : décision de Julien.
- Odoo répond à une clé retirée par un refus de connexion en XML-RPC, sans statut 401 : l'appel rend une erreur, la clé n'est pas effacée ni l'application passée à rebrancher.
- La fenêtre de clé de la famille « b » demande une adresse : son texte et son contrôle à l'écran (26.8), ceux de Julien.
