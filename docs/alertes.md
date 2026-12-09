# Trois alertes proposées : le relais en panne, un plafond de dépense atteint, un conteneur qui ne dort pas

Écrit le 09.12.2026 (plan de Thomas, tâche F3). C'est une proposition : rien n'est branché, aucun réglage de production n'est changé. Chaque alerte part d'un signal qui existe déjà dans le code ; ce qui manque pour l'envoyer est dit à part, avec l'endroit où l'écrire.

Pour chaque alerte : ce qu'elle veut dire, le signal, le seuil, où l'évaluer, ce qui manque, quoi faire quand elle sonne, et comment l'essayer sans la production. Les gestes d'arrêt sont ceux de [clone-agent/22-incidents-et-signalement.md](clone-agent/22-incidents-et-signalement.md), § 3.

## Où les alertes partent aujourd'hui

- **Les agents d'entreprise** ont une chaîne complète : toutes les 5 minutes, le déclencheur de la porte (`porte/wrangler.jsonc`, `*/5 * * * *`) demande à l'atelier d'évaluer ses règles (`atelier/alertes.py`) sur le relevé chiffré de chaque client, et un e-mail ou un message Slack part au changement d'état, puis en rappel. Une alerte nouvelle s'y ajoute par une mesure (`MESURES` et `mesurer`) et une règle.
- **Le clone** n'en a aucune. Sa porte (`megga-clone`), sa passerelle (`megga-clone-passerelle`) et son relais (`megga-clone-relais`) n'ont pas de déclencheur. Ce qui existe : le relevé chiffré `GET /interne/releves` (clé d'administration, lu à la main), et les journaux sans contenu des trois Workers (`observability` allumé, journaux d'invocation éteints), lus par `wrangler tail` ou dans le tableau de bord.

Les deux premières alertes concernent le clone ; la troisième, les conteneurs des agents d'entreprise.

## 1. Le relais en panne

**Ce qu'elle veut dire.** Le relais est la seule sortie réseau du clone vers les services des titulaires (boîte, agenda, outils tiers, applications à clé). Il n'a pas d'adresse publique : on ne l'atteint que depuis l'instance d'un titulaire, par une liaison de service. En panne, plus aucun mail n'est lu ni envoyé, plus aucun outil n'est appelé, chez tous les titulaires à la fois.

Deux pannes sont à distinguer :
- **le relais lui-même** : un déploiement cassé, une liaison absente, une exception qui n'est pas une réponse d'un fournisseur, un dépassement de ressources ;
- **un fournisseur derrière lui** (la boîte d'un grand fournisseur de messagerie, un serveur d'outils) : le relais marche, mais il ne reçoit que des erreurs.

**Les signaux qui existent.**
- Chaque appel du relais vers l'extérieur laisse une ligne `{"relais": "<genre>", "statut": <code>}` dans son journal (`google-lecture`, `google-ecriture`, `microsoft-lecture`, `microsoft-ecriture`, `outils-tiers`, les jetons, les applications à clé). Un statut 0 ou 5xx est une panne du fournisseur, ou du réseau.
- Les métriques des Workers de Cloudflare comptent, par Worker, les requêtes et leur issue (réussie, exception, ressources dépassées). Le relais lève aussi pour des refus ordinaires (un accès refusé, un 404) : si une méthode qui lève compte comme exception, ce qui reste à vérifier sur le banc, le taux d'exceptions seul mêle la panne et le refus. À mesurer avant d'en faire un seuil.
- Côté instance, une panne pendant la lecture des sources (la boîte, l'agenda) est comptée (`google_en_panne`, `src/titulaire/echeances.ts`) ; les autres appels au relais n'ont pas de compteur commun.

**Le seuil proposé.**
- Alerte « relais » : sur 10 minutes, au moins 5 appels de l'instance au relais en échec sans réponse du relais (liaison, exception hors refus), quel que soit le titulaire. Rétablie après 10 minutes sans échec.
- Avertissement « fournisseur » : sur 15 minutes, au moins 20 appels vers un même genre (`google-lecture`, etc.) et plus de la moitié en statut 0 ou 5xx.

**Ce qui manque.**
1. Un compteur `relais_injoignable` dans l'instance, compté là où un appel à `env.RELAIS` lève une erreur qui n'est pas un refus nommé du relais (les erreurs « accès refusé », « introuvable », « incertain », « connexion refusée » restent hors du compte). Le plus simple : une enveloppe unique des appels au relais dans `src/titulaire/boite.ts` et `src/titulaire/tiers.ts`, plutôt qu'un `catch` de plus à chaque appel.
2. Un lieu d'évaluation pour le clone (voir « Ce qui manque à toutes », plus bas).
3. Pour l'avertissement « fournisseur » : soit la lecture des journaux du relais (requête enregistrée dans l'observabilité des Workers, si le compte la permet), soit des compteurs par genre et par statut tenus par le relais lui-même, sans contenu.

**Quand elle sonne.** Regarder la dernière version déployée du relais (`wrangler deployments list`) ; si la panne suit un déploiement, revenir à la version d'avant (`wrangler rollback`, ou le workflow « déployer le clone » sur le commit d'avant). Si c'est un fournisseur, rien à couper : la lecture des sources reprend seule une heure plus tard, et l'état du fournisseur se lit sur sa page publique. Gravité S2 au moins (doc 22, § 1) : une panne qui dure empêche aussi l'effacement des comptes connectés.

**L'essayer sans la production.** Le banc local du clone (`clone/e2e/demarrer.sh`) lance la porte, la passerelle et le relais. Arrêter le relais pendant la lecture des sources, ou lancer la porte avec une liaison vers un relais absent : le compteur doit monter, et redescendre à la relance.

## 2. Un plafond de dépense atteint

**Ce qu'elle veut dire.** La passerelle du clone tient une trésorerie par fournisseur de modèles (`clone/passerelle/src/tresorerie.ts`) : la dépense du jour (jour UTC) et les appels réservés. Chaque appel réserve son coût le plus haut ; s'il dépasse le plafond du jour (`PLAFOND_JOUR_*` dans `clone/passerelle/wrangler.jsonc`), il est refusé. Les titulaires gratuits n'ont droit, à eux tous, qu'à une part de chaque plafond (`PART_GRATUIT`, 0,3 par défaut).
- Un fournisseur extérieur au plafond : la tâche passe aux modèles maison, moins bons. Le journal de la passerelle note `"motif": "plafond-fournisseur"`.
- Les modèles maison au plafond : rien ne part, le tour finit en erreur. Le journal note `"motif": "plafond-maison"`.
- Une trésorerie injoignable vaut un plafond atteint (`tresorerie-injoignable` au journal).

Le plafond protège la facture, mais l'atteindre veut dire que des titulaires payants sont moins bien servis, ou plus servis du tout : MEGGA doit le savoir dans l'heure, pas le lendemain.

**Les signaux qui existent.**
- La ligne `{"passerelle": "tour", ..., "motif": ...}` de chaque tour, et `{"passerelle": "decrire", "refus": "plafond"}` pour une image décrite.
- `Tresorerie.etat()` rend la dépense et les réservations du jour, mais rien ne l'appelle encore.
- Côté agents d'entreprise, la règle « Plafond du jour atteint » existe déjà (`atelier/alertes.py`, mesure `plafond`, proposée par défaut) : elle compte le plafond par client du noyau, pas celui de la passerelle du clone.

**Le seuil proposé.**
- Avertissement : la dépense du jour d'un fournisseur passe 80 % de son plafond.
- Alerte : un premier refus pour plafond dans la journée (`plafond-fournisseur` ou `plafond-maison`), ou une trésorerie injoignable. `plafond-maison` est plus grave : plus aucun tour ne répond.
- Rétablie au changement de jour UTC (la trésorerie repart de zéro), ou quand le plafond est relevé.

**Ce qui manque.**
1. Une méthode de lecture sur la passerelle, par exemple `depenses()`, qui rend pour chaque fournisseur `etat()` et son plafond, en millionièmes de dollar ; rien d'autre, aucun titulaire. Elle sert l'avertissement à 80 %.
2. Le refus pour plafond, retenu dans la trésorerie (l'heure du premier refus du jour), pour que l'alerte ne dépende pas de la lecture des journaux.
3. Le lieu d'évaluation (plus bas).

**Quand elle sonne.** Regarder dans le relevé (`GET /interne/releves`) quels titulaires dépensent : une boucle d'un seul clone se coupe (`POST /interne/admin/couper`). Une hausse générale se règle en relevant le plafond, par un déploiement de la passerelle : c'est une décision de dépense, à prendre par Thomas et Julien. Ne jamais relever un plafond pour faire taire l'alerte sans avoir lu la cause.

**L'essayer sans la production.** Les plafonds des essais et du banc local sont des variables (`clone/vitest.config.ts`, `clone/e2e/passerelle.jsonc`) ; un essai peut donc les baisser. Sur le banc local : `PLAFOND_JOUR_MAISON` à 0 donne `plafond-maison` au premier tour ; un plafond extérieur bas donne `plafond-fournisseur` puis la bascule vers les modèles maison.

## 3. Un conteneur qui ne dort pas

**Ce qu'elle veut dire.** Depuis la PR #382 (pas encore fusionnée au 09.12.2026), le conteneur d'un client d'entreprise s'arrête après 15 minutes sans conversation (`SOMMEIL_MS`, `porte/src/agent.js`), sauf un rappel échu, un webhook gardé ou l'export du jour, qui le rallument quelques minutes. Un conteneur qui reste allumé des heures sans conversation coûte comme avant la PR (environ 8 $ par mois et par client, d'après la PR) et dit que le sommeil ne marche pas : une alarme perdue, un rappel qui revient sans cesse, un arrêt doux en échec.

**Les signaux qui existent.** Le relevé rangé par la porte (`etatRange`, `porte/src/releves.js`) porte déjà, par client :
- `demarre` : le conteneur tourne ;
- `derniere_activite` : l'heure du dernier tour (`noyau/suivi.py`) ;
- avec la PR #382, `endormi` : l'objet dort et signale son sommeil au rythme des relevés.

L'atelier lit ce relevé à chaque évaluation (`atelier/releves.py`).

**Le seuil proposé.** Alerte quand un client est `demarre`, non `endormi`, et que son dernier tour date de plus d'une heure (15 minutes de sommeil, 4 minutes d'export, et une marge large pour les rappels). Avec un rappel par jour (`rappel_heures` 24) : une alerte de coût, pas une urgence. Hors du compte : la console (toujours allumée, D5) et le banc.

**Ce qui manque.**
1. Une mesure `eveille_sans_activite` dans `MESURES` et `mesurer` (`atelier/alertes.py`), en oui ou non : `demarre` vrai, `endormi` faux, et `derniere_activite` plus vieille que le seuil. Sans tour du tout (`derniere_activite` vide), compter le temps depuis le démarrage, que le relevé ne porte pas encore : à ajouter à `etatRange` (l'heure où le conteneur a été vu démarré la première fois).
2. Une règle proposée, en pause tant que la PR #382 n'est pas déployée : sans elle, tous les conteneurs restent allumés et l'alerte sonnerait chez chaque client.
3. Elle s'écrit après la fusion de #382, sur sa branche ou sur `main` ensuite, pour ne pas lire un `endormi` qui n'existe pas encore.

**Quand elle sonne.** Lire l'état de l'objet du client (ses alarmes, `activite_le`, le dernier arrêt doux) ; arrêter le conteneur à la main par l'arrêt doux existant si rien n'est dû. Un même client qui revient chaque jour : chercher le rappel ou le webhook qui le réveille.

**L'essayer sans la production.** Le banc de la PR #382 a ce qu'il faut : `p1/alarme` recule la dernière conversation et fait passer l'alarme, `p1/etat` montre `sommeil` (`banc/scenario_sommeil.py`). Pour l'alerte : un banc où l'arrêt doux est forcé en échec doit la faire sonner après le seuil, un banc normal jamais.

## Ce qui manque à toutes : le lieu d'évaluation du clone

Le clone n'a ni déclencheur ni destinataire d'alerte. Trois façons, de la plus petite à la plus large :

| Façon | Ce qu'il faut | Ce qu'elle ouvre |
|---|---|---|
| **A. Un déclencheur sur la porte du clone** (recommandée) | `triggers.crons` toutes les 5 minutes dans `clone/wrangler.jsonc` ; un module qui lit la passerelle (`depenses()`) et les compteurs des instances actives, garde l'état de chaque alerte (une table de l'annuaire) et envoie un e-mail par la liaison `COURRIEL` déjà là, à une adresse de MEGGA posée en variable | rien de public ; une adresse de destination à poser ; les instances ne sont pas réveillées si les compteurs viennent d'un relevé rangé plutôt que d'un appel à chacune |
| B. L'atelier lit le relevé du clone | une clé d'administration du clone donnée à l'atelier, et une source « clone » dans `atelier/releves.py` | une clé de plus hors du clone, et deux produits liés dans la même chaîne |
| C. Une sonde extérieure | un workflow planifié qui interroge les métriques de Cloudflare | un jeton de lecture du compte dans les secrets du dépôt ; un délai de l'ordre de l'heure |

La façon A garde chaque produit avec ses alertes et n'ajoute aucune clé hors du clone. Point d'attention : `GET /interne/releves` réveille aujourd'hui chaque instance active (50 au plus) ; un déclencheur toutes les 5 minutes ne doit pas faire de même. Il lit plutôt des compteurs rangés par les instances elles-mêmes à leur passage (comme la porte des agents d'entreprise range ses relevés dans `etats`), ou un compteur global tenu par la passerelle.

## Ce que cette proposition ne fait pas

- Rien n'est écrit dans le code : chaque « ce qui manque » est une PR à part, à relire comme les autres (le compteur du relais touche l'instance du clone, la lecture des dépenses touche la passerelle : relecture de sécurité).
- Aucune alerte n'est branchée sur la production, aucune adresse de destination n'est posée, aucun plafond n'est changé.
- Les alertes de coût du compte Cloudflare dans son ensemble (le budget mensuel) sont hors de ce document : elles se règlent dans le tableau de bord du compte, pas dans le code.
