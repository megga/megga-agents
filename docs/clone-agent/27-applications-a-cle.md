# 27. Les applications à clé d'API

Sous-lot 26.4 du plan 26, repris par nous le 07.12.2026 (décision de Julien). Composio accepte 134 applications sur 1 841 ; 1 367 demandent une clé d'API. Les intégrations libres d'Activepieces (licence MIT) deviennent la seconde voie pour ces applications : le titulaire colle sa clé, nos Workers la passent à l'intégration le temps d'un appel. Les applications à bouton (OAuth) restent chez Composio.

Ni Composio ni Activepieces ne sont nommés dans un texte vu par le client. Le client ne voit que le nom de l'application.

## Le chemin d'un appel

```
instance du titulaire ──RPC──▶ relais ──RPC──▶ megga-clone-applications-a (Applications)
      (clé chiffrée)          (contrôle,         (intégration chargée à la demande,
                               journal court)     clé le temps d'un appel)
```

- `clone/commun/applications.ts` tient le catalogue (`APPLICATIONS_CLE`) : l'identifiant, le nom, la famille, le genre de clé (`SECRET_TEXT` ou `CUSTOM_AUTH`), les champs, le sujet donné au modèle, `lectureSeule`. Une application n'y entre qu'avec son intégration dans un Worker d'applications.
- Un Worker d'applications par famille (`clone/applications/a.jsonc`, `familles/a.ts`). Seul le relais le lie (service binding `APPLICATIONS_A`, point d'entrée `Applications`) ; il n'a ni adresse publique (`workers_dev` et `preview_urls` à `false`), ni journal (`observability` coupée), ni secret.
- Le relais (`clone/relais/src/applications.ts`) refait chaque contrôle (nom d'action, forme de la clé, taille des arguments), ne laisse passer que les messages d'erreur connus, et ne journalise que `{application, appel, issue}`. Jamais la clé, jamais les arguments, jamais la réponse.

## La clé du titulaire

- Elle arrive par `POST /applications/cle` (`{application, cle}`), en mode strict, une fois l'application permise (`APPLICATIONS_CLE` : `ferme` aujourd'hui, `essai` pour la liste `APPLICATIONS_CLE_TITULAIRES`, `ouvert` pour tous).
- `cleValide` refuse tout ce qui n'a pas exactement les champs de l'application, chacun de 8 à 500 caractères imprimables sans espace.
- Avant d'être gardée, elle est vérifiée chez l'éditeur par l'intégration (`auth.validate`, 20 s). Refusée : rien n'est gardé, le compteur `cles_refusees` monte, la réponse dit seulement « clé refusée par l'application ».
- Gardée chiffrée dans `serveurs.connexion_c`, avec la clé de chiffrement du titulaire (AES-GCM, étiquette `serveurs:connexion`), comme les connexions des serveurs MCP. Ligne `k-<application>` dans la table des serveurs.
- Relue et déchiffrée à chaque appel, passée au relais pour cet appel seul. Le Worker d'applications ne garde rien.
- Une réponse 401 de l'éditeur efface la clé (`connexion_c` à `NULL`), passe la ligne à rebrancher, prévient le titulaire (« Stripe : la connexion est à refaire. ») et repose la carte de connexion. Un 403 rend « accès refusé » sans rien effacer.
- Retirer l'application efface la ligne. Rien à révoquer chez l'éditeur : la clé appartient au titulaire, qui la retire chez lui.
- Aucun morceau de la clé ne revient : le moteur remplace chaque valeur de la clé par `[clé]` dans les réponses et les messages d'erreur, et coupe la console du Worker (le client HTTP d'Activepieces journalisait un début de clé Stripe).

## Le sas

Chaque action devient un outil `t_…`, servi par `executerOutil` et le même sas que les serveurs MCP et Composio.

- Le classement d'Activepieces (`READ`, `SEARCH`, `WRITE`, `DESTRUCTIVE`) devient les marques `readOnlyHint` et `destructiveHint`. `genreTiers` les lit comme celles de Composio : une lecture marquée passe encore par `lectureComposio` (le plancher de MEGGA), qui renvoie vers « engager » tout nom qui ressemble à un paiement, un remboursement, un virement, une suppression.
- Les écritures et les destructions sont proposées au titulaire, jamais faites seules.
- `lectureSeule` ne garde que les lectures. Stripe est en lecture seule, comme le service Stripe décidé le 23.11.2026 : `list_customers`, `get_invoice` et les autres lectures passent ; le solde, les remboursements, les virements et les paiements tombent sous le plancher et sont retirés.
- Seulement les actions faites pour un agent quand l'intégration en a (`audience: "ai"`), jamais `custom_api_call` (un appel HTTP libre vers l'éditeur). Une action dont un champ obligatoire ne se remplit pas en JSON Schema (liste lue chez l'éditeur, fichier) n'est pas offerte.
- Les résultats passent par la passerelle comme les autres : les noms propres sont pseudonymisés avant le modèle. Texte rendu au plus long : 20 000 caractères.
- Une action sans réponse en 60 s, ou un 408, 500, 502, 504 de l'éditeur, rend « incertain » : le modèle ne la refait pas.

## Les intégrations portées

| Application | Intégration | Clé | Accès |
|---|---|---|---|
| Stripe | `@activepieces/piece-stripe` 0.9.2 (paquet publié) | clé secrète ou restreinte (`rk_…` conseillée) | lecture seule |
| Notion | sources de la piece Notion 0.8.4, refaites ici | secret d'intégration interne | lecture ; écriture proposée |

Notion publiée ne tourne pas dans workerd : `@notionhq/client` appelle `node-fetch`, et le cadre publié 0.32.0 n'exporte pas quatre noms que la piece lit (`AppConnectionType`, `isNil`, `MarkdownVariant`, `PieceCategory`) et perd le classement des actions. Les sources sont gardées dans `clone/applications/sources/notion/` (commit `ecf66c6bd89d2179c2d6898cfbb7c86eeb399ce4` d'Activepieces, sans les essais ni les traductions). Deux alias de wrangler suffisent :

- `node-fetch` vers `src/fetch-natif.ts`, le `fetch` de workerd ;
- `@activepieces/pieces-framework` vers `src/cadre.ts`, le cadre publié plus les quatre noms et un `createAction` qui garde `classification`.

## Le démarrage

Chaque intégration se charge à la demande (`import()` dans `familles/a.ts`), à son premier appel. Mesures du 07.12.2026, en local (`wrangler check startup`, workerd) :

| Worker | Taille | Gzip | CPU au démarrage |
|---|---|---|---|
| famille a (Stripe, Notion), tout chargé au démarrage | 4,9 Mo | 736 Ko | 37 ms |
| famille a, chargement à la demande | 4,1 Mo | 637 Ko | 21 à 30 ms |
| essai à sept intégrations, chargement à la demande | 15,1 Mo | 2,5 Mo | 15 ms |

Le 07.12.2026, avec l'accord de Julien, les deux mêmes Workers ont été déployés à part (`megga-essai-demarrage-a` et `-sept`, sans secret, supprimés le jour même). Cloudflare a mesuré 11 ms de démarrage pour la famille a et 10 ms pour sept intégrations. Mesurée depuis le Mac de développement, la réponse sans intégration arrive en 0,09 à 0,16 s. Le premier chargement d'une intégration, liste des actions comprise, répond en 0,1 à 0,9 s ; les appels suivants en 0,1 à 0,6 s, selon l'isolat qui répond :

| Intégration | Actions offertes | Réponses mesurées (3 appels) |
|---|---|---|
| Stripe | 79 | 0,17 à 0,66 s |
| Notion | 22 | 0,09 à 0,63 s |
| HubSpot | 9 | 0,31 à 0,86 s |
| QuickBooks | 7 | 0,10 à 0,18 s |
| Shopify | 264 | 0,17 à 0,24 s |
| Slack | 43 | 0,18 à 0,28 s |
| Pipedrive | 32 | 0,10 à 0,27 s |

Un Worker payant accepte 10 Mo compressés. La taille fixe donc le nombre d'intégrations par famille, pas le démarrage.

## Les licences

`clone/outils/licences-applications.mjs` construit chaque famille avec le métafichier d'esbuild et liste les paquets vraiment pris. Il écrit `clone/applications/LICENCES.md` et `clone/applications/src/licences.ts` (les avis entiers, servis par `licences()` du Worker). Seules MIT, ISC, BSD-2, BSD-3, Apache-2.0 et 0BSD passent. Les paquets d'Activepieces n'ont pas de fichier de licence : leur avis est celui du dépôt d'origine (`sources/LICENSE-activepieces`), hors `packages/ee`, que nous n'utilisons pas. `--verifier` tourne dans les essais et échoue si l'un des deux fichiers n'est plus à jour.

## Les dépendances

Versions exactes dans `clone/package.json`. `npm audit` trouvait 8 failles hautes et 1 critique dans les dépendances d'Activepieces ; les `overrides` (axios 1.22.0, zod 4.6.7, form-data 4.0.6, nanoid 3.3.20, deepmerge-ts 8.0.2, expr-eval remplacé par expr-eval-fork 3.0.3) les ferment. Il en reste 9 basses ou moyennes. Limite : la piece Stripe publiée embarque son propre axios déjà assemblé, que les `overrides` ne touchent pas. Une piece refaite depuis ses sources, comme Notion, n'a pas ce défaut.

## Les appels réels

Le 07.12.2026, une clé restreinte de test (« MEGGA essai 26.4 », lecture seule, compte de test de MEGGA) a été passée au Worker de la famille a par un banc local (`wrangler dev`, liaison de service comme en production). La clé n'a été ni affichée ni journalisée : le journal du banc ne la contient pas.

| Appel | Résultat | Temps |
|---|---|---|
| `verifier` | clé acceptée | 0,41 s |
| `outils` | 79 actions | |
| `list_customers` | la liste des clients de test | 0,26 s |
| `retrieve_balance` | le solde de test | 0,36 s |
| `get_invoice` d'une facture inconnue | erreur 404 de Stripe, rendue au modèle | 0,20 s |
| `create_customer_ai` | « accès refusé » (la clé ne peut pas écrire) | |

Aucune réponse ne contient la clé. Dans le clone, `retrieve_balance` et les écritures n'arrivent même pas au modèle (lecture seule et plancher) ; le banc appelle le Worker directement pour éprouver les chemins d'erreur.

Le même jour, une connexion interne Notion de test (« MEGGA essai 26.4 », jeton à 7 jours, espace MEGGA) n'avait accès qu'à une page d'essai du même nom.

| Appel | Résultat | Temps |
|---|---|---|
| `verifier` | jeton accepté | 0,65 s |
| `outils` | 22 actions | |
| `notion_search` | la page d'essai trouvée | 0,56 s |
| `notion_get_page` | la page lue | 0,28 s |
| `notion_append_to_page` | une ligne ajoutée à la page | 0,48 s |
| `notion_get_block_children` | le contenu relu, ligne comprise | 0,32 s |
| `notion_get_page` avant le partage | « page non partagée avec l'intégration », rendue au modèle | 0,26 s |

Aucune réponse ne contient le jeton, et le journal du banc non plus. L'écriture passe ici parce que le banc appelle le Worker directement ; dans le clone, `notion_append_to_page` est proposée au titulaire avant d'être faite.

## Le déploiement

`deployer-clone.yml` déploie `applications/a.jsonc` avant le relais, qui le lie. Les essais construisent la famille (`npm run construire-applications`) et la font tourner dans vitest derrière de faux Stripe et Notion (`test/faux-modeles.js`). `test/applications-cle.test.ts` couvre le branchement, le refus, la lecture seule, la lecture et l'écriture proposée de Notion, la clé retirée, la panne, le retrait, la carte et les licences.

## Ce qui attend

- Les textes de la fenêtre de clé et les écrans de 26.8 : ceux de Julien. La carte de connexion porte `parCle: true` pour que l'app ouvre la fenêtre de clé au lieu du bouton.
- Les logos viennent de la même adresse que ceux des autres applications : à confirmer.
- Ouvrir `APPLICATIONS_CLE` en `essai`, puis en `ouvert` : décision de Julien.
