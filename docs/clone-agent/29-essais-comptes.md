# 29. Les essais sur comptes réels

Document ouvert le 15.12.2026, à la demande de Julien. Quand les workflows du plan 29 (`29-plan-80-workflows.md`) seront faits, chacun sera essayé pour de vrai, sur un compte d'essai par application. Ce document dit comment on fait un essai, ce qu'il faut essayer application par application et workflow par workflow, et où on en est.

Ce qui est vrai aujourd'hui. Aucun geste n'a tourné pour un vrai titulaire. Les deux voies de connexion sont fermées en production : l'interrupteur de la voie du fournisseur de connexions et `APPLICATIONS_CLE` sont à `ferme` dans `clone/wrangler.jsonc`, et `APPLICATIONS_EN_ESSAI` est vide. Un seul relevé de S7 a été fait sur un compte, celui de Pipedrive (31.12.2026, dont le fichier n'est pas encore dans le dépôt) ; les autres sont des relevés à blanc (la liste des outils, rien d'appelé) pendant A1 à A4. Le dossier `clone/test/schemas/` n'existe pas encore. Les outils, les coupes et les formes de réponse que les gestes attendent suivent la documentation des éditeurs et les listes d'outils du fournisseur ; hors Pipedrive, aucune réponse réelle n'a été vue. Les essais du clone tournent sur des listes d'outils écrites à la main (`clone/test/outils/<application>.json`, lot S3) et sur de faux éditeurs (`clone/test/faux-modeles.js`).

La règle. Une session qui finit un lot du plan 29 ajoute ici, dans la même PR, ce que son lot laisse ouvert sans compte d'essai : une ligne par point sous l'application concernée, une ligne par workflow livré dans la section 3, une ligne dans la section 4 si le point touche plusieurs applications. Une session qui fait un essai coche ses cases, avec le numéro de sa PR, et retire les points qu'il a réglés en disant dans la PR ce qu'elle a vu, sans aucune valeur du compte. Le plan et ce document se corrigent dans la même PR.

## 1. La consigne, dans l'ordre

### 1.1 Ce que Julien fait

1. Il crée le compte d'essai chez l'éditeur, un par application (décision 6 du plan). Le compte ne porte aucune donnée d'un client réel. Il le remplit de données fictives assez nombreuses pour les cas du rejeu (plus de 20 éléments pour une lecture bornée à 20, une facture en retard, une tâche échue, un montant de 10 000,00 ou plus), et garde un moyen d'avoir une réponse vide (un second projet, une organisation vide, ou le rejeu fait avant de remplir).
2. Pour une application à bouton, il branche le compte chez le fournisseur de connexions, dans le projet d'essai de MEGGA, et écrit les deux identifiants de la connexion dans `~/.config/megga/releve-comptes.json`, sous la forme `{"<application>": {"utilisateur": "…", "compte": "…"}}`, droits 600 (le script refuse un fichier plus ouvert). La clé d'essai du projet vit dans `CLE_ESSAI` ou dans `~/.config/megga/fournisseur-essai.env` (une ligne `CLE_ESSAI=…`), la même que pour la garde des gestes. L'endroit où Julien lit ces deux identifiants n'est écrit nulle part dans le dépôt.
3. Pour une application à clé, il colle lui-même la clé de l'éditeur dans la fenêtre de clé de la console, sous la session du titulaire d'essai, une fois la voie à clé ouverte à ce titulaire (étape 1.4). Pour le relevé (1.2 bis), il écrit aussi les champs de cette clé dans `~/.config/megga/releve-cles.json`, sous la forme `{"<application>": {"<champ>": "…"}}`, droits 600 (le script refuse un fichier plus ouvert). Les champs sont ceux de la section `cle` de `_applications/<application>.json` : `secret_text` pour Brevo, MailerLite, Klaviyo, Close et folk ; `base_url` et `access_token` pour Invoice Ninja ; `base_url`, `database`, `username` et `api_key` pour Odoo.
4. Il décide de l'ouverture « en essai », puis de l'ouverture à tous.

L'accès à l'API selon les pages publiques des éditeurs, lues le 17.12.2026 (N1), à confirmer à la création du compte. Brevo et Klaviyo l'ouvrent sur leur plan gratuit ; Brevo bloque d'office les adresses IP inconnues après sa période d'apprentissage, à couper pour la clé d'essai (Settings > Security > Authorized IPs), parce que les Workers sortent par des adresses changeantes. MailerLite gratuit a une API « limitée », sans envoi. Close n'a pas de plan gratuit et ouvre l'API à partir d'Essentials ; folk à partir de Premium ; l'essai de 14 jours de l'un et de l'autre doit être pris sur ce plan, et l'API pendant l'essai n'est écrite nulle part. Invoice Ninja hébergé n'ouvre l'API qu'en Pro, sans essai gratuit. Odoo Online ne l'ouvre qu'au plan Custom ; une base d'essai n'est pas documentée, et Odoo annonce la fin de `/xmlrpc` et `/jsonrpc` en Online 21.1, au profit d'une API JSON-2, ce qui touchera l'intégration d'Odoo.

Une session ne tape, ne copie, n'affiche ni n'écrit jamais une clé, un identifiant de connexion, un mot de passe ou un jeton, même lu dans un fichier local. Le script de relevé les lit et ne les écrit pas.

### 1.2 Le relevé de S7, pour une application à bouton

Le script est `clone/outils/releve-structures.mjs`, lancé depuis `clone/`. Son nom d'application est le nom court du fournisseur, celui de `_gestes.json` (`capsule_crm`, `zoho`, `microsoft_teams`).

1. À blanc : `node outils/releve-structures.mjs --application <application> --a-blanc`. Il lit la liste des outils avec la clé d'essai et dit, outil par outil, ce qui serait appelé ; il n'appelle rien et ne lit pas le compte. On vérifie que chaque outil épinglé dans `_gestes.json` est dans la liste, à la version de la correspondance, et qu'aucun n'est classé au plancher par erreur.
2. Les lectures : la même commande sans `--a-blanc`. Le script rejoue d'abord l'auto-contrôle et `outils/anonymisation.test.mjs`, et sort en 2 sans rien appeler s'ils échouent. Il n'appelle d'office que les lectures sûres (un verbe de lecture en tête, l'étiquette `readOnlyHint`, aucun mot d'écriture, d'action, de liaison ou du plancher).
3. Les écritures : une par une, `--seulement <OUTIL> --autoriser <OUTIL>`, chacune dite dans la PR. Une écriture crée un vrai objet sur le compte d'essai, marqué « releve-megga » quand le schéma a un nom, un titre ou un sujet ; le script ne supprime rien, le nettoyage du compte revient à Julien. `--autoriser` ne lève jamais le plancher : payer, signer, supprimer, envoyer, répondre, publier, inviter, annuler, archiver, fusionner, finaliser (`decider`). Une écriture dont un champ requis est une énumération ou un booléen n'est pas appelée (`arguments_indevinables`).
4. Le fichier écrit, `clone/test/schemas/<application>.json`, se relit en entier avant d'entrer dans le dépôt. Il ne porte aucune valeur : chaque chaîne y est remplacée par la valeur fabriquée de sa classe (texte, e-mail, adresse, date, date et heure, entier en chaîne, identifiant), chaque nombre par 42 ou 4,5, et un tableau par un seul élément type.
5. Les vrais arguments, pour un outil que les valeurs fabriquées font échouer (un identifiant, le nom d'une étape ou d'un champ) : `--seulement <OUTIL> --arguments <fichier>`, avec `--autoriser <OUTIL>` pour une écriture. Le fichier, `{"<OUTIL>": {"<champ>": …}}`, droits 600, reste hors du dépôt : il porte des identifiants et des noms du compte d'essai, jamais ceux d'un client. Chaque outil de `--seulement` doit y avoir ses arguments, champs requis compris et sans champ hors de son schéma ; sinon le script sort en 2 sans rien appeler. L'option vaut pour les deux voies, ne lève ni le plancher ni `--autoriser`, et le script ne dit ni n'écrit aucune de ces valeurs. Une écriture change alors l'objet nommé, et non plus un objet neuf : prendre un objet fictif.

Ce que le relevé ne dit pas, et qu'il faut demander au rejeu. Les arguments d'un appel sont faits du seul schéma d'entrée (`fabriquerArguments`), hors `--arguments` : les champs requis reçoivent « releve-megga », 1 ou une date du 01.01.2026, et une lecture borne sa page à 1. Le relevé n'envoie donc jamais les constantes d'un geste : ni la JQL de Jira, ni la SOQL de Salesforce, ni la requête de Teams, ni `status` « unpaid » de Zoho Invoice, ni l'organisation Zoho. Une lecture qui exige un identifiant reçoit « releve-megga » et échouera sans doute (supposé), sans structure relevée, sauf avec de vrais arguments (point 5). Un point de la section 2 qui porte sur une requête, un filtre, un tri ou une limite se règle au rejeu, pas au relevé.

### 1.2 bis Le relevé de S7, pour une application à clé

Le même script, par sa seconde voie (`clone/outils/releve-cle.mjs`). Elle est prise d'office pour une application déclarée à clé que le fournisseur de connexions ne sert pas ; Stripe et Notion, sur les deux voies, demandent `--voie cle` ou `--voie fournisseur`. Le nom d'application est celui de `commun/applications.ts` (`brevo`, `invoiceninja`, `odoo`). Le script se lance depuis `clone/`, comme en 1.2.

Les Workers d'applications n'ont pas d'adresse et ne gardent aucune clé : le script construit leur code pour Node, sur le Mac, et l'éditeur est joint depuis le Mac. Chaque appel passe par la classe du Worker, avec les mêmes actions offertes, les mêmes champs exclus, le même sas des valeurs et le même masque de la clé. Le code tourne sous Node et non dans workerd : un paquet peut s'y conduire autrement, et le rejeu reste la preuve. Odoo y sort par `node:https`, la plupart des autres par `fetch`. Le SDK de Stripe, qui sous workerd n'envoie rien, envoie ses requêtes sous Node : son relevé peut montrer une structure que la production n'obtient pas.

Ce code tourne dans un processus enfant, lancé sous le modèle de permissions de Node (`--permission`, la lecture de son seul fichier construit, le réseau). L'essai `outils/releve-cle-garde.test.mjs` le vérifie de l'intérieur : `process.binding`, un sous-processus, un fil d'exécution et la lecture d'un autre fichier (celui des comptes de la première voie) y sont refusés (`ERR_ACCESS_DENIED`). Il n'écrit aucun fichier. Il part avec un environnement vide (macOS y ajoute seulement `__CF_USER_TEXT_ENCODING`) ; la clé lui arrive par son entrée, jamais par ses arguments ni l'environnement ; il ne rend que des lignes JSON, et le script ne lit pas ses erreurs. Le modèle de permissions ne ferme ni l'UDP ni la résolution des noms, et permet le réseau en entier : une garde, posée dans l'enfant, ferme l'UDP, remplace la résolution des noms par la sienne (un hôte de la clé seulement, `hotesDeLaCle`), et ne laisse s'ouvrir qu'une connexion TCP vers un hôte de la clé, sur le port 443, résolu par elle, jamais vers une adresse privée ou locale. Elle coupe à 5 Mo une réponse lue par `node:http` ou `node:https`, comme le Worker coupe celle de `fetch`. Le script refuse de partir si `NODE_DEBUG`, `NODE_OPTIONS` ou une option `--inspect` est présente, et une erreur non rattrapée sort en un message fixe, sans son contenu. `--delai` n'y vaut pas : le délai d'une action est celui du Worker.

1. À blanc : `node outils/releve-structures.mjs --application <application> --a-blanc`. La liste vient du moteur ; la clé n'est pas lue. Le classement suit celui de l'intégration et du clone : une lecture est lue pour l'intégration et « lire » pour le clone (`genreTiers`) ; une lecture que le clone garde à valider est « ambigu » ; une destruction, une action au plancher du fichier de l'application, une action que le plancher du clone retient par son nom ou sa description (`auPlancher`) et toute écriture d'Odoo sont au plancher ; tout le reste est une écriture. Une lecture que le clone dit « lire » a déjà passé le plancher des lectures du clone, et `auPlancher` ne la juge plus, comme dans le clone (`auPlancherModele` ne juge que ce qui est à valider). Le classement du script, lu dans le nom (1.2, point 3), passe par-dessus quand il est plus strict : le plancher toujours, et une lecture que le nom laisse ambiguë reste ambiguë.
2. Les lectures, puis les écritures une à une : les mêmes commandes qu'en 1.2, la même garde d'anonymisation, le même fichier `clone/test/schemas/<application>.json`, avec la version du paquet de l'intégration. Un outil à clé n'a pas de schéma de sortie : pour cette voie seulement, les noms des coupes de `_applications/<application>.json` (`chemins` et `exiges`) comptent comme déclarés ; la première voie ne les prend pas. Une réponse déjà écrite qui ne tient plus dans ces noms (un chemin retiré d'une coupe) part à la réécriture du fichier, sans le faire refuser. Une seule clé inconnue fait encore d'un objet un dictionnaire sans clés (1.3).
3. Une clé refusée (la connexion à refaire, ou la clé invalide) arrête tout ; un accès refusé (403) ne vaut que pour l'outil (`erreur_outil`). Une panne du réseau, un refus de la garde, une limite de débit (429) et une erreur de l'éditeur (5xx) donnent `erreur_reseau`, avec un nouvel essai comme en 1.2.

Toutes les écritures d'Odoo restent au plancher du relevé, alors que le clone juge les siennes à leurs arguments (`auPlancherOdoo`) : aucune n'est appelée, même nommée par l'opérateur, et `odoo_create_invoice` n'aura pas de structure relevée. C'est un écart à la ligne S7 (« les écritures une à une, nommées par l'opérateur »), à trancher par Julien avant le lot de la facture d'Odoo.

Le plancher du script retient aussi tout nom qui porte `campaign`, `newsletter`, `bulk`, `batch`, `mass` ou `broadcast`, et `send` jusque dans un mot (`list_senders`). Les lectures de campagnes épinglées par `emailing__rapports_campagnes` (`list_email_campaigns` de Brevo, `list_campaigns` de MailerLite, et par la première voie `MAILCHIMP_LIST_CAMPAIGN_REPORTS` et `OMNISEND_LIST_CAMPAIGNS`) ne sont donc pas relevées, ni les écritures de campagne épinglées par `emailing__brouillon_campagne` (`create_email_campaign` de Brevo, `create_campaign_draft` de MailerLite). Choix de Julien du 17.12.2026 : le plancher reste tel quel, et ces quatre outils se vérifient au rejeu de `resultats-campagnes` et de `brouillon-campagne` (1.5), sans relevé de leur structure.

### 1.3 Ce qu'on vérifie dans le relevé

- La coupe. Pour chaque lecture qui a une coupe, les chemins de `coupes.<coupe>.chemins` et les clés de `exiges` dans `_applications/<application>.json` existent dans la structure relevée, au même niveau, avec le même genre (liste ou objet). Une clé absente de la liste fermée de l'anonymisation est comptée « fabriquée » et son objet devient un dictionnaire sans clés : le chemin ne se vérifie plus. Il faut alors compléter `CLES_COURANTES` (`clone/outils/anonymisation.mjs`), avec ses essais, dans la PR de l'application, et relancer.
- La réponse vide. Une lecture relevée sur un compte vide doit porter encore les clés de `exiges` : sinon la coupe échoue, fermée, sur une recherche sans résultat (le cas supposé de Zoho CRM, section 2.1).
- La correspondance. Chaque champ, constante, date, entier, préfixe ou forme fermée de la correspondance du geste est dans le schéma d'entrée relevé. Le schéma relevé se compare à la liste écrite à la main, `clone/test/outils/<application>.json`, que S3 vérifie (`verifierOutilsEpingles`) ; un écart se corrige dans la liste à la main.
- Les classes. La classe d'une valeur relevée (date seule, date et heure, entier en chaîne, décimal en chaîne) se compare à ce que le geste envoie et à ce que la consigne de rédaction attend (montants en centimes ou en unités, dates).
- Les outils non relevés. Chaque `non_relevee` a sa raison (`erreur_outil`, `erreur_arguments`, `ambigue`…) ; une lecture épinglée par un geste et non relevée se dit dans la PR.

Aucun outil ne fait aujourd'hui cette comparaison : aucun essai ne lit `clone/test/schemas/`. Elle se fait à la main, dans la PR de l'application.

### 1.4 L'ouverture en essai (S6)

Il n'y a ni route, ni écran, ni script pour ouvrir une voie ou une application en essai. On le fait en deux temps. Julien pose d'abord la liste des titulaires d'essai de la voie dans son secret (`npx wrangler secret put COMPOSIO_TITULAIRES` ou `APPLICATIONS_CLE_TITULAIRES`, depuis `clone/`) : un secret, pour que le dépôt public ne dise pas quels comptes ont des droits de plus, qui prend effet tout de suite et vaut une liste vide tant qu'il est absent. Puis on change l'interrupteur ou `APPLICATIONS_EN_ESSAI` dans `clone/wrangler.jsonc` et on déploie le clone par `deployer-clone.yml`, sur « Fusionne et déploie » de Julien.

- Tant qu'une voie est fermée aux autres, on la passe en `essai` avec la liste de ses titulaires d'essai : `APPLICATIONS_CLE` et `APPLICATIONS_CLE_TITULAIRES` pour la voie à clé, l'interrupteur et la liste équivalents pour la voie du fournisseur de connexions. Toutes les applications de la voie s'ouvrent alors aux titulaires de la liste, et à eux seuls (`clesPermises` et son équivalent, `clone/src/titulaire/tiers.ts`).
- Quand une voie est ouverte à tous, une application pas encore essayée entre dans `APPLICATIONS_EN_ESSAI` (`c-<id>` ou `k-<id>`) : elle reste ouverte aux seuls titulaires d'essai de sa voie (`applicationFermeePour`). `APPLICATIONS_FERMEES` l'emporte toujours.
- L'ouverture de la voie à bouton, même en essai, attend l'offre payante du fournisseur avec l'option sans conservation (décision 7 du plan, décision du 08.12.2026).
- Il n'y a pas d'environnement d'essai déployé : `MODE` vaut `production`, et le titulaire d'essai vit en production, sur `app.megga.ai`.
- Les quatre listes de titulaires d'essai (`COMPOSIO_TITULAIRES`, `APPLICATIONS_CLE_TITULAIRES`, `RESTAURATION_TITULAIRES`, `PAIEMENT_TEST_TITULAIRES`) sont des secrets depuis le 15.12.2026 et ne s'écrivent jamais dans `clone/wrangler.jsonc` : wrangler refuse un nom posé à la fois en variable et en secret. Une session ne les pose ni ne les lit.

### 1.5 Le rejeu de chaque workflow de la famille

Depuis la conversation du titulaire d'essai sur `app.megga.ai` (l'outil `lancer_workflow`), les propositions tranchées dans « À valider ». Pour chaque workflow de la section 3 qui appelle l'application :

- Le cas normal, sur le compte rempli. On lit l'e-mail ou la proposition rendue : montants, dates, nombres, liste dite complète ou incomplète, aucun identifiant, lien, adresse ou note interne que la coupe devait retirer.
- Le cas vide. Le workflow finit sans échec et dit qu'il n'y a rien, comme ses essais le prévoient.
- La pause et sa reprise. On laisse une proposition en attente, on revient plus tard, on répond « oui » : l'action part, avec la même correspondance. Si un déploiement a eu lieu entre-temps et a changé un geste du workflow, l'échec attendu est `gestes_changes`.
- Deux applications de la famille branchées : le défaut est pris, le nom tapé est pris, le lancement par une routine passe (checklist d'un workflow, section 8 du plan).
- Un workflow offert aux agents (« A » dans la section 3) est aussi lancé par un agent du titulaire d'essai.

### 1.6 Les mesures

Les tables `mesures_workflows` et `mesures_gestes` de l'instance (S9) se lisent dans l'export du titulaire d'essai (`GET /export`, clé `mesures`, sans le coût). Chaque lancement doit y laisser une ligne de workflow, avec son issue et son motif (`MOTIFS_WORKFLOW`, `clone/commun/mesures.ts`), et chaque appel de geste une ligne avec l'application, la version et une issue de `ISSUES_GESTE` (`ok`, `propose`, `erreur_application`, `delai`, `hors_forme`, `refus`, `gestes_changes`, `droits`, `pont`). On vérifie que l'issue dit ce qui s'est passé : un refus de l'éditeur compté en `erreur_application`, ou une panne comptée en `refus`, est un défaut de `issueDuMessage`. Les jours clos partent vers l'annuaire la nuit suivante (04 h 00 chez le titulaire). Les lignes de journal `{ instance: "geste" }` et `{ relais: "appel" }` se lisent dans le tableau de bord de Cloudflare, que seul Julien ouvre. Seuls des comptes par issue et par motif peuvent entrer dans une PR ; rien d'autre de l'export.

### 1.7 Corriger

Une PR par application, ou par famille quand le défaut est commun, partie de `main` à jour, avec la checklist de l'application ou du workflow (section 8 du plan). Le plan et ce document se corrigent dans la même PR. Une correspondance, une coupe ou une table partagée qui change suit la règle du plan : ajouter d'abord, retirer au déploiement suivant. Changer le fichier d'une application ou l'en-tête d'un geste fait échouer en `gestes_changes` les pauses en cours des workflows qui la retiennent : à dire dans la PR. La relecture du code se demande comme pour tout lot, et la relecture de sécurité dès que le sas, une coupe ou une forme fermée change.

### 1.8 Quand on coche

- « Relevé fait » : le fichier `clone/test/schemas/<application>.json` est fusionné, et la comparaison de 1.3 est écrite dans la PR.
- « Workflows rejoués » : chaque workflow de la section 3 qui appelle l'application a été rejoué avec elle dans les cas de 1.5, et ses mesures lues.
- « Ouverte en essai » : l'application est ouverte au titulaire d'essai en production, par sa voie en `essai` ou par `APPLICATIONS_EN_ESSAI`, et un workflow de la famille y a tourné.
- « Rejoué en essai », pour un workflow : tous les cas de 1.5, avec chaque application de la famille déjà relevée.
- « Relancé en ligne », pour un workflow : relancé une fois après le déploiement de la dernière correction qui le touche.
- Les cases de la section 8 et de l'annexe E du plan se cochent dans la même PR.

### 1.9 Ce qu'une session ne fait jamais

- Taper ou recopier une clé, un identifiant de connexion, un mot de passe, un jeton.
- Appeler un outil du plancher, ou appeler l'API du fournisseur ou d'un éditeur à la main, hors du script.
- Ouvrir une application ou une voie à tous (`ouvert`, ou une application retirée de `APPLICATIONS_EN_ESSAI`) sans la décision de Julien.
- Brancher le compte d'un client réel, ou rejouer sur lui.
- Mettre dans le dépôt une valeur d'une réponse réelle, un extrait d'e-mail rédigé, une capture d'écran du compte.
- Nommer le fournisseur de connexions ou un partenaire IA dans un fichier, un commentaire ou une PR, ou publier un résultat d'essai de sécurité. Un refus du sas vu au rejeu se note par son effet sur le workflow (l'issue, le motif), jamais par la valeur qui l'a déclenché.

## 2. Les applications

63 applications portent un geste après G (61 après W19 ; `_gestes.json`, hors l'application `essai` des essais ; le compte de 50 datait d'A4). 45 passent par la voie à bouton, 18 par leur clé, dans le Worker « a » ou « b » (`clone/applications/`, doc 27). Clockify et DeepL ont un fichier dans `_applications/` sans aucun geste (Klaviyo en a un depuis W19) : rien à rejouer tant qu'un lot ne leur en donne pas. Stripe et Notion ont une section `cle`, mais leurs gestes nomment des outils de la voie à bouton, versionnés ; ce que fait un geste quand le titulaire les a branchées par leur clé n'est pas établi.

Dans chaque tableau, « Lit » et « Écrit » donnent le geste, l'outil épinglé et, pour une lecture, sa coupe. Une lecture « sans coupe » n'a pas de coupe nommée dans `_gestes.json` : sa réponse arrive entière à la rédaction, bornée seulement. Le lot dit d'où vient l'application ; « avant le plan » désigne les vingt branchées avant le plan 29. Les points ouverts suivent, cités des paragraphes « Ce que … a fait » du plan, avec leur lot entre parenthèses.

### 2.1 Le CRM

| Application | Voie, lot | Lit | Écrit | Workflows |
|---|---|---|---|---|
| Attio (`attio`) | bouton, A2 | `chercher_contact` (`ATTIO_PEOPLE_LIST_PERSONS`, coupe `attio_personnes`) ; `affaires` (`ATTIO_LIST_DEAL_RECORDS`, coupe `attio_affaires`) ; `taches_ouvertes` (`ATTIO_GET_V2_TASKS`, coupe `attio_taches`) | `creer_tache` (`ATTIO_CREATE_TASK`) | `relancer-prospect`, `revue-pipeline`, `fiche-avant-rendez-vous`, `suivi-apres-rendez-vous`, `noter-echange`, `affaires-dormantes`, `taches-du-jour` |
| Capsule (`capsule_crm`) | bouton, A2 | `chercher_contact` (`CAPSULE_CRM_SEARCH_PARTIES`, coupe `capsule_parties`) ; `taches_ouvertes` (`CAPSULE_CRM_LIST_TASKS`, coupe `capsule_taches`) | `creer_contact` (`CAPSULE_CRM_CREATE_PARTY`) ; `creer_tache` (`CAPSULE_CRM_CREATE_TASK`) ; `noter_contact` et `noter_affaire` (`CAPSULE_CRM_CREATE_ENTRY`) | `repondre-prospect`, `relancer-prospect`, `fiche-avant-rendez-vous`, `suivi-apres-rendez-vous`, `noter-echange`, `affaires-dormantes`, `taches-du-jour` |
| Close (`close`) | clé, Worker « a », N | `chercher_contact` (`search_contacts`, coupe `close_contacts`) ; `affaires` (`list_opportunities`, coupe `close_affaires`) ; `taches_ouvertes` (`list_tasks`, coupe `close_taches`) | `creer_contact` (`create_contact_ai`) | `repondre-prospect`, `relancer-prospect`, `revue-pipeline`, `fiche-avant-rendez-vous`, `noter-echange`, `affaires-dormantes`, `taches-du-jour` |
| Dynamics 365 (`dynamics365`) | bouton, A2 | `affaires` (`DYNAMICS365_QUERY_OPPORTUNITIES`, coupe `dynamics_affaires`) ; `taches_ouvertes` (`DYNAMICS365_QUERY_TASKS`, coupe `dynamics_taches`) | `creer_contact` (`DYNAMICS365_DYNAMICSCRM_CREATE_CONTACT`) ; `creer_tache` (`DYNAMICS365_CREATE_TASK`) ; `noter_affaire` (`DYNAMICS365_CREATE_ANNOTATION`) ; `creer_affaire` (`DYNAMICS365_DYNAMICSCRM_CREATE_OPPORTUNITY`) | `repondre-prospect`, `relancer-prospect`, `revue-pipeline`, `suivi-apres-rendez-vous`, `noter-echange`, `creer-affaire`, `affaires-dormantes`, `taches-du-jour` |
| folk (`folk`) | clé, Worker « a », N | `chercher_contact` (`search_people`, coupe `folk_personnes`) ; `taches_ouvertes` (`list_tasks`, coupe `folk_taches`) | `creer_contact` (`create_person_ai`) | `repondre-prospect`, `relancer-prospect`, `fiche-avant-rendez-vous`, `noter-echange`, `taches-du-jour` |
| HubSpot (`hubspot`) | bouton, avant le plan | `chercher_contact` (`HUBSPOT_SEARCH_CONTACTS_BY_CRITERIA`, coupe `hubspot_contacts`) ; `affaires` (`HUBSPOT_LIST_DEALS`, sans coupe) ; `taches_ouvertes` (`HUBSPOT_SEARCH_CRM_OBJECTS_BY_CRITERIA`, coupe `hubspot_taches`) | `creer_contact` (`HUBSPOT_CREATE_CONTACT`) ; `creer_tache` (`HUBSPOT_CREATE_TASK`) ; `noter_contact` et `noter_affaire` (`HUBSPOT_CREATE_NOTE`) ; `creer_affaire` (`HUBSPOT_CREATE_DEAL`) | `repondre-prospect`, `relancer-prospect`, `revue-pipeline`, `fiche-avant-rendez-vous`, `suivi-apres-rendez-vous`, `noter-echange`, `creer-affaire`, `affaires-dormantes`, `taches-du-jour` |
| Pipedrive (`pipedrive`) | clé, Worker « a », avant le plan, bloc P | `chercher_contact` (`search_persons`, coupe `pipedrive_personnes`) ; `affaires` (`list_deals`, coupe `pipedrive_affaires`) ; `taches_ouvertes` (`list_activities`, coupe `pipedrive_taches`) ; `echeances_affaires` (`list_deals_due`, coupe `pipedrive_echeances`) | `creer_contact` (`create_person`) ; `creer_tache` et `creer_tache_affaire_lue` (`create_activity`) ; `noter_contact` et `noter_affaire_lue` (`add_note`) ; `creer_affaire` (`create_deal`) ; `modifier_etape` (`update_deal_stage`) ; sans geste : `update_person`, `update_deal_field`, `update_person_field` | `repondre-prospect`, `relancer-prospect`, `revue-pipeline`, `fiche-avant-rendez-vous`, `suivi-apres-rendez-vous`, `affaires-dormantes`, `taches-du-jour`, `noter-echange`, `creer-affaire`, `avancer-affaire`, `compte-rendu-visite`, `echeances-mandats` |
| Salesforce (`salesforce`) | bouton, A2 | `chercher_contact` (`SALESFORCE_SEARCH_CONTACTS`, coupe `salesforce_contacts`) ; `affaires` (`SALESFORCE_LIST_OPPORTUNITIES`, coupe `salesforce_affaires`) ; `taches_ouvertes` (`SALESFORCE_RUN_SOQL_QUERY`, coupe `salesforce_taches`) | `creer_contact` (`SALESFORCE_CREATE_CONTACT`) ; `noter_contact` et `noter_affaire` (`SALESFORCE_CREATE_NOTE`) | `repondre-prospect`, `relancer-prospect`, `revue-pipeline`, `fiche-avant-rendez-vous`, `noter-echange`, `affaires-dormantes`, `taches-du-jour` |
| Zoho CRM (`zoho`) | bouton, A2 | `chercher_contact` (`ZOHO_SEARCH_CONTACTS`, coupe `zoho_contacts`) ; `affaires` (`ZOHO_LIST_DEALS`, coupe `zoho_affaires`) ; `taches_ouvertes` (`ZOHO_SEARCH_TASKS`, coupe `zoho_taches`) | `creer_contact` (`ZOHO_CREATE_CONTACT`) | `repondre-prospect`, `relancer-prospect`, `revue-pipeline`, `fiche-avant-rendez-vous`, `noter-echange`, `affaires-dormantes`, `taches-du-jour` |

`crm__noter_affaire` est porté par HubSpot, Salesforce, Capsule et Dynamics 365, mais aucun workflow livré ne l'appelle (il attend `avancer-affaire`, sorti de W16) : rien à rejouer pour lui.

Points ouverts :

- Attio (A2) : la forme réelle du filtre court, de `status.title` et de `currency_value`. La tâche part sans corps, l'outil n'ayant que `content`.
- Attio et Dynamics 365 (W16) : une petite part des UUID passe en classe A, pris pour un IBAN ou une carte ; l'appel est alors refusé.
- Capsule (A2) : la recherche est floue (`q`) et peut rendre une autre fiche que celle de l'adresse tapée ; les textes de `fiche-avant-rendez-vous` et `relancer-prospect` ne disent pas de garder la seule fiche exacte (texte de Julien). L'échéance d'une tâche (`dueOn`) est ramenée au jour du titulaire.
- Pipedrive (bloc P, P1) : relevé le 31.12.2026 sur un compte d'essai, les quinze lectures. Vu : `additional_data.next_cursor` est présent sur les listes et les recherches lues, vides ou remplies ; `custom_fields` vaut `null` tant que le compte n'a aucun champ personnalisé, et un objet dès qu'un champ existe, même sans valeur. `get_organization`, `list_notes` et `list_deals_due` ont répondu avec de vrais arguments (1.2, point 5), sous la forme attendue ; la justesse des listes rendues (tri, filtres, bornes) reste à voir au rejeu. `open_deals_count` est un entier. À relever : ce que `GET /v1/notes` rend pour une fiche sans note (un tableau vide d'après le schéma ; `null` ferait échouer `list_notes`), sa pagination et l'effet du filtre `user_id` (les notes d'un autre auteur sont aussi écartées dans l'action) ; la forme des `custom_fields` lus, type par type, et l'effet de `include_option_labels` ; la clé d'un champ personnalisé (40 signes d'après la doc) ; le fuseau de `due_date` et `due_time` (UTC en v1, non vérifié en v2) et la place des activités sans échéance dans le tri par `due_date` ; le code d'une rafale dépassée. Cinq coupes attendent leur geste : `pipedrive_affaire` (`get_deal`), `pipedrive_notes` (`list_notes`), `pipedrive_affaires_personne`, `pipedrive_organisations`, `pipedrive_organisation`.
- Pipedrive (P2) : `create_person` et `create_deal` passent sur le compte d'essai (31.12.2026), et leur réponse porte l'objet créé sous `data` ; les six autres y ont été faites le même jour, une fois chacune, et leur effet vu dans Pipedrive : une note sur une affaire, une tâche, une étape, un champ date d'affaire, un téléphone, un champ numérique de personne. `POST /v1/notes` et les `PATCH` rendent bien l'objet sous `data`. À relever : les balises que garde la note après le nettoyage annoncé par la doc (« Subject to sanitization »), et si `<p>` et `<br>` s'y affichent comme attendu ; si `/v1/notes` et `/api/v1/notes` sont le même point ; ce que fait `POST /api/v2/deals` sans `stage_id` (le tunnel et l'étape choisis), et si `stage_id` seul fait suivre le tunnel, à la création comme au `PATCH` ; si la devise d'une affaire est le code ISO 4217 et laquelle est prise sans `currency` ; si `PATCH /api/v2/persons/{id}` remplace la liste entière des `emails` et des `phones` (l'action envoie la liste lue, l'entrée principale remplacée) ; si `org_id` peut être retiré ; si une valeur `double` d'un champ personnalisé est refusée en chaîne, et si une clé de champ inconnue fait échouer tout le `PATCH` ; la forme de la valeur d'un champ `enum` lue par `GET /api/v2/deals/{id}` sans `include_option_labels` (l'action compare un identifiant ou un objet `{ id, label }`) ; si `GET /api/v2/deals?person_id=&status=open` filtre bien les deux ; si la note d'une activité (`note`, 100 000 signes) est du HTML, comme celle d'une note : elle part aujourd'hui en texte brut ; le fuseau de `due_time` en v2, qui bloque l'heure d'une visite (choix 6). Les coûts annoncés : 10 unités pour une note, 5 pour une affaire, une personne, les tunnels ou les étapes.
- Pipedrive (P3) : à relever, la forme d'un champ date dans `custom_fields` d'une liste d'affaires (`GET /api/v2/deals`, la doc la décrit pour une affaire seule, AAAA-MM-JJ), l'effet du paramètre `custom_fields` (une seule clé demandée) et de `pipeline_id` avec `status=open` ensemble, le curseur de la seconde page. `POST /api/v2/activities` lie bien la tâche par `deal_id` (vu le 31.12.2026). Rejouer `compte-rendu-visite` et `echeances-mandats` sur le tunnel et le champ réels de la cliente.
- Capsule et HubSpot (W16) : leurs identifiants se recouvrent ; le pont refuse une fiche d'une autre application ou d'une autre forme. Le numéro Capsule part en entier quand le schéma de l'outil le demande.
- Close (N2) : la forme des réponses ; le lead créé par Close sans `leadId` ; le format de `dueTo` (W16).
- Close et folk (N2) : un prospect qui écrit deux fois donne deux leads chez Close et deux personnes chez folk, aucune création n'étant idempotente. La tâche (`crm__creer_tache`) attend le G2 de Thomas : un vrai identifiant de fiche a la forme d'un secret (`contientSecret`), et le relais viderait la réponse de la recherche ; la forme réelle des identifiants demande un compte d'essai.
- Close (N2) : le schéma montre encore `title`, `phone`, `url`, `customFields`, `leadId`, que le sas refuse, à exclure par `champsExclus`.
- folk (N2) : le schéma montre encore `fullName`, `companyNames`, `groupIds`, `assignees`, à exclure ; « le jour de folk » ; les champs de ses tâches (W16). Sa recherche trouve aussi « jojo@ » pour « jo@ » (après N2).
- Close, folk, Brevo, MailerLite (N2) : au déploiement de N2, chaque serveur déjà branché passe en pause chez son titulaire (`couvre`, `src/titulaire/tiers.ts`) tant qu'il n'a pas accepté la liste relue. À vérifier sur le titulaire d'essai après chaque déploiement qui change la liste de ses outils.
- Close, HubSpot (N1) : la liste est dite incomplète à exactement 20 affaires ; Pipedrive à 25.
- Dynamics 365 (A2) : la connexion demande le nom de l'organisation, sans valeur par défaut, que le relais n'envoie pas. Pas de recherche de contact (un filtre OData), donc pas de fiche lue.
- HubSpot (W16) : sa recherche demande sept propriétés, version `20261211_00` pour tous ses gestes du CRM ; une page pleine (cinq fiches) n'est jamais entière ; le montant d'une affaire part en chaîne.
- HubSpot, Zoho CRM, Attio (A2) : les affaires comptent les gagnées et les perdues, leurs étapes étant nommées par chaque compte ; `revue-pipeline` les voit.
- Salesforce (A2) : la recherche par `email` est partielle, et « jo@ex.ch » peut trouver une autre adresse qui la contient. Salesforce n'a pas de `crm__creer_tache` (section 4, le geste manquant). Sa SOQL à limite rend un total égal au nombre rendu (W16).
- Salesforce, Capsule (W16) : la rédaction de `fiche-avant-rendez-vous` voit l'identifiant de la fiche.
- Zoho CRM (A2) : la réponse vide, peut-être sans `data`, ferait échouer une recherche sans résultat ; la recherche pourrait exiger une portée que la connexion gérée n'a pas ; la région, « com » par défaut, alors qu'un compte européen vit sur `zoho.eu`, que le relais n'envoie pas. Ses identifiants de 18 ou 19 chiffres passent pour une carte environ une fois sur dix, et l'appel est alors refusé (A3). Zoho CRM n'a pas de `crm__creer_tache` (section 4, le geste manquant).
- Zoho CRM, Dynamics 365, Capsule, Attio (W16) : `taches_ouvertes` lit sans date, et la rédaction trie avec la date du jour ; HubSpot, Close et folk lisent avec « demain » calculé par le graphe.
- Toutes (W16) : la forme réelle des réponses de tâches.

### 2.2 La comptabilité

| Application | Voie, lot | Lit | Écrit | Workflows |
|---|---|---|---|---|
| FreeAgent (`freeagent`) | bouton, A2 | `factures_en_retard` et `creances_agees` (`FREEAGENT_LIST_INVOICES`, coupe `freeagent_factures`) ; `factures_a_payer` (`FREEAGENT_LIST_BILLS`, coupe `freeagent_factures_fournisseurs`) ; `bilan` (`FREEAGENT_LIST_ACCOUNTING_BALANCE_SHEET`, sans coupe) | rien | `relancer-impaye`, `echeancier-fournisseurs`, `point-creances`, `cloture-mois` |
| Odoo (`odoo`) | clé, Worker « b », N | `factures_en_retard`, `factures_a_payer` et `creances_agees` (`odoo_find_invoices`, coupe `odoo_factures`) | rien | `relancer-impaye`, `echeancier-fournisseurs`, `point-creances` |
| QuickBooks (`quickbooks`) | bouton, avant le plan | `compte_resultat` (`QUICKBOOKS_GET_PROFIT_AND_LOSS_REPORT`, sans coupe) ; `factures_en_retard` (`QUICKBOOKS_QUERY_INVOICES`, sans coupe) ; `factures_a_payer` (`QUICKBOOKS_QUERY_BILLS`, coupe `quickbooks_factures_fournisseurs`) ; `creances_agees` (`QUICKBOOKS_GET_AGED_RECEIVABLES_REPORT`, sans coupe) ; `bilan` (`QUICKBOOKS_GET_BALANCE_SHEET_REPORT`, sans coupe) | `saisir_facture_fournisseur` (`QUICKBOOKS_CREATE_BILL`) | `saisir-facture-fournisseur`, `point-mensuel`, `relancer-impaye`, `budget-reel`, `echeancier-fournisseurs`, `point-creances`, `cloture-mois` |
| Zoho Books (`zoho_books`) | bouton, A2 | `factures_en_retard` et `creances_agees` (`ZOHO_BOOKS_LIST_INVOICES`, coupe `zoho_books_factures`) ; `factures_a_payer` (`ZOHO_BOOKS_LIST_BILLS`, coupe `zoho_books_factures_fournisseurs`) | rien | `relancer-impaye`, `echeancier-fournisseurs`, `point-creances` |

Points ouverts :

- FreeAgent (A2, W17) : la connexion demande un « User Agent » que le relais n'envoie pas. La forme réelle de ses réponses. Le bilan, sans coupe, se lit à `fin_du_mois_dernier`, une date de MEGGA ajoutée par W17 ; l'échéancier lit `open_or_overdue`.
- Odoo (N1) : l'échéance des factures en retard est calculée par MEGGA (`dates`, « hier » au fuseau du titulaire). Odoo répond à une clé retirée par un refus de connexion en XML-RPC, sans 401 : la clé n'est pas effacée ni l'application passée à rebrancher (doc 27). L'échéancier lit `in_invoice` (W17).
- QuickBooks (W17) : la forme réelle des réponses ; le bilan reste à « Last Month », `report_date` étant la date de début dans le schéma ; la table garde la version `20261207_00` et l'appel prend la version de la liste ; le rapport âgé, le bilan, le compte de résultat et les factures en retard restent sans coupe ; l'API rend tous les champs quel que soit le SELECT. `ORDER BY` en deux mots et `arpaid` ne sont confirmés que par la description de l'outil, pas par une réponse.
- Zoho Books (A2, W17) : une organisation absente n'est pas refusée au lancement, et Zoho refuse l'appel à la première étape ; au-delà de 20 factures impayées, l'échéancier rend les 20 plus gros soldes, pas les plus proches de l'échéance ; la région, comme Zoho CRM.

### 2.3 La facturation et les paiements

| Application | Voie, lot | Lit | Écrit | Workflows |
|---|---|---|---|---|
| Invoice Ninja (`invoiceninja`) | clé, Worker « b », N | `factures_ouvertes` (`list_invoices`, coupe `invoiceninja_factures`) ; `abonnements` (`list_recurring_invoices`, coupe `invoiceninja_abonnements`) | rien | `point-paiements`, `point-abonnements` |
| Stripe (`stripe`) | bouton, avant le plan | `factures_ouvertes` (`STRIPE_LIST_INVOICES`, sans coupe) ; `paiements_echoues` (`STRIPE_GET_EVENTS`, coupe `stripe_paiements_echoues`) ; `abonnements` (`STRIPE_LIST_SUBSCRIPTIONS`, coupe `stripe_abonnements`) | `repondre_litige` (`STRIPE_UPDATE_DISPUTE`) | `point-paiements`, `repondre-litige`, `paiements-echoues`, `point-abonnements` |
| Zoho Invoice (`zoho_invoice`) | bouton, A2 | `factures_ouvertes` (`ZOHO_INVOICE_LIST_INVOICES`, coupe `zoho_invoice_factures`) ; `abonnements` (`ZOHO_INVOICE_LIST_RECURRING_INVOICES`, coupe `zoho_invoice_abonnements`) | rien | `point-paiements`, `point-abonnements` |

Points ouverts :

- Invoice Ninja (N1) : ses montants arrivent en unités, sans devise nommée, et `point-paiements` le dit ainsi.
- Stripe (W17) : un montant de 10 000,00 ou plus (sept chiffres en centimes) arrive masqué à la rédaction (section 4) ; `point-abonnements` dit quoi en faire. Les deux consignes Stripe disent qu'un montant d'une devise sans décimale (JPY, KRW et les quatorze autres de Stripe) est déjà en unités. `paiements_echoues` n'est porté que par Stripe.
- Zoho Invoice (A2, W17) : que `status` « unpaid » rende bien les factures ouvertes ; la coupe des factures ne garde pas la devise, celle des abonnements garde `currency_code`, les montants restant en unités ; la région, comme Zoho CRM.

### 2.4 L'e-mailing

| Application | Voie, lot | Lit | Écrit | Workflows |
|---|---|---|---|---|
| Brevo (`brevo`) | clé, Worker « a », N | `rapports_campagnes` (`list_email_campaigns`, coupe `brevo_campagnes`) | `brouillon_campagne` (`create_email_campaign`) | `resultats-campagnes`, `brouillon-campagne` |
| Kit (`kit`) | bouton, A4 | `rapports_campagnes` (`KIT_LIST_BROADCAST_STATS`, coupe `kit_diffusions`) | `ajouter_contact` (`KIT_CREATE_SUBSCRIBER`, W19) | `resultats-campagnes`, `ajouter-abonne` |
| Klaviyo (`klaviyo`) | clé, Worker « a », W19 | rien | `ajouter_contact` (`createProfile`) | `ajouter-abonne` |
| Mailchimp (`mailchimp`) | bouton, avant le plan | `rapports_campagnes` (`MAILCHIMP_LIST_CAMPAIGN_REPORTS`, sans coupe) | `brouillon_campagne` (`MAILCHIMP_ADD_CAMPAIGN`) ; `ajouter_contact` (`MAILCHIMP_ADD_LIST_MEMBER`, `pending`, W19) | `resultats-campagnes`, `brouillon-campagne`, `ajouter-abonne` |
| MailerLite (`mailerlite`) | clé, Worker « a », N | `rapports_campagnes` (`list_campaigns`, coupe `mailerlite_campagnes`) | `brouillon_campagne` (`create_campaign_draft`) | `resultats-campagnes`, `brouillon-campagne` |
| Omnisend (`omnisend`) | bouton, A4 | `rapports_campagnes` (`OMNISEND_LIST_CAMPAIGNS`, coupe `omnisend_campagnes`) | `ajouter_contact` (`OMNISEND_CREATE_OR_UPDATE_CONTACT`, W19) | `resultats-campagnes`, `ajouter-abonne` |

Points ouverts :

- Brevo (N2) : les listes de destinataires en nombres ; le schéma montre encore `sender_name`, `reply_to_email`, `to_field`, `utm_campaign`, à exclure ; l'expéditeur et le modèle (`sender_id`, `template_id`) ne sont vérifiés qu'en forme, et le brouillon les montre en nombres, sans le contenu du modèle. Ses listes restent retenues par le plancher (décision 8 du plan).
- MailerLite (N2) : le schéma montre encore `content`, `reply_to`, `segment_ids`, `language_id`, à exclure ; l'expéditeur et l'audience doivent être écrits tels quels par le titulaire.
- Kit, Omnisend (A4) : pas de tri, et les cinq campagnes lues ne sont peut-être pas les plus récentes. Omnisend ne donne que des nombres, et la rédaction calcule les taux (texte de Julien).
- Toutes (N2) : une adresse posée en constante dans un graphe n'est refusée qu'au niveau des gestes, pas au pont.
- Mailchimp (W19) : l'audience est exigée par l'outil ; sans audience tapée, `ajouter-abonne` échoue après l'extraction sans rien proposer ; vérifier `merge_fields.FNAME` et `LNAME`, et que `pending` envoie bien l'e-mail de confirmation de Mailchimp.
- Kit, Omnisend (W19) : l'abonné ajouté chez Kit à l'état `inactive`, chez Omnisend avec l'e-mail `nonSubscribed` (choix de Julien du 16.12.2026), à vérifier sur compte : qu'aucun des deux n'abonne ni n'envoie de message de bienvenue ; un contact désinscrit qu'on ajoute de nouveau ; chez Omnisend, qu'un contact déjà abonné qu'on ajoute ne passe pas à `nonSubscribed` (sinon, retirer la constante, après avoir vérifié qu'un contact créé sans statut n'est pas abonné).
- Klaviyo (W19) : la réponse de `createProfile` pour un profil déjà présent (409 attendu) ; la clé doit avoir le droit d'écrire les profils ; toutes ses actions restent offertes aux agents en conversation, `subscribeProfile` comprise.

### 2.5 La gestion de projet

| Application | Voie, lot | Lit | Écrit | Workflows |
|---|---|---|---|---|
| Asana (`asana`) | bouton, A1 | rien | `creer_tache` (`ASANA_CREATE_A_TASK`) | `taches-compte-rendu`, `creer-tache`, `tache-depuis-mail`, `retours-vers-backlog` |
| ClickUp (`clickup`) | bouton, A1 | rien | `creer_tache` (`CLICKUP_CREATE_TASK`) | `taches-compte-rendu`, `creer-tache`, `tache-depuis-mail`, `retours-vers-backlog` |
| Jira (`jira`) | bouton, A1 | `tickets` et `taches_en_retard` (`JIRA_SEARCH_FOR_ISSUES_USING_JQL_GET`, coupe `jira_tickets`) | `creer_tache` (`JIRA_CREATE_ISSUE`) | `point-avancement`, `taches-compte-rendu`, `ordre-du-jour`, `creer-tache`, `taches-en-retard`, `tache-depuis-mail`, `retours-vers-backlog` |
| Linear (`linear`) | bouton, avant le plan | `tickets` (`LINEAR_LIST_LINEAR_ISSUES`, sans coupe) | `creer_tache` (`LINEAR_CREATE_LINEAR_ISSUE`) | `point-avancement`, `taches-compte-rendu`, `ordre-du-jour`, `creer-tache`, `tache-depuis-mail`, `retours-vers-backlog` |
| Microsoft Planner (`microsoft_planner`) | bouton, A1 | `tickets` (`MICROSOFT_PLANNER_LIST_MY_ASSIGNED_TASKS`, coupe `planner_taches`) | `creer_tache` (`MICROSOFT_PLANNER_CREATE_TASK`) | `point-avancement`, `taches-compte-rendu`, `ordre-du-jour`, `creer-tache`, `tache-depuis-mail`, `retours-vers-backlog` |
| monday (`monday`) | bouton, A1 | rien | `creer_tache` (`MONDAY_CREATE_ITEM`) | `taches-compte-rendu`, `creer-tache`, `tache-depuis-mail`, `retours-vers-backlog` |
| Trello (`trello`) | bouton, A1 | `tickets` (`TRELLO_GET_MEMBERS_CARDS_BY_ID_MEMBER`, coupe `trello_cartes`) ; `taches_en_retard` (`TRELLO_GET_SEARCH`, coupe `trello_retard`) | `creer_tache` (`TRELLO_ADD_CARDS`) | `point-avancement`, `taches-compte-rendu`, `ordre-du-jour`, `creer-tache`, `taches-en-retard`, `tache-depuis-mail`, `retours-vers-backlog` |

Points ouverts :

- Asana (A1, A3) : un projet sur dix environ a une clé de Luhn valable et fait refuser l'appel. L'échéance part vers Asana (W15).
- ClickUp, monday, Planner (W15) : la tâche se crée sans échéance, alors que la description de `creer-tache` en parle (texte de Julien).
- Jira (A1, W15) : le projet doit avoir le type « Task » ; la JQL constante des tickets (`updated >= -30d`) et celle du retard (`duedate < startOfDay()`, non terminés) ; la liste demande ses neuf champs (`fields`).
- Linear (A1) : la lecture `tickets` n'a pas de coupe. Version `20261211_01` (W15).
- monday, Planner (A1) : pas de champ de description, la description d'une tâche s'y perd.
- Planner (A1) : une seule version, `00000000_00`.
- Trello (A1, W15) : `limit` pourrait être ignoré, et au-delà de 25 cartes la coupe échoue, fermée ; l'identifiant d'une liste ne se voit pas dans l'interface ; la forme de `trello_retard` (`due:overdue due:incomplete is:open`) n'est pas confrontée.
- Asana, ClickUp, monday (A1) : elles créent des tâches sans les lire, faute d'un identifiant d'espace ou de tableau dans l'entrée de `tickets`.

### 2.6 Les documents et les notes

| Application | Voie, lot | Lit | Écrit | Workflows |
|---|---|---|---|---|
| Coda (`coda`) | clé, Worker « a », A1 | `chercher` (`list_docs`, coupe `coda_documents`) ; `lire_page` (`get_page_content`, coupe `coda_page`) ; `tableurs_bases__chercher_ligne` (`list_rows`, coupe `coda_lignes`) | `creer_page` (`create_page`) ; `completer_page` (`update_page`) ; `tableurs_bases__modifier_ligne` (`update_row_by_id`) | `compte-rendu-document`, `resume-page`, `rediger-document`, `retrouver-document`, `completer-page`, `chercher-ligne`, `mettre-a-jour-ligne` |
| Google Docs (`googledocs`) | bouton, G | `lire_page` (`GOOGLEDOCS_GET_DOCUMENT_PLAINTEXT`, coupe `docs_texte` ; l'adresse tapée, l'identifiant extrait au pont) ; `chercher` (`GOOGLEDOCS_SEARCH_DOCUMENTS`, coupe `docs_recherche`) | rien | `resume-page`, `retrouver-document` |
| Confluence (`confluence`) | bouton, A1 | `chercher` (`CONFLUENCE_SEARCH_CONTENT`, coupe `confluence_recherche`) ; `lire_page` (`CONFLUENCE_GET_PAGE_BY_ID`, coupe `confluence_page`) | rien | `resume-page`, `retrouver-document` |
| Notion (`notion`) | bouton, avant le plan | `chercher` (`NOTION_SEARCH_NOTION_PAGE`, coupe `notion_recherche`) ; `lire_page` (`NOTION_FETCH_BLOCK_CONTENTS`, coupe `notion_blocs`) | `creer_page` (`NOTION_CREATE_NOTION_PAGE`) ; `completer_page` (`NOTION_ADD_MULTIPLE_PAGE_CONTENT`) | `compte-rendu-document`, `resume-page`, `rediger-document`, `retrouver-document`, `completer-page` |

Points ouverts :

- Coda (A1) : le lien de téléchargement de l'export peut viser un autre hôte que `coda.io`, et une redirection de `coda.io/blobs/…` ferait échouer toute lecture, fermée ; l'export peut attendre plus longtemps que le délai d'une action ; une page de plus de 5 000 000 octets échoue au Worker avant que le paquet ne la coupe. Les descriptions des trois workflows de notes ne nomment pas le document de Coda (texte de Julien).
- Coda (W15) : si Coda interprète les valeurs sans `disableParsing` (exclu) ; les formes `i-…`, `grid-` et `table-` viennent de la documentation ; `coda_lignes` garde l'identifiant de chaque ligne, que le titulaire relit pour la modifier ; la description livrée de `update_row_by_id` dit qu'une valeur vide efface une cellule, ce que le sas refuse. `list_docs`, `list_rows`, `update_page` et `update_row_by_id` sont aussi offerts aux agents en conversation, chaque écriture proposée.
- Confluence (A1, W15) : l'outil n'a pas de paramètre de format du corps, et une page rendue sans `body.storage` se lirait « sans texte » ; le corps est souvent coupé à 20 000 signes ; la forme de `confluence_recherche` n'est pas confrontée.
- Google Docs (G) : la forme des réponses (`display_url`, `files` en `modifiedTime` ou `modified_time`) est supposée ; une apostrophe dans les termes de `retrouver-document` peut casser la requête de recherche ; l'application est réservée aux workflows, si bien qu'un agent ne la lit pas en conversation ; Google Super, au bouton, n'est pas réservé ; brancher Docs ouvre tout le Drive du titulaire (portée `drive`), ce que l'écran d'autorisation de Google dit au branchement (aucun texte de MEGGA, choix de Julien du 16.12.2026) : à vérifier sur le compte d'essai.
- Notion (W15) : Notion refuse un bloc de plus de 2 000 signes, et `completer-page` envoie la rédaction en un seul bloc ; `notion_recherche` lit le titre d'une page de base par `*[type=title]`, forme non confrontée.

### 2.7 Les tableurs et les bases

| Application | Voie, lot | Lit | Écrit | Workflows |
|---|---|---|---|---|
| Google Sheets (`googlesheets`) | bouton, G, A8 | `lire_table` (`GOOGLESHEETS_VALUES_GET`, sans coupe ; l'adresse tapée, l'identifiant extrait au pont ; l'onglet en `'<nom>'!1:100`) | `ajouter_ligne` (`GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND`, l'onglet entier, une ligne aux rangs des lettres) ; `modifier_ligne` (`GOOGLESHEETS_UPDATE_VALUES_BATCH`, une cellule par paire) ; en texte (`RAW`), la paire rebâtie au « oui » | `rapport-table`, `echeances-table`, `ajouter-ligne`, `calendrier-editorial`, `mettre-a-jour-ligne` |
| Airtable (`airtable`) | bouton, avant le plan | `lire_table` (`AIRTABLE_LIST_RECORDS`, coupe `airtable_lignes`) ; `chercher_ligne` (`AIRTABLE_LIST_RECORDS`, coupe `airtable_trouvees`) | `ajouter_ligne` (`AIRTABLE_CREATE_RECORDS`) ; `modifier_ligne` (`AIRTABLE_UPDATE_RECORD`) | `ajouter-ligne`, `rapport-table`, `echeances-table`, `calendrier-editorial`, `chercher-ligne`, `mettre-a-jour-ligne` |

Coda porte aussi `chercher_ligne` et `modifier_ligne` (section 2.6).

Points ouverts :

- Google Sheets (G) : la forme réelle de la réponse de `GOOGLESHEETS_VALUES_GET` (valeurs formatées, par lignes) et la longueur réelle des identifiants sont supposées ; un identifiant qui porte une carte ou un IBAN entre deux tirets fait refuser l'étape ; une lecture que le sas proposerait fait échouer l'étape, rien n'est proposé (Docs de même) ; les écritures partielles restent proposées sans preuve d'identité ; même portée `drive` que Docs.
- Google Sheets (A8) : où `VALUES_APPEND` pose la ligne (l'outil prévient que la détection du tableau peut décaler les colonnes, surtout si le tableau ne commence pas en A ou a des colonnes vides) ; ce que fait `null` dans la ligne ajoutée (cellule laissée vide, ou valeur décalée) ; la forme des réponses des deux écritures ; qu'une valeur qui commence par « = » s'affiche bien en texte (`RAW`) ; qu'un onglet dont le nom porte « & », « / » ou « + » est trouvé entre apostrophes ; qu'une cellule modifiée hors du tableau (ligne 5 000, colonne ZZ) s'écrit sans erreur ; le « oui » d'une proposition rebâtit bien l'identifiant sur un vrai classeur.
- Excel, Word, OneDrive, Dropbox et Box (A8) : un fichier avec `au_plancher` seul, sans geste ; à vérifier au branchement que chaque outil listé demande la preuve d'identité au « oui ». Excel attend la lecture par l'adresse et une coupe de grille, Word un compte professionnel d'essai pour prouver « me ». SharePoint n'a pas de fichier : la valeur de connexion `subdomain` n'est pas transmise, il ne se branche pas.
- Airtable (W15) : si la formule `{colonne} = "valeur"` trouve une ligne dont la colonne est un nombre ; `airtable_trouvees` ne garde pas l'identifiant d'une ligne.
- Airtable (section 2 du plan) : W13 a existé parce que l'outil de W12 était déprécié, et `ajouter-ligne` échouait toujours sans qu'aucun essai le voie.

### 2.8 Le support client

| Application | Voie, lot | Lit | Écrit | Workflows |
|---|---|---|---|---|
| Freshservice (`freshservice`) | clé, Worker « b », A3 | `lire_ticket` (`ai_get_ticket`, coupe `freshservice_ticket`) ; `demandes_semaine` (`ai_search_tickets`, coupe `freshservice_tickets`) ; `tickets_en_attente` (`ai_search_tickets`, `status:2`, coupe `freshservice_en_attente`, W18) | `repondre` (`ai_reply_to_ticket`) ; `noter_ticket` (`ai_add_ticket_note`, écriture contrôlée, W18) | `repondre-ticket`, `synthese-demandes`, `relancer-ticket`, `retours-vers-backlog`, `tickets-en-attente`, `noter-ticket` |
| Zendesk (`zendesk`) | bouton, avant le plan | `lire_ticket` (`ZENDESK_GET_TICKET_COMMENTS`, coupe `zendesk_commentaires` depuis W18) ; `demandes_semaine` (`ZENDESK_SEARCH_ZENDESK`, sans coupe) ; `tickets_en_attente` (`ZENDESK_SEARCH_ZENDESK`, `status<pending`, coupe `zendesk_en_attente`, W18) | `repondre` (`ZENDESK_REPLY_ZENDESK_TICKET`) ; `noter_ticket` (la même action, `public: false`, W18) ; `creer_ticket` (`ZENDESK_CREATE_ZENDESK_TICKET`, W18) | `repondre-ticket`, `synthese-demandes`, `relancer-ticket`, `retours-vers-backlog`, `tickets-en-attente`, `noter-ticket`, `ticket-depuis-mail` |

Points ouverts :

- Freshservice (A3) : si `updated_since` accepte une date seule ; la date est un jour du fuseau du titulaire, que Freshservice lit sans doute en UTC ; `demandes_semaine` compte les tickets modifiés depuis sept jours, et non créés comme chez Zendesk, ce que la consigne de `synthese-demandes` ne dit pas (texte de Julien).
- Freshservice (A3) : la réponse part en HTML, et ses sauts de ligne ne sont pas vérifiés ; on ne sait pas si elle part aux copies déjà posées sur le ticket.
- Freshservice (A3) : `ai_get_ticket` ne rend que les dix premières conversations, les plus anciennes, et sur un long ticket la rédaction ne voit pas la dernière question, sans que rien le signale. La coupe ne garde que les conversations publiques (`conversations[private=false].body_text`, relecture du déploiement du 15.12.2026).
- Freshservice (A3) : un numéro tapé « INC-4521 » ou « #4521 » est refusé au lancement ; une adresse de portail personnalisée est refusée par la sonde avec le message d'une clé refusée ; l'hôte n'est borné à `freshservice.com` que par la sonde et le paquet.
- Freshservice (A3) : dans `retours-vers-backlog`, des numéros de 1 à 4 chiffres séparés d'une simple espace peuvent passer pour une carte ; des virgules l'évitent.
- Zendesk (W18), point bloquant avant le déploiement de W18 : l'essai de connexion, qui exige le sous-domaine du compte ; le relais n'a pas changé pour Zendesk, et une connexion qui échoue rend inutiles les sept workflows Zendesk.
- Zendesk (W18) : les formes `result_type` des résultats de recherche, `plain_body` et `public` des commentaires, et la réponse de `ZENDESK_CREATE_ZENDESK_TICKET` sont supposées ; à confirmer sur un compte, avec une note interne sur le ticket lu (elle ne doit jamais atteindre la rédaction).
- Zendesk (W18) : l'en-tête des gestes existants ne change pas, mais les fichiers de Zendesk, Freshservice, Greenhouse et Workable changent, ainsi que la correspondance de Zendesk pour `lire_ticket` (sa coupe) ; une pause ouverte avant le déploiement de `repondre-ticket`, `relancer-ticket`, `synthese-demandes` ou `retours-vers-backlog` sur Zendesk ou Freshservice, de `candidatures-poste` sur Greenhouse ou Workable, de `relancer-candidat` sur Greenhouse, ou de l'un de ces six workflows lancé sans application connue, échoue en `gestes_changes`. Les lectures de personnes offertes en conversation restent sans coupe (choix de Julien du 16.12.2026, lot « coupe en conversation » à venir).
- Freshservice (W18) : `status:2` (« Open ») vaut pour « en attente » ; vérifier le filtre, le nombre de tickets par page (la coupe en refuse plus de 30) et que `ai_add_ticket_note` sans `private` pose bien une note privée.
- Freshservice (W18) : le sens du champ `body` dit désormais la réponse au demandeur et la note privée, et vaut pour les deux outils ; `ai_add_ticket_note` est offerte aussi aux agents en conversation, chaque note proposée.
- Freshservice (A3) : le Worker « b » offre aussi aux agents six lectures (agents, demandeurs, groupes, départements, changements) ; son démarrage avec un paquet de plus n'est pas mesuré ; Freshservice est un centre de services informatiques interne plus qu'un support client.

### 2.9 La messagerie d'équipe

| Application | Voie, lot | Lit | Écrit | Workflows |
|---|---|---|---|---|
| Microsoft Teams (`microsoft_teams`) | bouton, A3 | `messages_veille` (`MICROSOFT_TEAMS_SEARCH_MESSAGES`, coupe `teams_messages_veille`) | rien | `resume-canaux` |
| Slack (`slack`) | bouton, avant le plan | `messages_veille` (`SLACK_SEARCH_MESSAGES`, sans coupe) | rien | `resume-canaux` |

Points ouverts :

- Teams (A3) : la syntaxe de la requête constante (`sent>=today-1 AND sent<today`), et son « today », sans doute compté en UTC ; la recherche mêle les conversations privées et les notes personnelles aux canaux, et le résumé est par sujet, la réponse ne portant pas le nom du canal ; la coupe garde le corps en HTML, où des mentions, des pièces et des adresses d'images portant l'identifiant de la conversation peuvent arriver à la rédaction, ou faire retirer la réponse entière par le détecteur de secrets.

### 2.10 La publicité

| Application | Voie, lot | Lit | Écrit | Workflows |
|---|---|---|---|---|
| Google Ads (`googleads`) | bouton, avant le plan | `rapport` et `budget` (`GOOGLEADS_SEARCH_GAQL`, sans coupe) ; `termes_recherche` (la même action, `search_term_view`, coupe `googleads_termes` puis conversion des micros, W19) | rien | `tableau-publicite-semaine`, `alerte-budget-publicite`, `termes-de-recherche` |
| Meta Ads (`metaads`) | bouton, A4 | `rapport` (`METAADS_GET_INSIGHTS`, coupe `metaads_insights_semaine`) | rien | `tableau-publicite-semaine` |
| TikTok Ads (`tiktok_ads`) | bouton, A4 | `rapport` (`TIKTOK_ADS_GET_REPORT_INTEGRATED`, coupe `tiktok_rapport_semaine`) | rien | `tableau-publicite-semaine` |

Points ouverts :

- Google Ads (W19), point bloquant avant le déploiement de W19 : l'essai de connexion. La connexion gérée exige à l'ouverture le numéro client (`generic_id`, dix chiffres), que le relais n'envoie pas ; sans lui, les trois workflows Google Ads tombent. Si la page de connexion ne le demande pas elle-même, il faut un lot du relais.
- Google Ads (W19) : la forme `searchTermView.searchTerm` et `status` des lignes, et `fieldMask` toujours présent (la coupe l'exige), sont supposées ; l'outil reste épinglé à `20261125_00` ; un compte gestionnaire ne rend rien sans compte enfant.
- Google Ads (A4) : la note des 50 campagnes n'arrive à la rédaction que pour lui ; `alerte-budget-publicite` ne sert que lui (le dépassement est du code, déclaré pour un seul fichier).
- Meta Ads (A4) : sans compte, l'appel est refusé à l'étape (`object_id` exigé) ; le gestionnaire de publicités montre le compte en chiffres seuls, et un titulaire qui le recopie sans `act_` est refusé au lancement ; la lecture au niveau des campagnes sur un compte `act_` est déconseillée par la description de l'outil, et un rapport vide sans erreur reste possible ; le plafond de la coupe vaut aussi pour la liste des actions de chaque campagne.
- Meta Ads, TikTok Ads (A4) : la consigne parle de `costMicros`, sans dire `spend` (texte de Julien).
- TikTok Ads (A4) : la connexion exige `authorizationUrl`, que le relais n'envoie pas (on ne sait pas si l'application gérée le donne) ; l'ordre des lignes ; sans `advertiser_id`, TikTok refuse ; l'annonceur (19 chiffres) est pris pour une carte une fois sur dix, et l'appel est alors refusé.

### 2.11 Les réseaux sociaux

| Application | Voie, lot | Lit | Écrit | Workflows |
|---|---|---|---|---|
| Instagram (`instagram`) | bouton, W19 | `resultats` (`INSTAGRAM_GET_USER_INSIGHTS`, coupe `instagram_statistiques`) | rien | `resultats-publications` |
| LinkedIn (`linkedin`) | bouton, avant le plan | rien | `publier` (`LINKEDIN_CREATE_LINKED_IN_POST`) | `rediger-post` |
| Pinterest (`pinterest`) | bouton, A4 | `resultats` (`PINTEREST_GET_ACCOUNT_ANALYTICS`, coupe `pinterest_statistiques`, W19) | `publier` (`PINTEREST_CREATE_PIN`) | `rediger-post`, `resultats-publications` |
| Reddit (`reddit`) | bouton, A4 | rien | `publier` (`REDDIT_CREATE_REDDIT_POST`) | `rediger-post` |
| YouTube (`youtube`) | bouton, W19 | `resultats` (`YOUTUBE_QUERY_ANALYTICS`, sans coupe) | rien | `resultats-publications` |

Points ouverts :

- Toutes (A4) : la consigne de `rediger-post` dit « Write a LinkedIn post », pour les trois (texte de Julien).
- Instagram (W19) : `since` et `until` en AAAA-MM-JJ (la description de l'outil le dit, son type déclaré étant entier) ; `total_value` pour les cinq mesures sur la période ; le compte professionnel exigé.
- YouTube (W19) : la réponse arrive entière (en-têtes et une ligne de totaux) ; `channel==MINE` pour une chaîne de marque ; la portée d'analyse de l'application gérée.
- Pinterest (W19) : `analytics.all.summary_metrics` supposé avec `NO_SPLIT`.
- Pinterest (A4) : l'application gérée est peut-être à un palier d'essai, qui ne crée pas d'épingle ; la description (800 signes) et le titre (100) ne sont bornés par rien ; un lien d'image signé est pris pour un secret ; le lien d'image n'est contrôlé ni au lancement ni au pont, et le modèle peut y mettre un lien que le titulaire n'a pas tapé, visible dans l'aperçu ; un tableau (18 chiffres) est pris pour une carte une fois sur dix environ, et l'interface ne montre pas son numéro ; sans image ou sans tableau, l'épingle échoue après la rédaction payée.
- Reddit (A4) : le titre (300 signes) n'est borné par rien ; sans communauté ou sans titre, l'appel échoue après la rédaction payée ; la forme des communautés (3 à 21 signes) refuse les anciennes de deux lettres, comme r/de.

### 2.12 Le suivi du temps

| Application | Voie, lot | Lit | Écrit | Workflows |
|---|---|---|---|---|
| Harvest (`harvest`) | bouton, A9 | `entrees_semaine` (`HARVEST_REPORT_TIME_BY_CLIENT`, coupe `harvest_temps_clients`, lecture déclarée) | rien | `temps-a-facturer` |
| Toggl Track (`toggl`) | clé, Worker « a », A9, lecture seule | `entrees_semaine` (`time_summary_ai`, groupé par client, coupe `toggl_temps_semaine`, réservée aux workflows) | rien | `temps-a-facturer` |

Points ouverts :

- Harvest (A9) : les clés de `results` et l'unité des montants sont prises dans la documentation publique ; le compte retenu par la connexion gérée quand le titulaire en a plusieurs ; au-delà de 100 clients, seule la première page arrive (`per_page` 100), `total_pages` reste et la consigne dit la liste incomplète.
- Toggl (A9) : la sonde lit `/api/v9/me`, à confirmer avec une vraie clé, une clé révoquée et un 429 ; la clé en Basic, le jeton suivi de « api_token » ; Toggl Classic seul, l'espace par défaut du jeton ; aucun filtre « facturable », ses heures sont tout le temps suivi ; au-delà de 100 clients, la coupe refuse la réponse et le workflow échoue.
- Les deux (A9) : un nom de client qui ressemble à un nom de personne arrive masqué au modèle ; vérifier sur de vrais clients que le résumé reste lisible. Lancé un autre jour que le lundi, la période est les sept derniers jours, pas la semaine calendaire.

### 2.13 Les familles à une application

| Application | Famille | Voie, lot | Lit | Écrit | Workflows |
|---|---|---|---|---|---|
| GitHub (`github`) | développement | bouton, avant le plan | `lire_ticket` (`GITHUB_GET_AN_ISSUE`, sans coupe) ; `lire_pr` (`GITHUB_GET_A_PULL_REQUEST`, coupe `github_pr`) | `commenter_ticket` (`GITHUB_CREATE_AN_ISSUE_COMMENT`) | `trier-ticket`, `commenter-ticket`, `resume-pr` |
| Google Analytics (`google_analytics`) | analytique | bouton, avant le plan | `rapport_semaine` (`GOOGLE_ANALYTICS_RUN_REPORT`, sans coupe) ; `sources` (la même action, par source et support, coupe `ga_sources`, W19) | rien | `tableau-visites-semaine`, `point-acquisition` |
| Google Business Profile (`google_business_profile`) | avis clients | bouton, W19 | `avis_recents` (`GOOGLE_BUSINESS_PROFILE_GET_REVIEWS`, coupe `gbp_avis`) | rien | `avis-a-traiter` |
| Search Console (`google_search_console`) | référencement | bouton, avant le plan | `positions` (`GOOGLE_SEARCH_CONSOLE_SEARCH_ANALYTICS_QUERY`, sans coupe) ; `pages` (la même action, par page, coupe `gsc_pages`, W19) | rien | `rapport-positions`, `pages-a-retravailler` |
| Typeform (`typeform`) | formulaires | bouton, avant le plan | `reponses` (`TYPEFORM_GET_FORM_RESPONSES`, coupe `typeform_reponses` depuis A7) | rien | `synthese-enquete` |
| Formbricks (`formbricks`) | formulaires | clé, Worker « b », A7, lecture seule | `reponses` (`list_responses_ai`, coupe `formbricks_reponses`) | rien | `synthese-enquete` |
| Ghost (`ghost`) | site web | clé, Worker « b », A7 | rien | `creer_article` (`ghost_create_post`, brouillon) ; `creer_page` (`ghost_create_page`, brouillon, W19) | `rediger-article`, `creer-page` |
| Greenhouse (`greenhouse`) | recrutement | bouton, avant le plan | `candidatures` (`GREENHOUSE_LIST_APPLICATIONS`, coupe `greenhouse_candidatures` depuis A6) ; `postes_ouverts` (`GREENHOUSE_LIST_JOBS`, coupe `greenhouse_postes`, W18) ; `lire_candidat` (`GREENHOUSE_LIST_CANDIDATES`, coupe `greenhouse_candidat`, W18) | `noter_candidat` (`GREENHOUSE_CREATE_NOTE`) ; `creer_candidat` (`GREENHOUSE_CREATE_CANDIDATE`, W18) | `candidatures-poste`, `relancer-candidat`, `postes-ouverts`, `fiche-avant-entretien`, `candidat-depuis-mail` |
| PandaDoc (`pandadoc`) | signature | clé, Worker « a », avant le plan | rien | `preparer` (`create_document_from_template`) ; `envoyer` (`send_document`) ; `relancer` (`send_document_reminder`) | `preparer-signature`, `envoyer-a-signer`, `relancer-signature` |
| WooCommerce (`woocommerce`) | e-commerce | clé, Worker « b », avant le plan | `commandes_client` (`list_orders`), `ventes_semaine` (`get_sales_report`), `ruptures` (`list_products`), sans coupe | `noter_commande` (`add_order_note`) | `retour-commande`, `point-ventes`, `ruptures-stock` |
| WordPress (`wordpress`) | site web | clé, Worker « b », avant le plan | rien | `creer_article` (`create_blog_post`) ; `creer_page` (`create_site_page`, W19) | `rediger-article`, `creer-page` |

Points ouverts :

- PandaDoc (doc 27) : `create_document_from_template` attend par défaut que le document soit prêt (`wait_until_ready`, jusqu'à 90 s), plus long que le délai d'une action (60 s) ; un document lent rend « incertain ».
- WordPress (doc 27) : le mot de passe d'application revient dans l'adresse de retour et reste dans l'historique du navigateur du titulaire ; `list_posts` et `list_pages` restent proposées (le plancher, décision 8 du plan).
- Typeform (A7) : la coupe est écrite d'après le schéma ; seul un compte d'essai dira si `items[].answers[]` et ses valeurs ont ces chemins.
- Formbricks (A7) : la sonde lit `/api/v1/management/me`, à confirmer avec une vraie clé, une clé révoquée et une instance auto-hébergée ; la coupe ne garde que les valeurs simples de `data` (un choix multiple, des coordonnées ou une adresse partent sans valeur) ; vérifier qu'une réponse inachevée a bien `finished` à faux ; vérifier que les champs cachés et `verifiedEmail` sont bien dans `data`, où la règle « coordonnees » les écarte ; vérifier qu'un champ caché qui ne ressemble pas à une coordonnée (un nom, un numéro client court) n'est pas dans `data`, ou trancher la lecture de la définition de l'enquête (choix de Julien du 16.12.2026) ; `list_responses_ai` est réservée aux workflows.
- Ghost (A7) : la signature HS256 n'a été acceptée que par le faux Ghost ; vérifier sur un vrai site que le brouillon est créé, jamais publié ni envoyé, et que le HTML est converti (`source=html`) ; la sonde avec une clé révoquée ; le titulaire voit une clé « id:secret » et doit la couper en deux ; un site Ghost(Pro) à domaine personnel peut rediriger l'API vers `*.ghost.io`, et le fetch filtré ne suit pas la redirection.
- Typeform (A7) : la coupe exige `items` à la racine ; une réponse enveloppée chez le fournisseur ferait échouer `synthese-enquete` ; les sous-champs du bloc de coordonnées (prénom, nom, société) passent comme réponses `text`.
- Greenhouse (W18) : les formes des réponses des postes (`confidential`), des candidats et du candidat créé sont supposées, comme `application.job_id` à la création ; un poste confidentiel doit arriver vide à la rédaction, et une recherche par adresse qui rend plus de cinq candidats est refusée. Les lectures de personnes offertes en conversation restent sans coupe (lot « coupe en conversation » à venir).
- Workable (W18) : `list_jobs` (publiés, 50 au plus) est réservée aux workflows ; vérifier le filtre `email` de `list_candidates` et la création au vivier sans poste.
- Google Analytics (W19) : `metricHeaders` toujours présent et `rows` omis sans visite (la coupe exige le premier) ; le tri par sessions et la limite de 25.
- Search Console (W19) : `responseAggregationType` toujours présent (la coupe l'exige) ; toute réponse est classée A par ses décimaux et part aux modèles maison ; des pages sans clic peuvent manquer (tri par clics) ; la version reste `20261116_00`.
- Google Business Profile (W19) : l'accès à l'API, accordé par Google sur demande, à vérifier avant tout ; la forme `accounts/<numéro>/locations/<numéro>` et la longueur réelle des numéros (17 à 19 chiffres : refusé une fois sur cinq à dix, pris pour une carte) ; `reviews` toujours présent, même vide (la coupe l'exige) ; aucune réponse n'est jamais publiée. Réservé aux workflows (choix de Julien du 16.12.2026) : branché, aucun de ses outils n'est offert, ouvert ni cherché en conversation ; seul `avis-a-traiter` le lit.
- Ghost (W19) : la page en brouillon, jamais publiée ; le Worker « b » doit être redéployé avec W19.
- GitHub, WooCommerce : le plan 29 ne leur relève aucun point propre ; le relevé et le rejeu restent à faire.

### 2.14 Le suivi des applications

| Application | Relevé fait | Workflows rejoués | Ouverte en essai |
|---|---|---|---|
| Airtable | [ ] | [ ] | [ ] |
| Asana | [ ] | [ ] | [ ] |
| Attio | [ ] | [ ] | [ ] |
| Brevo | [ ] | [ ] | [ ] |
| Capsule | [ ] | [ ] | [ ] |
| ClickUp | [ ] | [ ] | [ ] |
| Close | [ ] | [ ] | [ ] |
| Coda | [ ] | [ ] | [ ] |
| Confluence | [ ] | [ ] | [ ] |
| Dynamics 365 | [ ] | [ ] | [ ] |
| folk | [ ] | [ ] | [ ] |
| FreeAgent | [ ] | [ ] | [ ] |
| Formbricks | [ ] | [ ] | [ ] |
| Freshservice | [ ] | [ ] | [ ] |
| Ghost | [ ] | [ ] | [ ] |
| GitHub | [ ] | [ ] | [ ] |
| Google Ads | [ ] | [ ] | [ ] |
| Google Analytics | [ ] | [ ] | [ ] |
| Greenhouse | [ ] | [ ] | [ ] |
| Harvest | [ ] | [ ] | [ ] |
| HubSpot | [ ] | [ ] | [ ] |
| Invoice Ninja | [ ] | [ ] | [ ] |
| Jira | [ ] | [ ] | [ ] |
| Kit | [ ] | [ ] | [ ] |
| Linear | [ ] | [ ] | [ ] |
| LinkedIn | [ ] | [ ] | [ ] |
| Mailchimp | [ ] | [ ] | [ ] |
| MailerLite | [ ] | [ ] | [ ] |
| Meta Ads | [ ] | [ ] | [ ] |
| Microsoft Planner | [ ] | [ ] | [ ] |
| Microsoft Teams | [ ] | [ ] | [ ] |
| monday | [ ] | [ ] | [ ] |
| Notion | [ ] | [ ] | [ ] |
| Odoo | [ ] | [ ] | [ ] |
| Omnisend | [ ] | [ ] | [ ] |
| PandaDoc | [ ] | [ ] | [ ] |
| Pinterest | [ ] | [ ] | [ ] |
| Pipedrive | [ ] | [ ] | [ ] |
| QuickBooks | [ ] | [ ] | [ ] |
| Reddit | [ ] | [ ] | [ ] |
| Salesforce | [ ] | [ ] | [ ] |
| Search Console | [ ] | [ ] | [ ] |
| Slack | [ ] | [ ] | [ ] |
| Stripe | [ ] | [ ] | [ ] |
| TikTok Ads | [ ] | [ ] | [ ] |
| Toggl | [ ] | [ ] | [ ] |
| Trello | [ ] | [ ] | [ ] |
| Typeform | [ ] | [ ] | [ ] |
| WooCommerce | [ ] | [ ] | [ ] |
| WordPress | [ ] | [ ] | [ ] |
| Zendesk | [ ] | [ ] | [ ] |
| Zoho Books | [ ] | [ ] | [ ] |
| Zoho CRM | [ ] | [ ] | [ ] |
| Zoho Invoice | [ ] | [ ] | [ ] |

Une application à clé se relève par la seconde voie du script (1.2 bis).

## 3. Les workflows

88 workflows (`_workflows/_partages/`), offerts aux agents par leurs métiers. « T » : lancé seulement à la demande du titulaire (`parLeTitulaire`), par son clone ou par un agent qui n'est pas en lecture seule ; « A » : offert à tous les agents. « Boîte » et « agenda » : le workflow lit la boîte ou l'agenda du titulaire d'essai, à brancher en vrai (Gmail ou Outlook) pour le rejeu. Toutes les applications d'un workflow sont à rejouer, une par une, puis deux d'une même famille ensemble (1.5).

| Workflow | Famille | Qui | Applications à rejouer | Boîte, agenda | Rejoué en essai | Relancé en ligne |
|---|---|---|---|---|---|---|
| `tableau-visites-semaine` | analytique | T | Google Analytics | non | [ ] | [ ] |
| `fixer-rendez-vous` | clone | A | aucune | boîte, agenda | [ ] | [ ] |
| `preparer-rendez-vous` | clone | A | aucune | boîte, agenda | [ ] | [ ] |
| `compte-rendu` | clone | A | aucune | agenda | [ ] | [ ] |
| `accueil-salarie` | clone | A | aucune | non | [ ] | [ ] |
| `rappel-rendez-vous` | clone | T | aucune | agenda | [ ] | [ ] |
| `pieces-manquantes` | clone | T | aucune | boîte | [ ] | [ ] |
| `decliner-contenu` | clone | A | aucune | non | [ ] | [ ] |
| `rediger-annonces` | clone | A | aucune | non | [ ] | [ ] |
| `saisir-facture-fournisseur` | comptabilite | A | QuickBooks | boîte | [ ] | [ ] |
| `point-mensuel` | comptabilite | T | QuickBooks | non | [ ] | [ ] |
| `relancer-impaye` | comptabilite | T | FreeAgent, Odoo, QuickBooks, Zoho Books | agenda | [ ] | [ ] |
| `budget-reel` | comptabilite | T | QuickBooks | non | [ ] | [ ] |
| `echeancier-fournisseurs` | comptabilite | T | FreeAgent, Odoo, QuickBooks, Zoho Books | non | [ ] | [ ] |
| `point-creances` | comptabilite | T | FreeAgent, Odoo, QuickBooks, Zoho Books | non | [ ] | [ ] |
| `cloture-mois` | comptabilite | T | FreeAgent, QuickBooks | non | [ ] | [ ] |
| `repondre-prospect` | crm | A | Capsule, Close, Dynamics 365, folk, HubSpot, Pipedrive, Salesforce, Zoho CRM | boîte | [ ] | [ ] |
| `relancer-prospect` | crm | T | Attio, Capsule, Close, Dynamics 365, folk, HubSpot, Pipedrive, Salesforce, Zoho CRM | boîte | [ ] | [ ] |
| `revue-pipeline` | crm | T | Attio, Close, Dynamics 365, HubSpot, Pipedrive, Salesforce, Zoho CRM | non | [ ] | [ ] |
| `fiche-avant-rendez-vous` | crm | T | Attio, Capsule, Close, folk, HubSpot, Pipedrive, Salesforce, Zoho CRM | boîte, agenda | [ ] | [ ] |
| `suivi-apres-rendez-vous` | crm | T | Attio, Capsule, Dynamics 365, HubSpot, Pipedrive | agenda | [ ] | [ ] |
| `noter-echange` | crm | T | Attio, Capsule, Close, Dynamics 365, folk, HubSpot, Pipedrive, Salesforce, Zoho CRM | boîte | [ ] | [ ] |
| `creer-affaire` | crm | A | Dynamics 365, HubSpot, Pipedrive | boîte | [ ] | [ ] |
| `affaires-dormantes` | crm | T | Attio, Capsule, Close, Dynamics 365, HubSpot, Pipedrive, Salesforce, Zoho CRM | non | [ ] | [ ] |
| `taches-du-jour` | crm | T | Attio, Capsule, Close, Dynamics 365, folk, HubSpot, Pipedrive, Salesforce, Zoho CRM | non | [ ] | [ ] |
| `avancer-affaire` | crm | T | Pipedrive | non | [ ] | [ ] |
| `compte-rendu-visite` | crm | T | Pipedrive | non | [ ] | [ ] |
| `echeances-mandats` | crm | T | Pipedrive | non | [ ] | [ ] |
| `trier-ticket` | developpement | T | GitHub | non | [ ] | [ ] |
| `commenter-ticket` | developpement | T | GitHub | non | [ ] | [ ] |
| `resume-pr` | developpement | T | GitHub | non | [ ] | [ ] |
| `compte-rendu-document` | documents_notes | A | Coda, Notion | agenda | [ ] | [ ] |
| `resume-page` | documents_notes | T | Coda, Confluence, Google Docs, Notion | non | [ ] | [ ] |
| `rediger-document` | documents_notes | A | Coda, Notion | non | [ ] | [ ] |
| `retrouver-document` | documents_notes | T | Coda, Confluence, Google Docs, Notion | non | [ ] | [ ] |
| `completer-page` | documents_notes | A | Coda, Notion | non | [ ] | [ ] |
| `retour-commande` | ecommerce | T | WooCommerce | non | [ ] | [ ] |
| `point-ventes` | ecommerce | T | WooCommerce | non | [ ] | [ ] |
| `ruptures-stock` | ecommerce | T | WooCommerce | non | [ ] | [ ] |
| `resultats-campagnes` | emailing | T | Brevo, Kit, Mailchimp, MailerLite, Omnisend | non | [ ] | [ ] |
| `brouillon-campagne` | emailing | A | Brevo, Mailchimp, MailerLite | non | [ ] | [ ] |
| `point-paiements` | facturation_paiement | T | Invoice Ninja, Stripe, Zoho Invoice | non | [ ] | [ ] |
| `repondre-litige` | facturation_paiement | A | Stripe | boîte | [ ] | [ ] |
| `paiements-echoues` | facturation_paiement | T | Stripe | non | [ ] | [ ] |
| `point-abonnements` | facturation_paiement | T | Invoice Ninja, Stripe, Zoho Invoice | non | [ ] | [ ] |
| `synthese-enquete` | formulaires_enquetes | T | Typeform | non | [ ] | [ ] |
| `point-avancement` | gestion_projet | T | Jira, Linear, Planner, Trello | non | [ ] | [ ] |
| `taches-compte-rendu` | gestion_projet | A | Asana, ClickUp, Jira, Linear, monday, Planner, Trello | non | [ ] | [ ] |
| `ordre-du-jour` | gestion_projet | T | Jira, Linear, Planner, Trello | agenda | [ ] | [ ] |
| `creer-tache` | gestion_projet | A | Asana, ClickUp, Jira, Linear, monday, Planner, Trello | non | [ ] | [ ] |
| `taches-en-retard` | gestion_projet | T | Jira, Trello | non | [ ] | [ ] |
| `tache-depuis-mail` | gestion_projet | A | Asana, ClickUp, Jira, Linear, monday, Planner, Trello | boîte | [ ] | [ ] |
| `resume-canaux` | messagerie_equipe | T | Slack, Teams | non | [ ] | [ ] |
| `tableau-publicite-semaine` | publicite | T | Google Ads, Meta Ads, TikTok Ads | non | [ ] | [ ] |
| `alerte-budget-publicite` | publicite | T | Google Ads | non | [ ] | [ ] |
| `rapport-positions` | referencement | T | Search Console | non | [ ] | [ ] |
| `rediger-post` | reseaux_sociaux | A | LinkedIn, Pinterest, Reddit | non | [ ] | [ ] |
| `candidatures-poste` | rh_recrutement | T | Greenhouse | non | [ ] | [ ] |
| `relancer-candidat` | rh_recrutement | A | Greenhouse | non | [ ] | [ ] |
| `postes-ouverts` | rh_recrutement | T | Greenhouse, Workable | non | [ ] | [ ] |
| `fiche-avant-entretien` | rh_recrutement | T | Greenhouse, Workable | boîte, agenda | [ ] | [ ] |
| `candidat-depuis-mail` | rh_recrutement | T (par son graphe) | Greenhouse, Workable | boîte | [ ] | [ ] |
| `preparer-signature` | signature_contrats | A | PandaDoc | non | [ ] | [ ] |
| `envoyer-a-signer` | signature_contrats | A | PandaDoc | non | [ ] | [ ] |
| `relancer-signature` | signature_contrats | A | PandaDoc | non | [ ] | [ ] |
| `rediger-article` | site_web | A | WordPress | non | [ ] | [ ] |
| `temps-a-facturer` | suivi_temps | T | Harvest, Toggl | non | [ ] | [ ] |
| `repondre-ticket` | support_client | T | Freshservice, Zendesk | non | [ ] | [ ] |
| `synthese-demandes` | support_client | T | Freshservice, Zendesk | non | [ ] | [ ] |
| `relancer-ticket` | support_client | T | Freshservice, Zendesk | non | [ ] | [ ] |
| `retours-vers-backlog` | support_client | T | Freshservice, Zendesk, puis Asana, ClickUp, Jira, Linear, monday, Planner, Trello | non | [ ] | [ ] |
| `tickets-en-attente` | support_client | T | Freshservice, Zendesk | non | [ ] | [ ] |
| `noter-ticket` | support_client | T | Freshservice, Zendesk | non | [ ] | [ ] |
| `ticket-depuis-mail` | support_client | T (par son graphe) | Zendesk | boîte | [ ] | [ ] |
| `ajouter-ligne` | tableurs_bases | A | Airtable | non | [ ] | [ ] |
| `rapport-table` | tableurs_bases | T | Airtable, Google Sheets | non | [ ] | [ ] |
| `echeances-table` | tableurs_bases | T | Airtable, Google Sheets | non | [ ] | [ ] |
| `calendrier-editorial` | tableurs_bases | A | Airtable | non | [ ] | [ ] |
| `chercher-ligne` | tableurs_bases | T | Airtable, Coda | non | [ ] | [ ] |
| `mettre-a-jour-ligne` | tableurs_bases | A | Airtable, Coda | non | [ ] | [ ] |
| `ajouter-abonne` | emailing | T (par son graphe) | Kit, Klaviyo, Mailchimp, Omnisend | boîte | [ ] | [ ] |
| `resultats-publications` | reseaux_sociaux | T | Instagram, Pinterest, YouTube | non | [ ] | [ ] |
| `termes-de-recherche` | publicite | T | Google Ads | non | [ ] | [ ] |
| `point-acquisition` | analytique | T | Google Analytics | non | [ ] | [ ] |
| `pages-a-retravailler` | referencement | T | Search Console | non | [ ] | [ ] |
| `creer-page` | site_web | T (par son graphe) | Ghost, WordPress | non | [ ] | [ ] |
| `avis-a-traiter` | avis_clients | T | Google Business Profile | non | [ ] | [ ] |
| `relance-facture` | clone | A | aucune | boîte, agenda | [ ] | [ ] |

Sur une vraie boîte, à regarder pour les six workflows qui déclarent le corps du premier mail (`tache-depuis-mail`, `repondre-prospect`, `relancer-prospect`, `fixer-rendez-vous`, `preparer-rendez-vous`, `fiche-avant-rendez-vous`, lot du corps) : le corps coupé à 4 000 signes chez Gmail et chez Outlook, et l'échec `corps_absent` quand le mail a disparu entre la recherche et sa relecture. Reste ouvert d'avant ce lot : une boîte débranchée pendant la lecture laisse `boite` absent, et le contenu lu est alors écrit dans l'état.

Pas encore livrés, donc absents du tableau : `historique-client` (sorti de W18) et les seize de la réserve. Chaque session qui en livre un l'ajoute ici.

## 4. Les points transverses

- Le masquage des nombres de sept chiffres. Avant le modèle, la passerelle remplace tout nombre de sept chiffres ou plus, non collé à une lettre, par un jeton `NUMERO` (`clone/passerelle/src/pseudonymes.ts`, vers la ligne 208), sauf un nombre de dix ou treize chiffres qui commence par 15 à 19, un horodatage. Touchés : les montants Stripe de 10 000,00 ou plus en centimes, les vues et impressions au-delà de 999 999 (annexe D du plan), les nombres d'Omnisend, de Meta Ads, de TikTok Ads et de Google Analytics (supposé, d'après leurs coupes). Sur un vrai compte : un montant et un compteur au-dessus du seuil, puis lire l'e-mail rendu ; le jeton ne doit jamais être présenté comme un montant. La correction prévue (une conversion par régie) croise le G1 de Thomas.
- Les identifiants pris pour une donnée sensible. Une valeur classée A dans les arguments d'un outil tiers (`clone/passerelle/src/classes.ts` : la carte par Luhn sur 13 à 19 chiffres, « secu-fr » sur 15 chiffres commençant par 1 ou 2) ou prise pour un secret (`clone/commun/secrets.ts`) fait refuser l'appel : motif `pont_sensible` dans un workflow, refus « donnée sensible vers un outil tiers » en conversation (A3). Concernés : Zoho CRM, Asana, TikTok Ads, Pinterest, Attio et Dynamics 365, Close et folk (section 2). Seuls les vrais identifiants d'un compte disent la part réelle des refus ; on la note par application, en issues et en motifs, sans l'identifiant.
- Une seule lecture tierce part seule par workflow. Dans un workflow du titulaire, la première lecture d'une application part sans demande ; une seconde est proposée, et son contenu validé n'est pas gardé (annexe D, W6). W14 et W17 ont découpé leurs workflows pour s'y tenir. Au rejeu : aucune lecture ne doit apparaître dans « À valider » pour un workflow « T » à une seule lecture.
- Le relais. Il crée la configuration gérée sans aucun champ et demande le lien sans valeur de connexion (A3), d'où les manques de la section 2 (Zoho, Dynamics 365, FreeAgent, TikTok Ads, et Google Ads depuis W19, son numéro client). Sur un vrai compte : un compte Zoho européen et une organisation Dynamics, puis l'issue de la connexion et du premier appel. Le relais classe les erreurs par leur message (`issueDuMessage`, `clone/commun/mesures.ts`) : un message de refus nouveau d'un éditeur compterait comme une panne de l'application. Il refuse aussi une coupe dont l'empreinte diffère de la sienne (`TABLES_CHANGEES`, S2d) : un appel qui échoue en `gestes_changes` juste après un déploiement est attendu.
- Les dates et les fuseaux. Les dates de MEGGA (`hier`, `il_y_a_7_jours`, `fin_du_mois_dernier`, « demain ») se calculent au fuseau du titulaire, et deux éditeurs comptent sans doute en UTC (Teams et Freshservice, section 2). Un rejeu en fin de journée, avec un titulaire d'essai hors UTC, montre l'écart.
- Les listes incomplètes. Les lectures sont bornées à 20 (25 pour certaines, annexe D), et les consignes disent la liste incomplète d'après la réponse ou le nombre rendu. Il faut un compte qui en a plus, pour vérifier que la phrase arrive.
- Deux applications d'une famille. Depuis la relecture du déploiement du 15.12.2026, seule une application qui porte un geste de la famille devient le défaut. À rejouer : une application sans geste branchée en premier, puis une avec geste ; le défaut montré doit être celle qui sert.
- Un workflow dont un geste manque à l'application retenue n'est pas refusé au lancement (A2, W16) : il échoue en `pont_aucune` après les étapes déjà faites (Salesforce dans `noter-echange`, Zoho CRM, Close ou folk dans `relancer-prospect`). Au rejeu, noter ce qui est parti avant l'échec.
- Les pauses au déploiement de W19 : l'en-tête des gestes existants ne change pas, mais les fichiers de Google Ads, Google Analytics, la Search Console, Pinterest et Ghost changent ; une pause ouverte avant le déploiement de `tableau-publicite-semaine` ou `alerte-budget-publicite` sur Google Ads, de `tableau-visites-semaine`, de `rapport-positions`, de `rediger-article` sur Ghost ou de `rediger-post` sur Pinterest, ou de `rediger-article` et `rediger-post` lancés sans application connue, échoue en `gestes_changes`.
