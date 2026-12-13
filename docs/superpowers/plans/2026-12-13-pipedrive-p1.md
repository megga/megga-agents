# Pipedrive P1 : plan de réalisation

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**But :** un titulaire branche Pipedrive par son jeton d'API, et les quatre workflows CRM partagés tournent sur Pipedrive comme sur HubSpot.

**Architecture :** une intégration maison de six actions dans `clone/applications/sources/pipedrive/`, chargée par le Worker d'applications de la famille « a », déclarée dans `APPLICATIONS_CLE`. Les quatre gestes CRM de `_gestes.json` gagnent une correspondance `pipedrive`. `revue-pipeline` ne fige plus HubSpot.

**Pile :** TypeScript, Cloudflare Workers, vitest dans workerd (`@cloudflare/vitest-plugin`), `fetch` natif. Aucune dépendance nouvelle.

**Conception :** `docs/superpowers/specs/2026-12-13-pipedrive-design.md` (lot P1). À lire avec ce plan.

## Contraintes de tout le lot

- Tout le code va dans `clone/`, `atelier/gabarits/catalogue/` et `docs/`. Rien dans `noyau/`, `packs/`, ni dans un fichier client.
- Hôte unique : `api.pipedrive.com`, en https. Le jeton part dans l'en-tête `x-api-token`, jamais dans l'adresse.
- Aucune action de suppression ni de fusion. Aucun appel HTTP libre.
- Chaque écriture est classée `WRITE` : le sas la propose, elle ne part jamais seule.
- Aucun morceau du jeton dans une réponse ou une erreur (le moteur masque ; l'intégration ne recopie jamais ses en-têtes dans un message).
- Aucune bibliothèque nouvelle, ni `@activepieces/pieces-framework` : l'intégration est faite d'objets simples conformes à `Integration` (`clone/applications/src/moteur.ts`, lignes 9 à 35).
- Forme du jeton : la forme commune (pas de champ `forme`) tant qu'un vrai jeton ne l'a pas confirmée.
- Les messages d'erreur de l'intégration vont au modèle : en anglais, courts, sans donnée du compte.
- Commentaires du code en français, dans le style des fichiers voisins. Textes visibles du produit : aucun dans ce lot.
- Commits en français, avec la ligne d'attribution habituelle. Ni fusion ni déploiement.
- Les formes des requêtes et des réponses de Pipedrive écrites ici viennent de sa documentation (API v2, relue le 13.12.2026). Avant de coder une action, relire sa page sur `developers.pipedrive.com/docs/api/v1` ; si la page contredit ce plan, la page gagne, et l'écart est noté dans le message de commit.

## Points de relecture

1. Pipedrive répond 429 : le modèle lit « rate limit reached, try again later », la clé reste, l'issue n'est pas « incertain ». Essai en tâche 1.
2. Une personne créée sans prénom ni nom : Pipedrive exige `name` ; il vaut alors l'adresse e-mail. Essai en tâche 1.
3. Une affaire dont l'étape n'est plus dans la liste des étapes : elle sort avec son `stage_id`, sans nom, sans erreur. Essai en tâche 1.
4. Un éditeur qui recopie le jeton dans son erreur : `[clé]` à la place. Essai en tâche 1.
5. HubSpot et Pipedrive branchés ensemble : `revue-pipeline` s'arrête sur « plusieurs applications, préciser laquelle », rien ne part. Essai en tâche 2.

---

### Tâche 1 : l'application à clé Pipedrive

**Fichiers :**
- Créer : `clone/applications/sources/pipedrive/src/index.ts` (l'intégration : `auth` et `actions()`)
- Créer : `clone/applications/sources/pipedrive/src/client.ts` (le seul endroit qui appelle `fetch`)
- Créer : `clone/applications/sources/pipedrive/src/actions.ts` (les six actions)
- Modifier : `clone/applications/familles/a.ts` (une ligne `pipedrive`)
- Modifier : `clone/commun/applications.ts` (une entrée dans `APPLICATIONS_CLE`, après `folk`)
- Modifier : `clone/test/faux-modeles.js` (le faux Pipedrive, à côté de Close et de folk, lignes 2224 à 2251)
- Essai : `clone/test/applications-cle.test.ts` (un cas dans `LOT`, et un `describe("Pipedrive")`)

**Interfaces :**
- Produit, pour la tâche 2, les noms d'action et leurs champs :

| Action | Classe | Champs (`props`) | Requête |
|---|---|---|---|
| `search_persons` | SEARCH | `email` (SHORT_TEXT, requis) | `GET /api/v2/persons/search?term=<email>&fields=email&exact_match=true&limit=5` |
| `get_person` | READ | `id` (NUMBER, requis) | `GET /api/v2/persons/<id>` |
| `create_person` | WRITE | `email` (SHORT_TEXT, requis), `first_name`, `last_name` (SHORT_TEXT) | `POST /api/v2/persons` corps `{ name, emails: [{ value, primary: true }] }` |
| `list_deals` | READ | aucun | `GET /api/v2/deals?status=open&limit=25&sort_by=update_time&sort_direction=desc`, puis `GET /api/v2/stages` |
| `list_stages` | READ | aucun | `GET /api/v2/stages` |
| `create_activity` | WRITE | `subject` (SHORT_TEXT, requis), `note` (LONG_TEXT), `due_date` (SHORT_TEXT, requis) | `POST /api/v2/activities` corps `{ subject, note, due_date, type: "task" }` |

- `client.ts` : `export async function pipedrive(jeton: string, methode: "GET" | "POST", chemin: string, corps?: unknown): Promise<unknown>`. Rend le JSON de la réponse. Sur un statut hors 2xx, lève `Object.assign(new Error(message), { status })` où `message` vaut `"Pipedrive rate limit reached, try again later"` pour 429 et `"Pipedrive error <statut>"` sinon, suivi du champ `error` de la réponse s'il est un texte, coupé à 300 signes.
- `index.ts` : `export const pipedrive: Integration` avec `auth: { type: "SECRET_TEXT", validate }`. `validate` fait `GET /api/v1/users/me` : 2xx rend `{ valid: true }`, 401 ou 403 `{ valid: false }`, tout autre statut relance l'erreur avec son `status` (le moteur en fait « injoignable »).
- Le jeton d'une action se lit dans `ctx.auth.secret_text` (`valeurAuth`, moteur.ts).
- Chaque action porte `audience: "ai"`, une `description` en anglais d'une phrase, et sa `classification`.

Décisions que les signatures ne disent pas :
- `create_person` : `name` vaut `first_name` et `last_name` joints par une espace, blancs ôtés ; vide, il vaut `email`.
- `create_activity` : `due_date` ne garde que ses dix premiers signes, qui doivent avoir la forme `AAAA-MM-JJ` ; sinon l'action lève `"due_date must be YYYY-MM-DD"` avant tout appel. Aucune heure n'est envoyée.
- `list_deals` rend, pour chaque affaire, `id`, `title`, `value`, `currency`, `stage_id`, `stage` (le nom de l'étape, absent si l'étape n'est pas dans la liste), `pipeline_id`, `expected_close_date`, `update_time`. Rien d'autre : ni les champs personnalisés (clés de 40 caractères), ni le propriétaire. Deux requêtes au plus par appel.
- `search_persons` rend `data.items[].item` réduit à `id`, `name`, `emails`, `organization` (son nom).
- Entrée du catalogue : `id: "pipedrive"`, `nom: "Pipedrive"`, `famille: "a"`, `genreCle: "SECRET_TEXT"`, `champs: [{ nom: "secret_text", secret: true }]`, `sujet: "sales CRM deals, persons, organizations, activities, notes, pipelines"`, `logo: "pipedrive"`, `hotes: ["api.pipedrive.com"]`.

- [ ] **Étape 1 : le faux Pipedrive**

Dans `clone/test/faux-modeles.js`, sur le modèle de Close : l'hôte `api.pipedrive.com` avec `cle: "a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a7b8c9d0"`, lue dans l'en-tête `x-api-token` seulement. Routes :
- `GET /api/v1/users/me` : `{ success: true, data: { id: 1, name: "Ada" } }`
- `GET /api/v2/stages` : `{ success: true, data: [{ id: 7, name: "ETAPE_ESSAI_PIPEDRIVE", pipeline_id: 1 }] }`
- `GET /api/v2/deals` : deux affaires, `{ id: 11, title: "Affaire essai", value: 1000, currency: "USD", stage_id: 7, pipeline_id: 1, update_time: "2026-12-12T09:00:00Z", abc0123456789abc0123456789abc0123456789a: "champ perso" }` et `{ id: 12, title: "Sans étape", value: 0, currency: "EUR", stage_id: 99, pipeline_id: 1 }`
- `GET /api/v2/persons/search` : rend la personne `{ id: 5, name: "Ada Essai", emails: ["ada@exemple.fr"] }` sous `data.items[0].item` quand `term` vaut `ada@exemple.fr`, `fields` vaut `email` et `exact_match` vaut `true` ; sinon `items: []`
- `POST /api/v2/persons` et `POST /api/v2/activities` : rendent le corps reçu sous `data`, avec `id: 21`
- `applis.echo` : 400 avec `{ error: "bad token " + <en-tête x-api-token> }` ; `applis.limite` : 429 sur toute route de l'hôte.

- [ ] **Étape 2 : les essais qui échouent**

Dans `LOT` (`applications-cle.test.ts`) :

```ts
{
  id: "pipedrive",
  cle: { secret_text: "a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a7b8c9d0" },
  autre: { secret_text: "0000000000000000000000000000000000000001" },
  malFormee: { secret_text: "jeton.pipedrive.essai1" },
  hote: "api.pipedrive.com",
  verification: "/api/v1/users/me",
  offertes: 6,
  lecture: { action: "list_stages", arguments: {}, chemin: "/api/v2/stages", marque: "ETAPE_ESSAI_PIPEDRIVE" },
},
```

Un `describe("Pipedrive (P1)")` avec ces essais, écrits avec les aides du fichier (`inscrire`, `appel`, `journal`, `dans`, et l'appel direct du Worker par `env.APPLICATIONS_ESSAI` comme l'essai de la ligne 350) :

- « le jeton part dans x-api-token, jamais dans l'adresse » : après `list_stages`, le journal du faux montre l'hôte `api.pipedrive.com` et aucune adresse contenant `api_token` ni le jeton.
- « les six actions, et rien qui supprime ou fusionne » : la liste des outils vaut exactement `["create_activity", "create_person", "get_person", "list_deals", "list_stages", "search_persons"]` ; `readOnlyHint` est vrai pour les quatre lectures, faux pour les deux écritures.
- « une lecture part seule, une écriture est proposée » : par le sas, `list_deals` rend son résultat ; `create_person` laisse une proposition en attente et le faux n'a reçu aucun `POST`.
- « list_deals : le nom de l'étape joint, l'étape inconnue laissée, aucun champ personnalisé » : la réponse contient `"stage":"ETAPE_ESSAI_PIPEDRIVE"`, l'affaire 12 n'a pas de clé `stage`, et le texte ne contient ni `abc0123456789abc0123456789abc0123456789a` ni `champ perso`.
- « create_person sans prénom ni nom : name vaut l'adresse » : le corps reçu par le faux est `{ name: "ada@exemple.fr", emails: [{ value: "ada@exemple.fr", primary: true }] }` ; avec `first_name: "Ada"`, `last_name: "Essai"`, `name` vaut `"Ada Essai"`.
- « create_activity : la date seule, le type task » : `due_date: "2026-12-20T09:00:00+01:00"` arrive `"2026-12-20"`, `type` vaut `"task"`, aucun `due_time` ; `due_date: "demain"` rend une erreur et rien ne part.
- « 429 : réessayer plus tard, la clé gardée » : avec `applis.limite`, la réponse porte `erreur: true` et un texte qui contient `try again later` ; la ligne `k-pipedrive` existe toujours avec sa `connexion_c`.
- « un éditeur qui recopie le jeton : [clé] » : avec `applis.echo`, le texte rendu contient `[clé]` et jamais `a1b2c3d4`.
- « 401 pendant un appel : à rebrancher » : comme l'essai Close de la ligne 841.

- [ ] **Étape 3 : les voir échouer**

Lancer, depuis `clone/` : `npm run construire-applications && npx vitest run test/applications-cle.test.ts -t "pipedrive|Pipedrive"`
Attendu : échec, `applicationCle("pipedrive")` rend `undefined`.

- [ ] **Étape 4 : écrire `client.ts`, `actions.ts`, `index.ts`, l'entrée du catalogue et la ligne de `familles/a.ts`**

`familles/a.ts` : `pipedrive: async () => (await import("../sources/pipedrive/src/index")).pipedrive,`. Mettre à jour le commentaire d'en-tête du fichier (deux intégrations faites ici : Notion et Pipedrive).

- [ ] **Étape 5 : les voir passer, avec le reste**

Lancer : `npm run typecheck && npm run construire-applications && npx vitest run test/applications-cle.test.ts`
Attendu : tout passe. Si un essai du fichier compte les applications du catalogue ou de la famille « a », le mettre à jour avec le nouveau compte.

- [ ] **Étape 6 : commit**

```bash
git add clone/applications/sources/pipedrive clone/applications/familles/a.ts clone/commun/applications.ts clone/test/faux-modeles.js clone/test/applications-cle.test.ts
git commit -m "Pipedrive : l'application à clé, six actions, par le jeton d'API"
```

---

### Tâche 2 : les gestes CRM et les quatre workflows sur Pipedrive

**Fichiers :**
- Modifier : `atelier/gabarits/catalogue/_gestes.json` (quatre correspondances `pipedrive`)
- Modifier : `atelier/gabarits/catalogue/_workflows/_partages.json` (`revue-pipeline`)
- Modifier : `clone/test/workflows-w3.test.ts` (ligne 97)
- Créer : `clone/test/workflows-pipedrive.test.ts`
- Modifier au besoin : `clone/commun/gestes.ts` (seulement si `lireGestes` refuse une correspondance ci-dessous ; alors l'étendre au plus juste, avec son essai)

**Interfaces :**
- Consomme les actions et les champs de la tâche 1.
- Correspondances à écrire (sans `version` : une application à clé n'en porte pas, comme `woocommerce`) :

```json
"crm__chercher_contact": { "pipedrive": { "outil": "search_persons", "champs": { "courriel": "email" } } }
"crm__creer_contact":    { "pipedrive": { "outil": "create_person", "champs": { "courriel": "email", "prenom": "first_name", "nom": "last_name" } } }
"crm__creer_tache":      { "pipedrive": { "outil": "create_activity", "champs": { "sujet": "subject", "corps": "note", "echeance": "due_date" }, "libres": ["subject", "note"] } }
"crm__affaires":         { "pipedrive": { "outil": "list_deals", "champs": {} } }
```

- `revue-pipeline` : l'étape `affaires-prepare` (qui pose `application: "hubspot"`) est retirée, et `metadata.version` passe à 2. Le pont choisit seul l'application CRM connectée (`clone/src/titulaire/workflows.ts`, lignes 1452 à 1458). Aucun champ `application` n'est ajouté à l'entrée dans ce lot.

- [ ] **Étape 1 : les essais qui échouent**

`clone/test/workflows-pipedrive.test.ts`, sur le modèle de `workflows-w3.test.ts` (aides `titulaireAvec`, `lancerPar`, `propositions`, `lignes`), avec un titulaire qui a branché Pipedrive par clé (`POST /applications/cle`, le jeton du faux) :

- « la table : chaque outil nommé pour pipedrive existe dans l'intégration » : pour chaque geste de `lireGestes(table)` qui a `applications.pipedrive`, son `outil` est dans la liste des outils rendue par le Worker de la famille « a ».
- « repondre-prospect : le contact proposé dans Pipedrive » : une proposition en attente dont l'outil se termine par `k-pipedrive__create_person` ; aucun `POST` reçu par le faux.
- « relancer-prospect : la personne cherchée, la tâche proposée avec sa date seule » : le faux a reçu `GET /api/v2/persons/search` ; la proposition `create_activity` porte un `due_date` de dix signes.
- « fiche-avant-rendez-vous : la recherche part vers Pipedrive » : le faux a reçu la recherche avec `exact_match=true`.
- « revue-pipeline : les affaires lues dans Pipedrive, avec le nom de l'étape » : le résumé envoyé au titulaire est bâti sur un contenu qui porte `ETAPE_ESSAI_PIPEDRIVE` ; le faux n'a reçu que des `GET`.
- « revue-pipeline avec HubSpot seul : inchangé » : l'outil appelé reste `HUBSPOT_LIST_DEALS`.
- « HubSpot et Pipedrive branchés : revue-pipeline s'arrête, rien ne part » : l'échec porte `pont_plusieurs`, et ni le faux Pipedrive ni le faux fournisseur n'ont reçu d'appel d'affaires.

Dans `workflows-w3.test.ts`, ligne 97 : retirer `pipedrive` de l'expression, et remplacer le commentaire par « Ni Xero, ni Shopify. Une deuxième application par famille : seulement Pipedrive pour le CRM (décision du 13.12.2026). »

- [ ] **Étape 2 : les voir échouer**

Lancer : `npx vitest run test/workflows-pipedrive.test.ts test/workflows-w3.test.ts`
Attendu : `workflows-pipedrive` échoue (aucune correspondance `pipedrive`) ; `workflows-w3` passe encore.

- [ ] **Étape 3 : écrire les quatre correspondances et modifier `revue-pipeline`**

Si `lireGestes` refuse `libres: ["subject", "note"]` pour une application à clé ou une correspondance sans champ, lire la règle dans `clone/commun/gestes.ts` (autour des lignes 55 et 1047) et suivre la forme que prend `woocommerce` ; ne rien assouplir.

- [ ] **Étape 4 : tout voir passer**

Lancer : `npx vitest run test/workflows-pipedrive.test.ts test/workflows-w2.test.ts test/workflows-w3.test.ts test/workflows-w5.test.ts test/workflows-w6.test.ts`
Attendu : tout passe. Un essai qui fige la version 1 de `revue-pipeline` ou son nombre d'étapes se met à jour avec la raison en commentaire.

- [ ] **Étape 5 : commit**

```bash
git add atelier/gabarits/catalogue/_gestes.json atelier/gabarits/catalogue/_workflows/_partages.json clone/test/workflows-pipedrive.test.ts clone/test/workflows-w3.test.ts clone/commun/gestes.ts
git commit -m "Pipedrive : les quatre gestes CRM, revue-pipeline sans application figée"
```

---

### Tâche 3 : les gardes, le logo et la doc

**Fichiers :**
- Régénérer : `clone/applications/LICENCES.md`, `clone/applications/src/licences.ts`
- Régénérer : `clone/commun/logos.json`, `console/public/logos/pipedrive.*`
- Modifier : `docs/clone-agent/27-applications-a-cle.md`

- [ ] **Étape 1 : les licences et les sorties directes**

Lancer, depuis `clone/` : `node outils/licences-applications.mjs && node outils/licences-applications.mjs --verifier && node outils/sorties-directes.mjs`
Attendu : sortie 0 partout, sans exception nouvelle dans `CONNUES`. L'intégration n'apporte aucun paquet : `LICENCES.md` ne doit gagner aucune ligne. S'il en gagne une, s'arrêter et le dire.

- [ ] **Étape 2 : le logo**

Lancer : `node outils/logos-applications.mjs` (il télécharge les logos depuis leur adresse publique, sans clé).
Attendu : `"pipedrive"` dans `clone/commun/logos.json`, un fichier `console/public/logos/pipedrive.svg` ou `.png`, et aucun autre logo changé. Si d'autres logos bougent, ne garder dans le commit que Pipedrive et le manifeste. Si Pipedrive tombe dans « absents », le dire : la carte montrera l'initiale.

- [ ] **Étape 3 : la doc**

Dans `docs/clone-agent/27-applications-a-cle.md`, tableau « Les intégrations portées », une ligne :

`| Pipedrive | intégration de MEGGA, écrite ici (six actions) | jeton d'API personnel, forme commune | lecture ; écriture proposée |`

Et, sous le tableau, un paragraphe de trois phrases : la pièce publiée ne connaît que l'OAuth ; le jeton part dans `x-api-token` vers `api.pipedrive.com` seul ; le jeton n'a pas de portées, le sas est la seule barrière.

- [ ] **Étape 4 : la suite entière**

Lancer : `npm run typecheck && npm test`
Attendu : tout passe (`secret-26-1.test.ts` compris, qui rappelle de relancer les logos).

- [ ] **Étape 5 : commit**

```bash
git add clone/applications/LICENCES.md clone/applications/src/licences.ts clone/commun/logos.json console/public/logos docs/clone-agent/27-applications-a-cle.md
git commit -m "Pipedrive : licences, logo et doc des applications à clé"
```

---

## Après les trois tâches

Pousser la branche et ouvrir la PR. Le lot touche un secret et le sas : dire à Julien qu'une relecture du code et une relecture de sécurité sont recommandées, et attendre son accord avant de les lancer. Ni fusion ni déploiement sans lui.

Limite connue, à écrire dans la PR : un titulaire qui a HubSpot et Pipedrive branchés ne peut pas lancer `revue-pipeline` en routine tant que le workflow ne sait pas nommer l'application (P2).

## Après les relectures du 13.12.2026

Les relectures du code et de sécurité ont changé six points du plan, dans la même PR :

- les quatre workflows CRM prennent l'application nommée par le titulaire au lancement ; sans elle et avec deux CRM, le lancement est refusé avant toute étape (le point 5 de relecture et l'essai « revue-pipeline s'arrête » sont remplacés) ;
- `create_person` cherche l'adresse avant de créer et rend un 409 si elle existe, comme HubSpot ;
- `create_activity` passe par les écritures contrôlées : l'échéance part au jour local du titulaire, le sujet et la note sont contrôlés ;
- la vérification lit `GET /v1/users/me`, au chemin du client officiel, et n'accepte qu'une réponse qui porte l'identifiant de l'utilisateur ;
- `list_deals` lit les affaires et 500 étapes au plus en parallèle, et rend les affaires sans nom d'étape si les étapes manquent ;
- le message du 429 dit au modèle de ne plus appeler Pipedrive dans la tâche.
