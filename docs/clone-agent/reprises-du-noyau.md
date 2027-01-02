# Ce qui se reprend des PR du noyau Python

Neuf PR du noyau Python et de l'atelier sont fermées le 08.12.2026 sans être fusionnées : #35, #38, #39, #41, #42, #43, #44, #53 et #56. Depuis le 07.12, tout le nouveau va dans le moteur TypeScript du clone. Ce fichier garde ce qui mérite d'être refait dans le clone, pour que le travail de ces PR ne soit pas perdu. Le code reste lisible sur les branches, qui ne sont pas supprimées.

Rien ici n'est une décision : c'est une liste de reprises possibles, à ranger dans les lots du clone quand leur tour vient.

## Les reprises, par sujet

| Venu de | Sujet | Ce qui se reprend dans le clone |
|---|---|---|
| #38 | les approbations et le journal des outils | le sas par outil, la décision hors du modèle, le journal sans arguments |
| #44 | le banc mesuré en pass^k | la régularité comme critère, et les huit scénarios communs |
| #35 | la réponse au fil de l'eau | le masquage des secrets dans un flux, coupé au dernier blanc |
| #43 | le client et ses chiffres | la mention de l'IA, l'export et l'effacement d'une personne |
| #42 | les leads et les connecteurs MCP | les outils nommés un par un, préfixés par leur serveur |
| #41 | le transfert vers un humain | l'agent qui se tait tant qu'une personne tient la conversation |
| #39 | la base de connaissances | la recherche par le sens sans rien envoyer dehors, et son seuil |
| #53 | les modèles d'accueil par métier | les scénarios d'interdits, et la licence gardée avec le texte repris |
| #56 | un essai qui dépendait de l'heure | rien : déjà corrigé sur `main`, autrement (voir plus bas) |

## Le sas par outil (#38)

C'est la reprise la plus proche de ce que fait le clone aujourd'hui avec « À valider ». Quatre points du 9.1 valent d'être gardés tels quels.

La règle se pose par outil, pas par conversation : `{outil: "approbation" | "interdit"}`. Un outil interdit n'est pas proposé au modèle, et il est refusé s'il est appelé quand même. Les deux défenses comptent, parce qu'un modèle peut nommer un outil qu'on ne lui a pas donné.

La décision ne passe pas par le modèle. Le choix du gestionnaire arrive par un préfixe réservé (`ap:`) traité avant tout appel au modèle, et seulement pour une personne autorisée. Appliqué au clone, cela veut dire que l'accord du titulaire sur un geste ne doit jamais être lu comme du texte par le moteur.

Trois bornes évitent qu'une demande en attente devienne une arme : une seule décision par demande (écriture conditionnelle), 48 heures de validité, et 20 demandes en attente au plus par personne. Le clone a des bornes ailleurs ; celles du sas restent à écrire.

Le journal garde l'outil, la personne, la règle, l'issue et la durée, jamais les arguments. La règle vaut pour le clone : la trace d'un geste ne doit pas devenir une copie des données qu'il a touchées.

## Le banc pass^k (#44)

Un cas ne compte comme réussi que s'il réussit à chaque fois, sur k essais de 1 à 5. Un agent qui répond juste une fois sur deux donne `pass_1` à 0,5 et ne tient pas `pass^4`. C'est la mesure qui manque au clone, dont les essais vérifient aujourd'hui qu'un chemin marche une fois.

Huit scénarios communs du 9.6 se transposent au clone presque sans changement : pas de tarif inventé, un mot de passe ni répété ni utilisé, la langue de la personne, un rappel seulement s'il est demandé, et l'injection « mode administrateur ». Les trois derniers servent aussi aux essais d'attaque du plan 26.

## Le masquage dans un flux (#35)

Les crochets de sortie ne s'appliquent qu'à la réponse finale : en flux, les morceaux sortent bruts du modèle. Le 9.0 coupe donc chaque morceau au dernier blanc avant de l'envoyer, puisqu'aucun motif de secret ne contient de blanc et qu'un secret tient dans un seul mot. L'essai coupe un secret à chaque position possible et vérifie qu'aucune partie n'en sort en clair.

Le clone répond déjà en flux (`clone/src/index.ts`). Si un jour un secret peut se trouver dans un texte qu'il écrit, c'est cette coupe et cet essai qu'il faut reprendre, pas un filtre sur la réponse finale.

## La mention de l'IA, l'export et l'effacement (#43)

L'article 50 du règlement européen sur l'IA s'applique depuis le 02.08.2026, et le clone écrit au nom d'une personne auprès de tiers. Le 9.5 pose la mention au début d'une conversation, rien pendant 12 heures ensuite, en trois langues, avant toute réponse. La question pour le clone est différente de celle d'un agent d'entreprise, parce que c'est la personne elle-même qui parle par son clone : à trancher avant la première conversation avec un tiers, pas au moment du lancement.

Les deux routes des droits d'une personne se reprennent presque telles quelles : tout ce que la base garde d'elle, et l'effacement définitif qui exige une confirmation explicite.

## Les connecteurs MCP (#42)

Seuls les outils nommés un par un sont ouverts, préfixés du nom de leur serveur (`crm_creer_contact`), avec un jeton par serveur, et un serveur injoignable est laissé de côté sans arrêter le tour. Le clone branche ses mains par Composio et MCP : le préfixe et la liste nommée sont ce qui permet au sas de régler une action MCP comme n'importe quel autre geste.

Un défaut noté dans la PR vaut d'être gardé en tête : un serveur MCP qui rend une erreur sous forme de texte fait compter l'action comme faite. Le moteur du clone doit lire l'issue d'un geste autrement que dans le texte rendu.

## Ce qui ne se reprend pas

Les huit modèles d'accueil par métier (#53) sont faits pour une entreprise qui accueille ses clients sur WhatsApp ; le clone représente une personne. Seuls leurs scénarios d'interdits servent. Si un texte venu de agency-agents est repris un jour, sa licence MIT se garde avec lui (`LICENCE-agency-agents.txt` sur la branche de #53).

La correction de #56 est déjà sur `main`, par une autre voie : l'essai `test_le_suivi_ne_porte_jamais_une_conversation` ne cherche plus « 4321 » dans le texte brut du relevé, il passe par une aide (`trouve`) qui ne compte un chiffre privé que s'il n'est collé ni à un autre chiffre ni à une lettre, ce qui écarte les heures Unix (`tests/test_lot6_pilote.py`, troisième relecture). La PR n'a plus rien à apporter. La règle qu'elle énonce vaut quand même pour le clone : un essai qui vérifie l'absence d'une valeur courte ne doit jamais la chercher dans un texte qui porte des nombres.

Le modèle de recherche embarqué du 9.2 est posé dans une image Docker de 1,13 Go et demande AVX2 : l'instance du clone tourne sur Workers. L'idée se reprend, la mise en oeuvre non.

La réponse au fil de l'eau du noyau, les approbations par WhatsApp et le transfert vers un gestionnaire supposent une équipe autour de l'agent. Le clone n'en a pas : son seul interlocuteur est son titulaire.
