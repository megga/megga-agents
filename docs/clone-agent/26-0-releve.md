# 26.0, le relevé

Fait le 08.12.2026 sur un projet d'essai neuf chez le fournisseur de connexions, séparé de la production, par l'API servie au relais (v3.1). Les faits viennent de ce que l'API et le tableau de bord du fournisseur ont répondu ce jour-là, jamais de sa documentation. Les configurations et les comptes d'essai ont été supprimés à la fin.

Le plan (`26-plan-contexte-applications.md`) n'est pas sur `main` : il vit sur la branche `megga/plan-contexte-applications` (PR #326). Ses corrections sont donc écrites ici, point par point, pour y être reportées.

## Ce qui change le plus

Le catalogue est plus grand que la table publique du 01.12.2026 : 2 177 applications, dont 143 à bouton et 374 versions MCP. Et le relais ne fixe aucune version : la liste des outils et leur exécution suivent la dernière, qui change plusieurs fois par mois.

## Point par point

### Les champs des outils : confirmé

La marque « important » est l'étiquette `important` dans `tags` ; aucun outil n'a de champ `important` ni `is_important`. La lecture seule est l'étiquette `readOnlyHint`, à côté de `createHint`, `updateHint`, `destructiveHint`, `idempotentHint` et `openWorldHint`. Sur Gmail, Slack, HubSpot et Notion, aucun outil n'est sans marque et aucun ne porte à la fois la lecture seule et une écriture. L'API filtre aussi par `important=true` et `tags=readOnlyHint`.

Chaque outil renvoie un schéma de sortie (`output_parameters`, avec `data`, `error`, `successful`), dont `data` renvoie en v3.1 à une définition dans `$defs`. La description lisible (`human_description`) manque souvent : aucune pour Notion, 29 sur 63 pour Gmail.

Correction du plan : en 26.2, résoudre le schéma de sortie par `$defs` et ne pas compter sur la description lisible. Dans le relais, les tests de `x.important` et `x.is_important` (module du fournisseur dans `clone/relais/src/`, ligne 178) ne servent à rien.

### L'épinglage d'une version et la version servie : contredit dans le code

Une version vaut pour toute l'application (Gmail en a 50, d'avril à décembre 2026, la dernière datée du jour). On la fixe par `toolkit_versions` pour la liste et par `version` dans le corps de l'exécution. Sans elle, la v3.1 sert la dernière ; une version inconnue renvoie 404. La réponse d'exécution ne dit pas la version servie : le journal de l'appel la donne. Essayé sur une application sans connexion, l'exécution épinglée a servi la version demandée, et sans épinglage la dernière.

Le relais n'envoie ni `toolkit_versions` ni `version`. L'empreinte de 26.2, prise « à une version fixée », change donc à chaque nouvelle version.

Le relais lit mal trois réponses de l'exécution (même module, lignes 211 et 212) : l'API renvoie 404 pour un compte absent et 410 pour un compte désactivé, que le relais lit « outil tiers inconnu » ; 422 ne vient que d'un compte encore en cours de connexion. Un compte devenu inactif ne mène donc jamais à « connexion à refaire ».

Correction du plan : en 26.2, épingler la version (liste et exécution) et la garder avec l'empreinte. En 26.0b, lire le code d'erreur renvoyé dans le corps plutôt que le statut HTTP.

### Un compte connecté par clé d'API, par l'API : confirmé, avec un manque

L'API crée la configuration puis le compte, sans la page du fournisseur, et le compte est actif tout de suite. Elle ne vérifie pas la clé : une fausse clé reste active, même après un appel que l'éditeur refuse (l'appel répond 200 avec `successful: false`). La clé est masquée à la relecture et absente du journal. Les champs à demander viennent de la configuration de chaque application ; certaines veulent plus qu'une clé (un sous-domaine, une région).

Correction du plan : en 26.4, une lecture d'essai juste après l'enregistrement, et une fenêtre construite à partir des champs que l'API donne pour l'application.

### Les 111 versions MCP : contredit

Le catalogue en compte 374 (`toolkit_type: "mcp"`), dont 322 à enregistrement automatique, 28 sans connexion, 20 par clé d'API et 4 par OAuth. La recherche du relais (même module, ligne 66) ne les écarte pas ; elles sont refusées plus tard, faute de connexion gérée.

Correction du plan : 374 au lieu de 111. En 26.4, écarter les versions MCP dès la recherche, puisqu'elles restent hors du lancement.

### Le balayage du catalogue : contredit sur tous les chiffres

| | Plan (01.12) | API (08.12) |
|---|---|---|
| Applications | 1 841 | 2 177 |
| À bouton | 134 | 143 |
| Clé d'API seule | 1 367 | 1 396 |
| OAuth sans application gérée | 182 | 235 |
| Enregistrement automatique (MCP) | 111 | 323 |
| Sans connexion | 30 | 39 |

Les 2 177 ont été lues une à une, sans doublon. Parmi les 143 à bouton, 40 acceptent aussi une clé.

Correction du plan : remplacer la table de l'état des lieux par ces chiffres, datés, et la refaire par programme plutôt que d'après la table publique.

### L'option sans conservation des données et son prix : établi

Sans l'option, le journal de chaque appel garde les arguments et la réponse entière, et il reste lisible après la suppression du compte connecté. L'option est un module de l'offre payante : 29 $ par mois pour l'offre, puis 0,10 $ pour 1 000 appels d'outils. Elle est impossible sur l'offre gratuite, celle du compte MEGGA aujourd'hui. On l'active dans les réglages du projet une fois l'offre prise. La durée de conservation sans l'option n'est donnée nulle part.

Correction du plan : la question 1 devient « prendre l'offre payante et l'option sans conservation avant 26.5 ».

### L'écran de connexion : domaine du fournisseur, nom et logo réglables

Le lien de connexion est sur un sous-domaine du fournisseur et expire après 10 minutes. Le lien lui-même n'accepte aucune option de marque. Le projet en a : un titre et un logo, réglables dans le tableau de bord sur un projet existant (par l'API, seulement à la création, avec une clé d'organisation). Les couleurs et les polices demandent l'offre payante. La mention « sécurisé par » le fournisseur ne disparaît qu'avec nos propres applications OAuth chez les éditeurs. Aucun réglage ne donne un domaine à nous.

Correction du plan : « il prend nos couleurs » devient « il prend notre nom et notre logo ; les couleurs avec l'offre payante ; le domaine et la mention du fournisseur restent ».

### L'écran d'accord des éditeurs : confirmé

Pour Gmail, Google affiche « continuer vers » le nom du fournisseur, et le retour se fait sur son domaine. L'accès demandé est large : toute la boîte, plus les contacts, les adresses, les numéros de téléphone et la date de naissance du titulaire.

Correction du plan : la ligne 73 est confirmée. Ajouter que l'étendue de l'accès est fixée par l'application du fournisseur, pas par MEGGA.

### L'étanchéité entre titulaires

Le fournisseur sépare les comptes de deux titulaires, mais il les distingue par un identifiant que choisit qui détient la clé du projet : l'étanchéité repose donc sur le relais.

## Ce qui reste à voir

La version servie à l'exécution n'a pas été vue pour une application à compte connecté, faute d'un vrai compte. L'écran d'accord a été vu jusqu'au choix du compte Google, sans aller plus loin.

## Décisions de Julien, le 08.12.2026

La question 1 attend la réponse du programme startup du fournisseur, auquel MEGGA a postulé le 08.12.2026 : six mois d'offre payante offerts, qui ouvrent l'option sans conservation. 26.5 reste après cette réponse.

L'écran de connexion du projet de production porte déjà le nom MEGGA et notre icône, réglés le 08.12.2026 sur l'offre gratuite. La mention du fournisseur en bas de l'écran et son nom sur l'écran de Google restent pour l'instant : les enlever demande une application OAuth à nous chez chaque éditeur, chantier laissé de côté.
