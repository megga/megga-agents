# Pipedrive dans le clone, et l'architecture pour Tania

Conception du 13.12.2026. Décision de Julien le même jour : Pipedrive se branche par le jeton d'API personnel du titulaire, collé dans la fenêtre des applications à clé.

## Pourquoi

Tania (Investissement Frontalier, chasse immobilière dans le bassin genevois) est la deuxième cliente d'Alix. Son CRM est Pipedrive. Elle veut qu'Alix reprenne le travail de son assistant dans Pipedrive, avec sa validation avant chaque geste sensible, et que le formulaire d'estimation de son nouveau site crée le prospect dans Pipedrive avec un e-mail de notification.

Le clone ne sait pas brancher Pipedrive aujourd'hui. La voie à bouton le refuse : il est absent de `clone/commun/applications-bouton.json`, parce que le fournisseur de connexions ne gère pas sa connexion. La voie à clé ne le porte pas : `APPLICATIONS_CLE` (`clone/commun/applications.ts`) compte quatorze applications, sans lui. Les quatre gestes CRM de la table (`atelier/gabarits/catalogue/_gestes.json`) ne connaissent que HubSpot.

Tout ce qui est écrit ici va dans `clone/`. Le noyau Python et le logiciel de Greg ne sont pas touchés.

## Buts

1. Un titulaire branche Pipedrive en collant son jeton d'API. Le modèle lit son compte ; chaque écriture est proposée.
2. Les quatre workflows CRM partagés (`repondre-prospect`, `relancer-prospect`, `revue-pipeline`, `fiche-avant-rendez-vous`) tournent sur Pipedrive comme sur HubSpot.
3. Les gestes dont l'immobilier a besoin existent : créer une affaire, la changer d'étape, poser une note, lire les champs propres au compte.
4. L'architecture de Tania est écrite, avec ce qui est décidé et ce qui attend son tableau des processus.

## Hors du lot

- Le rôle de visiteur, WhatsApp, le téléphone, le pack immobilier d'Alix sur le clone : après la réunion des workflows (à partir du 4 janvier 2027).
- Les webhooks de Pipedrive. Ils n'ont qu'une authentification HTTP Basic, sans signature, et un événement est perdu après dix échecs. Les routines lisent Pipedrive à heure fixe ; rien n'écoute.
- La boîte mail de Pipedrive (API v1, sans envoi). Les e-mails de Tania passent par sa connexion Google.
- L'application OAuth chez Pipedrive, écartée par Julien le 13.12.2026.
- Le site de Tania (WordPress, dépôt à part).

## Ce qui ferait échouer le lot même s'il marche

- Une écriture dans Pipedrive faite sans que le titulaire l'ait vue.
- Un morceau du jeton dans une réponse, un journal ou un message d'erreur.
- Un réglage propre à Tania écrit en dur dans le code commun : chaque client a ses étapes, ses champs, ses mots.

## Contraintes relevées

- Le jeton d'API personnel de Pipedrive donne tous les droits de l'utilisateur, sans portées. Il part dans l'en-tête `x-api-token`. Le sas du clone est donc la seule barrière entre lire et engager.
- La pièce `@activepieces/piece-pipedrive` 0.10.8 ne déclare que l'OAuth 2.0 : elle ne sert pas telle quelle avec un jeton.
- API v2 pour les affaires, les personnes, les organisations, les activités, les produits, les pipelines, les étapes, les champs et la recherche. Les notes et les fichiers restent en v1.
- Budget par jour : 30 000 jetons multipliés par le plan et le nombre de sièges. Une liste coûte 20, une recherche 40, une mise à jour 10. Rafale avec un jeton d'API : de 20 à 120 requêtes par 2 secondes selon le plan. Au-delà, 429 ; en insistant, 403.
- Les champs personnalisés portent une clé de 40 caractères propre à chaque compte, lue par les points d'accès `*Fields`.
- L'essai W3 (`clone/test/workflows-w3.test.ts`, ligne 97) interdit une deuxième application par famille dans la table. Cette règle du 08.12.2026 tombe pour la famille CRM.

## Approches

Pour l'intégration, trois voies ont été pesées.

A. Une intégration maison, courte, écrite dans `clone/applications/sources/pipedrive/` au format du cadre (comme Notion). Une quinzaine d'actions choisies, chacune classée `READ`, `SEARCH` ou `WRITE`, toutes sur `api.pipedrive.com`. Le code se relit en entier, les actions destructrices n'existent pas, le Worker de la famille « a » grossit peu.

B. Les sources de la pièce d'Activepieces, reprises et passées de l'OAuth au jeton. 61 actions arrivent d'un coup, dont les fusions et les suppressions, à relire une par une, avec un hôte lu dans le jeton OAuth (`api_domain`) qui n'existe pas avec un jeton d'API. Plus de surface que de besoin.

C. Les outils de Pipedrive chez le fournisseur de connexions, avec notre propre application OAuth. Écartée : c'est l'OAuth maison, mis de côté en W3 et refusé le 13.12.

Choix : A. Les licences restent simples (code de MEGGA, aucune bibliothèque nouvelle), et une action s'ajoute en un fichier le jour où Tania en demande une.

## Lot P1 : brancher Pipedrive et ouvrir les quatre workflows

### L'application à clé

Une entrée `pipedrive` dans `APPLICATIONS_CLE`, famille « a » :

- `genreCle: "SECRET_TEXT"`, un champ secret. Forme : 40 caractères, lettres minuscules et chiffres (à confirmer sur un vrai jeton avant de la fermer ; sinon la forme commune).
- `hotes: ["api.pipedrive.com"]`. Le jeton d'API est accepté sur cet hôte, sans le sous-domaine de l'entreprise.
- `sujet` en anglais : « sales CRM deals, persons, organizations, activities, notes, pipelines ».
- `logo: "pipedrive"`, à ajouter par `clone/outils/logos-applications.mjs`.

La vérification du jeton est une lecture sans effet : `GET /api/v1/users/me`. 2xx : gardé. 401 ou 403 : refusé. Elle vit dans l'`auth.validate` de l'intégration, pas dans `sondes.ts`.

### L'intégration

`clone/applications/sources/pipedrive/src/` : `index.ts`, `lib/auth.ts`, `lib/common.ts` (un seul client : `fetch`, en-tête `x-api-token`, erreurs avec leur statut), une action par fichier. Chargée à la demande dans `clone/applications/familles/a.ts`.

Actions du lot P1, toutes en API v2 :

| Action | Appel | Classe |
|---|---|---|
| `search_persons` | `GET /api/v2/persons/search` (terme, champ `email`, correspondance exacte) | SEARCH |
| `get_person` | `GET /api/v2/persons/{id}` | READ |
| `create_person` | `POST /api/v2/persons` (nom, e-mail) | WRITE |
| `list_deals` | `GET /api/v2/deals` (statut ouvert, 25 au plus, tri par mise à jour) | READ |
| `list_stages` | `GET /api/v2/stages` | READ |
| `create_activity` | `POST /api/v2/activities` (sujet, note, échéance, type) | WRITE |

Chaque action déclare `audience: "ai"` et un schéma d'entrée que le moteur sait rendre en JSON Schema. Aucune action de suppression ni de fusion. Aucun appel HTTP libre.

### La table des gestes

Les quatre gestes CRM gagnent une correspondance `pipedrive` :

| Geste | Outil | Champs |
|---|---|---|
| `crm__chercher_contact` | `search_persons` | `courriel` vers `email` ; la recherche exacte sur l'e-mail et la limite de 5 sont fixées dans l'action |
| `crm__creer_contact` | `create_person` | `courriel` vers `email`, `prenom` et `nom` vers `first_name` et `last_name` (l'action compose `name`) |
| `crm__creer_tache` | `create_activity` | `sujet` vers `subject`, `corps` vers `note`, `echeance` vers `due_date` ; libres `subject`, `note` ; le type `task` est fixé dans l'action (voir « L'échéance et le type ») |
| `crm__affaires` | `list_deals` | aucun champ ; affaires ouvertes, 25 au plus, les plus récentes d'abord, fixé dans l'action |

`list_deals` rend l'identifiant de l'étape, pas son nom. L'action joint le nom de l'étape (une lecture de `list_stages` dans le même appel ; le nom du pipeline vient en P2 avec `list_pipelines`) pour que `revue-pipeline` lise des mots. Le sas classe déjà « lire » une action à clé marquée lecture dont le nom dit une lecture (`clone/src/titulaire/tiers.ts`, autour de la ligne 95) : `list_deals` et `search_persons` passent sans rien déclarer de plus.

`revue-pipeline` pose aujourd'hui `application: "hubspot"` en constante (`_partages.json`, étape `affaires-prepare`). Avec Pipedrive seul, le pont répondrait « application demandée non connectée ». La constante est retirée, `metadata.version` passe à 2. Le pont choisit alors seul le CRM connecté ; avec deux CRM branchés, le workflow s'arrête et le dit. Nommer l'application au lancement attend P2. Choix de ma part.

#### L'échéance et le type

`relancer-prospect` fournit une date et « 09:00 ». Pipedrive lit `due_time` en UTC. P1 n'envoie que `due_date` : une tâche datée du bon jour vaut mieux qu'une heure décalée. L'heure viendra avec le fuseau du titulaire, s'il la demande. Choix de ma part.

Le type `task` existe par défaut dans tout compte Pipedrive, mais un compte peut le désactiver. P1 le fixe dans l'action ; si Pipedrive le refuse, l'erreur le dit au titulaire. Lire les types du compte coûterait une requête de plus à chaque tâche. Choix de ma part.

Quand un titulaire a branché HubSpot et Pipedrive, la règle du pont s'applique telle quelle (`clone/src/titulaire/workflows.ts`, autour de la ligne 1453) : une seule application connectée est retenue d'office ; deux, et le workflow s'arrête sur « plusieurs applications, préciser laquelle », jusqu'à ce que le titulaire en nomme une.

### Les essais

- Un faux Pipedrive dans `clone/test/faux-modeles.js`, qui n'accepte le jeton que dans `x-api-token`.
- `clone/test/applications-cle.test.ts` : branchement, refus d'un mauvais jeton, 401 qui efface la clé, lecture, écriture proposée, jeton jamais rendu.
- L'essai W3 : `pipedrive` retiré de la liste interdite, avec la raison en commentaire. Un essai nouveau, `workflows-pipedrive.test.ts`, joue les quatre workflows sur le faux Pipedrive.
- `garde-gestes` ne compare que les correspondances du fournisseur de connexions ; celles d'une application à clé sont dites et laissées. Rien à y changer. Les essais de l'intégration tiennent ce rôle : chaque outil nommé dans la table pour `pipedrive` doit exister dans l'intégration.
- `clone/outils/sorties-directes.mjs` et `licences-applications.mjs` passent sans exception nouvelle.

### Ce que le lot change en ligne

La PR se fusionne sur le faux Pipedrive. La forme du jeton reste la forme commune tant qu'un vrai jeton ne l'a pas confirmée. Le compte Pipedrive d'essai est un préalable à l'ouverture, pas à la fusion, comme pour les autres applications.

Rien ne change en ligne tant que `APPLICATIONS_CLE` reste fermé ou en essai pour la liste des titulaires. La doc `docs/clone-agent/27-applications-a-cle.md` gagne sa ligne dans « Les intégrations portées ».

## Lot P2 : les gestes de l'immobilier

Actions ajoutées à l'intégration :

| Action | Appel | Classe |
|---|---|---|
| `create_deal` | `POST /api/v2/deals` (titre, personne, pipeline, étape, valeur, devise) | WRITE |
| `update_deal_stage` | `PATCH /api/v2/deals/{id}` (étape seule) | WRITE |
| `get_deal` | `GET /api/v2/deals/{id}` | READ |
| `add_note` | `POST /api/v1/notes` (texte, affaire ou personne) | WRITE |
| `list_deal_fields`, `list_person_fields` | `GET /api/v2/dealFields`, `GET /api/v2/personFields` | READ |
| `list_pipelines` | `GET /api/v2/pipelines` | READ |
| `list_leads` | `GET /api/v1/leads` (non archivés, 25 au plus, les plus récents d'abord) | READ |

Gestes nouveaux dans la table, tous « engager » sauf la lecture : `crm__creer_affaire`, `crm__avancer_affaire`, `crm__noter`, `crm__lire_affaire`, `crm__prospects` (lecture des prospects entrants, `list_leads`). HubSpot reçoit la même correspondance quand son outil existe ; sinon le geste ne vaut que pour Pipedrive, ce que la table permet.

Les champs personnalisés : les actions de lecture rendent chaque champ sous son nom lisible, pas sous sa clé de 40 caractères. L'intégration lit la liste des champs dans l'appel et traduit. En écriture, P2 ne remplit que les champs standards ; un champ personnalisé en écriture attend le tableau de Tania, pour ne pas deviner lesquels comptent.

Le budget de Pipedrive : une routine qui lit les affaires chaque matin coûte 20 jetons plus 20 pour les étapes. Une borne par instance (les bornes existantes de `clone/src/titulaire/bornes.ts`) suffit ; un 429 rend « réessayer plus tard » au modèle, qui n'insiste pas.

### L'identifiant rendu par Pipedrive

`nouveau-prospect` doit passer l'identifiant de la personne qu'il vient de créer à `create_deal`, et `avancer-affaire` une étape lue à `update_deal_stage`. La table l'interdit aujourd'hui : une valeur lue ne remplit jamais un identifiant (`clone/commun/gestes.ts`, règle de W3, essais `workflows-w3.test.ts` lignes 110 à 118). Le titulaire ne connaît pas ces numéros. Deux issues :

1. Une règle nouvelle, étroite : un identifiant rendu par un outil déclaré de la même application, dans le même lancement, peut remplir un champ déclaré d'un autre outil de cette application (`create_person.id` vers `create_deal.person_id`). La paire est écrite dans la table, l'identifiant est un entier, l'aperçu montre le nom de la personne ou de l'étape à côté. Relecture de sécurité obligatoire.
2. Pas de chaîne : chaque workflow de P2 ne fait qu'une écriture, et le modèle enchaîne lui-même par les outils `t_…`, chaque écriture proposée. Aucune règle du sas ne bouge, mais `nouveau-prospect` n'existe plus comme workflow.

Décision de Julien du 13.12.2026 : la première. P1 n'en dépend pas.

Workflows nouveaux, écrits en données dans `atelier/gabarits/catalogue/_workflows/_partages.json` : `nouveau-prospect` (chercher la personne, la créer si elle manque, créer l'affaire, poser la tâche de rappel ; chaque écriture proposée) et `avancer-affaire` (lire l'affaire, proposer l'étape suivante, poser la note). Leurs noms et leurs textes visibles sont proposés à Julien avant d'être posés.

## Lot T : l'architecture de Tania

### Décidé

- Tania est un titulaire du clone, avec sa propre instance (Durable Object), sa clé de chiffrement et sa fiche. Rien n'est partagé avec Greg : ni base, ni fichier client, ni conteneur.
- Son agent s'appelle Alix. Le nom et la mascotte sont un réglage de son instance, pas un pack.
- Applications branchées : Pipedrive par jeton (ce document), Google Workspace par la connexion Google directe déjà en place pour Gmail, Drive et l'agenda.
- Tout geste dans Pipedrive ou par e-mail est proposé avant d'être fait, comme pour tout titulaire. C'est la validation qu'elle a demandée le 20.11 et le 11.12.
- Ses étapes, ses champs et ses mots sont lus dans son compte Pipedrive, jamais écrits dans le code.

### Le formulaire d'estimation du site

Le site écrit lui-même dans Pipedrive et envoie lui-même l'e-mail : le prospect ne doit pas dépendre de la disponibilité du clone, et le clone n'a pas d'entrée par API pour un tiers aujourd'hui. Côté site, un jeton d'API à part, gardé en secret du serveur, jamais dans la page. Le formulaire crée la personne, puis un prospect (« lead ») avec le bien décrit en note. Chez Pipedrive, un prospect n'est pas une affaire : il reste dans la boîte des prospects tant que Tania ne l'a pas qualifié, et son pipeline reste propre.

Alix voit le prospect par lecture : une routine du matin lit `crm__prospects` (P2), le lui présente et propose la suite, dont sa conversion en affaire. Ce choix est à moi ; l'autre voie, une entrée par API dans le clone appelée par le site, attend que le clone serve des entreprises.

### Ce qui attend

- Le tableau des processus de l'assistant (mandats, signature, visites, notaire, Drive, fiches, factures) et la réunion à partir du 4 janvier 2027 : chaque ligne du tableau devient un workflow en données, ou un geste nouveau.
- Le chat d'Alix sur le site, le téléphone, WhatsApp : ils demandent le rôle de visiteur sur le clone, qui n'existe pas. Lot à part, à planifier après la réunion.
- Le plan de Pipedrive de Tania et son nombre de sièges, qui fixent son budget de jetons.
- Un compte Pipedrive d'essai pour rejouer la table sur un vrai compte, comme pour les autres applications à l'ouverture du relais.

## Ordre et relectures

P1, puis P2, puis T quand le tableau arrive. P1 et P2 sont deux PR. Chacune touche des secrets et le sas : relecture du code et relecture de sécurité recommandées avant fusion, sur accord de Julien.

## Laissé à celui qui code

Le découpage des fichiers de l'intégration, la forme exacte des schémas d'entrée, les noms internes des essais, et la façon de joindre le nom de l'étape dans `list_deals`, tant que le nombre de requêtes par appel reste de deux au plus.
