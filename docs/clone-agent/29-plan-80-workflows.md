# 29. Le plan : 80 workflows, 100 à 120 applications

Plan du 13.12.2026, à relire par Julien avant tout code. Rien n'est écrit ni déployé avant son accord.

Il est tiré de cinq études du même jour, en lecture seule, sur `main` (e5754bc3) : quatre par groupe de familles, avec les définitions des spécialistes, et une sur le coût mesuré d'un ajout dans l'historique du dépôt. Deux relectures à l'aveugle l'ont ensuite repris, l'une sur l'architecture, l'autre sur les données. Chaque constat de code cité ici a été relu dans le fichier. Ce qui reste supposé est dit supposé.

## 1. Le point de départ, compté

| | Aujourd'hui | Cible |
|---|---|---|
| Workflows partagés | 70 après W17 (44 au départ, 54 après W14, 61 comptés dans `_partages` après W15, 65 après W16), plus un propre au comptable | 80 à 86, et une réserve de 16 |
| Spécialistes avec un workflow | 194 sur 283 ; 210 après le bloc R ; non recompté après W16, aucun spécialiste nouveau dans W17 | environ 235 ; 47 restent des conseillers |
| Spécialistes avec un workflow offert aux agents | 87 ; 90 après le bloc R | à recompter au rattachement final |
| Gestes | 54 après W17, sur 19 familles (41 avant W15, 45 après, 49 après W16) | environ 70, sur 21 familles ; 90 sur 24 avec la réserve |
| Applications qui portent un geste | 50 après A4 (20 au départ, 26 après le bloc N, 34 après A1, 42 après A2, inchangé après W16 et W17, 44 après A3) | 100 à 120 |
| Gestes portés par une seule application | 23 sur 54 après A4 (25 sur 54 après W17, 24 sur 49 après A3, 37 au départ, 29 sur 41 après A1 et A2, 28 sur 45 après W15, 28 sur 49 après W16) | aucun |

Les deux voies de connexion sont fermées en production (leurs deux interrupteurs sont à `ferme` dans `clone/wrangler.jsonc`). Aucun geste n'a encore tourné pour un vrai titulaire, et W11, W12 et W13 sont déployés sans un seul appel réel.

## 2. Ce que les études et les relectures ont trouvé

**L'application est écrite en dur dans 23 workflows.** Leur graphe pose `application` comme une constante, et le chargement refuse toute autre source (`clone/commun/workflows.ts:506`). Seuls les quatre workflows du CRM la laissent choisir au lancement. Brancher Brevo sur les gestes de l'e-mailing ne change donc rien : `resultats-campagnes` appelle toujours Mailchimp.

**Deux applications dans une famille arrêtent les routines.** Sans nom d'application, un lancement est refusé dès que deux applications de la famille sont branchées (`clone/src/titulaire/workflows.ts:320`). Nommer exige le titulaire et le champ tapé (ligne 311), or une routine lance toujours sans lui (`clone/src/titulaire/routines.ts:383`). Le jour où Brevo rejoint Mailchimp chez un titulaire, ses routines d'e-mailing et les workflows offerts à ses agents s'arrêtent. L'état d'un workflow ne garde en plus qu'une application pour tout le graphe, alors que dix workflows du plan croisent deux familles.

**La donnée fait 6 à 10 % d'un lot, et le code par application vit dans six fichiers.** W11 a pris 38 fichiers et 5 574 lignes pour deux applications, Pipedrive 28 fichiers et 2 524 lignes, avec trois à quatre relectures chacun. Pipedrive n'a aucune ligne dans `clone/commun/gestes.ts` : son code est dans `clone/commun/ecritures.ts` (15 mentions), `clone/commun/applications.ts` et `clone/src/titulaire/tiers.ts`. Les lignes qui nomment une application : 51 dans `gestes.ts`, 55 dans `ecritures.ts`, 55 dans `applications.ts`, 29 dans `tiers.ts`, 28 dans l'interprète, 13 dans `coupes.ts`. Pipedrive a dû retoucher les essais de six lots antérieurs, parce qu'ils figent des listes.

**Un workflow en pause n'épingle pas la table des gestes.** La reprise compare la version du graphe seulement (`workflows.ts:2127`), et une pause dure jusqu'à sept jours. Après un déploiement, il reprendrait avec une autre correspondance (outil, champs, coupe) que celle de ses résultats gardés. Entre l'instance et le relais, seule la coupe a un écho vérifié, alors que le déploiement se fait en cinq étapes.

**Rien ne dit le taux d'échec d'un geste pour une application.** Les compteurs sont globaux, par titulaire et par motif. La trace écrit le service et le genre, sans le geste. La ligne d'un workflow s'efface trente jours après sa clôture. Les Workers des applications à clé ont l'observabilité coupée (`clone/applications/a.jsonc:14`). Le relevé de MEGGA lit cinquante instances au plus, une par une.

**Rien ne surveillait les outils du fournisseur de connexions.** La garde des gestes (`clone/outils/garde-gestes.mjs`) se lançait à la main, hors de la CI, jusqu'au lot S5. W13 a existé parce que l'outil de W12 était déprécié : `ajouter-ligne` échouait toujours et aucun essai ne le voyait.

**La restauration ignore les workflows en pause.** `docs/clone-agent/28-restauration.md` ne cite ni `workflows`, ni `a_valider`, ni `reprises`. Un retour à un instant donné ramènerait une proposition dont l'action est déjà partie chez le tiers ; un « oui » la ferait repartir.

**Les rattachements sont incomplets.** `relancer-prospect` sert 2 spécialistes sur les 26 du CRM, `point-avancement` 3 sur les 78 de la gestion de projet, `retour-commande` un seul. `sales-outreach` n'a ni `repondre-prospect` ni `relancer-prospect`, son métier même. Douze spécialistes techniques ont été oubliés par W9.

**Trois règles du sas ferment des workflows utiles**, et le plan ne les desserre pas : un contenu lu ne remplit jamais un identifiant, il ne décide jamais d'une condition, et une seconde lecture chez un tiers est proposée au titulaire. « Lister puis détailler », « chercher puis écrire » restent des workflows où le titulaire tape l'identifiant. La voie A de 26.7 appartient à Thomas ; ce plan n'en dépend pas, et y gagnera si elle passe.

## 3. Ce qui ne bouge pas

- Le sas, le plancher (payer, signer, supprimer) et la preuve d'identité.
- Un workflow est de la donnée, écrite et relue par MEGGA. Un workflow par famille, jamais par application.
- Le moteur unique en TypeScript : rien de neuf dans le noyau Python.
- Le dépôt est public : ni le nom du fournisseur de connexions, ni un résultat d'essai de sécurité, ni la réponse d'un compte réel.
- Les textes visibles restent ceux de Julien. Les noms des workflows et leurs descriptions passent par lui à la fin de chaque vague.
- Les décisions de W1 à W13 tiennent, sauf deux que ce plan rouvre : « une application par famille » (W3) et « Shopify, doublon de WooCommerce » (W10).

## 4. L'architecture

### Qui porte quoi

| Composant | Ce qu'il porte, et qui ne change pas |
|---|---|
| L'instance du titulaire (Durable Object, sa base SQLite) | l'interprète des workflows, le pont vers les gestes, le sas, les validations, l'état chiffré d'un workflow, ses connexions et ses clés chiffrées |
| Le relais | les appels vers le fournisseur de connexions et vers les Workers des applications à clé ; la borne des réponses, les coupes |
| Les Workers des applications à clé | le code tiers des intégrations, isolé, sans accès à l'instance |
| La porte et l'annuaire (D1) | l'identité, l'offre, la zone ; demain les mesures consolidées, sans titulaire |
| La passerelle | les modèles et le masquage des données personnelles ; non touchée par ce plan |

Le plan ne déplace aucune frontière. Il ajoute trois choses : le choix de l'application par famille dans l'instance, une empreinte des gestes entre l'instance et le relais, et des mesures qui sortent de l'instance.

### Le catalogue reste dans le code livré

Workflows, gestes et tables d'applications restent importés dans le bundle, comme aujourd'hui. La donnée est ainsi atomique avec le code, et validée à l'envoi : le chargement se fait en portée globale, et Cloudflare refuse un déploiement dont la portée globale lève (erreur 10021). Un catalogue invalide ne peut pas partir en production.

Le poids le permet. Le bundle de la porte et de l'instance fait 5,5 Mo bruts, dont 2,4 pour pdfjs et 1,7 pour `specialistes.json` ; workflows et gestes en font 2,5 %. À 86 workflows et 120 applications, l'estimation est de moins de 1 Mo de plus, pour une limite de 64 Mio non compressés et une seconde de démarrage (documentation de Cloudflare, lue le 13.12.2026). Une réserve : chaque workflow est recopié et vérifié par spécialiste, soit environ 1 500 copies au bout du plan. Le vérifier une fois et le copier à la demande entre dans S4.

Deux règles suivent de ce choix :

- **Un déploiement par vague**, pas par lot : une vingtaine en tout.
- **Ajouter d'abord, retirer au déploiement suivant.** Une correspondance, une coupe ou une table partagée ne disparaît jamais dans le déploiement qui la remplace, parce qu'une instance garde son ancien code quelques minutes.

### Un fichier par application

Le code par application quitte les six fichiers pour un fichier de donnée par application, `atelier/gabarits/catalogue/_applications/<application>.json`. Il porte tout ce qui est déclaratif : lectures déclarées, textes libres, étiquettes, clés refusées, filtres, liens exigés, dépassements, cellules, coupes de réponses, champs fermés, écritures contrôlées, et, pour une application à clé, sa section `cle` (lot S2e). Deux sessions qui ajoutent deux applications ne touchent plus le même fichier.

Trois choses restent du code, appelées depuis la donnée par un nom d'une liste fermée :

- les formes d'identifiants et de clés : un jeu de genres paramétrés (`uuid`, `signes`, voir « Ce que S2b a fait » et « Ce que S2e a fait »), plus les formes nommées qui ne s'y ramènent pas (la propriété Search Console, la table Airtable, le destinataire PandaDoc). Aucune expression régulière dans la donnée ;
- les comportements : l'identité du compte connecté (`IDENTITES` porte une fonction), les commentaires contrôlés, la conversion des micros, le plan d'un compte DeepL lu dans sa clé (`plan_deepl`) ;
- les vérifications au chargement, sur le modèle de `lireGeste` : clés exactes, bornes, refus, jamais de réparation.

### Les Workers des applications à clé

Le doc 27 fixait leur nombre, jusqu'au lot S8, par une limite de 10 Mo compressés qui n'existe plus depuis le 04.09.2026. La vraie limite est de 64 Mio non compressés, une seconde de démarrage et 128 Mo de mémoire. Le Worker « a » fait 11,5 Mo bruts aujourd'hui. Le découpage se fait donc par isolation, pas par taille : les intégrations à hôte fixe ne se mêlent jamais à celles dont l'hôte vient de la clé du titulaire. S8 a mesuré le 13.12.2026, en local (doc 27, « Le démarrage ») : « a » démarre en 0,1 s et tient 44 Mio de tas avec ses onze intégrations chargées ; dix de plus donneraient environ 80 Mio, et la mémoire est la première limite approchée. Un Worker par vague n'est donc pas nécessaire : une famille nouvelle s'ouvre pour une isolation de plus, ou quand la mémoire mesurée d'une famille approche la limite, sur décision de Julien. Ce qu'une famille de plus touche se déduit de `FAMILLES` ou est gardé par `clone/test/familles-applications.test.ts`.

### L'observabilité

Une ligne de journal par appel de geste, dans l'instance et dans le relais : le geste, l'application, une issue d'une liste fermée, la durée. Ni contenu, ni identifiant de titulaire. Le même événement nourrit les mesures de la section 5 et une alerte au-delà d'un seuil d'échec par application. L'observabilité des Workers des applications à clé s'ouvre avec la même règle.

## 5. Les données

### Où vit chaque donnée

| Donnée | Où | Clé | Durée de vie |
|---|---|---|---|
| Connexions, clés d'API | instance, `serveurs.connexion_c`, chiffré | l'application | jusqu'au débranchement ou à l'effacement |
| Outils gardés d'une application | instance, `serveur_outils` | serveur, liste, modèle | comme la connexion |
| **Application par défaut d'une famille (nouveau)** | instance, `applications_defaut` | la famille | jusqu'au changement |
| Workflow lancé | instance, `workflows` (`etat_c` chiffré, vidé à la fin) et `taches` | la tâche | pause de 7 jours au plus, ligne 30 jours après la clôture |
| **Applications retenues par famille, empreintes des gestes (nouveau)** | dans `etat_c` | | celle du workflow |
| Validations en attente | instance, `a_valider` | id | jusqu'à l'expiration ; la ligne close 90 jours (S9) |
| Routines | instance, `routines`, `routines_taches` | id | jusqu'à la suppression |
| Trace | instance, `etapes` | la trace | 30 jours, 200 étapes par trace |
| Journal | instance, `episodes`, `sorties` | id | 400 jours pour les lignes closes (S9) |
| Crédits et usage | instance, `reglages`, `taches.credits`, `cout` | | la période |
| **Mesures par workflow et par geste (nouveau)** | instance, `mesures_workflows`, `mesures_gestes` | le jour et les dimensions | 400 jours (décision de Julien du 14.12.2026) |
| **Mesures consolidées (nouveau)** | annuaire D1, sans titulaire | le jour, la zone, les dimensions | sans fin |
| Applications en essai | une variable, lue comme `APPLICATIONS_FERMEES` | | le déploiement |
| Gestes, graphes, tables d'applications, schémas et jeux d'essai | fichiers livrés avec le code | | le commit |

Le Worker du clone n'a ni R2 ni KV, et le plan n'en demande pas.

### Les tables nouvelles

`applications_defaut (famille TEXT PRIMARY KEY, application TEXT NOT NULL, maj_le INTEGER NOT NULL)`, en STRICT. Elle est écrite par une route du titulaire et par le branchement d'une application, jamais par le modèle ni par un contenu lu. Au lancement d'un workflow, l'application de chaque famille se prend dans cet ordre : le nom tapé par le titulaire, le défaut de la famille, la seule branchée. Toutes sont figées dans l'état au lancement.

`mesures_workflows (jour, workflow, specialiste, lanceur, issue, motif, n, credits, cout, duree_ms)`, une ligne mise à jour à chaque clôture ; `lanceur` vaut titulaire, agent ou routine. `mesures_gestes (jour, geste, application, version, issue, motif, n, duree_ms)`, mise à jour par le pont. Des identifiants du catalogue seulement, aucune donnée personnelle. L'instance pousse ses jours clos vers l'annuaire pendant la consolidation de nuit ; elle y écrit déjà pour l'abonnement. Une limite acceptée : une panne entre la poussée et la marque peut compter un jour deux fois.

### L'état d'un workflow en pause

- Un graphe qui change de version fait échouer ses pauses et ferme leurs propositions : c'est déjà le cas, et le plan le dit pour les 23 workflows de S1. Le bloc E ne monte que `relancer-impaye` (version 2, son rappel passe avant le mail) ; les trois autres gardent leurs étapes aux mêmes rangs, et une pause écrite avec l'ancien graphe reprend sur le nouveau (essais dans `clone/test/workflows-e.test.ts`).
- L'empreinte de chaque geste entre dans l'état au lancement : l'en-tête du geste, sa correspondance pour l'application retenue et le fichier entier de cette application (décision de Julien du 14.12.2026, lot S2d). Une empreinte différente à la reprise, ou au « oui » d'une proposition du workflow, donne un échec de motif `gestes_changes`. L'état est du JSON chiffré : aucune migration.
- L'instance envoie au relais l'empreinte de la coupe de réponse qu'elle demande, qui refuse si la sienne diffère (décision de Julien du 14.12.2026, lot S2d : la coupe est la seule table de donnée que le relais applique au nom de l'instance ; pendant la fenêtre d'un déploiement, seuls les appels qui nomment une coupe changée échouent). Depuis S2e, une coupe demandée sans empreinte est refusée de même. L'empreinte n'a pas été étendue aux données des applications à clé (décision de Julien du 14.12.2026) : le relais et le Worker d'applications appliquent chacun en entier les règles de leur version, et un écart entre deux versions ne donne qu'un refus.
- L'ancien champ `application` de l'état reste lu, pour les quatre workflows du CRM en pause au moment du déploiement de S1.

### Les migrations

Trois, toutes additives et sans coupure.

| Migration | Où | Lot | Contenu |
|---|---|---|---|
| 29 | instance | S1 | `applications_defaut` |
| 0007 | annuaire D1 | S9 | les deux tables de mesures, avec `zone`, sans titulaire |
| 30 | instance | S9 | `mesures_workflows`, `mesures_gestes`, l'index `workflows (etat, maj_le)` ; l'index partiel `a_valider (expire_le) WHERE etat = 'en_attente'` existait déjà (`a_valider_attente`) |

Dans l'instance, le schéma passe au réveil de chacune, sous `blockConcurrencyWhile`, en une transaction (`clone/src/titulaire/instance.ts:131`). Les instances migrent une à une, à leur prochaine requête ou alarme ; une instance endormie reste à l'ancien schéma sans gêner. Il n'y a pas de migration descendante : rester additif. Celle de l'annuaire passe avant les Workers dans `deployer-clone.yml`.

### Les purges, la restauration, l'effacement

- `a_valider`, `episodes` et `sorties` n'ont aucune purge par âge, et une boucle de vingt éléments pose vingt propositions. S9 fixe une durée de garde pour les lignes closes (décision 10) et mesure la taille d'une instance à quinze applications branchées.
- Après un retour à un instant donné : fermer les propositions en attente, abandonner les workflows en pause ou prêts et les reprises en attente. La ligne entre dans le doc 28. Les mesures de l'annuaire ne sont jamais rembobinées.
- Tout ce que le plan ajoute dans l'instance est pris par l'historique de 30 jours et par l'effacement du compte. L'export du titulaire rend `applications_defaut` et ses mesures.

## 6. Les lots

Chaque lot a sa branche, sa PR, une relecture du code à l'aveugle, et une relecture de sécurité dès qu'il touche le sas. Les heures sont des heures de sessions de Claude, estimées d'après les lots mesurés ; elles ne comptent ni la CI ni les validations de Julien.

### Bloc R, les rattachements des 44 existants (donnée seule)

Rattacher les workflows existants aux spécialistes qui auraient dû les avoir. Fait le 13.12.2026, PR 480 : 88 liens sur 20 workflows, pour 39 spécialistes, listés en annexe B. Une règle : un spécialiste s'ajoute en fin de liste, jamais en tête, parce que le clone lance la copie du premier (`clone/commun/workflows.ts:951`). Aucun code. À relire par Julien, parce que ces liens décident de ce que chaque agent propose.

Une limite, à garder en tête pour le rattachement final : 77 des 88 liens portent sur des workflows que le titulaire seul lance. Un agent spécialisé ne se les voit jamais offrir (`clone/src/titulaire/workflows.ts:2431`) ; le lien range le workflow sous son métier, sans rien ouvrir à l'exécution. Seuls les workflows offerts aux agents changent ce qu'un spécialiste sait faire seul : onze liens ici. Des seize spécialistes nouvellement couverts, deux y gagnent une action (`resume-tailor`, `testing-workflow-optimizer`). Le compte « 210 sur 283 » dit donc où un workflow est rangé, pas ce qu'un agent sait lancer ; le compte utile est celui des workflows offerts aux agents, 90.

### Bloc S, le socle

| Lot | Contenu | Heures |
|---|---|---|
| S4 | `_partages.json` (122 Ko, un fichier) découpé en un fichier par famille, `_workflows/_partages/<famille>.json` ; un workflow sur deux familles va dans celle de son premier geste, un workflow sans geste dans `_partages/clone.json` (décision de Julien, 13.12.2026) ; l'unicité des noms contrôlée sur l'ensemble ; un workflow vérifié une fois, copié à la demande. | 2 à 3 |
| S6 | Une liste d'applications « en essai », ouvertes aux seuls titulaires d'essai pendant que la voie est ouverte aux autres. Sans elle, ouvrir une voie pour la bêta ouvre toutes ses applications. | 2 à 3 |
| S1 | Les applications choisies par famille. `applications_defaut` (migration 29), sa route, l'état qui garde une application par famille, les 23 workflows passés au choix au lancement, les deux lectures de 25 lignes ramenées à 20. Constat de S1, corrigé ici : un outil suit toujours une correspondance, et onze des 23 workflows n'avaient que l'application dans la leur ; `verifier` accepte désormais une correspondance vide devant un geste sans entrée, rien d'autre. | 10 à 14 |
| S2a | Les tables déclaratives des six fichiers vers `_applications/<application>.json`, avec leur validation au chargement. Aucune règle n'est desserrée : relecture de sécurité. | 10 à 14 |
| S2b | Les formes d'identifiants en genres paramétrés ; les formes nommées restent en code. | 4 à 6 |
| S2c | Les comportements (identité, commentaires, micros) appelés par un nom fermé depuis la donnée. | 2 à 3 |
| S2d | L'empreinte des gestes dans l'état d'un workflow et entre l'instance et le relais. | 4 à 6 |
| S2e | `APPLICATIONS_CLE` (`clone/commun/applications.ts`) passe entier dans le fichier de son application, avec les genres qui disent les formes de ses clés et le plan de DeepL appelé par un nom fermé ; le Worker des applications à clé et le relais lisent les mêmes fichiers. Touche les secrets : relecture de sécurité. Avant N2 (décision de Julien du 13.12.2026). Retire les deux tolérances de S2d : un état sans `empreintes` et une coupe demandée sans empreinte sont refusés. À poser à Julien avant de coder : étendre l'empreinte envoyée au relais aux données de l'application à clé qu'il applique (`cleValide`, `adresseSure`, `liaisonApplications`), qui deviennent de la donnée ici. Les fichiers des applications à clé changent : leurs pauses en cours échouent à son déploiement. | 4 à 6 |
| S3 | Les essais qui figent une liste deviennent des invariants sur chaque entrée (neuf fichiers). Les faux outils de `clone/test/faux-modeles.js` (2 856 lignes) laissent place au schéma de chaque outil épinglé, un fichier par application. | 6 à 8 |
| S5 | La garde des gestes en tâche planifiée et avant `deployer-clone.yml` ; sa sortie publique réduite au code de retour, le détail hors du dépôt. Un contrôle en CI que `specialistes.json` suit `_familles.yaml` : il existait déjà dans les essais du noyau (`tests/test_specialistes.py`, `test_l_export_partage_est_a_jour`), mais pas avant le déploiement du clone ; S5 l'y ajoute, avec un job court dans `tests.yml`. | 2 à 3 |
| S7 | Le script de relevé (`clone/outils/releve-structures.mjs`) : sur un compte d'essai, il appelle les outils d'une application et n'enregistre que la structure de la réponse, chaque valeur remplacée par une valeur fabriquée du même type, dans `clone/test/schemas/<application>.json`. Les lectures sont appelées d'office, les écritures une à une, nommées par l'opérateur (décision de Julien du 13.12.2026). Le plancher n'est jamais appelé : payer, signer, supprimer, envoyer, répondre, publier, inviter, annuler, archiver, fusionner, finaliser. Une clé de réponse n'est gardée que si elle figure dans une liste fermée. Son anonymisation (`clone/outils/anonymisation.mjs`) est livrée avec ses essais, que le script rejoue avant tout appel réel. | 3 à 4 |
| S8 | Mesurer `startup_time_ms` et la mémoire des Workers des applications à clé, puis les découper par isolation. Ce qu'une famille de plus touche (dix endroits) se déduit de `FAMILLES`. Corriger le doc 27. | 3 à 5 |
| S9 | Les mesures (migrations 30 et 0007), la ligne de journal par appel de geste, l'alerte, les purges, la restauration des workflows en pause. | 10 à 14 |

Ce que S2a a fait (13.12.2026). Vingt-six fichiers `_applications/<application>.json`, un par application de `_gestes.json` et `invoiceninja` (sa seule coupe), lus par `clone/commun/tables-applications.ts`, qui n'importe que ces fichiers. Ils portent les textes libres, les étiquettes lues, les lectures déclarées des deux voies, les clés refusées, les liens exigés, les filtres, les cellules, les dépassements, les limites dites, les coupes de réponses, les champs fermés et les écritures contrôlées avec leurs tables voisines (jours, modifications, valeurs lues, requis, champs posés, adresses des destinataires, sens des champs). Une forme ou une conversion s'y nomme par une liste fermée du code ; aucune expression régulière, aucune fonction. `gestes.ts`, `coupes.ts` et `ecritures.ts` rebâtissent leurs tables d'avant, même nom, même contenu, même ordre ; leurs vérifications tournent toujours. Le comportement d'avant est figé par `clone/test/applications-s2a.test.ts` (4 494 sondes, 193 erreurs de chargement), écrit et passé sur main avant le déplacement, inchangé après. Une application nouvelle se met à la fin de `FICHIERS_APPLICATIONS` : l'ordre d'insertion des tables suit celui des fichiers.

Ce qui restait en code après S2a, et corrige la section 4 : `APPLICATIONS_CLE` (`clone/commun/applications.ts`), parce que ses champs de clé portaient des expressions régulières et une fonction (le plan de DeepL) ; il est passé entier dans le fichier de son application au lot S2e. Pour S2c : `IDENTITES`, `COMMENTAIRES_CONTROLES`, `CONVERSIONS_MICROS`. Pour S2b : les formes fermées d'identifiants. Le schéma d'un destinataire PandaDoc (`DESTINATAIRE`, `ecritures.ts`) reste celui de la conversion « destinataires ». `tiers.ts` et l'interprète ne portaient pas de table, seulement du comportement (l'accord de WooCommerce et de WordPress). Depuis S2e, une application à clé ne touche plus `applications.ts`.

Ce que S2b a fait (13.12.2026). Les formes d'identifiants tapés quittent le code de `clone/commun/gestes.ts` pour la section `identifiants` du fichier de leur application. Une forme y est un genre paramétré ou une forme nommée du code, résolus par `clone/commun/identifiants.ts`. Le genre `uuid` n'a pas de paramètre. Le genre `signes` a un alphabet de classes fermées (minuscules, majuscules, chiffres, hexadécimal en minuscules), des signes de plus (`-`, `_`, `.`, `~`), la longueur du corps (1 à 256), et au choix des préfixes, une classe du premier signe et des valeurs refusées (un alphabet qui a le point refuse toujours « . » et « .. ») ; son expression est bâtie par le code, ancrée et bornée. Le genre `nommee` désigne une forme du code qu'aucun genre ne dit : la propriété Search Console, la table Airtable, et les trois formes de PandaDoc, qui restent celles des écritures contrôlées (`ecritures.ts`), une seule définition pour le sas. Un même nom dans deux fichiers (`uuids`, Linear et Notion) doit y être déclaré à l'identique. `FORMES_FERMEES` est rebâtie depuis ces fichiers ; la pose d'un UUID avec ses tirets se lit par son genre, le lien donné de Search Console par sa forme nommée. Ce jeu de genres corrige la liste de la section 4 (`entier`, `uuid`, `slug`, préfixe et longueur) : `entiers` et `prefixes` restent des clés de la correspondance, et `slug`, préfixe et longueur sont des paramètres de `signes`. Les deux formes de GitHub que le code lit par leur nom (la paire « compte/dépôt » de W9) y sont écrites une fois, et leur absence des fichiers fait échouer le chargement. Le comportement d'avant est figé par `clone/test/identifiants-s2b.test.ts` (31 932 sondes, douze formes, 24 chemins de correspondance), écrit et passé sur main avant le déplacement, inchangé après. Deux formes sortent : `fichiers_google` et `pages_facebook`, qu'aucune correspondance ne nommait et qui n'ont pas de fichier d'application ; une correspondance qui les nomme est refusée au chargement. Le bloc G et la vague A4 les reprendront dans le fichier de leur application. La garde des gestes lit les noms des formes dans les fichiers. `APPLICATIONS_CLE` reste en code jusqu'à S2e : ses formes de clés sont des secrets, et les genres de S2b pourront les dire quand il déménagera.

Ce que S2c a fait (14.12.2026). Les trois comportements quittent les définitions écrites en code de `clone/commun/gestes.ts` pour le fichier de leur application : `identites` dans `linkedin.json`, `conversions_micros` dans `googleads.json`, `commentaires_controles` dans `github.json`. Le fichier porte tout le réglage déclaratif (l'outil, la liste des lignes et les chemins des montants, le champ du commentaire, ses mentions et les chemins du ticket) ; seule la fonction reste en code, choisie par un nom d'une liste fermée : `VALEURS_IDENTITE` (`personne_linkedin`, l'id posé en `urn:li:person:<id>`), `COMPORTEMENTS_MICROS` (`micros_en_unites`) et `COMPORTEMENTS_COMMENTAIRE` (`texte_simple`, le contrôle de `commentaireRefuse`). C'est la décision de Julien du 13.12.2026. Le nom choisi par une conversion ou un commentaire est vérifié puis jamais gardé : `MicrosDef` et `CommentaireDef` n'ont pas changé. `IDENTITES`, `CONVERSIONS_MICROS` et `COMMENTAIRES_CONTROLES` sont rebâties depuis les fichiers, mêmes noms, même contenu, même ordre, même gel ; les noms d'aujourd'hui restent les clés, et `_gestes.json`, les dépassements et les limites dites les nomment comme avant. Le chargement refuse un nom de comportement inconnu, une fonction de la liste qu'aucun fichier ne choisit, une définition déclarée dans deux fichiers, une clé manquante ou en trop, un nom mal formé ou du prototype (`clone/test/comportements-s2c-fichiers.test.ts`). Le comportement d'avant est figé par `clone/test/comportements-s2c.test.ts`, écrit et passé sur main avant le déplacement, inchangé après, avec les essais figés de S2a et S2b sans retouche. `APPLICATIONS_CLE` n'a pas bougé : il passe au lot S2e, que Julien a mis à part le 13.12.2026. Après les relectures : une fonction d'identité n'est choisie que par le fichier de son application (`APPLICATION_DE_VALEUR`) ; deux conversions sur la même lecture sont refusées ; chaque liste de comportements a un seul nom tant que le code n'aiguille pas sur le nom choisi, et un second nom fait échouer le chargement. Deux constats gardés tels quels, parce que le comportement ne change pas : une identité n'est pas gelée, seule sa table l'est ; `identitesValides` ne vérifie pas que l'outil d'une identité est lu par un geste (l'interprète l'exige à l'appel). Une même clé écrite deux fois dans un fichier passe sans erreur, la dernière gardée par `JSON.parse`, comme pour toutes les sections depuis S2a.

Ce que S2d a fait (14.12.2026). L'état d'un workflow garde, au lancement, l'empreinte de chaque geste de son graphe (`Etat.empreintes`, le champ que la section 5 prévoyait) : le SHA-256 du JSON canonique (`clone/commun/empreinte.ts`) de l'en-tête du geste dans `_gestes.json`, de sa correspondance pour l'application retenue et du fichier `_applications/<application>.json` entier (`clone/commun/empreintes-gestes.ts`). Une famille sans application retenue, ou une correspondance qui pose « application » avant le geste, prend toutes les applications du geste. La reprise recalcule ces empreintes depuis le graphe et les applications de l'état, et une différence fait échouer le workflow avant tout appel, motif `gestes_changes`. Le même contrôle joue au « oui » d'une proposition d'un workflow (`instance.trancherUn`, « tout valider » compris) : l'appel figé dans `a_valider` ne part pas, la proposition est close comme échue (`expire`) et le workflow finit en échec. Il couvre aussi un workflow resté en cours, qu'une boucle perdue par un déploiement laisse avec des propositions ouvertes. Comme à la reprise, les mails partis seuls et encore dans leur fenêtre partent : un mail du clone ne dépend d'aucun geste. Ce contrôle au « oui » sort du plan, qui ne parlait que de la reprise : sans lui, un appel validé partait avec l'ancienne correspondance avant que la reprise ne le refuse (décision de Julien du 14.12.2026). Vers le relais, l'instance envoie l'empreinte de la seule coupe demandée (`empreinteCoupe`), l'instance refuse avant l'appel une coupe absente de sa propre table, et le relais refuse l'appel avant tout envoi si la sienne diffère (`clone/relais/src/coupe.ts`, erreur `TABLES_CHANGEES`) ; le pont en fait un échec `gestes_changes`. Ce choix corrige la section 5, qui disait « l'empreinte des tables partagées ». Pendant les secondes où le relais a la nouvelle table et une instance l'ancienne (le relais part avant la porte, `deployer-clone.yml`), seuls les appels qui nomment une coupe changée échouent. L'inverse (une instance plus neuve que le relais) arrive pendant la propagation d'une version, après un retour arrière du relais seul, ou quand l'étape de la porte échoue après celle du relais : l'appel est alors refusé de même, jamais mené contre une autre règle. Aucune migration, aucune table, aucune variable. Deux tolérances, décidées par Julien, à retirer au lot S2e : un état écrit avant S2d (sans `empreintes`) reprend comme avant, et un appel qui demande une coupe sans empreinte passe au relais. Aucune pause en cours n'échoue donc au déploiement de S2d, qui ne change aucun geste. Une limite gardée : l'empreinte couvre la donnée, pas le code qui l'interprète ; un changement de l'interprète ou du sas pendant une pause n'est pas vu. Essais : `clone/test/workflows-s2d.test.ts` (même empreinte, empreinte changée à la reprise et au « oui », état sans empreinte, refus du relais) et `clone/test/coupes-empreinte-s2d.test.ts` (les deux voies du relais).

Ce que S2e a fait (14.12.2026). `APPLICATIONS_CLE` quitte le code de `clone/commun/applications.ts` pour la section `cle` du fichier de son application, entier : son rang dans la liste d'avant, son nom, sa famille, ses champs, ses hôtes et toutes ses listes d'actions. Les descriptions d'Odoo y entrent comme du texte. Klaviyo, Clockify et DeepL ont un fichier neuf, ajouté à la fin de `FICHIERS_APPLICATIONS`. `APPLICATIONS_CLE` et `applicationCle` sont rebâties depuis les fichiers, dans l'ordre des rangs, gelées ; le Worker d'applications, le relais et l'instance les lisent comme avant par `applications.ts`, et leurs builds embarquent les fichiers. La forme d'un champ de clé est une déclaration bâtie par `clone/commun/formes.ts`, le constructeur que les identifiants de S2b prennent aussi, avec leurs bornes d'avant (256). Pour les seuls champs de clé, et c'est le choix de Julien du 14.12.2026, le genre `signes` va jusqu'à 2 000 signes, gagne la classe `hexadecimal` (majuscules et minuscules), une borne de longueur totale préfixe compris et des morceaux séparés par un signe (Close : deux, MailerLite : un à trois) ; le genre `uuid` peut exiger ses tirets et permettre des suffixes (DeepL : « :fx ») ; la règle du point ne joue pas quand le premier signe ne peut pas en être un (le nom de base d'Odoo). Un champ sans forme garde la forme commune. Le plan de DeepL est une fonction choisie par un nom d'une liste fermée, `DEDUCTIONS` (`plan_deepl`), comme en S2c ; le chargement refuse un nom inconnu et une fonction qu'aucun fichier ne choisit (`clone/test/applications-cle-s2e-fichiers.test.ts`). La console ne recopie plus les formes : le clone rend la déclaration de chaque forme dans les champs de GET /outils (`forme`), et `console/src/lib/clone-cle.ts` la contrôle et la bâtit avec `clone-formes.ts`, copie du constructeur que `console/tests/clone-formes.test.ts` compare à celui du clone sur les sondes partagées. `APPLICATIONS_ACCORD` reste dans la console : les routes de la page d'accord le lisent sans réponse du clone. Le comportement d'avant est figé par `clone/test/applications-cle-s2e.test.ts` (18 159 sondes, quinze applications, les rangs acceptés par `cleValide` champ par champ, `cleNormalisee`, les règles par application, les adresses, les familles et la fenêtre rendue) et par son jumeau `console/tests/clone-cle-s2e.test.ts`, écrits et passés sur main avant le déplacement ; leurs attendus sont inchangés après, la fenêtre comparée sans la clé `forme` ajoutée. Les essais figés de S2a à S2c n'ont pas bougé ; l'inventaire du dossier (`applications-s2a-dossier.test.ts`) compte 29 fichiers. Les deux tolérances de S2d sont retirées : un état sans `empreintes` dont le graphe a des gestes échoue à la reprise et au « oui » (`gestes_changes`), et une coupe de la table du relais demandée sans empreinte est refusée en `TABLES_CHANGEES`. Quatre essais qui appelaient le relais sans empreinte la posent comme l'instance (`clone/test/coupe-comme-instance.ts`), sans attente changée. Au déploiement de S2e, une pause échoue si l'application retenue a un fichier changé (les douze applications à clé qui en avaient un) : 19 des 54 workflows ont un geste d'application à clé. Elle échoue aussi si elle a été écrite avant le déploiement de S2d (14.12.2026, 01 h 08). Un constat gardé tel quel, parce que l'essai figé le fixe : `cleValide` lit un champ sans `Object.hasOwn`, et une clé bâtie avec un prototype pourrait y passer ; une clé reçue en JSON ne le peut pas. Le déploiement suit un ordre : le clone d'abord, la console ensuite. Une console de S2e devant un clone d'avant ne reçoit aucune forme et garde la forme commune, qui refuse à l'écran des clés bonnes (DeepL gratuit, Close, MailerLite à points, une base Odoo courte ou à point) ; l'ordre inverse ne gêne pas, l'ancienne console gardant ses formes. Après les relectures, le chargement refuse un hôte fixe que `adresseSure` refuserait, une clé sans champ secret et une clé `SECRET_TEXT` qui n'a pas un seul champ, secret ; il ne croise pas les noms d'actions avec l'intégration, que l'essai figé garde.

Ce que S3 a fait (14.12.2026). Neuf fichiers d'essais figeaient une liste que chaque lot retouchait : `workflows-rattachements`, `-s4`, `-w0`, `-w1-lancement`, `-w2`, `-w6`, `-w10`, `-w12` et `-w13`. Leurs listes deviennent des règles écrites une fois dans `clone/test/invariants.ts` et passées sur chaque entrée. Les totaux (637 copies partagées, 638 workflows, 54 entrées) se calculent depuis les fichiers : `copiesAttendues` rebâtit les copies (une par spécialiste de chaque entrée, et le relance-facture du comptable), et `verifierCopies` refuse une copie absente, en trop ou en double. La couverture de 214 spécialistes, dont 94 qu'un agent peut se voir offrir, devient un plancher (`verifierCouverture`). Une position dans un fichier devient un ordre relatif (`verifierOrdre` : dans l'ordre, à la suite, jamais en tête). Les tables du premier spécialiste ne vérifient que les entrées qu'elles nomment. Les listes « aucun autre workflow ne fait X », avec leurs exceptions, deviennent la propriété qui les justifiait, tenue par chaque workflow : un workflow qui lit une application porte la marque du titulaire et lit en premier, un workflow marqué lit d'abord une application, la boîte ou l'agenda du clone (`marqueDesLisants`) ; un ajout de ligne est réservé au titulaire et ne lit aucune application (W12) ; une lecture de table est au titulaire seul et vient en premier (W13) ; chaque coupe nommée est celle de son application et de son outil, sur une lecture, et chaque coupe de la voie du fournisseur de connexions sert (`verifierCoupes`). Une coupe d'une application à clé peut attendre son geste : celle d'Invoice Ninja n'en a pas encore. Restent figés, comme le lot le demandait : les 283 spécialistes, les 88 rattachements du bloc R (88 et 39), et ce que chaque lot dit de ses propres workflows. Les routines lisent les workflows qui se passent du titulaire depuis les fichiers, avec `decliner-contenu` et `rediger-annonces` toujours dedans ; une règle tenue sans `reserveAuTitulaire` vérifie que chacun n'appelle que des outils du clone (`routineSansApplication`). Les faux outils de `clone/test/faux-modeles.js` (`OUTILS_W3`) sortent du code pour `clone/test/outils/<application>.json`, un fichier par application (seize), à la forme du relevé du fournisseur : application, version, outils avec slug, nom, description, schéma d'entrée, étiquettes, dépréciation. `clone/vitest.config.ts` les lit et les passe au faux en liaison (`OUTILS_EPINGLES`). `verifierOutilsEpingles` contrôle que chaque outil épinglé de `_gestes.json` est dans son fichier, à la même version, non déprécié, et que chaque chemin de sa correspondance (champs, textes libres, constantes, dates, entiers, préfixes, identité, formes fermées) est dans le schéma d'entrée ; et qu'aucun fichier ne sert à rien. `clone/test/schemas/` reste au relevé de S7. Chaque règle tient sur la vraie donnée et échoue sur une copie cassée exprès, en essais permanents (`clone/test/invariants.test.ts`, `clone/test/outils-epingles.test.ts`). L'ajout simulé de trois workflows (une lecture de table, un workflow de routine, un de développement, rattachés en fin de liste) faisait échouer onze essais de ces neuf fichiers avant S3, et aucun après ; un quatrième, un ajout de ligne sous le comptable, a fait relâcher aussi la liste de Paul dans `-w1-lancement`. Les essais figés de S2a à S2e n'ont pas bougé. Avant S3 : 2 502 essais vitest et 122 essais node ; après : 2 516 et 122. Les totaux ne sont plus figés : un spécialiste perdu d'une liste partagée n'est attrapé que là où un lot fige la liste de ses propres workflows, ou si la couverture passe sous son plancher. Aucun comportement du clone ne change.

Ce que S9 a fait (14.12.2026). Les choix de Julien du 14.12.2026 : mesures 400 jours dans l'instance, sans fin dans l'annuaire ; propositions closes 90 jours ; sorties closes et épisodes 400 jours ; alerte à MEGGA seule ; restauration qui ferme tout ; `specialite_changee`. Deux migrations additives. La 30 de l'instance ajoute `mesures_workflows` et `mesures_gestes` (STRICT, sans rowid, clé primaire sur le jour et les dimensions, `jour` à minuit UTC en ms, motif absent à '') et l'index `workflows_etat` ; chaque colonne texte a un contrôle qui n'accepte que minuscules, chiffres et « . _ : - », 120 signes au plus, si bien qu'un nom, une adresse ou une phrase n'entre jamais dans une mesure. L'index partiel des propositions en attente existait déjà. La 0007 de l'annuaire ajoute les deux tables consolidées par zone, sans titulaire, et `alertes_envoyees` (une ligne par jour, zone et application). Un ancien code redéployé ignore les tables neuves ; les numéros 30 et 0007 sont pris pour toujours. Les mesures s'écrivent à chaque clôture de workflow (`clore`, avec son motif d'une liste fermée, `MOTIFS_WORKFLOW`) et à chaque appel de geste (`simple`, et après le « oui » dans `trancherUn`), avec une ligne de journal `{ instance: "geste" }` : le geste, l'application, la version, l'issue, la durée. Les issues sont une liste fermée (`clone/commun/mesures.ts`) : `ok`, `propose`, `erreur_application`, `delai`, `hors_forme`, `refus`, `gestes_changes`, `droits`, `pont` ; les trois techniques sont les seules que compte l'alerte. Le relais écrit une ligne par appel d'outil (`{ relais: "appel" }`, `clone/relais/src/journal.ts`) : l'application, l'outil, l'issue, la durée, sans application pour la voie du fournisseur de connexions, qui ne la connaît pas, et sans geste ni version, qu'il faudrait faire descendre par cinq fonctions et le contrat RPC ; la ligne de l'instance les porte. Les deux lignes classent une erreur par la même liste de messages (`issueDuMessage`, `clone/commun/mesures.ts`), et un refus du relais (un accès interdit, une connexion refusée) n'est jamais compté comme une panne de l'application. Une mesure ne casse jamais ce qu'elle mesure : une panne est comptée. La nuit des mesures est une échéance à part (`mesures`, 04 h 00 chez le titulaire), posée à la première mesure et après chaque point du jour. Elle pousse vers l'annuaire les jours clos après la marque `mesures_poussees`, en lots D1 de cent lignes, puis lit le total du jour de chaque application de la zone : plus de 25 % d'échecs techniques sur 20 appels au moins posent la ligne d'alerte, et seule l'instance qui l'obtient écrit la ligne `{ instance: "alerte" }` et l'e-mail en texte simple à `ALERTES_A`, variable sans valeur tant que Julien n'a pas donné l'adresse. Une alerte arrive donc jusqu'à un jour après les échecs. Les purges passent la même nuit, 500 lignes au plus par table (`clone/src/titulaire/purges.ts`), parcourues par id sous la première ligne trop récente : elles n'effacent jamais une ligne tenue par un workflow ouvert, une reprise, une proposition en attente ou une sortie restante. Avant d'effacer des épisodes, les deux comptes du score d'apprentissage sont reportés dans deux réglages, et le score ne bouge pas. Après un retour à un instant donné, `apresRestauration` coupe le clone, puis ferme ce que l'état rendu tenait encore : propositions en attente closes comme échues, workflows en pause, prêts ou en cours abandonnés (motif `restauration`), reprises en attente, prêtes ou en cours abandonnées, mails encore dans leur fenêtre annulés, routines dues avancées à leur prochaine occurrence sans être lancées ; la marque des jours poussés va au moins à la veille, pour qu'aucun jour ne reparte vers l'annuaire. Aucun texte visible nouveau. Un workflow qui n'est plus offert à la spécialité actuelle de l'agent échoue à la reprise et au « oui » (`specialite_changee`, annexe D) ; au « oui », un agent supprimé, passé en spécialité libre, ou qui n'a plus l'outil ou l'application de la proposition, fait échouer le workflow (`droits`), rien ne part. Un workflow partagé échoue aussi quand la nouvelle spécialité le partage : il garde les garde-fous de l'ancienne. L'export du titulaire rend ses mesures, sans le coût de MEGGA. Taille d'une instance à quinze applications branchées, avec les purges, mesurée en local sur le schéma 30 avec des volumes supposés : 251 Mio après un an d'usage moyen, 1,17 Gio après un an d'usage lourd (2,4 Gio avec les documents au plafond de 1 Gio), pour 10 Go permis par objet. Les tables purgées se stabilisent à 30 et 111 Mio. Ce qui grossit encore est le fil des tâches closes (`taches.fil_c`, 60 à 80 % du total), qu'aucune garde ne borne, avec `mails` et `lecons` : à trancher par Julien. Limites gardées : une panne entre la poussée et la marque peut compter un jour deux fois, et un jour de plus de cent lignes part en plusieurs lots, dont les premiers repartent si un suivant tombe en panne ; une alerte se perd si la lecture de l'annuaire échoue après la marque ; un titulaire qui pose plus de 500 propositions par jour prend du retard sur la purge ; les erreurs se classent d'après leur message, et un message de refus nouveau compterait comme une panne de l'application. Trouvés aux relectures, d'avant S9 et laissés hors du lot : une proposition hors workflow n'est jamais recoupée avec les droits actuels de son agent au « oui » ; après un retour à un instant donné, une échéance d'abonnement déjà passée (un rappel, une pause) peut repartir ; une alarme qui passerait entre le redémarrage et `apresRestauration`, sur un état rendu pas encore coupé, laisserait partir un mail ou une routine de cet état (à vérifier sur Cloudflare). Un relais sans secret ou sans liaison écrit `{ relais: "non-configure" }` et lève « application : service non configuré », compté comme une panne. Essais : `clone/test/mesures-migration.test.ts`, `mesures-s9`, `mesures-nuit`, `mesures-messages`, `purges-s9`, `restauration-s9`, `specialite-changee`.

L'ordre : S4, S6 et S1 d'abord. S2a à S2e et S3 ensuite, l'un après l'autre parce qu'ils touchent les mêmes fichiers. S5, S7 et S8 se font en parallèle du reste : ils vivent dans `clone/outils/`, la CI et `clone/applications/`. S9 passe avant la première vague d'applications et avant l'ouverture des voies à de vrais titulaires.

### Bloc N, les neuf applications déjà intégrées (pour la bêta)

Brevo, MailerLite, Klaviyo, Close, folk, Clockify, DeepL, Invoice Ninja, Odoo : intégrées par clé, sans aucun geste.

| Application | Gestes existants à porter | Point d'attention |
|---|---|---|
| Brevo, MailerLite, Klaviyo | `emailing__rapports_campagnes`, `emailing__brouillon_campagne` | les actions de liste retenues par le plancher ; les actions « both » hors des outils (doc 27) |
| Close, folk | les quatre du CRM ; `affaires` incertain pour folk | même relecture que Pipedrive |
| Invoice Ninja | `facturation_paiement__factures_ouvertes` | lecture à déclarer |
| Odoo | les trois de la comptabilité, par ses actions génériques | une clé retirée n'est pas effacée (doc 27) |
| Clockify | aucun existant : attend la famille `suivi_temps` (vague W17) | rapports retenus par le plancher |
| DeepL | aucun : un outil de traduction, pas une famille | reste hors des gestes |

Sept applications reçoivent des gestes, deux attendent. Le lot se fait en deux moitiés :

- **N1, les lectures**, après S4, S6 et S1 : les rapports de campagnes, les factures ouvertes, les lectures du CRM et de la comptabilité. Une lecture ouvre peu de questions de sas. 8 à 12 heures. C'est la part de la bêta.
- **N2, les écritures**, après S2a : le brouillon de campagne, le contact créé, la tâche, la facture saisie. Chaque écriture d'une application à clé passe par les écritures contrôlées, qui coûtent cher tant qu'elles sont en code. 8 à 12 heures.

Les noms d'actions se lisent dans les paquets déjà installés, sans compte ; la forme des réponses demande un compte d'essai par application.

Ce que N1 a trouvé en lisant les paquets (13.12.2026), et qui corrige le tableau ci-dessus. Le CRM n'a que deux lectures (`chercher_contact`, `affaires`), la comptabilité aussi (`compte_resultat`, `factures_en_retard`) : les autres gestes de ces familles sont des écritures, pour N2. Klaviyo n'a aucune lecture de campagne (ses onze actions portent sur les profils, les listes et les étiquettes) et ne reçoit rien en N1. folk ne fait pas `affaires`, qui exigerait un groupe et un type d'objet tapés. Odoo ne fait pas `compte_resultat`, qu'aucune de ses lectures ne donne ; il fait `factures_en_retard` par `odoo_find_invoices`, avec une échéance calculée par MEGGA (`dates`, « hier » au fuseau du titulaire). Toutes les lectures retenues passent le sas en « lire » sans être déclarées : Invoice Ninja n'a rien à déclarer, et la décision 8 n'est pas en jeu. Sa lecture (`list_invoices`, coupe `invoiceninja_factures`) est sortie de la table le 13.12.2026 (PR 496), puis revenue avec le texte de `point-paiements` revu : des centimes quand la facture a une devise (Stripe), des unités sans devise nommée sinon (Invoice Ninja), et une liste dite incomplète dès 20 éléments ou quand la réponse dit qu'il en reste. Le texte de `revue-pipeline` dit de même la liste incomplète quand la réponse dit qu'il en reste, ou à exactement 20 affaires (HubSpot, Close) ou 25 (Pipedrive), le plus qu'une lecture rend. Les coupes fermées des réponses s'ouvrent à la voie à clé (relais, `appelerApplication`). Le script de relevé de S7 ne parle qu'à la voie du fournisseur de connexions : relever une application à clé lui demande une seconde voie, à écrire avant le premier compte d'essai. `_applications/` n'existe pas avant S2a : N1 écrit là où vivent aujourd'hui les déclarations (`_gestes.json`, `commun/coupes.ts`, `commun/gestes.ts`), que S2a déplacera.

Ce que N2 a fait (14.12.2026). Les choix de Julien du 14.12.2026 : chaque application qui reçoit une écriture est fermée comme Pipedrive, sans liste d'actions sans texte ; le lot porte tout ce qui se peut, sauf la facture d'Odoo. Aucun des quatre gestes ne passait tel quel, ce qui corrige le tableau et l'estimation de 8 à 12 heures. `crm__creer_contact` part vers Close (`create_contact_ai`, le nom en entier par `nom_complet`, une valeur lue ajoutée au geste et posée par `repondre-prospect`) et vers folk (`create_person_ai`, l'adresse en premier élément de `emails`). `emailing__brouillon_campagne` part vers MailerLite (`create_campaign_draft`, jamais envoyé) et Brevo (`create_email_campaign`, par un modèle, `template_id`, et un expéditeur, `sender_id`) ; le geste et `brouillon-campagne` gagnent quatre entrées facultatives tapées par le titulaire (l'adresse et le nom de l'expéditeur, son identifiant, le modèle), requises par l'application qui les exige, parce qu'une adresse ne peut pas être une constante. Chez Brevo, `scheduled_at` et tout HTML libre (`html_content`, `html_url`, `header`, `footer`, `params`) sont exclus : une campagne reste un brouillon. Sa liste de destinataires, que le Worker ôtait du schéma, s'ouvre pour ce seul champ de cette seule action (`LISTES_OUVERTES`, `listesOuvertes` dans `brevo.json`, vérifiés au chargement). Le code ajoute cinq formes fermées (une liste d'adresses, des identifiants en chiffres, un nom d'expéditeur, un lead Close, une fiche folk) et le premier élément d'une liste sur un outil fermé (`emails.0`, `group_ids.0`, `list_ids.0`), jamais par une constante. Fermées, les quatre applications n'offrent plus aux agents que leurs lectures et leurs écritures contrôlées : Brevo 20 outils sur 32 (son envoi immédiat de campagne compris), MailerLite 20 sur 37, Close 21 sur 40, folk 14 sur 28 ; la tâche de Close et de folk reste offerte aux agents, contrôlée, mais un vrai identifiant de fiche la fait refuser (voir plus bas). Les versions des deux graphes touchés ne montent pas (leurs étapes gardent leurs rangs, comme au bloc E), mais l'en-tête des deux gestes change : au déploiement, une pause de `repondre-prospect` ou de `brouillon-campagne` échoue en `gestes_changes`. `crm__creer_tache` n'est pas porté : la tâche de Close s'attache à un lead (`leadId`), celle de folk à une fiche (`entityId`), qu'aucune entrée tapée ne donne ; il faudrait qu'un identifiant lu dans `chercher_contact` remplisse une écriture et traverse la pause de `relancer-prospect`, ce qui touche l'état d'un workflow (section 5) : à trancher par Julien. Odoo (une facture au plancher, des lignes JSON libres vers `account.move`, une forme de montant décimal à écrire) demande un lot à lui ; Invoice Ninja n'a qu'une dépense, pas une facture d'achat ; Klaviyo n'a aucune campagne. Aucune table, aucune migration, aucun champ d'état, aucune variable, aucune liaison. Essais : `clone/test/workflows-n2.test.ts` (27) ; les inventaires figés de S2a à S2e régénérés pour les seules actions et fermetures nouvelles, et W6, W7, W8, W11, W12, E et `applications-cle` retouchés a minima. Avant N2 : 2 576 essais vitest et 122 node ; après : 2 603 et 122. Restent ouverts : aucun compte d'essai (la forme des réponses, le lead créé par Close sans `leadId`, le jour de folk, les listes de Brevo en nombres) ; les schémas montrent encore des champs que le sas refuse (MailerLite `content`, `reply_to`, `segment_ids`, `language_id` ; Brevo `sender_name`, `reply_to_email`, `to_field`, `utm_campaign` ; Close `title`, `phone`, `url`, `customFields`, `leadId` ; folk `fullName`, `companyNames`, `groupIds`, `assignees`), à exclure par `champsExclus` ; une adresse posée en constante dans un graphe n'est refusée qu'au niveau des gestes, pas au pont ; un prospect qui écrit deux fois donne deux leads chez Close et deux personnes chez folk, aucune des deux créations n'étant idempotente. Au déploiement, chaque serveur de Close, folk, MailerLite ou Brevo déjà branché passe en pause chez son titulaire (`couvre`, `src/titulaire/tiers.ts`) : sa liste relue perd les écritures fermées, et rien n'y est appelé, lectures de N1 comprises, tant que le titulaire n'a pas accepté le changement. Le nombre de titulaires touchés n'est pas relevé. Après les relectures : le nom complet d'un contact Close vient de l'extraction (un gabarit échappait « & ») ; l'expéditeur de MailerLite et l'audience doivent être écrits tels quels par le titulaire ; un champ que l'application retenue exige et que l'entrée n'a pas fait refuser le lancement, avant toute étape payée (refus `ecriture`) ; une audience commence par un chiffre de 1 à 9 (classe `chiffres_sans_zero`, copiée dans `console/src/lib/clone-formes.ts`) ; une liste vide ne remplit pas un champ requis. Reste ouvert : l'expéditeur et le modèle de Brevo (`sender_id`, `template_id`, des entiers) ne sont vérifiés qu'en forme, pas écrits tels quels, parce qu'une forme fermée ne peut pas porter sur un entier (`lireGeste`) ; le brouillon les montre en nombres, sans le contenu du modèle, et ne part jamais seul.

La tâche de Close et de folk, après N2 (14.12.2026). Choix de Julien : l'identifiant de la fiche se lit dans la recherche du contact par son adresse, dans le même workflow et la même application ; il ne remplit que le champ d'attache (`leadId`, `entityId`), à sa forme fermée, montré dans la proposition ; zéro ou plusieurs fiches font échouer avant toute écriture. Deux obstacles, vérifiés dans le code, renvoient la tâche après le lot G2 de Thomas. Un vrai identifiant a la forme d'un secret pour `commun/secrets.ts` (`contientSecret` répond oui aux exemples des paquets : « lead_ » suivi de 43 signes, « per_ » suivi d'un UUID) : le relais viderait la réponse coupée de la recherche, et le sas refuserait la tâche comme donnée sensible, celle que les agents appellent en direct comprise. Les essais de N2 n'emploient que des identifiants courts, que le détecteur laisse passer. Julien accepte une exception étroite du détecteur, à ces seuls chemins (`items[].leadId` de `close_contacts`, `items[].id` de `folk_personnes`, `leadId` et `entityId` de `create_task`), codée après G2, qui déplace ce détecteur. `suivi-apres-rendez-vous` pose une tâche pour tous les rendez-vous de la veille, et l'adresse y vient de l'agenda : sa recherche est proposée, et après le « oui » l'état ne garde plus la réponse. Julien a choisi de le refuser au lancement quand Close ou folk est retenu ; seul `relancer-prospect` portera la tâche. Le mécanisme prévu : la recherche garde l'identifiant et l'adresse de chaque fiche ; une clé `fiches_lues` dans `close.json` et `folk.json` ; un calcul qui relit la réponse coupée, compare l'adresse exacte (la recherche de folk trouve aussi « jojo@ » pour « jo@ »), refuse une réponse incomplète, zéro ou plusieurs fiches ; un champ facultatif `fiche` dans `crm__creer_tache`, qui ne vient que de ce calcul ; `relancer-prospect` en version 3. La forme réelle des identifiants et des réponses demande un compte d'essai.

### Bloc E, les 44 existants enrichis

Des entrées facultatives et des variantes, dans les limites du format : `relancer-impaye` (la facture jointe, un niveau de relance, un rappel dans l'agenda), `repondre-prospect` (une branche qui crée l'affaire), `rediger-post` et `brouillon-campagne` (éléments, ton, langue), `rapport-positions` (période calculée), `taches-compte-rendu` (échéance, vingt tâches au lieu de dix), `compte-rendu` (copie dans un canal), `fixer-rendez-vous` (une réunion en visio), `accueil-salarie` (une tâche par étape). Un workflow touché monte de version quand une pause en cours ne reprendrait pas sans risque, et ses pauses échouent alors : à déployer aux heures creuses. Après S1. 6 à 9 heures.

Fait le 13.12.2026, PR 500. Quatre workflows enrichis. `relancer-impaye` passe en version 2 : le niveau de la relance dans la consigne (vide ou moins de 2, une première relance ; 2, une deuxième ; 3 ou plus, une dernière, toujours courtoise, sans menace, pénalité, mise en demeure ni délai), et un rappel proposé dans l'agenda s'il est demandé, avant le mail, pour qu'un rappel mal formé échoue avant qu'une relance parte. Les trois autres gardent leur version, parce que leurs étapes restent aux mêmes rangs et qu'un champ absent ne change rien à ce qui suit une pause : `rediger-post` et `brouillon-campagne` (éléments, ton et langue, dans la consigne de rédaction seule), `taches-compte-rendu` (vingt tâches). Leurs consignes changent pour tous les lancements, avec ou sans les champs nouveaux.

Sortis, faute d'un geste ou du format : la facture jointe de `relancer-impaye` (un numéro de document n'est jamais tapé par le titulaire, et le chercher fait refuser un workflow qu'il lance lui-même, `clone/src/titulaire/workflows.ts:2533`) ; la branche de `repondre-prospect` (`crm__creer_affaire` n'existe pas, W16) ; la copie de `compte-rendu` dans un canal (`messagerie_equipe` n'a qu'une lecture) ; la visio de `fixer-rendez-vous` (`creer_evenement` n'a ni lien ni salle) ; l'échéance de `taches-compte-rendu` (`gestion_projet__creer_tache` n'a que titre, description et équipe ; une échéance écrite passe déjà dans la description) ; la tâche par étape d'`accueil-salarie` (facultative, elle demanderait une boucle dans une condition, que le format refuse ; requise, elle changerait l'ancien comportement) ; la période de `rapport-positions` (un calcul qui lit l'entrée échoue quand elle manque, et sa date ne compte plus comme une valeur de MEGGA : la lecture partirait en proposition).

Deux limites restent dans `relancer-impaye`. Un début de rappel qui n'est pas une date ISO n'est refusé par rien : `creer_evenement` ne vérifie pas ses dates (`clone/src/titulaire/moteur.ts`, seul `modifier_evenement` le fait). Vingt tâches aux descriptions pleines approchent la borne de sortie de l'extraction, non mesuré. Les deux points de l'annexe D rangés dans E touchent l'interprète : leur lot reste à fixer par Julien.

### Bloc G, Google par l'adresse

Docs, Sheets et Drive sont sortis parce que leur identifiant de 44 signes est pris pour un secret. La piste : le titulaire donne l'adresse du fichier, jamais l'identifiant nu. Le détecteur retire déjà les adresses avant de chercher un jeton (`clone/commun/secrets.ts:361`), et le pont laisse déjà passer un lien de forme fermée tapé par le titulaire (`liensDonnes`, écrit pour Search Console). Il faut une forme nommée « adresse d'un fichier Google », l'extraction de l'identifiant dans le relais après le sas, et une coupe par outil qui retire l'identifiant répété dans la réponse.

OneNote y entre depuis A1 : l'identifiant d'une page porte un « ! » qu'aucune forme n'accepte, et dès que son nombre du milieu atteint 100, le détecteur prend le message du titulaire pour un secret.

Le parcours n'est pas prouvé de bout en bout. Le lot commence par une étude écrite et une relecture de sécurité ; le code ne suit que si elle tient. Il croise le détecteur de secrets que la boucle de Thomas déplace (G2 de son plan) : à faire après sa fusion. 8 à 12 heures. C'est le lot qui rapporte le plus : Sheets et Docs sont dans presque toutes les petites entreprises.

### Bloc A, les applications, par vagues

Chaque vague porte des gestes existants vers huit à onze applications, par le relevé de S7, dans des fichiers `_applications/`. Une application dont le relevé montre une connexion impossible sort de la vague, et une remplaçante de l'annexe A prend sa place.

| Vague | Applications | Voie |
|---|---|---|
| A1, gestion de projet et notes | Trello, Asana, ClickUp, Jira, monday, Microsoft Planner, Confluence, Coda ; OneNote passée au bloc G | bouton, sauf Coda |
| A2, ventes | Salesforce, Zoho CRM, Attio, Capsule, Dynamics 365, Zoho Books, FreeAgent, Zoho Invoice ; FreshBooks et Square sorties, sans geste | bouton |
| A3, support et équipe | Microsoft Teams, Freshservice ; Intercom, Zoho Desk et Freshdesk attendent un lot de code ; Gorgias, Help Scout, Webex et Discord sortis | bouton pour Teams, clé pour Freshservice |
| A4, marketing | Reddit, Pinterest, Meta Ads, TikTok Ads, Kit, Omnisend ; Facebook, Instagram, YouTube et Google Business Profile attendent du code ; ActiveCampaign attend W19 | bouton |
| A5, commerce et signature | Shopify, BigCommerce, Zoho Inventory, Gumroad, BoldSign, Zoho Sign, Chargebee, Mollie | les deux |
| A6, développement et RH | GitLab, Bitbucket, Sentry, PagerDuty, Workable, Lever, Ashby, BambooHR | les deux |
| A7, sites, formulaires, mesure | Ghost, Contentful, Drupal, Jotform, Fillout, Tally, Matomo, Plausible, PostHog, Mixpanel | clé surtout |
| A8, Google et Microsoft | Docs, Sheets, Drive (après G), Excel, Word, OneDrive, SharePoint, Dropbox, Box | bouton |
| A9, rendez-vous, design, temps | Calendly, Cal.com, Zoom, Microsoft Bookings, Figma, Canva, Miro, Harvest, Toggl | bouton surtout |

Cela fait 81 applications nouvelles, plus les 20 branchées et les 7 du bloc N : 108 candidates, dont une trentaine par paquet à clé. Le mode de connexion de ces paquets reste à vérifier, et une partie tombera (OAuth seul, connexion absente) : c'est arrivé à Pipedrive, Xero et DocuSign. Les trente applications de l'annexe A comblent cette perte et mènent la cible entre 100 et 120.

Chaque vague : 10 à 15 heures après le socle. Facebook attend la correction du numéro de page pris pour un numéro de sécurité sociale (W7), Instagram et Pinterest le dépôt d'une image, qui n'existe pas (une pièce ne part que dans un mail).

Ce que A1 a fait (14.12.2026). Les choix de Julien du 14.12.2026 : Asana, ClickUp et monday créent des tâches sans les lire ; Coda reçoit une entrée « document » ; la consigne de `resume-page` est proposée par la session et relue par Julien ; OneNote passe au bloc G. Aucun geste nouveau, aucune table, aucune migration, aucun champ d'état, aucune variable, aucun Worker, aucune liaison. Les huit applications à bouton ont une connexion gérée par le fournisseur (Trello en OAuth 1, les autres en OAuth 2, toutes de type « api ») : aucune ne sort de la vague pour sa connexion, et aucune remplaçante de l'annexe A n'entre. Le relevé de S7 a tourné à blanc sur chacune (la liste de ses outils, rien d'appelé) ; le relevé des réponses attend les comptes d'essai (décision 6). `gestion_projet__creer_tache` part vers Trello (`TRELLO_ADD_CARDS`, une liste de 24 signes hexadécimaux), Asana (`ASANA_CREATE_A_TASK`, un projet en chiffres, `data.projects.0`), ClickUp (`CLICKUP_CREATE_TASK`, une liste en chiffres), Jira (`JIRA_CREATE_ISSUE`, la clé du projet, le type « Task » en constante), monday (`MONDAY_CREATE_ITEM`, un tableau en chiffres) et Microsoft Planner (`MICROSOFT_PLANNER_CREATE_TASK`, un plan de 28 signes) ; monday et Planner n'ont pas de champ de description, la description d'une tâche s'y perd. `gestion_projet__tickets` part vers Trello (les cartes ouvertes du titulaire, `idMember` « me »), Jira (une JQL constante, `updated >= -30d`) et Planner (les tâches assignées au titulaire), 25 au plus, chacune avec sa coupe (`trello_cartes`, `jira_tickets`, `planner_taches`) qui ne garde ni identifiant, ni lien, ni adresse, ni jeton de page. Asana, ClickUp et monday ne listent rien sans un identifiant d'espace ou de tableau, que l'entrée vide de `tickets` n'a pas. Coda entre par sa clé, dans le Worker « a » (`@activepieces/piece-coda` 0.3.7, MIT, hôte fixe `coda.io`, rang 16), fermée comme Pipedrive : six actions offertes aux agents, dont `create_page` en écriture contrôlée (le titre en ligne, le contenu en texte converti, `contentFormat` posé à « markdown », sous-titre et icône exclus) et `get_page_content`, coupée (`coda_page` : le texte, `truncated`, `completed`). `documents_notes__creer_page` et `documents_notes__lire_page` gagnent une entrée facultative `document`, exigée par Coda seul (`requis`, contrôlé au lancement), et `compte-rendu-document`, `rediger-document` et `resume-page` la prennent. Confluence lit une page (`CONFLUENCE_GET_PAGE_BY_ID`, coupe `confluence_page`, le titre et le corps de stockage) ; elle ne crée pas de page, parce que l'outil exige un espace (`spaceId`) que le geste n'a pas, et un corps en XHTML de stockage. La consigne de `resume-page` dit désormais la forme de chacune des trois applications ; sa version reste 1, comme au bloc E. Une première rédaction (« From Notion… ») était masquée par la passerelle en noms de personnes : la consigne retenue passe intacte. Les inventaires figés de S2a à S2e sont régénérés pour les seuls ajouts, et un essai de W2 qui interdisait ClickUp dans la table des gestes le laisse entrer. Essais : `clone/test/workflows-a1.test.ts` et `workflows-a1-documents.test.ts`. Avant A1 : 2 608 essais vitest et 122 node ; après : 2 655 et 122. Ce qui corrige le plan : `atlassian`, dans `_familles.yaml`, est le serveur du catalogue de MEGGA et n'a aucun outil chez le fournisseur, où Jira et Confluence sont deux applications ; elles sont ajoutées à côté, avec Planner et OneNote. Au déploiement, l'en-tête de `creer_page` et de `lire_page` change : une pause de ces trois workflows échoue en `gestes_changes` ; ajouter une application à un geste ne touche aucune autre pause. Restent ouverts : aucun compte d'essai, donc aucune forme de réponse confrontée ; Planner n'a qu'une version, `00000000_00` ; Trello pourrait ignorer `limit` (au-delà de 25 cartes, la coupe échoue, fermée) ; l'identifiant d'une liste Trello ne se voit pas dans l'interface ; un projet Asana sur dix environ a une clé de Luhn valable et fait passer la demande en classe A ; Jira doit avoir le type « Task » dans le projet ; le lien de téléchargement de l'export de Coda peut viser un autre hôte que `coda.io`, et la lecture échoue alors, fermée ; l'export de Coda peut attendre plus longtemps que le délai d'une action ; le corps de Confluence est souvent coupé à 20 000 signes ; les descriptions des trois workflows de notes ne nomment pas le document de Coda (texte de Julien). La lecture de Linear (`tickets`) n'a toujours pas de coupe, hors de A1. Après les deux relectures du 14.12.2026 : la liste Jira demande ses neuf champs (`fields`), sans quoi la recherche peut ne rendre que la clé des tickets ; les formes `doc_coda` et `page_coda` du sas ont les bornes du lancement (4 à 32 signes, « canvas- » puis 1 à 32) ; un essai vérifie que chaque requis d'une lecture à clé est un champ que le geste envoie. La coupe Jira ne garde plus le nom de la personne assignée (choix de Julien du 14.12.2026), comme Trello et Planner. Restent, sans réponse réelle : l'outil de Confluence n'a pas de paramètre de format du corps, et une page rendue sans `body.storage` se lirait « sans texte » ; une redirection de `coda.io/blobs/…` vers un autre hôte ferait échouer toute lecture Coda ; une page Coda de plus de 5 000 000 octets échoue au Worker avant que le paquet ne la coupe, donc `truncated` n'arrive jamais, et la consigne de `resume-page` n'en parle plus (choix de Julien du 14.12.2026). Hors de A1, pour toutes les applications à clé : un identifiant lu dans un contenu peut être proposé par l'agent hors workflow (seul le « oui » du titulaire l'arrête), et le détecteur de secrets ne voit pas une clé en forme d'UUID annoncée par « clé », « token » ou « api key ».

Ce que A2 a fait (14.12.2026). Les choix de Julien du 14.12.2026 : Zoho Books et Zoho Invoice reçoivent une entrée facultative « organisation » ; la coupe de Zoho Invoice ne garde pas la devise, pour que le texte de `point-paiements` reste juste sans changer ; Square sort sans remplaçante. Aucun geste nouveau, aucune table, aucune migration, aucun champ d'état, aucune variable, aucun Worker, aucune liaison, aucun code dans le sas : de la donnée et des essais. Les neuf applications de la vague ont une connexion gérée par le fournisseur, en OAuth 2 et de type « api » ; le relevé de S7 a tourné à blanc sur chacune (la liste de ses outils, rien d'appelé), le relevé des réponses attend les comptes d'essai (décision 6). Deux sortent faute de geste, ce qui corrige le tableau. FreshBooks n'a que dix outils (webhooks, utilisateurs, clients, projets, écritures de journal) : ni facture, ni rapport, ni facture fournisseur. FreeAgent (annexe A) la remplace. Square a des factures et des litiges, mais sa liste de factures exige un lieu (`location_id`) et n'a aucun filtre d'état, et la pièce d'un litige exige une clé d'idempotence (`idempotency_key`) neuve à chaque appel, qu'une constante ne donne pas : du code. Moneybird, l'autre remplaçante de la comptabilité, est écartée : 31 de ses 32 outils exigent l'administration, et sa connexion gérée ne lit que les factures de vente.

Le CRM. `crm__chercher_contact` part vers Salesforce (`SALESFORCE_SEARCH_CONTACTS`), Zoho CRM (`ZOHO_SEARCH_CONTACTS`), Attio (`ATTIO_PEOPLE_LIST_PERSONS`, filtre par adresse) et Capsule (`CAPSULE_CRM_SEARCH_PARTIES`, recherche floue `q`), cinq fiches au plus. `crm__affaires` part vers Salesforce (une requête SOQL constante, les affaires ouvertes, 20 au plus), Zoho CRM, Attio et Dynamics 365 (`statecode eq 0`), 20 au plus. `crm__creer_contact` part vers Salesforce, Zoho CRM, Capsule et Dynamics 365. `crm__creer_tache` part vers Attio (sans corps : l'outil n'a que `content`), Capsule et Dynamics 365 ; aucune tâche ne s'attache à une fiche, comme chez HubSpot et Pipedrive, et aucune ne dépend d'un identifiant. Chaque lecture a sa coupe (`salesforce_contacts`, `salesforce_affaires`, `zoho_contacts`, `zoho_affaires`, `attio_personnes`, `attio_affaires`, `capsule_parties`, `dynamics_affaires`), qui ne garde ni identifiant, ni lien, ni jeton de page. Les écritures sont contrôlées comme celles de HubSpot (P1) et de Pipedrive : prénom, nom et sujet en ligne, corps en texte, prénom et nom lus du mail permis (`lus_controles`). L'échéance d'une tâche Capsule (`dueOn`) est ramenée au jour du titulaire (`jours`), ce qui ferme l'outil de tâche pour les agents (`champs_fermes`), comme `create_activity` de Pipedrive : un agent n'y attache plus de tâche à une fiche. Le nom court de Zoho CRM chez le fournisseur est `zoho` : `zoho_crm`, dans `_familles.yaml`, n'existait nulle part ailleurs et est remplacé ; Capsule et Dynamics 365 y entrent. Ne sont pas portés : la tâche de Salesforce (le schéma de `SALESFORCE_CREATE_TASK` a une propriété qui nomme le fournisseur, et le clone n'offre pas un tel outil, `cleNommee` dans `src/titulaire/tiers.ts` : le pont échouerait en `pont_outil_absent` ; l'outil générique met les champs dans un objet imbriqué, que `jours` ne ramène pas au jour) ; la tâche de Zoho CRM (aucun outil de tâche ; l'outil générique d'enregistrement met l'échéance dans un chemin imbriqué, que `jours` et les écritures contrôlées ne savent pas ramener au jour) ; la recherche de Dynamics 365 (un filtre OData seul, où l'adresse devrait entrer dans une expression : du code) ; le contact d'Attio (sa connexion gérée n'a pas la portée d'écriture des fiches) ; les affaires de Capsule (ni tri ni filtre des affaires ouvertes). Le piège des identifiants de Close et folk n'est pas là : les identifiants de Salesforce (15 ou 18 signes commençant par 0), d'Attio et de Dynamics 365 (UUID) et de Capsule (8 ou 9 chiffres) ne passent ni pour un secret ni en classe A. Ceux de Zoho CRM (18 ou 19 chiffres) passent pour une carte environ une fois sur dix quand ils commencent par 2 à 6, et en classe A aussi souvent ; les coupes les retirent tous, et la réponse d'un contact créé, qui porte le sien, est alors remplacée par le texte de retrait, le contact étant bien créé (`repondre-prospect` ne lit pas cette réponse).

La comptabilité et la facturation. `comptabilite__factures_en_retard` part vers FreeAgent (`view` « overdue », coupe `freeagent_factures`) et Zoho Books (`status` « overdue », coupe `zoho_books_factures`) ; `facturation_paiement__factures_ouvertes` vers Zoho Invoice (`status` « unpaid », coupe `zoho_invoice_factures`), 20 au plus, montants en unités. Les deux gestes gagnent l'entrée facultative `organisation`, tapée par le titulaire, à la forme fermée `organisations_zoho` (6 à 20 chiffres, sans zéro en tête), déclarée à l'identique dans `zoho_books.json` et `zoho_invoice.json` ; `relancer-impaye` et `point-paiements` la prennent, leur version reste la même. Ne sont pas portés : la facture fournisseur de Zoho Books (le numéro lu ne peut aller à `bill_number`, une étiquette lue s'écrit en `…Number` ; et le fournisseur et le compte tapés, de 15 ou 19 chiffres, font retirer le message du titulaire comme une carte environ une fois sur dix chacun) ; son compte de résultat (il exige un début d'exercice, que `dates` ne calcule pas) ; la facture fournisseur de FreeAgent (une échéance requise, et des liens d'API complets pour le contact et la catégorie) ; son compte de résultat (il ne rend que des totaux, sans mois ni postes, et les textes de `point-mensuel` et `budget-reel` en attendent) ; tout litige hors de Stripe. Au déploiement, l'en-tête de `factures_en_retard` et `factures_ouvertes` change : une pause de `relancer-impaye` ou de `point-paiements` échoue en `gestes_changes`. L'essai qui reprend `relancer-impaye` sous son graphe de la version 1 (`workflows-e.test.ts`) lui donne l'entrée et la correspondance nouvelles, sans toucher au nombre ni au rang des étapes. Une organisation absente n'est pas refusée au lancement : sur la voie du bouton, une lecture ne déclare pas de champ requis, et Zoho refuse alors l'appel, à la première étape. Après les deux relectures du 14.12.2026 : la tâche de Salesforce sort (plus haut), et la garde des gestes (`clone/outils/garde-gestes.mjs`) refuse désormais un outil épinglé dont une clé du schéma nomme le fournisseur, parce que les schémas réduits de `clone/test/outils/` ne le montrent pas ; le contact de Capsule n'exige plus de nom (l'outil n'exige que `type`, un prénom seul suffit) ; Zoho Books trie les factures en retard par échéance croissante, pour que les 20 gardées soient les plus anciennes. Trois constats restent, sans changement de code ni de texte dans ce lot. Les affaires de Zoho CRM et d'Attio comptent les affaires gagnées et perdues, comme celles de HubSpot et de Pipedrive : leurs étapes sont nommées par chaque compte, et `revue-pipeline` les voit. La recherche de Salesforce (partielle) et de Capsule (floue) peut rendre une autre fiche que celle de l'adresse tapée, et les textes de `fiche-avant-rendez-vous` et `relancer-prospect` ne disent pas de garder la seule fiche dont l'adresse est exactement celle-là (texte de Julien). Un workflow dont un geste n'a pas l'application retenue n'est pas refusé au lancement : avec Zoho CRM seul, `relancer-prospect` envoie le mail puis échoue à la tâche (`pont_aucune`), comme avec Close ou folk aujourd'hui ; le refus au lancement est du code du moteur, hors de A2. Essais : `clone/test/workflows-a2.test.ts` (44). Avant A2 : 2 655 essais vitest et 122 node ; après : 2 701 et 122. Les inventaires figés de S2a à S2e sont régénérés pour les seuls ajouts, et W5, W6, W7, W11, A1 et E retouchés a minima. Restent ouverts, sans compte d'essai : la forme réelle des réponses (le filtre court d'Attio, `status.title` et `currency_value`, la réponse vide de Zoho CRM, peut-être sans `data`, qui ferait échouer une recherche sans résultat) ; la recherche de Salesforce par `email` est partielle, et « jo@ex.ch » peut trouver une autre adresse qui la contient ; la recherche de Zoho CRM pourrait exiger une portée que la connexion gérée n'a pas ; trois connexions demandent une valeur que le relais n'envoie pas (la région de Zoho, « com » par défaut, alors qu'un compte européen vit sur `zoho.eu` ; le nom de l'organisation de Dynamics 365, sans valeur par défaut ; le « User Agent » de FreeAgent) ; que `status` « unpaid » de Zoho Invoice rende bien les factures ouvertes. FreshBooks et Square restent dans `_familles.yaml`, sans geste.

Ce que A3 a fait (15.12.2026). Le choix de Julien du 15.12.2026 : la vague garde Microsoft Teams et Freshservice, remplaçante de Help Scout par sa clé ; Gorgias, Help Scout, Webex et Discord sortent ; Intercom, Zoho Desk et Freshdesk attendent un lot de code. Le relevé de S7 a tourné à blanc sur les huit applications et sur les remplaçantes du support de l'annexe A (la liste de leurs outils, rien d'appelé) ; le relevé des réponses attend les comptes d'essai (décision 6). Aucun geste nouveau, aucune table, aucune migration, aucun champ d'état, aucune variable, aucun Worker, aucune liaison.

Ce qui corrige le plan. Une valeur classée A ou prise pour un secret dans les arguments d'un outil tiers fait refuser l'appel (`clone/src/titulaire/tiers.ts`, `filtre`, et `clone/src/titulaire/moteur.ts`, le refus « donnée sensible vers un outil tiers ») : elle ne fait pas passer la demande aux modèles maison, comme A1 le disait pour les projets Asana et A2 pour les identifiants de Zoho CRM. Un identifiant tapé pris pour une carte fait donc échouer l'étape. La règle « secu-fr » de la classe A (`clone/passerelle/src/classes.ts`) prend tout nombre de 15 chiffres qui commence par 1 ou 2 : l'identifiant d'exemple d'une conversation Intercom (215472278547564) est refusé à chaque appel. Le relais crée la configuration gérée sans aucun champ et demande le lien sans valeur de connexion (le module du relais pour la voie du fournisseur, la création de la connexion) : le manque laissé par A2 touche aussi Zoho Desk (l'extension de domaine, « com » par défaut, alors qu'un portail européen vit sur `zoho.eu` ; `orgId` n'est jamais envoyé), Gorgias (le sous-domaine, requis et sans valeur par défaut : la connexion ne peut pas démarrer) et Intercom (la région hors des États-Unis). Le relais n'est pas changé dans ce lot.

Ce qui sort, et pourquoi. Gorgias : la connexion ne démarre pas sans le sous-domaine, et sa réponse exige un canal et des adresses. Help Scout : son paquet (`@activepieces/piece-help-scout` 0.3.6) n'a qu'un OAuth2 par une application créée par l'utilisateur, que le moteur des Workers ne prend pas (`SECRET_TEXT` et `CUSTOM_AUTH` seulement), et le fournisseur n'en gère pas la connexion. Webex : la lecture des messages exige un espace (`roomId`), que le détecteur de secrets retire à chaque fois. Discord : `discord` ne lit aucun message, et `discordbot` exige le serveur (`guild_id`) sans borner la recherche à hier. Attendent un lot de code : Intercom (sa réponse exige l'identifiant de l'administrateur, `admin_id`, que rien ne donne ; sa liste de la semaine demande un horodatage calculé ; ses identifiants butent sur « secu-fr »), Zoho Desk (sa réponse exige une adresse d'envoi ; un ticket sur dix environ est pris pour une carte ; la recherche manque à la connexion gérée) et Freshdesk (son paquet, 0.3.8, n'a que cinq lectures, sans réponse ni conversation : il faudrait une intégration écrite par MEGGA). Une lecture de ticket sans la réponse ne leur est pas donnée : `repondre-ticket` et `relancer-ticket` paieraient la lecture, puis échoueraient à la réponse.

Microsoft Teams. `messagerie_equipe__messages_veille` part vers `MICROSOFT_TEAMS_SEARCH_MESSAGES` (version 20261211_00), une requête constante (`sent>=today-1 AND sent<today`), 25 au plus, coupe `teams_messages_veille` (le total, l'indication qu'il en reste, l'extrait, la date, l'objet et le corps de chaque message ; ni auteur, ni identifiant d'équipe, de canal ou de conversation, ni lien). La consigne de `resume-canaux` ne change pas (texte de Julien) : avec Teams, le résumé est par sujet et non par canal, la réponse ne portant pas le nom du canal, et la recherche mêle les conversations privées et les notes personnelles aux canaux.

Freshservice. Il entre par sa clé dans le Worker « b » (`@activepieces/piece-freshservice` 0.3.3, MIT, rang 17), parce que son hôte vient de la clé : le paquet construit `https://<sous-domaine>.freshservice.com`, et le filtre de sortie n'ouvre que l'hôte de l'adresse tapée, si bien qu'une adresse hors de `freshservice.com` ne reçoit jamais la clé ; le titulaire tape l'adresse entière, le sous-domaine seul est refusé. Quatre morceaux de code, acceptés par Julien : une sonde de la clé (`sondeFreshservice`, `GET /api/v2/agents/me`), parce que la vérification du paquet prend un 429 ou une panne pour une clé refusée ; un mot de passe Basic écrit tel quel (`basic.motDePasseLitteral`, « X »), pour que le masque du moteur couvre l'en-tête que le paquet envoie ; une date nouvelle des correspondances, `il_y_a_7_jours` ; et la donnée. `support_client__lire_ticket` part vers `ai_get_ticket` (avec les conversations, coupe `freshservice_ticket`, dix conversations au plus), `support_client__repondre` vers `ai_reply_to_ticket` (réponse publique, envoyée par e-mail au demandeur : écriture contrôlée, le corps en texte, le numéro du ticket en champ fermé, `cc_emails` et `bcc_emails` exclus ; l'application est fermée comme Pipedrive), `support_client__demandes_semaine` vers `ai_search_tickets` (25 au plus, `updated_since` à sept jours, coupe `freshservice_tickets`, qui garde le numéro du ticket que `retours-vers-backlog` cite). Freshservice entre dans `support_client` de `_familles.yaml`. Ses numéros de ticket (1 à 6 chiffres) ne passent ni pour un secret ni en classe A. Le paquet recopie les mêmes bibliothèques que PandaDoc et Invoice Ninja (`embarquees.json`) ; sa copie d'undici entre dans les sorties directes connues (`clone/outils/sorties-directes.mjs`), relue : l'agent TLS du paquet part en option `dispatcher` d'un `fetch` que workerd ignore. Son logo est dans `console/public/logos/freshservice.svg` : la console doit être redéployée pour le servir.

Essais : `clone/test/workflows-a3.test.ts` (26) ; les inventaires figés de S2a à S2e régénérés pour les seuls ajouts, et W3, W11, N1, A1, A2 et la console (`clone-cle-s2e`) retouchés a minima. Avant A3 : 2 870 essais vitest et 123 node ; après : 2 896 et 123 (un essai de durée de W12, « lecture-bornee », a dépassé sa seconde sous la charge de ce Mac et passe seul). Au déploiement, l'en-tête des quatre gestes ne change pas : ajouter une application ne touche aucune pause. Restent ouverts, sans compte d'essai : la syntaxe de la requête Teams ; si Freshservice accepte `updated_since` en date seule ; `demandes_semaine` compte chez Freshservice les tickets modifiés depuis sept jours, et non créés comme chez Zendesk, ce que la consigne de `synthese-demandes` ne dit pas (texte de Julien) ; les notes privées d'un ticket arrivent à la rédaction, marquées `private` (une coupe ne compare que des chaînes et ne peut pas les retirer) ; la réponse part en HTML chez Freshservice, et ses sauts de ligne ne sont pas vérifiés ; Freshservice est un centre de services informatiques interne plus qu'un support client ; le Worker « b » offre aussi aux agents six lectures de Freshservice (agents, demandeurs, groupes, départements, changements) ; dans `retours-vers-backlog`, des numéros de 1 à 4 chiffres séparés d'une simple espace peuvent passer pour une carte (382 tirages sur 3 000), ce que des virgules évitent ; le démarrage du Worker « b » avec un paquet de plus n'est pas mesuré. Après les deux relectures du 15.12.2026, rien à corriger avant fusion ; restent notés : `ai_get_ticket` ne rend que les dix premières conversations, les plus anciennes, si bien que sur un long ticket la rédaction ne voit pas la dernière question du demandeur, et rien ne le signale (le paquet n'a aucune action qui liste les conversations) ; un numéro tapé « INC-4521 » ou « #4521 », comme l'interface l'affiche, est refusé au lancement, seuls les chiffres passent ; une adresse de portail personnalisée est refusée par la sonde avec le message d'une clé refusée ; l'hôte n'est borné à `freshservice.com` que par la sonde et le paquet, pas par le fichier de l'application, et une version future du paquet qui accepterait un domaine personnalisé suffirait à l'ouvrir (un suffixe d'hôte déclaré serait du code) ; on ne sait pas si Freshservice envoie la réponse aux copies déjà posées sur le ticket, que la coupe ne montre pas ; la coupe Teams garde le corps en HTML, où des mentions, des pièces et des adresses d'images portant l'identifiant de la conversation peuvent arriver à la rédaction, ou faire retirer la réponse entière par le détecteur de secrets ; la date de Freshservice est un jour du fuseau du titulaire, que Freshservice lit sans doute en UTC, et le « today » de Teams est sans doute compté en UTC.

Ce que A4 a fait (15.12.2026). Le choix de Julien du 15.12.2026 : la vague se fait en donnée seule, avec Reddit, Pinterest, Meta Ads, TikTok Ads, Kit et Omnisend ; le lien d'image de Pinterest est tapé, sans forme fermée. Le relevé de S7 a tourné à blanc sur les onze applications et sur les remplaçantes de l'annexe A (la liste de leurs outils, rien d'appelé) ; le relevé des réponses attend les comptes d'essai (décision 6). Les dix applications à bouton ont une connexion OAuth2 gérée par le fournisseur. Aucun geste nouveau, aucune table, aucune migration, aucun champ d'état, aucune variable, aucun Worker, aucune liaison, aucun code dans le sas : de la donnée et des essais.

Ce qui corrige le plan. Facebook attend toujours la correction de W7 : `FACEBOOK_CREATE_POST` exige `page_id`, et une page de 15 chiffres commençant par 1 ou 2 est classée A à chaque fois (« secu-fr », `clone/passerelle/src/classes.ts`), donc l'appel est refusé ; une page de 16 chiffres l'est une fois sur dix (carte). Instagram ne publie pas sans image ni vidéo, et en deux appels, le second prenant l'identifiant rendu par le premier, ce que la table refuse (un identifiant lu ne remplit jamais un identifiant). YouTube ne publie qu'une vidéo déposée. Pinterest publie par un lien d'image : le dépôt n'est pas nécessaire, contrairement à ce que disait ce plan. Google Business Profile n'a aucune famille, et son établissement s'écrit `accounts/…/locations/…`, ce qu'aucun genre d'identifiant ne dit : du code. ActiveCampaign (`@activepieces/piece-activecampaign` 0.3.2) n'a aucune action de campagne, seulement deux déclencheurs (clic, rebond) que le moteur n'offre pas : il ne porte aucun geste de l'e-mailing et revient avec `ajouter-abonne` (W19), avec une sonde et une borne d'hôte (le paquet accepte toute adresse https). Les remplaçantes ne comblent rien : Pinterest Ads et Reddit Ads exigent un compte, comme Meta Ads ; Mailjet porterait l'e-mailing mais n'a qu'une connexion Basic, que le moteur des Workers ne prend pas ; Constant Contact n'a pas de connexion gérée. Un champ exigé par une seule application (`requis`) n'est admis que pour une écriture contrôlée ou une lecture d'application à clé (`clone/commun/ecritures.ts`) : sur la voie du bouton, ni le compte, ni la communauté, ni le tableau, ni l'image ne sont contrôlés au lancement. Meta Ads sans compte est refusé à l'étape (le schéma de l'outil exige `object_id`) ; TikTok Ads part sans `advertiser_id` et TikTok refuse ; Reddit sans communauté échoue après la rédaction, qui est payée ; Pinterest sans image propose une épingle que Pinterest refusera. Le préfixe de MEGGA (`prefixes`) ne peut pas poser `act_` : il exige un préfixe fini par « / » (`clone/commun/gestes.ts`).

Les gestes. `reseaux_sociaux__publier` gagne quatre entrées facultatives (`titre`, `communaute`, `tableau`, `image`) et part vers Reddit (`REDDIT_CREATE_REDDIT_POST`, version 20261214_00, `kind` « self », la communauté sans « r/ », forme `communautes_reddit`, 3 à 21 signes) et Pinterest (`PINTEREST_CREATE_PIN`, 20261123_00, le texte en description, l'image par `media_source.url`, le tableau en chiffres, forme `tableaux_pinterest`). `publicite__rapport` gagne l'entrée facultative `compte` et part vers Meta Ads (`METAADS_GET_INSIGHTS`, 20261211_00, sept jours, niveau campagne, 50 au plus, coupe `metaads_insights_semaine`) et TikTok Ads (`TIKTOK_ADS_GET_REPORT_INTEGRATED`, 20261204_00, d'`il_y_a_7_jours` à `hier`, 50 au plus, coupe `tiktok_rapport_semaine`). `emailing__rapports_campagnes` part vers Kit (`KIT_LIST_BROADCAST_STATS`, 20261210_00, coupe `kit_diffusions`) et Omnisend (`OMNISEND_LIST_CAMPAIGNS`, 20261211_00, coupe `omnisend_campagnes`), cinq campagnes chacun. Aucune coupe ne garde d'identifiant, de lien, de curseur ni d'adresse. Le compte Meta se tape avec son préfixe (`act_`, puis des chiffres, forme `comptes_meta_ads`) : sur 4 000 tirages par longueur, de 9 à 17 chiffres, il n'est jamais classé A ni pris pour un secret, alors que les chiffres seuls le sont une fois sur dix, et à chaque fois à 15 chiffres commençant par 1 ou 2. L'annonceur TikTok (19 chiffres) est pris pour une carte une fois sur dix, et l'appel est alors refusé, comme un projet Asana en A1. `rediger-post` prend les quatre entrées et `application`, et `tableau-publicite-semaine` le compte ; leurs versions et leurs consignes ne changent pas. `_familles.yaml` : Pinterest dans `reseaux_sociaux`, TikTok Ads dans `publicite`, Kit et Omnisend dans `emailing` ; `specialistes.json` régénéré. Les logos des six applications sont déjà servis par la console (`console/public/logos/`, `clone/commun/logos.json`) : elle n'a pas à être redéployée. Essais : `clone/test/workflows-a4.test.ts` (27) ; les inventaires figés de S2a à S2c régénérés pour les seuls ajouts, et A1, A2, A3, E, W3, W6, W7 et S2b retouchés a minima. Avant A4 : 2 896 essais vitest et 123 node ; après : 2 923 et 123. Au déploiement, l'en-tête de `reseaux_sociaux__publier` et de `publicite__rapport` change : une pause de `rediger-post` ou de `tableau-publicite-semaine` échoue en `gestes_changes` ; `rapports_campagnes` et `budget` ne changent pas.

Restent ouverts, sans compte d'essai : la forme réelle des réponses ; Kit et Omnisend n'ont pas de tri, et les cinq campagnes lues ne sont peut-être pas les plus récentes ; l'ordre des lignes TikTok ; la connexion de TikTok Ads exige `authorizationUrl`, que le relais n'envoie pas (on ne sait pas si l'application gérée le donne) ; l'application gérée de Pinterest est peut-être à un palier d'essai, qui ne crée pas d'épingle ; la description d'une épingle a 800 signes au plus et son titre 100, le titre Reddit 300, et rien ne les borne ; un lien d'image signé (S3) est pris pour un secret ; la consigne de `rediger-post` dit « Write a LinkedIn post » et celle de la publicité parle de `costMicros`, sans dire `spend` pour Meta Ads et TikTok Ads ; la note des 50 campagnes n'arrive à la rédaction que pour Google Ads ; `alerte-budget-publicite` ne sert que Google Ads (le dépassement est du code, déclaré pour un seul fichier) ; Omnisend ne donne que des nombres, et la rédaction calcule les taux (textes de Julien). Ce que W19 pourra faire : `ajouter-abonne` vers Kit (`KIT_CREATE_SUBSCRIBER`), Omnisend et ActiveCampaign (deux écritures, du code) ; `resultats-publications` vers YouTube (`QUERY_ANALYTICS`) et Pinterest (`GET_ACCOUNT_ANALYTICS`), en donnée ; `avis-a-traiter` vers Google Business Profile (`GET_REVIEWS`) seul, après sa forme d'établissement ; `point-acquisition` ne trouve rien ici. Instagram lirait les statistiques du compte connecté (`GET_USER_INSIGHTS`), dont le type de date reste à vérifier ; Facebook (la page) et Reddit (aucune lecture ne rend le compte connecté) n'ont aucune lecture utile sans code. Après les deux relectures du 15.12.2026, rien à corriger avant fusion ; restent notés : le lien d'image de Pinterest n'est contrôlé ni au lancement ni au pont, où seul un champ à forme fermée doit être écrit exactement par le titulaire (`identifiantsValides` et le pont, `clone/src/titulaire/workflows.ts`) ; le modèle peut donc y mettre un lien que le titulaire n'a pas tapé, et l'épingle reste toujours proposée, le lien visible dans l'aperçu ; exiger un lien tapé, en https, serait du code ; le gestionnaire de publicités de Meta montre le compte en chiffres seuls, et un titulaire qui le recopie sans `act_` est refusé au lancement ; Meta Ads est lu au niveau des campagnes sur un compte `act_`, ce que la description de l'outil déconseille, et un rapport vide sans erreur reste possible ; un tableau Pinterest (18 chiffres) est pris pour une carte une fois sur dix environ, comme un annonceur TikTok, et l'interface de Pinterest ne montre pas son numéro ; Reddit sans titre et Pinterest sans tableau échouent aussi après la rédaction payée ; la forme des communautés Reddit (3 à 21 signes) refuse les anciennes communautés de deux lettres, comme r/de ; le plafond de la coupe Meta vaut aussi pour la liste des actions de chaque campagne. Avec W17 entré dans la branche : 2 973 essais vitest et 123 node.

### Bloc W, les workflows nouveaux

42 workflows en six vagues, pour arriver à 86. Chacun est décrit en annexe C avec ses étapes, ses gestes et ses spécialistes.

| Vague | Workflows | Gestes nouveaux | Heures |
|---|---|---|---|
| W14, les métiers, sans geste nouveau | rappel-rendez-vous, suivi-apres-rendez-vous, pieces-manquantes, echeances-table, ordre-du-jour, retours-vers-backlog, budget-reel, decliner-contenu, rediger-annonces, calendrier-editorial | 0 | 8 à 11 |
| W15, le bureau | creer-tache, tache-depuis-mail (lot du corps, voir plus bas), taches-en-retard, retrouver-document, completer-page, chercher-ligne, mettre-a-jour-ligne | 4 | 9 à 12 |
| W16, les ventes | noter-echange, creer-affaire, affaires-dormantes, taches-du-jour, avancer-affaire | 4 | 8 à 10 |
| W17, la finance | echeancier-fournisseurs, point-creances, cloture-mois, paiements-echoues, point-abonnements, temps-a-facturer | 6 | 10 à 13 |
| W18, le support et le recrutement | tickets-en-attente, noter-ticket, ticket-depuis-mail, historique-client, postes-ouverts, fiche-avant-entretien, candidat-depuis-mail | 7 | 10 à 13 |
| W19, le marketing | ajouter-abonne, resultats-publications, termes-de-recherche, point-acquisition, pages-a-retravailler, creer-page, avis-a-traiter | 7 | 10 à 13 |

Ce que W15 a fait (14.12.2026). Les choix de Julien du 14.12.2026 : `tache-depuis-mail` sort de la vague pour un lot à part ; les tableurs sont codés dans la vague, Airtable et Coda ; l'échéance d'une tâche part vers Linear, Asana, Jira et Trello (ClickUp, monday et Planner créent toujours sans échéance) ; les versions Notion `20261211_00` et Linear `20261211_01` sont reprises, et le déploiement se fait aux heures creuses. Six workflows, quatre gestes nouveaux (`gestion_projet__taches_en_retard`, `documents_notes__completer_page`, `tableurs_bases__chercher_ligne`, `tableurs_bases__modifier_ligne`), aucune table, aucune migration, aucun champ d'état, aucune variable, aucun Worker, aucune liaison. Ce qui corrige le plan. `tache-depuis-mail` ne peut pas tourner avec une vraie boîte : la recherche de mails (`clone/src/titulaire/mains.ts:186`, `corps: false`) ne rend jamais le corps, seule la boîte de démonstration en rend 200 signes ; il faut d'abord rendre à un workflow le corps borné d'un mail trouvé, avec une relecture de sécurité, dans un lot à lui. `documents_notes__chercher` prend un champ « termes » au lieu de « requete » : « requete » est un texte libre, et la recherche vers Notion, Confluence et Coda part dans `query`, qui n'en est pas un ; un contenu lu ne peut donc pas choisir les termes. Airtable n'admettait qu'une écriture et une lecture de cellules (`CellulesDef`) : chercher et modifier une ligne ont demandé du code. L'annexe C n'a pas de colonne de spécialistes, comme le disait le bloc W : les rattachements de la vague (57) sont choisis par la session, chacun dans une famille du spécialiste. Les tâches et les notes. `creer-tache` (A) calcule l'échéance (`date_plus_jours` depuis aujourd'hui, « jours » requis ; un nombre négatif donne une échéance passée, le schéma d'entrée n'a pas de borne). `taches-en-retard` (T) lit Jira (une JQL constante, `duedate < startOfDay()` et non terminés) et Trello (`due:overdue due:incomplete is:open`), 20 au plus, coupes `jira_tickets` et `trello_retard`. `retrouver-document` (T) cherche dans Notion (`NOTION_SEARCH_NOTION_PAGE`), Confluence (`CONFLUENCE_SEARCH_CONTENT`) et Coda (`list_docs`), 20 au plus, coupes `notion_recherche`, `confluence_recherche`, `coda_documents`. `completer-page` (A) ajoute à la fin d'une page Notion (`NOTION_ADD_MULTIPLE_PAGE_CONTENT`, un paragraphe, `content_blocks.0.content_block.content`) ou Coda (`update_page`, fermé : `insertionMode` « append » seul, `contentFormat` « markdown », nom, sous-titre, icône et visibilité exclus). Les tableurs. Coda entre dans `tableurs_bases`. `chercher-ligne` (T) lit Airtable par une formule que le pont bâtit seul, `{colonne} = "valeur"` (le nom de colonne sans accolade ni guillemet, la valeur sans guillemet, barre oblique inverse ni signe de contrôle, refusée sinon, jamais échappée), et Coda par `list_rows` (`filterColumn`, `filterValue`) ; la description livrée de `list_rows` nomme « Delete Rows » et la mettait au plancher : une déclaration fermée `lecturesDecrites`, dans `coda.json`, la décrit (300 signes au plus, prise seulement pour une action que l'intégration classe en lecture). `mettre-a-jour-ligne` (A) change de une à huit cellules d'une ligne : Airtable par une seconde écriture (`AIRTABLE_UPDATE_RECORD`, la ligne en forme `lignes_airtable`, « rec » et 14 signes), Coda par `update_row_by_id`, dont les cellules passent par une écriture contrôlée de conversion « cellules » (1 à 8 textes simples, ni vide, ni null, ni imbrication), refaite par le Worker. Essais : `clone/test/workflows-w15-bureau.test.ts` et `workflows-w15-tableurs.test.ts` ; avant W15 (après A2) : 2 701 essais vitest et 122 node ; après : 2 787 et 123. Au déploiement, l'en-tête de `creer_tache`, de `chercher` et des gestes de Notion et de Linear change : une pause de `resume-page`, `compte-rendu-document`, `rediger-document`, `ordre-du-jour`, `taches-compte-rendu` et `retours-vers-backlog` échoue en `gestes_changes` (accepté par Julien, heures creuses). Restent ouverts, sans compte d'essai : si la formule Airtable trouve une ligne dont la colonne est un nombre ; si Coda interprète les valeurs sans `disableParsing` (exclu) ; les formes `i-…`, `grid-` et `table-` de Coda viennent de la documentation ; la coupe `coda_lignes` garde l'identifiant de chaque ligne, `airtable_trouvees` non, donc le titulaire relit l'identifiant d'une ligne Coda pour la modifier, pas celui d'une ligne Airtable ; les descriptions des six workflows et leurs rattachements sont proposés, à relire par Julien. Après les deux relectures du 14.12.2026 : la valeur cherchée dans Airtable refuse aussi les guillemets doubles typographiques, les chevrons, les doubles primes et le guillemet pleine chasse (l'apostrophe typographique reste permise) ; deux noms de cellules qui ne diffèrent que par des espaces au bout sont refusés au sas et au Worker, Coda les retirant ; le joint des valeurs (`cellulesJointes`) ne juge plus que l'outil qui reçoit des cellules (`update_row_by_id` chez Coda, tout outil d'Airtable), plus `create_page` ni `update_page` ; la coupe `notion_recherche` lit le titre d'une page de base, rangé sous le nom de sa colonne, par un segment nouveau des coupes, `*[type=title]`, au milieu d'un chemin seulement (un « * » nu au milieu reste refusé). Restent ouverts : `list_docs`, `list_rows`, `update_page` et `update_row_by_id` de Coda sont aussi offerts aux agents en conversation, chaque écriture proposée, parce qu'un geste n'appelle qu'une action offerte (`clone/applications/src/moteur.ts:540`, `clone/src/titulaire/workflows.ts:1775`) ; Julien les garde ainsi (14.12.2026) ; la description livrée de `update_row_by_id` dit qu'une valeur vide efface une cellule, ce que le sas refuse ; Notion refuse un bloc de plus de 2 000 signes, et `completer-page` envoie la rédaction en un seul bloc ; la description de `creer-tache` parle d'échéance, que ClickUp, monday et Planner n'ont pas ; les formes de réponse de `confluence_recherche`, `notion_recherche` et `trello_retard` ne sont pas confrontées à un compte.

Ce que le lot du corps a fait (14.12.2026). Les choix de Julien du 14.12.2026 : dans une étape `clone_chercher_mails` d'un workflow qui le déclare, et nulle part ailleurs, le premier mail trouvé porte un champ `corps`, coupé à 4 000 signes (`CORPS_PREMIER_MAX`, `clone/src/titulaire/mains.ts`) ; les autres gardent leurs en-têtes, et la conversation ne change pas. Le moyen : un paramètre de plus, `corpsPremier`, que l'interprète passe (`clone/src/titulaire/workflows.ts`, `simpleSuivi`) à `executerOutil` (`moteur.ts`), puis à `faire` (`faire.ts`) et à `chercherMails` ; jamais une clé de l'entrée ni du schéma de l'outil, qu'un modèle ou un contenu pourrait écrire. L'étape le déclare dans le graphe, `"corps": true`, relu au chargement (`verifier`, `clone/commun/workflows.ts`) : un booléen strict, refusé sur tout autre outil que `clone_chercher_mails` ; sans la déclaration, ou à `false`, rien ne change. Un agent qui lance le workflow sans `lire_mail` dans ses droits (`droitsActuels`) ne reçoit jamais le corps : il ne pourrait pas le lire lui-même. Une étape qui l'a déclaré et ne l'obtient pas échoue en `corps_absent` (un motif de plus, `clone/commun/mesures.ts`) : le mail disparu entre la recherche et sa relecture (404, `boite.mail` rend null), ou la relecture en panne ; la suite ne part jamais sur les seuls en-têtes. Une recherche qui ne trouve rien rend une liste vide, sans échec. La vraie boîte cherche toujours en en-têtes, puis relit le premier mail seul par `boite.mail`, la lecture de `lire_mail` : un lot avec corps lirait les vingt mails en entier chez Gmail (`format=full`) et ferait venir les vingt corps dans la même réponse chez Microsoft, pour un seul gardé ; c'est une lecture de plus, d'un mail. La boîte d'exemple rend aussi `corps` au premier, en plus de son `debut` de 200 signes. La souillure ne change pas : le contenu est souillé et marqué `boite` avec une vraie boîte (jamais écrit dans l'état ; après une pause, l'étape qui en a besoin échoue en `contenu_efface`), « MEGGA: » y est neutralisé, il arrive échappé dans un gabarit, le fil de l'extraction n'est pas gardé, et `retenir` n'écrit toujours que les en-têtes. Aucune table, aucune migration, aucun champ d'état, aucune variable, aucun Worker, aucune liaison. `tache-depuis-mail` (A) revient, à la fin de `gestion_projet.json` : la recherche par l'objet et l'expéditeur (facultatif), l'extraction de dix tâches au plus (titre de 120 signes, description de 1 000, aucune échéance), une boucle de dix, chaque tâche proposée par `gestion_projet__creer_tache` dans l'équipe tapée ; huit spécialistes de la gestion de projet, le premier `project-manager-senior`. Ce qui corrige le plan. Six workflows livrés déclarent le corps, sur sept recherches : `tache-depuis-mail`, `repondre-prospect` (ses deux recherches, `demande` et `relecture`), `relancer-prospect`, `fixer-rendez-vous`, `preparer-rendez-vous` et `fiche-avant-rendez-vous`. Quatre recherches ne le déclarent pas : `repondre-litige`, dont la consigne interdit de citer ce que dit l'autre partie, l'auteur du mail étant l'adversaire ; `pieces-manquantes`, dont la consigne dit au modèle qu'il ne voit jamais le texte du mail (« never its text ») ; `saisir-facture-fournisseur` ; la relance d'une facture de `finance-bookkeeper-controller`, qui cherche sans expéditeur. Onze tâches sont refusées par le `maxItems` de l'extraction, avant la borne de la boucle, qui reste une seconde garde. `clone/commun/specialistes.json` ne change pas : il ne porte pas les workflows, et `python -m noyau.specialistes` le rend à l'identique. Essais : `clone/test/workflows-corps-mail.test.ts` (22), dont la déclaration refusée au chargement, son absence, l'agent sans `lire_mail`, le 404 et la panne en `corps_absent`, Outlook sur un corps long coupé à 4 000 ; `workflows-w14-a` garde son assertion d'origine (`pieces-manquantes` ne voit aucun corps) ; `workflows-w14-b` et `workflows-w15-bureau` revus (un workflow de plus à la fin de la gestion de projet). Avant le lot : 2 787 essais vitest et 123 node ; après : 2 809 et 123. Reste ouvert, d'avant ce lot, pour un lot à part : une boîte débranchée pendant la lecture laisse `boite` absent (`simpleSuivi`, `boiteConnue` au moment de marquer le résultat), et `pourBase` écrit alors le contenu lu dans l'état, puisque `boiteConnue` y répond non ; la même fenêtre vaut pour `lire_mail`. Restent aussi à relire par Julien la description et les rattachements de `tache-depuis-mail`, proposés.

Ce que W16 a fait (14.12.2026). Quatre workflows sur cinq, à la fin de `_partages/crm.json`, version 1 : `noter-echange`, `creer-affaire`, `affaires-dormantes`, `taches-du-jour` ; `avancer-affaire` n'est pas codé. Trois gestes nouveaux (`crm__noter_contact`, `crm__noter_affaire`, `crm__creer_affaire`) et une lecture (`crm__taches_ouvertes`) ; `crm__modifier_etape` n'existe pas. Aucune table, aucune migration, aucun champ d'état, aucune variable, aucun Worker, aucune liaison. La fiche lue. Une section nouvelle des fichiers d'applications, `fiches_lues`, déclare pour HubSpot, Salesforce et Capsule où la réponse de `crm__chercher_contact` porte la liste, l'identifiant, l'adresse et la preuve qu'elle est entière (le total, `done`, ou une page qui n'est pas pleine). Un calcul fermé nouveau, `fiche_lue`, relit la réponse coupée de cette recherche, dans le même workflow et pour la même application, et rend l'identifiant de la seule fiche dont l'adresse est exactement celle que le titulaire a tapée (en ASCII, sans tenir compte des majuscules) ; zéro fiche, deux fiches, une réponse coupée, incomplète, aux clés doublées ou hors de son enveloppe font échouer l'étape (`reponse_refusee`). Le champ `fiche` d'un geste ne vient que de ce calcul, refusé au chargement sinon, et une forme de fiche n'est posée que par lui au pont ; le numéro Capsule part en entier quand le schéma de l'outil le demande. Les coupes `hubspot_contacts`, `salesforce_contacts` et `capsule_parties` gardent désormais l'identifiant ; HubSpot passe à la version `20261211_00` pour tous ses gestes du CRM, et sa recherche demande sept propriétés. Les gestes. `crm__noter_contact` vers HubSpot (`HUBSPOT_CREATE_NOTE`, associée à la fiche), Salesforce (`SALESFORCE_CREATE_NOTE`) et Capsule (`CAPSULE_CRM_CREATE_ENTRY`, type note) ; `crm__noter_affaire` vers HubSpot, Salesforce, Capsule et Dynamics 365 (`DYNAMICS365_CREATE_ANNOTATION`), l'affaire tapée par le titulaire ; `crm__creer_affaire` vers HubSpot (`HUBSPOT_CREATE_DEAL`, pipeline « default », sans étape) et Dynamics 365 (`CREATE_OPPORTUNITY`), le titre et le montant lus (`lus`) ; `crm__taches_ouvertes` vers HubSpot, Salesforce (une SOQL constante, en `lectures_declarees`), Zoho CRM, Dynamics 365, Capsule, Attio, Close et folk, 20 au plus, chacune avec sa coupe sans identifiant, lien, adresse ni curseur. La date de HubSpot, Close et folk est un calcul du graphe (demain) ; Zoho CRM, Dynamics 365, Capsule et Attio lisent sans date, et la rédaction trie avec la date du jour. Ce qui sort, et pourquoi. `crm__modifier_etape`, donc `avancer-affaire` : une étape est un texte que l'écriture contrôlée de HubSpot n'admet pas sans un texte libre, et la règle des écritures contrôlées (`clone/commun/gestes.ts`, un geste qui engage dans une application contrôlée) n'est pas assouplie sans accord. Salesforce et Zoho CRM sortent de `creer_affaire` (une étape et, chez Salesforce, une date de clôture requises, ni contrôlées ni fermées), Capsule aussi. Dynamics 365 sort de `noter_contact` et de la fiche lue : sa recherche est un filtre OData, comme A2 le disait. Ce qui corrige le plan. `noter-echange` lit une application, donc il est réservé au titulaire (`parLeTitulaire`), et non offert aux agents ; `creer-affaire` l'est aussi, parce qu'il écrit un titre lu dans une écriture contrôlée (`ecritUnTexteControle`). Salesforce n'a pas de `crm__creer_tache` : avec Salesforce seul, `noter-echange` et `affaires-dormantes` échouent en `pont_aucune` après la note ou la lecture, et Salesforce nommé est refusé au lancement. La phrase de A2 (plus haut) qui dit que les UUID d'Attio et de Dynamics 365 ne passent pas en classe A est fausse : une petite part des UUID passe en classe A, pris pour un IBAN ou une carte. Rattachements : 8, 8, 8 et 7, choisis par la session ; `legal-client-intake` écarté de `noter-echange` et de `creer-affaire` par ses garde-fous. Essais : `clone/test/workflows-w16-ventes.test.ts` (45) et `workflows-w16-fiches.test.ts` (14) ; les inventaires figés de S2a à S2e régénérés pour les seuls ajouts, et A2, W3, W5 à W8, W11, W14 et le lot du corps retouchés a minima. Avant W16 : 2 811 essais vitest (9 en dépassement de délai sous la charge de ce Mac) et 123 node ; après les relectures : 2 870, tous passés, et 123. Au déploiement, l'en-tête des gestes HubSpot du CRM et de `chercher_contact` change : une pause d'un workflow du CRM échoue en `gestes_changes`. Restent supposés, sans compte d'essai : les champs des tâches de folk et le format de `dueTo` chez Close ; la forme réelle des réponses de tâches ; la rédaction de `fiche-avant-rendez-vous` voit désormais l'identifiant d'une fiche Salesforce ou Capsule ; les descriptions et les rattachements sont à relire par Julien. Après les deux relectures du 14.12.2026 : la fiche lue n'est relue que contre une adresse que le titulaire a écrite exactement (`Etat.exacts`), jamais une adresse posée par le modèle ; une page pleine (cinq fiches) n'est plus jamais entière, chez Salesforce, dont la SOQL à limite rend un total égal au nombre rendu, comme chez HubSpot ; une adresse tapée ou trouvée hors de l'ASCII fait refuser la lecture, et une recherche dont le texte reçu porte une adresse hors de l'ASCII échoue avant son nettoyage ; le résultat du calcul garde l'application et la forme de la fiche, et le pont, au champ `fiche`, refuse une autre application ou une autre forme (les identifiants de HubSpot et de Capsule se recouvrent) ; au chargement, le résultat d'une fiche lue ne se lit qu'au champ `fiche` d'une correspondance, qui seule peut suivre le calcul ; le montant d'une affaire HubSpot part en chaîne, comme le schéma de l'outil le dit (un nombre vers un champ texte est écrit en chiffres, jamais en notation exponentielle) ; `crm__noter_affaire` a ses essais au pont (HubSpot, et l'affaire Capsule en entier). Le refus au lancement d'une application retenue par défaut à laquelle manque un geste du graphe n'est pas fait : il changerait `relancer-prospect` avec Zoho CRM, Close ou folk, et les gestes d'une branche conditionnelle ; Salesforce seul fait toujours échouer `noter-echange` en `pont_aucune` après la note. Après la seconde relecture du 14.12.2026 : le texte reçu de la recherche est relu avant son nettoyage, par la déclaration de la fiche lue, et chaque adresse et chaque identifiant doivent y être en ASCII, ce qui couvre toutes les lettres que la NFKC aplatit (cerclées, pleine chasse, petites, carrées) ; ce contrôle ne vaut que pour une recherche qu'un calcul `fiche_lue` du graphe relit, si bien que `fiche-avant-rendez-vous` et `relancer-prospect` lisent une adresse accentuée comme avant W16 ; le pont recoupe la fiche avec le seul calcul que nomme la correspondance du champ `fiche` ; au chargement, une fiche lue est toujours suivie d'une correspondance, la recherche relue suit une correspondance qui ne nomme pas d'application, et la correspondance qui remplit `fiche` précède directement l'outil qui la reçoit.

Ce que W17 a fait (15.12.2026). Cinq workflows sur six, version 1, tous réservés au titulaire et sans aucun paiement : `echeancier-fournisseurs`, `point-creances` et `cloture-mois` à la fin de `_partages/comptabilite.json`, `paiements-echoues` et `point-abonnements` à la fin de `_partages/facturation_paiement.json`. Chacun lit une fois, rédige, puis propose un seul e-mail au titulaire. `temps-a-facturer` est reporté à A9 et la famille `suivi_temps` n'existe pas. Aucune table, aucune migration, aucun champ d'état, aucune variable, aucun Worker, aucune liaison ; le relais ne change pas. Les cinq lectures nouvelles : `comptabilite__factures_a_payer` (QuickBooks par une requête constante, Zoho Books trié par solde, FreeAgent `open_or_overdue`, Odoo `in_invoice`), `comptabilite__creances_agees` (le rapport âgé de QuickBooks, Zoho Books, FreeAgent, Odoo), `comptabilite__bilan` (QuickBooks et FreeAgent), `facturation_paiement__paiements_echoues` (Stripe seul, l'exception de la vague) et `facturation_paiement__abonnements` (Stripe, Zoho Invoice, Invoice Ninja). Les gestes Zoho prennent l'organisation facultative tapée par le titulaire. Une date de MEGGA de plus, `fin_du_mois_dernier` (`clone/commun/gestes.ts`), pour le bilan de FreeAgent. Sept coupes nouvelles, comptées contre `main` : les factures fournisseurs de QuickBooks, de Zoho Books et de FreeAgent, les paiements échoués et les abonnements de Stripe, les abonnements de Zoho Invoice et d'Invoice Ninja, toutes sans identifiant, lien, adresse ni note interne. Restent sans coupe le rapport âgé et le bilan de QuickBooks, et le bilan de FreeAgent, comme les deux lectures QuickBooks d'avant. Au-delà de 20 factures impayées, Zoho Books rend les 20 plus gros soldes, pas les plus proches de l'échéance. Ce qui sort, et pourquoi : Xero (pas de connexion gérée), Sage (aucun outil trouvé), Chargebee (absent), le bilan de Zoho Books et d'Odoo (aucun outil), les paiements échoués de Zoho Invoice et d'Invoice Ninja (aucun état d'échec lisible). Ce qui corrige le plan : `cloture-mois` lit le bilan seul, parce qu'un workflow du titulaire ne fait partir seule qu'une lecture tierce (W6) ; le bilan QuickBooks reste à « Last Month », son schéma n'ayant pas de date de fin (`report_date` y est la date de début) ; QuickBooks reste à `20261207_00` dans la table, son fichier d'essai n'en gardant qu'une, et l'appel prend la version de la liste. À noter : un montant Stripe de 10 000,00 ou plus (sept chiffres en centimes) arrive masqué à la rédaction, que la consigne fait recopier tel quel ; la région Zoho et l'en-tête demandé par FreeAgent restent un manque du relais. Essais : `clone/test/workflows-w17-finance.test.ts` (50) ; avant W17, 2 896 essais vitest et 123 node ; après, 2 946, tous passés, et 123 ; les inventaires figés S2a, S2b et S2c régénérés pour les seuls ajouts ; A2, A3, N1, W5 et W14 retouchés a minima. Après les deux relectures du 15.12.2026 : les factures fournisseurs de QuickBooks passent par une coupe (`quickbooks_factures_fournisseurs`, ni identifiant, ni note, ni adresse, ni ligne), puisque l'API rend tous les champs quel que soit le SELECT ; l'échéancier laisse de côté les factures payées, annulées et les brouillons, et ne dit la liste incomplète que si la dernière facture rendue a encore un solde ; le point des créances n'applique plus la règle des 20 au rapport âgé ; la coupe des abonnements de Zoho Invoice garde `currency_code`, ses montants restant en unités ; les deux consignes Stripe disent que les montants d'une devise sans décimale (JPY, KRW et les quatorze autres de Stripe) sont déjà en unités, et `point-abonnements` dit quoi faire d'un montant masqué. Deux constats de la relecture du code sont écartés, parce que la liste vivante des outils de QuickBooks les dément : `ORDER BY` en deux mots est la syntaxe que donne la description de l'outil, et `arpaid` est un paramètre déclaré du rapport âgé. Les descriptions et les rattachements sont à relire par Julien.

W14 ne demande aucun geste nouveau et sert les métiers de secteur (juridique, immobilier, santé, hôtellerie, prêt, éducation) que les 44 couvrent le moins. Trois de ses workflows croisent deux ou trois familles : elle part après S1, qui pose une application par famille.

La réserve, au-delà de 86 : le commerce et la signature (suivi-commande, commandes-a-expedier, reassort, signatures-en-attente), l'équipe et les fichiers (reservations-semaine, proposer-creneaux, reunion-visio, retrouver-fichier, dossier-client, resume-canal, annoncer-equipe, retours-maquette), le développement (point-depot, creer-ticket, notes-de-version, erreurs-semaine). Seize workflows, qui mènent à 102.

### Bloc RF, le rattachement final

Le dernier lot du plan, après la dernière vague. Reprendre les 283 spécialistes un par un, avec tous les workflows qui existent alors, et pour chacun : ceux qu'il a, ceux qui lui manquent d'après sa définition, ceux qui ne lui vont pas. Le bloc R l'a fait pour 44 workflows ; celui-ci le refait pour 86 ou 102. Chaque vague W rattache déjà ses propres workflows (checklist de la section 8) ; ce lot rattrape les croisements qu'une vague ne voit pas, un workflow du marketing utile à un métier de la vente par exemple. Il rend aussi le compte final : spécialistes avec un workflow, avec un workflow offert aux agents, sans aucun et pourquoi. 2 à 3 heures, relues par Julien.

### L'ordre

1. R, tout de suite.
2. S4, S6, S1. En parallèle : S5, S7, S8.
3. N1 (la bêta), puis W14 et E.
4. S2a à S2e, S3, S9.
5. N2, puis les vagues A et W, deux sessions à la fois au plus, une vague A avec la vague W de la même famille.
6. G, après la fusion du G2 de Thomas, puis A8.
7. RF.

Avec la boucle de Thomas, trois croisements : le détecteur de secrets (son G2, notre bloc G), le filtre des données personnelles (son G1 ; le masquage des nombres de sept chiffres, annexe D, y touche), et l'écran du réglage de l'application par défaut, qui vit dans la console qu'il migre. Tout le reste de ce plan vit dans `atelier/gabarits/catalogue/`, `clone/commun/`, `clone/src/titulaire/workflows.ts` et `clone/applications/`, hors de ses tâches.

### Le total

Socle 62 à 89 heures, N 16 à 24, R, E et RF 10 à 15, G 8 à 12, neuf vagues A 90 à 135, six vagues W 55 à 72 : 241 à 347 heures de sessions. À deux sessions de front, sept à dix semaines de calendrier. La bêta n'attend que R, S4, S6, S1 et N1 : 24 à 35 heures.

## 7. Comment une session suit le plan

Ces règles valent pour chaque session qui reprend un lot. Elles passent avant toute autre lecture du plan.

1. Un lot par session. La session part de `main` à jour, avec le lot précédent fusionné, et ouvre sa propre branche et sa propre PR.
2. L'ordre de la section 6 tient. Un lot ne commence pas tant que ceux dont il dépend ne sont pas fusionnés. S5, S7 et S8 sont les seuls à tourner en parallèle.
3. Les sections 3, 4 et 5 font foi. Un changement qui déplace une frontière, ajoute une table, un champ d'état, une variable, un Worker ou une liaison absents de ces sections s'arrête et pose la question à Julien avant d'être codé. Même s'il paraît plus simple.
4. Un constat qui contredit le plan, trouvé en lisant le code, s'écrit dans la PR et se dit à Julien. Le plan se corrige dans la même PR, jamais en silence.
5. La session lit le code avant d'écrire : chaque fichier et chaque ligne cités par le lot sont relus, parce qu'ils ont pu bouger depuis le 13.12.2026.
6. Le travail de fond va à l'agent `megga-*` dont c'est le métier. Chaque constat d'un agent est vérifié dans le code avant d'être cru.
7. Avant fusion : CI verte, relecture du code à l'aveugle, relecture de sécurité si le sas, les droits ou les secrets sont touchés, checklist de la section 8 cochée dans la PR, case de l'annexe E cochée.
8. La fusion et le déploiement se demandent à Julien, à chaque lot.
9. Une décision de la section 10 que le lot demande et que Julien n'a pas prise : la session la pose avant de coder la partie qui en dépend.

## 8. Les checklists

Rien n'est dit terminé sans sa checklist cochée dans la PR, et sa ligne cochée dans le suivi de l'annexe E.

### Un workflow

- [ ] Le besoin est relu dans la définition des spécialistes servis.
- [ ] Le graphe est accepté au chargement, sa version est posée.
- [ ] Chaque geste appelé est porté par deux applications au moins, ou l'exception est notée.
- [ ] Les entrées facultatives et les variantes prévues au plan sont là.
- [ ] Les essais couvrent : le cas normal, le cas vide, l'échec d'une étape, un contenu piégé (mail ou réponse d'application), une pause puis sa reprise.
- [ ] Avec deux applications branchées dans la famille : le défaut est pris, le nom tapé est pris, le lancement par une routine passe.
- [ ] Relecture du code à l'aveugle faite, chaque constat vérifié et corrigé.
- [ ] Relecture de sécurité faite si une lecture, une écriture ou une table du sas a changé.
- [ ] Rattaché aux spécialistes de l'annexe C, ajoutés en fin de liste ; `specialistes.json` régénéré.
- [ ] Offert aux agents ou lancé par le titulaire, comme le plan le dit.
- [ ] S'il rédige et qu'il est offert aux agents : aucun spécialiste rattaché n'a un garde-fou que sa consigne contredit.
- [ ] Rejoué sur un compte d'essai réel, avec chaque application de la famille déjà relevée.
- [ ] Ses lancements et leur issue se lisent dans `mesures_workflows` (après S9).
- [ ] Son nom et sa description sont relus par Julien.
- [ ] La documentation est à jour, la CI verte, la PR fusionnée.
- [ ] Déployé, puis relancé une fois en ligne sur un compte d'essai.
- [ ] Sa ligne est cochée dans l'annexe E.

### Une application

- [ ] Sa voie est confirmée (bouton ou clé), le mode de connexion du paquet lu dans son code.
- [ ] Un compte d'essai existe ; le relevé de S7 est fait, ses réponses réduites à leur structure.
- [ ] Son fichier `_applications/<application>.json` est accepté au chargement.
- [ ] Elle porte tous les gestes existants de sa famille qu'elle sait faire ; ceux qu'elle ne sait pas sont notés.
- [ ] Chaque outil est épinglé à sa version, et la garde des gestes le couvre.
- [ ] Chaque lecture qui nourrit un texte a sa coupe ; chaque écriture est proposée, ou au plancher.
- [ ] Les essais passent sur ses schémas enregistrés, sans nom d'application en dur ailleurs.
- [ ] Relecture du code et relecture de sécurité faites.
- [ ] Son logo officiel est en place ; la licence du paquet est dans `LICENCES.md` (voie à clé).
- [ ] Ajoutée à sa famille dans `_familles.yaml` ; `specialistes.json` régénéré.
- [ ] Ouverte « en essai », un workflow de la famille rejoué avec elle sur le compte d'essai.
- [ ] Ses appels se lisent dans `mesures_gestes`.
- [ ] Ouverte à tous sur décision de Julien.
- [ ] Sa ligne est cochée dans l'annexe E.

### Une vague

- [ ] Chaque workflow et chaque application de la vague a sa checklist cochée.
- [ ] Les textes visibles de la vague sont relus par Julien.
- [ ] Un seul déploiement pour la vague, aux heures creuses si une version de workflow monte.
- [ ] Rien n'est retiré dans ce déploiement de ce qu'il remplace.
- [ ] Le compte de la section 1 est mis à jour : workflows, gestes, applications, spécialistes.

## 9. Ce qui reste dehors

- Sans aucune voie de connexion aujourd'hui : Sage, PayPal, Xero, DocuSign, Webflow, Semrush, Ahrefs, TikTok, X, Microsoft Ads, Amplitude, Wix, Squarespace, Google Chat, kDrive, Nextcloud. Ils sortent de `_familles.yaml` ou y restent marqués « sans voie ».
- Les logiciels suisses et européens sans intégration libre : bexio (paquet à vérifier), Personio, Factorial, PayFit, Lucca, Recruitee, Teamtailor. Chacun demande une intégration écrite par MEGGA, comme Pipedrive (2 524 lignes). Décision 5.
- Les 36 spécialistes sans famille (jeu vidéo, sciences humaines, réalité étendue) et les 11 des plateformes chinoises : des conseillers, sans workflow.
- Tout ce que le plancher retient : payer un fournisseur, rembourser, signer, fusionner, supprimer. Envoyer une campagne en masse, programmer une publication, répondre à un avis ou à un commentaire lu.
- Le rapprochement bancaire : il relève de 26.7.

## 10. Les décisions pour Julien

1. La cible : 86 workflows d'abord, la réserve de 16 ensuite, ou les 102 d'un trait.
2. Deux familles nouvelles : `suivi_temps` (Clockify, Harvest, Toggl) pour `temps-a-facturer`, et `avis_clients` (Google Business Profile) pour `avis-a-traiter`. Une troisième, les transcriptions de réunions (Fathom, Gong), peut suivre plus tard.
3. Shopify rouvert, par jeton d'administration, à côté de WooCommerce.
4. Le bloc G : l'étude de Google par l'adresse, avec sa relecture de sécurité.
5. Les intégrations maison pour la Suisse et l'Europe : lesquelles, parmi bexio, Personio, Factorial et PayFit, valent le coût d'un Pipedrive chacune.
6. Les comptes d'essai : un par application, créés par Julien. Sans eux, la forme réelle des réponses reste inconnue, et le plan repose sur des schémas jamais confrontés à un vrai appel.
7. L'ouverture des deux voies en `essai` pour nos comptes. La voie à bouton attend l'offre payante du fournisseur avec l'option sans conservation (26.0, décision du 08.12.2026).
8. Les lectures que le plancher retient chez les applications à clé (`list_posts` de WordPress, les rapports de Clockify, les listes de Brevo) : les déclarer une à une, ou les laisser proposées.
9. L'application par défaut d'une famille. Proposé : la première branchée devient le défaut sans rien demander, et le titulaire la change dans les Réglages. Le réglage demande une planche dans la toile ; la bêta peut partir sans, avec la seule règle de la première branchée.
10. Les durées de garde : 400 jours pour les mesures dans l'instance, et une durée à fixer pour les propositions et les sorties closes, qui n'ont aucune fin aujourd'hui. Tranché le 14.12.2026 (lot S9) : mesures 400 jours, propositions closes 90 jours, sorties closes et épisodes 400 jours.
11. N en deux moitiés (les lectures pour la bêta, les écritures après le socle), ou d'un seul trait avant la bêta, pour 25 à 40 heures.

## Annexe A. Les applications de remplacement

Présentes dans la liste des applications à connexion gérée, hors des vagues : Basecamp, Wrike, Todoist, Zoho Bigin, Moneybird, FreeAgent, Mural, Zeplin, Timely, Google Meet, Pinterest Ads, Reddit Ads, Eventbrite, Productboard. Par paquet à clé, connexion à vérifier : Smartsheet, Baserow, NocoDB, Slite, Mattermost, Acuity, Crisp, Front, Freshservice, Serpstat, SignRequest, eSignatures, Vercel, Mailjet, Constant Contact, Formbricks.

## Annexe B. Les rattachements du bloc R

Faits dans la PR 480. Chaque lien a été jugé sur la définition du spécialiste.

| Workflow | Spécialistes ajoutés |
|---|---|
| `trier-ticket`, `commenter-ticket`, `resume-pr` | terminal-integration-specialist, agentic-identity-trust, lsp-index-engineer, specialized-codebase-archaeologist, specialized-mcp-builder, support-infrastructure-maintainer, agents-orchestrator, product-dx-engineer, specialized-salesforce-architect, marketing-developer-community-builder, project-management-jira-workflow-steward, specialized-developer-advocate |
| `resume-page` | product-manager, project-manager-senior, engineering-technical-writer, marketing-content-creator, corporate-training-designer, specialized-chief-of-staff, resume-tailor, testing-workflow-optimizer |
| `rediger-document` | les huit mêmes, et sales-proposal-strategist |
| `repondre-ticket`, `relancer-ticket` | healthcare-customer-service, hospitality-guest-services, retail-customer-returns, engineering-it-service-manager |
| `synthese-demandes` | les quatre mêmes, et support-support-responder |
| `point-avancement` | product-manager, product-sprint-prioritizer, project-management-studio-producer, specialized-chief-of-staff |
| `relancer-prospect` | sales-outreach, legal-client-intake, loan-officer-assistant |
| `repondre-prospect` | sales-outreach |
| `revue-pipeline` | sales-coach, sales-outreach |
| `tableau-publicite-semaine` | paid-media-programmatic-buyer, paid-media-search-query-analyst, paid-media-tracking-specialist |
| `alerte-budget-publicite` | paid-media-programmatic-buyer |
| `relancer-impaye`, `point-paiements` | legal-billing-time-tracking, medical-billing-coding-specialist |
| `fiche-avant-rendez-vous` | sales-deal-strategist |
| `saisir-facture-fournisseur` | finance-bookkeeper-controller |
| `resultats-campagnes` | sales-outreach |
| `synthese-enquete` | legal-client-intake |

Écartés, parce que la définition du spécialiste ne parle pas de ce travail : les trois workflows de ticket technique pour identity-graph-operator et specialized-model-qa ; les deux workflows de prospect pour real-estate-buyer-seller ; `point-mensuel` pour finance-tax-strategist ; `alerte-budget-publicite` pour paid-media-search-query-analyst et paid-media-tracking-specialist ; `resume-page` et `rediger-document` pour hr-onboarding ; `point-avancement` pour project-management-jira-workflow-steward ; `resultats-campagnes` pour customer-success-manager ; `taches-compte-rendu` pour design-ui-designer et design-ui-finish-gate-reviewer. `repondre-prospect` pour legal-client-intake est écarté pour une autre raison, trouvée à la relecture : la rédaction d'un workflow part sans les garde-fous du spécialiste qui le lance (`CONSIGNE_REDACTION` seule, `clone/src/titulaire/workflows.ts:95`), et celle-ci répond aux questions du prospect, ce que le garde-fou juridique interdit. Le rattachement final reprend tous ces liens avec les workflows nouveaux.

## Annexe C. Les 42 workflows

« T » : lancé par le titulaire. « A » : offert aux agents. Les gestes en italique sont nouveaux.

| Vague | Nom | Étapes | Gestes | Qui |
|---|---|---|---|---|
| W14 | rappel-rendez-vous | agenda de demain, un rappel proposé par rendez-vous, sans le motif | outils du clone, boucle | T |
| W14 | suivi-apres-rendez-vous | agenda d'hier, mail de suivi proposé, tâche | `crm__creer_tache` | T |
| W14 | pieces-manquantes | liste attendue donnée, recherche des mails, relance proposée | outils du clone | T (décision de Julien du 13.12.2026 : lancée sans lui, la liste pouvait venir d'un mail lu) |
| W14 | echeances-table | lire la table, tirer les échéances proches, mail | `tableurs_bases__lire_table` | T |
| W14 | ordre-du-jour | tâches, puis l'agenda du jour donné, ordre du jour ; sans la page de notes (une seule lecture tierce, annexe D) | `gestion_projet__tickets` | T |
| W14 | retours-vers-backlog | tickets de la semaine, thèmes, une tâche proposée par thème ; sans l'enquête (annexe D) | `support_client__demandes_semaine`, `gestion_projet__creer_tache` | T |
| W14 | budget-reel | compte de résultat, budget tapé dans l'entrée (dix postes), écarts calculés, mail ; sans la table du budget (annexe D) | `comptabilite__compte_resultat` | T |
| W14 | decliner-contenu | texte donné, variantes par format, mail | aucun | A |
| W14 | rediger-annonces | titres de 30 signes et descriptions de 90, par extraction bornée | aucun | A |
| W14 | calendrier-editorial | liste de posts extraite, une ligne par post | `tableurs_bases__ajouter_ligne` | A |
| W15 | creer-tache | tâche proposée, échéance calculée | `gestion_projet__creer_tache` | A |
| W15 | tache-depuis-mail | mail lu, extraction, jusqu'à dix tâches ; codé dans le lot du corps (14.12.2026) | `gestion_projet__creer_tache` | A |
| W15 | taches-en-retard | lecture, résumé, mail | *gestion_projet__taches_en_retard* | T |
| W15 | retrouver-document | recherche, résumé, mail | `documents_notes__chercher`, enfin sur de vraies applications | T |
| W15 | completer-page | rédaction, ajout proposé | *documents_notes__completer_page* | A |
| W15 | chercher-ligne | lecture, résumé, mail | *tableurs_bases__chercher_ligne* | T |
| W15 | mettre-a-jour-ligne | écriture proposée, huit cellules au plus | *tableurs_bases__modifier_ligne* | A |
| W16 | noter-echange | mails cherchés, note proposée, tâche de suivi | *crm__noter_contact*, `crm__creer_tache` | A |
| W16 | creer-affaire | mail lu, titre et montant extraits, affaire proposée | *crm__creer_affaire* | A |
| W16 | affaires-dormantes | lecture, extraction, une tâche proposée par affaire | `crm__affaires`, `crm__creer_tache` | T |
| W16 | taches-du-jour | lecture, mail | *crm__taches_ouvertes* | T |
| W16 | avancer-affaire | étape proposée, puis une note | *crm__modifier_etape*, *crm__noter_contact* | A |
| W17 | echeancier-fournisseurs | factures à payer par échéance, mail ; aucun paiement | *comptabilite__factures_a_payer* | T |
| W17 | point-creances | créances par ancienneté, mail | *comptabilite__creances_agees* | T |
| W17 | cloture-mois | le bilan seul, une rédaction, mail (W17 : une seule lecture tierce part seule) | *comptabilite__bilan* | T |
| W17 | paiements-echoues | lecture, une relance proposée par client | *facturation_paiement__paiements_echoues* | T |
| W17 | point-abonnements | lecture, résumé, mail | *facturation_paiement__abonnements* | T |
| W17 | temps-a-facturer | temps de la semaine par client, mail ; reporté à A9 | *suivi_temps__entrees_semaine* | T |
| W18 | tickets-en-attente | lecture, résumé, mail ; rien si vide | *support_client__tickets_en_attente* | T |
| W18 | noter-ticket | ticket lu, note interne proposée | *support_client__noter_ticket* | T |
| W18 | ticket-depuis-mail | mail lu, extraction, ticket proposé | *support_client__creer_ticket* | A |
| W18 | historique-client | tickets, fiche du CRM et mails, fiche au titulaire | *support_client__tickets_client*, `crm__chercher_contact` | T |
| W18 | postes-ouverts | postes et candidatures par étape, mail | *rh_recrutement__postes_ouverts* | T |
| W18 | fiche-avant-entretien | candidat, agenda et mails, fiche | *rh_recrutement__lire_candidat* | T |
| W18 | candidat-depuis-mail | mail lu, extraction, fiche proposée | *rh_recrutement__creer_candidat* | A |
| W19 | ajouter-abonne | contact extrait, ajout proposé | *emailing__ajouter_contact* | A |
| W19 | resultats-publications | période calculée, lecture, résumé, mail | *reseaux_sociaux__resultats* | T |
| W19 | termes-de-recherche | lecture, tri du gaspillage, mail | *publicite__termes_recherche* | T |
| W19 | point-acquisition | sources lues, résumé, mail | *analytique__sources* | T |
| W19 | pages-a-retravailler | pages à fort affichage et faible clic, mail | *referencement__pages* | T |
| W19 | creer-page | rédaction, page proposée en brouillon | *site_web__creer_page* | A |
| W19 | avis-a-traiter | avis lus, brouillons de réponses par mail | *avis_clients__avis_recents* | T |

14 de ces 42 sont offerts aux agents ; 18 des 44 existants le sont.

## Annexe D. Les limites relevées, à traiter au fil des vagues

| Limite | Où | Ce qu'elle gêne | Dans le plan |
|---|---|---|---|
| Tout nombre de sept chiffres ou plus est masqué avant le modèle | `clone/passerelle/src/pseudonymes.ts:207` | des vues ou des impressions au-delà de 999 999 arrivent illisibles | une conversion par régie, comme les micros de la publicité ; à coordonner avec le G1 de Thomas |
| Une boucle prend vingt éléments au plus, et deux lectures en rendent vingt-cinq | `BOUCLE_MAX`, `_gestes.json` (`limit: 25`) | une boucle sur ces lectures échoue au-delà de vingt | fait dans S1 : les deux `limit` (Stripe, HubSpot) sont à 20. Huit autres lectures gardent 25 (`per_page`, `max_results`, `count`, `first`, `row_limit`, `page_size`) : à ramener à 20 si une boucle les lit |
| Une seule `application` pour tous les gestes d'un workflow | `clone/src/titulaire/workflows.ts:309` | un workflow sur deux familles, quand l'une a deux applications branchées | fait dans S1 : une application par famille, figée au lancement (`Etat.applications`) |
| Une pièce ne part que dans un mail | en-tête de `workflows.ts` | publier une image, classer un document reçu | hors plan ; à rouvrir avec Instagram |
| Les cellules d'un tableur ont une règle par application | `CELLULES`, `gestes.ts:247` | chaque tableur ajouté demande du code | passe en donnée dans S2a |
| `modifier_evenement` et `repondre_invitation` hors des outils d'un workflow | `OUTILS_WORKFLOW` | déplacer ou décliner un rendez-vous | sorti de E, qui ne touche pas l'interprète : lot à fixer par Julien, avec relecture de sécurité |
| La rédaction d'un workflow ne portait pas les garde-fous de son spécialiste | `consigneRedaction`, `clone/src/titulaire/workflows.ts` | un workflow qui rédige, rattaché à un spécialiste juridique, santé ou sécurité | corrigé par la PR 481 ; une évaluation sur un vrai modèle reste à faire, par un entretien simulé, avant W14 |
| L'extraction n'a pas les garde-fous du spécialiste | `CONSIGNE_EXTRACTION`, `clone/src/titulaire/workflows.ts` | un champ extrait (l'objet de `envoyer-a-signer`) repris dans un message | sorti de E, qui ne touche pas l'interprète : lot à fixer par Julien |
| Un agent qui change de spécialité pendant une pause finit le workflow sous les règles de l'ancienne | `droitsActuels`, `clone/src/titulaire/workflows.ts` | rare : un comptable devenu juriste | fait dans S9 : échec `specialite_changee` à la reprise et au « oui » |
| Ni attente datée ni workflow imbriqué | en-tête de `workflows.ts` | une suite de relances à J+7 puis J+15 | reste aux routines |
| Une seule lecture tierce part sans demande, la première, avant toute lecture du clone ; une seconde est proposée, et son contenu validé n'est pas gardé | `lectureSure`, `clone/src/titulaire/workflows.ts:1418` ; `clone/src/titulaire/moteur.ts:977` ; en-tête de `workflows.ts:48` | trois workflows de W14 qui lisent deux applications ou l'agenda puis une application : ordre-du-jour, retours-vers-backlog, budget-reel | trouvé dans W14 (13.12.2026) ; Julien a choisi de découper ces trois workflows, une lecture tierce chacune, sans toucher au moteur (PR 495) |

## Annexe E. Le suivi

Une case par lot, par application et par workflow. Chaque session coche la sienne dans sa PR, avec le numéro de la PR à la suite. Une case ne se coche que checklist de la section 8 faite.

### Les lots, dans l'ordre

- [x] R, les rattachements des 44 existants (PR 480, à fusionner)
- [x] S4, un fichier de workflows par famille (PR 484)
- [x] S6, les applications en essai (PR 488)
- [x] S1, les applications par famille (migration 29, PR 493)
- [x] S5, la garde des gestes en CI (PR 486)
- [x] S7, le script de relevé (PR 492)
- [x] S8, les Workers des applications à clé (PR 490)
- [ ] N1, les lectures des applications à clé (PR 496 ; reste : comptes d'essai, relevés, ouverture en essai, mesures)
- [x] W14, les métiers (PR 495)
- [x] E, les 44 existants enrichis (PR 500 ; sept variantes sorties, bloc E)
- [x] S2a, les tables par application (PR 504 ; APPLICATIONS_CLE reste en code jusqu'à S2e)
- [x] S2b, les formes d'identifiants (PR 509 ; fichiers_google et pages_facebook sortis)
- [x] S2c, les comportements (PR 512 ; APPLICATIONS_CLE au lot S2e)
- [x] S2d, l'empreinte des gestes (PR 515 ; tolérance des états et des appels sans empreinte à retirer en S2e)
- [x] S2e, les applications à clé dans leur fichier (PR 524)
- [x] S3, les essais en invariants (PR 527)
- [x] S9, les mesures, les purges, la restauration (migrations 30 et 0007)
- [x] N2, les écritures des applications à clé (PR 544 ; contact Close et folk, brouillon MailerLite et Brevo ; reste : la tâche après G2, Odoo, comptes d'essai)
- [x] A1, gestion de projet et notes (PR 550 ; OneNote au bloc G ; reste : comptes d'essai, relevés, ouverture en essai)
- [x] A2, ventes (PR 553 ; FreshBooks remplacée par FreeAgent, Square sortie ; reste : comptes d'essai, relevés, ouverture en essai)
- [x] A3, support et équipe (PR 560 ; Teams et Freshservice ; Gorgias, Help Scout, Webex et Discord sortis ; Intercom, Zoho Desk et Freshdesk attendent un lot de code ; reste : comptes d'essai, relevés, ouverture en essai)
- [x] A4, marketing (PR 562 ; Reddit, Pinterest, Meta Ads, TikTok Ads, Kit et Omnisend ; Facebook, Instagram, YouTube et Google Business Profile attendent du code, ActiveCampaign W19 ; reste : comptes d'essai, relevés, ouverture en essai)
- [ ] G, Google par l'adresse
- [ ] RF, le rattachement final

### Les applications

**N**

- [ ] Brevo
- [ ] MailerLite
- [ ] Klaviyo
- [ ] Close
- [ ] folk
- [ ] Invoice Ninja
- [ ] Odoo

**A1**

- [x] Trello (PR 550 ; la tâche et la liste ; reste : compte d'essai, relevé, ouverture en essai, mesures)
- [x] Asana (PR 550 ; la tâche seule ; reste : compte d'essai, relevé, ouverture en essai, mesures)
- [x] ClickUp (PR 550 ; la tâche seule ; reste : compte d'essai, relevé, ouverture en essai, mesures)
- [x] Jira (PR 550 ; la tâche et la liste ; reste : compte d'essai, relevé, ouverture en essai, mesures)
- [x] monday (PR 550 ; la tâche seule, sans description ; reste : compte d'essai, relevé, ouverture en essai, mesures)
- [x] Microsoft Planner (PR 550 ; la tâche, sans description, et la liste ; reste : compte d'essai, relevé, ouverture en essai, mesures)
- [x] Confluence (PR 550 ; la lecture d'une page ; reste : compte d'essai, relevé, ouverture en essai, mesures)
- [ ] OneNote (passée au bloc G : aucun geste)
- [x] Coda (PR 550 ; la page créée et lue, par sa clé ; reste : compte d'essai, relevé, ouverture en essai, mesures)

**A2**

- [x] Salesforce (PR 553 ; le contact cherché et créé, les affaires ; sans tâche ; reste : compte d'essai, relevé, ouverture en essai, mesures)
- [x] Zoho CRM (PR 553 ; le contact cherché et créé, les affaires ; sans tâche ; reste : compte d'essai, relevé, ouverture en essai, mesures)
- [x] Attio (PR 553 ; le contact cherché, les affaires, la tâche sans corps ; sans contact créé ; reste : compte d'essai, relevé, ouverture en essai, mesures)
- [x] Capsule (PR 553 ; le contact cherché et créé, la tâche ; sans affaires ; reste : compte d'essai, relevé, ouverture en essai, mesures)
- [x] Dynamics 365 (PR 553 ; les affaires, le contact créé, la tâche ; sans recherche ; reste : compte d'essai, relevé, ouverture en essai, mesures)
- [x] Zoho Books (PR 553 ; les factures en retard, avec l'organisation ; reste : compte d'essai, relevé, ouverture en essai, mesures)
- [ ] FreshBooks (sortie de la vague : aucun geste)
- [x] FreeAgent (PR 553 ; remplace FreshBooks ; les factures en retard ; reste : compte d'essai, relevé, ouverture en essai, mesures)
- [ ] Square (sortie de la vague : aucun geste, sans remplaçante)
- [x] Zoho Invoice (PR 553 ; les factures ouvertes, avec l'organisation, sans la devise ; reste : compte d'essai, relevé, ouverture en essai, mesures)

**A3**

- [ ] Intercom (attend un lot de code : l'administrateur de la réponse, « secu-fr », la région)
- [ ] Zoho Desk (attend un lot de code : l'adresse d'envoi, la région)
- [ ] Gorgias (sortie de la vague : la connexion exige un sous-domaine que le relais n'envoie pas)
- [ ] Freshdesk (attend une intégration écrite par MEGGA : son paquet n'a ni réponse ni conversation)
- [ ] Help Scout (sortie de la vague : OAuth2 seul, connexion impossible)
- [x] Freshservice (PR 560 ; remplace Help Scout, par sa clé ; le ticket lu, la réponse, la semaine ; reste : compte d'essai, relevé, ouverture en essai, mesures)
- [x] Microsoft Teams (PR 560 ; les messages de la veille, sans le nom du canal ; reste : compte d'essai, relevé, ouverture en essai, mesures)
- [ ] Discord (sortie de la vague : aucune lecture sans le serveur, ni borne à hier)
- [ ] Webex (sortie de la vague : l'espace est pris pour un secret)

**A4**

- [ ] Facebook (attend un lot de code : la page de 15 chiffres prise pour un numéro de sécurité sociale)
- [ ] Instagram (attend un lot de code : l'image et la publication en deux appels)
- [ ] YouTube (attend un lot de code : le dépôt d'une vidéo)
- [x] Pinterest (PR 562 ; publier, avec le tableau et un lien d'image ; reste : compte d'essai, relevé, ouverture en essai, mesures)
- [x] Reddit (PR 562 ; publier, avec le titre et la communauté ; reste : compte d'essai, relevé, ouverture en essai, mesures)
- [ ] Google Business Profile (attend un lot de code : la forme de l'établissement ; famille `avis_clients` en W19)
- [x] Meta Ads (PR 562 ; le rapport de la semaine, avec le compte ; le budget attend du code ; reste : compte d'essai, relevé, ouverture en essai, mesures)
- [x] TikTok Ads (PR 562 ; le rapport de la semaine, avec l'annonceur ; le budget attend du code ; reste : compte d'essai, relevé, ouverture en essai, mesures)
- [x] Kit (PR 562 ; les résultats des campagnes ; le brouillon attend du code ; reste : compte d'essai, relevé, ouverture en essai, mesures)
- [x] Omnisend (PR 562 ; les résultats des campagnes ; aucun outil de brouillon ; reste : compte d'essai, relevé, ouverture en essai, mesures)
- [ ] ActiveCampaign (aucune action de campagne ; revient avec `ajouter-abonne`, W19)

**A5**

- [ ] Shopify
- [ ] BigCommerce
- [ ] Zoho Inventory
- [ ] Gumroad
- [ ] BoldSign
- [ ] Zoho Sign
- [ ] Chargebee
- [ ] Mollie

**A6**

- [ ] GitLab
- [ ] Bitbucket
- [ ] Sentry
- [ ] PagerDuty
- [ ] Workable
- [ ] Lever
- [ ] Ashby
- [ ] BambooHR

**A7**

- [ ] Ghost
- [ ] Contentful
- [ ] Drupal
- [ ] Jotform
- [ ] Fillout
- [ ] Tally
- [ ] Matomo
- [ ] Plausible
- [ ] PostHog
- [ ] Mixpanel

**A8**

- [ ] Docs
- [ ] Sheets
- [ ] Drive
- [ ] Excel
- [ ] Word
- [ ] OneDrive
- [ ] SharePoint
- [ ] Dropbox
- [ ] Box

**A9**

- [ ] Calendly
- [ ] Cal.com
- [ ] Zoom
- [ ] Microsoft Bookings
- [ ] Figma
- [ ] Canva
- [ ] Miro
- [ ] Harvest
- [ ] Toggl

### Les workflows

**W14**

- [x] rappel-rendez-vous (PR 495)
- [x] suivi-apres-rendez-vous (PR 495)
- [x] pieces-manquantes (PR 495)
- [x] echeances-table (PR 495)
- [x] ordre-du-jour (PR 495)
- [x] retours-vers-backlog (PR 495)
- [x] budget-reel (PR 495)
- [x] decliner-contenu (PR 495)
- [x] rediger-annonces (PR 495)
- [x] calendrier-editorial (PR 495)

**W15**

- [x] creer-tache (PR 555)
- [x] tache-depuis-mail (lot du corps)
- [x] taches-en-retard (PR 555)
- [x] retrouver-document (PR 555)
- [x] completer-page (PR 555)
- [x] chercher-ligne (PR 555)
- [x] mettre-a-jour-ligne (PR 555)

**W16**

- [x] noter-echange (PR 558)
- [x] creer-affaire (PR 558)
- [x] affaires-dormantes (PR 558)
- [x] taches-du-jour (PR 558)
- [ ] avancer-affaire (sorti de W16, attend Julien : PR 558)

**W17**

- [x] echeancier-fournisseurs (PR 561)
- [x] point-creances (PR 561)
- [x] cloture-mois (PR 561)
- [x] paiements-echoues (PR 561)
- [x] point-abonnements (PR 561)
- [ ] temps-a-facturer (reporté à A9, avec la famille `suivi_temps`)

**W18**

- [ ] tickets-en-attente
- [ ] noter-ticket
- [ ] ticket-depuis-mail
- [ ] historique-client
- [ ] postes-ouverts
- [ ] fiche-avant-entretien
- [ ] candidat-depuis-mail

**W19**

- [ ] ajouter-abonne
- [ ] resultats-publications
- [ ] termes-de-recherche
- [ ] point-acquisition
- [ ] pages-a-retravailler
- [ ] creer-page
- [ ] avis-a-traiter

**Réserve**

- [ ] suivi-commande
- [ ] commandes-a-expedier
- [ ] reassort
- [ ] signatures-en-attente
- [ ] reservations-semaine
- [ ] proposer-creneaux
- [ ] reunion-visio
- [ ] retrouver-fichier
- [ ] dossier-client
- [ ] resume-canal
- [ ] annoncer-equipe
- [ ] retours-maquette
- [ ] point-depot
- [ ] creer-ticket
- [ ] notes-de-version
- [ ] erreurs-semaine
