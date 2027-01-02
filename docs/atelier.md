# L'atelier : construire et piloter les agents (lot 5)

Un seul moteur : la configuration du client (`noyau/config.py`). L'atelier ne fait que la remplir, la valider, l'essayer, la mettre en service et en garder les versions. Pas d'écran ici : l'interface viendra au dernier lot et ne fera qu'appeler cette API.

## Où il tourne

La même image que les agents, en service « atelier » (`MEGGA_SERVICE=atelier`), dans un conteneur unique en zone Europe, derrière la porte : tout ce qui commence par `/atelier` lui est transmis tel quel, à condition de porter un jeton (sans jeton, la porte ne réveille pas l'atelier). Sa base (versions et jetons) est un Postgres de MEGGA, posé comme celle d'un client.

## Les rôles

| Rôle | Jeton | Peut |
|---|---|---|
| MEGGA | `ADMIN_TOKEN` | tous les clients, tous les réglages, forcer une mise en service, reprendre la main |
| client | délivré par MEGGA, montré une fois | son seul agent : métier, prénom, voix, ton, outils à cocher |
| client, par la console | `ADMIN_TOKEN` et l'en-tête `X-Megga-Client: <id>` | exactement ce que peut ce client : l'espace client de la console agit en son nom, sans jeton à garder |

Avec `ADMIN_TOKEN`, l'en-tête facultatif `X-Megga-Membre: <identifiant>` dit quel membre de la console agit (l'identifiant de son compte : lettres, chiffres, `_` et `-`, 64 au plus ; autre chose est refusé, `400`). Il ne donne aucun droit : il est seulement noté au journal du moteur (dépôt d'un ordre, clé d'une installation enregistrée ou révoquée).

Un client ne met jamais en service un brouillon préparé par MEGGA, même la première fois : MEGGA le met en service elle-même. Il peut toujours revenir à une version déjà publiée.

Ce qu'un client ne peut pas toucher est repris tel quel de la version de base. Il ne met pas non plus en service une version qui change ce que MEGGA règle (le numéro WhatsApp, les modèles Meta, la gestion du site, les consignes écrites sur mesure) : revenir à une version d'avant n'est permis au client que si ces réglages sont les mêmes que ceux en service. Un modèle par métier qu'il applique garde les consignes sur mesure de MEGGA. Quand MEGGA reprend la main, le client peut encore préparer et essayer des versions, mais seul MEGGA les met en service.

## Les modèles par métier

Un modèle (« gabarit » dans le code) pré-remplit une configuration complète : métier, ton, consignes, outils, voix par défaut. Le client choisit son métier, donne un prénom, et obtient un agent qui marche tel quel ; il peut ensuite l'affiner.

| Modèle | Pour |
|---|---|
| `generaliste` | accueillir les clients, répondre, retenir, programmer des rappels |
| `immobilier` | une agence : demandes d'achat, de vente, de location, critères, rappels ; la recherche de biens s'ajoute quand MEGGA branche le catalogue de l'agence |

**Le catalogue** (lot 11) : les 283 agents du dépôt [agency-agents](https://github.com/msitarzewski/agency-agents) (licence MIT, texte gardé dans `atelier/gabarits/LICENCE-agency-agents.txt`) sont aussi des modèles, `atelier/gabarits/catalogue/<catégorie>/<id>.md`, écrits par `scripts/catalogue_agency_agents.py`. Ils se choisissent comme les deux autres (même `gabarit`, mêmes routes) ; `GET /gabarits` les rend après eux, avec `categorie`, `garde_fous` et `source`. Voir `docs/lot11.md`.

Un modèle ne touche jamais à ce qui tient au client (identifiant, entreprise, zone, numéro WhatsApp) ni aux réglages avancés de MEGGA (modèles de langue, catalogue, modèles Meta). Les deux usages passent par le même moteur : le client qui construit son seul agent, et MEGGA pour tous les clients.

## Les erreurs

Une configuration refusée rend, champ par champ, un message en français clair, prêt à montrer : « Le prénom doit faire 40 caractères au plus. », « Choisissez une voix dans la liste. », « Choisissez un métier : general ou immobilier. »…

```json
{"erreur": "configuration invalide", "details": [{"champ": "nom_agent", "message": "Le prénom doit faire 40 caractères au plus."}]}
```

## Le parcours

1. MEGGA crée le client d'une configuration complète : version 1, brouillon. Puis lui donne un jeton.
2. `valider` montre la configuration qui résulterait des changements, sans rien garder.
3. Une nouvelle version part d'une base (la dernière par défaut) : un brouillon. Dans `modeles`, `voix`, `whatsapp`, `roles`, `gestion` et `api`, les changements se fusionnent clé par clé, sur un seul niveau : un rôle donné remplace ce rôle en entier. Partout ailleurs, la valeur donnée remplace l'ancienne (c'est ainsi qu'on retire un modèle Meta ou une voix par langue) ; `null` retire une section facultative (`{"api": null}`).
4. `essai` : l'agent de cette version répond, hors WhatsApp, dans une base d'essai à part ; avec des rôles, celui du rôle demandé (`role`, le visiteur par défaut), avec ses consignes et sans les outils du pack (ils demandent la gestion du site du client). 200 essais par agent et par jour au plus. Rien ne part au numéro du client. Chaque version et chaque conversation d'essai est une personne neuve.
5. `activer` : la porte inscrit la configuration dans l'annuaire, puis le conteneur du client redémarre dès qu'il a fini ses tours en cours, et relit la configuration. La version devient publiée, donc figée, et en service. Un brouillon jamais essayé est refusé (MEGGA peut forcer). Une version d'une autre zone que celle en service est refusée : changer de zone, c'est déménager le client. Hors Cloudflare (chez le client, zone suisse), un ordre signé part à l'installation à la place de l'annuaire (voir « Les installations hors Cloudflare »).
6. Revenir en arrière : `activer` une version publiée plus ancienne.

Si la mise en service s'interrompt après la porte, l'atelier remet l'annuaire sur la version d'avant. Si la porte ne répond pas (état incertain), la liste des clients signale un `ecart` entre la version que sert l'annuaire et celle de l'atelier : il suffit de relancer la mise en service.

## Les routes

Toutes sous `/atelier`, jeton en `Authorization: Bearer …`.

| Route | Rôle | Effet |
|---|---|---|
| `GET /catalogue` | tous | métiers, outils, zones, modèles, réglages du client |
| `GET /gabarits` | tous | les modèles par métier et leurs réglages |
| `GET /clients` | tous | les clients et leur état (annuaire, conteneur) ; un client ne voit que le sien |
| `POST /clients` | MEGGA | `{config}`, ou `{gabarit, client: {id, entreprise, zone, numero_id?, langue?, fuseau?}, nom_agent}` : un nouveau client (sans numéro : seulement par API) ; `parrain?`, `pays?` et `fiche?` en plus, la fiche et le pays vérifiés avant la création |
| `GET /clients/{id}` | tous | le client, sa version en service, sa configuration, son pays, sa fiche et son logo (`{type, octets, version}` ou null) |
| `PATCH /clients/{id}/fiche` | MEGGA | les champs donnés de la fiche de l'entreprise ; `null` ou `""` vide un champ |
| `GET /clients/{id}/logo` | tous | le logo lui-même, avec son type, `nosniff` et une politique qui n'autorise rien |
| `PUT /clients/{id}/logo` | MEGGA | `{type, donnees}` : un logo PNG, JPEG ou WebP en base64, 512 Ko au plus |
| `DELETE /clients/{id}/logo` | MEGGA | supprime le logo |
| `GET /clients/{id}/versions` | tous | l'historique |
| `GET /clients/{id}/versions/{v}` | tous | une version |
| `POST /clients/{id}/valider` | tous | `{base?, changements}` : la configuration résultante, sans rien garder |
| `POST /clients/{id}/versions` | tous | `{base?, changements}` : un brouillon |
| `POST /clients/{id}/gabarit` | tous | `{gabarit, nom_agent?, base?}` : un brouillon d'après un modèle par métier |
| `POST /clients/{id}/versions/{v}/essai` | tous | `{message, conversation?}` : la réponse de l'agent |
| `POST /clients/{id}/versions/{v}/activer` | tous | `{forcer?, elargir?}` : mise en service ou retour. Une version qui donne à un rôle, à l'agent sans rôles ou aux personnes par API un connecteur de plus que celle en service est refusée à MEGGA (`409`, la liste dans `details`), même avec `forcer`, sauf `elargir: true` ; un connecteur neuf pour le client compte aussi, sauf s'il ne va qu'au gestionnaire. Une version en service que l'atelier ne lit plus compte comme un agent sans connecteur. Les deux sont réservés à MEGGA. Un client dont l'agent a des rôles reçoit un `403` quand la version donne un connecteur de plus à ses partenaires, à ses visiteurs ou aux personnes par API |
| `POST /clients/{id}/reprise` | MEGGA | `{gere_par_megga}` : reprendre ou rendre la main |
| `POST /clients/{id}/jetons` | MEGGA | un jeton pour le client |
| `DELETE /clients/{id}/jetons` | MEGGA | retire ses jetons |
| `GET /clients/{id}/cles` | tous | les clés des logiciels du client (entrée par API), sans empreinte |
| `POST /clients/{id}/cles` | tous | `{logiciel, par_minute?}` : une clé, montrée une fois ; le client : 5 clés en service et 30 par minute au plus, MEGGA jusqu'à 600 ; une fois l'agent en service |
| `DELETE /clients/{id}/cles/{cle}` | tous | retire une clé, tout de suite ; `retiree: false` si aucune clé en service ne porte cet identifiant |
| `GET /clients/{id}/composio/comptes` | tous | les comptes que le client a connectés dans Composio (boîte d'outils, état), sans jeton (`docs/composio.md`) |
| `POST /clients/{id}/composio/lien` | MEGGA | `{auth_config, retour?}` : le lien de Composio où le client connecte lui-même un de ses comptes |
| `GET /clients/{id}/accueil` | tous | ce que l'agent d'accueil a noté (notes, modèle, prénom, dernier brouillon) et la présentation qu'il en tire |
| `POST /clients/{id}/accueil` | tous | un tour de conversation avec l'agent d'accueil, en AG-UI (`RunAgentInput`) : la réponse au fil de l'eau |

Côté porte (jeton `ADMIN_TOKEN`) : `PUT /admin/clients/{id}/config` (appelée par l'atelier), `POST /admin/clients/{id}/enveloppe` (`{vide}` : l'agent cesse de répondre aux visiteurs, ou reprend), `GET|POST /admin/clients/{id}/cles` et `DELETE /admin/clients/{id}/cles/{cle}` (transmises au conteneur du client), `GET /admin/clients` (ou `?id=` pour un seul), `PUT /admin/atelier/secrets` (sa base, et sa clé de pilotage), `PUT /admin/atelier/relais` et `POST /admin/atelier/relais/essai` (le relais des alertes de sa base : `docs/base-cloudflare/phase-5.md`, 5.12). Le conteneur d'un client a une route interne `/interne/vider`, que la porte appelle avant de l'arrêter.

## L'agent d'accueil des entreprises (lot E1)

Le client ne remplit plus d'écrans : il raconte son entreprise à l'agent d'accueil (`atelier/accueil.py`), qui écrit l'agent du client (décision de Julien du 21.11.2026, `docs/clone-agent/11-espace-client.md`). L'agent d'accueil :

- note ce que le client dit, par sujet : l'activité, les horaires, les services, les demandes fréquentes, les règles, le ton ;
- cherche le modèle qui colle parmi les 285, propose le généraliste à chaque fois, et ne le choisit qu'avec l'accord du client ;
- prend le prénom de l'agent ;
- prépare un brouillon : le modèle (mêmes règles que `POST /gabarit`), le prénom, le ton, et la **présentation** de l'entreprise (`Config.presentation`, 2000 caractères au plus), que l'agent du client relit après ses consignes. Le client l'essaie et le met en service comme tout brouillon.

Il n'écrit rien d'autre : ni les consignes de MEGGA, ni le numéro, ni les modèles de langue. La présentation est aussi un réglage simple du client (`CHAMPS_CLIENT`). Ses notes sont gardées dans l'atelier (`megga_reglages`), sans conversation ; la conversation est une session d'Agno, dont le fil est toujours préfixé par l'identifiant du client. 200 messages par jour et par client au plus. Le modèle : Claude Sonnet 5.5.

De la console, seul le texte du dernier message passe (4000 caractères au plus) : ni image, ni document, ni adresse, ni outils, contexte ou état. Une erreur technique reste dans le journal de l'atelier ; le client lit « Un souci est survenu ». La présentation est relue comme des faits, avant les consignes de MEGGA, qui gardent le dernier mot. Hors Cloudflare (installations chez le client), l'accueil ne prépare rien et une version avec présentation n'est pas mise en service, tant qu'aucune image ne la sert là-bas.

## Les voix et les outils que l'accueil propose (lot E3)

MEGGA tient deux listes (`PUT /propositions`, `atelier/propositions.py`) ; l'agent d'accueil n'en sort jamais. `GET /propositions` rend aussi à MEGGA l'empreinte des deux listes : renvoyée avec le réglage (`empreinte`), elle le fait refuser (`409`) si les listes ont changé depuis cette lecture. Sans elle, le réglage remplace les deux listes.

- **Les voix** : des voix d'ElevenLabs du compte de MEGGA, avec un nom et une description (Elise seule par défaut). Le client écoute un extrait de chacune (`POST /clients/{id}/voix/{voix}/extrait`, audio/mpeg) : une phrase dite avec son prénom et son entreprise, dans sa langue, jamais un texte venu de la requête. 40 extraits par jour et par client ; gardés en mémoire.
- **Les outils** : un service où le client branche lui-même son compte (une configuration d'authentification de Composio de MEGGA, `ac_...`, et sa boîte d'outils), et les outils de Composio que son agent reçoit alors. Aucun par défaut. Le lien de branchement (`POST /clients/{id}/outils/{outil}/lien`) ne vaut que pour un outil de la liste ; `GET /clients/{id}/outils` dit lesquels sont déjà branchés. `DELETE /clients/{id}/outils/{outil}/compte` débranche (29.12.2026) : les comptes du client dans cette boîte d'outils sont supprimés chez Composio, après avoir vérifié que le filtre par client s'applique (sinon rien n'est supprimé, `502`), et l'agent ne peut plus s'en servir dès l'appel suivant, sans nouvelle version. Deux outils de la même boîte se débranchent ensemble. L'autorisation chez le service n'est pas révoquée : chez Google, la révoquer couperait aussi les autres applications connectées par le même éditeur ; l'écran dit au client où la retirer. Sans approbations (lot 9.1), MEGGA n'y met que des outils qu'on peut laisser faire à l'agent sans relecture.

L'agent d'accueil propose les voix après le prénom, puis les outils qui collent à ce que demandent les clients ; il appelle ses outils un par un (Claude n'en demande qu'un par réponse). Le brouillon reçoit la voix choisie, et les outils de Composio des seuls comptes déjà branchés, ajoutés à ceux que MEGGA avait donnés ; les autres restent « à brancher ». Ce que l'accueil a ajouté est écrit dans les notes de la version (`accueil`), avec elle, et suit une version faite ailleurs qui garde ces outils : un outil que MEGGA retire de l'offre, ou que le client retire (`retirer_outil`), part au brouillon suivant, même si MEGGA l'avait gardé dans Réglages, et ceux de MEGGA restent. Un client qui perd ainsi un outil met lui-même la version en service. Si Composio ne répond pas ou n'est pas réglé, la préparation est refusée plutôt que de retirer à l'agent des outils qu'il a.

La voix qu'un client règle lui-même est une de l'offre, celle des modèles (Elise), aucune, ou celle qu'il a déjà. `POST /versions` refuse une autre voix au brouillon, qui accepte aussi la voix de sa base. À la mise en service, « celle qu'il a déjà » est seulement celle de la version en service (sinon de la création) : une version dérivée d'un brouillon de MEGGA, ou un retour à une version d'avant dont la voix de MEGGA n'est plus en service, passe donc par MEGGA. L'accueil ne propose que les voix de l'offre, et un choix ne vaut que pour la préparation qui le suit. Un modèle appliqué, ou une préparation de l'accueil sans nouveau choix, ne change pas la voix, pour MEGGA comme pour le client : celle de la base ; pour un client, si sa mise en service la refuserait, celle en service (sinon de la création).

Un client repris en main par MEGGA le sait d'avance (`mise_en_service` : `megga`). Les outils de l'offre ne comptent pas comme un réglage de MEGGA : un client qui en prend un met lui-même son agent en service, même déjà en service. Si l'agent a des rôles et que l'outil va à ses partenaires, à ses visiteurs ou aux personnes par API, la mise en service passe par MEGGA. Ses autres réglages de MEGGA sont comparés à la version en service, sinon, à la première mise en service, à celle de la création : un brouillon de MEGGA ne passe pas par une version que le client en dérive. L'accueil dit d'avance qui mettra la version en service (`mise_en_service` : `client` ou `megga`).

Le lien de branchement ramène seulement sur une page de MEGGA (`https://…megga.ai/…`). Un extrait déjà dit se rejoue sans compter ni rappeler ElevenLabs, jamais gardé par le navigateur (le prénom peut changer). Une panne d'un outil de l'accueil reste dans le journal de l'atelier ; le client lit une phrase simple. La porte refuse à l'atelier un envoi de plus de 10 Mo, ou sans longueur annoncée, avant de le réveiller. L'atelier reçoit la clé d'ElevenLabs de la porte (`SECRETS_ATELIER`).

## L'entrée par API (lot 6.6)

Un logiciel du client parle à son agent sans WhatsApp, à l'adresse `https://api.megga.ai/api/<client>/messages` (`docs/api.md`, pour le développeur). Les clés se créent ici pour un client servi par la porte : l'atelier tire la clé, la rend une seule fois, et n'en envoie que l'empreinte (SHA-256) au conteneur du client, par la porte. L'empreinte est gardée dans la base du client (`megga_cles_api`), jamais dans l'atelier : une clé se vérifie là où elle sert, se retire sans redémarrage, et suit le client s'il déménage. Hors Cloudflare, l'atelier refuse (`409`) : les clés se créent sur l'installation (`python -m noyau.cles`), rien n'entrant chez le client.

Le débit d'une clé protège la facture des modèles : un client crée lui-même jusqu'à 5 clés en service, à 30 messages par minute au plus ; au-delà, MEGGA les règle (jusqu'à 600). Une clé se crée une fois une version de l'agent en service, sa base existant alors. Lister, créer ou retirer une clé réveille le conteneur du client : l'atelier attend jusqu'à 90 secondes, et la console 100 (10 pour la liste vue par l'équipe : si l'agent dormait, recharger la page). Les créations d'un même client se font une à la fois.

Un client peut n'avoir que cette entrée : sa configuration n'a alors pas de `whatsapp`, et l'annuaire pas de numéro. Les rappels WhatsApp qui attendaient encore sont alors annulés (notés `rappel_echec`, « sans WhatsApp ») ; un rappel en échec pour une autre raison est retenté 5 minutes plus tard, plus en boucle. Hors Cloudflare, une telle version n'est pas envoyée à une installation dont l'agent sert une image d'avant ce lot (nos tables en version 1, d'après son dernier relevé) : elle exigerait un numéro.

## Le suivi

Ce que la console montrera de chaque agent. Rien n'est copié hors du client : l'atelier demande à la porte, qui demande au conteneur du client, qui lit sa propre base. Un conteneur dort après 15 minutes sans conversation (06.12.2026), sauf celui d'un client nommé dans `CLIENTS_TOUJOURS_EVEILLES`, un secret de la porte (18.12.2026) ; éveillé, l'alarme de la porte passe toutes les 4 minutes et le relance s'il s'est arrêté ; la porte garde une lecture récente en mémoire, jamais rangée (5 minutes pour l'activité et les alertes, 1 minute pour les conversations).

| Route | Rôle | Effet |
|---|---|---|
| `GET /clients/{id}/suivi?jours=7` | tous | état (version en service, annuaire, conteneur), activité de la période : tours (dont `tours_api`, venus d'un logiciel), tours en échec, recours au secours, personnes, jetons par modèle, voix et vocaux, rappels en attente, refus de débit par API (`api_debit` du journal), `delais` (temps moyen jusqu'aux coches bleues et jusqu'à la réponse, en secondes depuis l'envoi du message, et le nombre de réponses lentes : plus de 30 s pour lire, 120 s pour répondre, notées `reponse_lente` aux alertes) ; **coûts pour MEGGA seulement** |
| `GET /clients/{id}/conversations` | client | les personnes qui ont écrit, la plus récente d'abord |
| `GET /clients/{id}/conversations/{personne}` | client | (un numéro, ou `api:<logiciel>:<identifiant>`) ses derniers messages, tels qu'elle les a vécus : reçus (texte, vocal transcrit) et envoyés (réponses, vocaux, rappels, messages du noyau), clés et jetons masqués |
| `GET /clients/{id}/alertes?jours=7` | tous | tours, envois, vocaux, voix ou rappels en échec ; envois refusés après coup par Meta (`envoi_refuse`, son code d'erreur) ; messages reçus trop tard pour une réponse (`message_ancien`) ; pannes du conteneur, avec l'heure où elles ont été résolues ; écart avec l'annuaire ; porte ou conteneur injoignable |
| `GET /tarifs`, `PUT /tarifs` | MEGGA | les tarifs : par million de jetons et par modèle (entrée, sortie, cache), la voix pour 1000 caractères, l'écoute par vocal |

D'où viennent les chiffres :
- les tours, les modèles (secours compris) et leurs jetons : les tours d'Agno, dans la base du client ; les jetons d'entrée sont comptés hors cache, quel que soit le fournisseur ;
- les échecs et la voix : un petit journal du noyau (`megga_journal`), sans texte ni numéro, seule source des échecs ;
- les conversations : le fil du noyau (`megga_fil`), écrit en arrière-plan comme le journal, sans jamais retarder une réponse ; celles d'avant le fil se rebâtissent des tours d'Agno ;
- les pannes d'un conteneur (démarrage, transmission, rappels) : gardées par son objet à la porte (au-delà de dix, seuls partent les levées et les doublons d'un même genre ; trente au plus : `docs/base-cloudflare/phase-5.md`, 5.12), marquées résolues quand il répond de nouveau. Une alarme en échec se repose elle-même (1, 2, 5, 10, puis 15 minutes) au lieu de s'arrêter ; un webhook que le conteneur n'a pas reçu est gardé par son objet (un jour, 200 au plus) et rejoué quand il répond, lu alors jusqu'à 24 heures après son envoi. Les simples accusés de Meta (envoyé, remis, lu) ne réveillent plus le conteneur.

**Le plafond du jour** : un visiteur, un partenaire ou une personne venue par API a au plus 100 tours de modèle par jour, et tous ensemble 2 000 par client (`noyau/garde.py`, `Plafond`). Quand l'agent a aussi WhatsApp, les logiciels ensemble en ont au plus 1 000 ; `api.par_jour`, dans la configuration, en règle un autre, avec ou sans WhatsApp, sous Cloudflare seulement. Une clé a le sien si on le lui donne (`par_jour`, de 1 à 10 000). Les logiciels ensemble ont aussi un budget de 10 millions de jetons par jour, avec ou sans WhatsApp, relu dans les tours d'Agno : l'entrée hors cache, les écritures du cache et la sortie. `api.jetons_jour` (de 10 000 à un milliard) en règle un autre, sous Cloudflare seulement. Au-delà, une phrase polie, une fois, puis plus rien jusqu'au lendemain (429 par API), et l'alerte `plafond`. Les comptes de tours sont gardés dans la base du client (`megga_etats`) : l'agent les reprend à son réveil, et ils repartent à minuit (UTC). Les gestionnaires ne sont jamais arrêtés. Un tour appelle 25 outils au plus. Dans la même section, `api.connecteurs` ouvre des connecteurs aux personnes venues par API (`docs/composio.md`).

**Le relevé chiffré** (20.11.2026) : la console de MEGGA suit tous les clients d'un coup, sans réveiller aucun conteneur et sans jamais voir une conversation.

| Route | Rôle | Effet |
|---|---|---|
| `GET /releves?jours=7` | MEGGA | chaque agent, jour par jour (UTC) : tours, tours par API, échecs, secours, personnes, jetons par modèle, totaux du journal, délais (moyenne, médiane et cas lent, 95 % des cas en dessous), outils (appels, échecs, durée totale) ; son coût de chaque jour, l'écart de version, son état au dernier relevé et `silencieux` (actif, sans relevé depuis 40 minutes) ; 92 jours au plus |

D'où il vient :
- les temps de réponse : la médiane et le cas lent se calculent des délais notés un à un au journal (`delai_lecture`, `delai_reponse`) ; les outils, des appels rangés par Agno dans chaque tour (`run_data.tools`), dont ne sortent que le nom, l'échec et la durée, jamais les arguments ni le résultat ; un nom d'outil non permis garde ses chiffres sous `autre` ;
- le conteneur le calcule (`GET /interne/releve`, `noyau/suivi.py`, `releve`) : aujourd'hui et hier, d'après les tours d'Agno et le journal, plus les jours manqués depuis le dernier relevé rangé (deux semaines au plus ; le premier relevé reprend deux semaines d'historique) ; aucun texte, nom ni numéro, ni le détail technique du journal ;
- à son alarme, au plus tous les quarts d'heure, l'objet du client à la porte le lit, le reconstruit champ par champ (`porte/src/releves.js`, `nettoyer` : seulement des nombres et des noms de modèle, de fournisseur, de genre ou de version permis ; un modèle au nom non permis garde ses jetons sous `inconnu`, que les coûts signalent sans tarif) et le range dans l'annuaire (tables `releves` et `etats`, migration `0004`), avec l'état du conteneur (démarré, genre et heure des pannes, sans leur message) ; 400 jours gardés ;
- l'atelier les lit tous (`GET /admin/releves?jours=&apres=` de la porte, par pages de 50 clients) et ajoute ce que lui seul sait : l'entreprise, la version en service, les coûts aux tarifs de MEGGA.

Un relevé en échec n'arrête pas les rappels et se retente au quart d'heure suivant. Il est gardé à part (`releve_echec` : depuis quand, combien d'essais, le dernier message technique), dans l'état que rend `GET /admin/clients`, jamais parmi les pannes du conteneur : il ne les chasse pas et ne se croit pas réparé quand le conteneur répond. Les installations hors Cloudflare n'y sont pas encore : leur suivi vient toujours de leur pilote.

Les conversations d'un client ne se lisent que par lui : MEGGA suit la santé et les chiffres de chaque agent, jamais ce qui se dit (décision de Julien, 20.11.2026, qui remplace celle du 15.11.2026). Avec le jeton de MEGGA, l'atelier refuse (`403`) avant toute lecture.

Chaque jour du relevé rassemblé porte son coût (`cout`) et son détail poste par poste (`postes` : chaque modèle, la voix, l'écoute), pour l'écran Analyses de la console.

**Le journal du moteur** (06.12.2026) : l'onglet Moteur du journal de la console, tous les clients à la fois, sans réveiller aucun conteneur (`atelier/moteur.py`).

| Route | Rôle | Effet |
|---|---|---|
| `GET /moteur` | MEGGA | les événements du moteur, le plus récent d'abord, par pages de 50 (100 pages au plus) : `{lignes, page, pages, total, par_page, jours, incomplet}` |

Paramètres, tous facultatifs : `page` ; `resultats` (`ok`, `refuse`, `expire`, séparés par des virgules) ; `genres` (`installations`, `base`, `envois`) ; `depuis` et `jusqua`, des jours de Zurich `AAAA-MM-JJ` inclus ; `clients` (les entreprises choisies, `:atelier` pour la base de l'atelier ; vide, aucune) ; `perimetre` et `membre`, pour un membre limité à une liste : les événements de ses clients et ses propres gestes, comme l'onglet Équipe. Un paramètre mal formé est refusé (`400`).

Chaque ligne : `id`, `quand` (ISO 8601, UTC), `client`, `genre`, `action`, `resultat`, `raison`, `qui` (l'identifiant du membre ; `null` pour le moteur, un script ou une ligne d'avant), `detail` (des champs séparés ; `null` pour une ligne d'avant, qui garde sa phrase dans `texte`), `numero` et `ordre` (la vie d'un ordre de pilotage : genre, version, image, déposé quand et par qui, remis, son dernier état). `jours` : le nombre d'événements de chaque jour de Zurich de la page, sur toute la sélection. `incomplet` : les genres que la porte n'a pas pu donner.

D'où il vient :
- `installations` : le journal du pilotage (`megga_pilotage`, base de l'atelier), complété le 06.12.2026 de `qui` et `donnees` (sans migration destructive : les colonnes s'ajoutent, les lignes d'avant restent lisibles) ; refusé et en échec comptent pour Refusé, expiré pour Expiré ;
- `base` : chaque geste sur la base d'une cellule (gel, dégel, restauration, migration, effacement, export, à la demande ou automatique), que l'objet du client écrit dans le journal central de la porte (`porte/src/journal.js`, table `journal`, migration `0006`), avec le membre que l'appelant donne : la porte note `X-Megga-Qui` s'il est envoyé, et les scripts doivent l'envoyer ; 90 jours gardés ;
- `envois` : les envois refusés par Meta, que le relevé du conteneur porte (`envois_refuses` : la clé de l'entrée, l'heure, le code et le titre de Meta, séparés) et que la porte range au même journal central, une seule fois chacun.

Les coûts reposent sur les prix d'achat de MEGGA : ils ne se montrent qu'à MEGGA, et un modèle sans tarif est signalé (`sans_tarif`) plutôt que compté à zéro sans le dire.

**Les alertes envoyées** (20.11.2026) : une règle se règle en trois temps, comme chez Langfuse, la mesure, les seuils, l'envoi. Toutes les 5 minutes, le déclencheur de la porte (`triggers.crons`) demande à l'atelier d'évaluer chaque règle sur chaque client actif, d'après le relevé chiffré : aucun conteneur réveillé, aucune conversation lue.

| Route | Rôle | Effet |
|---|---|---|
| `GET /alertes` | MEGGA | les mesures, les règles (les proposées tant qu'aucune n'est enregistrée), les destinations, adresse d'un webhook masquée, et l'état de chaque règle pour chaque client |
| `PUT /alertes/regles` | MEGGA | remplace toutes les règles (20 au plus) |
| `POST /alertes/destinations` | MEGGA | `{id, genre, adresse}` : `courriel`, `slack` (webhook entrant) ou `web` (https, nom d'hôte public) ; la clé de signature d'une adresse web est montrée une fois |
| `DELETE /alertes/destinations/{id}` | MEGGA | refusé (`409`) tant qu'une règle l'utilise |
| `POST /alertes/destinations/{id}/essai` | MEGGA | un message d'essai |
| `POST /alertes/evaluer` | MEGGA | évalue et envoie ; appelée par la porte |

Une règle : une mesure (`silencieux`, `pannes_en_cours`, `ecart`, `taux_echec` en %, `secours`, `tours`, `cout`, `reponses_lentes`, `reponse_p95` (le pire jour de la fenêtre, en secondes), `outils_en_echec`, `plafond`, `envois_en_echec`, `fil_echec`, `credit_epuise`, et deux signaux de sécurité, `secrets_masques` et `debit_depasse`), une comparaison, un seuil d'alerte et un d'avertissement facultatif, une fenêtre de 1 à 7 jours (1 : le jour en cours, UTC), le traitement de l'absence de données (compter bon, garder l'état d'avant, ou le signaler), les clients visés (tous par défaut), les destinations, un rappel en heures, une pause. L'état de chaque règle pour chaque client est rangé (`megga_alertes_etats`) ; un message part au changement d'état, puis en rappel, jamais en pause. Un envoi en échec est repris aux trois évaluations suivantes.

Un message ne porte que le nom de la règle, celui de l'entreprise, la valeur et le seuil. Le courriel part par la porte (`POST /admin/courriel`, Cloudflare Email Service, expéditeur `COURRIEL_DE`, sur un sous-domaine à ouvrir à Email Sending) ; Slack et les adresses web, par l'atelier. Le corps d'une adresse web est signé : `x-megga-signature` vaut `sha256=` suivi du HMAC de `<x-megga-horodatage>.<corps>` avec sa clé.

**Le pays de chaque client** (20.11.2026), pour la carte du monde de la console : `PUT /clients/{id}/pays` (MEGGA) `{pays: "CH"}` ou `{pays: null}`, un code ISO à deux lettres. C'est un réglage de l'atelier (`megga_reglages`, clé `pays`), pas de la configuration : le changer ne crée aucune version et ne touche aucun conteneur. `GET /clients` et `GET /clients/{id}` le portent.

**La fiche de chaque entreprise et son logo** (06.12.2026), pour la page Identité de la console (`atelier/fiche.py`) : `numero_entreprise`, `tva`, `responsable_nom`, `responsable_email`, `responsable_telephone`, `site`, `adresse`, `code_postal`, `ville`, `devise` (07.12.2026, `CHF`, `EUR` ou `USD`). Hors de la configuration comme le pays : la changer ne crée aucune version. Deux tables à elle, `megga_entreprises_fiches` (une ligne par client, chaque champ borné, une révision qui refuse d'écraser une écriture faite au même instant : 409 après cinq essais) et `megga_entreprises_logos` (l'image à part, que `GET /clients/{id}` ne charge jamais). Les refus sont rendus champ par champ (422, `details`). Le site : `http` ou `https` seulement, sans identifiants dans l'adresse. Le logo est reconnu à ses premiers octets, jamais au seul type annoncé ; le SVG est refusé (il peut porter du script).

**La devise de chaque entreprise** (07.12.2026, `atelier/devises.py`) : ses factures, ses recharges et ses avoirs restent dans cette devise. La devise effective est celle de la fiche ; sinon celle du catalogue d'avant, si elle se vend ; sinon celle que le pays propose (CHF pour la Suisse et le Liechtenstein, EUR pour la zone euro, USD pour les États-Unis, CHF ailleurs). `GET /clients` et `GET /clients/{id}` la portent (`devise`). Dès que l'entreprise a un abonnement ou une facture payée, sa devise effective ne change plus : `PATCH /clients/{id}/fiche` refuse tout changement (`409`) ; écrire la devise effective telle quelle reste permis. Pour que ni le pays ni le catalogue ne la changent par ricochet, la devise du moment s'écrit dans la fiche dès que l'entreprise paie : à son abonnement (`PUT /clients/{id}/abonnement`), à son lien de paiement, à un changement de pays, et pour chaque payeur sans devise dans sa fiche avant que `PUT /forfaits` change celle du catalogue.

Ce que porte la configuration (entreprise, zone, `whatsapp.numero_id`, langue, fuseau, prénom de l'agent) se change par une version (`POST /clients/{id}/versions {changements}`, puis `activer`) ; la zone ne change plus une fois une version en service (409 : c'est un déménagement), l'identifiant jamais (400). Le modèle par métier n'est pas gardé comme tel : il se réapplique par `POST /clients/{id}/gabarit`.

**Les forfaits et les clients payants** (20.11.2026, décisions de Julien) : l'unité vendue est la conversation (une personne servie sur une journée UTC, les « personnes » du relevé), l'enveloppe vide se recharge seule sous un seuil, Stripe tiendra les paiements, le prix vise trois fois notre coût (`multiplicateur`, un repère, pas un prix). Routes MEGGA (`atelier/routes_forfaits.py`) :

| Route | Effet |
|---|---|
| `GET /forfaits`, `PUT /forfaits` | le catalogue : devise, multiplicateur, forfaits (prix mensuel, `prix_devises` : un prix saisi pour chaque devise, jamais converti, conversations par mois, remise annuelle en %, paquet de recharge et son `prix_devises`) ; un forfait encore pris ne se retire pas (`409`) |
| `GET /abonnements` | chaque client abonné et son mois en cours : enveloppe (forfait plus recharges du mois), conversations, reste, proche de l'enveloppe vide (sous son seuil, sinon sous 10 %), sa devise, son revenu (dans sa devise, et `revenu_par_devise`), ses recharges (`prix` dans sa devise, `prix_par_devise`), `prix_manquant` sans prix dans sa devise, coût, marge ; puis les totaux, le revenu par devise |
| `PUT /clients/{id}/abonnement` | forfait, rythme (`mensuel`, `annuel`), statut (`essai`, `actif`, `retard`, `parti`), début (`AAAA-MM-JJ`), seuil de recharge |
| `DELETE /clients/{id}/abonnement` | retire un abonnement saisi par erreur ; `409` dès que Stripe a facturé l'entreprise |
| `POST /clients/{id}/recharges` | `{conversations, prix}` une recharge achetée hors Stripe |
| `GET /clients/{id}/offres` (le client aussi) | les forfaits qu'il peut demander, dans sa devise, au mois et à l'année ; son forfait en cours, sa demande en attente. Ni `multiplicateur`, ni coût. Vide sous contrat ; un forfait sans prix dans sa devise n'y est pas |
| `PUT /clients/{id}/demande-forfait` (le client aussi) | `{forfait, rythme}` : le forfait qu'il demande. Une demande à la fois, une autre la remplace. Rien d'autre ne change |
| `DELETE /clients/{id}/demande-forfait` (le client aussi) | la retire, ou l'écarte |

**Demander un forfait** (29.12.2026, choix fait sur délégation de Thomas, à relire par Julien) : l'entreprise voit dans son espace les forfaits que MEGGA a cochés (« Visible des entreprises », dans Argent, Forfaits ; aucun par défaut, pour qu'un ancien tarif ou un forfait taillé pour une entreprise ne se montre jamais aux autres), sur la page Abonnement, et en demande un. C'est une demande, pas un achat : MEGGA répond, règle l'abonnement et s'occupe du paiement, parce qu'un changement en cours de mois touche l'enveloppe et la facture. `GET /abonnements` rend les demandes sans réponse (`demandes`) ; la console les montre dans Argent, Forfaits, et dans le dossier de l'entreprise. Régler le forfait et le rythme demandés, ou établir un contrat, y répond et l'efface. La mesure d'alerte `demande_forfait` compte les jours d'attente et prévient MEGGA, même si l'agent n'est pas encore en service, dès que la règle a une destination ; une demande remplacée par une autre n'envoie rien avant le rappel (24 h dans la règle proposée) ; une liste de règles déjà enregistrée ne reçoit pas cette règle toute seule. La table `megga_demandes_forfait` garde une ligne par entreprise. Un forfait qui n'est plus visible ne retire pas la demande : l'entreprise la voit encore et peut la retirer. **Revenir à un atelier d'avant** : retirer d'abord la règle `demande_forfait` des alertes enregistrées, qu'il refuserait toutes avec elle.

Le mois d'un abonnement court d'une date anniversaire à la suivante (le 31 tombe au dernier jour d'un mois plus court), même à l'année : un forfait annuel garde une enveloppe par mois, à son prix mensuel moins la remise. Seuls `actif` et `retard` encaissent leur forfait, à partir de leur début ; une recharge compte dans le mois où elle est achetée. Le coût total compte tous les abonnés, essais compris. Sans Stripe branché, rien ne se recharge seul : le seuil ne fait que signaler le client.

**Stripe** (21.11.2026, `atelier/stripe.py`, `atelier/routes_stripe.py`) : l'API est appelée directement, sans le SDK. Rien ne part chez Stripe que l'entreprise du client, son identifiant, le forfait et les montants.

| Route | Qui | Effet |
|---|---|---|
| `POST /clients/{id}/stripe/lien` | MEGGA | le lien de paiement de l'abonnement (Checkout) : le forfait, son prix au mois ou à l'année (le prix mensuel moins la remise, fois douze) ; le client y saisit sa carte |
| `POST /clients/{id}/stripe/portail` | MEGGA | le portail du client : sa carte, ses factures, la résiliation |
| `GET /factures?jours=31` | MEGGA | les factures payées ou refusées et les recharges ajoutées à la main, chacune dans sa devise ; une facture payée porte son règlement (la devise du compte, le montant, le taux du jour), lu une fois chez Stripe ; une facture sans règlement trouvé ne se relit qu'un jour plus tard |
| `POST /recharges/evaluer` | MEGGA | prélève une recharge pour chaque client actif sous son seuil ; la porte l'appelle toutes les 5 minutes, après les alertes |
| `POST /stripe` (hors `/atelier`) | Stripe | ses événements, signés (`STRIPE_SIGNATURE`), refusés au-delà de 5 minutes |

Le statut suit Stripe : abonnement payé (`checkout.session.completed`, `invoice.paid`), actif ; paiement refusé (`invoice.payment_failed`, `customer.subscription.updated` en `past_due`), en retard ; résilié (`customer.subscription.deleted`), parti. Une recharge est une facture du paquet de recharge du forfait, prélevée sur la carte de l'abonnement ; elle compte quand elle est payée, une seule fois par facture. Un client déjà abonné par Stripe n'a pas de second lien (`409`, il passerait deux fois à la caisse) : le portail change sa carte ou le résilie. La fin du paiement ne le rend actif que si Stripe le dit payé. Une facture de recharge n'est finalisée que par l'atelier, une fois sa ligne posée, et une recharge à zéro ne compte jamais. Garde-fous : rien sans un seuil choisi, une carte enregistrée et un client actif ; une tentative par heure et par client ; 5 tentatives au plus par mois d'abonnement ; chaque appel porte une clé d'idempotence.

**Les conversations du mois épuisées** (28.12.2026, `atelier/depassement.py`, `atelier/routes_depassement.py`) : l'entreprise choisit ce qui se passe, avant de payer par carte, et peut changer d'avis à tout moment dans son espace.

| Route | Qui | Effet |
|---|---|---|
| `GET /depassement`, `PUT /depassement` | MEGGA | `{marge, devise_couts, taux}` : la marge en % (vide au départ, saisie par MEGGA) et ce que vaut une unité de la devise des tarifs en CHF, EUR et USD ; un taux ne s'invente pas. La marge ne s'écrit pas dans ce dépôt, qui est public, et aucune réponse ni aucun texte destiné à une entreprise ne la donne |
| `DELETE /clients/{id}/depassement/{mois}` | MEGGA | un mois au relevé trop ancien, facturé à la main, quitte les mois à clore |
| `PUT /clients/{id}/depassement` | MEGGA ou le client | `{choix, plafond}` : `usage` ou `arret` ; avec `usage`, un plafond par mois, facultatif (`null` : sans plafond ; absent : inchangé) |

- **`usage`** : l'agent continue. Chaque conversation au-delà de l'enveloppe se paie au coût des modèles de Google (`gemini-*`), plus la marge. Une seule facture part après la fin du mois d'abonnement, prélevée sur la carte ou envoyée si l'entreprise paie sur facture ou a résilié.
- **`usage` avec un plafond** : le plus qu'un mois d'abonnement peut coûter en plus de l'abonnement, dans la devise de l'entreprise. Atteint, l'agent s'arrête comme avec `arret`, jusqu'au mois suivant ou jusqu'à un plafond relevé. La facture ne dépasse jamais le plafond. L'entreprise est prévenue par e-mail à 80 %, puis quand il est atteint. Un plafond abaissé arrête l'agent tout de suite s'il est déjà passé, mais ce qui est dépensé reste dû. Un changement ne vaut jamais pour un mois déjà fini. Une fois le plafond atteint, il ne se relève qu'au-dessus de ce qui est dépensé. Une entreprise qui résilie puis revient dans le même mois garde la dépense de ce mois, et son agent reste arrêté tant que le plafond l'est.
- **`arret`** : rien n'est facturé en plus. L'agent ne répond plus aux visiteurs (WhatsApp, API) jusqu'au mois suivant ; il garde leurs messages et le leur dit une fois par jour. Les gens de l'entreprise lui parlent toujours.
- **sans choix** : rien ne change pour les entreprises d'avant, recharge automatique comprise. Dès qu'un choix est fait, il remplace cette recharge.

Le choix ne se propose que si le dépassement peut se facturer : un agent en service sur un modèle de Google, un tarif pour chacun de ses modèles de Google (le petit et le secours compris), une marge réglée, un taux vers la devise de l'entreprise, un forfait qui comprend des conversations.

Un essai ne se facture ni ne s'arrête : le choix vaut dès le premier paiement, et les conversations de l'essai n'entament pas le premier mois payé. Un forfait baissé en cours de mois garde son enveloppe jusqu'à la fin du mois. Revenir à l'arrêt est toujours possible. L'entreprise reçoit un e-mail à l'épuisement, puis à 2, 3, 5 et 10 fois son forfait.

Une facture d'usage refusée par la carte, ou envoyée et échue, arrête le paiement à l'usage : l'agent garde ses conversations comprises, puis se tait jusqu'au règlement.

Le montant se calcule une fois, à la clôture du mois, sur un relevé pris au moins une heure après sa fin (ou le dernier connu après trois jours de silence). Le coût d'un jour se partage à parts égales entre ses conversations. Un mois en attente n'empêche pas le suivant ; après 92 jours, son relevé n'existe plus et il se facture à la main. L'atelier retient les rangs des conversations couvertes par le choix : aucune conversation d'avant le choix, d'un essai ou d'avant l'abonnement chez Stripe n'est facturée. Un tarif ou un taux qui manque garde le mois à clore, et `GET /abonnements` dit lequel (`depassement.attente`). Sous 0,50, rien n'est facturé. La facture porte la clé `usage-{client}-{mois}`, cherchée chez Stripe avant d'être créée.

Limites :
- seuls les jetons des tours comptés par le relevé sont refacturés. La voix, les frais de Meta et les frais de carte restent à MEGGA ;
- l'arrêt suit le relevé, pris tous les quarts d'heure : l'agent peut répondre à quelques conversations de trop, qui ne sont pas facturées ;
- le plafond suit le même relevé : ce que l'agent dit après l'avoir atteint reste à la charge de MEGGA. Un tarif ou un taux qui manque empêche de le voir atteint (`plafond_aveugle`, dit sur la page de l'entreprise) ; la facture le respecte quand même ;
- revenir à une version d'avant de l'atelier, qui ignore les plafonds et facturerait sans eux : faire d'abord reprendre chaque agent suspendu (`POST /admin/clients/{id}/enveloppe`, `{"vide": false}`), retirer les seuils de recharge des entreprises qui ont choisi, et finir les factures d'usage ouvertes. L'ancien code ne sait faire ni l'un ni l'autre, et lirait une facture d'usage payée comme un mois d'abonnement ;
- l'atelier, l'image et la porte se déploient ensemble. Avec une porte d'avant, l'arrêt échoue et se redemande à chaque passage.

**La facturation des entreprises** (25.12.2026, `atelier/routes_facturation.py`) : un forfait du catalogue peut aussi se payer sur facture, et le palier Entreprise a son propre contrat.

| Route | Qui | Effet |
|---|---|---|
| `GET /clients/{id}/contrat` | MEGGA | le contrat de l'entreprise, et s'il est en cours |
| `PUT /clients/{id}/contrat` | MEGGA | `{contrat, abonnement}`, écrits ensemble : le nom, le prix par mois, les conversations, la remise à l'année, la recharge, la mise en service, le moyen de paiement (`facture` ou `carte`), l'échéance (1 à 90 jours), le bon de commande ; la devise est celle de l'entreprise |
| `GET /clients/{id}/stripe/apercu` | MEGGA | ce que la première facture demandera (la période, la mise en service, le total) et l'adresse où elle part |
| `POST /clients/{id}/stripe/facturer` | MEGGA | ouvre l'abonnement payé sur facture, sans carte, et émet la première facture ; `{prix, mise_en_service, courriel}` de l'aperçu, `{echeance_jours}` hors contrat |
| `POST /clients/{id}/stripe/prix` | MEGGA | `{prix}` : applique le prix d'aujourd'hui à un abonnement pris avant un changement du catalogue |
| `POST /clients/{id}/stripe/resilier` | MEGGA | `{quand}` : `fin` (à la fin de la période payée) ou `maintenant` |
| `POST /clients/{id}/stripe/reprendre` | MEGGA | annule une résiliation prévue pour la fin de la période |
| `GET /clients/{id}/factures` | MEGGA ou le client | ses factures, lues chez Stripe : numéro, dates, montant, reste, état, page et PDF ; le client ne voit ni brouillon ni facture à zéro |
| `POST /clients/{id}/factures/{facture}/payee` | MEGGA | note une facture réglée hors de Stripe, par exemple un virement |

Un client sous contrat porte le forfait `sur-contrat` : l'identifiant est réservé, le catalogue ne peut pas le prendre. La mise en service se facture une seule fois : avec la première facture, ou tout de suite et à part si Stripe encaisse déjà l'entreprise. Annulée chez Stripe, elle redevient à facturer.

Un montant ne part chez Stripe que si MEGGA l'a vu. L'écran renvoie ce qu'il a montré (`?prix=`, `?mise_en_service=`, ou l'aperçu) ; l'atelier répond `409` si le montant manque ou n'est pas celui qu'il calcule. Un prix a deux décimales au plus. Un seul geste passe à la fois par client, résiliation comprise.

Stripe passe toujours en premier :
- le nouveau prix d'un abonnement encaissé part chez Stripe, puis l'atelier l'écrit. Au mois, la différence va sur la prochaine facture ; à l'année, elle se facture tout de suite ;
- un prix changé au catalogue ne change pas les abonnements déjà pris. `ecart_prix`, dans `GET /abonnements`, montre ce que Stripe encaisse ;
- un abonnement encaissé ne passe ni en `essai` ni en `parti` (`409`) : on le résilie d'abord ;
- une entreprise déjà facturée garde son dossier, même après une résiliation. Il porte ses anciens abonnements et sa mise en service : retiré puis ressaisi, il facturerait deux fois ;
- l'e-mail du responsable, l'adresse, le pays et le numéro de TVA changés dans la fiche partent aussi chez Stripe si l'entreprise est payée sur facture. La console demande alors le droit `tarifs.regler`.

Un geste coupé en route ne facture pas deux fois. L'atelier regarde ce que Stripe a déjà avant d'émettre :
- **l'ouverture.** L'abonnement ouvert facture déjà. « Faire payer sur facture » le retrouve ; jusque-là, le lien de paiement et le retrait sont refusés. S'il a été résilié dans Stripe entre-temps, sa première facture reste due : l'atelier la nomme et attend que MEGGA l'annule. Déjà payée, elle est notée avec la mise en service qu'elle comprenait, et le geste refait ouvre un abonnement neuf ;
- **la mise en service à part.** Le contrat est déjà enregistré. Tant que la mise en service n'est pas confirmée par Stripe, la page Argent de l'entreprise le dit. Enregistrer de nouveau le contrat reprend la facture émise ; à un autre montant, l'atelier nomme celle à annuler. Si l'abonnement est résilié puis rouvert, elle ne se redemande pas. Émise pour une carte, elle n'a pas été prélevée : l'atelier l'annule, et l'abonnement suivant la demande ;
- **une recharge.** L'atelier garde ce qu'il voulait facturer et le reprend au passage suivant, au même prix. Si l'abonnement a été résilié ou le seuil retiré entre-temps, rien ne s'émet, aucune carte n'est prélevée, et une facture déjà émise pour la carte est annulée ;
- **un nouveau prix.** L'atelier relit chez Stripe ce qu'il encaisse, et `ecart_prix` montre l'écart avec le contrat. Après un changement sans réponse, ou un atelier arrêté en route, il le relit pendant un jour, puis une dernière fois. Pendant ce temps, un nouveau prix se compare à ce que Stripe encaisse, relu sur le moment.

Stripe garde chaque réponse un jour au moins sous la clé d'idempotence du geste, même une erreur :
- après un refus net (`4xx`, sauf `409` et `429`), rien n'est né chez Stripe : le geste corrigé prend une autre clé ;
- après une panne (`5xx`), l'opération a pu aboutir, ou aboutira plus tard. L'atelier garde la même clé, et le geste refait retrouve d'abord ce qui existe. Si l'erreur reste, il faut attendre le lendemain, sans rien changer. Jusque-là, une ouverture à d'autres conditions et le lien de paiement sont refusés.

Le retard d'une entreprise payée sur facture se lit sur ses factures (`atelier/suivi_stripe.py`) : elle est en retard dès qu'une facture ouverte a dépassé son échéance. L'atelier les relit une fois par heure, et au passage suivant après un paiement. Un retard ne coupe rien : `retard_depuis` donne cette échéance, la mesure d'alerte `retard_paiement` prévient MEGGA, et MEGGA décide. L'alerte part même si l'agent de l'entreprise n'est pas encore en service. Résilier l'abonnement n'arrête pas l'agent non plus. Les factures impayées d'une entreprise partie se voient dans son dossier, mais ne comptent plus comme un retard.

À régler avant la première facture :
- dans Stripe, les droits de la clé restreinte : clients, produits, abonnements, factures et sessions de paiement, en écriture. Il en manque un, et le geste s'arrête en route avec le refus de Stripe ;
- dans Stripe, l'envoi des factures par e-mail et les rappels d'échéance. Sans ces réglages, une facture est émise et le client ne la reçoit pas ;
- les rappels de Stripe ne suivent que les factures d'un abonnement en cours. Pour une recharge, une mise en service à part ou une entreprise partie, MEGGA relance elle-même ;
- dans Stripe, l'IBAN de MEGGA au pied des factures. Stripe ne reçoit pas de virement en francs suisses : le virement reçu se note avec « Paiement reçu » ;
- la TVA. L'atelier n'en envoie aucune et les factures partent hors taxe. Un réglage du compte Stripe ne suffit pas : il faudra l'envoyer avec chaque abonnement et chaque facture, une fois le régime de MEGGA confirmé par le comptable ;
- dans les alertes, une destination pour `retard_paiement`. Une liste de règles déjà enregistrée ne reçoit pas cette règle toute seule.

L'atelier se déploie avant la console. Une version de l'atelier d'avant le 25.12.2026 lit `sur-contrat` comme un forfait inconnu : avant de revenir en arrière, regarder si un client est sous contrat.

Pour brancher Stripe, Julien :
1. crée le compte Stripe, puis une clé secrète restreinte (en test d'abord, `sk_test_…`) ;
2. ajoute le point d'arrivée des événements `https://megga-agents.api-963.workers.dev/stripe`, avec les événements `checkout.session.completed`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated`, `customer.subscription.deleted`, et relève son secret de signature (`whsec_…`) ;
3. pose les deux dans l'objet de l'atelier : `PUT /admin/atelier/secrets` de la porte, `{"STRIPE_CLE": "…", "STRIPE_SIGNATURE": "…"}`, avec le jeton d'administration ; l'atelier redémarre avec eux.

**Le parrainage** (27.11.2026, décisions de Thomas ; le dossier : `docs/parrainage.md` ; `atelier/parrainage.py`, `atelier/routes_parrainage.py`) : une entreprise en recommande une autre avec son code (8 caractères) ; au premier abonnement vraiment payé de la seconde (fin du paiement `paid`, ou facture payée de l'abonnement relié, jamais une recharge ni un essai à zéro), chacune reçoit des conversations, ajoutées au mois en cours comme une recharge (source `parrainage`, prix 0, une référence unique par crédit : un événement relivré ne donne rien de plus et reprend une remise arrêtée à mi-chemin). Le parrain n'est crédité que `plafond_annuel` fois (10 par défaut) par année civile (UTC) : au-delà, le parrainage passe `plafond`, le filleul reçoit tout de même les siennes. Payé par le même client Stripe que son parrain : `refuse` (`meme_client`). La fin du paiement garde l'adresse donnée à Stripe (`customer_details.email`, dans `stripe.courriel`) : les courriels du parrainage partent là, par la porte, sans jamais faire échouer le webhook.

| Route | Qui | Effet |
|---|---|---|
| `GET /clients/{id}/parrainage` | MEGGA ou le client | `{code, message, reglage, annee: {recompenses, restants}, inscrits, recompenses, suspendu, parrain: null ou {etat}, peut_saisir}` ; le code est créé à la première lecture ; `message` (prêt à envoyer) est `null` si le code est suspendu ou le parrainage fermé ; `inscrits` compte tous ceux qui se sont rattachés à son code, `recompenses` ceux qui l'ont crédité |
| `POST /clients/{id}/parrainage/code` | MEGGA ou le client | un nouveau code, l'ancien cesse de valoir ; `409` si MEGGA l'a suspendu ; rend la même vue |
| `PUT /clients/{id}/parrain` | MEGGA ou le client | `{code}` : rattache ce client ; `422` code mal formé ou le sien, `404` inconnu, changé ou suspendu, `409` déjà un parrain, déjà payé (abonnement Stripe relié ou résilié, ou statut `actif`/`retard`), parrainage fermé ; rend la même vue |
| `GET /parrainages` | MEGGA | `{reglage, totaux: {codes, inscrits, recompenses, plafond, refuses, conversations_donnees}, suspendus, parrainages: [{filleul, parrain, etat, motif, cree_le, paye_le}]}` (les plus récents d'abord) |
| `PUT /parrainage` | MEGGA | le réglage `{actif, conversations_parrain, conversations_filleul, plafond_annuel}` (les champs donnés, les autres gardés) ; `422` s'il est invalide |
| `POST /parrainages/{filleul}/refuser` | MEGGA | refuse un parrainage encore `inscrit` (`409` sinon, `404` inconnu) |
| `PUT /parrainage/codes/{client}` | MEGGA | `{suspendu}` : suspend ou rétablit le code du client ; rend `{client, code, suspendu}` |

`POST /clients` accepte aussi `parrain` (un code) : la réponse dit `parrainage: "rattache"`, ou `"ignore"` avec `parrainage_motif` ; un code qui ne vaut pas n'empêche jamais la création. Fermé (`actif: false`), le parrainage ne rattache plus personne et ne récompense rien : les parrainages restent `inscrit` et se récompensent au prochain événement de paiement une fois rouvert.

Les signaux de sécurité viennent du journal du noyau : `secret_masque` quand une réponse portait un secret (masqué avant l'envoi), `debit_depasse` quand des messages sont arrêtés par le débit. `credit_epuise` en vient aussi : un fournisseur de modèles a refusé un appel faute de crédit, noté une fois par jour (UTC) et par fournisseur (`noyau/credit.py`). Les installations hors Cloudflare n'entrent pas encore dans les alertes.

## Les soldes des fournisseurs (13.12.2026)

`GET /fournisseurs/soldes` (MEGGA seulement), pour le bloc « Soldes » de la page Santé de la console (`atelier/soldes.py`, `atelier/routes_soldes.py`). La réponse porte toujours les deux fournisseurs, Telnyx puis ElevenLabs : `{id, unite, restant, reference, remise_a_zero, releve_le}`.

| Fournisseur | Appel | `restant` | `reference` | `remise_a_zero` |
|---|---|---|---|---|
| `telnyx` (`USD`) | `GET https://api.telnyx.com/v2/balance`, `Authorization: Bearer` | `data.available_credit` (ce qu'on peut encore dépenser) ; une autre devise que `USD` : indisponible | le solde lu juste après la dernière hausse (la première lecture d'abord) : l'API ne donne pas le montant de la dernière recharge | `null` |
| `elevenlabs` (`caracteres`) | `GET https://api.elevenlabs.io/v1/user/subscription`, `xi-api-key` | `character_limit - character_count`, au moins 0 | `character_limit` | le jour UTC (`YYYY-MM-DD`) de `next_character_count_reset_unix`, `null` s'il manque |

`restant` à `null` : le solde est indisponible (clé absente, fournisseur muet ou qui refuse, réponse illisible), avec `reference`, `remise_a_zero` et `releve_le` à `null` aussi. Jamais un nombre inventé, jamais une erreur de l'atelier à cause d'un fournisseur, et l'un muet n'arrête pas l'autre. `releve_le` est l'heure de la lecture, en UTC.

4 secondes au plus par fournisseur, les deux appelés en même temps. Une lecture reste en mémoire 5 minutes (un échec, 30 secondes). La référence de Telnyx est gardée dans les réglages de l'atelier (`megga_reglages`, clé `soldes.telnyx`) : à chaque lecture, un solde plus haut que la lecture d'avant d'au moins un dollar est une recharge et devient la référence, sinon elle ne bouge pas (un remboursement de quelques centimes n'y change rien). Une recharge qui laisse le solde au-dessous de la lecture d'avant, entre deux lectures, ne se voit pas. Les clés sont `TELNYX_API_KEY` et `ELEVENLABS_API_KEY`, posées par la porte à l'atelier seulement (`SECRETS_ATELIER`) : `TELNYX_API_KEY` ne va jamais au conteneur d'un client. Pour poser seulement cette clé : `cd porte && npx wrangler secret put TELNYX_API_KEY`, puis redémarrer l'atelier (il ne lit son environnement qu'au démarrage). Ne pas relancer `scripts/secrets_worker.sh` pour cela : il tire de nouveaux `ADMIN_TOKEN` et `META_VERIFY_TOKEN`. Une clé ne sort jamais, ni dans une réponse ni dans le journal.

## Les installations hors Cloudflare (lot 6.3)

Chez le client (puis en zone suisse), aucun accès entrant : le pilote de l'installation appelle la porte chaque minute (`POST /pilotage/releve`), qui transmet à l'atelier sans réveiller personne si la requête n'est pas signée et récente. L'atelier vérifie la signature avec la clé publique enregistrée pour ce client, refuse une requête rejouée, garde le dernier relevé, et répond avec les ordres qui attendent. La signature couvre aussi l'installation que la requête dit être, et une clé ne sert qu'une installation. Un relevé est contrôlé avant d'être gardé (nombres finis, forme de l'état et du suivi) ; la porte refuse un corps sans longueur annoncée ou de plus de 256 Kio. Le pilote : `pilote/` ; le protocole : `noyau/pilotage.py` ; le guide côté client : `docs/installation-client.md`.

| Route | Rôle | Effet |
|---|---|---|
| `GET /installations` | MEGGA | les installations, leur dernier relevé (silencieuse au-delà de 5 minutes), leur réglage de pilotage, l'écart ; `cle_pilotage` : l'atelier peut signer |
| `GET /clients/{id}/installation` | tous | l'installation, ses 20 derniers ordres et le journal du pilotage |
| `PUT /clients/{id}/installation` | MEGGA | `{cle_publique}` : la mise en service, avec la clé que l'installation a remise (`python -m pilote cle`) |
| `DELETE /clients/{id}/installation` | MEGGA | révoque sa clé : plus aucun relevé accepté |
| `POST /clients/{id}/installation/image` | MEGGA | `{version, image}` : une version d'image (par son empreinte) ; le pilote la vérifie et l'installe si le client l'a permis (`MISES_A_JOUR`), sinon elle est proposée |

**Les ordres** : signés par la clé de pilotage de l'atelier (`PILOTAGE_CLE`, distincte de celle des licences), vérifiés par l'installation avec la clé publique de l'image (`noyau/pilotage.pub`). Une semaine pour aboutir, quel que soit le mode de l'installation. Ils partent seulement si le client a choisi `PILOTAGE=complet`. Une configuration part sans les réglages laissés à leur valeur par défaut : une installation restée sur l'image précédente l'accepte encore quand un réglage facultatif s'ajoute (règle qui va avec : ne jamais changer une valeur par défaut sans changer `VERSION` de la configuration).
- `activer` d'une version hors Cloudflare : la version est mise en service dans l'atelier, puis un ordre part. Un ordre du même genre qui n'était pas encore parti est remplacé. Renvoyer la version en service est permis tant que l'installation ne la sert pas (ordre refusé, en échec ou expiré).
- Leurs états : `en_attente`, `remis`, puis ce qu'en dit l'installation : `attente_accord`, `a_appliquer`, `applique`, `propose` (une image que le client installe à la main), `refuse`, `echec`, `remplace`, `retire` (le client est revenu à son fichier), `expire`.
- Une image (`MISES_A_JOUR=oui` chez le client, `mises_a_jour` dans l'installation) : `a_appliquer` avance sans changer d'état, et chaque étape arrive au journal (signature vérifiée, base sauvegardée et image remplacée) ; puis `applique` quand l'agent répond sur la nouvelle version, ou `echec` avec retour à l'image d'avant. Le détail : `docs/installation-client.md`, « Les mises à jour de l'image ». MEGGA ne propose jamais une version qui saute une migration (deux versions soutenues).
- L'écart : l'installation ne sert pas la version en service dans l'atelier, d'après son dernier relevé ; inconnu si l'agent n'a pas répondu à ce relevé (renvoyer la version attend alors le relevé suivant).

**Le suivi** d'une installation vient de son dernier relevé, calculé chez elle toutes les 5 minutes : `jours` vaut 1, 7 ou 30, et la réponse dit quand il a été calculé. Les coûts, pour MEGGA seulement, comme ailleurs. Les alertes y ajoutent l'installation silencieuse ou révoquée, l'agent en panne, la licence expirée, l'écart, et les ordres refusés, en échec ou expirés. Les conversations ne quittent jamais l'installation : `409` pour son client ; MEGGA, lui, ne lit aucune conversation (`403`).

**Le journal** du pilotage (`megga_pilotage`) garde, des deux côtés, chaque clé enregistrée ou révoquée et chaque ordre : déposé, par qui, remis, puis ce qu'il est devenu.

## Sur les fondations d'Agno

Les versions sont les composants d'Agno 3.2 (`agno.db` : `create_component_with_config`, `upsert_config`, `set_current_version`), vérifiés sur SQLite et Postgres : brouillon modifiable, version publiée figée, numéros jamais réutilisés, retour par `set_current_version`. Les routes HTTP d'AgentOS (`/components`, `/registry`) ne sont pas exposées : elles écrivent des agents Agno sans connaître notre configuration, et leurs droits suivent l'utilisateur du jeton, pas nos rôles.

## Ce qui reste

- **Mise en route** (sur « Fusionne et déploie ») : la migration `0002` de l'annuaire passe au déploiement ; la base de l'atelier est locale, recopiée dans R2 (option B depuis le 30.11.2026 ; Neon retiré le 14.12.2026) ; puis inscrire dans l'atelier les clients déjà là (`essai-megga`, puis `megga-estates`). Un atelier neuf (un autre compte, un atelier recréé) naît sur l'option B par `POST /admin/atelier/base/activer`, avec le jeton d'administration de la porte, comme un client : refusé sous le gel, et tant que l'objet garde une adresse Neon, sauf avec `{"base_vide": true}` (une personne confirme qu'il part d'une base vide ; l'export final de Neon reste sous `neon/` du seau des exports) ; au journal ; l'atelier démarre à l'alarme qui suit. Hors de l'option B, il ne démarre pas : chaque requête et chaque alarme notent l'alerte `hors_option_b`, à acquitter, dans `GET /admin/atelier/base`.
- **Script d'inscription** : `scripts/inscrire_client.py` reste possible, mais son inscription ne vient d'aucune version : l'atelier montrera un écart jusqu'à la prochaine mise en service. Il demande la migration `0002`.
- **Redémarrage** : un message arrivé pendant les quelques secondes entre la fin des tours et l'arrêt du conteneur peut rester sans réponse.
- **Un numéro, un client** : `essai-megga` et `megga-estates` ont le même numéro ; la porte refusera d'activer le second tant que le premier le garde.
- **Installations hors Cloudflare** : piloter une installation garde l'atelier éveillé (un relevé par minute ; environ 7,5 $ par mois pour le conteneur), et sa base y écrit à chaque relevé (la recopie dans R2 suit). À régler avant la première installation pilotée : des relevés absorbés par la porte quand rien ne change. La zone suisse viendra avec Exoscale.
- **Mises à jour de l'image (lot 6.4)** : aucune installation n'en accepte tant que `socle/cosign.pub` n'existe pas (`scripts/cle_signature.sh`, Julien), puis qu'une version n'est pas publiée avec elle. Sous Helm avec Argo CD ou Flux (sans lecture du cluster), les mises à jour par le pilote restent à éviter ; le droit de changer les deux Deployments couvre tout leur pod, à fermer chez le client par une ValidatingAdmissionPolicy (à écrire avec lui). La rotation des clés de pilotage et de signature (une image qui porte l'ancienne et la nouvelle le temps du passage) n'est pas traitée. La restauration d'une sauvegarde reste à la main.
- **Entrée par API (lot 6.6)** : la migration `0003` de l'annuaire passe au déploiement ; la base de chaque client passe à la version 2 de nos tables à son réveil. Le débit d'une clé est tenu en mémoire du conteneur (remis à zéro au redémarrage). Avant le déploiement : la zone `megga.ai` doit être sur le compte Cloudflare de MEGGA (`docs/deploiement.md`). Restent : un domaine par client (Cloudflare for SaaS, une colonne domaine dans l'annuaire, la recherche par hôte), plus tard et seulement si un client le demande ; un appel vers le logiciel (webhook) pour les rappels, les vocaux, la réponse au fil de l'eau, et une limite à la porte avant le réveil d'un conteneur (Cloudflare Rate Limiting) si des clés mal formées ou devinées arrivaient en nombre.
- **Inscription d'un client** : créer le compte (identifiant, entreprise, zone, numéro WhatsApp) reste à MEGGA ; le client règle ensuite son agent lui-même.
- **Connexion des clients** : un jeton par client pour l'instant ; la vraie connexion (comptes, mots de passe) viendra avec l'interface.
- **Essais** : la base d'essai est sur le disque du conteneur, effacée à chaque réveil ; un essai consomme des jetons de modèle comme une vraie conversation.
- **Agno 3.2** : sous Postgres, la table des versions a une colonne `deleted_at` que SQLite n'a pas ; l'export d'une base qui contient des versions ne se recharge pas encore dans SQLite. À régler avant de déménager la base de l'atelier.
- **Suivi** : la réécriture d'une réponse pour l'oral passe par un petit modèle dont les jetons ne sont pas encore comptés ; les tarifs restent à saisir (`PUT /tarifs`).
- **Interface** : rien n'est figé côté écrans ; le catalogue et les erreurs (champ et message) sont faits pour qu'une interface les affiche telles quelles.
